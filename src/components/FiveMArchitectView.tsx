import { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Database,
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
  FiveMAnalyzeResponse,
  FiveMBlueprint,
  FiveMBuildProgressEvent,
  FiveMFallbackPreset,
  FiveMFramework,
  FiveMModifyResult,
  FiveMResource,
} from '../types/craftpilot';
import {
  downloadFiveMBlueprintZip,
  downloadFiveMResourcesZip,
} from '../utils/exportFiveMZip';
import { adminFetch } from '../utils/adminAuth';
import { safeExternalHref, safeReadJsonResponse } from '../utils/safeUrl';

interface FiveMArchitectViewProps {
  blueprint: FiveMBlueprint | null;
  onBlueprintReady: (bp: FiveMBlueprint) => void;
  onUpdateBlueprint: (bp: FiveMBlueprint) => Promise<void>;
  onNavigateTab: (
    tab: 'fivem-architect' | 'fivem-catalog' | 'fivem-files' | 'fivem-console'
  ) => void;
  onLaunchDeploy: () => void;
}

const FIVEM_PROMPT_PRESETS = [
  {
    label: 'Qbox RP Moderne (Overextended)',
    prompt:
      'Un serveur GTA V Roleplay sérieux français sous Qbox (QBX Core) pour 128 joueurs avec ox_inventory, ox_target, ox_fuel, jobs police/EMS/mécano, chat vocal pma-voice, téléphone npwd et anticheat ElectronAC.',
  },
  {
    label: 'ESX Legacy RP Français',
    prompt:
      'Un serveur RP français fluide sous ESX Legacy avec ox_inventory, illenium-appearance, esx_policejob, esx_ambulancejob, concess véhicules, banque, logement et gestion admin txAdmin.',
  },
  {
    label: 'QBCore Gang & Illégal',
    prompt:
      'Un serveur QBCore orienté gang, braquages, économie dynamique, garages avancés, radial menu, inventaire et anticheat sans lag pour 100 joueurs.',
  },
  {
    label: 'Freeroam / Drift / PvP',
    prompt:
      'Un serveur FiveM Standalone Freeroam & Drift avec vMenu, menus de spawn véhicules, drift handling, téléportations et 64 slots rapides sans SQL lourd.',
  },
];

const PHASE_STEPS: {
  id: NonNullable<FiveMBuildProgressEvent['phase']>;
  label: string;
}[] = [
  { id: 'intent', label: 'Analyse & Framework' },
  { id: 'inspirations', label: 'Artifact & Architecture' },
  { id: 'resources', label: 'Ressources GitHub' },
  { id: 'dependencies', label: 'Ordre ensure & SQL' },
  { id: 'files', label: 'Configs FXServer' },
];

const GAME_BUILD_OPTIONS = [
  { value: '3258', label: 'Build 3258 (Agents of Sabotage / Récent)' },
  { value: '3095', label: 'Build 3095 (Chop Shop)' },
  { value: '2944', label: 'Build 2944 (San Andreas Mercenaries)' },
  { value: '2802', label: 'Build 2802 (Drug Wars)' },
];

