import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Wrench,
} from 'lucide-react';
import type {
  DeployProgressEvent,
  DeployStepLog,
  IntegrityReport,
  PterodactylConnectionState,
  ServerBlueprint,
  ServerHealReport,
  VirtualFileInfo,
} from '../types/craftpilot';
import { formatBytes } from '../utils/exportZip';
import { adminFetch } from '../utils/adminAuth';
import { safeExternalHref } from '../utils/safeUrl';

interface PterodactylConsoleViewProps {
  blueprint: ServerBlueprint | null;
  pterodactyl: PterodactylConnectionState;
  remoteFiles: VirtualFileInfo[];
  onBlueprintUpdate: (bp: ServerBlueprint) => Promise<void>;
  onStateChange: (next: PterodactylConnectionState) => void;
  onFilesChange: (files: VirtualFileInfo[]) => void;
  onOpenConnectModal: () => void;
  onNavigateArchitect: () => void;
}

export function PterodactylConsoleView({
  blueprint,
  pterodactyl,
  remoteFiles,
  onBlueprintUpdate,
  onStateChange,
  onFilesChange,
  onOpenConnectModal,
  onNavigateArchitect,
}: PterodactylConsoleViewProps) {
  const [deploying, setDeploying] = useState(false);
  const [autoStart, setAutoStart] = useState(true);
  const [steps, setSteps] = useState<DeployStepLog[]>([]);
  const [consoleLines, setConsoleLines] = useState<string[]>([
    '[Nexus] Console prête. Sélectionnez un plan serveur puis lancez le déploiement Pterodactyl.',
  ]);
  const [powerBusy, setPowerBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshingFiles, setRefreshingFiles] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [integrityReport, setIntegrityReport] =
    useState<IntegrityReport | null>(null);
  const [healing, setHealing] = useState(false);
  const [errorLogInput, setErrorLogInput] = useState('');
  const [autoRestartOnHeal, setAutoRestartOnHeal] = useState(true);
  const [healReport, setHealReport] = useState<ServerHealReport | null>(null);
  const [bootVerifying, setBootVerifying] = useState(false);
  const [connectingLinked, setConnectingLinked] = useState(false);
  const [readingConsole, setReadingConsole] = useState(false);

  async function handleReadLiveConsole() {
    setReadingConsole(true);
    setError(null);
    try {
      const connId =
        pterodactyl.mode === 'live'
          ? pterodactyl.connectionId ?? ''
          : 'sandbox';
      const res = await adminFetch(
        `/api/pterodactyl/console/read?connectionId=${encodeURIComponent(connId)}`
      );
      const data = (await res.json()) as {
        lines?: string[];
        source?: string;
        powerState?: PterodactylConnectionState['powerState'];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Lecture console impossible.');
      }
      const lines = data.lines ?? [];
      setConsoleLines((prev) => [
        ...prev.slice(-160),
        `[Lecture autonome Nexus (${data.source ?? 'console'}) — ${lines.length} lignes lues]`,
        ...lines,
      ]);
      if (data.powerState) {
        onStateChange({ ...pterodactyl, powerState: data.powerState });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur lecture console en direct.'
      );
    } finally {
      setReadingConsole(false);
    }
  }

  async function handleConnectProjectLinkedPanel() {
    if (!blueprint) return;
    setConnectingLinked(true);
    setError(null);
    try {
      const res = await adminFetch(
        `/api/blueprints/${encodeURIComponent(blueprint.id)}/connect-panel`,
        { method: 'POST' }
      );
      const data = (await res.json()) as {
        blueprint?: ServerBlueprint;
        connection?: PterodactylConnectionState;
        files?: VirtualFileInfo[];
        error?: string;
      };
      if (!res.ok || !data.connection) {
        throw new Error(
          data.error || 'Connexion au panel lié du projet impossible.'
        );
      }
      if (data.blueprint) {
        await onBlueprintUpdate(data.blueprint);
      }
      onStateChange(data.connection);
      onFilesChange(data.files ?? []);
      setConsoleLines((prev) => [
        ...prev,
        `[Nexus Projet] Connecté au panel Pterodactyl enregistré : ${data.connection!.serverName} (${data.connection!.serverId}).`,
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur de connexion au panel enregistré.'
      );
    } finally {
      setConnectingLinked(false);
    }
  }

  async function consumePterodactylSse(res: Response) {
    if (!res.ok || !res.body) {
      const txt = await res.text().catch(() => '');
      throw new Error(txt || 'Échec de communication avec Pterodactyl.');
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

      for (const raw of events) {
        const line = raw.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        const ev = JSON.parse(line.slice(6)) as DeployProgressEvent;

        if (ev.type === 'step' && ev.step) {
          setSteps((prev) => {
            const idx = prev.findIndex((s) => s.id === ev.step!.id);
            if (idx >= 0) {
              const copy = [...prev];
              copy[idx] = ev.step!;
              return copy;
            }
            return [...prev, ev.step!];
          });
        } else if (ev.type === 'console' && ev.consoleLine) {
          setConsoleLines((prev) => [...prev.slice(-250), ev.consoleLine!]);
        } else if (ev.type === 'state' && ev.connectionState) {
          onStateChange(ev.connectionState);
        } else if (ev.type === 'blueprint' && ev.blueprint) {
          await onBlueprintUpdate(ev.blueprint);
        } else if (ev.type === 'complete' && ev.virtualFiles) {
          onFilesChange(ev.virtualFiles);
        } else if (ev.type === 'error') {
          throw new Error(ev.error || 'Erreur pendant l’opération Pterodactyl.');
        }
      }
    }
  }

  async function handleDeploy() {
    if (!blueprint) return;
    setDeploying(true);
    setError(null);
    setSteps([]);
    setConsoleLines((prev) => [
      ...prev,
      `[Nexus] Début du déploiement de "${blueprint.name}" (${blueprint.loader} ${blueprint.mcVersion})...`,
    ]);

    try {
      const res = await adminFetch('/api/pterodactyl/deploy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          connectionId:
            pterodactyl.mode === 'live' ? pterodactyl.connectionId : 'sandbox',
          autoStart,
        }),
      });
      await consumePterodactylSse(res);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erreur lors du déploiement.';
      setError(msg);
      setConsoleLines((prev) => [...prev, `[ERREUR] ${msg}`]);
    } finally {
      setDeploying(false);
    }
  }

  async function handleBootVerifyLoop() {
    if (!blueprint) return;
    setBootVerifying(true);
    setError(null);
    setSteps([]);
    setConsoleLines((prev) => [
      ...prev,
      `[Nexus] Lancement de la vérification console en direct avec auto-réparation en boucle pour "${blueprint.name}"...`,
    ]);

    try {
      const res = await adminFetch('/api/pterodactyl/boot-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          connectionId:
            pterodactyl.mode === 'live' ? pterodactyl.connectionId : 'sandbox',
        }),
      });
      await consumePterodactylSse(res);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erreur lors de la vérification du démarrage.';
      setError(msg);
      setConsoleLines((prev) => [...prev, `[ERREUR] ${msg}`]);
    } finally {
      setBootVerifying(false);
    }
  }

  async function handlePower(
    signal: 'start' | 'stop' | 'restart' | 'reinstall'
  ) {
    setPowerBusy(true);
    setError(null);
    try {
      const res = await adminFetch('/api/pterodactyl/power', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connectionId:
            pterodactyl.mode === 'live' ? pterodactyl.connectionId : 'sandbox',
          signal,
        }),
      });
      const data = (await res.json()) as {
        connection?: PterodactylConnectionState;
        error?: string;
      };
      if (!res.ok || !data.connection) {
        throw new Error(data.error || 'Commande refusée.');
      }
      onStateChange(data.connection);
      setConsoleLines((prev) => [
        ...prev,
        `[Pterodactyl Power] Signal "${signal}" exécuté -> état : ${data.connection!.powerState}`,
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur commande serveur.');
    } finally {
      setPowerBusy(false);
    }
  }

  async function handleRefreshFiles() {
    setRefreshingFiles(true);
    try {
      const connId =
        pterodactyl.mode === 'live'
          ? pterodactyl.connectionId ?? ''
          : 'sandbox';
      const res = await adminFetch(
        `/api/pterodactyl/files?connectionId=${encodeURIComponent(connId)}`
      );
      const data = (await res.json()) as { files?: VirtualFileInfo[] };
      if (res.ok && data.files) {
        onFilesChange(data.files);
      }
    } finally {
      setRefreshingFiles(false);
    }
  }

  async function handleVerifyOrRepair(repairMissing: boolean) {
    if (!blueprint) return;
    setVerifying(true);
    setError(null);
    try {
      const connId =
        pterodactyl.mode === 'live'
          ? pterodactyl.connectionId ?? ''
          : 'sandbox';
      const res = await adminFetch('/api/pterodactyl/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          connectionId: connId,
          repairMissing,
        }),
      });
      const data = (await res.json()) as {
        report?: IntegrityReport;
        files?: VirtualFileInfo[];
        connection?: PterodactylConnectionState;
        error?: string;
      };
      if (!res.ok || !data.report) {
        throw new Error(data.error || "Impossible de vérifier le serveur.");
      }
      setIntegrityReport(data.report);
      if (data.files) {
        onFilesChange(data.files);
      }
      if (data.connection) {
        onStateChange(data.connection);
      }
      setConsoleLines((prev) => [
        ...prev,
        `[Intégrité] ${data.report!.okCount} OK · ${data.report!.repairedCount} réparé(s) · ${data.report!.missingCount} manquant(s)`,
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur lors de la vérification.'
      );
    } finally {
      setVerifying(false);
    }
  }

  async function handleAutoHeal(overrideLogs?: string) {
    if (!blueprint) return;
    setHealing(true);
    setError(null);
    setHealReport(null);
    const logsToAnalyze = overrideLogs ?? errorLogInput.trim();
    setConsoleLines((prev) => [
      ...prev,
      logsToAnalyze
        ? '[Auto-Réparation IA] Analyse de l’erreur + recherche Internet & mémoire Nexus...'
        : '[Auto-Réparation IA] Lecture autonome de la console + recherche Internet & mémoire Nexus...',
    ]);
    try {
      const connId =
        pterodactyl.mode === 'live'
          ? pterodactyl.connectionId ?? ''
          : 'sandbox';
      const res = await adminFetch('/api/pterodactyl/auto-heal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          connectionId: connId,
          errorLogs: logsToAnalyze,
          autoRestart: autoRestartOnHeal,
        }),
      });
      const data = (await res.json()) as ServerHealReport & { error?: string };
      if (!res.ok || !data.diagnosis) {
        throw new Error(
          data.error || "Impossible d'exécuter la réparation automatique."
        );
      }
      setHealReport(data);
      setIntegrityReport(data.integrityReport);
      onFilesChange(data.files);
      if (data.connection) {
        onStateChange(data.connection);
      }
      await onBlueprintUpdate(data.blueprint);
      setConsoleLines((prev) => [
        ...prev,
        `[Auto-Réparation IA] Diagnostic : ${data.diagnosis}`,
        ...data.actionsTaken.map((a) => `[Auto-Fix] ${a}`),
      ]);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erreur pendant la réparation automatique.';
      setError(msg);
      setConsoleLines((prev) => [...prev, `[ERREUR Auto-Fix] ${msg}`]);
    } finally {
      setHealing(false);
    }
  }

  const stateColor =
    pterodactyl.powerState === 'running'
      ? 'text-[#1BD96A]'
      : pterodactyl.powerState === 'starting' ||
          pterodactyl.powerState === 'installing'
        ? 'text-amber-400'
        : 'text-slate-400';

  return (
    <div className="space-y-6">
      {/* Target Server Status & Power Strip */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/8 pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Server className="w-4 h-4 text-[#1BD96A]" />
              <h1 className="font-display text-xl font-semibold text-slate-50">
                {pterodactyl.serverName}
              </h1>
            </div>
            <div className="text-xs font-mono text-slate-400 tabular-nums">
              {pterodactyl.mode === 'live'
                ? `Panel réel : ${pterodactyl.panelUrl} · ID ${pterodactyl.serverId}`
                : 'Panel de test personnel (sauvegarde admin locale)'}{' '}
              · Adresse : {pterodactyl.allocation}
              {pterodactyl.dockerImage
                ? ` · Conteneur : ${pterodactyl.dockerImage}`
                : ''}
              {pterodactyl.eggJarFilename
                ? ` · JAR Egg : ${pterodactyl.eggJarFilename}`
                : ''}{' '}
              · État :{' '}
              <span className={`font-semibold ${stateColor}`}>
                {pterodactyl.powerState}
              </span>
            </div>
            {blueprint?.pterodactylBinding?.targetType === 'linked_panel' && (
              <div className="text-xs font-mono text-slate-300 mt-1">
                Liaison sauvegardée sur « {blueprint.name} » :{' '}
                <span className="text-[#1BD96A]">
                  {blueprint.pterodactylBinding.panelUrl} (
                  {blueprint.pterodactylBinding.serverId})
                </span>
              </div>
            )}
            {pterodactyl.mode === 'live' &&
              blueprint &&
              pterodactyl.dockerImage?.includes('java_25') &&
              blueprint.javaVersion <= 21 && (
                <div className="text-xs text-amber-300 mt-1.5">
                  Alerte runtime : votre panel utilise actuellement{' '}
                  <span className="font-mono">{pterodactyl.dockerImage}</span>{' '}
                  alors que Minecraft {blueprint.mcVersion} ({blueprint.loader})
                  cible Java {blueprint.javaVersion}. Nexus tentera de
                  basculer l’image Docker automatiquement lors du déploiement ou
                  de la réparation.
                </div>
              )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {blueprint?.pterodactylBinding?.targetType === 'linked_panel' &&
              (pterodactyl.mode !== 'live' ||
                pterodactyl.serverId !==
                  blueprint.pterodactylBinding.serverId) && (
                <button
                  type="button"
                  disabled={connectingLinked || deploying}
                  onClick={() => void handleConnectProjectLinkedPanel()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {connectingLinked ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    Connecter panel lié ({blueprint.pterodactylBinding.serverId})
                  </span>
                </button>
              )}
            <button
              type="button"
              onClick={onOpenConnectModal}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {pterodactyl.mode === 'live'
                ? 'Changer de panel'
                : 'Connecter un vrai panel'}
            </button>

            <button
              type="button"
              disabled={powerBusy || deploying}
              onClick={() => handlePower('start')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Démarrer</span>
            </button>
            <button
              type="button"
              disabled={powerBusy || deploying}
              onClick={() => handlePower('restart')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Redémarrer</span>
            </button>
            <button
              type="button"
              disabled={powerBusy || deploying}
              onClick={() => handlePower('stop')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-300 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-50 border border-red-500/25 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Arrêter</span>
            </button>
          </div>
        </div>

        {/* Deployment Launcher */}
        {blueprint ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-medium text-slate-100">
                Prêt à installer : {blueprint.name}
              </div>
              <div className="text-xs font-mono text-slate-400 tabular-nums">
                {blueprint.loader} {blueprint.mcVersion} ·{' '}
                {blueprint.packages.length} paquets Modrinth ·{' '}
                {blueprint.files.length} fichiers de config
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoStart}
                  onChange={(e) => setAutoStart(e.target.checked)}
                  className="accent-[#1BD96A]"
                />
                <span>Démarrer et vérifier la console</span>
              </label>

              <button
                type="button"
                disabled={deploying || bootVerifying || healing}
                onClick={handleBootVerifyLoop}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-100 bg-white/6 hover:bg-white/12 disabled:opacity-50 border border-white/12 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {bootVerifying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1BD96A]" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-[#1BD96A]" />
                )}
                <span>
                  {bootVerifying
                    ? 'Vérification console & auto-fix...'
                    : 'Vérifier démarrage & Réparer en boucle'}
                </span>
              </button>

              <button
                type="button"
                disabled={deploying || bootVerifying}
                onClick={handleDeploy}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {deploying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Terminal className="w-4 h-4" />
                )}
                <span>
                  {deploying
                    ? 'Installation sur Pterodactyl...'
                    : 'Installer tout sur Pterodactyl'}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-slate-400">
              Aucun plan serveur actif. Concevez d’abord votre serveur avec
              l’Architecte IA avant de lancer l’installation.
            </p>
            <button
              type="button"
              onClick={onNavigateArchitect}
              className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Créer un serveur avec l’IA
            </button>
          </div>
        )}
      </section>

      {/* Integrity Check & Auto-Repair Missing Files */}
      {blueprint && (
        <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Vérification des fichiers requis & Réparation automatique
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Contrôle la présence de <span className="font-mono">server.jar</span>,
                la compatibilité Java du conteneur, les fichiers/mods Modrinth,
                et analyse l’intérieur des fichiers et dossiers inconnus pour
                renommer automatiquement les fautes de frappe (ex:{' '}
                <span className="font-mono">sever.properties</span>,{' '}
                <span className="font-mono">/modss</span>).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={verifying || deploying || healing}
                onClick={() => handleVerifyOrRepair(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {verifying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>Vérifier l’intégrité</span>
              </button>
              <button
                type="button"
                disabled={verifying || deploying || healing}
                onClick={() => handleVerifyOrRepair(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Réparer manquants &amp; Corriger fautes</span>
              </button>
            </div>
          </div>

          {integrityReport && (
            <div className="space-y-3 pt-2 border-t border-white/8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                  <span className="text-slate-300">
                    Total vérifié : {integrityReport.totalChecked}
                  </span>
                  <span className="text-[#1BD96A]">
                    Présents : {integrityReport.okCount}
                  </span>
                  {integrityReport.repairedCount > 0 && (
                    <span className="text-[#1BD96A]">
                      Réparés / Renommés : {integrityReport.repairedCount}
                    </span>
                  )}
                  {integrityReport.missingCount > 0 && (
                    <span className="text-amber-400">
                      Manquants : {integrityReport.missingCount}
                    </span>
                  )}
                </div>

                {(integrityReport.missingCount > 0 ||
                  integrityReport.items.some((i) => i.status === 'warning')) && (
                  <button
                    type="button"
                    disabled={healing}
                    onClick={() => handleAutoHeal()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-amber-400 hover:bg-amber-300 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {healing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>Résoudre et corriger ces anomalies avec l’IA</span>
                  </button>
                )}
              </div>

              <div className="max-h-[220px] overflow-y-auto bg-[#0B0F17] border border-white/8 rounded-lg divide-y divide-white/6">
                {integrityReport.items.map((item, idx) => (
                  <div
                    key={`${item.path}-${item.status}-${idx}`}
                    className="px-4 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-slate-200">
                        {item.path}
                      </span>
                      <span className="text-slate-500 ml-2">
                        {item.detail}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[11px] shrink-0 ${
                        item.status === 'ok' || item.status === 'repaired'
                          ? 'text-[#1BD96A]'
                          : 'text-amber-400'
                      }`}
                    >
                      {item.status === 'ok'
                        ? 'OK'
                        : item.status === 'repaired'
                          ? item.category === 'typo'
                            ? 'RENOMMÉ'
                            : 'INSTALLÉ'
                          : item.status === 'missing'
                            ? 'MANQUANT'
                            : 'ALERTE'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* AI Error Auto-Diagnosis & Self-Healing Panel */}
      {blueprint && (
        <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Détection d’erreurs &amp; Auto-Réparation IA (Console + Internet + Mémoire)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Laissez vide pour que Nexus lise lui-même la console Pterodactyl en direct, ou collez une trace précise. Nexus cherche la solution avec l’IA et sur Internet, applique les correctifs et mémorise ce qui fonctionne.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <textarea
              rows={3}
              value={errorLogInput}
              onChange={(e) => setErrorLogInput(e.target.value)}
              placeholder="Laissez vide pour que Nexus lise automatiquement la console du serveur, ou collez une erreur spécifique..."
              className="w-full px-4 py-2.5 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A] resize-y"
            />

            <div className="flex flex-wrap items-center justify-between gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRestartOnHeal}
                  onChange={(e) => setAutoRestartOnHeal(e.target.checked)}
                  className="accent-[#1BD96A]"
                />
                <span>Redémarrer le serveur automatiquement après correction</span>
              </label>

              <button
                type="button"
                disabled={healing || deploying}
                onClick={() => handleAutoHeal()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {healing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>
                  {healing
                    ? 'Diagnostic & Correction en cours...'
                    : 'Analyser l’erreur & Tout corriger'}
                </span>
              </button>
            </div>
          </div>

          {healReport && (
            <div className="p-4 bg-[#0B0F17] border border-[#1BD96A]/30 rounded-lg space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#1BD96A]">
                  Diagnostic IA : {healReport.diagnosis}
                </div>
                <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
                  {healReport.learnedFromMemory && (
                    <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-sky-300">
                      Mémoire apprise réutilisée
                    </span>
                  )}
                  <span>
                    {healReport.resolved ? 'Serveur réparé' : 'Corrections partielles'}
                    {healReport.restarted ? ' · Redémarrage lancé' : ''}
                  </span>
                </div>
              </div>
              {healReport.copiedError && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-400">
                    Erreur copiée depuis la console / les logs :
                  </div>
                  <pre className="p-2.5 bg-[#111827] border border-white/8 rounded text-[11px] font-mono text-red-300 overflow-x-auto max-h-28 whitespace-pre-wrap">
                    {healReport.copiedError}
                  </pre>
                </div>
              )}
              {healReport.actionsTaken.length > 0 && (
                <ul className="space-y-1 text-xs text-slate-300">
                  {healReport.actionsTaken.map((action, idx) => (
                    <li key={idx}>· {action}</li>
                  ))}
                </ul>
              )}
              {healReport.internetSources && healReport.internetSources.length > 0 && (
                <div className="pt-2 border-t border-white/8 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-400">
                  <span className="font-medium text-slate-300">
                    Sources Internet consultées :
                  </span>
                  {healReport.internetSources
                    .map((s) => ({ ...s, safeHref: safeExternalHref(s.uri) }))
                    .filter((s): s is typeof s & { safeHref: string } =>
                      Boolean(s.safeHref)
                    )
                    .map((src, idx) => (
                      <a
                        key={idx}
                        href={src.safeHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[#1BD96A] hover:underline truncate max-w-[260px]"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">{src.title}</span>
                      </a>
                    ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-red-300"
        >
          <span>{error}</span>
          {blueprint && (
            <button
              type="button"
              disabled={healing}
              onClick={() => handleAutoHeal(error)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Corriger automatiquement</span>
            </button>
          )}
        </div>
      )}

      {/* Steps + Terminal Console + File Explorer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Deployment Steps & Terminal */}
        <div className="xl:col-span-7 space-y-6">
          {steps.length > 0 && (
            <div className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-3">
              <div className="text-xs font-medium text-slate-300">
                Étapes d’installation automatisée
              </div>
              <div className="space-y-2">
                {steps.map((step) => (
                  <div
                    key={step.id}
                    className="p-3 bg-[#0B0F17] border border-white/8 rounded-lg flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {step.status === 'running' ? (
                        <Loader2 className="w-4 h-4 text-[#1BD96A] animate-spin mt-0.5 shrink-0" />
                      ) : step.status === 'completed' ? (
                        <CheckCircle2 className="w-4 h-4 text-[#1BD96A] mt-0.5 shrink-0" />
                      ) : step.status === 'warning' || step.status === 'error' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                      ) : null}
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-100">
                          {step.step}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {step.detail}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                      {step.timestamp}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-white/8 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">
                Journal d’exécution Pterodactyl
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={readingConsole || deploying}
                  onClick={() => void handleReadLiveConsole()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 rounded transition-colors"
                >
                  {readingConsole ? (
                    <Loader2 className="w-3 h-3 animate-spin text-[#1BD96A]" />
                  ) : (
                    <Terminal className="w-3 h-3 text-[#1BD96A]" />
                  )}
                  <span>Lire la console en direct</span>
                </button>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {consoleLines.length} lignes
                </span>
              </div>
            </div>
            <div className="p-4 bg-[#0B0F17] font-mono text-xs text-slate-300 h-[340px] overflow-y-auto space-y-1">
              {consoleLines.map((line, i) => (
                <div
                  key={i}
                  className={
                    line.includes('[ERREUR')
                      ? 'text-red-400'
                      : line.includes('Done (') || line.includes('prêt')
                        ? 'text-[#1BD96A]'
                        : line.includes('[Avertissement')
                          ? 'text-amber-300'
                          : 'text-slate-300'
                  }
                >
                  {line}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Remote / Sandbox File Browser */}
        <div className="xl:col-span-5 bg-[#111827] border border-white/8 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3 border-b border-white/8 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
              <FolderOpen className="w-4 h-4 text-slate-400" />
              <span>Fichiers sur le conteneur ({remoteFiles.length})</span>
            </div>
            <button
              type="button"
              onClick={handleRefreshFiles}
              disabled={refreshingFiles}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-100 transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshingFiles ? 'animate-spin' : ''}`}
              />
              <span>Actualiser</span>
            </button>
          </div>

          <div className="flex-1 max-h-[480px] overflow-y-auto divide-y divide-white/6">
            {remoteFiles.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Répertoire vide ou en attente de déploiement.
              </div>
            ) : (
              remoteFiles.map((file) => (
                <div
                  key={file.path}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-white/3"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-slate-200 truncate">
                      {file.path}
                    </div>
                    {file.source && (
                      <div className="text-[11px] text-slate-500">
                        {file.source}
                      </div>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
                    {file.isFile ? formatBytes(file.sizeBytes) : 'Dossier'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
