import type {
  IntegrityCheckItem,
  MinecraftLoader,
  ServerBlueprint,
  ServerFileEntry,
} from '../src/types/craftpilot.ts';
import {
  inspectUnknownServerEntriesWithAi,
  type UnknownEntryInspectionDecision,
  type UnknownEntryInspectionInput,
} from './geminiArchitect.ts';
import { sanitizeVirtualPath } from './security.ts';

export const STANDARD_ROOT_FILES = new Set<string>([
  '/server.jar',
  '/server.properties',
  '/eula.txt',
  '/ops.json',
  '/whitelist.json',
  '/banned-ips.json',
  '/banned-players.json',
  '/usercache.json',
  '/usernamecache.json',
  '/bukkit.yml',
  '/spigot.yml',
  '/commands.yml',
  '/permissions.yml',
  '/help.yml',
  '/wepif.yml',
  '/paper.yml',
  '/purpur.yml',
  '/pufferfish.yml',
  '/run.sh',
  '/run.bat',
  '/start.sh',
  '/user_jvm_args.txt',
  '/forge-auto-install.txt',
  '/server_starter.conf',
  '/server_starter.log',
  '/server-icon.png',
  '/readme-nexus.md',
  '/client-checklist.json',
  '/install-pterodactyl.sh',
]);

export const STANDARD_ROOT_DIRS = new Set<string>([
  '/mods',
  '/plugins',
  '/config',
  '/defaultconfigs',
  '/world',
  '/world_nether',
  '/world_the_end',
  '/logs',
  '/crash-reports',
  '/libraries',
  '/versions',
  '/cache',
  '/.cache',
  '/modpacks',
  '/datapacks',
  '/kubejs',
  '/scripts',
  '/saves',
  '/backups',
  '/local',
]);

const TEXT_INSPECTABLE_EXTENSIONS = new Set<string>([
  '.properties',
  '.proprties',
  '.propertie',
  '.txt',
  '.tx',
  '.yml',
  '.yaml',
  '.json',
  '.jsn',
  '.json5',
  '.toml',
  '.conf',
  '.cfg',
  '.ini',
  '.sh',
  '.bat',
  '.md',
  '.mcmeta',
  '.log',
]);

export function isTextInspectableFilename(filename: string): boolean {
  const lower = filename.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx < 0) return true; // extensionless files could be misspelled configs
  const ext = lower.slice(dotIdx);
  return TEXT_INSPECTABLE_EXTENSIONS.has(ext);
}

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

export function isKnownServerEntry(params: {
  path: string;
  isFile: boolean;
  blueprint: ServerBlueprint;
}): boolean {
  const lower = params.path.toLowerCase();
  const bpFilePaths = new Set(
    params.blueprint.files.map((f) => f.path.toLowerCase())
  );
  const bpPkgPaths = new Set(
    params.blueprint.packages.map((p) =>
      `${p.targetDirectory}/${p.filename}`.toLowerCase()
    )
  );

  if (bpFilePaths.has(lower) || bpPkgPaths.has(lower)) {
    return true;
  }

  if (!params.isFile) {
    if (STANDARD_ROOT_DIRS.has(lower)) return true;
    if (
      lower === '/world/datapacks' ||
      lower === '/world/region' ||
      lower === '/world/data' ||
      lower === '/world/playerdata' ||
      lower === '/world/poi' ||
      lower === '/world/entities' ||
      lower === '/world/stats' ||
      lower === '/world/advancements' ||
      lower === '/world/dim1' ||
      lower === '/world/dim-1' ||
      lower.startsWith('/plugins/') ||
      lower.startsWith('/config/') ||
      lower.startsWith('/libraries/') ||
      lower.startsWith('/versions/')
    ) {
      return true;
    }
    return false;
  }

  if (STANDARD_ROOT_FILES.has(lower)) return true;

  // Forge/NeoForge installer jars placed deliberately at root
  const baseName = lower.split('/').pop() ?? '';
  if (
    params.blueprint.serverJar?.installerFilename &&
    baseName === params.blueprint.serverJar.installerFilename.toLowerCase()
  ) {
    return true;
  }
  if (/^(?:forge|neoforge)-.*-installer\.jar$/i.test(baseName)) {
    return true;
  }

  // Known subdirectories
  if (lower.startsWith('/mods/') && lower.endsWith('.jar')) return true;
  if (
    lower.startsWith('/plugins/') &&
    (lower.endsWith('.jar') ||
      lower.endsWith('.yml') ||
      lower.endsWith('.yaml') ||
      lower.endsWith('.json') ||
      lower.endsWith('.toml') ||
      lower.endsWith('.db') ||
      lower.endsWith('.sqlite'))
  ) {
    return true;
  }
  if (
    (lower.startsWith('/config/') || lower.startsWith('/defaultconfigs/')) &&
    /\.(yml|yaml|toml|json|json5|conf|cfg|properties|txt)$/i.test(lower)
  ) {
    return true;
  }
  if (
    lower.startsWith('/world/datapacks/') &&
    (lower.endsWith('.zip') || lower.endsWith('.mcmeta'))
  ) {
    return true;
  }
  if (
    lower.startsWith('/logs/') ||
    lower.startsWith('/crash-reports/') ||
    lower.startsWith('/libraries/') ||
    lower.startsWith('/versions/')
  ) {
    return true;
  }

  return false;
}

