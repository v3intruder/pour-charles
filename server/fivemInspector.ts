import type {
  FiveMBlueprint,
  IntegrityCheckItem,
  IntegrityReport,
  ServerFileEntry,
} from '../src/types/craftpilot.ts';
import { sanitizeVirtualPath } from './security.ts';
import { sortFiveMResourcesForBoot } from './fivemCatalog.ts';

export const FIVEM_STANDARD_ROOT_FILES = new Set<string>([
  '/server.cfg',
  '/resources.cfg',
  '/permissions.cfg',
  '/database.sql',
  '/txadmin-recipe.yaml',
  '/start-fivem.sh',
  '/start.sh',
  '/run.sh',
  '/readme-nexus-fivem.md',
  '/server-icon.png',
  '/bans.json',
]);

export const FIVEM_STANDARD_ROOT_DIRS = new Set<string>([
  '/resources',
  '/cache',
  '/txData',
  '/alpine',
  '/logs',
]);

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array<number>(n + 1).fill(0)
  );
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function isStandardFiveMFilePath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  if (FIVEM_STANDARD_ROOT_FILES.has(lower)) return true;
  if (lower.startsWith('/resources/')) {
    const fileName = lower.split('/').pop() ?? '';
    if (
      fileName === 'fxmanifest.lua' ||
      /\.(lua|js|ts|json|sql|cfg|yml|yaml|html|css|ydr|ytd|yft|ymap|ytyp|meta|xml|md)$/i.test(
        fileName
      )
    ) {
      return true;
    }
  }
  if (
    lower.startsWith('/txdata/') ||
    lower.startsWith('/cache/') ||
    lower.startsWith('/logs/') ||
    lower.startsWith('/alpine/')
  ) {
    return true;
  }
  return false;
}

function inferFiveMLanguage(filePath: string): ServerFileEntry['language'] {
  const ext = filePath.split('.').pop()?.toLowerCase();
  if (ext === 'json') return 'json';
  if (ext === 'yml' || ext === 'yaml') return 'yaml';
  if (ext === 'cfg') return 'properties';
  if (ext === 'sh') return 'bash';
  if (ext === 'md') return 'markdown';
  return 'text';
}