export function FiveMArchitectView({
  blueprint,
  onBlueprintReady,
  onUpdateBlueprint,
  onNavigateTab,
  onLaunchDeploy,
}: FiveMArchitectViewProps) {
  const [prompt, setPrompt] = useState(blueprint?.prompt ?? '');
  const [preferredFramework, setPreferredFramework] = useState<
    FiveMFramework | ''
  >('');
  const [preferredGameBuild, setPreferredGameBuild] = useState('3258');
  const [analysis, setAnalysis] = useState<FiveMAnalyzeResponse | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [analyzing, setAnalyzing] = useState(false);
  const [building, setBuilding] = useState(false);
  const [currentPhase, setCurrentPhase] =
    useState<FiveMBuildProgressEvent['phase']>('intent');
  const [progressLog, setProgressLog] = useState<
    { phase: string; message: string; detail?: string }[]
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [copiedGuide, setCopiedGuide] = useState(false);
  const [modifyPrompt, setModifyPrompt] = useState('');
  const [modifying, setModifying] = useState(false);
  const [modifyReport, setModifyReport] = useState<FiveMModifyResult | null>(
    null
  );
  const [aiFallback, setAiFallback] = useState<{
    message: string;
    presets: FiveMFallbackPreset[];
  } | null>(null);
  const [buildingPresetId, setBuildingPresetId] = useState<string | null>(null);
  const [downloadingResourcesZip, setDownloadingResourcesZip] = useState(false);
  const [resourcesZipNotice, setResourcesZipNotice] = useState<string | null>(
    null
  );
  const [resourcesZipError, setResourcesZipError] = useState<string | null>(
    null
  );

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    if (prompt.trim().length < 3) {
      setError('Décrivez le type de serveur FiveM souhaité.');
      return;
    }
    setError(null);
    setAiFallback(null);
    setAnalyzing(true);
    setAnalysis(null);
    try {
      const res = await adminFetch('/api/fivem/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          preferredFramework: preferredFramework || undefined,
          preferredGameBuild: preferredGameBuild.trim() || undefined,
        }),
      });
      const data = await safeReadJsonResponse<
        FiveMAnalyzeResponse & { error?: string }
      >(res);
      if (!res.ok) {
        throw new Error(
          data.error || "Impossible d'analyser votre demande FiveM."
        );
      }
      if (data.aiUnavailable) {
        setAiFallback({
          message:
            data.fallbackMessage ||
            'L’IA est momentanément indisponible. Choisissez un modèle FiveM prêt à l’emploi ci-dessous.',
          presets: data.fallbackPresets ?? [],
        });
        return;
      }
      setAnalysis(data);
      if (!preferredFramework && data.suggestedFramework) {
        setPreferredFramework(data.suggestedFramework);
      }
      if (data.suggestedGameBuild) {
        setPreferredGameBuild(data.suggestedGameBuild);
      }
      const initialAnswers: Record<string, string> = {};
      for (const q of data.questions ?? []) {
        if (q.options.length > 0) initialAnswers[q.id] = q.options[0].value;
      }
      setAnswers(initialAnswers);

      if (!data.needsClarification || (data.questions?.length ?? 0) === 0) {
        await runBuildPipeline(
          prompt,
          initialAnswers,
          preferredFramework || data.suggestedFramework,
          preferredGameBuild || data.suggestedGameBuild
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erreur lors de l'analyse FiveM."
      );
    } finally {
      setAnalyzing(false);
    }
  }

  async function runBuildPipeline(
    userPrompt: string,
    selectedAnswers: Record<string, string>,
    fwOverride?: FiveMFramework | '',
    buildOverride?: string
  ) {
    setBuilding(true);
    setError(null);
    setAiFallback(null);
    setProgressLog([]);
    setCurrentPhase('intent');

    try {
      const res = await adminFetch('/api/fivem/ai/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: userPrompt,
          answers: selectedAnswers,
          preferredFramework: (fwOverride || preferredFramework) || undefined,
          preferredGameBuild:
            (buildOverride || preferredGameBuild).trim() || undefined,
        }),
      });

      if (!res.ok || !res.body) {
        let message = `Échec du générateur FiveM (HTTP ${res.status}).`;
        try {
          const parsedErr = await safeReadJsonResponse<{ error?: string }>(res);
          if (parsedErr.error) message = parsedErr.error;
        } catch (parseErr) {
          if (parseErr instanceof Error) message = parseErr.message;
        }
        throw new Error(message);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let receivedTerminalEvent = false;

      const processEventBlock = (raw: string) => {
        const line = raw.split('\n').find((l) => l.startsWith('data: '));
        if (!line) return;
        let ev: FiveMBuildProgressEvent | null = null;
        try {
          ev = JSON.parse(line.slice(6)) as FiveMBuildProgressEvent;
        } catch {
          return;
        }
        if (!ev) return;

        if (ev.type === 'progress') {
          if (ev.phase) setCurrentPhase(ev.phase);
          setProgressLog((prev) => [
            ...prev,
            {
              phase: ev.phase ?? 'intent',
              message: ev.message ?? '',
              detail: ev.detail,
            },
          ]);
        } else if (ev.type === 'complete' && ev.blueprint) {
          receivedTerminalEvent = true;
          setCurrentPhase('done');
          onBlueprintReady(ev.blueprint);
          setAnalysis(null);
        } else if (ev.type === 'ai_fallback') {
          receivedTerminalEvent = true;
          setAiFallback({
            message:
              ev.message ||
              'L’IA est momentanément indisponible. Choisissez un modèle FiveM pré-assemblé ci-dessous.',
            presets: ev.fallbackPresets ?? [],
          });
          setAnalysis(null);
        } else if (ev.type === 'error') {
          receivedTerminalEvent = true;
          throw new Error(ev.error || 'Erreur pendant la conception FiveM.');
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const raw of events) {
          processEventBlock(raw);
        }
      }

      if (buffer.trim()) {
        processEventBlock(buffer);
      }

      if (!receivedTerminalEvent) {
        throw new Error(
          'La création FiveM s’est interrompue avant la réception du serveur généré. Veuillez relancer.'
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur lors de la génération FiveM.'
      );
    } finally {
      setBuilding(false);
    }
  }

  async function handleUseFallbackPreset(preset: FiveMFallbackPreset) {
    setBuildingPresetId(preset.id);
    setError(null);
    try {
      const res = await adminFetch('/api/fivem/ai/preset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presetId: preset.id }),
      });
      const data = await safeReadJsonResponse<{
        blueprint?: FiveMBlueprint;
        error?: string;
      }>(res);
      if (!res.ok || !data.blueprint) {
        throw new Error(data.error || 'Impossible de charger ce modèle FiveM.');
      }
      onBlueprintReady(data.blueprint);
      setAiFallback(null);
      setAnalysis(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur chargement modèle FiveM.'
      );
    } finally {
      setBuildingPresetId(null);
    }
  }

  async function handleRemoveResource(ensureName: string) {
    if (!blueprint) return;
    const remaining = blueprint.resources.filter(
      (r) => r.ensureName.toLowerCase() !== ensureName.toLowerCase()
    );
    try {
      const res = await adminFetch('/api/fivem/blueprint/rebuild-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint: { ...blueprint, resources: remaining },
        }),
      });
      const data = await safeReadJsonResponse<{
        blueprint?: FiveMBlueprint;
        error?: string;
      }>(res);
      if (!res.ok || !data.blueprint) {
        throw new Error(data.error || 'Impossible de mettre à jour les ressources.');
      }
      await onUpdateBlueprint(data.blueprint);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur mise à jour ressources.'
      );
    }
  }

  async function handleModifyWithAi(e: React.FormEvent) {
    e.preventDefault();
    if (!blueprint || modifyPrompt.trim().length < 2) return;
    setModifying(true);
    setError(null);
    setModifyReport(null);
    try {
      const res = await adminFetch('/api/fivem/ai/modify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          instruction: modifyPrompt.trim(),
        }),
      });
      const data = await safeReadJsonResponse<
        FiveMModifyResult & { error?: string }
      >(res);
      if (!res.ok || !data.blueprint) {
        throw new Error(data.error || 'Impossible de modifier ce serveur FiveM.');
      }
      await onUpdateBlueprint(data.blueprint);
      setModifyReport(data);
      setModifyPrompt('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur modification IA FiveM.'
      );
    } finally {
      setModifying(false);
    }
  }

  async function handleDownloadResourcesZip() {
    if (!blueprint) return;
    setDownloadingResourcesZip(true);
    setResourcesZipError(null);
    setResourcesZipNotice(null);
    try {
      const res = await downloadFiveMResourcesZip(blueprint);
      setResourcesZipNotice(
        `Archive ${res.filename} téléchargée : ${res.includedCount} ressource(s) GitHub prête(s) à glisser dans /resources${
          res.skippedCount > 0
            ? ` (${res.skippedCount} ressource(s) avec lien README inclus)`
            : ''
        }.`
      );
    } catch (err) {
      setResourcesZipError(
        err instanceof Error
          ? err.message
          : 'Impossible de générer le pack ressources .zip.'
      );
    } finally {
      setDownloadingResourcesZip(false);
    }
  }

  function handleCopyStartupChecklist() {
    if (!blueprint) return;
    const text = [
      `=== Guide de lancement FiveM : ${blueprint.name} ===`,
      `Framework : ${blueprint.framework.toUpperCase()} · Build GTA V : ${blueprint.gameBuild} · OneSync : ${blueprint.onesync}`,
      `Ports : ${blueprint.gamePort} (Jeu TCP/UDP) · ${blueprint.txAdminPort} (txAdmin)`,
      ``,
      `1. Obtenez votre clé Cfx.re sur https://portal.cfx.re et renseignez sv_licenseKey dans /server.cfg.`,
      `2. Importez /database.sql dans votre base MariaDB/MySQL et vérifiez mysql_connection_string dans /server.cfg.`,
      `3. Extrayez le Pack Ressources .zip dans le dossier racine (crée /resources/[catégorie]/...).`,
      `4. Ordre de démarrage généré (/resources.cfg) :`,
      ...blueprint.resources.map(
        (r: FiveMResource, idx) =>
          `  ${idx + 1}. ensure ${r.ensureName} (${r.targetDirectory})`
      ),
    ].join('\n');
    navigator.clipboard.writeText(text);
    setCopiedGuide(true);
    setTimeout(() => setCopiedGuide(false), 1800);
  }

  const sqlResourcesCount = blueprint
    ? blueprint.resources.filter((r) => r.sqlRequired).length
    : 0;

  return (
    <div className="space-y-6">
      {/* Architect Prompt Composer */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-lg font-semibold text-slate-100">
              Architecte FiveM (GTA V) & Frameworks
            </h1>
            <p className="text-sm text-slate-400">
              Décrivez le serveur GTA V souhaité : Nexus choisit Qbox, QBCore,
              ESX Legacy ou Standalone, résout les dépendances Overextended,
              génère <span className="font-mono text-slate-200">server.cfg</span>{' '}
              + <span className="font-mono text-slate-200">database.sql</span> et
              assemble le pack ressources{' '}
              <span className="font-mono text-slate-200">.zip</span>.
            </p>
          </div>
          {blueprint && (
            <button
              type="button"
              onClick={() => {
                setPrompt('');
                setAnalysis(null);
                setAiFallback(null);
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#161F30] hover:bg-[#1e293b] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Nouveau serveur FiveM
            </button>
          )}
        </div>

        <form onSubmit={handleAnalyze} className="space-y-4">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder="Ex : Je veux un serveur GTA V RP français sous Qbox pour 128 joueurs avec ox_inventory, ox_target, métiers LSPD/EMS, concess, chat vocal pma-voice et anticheat..."
            className="w-full rounded-lg bg-[#0B0F17] border border-white/10 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]/60"
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                Framework FiveM (optionnel)
              </label>
              <select
                value={preferredFramework}
                onChange={(e) =>
                  setPreferredFramework(e.target.value as FiveMFramework | '')
                }
                className="w-full rounded-lg bg-[#0B0F17] border border-white/10 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[#1BD96A]/60"
              >
                <option value="">Choix automatique par Nexus</option>
                <option value="qbox">Qbox (QBX Core · Moderne)</option>
                <option value="qbcore">QBCore Framework</option>
                <option value="esx">ESX Legacy</option>
                <option value="standalone">Standalone (Freeroam / Drift / PvP)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                Build GTA V (sv_enforceGameBuild)
              </label>
              <select
                value={preferredGameBuild}
                onChange={(e) => setPreferredGameBuild(e.target.value)}
                className="w-full rounded-lg bg-[#0B0F17] border border-white/10 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[#1BD96A]/60"
              >
                {GAME_BUILD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={analyzing || building}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Analyse FiveM...
                  </>
                ) : (
                  <>
                    <Search className="w-3.5 h-3.5" />
                    Concevoir le serveur FiveM
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] text-slate-500">Modèles rapides :</span>
            {FIVEM_PROMPT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setPrompt(preset.prompt)}
                className="px-2.5 py-1 text-[11px] font-medium text-slate-300 bg-[#161F30] hover:bg-[#1e293b] border border-white/8 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </form>

        {error && (
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* AI fallback presets when Gemini is saturated/unavailable */}
        {aiFallback && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="font-display text-sm font-semibold text-amber-300">
                Bascule sur les modèles FiveM pré-assemblés
              </h3>
              <p className="text-xs text-slate-300">{aiFallback.message}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {aiFallback.presets.map((preset) => (
                <div
                  key={preset.id}
                  className="bg-[#0B0F17] border border-white/10 rounded-lg p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100">
                        {preset.title}
                      </span>
                      <span className="font-mono text-[11px] text-[#1BD96A] uppercase">
                        {preset.framework} · {preset.gameBuild}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {preset.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={buildingPresetId === preset.id}
                    onClick={() => handleUseFallbackPreset(preset)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {buildingPresetId === preset.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Assemblage...
                      </>
                    ) : (
                      <>
                        Utiliser ce modèle
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Clarifying questions */}
        {analysis && analysis.questions.length > 0 && !building && (
          <div className="rounded-xl bg-[#0B0F17] border border-[#1BD96A]/30 p-5 space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#1BD96A]">
                Précisions FiveM détectées ({analysis.suggestedFramework.toUpperCase()} · Build {analysis.suggestedGameBuild})
              </div>
              <p className="text-xs text-slate-400">{analysis.detectedIntent}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {analysis.questions.map((q) => (
                <div key={q.id} className="space-y-2">
                  <div className="text-xs font-medium text-slate-200">
                    {q.question}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {q.options.map((opt) => {
                      const active = answers[q.id] === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [q.id]: opt.value,
                            }))
                          }
                          className={`px-3 py-1.5 text-xs rounded-md border transition-colors ${
                            active
                              ? 'bg-[#1BD96A]/15 border-[#1BD96A] text-[#1BD96A] font-semibold'
                              : 'bg-[#111827] border-white/10 text-slate-300 hover:border-white/20'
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
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() =>
                  runBuildPipeline(
                    prompt,
                    answers,
                    preferredFramework || analysis.suggestedFramework,
                    preferredGameBuild || analysis.suggestedGameBuild
                  )
                }
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Générer ce serveur FiveM
              </button>
            </div>
          </div>
        )}

        {/* Live build progress */}
        {building && (
          <div className="rounded-xl bg-[#0B0F17] border border-white/10 p-5 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Loader2 className="w-4 h-4 animate-spin text-[#1BD96A]" />
              Assemblage du serveur FiveM en cours...
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {PHASE_STEPS.map((st, idx) => {
                const currentIdx = PHASE_STEPS.findIndex(
                  (p) => p.id === currentPhase
                );
                const done = currentPhase === 'done' || idx < currentIdx;
                const active = st.id === currentPhase;
                return (
                  <div
                    key={st.id}
                    className={`px-3 py-2 rounded-lg border text-[11px] ${
                      done
                        ? 'bg-[#1BD96A]/10 border-[#1BD96A]/40 text-[#1BD96A]'
                        : active
                          ? 'bg-[#161F30] border-white/25 text-slate-100'
                          : 'bg-[#111827] border-white/5 text-slate-500'
                    }`}
                  >
                    <div className="font-semibold">{st.label}</div>
                  </div>
                );
              })}
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto font-mono text-[11px] text-slate-400">
              {progressLog.map((entry, idx) => (
                <div key={idx}>
                  <span className="text-[#1BD96A]">[{entry.phase}]</span>{' '}
                  {entry.message}
                  {entry.detail ? ` — ${entry.detail}` : ''}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Generated Blueprint Showcase */}
      {blueprint && (
        <div className="space-y-6">
          {/* Header KPI Strip */}
          <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#1BD96A]">
                  Plan FiveM Prêt · {blueprint.framework.toUpperCase()}
                </div>
                <h2 className="font-display text-xl font-bold text-slate-100">
                  {blueprint.name}
                </h2>
                <p className="text-xs text-slate-400 max-w-2xl">
                  {blueprint.summary}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadResourcesZip}
                  disabled={downloadingResourcesZip}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {downloadingResourcesZip ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Téléchargement GitHub...
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      Télécharger Pack Ressources .zip
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => downloadFiveMBlueprintZip(blueprint)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#161F30] hover:bg-[#1e293b] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Configs ZIP
                </button>
                <button
                  type="button"
                  onClick={onLaunchDeploy}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Déployer sur Pterodactyl
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {resourcesZipNotice && (
              <div className="rounded-lg bg-[#1BD96A]/10 border border-[#1BD96A]/30 px-4 py-2.5 text-xs text-[#1BD96A]">
                {resourcesZipNotice}
              </div>
            )}
            {resourcesZipError && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
                {resourcesZipError}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3">
                <div className="text-[11px] text-slate-500">Framework</div>
                <div className="text-sm font-semibold text-slate-100 uppercase mt-0.5">
                  {blueprint.framework}
                </div>
              </div>
              <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3">
                <div className="text-[11px] text-slate-500">GTA Game Build</div>
                <div className="text-sm font-semibold text-slate-100 tabular-nums mt-0.5">
                  {blueprint.gameBuild}
                </div>
              </div>
              <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3">
                <div className="text-[11px] text-slate-500">FXServer Artifact</div>
                <div className="text-sm font-semibold text-slate-100 tabular-nums mt-0.5">
                  #{blueprint.artifact?.buildNumber ?? 'recommended'}
                </div>
              </div>
              <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3">
                <div className="text-[11px] text-slate-500">Slots & OneSync</div>
                <div className="text-sm font-semibold text-slate-100 tabular-nums mt-0.5">
                  {blueprint.maxPlayers} · {blueprint.onesync}
                </div>
              </div>
              <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3">
                <div className="text-[11px] text-slate-500">RAM recommandée</div>
                <div className="text-sm font-semibold text-slate-100 tabular-nums mt-0.5">
                  {blueprint.recommendedRamMb} Mo
                </div>
              </div>
              <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3">
                <div className="text-[11px] text-slate-500">Ports Jeu / txAdmin</div>
                <div className="text-sm font-semibold text-slate-100 tabular-nums mt-0.5">
                  {blueprint.gamePort} / {blueprint.txAdminPort}
                </div>
              </div>
            </div>
          </section>

          {/* AI Server Modifier Bar */}
          <section className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-2">
                <RefreshCw className="w-3.5 h-3.5 text-[#1BD96A]" />
                Modifier ce serveur FiveM par instruction IA
              </div>
              <span className="text-[11px] text-slate-500">
                Met à jour server.cfg, permissions.cfg, slots, build & SQL
              </span>
            </div>
            <form
              onSubmit={handleModifyWithAi}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={modifyPrompt}
                onChange={(e) => setModifyPrompt(e.target.value)}
                placeholder="Ex : Passe à 200 slots, active le mode streamer, ajoute le groupe modérateur dans permissions.cfg..."
                className="flex-1 rounded-lg bg-[#0B0F17] border border-white/10 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]/60"
              />
              <button
                type="submit"
                disabled={modifying || modifyPrompt.trim().length < 2}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {modifying ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Application...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Appliquer via IA
                  </>
                )}
              </button>
            </form>
            {modifyReport && (
              <div className="rounded-lg bg-[#1BD96A]/10 border border-[#1BD96A]/30 px-4 py-2.5 text-xs text-[#1BD96A] space-y-1">
                <div className="font-semibold">{modifyReport.summary}</div>
                {modifyReport.changes.length > 0 && (
                  <ul className="list-disc pl-4 text-slate-300 text-[11px]">
                    {modifyReport.changes.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          {/* Ordered Resources Table */}
          <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Ressources FiveM & Ordre de démarrage ({blueprint.resources.length})
                </h3>
                <p className="text-xs text-slate-400">
                  Ordre topologique garanti sans conflit dans{' '}
                  <span className="font-mono text-slate-300">
                    /resources.cfg
                  </span>{' '}
                  · {sqlResourcesCount} script(s) utilisant MariaDB/SQL.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigateTab('fivem-catalog')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#161F30] hover:bg-[#1e293b] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  + Ajouter depuis le catalogue
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('fivem-files')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#161F30] hover:bg-[#1e293b] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Éditer server.cfg & SQL
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/8 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">Ordre</th>
                    <th className="py-2.5 pr-3">Ressource & Auteur</th>
                    <th className="py-2.5 pr-3">Catégorie / Dossier</th>
                    <th className="py-2.5 pr-3">Dépendances & SQL</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-xs">
                  {blueprint.resources.map((res, idx) => (
                    <tr
                      key={res.id}
                      className="hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3 pr-3 font-mono text-slate-400 tabular-nums">
                        #{idx + 1}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-[#161F30] border border-white/10 flex items-center justify-center shrink-0">
                            <Package className="w-3.5 h-3.5 text-[#1BD96A]" />
                          </div>
                          <div>
                            <div className="font-semibold text-slate-100">
                              {res.name}{' '}
                              <span className="font-mono text-[11px] text-slate-400">
                                ({res.ensureName})
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400">
                              par {res.author} · {res.description}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-3 font-mono text-[11px] text-slate-300">
                        <div>{res.category}</div>
                        <div className="text-slate-500">
                          {res.targetDirectory}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2">
                          {res.sqlRequired && (
                            <span className="inline-flex items-center gap-1 font-mono text-amber-300 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded">
                              <Database className="w-3 h-3" />
                              SQL
                            </span>
                          )}
                          {res.dependencies.length > 0 ? (
                            <span className="font-mono text-slate-400">
                              req: {res.dependencies.join(', ')}
                            </span>
                          ) : (
                            <span className="text-slate-500">Aucune</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {safeExternalHref(res.repositoryUrl) && (
                            <a
                              href={safeExternalHref(res.repositoryUrl)}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 text-slate-400 hover:text-slate-200 bg-[#161F30] border border-white/8 rounded-md"
                              title="Voir sur GitHub"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          {!res.isCore && (
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveResource(res.ensureName)
                              }
                              className="p-1.5 text-rose-400 hover:text-rose-300 bg-[#161F30] border border-white/8 rounded-md"
                              title="Retirer cette ressource"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Startup Checklist for Admin / Client */}
          <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Checklist de mise en ligne FiveM (Cfx.re & Base MariaDB)
              </h3>
              <button
                type="button"
                onClick={handleCopyStartupChecklist}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#161F30] hover:bg-[#1e293b] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {copiedGuide ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#1BD96A]" />
                    Guide copié
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copier le guide client
                  </>
                )}
              </button>
            </div>
            <ol className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-300">
              <li className="bg-[#0B0F17] border border-white/8 rounded-lg p-3.5 space-y-1">
                <div className="font-semibold text-[#1BD96A]">
                  1. Clé Cfx.re (sv_licenseKey)
                </div>
                <p className="text-[11px] text-slate-400">
                  Créez une clé sur portal.cfx.re puis remplacez{' '}
                  <span className="font-mono text-slate-200">
                    CHANGEZ_MOI_CFX_LICENSE_KEY
                  </span>{' '}
                  dans <span className="font-mono">/server.cfg</span>.
                </p>
              </li>
              <li className="bg-[#0B0F17] border border-white/8 rounded-lg p-3.5 space-y-1">
                <div className="font-semibold text-[#1BD96A]">
                  2. Import MariaDB (/database.sql)
                </div>
                <p className="text-[11px] text-slate-400">
                  Importez <span className="font-mono">/database.sql</span> et
                  mettez vos identifiants SQL dans{' '}
                  <span className="font-mono">mysql_connection_string</span>.
                </p>
              </li>
              <li className="bg-[#0B0F17] border border-white/8 rounded-lg p-3.5 space-y-1">
                <div className="font-semibold text-[#1BD96A]">
                  3. Pack Ressources .zip & txAdmin
                </div>
                <p className="text-[11px] text-slate-400">
                  Extrayez le Pack Ressources .zip à la racine Pterodactyl et
                  démarrez FXServer (txAdmin sur le port{' '}
                  <span className="font-mono tabular-nums">
                    {blueprint.txAdminPort}
                  </span>
                  ).
                </p>
              </li>
            </ol>
          </section>
        </div>
      )}
    </div>
  );
}
