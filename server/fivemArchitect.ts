import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  FiveMAnalyzeResponse,
  FiveMBlueprint,
  FiveMBuildProgressEvent,
  FiveMFramework,
  FiveMHealReport,
  FiveMModifyResult,
  FiveMResource,
  GroundingSource,
  PterodactylConnectionState,
  ServerInspiration,
  VirtualFileInfo,
} from '../src/types/craftpilot.ts';
import {
  CURATED_FIVEM_RESOURCES,
  FIVEM_FALLBACK_PRESETS,
  generateFiveMServerFiles,
  getDefaultResourcesForFramework,
  resolveFiveMResourceWithDependencies,
  resolveOfficialFiveMArtifact,
  searchFiveMResources,
  sortFiveMResourcesForBoot,
} from './fivemCatalog.ts';
import {
  inspectAndRepairFiveMFiles,
  verifyFiveMBlueprintIntegrity,
} from './fivemInspector.ts';
import { saveFiveMBlueprint } from './fivemStorage.ts';
import { withGeminiRetry } from './geminiArchitect.ts';
import { sanitizeVirtualPath } from './security.ts';
import {
  findMatchingLearnedSolutions,
  recordLearnedSolution,
} from './errorMemory.ts';

function extractFiveMGroundingSources(response: unknown): GroundingSource[] {
  const candidates = (response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
      };
    }>;
  })?.candidates;
  const chunks = candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const out: GroundingSource[] = [];
  for (const ch of chunks) {
    const uri = ch.web?.uri;
    const title = ch.web?.title || uri;
    if (uri && title && !seen.has(uri)) {
      seen.add(uri);
      out.push({ title, uri });
    }
  }
  return out.slice(0, 6);
}

function safeParseAiJson<T>(rawText: string | undefined): T | null {
  if (!rawText) return null;
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    cleaned = fenceMatch[1].trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    try {
      const noTrailingCommas = cleaned.replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(noTrailingCommas) as T;
    } catch {
      return null;
    }
  }
}

const GEMINI_MODEL = 'gemini-4-hydrogen';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isQuotaOrUnavailableError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded') ||
    msg.includes('api_key')
  );
}

function inferFrameworkHeuristic(
  prompt: string,
  preferred?: FiveMFramework
): FiveMFramework {
  if (preferred) return preferred;
  const lower = prompt.toLowerCase();
  if (lower.includes('esx')) return 'esx';
  if (lower.includes('qbcore') || lower.includes('qb-core')) return 'qbcore';
  if (
    lower.includes('freeroam') ||
    lower.includes('drift') ||
    lower.includes('pvp') ||
    lower.includes('training') ||
    lower.includes('vmenu') ||
    lower.includes('standalone')
  ) {
    return 'standalone';
  }
  return 'qbox';
}