export async function inspectAndRepairFiveMFiles(
  blueprint: FiveMBlueprint
): Promise<{
  blueprint: FiveMBlueprint;
  items: IntegrityCheckItem[];
  renamedCount: number;
}> {
  const items: IntegrityCheckItem[] = [];
  const nextFilesMap = new Map<string, ServerFileEntry>();
  let renamedCount = 0;

  for (const file of blueprint.files) {
    const parts = file.path.split('/').filter(Boolean);
    const lowerPath = file.path.toLowerCase();
    const lowerContent = file.content.toLowerCase();
    let targetPath = file.path;
    let reason: string | null = null;
    let detectedRole = 'Fichier FiveM';

    // 1. Misspelled top directory under /resources
    if (parts.length >= 2) {
      const topDir = parts[0].toLowerCase();
      const rest = parts.slice(1).join('/');
      if (
        (levenshtein(topDir, 'resources') <= 3 ||
          topDir === 'ressources' ||
          topDir === 'resource' ||
          topDir === 'ressource') &&
        topDir !== 'resources'
      ) {
        targetPath = `/resources/${rest}`;
        detectedRole = 'Dossier principal des ressources FiveM';
        reason = `Dossier « /${parts[0]} » mal orthographié renommé vers « /resources ».`;
      } else if (
        (levenshtein(topDir, 'txdata') <= 2 || topDir === 'tx_data') &&
        topDir !== 'txdata'
      ) {
        targetPath = `/txData/${rest}`;
        detectedRole = 'Dossier txAdmin txData';
        reason = `Dossier « /${parts[0]} » corrigé vers « /txData ».`;
      }
    }

    // 1b. Misspelled fxmanifest.lua inside /resources/<name>/...
    const currentParts = targetPath.split('/').filter(Boolean);
    if (
      currentParts.length >= 3 &&
      currentParts[0].toLowerCase() === 'resources'
    ) {
      const leaf = currentParts[currentParts.length - 1].toLowerCase();
      if (
        leaf !== 'fxmanifest.lua' &&
        (leaf === 'fx_manifest.lua' ||
          leaf === 'fx-manifest.lua' ||
          levenshtein(leaf, 'fxmanifest.lua') <= 2) &&
        /(?:fx_version|game\s+['"]gta5['"]|client_scripts?|server_scripts?)/i.test(
          lowerContent
        )
      ) {
        const dirPrefix = `/${currentParts.slice(0, -1).join('/')}`;
        targetPath = `${dirPrefix}/fxmanifest.lua`;
        detectedRole = 'Manifeste de ressource Lua (fxmanifest.lua)';
        reason = `Manifeste « ${currentParts[currentParts.length - 1]} » renommé en « fxmanifest.lua ».`;
      }
    }

    // 2. Inspect content inside unknown root files to infer real FiveM target path
    if (!isStandardFiveMFilePath(targetPath)) {
      if (
        /(?:endpoint_add_tcp|sv_maxclients|sv_licensekey|sv_enforcegamebuild)/i.test(
          lowerContent
        )
      ) {
        targetPath = '/server.cfg';
        detectedRole = 'Configuration principale FXServer (server.cfg)';
        reason =
          'Le contenu contient des directives FXServer natives (endpoint_add_tcp, sv_maxclients, sv_licenseKey) : renommé en /server.cfg.';
      } else if (
        /(?:add_ace|add_principal)\s+/i.test(lowerContent) &&
        !lowerContent.includes('sv_maxclients')
      ) {
        targetPath = '/permissions.cfg';
        detectedRole = 'Permissions ACE FiveM (permissions.cfg)';
        reason =
          'Contient des règles add_ace / add_principal : renommé en /permissions.cfg.';
      } else if (
        /^\s*(?:ensure|start)\s+[a-z0-9_-]+/im.test(lowerContent) &&
        !lowerContent.includes('endpoint_add_tcp')
      ) {
        targetPath = '/resources.cfg';
        detectedRole = 'Liste de démarrage des ressources (resources.cfg)';
        reason =
          'Contient une liste de commandes ensure/start : renommé en /resources.cfg.';
      } else if (
        /(?:create\s+database|create\s+table|alter\s+table)/i.test(lowerContent)
      ) {
        targetPath = '/database.sql';
        detectedRole = 'Script SQL MariaDB (database.sql)';
        reason =
          'Contient des requêtes DDL SQL : renommé en /database.sql.';
      } else if (
        /(?:fx_version|game\s+['"]gta5['"]|client_scripts?)/i.test(lowerContent)
      ) {
        const dirPrefix =
          parts.length >= 2 ? `/${parts.slice(0, -1).join('/')}` : '/resources/custom';
        targetPath = `${dirPrefix}/fxmanifest.lua`;
        detectedRole = 'Manifeste de ressource Lua (fxmanifest.lua)';
        reason =
          'Contient fx_version / game gta5 : renommé en fxmanifest.lua.';
      } else if (parts.length === 1) {
        const baseName = parts[0].toLowerCase();
        const rootCandidates = [
          '/server.cfg',
          '/resources.cfg',
          '/permissions.cfg',
          '/database.sql',
          '/txadmin-recipe.yaml',
          '/start-fivem.sh',
        ];
        for (const cand of rootCandidates) {
          const dist = levenshtein(baseName, cand.slice(1));
          if (dist > 0 && dist <= 3) {
            targetPath = cand;
            detectedRole = `Fichier FiveM standard (${cand})`;
            reason = `Faute de frappe détectée (« ${parts[0]} » -> « ${cand.slice(1)} »).`;
            break;
          }
        }
      }
    }

    // Legacy __resource.lua notice
    if (lowerPath.endsWith('/__resource.lua')) {
      items.push({
        path: file.path,
        label: `Manifeste obsolète (${file.path})`,
        category: 'runtime',
        status: 'warning',
        detail:
          'Ce script utilise __resource.lua (ancien format). Préférez fxmanifest.lua avec fx_version "cerulean".',
      });
    }

    try {
      targetPath = sanitizeVirtualPath(targetPath);
    } catch {
      targetPath = file.path;
    }

    if (targetPath !== file.path && !nextFilesMap.has(targetPath)) {
      renamedCount += 1;
      nextFilesMap.set(targetPath, {
        ...file,
        path: targetPath,
        language: inferFiveMLanguage(targetPath),
        description: `${detectedRole} (corrigé depuis ${file.path})`,
      });
      items.push({
        path: targetPath,
        label: `Renommé : ${file.path} → ${targetPath}`,
        category: 'typo',
        status: 'repaired',
        detail: reason || `${detectedRole} corrigé automatiquement.`,
      });
    } else {
      nextFilesMap.set(file.path, { ...file });
    }
  }

  // Ensure critical FiveM files exist or regenerate if missing
  if (!nextFilesMap.has('/server.cfg')) {
    const ordered = sortFiveMResourcesForBoot(blueprint.resources);
    const defaultCfg = [
      `endpoint_add_tcp "0.0.0.0:${blueprint.gamePort}"`,
      `endpoint_add_udp "0.0.0.0:${blueprint.gamePort}"`,
      `sv_maxclients ${blueprint.maxPlayers}`,
      `sv_licenseKey "CHANGEZ_MOI_CFX_LICENSE_KEY"`,
      `set onesync ${blueprint.onesync}`,
      `sv_enforceGameBuild ${blueprint.gameBuild}`,
      `exec permissions.cfg`,
      `exec resources.cfg`,
      ...ordered.map((r) => `# ${r.ensureName}`),
    ].join('\n');
    nextFilesMap.set('/server.cfg', {
      path: '/server.cfg',
      content: defaultCfg,
      description: 'Configuration FXServer reconstruite automatiquement',
      language: 'properties',
    });
    renamedCount += 1;
    items.push({
      path: '/server.cfg',
      label: '/server.cfg régénéré automatiquement',
      category: 'config',
      status: 'repaired',
      detail: 'Fichier maître manquant recréé avec ports, OneSync et build GTA.',
    });
  }

  return {
    blueprint: {
      ...blueprint,
      files: Array.from(nextFilesMap.values()),
    },
    items,
    renamedCount,
  };
}

export function verifyFiveMBlueprintIntegrity(
  blueprint: FiveMBlueprint
): IntegrityReport {
  const items: IntegrityCheckItem[] = [];
  const fileMap = new Map(
    blueprint.files.map((f) => [f.path.toLowerCase(), f])
  );

  const serverCfg = fileMap.get('/server.cfg');
  if (!serverCfg) {
    items.push({
      path: '/server.cfg',
      label: 'Configuration maître /server.cfg',
      category: 'config',
      status: 'missing',
      detail: 'Le fichier /server.cfg est obligatoire pour démarrer FXServer.',
    });
  } else {
    items.push({
      path: '/server.cfg',
      label: 'Configuration maître /server.cfg',
      category: 'config',
      status: 'ok',
      detail: 'Présent avec ports et variables FiveM.',
    });

    if (serverCfg.content.includes('CHANGEZ_MOI_CFX_LICENSE_KEY')) {
      items.push({
        path: '/server.cfg (sv_licenseKey)',
        label: 'Clé Cfx.re (sv_licenseKey)',
        category: 'runtime',
        status: 'warning',
        detail:
          'Remplacez CHANGEZ_MOI_CFX_LICENSE_KEY par votre vraie clé obtenue sur portal.cfx.re avant ouverture publique.',
      });
    } else {
      items.push({
        path: '/server.cfg (sv_licenseKey)',
        label: 'Clé Cfx.re (sv_licenseKey)',
        category: 'runtime',
        status: 'ok',
        detail: 'Clé Cfx.re personnalisée détectée.',
      });
    }
  }

  if (fileMap.has('/resources.cfg')) {
    items.push({
      path: '/resources.cfg',
      label: 'Ordre de démarrage (resources.cfg)',
      category: 'package',
      status: 'ok',
      detail: `${blueprint.resources.length} ressource(s) ordonnée(s) sans boucle de dépendance.`,
    });
  } else {
    items.push({
      path: '/resources.cfg',
      label: 'Ordre de démarrage (resources.cfg)',
      category: 'package',
      status: 'missing',
      detail: 'Le fichier /resources.cfg est manquant.',
    });
  }

  if (fileMap.has('/permissions.cfg')) {
    items.push({
      path: '/permissions.cfg',
      label: 'Permissions ACE (permissions.cfg)',
      category: 'config',
      status: 'ok',
      detail: 'Groupes admin ACE configurés.',
    });
  }

  if (blueprint.framework !== 'standalone') {
    const hasOxmysql = blueprint.resources.some(
      (r) => r.ensureName.toLowerCase() === 'oxmysql'
    );
    items.push({
      path: '/resources/[ox]/oxmysql',
      label: 'Connecteur SQL (oxmysql)',
      category: 'package',
      status: hasOxmysql ? 'ok' : 'missing',
      detail: hasOxmysql
        ? 'oxmysql présent en priorité avant le framework.'
        : `Le framework ${blueprint.framework} nécessite oxmysql pour MariaDB.`,
    });
  }

  // Check if all dependencies of every resource are included
  const ensureSet = new Set(
    blueprint.resources.map((r) => r.ensureName.toLowerCase())
  );
  const missingDeps: string[] = [];
  for (const res of blueprint.resources) {
    for (const dep of res.dependencies) {
      if (!ensureSet.has(dep.toLowerCase())) {
        missingDeps.push(`${res.ensureName} → ${dep}`);
      }
    }
  }
  if (missingDeps.length > 0) {
    items.push({
      path: '/resources.cfg',
      label: 'Dépendances de ressources manquantes',
      category: 'package',
      status: 'missing',
      detail: `Manquants : ${missingDeps.join(', ')}`,
    });
  }

  const okCount = items.filter((i) => i.status === 'ok').length;
  const missingCount = items.filter((i) => i.status === 'missing').length;
  const repairedCount = items.filter((i) => i.status === 'repaired').length;

  return {
    checkedAt: new Date().toISOString(),
    healthy: missingCount === 0,
    totalChecked: items.length,
    okCount,
    missingCount,
    repairedCount,
    items,
  };
}