function analyzeEntryDeterministically(params: {
  entry: UnknownEntryInspectionInput;
  loader: MinecraftLoader;
  blueprint: ServerBlueprint;
}): UnknownEntryInspectionDecision | null {
  const { currentPath, isFile, sizeBytes, contentPreview, childEntries } =
    params.entry;
  const lowerPath = currentPath.toLowerCase();
  const segments = currentPath.split('/').filter(Boolean);
  const name = segments[segments.length - 1] ?? currentPath;
  const lowerName = name.toLowerCase();
  const content = (contentPreview ?? '').trim();
  const lowerContent = content.toLowerCase();

  // 1. Directory analysis by looking INSIDE childEntries & name
  if (!isFile) {
    const children = (childEntries ?? []).map((c) => c.toLowerCase());
    const hasJars = children.some((c) => c.endsWith('.jar'));
    const hasConfigs = children.some((c) =>
      /\.(yml|yaml|toml|json|json5|cfg|conf)$/.test(c)
    );
    const hasWorldData = children.some(
      (c) =>
        c === 'level.dat' ||
        c === 'region' ||
        c === 'playerdata' ||
        c === 'datapacks'
    );
    const hasDatapacks = children.some(
      (c) => c.endsWith('.zip') || c === 'pack.mcmeta'
    );

    if (segments.length === 1) {
      // Root unknown directory
      const distMods = levenshtein(lowerName, 'mods');
      const distPlugins = levenshtein(lowerName, 'plugins');
      const distConfig = levenshtein(lowerName, 'config');
      const distWorld = levenshtein(lowerName, 'world');
      const distDatapacks = levenshtein(lowerName, 'datapacks');

      if (
        (hasJars &&
          (params.loader === 'fabric' ||
            params.loader === 'forge' ||
            params.loader === 'neoforge')) ||
        (distMods <= 2 && lowerName !== 'mods' && !hasConfigs)
      ) {
        return {
          currentPath,
          detectedRole: 'Dossier des mods serveur',
          recommendedPath: '/mods',
          shouldRename: true,
          reason: hasJars
            ? `Dossier mal nommé contenant ${children.filter((c) => c.endsWith('.jar')).length} archive(s) .jar de mods (${children.slice(0, 3).join(', ')}).`
            : `Faute de frappe détectée sur le nom du dossier (« ${name} » -> « mods »).`,
        };
      }

      if (
        (hasJars &&
          (params.loader === 'paper' || params.loader === 'purpur')) ||
        (distPlugins <= 2 && lowerName !== 'plugins')
      ) {
        return {
          currentPath,
          detectedRole: 'Dossier des plugins serveur',
          recommendedPath: '/plugins',
          shouldRename: true,
          reason: hasJars
            ? `Dossier mal nommé contenant ${children.filter((c) => c.endsWith('.jar')).length} plugin(s) .jar (${children.slice(0, 3).join(', ')}).`
            : `Faute de frappe détectée sur le nom du dossier (« ${name} » -> « plugins »).`,
        };
      }

      if (
        (hasConfigs &&
          (distConfig <= 2 ||
            ['configs', 'conf', 'cfg', 'confg', 'configg'].includes(
              lowerName
            ))) ||
        (distConfig <= 2 && lowerName !== 'config')
      ) {
        return {
          currentPath,
          detectedRole: 'Dossier de configuration des mods/serveur',
          recommendedPath: '/config',
          shouldRename: true,
          reason: hasConfigs
            ? `Dossier mal nommé contenant des fichiers de configuration (${children.slice(0, 3).join(', ')}).`
            : `Faute de frappe détectée sur le nom du dossier (« ${name} » -> « config »).`,
        };
      }

      if (hasWorldData || (distWorld <= 2 && lowerName !== 'world')) {
        return {
          currentPath,
          detectedRole: 'Dossier du monde Minecraft',
          recommendedPath: '/world',
          shouldRename: true,
          reason: hasWorldData
            ? `Dossier mal nommé contenant des données de monde (${children.slice(0, 3).join(', ')}).`
            : `Faute de frappe détectée (« ${name} » -> « world »).`,
        };
      }

      if (
        hasDatapacks ||
        (distDatapacks <= 2 && lowerName !== 'datapacks')
      ) {
        return {
          currentPath,
          detectedRole: 'Dossier des datapacks du monde',
          recommendedPath: '/world/datapacks',
          shouldRename: true,
          reason: hasDatapacks
            ? `Dossier mal nommé contenant des datapacks (${children.slice(0, 3).join(', ')}).`
            : `Faute de frappe détectée (« ${name} » -> « /world/datapacks »).`,
        };
      }
    }

    if (
      segments.length === 2 &&
      segments[0].toLowerCase() === 'world' &&
      levenshtein(lowerName, 'datapacks') <= 2 &&
      lowerName !== 'datapacks'
    ) {
      return {
        currentPath,
        detectedRole: 'Dossier datapacks dans /world',
        recommendedPath: '/world/datapacks',
        shouldRename: true,
        reason: `Faute de frappe dans /world/${name} (devrait être /world/datapacks).`,
      };
    }

    return null;
  }

  // 2. File content inspection (look INSIDE the file to understand what it should do normally)
  if (lowerContent.length > 0) {
    if (
      /(?:^|\n)\s*(?:server-port|gamemode|level-name|motd|spawn-protection|online-mode|max-players)=/m.test(
        lowerContent
      )
    ) {
      if (lowerPath !== '/server.properties') {
        return {
          currentPath,
          detectedRole: 'Configuration principale Minecraft (server.properties)',
          recommendedPath: '/server.properties',
          shouldRename: true,
          reason:
            'L’analyse du contenu montre des clés Minecraft natives (server-port, gamemode, motd) : ce fichier doit s’appeler /server.properties.',
        };
      }
    }

    if (/(?:^|\n)\s*eula\s*=\s*(?:true|false)/m.test(lowerContent)) {
      if (lowerPath !== '/eula.txt') {
        return {
          currentPath,
          detectedRole: 'Acceptation de la licence EULA Minecraft',
          recommendedPath: '/eula.txt',
          shouldRename: true,
          reason:
            'Contient la directive « eula=true/false » : doit être nommé /eula.txt à la racine.',
        };
      }
    }

    if (lowerContent.startsWith('[') || lowerContent.startsWith('{')) {
      try {
        const parsedJson = JSON.parse(content) as unknown;
        if (Array.isArray(parsedJson) && parsedJson.length > 0) {
          const first = parsedJson[0] as Record<string, unknown>;
          if (
            first &&
            typeof first === 'object' &&
            ('bypassesPlayerLimit' in first ||
              ('level' in first && 'uuid' in first && 'name' in first))
          ) {
            if (lowerPath !== '/ops.json') {
              return {
                currentPath,
                detectedRole: 'Liste des opérateurs serveur (ops.json)',
                recommendedPath: '/ops.json',
                shouldRename: true,
                reason:
                  'Contenu JSON d’opérateurs (uuid, name, level, bypassesPlayerLimit) : doit être /ops.json.',
              };
            }
          } else if (
            first &&
            typeof first === 'object' &&
            'expires' in first &&
            'reason' in first &&
            'ip' in first
          ) {
            if (lowerPath !== '/banned-ips.json') {
              return {
                currentPath,
                detectedRole: 'Liste des IP bannies (banned-ips.json)',
                recommendedPath: '/banned-ips.json',
                shouldRename: true,
                reason:
                  'Contenu JSON de bannissements IP : doit être /banned-ips.json.',
              };
            }
          } else if (
            first &&
            typeof first === 'object' &&
            'expires' in first &&
            'reason' in first &&
            'uuid' in first
          ) {
            if (lowerPath !== '/banned-players.json') {
              return {
                currentPath,
                detectedRole: 'Liste des joueurs bannis (banned-players.json)',
                recommendedPath: '/banned-players.json',
                shouldRename: true,
                reason:
                  'Contenu JSON de bannissements joueurs : doit être /banned-players.json.',
              };
            }
          } else if (
            first &&
            typeof first === 'object' &&
            'uuid' in first &&
            'name' in first
          ) {
            if (lowerPath !== '/whitelist.json') {
              return {
                currentPath,
                detectedRole: 'Liste blanche du serveur (whitelist.json)',
                recommendedPath: '/whitelist.json',
                shouldRename: true,
                reason:
                  'Contenu JSON whitelist (uuid, name) : doit être /whitelist.json.',
              };
            }
          }
        } else if (
          parsedJson &&
          typeof parsedJson === 'object' &&
          'pack' in (parsedJson as Record<string, unknown>) &&
          segments.length === 1
        ) {
          return {
            currentPath,
            detectedRole: 'Descripteur de datapack (pack.mcmeta)',
            recommendedPath: '/world/datapacks/pack.mcmeta',
            shouldRename: true,
            reason:
              'Contient un objet JSON « pack » de datapack placé à la racine au lieu de /world/datapacks/.',
          };
        }
      } catch {
        // Not valid JSON (could be broken JSON with typo name)
      }
    }

    if (
      /(?:^|\n)\s*spawn-limits\s*:/m.test(lowerContent) &&
      /ticks-per\s*:/m.test(lowerContent) &&
      lowerPath !== '/bukkit.yml'
    ) {
      return {
        currentPath,
        detectedRole: 'Configuration Bukkit (bukkit.yml)',
        recommendedPath: '/bukkit.yml',
        shouldRename: true,
        reason:
          'Contient les sections spawn-limits et ticks-per propres à /bukkit.yml.',
      };
    }

    if (
      /world-settings\s*:/m.test(lowerContent) &&
      /bungeecord\s*:/m.test(lowerContent) &&
      lowerPath !== '/spigot.yml'
    ) {
      return {
        currentPath,
        detectedRole: 'Configuration Spigot (spigot.yml)',
        recommendedPath: '/spigot.yml',
        shouldRename: true,
        reason:
          'Contient les sections world-settings et bungeecord propres à /spigot.yml.',
      };
    }

    if (
      /aliases\s*:/m.test(lowerContent) &&
      /command-block-overrides\s*:/m.test(lowerContent) &&
      lowerPath !== '/commands.yml'
    ) {
      return {
        currentPath,
        detectedRole: 'Alias de commandes Bukkit (commands.yml)',
        recommendedPath: '/commands.yml',
        shouldRename: true,
        reason:
          'Contient command-block-overrides et aliases propres à /commands.yml.',
      };
    }

    if (
      (/(?:^|\s)-Xmx\d+[MG]/i.test(content) ||
        /(?:^|\s)-Xms\d+[MG]/i.test(content)) &&
      !lowerContent.includes('#!/') &&
      !lowerContent.includes('java ') &&
      lowerPath !== '/user_jvm_args.txt'
    ) {
      return {
        currentPath,
        detectedRole: 'Arguments JVM Forge/NeoForge (user_jvm_args.txt)',
        recommendedPath: '/user_jvm_args.txt',
        shouldRename: true,
        reason:
          'Contient des flags mémoire JVM (-Xmx/-Xms) sans commande shell : doit être /user_jvm_args.txt.',
      };
    }

    if (
      /installer_url\s*=/.test(lowerContent) &&
      /eula_prompt\s*=/.test(lowerContent) &&
      lowerPath !== '/server_starter.conf'
    ) {
      return {
        currentPath,
        detectedRole: 'Configuration Forge-Server-Starter (server_starter.conf)',
        recommendedPath: '/server_starter.conf',
        shouldRename: true,
        reason:
          'Contient installer_url et eula_prompt : doit être /server_starter.conf.',
      };
    }

    if (
      /forge_version\s*=/.test(lowerContent) &&
      /auto_install\s*=/.test(lowerContent) &&
      lowerPath !== '/forge-auto-install.txt'
    ) {
      return {
        currentPath,
        detectedRole: 'Configuration installation auto Forge',
        recommendedPath: '/forge-auto-install.txt',
        shouldRename: true,
        reason:
          'Contient forge_version et auto_install : doit être /forge-auto-install.txt.',
      };
    }

    if (
      segments.length === 1 &&
      (lowerName.includes('paper-global') ||
        (lowerContent.includes('proxies:') &&
          lowerContent.includes('chunk-system:')))
    ) {
      return {
        currentPath,
        detectedRole: 'Configuration Paper globale (/config/paper-global.yml)',
        recommendedPath: '/config/paper-global.yml',
        shouldRename: true,
        reason:
          'Configuration Paper placée à la racine au lieu du dossier /config/paper-global.yml.',
      };
    }
  }

  // 3. Misspelled root filenames via edit-distance (even if binary or empty)
  if (segments.length === 1 && isFile) {
    if (lowerName.endsWith('.jar')) {
      // Check if it's a typo of server.jar (e.g. servre.jar, sever.jar, serverr.jar, serveur.jar)
      const stem = lowerName.slice(0, -4);
      if (
        stem !== 'server' &&
        (levenshtein(stem, 'server') <= 2 ||
          stem === 'serveur' ||
          /^(?:fabric-server-launch|paper|purpur).*$/.test(stem)) &&
        !/(installer|installation)/i.test(lowerName) &&
        sizeBytes >= 50_000
      ) {
        return {
          currentPath,
          detectedRole: 'Exécutable principal du serveur Minecraft (server.jar)',
          recommendedPath: '/server.jar',
          shouldRename: true,
          reason: `Archive serveur mal nommée (« ${name} ») détectée à la racine : doit s’appeler /server.jar.`,
        };
      }

      // Check if it matches a known package from blueprint placed at root instead of /mods or /plugins
      const matchedPkg = params.blueprint.packages.find(
        (p) =>
          p.filename.toLowerCase() === lowerName ||
          levenshtein(lowerName, p.filename.toLowerCase()) <= 2
      );
      if (matchedPkg) {
        const expected = `${matchedPkg.targetDirectory}/${matchedPkg.filename}`;
        return {
          currentPath,
          detectedRole: `${matchedPkg.projectType === 'plugin' ? 'Plugin' : 'Mod'} ${matchedPkg.title}`,
          recommendedPath: expected,
          shouldRename: true,
          reason: `Paquet ${matchedPkg.title} placé à la racine (« ${name} ») au lieu de ${expected}.`,
        };
      }
    }

    // Check close root config filenames (edit distance <= 2)
    const rootCandidates = [
      '/server.properties',
      '/eula.txt',
      '/ops.json',
      '/whitelist.json',
      '/banned-ips.json',
      '/banned-players.json',
      '/bukkit.yml',
      '/spigot.yml',
      '/commands.yml',
      '/permissions.yml',
      '/user_jvm_args.txt',
      '/start.sh',
      '/run.sh',
    ];
    for (const candidate of rootCandidates) {
      const candidateName = candidate.slice(1);
      const dist = levenshtein(lowerName, candidateName);
      if (dist > 0 && dist <= 2) {
        return {
          currentPath,
          detectedRole: `Fichier serveur standard (${candidate})`,
          recommendedPath: candidate,
          shouldRename: true,
          reason: `Faute de frappe détectée sur le nom du fichier (« ${name} » ressemble à « ${candidateName} »).`,
        };
      }
    }
  }

  // 4. Files placed inside a misspelled parent directory (e.g. /mdos/sodium.jar -> /mods/sodium.jar)
  if (segments.length >= 2) {
    const topDir = segments[0].toLowerCase();
    const rest = segments.slice(1).join('/');
    if (levenshtein(topDir, 'mods') <= 2 && topDir !== 'mods') {
      return {
        currentPath,
        detectedRole: 'Fichier dans un dossier mods mal orthographié',
        recommendedPath: `/mods/${rest}`,
        shouldRename: true,
        reason: `Le dossier « /${segments[0]} » contient une faute de frappe et devrait être « /mods ».`,
      };
    }
    if (levenshtein(topDir, 'plugins') <= 2 && topDir !== 'plugins') {
      return {
        currentPath,
        detectedRole: 'Fichier dans un dossier plugins mal orthographié',
        recommendedPath: `/plugins/${rest}`,
        shouldRename: true,
        reason: `Le dossier « /${segments[0]} » contient une faute de frappe et devrait être « /plugins ».`,
      };
    }
    if (
      (levenshtein(topDir, 'config') <= 2 ||
        topDir === 'configs' ||
        topDir === 'confg') &&
      topDir !== 'config'
    ) {
      return {
        currentPath,
        detectedRole: 'Fichier dans un dossier config mal orthographié',
        recommendedPath: `/config/${rest}`,
        shouldRename: true,
        reason: `Le dossier « /${segments[0]} » contient une faute de frappe et devrait être « /config ».`,
      };
    }
  }

  return null;
}

