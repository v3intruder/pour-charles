import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'node:crypto';
import type {
  AiAssistantResponse,
  AiAssistantTaskMode,
  AiModifyResult,
  AnalyzePromptResponse,
  BotActionProposal,
  ClientChecklistItem,
  FallbackModpackSuggestion,
  GroundingSource,
  MinecraftLoader,
  WorkspaceTab,
  ModrinthPackage,
  ResearchProgressEvent,
  ServerBlueprint,
  ServerFileEntry,
  ServerInspiration,
  ServerJarInfo,
} from '../src/types/craftpilot.ts';
import {
  type PackageCandidateInput,
  resolvePackagesWithDependencies,
  searchFallbackModpacksForPrompt,
  searchModrinthProjects,
} from './modrinth.ts';
import { sanitizeVirtualPath } from './security.ts';
import { resolveOfficialServerJar } from './serverJar.ts';

export const AI_UNAVAILABLE_NOTICE =
  'Désolé, l’IA ne répond pas actuellement car trop d’utilisateurs sollicitent le modèle en même temps. Voici des modpacks déjà existants qui correspondent à votre demande. Veuillez réessayer plus tard.';

export function isMissingGeminiKeyError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? `${err.message} ${(err as { status?: number | string }).status ?? ''}`
      : String(err ?? '');
  return /(?:GEMINI_API_KEY manquante|API_KEY_INVALID|PERMISSION_DENIED|401|403)/i.test(
    msg
  );
}

export function isGeminiTransientSaturationError(err: unknown): boolean {
  if (isMissingGeminiKeyError(err)) return false;
  const msg =
    err instanceof Error
      ? `${err.message} ${(err as { status?: number | string }).status ?? ''}`
      : String(err ?? '');
  return /(?:429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|OVERLOADED|high demand|too many requests|rate limit|quota|capacity|fetch failed|ECONNRESET|ETIMEDOUT)/i.test(
    msg
  );
}

export function isGeminiUnavailableError(err: unknown): boolean {
  return isMissingGeminiKeyError(err) || isGeminiTransientSaturationError(err);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withGeminiRetry<T>(
  fn: () => Promise<T>,
  options?: {
    maxAttempts?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
  }
): Promise<{ result: T; attempts: number }> {
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 4);
  const baseDelayMs = options?.baseDelayMs ?? 1000;
  const maxDelayMs = options?.maxDelayMs ?? 4000;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await fn();
      return { result, attempts: attempt };
    } catch (err) {
      lastError = err;
      if (!isGeminiTransientSaturationError(err) || attempt >= maxAttempts) {
        throw err;
      }
      const expDelay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
      const jitter = Math.floor(Math.random() * 350);
      await sleepMs(expDelay + jitter);
    }
  }
  throw lastError;
}

export class AiUnavailableFallbackError extends Error {
  fallbackModpacks: FallbackModpackSuggestion[];
  fallbackMessage: string;
  constructor(
    fallbackModpacks: FallbackModpackSuggestion[],
    fallbackMessage = AI_UNAVAILABLE_NOTICE
  ) {
    super(fallbackMessage);
    this.name = 'AiUnavailableFallbackError';
    this.fallbackModpacks = fallbackModpacks;
    this.fallbackMessage = fallbackMessage;
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Clé GEMINI_API_KEY manquante côté serveur. Configurez-la dans Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getLoaderDefaults(loader: MinecraftLoader, mcVersion: string): {
  javaVersion: number;
  loaderVersion: string;
  eggPreset: string;
  startupVars: Record<string, string>;
} {
  const parts = mcVersion.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const minor = parts[1] ?? 20;
  const patch = parts[2] ?? 0;
  const javaVersion =
    minor >= 21 || (minor === 20 && patch >= 5)
      ? 21
      : minor >= 17
        ? 17
        : 8;

  switch (loader) {
    case 'fabric':
      return {
        javaVersion,
        loaderVersion: '0.16.10',
        eggPreset: 'Fabric (Minecraft Java)',
        startupVars: {
          MINECRAFT_VERSION: mcVersion,
          SERVER_JARFILE: 'server.jar',
          FABRIC_VERSION: '0.16.10',
          LOADER_VERSION: '0.16.10',
          BUILD_NUMBER: 'latest',
        },
      };
    case 'neoforge':
      return {
        javaVersion: 21,
        loaderVersion: '21.1.119',
        eggPreset: 'NeoForge (Minecraft Java)',
        startupVars: {
          MINECRAFT_VERSION: mcVersion,
          SERVER_JARFILE: 'server.jar',
          NEOFORGE_VERSION: 'latest',
        },
      };
    case 'forge':
      return {
        javaVersion,
        loaderVersion: '47.3.12',
        eggPreset: 'Forge Enhanced (Minecraft Java)',
        startupVars: {
          MINECRAFT_VERSION: mcVersion,
          SERVER_JARFILE: 'server.jar',
          FORGE_VERSION: 'recommended',
        },
      };
    case 'purpur':
      return {
        javaVersion,
        loaderVersion: 'latest',
        eggPreset: 'Purpur (Plugins haute performance)',
        startupVars: {
          MINECRAFT_VERSION: mcVersion,
          SERVER_JARFILE: 'server.jar',
          BUILD_NUMBER: 'latest',
        },
      };
    case 'paper':
      return {
        javaVersion,
        loaderVersion: 'latest',
        eggPreset: 'PaperMC (Minecraft Java)',
        startupVars: {
          MINECRAFT_VERSION: mcVersion,
          SERVER_JARFILE: 'server.jar',
          BUILD_NUMBER: 'latest',
        },
      };
    default:
      return {
        javaVersion,
        loaderVersion: mcVersion,
        eggPreset: 'Vanilla Minecraft',
        startupVars: {
          MINECRAFT_VERSION: mcVersion,
          SERVER_JARFILE: 'server.jar',
        },
      };
  }
}

export function buildServerFiles(params: {
  name: string;
  mcVersion: string;
  loader: MinecraftLoader;
  javaVersion: number;
  recommendedRamMb: number;
  maxPlayers: number;
  startupVariables: Record<string, string>;
  serverJar?: ServerJarInfo;
  packages: ModrinthPackage[];
  clientOnlyPackages: ModrinthPackage[];
  clientChecklist: ClientChecklistItem[];
  preserveFiles?: ServerFileEntry[];
}): ServerFileEntry[] {
  const safeMotd = params.name.replace(/[\r\n]/g, ' ').slice(0, 58);
  const serverProperties = [
    '# Généré automatiquement par Nexus pour Pterodactyl',
    `motd=${safeMotd}`,
    `max-players=${params.maxPlayers}`,
    'difficulty=normal',
    'gamemode=survival',
    'online-mode=true',
    'white-list=false',
    'pvp=true',
    'view-distance=10',
    'simulation-distance=8',
    'enable-command-block=true',
    'spawn-protection=16',
    'max-tick-time=60000',
    'sync-chunk-writes=true',
    'allow-flight=true',
    'level-name=world',
    'server-port=25565',
  ].join('\n');

  const eulaTxt = [
    '# Acceptation automatique de la licence Minecraft EULA (https://aka.ms/MinecraftEULA)',
    `# Date : ${new Date().toISOString()}`,
    'eula=true',
  ].join('\n');

  const jarSection = params.serverJar
    ? [
        `echo "Téléchargement du lanceur serveur (${params.serverJar.sourceName} - ${params.serverJar.buildOrVersion}) vers server.jar..."`,
        `curl -fL --retry 3 -o "server.jar" "${params.serverJar.downloadUrl}"`,
        ...(params.serverJar.requiresInstallerStep &&
        params.serverJar.installerUrl &&
        params.serverJar.installerFilename
          ? [
              `if [ ! -d "libraries" ]; then`,
              `  echo "Téléchargement de l'installeur ${params.serverJar.loader} (${params.serverJar.installerFilename})..."`,
              `  curl -fL --retry 3 -o "${params.serverJar.installerFilename}" "${params.serverJar.installerUrl}"`,
              `  java -jar "${params.serverJar.installerFilename}" --installServer || true`,
              `  rm -f "${params.serverJar.installerFilename}" "${params.serverJar.installerFilename}.log" run.sh run.bat`,
              `fi`,
            ]
          : []),
        '',
      ]
    : [];

  const installScriptLines = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    `# Script d'installation Pterodactyl — ${params.name}`,
    `# Minecraft ${params.mcVersion} | Loader: ${params.loader} | Java ${params.javaVersion}`,
    '',
    'mkdir -p mods plugins world/datapacks modpacks config',
    '',
    ...jarSection,
    ...params.packages.map((pkg) => {
      const targetDir = pkg.targetDirectory.replace(/^\//, '');
      return `echo "Téléchargement de ${pkg.title} (${pkg.versionNumber})..."\ncurl -fL --retry 3 -o "${targetDir}/${pkg.filename}" "${pkg.downloadUrl}"`;
    }),
    '',
    'echo "Installation complète du serveur et des paquets Modrinth terminée."',
  ];

  const startupJson = JSON.stringify(
    {
      eggPreset: `${params.loader} (${params.mcVersion})`,
      javaVersion: params.javaVersion,
      recommendedMemoryMb: params.recommendedRamMb,
      jvmFlags:
        '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5',
      variables: params.startupVariables,
    },
    null,
    2
  );

  const clientModsList = params.packages.filter(
    (p) => p.side === 'server_and_client'
  );
  const guideLines = [
    `# Guide d'installation Joueurs — ${params.name}`,
    '',
    `- **Version Minecraft** : ${params.mcVersion}`,
    `- **Loader requis côté joueur** : ${params.loader.toUpperCase()}`,
    '',
    '## 1. Pré-requis client',
    ...params.clientChecklist.map(
      (item) =>
        `- [${item.required ? 'OBLIGATOIRE' : 'OPTIONNEL'}] **${item.title}** : ${item.detail}${item.url ? ` (${item.url})` : ''}`
    ),
    '',
    '## 2. Mods requis sur le PC du joueur (synchronisés avec le serveur)',
    ...(clientModsList.length > 0
      ? clientModsList.map(
          (m) => `- **${m.title}** (${m.versionNumber}) — ${m.modrinthUrl}`
        )
      : ['- Aucun mod client requis (serveur vanilla ou plugins serveur uniquement).']),
    ...(params.clientOnlyPackages.length > 0
      ? [
          '',
          '## 3. Mods client recommandés (exclus du dossier serveur)',
          ...params.clientOnlyPackages.map(
            (m) => `- **${m.title}** (${m.versionNumber}) — ${m.modrinthUrl}`
          ),
        ]
      : []),
  ];

  const files: ServerFileEntry[] = [
    {
      path: '/server.properties',
      content: serverProperties,
      description: 'Configuration principale du serveur Minecraft',
      language: 'properties',
    },
    {
      path: '/eula.txt',
      content: eulaTxt,
      description: 'Acceptation de l’EULA Mojang pour le démarrage automatique',
      language: 'text',
    },
    {
      path: '/ops.json',
      content: '[]',
      description: 'Liste des administrateurs OP du serveur',
      language: 'json',
    },
    {
      path: '/whitelist.json',
      content: '[]',
      description: 'Liste blanche des joueurs autorisés',
      language: 'json',
    },
    {
      path: '/pterodactyl-startup.json',
      content: startupJson,
      description: 'Variables Egg Pterodactyl et paramètres JVM optimisés',
      language: 'json',
    },
    {
      path: '/pterodactyl-install.sh',
      content: installScriptLines.join('\n'),
      description: 'Script de déploiement complet (server.jar + paquets Modrinth)',
      language: 'bash',
    },
    {
      path: '/GUIDE_JOUEURS.md',
      content: guideLines.join('\n'),
      description: 'Instructions exactes à partager aux joueurs pour rejoindre',
      language: 'markdown',
    },
  ];

  if (params.loader === 'forge' || params.loader === 'neoforge') {
    const loaderType = params.loader === 'neoforge' ? 'NeoForge' : 'Forge';
    const loaderVer = params.serverJar?.buildOrVersion || 'recommended';
    files.push(
      {
        path: '/forge-auto-install.txt',
        content: [
          `# Configuration d'installation automatique headless (${loaderType})`,
          `minecraftVersion=${params.mcVersion}`,
          `loaderType=${loaderType}`,
          `loaderVersion=${loaderVer}`,
        ].join('\n'),
        description: `Paramètres d'auto-installation headless ${loaderType} (évite tout GUI JOptionPane)`,
        language: 'properties',
      },
      {
        path: '/server_starter.conf',
        content: [
          '# Configuration headless Pterodactyl pour Forge-Server-Starter',
          'timezone=UTC',
          'java_path=java',
          'debug=false',
          'log_to_file=true',
          'network_check=true',
          'eula_prompt=false',
          'unique_id_request=false',
          'auto_update_loader=false',
        ].join('\n'),
        description: 'Désactive le prompt EULA interactif et active le démarrage headless',
        language: 'properties',
      },
      {
        path: '/user_jvm_args.txt',
        content: [
          '# Arguments JVM appliqués automatiquement par Forge/NeoForge',
          '-Xms128M',
          `-Xmx${params.recommendedRamMb}M`,
        ].join('\n'),
        description: 'Allocation mémoire JVM pour Forge/NeoForge',
        language: 'text',
      }
    );
  }

  if (params.loader === 'paper' || params.loader === 'purpur') {
    files.push({
      path: '/config/paper-global.yml',
      content: [
        '# Optimisation réseau & anti-cheat Paper/Purpur',
        'chunk-loading-basic:',
        '  player-max-chunk-generate-rate: -1.0',
        '  player-max-chunk-load-rate: 100.0',
        '  player-max-chunk-send-rate: 75.0',
        'misc:',
        '  max-joins-per-tick: 5',
        'packet-limiter:',
        '  all-packets:',
        '    action: KICK',
        '    interval: 7.0',
        '    max-packet-rate: 500.0',
      ].join('\n'),
      description: 'Configuration globale Paper/Purpur orientée performance',
      language: 'yaml',
    });
  }

  if (params.preserveFiles && params.preserveFiles.length > 0) {
    const autoRegenerated = new Set([
      '/pterodactyl-install.sh',
      '/pterodactyl-startup.json',
      '/GUIDE_JOUEURS.md',
    ]);
    const mergedMap = new Map<string, ServerFileEntry>();
    for (const f of files) {
      mergedMap.set(f.path, f);
    }
    for (const prev of params.preserveFiles) {
      if (!autoRegenerated.has(prev.path)) {
        mergedMap.set(prev.path, prev);
      }
    }
    return Array.from(mergedMap.values());
  }

  return files;
}

export async function analyzeServerPrompt(
  prompt: string,
  preferredLoader?: MinecraftLoader,
  preferredMcVersion?: string
): Promise<AnalyzePromptResponse> {
  try {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Analyse cette demande d'utilisateur pour créer un serveur Minecraft sur Pterodactyl :
"${prompt}"

Détermine :
1. L'intention détectée en français (1 phrase claire).
2. La meilleure version Minecraft par défaut (ex: "1.21.1" ou "1.20.1" selon les mods/plugins demandés ; utilise "1.20.1" si gros mods Forge/NeoForge classiques ou "1.21.1" pour Fabric/Paper moderne).
3. Le loader le plus adapté ("fabric", "neoforge", "forge", "paper", "purpur", "vanilla").
4. Si la demande est trop vague (ex: manque de précision sur moddé vs plugins, nombre de joueurs, style de jeu), génère 2 ou 3 questions courtes en français avec 3-4 options concises chacune. Si la demande est déjà détaillée, mets needsClarification=false mais propose quand même 2 questions d'affinage optionnelles utiles.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            needsClarification: { type: Type.BOOLEAN },
            detectedIntent: { type: Type.STRING },
            suggestedMcVersion: { type: Type.STRING },
            suggestedLoader: {
              type: Type.STRING,
              enum: ['fabric', 'neoforge', 'forge', 'paper', 'purpur', 'vanilla'],
            },
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  question: { type: Type.STRING },
                  options: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        label: { type: Type.STRING },
                        value: { type: Type.STRING },
                      },
                      required: ['label', 'value'],
                    },
                  },
                },
                required: ['id', 'question', 'options'],
              },
            },
          },
          required: [
            'needsClarification',
            'detectedIntent',
            'suggestedMcVersion',
            'suggestedLoader',
            'questions',
          ],
        },
      },
    });

    const parsed = JSON.parse(
      (response.text ?? '{}').trim()
    ) as AnalyzePromptResponse;
    return parsed;
  } catch (err) {
    if (!isGeminiUnavailableError(err)) {
      throw err;
    }
    const fallbackModpacks = await searchFallbackModpacksForPrompt({
      prompt,
      preferredLoader,
      preferredMcVersion,
      limit: 6,
    });
    return {
      needsClarification: false,
      detectedIntent: prompt.slice(0, 140),
      suggestedMcVersion:
        fallbackModpacks[0]?.latestMcVersion || preferredMcVersion || '1.21.1',
      suggestedLoader:
        fallbackModpacks[0]?.recommendedLoader || preferredLoader || 'fabric',
      questions: [],
      aiUnavailable: true,
      fallbackMessage: AI_UNAVAILABLE_NOTICE,
      fallbackModpacks,
    };
  }
}

