import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  FiveMBlueprint,
  NexusMachineKind,
  NexusMachineRecord,
  PersonalSandboxSummary,
  ProjectPterodactylBinding,
  PterodactylConnectionState,
  ServerBlueprint,
  VpsProvisionJob,
} from '../src/types/craftpilot.ts';
import { validateExternalPanelUrl, validateVpsTargetHost } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const SANDBOXES_DIR = path.join(DATA_DIR, 'sandboxes');
const MACHINES_FILE = path.join(DATA_DIR, 'machines.json');
const PROJECT_SECRETS_FILE = path.join(DATA_DIR, 'project-ptero-secrets.json');
const SESSION_SECRET_FILE = path.join(DATA_DIR, '.session-secret');

export interface StoredSandboxFileEntry {
  content: string;
  sizeBytes: number;
  modifiedAt: string;
  source?: string;
}

export interface PersistedAdminSandbox {
  username: string;
  connection: PterodactylConnectionState;
  files: Record<string, StoredSandboxFileEntry>;
  startupVariables: Record<string, string>;
  linkedBlueprintId?: string;
  updatedAt: string;
}

interface EncryptedSecretPayload {
  ivHex: string;
  tagHex: string;
  ciphertextHex: string;
  updatedAt: string;
}

export interface ProjectPteroCredentials {
  panelUrl: string;
  serverId: string;
  apiKey: string;
  serverName?: string;
}

function getVaultEncryptionKey(): Buffer {
  const envSecret = process.env.NEXUS_SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  try {
    const existing = fsSync.readFileSync(SESSION_SECRET_FILE, 'utf8').trim();
    if (existing.length >= 16) {
      return crypto.createHash('sha256').update(existing).digest();
    }
  } catch {
    // Generate persistent secret below
  }
  fsSync.mkdirSync(DATA_DIR, { recursive: true });
  const generated = crypto.randomBytes(32).toString('hex');
  fsSync.writeFileSync(SESSION_SECRET_FILE, generated, { mode: 0o600 });
  return crypto.createHash('sha256').update(generated).digest();
}

function encryptJsonSecret(data: ProjectPteroCredentials): EncryptedSecretPayload {
  const key = getVaultEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(data);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    ivHex: iv.toString('hex'),
    tagHex: tag.toString('hex'),
    ciphertextHex: encrypted.toString('hex'),
    updatedAt: new Date().toISOString(),
  };
}

function decryptJsonSecret(
  payload: EncryptedSecretPayload
): ProjectPteroCredentials | null {
  try {
    const key = getVaultEncryptionKey();
    const iv = Buffer.from(payload.ivHex, 'hex');
    const tag = Buffer.from(payload.tagHex, 'hex');
    const ciphertext = Buffer.from(payload.ciphertextHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString('utf8');
    return JSON.parse(decrypted) as ProjectPteroCredentials;
  } catch {
    return null;
  }
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 8) return '••••';
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

export function sanitizeAdminUsername(raw?: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'admin';
  }
  return cleaned.slice(0, 32);
}

function resolveSafeSandboxFile(username?: string): {
  safeUsername: string;
  filePath: string;
} {
  const safeUsername = sanitizeAdminUsername(username);
  const resolved = path.resolve(SANDBOXES_DIR, `${safeUsername}.json`);
  if (!resolved.startsWith(SANDBOXES_DIR + path.sep)) {
    throw new Error('Chemin de sauvegarde sandbox non autorisé.');
  }
  return { safeUsername, filePath: resolved };
}

export function createDefaultAdminSandbox(
  rawUsername?: string
): PersistedAdminSandbox {
  const safeUsername = sanitizeAdminUsername(rawUsername);
  const now = new Date().toISOString();
  return {
    username: safeUsername,
    connection: {
      mode: 'sandbox',
      connected: true,
      serverId: `mc-test-${safeUsername}`,
      serverName: `Panel de test personnel · @${safeUsername}`,
      powerState: 'offline',
      allocation: `test.${safeUsername}.nexus.local:25565`,
      memoryLimitMb: 8192,
      diskLimitMb: 25600,
      cpuLimitPct: 400,
    },
    files: {
      '/server.properties': {
        content: `# Panel de test personnel Nexus (@${safeUsername})\nserver-port=25565\nmotd=Serveur de test @${safeUsername}\n`,
        sizeBytes: 85,
        modifiedAt: now,
        source: 'initial',
      },
    },
    startupVariables: {
      MINECRAFT_VERSION: '1.21.1',
      SERVER_JARFILE: 'server.jar',
    },
    updatedAt: now,
  };
}