export interface InspectedEntryResult {
  currentPath: string;
  isFile: boolean;
  detectedRole: string;
  recommendedPath: string;
  shouldRename: boolean;
  reason: string;
}

export async function analyzeUnknownEntriesWithContentAndAi(params: {
  blueprint: ServerBlueprint;
  unknownEntries: UnknownEntryInspectionInput[];
}): Promise<InspectedEntryResult[]> {
  if (params.unknownEntries.length === 0) return [];

  const results = new Map<string, InspectedEntryResult>();
  const unresolvedForAi: UnknownEntryInspectionInput[] = [];

  for (const entry of params.unknownEntries) {
    const deterministic = analyzeEntryDeterministically({
      entry,
      loader: params.blueprint.loader,
      blueprint: params.blueprint,
    });
    if (deterministic) {
      try {
        const safeRec = sanitizeVirtualPath(deterministic.recommendedPath);
        results.set(entry.currentPath, {
          currentPath: entry.currentPath,
          isFile: entry.isFile,
          detectedRole: deterministic.detectedRole,
          recommendedPath: safeRec,
          shouldRename:
            deterministic.shouldRename && safeRec !== entry.currentPath,
          reason: deterministic.reason,
        });
        continue;
      } catch {
        // Fallback to AI if path wasn't clean
      }
    }
    unresolvedForAi.push(entry);
  }

  if (unresolvedForAi.length > 0) {
    const knownExpectedPaths = Array.from(
      new Set([
        ...STANDARD_ROOT_FILES,
        ...STANDARD_ROOT_DIRS,
        ...params.blueprint.files.map((f) => f.path),
        ...params.blueprint.packages.map(
          (p) => `${p.targetDirectory}/${p.filename}`
        ),
      ])
    );

    const aiDecisions = await inspectUnknownServerEntriesWithAi({
      mcVersion: params.blueprint.mcVersion,
      loader: params.blueprint.loader,
      knownExpectedPaths,
      unknownEntries: unresolvedForAi,
    });

    const decisionByPath = new Map(
      aiDecisions.map((d) => [d.currentPath, d])
    );

    for (const entry of unresolvedForAi) {
      const dec = decisionByPath.get(entry.currentPath);
      if (dec) {
        let safeTarget = entry.currentPath;
        try {
          safeTarget = sanitizeVirtualPath(dec.recommendedPath);
        } catch {
          safeTarget = entry.currentPath;
        }
        results.set(entry.currentPath, {
          currentPath: entry.currentPath,
          isFile: entry.isFile,
          detectedRole: dec.detectedRole || 'Fichier ou dossier analysé',
          recommendedPath: safeTarget,
          shouldRename: Boolean(dec.shouldRename) && safeTarget !== entry.currentPath,
          reason: dec.reason,
        });
      } else {
        results.set(entry.currentPath, {
          currentPath: entry.currentPath,
          isFile: entry.isFile,
          detectedRole: entry.isFile
            ? 'Fichier personnalisé ou inconnu'
            : 'Dossier personnalisé ou inconnu',
          recommendedPath: entry.currentPath,
          shouldRename: false,
          reason: entry.isFile
            ? 'Contenu inspecté : aucune faute de frappe ou anomalie de nommage détectée.'
            : `Dossier inspecté (${entry.childEntries?.length ?? 0} élément(s)) : conservé tel quel.`,
        });
      }
    }
  }

  return Array.from(results.values());
}