export async function buildServerBlueprintStream(params: {
  prompt: string;
  answers?: Record<string, string>;
  preferredMcVersion?: string;
  preferredLoader?: MinecraftLoader;
  onEvent: (ev: ResearchProgressEvent) => void;
}): Promise<ServerBlueprint> {
  const ai = getGeminiClient();
  const answerText = params.answers
    ? Object.entries(params.answers)
        .map(([k, v]) => `- ${k} : ${v}`)
        .join('\n')
    : '';

  const fullContextPrompt = [
    `Demande principale : ${params.prompt}`,
    answerText ? `Précisions de l'utilisateur :\n${answerText}` : '',
    params.preferredMcVersion
      ? `Version Minecraft souhaitée : ${params.preferredMcVersion}`
      : '',
    params.preferredLoader
      ? `Loader souhaité : ${params.preferredLoader}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  params.onEvent({
    type: 'progress',
    phase: 'intent',
    message: 'Analyse de votre cahier des charges serveur...',
    detail: 'Identification du type de gameplay, du loader optimal et des contraintes techniques.',
  });

  // Phase 1: Web search grounding to find existing real-world servers & modpacks for inspiration
  params.onEvent({
    type: 'progress',
    phase: 'inspirations',
    message: 'Recherche de serveurs existants et projets similaires...',
    detail: 'Analyse de serveurs communautaires et modpacks Modrinth reconnus pour s’en inspirer.',
  });

  let inspirationProse = '';
  const groundingSources: GroundingSource[] = [];

  try {
    const searchResponse = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Recherche des exemples concrets de serveurs Minecraft existants ou de modpacks populaires sur Modrinth/communauté qui correspondent à ce projet :
${fullContextPrompt}

Identifie 3 projets ou serveurs existants réels, explique en français quels mods, plugins, maps ou mécaniques clés font leur succès, et recommande la meilleure combinaison (version MC, loader Fabric/NeoForge/Forge/Paper/Purpur, modpack direct ou pile de mods/plugins + datapack/map).`,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });
    inspirationProse = searchResponse.text ?? '';
    const chunks =
      searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    for (const chunk of chunks) {
      if (chunk.web?.uri && chunk.web?.title) {
        groundingSources.push({
          title: chunk.web.title,
          uri: chunk.web.uri,
        });
      }
    }
  } catch (err) {
    inspirationProse =
      err instanceof Error
        ? `Recherche web limitée (${err.message}). Utilisation directe du catalogue Modrinth.`
        : 'Utilisation directe du catalogue Modrinth.';
  }

  // Phase 2: Query Modrinth directly for popular modpacks & base keywords to ground candidate slugs
  params.onEvent({
    type: 'progress',
    phase: 'modrinth',
    message: 'Exploration en direct du catalogue Modrinth...',
    detail: 'Collecte des modpacks, mods, plugins et datapacks compatibles.',
  });

  const targetVersionHint = params.preferredMcVersion || '1.21.1';
  const [modpackHits, modHits, pluginHits, datapackHits] = await Promise.all([
    searchModrinthProjects({
      query: params.prompt.slice(0, 80),
      projectType: 'modpack',
      limit: 5,
    }).catch(() => []),
    searchModrinthProjects({
      query: params.prompt.slice(0, 80),
      projectType: 'mod',
      limit: 10,
    }).catch(() => []),
    searchModrinthProjects({
      query: params.prompt.slice(0, 80),
      projectType: 'plugin',
      limit: 8,
    }).catch(() => []),
    searchModrinthProjects({
      query: 'dungeon adventure world generation structure',
      projectType: 'datapack',
      limit: 6,
    }).catch(() => []),
  ]);

  const modrinthContextSnippet = JSON.stringify(
    {
      modpacks: modpackHits.map((h) => ({
        slug: h.slug,
        title: h.title,
        description: h.description,
        downloads: h.downloads,
      })),
      mods: modHits.map((h) => ({
        slug: h.slug,
        title: h.title,
        description: h.description,
        server_side: h.server_side,
      })),
      plugins: pluginHits.map((h) => ({
        slug: h.slug,
        title: h.title,
        description: h.description,
      })),
      datapacks: datapackHits.map((h) => ({
        slug: h.slug,
        title: h.title,
        description: h.description,
      })),
    },
    null,
    2
  );

  // Phase 2B: Gemini structured server blueprint synthesis (with direct Modrinth modpack fallback if model is overloaded)
  let planData: {
    name: string;
    summary: string;
    mcVersion: string;
    loader: MinecraftLoader;
    recommendedRamMb: number;
    maxPlayers: number;
    inspirations: ServerInspiration[];
    selectedCandidates: PackageCandidateInput[];
    clientChecklist: ClientChecklistItem[];
  };

  try {
    const structuredResponse = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Tu es un architecte senior de serveurs Minecraft pour panel Pterodactyl.
À partir de la demande utilisateur, de l'analyse des serveurs existants et des résultats Modrinth, conçois le MEILLEUR serveur possible.

=== DEMANDE UTILISATEUR ===
${fullContextPrompt}

=== SERVEURS & PROJETS EXISTANTS TROUVÉS ===
${inspirationProse.slice(0, 4000)}

=== APERÇU MODRINTH EN DIRECT ===
${modrinthContextSnippet}

Règles impératives :
- Choisis une version Minecraft exacte très supportée sur Modrinth (ex: "1.21.1" ou "1.20.1" ; privilégie "${targetVersionHint}" si cohérent).
- Choisis un loader unique exact : "fabric", "neoforge", "forge", "paper", "purpur", ou "vanilla".
  - Si l'utilisateur veut des PLUGINS type Essentials/LuckPerms/WorldEdit/Vault/économie sans mods lourds : choisis "paper" ou "purpur".
  - Si l'utilisateur veut un SERVEUR MODDÉ (nouveaux blocs, créatures, dimensions, RPG, Create, Cobblemon...) : choisis "fabric" ou "neoforge" ou "forge", et sélectionne des mods d'optimisation serveur (ex: lithium, ferrite-core, spark) + mods de gameplay + éventuellement un datapack/map d'exploration (ex: terralith, incendium, towns-and-towers, dungeons-and-taverns) + un modpack Modrinth si l'utilisateur a demandé un modpack direct ou pour s'en inspirer !
- Sélectionne entre 6 et 14 éléments Modrinth réels (en utilisant de vrais slugs Modrinth connus comme "lithium", "ferrite-core", "spark", "luckperms", "essentialsx", "chunky", "terralith", "incendium", "create", "cobblemon", "fabric-api", "waystones", "appleskin", "bluemap", "simple-voice-chat", "xaeros-world-map", "towns-and-towers", "dungeons-and-taverns", ou les slugs exacts vus dans l'aperçu Modrinth ci-dessus).
- Fournis 2 ou 3 "inspirations" de serveurs/modpacks existants réels avec leurs points forts repris dans ton design.
- Tout le texte descriptif doit être rédigé en français clair et précis.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            summary: { type: Type.STRING },
            mcVersion: { type: Type.STRING },
            loader: {
              type: Type.STRING,
              enum: ['fabric', 'neoforge', 'forge', 'paper', 'purpur', 'vanilla'],
            },
            recommendedRamMb: { type: Type.INTEGER },
            maxPlayers: { type: Type.INTEGER },
            inspirations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  sourceType: {
                    type: Type.STRING,
                    enum: ['modrinth_modpack', 'community_server'],
                  },
                  url: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  keyTakeaways: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: [
                  'name',
                  'sourceType',
                  'url',
                  'summary',
                  'keyTakeaways',
                ],
              },
            },
            selectedCandidates: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  slugOrQuery: { type: Type.STRING },
                  projectType: {
                    type: Type.STRING,
                    enum: ['mod', 'modpack', 'plugin', 'datapack'],
                  },
                  installRole: {
                    type: Type.STRING,
                    enum: [
                      'primary',
                      'dependency',
                      'optimization',
                      'map',
                      'modpack',
                    ],
                  },
                  reason: { type: Type.STRING },
                },
                required: ['slugOrQuery', 'projectType', 'installRole', 'reason'],
              },
            },
            clientChecklist: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  url: { type: Type.STRING },
                  required: { type: Type.BOOLEAN },
                },
                required: ['title', 'detail', 'required'],
              },
            },
          },
          required: [
            'name',
            'summary',
            'mcVersion',
            'loader',
            'recommendedRamMb',
            'maxPlayers',
            'inspirations',
            'selectedCandidates',
            'clientChecklist',
          ],
        },
      },
    });

    planData = JSON.parse((structuredResponse.text ?? '{}').trim()) as typeof planData;
  } catch (err) {
    if (!isGeminiUnavailableError(err)) {
      throw err;
    }
    const fallbackModpacks = await searchFallbackModpacksForPrompt({
      prompt: params.prompt,
      preferredLoader: params.preferredLoader,
      preferredMcVersion: params.preferredMcVersion,
      limit: 6,
    });
    throw new AiUnavailableFallbackError(fallbackModpacks, AI_UNAVAILABLE_NOTICE);
  }

  const finalMcVersion = params.preferredMcVersion || planData.mcVersion || '1.21.1';
  const finalLoader: MinecraftLoader =
    params.preferredLoader || planData.loader || 'fabric';

  // Phase 3: Resolve real Modrinth packages + recursive dependencies
  params.onEvent({
    type: 'progress',
    phase: 'dependencies',
    message: `Résolution des paquets Modrinth (${finalLoader} ${finalMcVersion})...`,
    detail:
      'Vérification stricte de compatibilité entre mods, filtrage client-only et résolution des dépendances.',
  });

  const resolvedRes = await resolvePackagesWithDependencies(
    planData.selectedCandidates ?? [],
    finalLoader,
    finalMcVersion
  );
  let serverPackages = [...resolvedRes.serverPackages];
  let clientOnlyPackages = [...resolvedRes.clientOnlyPackages];
  const compatibilityNotes: string[] = [...resolvedRes.compatibilityNotes];

  // Cross-mod AI compatibility & missing-library verification BEFORE final packaging
  if (serverPackages.length > 0 && finalLoader !== 'vanilla') {
    params.onEvent({
      type: 'progress',
      phase: 'dependencies',
      message: 'Audit de compatibilité inter-mods & librairies serveur...',
      detail: `Vérification des conflits potentiels entre ${serverPackages.length} paquets sur ${finalLoader} ${finalMcVersion}.`,
    });
    try {
      const compatCheck = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Audite cette liste de mods/plugins sélectionnés pour un serveur Minecraft ${finalLoader} ${finalMcVersion} afin d'éviter TOUT crash au démarrage.

Paquets sélectionnés :
${JSON.stringify(
  serverPackages.map((p) => ({
    slug: p.slug,
    title: p.title,
    type: p.projectType,
    role: p.installRole,
  })),
  null,
  2
)}

Vérifie impérativement :
1. Aucun mod client-only caché (rendu/shader/HUD).
2. Aucune incompatibilité connue entre deux mods de cette liste (ex: mods d'optimisation concurrents comme lithium vs canary/radium, double génération de monde conflictuelle, starlight sur 1.20.5+/1.21+).
3. Aucune librairie serveur essentielle manquante (ex: "fabric-api" sur Fabric, "architectury-api", "cloth-config", "geckolib", "kotlin-for-forge" / "fabric-language-kotlin", "curios" / "trinkets", "vault" pour plugins économie) qui ferait crasher un mod déjà présent.
Retourne uniquement les slugs à retirer s'il y a conflit et les librairies requises manquantes à ajouter.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              removeSlugs: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              addMissingLibraries: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    slugOrQuery: { type: Type.STRING },
                    projectType: {
                      type: Type.STRING,
                      enum: ['mod', 'modpack', 'plugin', 'datapack'],
                    },
                    installRole: {
                      type: Type.STRING,
                      enum: [
                        'primary',
                        'dependency',
                        'optimization',
                        'map',
                        'modpack',
                      ],
                    },
                    reason: { type: Type.STRING },
                  },
                  required: [
                    'slugOrQuery',
                    'projectType',
                    'installRole',
                    'reason',
                  ],
                },
              },
              notes: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['removeSlugs', 'addMissingLibraries', 'notes'],
          },
        },
      });

      const audit = JSON.parse((compatCheck.text ?? '{}').trim()) as {
        removeSlugs: string[];
        addMissingLibraries: PackageCandidateInput[];
        notes: string[];
      };

      if (audit.removeSlugs?.length > 0) {
        const dropSet = new Set(
          audit.removeSlugs.map((s) => s.toLowerCase().trim())
        );
        const dropped = serverPackages.filter(
          (p) =>
            dropSet.has(p.slug.toLowerCase()) ||
            dropSet.has(p.title.toLowerCase())
        );
        if (dropped.length > 0) {
          serverPackages = serverPackages.filter((p) => !dropped.includes(p));
          compatibilityNotes.push(
            `Conflits écartés avant installation : ${dropped.map((d) => d.title).join(', ')}.`
          );
        }
      }

      if (audit.addMissingLibraries?.length > 0) {
        const extraLibs = await resolvePackagesWithDependencies(
          audit.addMissingLibraries,
          finalLoader,
          finalMcVersion
        );
        const existingIds = new Set(serverPackages.map((p) => p.projectId));
        for (const lib of extraLibs.serverPackages) {
          if (!existingIds.has(lib.projectId)) {
            serverPackages.push(lib);
            existingIds.add(lib.projectId);
            compatibilityNotes.push(
              `Librairie de compatibilité ajoutée : ${lib.title} (${lib.versionNumber}).`
            );
          }
        }
        for (const c of extraLibs.clientOnlyPackages) {
          if (!clientOnlyPackages.some((x) => x.projectId === c.projectId)) {
            clientOnlyPackages.push(c);
          }
        }
      }
      for (const n of audit.notes ?? []) {
        if (n && !compatibilityNotes.includes(n)) compatibilityNotes.push(n);
      }
    } catch {
      // Keep Modrinth deterministic compatibility verification
    }
  }

  // Enrich inspirations with Modrinth modpack icons if matching
  const inspirations: ServerInspiration[] = (planData.inspirations ?? []).map(
    (insp) => {
      const matchedPack = modpackHits.find(
        (m) =>
          m.title.toLowerCase().includes(insp.name.toLowerCase()) ||
          insp.name.toLowerCase().includes(m.title.toLowerCase())
      );
      return {
        ...insp,
        iconUrl: matchedPack?.icon_url ?? null,
      };
    }
  );

  // Phase 4: Resolve official server.jar & generate configuration files
  params.onEvent({
    type: 'progress',
    phase: 'files',
    message: `Récupération du server.jar officiel (${finalLoader} ${finalMcVersion}) et génération des configs...`,
    detail:
      'Résolution du JAR officiel sur Internet, server.properties, eula.txt, ops.json et script Pterodactyl.',
  });

  const defaults = getLoaderDefaults(finalLoader, finalMcVersion);
  const serverJar = await resolveOfficialServerJar(finalLoader, finalMcVersion);
  const startupVariables: Record<string, string> = {
    ...defaults.startupVars,
    SERVER_JARFILE: serverJar.requiresInstallerStep
      ? 'server.jar'
      : serverJar.filename,
  };

  const recommendedRamMb = Math.min(
    Math.max(planData.recommendedRamMb || 6144, 2048),
    32768
  );
  const maxPlayers = Math.min(Math.max(planData.maxPlayers || 20, 2), 500);

  const clientChecklist: ClientChecklistItem[] = [
    {
      title: `Minecraft Java Edition ${finalMcVersion}`,
      detail: `Installez le profil ${finalLoader.toUpperCase()} pour ${finalMcVersion} via Modrinth App ou Prism Launcher.`,
      url: 'https://modrinth.com/app',
      required: true,
    },
    ...(planData.clientChecklist ?? []),
  ];

  const files = buildServerFiles({
    name: planData.name || 'Serveur Minecraft IA',
    mcVersion: finalMcVersion,
    loader: finalLoader,
    javaVersion: defaults.javaVersion,
    recommendedRamMb,
    maxPlayers,
    startupVariables,
    serverJar,
    packages: serverPackages,
    clientOnlyPackages,
    clientChecklist,
  });

  const blueprint: ServerBlueprint = {
    id: crypto.randomUUID(),
    name: planData.name || 'Serveur Minecraft IA',
    createdAt: new Date().toISOString(),
    prompt: params.prompt,
    summary: planData.summary,
    mcVersion: finalMcVersion,
    loader: finalLoader,
    loaderVersion: defaults.loaderVersion,
    javaVersion: defaults.javaVersion,
    recommendedRamMb,
    maxPlayers,
    pterodactylEggPreset: defaults.eggPreset,
    serverJar,
    inspirations,
    packages: serverPackages,
    clientOnlyPackages,
    clientChecklist,
    startupVariables,
    files,
    groundingSources: groundingSources.slice(0, 6),
    compatibilityNotes: compatibilityNotes.slice(0, 12),
  };

  return blueprint;
}

