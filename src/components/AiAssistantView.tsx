import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AiAssistantResponse,
  AiAssistantTaskMode,
  BotActionProposal,
  ServerBlueprint,
  WorkspaceTab,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';
import { safeExternalHref } from '../utils/safeUrl';

interface AiAssistantViewProps {
  activeBlueprint: ServerBlueprint | null;
  onBackToHub: () => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
  onOpenConnectModal: () => void;
}

interface BotChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  response?: AiAssistantResponse;
  totalRetryCycles?: number;
}

interface RetryBannerState {
  cycle: number;
  nextRetryInSec: number;
  reason: string;
}

const TASK_MODES: {
  id: AiAssistantTaskMode;
  label: string;
  placeholder: string;
}[] = [
  {
    id: 'custom',
    label: 'Bot Contrôle Global',
    placeholder:
      'Ex: Fais un point complet sur ce qu’il manque dans mon entreprise d’hébergement, les tickets SAV prioritaires et les actions à lancer...',
  },
  {
    id: 'diagnostic',
    label: 'Diagnostic & SAV',
    placeholder:
      'Ex: Analyse un crash serveur, une erreur Pterodactyl, un souci réseau VPS ou prépare une réponse client...',
  },
  {
    id: 'config',
    label: 'Générer une config',
    placeholder:
      'Ex: Crée un nginx.conf reverse proxy SSL, un docker-compose.yml ou un server.properties optimisé...',
  },
  {
    id: 'commands',
    label: 'Commandes & Scripts',
    placeholder:
      'Ex: Donne les commandes Linux SSH, LuckPerms, pare-feu UFW ou PostgreSQL prêtes à exécuter...',
  },
];

const QUICK_PLAYBOOKS: {
  mode: AiAssistantTaskMode;
  label: string;
  prompt: string;
}[] = [
  {
    mode: 'custom',
    label: 'Audit complet & infos manquantes',
    prompt:
      'Analyse l’état complet de mon entreprise Nexus (parc serveurs, VPS, sécurité, API, télémétrie et tickets SAV), liste exactement ce qu’il manque et donne-moi le plan d’action prioritaire.',
  },
  {
    mode: 'diagnostic',
    label: 'Plan d’action Service Client',
    prompt:
      'Analyse les tickets clients ouverts actuellement dans Nexus, identifie les urgences et propose des réponses et vérifications techniques adaptées.',
  },
  {
    mode: 'config',
    label: 'Stack Web Nginx + SSL + Node',
    prompt:
      'Prépare une configuration Nginx reverse proxy HTTPS sécurisée avec en-têtes WebSocket pour un site d’hébergement Node.js sous PM2.',
  },
  {
    mode: 'config',
    label: 'Flags JVM Aikar / G1GC',
    prompt:
      'Génère une ligne de démarrage JVM optimisée pour un serveur Minecraft 8 Go sous Pterodactyl avec explication de chaque flag.',
  },
  {
    mode: 'commands',
    label: 'Durcissement SSH & Pare-feu VPS',
    prompt:
      'Donne la suite de commandes exactes pour sécuriser un nouveau VPS Ubuntu 24.04 (UFW, Fail2Ban, désactivation root password SSH).',
  },
  {
    mode: 'custom',
    label: 'Annonce incident client',
    prompt:
      'Rédige un message court, transparent et rassurant pour prévenir nos clients d’une maintenance planifiée de 15 minutes sur un nœud.',
  },
];

