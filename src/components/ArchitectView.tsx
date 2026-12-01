import { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AiModifyResult,
  AnalyzePromptResponse,
  FallbackModpackSuggestion,
  MinecraftLoader,
  ModrinthPackage,
  ResearchProgressEvent,
  ServerBlueprint,
} from '../types/craftpilot';
import {
  downloadBlueprintZip,
  downloadClientModsZip,
  formatBytes,
} from '../utils/exportZip';
import { adminFetch } from '../utils/adminAuth';
import { safeExternalHref } from '../utils/safeUrl';

interface ArchitectViewProps {
  blueprint: ServerBlueprint | null;
  onBlueprintReady: (bp: ServerBlueprint) => void;
  onUpdateBlueprint: (bp: ServerBlueprint) => Promise<void>;
  onNavigateTab: (tab: 'architect' | 'catalog' | 'files' | 'console') => void;
  onLaunchDeploy: () => void;
}

const PROMPT_PRESETS = [
  {
    label: 'Survie RPG Médiéval',
    prompt:
      'Un serveur survie RPG médiéval moddé pour 15 joueurs avec de nouveaux donjons, quêtes, boss, waystones et une génération de monde épique.',
  },
  {
    label: 'Cobblemon Entre Amis',
    prompt:
      'Un serveur Cobblemon moddé pour 10 amis avec optimisation serveur, sac à dos, carte du monde et villages améliorés.',
  },
  {
    label: 'Create Industriel',
    prompt:
      'Un serveur technique centré sur le mod Create et ses extensions ferroviaires/mécaniques en survie coopérative.',
  },
  {
    label: 'Survie Plugins Économie',
    prompt:
      'Un serveur Paper haute performance avec plugins d’économie, claims de terrain, grades LuckPerms, téléportations et donjons datapack sans mods côté joueur.',
  },
];

const PHASE_STEPS: {
  id: NonNullable<ResearchProgressEvent['phase']>;
  label: string;
}[] = [
  { id: 'intent', label: 'Analyse du besoin' },
  { id: 'inspirations', label: 'Serveurs existants' },
  { id: 'modrinth', label: 'Catalogue Modrinth' },
  { id: 'dependencies', label: 'Dépendances & tri client' },
  { id: 'files', label: 'Préparation Pterodactyl' },
];

function PackageIcon({
  iconUrl,
  title,
}: {
  iconUrl: string | null;
  title: string;
}) {
  const [broken, setBroken] = useState(false);
  if (!iconUrl || broken) {
    return (
      <div className="w-9 h-9 rounded-lg bg-[#161F30] border border-white/10 flex items-center justify-center shrink-0">
        <Package className="w-4 h-4 text-slate-400" />
      </div>
    );
  }
  return (
    <img
      src={iconUrl}
      alt={`Icône ${title}`}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className="w-9 h-9 rounded-lg object-cover bg-[#161F30] border border-white/10 shrink-0"
    />
  );
}