export async function buildBlueprintFromModpackFallback(params: {
  projectIdOrSlug: string;
  title?: string;
  loader?: MinecraftLoader;
  mcVersion?: string;
  originalPrompt?: string;
}): Promise<ServerBlueprint> {
  const targetLoader: MinecraftLoader = params.loader ?? 'fabric';
  const targetMcVersion = params.mcVersion ?? '1.21.1';

  const candidates: PackageCandidateInput[] = [
    {
      slugOrQuery: params.projectIdOrSlug,
      projectType: 'modpack',
      installRole: 'modpack',
      reason: 'Modpack existant sélectionné directement sur Modrinth',
    },
  ];
  if (targetLoader === 'fabric' || targetLoader === 'neoforge') {
    candidates.push(
      {
        slugOrQuery: 'ferrite-core',
        projectType: 'mod',
        installRole: 'optimization',
        reason: 'Optimisation mémoire serveur compatible',
      },
      {
        slugOrQuery: 'spark',
        projectType: 'mod',
        installRole: 'optimization',
        reason: 'Profilage et diagnostic TPS serveur',
      }
    );
  }

  const resolved = await resolvePackagesWithDependencies(
    candidates,
    targetLoader,
    targetMcVersion
  );

  const mainPack = resolved.serverPackages.find(
    (p) => p.projectType === 'modpack'
  );
  const packTitle = mainPack?.title || params.title || params.projectIdOrSlug;
  const defaults = getLoaderDefaults(targetLoader, targetMcVersion);
  const serverJar = await resolveOfficialServerJar(targetLoader, targetMcVersion);
  const startupVariables: Record<string, string> = {
    ...defaults.startupVars,
    SERVER_JARFILE: 'server.jar',
  };
  const recommendedRamMb = 6144;
  const maxPlayers = 20;

  const clientChecklist: ClientChecklistItem[] = [
    {
      title: `Modpack ${packTitle} (${targetLoader.toUpperCase()} ${targetMcVersion})`,
      detail:
        'Installez exactement ce modpack via Modrinth App ou Prism Launcher pour rejoindre le serveur sans erreur de version.',
      url:
        mainPack?.modrinthUrl ||
        `https://modrinth.com/modpack/${params.projectIdOrSlug}`,
      required: true,
    },
  ];

  const files = buildServerFiles({
    name: packTitle,
    mcVersion: targetMcVersion,
    loader: targetLoader,
    javaVersion: defaults.javaVersion,
    recommendedRamMb,
    maxPlayers,
    startupVariables,
    serverJar,
    packages: resolved.serverPackages,
    clientOnlyPackages: resolved.clientOnlyPackages,
    clientChecklist,
  });

  return {
    id: crypto.randomUUID(),
    name: packTitle,
    createdAt: new Date().toISOString(),
    prompt: params.originalPrompt || `Modpack ${packTitle}`,
    summary: `Serveur préparé directement à partir du modpack Modrinth "${packTitle}" (${targetLoader} ${targetMcVersion}) sans recours à l’IA.`,
    mcVersion: targetMcVersion,
    loader: targetLoader,
    loaderVersion: defaults.loaderVersion,
    javaVersion: defaults.javaVersion,
    recommendedRamMb,
    maxPlayers,
    pterodactylEggPreset: defaults.eggPreset,
    serverJar,
    inspirations: mainPack
      ? [
          {
            name: mainPack.title,
            sourceType: 'modrinth_modpack',
            url: mainPack.modrinthUrl,
            summary: mainPack.description,
            keyTakeaways: [
              `Base complète ${targetLoader} ${targetMcVersion} vérifiée sur Modrinth`,
            ],
            iconUrl: mainPack.iconUrl,
          },
        ]
      : [],
    packages: resolved.serverPackages,
    clientOnlyPackages: resolved.clientOnlyPackages,
    clientChecklist,
    startupVariables,
    files,
    groundingSources: [],
    compatibilityNotes: resolved.compatibilityNotes,
  };
}

