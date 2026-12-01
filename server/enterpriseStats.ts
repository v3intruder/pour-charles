import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  EnterpriseFleetRow,
  EnterpriseStatsBreakdownItem,
  EnterpriseStatsOverview,
  EnterpriseTelemetryStore,
  ExternalBusinessMetrics,
  ExternalNodeKind,
  ExternalTelemetryNode,
} from '../src/types/craftpilot.ts';
import { listAuditLogs } from './auditLog.ts';
import { listSupportTickets } from './customerSupport.ts';
import { listFiveMBlueprints } from './fivemStorage.ts';
import { listGatewayEvents, listIntegrations } from './nexusGateway.ts';
import { listBlueprints } from './storage.ts';
import { listProvisionJobs } from './vpsProvisioner.ts';
import {
  listAllAdminSandboxes,
  listManualMachines,
} from './workspacePersistence.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const TELEMETRY_FILE = path.join(DATA_DIR, 'enterprise-telemetry.json');
const MAX_TELEMETRY_NODES = 250;

const VALID_NODE_KINDS: ExternalNodeKind[] = [
  'game_server',
  'vps_node',
  'web_app',
  'database',
  'other',
];

const VALID_CURRENCIES = new Set(['EUR', 'USD', 'CAD', 'CHF', 'GBP']);

function cleanPlainString(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function optionalNonNegNumber(
  raw: unknown,
  max = 10_000_000
): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return undefined;
  return Math.min(num, max);
}

function optionalClampedPct(raw: unknown): number | undefined {
  const num = optionalNonNegNumber(raw, 100);
  if (num === undefined) return undefined;
  return Math.round(num * 10) / 10;
}

function createEmptyTelemetryStore(): EnterpriseTelemetryStore {
  return {
    business: {
      currency: 'EUR',
    },
    nodes: [],
    ingestCount: 0,
  };
}

export async function readEnterpriseTelemetry(): Promise<EnterpriseTelemetryStore> {
  try {
    const raw = await fs.readFile(TELEMETRY_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<EnterpriseTelemetryStore>;
    return {
      business: {
        currency:
          parsed.business?.currency &&
          VALID_CURRENCIES.has(parsed.business.currency)
            ? parsed.business.currency
            : 'EUR',
        activeClients: parsed.business?.activeClients,
        activeSubscriptions: parsed.business?.activeSubscriptions,
        monthlyRevenue: parsed.business?.monthlyRevenue,
        pendingOrders: parsed.business?.pendingOrders,
        openTickets: parsed.business?.openTickets,
        churnRatePct: parsed.business?.churnRatePct,
        sourceName: parsed.business?.sourceName,
        updatedAt: parsed.business?.updatedAt,
      },
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
      lastIngestedAt: parsed.lastIngestedAt,
      ingestCount:
        typeof parsed.ingestCount === 'number' && parsed.ingestCount >= 0
          ? parsed.ingestCount
          : 0,
    };
  } catch {
    return createEmptyTelemetryStore();
  }
}

async function writeEnterpriseTelemetry(
  store: EnterpriseTelemetryStore
): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(TELEMETRY_FILE, JSON.stringify(store, null, 2), 'utf8');
}

export async function clearEnterpriseTelemetry(): Promise<EnterpriseTelemetryStore> {
  const empty = createEmptyTelemetryStore();
  await writeEnterpriseTelemetry(empty);
  return empty;
}

