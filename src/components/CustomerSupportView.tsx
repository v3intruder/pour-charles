import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  LifeBuoy,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  SupportTicket,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';

interface CustomerSupportViewProps {
  onBackToHub: () => void;
  onOpenApiGateway: () => void;
}

const STATUS_LABELS: Record<TicketStatus, string> = {
  nouveau: 'Nouveau',
  en_cours: 'En cours',
  attente_client: 'Attente client',
  resolu: 'Résolu',
};

const PRIORITY_LABELS: Record<TicketPriority, string> = {
  urgente: 'Urgente',
  haute: 'Haute',
  normale: 'Normale',
  basse: 'Basse',
};

const CATEGORY_LABELS: Record<TicketCategory, string> = {
  incident_technique: 'Incident technique',
  minecraft_crash: 'Crash / Modpack Minecraft',
  installation_vps: 'Installation VPS / Pterodactyl',
  facturation: 'Facturation & Compte',
  question_generale: 'Question générale',
};

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function CustomerSupportView({
  onBackToHub,
  onOpenApiGateway,
}: CustomerSupportViewProps) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'open' | 'all' | 'resolu'>('open');
  const [searchQuery, setSearchQuery] = useState('');

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showApiSnippet, setShowApiSnippet] = useState(false);
  const [copiedApi, setCopiedApi] = useState(false);

  // Create Ticket Form
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [serviceRef, setServiceRef] = useState('');
  const [category, setCategory] = useState<TicketCategory>('incident_technique');
  const [priority, setPriority] = useState<TicketPriority>('normale');
  const [subject, setSubject] = useState('');
  const [initialMessage, setInitialMessage] = useState('');
  const [creating, setCreating] = useState(false);

  // Reply & AI Triage
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [triagingId, setTriagingId] = useState<string | null>(null);
  const [triageRetryCycle, setTriageRetryCycle] = useState(0);
  const triageRunRef = useRef(0);
  const triageAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      triageRunRef.current += 1;
      triageAbortRef.current?.abort();
    };
  }, []);

  async function loadTickets() {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch('/api/support/tickets');
      const data = (await res.json()) as {
        tickets?: SupportTicket[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Impossible de charger les tickets SAV.');
        return;
      }
      const list = data.tickets ?? [];
      setTickets(list);
      if (list.length > 0 && (!selectedId || !list.some((t) => t.id === selectedId))) {
        setSelectedId(list[0].id);
      }
    } catch {
      setError('Erreur réseau lors du chargement des tickets.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTickets();
  }, []);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter === 'open' && t.status === 'resolu') return false;
      if (statusFilter === 'resolu' && t.status !== 'resolu') return false;
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.clientName.toLowerCase().includes(q) ||
        t.clientEmail.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        (t.serviceRef?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [tickets, statusFilter, searchQuery]);

  const selectedTicket =
    tickets.find((t) => t.id === selectedId) ?? filteredTickets[0] ?? null;

  const counts = useMemo(() => {
    const open = tickets.filter((t) => t.status !== 'resolu').length;
    const unanswered = tickets.filter((t) => t.status === 'nouveau').length;
    const resolved = tickets.filter((t) => t.status === 'resolu').length;
    return { total: tickets.length, open, unanswered, resolved };
  }, [tickets]);

  async function handleCreateTicket(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await adminFetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName,
          clientEmail,
          serviceRef,
          category,
          priority,
          subject,
          message: initialMessage,
        }),
      });
      const data = (await res.json()) as {
        ticket?: SupportTicket;
        error?: string;
      };
      if (!res.ok || !data.ticket) {
        setError(data.error || 'Création du ticket impossible.');
        return;
      }
      setTickets((prev) => [data.ticket!, ...prev]);
      setSelectedId(data.ticket.id);
      setShowCreateForm(false);
      setClientName('');
      setClientEmail('');
      setServiceRef('');
      setSubject('');
      setInitialMessage('');
    } catch {
      setError('Erreur réseau lors de la création.');
    } finally {
      setCreating(false);
    }
  }

  function cancelTriageAi() {
    triageRunRef.current += 1;
    triageAbortRef.current?.abort();
    triageAbortRef.current = null;
    setTriagingId(null);
    setTriageRetryCycle(0);
  }

  async function handleTriageAi(ticketId: string) {
    cancelTriageAi();
    const runId = triageRunRef.current + 1;
    triageRunRef.current = runId;

    setTriagingId(ticketId);
    setTriageRetryCycle(0);
    setError(null);

    let cycle = 1;
    try {
      while (triageRunRef.current === runId) {
        const controller = new AbortController();
        triageAbortRef.current = controller;

        let shouldRetry = false;
        try {
          const res = await adminFetch(
            `/api/support/tickets/${encodeURIComponent(ticketId)}/ai-triage`,
            { method: 'POST', signal: controller.signal }
          );
          const data = (await res.json().catch(() => ({}))) as {
            ticket?: SupportTicket;
            error?: string;
          };

          if (triageRunRef.current !== runId) return;

          if (!res.ok) {
            if ([429, 500, 502, 503, 504].includes(res.status)) {
              shouldRetry = true;
            } else {
              setError(data.error || 'Impossible de lancer l’analyse IA.');
              return;
            }
          } else if (data.ticket?.aiTriage?.aiUnavailable && data.ticket.aiTriage.retryable) {
            shouldRetry = true;
          } else if (data.ticket) {
            setTickets((prev) =>
              prev.map((t) => (t.id === data.ticket!.id ? data.ticket! : t))
            );
            if (data.ticket.aiTriage?.draftReply && !replyText.trim()) {
              setReplyText(data.ticket.aiTriage.draftReply);
            }
            return;
          } else {
            setError(data.error || 'Impossible de lancer l’analyse IA.');
            return;
          }
        } catch (err) {
          if (triageRunRef.current !== runId) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (err instanceof TypeError) {
            shouldRetry = true;
          } else {
            setError('Erreur réseau lors du triage Nexus IA.');
            return;
          }
        } finally {
          if (triageAbortRef.current === controller) {
            triageAbortRef.current = null;
          }
        }

        if (!shouldRetry) break;
        setTriageRetryCycle(cycle);
        const delayMs = Math.min(8000, 3000 + (cycle - 1) * 1000);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        cycle += 1;
      }
    } finally {
      if (triageRunRef.current === runId) {
        setTriagingId(null);
        setTriageRetryCycle(0);
      }
    }
  }

  async function handleSendReply(
    e: FormEvent,
    overrideStatus?: TicketStatus
  ) {
    e.preventDefault();
    if (!selectedTicket || replyText.trim().length < 2) return;
    setSendingReply(true);
    setError(null);
    try {
      const res = await adminFetch(
        `/api/support/tickets/${encodeURIComponent(selectedTicket.id)}/reply`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: replyText.trim(),
            nextStatus: overrideStatus ?? 'attente_client',
          }),
        }
      );
      const data = (await res.json()) as {
        ticket?: SupportTicket;
        error?: string;
      };
      if (!res.ok || !data.ticket) {
        setError(data.error || 'Envoi impossible.');
        return;
      }
      setTickets((prev) =>
        prev.map((t) => (t.id === data.ticket!.id ? data.ticket! : t))
      );
      setReplyText('');
    } catch {
      setError('Erreur réseau lors de l’envoi de la réponse.');
    } finally {
      setSendingReply(false);
    }
  }

  async function handleChangeStatus(ticketId: string, nextStatus: TicketStatus) {
    const res = await adminFetch(
      `/api/support/tickets/${encodeURIComponent(ticketId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      }
    );
    if (res.ok) {
      const data = (await res.json()) as { ticket?: SupportTicket };
      if (data.ticket) {
        setTickets((prev) =>
          prev.map((t) => (t.id === data.ticket!.id ? data.ticket! : t))
        );
      }
    }
  }

  async function handleDeleteTicket(ticketId: string) {
    const res = await adminFetch(
      `/api/support/tickets/${encodeURIComponent(ticketId)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      setTickets((prev) => {
        const next = prev.filter((t) => t.id !== ticketId);
        if (selectedId === ticketId) {
          setSelectedId(next[0]?.id ?? null);
        }
        return next;
      });
    }
  }

  async function handleCopyApiSnippet() {
    const endpoint = `${window.location.origin}/api/nexus/v1/tickets`;
    const snippet = `curl -X POST "${endpoint}" \\\n  -H "Authorization: Bearer VOTRE_CLE_API_NEXUS" \\\n  -H "Content-Type: application/json" \\\n  -d '{"clientName":"Lucas Martin","clientEmail":"lucas@exemple.fr","serviceRef":"mc-survie-01","category":"minecraft_crash","subject":"Le serveur ne démarre plus","message":"Erreur Java 17 au lancement après ajout de Create.","autoTriage":true}'`;
    await navigator.clipboard.writeText(snippet);
    setCopiedApi(true);
    setTimeout(() => setCopiedApi(false), 1800);
  }

  function renderPriorityDot(p: TicketPriority) {
    const color =
      p === 'urgente'
        ? 'bg-red-400 text-red-300'
        : p === 'haute'
          ? 'bg-amber-400 text-amber-300'
          : p === 'normale'
            ? 'bg-sky-400 text-sky-300'
            : 'bg-slate-400 text-slate-400';
    const [dotBg, textColor] = color.split(' ');
    return (
      <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${textColor}`}>
        <span className={`w-1.5 h-1.5 rounded-full ${dotBg}`} />
        <span>{PRIORITY_LABELS[p]}</span>
      </span>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-white/8">
        <div>
          <h1 className="font-display text-xl lg:text-2xl font-semibold tracking-tight text-slate-50">
            Service Client &amp; Tickets IA
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Centralisez les demandes de vos clients (site web ou saisies
            internes), détectez les infos manquantes et rédigez vos réponses
            techniques avec Nexus IA.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowApiSnippet((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Code2 className="w-3.5 h-3.5 text-[#1BD96A]" />
            <span>API Site Web SAV</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nouveau ticket</span>
          </button>
          <button
            type="button"
            onClick={onBackToHub}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Centre de contrôle</span>
          </button>
        </div>
      </header>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#111827] border border-white/8 rounded-xl p-4">
          <div className="text-xs text-slate-400">Tickets ouverts</div>
          <div className="font-display text-2xl font-semibold text-slate-50 tabular-nums mt-1">
            {counts.open}
          </div>
        </div>
        <div className="bg-[#111827] border border-white/8 rounded-xl p-4">
          <div className="text-xs text-slate-400">En attente 1ère réponse</div>
          <div className="font-display text-2xl font-semibold text-amber-300 tabular-nums mt-1">
            {counts.unanswered}
          </div>
        </div>
        <div className="bg-[#111827] border border-white/8 rounded-xl p-4">
          <div className="text-xs text-slate-400">Tickets résolus</div>
          <div className="font-display text-2xl font-semibold text-[#1BD96A] tabular-nums mt-1">
            {counts.resolved}
          </div>
        </div>
        <div className="bg-[#111827] border border-white/8 rounded-xl p-4">
          <div className="text-xs text-slate-400">Total archivé</div>
          <div className="font-display text-2xl font-semibold text-slate-100 tabular-nums mt-1">
            {counts.total}
          </div>
        </div>
      </section>

      {error && (
        <div className="bg-red-500/10 border border-red-500/25 rounded-xl p-3.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {showApiSnippet && (
        <section className="bg-[#111827] border border-white/10 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-100">
                Recevoir automatiquement les tickets depuis votre site client
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Utilisez <code className="font-mono text-[#1BD96A]">POST /api/nexus/v1/tickets</code> (scope{' '}
                <code className="font-mono text-slate-300">support:assist</code>). Avec{' '}
                <code className="font-mono text-slate-300">autoTriage: true</code>, Nexus analyse le ticket dès son arrivée.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenApiGateway}
                className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md whitespace-nowrap shrink-0"
              >
                Gérer les clés API
              </button>
              <button
                type="button"
                onClick={() => void handleCopyApiSnippet()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md whitespace-nowrap shrink-0"
              >
                {copiedApi ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedApi ? 'Copié' : 'Copier cURL'}</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {showCreateForm && (
        <form
          onSubmit={handleCreateTicket}
          className="bg-[#111827] border border-white/10 rounded-xl p-5 space-y-4"
        >
          <div className="text-sm font-semibold text-slate-100">
            Enregistrer un ticket client
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Nom du client *"
              className="px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            />
            <input
              type="email"
              required
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
              placeholder="Email client *"
              className="px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            />
            <input
              type="text"
              value={serviceRef}
              onChange={(e) => setServiceRef(e.target.value)}
              placeholder="Serveur / VPS concerné (ex: mc-survie)"
              className="px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as TicketCategory)}
              className="px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            >
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TicketPriority)}
              className="px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            >
              {Object.entries(PRIORITY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  Priorité : {label}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Objet du ticket *"
              className="px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            />
          </div>
          <textarea
            required
            rows={3}
            value={initialMessage}
            onChange={(e) => setInitialMessage(e.target.value)}
            placeholder="Message ou erreur envoyée par le client..."
            className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-3 py-1.5 text-xs text-slate-300 hover:text-slate-100"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg whitespace-nowrap shrink-0"
            >
              {creating ? 'Création...' : 'Créer le ticket'}
            </button>
          </div>
        </form>
      )}

      {/* Split Workspace: Queue + Thread */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Ticket List */}
        <section className="lg:col-span-4 bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-white/8 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex bg-[#0B0F17] border border-white/10 rounded-lg p-0.5 text-xs">
                {(
                  [
                    ['open', 'Ouverts'],
                    ['all', 'Tous'],
                    ['resolu', 'Résolus'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setStatusFilter(id)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === id
                        ? 'bg-[#1BD96A] text-[#0B0F17]'
                        : 'text-slate-300 hover:text-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void loadTickets()}
                className="p-1.5 text-slate-400 hover:text-slate-100"
                title="Actualiser"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Chercher #NX, client, objet..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
              />
            </div>
          </div>

          <div className="divide-y divide-white/6 max-h-[560px] overflow-y-auto">
            {filteredTickets.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <LifeBuoy className="w-7 h-7 text-slate-500 mx-auto" />
                <div className="text-xs font-medium text-slate-300">
                  Aucun ticket dans cette vue
                </div>
                <p className="text-[11px] text-slate-500">
                  Créez un ticket manuellement ou branchez le formulaire de
                  support de votre site web.
                </p>
              </div>
            ) : (
              filteredTickets.map((t) => {
                const active = selectedTicket?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    className={`w-full text-left p-3.5 transition-colors space-y-1.5 ${
                      active
                        ? 'bg-[#161F30]'
                        : 'hover:bg-white/3'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono text-[#1BD96A]">
                        {t.ticketNumber}
                      </span>
                      {renderPriorityDot(t.priority)}
                    </div>
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {t.subject}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="truncate">{t.clientName}</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {STATUS_LABELS[t.status]}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Ticket Detail + AI Triage */}
        <section className="lg:col-span-8 bg-[#111827] border border-white/8 rounded-xl p-5 space-y-5">
          {!selectedTicket ? (
            <div className="py-12 text-center space-y-3">
              <LifeBuoy className="w-8 h-8 text-slate-500 mx-auto" />
              <div className="text-sm font-medium text-slate-200">
                Sélectionnez ou créez un ticket client
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Nexus peut diagnostiquer automatiquement la panne signalée,
                détecter les informations manquantes côté client et préparer une
                réponse professionnelle.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-white/8">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono text-[#1BD96A]">
                      {selectedTicket.ticketNumber}
                    </span>
                    <span>·</span>
                    <span>{CATEGORY_LABELS[selectedTicket.category]}</span>
                    <span>·</span>
                    <span className="font-mono">{selectedTicket.domainSource}</span>
                  </div>
                  <h2 className="font-display text-lg font-semibold text-slate-100">
                    {selectedTicket.subject}
                  </h2>
                  <div className="text-xs text-slate-400">
                    Client : <span className="text-slate-200">{selectedTicket.clientName}</span> ({selectedTicket.clientEmail})
                    {selectedTicket.serviceRef && (
                      <span className="ml-2 font-mono text-slate-300">
                        · Service : {selectedTicket.serviceRef}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleTriageAi(selectedTicket.id)}
                    disabled={triagingId === selectedTicket.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {triagingId === selectedTicket.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {triagingId === selectedTicket.id && triageRetryCycle > 0
                        ? `Renvoi auto (#${triageRetryCycle})...`
                        : 'Analyser & Rédiger IA'}
                    </span>
                  </button>

                  {triagingId === selectedTicket.id && triageRetryCycle > 0 && (
                    <button
                      type="button"
                      onClick={cancelTriageAi}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      title="Annuler le renvoi automatique"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Annuler</span>
                    </button>
                  )}

                  <select
                    value={selectedTicket.status}
                    onChange={(e) =>
                      void handleChangeStatus(
                        selectedTicket.id,
                        e.target.value as TicketStatus
                      )
                    }
                    className="px-2.5 py-1.5 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-200"
                  >
                    {Object.entries(STATUS_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => void handleDeleteTicket(selectedTicket.id)}
                    title="Supprimer le ticket"
                    className="p-1.5 text-slate-400 hover:text-red-400 bg-white/5 hover:bg-red-500/10 border border-white/10 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Nexus AI Triage Card */}
              {selectedTicket.aiTriage && (
                <div className="bg-[#0B0F17] border border-[#1BD96A]/35 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#1BD96A]">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Diagnostic &amp; Préparation Nexus IA</span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {formatDateTime(selectedTicket.aiTriage.analyzedAt)}
                    </span>
                  </div>

                  <div className="text-xs text-slate-200 leading-relaxed">
                    <span className="text-slate-400">Cause détectée : </span>
                    {selectedTicket.aiTriage.detectedCause}
                  </div>

                  <div className="text-xs text-slate-300">
                    <span className="text-slate-400">Action recommandée : </span>
                    {selectedTicket.aiTriage.recommendedInternalAction}
                  </div>

                  {selectedTicket.aiTriage.missingClientInfo.length > 0 && (
                    <div className="bg-amber-500/10 border border-amber-500/25 rounded-lg p-3 space-y-1">
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300">
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>Informations manquantes côté client :</span>
                      </div>
                      <ul className="text-xs text-amber-200/90 space-y-0.5 pl-4">
                        {selectedTicket.aiTriage.missingClientInfo.map((info) => (
                          <li key={info}>· {info}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selectedTicket.aiTriage.draftReply && (
                    <div className="pt-2 border-t border-white/8 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-400">
                          Brouillon de réponse client généré :
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setReplyText(selectedTicket.aiTriage!.draftReply)
                          }
                          className="text-xs font-medium text-[#1BD96A] hover:underline"
                        >
                          Utiliser ce brouillon
                        </button>
                      </div>
                      <p className="text-xs text-slate-300 whitespace-pre-wrap bg-[#111827] border border-white/8 rounded-lg p-3">
                        {selectedTicket.aiTriage.draftReply}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Messages Thread */}
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                {selectedTicket.messages.map((msg) => {
                  const isClient = msg.senderType === 'client';
                  return (
                    <div
                      key={msg.id}
                      className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                        isClient
                          ? 'bg-[#0B0F17] border-white/10'
                          : 'bg-[#161F30] border-[#1BD96A]/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`font-semibold ${
                            isClient ? 'text-slate-200' : 'text-[#1BD96A]'
                          }`}
                        >
                          {msg.senderName} ({isClient ? 'Client' : 'Support Nexus'})
                        </span>
                        <span className="font-mono text-slate-500 tabular-nums">
                          {formatDateTime(msg.createdAt)}
                        </span>
                      </div>
                      <div className="text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {msg.content}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Reply Box */}
              <form
                onSubmit={(e) => void handleSendReply(e)}
                className="space-y-3 pt-3 border-t border-white/8"
              >
                <textarea
                  rows={4}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Rédigez votre réponse au client (ou cliquez sur Analyser & Rédiger IA ci-dessus)..."
                  className="w-full px-3.5 py-2.5 text-xs bg-[#0B0F17] border border-white/10 focus:border-[#1BD96A] rounded-lg text-slate-100 focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={sendingReply || replyText.trim().length < 2}
                    onClick={(e) => void handleSendReply(e, 'resolu')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#1BD96A]" />
                    <span>Envoyer et clôturer</span>
                  </button>
                  <button
                    type="submit"
                    disabled={sendingReply || replyText.trim().length < 2}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sendingReply ? 'Envoi...' : 'Envoyer la réponse'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