export async function modifyBlueprintWithAi(params: {
  blueprint: ServerBlueprint;
  instruction: string;
}): Promise<AiModifyResult> {
  const bp = params.blueprint;

  const compactContext = {
    name: bp.name,
    summary: bp.summary,
    mcVersion: bp.mcVersion,
    loader: bp.loader,
    recommendedRamMb: bp.recommendedRamMb,
    maxPlayers: bp.maxPlayers,
    startupVariables: bp.startupVariables,
    packages: bp.packages.map((p) => ({
      slug: p.slug,
      title: p.title,
      type: p.projectType,
      directory: p.targetDirectory,
    })),
    files: bp.files.map((f) => ({
      path: f.path,
      language: f.language,
      content: f.content.slice(0, 3000),
    })),
  };

  let response;
  try {
    const ai = getGeminiClient();
    response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Tu es l'administrateur IA complet de ce serveur Minecraft sur Pterodactyl.
L'utilisateur te demande une modification précise. Tu as le pouvoir de modifier :
- Les paramètres généraux (name, summary, mcVersion, loader, recommendedRamMb, maxPlayers)
- Les variables de démarrage Pterodactyl (startupVariableUpdates)
- La liste des paquets Modrinth (packagesToAdd / packagesToRemove)
- N'importe quel fichier du serveur (/server.properties, /ops.json, /whitelist.json, /bukkit.yml, /spigot.yml, /config/paper-global.yml, ou tout nouveau fichier demandé via filePatches avec le contenu COMPLET du fichier modifié).

=== ÉTAT ACTUEL DU SERVEUR ===
${JSON.stringify(compactContext, null, 2)}

=== INSTRUCTION UTILISATEUR ===
"${params.instruction}"

Règles :
- Pour chaque fichier modifié dans filePatches, fournis le contenu COMPLET et valide du fichier (pas de "..." ni de diff partiel).
- Si l'utilisateur demande un nouveau mod/plugin/datapack, ajoute-le dans packagesToAdd avec un slug Modrinth ou une requête claire.
- Réponds en français dans summary et changes.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            changes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            updatedName: { type: Type.STRING },
            updatedSummary: { type: Type.STRING },
            updatedMcVersion: { type: Type.STRING },
            updatedLoader: {
              type: Type.STRING,
              enum: [
                'unchanged',
                'fabric',
                'neoforge',
                'forge',
                'paper',
                'purpur',
                'vanilla',
              ],
            },
            updatedRamMb: { type: Type.INTEGER },
            updatedMaxPlayers: { type: Type.INTEGER },
            startupVariableUpdates: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  key: { type: Type.STRING },
                  value: { type: Type.STRING },
                },
                required: ['key', 'value'],
              },
            },
            packagesToAdd: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  slugOrQuery: { type: Type.STRING },
                  projectType: {
                    type: Type.STRING,
                    enum: ['mod', 'modpack', 'plugin', 'datapack'],
                  },
                  installRole: {
                    type: Type.STRING,
                    enum: [
                      'primary',
                      'dependency',
                      'optimization',
                      'map',
                      'modpack',
                    ],
                  },
                  reason: { type: Type.STRING },
                },
                required: ['slugOrQuery', 'projectType', 'installRole', 'reason'],
              },
            },
            packagesToRemove: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            filePatches: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  content: { type: Type.STRING },
                  description: { type: Type.STRING },
                  language: {
                    type: Type.STRING,
                    enum: [
                      'properties',
                      'yaml',
                      'json',
                      'bash',
                      'markdown',
                      'text',
                    ],
                  },
                },
                required: ['path', 'content', 'description', 'language'],
              },
            },
          },
          required: [
            'summary',
            'changes',
            'updatedLoader',
            'startupVariableUpdates',
            'packagesToAdd',
            'packagesToRemove',
            'filePatches',
          ],
        },
      },
    });
  } catch (err) {
    if (isGeminiUnavailableError(err)) {
      throw new Error(
        'Désolé, l’IA ne répond pas actuellement (trop d’utilisateurs en cours). Veuillez réessayer plus tard.'
      );
    }
    throw err;
  }

  const plan = JSON.parse((response.text ?? '{}').trim()) as {
    summary: string;
    changes: string[];
    updatedName?: string;
    updatedSummary?: string;
    updatedMcVersion?: string;
    updatedLoader: MinecraftLoader | 'unchanged';
    updatedRamMb?: number;
    updatedMaxPlayers?: number;
    startupVariableUpdates: { key: string; value: string }[];
    packagesToAdd: PackageCandidateInput[];
    packagesToRemove: string[];
    filePatches: ServerFileEntry[];
  };

  const nextLoader: MinecraftLoader =
    plan.updatedLoader && plan.updatedLoader !== 'unchanged'
      ? plan.updatedLoader
      : bp.loader;
  const nextMcVersion =
    plan.updatedMcVersion && plan.updatedMcVersion.trim().length >= 3
      ? plan.updatedMcVersion.trim()
      : bp.mcVersion;
  const nextName =
    plan.updatedName && plan.updatedName.trim().length > 0
      ? plan.updatedName.trim()
      : bp.name;
  const nextSummary =
    plan.updatedSummary && plan.updatedSummary.trim().length > 0
      ? plan.updatedSummary.trim()
      : bp.summary;
  const nextRamMb =
    plan.updatedRamMb && plan.updatedRamMb >= 1024
      ? Math.min(plan.updatedRamMb, 65536)
      : bp.recommendedRamMb;
  const nextMaxPlayers =
    plan.updatedMaxPlayers && plan.updatedMaxPlayers >= 1
      ? Math.min(plan.updatedMaxPlayers, 1000)
      : bp.maxPlayers;

  const loaderOrVersionChanged =
    nextLoader !== bp.loader || nextMcVersion !== bp.mcVersion;

  let nextPackages = [...bp.packages];
  if (plan.packagesToRemove.length > 0) {
    const removeSet = new Set(
      plan.packagesToRemove.map((s) => s.toLowerCase().trim())
    );
    nextPackages = nextPackages.filter(
      (p) =>
        !removeSet.has(p.slug.toLowerCase()) &&
        !removeSet.has(p.title.toLowerCase()) &&
        !removeSet.has(p.projectId.toLowerCase())
    );
  }

  let nextClientOnly = [...bp.clientOnlyPackages];
  if (plan.packagesToAdd.length > 0) {
    const addedRes = await resolvePackagesWithDependencies(
      plan.packagesToAdd,
      nextLoader,
      nextMcVersion
    );
    const existingIds = new Set(nextPackages.map((p) => p.projectId));
    for (const pkg of addedRes.serverPackages) {
      if (!existingIds.has(pkg.projectId)) {
        nextPackages.push(pkg);
        existingIds.add(pkg.projectId);
      }
    }
    const clientIds = new Set(nextClientOnly.map((p) => p.projectId));
    for (const c of addedRes.clientOnlyPackages) {
      if (!clientIds.has(c.projectId)) {
        nextClientOnly.push(c);
        clientIds.add(c.projectId);
      }
    }
  }

  const defaults = getLoaderDefaults(nextLoader, nextMcVersion);
  const nextServerJar =
    loaderOrVersionChanged || !bp.serverJar
      ? await resolveOfficialServerJar(nextLoader, nextMcVersion)
      : bp.serverJar;

  const nextStartupVars: Record<string, string> = {
    ...(loaderOrVersionChanged ? defaults.startupVars : bp.startupVariables),
    SERVER_JARFILE: nextServerJar.requiresInstallerStep
      ? 'server.jar'
      : nextServerJar.filename,
  };
  for (const upd of plan.startupVariableUpdates ?? []) {
    if (upd.key.trim()) {
      nextStartupVars[upd.key.trim()] = upd.value;
    }
  }

  // Merge existing files + AI file patches
  const fileMap = new Map<string, ServerFileEntry>();
  for (const f of bp.files) {
    fileMap.set(f.path, f);
  }
  for (const patch of plan.filePatches ?? []) {
    try {
      const safePath = sanitizeVirtualPath(patch.path);
      fileMap.set(safePath, {
        path: safePath,
        content: patch.content,
        description: patch.description,
        language: patch.language,
      });
    } catch {
      // Ignore unsafe paths
    }
  }

  const mergedFiles = buildServerFiles({
    name: nextName,
    mcVersion: nextMcVersion,
    loader: nextLoader,
    javaVersion: defaults.javaVersion,
    recommendedRamMb: nextRamMb,
    maxPlayers: nextMaxPlayers,
    startupVariables: nextStartupVars,
    serverJar: nextServerJar,
    packages: nextPackages,
    clientOnlyPackages: nextClientOnly,
    clientChecklist: bp.clientChecklist,
    preserveFiles: Array.from(fileMap.values()),
  });

  const updatedBlueprint: ServerBlueprint = {
    ...bp,
    name: nextName,
    summary: nextSummary,
    mcVersion: nextMcVersion,
    loader: nextLoader,
    loaderVersion: defaults.loaderVersion,
    javaVersion: defaults.javaVersion,
    recommendedRamMb: nextRamMb,
    maxPlayers: nextMaxPlayers,
    pterodactylEggPreset: defaults.eggPreset,
    serverJar: nextServerJar,
    packages: nextPackages,
    clientOnlyPackages: nextClientOnly,
    startupVariables: nextStartupVars,
    files: mergedFiles,
  };

  return {
    summary: plan.summary,
    changes: plan.changes ?? [],
    blueprint: updatedBlueprint,
  };
}