export function isStandardMinecraftFilePath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  if (STANDARD_ROOT_FILES.has(lower)) return true;
  if (/^\/(?:forge|neoforge)-.*-installer\.jar$/i.test(lower)) return true;
  if (lower.startsWith('/mods/') && lower.endsWith('.jar')) return true;
  if (
    lower.startsWith('/plugins/') &&
    /\.(jar|yml|yaml|json|toml|db|sqlite)$/i.test(lower)
  ) {
    return true;
  }
  if (
    (lower.startsWith('/config/') || lower.startsWith('/defaultconfigs/')) &&
    /\.(yml|yaml|toml|json|json5|conf|cfg|properties|txt)$/i.test(lower)
  ) {
    return true;
  }
  if (
    lower.startsWith('/world/datapacks/') &&
    /\.(zip|mcmeta)$/i.test(lower)
  ) {
    return true;
  }
  if (
    lower.startsWith('/logs/') ||
    lower.startsWith('/crash-reports/') ||
    lower.startsWith('/libraries/') ||
    lower.startsWith('/versions/') ||
    lower.startsWith('/kubejs/') ||
    lower.startsWith('/scripts/')
  ) {
    return true;
  }
  return false;
}

function inferFileLanguage(filePath: string): ServerFileEntry['language'] {
  const ext = filePath.split('.').pop()?.toLowerCase();
  if (ext === 'json' || ext === 'json5') return 'json';
  if (ext === 'yml' || ext === 'yaml') return 'yaml';
  if (ext === 'properties') return 'properties';
  if (ext === 'sh' || ext === 'bat') return 'bash';
  if (ext === 'md') return 'markdown';
  return 'text';
}