export async function loadAdminSandbox(
  rawUsername?: string
): Promise<PersistedAdminSandbox> {
  await fs.mkdir(SANDBOXES_DIR, { recursive: true, mode: 0o700 });
  const { safeUsername, filePath } = resolveSafeSandboxFile(rawUsername);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as PersistedAdminSandbox;
    if (parsed && parsed.connection && parsed.files) {
      return {
        ...parsed,
        username: safeUsername,
      };
    }
  } catch {
    // Initialize fresh personal sandbox file
  }
  const fresh = createDefaultAdminSandbox(safeUsername);
  await fs.writeFile(filePath, JSON.stringify(fresh, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return fresh;
}

export async function saveAdminSandbox(
  sandbox: PersistedAdminSandbox
): Promise<PersistedAdminSandbox> {
  await fs.mkdir(SANDBOXES_DIR, { recursive: true, mode: 0o700 });
  const { safeUsername, filePath } = resolveSafeSandboxFile(sandbox.username);
  const next: PersistedAdminSandbox = {
    ...sandbox,
    username: safeUsername,
    updatedAt: new Date().toISOString(),
  };
  await fs.writeFile(filePath, JSON.stringify(next, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return next;
}

export async function resetAdminSandbox(
  rawUsername?: string
): Promise<PersistedAdminSandbox> {
  const fresh = createDefaultAdminSandbox(rawUsername);
  return saveAdminSandbox(fresh);
}

export function summarizeSandbox(
  sandbox: PersistedAdminSandbox
): PersonalSandboxSummary {
  return {
    username: sandbox.username,
    serverId: sandbox.connection.serverId ?? `mc-test-${sandbox.username}`,
    serverName:
      sandbox.connection.serverName ??
      `Panel de test personnel · @${sandbox.username}`,
    allocation:
      sandbox.connection.allocation ?? `test.${sandbox.username}.nexus.local:25565`,
    powerState: sandbox.connection.powerState,
    memoryLimitMb: sandbox.connection.memoryLimitMb,
    diskLimitMb: sandbox.connection.diskLimitMb,
    cpuLimitPct: sandbox.connection.cpuLimitPct,
    fileCount: Object.keys(sandbox.files ?? {}).length,
    updatedAt: sandbox.updatedAt,
    linkedBlueprintId: sandbox.linkedBlueprintId,
  };
}

export async function listAllAdminSandboxes(): Promise<PersonalSandboxSummary[]> {
  try {
    await fs.mkdir(SANDBOXES_DIR, { recursive: true });
    const entries = await fs.readdir(SANDBOXES_DIR, { withFileTypes: true });
    const results: PersonalSandboxSummary[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const username = entry.name.slice(0, -'.json'.length);
      try {
        const sb = await loadAdminSandbox(username);
        results.push(summarizeSandbox(sb));
      } catch {
        // Ignore malformed sandbox file
      }
    }
    return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

async function readSecretVault(): Promise<Record<string, EncryptedSecretPayload>> {
  try {
    const raw = await fs.readFile(PROJECT_SECRETS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, EncryptedSecretPayload>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeSecretVault(
  vault: Record<string, EncryptedSecretPayload>
): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(PROJECT_SECRETS_FILE, JSON.stringify(vault, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

export async function saveProjectPteroSecret(params: {
  blueprintId: string;
  panelUrl: string;
  serverId: string;
  apiKey: string;
  serverName?: string;
}): Promise<ProjectPterodactylBinding> {
  const cleanId = params.blueprintId.trim();
  if (!cleanId) {
    throw new Error('Identifiant du projet manquant.');
  }
  const vault = await readSecretVault();
  vault[cleanId] = encryptJsonSecret({
    panelUrl: params.panelUrl,
    serverId: params.serverId,
    apiKey: params.apiKey,
    serverName: params.serverName,
  });
  await writeSecretVault(vault);
  return {
    targetType: 'linked_panel',
    panelUrl: params.panelUrl,
    serverId: params.serverId,
    serverName: params.serverName,
    keyHint: maskApiKey(params.apiKey),
    hasApiKey: true,
    linkedAt: new Date().toISOString(),
  };
}

export async function getProjectPteroSecret(
  blueprintId: string
): Promise<ProjectPteroCredentials | null> {
  const vault = await readSecretVault();
  const entry = vault[blueprintId];
  if (!entry) return null;
  return decryptJsonSecret(entry);
}

export async function deleteProjectPteroSecret(
  blueprintId: string
): Promise<void> {
  const vault = await readSecretVault();
  if (blueprintId in vault) {
    delete vault[blueprintId];
    await writeSecretVault(vault);
  }
}

export async function listManualMachines(): Promise<NexusMachineRecord[]> {
  try {
    const raw = await fs.readFile(MACHINES_FILE, 'utf8');
    const parsed = JSON.parse(raw) as NexusMachineRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function addManualMachine(params: {
  label: string;
  kind: NexusMachineKind;
  hostOrUrl: string;
  osOrRuntime?: string;
  sshUser?: string;
  sshPort?: number;
  serverId?: string;
  notes?: string;
}): Promise<NexusMachineRecord> {
  const label = params.label.trim();
  if (label.length < 2 || label.length > 80) {
    throw new Error('Le nom de la machine doit contenir entre 2 et 80 caractères.');
  }

  let normalizedHostOrUrl = params.hostOrUrl.trim();
  let panelUrl: string | undefined;
  if (
    params.kind === 'pterodactyl_panel' ||
    params.kind === 'pterodactyl_server'
  ) {
    const validated = await validateExternalPanelUrl(normalizedHostOrUrl);
    normalizedHostOrUrl =
      validated.origin + validated.pathname.replace(/\/+$/, '');
    panelUrl = normalizedHostOrUrl;
  } else if (params.kind === 'vps_ssh') {
    normalizedHostOrUrl = await validateVpsTargetHost(normalizedHostOrUrl, {
      allowTestPlaceholder: true,
    });
  } else {
    throw new Error('Type de machine non valide pour ajout manuel.');
  }

  const sshPort =
    typeof params.sshPort === 'number' &&
    params.sshPort >= 1 &&
    params.sshPort <= 65535
      ? params.sshPort
      : params.kind === 'vps_ssh'
        ? 22
        : undefined;

  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  const existing = await listManualMachines();
  const now = new Date().toISOString();
  const record: NexusMachineRecord = {
    id: `machine-${crypto.randomUUID().slice(0, 8)}`,
    label,
    kind: params.kind,
    hostOrUrl: normalizedHostOrUrl,
    osOrRuntime: params.osOrRuntime?.trim().slice(0, 80) || undefined,
    sshUser: params.sshUser?.trim().slice(0, 40) || undefined,
    sshPort,
    panelUrl,
    serverId: params.serverId?.trim().slice(0, 64) || undefined,
    linkedProjectIds: [],
    status: 'ready',
    source: 'manual',
    notes: params.notes?.trim().slice(0, 240) || undefined,
    createdAt: now,
    updatedAt: now,
  };

  existing.unshift(record);
  await fs.writeFile(
    MACHINES_FILE,
    JSON.stringify(existing.slice(0, 100), null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
  return record;
}

export async function deleteManualMachine(id: string): Promise<void> {
  const existing = await listManualMachines();
  const filtered = existing.filter((m) => m.id !== id);
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  await fs.writeFile(MACHINES_FILE, JSON.stringify(filtered, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

export async function buildFullMachineInventory(params: {
  currentUsername: string;
  projects: ServerBlueprint[];
  fivemProjects?: FiveMBlueprint[];
  provisionJobs: VpsProvisionJob[];
}): Promise<{
  personalSandbox: PersonalSandboxSummary;
  allSandboxes: PersonalSandboxSummary[];
  machines: NexusMachineRecord[];
}> {
  const currentSandbox = summarizeSandbox(
    await loadAdminSandbox(params.currentUsername)
  );
  const allSandboxes = await listAllAdminSandboxes();
  const manualMachines = await listManualMachines();
  const fivemProjects = params.fivemProjects ?? [];

  const machines: NexusMachineRecord[] = [];

  // 1. Per-admin personal test servers
  for (const sb of allSandboxes) {
    const linked = [
      ...params.projects
        .filter(
          (p) =>
            !p.pterodactylBinding ||
            p.pterodactylBinding.targetType === 'personal_sandbox'
        )
        .map((p) => p.id),
      ...fivemProjects
        .filter(
          (p) =>
            !p.pterodactylBinding ||
            p.pterodactylBinding.targetType === 'personal_sandbox'
        )
        .map((p) => p.id),
    ];
    machines.push({
      id: `sandbox-${sb.username}`,
      label: sb.serverName,
      kind: 'personal_sandbox',
      hostOrUrl: sb.allocation,
      osOrRuntime: `Java / FXServer Sandbox (${sb.fileCount} fichiers)`,
      serverId: sb.serverId,
      ownerUsername: sb.username,
      linkedProjectIds: sb.username === currentSandbox.username ? linked : [],
      status: sb.powerState === 'running' ? 'connected' : 'ready',
      source: 'personal_sandbox',
      notes: `Panel de test personnel sauvegardé dans .data/sandboxes/${sb.username}.json`,
      createdAt: sb.updatedAt,
      updatedAt: sb.updatedAt,
    });
  }

  // 2. Provisioned VPS machines (Pterodactyl Auto-Install)
  for (const job of params.provisionJobs) {
    machines.push({
      id: `vps-${job.id}`,
      label: job.vpsLabel,
      kind: 'vps_ssh',
      hostOrUrl: job.ipAddress,
      osOrRuntime: `${job.machineType} · ${job.installScope}`,
      sshUser: job.sshUser,
      sshPort: job.sshPort,
      panelUrl: job.clientCredentials?.panelUrl,
      linkedProjectIds: [],
      status:
        job.status === 'completed'
          ? 'provisioned'
          : job.status === 'running'
            ? 'connected'
            : 'offline',
      source: 'vps_provision',
      notes: job.clientCredentials?.panelUrl
        ? `Panel installé : ${job.clientCredentials.panelUrl}`
        : `Mode : ${job.executionMode}`,
      createdAt: job.createdAt,
      updatedAt: job.completedAt ?? job.createdAt,
    });
  }

  // 3. Pterodactyl panels / servers linked directly to projects (Minecraft & FiveM)
  const seenPanelKeys = new Set<string>();
  const allLinkedCandidates: Array<{
    id: string;
    name: string;
    subtitle: string;
    createdAt: string;
    pterodactylBinding?: ProjectPterodactylBinding;
  }> = [
    ...params.projects.map((p) => ({
      id: p.id,
      name: p.name,
      subtitle: `${p.loader} ${p.mcVersion}`,
      createdAt: p.createdAt,
      pterodactylBinding: p.pterodactylBinding,
    })),
    ...fivemProjects.map((f) => ({
      id: f.id,
      name: f.name,
      subtitle: `FiveM ${f.framework.toUpperCase()} Build ${f.gameBuild}`,
      createdAt: f.createdAt,
      pterodactylBinding: f.pterodactylBinding,
    })),
  ];

  for (const proj of allLinkedCandidates) {
    const binding = proj.pterodactylBinding;
    if (
      binding?.targetType === 'linked_panel' &&
      binding.panelUrl &&
      binding.serverId
    ) {
      const key = `${binding.panelUrl.toLowerCase()}#${binding.serverId.toLowerCase()}`;
      if (seenPanelKeys.has(key)) {
        const existing = machines.find(
          (m) =>
            m.panelUrl?.toLowerCase() === binding.panelUrl?.toLowerCase() &&
            m.serverId?.toLowerCase() === binding.serverId?.toLowerCase()
        );
        if (existing && !existing.linkedProjectIds.includes(proj.id)) {
          existing.linkedProjectIds.push(proj.id);
        }
        continue;
      }
      seenPanelKeys.add(key);
      machines.push({
        id: `ptero-${proj.id}`,
        label: binding.serverName || `${proj.name} (${binding.serverId})`,
        kind: 'pterodactyl_server',
        hostOrUrl: binding.panelUrl,
        panelUrl: binding.panelUrl,
        serverId: binding.serverId,
        osOrRuntime: `Pterodactyl API (${binding.keyHint || 'clé sauvegardée'})`,
        linkedProjectIds: [proj.id],
        status: 'ready',
        source: 'project_panel',
        notes: `Lié au projet ${proj.name} (${proj.subtitle})`,
        createdAt: binding.linkedAt ?? proj.createdAt,
        updatedAt: binding.lastDeployedAt ?? binding.linkedAt ?? proj.createdAt,
      });
    }
  }

  // 4. Manually registered machines/panels
  for (const m of manualMachines) {
    machines.push(m);
  }

  return {
    personalSandbox: currentSandbox,
    allSandboxes,
    machines,
  };
}