export interface AutoHealPlan {
  diagnosis: string;
  rootCauseCategory:
    | 'missing_jar'
    | 'java_version'
    | 'mod_dependency'
    | 'config_error'
    | 'eula_missing'
    | 'port_or_memory'
    | 'healthy'
    | 'other';
  recommendedJavaVersion: number;
  recommendedRamMb: number;
  updatedLoader: MinecraftLoader | 'unchanged';
  updatedMcVersion: string;
  reinstallServerJar: boolean;
  ensureServerJarRenamed: boolean;
  packagesToAdd: PackageCandidateInput[];
  packagesToRemove: string[];
  remoteFilesToDelete: string[];
  filePatches: ServerFileEntry[];
  startupVariableUpdates: { key: string; value: string }[];
  explanationSteps: string[];
  internetSources: GroundingSource[];
}

export async function diagnoseAndPlanAutoHealWithAi(params: {
  blueprint: ServerBlueprint;
  errorLogs: string;
  remoteFiles: { path: string; sizeBytes: number; isFile: boolean }[];
  dockerImage?: string;
  eggJarFilename?: string;
  startupCommand?: string;
  integrityIssues: { path: string; status: string; detail: string }[];
  learnedHints?: string[];
  previousAttempts?: string[];
}): Promise<AutoHealPlan> {
  let ai: GoogleGenAI | null = null;
  try {
    ai = getGeminiClient();
  } catch {
    ai = null;
  }
  const bp = params.blueprint;

  const contextSnapshot = {
    server: {
      name: bp.name,
      mcVersion: bp.mcVersion,
      loader: bp.loader,
      javaVersion: bp.javaVersion,
      recommendedRamMb: bp.recommendedRamMb,
      startupVariables: bp.startupVariables,
    },
    pterodactylRuntime: {
      dockerImage: params.dockerImage ?? 'inconnu',
      eggJarFilename: params.eggJarFilename ?? 'server.jar',
      startupCommand: params.startupCommand ?? 'java -jar server.jar',
    },
    remoteFilesOnDisk: params.remoteFiles.slice(0, 80),
    integrityIssues: params.integrityIssues,
    packages: bp.packages.map((p) => ({
      slug: p.slug,
      title: p.title,
      filename: p.filename,
      targetDirectory: p.targetDirectory,
      projectType: p.projectType,
    })),
    keyConfigFiles: bp.files
      .filter((f) =>
        ['/server.properties', '/eula.txt', '/ops.json', '/whitelist.json'].includes(
          f.path
        )
      )
      .map((f) => ({ path: f.path, content: f.content.slice(0, 1500) })),
  };

  // Step A: Search Internet via Google Search grounding for the exact copied error message
  let webSolutionsSummary = '';
  const internetSources: GroundingSource[] = [];
  if (ai && params.errorLogs.trim().length > 8) {
    try {
      const { result: searchRes } = await withGeminiRetry(() =>
        ai!.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Recherche sur Internet la solution exacte à cette erreur de serveur Minecraft (${bp.loader} ${bp.mcVersion}, Pterodactyl) :
${params.errorLogs.slice(0, 2500)}

Identifie la cause précise et les actions concrètes pour corriger ce crash (dépendance manquante, conflit entre mods, version Java, server.jar manquant/renommage, config ou plugin incompatible).`,
          config: {
            tools: [{ googleSearch: {} }],
          },
        })
      );
      webSolutionsSummary = searchRes.text ?? '';
      const chunks =
        searchRes.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      for (const chunk of chunks) {
        if (chunk.web?.uri && chunk.web?.title) {
          internetSources.push({
            title: chunk.web.title,
            uri: chunk.web.uri,
          });
        }
      }
    } catch {
      // Fallback to direct SRE reasoning if search grounding is unavailable
    }
  }

  const learnedBlock =
    params.learnedHints && params.learnedHints.length > 0
      ? `\n=== SOLUTIONS APPRISES PRÉCÉDEMMENT PAR NEXUS ===\n${params.learnedHints.join('\n')}\n`
      : '';
  const attemptsBlock =
    params.previousAttempts && params.previousAttempts.length > 0
      ? `\n=== TENTATIVES DÉJÀ ESSAYÉES SANS SUCCÈS (NE PAS RÉPÉTER, TROUVE UNE AUTRE APPROCHE) ===\n${params.previousAttempts.join('\n')}\n`
      : '';

  try {
    if (!ai) {
      throw new AiUnavailableFallbackError([], 'Clé Gemini absente.');
    }
    const { result: response } = await withGeminiRetry(() =>
      ai!.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Tu es un ingénieur SRE & architecte Minecraft expert en Pterodactyl Panel.
Une erreur ou anomalie a été détectée sur le serveur Minecraft ci-dessous. Tu dois analyser la cause racine EXACTEMENT et produire un plan de réparation automatique complet qui va être exécuté immédiatement sur le serveur.

=== LOGS / ERREUR CONSOLE ===
${params.errorLogs.slice(0, 6000) || 'Aucune trace console fournie : inspecte les anomalies d’intégrité et fichiers sur disque.'}
${learnedBlock}${attemptsBlock}
=== SOLUTIONS TROUVÉES SUR INTERNET ===
${webSolutionsSummary.slice(0, 3000) || 'Analyse directe à partir des logs et de l’état du conteneur.'}

=== ÉTAT DU SERVEUR & PTERODACTYL ===
${JSON.stringify(contextSnapshot, null, 2)}

Règles strictes de correction :
1. Si "HeadlessException", "javax.swing.JOptionPane", ou "SimpleInstaller.launchGui" apparaît : l'installeur Forge/NeoForge a été exécuté directement en mode GUI au lieu du mode serveur headless ! Inspecte attentivement les 15 à 25 lignes JUSTE AVANT JOptionPane/SimpleInstaller.launchGui dans les logs pour identifier la cause d'origine (Java incompatible, téléchargement échoué ou fichier corrompu). Mets OBLIGATOIREMENT reinstallServerJar=true et ensureServerJarRenamed=false (Nexus installera le lanceur headless Forge-Server-Starter en /server.jar avec /forge-auto-install.txt, /server_starter.conf eula_prompt=false et --installServer automatique sans GUI).
2. Si "Unable to access jarfile", "Invalid or corrupt jarfile", ou server.jar absent/trop petit (<50KB) : mets reinstallServerJar=true, et mets SERVER_JARFILE="server.jar" dans startupVariableUpdates.
3. Si erreur Java (ex: java_25 incompatible, UnsupportedClassVersionError, class file version, Mixin/ASM crash, ou "Java X or newer is required") : indique recommendedJavaVersion (21 pour 1.20.5/1.21+, 17 pour 1.17-1.20.4, 8 pour 1.12.2/1.16.5). Sinon mets 0.
4. Si erreur EULA ("agree to the EULA") : ajoute /eula.txt ("eula=true") dans filePatches.
5. Si mod/plugin manquant ou dépendance manquante (ex: "Mod X requires Mod Y" ou "Could not load plugin") : ajoute la dépendance exacte dans packagesToAdd (slug Modrinth ou nom exact).
6. Si un mod/plugin précis cause un crash ou est incompatible (ex: mod client-only sur serveur comme Sodium/Iris/OptiFine/ReplayMod, ou conflit entre deux mods) : ajoute son slug dans packagesToRemove ET son chemin complet dans remoteFilesToDelete (ex: "/mods/sodium-fabric.jar").
7. Si erreur port/mémoire/config/tick watchdog (ex: max-tick-time, server-ip, OutOfMemoryError, invalid server.properties) : corrige le fichier complet dans filePatches ou augmente recommendedRamMb.
8. Tout le texte de diagnostic et explanationSteps doit être en français clair, précis et orienté action.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            diagnosis: { type: Type.STRING },
            rootCauseCategory: {
              type: Type.STRING,
              enum: [
                'missing_jar',
                'java_version',
                'mod_dependency',
                'config_error',
                'eula_missing',
                'port_or_memory',
                'healthy',
                'other',
              ],
            },
            recommendedJavaVersion: { type: Type.INTEGER },
            recommendedRamMb: { type: Type.INTEGER },
            updatedLoader: {
              type: Type.STRING,
              enum: [
                'unchanged',
                'fabric',
                'neoforge',
                'forge',
                'paper',
                'purpur',
                'vanilla',
              ],
            },
            updatedMcVersion: { type: Type.STRING },
            reinstallServerJar: { type: Type.BOOLEAN },
            ensureServerJarRenamed: { type: Type.BOOLEAN },
            packagesToAdd: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  slugOrQuery: { type: Type.STRING },
                  projectType: {
                    type: Type.STRING,
                    enum: ['mod', 'modpack', 'plugin', 'datapack'],
                  },
                  installRole: {
                    type: Type.STRING,
                    enum: [
                      'primary',
                      'dependency',
                      'optimization',
                      'map',
                      'modpack',
                    ],
                  },
                  reason: { type: Type.STRING },
                },
                required: ['slugOrQuery', 'projectType', 'installRole', 'reason'],
              },
            },
            packagesToRemove: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            remoteFilesToDelete: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            filePatches: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  content: { type: Type.STRING },
                  description: { type: Type.STRING },
                  language: {
                    type: Type.STRING,
                    enum: [
                      'properties',
                      'yaml',
                      'json',
                      'bash',
                      'markdown',
                      'text',
                    ],
                  },
                },
                required: ['path', 'content', 'description', 'language'],
              },
            },
            startupVariableUpdates: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  key: { type: Type.STRING },
                  value: { type: Type.STRING },
                },
                required: ['key', 'value'],
              },
            },
            explanationSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'diagnosis',
            'rootCauseCategory',
            'recommendedJavaVersion',
            'recommendedRamMb',
            'updatedLoader',
            'updatedMcVersion',
            'reinstallServerJar',
            'ensureServerJarRenamed',
            'packagesToAdd',
            'packagesToRemove',
            'remoteFilesToDelete',
            'filePatches',
            'startupVariableUpdates',
            'explanationSteps',
          ],
        },
      },
    })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Omit<
      AutoHealPlan,
      'internetSources'
    >;
    return {
      ...parsed,
      internetSources: internetSources.slice(0, 6),
    };
  } catch (err) {
    if (!isGeminiUnavailableError(err)) {
      throw err;
    }
    const logs = params.errorLogs ?? '';
    const isJarOrGui =
      /(?:HeadlessException|JOptionPane|SimpleInstaller|Unable to access jarfile|corrupt jarfile)/i.test(
        logs
      );
    const isJavaErr =
      /(?:UnsupportedClassVersionError|class file version|Java \d+ or newer|java_25)/i.test(
        logs
      );
    return {
      diagnosis:
        'Désolé, l’IA ne répond pas actuellement (trop de demandes). Correctifs automatiques de secours appliqués ; veuillez réessayer plus tard si l’erreur persiste.',
      rootCauseCategory: isJarOrGui
        ? 'missing_jar'
        : isJavaErr
          ? 'java_version'
          : 'other',
      recommendedJavaVersion: bp.javaVersion,
      recommendedRamMb: bp.recommendedRamMb,
      updatedLoader: 'unchanged',
      updatedMcVersion: bp.mcVersion,
      reinstallServerJar: isJarOrGui || params.integrityIssues.length > 0,
      ensureServerJarRenamed: false,
      packagesToAdd: [],
      packagesToRemove: [],
      remoteFilesToDelete: [],
      filePatches: [],
      startupVariableUpdates: [{ key: 'SERVER_JARFILE', value: 'server.jar' }],
      explanationSteps: [
        'Mode de secours activé suite à la saturation temporaire du modèle IA.',
        'Vérification du server.jar, de l’EULA, de la version Java Docker et des fichiers requis.',
      ],
      internetSources: [],
    };
  }
}

const VALID_BOT_TABS = new Set<WorkspaceTab>([
  'hub',
  'stats',
  'support',
  'completeness',
  'inventory',
  'architect',
  'catalog',
  'files',
  'console',
  'assistant',
  'modules',
  'ptero-provision',
  'api-gateway',
  'account',
  'audit-logs',
]);

export async function runGeneralAiAssistant(params: {
  prompt: string;
  mode: AiAssistantTaskMode;
  activeBlueprint?: ServerBlueprint | null;
  enterpriseContextSummary?: string;
  history?: { role: 'user' | 'assistant'; text: string }[];
}): Promise<AiAssistantResponse> {
  const modeGuidance: Record<AiAssistantTaskMode, string> = {
    config:
      'Génère ou corrige des fichiers de configuration précis (YAML, JSON, properties, Docker/Pterodactyl, Nginx, systemd, plugins).',
    diagnostic:
      'Analyse l’erreur, les tickets SAV ou l’infrastructure, identifie les informations manquantes et donne les étapes exactes de résolution.',
    commands:
      'Fournis des commandes exactes (Minecraft, LuckPerms, Linux SSH, Docker, Nginx, PostgreSQL, Pterodactyl) prêtes à exécuter.',
    custom:
      'Agis en véritable Bot de Contrôle et Copilote de direction d’entreprise d’hébergement : analyse l’état complet, détecte ce qui manque et propose des actions directes.',
  };

  const bpContext = params.activeBlueprint
    ? `\nContexte serveur Minecraft actif sélectionné :
- Nom : ${params.activeBlueprint.name}
- Version Minecraft : ${params.activeBlueprint.mcVersion}
- Loader : ${params.activeBlueprint.loader} (Java ${params.activeBlueprint.javaVersion})
- RAM : ${params.activeBlueprint.recommendedRamMb} Mo
- Paquets (${params.activeBlueprint.packages.length}) : ${params.activeBlueprint.packages
        .slice(0, 15)
        .map((p) => `${p.title} (${p.slug})`)
        .join(', ')}`
    : '\nAucun serveur Minecraft actif sélectionné.';

  const enterpriseCtx = params.enterpriseContextSummary
    ? `\nÉtat temps réel complet de l'entreprise Nexus :\n${params.enterpriseContextSummary}`
    : '';

  const historyText =
    params.history && params.history.length > 0
      ? `\nHistorique récent de la discussion :\n${params.history
          .slice(-6)
          .map(
            (h) =>
              `${h.role === 'user' ? 'Admin' : 'Nexus'} : ${h.text.slice(0, 500)}`
          )
          .join('\n')}`
      : '';

  if (!process.env.GEMINI_API_KEY?.trim()) {
    return {
      answer:
        'Clé GEMINI_API_KEY manquante côté serveur. Configurez-la dans Settings > Secrets pour activer le Bot & Copilote Nexus.',
      artifacts: [],
      sources: [],
      aiUnavailable: true,
      retryable: false,
      fallbackMessage: 'Clé GEMINI_API_KEY manquante côté serveur.',
    };
  }

  try {
    const ai = getGeminiClient();
    const { result: response, attempts } = await withGeminiRetry(
      () =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Tu es Nexus, l'IA et Bot de contrôle central d'une entreprise d'hébergement (serveurs de jeux Minecraft/Pterodactyl, VPS Linux, bases de données, sites web, télémétrie et service client).
Mode demandé : ${params.mode} — ${modeGuidance[params.mode]}
${bpContext}
${enterpriseCtx}
${historyText}

Demande actuelle de l'administrateur :
"${params.prompt}"

Instructions :
1. Réponds de façon concise, structurée et immédiatement actionnable en français dans "answer".
2. Si des scripts, configs ou commandes sont utiles, mets-les dans "artifacts".
3. Si tu remarques des informations manquantes ou des anomalies dans l'infrastructure/demande, liste-les dans "missingInfoDetected".
4. Propose 1 à 3 boutons d'action Nexus pertinents dans "suggestedActions" parmi ces targetTab exacts : stats, support, completeness, inventory, architect, catalog, files, console, ptero-provision, api-gateway, account, audit-logs (actionType parmi: navigate, audit_info, install_stack, triage_tickets, open_connect_modal).`,
          config: {
            tools: [{ googleSearch: {} }],
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                answer: { type: Type.STRING },
                missingInfoDetected: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                suggestedActions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      description: { type: Type.STRING },
                      actionType: { type: Type.STRING },
                      targetTab: { type: Type.STRING },
                    },
                    required: ['label', 'description', 'actionType', 'targetTab'],
                  },
                },
                artifacts: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      language: { type: Type.STRING },
                      content: { type: Type.STRING },
                    },
                    required: ['title', 'language', 'content'],
                  },
                },
              },
              required: ['answer', 'artifacts'],
            },
          },
        }),
      { maxAttempts: 4, baseDelayMs: 1000, maxDelayMs: 4000 }
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      answer?: string;
      missingInfoDetected?: string[];
      suggestedActions?: {
        label?: string;
        description?: string;
        actionType?: string;
        targetTab?: string;
      }[];
      artifacts?: { title: string; language: string; content: string }[];
    };

    const chunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const sources: GroundingSource[] = [];
    const seen = new Set<string>();
    for (const chunk of chunks) {
      const uri = chunk.web?.uri;
      const title = chunk.web?.title;
      if (uri && title && !seen.has(uri)) {
        seen.add(uri);
        sources.push({ title, uri });
      }
    }

    const suggestedActions: BotActionProposal[] = (parsed.suggestedActions ?? [])
      .filter(
        (a) =>
          a.label &&
          a.targetTab &&
          VALID_BOT_TABS.has(a.targetTab as WorkspaceTab)
      )
      .slice(0, 3)
      .map((a) => ({
        label: String(a.label).slice(0, 50),
        description: String(a.description || '').slice(0, 120),
        actionType: (
          ['navigate', 'audit_info', 'install_stack', 'triage_tickets', 'open_connect_modal'].includes(
            String(a.actionType)
          )
            ? a.actionType
            : 'navigate'
        ) as BotActionProposal['actionType'],
        targetTab: a.targetTab as WorkspaceTab,
      }));

    return {
      answer: parsed.answer?.trim() || 'Réponse générée par Nexus.',
      artifacts: Array.isArray(parsed.artifacts) ? parsed.artifacts : [],
      sources: sources.slice(0, 6),
      missingInfoDetected: Array.isArray(parsed.missingInfoDetected)
        ? parsed.missingInfoDetected.filter((x): x is string => typeof x === 'string')
        : [],
      suggestedActions,
      retryAttempts: attempts,
    };
  } catch (err) {
    if (isGeminiTransientSaturationError(err)) {
      return {
        answer:
          'Le système IA est momentanément saturé — renvoi automatique de la demande en cours.',
        artifacts: [],
        sources: [],
        aiUnavailable: true,
        retryable: true,
        retryAfterMs: 3000,
        fallbackMessage:
          'Système IA temporairement saturé — reprise automatique en cours.',
      };
    }
    if (isMissingGeminiKeyError(err)) {
      return {
        answer:
          'La clé API Gemini est invalide ou manquante côté serveur. Vérifiez-la dans Settings > Secrets.',
        artifacts: [],
        sources: [],
        aiUnavailable: true,
        retryable: false,
        fallbackMessage: 'Clé API Gemini invalide ou manquante.',
      };
    }
    throw err;
  }
}