export async function upsertEnterpriseTelemetry(params: {
  rawPayload: Record<string, unknown>;
  sourceName: string;
}): Promise<EnterpriseTelemetryStore> {
  const store = await readEnterpriseTelemetry();
  const now = new Date().toISOString();
  const payload = params.rawPayload ?? {};

  const rawBusiness =
    payload.business && typeof payload.business === 'object'
      ? (payload.business as Record<string, unknown>)
      : null;

  if (rawBusiness) {
    const nextBusiness: ExternalBusinessMetrics = {
      ...store.business,
      sourceName:
        cleanPlainString(rawBusiness.sourceName, 80) ||
        cleanPlainString(params.sourceName, 80) ||
        'API Externe',
      updatedAt: now,
    };

    const rawCurrency = cleanPlainString(
      rawBusiness.currency,
      6
    ).toUpperCase();
    if (VALID_CURRENCIES.has(rawCurrency)) {
      nextBusiness.currency = rawCurrency;
    }

    const activeClients = optionalNonNegNumber(rawBusiness.activeClients, 5_000_000);
    if (activeClients !== undefined) {
      nextBusiness.activeClients = Math.round(activeClients);
    }

    const activeSubscriptions = optionalNonNegNumber(
      rawBusiness.activeSubscriptions,
      5_000_000
    );
    if (activeSubscriptions !== undefined) {
      nextBusiness.activeSubscriptions = Math.round(activeSubscriptions);
    }

    const monthlyRevenue = optionalNonNegNumber(
      rawBusiness.monthlyRevenue,
      100_000_000
    );
    if (monthlyRevenue !== undefined) {
      nextBusiness.monthlyRevenue = Math.round(monthlyRevenue * 100) / 100;
    }

    const pendingOrders = optionalNonNegNumber(rawBusiness.pendingOrders, 1_000_000);
    if (pendingOrders !== undefined) {
      nextBusiness.pendingOrders = Math.round(pendingOrders);
    }

    const openTickets = optionalNonNegNumber(rawBusiness.openTickets, 1_000_000);
    if (openTickets !== undefined) {
      nextBusiness.openTickets = Math.round(openTickets);
    }

    const churnRatePct = optionalClampedPct(rawBusiness.churnRatePct);
    if (churnRatePct !== undefined) {
      nextBusiness.churnRatePct = churnRatePct;
    }

    store.business = nextBusiness;
  }

  const rawNodes = Array.isArray(payload.nodes)
    ? payload.nodes
    : Array.isArray(payload.servers)
      ? payload.servers
      : [];

  if (rawNodes.length > 0) {
    const byId = new Map<string, ExternalTelemetryNode>();
    for (const existing of store.nodes) {
      byId.set(existing.id, existing);
    }

    for (const item of rawNodes.slice(0, MAX_TELEMETRY_NODES)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const name = cleanPlainString(obj.name, 90);
      const host = cleanPlainString(obj.host ?? obj.ip ?? obj.endpoint, 140);
      if (!name || !host) continue;

      const rawId = cleanPlainString(obj.id, 72);
      const nodeId =
        rawId ||
        `ext-${crypto
          .createHash('sha1')
          .update(`${name.toLowerCase()}#${host.toLowerCase()}`)
          .digest('hex')
          .slice(0, 12)}`;

      const rawKind = cleanPlainString(obj.kind, 32) as ExternalNodeKind;
      const kind: ExternalNodeKind = VALID_NODE_KINDS.includes(rawKind)
        ? rawKind
        : 'game_server';

      const rawStatus = cleanPlainString(obj.status, 24);
      const status: ExternalTelemetryNode['status'] =
        rawStatus === 'online' ||
        rawStatus === 'degraded' ||
        rawStatus === 'offline' ||
        rawStatus === 'maintenance'
          ? rawStatus
          : 'online';

      const node: ExternalTelemetryNode = {
        id: nodeId,
        name,
        kind,
        region: cleanPlainString(obj.region, 48) || undefined,
        host,
        status,
        cpuPct: optionalClampedPct(obj.cpuPct),
        ramUsedMb: optionalNonNegNumber(obj.ramUsedMb, 2_000_000),
        ramTotalMb: optionalNonNegNumber(obj.ramTotalMb, 2_000_000),
        diskUsedGb: optionalNonNegNumber(obj.diskUsedGb, 500_000),
        diskTotalGb: optionalNonNegNumber(obj.diskTotalGb, 500_000),
        bandwidthMbps: optionalNonNegNumber(obj.bandwidthMbps, 100_000),
        uptimePct: optionalClampedPct(obj.uptimePct),
        activePlayers: optionalNonNegNumber(obj.activePlayers, 500_000),
        maxPlayers: optionalNonNegNumber(obj.maxPlayers, 500_000),
        tps: optionalNonNegNumber(obj.tps, 20),
        clientName: cleanPlainString(obj.clientName, 80) || undefined,
        planName: cleanPlainString(obj.planName, 80) || undefined,
        monthlyPrice: optionalNonNegNumber(obj.monthlyPrice, 1_000_000),
        updatedAt: now,
      };

      byId.set(nodeId, node);
    }

    store.nodes = Array.from(byId.values())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, MAX_TELEMETRY_NODES);
  }

  if (!rawBusiness && rawNodes.length === 0) {
    throw new Error(
      'Fournissez au moins un objet "business" ou une liste "nodes" / "servers" valide.'
    );
  }

  store.lastIngestedAt = now;
  store.ingestCount = (store.ingestCount || 0) + 1;

  await writeEnterpriseTelemetry(store);
  return store;
}

function mapToBreakdown(
  counts: Map<string, number>
): EnterpriseStatsBreakdownItem[] {
  return Array.from(counts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);
}

const EVENT_LABELS: Record<string, string> = {
  help_request: 'Demandes d’aide IA',
  vps_install: 'Installations VPS',
  server_create: 'Créations serveurs',
  telemetry: 'Événements & télémétrie',
};

const AUDIT_CATEGORY_LABELS: Record<string, string> = {
  server: 'Serveurs de Jeux (MC & FiveM)',
  pterodactyl: 'Console & Panels Pterodactyl',
  vps: 'Provisioning VPS',
  gateway: 'Passerelle API & Domaines',
  ai: 'Atelier IA',
  auth: 'Authentification Admin',
  system: 'Système Nexus',
};

export async function buildEnterpriseStatsOverview(): Promise<EnterpriseStatsOverview> {
  const [
    blueprints,
    fivemBlueprints,
    provisionJobs,
    manualMachines,
    allSandboxes,
    integrations,
    gatewayEvents,
    auditLogs,
    telemetry,
    supportTickets,
  ] = await Promise.all([
    listBlueprints(),
    listFiveMBlueprints(),
    listProvisionJobs(),
    listManualMachines(),
    listAllAdminSandboxes(),
    listIntegrations(),
    listGatewayEvents(),
    listAuditLogs({ limit: 500 }),
    readEnterpriseTelemetry(),
    listSupportTickets(),
  ]);

  const openTicketsCount = supportTickets.filter(
    (t) => t.status !== 'resolu'
  ).length;
  if (
    telemetry.business.openTickets === undefined &&
    supportTickets.length > 0
  ) {
    telemetry.business.openTickets = openTicketsCount;
  }

  const fleet: EnterpriseFleetRow[] = [];

  let totalAllocatedRamMb = 0;
  let totalAllocatedDiskMb = 0;
  let totalPackagesManaged = 0;
  let linkedPteroProjects = 0;

  const loaderCounts = new Map<string, number>();
  const machineKindCounts = new Map<string, number>();
  const vpsOsCounts = new Map<string, number>();
  const gatewayTypeCounts = new Map<string, number>();
  const auditCatCounts = new Map<string, number>();

  for (const bp of blueprints) {
    const ramMb = Math.max(0, Number(bp.recommendedRamMb) || 0);
    totalAllocatedRamMb += ramMb;
    totalPackagesManaged += bp.packages.length;

    const loaderLabel = bp.loader.toUpperCase();
    loaderCounts.set(loaderLabel, (loaderCounts.get(loaderLabel) ?? 0) + 1);

    const hasLinkedPanel =
      bp.pterodactylBinding?.targetType === 'linked_panel' &&
      Boolean(bp.pterodactylBinding.panelUrl);
    if (hasLinkedPanel) {
      linkedPteroProjects += 1;
    }

    fleet.push({
      id: `bp-${bp.id}`,
      name: bp.name,
      category: hasLinkedPanel ? 'linked_ptero' : 'minecraft_project',
      categoryLabel: hasLinkedPanel
        ? 'Projet Minecraft lié Ptero'
        : 'Projet Minecraft',
      hostOrTarget: hasLinkedPanel
        ? `${bp.pterodactylBinding?.panelUrl} (${bp.pterodactylBinding?.serverId})`
        : 'Panel test personnel / prêt à déployer',
      runtimeOrOs: `${bp.loader} ${bp.mcVersion} · Java ${bp.javaVersion}`,
      status: hasLinkedPanel ? 'ready' : 'ready',
      ramMb,
      playersLabel: `${bp.maxPlayers} slots max`,
      source: 'Architecte Nexus',
      updatedAt: bp.pterodactylBinding?.lastDeployedAt ?? bp.createdAt,
      blueprintId: bp.id,
    });
  }

  for (const fv of fivemBlueprints) {
    const ramMb = Math.max(0, Number(fv.recommendedRamMb) || 0);
    totalAllocatedRamMb += ramMb;
    totalPackagesManaged += fv.resources.length;

    const fwLabel = `FiveM · ${fv.framework.toUpperCase()}`;
    loaderCounts.set(fwLabel, (loaderCounts.get(fwLabel) ?? 0) + 1);

    const hasLinkedPanel =
      fv.pterodactylBinding?.targetType === 'linked_panel' &&
      Boolean(fv.pterodactylBinding.panelUrl);
    if (hasLinkedPanel) {
      linkedPteroProjects += 1;
    }

    fleet.push({
      id: `fv-${fv.id}`,
      name: fv.name,
      category: hasLinkedPanel ? 'linked_ptero' : 'fivem_project',
      categoryLabel: hasLinkedPanel
        ? 'Projet FiveM lié Ptero'
        : 'Projet FiveM',
      hostOrTarget: hasLinkedPanel
        ? `${fv.pterodactylBinding?.panelUrl} (${fv.pterodactylBinding?.serverId})`
        : 'Panel test personnel / prêt à déployer',
      runtimeOrOs: `FiveM · ${fv.framework.toUpperCase()} · Build ${fv.gameBuild}`,
      status: 'ready',
      ramMb,
      playersLabel: `${fv.maxPlayers} slots · OneSync ${fv.onesync}`,
      source: 'Architecte FiveM',
      updatedAt: fv.pterodactylBinding?.lastDeployedAt ?? fv.createdAt,
      blueprintId: fv.id,
    });
  }

  if (allSandboxes.length > 0) {
    machineKindCounts.set(
      'Panels de test admin',
      allSandboxes.length
    );
  }

  for (const sb of allSandboxes) {
    totalAllocatedRamMb += sb.memoryLimitMb;
    totalAllocatedDiskMb += sb.diskLimitMb;

    fleet.push({
      id: `sb-${sb.username}`,
      name: sb.serverName,
      category: 'personal_sandbox',
      categoryLabel: `Test personnel (@${sb.username})`,
      hostOrTarget: sb.allocation,
      runtimeOrOs: `${sb.fileCount} fichiers sauvegardés`,
      status:
        sb.powerState === 'running'
          ? 'online'
          : sb.powerState === 'offline'
            ? 'offline'
            : 'ready',
      ramMb: sb.memoryLimitMb,
      diskMb: sb.diskLimitMb,
      source: `Sandbox @${sb.username}`,
      updatedAt: sb.updatedAt,
      blueprintId: sb.linkedBlueprintId,
    });
  }

  let totalVpsCompleted = 0;
  let totalVpsFailed = 0;
  if (provisionJobs.length > 0) {
    machineKindCounts.set('VPS provisionnés', provisionJobs.length);
  }

  for (const job of provisionJobs) {
    if (job.status === 'completed') totalVpsCompleted += 1;
    if (job.status === 'failed') totalVpsFailed += 1;

    vpsOsCounts.set(job.machineType, (vpsOsCounts.get(job.machineType) ?? 0) + 1);

    fleet.push({
      id: `vps-${job.id}`,
      name: job.vpsLabel,
      category: 'vps_provision',
      categoryLabel: 'VPS Auto-Install Pterodactyl',
      hostOrTarget: job.clientCredentials?.panelUrl || job.ipAddress,
      runtimeOrOs: `${job.machineType} · ${job.installScope}`,
      status:
        job.status === 'completed'
          ? 'online'
          : job.status === 'failed'
            ? 'error'
            : 'ready',
      source: `SSH (${job.executionMode})`,
      updatedAt: job.completedAt ?? job.createdAt,
    });
  }

  if (manualMachines.length > 0) {
    machineKindCounts.set('Machines manuelles', manualMachines.length);
  }

  for (const m of manualMachines) {
    fleet.push({
      id: `manual-${m.id}`,
      name: m.label,
      category: 'manual_machine',
      categoryLabel:
        m.kind === 'vps_ssh' ? 'VPS enregistré' : 'Panel Pterodactyl',
      hostOrTarget: m.hostOrUrl,
      runtimeOrOs: m.osOrRuntime || m.kind,
      status: m.status === 'offline' ? 'offline' : 'ready',
      source: 'Inventaire manuel',
      updatedAt: m.updatedAt,
    });
  }

  let totalActivePlayers = 0;
  if (telemetry.nodes.length > 0) {
    machineKindCounts.set('Nœuds télémétrie externe', telemetry.nodes.length);
  }

  for (const node of telemetry.nodes) {
    if (node.ramTotalMb) {
      totalAllocatedRamMb += node.ramTotalMb;
    }
    if (node.diskTotalGb) {
      totalAllocatedDiskMb += node.diskTotalGb * 1024;
    }
    if (node.activePlayers) {
      totalActivePlayers += node.activePlayers;
    }

    const playersLabel =
      node.activePlayers !== undefined
        ? `${node.activePlayers}${node.maxPlayers ? `/${node.maxPlayers}` : ''} joueurs${
            node.tps !== undefined ? ` · ${node.tps} TPS` : ''
          }`
        : undefined;

    fleet.push({
      id: `ext-${node.id}`,
      name: node.name,
      category: 'external_node',
      categoryLabel:
        node.kind === 'vps_node'
          ? 'Nœud VPS externe'
          : node.kind === 'game_server'
            ? 'Serveur client (télémétrie)'
            : 'Service externe',
      hostOrTarget: node.host,
      runtimeOrOs: [node.planName, node.region, node.clientName]
        .filter(Boolean)
        .join(' · ') || node.kind,
      status:
        node.status === 'online'
          ? 'online'
          : node.status === 'degraded' || node.status === 'maintenance'
            ? 'degraded'
            : 'offline',
      ramMb: node.ramTotalMb,
      ramUsedMb: node.ramUsedMb,
      diskMb: node.diskTotalGb ? node.diskTotalGb * 1024 : undefined,
      cpuPct: node.cpuPct,
      playersLabel,
      uptimePct: node.uptimePct,
      source: telemetry.business.sourceName || 'Télémétrie API',
      updatedAt: node.updatedAt,
    });
  }

  for (const evt of gatewayEvents) {
    const label = EVENT_LABELS[evt.eventType] ?? evt.eventType;
    gatewayTypeCounts.set(label, (gatewayTypeCounts.get(label) ?? 0) + 1);
  }

  let auditWarningsOrErrors = 0;
  for (const log of auditLogs) {
    if (log.status === 'warning' || log.status === 'error') {
      auditWarningsOrErrors += 1;
    }
    const label = AUDIT_CATEGORY_LABELS[log.category] ?? log.category;
    auditCatCounts.set(label, (auditCatCounts.get(label) ?? 0) + 1);
  }

  const gatewayResolvedCount = gatewayEvents.filter(
    (e) => e.status === 'resolved'
  ).length;
  const gatewayResolvedPct =
    gatewayEvents.length > 0
      ? Math.round((gatewayResolvedCount / gatewayEvents.length) * 100)
      : 100;

  const onlineOrReadyCount = fleet.filter(
    (r) => r.status === 'online' || r.status === 'ready'
  ).length;
  const offlineOrErrorCount = fleet.filter(
    (r) => r.status === 'offline' || r.status === 'error' || r.status === 'degraded'
  ).length;

  fleet.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    generatedAt: new Date().toISOString(),
    kpis: {
      totalManagedServers: fleet.length,
      onlineOrReadyCount,
      offlineOrErrorCount,
      totalBlueprints: blueprints.length + fivemBlueprints.length,
      linkedPteroProjects,
      totalAdminsWithSandbox: allSandboxes.length,
      totalVpsProvisioned: provisionJobs.length,
      totalVpsCompleted,
      totalVpsFailed,
      connectedDomains: integrations.length,
      totalAllocatedRamMb,
      totalAllocatedDiskMb,
      totalPackagesManaged,
      totalActivePlayers,
      gatewayRequestsTotal: gatewayEvents.length,
      gatewayResolvedPct,
      auditEventsTotal: auditLogs.length,
      auditWarningsOrErrors,
    },
    breakdowns: {
      byLoader: mapToBreakdown(loaderCounts),
      byMachineKind: mapToBreakdown(machineKindCounts),
      byVpsOs: mapToBreakdown(vpsOsCounts),
      byGatewayEventType: mapToBreakdown(gatewayTypeCounts),
      byAuditCategory: mapToBreakdown(auditCatCounts),
    },
    externalTelemetry: telemetry,
    fleet,
  };
}