function mergeFileContentIfCompatible(
  targetPath: string,
  existingContent: string,
  incomingContent: string
): string | null {
  const trimmedExisting = existingContent.trim();
  const trimmedIncoming = incomingContent.trim();
  if (!trimmedExisting || trimmedExisting === '{}' || trimmedExisting === '[]') {
    return incomingContent;
  }
  if (trimmedExisting === trimmedIncoming) {
    return existingContent;
  }
  if (targetPath.toLowerCase().endsWith('.properties')) {
    const existingLines = existingContent.split(/\r?\n/);
    const incomingKv = new Map<string, string>();
    for (const line of incomingContent.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq > 0) {
        incomingKv.set(line.slice(0, eq).trim(), line.slice(eq + 1));
      }
    }
    if (incomingKv.size === 0) return null;
    const seen = new Set<string>();
    const merged = existingLines.map((line) => {
      const eq = line.indexOf('=');
      if (eq > 0 && !line.trim().startsWith('#')) {
        const key = line.slice(0, eq).trim();
        if (incomingKv.has(key)) {
          seen.add(key);
          return `${key}=${incomingKv.get(key)}`;
        }
      }
      return line;
    });
    for (const [k, v] of incomingKv.entries()) {
      if (!seen.has(k)) {
        merged.push(`${k}=${v}`);
      }
    }
    return merged.join('\n');
  }
  return null;
}