export interface UnknownEntryInspectionInput {
  currentPath: string;
  isFile: boolean;
  sizeBytes: number;
  contentPreview?: string;
  childEntries?: string[];
}

export interface UnknownEntryInspectionDecision {
  currentPath: string;
  detectedRole: string;
  recommendedPath: string;
  shouldRename: boolean;
  reason: string;
}

export async function inspectUnknownServerEntriesWithAi(params: {
  mcVersion: string;
  loader: MinecraftLoader;
  knownExpectedPaths: string[];
  unknownEntries: UnknownEntryInspectionInput[];
}): Promise<UnknownEntryInspectionDecision[]> {
  if (params.unknownEntries.length === 0) return [];
  if (!process.env.GEMINI_API_KEY?.trim()) return [];

  try {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Tu es un expert en architecture et dépannage de serveurs Minecraft (${params.loader} ${params.mcVersion} sur Pterodactyl).
Lors de la vérification du serveur, des fichiers ou dossiers inconnus (ou potentiellement mal nommés / contenant une faute de frappe) ont été détectés.
Pour CHAQUE élément ci-dessous, tu as accès soit à un aperçu du contenu À L'INTÉRIEUR du fichier, soit à la liste des fichiers À L'INTÉRIEUR du dossier.

=== FICHIERS / DOSSIERS ATTENDUS SUR CE SERVEUR ===
${JSON.stringify(params.knownExpectedPaths.slice(0, 60))}

=== ÉLÉMENTS INCONNUS À ANALYSER ===
${JSON.stringify(params.unknownEntries.slice(0, 20), null, 2)}

Instructions strictes :
1. Lis attentivement ce qu'il y a À L'INTÉRIEUR de chaque fichier (contentPreview) ou dossier (childEntries) pour comprendre ce qu'il est censé faire en temps normal sur un serveur Minecraft.
2. Si son nom contient une faute de frappe (ex: "/sever.properties" -> "/server.properties", "/eulaa.txt" -> "/eula.txt", "/ops.jsn" -> "/ops.json", "/whitlist.json" -> "/whitelist.json", "/servre.jar" -> "/server.jar", "/modss" -> "/mods", "/mdos" -> "/mods", "/plugns" -> "/plugins", "/confg" -> "/config", "/wrold" -> "/world", "/datapcks" -> "/world/datapacks", "/bukit.yml" -> "/bukkit.yml") ou s'il a été placé au mauvais endroit (ex: config Paper à la racine au lieu de "/config/paper-global.yml", ou un mod/plugin dans le mauvais dossier), mets shouldRename=true et indique le chemin EXACT corrigé dans recommendedPath (toujours commençant par "/").
3. Si le fichier/dossier est déjà légitime, utile tel quel ou ne correspond à aucune faute de frappe / mauvais dossier, mets shouldRename=false et recommendedPath=currentPath.
4. Rédige detectedRole et reason en français clair en citant brièvement ce que tu as vu à l'intérieur.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            decisions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  currentPath: { type: Type.STRING },
                  detectedRole: { type: Type.STRING },
                  recommendedPath: { type: Type.STRING },
                  shouldRename: { type: Type.BOOLEAN },
                  reason: { type: Type.STRING },
                },
                required: [
                  'currentPath',
                  'detectedRole',
                  'recommendedPath',
                  'shouldRename',
                  'reason',
                ],
              },
            },
          },
          required: ['decisions'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      decisions?: UnknownEntryInspectionDecision[];
    };
    return Array.isArray(parsed.decisions) ? parsed.decisions : [];
  } catch {
    // Graceful fallback: deterministic inspection handles common typos & file signatures
    return [];
  }
}