export async function analyzeFiveMPrompt(params: {
  prompt: string;
  preferredFramework?: FiveMFramework;
  preferredGameBuild?: string;
}): Promise<FiveMAnalyzeResponse> {
  const ai = getAiClient();
  const heuristicFw = inferFrameworkHeuristic(
    params.prompt,
    params.preferredFramework
  );

  if (!ai) {
    return {
      needsClarification: false,
      detectedIntent:
        'Analyse locale FiveM effectuée (ajoutez GEMINI_API_KEY pour l’analyse IA avancée).',
      suggestedFramework: heuristicFw,
      suggestedGameBuild: params.preferredGameBuild || '3258',
      suggestedMaxPlayers: heuristicFw === 'standalone' ? 64 : 128,
      questions: [],
    };
  }

  try {
    const { result: response } = await withGeminiRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `Analyse cette demande de serveur FiveM (GTA V) en français : "${params.prompt}".
Framework préféré éventuel : ${params.preferredFramework ?? 'non précisé'}.
Game Build préféré éventuel : ${params.preferredGameBuild ?? 'non précisé'}.

Détermine le meilleur framework FiveM parmi: qbox, qbcore, esx, standalone.
Si des choix structurants manquent (ex: style RP whitelist vs free-access, slots joueurs, build GTA V), pose 2 à 3 questions courtes en français avec 2-4 options claires.`,
        config: {
          systemInstruction:
            'Tu es un architecte senior de serveurs FiveM (FXServer, Qbox, QBCore, ESX Legacy, suite Overextended ox_lib/ox_inventory). Réponds uniquement en français dans le schéma JSON demandé.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              needsClarification: { type: Type.BOOLEAN },
              detectedIntent: { type: Type.STRING },
              suggestedFramework: {
                type: Type.STRING,
                description: 'One of: qbox, qbcore, esx, standalone',
              },
              suggestedGameBuild: {
                type: Type.STRING,
                description: 'GTA V game build like 3258, 3095, 2944',
              },
              suggestedMaxPlayers: { type: Type.INTEGER },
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
              'suggestedFramework',
              'suggestedGameBuild',
              'suggestedMaxPlayers',
              'questions',
            ],
          },
        },
      })
    );

    const parsed = safeParseAiJson<FiveMAnalyzeResponse>(response.text);
    if (!parsed) {
      return {
        needsClarification: false,
        detectedIntent: `Conception FiveM ${heuristicFw.toUpperCase()} prête à assembler.`,
        suggestedFramework: heuristicFw,
        suggestedGameBuild: params.preferredGameBuild || '3258',
        suggestedMaxPlayers: heuristicFw === 'standalone' ? 64 : 128,
        questions: [],
      };
    }

    const fw = (['qbox', 'qbcore', 'esx', 'standalone'].includes(
      parsed.suggestedFramework
    )
      ? parsed.suggestedFramework
      : heuristicFw) as FiveMFramework;

    return {
      needsClarification: Boolean(parsed.needsClarification),
      detectedIntent: parsed.detectedIntent || 'Conception de serveur FiveM sur mesure.',
      suggestedFramework: params.preferredFramework ?? fw,
      suggestedGameBuild:
        params.preferredGameBuild || parsed.suggestedGameBuild || '3258',
      suggestedMaxPlayers: Math.min(
        2048,
        Math.max(8, Number(parsed.suggestedMaxPlayers) || 128)
      ),
      questions: Array.isArray(parsed.questions) ? parsed.questions.slice(0, 3) : [],
    };
  } catch (err) {
    if (isQuotaOrUnavailableError(err)) {
      return {
        needsClarification: false,
        detectedIntent: 'IA temporairement indisponible — bases FiveM prêtes.',
        suggestedFramework: heuristicFw,
        suggestedGameBuild: params.preferredGameBuild || '3258',
        suggestedMaxPlayers: 128,
        questions: [],
        aiUnavailable: true,
        fallbackMessage:
          'Désolé, le modèle IA est temporairement saturé. Voici des bases de serveurs FiveM complètes prêtes à déployer.',
        fallbackPresets: FIVEM_FALLBACK_PRESETS,
      };
    }
    throw err;
  }
}

function buildFiveMStartupVariables(bp: {
  maxPlayers: number;
  gameBuild: string;
  onesync: 'on' | 'legacy' | 'off';
  artifact?: { channel: string; buildNumber: string };
}): Record<string, string> {
  return {
    FIVEM_VERSION: bp.artifact?.buildNumber || 'recommended',
    MAX_PLAYERS: String(bp.maxPlayers),
    SV_ENFORCE_GAME_BUILD: bp.gameBuild,
    ONESYNC_MODE: bp.onesync,
    TXADMIN_ENABLE: '1',
    SERVER_CFG: 'server.cfg',
  };
}

export async function buildFiveMBlueprintFromPreset(params: {
  presetId: string;
}): Promise<FiveMBlueprint> {
  const preset =
    FIVEM_FALLBACK_PRESETS.find((p) => p.id === params.presetId) ??
    FIVEM_FALLBACK_PRESETS[0];

  const artifact = await resolveOfficialFiveMArtifact('recommended');
  const resources = getDefaultResourcesForFramework(preset.framework);
  const onesync: FiveMBlueprint['onesync'] = 'on';
  const locale = 'fr';
  const gamePort = 30120;
  const txAdminPort = 40120;

  const files = generateFiveMServerFiles({
    name: preset.title,
    summary: preset.description,
    framework: preset.framework,
    gameBuild: preset.gameBuild,
    maxPlayers: preset.maxPlayers,
    onesync,
    locale,
    gamePort,
    txAdminPort,
    resources,
    artifact,
  });

  const bp: FiveMBlueprint = {
    id: `fivem-${Date.now().toString(36)}`,
    name: preset.title,
    createdAt: new Date().toISOString(),
    prompt: preset.prompt,
    summary: preset.description,
    framework: preset.framework,
    gameBuild: preset.gameBuild,
    maxPlayers: preset.maxPlayers,
    recommendedRamMb: preset.framework === 'standalone' ? 4096 : 8192,
    onesync,
    locale,
    gamePort,
    txAdminPort,
    pterodactylEggPreset: `FiveM FXServer (${preset.framework.toUpperCase()}) · txAdmin`,
    artifact,
    inspirations: [
      {
        name: `Architecture ${preset.framework.toUpperCase()} + Overextended`,
        sourceType: 'community_server',
        url: 'https://docs.fivem.net/',
        summary: preset.description,
        keyTakeaways: [
          'Ordre ensure calculé sans boucle de dépendance',
          'Chat vocal natif pma-voice & OneSync Infinity activé',
          'Recette txAdmin et script database.sql prêts à importer',
        ],
      },
    ],
    resources,
    startupVariables: buildFiveMStartupVariables({
      maxPlayers: preset.maxPlayers,
      gameBuild: preset.gameBuild,
      onesync,
      artifact,
    }),
    files,
    groundingSources: [
      { title: 'Documentation officielle FiveM', uri: 'https://docs.fivem.net/' },
      { title: 'Suite Overextended', uri: 'https://overextended.dev/' },
    ],
    compatibilityNotes: [
      'Toutes les dépendances requises (oxmysql, ox_lib, pma-voice) ont été ordonnées automatiquement dans /resources.cfg.',
    ],
  };

  await saveFiveMBlueprint(bp);
  return bp;
}

