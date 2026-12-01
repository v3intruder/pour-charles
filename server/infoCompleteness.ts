import type {
  CompletenessCheckItem,
  CompletenessReport,
  FiveMBlueprint,
  ServerBlueprint,
} from '../src/types/craftpilot.ts';
import { getAdminAuthStatus } from './adminAuth.ts';
import { listSupportTickets } from './customerSupport.ts';
import { readEnterpriseTelemetry } from './enterpriseStats.ts';
import { inspectAndRepairBlueprintFiles } from './fileInspector.ts';
import { generateFiveMServerFiles } from './fivemCatalog.ts';
import { inspectAndRepairFiveMFiles } from './fivemInspector.ts';
import { listFiveMBlueprints, saveFiveMBlueprint } from './fivemStorage.ts';
import { listIntegrations } from './nexusGateway.ts';
import { resolveOfficialServerJar } from './serverJar.ts';
import { listStackJobs } from './stackInstaller.ts';
import { listBlueprints, saveBlueprint } from './storage.ts';
import { listProvisionJobs } from './vpsProvisioner.ts';
import { listManualMachines } from './workspacePersistence.ts';

export async function runEnterpriseCompletenessAudit(params?: {
  authHeader?: string;
}): Promise<CompletenessReport> {
  const [
    blueprints,
    fivemBlueprints,
    provisionJobs,
    stackJobs,
    manualMachines,
    integrations,
    telemetry,
    tickets,
    authStatus,
  ] = await Promise.all([
    listBlueprints(),
    listFiveMBlueprints(),
    listProvisionJobs(),
    listStackJobs(),
    listManualMachines(),
    listIntegrations(),
    readEnterpriseTelemetry(),
    listSupportTickets(),
    getAdminAuthStatus(params?.authHeader),
  ]);

  const items: CompletenessCheckItem[] = [];
  let totalChecks = 0;
  let passedCount = 0;

  const recordPass = () => {
    totalChecks += 1;
    passedCount += 1;
  };
  const recordMissing = (item: CompletenessCheckItem) => {
    totalChecks += 1;
    items.push(item);
  };

  // 1. Security & API readiness
  if (!process.env.GEMINI_API_KEY?.trim()) {
    recordMissing({
      id: 'sec-gemini-key',
      domain: 'Sécurité & API',
      title: 'Clé IA serveur absente',
      detail:
        'La variable GEMINI_API_KEY n’est pas définie dans l’environnement serveur : les diagnostics IA et l’architecte automatique sont limités.',
      severity: 'critical',
      missingFields: ['GEMINI_API_KEY (Settings > Secrets)'],
      targetTab: 'assistant',
    });
  } else {
    recordPass();
  }

  if (authStatus.needsSetup) {
    recordMissing({
      id: 'sec-admin-setup',
      domain: 'Sécurité & API',
      title: 'Mot de passe administrateur initial non défini',
      detail: 'Définissez un mot de passe maître administrateur pour sécuriser Nexus.',
      severity: 'critical',
      missingFields: ['Mot de passe administrateur'],
      targetTab: 'account',
    });
  } else {
    recordPass();
  }

  if (integrations.length === 0) {
    recordMissing({
      id: 'api-no-domain',
      domain: 'Sécurité & API',
      title: 'Aucun site web ou domaine connecté à la passerelle API',
      detail:
        'Créez une clé API dédiée pour relier votre site vitrine, boutique client ou espace membre à Nexus.',
      severity: 'warning',
      missingFields: ['Domaine autorisé (CORS)', 'Clé API Nexus'],
      targetTab: 'api-gateway',
    });
  } else {
    recordPass();
  }

  if (!process.env.NEXUS_PROVISION_API_KEY?.trim()) {
    recordMissing({
      id: 'api-webhook-ephemeral',
      domain: 'Sécurité & API',
      title: 'Clé webhook VPS permanente non fixée dans l’environnement',
      detail:
        'Une clé temporaire fonctionne en aperçu, mais pour la production définissez NEXUS_PROVISION_API_KEY ou utilisez une clé de la passerelle API.',
      severity: 'info',
      missingFields: ['NEXUS_PROVISION_API_KEY (optionnel si clé passerelle utilisée)'],
      targetTab: 'ptero-provision',
    });
  } else {
    recordPass();
  }

  // 2. Minecraft projects checks
  for (const bp of blueprints) {
    const filePaths = new Set(bp.files.map((f) => f.path.toLowerCase()));
    const missingProjectFiles: string[] = [];
    if (!filePaths.has('/eula.txt')) missingProjectFiles.push('eula.txt');
    if (!filePaths.has('/server.properties'))
      missingProjectFiles.push('server.properties');
    if (!bp.serverJar?.downloadUrl) missingProjectFiles.push('server.jar officiel');

    if (missingProjectFiles.length > 0) {
      recordMissing({
        id: `mc-files-${bp.id}`,
        domain: 'Serveurs Minecraft',
        title: `Fichiers critiques manquants sur « ${bp.name} »`,
        detail: `Des fichiers indispensables au démarrage Pterodactyl manquent ou doivent être régénérés.`,
        severity: 'critical',
        missingFields: missingProjectFiles,
        targetTab: 'files',
        blueprintId: bp.id,
        autoFixKey: !bp.serverJar?.downloadUrl
          ? 'blueprint_jar'
          : 'blueprint_files',
      });
    } else {
      recordPass();
    }

    if (
      (bp.loader === 'forge' || bp.loader === 'neoforge') &&
      bp.recommendedRamMb < 3072
    ) {
      recordMissing({
        id: `mc-ram-${bp.id}`,
        domain: 'Serveurs Minecraft',
        title: `RAM potentiellement insuffisante sur « ${bp.name} »`,
        detail: `Ce serveur ${bp.loader} est configuré à ${bp.recommendedRamMb} Mo. Pour éviter les crashs OutOfMemory, 4096 Mo minimum sont recommandés.`,
        severity: 'warning',
        missingFields: ['Allocation RAM recommandée (>= 4096 Mo)'],
        targetTab: 'architect',
        blueprintId: bp.id,
      });
    } else {
      recordPass();
    }

    if (
      !bp.pterodactylBinding ||
      bp.pterodactylBinding.targetType !== 'linked_panel'
    ) {
      recordMissing({
        id: `mc-ptero-${bp.id}`,
        domain: 'Serveurs Minecraft',
        title: `Projet « ${bp.name} » non lié à un panel Pterodactyl`,
        detail:
          'Ce projet utilise actuellement votre panel de test personnel. Associez son URL Pterodactyl, son ID serveur et sa clé API quand il sera en production.',
        severity: 'info',
        missingFields: ['URL Panel Pterodactyl', 'Server ID', 'Clé API Client'],
        targetTab: 'inventory',
        blueprintId: bp.id,
      });
    } else {
      recordPass();
    }
  }

  // 2B. FiveM projects checks
  for (const fv of fivemBlueprints) {
    const fileMap = new Map(fv.files.map((f) => [f.path.toLowerCase(), f]));
    const missingFiveMFields: string[] = [];
    if (!fileMap.has('/server.cfg')) missingFiveMFields.push('/server.cfg');
    if (!fileMap.has('/resources.cfg')) missingFiveMFields.push('/resources.cfg');
    if (
      fv.framework !== 'standalone' &&
      !fv.resources.some((r) => r.ensureName.toLowerCase() === 'oxmysql')
    ) {
      missingFiveMFields.push('oxmysql');
    }

    if (missingFiveMFields.length > 0) {
      recordMissing({
        id: `fv-files-${fv.id}`,
        domain: 'Serveurs FiveM',
        title: `Fichiers ou connecteur SQL manquants sur FiveM « ${fv.name} »`,
        detail:
          'Des éléments essentiels au démarrage FXServer manquent ou doivent être régénérés.',
        severity: 'critical',
        missingFields: missingFiveMFields,
        targetTab: 'fivem-files',
        blueprintId: fv.id,
        autoFixKey: 'fivem_files',
      });
    } else {
      recordPass();
    }

    const serverCfg = fileMap.get('/server.cfg');
    if (serverCfg && serverCfg.content.includes('CHANGEZ_MOI_CFX_LICENSE_KEY')) {
      recordMissing({
        id: `fv-license-${fv.id}`,
        domain: 'Serveurs FiveM',
        title: `Clé de licence Cfx.re à renseigner sur « ${fv.name} »`,
        detail:
          'Remplacez CHANGEZ_MOI_CFX_LICENSE_KEY par votre sv_licenseKey obtenue sur portal.cfx.re avant ouverture publique.',
        severity: 'warning',
        missingFields: ['sv_licenseKey (portal.cfx.re)'],
        targetTab: 'fivem-files',
        blueprintId: fv.id,
      });
    } else {
      recordPass();
    }

    if (fv.maxPlayers > 48 && fv.onesync !== 'on') {
      recordMissing({
        id: `fv-onesync-${fv.id}`,
        domain: 'Serveurs FiveM',
        title: `OneSync désactivé sur « ${fv.name} » (${fv.maxPlayers} slots)`,
        detail:
          'Au-delà de 48 joueurs, OneSync Infinity (set onesync on) est obligatoire sur FXServer.',
        severity: 'warning',
        missingFields: ['set onesync on'],
        targetTab: 'fivem-architect',
        blueprintId: fv.id,
      });
    } else {
      recordPass();
    }

    if (
      !fv.pterodactylBinding ||
      fv.pterodactylBinding.targetType !== 'linked_panel'
    ) {
      recordMissing({
        id: `fv-ptero-${fv.id}`,
        domain: 'Serveurs FiveM',
        title: `Serveur FiveM « ${fv.name} » non lié à un panel Pterodactyl`,
        detail:
          'Ce projet FiveM utilise actuellement votre panel de test personnel. Associez un serveur Pterodactyl dès qu’il passe en production.',
        severity: 'info',
        missingFields: ['URL Panel Pterodactyl', 'Server ID', 'Clé API Client'],
        targetTab: 'inventory',
        blueprintId: fv.id,
      });
    } else {
      recordPass();
    }
  }

  // 3. VPS & Machines checks
  for (const job of provisionJobs) {
    if (job.status === 'failed') {
      recordMissing({
        id: `vps-failed-${job.id}`,
        domain: 'VPS & Machines',
        title: `Échec d’installation Pterodactyl sur ${job.vpsLabel}`,
        detail: job.errorMessage || 'Le provisioning SSH ou webhook a échoué.',
        severity: 'critical',
        missingFields: ['Accès SSH valide ou relance de l’installation'],
        targetTab: 'ptero-provision',
      });
    } else {
      recordPass();
    }

    if (
      job.status === 'completed' &&
      job.clientCredentials &&
      !job.clientCredentials.panelUrl.startsWith('https://')
    ) {
      recordMissing({
        id: `vps-ssl-${job.id}`,
        domain: 'VPS & Machines',
        title: `Panel VPS sans domaine HTTPS (${job.vpsLabel})`,
        detail:
          'Le panel pointe sur une IP sans domaine SSL. Ajoutez un sous-domaine DNS et activez Nginx + Certbot HTTPS.',
        severity: 'warning',
        missingFields: ['Nom de domaine HTTPS (ex: panel.votreentreprise.fr)'],
        targetTab: 'ptero-provision',
      });
    }
  }

  for (const sJob of stackJobs) {
    if (sJob.status === 'failed') {
      recordMissing({
        id: `stack-failed-${sJob.id}`,
        domain: 'VPS & Machines',
        title: `Échec installation multi-stacks sur ${sJob.vpsLabel}`,
        detail: sJob.errorMessage || 'Une erreur s’est produite lors du déploiement.',
        severity: 'critical',
        missingFields: ['Vérifier identifiants SSH et connectivité VPS'],
        targetTab: 'ptero-provision',
      });
    } else {
      recordPass();
    }
  }

  for (const machine of manualMachines) {
    const missingMachineFields: string[] = [];
    if (!machine.osOrRuntime) missingMachineFields.push('OS / Runtime');
    if (machine.kind === 'vps_ssh' && !machine.sshUser)
      missingMachineFields.push('Utilisateur SSH');
    if (machine.kind === 'pterodactyl_server' && !machine.serverId)
      missingMachineFields.push('Server ID Pterodactyl');

    if (missingMachineFields.length > 0) {
      recordMissing({
        id: `machine-meta-${machine.id}`,
        domain: 'VPS & Machines',
        title: `Informations incomplètes sur la machine « ${machine.label} »`,
        detail:
          'Complétez les métadonnées pour faciliter l’automatisation et le diagnostic Nexus.',
        severity: 'warning',
        missingFields: missingMachineFields,
        targetTab: 'inventory',
      });
    } else {
      recordPass();
    }
  }

  // 4. Enterprise Telemetry checks
  const hasBusinessMetrics =
    telemetry.business.activeClients !== undefined ||
    telemetry.business.monthlyRevenue !== undefined;
  if (!hasBusinessMetrics) {
    recordMissing({
      id: 'tel-business-missing',
      domain: 'Télémétrie Entreprise',
      title: 'Données clients & facturation non encore connectées',
      detail:
        'Connectez votre site ou saisissez vos chiffres sur /api/nexus/v1/telemetry pour suivre clients, abonnements et revenus mensuels.',
      severity: 'info',
      missingFields: ['clients actifs', 'abonnements', 'revenus mensuels'],
      targetTab: 'stats',
    });
  } else {
    recordPass();
  }

  for (const node of telemetry.nodes) {
    if (node.status === 'offline' || node.status === 'degraded') {
      recordMissing({
        id: `tel-node-down-${node.id}`,
        domain: 'Télémétrie Entreprise',
        title: `Nœud externe en alerte : ${node.name} (${node.status})`,
        detail: `Le nœud ${node.host} signale un état ${node.status}. Vérifiez la charge et les services.`,
        severity: node.status === 'offline' ? 'critical' : 'warning',
        missingFields: ['Diagnostic infrastructure / relance service'],
        targetTab: 'stats',
      });
    } else if (node.cpuPct !== undefined && node.cpuPct >= 85) {
      recordMissing({
        id: `tel-node-cpu-${node.id}`,
        domain: 'Télémétrie Entreprise',
        title: `Charge CPU élevée sur ${node.name} (${node.cpuPct}%)`,
        detail: `Surcharge détectée sur ${node.host}. Envisagez une migration ou optimisation.`,
        severity: 'warning',
        missingFields: ['Vérification processus / montée en gamme'],
        targetTab: 'stats',
      });
    } else if (node.tps !== undefined && node.tps < 17) {
      recordMissing({
        id: `tel-node-tps-${node.id}`,
        domain: 'Télémétrie Entreprise',
        title: `TPS dégradés sur ${node.name} (${node.tps} TPS)`,
        detail: 'Risque de lag joueurs important.',
        severity: 'warning',
        missingFields: ['Analyse Spark / optimisation ticks'],
        targetTab: 'stats',
      });
    } else {
      recordPass();
    }
  }

  // 5. Customer Service checks
  for (const tkt of tickets) {
    if (tkt.status === 'nouveau') {
      recordMissing({
        id: `sav-unanswered-${tkt.id}`,
        domain: 'Service Client',
        title: `Ticket client sans réponse : ${tkt.ticketNumber} (${tkt.clientName})`,
        detail: `Objet : « ${tkt.subject} » — En attente d’analyse ou de réponse.`,
        severity:
          tkt.priority === 'urgente' || tkt.priority === 'haute'
            ? 'critical'
            : 'warning',
        missingFields: ['Réponse support / triage Nexus IA'],
        targetTab: 'support',
      });
    } else if (
      tkt.status !== 'resolu' &&
      tkt.aiTriage &&
      tkt.aiTriage.missingClientInfo.length > 0
    ) {
      recordMissing({
        id: `sav-missing-info-${tkt.id}`,
        domain: 'Service Client',
        title: `Infos client manquantes sur le ticket ${tkt.ticketNumber}`,
        detail: `Le client ${tkt.clientName} n’a pas encore fourni certains éléments nécessaires au diagnostic.`,
        severity: 'info',
        missingFields: tkt.aiTriage.missingClientInfo,
        targetTab: 'support',
      });
    } else {
      recordPass();
    }
  }

  const missingCount = items.length;
  const criticalCount = items.filter((i) => i.severity === 'critical').length;
  const warningCount = items.filter((i) => i.severity === 'warning').length;
  const scorePct =
    totalChecks > 0 ? Math.round((passedCount / totalChecks) * 100) : 100;

  const severityOrder: Record<CompletenessCheckItem['severity'], number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  items.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    checkedAt: new Date().toISOString(),
    scorePct,
    totalChecks,
    passedCount,
    missingCount,
    criticalCount,
    warningCount,
    items,
  };
}