export interface VpsAutoSolvePlan {
  errorSignature: string;
  diagnosis: string;
  remediationCommands: string[];
  explanation: string;
  internetSources: GroundingSource[];
}

export async function diagnoseAndSolveVpsErrorWithAi(params: {
  machineType: string;
  installScope: string;
  panelUrl: string;
  consoleOutput: string;
  attemptNumber: number;
  previousAttempts?: string[];
  learnedHints?: string[];
}): Promise<VpsAutoSolvePlan> {
  let ai: GoogleGenAI | null = null;
  try {
    ai = getGeminiClient();
  } catch {
    ai = null;
  }
  const excerpt = params.consoleOutput.slice(-6000);
  const internetSources: GroundingSource[] = [];
  let webSummary = '';

  // 1. Search the Internet via Google Search grounding for the exact SSH console error
  if (ai && excerpt.trim().length > 10) {
    try {
      const { result: searchRes } = await withGeminiRetry(() =>
        ai!.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Recherche sur Internet la solution Linux exacte pour réparer cette erreur d'installation ou HTTP Pterodactyl / VPS (${params.machineType}, portée ${params.installScope}, URL ${params.panelUrl}) :
${excerpt.slice(-2500)}

Trouve la commande shell exacte (apt/dpkg, php-fpm socket, composer, mariadb, nginx default_server / sites-enabled / conf.d, port 80, ufw/firewalld, laravel permissions, docker, wings, certbot) qui corrige cette erreur sans casser le système.`,
          config: {
            tools: [{ googleSearch: {} }],
          },
        })
      );
      webSummary = searchRes.text ?? '';
      const chunks =
        searchRes.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      for (const chunk of chunks) {
        if (chunk.web?.uri && chunk.web?.title) {
          internetSources.push({
            title: chunk.web.title,
            uri: chunk.web.uri,
          });
        }
      }
    } catch {
      // Fallback gracefully if search grounding is temporarily unavailable
    }
  }

  try {
    if (!ai) {
      throw new Error('Clé Gemini absente.');
    }
    const { result: response } = await withGeminiRetry(() =>
      ai!.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Tu es un administrateur système Linux senior expert en installation automatisée de Pterodactyl Panel, Nginx, PHP 8.3 FPM, MariaDB, Redis et Wings Docker.
Une erreur s'est produite pendant l'installation SSH ou la vérification HTTP réelle du Panel sur le VPS. Tu viens de lire la console et les diagnostics ci-dessous. Tu DOIS trouver la cause exacte et fournir une liste ordonnée de commandes bash non-interactives (prêtes à exécuter en root/sudo) pour réparer le VPS afin que le Panel Pterodactyl réponde réellement en HTTP sans afficher "Welcome to nginx!" ni erreur 502/500.

OS cible : ${params.machineType}
Portée : ${params.installScope}
URL du site Pterodactyl : ${params.panelUrl}
Tentative de réparation n°${params.attemptNumber}

=== DERNIÈRES LIGNES DE LA CONSOLE & DIAGNOSTICS HTTP/NGINX ===
${excerpt}

=== SOLUTIONS APPRISES PRÉCÉDEMMENT ===
${(params.learnedHints ?? []).join('\n') || 'Aucune'}

=== TENTATIVES PRÉCÉDENTES (NE PAS RÉPÉTER CELLES QUI ONT ÉCHOUÉ) ===
${(params.previousAttempts ?? []).join('\n') || 'Aucune'}

=== SOLUTIONS TROUVÉES SUR INTERNET ===
${webSummary.slice(0, 3000) || 'Analyse directe des logs SSH.'}

Règles strictes :
- Si le serveur affiche "Welcome to nginx!", supprime les vhosts par défaut (/etc/nginx/sites-enabled/default, /etc/nginx/conf.d/default.conf), vérifie si /etc/nginx/nginx.conf contient un bloc server inline ou n'inclut pas sites-enabled, configure pterodactyl.conf avec "default_server" et root /var/www/pterodactyl/public, et recharge Nginx.
- Si erreur 502 / fastcgi_pass / socket PHP-FPM, vérifie le socket réel (/run/php/php*-fpm.sock ou /run/php-fpm/www.sock), adapte user/listen.owner à www-data ou nginx, démarre php-fpm et recharge nginx.
- Chaque commande doit être non-interactive (-y, --no-interaction, DEBIAN_FRONTEND=noninteractive).
- Si tu utilises sudo avec des variables d’environnement, utilise TOUJOURS "sudo env VAR=val commande" (JAMAIS "sudo VAR=val commande" qui échoue avec command not found).
- N'exécute JAMAIS de commande destructive ou de boucle infinie (pas de rm -rf /, pas de reboot, pas de shutdown, pas de while true).
- Fournis un errorSignature court en kebab-case (ex: nginx-welcome-default-page, nginx-502-php-fpm-socket, pterodactyl-laravel-500, firewall-http-blocked, apt-dpkg-lock, port-80-conflict, composer-oom, mariadb-socket-auth).`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              errorSignature: { type: Type.STRING },
              diagnosis: { type: Type.STRING },
              remediationCommands: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              explanation: { type: Type.STRING },
            },
            required: [
              'errorSignature',
              'diagnosis',
              'remediationCommands',
              'explanation',
            ],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      errorSignature?: string;
      diagnosis?: string;
      remediationCommands?: string[];
      explanation?: string;
    };

    return {
      errorSignature: parsed.errorSignature?.trim() || 'vps-install-error',
      diagnosis:
        parsed.diagnosis?.trim() ||
        'Erreur système détectée dans la console SSH.',
      remediationCommands: Array.isArray(parsed.remediationCommands)
        ? parsed.remediationCommands
        : [],
      explanation:
        parsed.explanation?.trim() ||
        'Correctifs ciblés générés depuis la console SSH et Internet.',
      internetSources: internetSources.slice(0, 6),
    };
  } catch {
    // Deterministic fallback for common Linux/Pterodactyl SSH & HTTP errors
    const low = excerpt.toLowerCase();
    if (
      low.includes('welcome to nginx') ||
      low.includes('erreur_nginx_default') ||
      low.includes('if you see this page, the nginx web server') ||
      low.includes('test page for the nginx')
    ) {
      return {
        errorSignature: 'nginx-welcome-default-page',
        diagnosis:
          'Nginx sert la page par défaut "Welcome to nginx!" à cause d’un bloc default_server concurrent (/etc/nginx/sites-enabled/default, conf.d/default.conf, bloc server dans nginx.conf ou sites-enabled non inclus).',
        remediationCommands: [
          'systemctl stop apache2 2>/dev/null || systemctl stop httpd 2>/dev/null || true',
          'rm -f /etc/nginx/sites-enabled/default /etc/nginx/sites-enabled/000-default* /etc/nginx/conf.d/default.conf || true',
          'for f in /etc/nginx/conf.d/*.conf /etc/nginx/sites-enabled/*; do [ -e "$f" ] && [ "$(basename "$f")" != "pterodactyl.conf" ] && sed -i "s/default_server//g" "$f" || true; done',
          'if grep -qE "^[[:space:]]*server[[:space:]]*\\{" /etc/nginx/nginx.conf 2>/dev/null; then cp -n /etc/nginx/nginx.conf /etc/nginx/nginx.conf.nexus.bak && awk \'BEGIN{s=0;d=0}{if(s==0&&$0~/^[[:space:]]*server[[:space:]]*\\{/){s=1;d=0}if(s==1){l=$0;d+=gsub(/\\{/,"{",l)-gsub(/\\}/,"}",l);if(d<=0)s=0;next}print}\' /etc/nginx/nginx.conf > /tmp/nginx.conf.clean && mv /tmp/nginx.conf.clean /etc/nginx/nginx.conf; fi',
          'nginx -t && systemctl reload nginx || systemctl restart nginx',
        ],
        explanation:
          'Suppression de tous les hôtes Nginx par défaut concurrents et rechargement de la configuration Pterodactyl.',
        internetSources: [],
      };
    }
    if (
      low.includes('502 bad gateway') ||
      low.includes('erreur_php_fpm_raw') ||
      low.includes('fastcgi') ||
      low.includes('php-fpm.sock') ||
      low.includes('www.sock')
    ) {
      return {
        errorSignature: 'nginx-502-php-fpm-socket',
        diagnosis:
          'Erreur 502 Bad Gateway ou PHP brut : le service PHP-FPM est arrêté ou Nginx pointe vers le mauvais chemin de socket Unix.',
        remediationCommands: [
          'for s in php8.3-fpm php8.4-fpm php8.2-fpm php8.1-fpm php-fpm; do systemctl list-unit-files "$s.service" 2>/dev/null | grep -q "$s" && systemctl enable --now "$s" && systemctl restart "$s" || true; done',
          'if [ -f /etc/php-fpm.d/www.conf ]; then sed -i "s/^user = apache/user = nginx/;s/^group = apache/group = nginx/;s/^listen.owner = .*/listen.owner = nginx/;s/^listen.group = .*/listen.group = nginx/" /etc/php-fpm.d/www.conf && systemctl restart php-fpm || true; fi',
          'SOCK=$(ls /run/php/php*-fpm.sock /run/php-fpm/www.sock 2>/dev/null | head -n1); echo "Socket détecté: $SOCK"; [ -n "$SOCK" ] && for c in /etc/nginx/sites-available/pterodactyl.conf /etc/nginx/conf.d/pterodactyl.conf; do [ -f "$c" ] && sed -i "s|fastcgi_pass .*|fastcgi_pass unix:$SOCK;|" "$c" || true; done',
          'nginx -t && systemctl restart nginx',
        ],
        explanation:
          'Détection du socket PHP-FPM réel, correction des permissions pool et redémarrage PHP-FPM + Nginx.',
        internetSources: [],
      };
    }
    if (
      low.includes('erreur_http_panel') ||
      low.includes('laravel') ||
      low.includes('app_key') ||
      low.includes('sqlstate')
    ) {
      return {
        errorSignature: 'pterodactyl-laravel-500',
        diagnosis:
          'Le Panel Pterodactyl renvoie une erreur HTTP 500/Laravel (droits storage, cache corrompu, APP_KEY ou MariaDB).',
        remediationCommands: [
          'WEB_U=$(id -u nginx >/dev/null 2>&1 && echo nginx || echo www-data); chown -R "$WEB_U:$WEB_U" /var/www/pterodactyl && chmod -R 755 /var/www/pterodactyl/storage /var/www/pterodactyl/bootstrap/cache',
          'systemctl enable --now mariadb redis-server redis 2>/dev/null || true',
          'cd /var/www/pterodactyl && php artisan config:clear && php artisan cache:clear && php artisan view:clear',
          'systemctl restart pteroq.service nginx 2>/dev/null || true',
        ],
        explanation:
          'Réparation des permissions Laravel/storage, nettoyage des caches et redémarrage MariaDB/Redis/pteroq/Nginx.',
        internetSources: [],
      };
    }
    if (
      low.includes('erreur_wings_config') ||
      low.includes('wings.service') ||
      low.includes('erreur_node_create')
    ) {
      return {
        errorSignature: 'wings-node-config-repair',
        diagnosis:
          'Erreur lors de l’application du config.yml Wings ou du démarrage de wings.service (Docker ou /etc/pterodactyl/config.yml).',
        remediationCommands: [
          'mkdir -p /etc/pterodactyl /var/lib/pterodactyl/volumes',
          'systemctl enable --now docker || true',
          'chmod 0600 /etc/pterodactyl/config.yml 2>/dev/null || true',
          'systemctl daemon-reload && systemctl enable wings && systemctl restart wings || true',
        ],
        explanation:
          'Préparation des répertoires Pterodactyl/Docker, permissions config.yml et redémarrage du démon Wings.',
        internetSources: [],
      };
    }
    if (low.includes('econnrefused') || low.includes('timed out') || low.includes('erreur_http_externe')) {
      return {
        errorSignature: 'firewall-http-blocked',
        diagnosis:
          'Le Panel écoute en local mais le port HTTP/HTTPS externe est bloqué par le pare-feu du VPS ou Apache intercepte le trafic.',
        remediationCommands: [
          'command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -qi active && (ufw allow 80/tcp; ufw allow 443/tcp) || true',
          'command -v firewall-cmd >/dev/null 2>&1 && systemctl is-active --quiet firewalld && (firewall-cmd --permanent --add-service=http; firewall-cmd --permanent --add-service=https; firewall-cmd --reload) || true',
          'systemctl restart nginx',
        ],
        explanation:
          'Ouverture des ports HTTP 80 et HTTPS 443 dans UFW/firewalld et redémarrage Nginx.',
        internetSources: [],
      };
    }
    if (low.includes('dpkg') || low.includes('could not get lock')) {
      return {
        errorSignature: 'apt-dpkg-lock',
        diagnosis:
          'Verrou APT/dpkg actif ou interruption d’un paquet précédent sur le VPS.',
        remediationCommands: [
          'export DEBIAN_FRONTEND=noninteractive',
          'killall -9 apt apt-get dpkg 2>/dev/null || true',
          'rm -f /var/lib/apt/lists/lock /var/cache/apt/archives/lock /var/lib/dpkg/lock* || true',
          'dpkg --configure -a',
          'apt-get update -y && apt-get install -f -y',
        ],
        explanation:
          'Libération des verrous APT/dpkg et réparation des paquets interrompus.',
        internetSources: [],
      };
    }
    if (low.includes('address already in use') || low.includes('bind() to 0.0.0.0:80 failed')) {
      return {
        errorSignature: 'port-80-conflict',
        diagnosis:
          'Un autre serveur web (ex: Apache2) occupe déjà le port HTTP 80 avant Nginx.',
        remediationCommands: [
          'systemctl stop apache2 2>/dev/null || systemctl stop httpd 2>/dev/null || true',
          'systemctl disable apache2 2>/dev/null || systemctl disable httpd 2>/dev/null || true',
          'nginx -t && systemctl restart nginx',
        ],
        explanation:
          'Arrêt d’Apache/httpd sur le port 80 et redémarrage propre de Nginx.',
        internetSources: [],
      };
    }
    if (low.includes('composer') || low.includes('allowed memory size')) {
      return {
        errorSignature: 'composer-memory-limit',
        diagnosis:
          'Mémoire PHP insuffisante ou cache Composer incomplet lors de l’installation des paquets.',
        remediationCommands: [
          'cd /var/www/pterodactyl && env COMPOSER_ALLOW_SUPERUSER=1 COMPOSER_MEMORY_LIMIT=-1 $(command -v composer || echo /usr/local/bin/composer) install --no-dev --optimize-autoloader --no-interaction',
        ],
        explanation:
          'Relance de Composer avec COMPOSER_MEMORY_LIMIT=-1 sans limite mémoire.',
        internetSources: [],
      };
    }
    return {
      errorSignature: 'vps-generic-repair',
      diagnosis:
        'Erreur d’installation détectée dans la console SSH : nettoyage des caches et vérification des services.',
      remediationCommands: [
        'export DEBIAN_FRONTEND=noninteractive',
        'command -v apt-get >/dev/null 2>&1 && (dpkg --configure -a; apt-get update -y; apt-get install -f -y) || true',
        'command -v dnf >/dev/null 2>&1 && dnf makecache -y || true',
        'systemctl restart mariadb nginx 2>/dev/null || true',
      ],
      explanation:
        'Réparation des gestionnaires de paquets et redémarrage des services système.',
      internetSources: [],
    };
  }
}