export function ArchitectView({
  blueprint,
  onBlueprintReady,
  onUpdateBlueprint,
  onNavigateTab,
  onLaunchDeploy,
}: ArchitectViewProps) {
  const [prompt, setPrompt] = useState(blueprint?.prompt ?? '');
  const [preferredMcVersion, setPreferredMcVersion] = useState('');
  const [preferredLoader, setPreferredLoader] = useState<MinecraftLoader | ''>(
    ''
  );
  const [analysis, setAnalysis] = useState<AnalyzePromptResponse | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [analyzing, setAnalyzing] = useState(false);
  const [building, setBuilding] = useState(false);
  const [currentPhase, setCurrentPhase] =
    useState<ResearchProgressEvent['phase']>('intent');
  const [progressLog, setProgressLog] = useState<
    { phase: string; message: string; detail?: string }[]
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [copiedGuide, setCopiedGuide] = useState(false);
  const [bannerError, setBannerError] = useState(false);
  const [modifyPrompt, setModifyPrompt] = useState('');
  const [modifying, setModifying] = useState(false);
  const [modifyReport, setModifyReport] = useState<AiModifyResult | null>(null);
  const [aiFallback, setAiFallback] = useState<{
    message: string;
    modpacks: FallbackModpackSuggestion[];
  } | null>(null);
  const [buildingModpackId, setBuildingModpackId] = useState<string | null>(
    null
  );
  const [downloadingClientZip, setDownloadingClientZip] = useState(false);
  const [includeClientOnlyMods, setIncludeClientOnlyMods] = useState(true);
  const [clientZipNotice, setClientZipNotice] = useState<string | null>(null);
  const [clientZipError, setClientZipError] = useState<string | null>(null);

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    if (prompt.trim().length < 3) {
      setError('Décrivez le type de serveur Minecraft souhaité.');
      return;
    }
    setError(null);
    setAiFallback(null);
    setAnalyzing(true);
    setAnalysis(null);
    try {
      const res = await adminFetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          preferredLoader: preferredLoader || undefined,
          preferredMcVersion: preferredMcVersion.trim() || undefined,
        }),
      });
      const data = (await res.json()) as AnalyzePromptResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Impossible d'analyser votre demande.");
      }
      if (data.aiUnavailable) {
        setAiFallback({
          message:
            data.fallbackMessage ||
            'Désolé, l’IA ne répond pas actuellement. Voici des modpacks déjà existants qui correspondent à votre demande. Veuillez réessayer plus tard.',
          modpacks: data.fallbackModpacks ?? [],
        });
        return;
      }
      setAnalysis(data);
      if (!preferredMcVersion && data.suggestedMcVersion) {
        setPreferredMcVersion(data.suggestedMcVersion);
      }
      if (!preferredLoader && data.suggestedLoader) {
        setPreferredLoader(data.suggestedLoader);
      }
      const initialAnswers: Record<string, string> = {};
      for (const q of data.questions ?? []) {
        if (q.options?.[0]) {
          initialAnswers[q.question] = q.options[0].value;
        }
      }
      setAnswers(initialAnswers);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur lors de l’analyse.'
      );
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleBuildServer(overrideAnswers?: Record<string, string>) {
    if (prompt.trim().length < 3) {
      setError('Décrivez le type de serveur Minecraft souhaité.');
      return;
    }
    setError(null);
    setAiFallback(null);
    setBuilding(true);
    setProgressLog([]);
    setCurrentPhase('intent');

    try {
      const res = await adminFetch('/api/ai/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          answers: overrideAnswers ?? answers,
          preferredMcVersion: preferredMcVersion.trim() || undefined,
          preferredLoader: preferredLoader || undefined,
        }),
      });

      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => '');
        throw new Error(text || 'Erreur serveur lors de la conception IA.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const rawEvent of events) {
          const line = rawEvent
            .split('\n')
            .find((l) => l.startsWith('data: '));
          if (!line) continue;
          const payload = JSON.parse(
            line.slice(6)
          ) as ResearchProgressEvent;

          if (payload.type === 'progress' && payload.phase) {
            setCurrentPhase(payload.phase);
            setProgressLog((prev) => [
              ...prev,
              {
                phase: payload.phase!,
                message: payload.message ?? '',
                detail: payload.detail,
              },
            ]);
          } else if (payload.type === 'complete' && payload.blueprint) {
            setCurrentPhase('done');
            setAnalysis(null);
            setAiFallback(null);
            onBlueprintReady(payload.blueprint);
          } else if (payload.type === 'ai_fallback') {
            setAnalysis(null);
            setAiFallback({
              message:
                payload.message ||
                'Désolé, l’IA ne répond pas actuellement. Voici des modpacks déjà existants qui correspondent à votre demande. Veuillez réessayer plus tard.',
              modpacks: payload.fallbackModpacks ?? [],
            });
            return;
          } else if (payload.type === 'error') {
            throw new Error(payload.error || 'Erreur pendant la recherche IA.');
          }
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur lors de la construction du serveur.'
      );
    } finally {
      setBuilding(false);
    }
  }

  async function handleSelectFallbackModpack(pack: FallbackModpackSuggestion) {
    setError(null);
    setBuildingModpackId(pack.projectId);
    try {
      const res = await adminFetch('/api/modrinth/blueprint-from-modpack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectIdOrSlug: pack.projectId,
          title: pack.title,
          loader: preferredLoader || pack.recommendedLoader,
          mcVersion: preferredMcVersion.trim() || pack.latestMcVersion,
          originalPrompt: prompt,
        }),
      });
      const data = (await res.json()) as {
        blueprint?: ServerBlueprint;
        error?: string;
      };
      if (!res.ok || !data.blueprint) {
        throw new Error(
          data.error || 'Impossible de préparer ce modpack pour Pterodactyl.'
        );
      }
      setAiFallback(null);
      onBlueprintReady(data.blueprint);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur lors de la préparation du modpack.'
      );
    } finally {
      setBuildingModpackId(null);
    }
  }

  async function handleRemovePackage(pkg: ModrinthPackage) {
    if (!blueprint) return;
    const nextPackages = blueprint.packages.filter(
      (p) => p.projectId !== pkg.projectId
    );
    const updatedBase: ServerBlueprint = {
      ...blueprint,
      packages: nextPackages,
    };
    const res = await adminFetch('/api/blueprint/rebuild-files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blueprint: updatedBase }),
    });
    if (res.ok) {
      const data = (await res.json()) as { blueprint: ServerBlueprint };
      await onUpdateBlueprint(data.blueprint);
    }
  }

  async function handleCopyClientGuide() {
    if (!blueprint) return;
    const guideFile = blueprint.files.find(
      (f) => f.path === '/GUIDE_JOUEURS.md'
    );
    if (!guideFile) return;
    await navigator.clipboard.writeText(guideFile.content);
    setCopiedGuide(true);
    setTimeout(() => setCopiedGuide(false), 2000);
  }

  async function handleDownloadClientModsZip() {
    if (!blueprint) return;
    setDownloadingClientZip(true);
    setClientZipNotice(null);
    setClientZipError(null);
    try {
      const res = await downloadClientModsZip(blueprint, includeClientOnlyMods);
      setClientZipNotice(
        res.skippedCount > 0
          ? `Archive ${res.filename} téléchargée (${res.includedCount} mod(s) inclus, ${res.skippedCount} ignoré(s)). Extrayez le dossier mods/ dans .minecraft/.`
          : `Archive ${res.filename} téléchargée (${res.includedCount} mod(s) dans mods/). Extrayez-la directement dans .minecraft/ pour tout installer.`
      );
    } catch (err) {
      setClientZipError(
        err instanceof Error
          ? err.message
          : 'Impossible de télécharger le pack .zip des mods client.'
      );
    } finally {
      setDownloadingClientZip(false);
    }
  }

  async function handleModifyWithAi(e: React.FormEvent) {
    e.preventDefault();
    if (!blueprint || modifyPrompt.trim().length < 2) return;
    setModifying(true);
    setError(null);
    try {
      const res = await adminFetch('/api/ai/modify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          instruction: modifyPrompt.trim(),
        }),
      });
      const data = (await res.json()) as AiModifyResult & { error?: string };
      if (!res.ok || !data.blueprint) {
        throw new Error(data.error || 'Modification impossible.');
      }
      await onUpdateBlueprint(data.blueprint);
      setModifyReport(data);
      setModifyPrompt('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur lors de la modification IA.'
      );
    } finally {
      setModifying(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Prompt & Research Studio */}
      <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-between gap-6">
            <div>
              <h1 className="font-display text-2xl lg:text-3xl font-semibold tracking-tight text-slate-50 text-balance">
                Décrivez votre serveur Minecraft, l’IA recherche et prépare tout pour Pterodactyl
              </h1>
              <p className="mt-2.5 text-sm text-slate-300 leading-relaxed max-w-2xl">
                Nexus analyse votre demande, s’inspire de serveurs et
                modpacks existants, résout les mods, plugins, maps et
                dépendances sur Modrinth, puis installe le tout sur votre panel
                Pterodactyl.
              </p>
            </div>

            <form onSubmit={handleAnalyze} className="space-y-4">
              <div>
                <label
                  htmlFor="server-prompt"
                  className="block text-xs font-medium text-slate-300 mb-2"
                >
                  Votre idée de serveur
                </label>
                <textarea
                  id="server-prompt"
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Ex. Je veux un serveur survie moddé RPG médiéval pour 15 joueurs avec donjons, quêtes, une belle génération de monde et de quoi optimiser les TPS..."
                  className="w-full px-4 py-3 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A] resize-y"
                />
              </div>

              {/* Preset chips */}
              <div className="flex flex-wrap items-center gap-2">
                {PROMPT_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setPrompt(preset.prompt)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#0B0F17] hover:bg-white/6 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Optional loader & version overrides */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label
                    htmlFor="loader-select"
                    className="block text-xs text-slate-400 mb-1"
                  >
                    Type / Loader (optionnel)
                  </label>
                  <select
                    id="loader-select"
                    value={preferredLoader}
                    onChange={(e) =>
                      setPreferredLoader(
                        e.target.value as MinecraftLoader | ''
                      )
                    }
                    className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-200 focus:outline-none focus:border-[#1BD96A]"
                  >
                    <option value="">Choix automatique par l’IA</option>
                    <option value="fabric">Fabric (Mods modernes & fluides)</option>
                    <option value="neoforge">NeoForge (Gros modpacks 1.21+)</option>
                    <option value="forge">Forge (Modpacks classiques 1.20.1)</option>
                    <option value="paper">Paper (Plugins sans mods client)</option>
                    <option value="purpur">Purpur (Plugins avancés)</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="mc-version-input"
                    className="block text-xs text-slate-400 mb-1"
                  >
                    Version Minecraft (optionnel)
                  </label>
                  <input
                    id="mc-version-input"
                    type="text"
                    value={preferredMcVersion}
                    onChange={(e) => setPreferredMcVersion(e.target.value)}
                    placeholder="Auto (ex: 1.21.1 ou 1.20.1)"
                    className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={building || analyzing}
                  onClick={() => handleBuildServer()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {building ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>
                    {building
                      ? 'Recherche & Conception en cours...'
                      : 'Rechercher & Construire le serveur'}
                  </span>
                </button>

                <button
                  type="submit"
                  disabled={building || analyzing}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-200 bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {analyzing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Search className="w-4 h-4" />
                  )}
                  <span>Poser des questions d’affinage</span>
                </button>
              </div>
            </form>
          </div>

          {/* Right visual panel */}
          <div className="lg:col-span-5 relative min-h-[240px] bg-[#0B0F17] border-t lg:border-t-0 lg:border-l border-white/8">
            {!bannerError ? (
              <img
                src="/src/assets/images/minecraft_server_architect_banner_1795752770179.jpg"
                alt="Illustration isométrique d'une citadelle serveur Minecraft sur ardoise sombre"
                referrerPolicy="no-referrer"
                onError={() => setBannerError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-[#0E1420] p-8">
                <Package className="w-12 h-12 text-[#1BD96A]/50" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F17] via-[#0B0F17]/30 to-transparent flex flex-col justify-end p-6">
              <div className="text-xs font-mono text-[#1BD96A]">
                Modrinth API v2 · Gemini 4 · Pterodactyl Client API
              </div>
              <p className="text-sm text-slate-200 mt-1">
                Résolution automatique des versions, dépendances serveur et
                pack joueurs.
              </p>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl text-sm text-red-300"
        >
          {error}
        </div>
      )}

      {/* AI Unavailable Fallback — Existing Modpacks */}
      {aiFallback && !building && (
        <section className="bg-[#111827] border border-amber-500/40 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/8 pb-4">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-semibold text-amber-300">
                Désolé, l’IA ne répond pas actuellement
              </h2>
              <p className="text-sm text-slate-200 leading-relaxed">
                {aiFallback.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleBuildServer()}
              disabled={building || Boolean(buildingModpackId)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Réessayer l’IA</span>
            </button>
          </div>

          {aiFallback.modpacks.length === 0 ? (
            <div className="p-4 bg-[#0B0F17] border border-white/8 rounded-lg text-sm text-slate-300">
              Aucun modpack Modrinth n’a pu être chargé automatiquement pour
              l’instant. Veuillez réessayer plus tard ou ouvrir l’onglet
              Catalogue Modrinth.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {aiFallback.modpacks.map((pack) => {
                const isPreparing = buildingModpackId === pack.projectId;
                return (
                  <div
                    key={pack.projectId}
                    className="bg-[#0B0F17] border border-white/10 rounded-xl p-4 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <PackageIcon
                            iconUrl={pack.iconUrl}
                            title={pack.title}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-100 truncate">
                              {pack.title}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                              {pack.recommendedLoader} · {pack.latestMcVersion} ·{' '}
                              {pack.downloads.toLocaleString('fr-FR')} téléchargements
                            </div>
                          </div>
                        </div>
                        {safeExternalHref(pack.modrinthUrl) && (
                          <a
                            href={safeExternalHref(pack.modrinthUrl)}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Ouvrir ${pack.title} sur Modrinth`}
                            className="p-1.5 text-slate-400 hover:text-[#1BD96A] transition-colors shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">
                        {pack.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(buildingModpackId)}
                      onClick={() => handleSelectFallbackModpack(pack)}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {isPreparing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Package className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isPreparing
                          ? 'Préparation du serveur...'
                          : 'Utiliser ce modpack (sans IA)'}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Clarifying questions panel if requested */}
      {analysis && analysis.questions.length > 0 && !building && (
        <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/8 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">
                Affiner votre serveur avant la recherche Modrinth
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Intention détectée : {analysis.detectedIntent}
              </p>
            </div>
            <div className="text-xs font-mono text-slate-400 tabular-nums">
              Base suggérée : {analysis.suggestedLoader} ·{' '}
              {analysis.suggestedMcVersion}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {analysis.questions.map((q) => (
              <div key={q.id} className="space-y-2.5">
                <div className="text-sm font-medium text-slate-200">
                  {q.question}
                </div>
                <div className="space-y-1.5">
                  {q.options.map((opt) => {
                    const selected = answers[q.question] === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setAnswers((prev) => ({
                            ...prev,
                            [q.question]: opt.value,
                          }))
                        }
                        className={`w-full text-left px-3 py-2 text-xs rounded-lg border transition-colors ${
                          selected
                            ? 'bg-[#1BD96A]/15 border-[#1BD96A]/50 text-[#1BD96A] font-medium'
                            : 'bg-[#0B0F17] border-white/8 text-slate-300 hover:border-white/20'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={() => handleBuildServer(answers)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>Valider et lancer la conception</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Live AI Research Pipeline */}
      {building && (
        <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-slate-100">
              Pipeline de recherche et de préparation en cours
            </h2>
            <span className="text-xs font-mono text-[#1BD96A]">
              Traitement en direct
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {PHASE_STEPS.map((step, index) => {
              const currentIdx = PHASE_STEPS.findIndex(
                (s) => s.id === currentPhase
              );
              const isDone = currentPhase === 'done' || index < currentIdx;
              const isCurrent = step.id === currentPhase;
              return (
                <div
                  key={step.id}
                  className={`p-3 rounded-lg border text-xs ${
                    isCurrent
                      ? 'bg-[#1BD96A]/10 border-[#1BD96A]/40 text-slate-100'
                      : isDone
                        ? 'bg-[#161F30] border-white/10 text-slate-200'
                        : 'bg-[#0B0F17] border-white/6 text-slate-500'
                  }`}
                >
                  <div className="font-mono text-[11px] mb-1 tabular-nums">
                    0{index + 1}. {isDone ? 'Terminé' : isCurrent ? 'En cours' : 'En attente'}
                  </div>
                  <div className="font-medium">{step.label}</div>
                </div>
              );
            })}
          </div>

          <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-4 space-y-2 font-mono text-xs">
            {progressLog.map((entry, idx) => (
              <div key={`${entry.phase}-${idx}`} className="space-y-0.5">
                <div className="text-slate-200">{entry.message}</div>
                {entry.detail && (
                  <div className="text-slate-500">{entry.detail}</div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active Blueprint Results */}
      {blueprint && !building && (
        <div className="space-y-8">
          {/* Summary & Specs Header */}
          <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/8 pb-5">
              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-semibold text-slate-50">
                  {blueprint.name}
                </h2>
                <p className="text-sm text-slate-300 max-w-3xl leading-relaxed">
                  {blueprint.summary}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => downloadBlueprintZip(blueprint)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exporter Pack ZIP</span>
                </button>
                <button
                  type="button"
                  onClick={onLaunchDeploy}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Installer sur Pterodactyl</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Clean KPI Strip with tabular-nums */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              <div>
                <div className="text-xs text-slate-400">Version Minecraft</div>
                <div className="text-sm font-mono font-semibold text-slate-100 mt-1 tabular-nums">
                  {blueprint.mcVersion}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Loader / Moteur</div>
                <div className="text-sm font-mono font-semibold text-[#1BD96A] mt-1 uppercase">
                  {blueprint.loader}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Java & RAM</div>
                <div className="text-sm font-mono font-semibold text-slate-100 mt-1 tabular-nums">
                  Java {blueprint.javaVersion} ·{' '}
                  {(blueprint.recommendedRamMb / 1024).toFixed(1)} Go
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Capacité cible</div>
                <div className="text-sm font-mono font-semibold text-slate-100 mt-1 tabular-nums">
                  {blueprint.maxPlayers} joueurs
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Paquets serveur</div>
                <div className="text-sm font-mono font-semibold text-slate-100 mt-1 tabular-nums">
                  {blueprint.packages.length} installables
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Egg Pterodactyl</div>
                <div className="text-sm font-medium text-slate-200 mt-1 truncate">
                  {blueprint.pterodactylEggPreset}
                </div>
              </div>
            </div>

            {blueprint.serverJar && (
              <div className="pt-4 border-t border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-medium text-slate-200">
                    JAR officiel résolu sur Internet :{' '}
                    <span className="font-mono text-[#1BD96A]">
                      {blueprint.serverJar.filename}
                    </span>{' '}
                    · {blueprint.serverJar.sourceName} (
                    {blueprint.serverJar.buildOrVersion})
                  </div>
                  <div className="text-xs text-slate-400">
                    {blueprint.serverJar.notes}
                  </div>
                </div>
                {safeExternalHref(blueprint.serverJar.downloadUrl) && (
                  <a
                    href={safeExternalHref(blueprint.serverJar.downloadUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Lien JAR direct</span>
                  </a>
                )}
              </div>
            )}
          </section>

          {/* Conversational AI Full Server Modifier */}
          <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Modifier tout le serveur avec l’IA
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Demandez n’importe quel changement : mods, plugins, règles de
                  jeu (server.properties), RAM, slots, whitelist, ops.json ou
                  version Minecraft.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('files')}
                className="text-xs text-[#1BD96A] hover:underline whitespace-nowrap shrink-0"
              >
                Voir les fichiers générés
              </button>
            </div>

            <form
              onSubmit={handleModifyWithAi}
              className="flex flex-col sm:flex-row gap-3"
            >
              <input
                type="text"
                value={modifyPrompt}
                onChange={(e) => setModifyPrompt(e.target.value)}
                placeholder="Ex: Passe le PvP à false, mets 30 joueurs max, 10 Go de RAM et ajoute Simple Voice Chat..."
                className="flex-1 px-4 py-2.5 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
              />
              <button
                type="submit"
                disabled={modifying || modifyPrompt.trim().length < 2}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {modifying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>
                  {modifying ? 'Modification...' : 'Appliquer avec l’IA'}
                </span>
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              {[
                'Désactive le PvP, passe en difficulté hard et augmente à 30 joueurs',
                'Ajoute le mod Simple Voice Chat et BlueMap',
                'Passe la RAM recommandée à 10 Go et active la whitelist',
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setModifyPrompt(suggestion)}
                  className="px-2.5 py-1 text-[11px] text-slate-300 bg-[#0B0F17] hover:bg-white/6 border border-white/8 rounded-md transition-colors"
                >
                  {suggestion}
                </button>
              ))}
            </div>

            {modifyReport && (
              <div className="p-4 bg-[#0B0F17] border border-[#1BD96A]/30 rounded-lg space-y-2">
                <div className="text-xs font-semibold text-[#1BD96A]">
                  Modifications appliquées : {modifyReport.summary}
                </div>
                {modifyReport.changes.length > 0 && (
                  <ul className="space-y-1 text-xs text-slate-300">
                    {modifyReport.changes.map((c, idx) => (
                      <li key={idx}>· {c}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          {/* Inspirations from Existing Servers / Modpacks */}
          {blueprint.inspirations.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-semibold text-slate-100">
                  Serveurs et projets existants utilisés comme inspiration
                </h3>
                <span className="text-xs text-slate-400">
                  Analyse comparative réalisée par l’IA
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {blueprint.inspirations.map((insp, idx) => (
                  <div
                    key={`${insp.name}-${idx}`}
                    className="bg-[#111827] border border-white/8 rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <PackageIcon
                            iconUrl={insp.iconUrl ?? null}
                            title={insp.name}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-100 truncate">
                              {insp.name}
                            </div>
                            <div className="text-xs text-slate-400">
                              {insp.sourceType === 'modrinth_modpack'
                                ? 'Modpack Modrinth'
                                : 'Serveur communautaire'}
                            </div>
                          </div>
                        </div>
                        {safeExternalHref(insp.url) && (
                          <a
                            href={safeExternalHref(insp.url)}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Ouvrir ${insp.name}`}
                            className="p-1.5 text-slate-400 hover:text-[#1BD96A] transition-colors shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {insp.summary}
                      </p>
                    </div>

                    <ul className="space-y-1.5 pt-3 border-t border-white/8 text-xs text-slate-400">
                      {insp.keyTakeaways.slice(0, 3).map((takeaway, i) => (
                        <li key={i} className="leading-snug">
                          · {takeaway}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Resolved Modrinth Packages Table */}
          <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/8 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Paquets Modrinth préparés pour le serveur ({blueprint.packages.length})
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Compatibilité croisée vérifiée · Dépendances requises résolues automatiquement · Mods exclusivement client isolés
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('catalog')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Ajouter / modifier sur Modrinth</span>
              </button>
            </div>

            {blueprint.compatibilityNotes &&
              blueprint.compatibilityNotes.length > 0 && (
                <div className="px-6 py-3.5 bg-[#0E1420] border-b border-white/8 space-y-1.5">
                  <div className="text-xs font-medium text-[#1BD96A]">
                    Audit de compatibilité pré-installation ({blueprint.compatibilityNotes.length})
                  </div>
                  <ul className="space-y-1 text-xs text-slate-300">
                    {blueprint.compatibilityNotes.map((note, idx) => (
                      <li key={idx}>· {note}</li>
                    ))}
                  </ul>
                </div>
              )}

            {blueprint.packages.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Aucun paquet résolu pour cette configuration. Utilisez le
                Catalogue Modrinth pour ajouter des mods ou plugins.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                      <th className="py-2.5 px-5">Projet Modrinth</th>
                      <th className="py-2.5 px-4">Type & Rôle</th>
                      <th className="py-2.5 px-4">Dossier cible</th>
                      <th className="py-2.5 px-4">Version</th>
                      <th className="py-2.5 px-4 text-right">Taille</th>
                      <th className="py-2.5 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/6 text-xs">
                    {blueprint.packages.map((pkg) => (
                      <tr
                        key={pkg.projectId}
                        className="hover:bg-white/3 transition-colors"
                      >
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-3">
                            <PackageIcon
                              iconUrl={pkg.iconUrl}
                              title={pkg.title}
                            />
                            <div className="min-w-0">
                              {safeExternalHref(pkg.modrinthUrl) ? (
                                <a
                                  href={safeExternalHref(pkg.modrinthUrl)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-medium text-slate-100 hover:text-[#1BD96A] transition-colors"
                                >
                                  {pkg.title}
                                </a>
                              ) : (
                                <span className="font-medium text-slate-100">
                                  {pkg.title}
                                </span>
                              )}
                              <div className="text-slate-400 truncate max-w-md mt-0.5">
                                {pkg.reason}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                          {pkg.projectType} ·{' '}
                          {pkg.installRole === 'dependency'
                            ? 'dépendance'
                            : pkg.installRole === 'optimization'
                              ? 'optimisation'
                              : pkg.installRole === 'map'
                                ? 'monde/map'
                                : 'principal'}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                          {pkg.targetDirectory}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                          {pkg.versionNumber}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-400 text-right whitespace-nowrap tabular-nums">
                          {formatBytes(pkg.fileSizeBytes)}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleRemovePackage(pkg)}
                            aria-label={`Retirer ${pkg.title}`}
                            className="p-1.5 text-slate-400 hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Player / Client Installation Requirements */}
          {(() => {
            const syncClientMods = blueprint.packages.filter(
              (p) => p.side === 'server_and_client'
            );
            const totalZipModsCount =
              syncClientMods.length +
              (includeClientOnlyMods ? blueprint.clientOnlyPackages.length : 0);
            const hasAnyClientMods =
              syncClientMods.length + blueprint.clientOnlyPackages.length > 0;

            return (
              <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/8 pb-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-100">
                      Ce que les joueurs doivent installer côté client
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Téléchargez en un clic tous les mods client dans un seul
                      fichier <span className="font-mono">.zip</span> prêt à
                      extraire dans <span className="font-mono">.minecraft/</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    {hasAnyClientMods && (
                      <button
                        type="button"
                        disabled={downloadingClientZip || totalZipModsCount === 0}
                        onClick={handleDownloadClientModsZip}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        {downloadingClientZip ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {downloadingClientZip
                            ? 'Création du .zip...'
                            : `Télécharger tous les mods (.zip · ${totalZipModsCount})`}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyClientGuide}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {copiedGuide ? (
                        <Check className="w-3.5 h-3.5 text-[#1BD96A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {copiedGuide
                          ? 'Guide copié'
                          : 'Copier le guide joueurs'}
                      </span>
                    </button>
                  </div>
                </div>

                {clientZipNotice && (
                  <div className="p-3 bg-[#1BD96A]/10 border border-[#1BD96A]/25 rounded-lg text-xs text-[#1BD96A]">
                    {clientZipNotice}
                  </div>
                )}
                {clientZipError && (
                  <div className="p-3 bg-red-500/10 border border-red-500/25 rounded-lg text-xs text-red-300">
                    {clientZipError}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-3">
                    <div className="text-xs font-medium text-slate-400">
                      Étapes préalables
                    </div>
                    <div className="space-y-2.5">
                      {blueprint.clientChecklist.map((item, idx) => (
                        <div
                          key={idx}
                          className="p-3.5 bg-[#0B0F17] border border-white/8 rounded-lg flex items-start justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="text-xs font-semibold text-slate-100">
                              {item.title} ·{' '}
                              <span
                                className={
                                  item.required
                                    ? 'text-[#1BD96A]'
                                    : 'text-amber-400'
                                }
                              >
                                {item.required ? 'Obligatoire' : 'Optionnel'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 leading-relaxed">
                              {item.detail}
                            </p>
                          </div>
                          {safeExternalHref(item.url) && (
                            <a
                              href={safeExternalHref(item.url)}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 text-slate-400 hover:text-[#1BD96A] shrink-0"
                              aria-label={`Lien ${item.title}`}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-medium text-slate-400">
                        Mods synchronisés serveur + client ({syncClientMods.length})
                      </div>
                      {blueprint.clientOnlyPackages.length > 0 && (
                        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={includeClientOnlyMods}
                            onChange={(e) =>
                              setIncludeClientOnlyMods(e.target.checked)
                            }
                            className="accent-[#1BD96A] rounded"
                          />
                          <span>
                            Inclure mods client-only (
                            {blueprint.clientOnlyPackages.length}) dans le .zip
                          </span>
                        </label>
                      )}
                    </div>

                    <div className="bg-[#0B0F17] border border-white/8 rounded-lg divide-y divide-white/6 max-h-[280px] overflow-y-auto">
                      {!hasAnyClientMods ? (
                        <div className="p-4 text-xs text-slate-400">
                          Aucun mod client requis (les plugins et datapacks
                          s’exécutent uniquement sur votre serveur Pterodactyl).
                        </div>
                      ) : (
                        <>
                          {syncClientMods.map((p) => (
                            <div
                              key={p.projectId}
                              className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-slate-200 truncate">
                                  {p.title}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {p.versionNumber} · Serveur + Client
                                </div>
                              </div>
                              {safeExternalHref(p.downloadUrl) && (
                                <a
                                  href={safeExternalHref(p.downloadUrl)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[#1BD96A] hover:underline whitespace-nowrap shrink-0"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>.jar</span>
                                </a>
                              )}
                            </div>
                          ))}

                          {blueprint.clientOnlyPackages.map((c) => (
                            <div
                              key={`client-${c.projectId}`}
                              className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs bg-amber-500/[0.03]"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-slate-200 truncate">
                                  {c.title}
                                </div>
                                <div className="text-[11px] font-mono text-amber-400/90">
                                  {c.versionNumber} · Client uniquement (exclu du
                                  serveur)
                                </div>
                              </div>
                              {safeExternalHref(c.downloadUrl) && (
                                <a
                                  href={safeExternalHref(c.downloadUrl)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-amber-300 hover:underline whitespace-nowrap shrink-0"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>.jar</span>
                                </a>
                              )}
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Grounding web sources */}
          {blueprint.groundingSources.length > 0 && (
            <section className="text-xs text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="font-medium text-slate-300">
                Sources web consultées :
              </span>
              {blueprint.groundingSources.map((src, i) => {
                const safeHref = safeExternalHref(src.uri);
                if (!safeHref) return null;
                return (
                  <a
                    key={i}
                    href={safeHref}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[#1BD96A] underline underline-offset-2 truncate max-w-[260px]"
                  >
                    {src.title}
                  </a>
                );
              })}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