export async function buildFiveMServerStream(params: {
  prompt: string;
  answers?: Record<string, string>;
  preferredFramework?: FiveMFramework;
  preferredGameBuild?: string;
  onProgress: (ev: FiveMBuildProgressEvent) => void;
}): Promise<FiveMBlueprint | null> {
  const ai = getAiClient();
  const framework = inferFrameworkHeuristic(
    params.prompt,
    params.preferredFramework
  );
  const gameBuild = params.preferredGameBuild?.trim() || '3258';

  params.onProgress({
    type: 'progress',
    phase: 'intent',
    message: 'Analyse de la demande et sélection du framework FiveM',
    detail: `Framework cible : ${framework.toUpperCase()} · Build GTA ${gameBuild}`,
  });

  let serverName = `Serveur FiveM ${framework.toUpperCase()}`;
  let summary = params.prompt.trim();
  let maxPlayers = framework === 'standalone' ? 64 : 128;
  let recommendedRamMb = framework === 'standalone' ? 4096 : 8192;
  let onesync: FiveMBlueprint['onesync'] = 'on';
  let desiredResourceIds: string[] = [];
  let searchTerms: string[] = [];
  let inspirations: ServerInspiration[] = [];
  const groundingSources: GroundingSource[] = [
    { title: 'Cfx.re FiveM Docs', uri: 'https://docs.fivem.net/' },
  ];

  if (ai) {
    try {
      const catalogList = CURATED_FIVEM_RESOURCES.map(
        (r) => `${r.id} (${r.category}, fw:${r.frameworks.join('/')}) - ${r.description}`
      ).join('\n');

      const answerText = params.answers
        ? Object.entries(params.answers)
            .map(([q, a]) => `${q}: ${a}`)
            .join('\n')
        : '';

      const { result: designResp } = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: `Conçois une architecture FiveM complète pour cette demande : "${params.prompt}".
Précisions utilisateur :
${answerText || 'Aucune précision supplémentaire'}
Framework retenu : ${framework}
Game Build cible : ${gameBuild}

Catalogue vérifié disponible :
${catalogList}

Sélectionne les IDs exacts du catalogue nécessaires pour ce serveur et indique éventuellement 1 à 2 mots-clés pour chercher des ressources complémentaires sur GitHub.`,
          config: {
            systemInstruction:
              'Tu es l’architecte FiveM de Nexus. Propose une liste cohérente et sans conflit de ressources (ne mélange pas qbx_core avec qb-core ou es_extended). Réponds uniquement en français dans le JSON demandé.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                serverName: { type: Type.STRING },
                summary: { type: Type.STRING },
                maxPlayers: { type: Type.INTEGER },
                recommendedRamMb: { type: Type.INTEGER },
                onesync: {
                  type: Type.STRING,
                  description: 'on, legacy, or off',
                },
                selectedResourceIds: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                githubSearchQueries: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                inspirationTakeaways: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: [
                'serverName',
                'summary',
                'maxPlayers',
                'recommendedRamMb',
                'onesync',
                'selectedResourceIds',
                'inspirationTakeaways',
              ],
            },
          },
        })
      );

      const plan =
        safeParseAiJson<{
          serverName?: string;
          summary?: string;
          maxPlayers?: number;
          recommendedRamMb?: number;
          onesync?: string;
          selectedResourceIds?: string[];
          githubSearchQueries?: string[];
          inspirationTakeaways?: string[];
        }>(designResp.text) ?? {};

      if (plan.serverName) serverName = plan.serverName.slice(0, 80);
      if (plan.summary) summary = plan.summary;
      if (plan.maxPlayers) {
        maxPlayers = Math.min(1024, Math.max(8, Number(plan.maxPlayers)));
      }
      if (plan.recommendedRamMb) {
        recommendedRamMb = Math.min(65536, Math.max(2048, Number(plan.recommendedRamMb)));
      }
      if (
        plan.onesync === 'on' ||
        plan.onesync === 'legacy' ||
        plan.onesync === 'off'
      ) {
        onesync = plan.onesync;
      }
      desiredResourceIds = Array.isArray(plan.selectedResourceIds)
        ? plan.selectedResourceIds
        : [];
      searchTerms = Array.isArray(plan.githubSearchQueries)
        ? plan.githubSearchQueries.slice(0, 2)
        : [];

      inspirations = [
        {
          name: `Architecture ${framework.toUpperCase()} optimisée`,
          sourceType: 'community_server',
          url: 'https://docs.fivem.net/',
          summary,
          keyTakeaways:
            plan.inspirationTakeaways?.slice(0, 4) ?? [
              'Ressources légères à faible consommation resmon (ms)',
              'Dépendances ox_lib / oxmysql résolues automatiquement',
            ],
        },
      ];
    } catch (err) {
      if (isQuotaOrUnavailableError(err)) {
        params.onProgress({
          type: 'ai_fallback',
          message:
            'Le modèle IA est temporairement saturé. Sélectionnez une base FiveM complète prête à générer :',
          fallbackPresets: FIVEM_FALLBACK_PRESETS,
        });
        return null;
      }
      // Continue with deterministic framework architecture
    }
  }

  params.onProgress({
    type: 'progress',
    phase: 'inspirations',
    message: 'Analyse des bonnes pratiques & performances resmon FiveM',
    detail: `OneSync ${onesync} · ${maxPlayers} slots · ${recommendedRamMb} Mo RAM`,
  });

  if (inspirations.length === 0) {
    inspirations = [
      {
        name: `Standard ${framework.toUpperCase()} Production`,
        sourceType: 'community_server',
        url: 'https://docs.fivem.net/',
        summary,
        keyTakeaways: [
          'Démarrage strictement ordonné dans /resources.cfg',
          'Vocal Mumble natif pma-voice & OneSync activé',
          'Base SQL préparée + recette txAdmin incluse',
        ],
      },
    ];
  }

  params.onProgress({
    type: 'progress',
    phase: 'resources',
    message: 'Résolution des ressources FiveM & recherche GitHub',
    detail: `Vérification des dépôts officiels ${framework.toUpperCase()}`,
  });

  const baseResources = getDefaultResourcesForFramework(framework);
  const collectedMap = new Map<string, FiveMResource>();
  for (const r of baseResources) {
    collectedMap.set(r.ensureName.toLowerCase(), r);
  }

  const compatNotes: string[] = [];

  for (const wantedId of desiredResourceIds) {
    const resolved = resolveFiveMResourceWithDependencies({
      resourceOrId: wantedId,
      framework,
    });
    for (const r of resolved.addedResources) {
      if (
        (framework === 'qbox' && (r.ensureName === 'qb-core' || r.ensureName === 'es_extended')) ||
        (framework === 'qbcore' && (r.ensureName === 'qbx_core' || r.ensureName === 'es_extended')) ||
        (framework === 'esx' && (r.ensureName === 'qbx_core' || r.ensureName === 'qb-core'))
      ) {
        continue;
      }
      collectedMap.set(r.ensureName.toLowerCase(), r);
    }
    compatNotes.push(...resolved.compatibilityNotes);
  }

  for (const term of searchTerms) {
    const hits = await searchFiveMResources({
      query: term,
      framework,
      includeGitHub: true,
    }).catch(() => []);
    const topHit = hits.find(
      (h) => !collectedMap.has(h.ensureName.toLowerCase())
    );
    if (topHit) {
      const resolved = resolveFiveMResourceWithDependencies({
        resourceOrId: topHit,
        framework,
      });
      for (const r of resolved.addedResources) {
        collectedMap.set(r.ensureName.toLowerCase(), r);
      }
    }
  }

  params.onProgress({
    type: 'progress',
    phase: 'dependencies',
    message: 'Calcul du graphe de dépendances et tri de démarrage (ensure)',
    detail: `${collectedMap.size} ressources vérifiées`,
  });

  const orderedResources = sortFiveMResourcesForBoot(
    Array.from(collectedMap.values())
  );

  const artifact = await resolveOfficialFiveMArtifact('recommended');

  params.onProgress({
    type: 'progress',
    phase: 'files',
    message: 'Génération de server.cfg, resources.cfg, SQL & recette txAdmin',
    detail: `Artifact FXServer Build ${artifact.buildNumber}`,
  });

  const files = generateFiveMServerFiles({
    name: serverName,
    summary,
    framework,
    gameBuild,
    maxPlayers,
    onesync,
    locale: 'fr',
    gamePort: 30120,
    txAdminPort: 40120,
    resources: orderedResources,
    artifact,
  });

  const blueprint: FiveMBlueprint = {
    id: `fivem-${Date.now().toString(36)}`,
    name: serverName,
    createdAt: new Date().toISOString(),
    prompt: params.prompt,
    summary,
    framework,
    gameBuild,
    maxPlayers,
    recommendedRamMb,
    onesync,
    locale: 'fr',
    gamePort: 30120,
    txAdminPort: 40120,
    pterodactylEggPreset: `FiveM FXServer (${framework.toUpperCase()}) · txAdmin`,
    artifact,
    inspirations,
    resources: orderedResources,
    startupVariables: buildFiveMStartupVariables({
      maxPlayers,
      gameBuild,
      onesync,
      artifact,
    }),
    files,
    groundingSources,
    compatibilityNotes: Array.from(new Set(compatNotes)),
  };

  await saveFiveMBlueprint(blueprint);

  params.onProgress({
    type: 'progress',
    phase: 'done',
    message: 'Serveur FiveM prêt à exporter ou déployer',
    detail: blueprint.name,
  });

  return blueprint;
}