export async function inspectAndRepairBlueprintFiles(
  blueprint: ServerBlueprint
): Promise<{
  blueprint: ServerBlueprint;
  items: IntegrityCheckItem[];
  renamedCount: number;
}> {
  const unknownEntries: UnknownEntryInspectionInput[] = [];
  const unknownTopDirs = new Map<string, Set<string>>();

  for (const file of blueprint.files) {
    const parts = file.path.split('/').filter(Boolean);
    if (parts.length >= 2) {
      const topDir = `/${parts[0]}`;
      if (!STANDARD_ROOT_DIRS.has(topDir.toLowerCase())) {
        const set = unknownTopDirs.get(topDir) ?? new Set<string>();
        set.add(parts.slice(1).join('/'));
        unknownTopDirs.set(topDir, set);
      }
    }
    if (!isStandardMinecraftFilePath(file.path)) {
      unknownEntries.push({
        currentPath: file.path,
        isFile: true,
        sizeBytes: Buffer.byteLength(file.content, 'utf8'),
        contentPreview: file.content.slice(0, 1600),
      });
    }
  }

  for (const [dirPath, children] of unknownTopDirs.entries()) {
    unknownEntries.push({
      currentPath: dirPath,
      isFile: false,
      sizeBytes: 0,
      childEntries: Array.from(children).slice(0, 40),
    });
  }

  if (unknownEntries.length === 0) {
    return { blueprint, items: [], renamedCount: 0 };
  }

  const decisions = await analyzeUnknownEntriesWithContentAndAi({
    blueprint,
    unknownEntries,
  });

  const dirRenames = decisions.filter((d) => !d.isFile && d.shouldRename);
  const fileDecisions = decisions.filter((d) => d.isFile);
  const fileDecisionMap = new Map(
    fileDecisions.map((d) => [d.currentPath, d])
  );

  const items: IntegrityCheckItem[] = [];
  const nextFilesMap = new Map<string, ServerFileEntry>();
  for (const f of blueprint.files) {
    nextFilesMap.set(f.path, { ...f });
  }

  let renamedCount = 0;

  // Apply directory-level renames to blueprint files inside misspelled folders
  for (const dirDec of dirRenames) {
    const prefix = `${dirDec.currentPath}/`;
    let movedInDir = 0;
    for (const existing of Array.from(nextFilesMap.values())) {
      if (!existing.path.startsWith(prefix)) continue;
      const rel = existing.path.slice(prefix.length);
      const targetPath = `${dirDec.recommendedPath}/${rel}`;
      if (!nextFilesMap.has(targetPath)) {
        nextFilesMap.delete(existing.path);
        nextFilesMap.set(targetPath, {
          ...existing,
          path: targetPath,
          language: inferFileLanguage(targetPath),
          description: `${existing.description} (dossier renommé depuis ${dirDec.currentPath})`,
        });
        movedInDir++;
      }
    }
    if (movedInDir > 0) {
      renamedCount++;
      items.push({
        path: dirDec.recommendedPath,
        label: `Dossier renommé : ${dirDec.currentPath} → ${dirDec.recommendedPath}`,
        category: 'typo',
        status: 'repaired',
        detail: `${dirDec.detectedRole}. ${dirDec.reason}`,
      });
    }
  }

  // Apply individual file renames (skipping ones already relocated by directory rename)
  for (const [origPath, dec] of fileDecisionMap.entries()) {
    const entry = nextFilesMap.get(origPath);
    if (!entry) continue;

    if (!dec.shouldRename) {
      items.push({
        path: dec.currentPath,
        label: `Analysé : ${dec.detectedRole}`,
        category: 'typo',
        status: 'ok',
        detail: dec.reason,
      });
      continue;
    }

    const existingTarget = nextFilesMap.get(dec.recommendedPath);
    if (!existingTarget) {
      nextFilesMap.delete(origPath);
      nextFilesMap.set(dec.recommendedPath, {
        ...entry,
        path: dec.recommendedPath,
        language: inferFileLanguage(dec.recommendedPath),
        description: `${dec.detectedRole} (corrigé depuis ${origPath})`,
      });
      renamedCount++;
      items.push({
        path: dec.recommendedPath,
        label: `Renommé : ${origPath} → ${dec.recommendedPath}`,
        category: 'typo',
        status: 'repaired',
        detail: `${dec.detectedRole}. ${dec.reason}`,
      });
    } else {
      const merged = mergeFileContentIfCompatible(
        dec.recommendedPath,
        existingTarget.content,
        entry.content
      );
      if (merged !== null) {
        nextFilesMap.delete(origPath);
        nextFilesMap.set(dec.recommendedPath, {
          ...existingTarget,
          content: merged,
          description: `${existingTarget.description} (fusionné depuis ${origPath})`,
        });
        renamedCount++;
        items.push({
          path: dec.recommendedPath,
          label: `Fusionné & renommé : ${origPath} → ${dec.recommendedPath}`,
          category: 'typo',
          status: 'repaired',
          detail: `${dec.detectedRole}. ${dec.reason}`,
        });
      } else {
        items.push({
          path: origPath,
          label: `${dec.detectedRole} → ${dec.recommendedPath}`,
          category: 'typo',
          status: 'warning',
          detail: `${dec.reason} Un fichier ${dec.recommendedPath} distinct existe déjà dans le plan.`,
        });
      }
    }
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