export async function applyCompletenessAutoFix(params: {
  blueprintId: string;
  autoFixKey: 'blueprint_files' | 'blueprint_jar' | 'fivem_files';
}): Promise<ServerBlueprint | FiveMBlueprint> {
  if (params.autoFixKey === 'fivem_files') {
    const fivemList = await listFiveMBlueprints();
    const fv = fivemList.find((b) => b.id === params.blueprintId);
    if (!fv) {
      throw new Error('Projet FiveM introuvable pour réparation automatique.');
    }
    const generated = generateFiveMServerFiles({
      name: fv.name,
      summary: fv.summary,
      framework: fv.framework,
      gameBuild: fv.gameBuild,
      maxPlayers: fv.maxPlayers,
      onesync: fv.onesync,
      locale: fv.locale,
      gamePort: fv.gamePort,
      txAdminPort: fv.txAdminPort,
      resources: fv.resources,
      artifact: fv.artifact,
    });
    const existingByPath = new Map(fv.files.map((f) => [f.path.toLowerCase(), f]));
    const mergedFiles = [...fv.files];
    for (const g of generated) {
      if (!existingByPath.has(g.path.toLowerCase())) {
        mergedFiles.push(g);
      }
    }
    const repaired = await inspectAndRepairFiveMFiles({
      ...fv,
      files: mergedFiles,
    });
    await saveFiveMBlueprint(repaired.blueprint);
    return repaired.blueprint;
  }

  const blueprints = await listBlueprints();
  const bp = blueprints.find((b) => b.id === params.blueprintId);
  if (!bp) {
    throw new Error('Projet serveur introuvable pour réparation automatique.');
  }

  let updated = { ...bp };
  if (params.autoFixKey === 'blueprint_jar' || !updated.serverJar?.downloadUrl) {
    const jar = await resolveOfficialServerJar(updated.loader, updated.mcVersion);
    updated.serverJar = jar;
  }

  const repaired = await inspectAndRepairBlueprintFiles(updated);
  updated = repaired.blueprint;
  await saveBlueprint(updated);
  return updated;
}