export async function modifyFiveMBlueprintWithAi(params: {
  blueprint: FiveMBlueprint;
  instruction: string;
}): Promise<FiveMModifyResult> {
  const ai = getAiClient();
  if (!ai) {
    throw new Error(
      'Clé IA serveur absente : configurez GEMINI_API_KEY dans Settings > Secrets pour modifier via l’IA.'
    );
  }

  const filesSummary = params.blueprint.files
    .map((f) => `--- ${f.path} ---\n${f.content.slice(0, 3500)}`)
    .join('\n\n');

  const { result: response } = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Voici un serveur FiveM (${params.blueprint.framework.toUpperCase()}, Build ${params.blueprint.gameBuild}, ${params.blueprint.maxPlayers} slots).
Instruction administrateur : "${params.instruction}"

Fichiers actuels :
${filesSummary}

Applique exactement les modifications demandées sur les fichiers concernés (/server.cfg, /resources.cfg, /permissions.cfg, /database.sql, etc.) et ajuste maxPlayers/gameBuild/onesync si demandé.`,
      config: {
        systemInstruction:
          'Tu es un expert FXServer FiveM. Ne supprime pas les sections existantes utiles, modifie uniquement ce qui est demandé en français et retourne uniquement les fichiers modifiés.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            changes: { type: Type.ARRAY, items: { type: Type.STRING } },
            updatedMaxPlayers: { type: Type.INTEGER },
            updatedGameBuild: { type: Type.STRING },
            updatedOnesync: { type: Type.STRING },
            updatedFiles: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  content: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ['path', 'content', 'description'],
              },
            },
          },
          required: ['summary', 'changes', 'updatedFiles'],
        },
      },
    })
  );

  const parsed = safeParseAiJson<{
    summary: string;
    changes: string[];
    updatedMaxPlayers?: number;
    updatedGameBuild?: string;
    updatedOnesync?: string;
    updatedFiles: { path: string; content: string; description: string }[];
  }>(response.text);

  if (!parsed) {
    throw new Error(
      'Réponse structurée invalide lors de la modification FiveM. Réessayez avec une instruction plus ciblée.'
    );
  }

  const fileMap = new Map(params.blueprint.files.map((f) => [f.path, { ...f }]));
  for (const uf of parsed.updatedFiles ?? []) {
    let cleanPath: string;
    try {
      cleanPath = sanitizeVirtualPath(uf.path);
    } catch {
      continue;
    }
    const ext = cleanPath.split('.').pop()?.toLowerCase();
    const language =
      ext === 'json'
        ? 'json'
        : ext === 'yml' || ext === 'yaml'
          ? 'yaml'
          : ext === 'cfg'
            ? 'properties'
            : ext === 'sh'
              ? 'bash'
              : ext === 'md'
                ? 'markdown'
                : 'text';
    fileMap.set(cleanPath, {
      path: cleanPath,
      content: uf.content,
      description: uf.description,
      language,
    });
  }

  const nextOnesync =
    parsed.updatedOnesync === 'on' ||
    parsed.updatedOnesync === 'legacy' ||
    parsed.updatedOnesync === 'off'
      ? parsed.updatedOnesync
      : params.blueprint.onesync;

  const updatedBp: FiveMBlueprint = {
    ...params.blueprint,
    maxPlayers: parsed.updatedMaxPlayers || params.blueprint.maxPlayers,
    gameBuild: parsed.updatedGameBuild || params.blueprint.gameBuild,
    onesync: nextOnesync,
    files: Array.from(fileMap.values()),
  };
  updatedBp.startupVariables = buildFiveMStartupVariables(updatedBp);

  await saveFiveMBlueprint(updatedBp);

  return {
    summary: parsed.summary || 'Modifications FiveM appliquées.',
    changes: parsed.changes ?? [],
    blueprint: updatedBp,
  };
}

export async function diagnoseAndHealFiveMServer(params: {
  blueprint: FiveMBlueprint;
  errorLog: string;
  remoteFiles: VirtualFileInfo[];
  connection?: PterodactylConnectionState;
  autoRestart?: boolean;
  previousAttempts?: string[];
}): Promise<FiveMHealReport> {
  let workingBp: FiveMBlueprint = { ...params.blueprint };
  const actionsTaken: string[] = [];
  const internetSources: GroundingSource[] = [];
  let learnedFromMemory = false;
  let learnedSolutionId: string | undefined;
  const log = params.errorLog.toLowerCase();

  // 0. Check Nexus learned error memory first
  const learnedMatches =
    params.errorLog.trim().length >= 4
      ? await findMatchingLearnedSolutions('fivem', params.errorLog, 3)
      : [];
  const topLearned = learnedMatches[0]?.solution;

  // 1. Typo & missing file repair
  const inspected = await inspectAndRepairFiveMFiles(workingBp);
  workingBp = inspected.blueprint;
  if (inspected.renamedCount > 0) {
    actionsTaken.push(
      `${inspected.renamedCount} fichier(s) ou dossier(s) FiveM renommé(s) ou réparé(s).`
    );
  }

  let rootCauseCategory: FiveMHealReport['rootCauseCategory'] = 'healthy';
  let diagnosis = 'Vérification FiveM complète : la configuration est cohérente.';
  let errorSignature = 'fivem-healthy-check';

  // 2. Deterministic FiveM crash diagnosis (unless already attempted in previousAttempts)
  const alreadyTried = (token: string) =>
    (params.previousAttempts ?? []).some((p) =>
      p.toLowerCase().includes(token.toLowerCase())
    );

  if (
    (log.includes('sv_licensekey') ||
      log.includes('entitlement') ||
      log.includes('could not authenticate server license key')) &&
    !alreadyTried('license_key')
  ) {
    rootCauseCategory = 'license_key';
    errorSignature = 'fivem-license-key-invalid';
    diagnosis =
      'Clé de licence Cfx.re (sv_licenseKey) absente, invalide ou expirée dans /server.cfg.';
    actionsTaken.push(
      'Vérification de la directive sv_licenseKey dans /server.cfg (obtenez une clé gratuite ou Patreon sur portal.cfx.re).'
    );
  } else if (
    (log.includes('oxmysql') ||
      log.includes('unable to establish a connection to the database') ||
      log.includes('econnrefused') ||
      log.includes('access denied for user')) &&
    !alreadyTried('database_oxmysql')
  ) {
    rootCauseCategory = 'database_oxmysql';
    errorSignature = 'fivem-oxmysql-db-connection';
    diagnosis =
      'Échec de connexion MariaDB/MySQL via oxmysql (chaîne mysql_connection_string incorrecte ou base fivem_rp non créée).';
    if (
      !workingBp.resources.some(
        (r) => r.ensureName.toLowerCase() === 'oxmysql'
      )
    ) {
      const resolved = resolveFiveMResourceWithDependencies({
        resourceOrId: 'oxmysql',
        framework: workingBp.framework,
      });
      workingBp.resources = sortFiveMResourcesForBoot([
        ...workingBp.resources,
        ...resolved.addedResources,
      ]);
      actionsTaken.push('Ajout prioritaire de oxmysql avant le framework.');
    }
    actionsTaken.push(
      'Contrôle de mysql_connection_string dans /server.cfg et régénération du script /database.sql.'
    );
  } else if (
    (log.includes('no such export') ||
      log.includes('could not find dependency') ||
      log.includes("couldn't start resource")) &&
    !alreadyTried('missing_dependency')
  ) {
    rootCauseCategory = 'missing_dependency';
    errorSignature = 'fivem-missing-dependency-or-ensure-order';
    diagnosis =
      'Dépendance manquante ou mauvais ordre de démarrage (ensure) dans /resources.cfg.';
    const allWithDeps = new Map(
      workingBp.resources.map((r) => [r.ensureName.toLowerCase(), r])
    );
    for (const res of [...workingBp.resources]) {
      const resolved = resolveFiveMResourceWithDependencies({
        resourceOrId: res,
        framework: workingBp.framework,
      });
      for (const dep of resolved.addedResources) {
        allWithDeps.set(dep.ensureName.toLowerCase(), dep);
      }
    }
    workingBp.resources = sortFiveMResourcesForBoot(
      Array.from(allWithDeps.values())
    );
    workingBp.files = generateFiveMServerFiles({
      name: workingBp.name,
      summary: workingBp.summary,
      framework: workingBp.framework,
      gameBuild: workingBp.gameBuild,
      maxPlayers: workingBp.maxPlayers,
      onesync: workingBp.onesync,
      locale: workingBp.locale,
      gamePort: workingBp.gamePort,
      txAdminPort: workingBp.txAdminPort,
      resources: workingBp.resources,
      artifact: workingBp.artifact,
    });
    actionsTaken.push(
      'Résolution des dépendances manquantes (ox_lib, oxmysql, ox_target...) et réordonnancement complet de /resources.cfg.'
    );
  } else if (
    (log.includes('onesync') ||
      log.includes('pool') ||
      log.includes('game build') ||
      log.includes('sv_enforcegamebuild')) &&
    !alreadyTried('onesync_or_build')
  ) {
    rootCauseCategory = 'onesync_or_build';
    errorSignature = 'fivem-onesync-or-gamebuild';
    diagnosis =
      'Paramètre OneSync ou sv_enforceGameBuild incompatible avec vos ressources ou mappings.';
    workingBp.onesync = 'on';
    const cfg = workingBp.files.find((f) => f.path === '/server.cfg');
    if (cfg) {
      cfg.content = cfg.content
        .replace(/set\s+onesync\s+\w+/i, 'set onesync on')
        .replace(
          /sv_enforceGameBuild\s+\d+/i,
          `sv_enforceGameBuild ${workingBp.gameBuild}`
        );
    }
    actionsTaken.push(
      `Activation forcée de "set onesync on" et sv_enforceGameBuild ${workingBp.gameBuild} dans /server.cfg.`
    );
  } else if (params.errorLog.trim().length > 0) {
    if (topLearned && !alreadyTried(topLearned.errorSignature)) {
      learnedFromMemory = true;
      learnedSolutionId = topLearned.id;
      errorSignature = topLearned.errorSignature;
      rootCauseCategory = 'other';
      diagnosis = `[Mémoire Nexus] ${topLearned.diagnosis}`;
      actionsTaken.push(
        `Solution apprise reconnue (${topLearned.timesSucceeded} succès) : ${topLearned.fixSummary}`
      );
      for (const hint of topLearned.configHints ?? []) {
        actionsTaken.push(hint);
      }
      for (const src of topLearned.sources ?? []) {
        internetSources.push(src);
      }
    } else {
      const ai = getAiClient();
      if (ai) {
        try {
          let webSummary = '';
          try {
            const { result: webResp } = await withGeminiRetry(() =>
              ai.models.generateContent({
                model: GEMINI_MODEL,
                contents: `Recherche la cause exacte et le correctif concret pour cette erreur FiveM / FXServer (${workingBp.framework}, Build ${workingBp.gameBuild}) :\n${params.errorLog.slice(0, 1500)}`,
                config: {
                  tools: [{ googleSearch: {} }],
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                },
              })
            );
            webSummary = (webResp.text ?? '').slice(0, 2200);
            internetSources.push(...extractFiveMGroundingSources(webResp));
          } catch {
            // Continue with model reasoning if web search fails
          }

          const { result: resp } = await withGeminiRetry(() =>
            ai.models.generateContent({
              model: GEMINI_MODEL,
              contents: `Erreur console FiveM / txAdmin signalée sur un serveur ${workingBp.framework} (Build ${workingBp.gameBuild}) :
"${params.errorLog.slice(0, 3000)}"

${webSummary ? `Pistes trouvées sur Internet :\n${webSummary}\n` : ''}
${
  params.previousAttempts && params.previousAttempts.length > 0
    ? `Tentatives précédentes ayant échoué (propose une solution différente) :\n${params.previousAttempts.join('\n')}\n`
    : ''
}
Donne un diagnostic clair en français, une signature courte en kebab-case, 2-3 actions concrètes, d'éventuelles ressources manquantes à ajouter (ex: ox_lib, oxmysql), et d'éventuelles directives sûres pour /server.cfg.`,
              config: {
                systemInstruction:
                  'Tu es un administrateur système FiveM expert. Réponds en français au format JSON demandé.',
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    errorSignature: { type: Type.STRING },
                    diagnosis: { type: Type.STRING },
                    actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    resourcesToAdd: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    serverCfgLines: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['errorSignature', 'diagnosis', 'actions'],
                },
              },
            })
          );
          const aiData = safeParseAiJson<{
            errorSignature?: string;
            diagnosis?: string;
            actions?: string[];
            resourcesToAdd?: string[];
            serverCfgLines?: string[];
          }>(resp.text);
          if (aiData?.diagnosis) {
            rootCauseCategory = 'other';
            errorSignature =
              aiData.errorSignature?.trim() || 'fivem-ai-web-remediation';
            diagnosis = aiData.diagnosis;
            actionsTaken.push(...(aiData.actions ?? []));

            // Apply suggested missing resources safely
            const toAdd = (aiData.resourcesToAdd ?? []).slice(0, 4);
            if (toAdd.length > 0) {
              const allWithDeps = new Map(
                workingBp.resources.map((r) => [r.ensureName.toLowerCase(), r])
              );
              let addedCount = 0;
              for (const resId of toAdd) {
                const resolved = resolveFiveMResourceWithDependencies({
                  resourceOrId: resId,
                  framework: workingBp.framework,
                });
                for (const dep of resolved.addedResources) {
                  if (!allWithDeps.has(dep.ensureName.toLowerCase())) {
                    allWithDeps.set(dep.ensureName.toLowerCase(), dep);
                    addedCount++;
                  }
                }
              }
              if (addedCount > 0) {
                workingBp.resources = sortFiveMResourcesForBoot(
                  Array.from(allWithDeps.values())
                );
                workingBp.files = generateFiveMServerFiles({
                  name: workingBp.name,
                  summary: workingBp.summary,
                  framework: workingBp.framework,
                  gameBuild: workingBp.gameBuild,
                  maxPlayers: workingBp.maxPlayers,
                  onesync: workingBp.onesync,
                  locale: workingBp.locale,
                  gamePort: workingBp.gamePort,
                  txAdminPort: workingBp.txAdminPort,
                  resources: workingBp.resources,
                  artifact: workingBp.artifact,
                });
                actionsTaken.push(
                  `${addedCount} ressource(s)/dépendance(s) ajoutée(s) et /resources.cfg régénéré.`
                );
              }
            }

            // Apply safe server.cfg directives if provided
            const cfgFile = workingBp.files.find(
              (f) => f.path === '/server.cfg'
            );
            const safeLines = (aiData.serverCfgLines ?? [])
              .map((l) => l.trim())
              .filter(
                (l) =>
                  l.length > 3 &&
                  l.length < 180 &&
                  !l.includes('\n') &&
                  /^(?:set|sets|setr|sv_|ensure|add_ace|add_principal)/i.test(l)
              )
              .slice(0, 5);
            if (cfgFile && safeLines.length > 0) {
              let appended = 0;
              for (const line of safeLines) {
                if (!cfgFile.content.includes(line)) {
                  cfgFile.content += `\n${line}`;
                  appended++;
                }
              }
              if (appended > 0) {
                actionsTaken.push(
                  `${appended} directive(s) ajoutée(s) dans /server.cfg.`
                );
              }
            }
          }
        } catch {
          rootCauseCategory = 'other';
          diagnosis =
            'Erreur détectée dans les logs FiveM : vérifiez la ressource mentionnée dans la trace console et ses exports.';
        }
      } else {
        rootCauseCategory = 'other';
        diagnosis =
          'Erreur détectée dans les logs FiveM : vérifiez les dépendances dans /resources.cfg, la clé Cfx.re et la base oxmysql.';
      }
    }
  }

  // Persist newly discovered solution in Nexus self-learning memory
  if (
    !learnedFromMemory &&
    params.errorLog.trim().length > 0 &&
    rootCauseCategory !== 'healthy'
  ) {
    const savedSol = await recordLearnedSolution({
      domain: 'fivem',
      errorSignature,
      sampleError: params.errorLog,
      diagnosis,
      fixSummary: actionsTaken.join(' · ') || diagnosis,
      configHints: actionsTaken,
      sources: internetSources,
      succeeded: false,
    }).catch(() => null);
    if (savedSol) {
      learnedSolutionId = savedSol.id;
    }
  }

  await saveFiveMBlueprint(workingBp);
  const integrityReport = verifyFiveMBlueprintIntegrity(workingBp);

  return {
    diagnosis,
    copiedError: params.errorLog.trim() || undefined,
    rootCauseCategory,
    actionsTaken:
      actionsTaken.length > 0
        ? actionsTaken
        : ['Configuration FiveM vérifiée sans erreur bloquante.'],
    internetSources,
    learnedFromMemory,
    learnedSolutionId,
    resolved: integrityReport.healthy && rootCauseCategory !== 'license_key',
    restarted: Boolean(params.autoRestart),
    blueprint: workingBp,
    integrityReport,
    files: params.remoteFiles,
    connection: params.connection,
  };
}
