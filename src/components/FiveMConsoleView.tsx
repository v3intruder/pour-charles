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
  FiveMBlueprint,
  FiveMHealReport,
  IntegrityReport,
  PterodactylConnectionState,
  VirtualFileInfo,
} from '../types/craftpilot';
import { formatBytes } from '../utils/exportZip';
import { adminFetch } from '../utils/adminAuth';
import { safeExternalHref } from '../utils/safeUrl';

interface FiveMConsoleViewProps {
  blueprint: FiveMBlueprint | null;
  pterodactyl: PterodactylConnectionState;
  remoteFiles: VirtualFileInfo[];
  onBlueprintUpdate: (bp: FiveMBlueprint) => Promise<void>;
  onStateChange: (next: PterodactylConnectionState) => void;
  onFilesChange: (files: VirtualFileInfo[]) => void;
  onOpenConnectModal: () => void;
  onNavigateArchitect: () => void;
}

export function FiveMConsoleView({
  blueprint,
  pterodactyl,
  remoteFiles,
  onBlueprintUpdate,
  onStateChange,
  onFilesChange,
  onOpenConnectModal,
  onNavigateArchitect,
}: FiveMConsoleViewProps) {
  const [deploying, setDeploying] = useState(false);
  const [autoStart, setAutoStart] = useState(true);
  const [steps, setSteps] = useState<DeployStepLog[]>([]);
  const [consoleLines, setConsoleLines] = useState<string[]>([
    '[Nexus FiveM] Console prête. Sélectionnez un serveur FiveM puis déployez sur Pterodactyl ou votre panel de test.',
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
  const [healReport, setHealReport] = useState<FiveMHealReport | null>(null);
  const [connectingLinked, setConnectingLinked] = useState(false);
  const [bootVerifying, setBootVerifying] = useState(false);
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
        throw new Error(data.error || 'Lecture console FXServer impossible.');
      }
      const lines = data.lines ?? [];
      setConsoleLines((prev) => [
        ...prev.slice(-160),
        `[Lecture autonome FXServer (${data.source ?? 'console'}) — ${lines.length} lignes]`,
        ...lines,
      ]);
      if (data.powerState) {
        onStateChange({ ...pterodactyl, powerState: data.powerState });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur lecture console FXServer.'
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
        `/api/fivem/blueprints/${encodeURIComponent(blueprint.id)}/connect-panel`,
        { method: 'POST' }
      );
      const data = (await res.json()) as {
        blueprint?: FiveMBlueprint;
        connection?: PterodactylConnectionState;
        files?: VirtualFileInfo[];
        error?: string;
      };
      if (!res.ok || !data.connection) {
        throw new Error(
          data.error || 'Connexion au panel lié du projet FiveM impossible.'
        );
      }
      if (data.blueprint) {
        await onBlueprintUpdate(data.blueprint);
      }
      onStateChange(data.connection);
      onFilesChange(data.files ?? []);
      setConsoleLines((prev) => [
        ...prev,
        `[Nexus FiveM] Connecté au panel enregistré : ${data.connection!.serverName} (${data.connection!.serverId}).`,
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

  async function handleDeploy() {
    if (!blueprint) return;
    setDeploying(true);
    setError(null);
    setSteps([]);
    setConsoleLines((prev) => [
      ...prev,
      `[Nexus FiveM] Début du déploiement de "${blueprint.name}" (${blueprint.framework.toUpperCase()} Build ${blueprint.gameBuild})...`,
    ]);

    try {
      const res = await adminFetch('/api/fivem/pterodactyl/deploy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          connectionId:
            pterodactyl.mode === 'live' ? pterodactyl.connectionId : 'sandbox',
          autoStart,
        }),
      });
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
          } else if (ev.type === 'blueprint' && ev.fivemBlueprint) {
            await onBlueprintUpdate(ev.fivemBlueprint);
          } else if (ev.type === 'complete' && ev.virtualFiles) {
            onFilesChange(ev.virtualFiles);
          } else if (ev.type === 'error') {
            throw new Error(ev.error || 'Erreur déploiement FiveM.');
          }
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur déploiement FiveM.'
      );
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
      `[Nexus FiveM] Lancement de la boucle autonome d'auto-réparation FXServer (IA + Recherche Web + Mémoire)...`,
    ]);

    try {
      const res = await adminFetch('/api/fivem/pterodactyl/boot-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          connectionId:
            pterodactyl.mode === 'live' ? pterodactyl.connectionId : 'sandbox',
        }),
      });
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
          } else if (ev.type === 'blueprint' && ev.fivemBlueprint) {
            await onBlueprintUpdate(ev.fivemBlueprint);
          } else if (ev.type === 'complete' && ev.virtualFiles) {
            onFilesChange(ev.virtualFiles);
          } else if (ev.type === 'error') {
            throw new Error(ev.error || 'Erreur vérification FXServer.');
          }
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur vérification FXServer.'
      );
    } finally {
      setBootVerifying(false);
    }
  }

  async function handlePower(signal: 'start' | 'restart' | 'stop') {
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
        state?: PterodactylConnectionState;
        error?: string;
      };
      const nextState = data.connection ?? data.state;
      if (!res.ok || !nextState) {
        throw new Error(data.error || 'Échec commande alimentation.');
      }
      onStateChange(nextState);
      setConsoleLines((prev) => [
        ...prev,
        `[Alimentation] Signal ${signal.toUpperCase()} appliqué -> ${nextState.powerState}`,
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur alimentation.');
    } finally {
      setPowerBusy(false);
    }
  }

  async function handleRefreshFiles() {
    setRefreshingFiles(true);
    setError(null);
    try {
      const res = await adminFetch(
        `/api/pterodactyl/files?connectionId=${encodeURIComponent(
          pterodactyl.mode === 'live' ? pterodactyl.connectionId ?? '' : 'sandbox'
        )}`
      );
      const data = (await res.json()) as {
        files?: VirtualFileInfo[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Impossible de lister les fichiers.');
      }
      onFilesChange(data.files ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur lecture fichiers.'
      );
    } finally {
      setRefreshingFiles(false);
    }
  }

  async function handleVerifyIntegrity(repairMissing: boolean) {
    if (!blueprint) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await adminFetch('/api/fivem/pterodactyl/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          connectionId:
            pterodactyl.mode === 'live' ? pterodactyl.connectionId : 'sandbox',
          repairMissing,
        }),
      });
      const data = (await res.json()) as {
        blueprint?: FiveMBlueprint;
        report?: IntegrityReport;
        files?: VirtualFileInfo[];
        connection?: PterodactylConnectionState;
        error?: string;
      };
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'Échec vérification intégrité FiveM.');
      }
      if (data.blueprint) await onBlueprintUpdate(data.blueprint);
      setIntegrityReport(data.report);
      if (data.files) onFilesChange(data.files);
      if (data.connection) onStateChange(data.connection);
      setConsoleLines((prev) => [
        ...prev,
        `[Intégrité FiveM] ${data.report!.okCount}/${data.report!.totalChecked} contrôles OK (${data.report!.missingCount} manquant(s)).`,
      ]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur vérification FiveM.'
      );
    } finally {
      setVerifying(false);
    }
  }

  async function handleAutoHeal(e: React.FormEvent) {
    e.preventDefault();
    if (!blueprint) return;
    setHealing(true);
    setError(null);
    setHealReport(null);
    try {
      const res = await adminFetch('/api/fivem/pterodactyl/auto-heal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          errorLogs: errorLogInput,
          connectionId:
            pterodactyl.mode === 'live' ? pterodactyl.connectionId : 'sandbox',
          autoRestart: autoRestartOnHeal,
        }),
      });
      const data = (await res.json()) as FiveMHealReport & { error?: string };
      if (!res.ok || !data.blueprint) {
        throw new Error(data.error || 'Échec auto-réparation FiveM.');
      }
      await onBlueprintUpdate(data.blueprint);
      setHealReport(data);
      setIntegrityReport(data.integrityReport);
      onFilesChange(data.files ?? []);
      if (data.connection) onStateChange(data.connection);
      setConsoleLines((prev) => [
        ...prev,
        `[Auto-Heal FiveM] ${data.diagnosis}`,
        ...data.actionsTaken.map((a) => `[Correctif] ${a}`),
      ]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur auto-réparation FiveM.'
      );
    } finally {
      setHealing(false);
    }
  }

  if (!blueprint) {
    return (
      <div className="bg-[#111827] border border-white/8 rounded-xl p-10 text-center space-y-4">
        <h2 className="font-display text-lg font-semibold text-slate-100">
          Aucun serveur FiveM sélectionné
        </h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Créez d’abord un serveur FiveM dans l’Architecte pour le déployer sur
          Pterodactyl ou votre panel de test personnel.
        </p>
        <button
          type="button"
          onClick={onNavigateArchitect}
          className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Ouvrir l’Architecte FiveM
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Target Panel + Power + Deploy Header */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#1BD96A]">
              Console FXServer & Déploiement Pterodactyl
            </div>
            <h1 className="font-display text-lg font-semibold text-slate-100">
              {blueprint.name} ({blueprint.framework.toUpperCase()} · Build{' '}
              {blueprint.gameBuild})
            </h1>
            <p className="text-xs text-slate-400">
              Cible active :{' '}
              <span className="font-semibold text-slate-200">
                {pterodactyl.serverName || 'Panel de test personnel'}
              </span>{' '}
              ({pterodactyl.mode === 'live' ? 'API Pterodactyl Réelle' : 'Sandbox Test Personnel'})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {blueprint.pterodactylBinding?.targetType === 'linked_panel' && (
              <button
                type="button"
                disabled={connectingLinked}
                onClick={handleConnectProjectLinkedPanel}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {connectingLinked ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
                Connecter panel lié
              </button>
            )}
            <button
              type="button"
              onClick={onOpenConnectModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#161F30] hover:bg-[#1e293b] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Server className="w-3.5 h-3.5" />
              Changer de panel
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/8">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={deploying || bootVerifying}
              onClick={handleDeploy}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {deploying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              Installer tout sur Pterodactyl
            </button>

            <button
              type="button"
              disabled={deploying || bootVerifying || healing}
              onClick={handleBootVerifyLoop}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-100 bg-white/6 hover:bg-white/12 disabled:opacity-50 border border-white/12 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {bootVerifying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1BD96A]" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-[#1BD96A]" />
              )}
              {bootVerifying
                ? 'Auto-résolution en boucle...'
                : 'Démarrer & Auto-réparer en boucle'}
            </button>

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer px-2">
              <input
                type="checkbox"
                checked={autoStart}
                onChange={(e) => setAutoStart(e.target.checked)}
                className="rounded border-white/20 bg-[#0B0F17]"
              />
              Démarrer FXServer après installation
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={powerBusy}
              onClick={() => handlePower('start')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 rounded-lg whitespace-nowrap shrink-0"
            >
              <Play className="w-3 h-3" /> Start
            </button>
            <button
              type="button"
              disabled={powerBusy}
              onClick={() => handlePower('restart')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 rounded-lg whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" /> Restart
            </button>
            <button
              type="button"
              disabled={powerBusy}
              onClick={() => handlePower('stop')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 rounded-lg whitespace-nowrap shrink-0"
            >
              <Square className="w-3 h-3" /> Stop
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}
      </section>

      {/* Integrity Check + Crash Auto-Healer */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Integrity Check */}
        <section className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1BD96A]" />
                Vérification Intégrité FiveM
              </h2>
              <p className="text-xs text-slate-400">
                Contrôle server.cfg, sv_licenseKey, resources.cfg, oxmysql et
                chaîne complète des dépendances.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={verifying}
              onClick={() => handleVerifyIntegrity(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#161F30] hover:bg-[#1e293b] border border-white/10 rounded-lg whitespace-nowrap shrink-0"
            >
              {verifying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              Vérifier l’intégrité
            </button>
            <button
              type="button"
              disabled={verifying}
              onClick={() => handleVerifyIntegrity(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg whitespace-nowrap shrink-0"
            >
              <Wrench className="w-3.5 h-3.5" />
              Réparer & Corriger fautes
            </button>
          </div>

          {integrityReport && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-200">
                Résultat : {integrityReport.okCount}/{integrityReport.totalChecked}{' '}
                OK · {integrityReport.missingCount} manquant(s)
              </div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {integrityReport.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-[#0B0F17] border border-white/8 rounded-lg px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-200">
                        {item.label}
                      </span>
                      <span
                        className={`font-mono text-[11px] uppercase ${
                          item.status === 'ok' || item.status === 'repaired'
                            ? 'text-[#1BD96A]'
                            : item.status === 'warning'
                              ? 'text-amber-300'
                              : 'text-rose-300'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {item.detail}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Crash Auto-Healer */}
        <section className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#1BD96A]" />
              Diagnostic & Auto-Réparation Crashs FiveM
            </h2>
            <p className="text-xs text-slate-400">
              Laissez vide pour que Nexus lise lui-même la console FXServer en direct, ou collez une erreur (<span className="font-mono">No such export ox_lib</span>,{' '}
              <span className="font-mono">oxmysql ECONNREFUSED</span>,{' '}
              <span className="font-mono">sv_licenseKey</span>). Nexus cherche la solution avec l’IA et sur Internet, puis mémorise le correctif.
            </p>
          </div>

          <form onSubmit={handleAutoHeal} className="space-y-3">
            <textarea
              value={errorLogInput}
              onChange={(e) => setErrorLogInput(e.target.value)}
              rows={3}
              placeholder="Laissez vide pour que Nexus lise automatiquement la console FXServer, ou collez vos logs d'erreur..."
              className="w-full rounded-lg bg-[#0B0F17] border border-white/10 px-3 py-2 font-mono text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]/60"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRestartOnHeal}
                  onChange={(e) => setAutoRestartOnHeal(e.target.checked)}
                  className="rounded border-white/20 bg-[#0B0F17]"
                />
                Redémarrer après correctifs
              </label>
              <button
                type="submit"
                disabled={healing}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                {healing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wrench className="w-3.5 h-3.5" />
                )}
                Analyser l’erreur &amp; Tout corriger
              </button>
            </div>
          </form>

          {healReport && (
            <div className="rounded-lg bg-[#0B0F17] border border-[#1BD96A]/30 p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-[#1BD96A]">
                  {healReport.resolved ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-300" />
                  )}
                  {healReport.diagnosis}
                </div>
                {healReport.learnedFromMemory && (
                  <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-[11px] font-mono text-sky-300">
                    Mémoire apprise réutilisée
                  </span>
                )}
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-300">
                {healReport.actionsTaken.map((act, i) => (
                  <li key={i}>{act}</li>
                ))}
              </ul>
              {healReport.internetSources && healReport.internetSources.length > 0 && (
                <div className="pt-2 border-t border-white/8 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                  <span className="font-medium text-slate-300">
                    Sources Internet :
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
                        className="inline-flex items-center gap-1 text-[#1BD96A] hover:underline truncate max-w-[230px]"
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
      </div>

      {/* Console + Container Files */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-[#111827] border border-white/8 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#1BD96A]" />
              Journal de déploiement &amp; Console FXServer
            </div>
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
                <span>Lire la console FXServer</span>
              </button>
              <span className="font-mono text-[11px] text-slate-500">
                État : {pterodactyl.powerState}
              </span>
            </div>
          </div>

          {steps.length > 0 && (
            <div className="space-y-1.5">
              {steps.map((st) => (
                <div
                  key={st.id}
                  className="flex items-center justify-between gap-3 bg-[#0B0F17] border border-white/8 rounded-lg px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-medium text-slate-200">{st.step}</div>
                    <div className="text-[11px] text-slate-400">
                      {st.detail}
                    </div>
                  </div>
                  <span
                    className={`font-mono text-[11px] uppercase shrink-0 ${
                      st.status === 'completed'
                        ? 'text-[#1BD96A]'
                        : st.status === 'error'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                    }`}
                  >
                    {st.status}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="bg-[#0B0F17] border border-white/10 rounded-lg p-3.5 h-64 overflow-y-auto font-mono text-[11px] text-slate-300 space-y-1">
            {consoleLines.map((line, i) => (
              <div key={i} className="break-all">
                {line}
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 bg-[#111827] border border-white/8 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-[#1BD96A]" />
              Fichiers sur le conteneur ({remoteFiles.length})
            </div>
            <button
              type="button"
              disabled={refreshingFiles}
              onClick={handleRefreshFiles}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-slate-300 bg-[#161F30] hover:bg-[#1e293b] border border-white/10 rounded-md"
            >
              <RefreshCw
                className={`w-3 h-3 ${refreshingFiles ? 'animate-spin' : ''}`}
              />
              Actualiser
            </button>
          </div>
          <div className="bg-[#0B0F17] border border-white/10 rounded-lg divide-y divide-white/5 max-h-80 overflow-y-auto">
            {remoteFiles.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">
                Aucun fichier listé pour le moment. Cliquez sur « Installer tout
                sur Pterodactyl » pour pousser votre serveur FiveM.
              </div>
            ) : (
              remoteFiles.map((file) => (
                <div
                  key={file.path}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-mono text-slate-200 truncate">
                    {file.path}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                    {file.isFile ? formatBytes(file.sizeBytes) : 'Dossier'}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