function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export function AiAssistantView({
  activeBlueprint,
  onBackToHub,
  onNavigateTab,
  onOpenConnectModal,
}: AiAssistantViewProps) {
  const [mode, setMode] = useState<AiAssistantTaskMode>('custom');
  const [prompt, setPrompt] = useState('');
  const [includeBlueprint, setIncludeBlueprint] = useState(
    Boolean(activeBlueprint)
  );
  const [includeEnterpriseContext, setIncludeEnterpriseContext] =
    useState(true);
  const [loading, setLoading] = useState(false);
  const [retryState, setRetryState] = useState<RetryBannerState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<BotChatTurn[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeRunIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const wakeUpWaitRef = useRef<(() => void) | null>(null);

  const currentMode =
    TASK_MODES.find((m) => m.id === mode) ?? TASK_MODES[0];

  function cancelPendingRetry(restorePromptText?: string) {
    activeRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (wakeUpWaitRef.current) {
      wakeUpWaitRef.current();
      wakeUpWaitRef.current = null;
    }
    setRetryState(null);
    setLoading(false);
    if (restorePromptText && !prompt.trim()) {
      setPrompt(restorePromptText);
    }
  }

  useEffect(() => {
    return () => {
      activeRunIdRef.current += 1;
      abortControllerRef.current?.abort();
      if (wakeUpWaitRef.current) {
        wakeUpWaitRef.current();
      }
    };
  }, []);

  async function waitWithCountdown(
    runId: number,
    seconds: number,
    cycle: number,
    reason: string
  ): Promise<boolean> {
    let remaining = Math.max(1, seconds);
    setRetryState({ cycle, nextRetryInSec: remaining, reason });

    while (remaining > 0) {
      if (activeRunIdRef.current !== runId) return false;
      setRetryState({ cycle, nextRetryInSec: remaining, reason });
      let skipped = false;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          wakeUpWaitRef.current = null;
          resolve();
        }, 1000);
        wakeUpWaitRef.current = () => {
          skipped = true;
          clearTimeout(timer);
          wakeUpWaitRef.current = null;
          resolve();
        };
      });
      if (activeRunIdRef.current !== runId) return false;
      if (skipped) break;
      remaining -= 1;
    }

    setRetryState((prev) =>
      prev ? { ...prev, nextRetryInSec: 0 } : { cycle, nextRetryInSec: 0, reason }
    );
    return activeRunIdRef.current === runId;
  }

  async function sendInstruction(textToSend: string, modeToUse: AiAssistantTaskMode) {
    const clean = textToSend.trim();
    if (clean.length < 3) {
      setError('Précisez votre demande pour Nexus Bot.');
      return;
    }

    cancelPendingRetry();
    const runId = activeRunIdRef.current + 1;
    activeRunIdRef.current = runId;

    const userTurn: BotChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
    };

    const historyPayload = turns.slice(-6).map((t) => ({
      role: t.role,
      text: t.text,
    }));

    setTurns((prev) => [...prev, userTurn]);
    setPrompt('');
    setLoading(true);
    setRetryState(null);
    setError(null);

    let cycle = 1;

    try {
      while (activeRunIdRef.current === runId) {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        let shouldRetry = false;
        let retryDelaySec = Math.min(10, 2 + Math.min(cycle, 8));
        let retryReason =
          'Capacité IA momentanément saturée — renvoi automatique de votre demande en cours.';

        try {
          const res = await adminFetch('/api/ai/assistant', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              prompt: clean,
              mode: modeToUse,
              activeBlueprint:
                includeBlueprint && activeBlueprint ? activeBlueprint : undefined,
              includeEnterpriseContext,
              history: historyPayload,
              retryAttempt: cycle,
            }),
          });

          const data = (await res.json().catch(() => ({}))) as AiAssistantResponse & {
            error?: string;
          };

          if (activeRunIdRef.current !== runId) return;

          if (!res.ok) {
            if (isRetryableHttpStatus(res.status)) {
              shouldRetry = true;
              retryReason = `Serveur IA occupé (HTTP ${res.status}) — reprise automatique.`;
            } else {
              throw new Error(data.error || 'Erreur lors de la requête IA.');
            }
          } else if (data.aiUnavailable) {
            if (data.retryable === false) {
              throw new Error(
                data.answer || data.fallbackMessage || 'Service IA indisponible.'
              );
            }
            shouldRetry = true;
            if (typeof data.retryAfterMs === 'number' && data.retryAfterMs > 0) {
              const baseSec = Math.round(data.retryAfterMs / 1000);
              retryDelaySec = Math.min(10, Math.max(2, baseSec + Math.min(cycle - 1, 6)));
            }
            retryReason =
              data.fallbackMessage ||
              'Système IA momentanément saturé — renvoi automatique jusqu’à prise en charge.';
          } else {
            const totalBackendAttempts = data.retryAttempts ?? 1;
            const botTurn: BotChatTurn = {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: data.answer,
              response: data,
              totalRetryCycles: cycle > 1 || totalBackendAttempts > 1 ? cycle : 0,
            };
            setTurns((prev) => [...prev, botTurn]);
            setRetryState(null);
            return;
          }
        } catch (err) {
          if (activeRunIdRef.current !== runId) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (err instanceof TypeError) {
            shouldRetry = true;
            retryReason =
              'Connexion momentanément interrompue — renvoi automatique en cours.';
          } else {
            throw err;
          }
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
        }

        if (!shouldRetry) break;

        const keepWaiting = await waitWithCountdown(
          runId,
          retryDelaySec,
          cycle,
          retryReason
        );
        if (!keepWaiting || activeRunIdRef.current !== runId) return;
        cycle += 1;
      }
    } catch (err) {
      if (activeRunIdRef.current === runId) {
        setRetryState(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Impossible de contacter Nexus Bot.'
        );
      }
    } finally {
      if (activeRunIdRef.current === runId) {
        setLoading(false);
        setRetryState(null);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await sendInstruction(prompt, mode);
  }

  async function handleCopyArtifact(key: string, content: string) {
    await navigator.clipboard.writeText(content);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  function handleExecuteBotAction(action: BotActionProposal) {
    if (action.actionType === 'open_connect_modal') {
      onOpenConnectModal();
      return;
    }
    onNavigateTab(action.targetTab);
  }

  return (
    <div className="space-y-6">
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 lg:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/8 pb-5">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[#1BD96A]">
              <Bot className="w-4 h-4" />
              <span>Bot &amp; Copilote de Contrôle Entreprise</span>
            </div>
            <h1 className="font-display text-2xl font-semibold text-slate-50 text-balance">
              Centre d’Opérations IA · Nexus
            </h1>
            <p className="text-sm text-slate-300">
              Pilotez votre hébergeur en langage naturel : Nexus connaît vos
              serveurs, vos VPS, vos tickets SAV et vos infos manquantes, et
              renvoie automatiquement vos demandes en cas de saturation jusqu’à
              prise en charge.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {turns.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  cancelPendingRetry();
                  setTurns([]);
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Nouvelle session</span>
              </button>
            )}
            <button
              type="button"
              onClick={onBackToHub}
              className="px-4 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Retour à l’explorateur
            </button>
          </div>
        </div>

        {/* Task mode selector */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B0F17] border border-white/8 rounded-lg w-fit max-w-full">
          {TASK_MODES.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#1BD96A] text-[#0B0F17]'
                    : 'text-slate-300 hover:text-slate-100 hover:bg-white/5'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {/* Quick Playbooks */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-400">
            Playbooks rapides d’exploitation
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {QUICK_PLAYBOOKS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={loading}
                onClick={() => {
                  setMode(preset.mode);
                  void sendInstruction(preset.prompt, preset.mode);
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#0B0F17] hover:bg-[#161F30] border border-white/10 hover:border-[#1BD96A]/40 rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <textarea
            id="assistant-prompt"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={currentMode.placeholder}
            className="w-full px-4 py-3 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A] resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeEnterpriseContext}
                  onChange={(e) =>
                    setIncludeEnterpriseContext(e.target.checked)
                  }
                  className="rounded border-white/20 bg-[#0B0F17] accent-[#1BD96A]"
                />
                <span>
                  Inclure l’état complet de l’entreprise (Parc, Infos
                  manquantes, SAV)
                </span>
              </label>

              {activeBlueprint && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeBlueprint}
                    onChange={(e) => setIncludeBlueprint(e.target.checked)}
                    className="rounded border-white/20 bg-[#0B0F17] accent-[#1BD96A]"
                  />
                  <span>
                    Serveur actif : {activeBlueprint.name}
                  </span>
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || prompt.trim().length < 3}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {retryState
                  ? `Renvoi auto (#${retryState.cycle})...`
                  : loading
                    ? 'Nexus analyse...'
                    : 'Envoyer à Nexus Bot'}
              </span>
            </button>
          </div>
        </form>
      </section>

      {retryState && (
        <div
          role="status"
          className="bg-[#111827] border border-amber-500/35 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <Loader2 className="w-4 h-4 text-amber-300 animate-spin shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-semibold text-amber-200 tabular-nums">
                File d’attente active · Renvoi automatique #{retryState.cycle}{' '}
                {retryState.nextRetryInSec > 0
                  ? `(nouvel envoi dans ${retryState.nextRetryInSec}s)`
                  : '(envoi au système en cours...)'}
              </div>
              <p className="text-xs text-slate-300">{retryState.reason}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {retryState.nextRetryInSec > 0 && (
              <button
                type="button"
                onClick={() => wakeUpWaitRef.current?.()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Renvoyer maintenant</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const lastUserTurn = [...turns]
                  .reverse()
                  .find((t) => t.role === 'user');
                cancelPendingRetry(lastUserTurn?.text);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>Annuler</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl text-sm text-red-300"
        >
          {error}
        </div>
      )}

      {/* Multi-turn Conversation Feed */}
      <div className="space-y-4">
        {turns.map((turn) => {
          if (turn.role === 'user') {
            return (
              <div
                key={turn.id}
                className="bg-[#161F30] border border-white/10 rounded-xl p-4 text-sm text-slate-100"
              >
                <div className="text-[11px] font-mono text-slate-400 mb-1">
                  Administrateur
                </div>
                <div className="whitespace-pre-wrap">{turn.text}</div>
              </div>
            );
          }

          const res = turn.response;
          return (
            <section
              key={turn.id}
              className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#1BD96A]">
                <div className="inline-flex items-center gap-2">
                  <Sparkles className="w-4 h-4" />
                  <span>Nexus Bot</span>
                </div>
                {turn.totalRetryCycles && turn.totalRetryCycles > 0 ? (
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    Pris en charge après reprise automatique (cycle #{turn.totalRetryCycles})
                  </span>
                ) : null}
              </div>

              <div className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                {turn.text}
              </div>

              {res?.missingInfoDetected &&
                res.missingInfoDetected.length > 0 && (
                  <div className="bg-amber-500/10 border border-amber-500/25 rounded-lg p-3.5 space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Informations manquantes détectées :</span>
                    </div>
                    <ul className="text-xs text-amber-200/90 space-y-1 pl-4">
                      {res.missingInfoDetected.map((item) => (
                        <li key={item}>· {item}</li>
                      ))}
                    </ul>
                  </div>
                )}

              {res?.suggestedActions && res.suggestedActions.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-white/8">
                  <div className="text-xs font-medium text-slate-400">
                    Actions directes suggérées par Nexus
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {res.suggestedActions.map((act, idx) => (
                      <button
                        key={`${act.label}-${idx}`}
                        type="button"
                        onClick={() => handleExecuteBotAction(act)}
                        className="text-left bg-[#0B0F17] hover:bg-[#161F30] border border-white/10 hover:border-[#1BD96A]/45 rounded-lg p-3.5 flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#1BD96A] truncate">
                            {act.label}
                          </div>
                          <div className="text-[11px] text-slate-400 line-clamp-2 mt-0.5">
                            {act.description}
                          </div>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {res && res.artifacts.length > 0 && (
                <div className="space-y-4 pt-3 border-t border-white/8">
                  <div className="text-xs font-medium text-slate-400">
                    Configurations, scripts &amp; commandes générés (
                    {res.artifacts.length})
                  </div>
                  {res.artifacts.map((art, idx) => {
                    const key = `${turn.id}-${idx}`;
                    return (
                      <div
                        key={key}
                        className="bg-[#0B0F17] border border-white/10 rounded-lg overflow-hidden"
                      >
                        <div className="px-4 py-2.5 border-b border-white/8 flex items-center justify-between gap-3">
                          <div className="text-xs font-medium text-slate-200 truncate">
                            {art.title} ·{' '}
                            <span className="font-mono text-slate-400">
                              {art.language}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopyArtifact(key, art.content)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 rounded transition-colors whitespace-nowrap shrink-0"
                          >
                            {copiedKey === key ? (
                              <Check className="w-3.5 h-3.5 text-[#1BD96A]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {copiedKey === key ? 'Copié' : 'Copier'}
                            </span>
                          </button>
                        </div>
                        <pre className="p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                          {art.content}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              )}

              {res && res.sources.length > 0 && (
                <div className="pt-3 border-t border-white/8 space-y-2">
                  <div className="text-xs font-medium text-slate-400">
                    Sources consultées sur Internet
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {res.sources.map((src) => {
                      const safeHref = safeExternalHref(src.uri);
                      if (!safeHref) return null;
                      return (
                        <a
                          key={src.uri}
                          href={safeHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-[#1BD96A] hover:underline"
                        >
                          <span>{src.title}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
