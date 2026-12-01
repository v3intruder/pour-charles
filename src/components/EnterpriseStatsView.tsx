import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowLeft,
  Check,
  Copy,
  Database,
  Download,
  Globe,
  HardDrive,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
} from 'lucide-react';
import type {
  EnterpriseFleetRow,
  EnterpriseStatsBreakdownItem,
  EnterpriseStatsOverview,
  WorkspaceTab,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';

interface EnterpriseStatsViewProps {
  onBackToHub: () => void;
  onOpenApiGateway: () => void;
  onOpenBlueprint: (blueprintId: string, tab: WorkspaceTab) => void;
}

type FleetFilter = 'all' | 'minecraft' | 'fivem' | 'infra' | 'sandbox';

function formatGbFromMb(mb?: number): string {
  if (!mb || mb <= 0) return '—';
  const gb = mb / 1024;
  return gb >= 10 ? `${Math.round(gb)} Go` : `${gb.toFixed(1)} Go`;
}

function formatCurrency(amount: number | undefined, currency: string): string {
  if (amount === undefined) return '—';
  try {
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: currency || 'EUR',
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function formatShortDateTime(iso?: string): string {
  if (!iso) return '—';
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

const SAMPLE_TELEMETRY_JSON = JSON.stringify(
  {
    sourceDomain: 'https://votre-site-hebergement.fr',
    business: {
      sourceName: 'Boutique & Facturation Entreprise',
      currency: 'EUR',
      activeClients: 142,
      activeSubscriptions: 168,
      monthlyRevenue: 3890.5,
      pendingOrders: 2,
      openTickets: 4,
      churnRatePct: 1.8,
    },
    nodes: [
      {
        id: 'node-rbx-01',
        name: 'MC-Survie-Client-42',
        kind: 'game_server',
        region: 'FR-Roubaix',
        host: 'play.client42.fr:25565',
        status: 'online',
        cpuPct: 34.5,
        ramUsedMb: 4608,
        ramTotalMb: 8192,
        diskUsedGb: 18,
        diskTotalGb: 50,
        bandwidthMbps: 120,
        uptimePct: 99.98,
        activePlayers: 28,
        maxPlayers: 100,
        tps: 19.9,
        clientName: 'Studio Alpha',
        planName: 'Minecraft Pro 8 Go',
        monthlyPrice: 19.99,
      },
    ],
  },
  null,
  2
);

function BreakdownList({
  title,
  items,
  emptyLabel,
}: {
  title: string;
  items: EnterpriseStatsBreakdownItem[];
  emptyLabel: string;
}) {
  const max = items.reduce((acc, item) => Math.max(acc, item.count), 0) || 1;
  return (
    <section className="bg-[#111827] border border-white/8 rounded-xl p-5 flex flex-col justify-between gap-4">
      <div className="space-y-3">
        <h2 className="font-display text-sm font-semibold text-slate-100">
          {title}
        </h2>
        {items.length === 0 ? (
          <p className="text-xs text-slate-400 py-3">{emptyLabel}</p>
        ) : (
          <div className="space-y-2.5">
            {items.slice(0, 6).map((item) => {
              const pct = Math.max(6, Math.round((item.count / max) * 100));
              return (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-slate-300 truncate">{item.label}</span>
                    <span className="font-mono text-slate-200 tabular-nums shrink-0">
                      {item.count}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-[#0B0F17] rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-[#1BD96A] rounded-sm transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

export function EnterpriseStatsView({
  onBackToHub,
  onOpenApiGateway,
  onOpenBlueprint,
}: EnterpriseStatsViewProps) {
  const [overview, setOverview] = useState<EnterpriseStatsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fleetFilter, setFleetFilter] = useState<FleetFilter>('all');
  const [fleetQuery, setFleetQuery] = useState('');
  const [showIntegrationGuide, setShowIntegrationGuide] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const [showManualForm, setShowManualForm] = useState(false);
  const [activeClientsInput, setActiveClientsInput] = useState('');
  const [activeSubsInput, setActiveSubsInput] = useState('');
  const [monthlyRevInput, setMonthlyRevInput] = useState('');
  const [openTicketsInput, setOpenTicketsInput] = useState('');
  const [savingManual, setSavingManual] = useState(false);
  const [manualFeedback, setManualFeedback] = useState<string | null>(null);

  async function loadStats() {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch('/api/stats');
      const data = (await res.json()) as EnterpriseStatsOverview & {
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Impossible de charger les statistiques.');
        return;
      }
      setOverview(data);
    } catch {
      setError('Erreur réseau lors du chargement des statistiques.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStats();
  }, []);

  const filteredFleet = useMemo(() => {
    if (!overview) return [];
    const q = fleetQuery.trim().toLowerCase();
    return overview.fleet.filter((row) => {
      if (fleetFilter === 'minecraft') {
        const isLinkedMc =
          row.category === 'linked_ptero' &&
          !row.blueprintId?.startsWith('fivem-');
        if (row.category !== 'minecraft_project' && !isLinkedMc) {
          return false;
        }
      } else if (fleetFilter === 'fivem') {
        const isLinkedFiveM =
          row.category === 'linked_ptero' &&
          Boolean(row.blueprintId?.startsWith('fivem-'));
        if (row.category !== 'fivem_project' && !isLinkedFiveM) {
          return false;
        }
      } else if (fleetFilter === 'infra') {
        if (
          row.category !== 'vps_provision' &&
          row.category !== 'manual_machine' &&
          row.category !== 'external_node'
        ) {
          return false;
        }
      } else if (fleetFilter === 'sandbox') {
        if (row.category !== 'personal_sandbox') return false;
      }

      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.hostOrTarget.toLowerCase().includes(q) ||
        row.runtimeOrOs.toLowerCase().includes(q) ||
        row.categoryLabel.toLowerCase().includes(q) ||
        row.source.toLowerCase().includes(q)
      );
    });
  }, [overview, fleetFilter, fleetQuery]);

  async function handleCopySamplePayload() {
    const endpoint = `${window.location.origin}/api/nexus/v1/telemetry`;
    const snippet = `curl -X POST "${endpoint}" \\\n  -H "Authorization: Bearer VOTRE_CLE_API_NEXUS" \\\n  -H "Content-Type: application/json" \\\n  -d '${SAMPLE_TELEMETRY_JSON}'`;
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      // Clipboard not allowed
    }
  }

  function handleExportJson() {
    if (!overview) return;
    const blob = new Blob([JSON.stringify(overview, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-stats-entreprise-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSaveManualMetrics(e: FormEvent) {
    e.preventDefault();
    setSavingManual(true);
    setManualFeedback(null);
    try {
      const businessPayload: Record<string, unknown> = {
        currency: overview?.externalTelemetry.business.currency || 'EUR',
        sourceName: 'Saisie directe Administrateur',
      };
      if (activeClientsInput.trim() !== '') {
        businessPayload.activeClients = Number(activeClientsInput);
      }
      if (activeSubsInput.trim() !== '') {
        businessPayload.activeSubscriptions = Number(activeSubsInput);
      }
      if (monthlyRevInput.trim() !== '') {
        businessPayload.monthlyRevenue = Number(monthlyRevInput);
      }
      if (openTicketsInput.trim() !== '') {
        businessPayload.openTickets = Number(openTicketsInput);
      }

      const res = await adminFetch('/api/stats/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business: businessPayload }),
      });
      const data = (await res.json()) as {
        overview?: EnterpriseStatsOverview;
        error?: string;
      };
      if (!res.ok || !data.overview) {
        setManualFeedback(data.error || 'Enregistrement impossible.');
        return;
      }
      setOverview(data.overview);
      setShowManualForm(false);
      setManualFeedback('Métriques commerciales enregistrées.');
    } catch {
      setManualFeedback('Erreur réseau lors de l’enregistrement.');
    } finally {
      setSavingManual(false);
    }
  }

  async function handleClearTelemetry() {
    const res = await adminFetch('/api/stats/telemetry', { method: 'DELETE' });
    if (res.ok) {
      const data = (await res.json()) as {
        overview?: EnterpriseStatsOverview;
      };
      if (data.overview) setOverview(data.overview);
    }
  }

  function renderStatusCell(status: EnterpriseFleetRow['status']) {
    if (status === 'online') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1BD96A]">
          <span className="w-2 h-2 rounded-full bg-[#1BD96A]" />
          <span>En ligne</span>
        </span>
      );
    }
    if (status === 'ready') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400">
          <span className="w-2 h-2 rounded-full bg-sky-400" />
          <span>Prêt</span>
        </span>
      );
    }
    if (status === 'degraded') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
          <span className="w-2 h-2 rounded-full bg-amber-400" />
          <span>Dégradé</span>
        </span>
      );
    }
    if (status === 'error') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400">
          <span className="w-2 h-2 rounded-full bg-red-400" />
          <span>Erreur</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
        <span className="w-2 h-2 rounded-full bg-slate-500" />
        <span>Hors ligne</span>
      </span>
    );
  }

  const business = overview?.externalTelemetry.business;
  const hasBusinessMetrics =
    business &&
    (business.activeClients !== undefined ||
      business.monthlyRevenue !== undefined ||
      business.activeSubscriptions !== undefined ||
      business.openTickets !== undefined ||
      business.pendingOrders !== undefined);

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-white/8">
        <div>
          <h1 className="font-display text-xl lg:text-2xl font-semibold tracking-tight text-slate-50">
            Statistiques Entreprise &amp; Parc Serveurs
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Vue consolidée de votre activité d’hébergement, de vos serveurs
            actuels et des flux API connectés.
            {overview && (
              <span className="font-mono text-slate-500 ml-2 tabular-nums">
                · Relevé {formatShortDateTime(overview.generatedAt)}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadStats()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={!overview}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter JSON</span>
          </button>
          <button
            type="button"
            onClick={onBackToHub}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Centre de contrôle</span>
          </button>
        </div>
      </header>

      {error && (
        <div className="bg-red-500/10 border border-red-500/25 rounded-xl p-4 text-xs text-red-200">
          {error}
        </div>
      )}

      {overview && (
        <>
          {/* Primary 4-Card KPI Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Parc Serveurs &amp; Machines</span>
                <Server className="w-4 h-4 text-[#1BD96A]" />
              </div>
              <div className="font-display text-2xl font-semibold text-slate-50 tabular-nums">
                {overview.kpis.totalManagedServers}
              </div>
              <div className="text-xs text-slate-400 tabular-nums">
                <span className="text-[#1BD96A] font-medium">
                  {overview.kpis.onlineOrReadyCount} en ligne / prêts
                </span>
                {' · '}
                <span>{overview.kpis.offlineOrErrorCount} arrêtés / alertes</span>
              </div>
            </div>

            <div className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Capacité &amp; Ressources</span>
                <HardDrive className="w-4 h-4 text-[#1BD96A]" />
              </div>
              <div className="font-display text-2xl font-semibold text-slate-50 tabular-nums">
                {formatGbFromMb(overview.kpis.totalAllocatedRamMb)} RAM
              </div>
              <div className="text-xs text-slate-400 tabular-nums">
                <span>
                  {formatGbFromMb(overview.kpis.totalAllocatedDiskMb)} disque
                </span>
                {' · '}
                <span>{overview.kpis.totalPackagesManaged} mods/plugins</span>
                {overview.kpis.totalActivePlayers > 0 && (
                  <span> · {overview.kpis.totalActivePlayers} joueurs</span>
                )}
              </div>
            </div>

            <div className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>VPS, Panels &amp; Domaines</span>
                <Globe className="w-4 h-4 text-[#1BD96A]" />
              </div>
              <div className="font-display text-2xl font-semibold text-slate-50 tabular-nums">
                {overview.kpis.totalVpsCompleted} / {overview.kpis.totalVpsProvisioned} VPS
              </div>
              <div className="text-xs text-slate-400 tabular-nums">
                <span>{overview.kpis.connectedDomains} domaines API</span>
                {' · '}
                <span>{overview.kpis.linkedPteroProjects} projets liés Ptero</span>
              </div>
            </div>

            <div className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Santé Passerelle &amp; Audit</span>
                <Activity className="w-4 h-4 text-[#1BD96A]" />
              </div>
              <div className="font-display text-2xl font-semibold text-slate-50 tabular-nums">
                {overview.kpis.gatewayResolvedPct}% résolus
              </div>
              <div className="text-xs text-slate-400 tabular-nums">
                <span>{overview.kpis.gatewayRequestsTotal} appels API</span>
                {' · '}
                <span>{overview.kpis.auditEventsTotal} logs</span>
                {overview.kpis.auditWarningsOrErrors > 0 && (
                  <span className="text-amber-400">
                    {' · '}
                    {overview.kpis.auditWarningsOrErrors} alertes
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Company Hosting Business & External Telemetry Section */}
          <section className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#1BD96A]" />
                  <h2 className="font-display text-base font-semibold text-slate-100">
                    Indicateurs Commerciaux &amp; Télémétrie Entreprise
                  </h2>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {hasBusinessMetrics
                    ? `Source : ${business?.sourceName || 'API Externe'} · Dernier relevé ${formatShortDateTime(
                        business?.updatedAt || overview.externalTelemetry.lastIngestedAt
                      )} (${overview.externalTelemetry.ingestCount} envoi${
                        overview.externalTelemetry.ingestCount > 1 ? 's' : ''
                      })`
                    : 'Connectez votre site web, module de facturation ou agents VPS sur /api/nexus/v1/telemetry pour afficher ici vos clients, revenus et sondes en direct.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowManualForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 text-[#1BD96A]" />
                  <span>Saisir manuellement</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowIntegrationGuide((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>
                    {showIntegrationGuide
                      ? 'Masquer le schéma API'
                      : 'Connecter vos données futures'}
                  </span>
                </button>
                {(hasBusinessMetrics ||
                  overview.externalTelemetry.nodes.length > 0) && (
                  <button
                    type="button"
                    onClick={() => void handleClearTelemetry()}
                    title="Réinitialiser les données externes"
                    className="p-1.5 text-slate-400 hover:text-red-400 bg-white/5 hover:bg-red-500/10 border border-white/10 rounded-lg transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {manualFeedback && (
              <div className="text-xs text-[#1BD96A] bg-[#1BD96A]/10 border border-[#1BD96A]/25 rounded-lg px-3 py-2">
                {manualFeedback}
              </div>
            )}

            {hasBusinessMetrics ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-1">
                <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3.5">
                  <div className="text-[11px] text-slate-400">Clients actifs</div>
                  <div className="font-display text-lg font-semibold text-slate-100 tabular-nums mt-1">
                    {business?.activeClients ?? '—'}
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3.5">
                  <div className="text-[11px] text-slate-400">Revenus mensuels</div>
                  <div className="font-display text-lg font-semibold text-[#1BD96A] tabular-nums mt-1">
                    {formatCurrency(
                      business?.monthlyRevenue,
                      business?.currency || 'EUR'
                    )}
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3.5">
                  <div className="text-[11px] text-slate-400">Abonnements actifs</div>
                  <div className="font-display text-lg font-semibold text-slate-100 tabular-nums mt-1">
                    {business?.activeSubscriptions ?? '—'}
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3.5">
                  <div className="text-[11px] text-slate-400">Commandes / Tickets</div>
                  <div className="font-display text-lg font-semibold text-slate-100 tabular-nums mt-1">
                    {business?.pendingOrders ?? 0} cmd · {business?.openTickets ?? 0} tkt
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-3.5">
                  <div className="text-[11px] text-slate-400">
                    Joueurs live / Churn
                  </div>
                  <div className="font-display text-lg font-semibold text-slate-100 tabular-nums mt-1">
                    {overview.kpis.totalActivePlayers} j ·{' '}
                    {business?.churnRatePct !== undefined
                      ? `${business.churnRatePct}%`
                      : '—'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-200">
                    Aucune télémétrie externe reçue pour le moment
                  </div>
                  <p className="text-xs text-slate-400">
                    Dès que votre site, panel client ou script de monitoring
                    enverra ses données à Nexus, les revenus, clients, tickets,
                    CPU/RAM et joueurs apparaîtront automatiquement ici.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenApiGateway}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#1BD96A]" />
                  <span>Générer une clé API</span>
                </button>
              </div>
            )}

            {showManualForm && (
              <form
                onSubmit={handleSaveManualMetrics}
                className="bg-[#0B0F17] border border-white/10 rounded-lg p-4 space-y-3"
              >
                <div className="text-xs font-semibold text-slate-200">
                  Mettre à jour les chiffres de l’entreprise manuellement
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Clients actifs
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={activeClientsInput}
                      onChange={(e) => setActiveClientsInput(e.target.value)}
                      placeholder="Ex: 142"
                      className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-white/10 rounded-md text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Abonnements actifs
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={activeSubsInput}
                      onChange={(e) => setActiveSubsInput(e.target.value)}
                      placeholder="Ex: 168"
                      className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-white/10 rounded-md text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Revenus mensuels (€)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={monthlyRevInput}
                      onChange={(e) => setMonthlyRevInput(e.target.value)}
                      placeholder="Ex: 3890.50"
                      className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-white/10 rounded-md text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Tickets support ouverts
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={openTicketsInput}
                      onChange={(e) => setOpenTicketsInput(e.target.value)}
                      placeholder="Ex: 4"
                      className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-white/10 rounded-md text-slate-100"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowManualForm(false)}
                    className="px-3 py-1.5 text-xs text-slate-300 hover:text-slate-100"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={savingManual}
                    className="px-4 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {savingManual ? 'Enregistrement...' : 'Enregistrer'}
                  </button>
                </div>
              </form>
            )}

            {showIntegrationGuide && (
              <div className="bg-[#0B0F17] border border-white/10 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-100">
                    Endpoint API :{' '}
                    <code className="font-mono text-[#1BD96A]">
                      POST /api/nexus/v1/telemetry
                    </code>{' '}
                    (permission{' '}
                    <code className="font-mono text-slate-300">events:write</code>)
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopySamplePayload()}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedSnippet ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#1BD96A]" />
                        <span>Copié</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copier la requête cURL</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-slate-300 bg-[#111827] border border-white/8 rounded-md p-3 overflow-x-auto max-h-64">
                  {SAMPLE_TELEMETRY_JSON}
                </pre>
              </div>
            )}
          </section>

          {/* Breakdowns Grid */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <BreakdownList
              title="Serveurs par moteur (MC & FiveM)"
              items={overview.breakdowns.byLoader}
              emptyLabel="Aucun serveur Minecraft ou FiveM créé pour le moment."
            />
            <BreakdownList
              title="Composition de l’infrastructure"
              items={[
                ...overview.breakdowns.byMachineKind,
                ...overview.breakdowns.byVpsOs,
              ]}
              emptyLabel="Aucune machine ou VPS enregistré pour le moment."
            />
            <BreakdownList
              title="Activité API & Journal Nexus"
              items={[
                ...overview.breakdowns.byGatewayEventType,
                ...overview.breakdowns.byAuditCategory,
              ]}
              emptyLabel="Aucun événement enregistré pour le moment."
            />
          </section>

          {/* Complete Current Server & Machine Fleet Table */}
          <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/8 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Parc complet des serveurs &amp; machines actuels (
                  {filteredFleet.length})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Regroupe vos serveurs Minecraft créés, panels de test
                  personnels, VPS provisionnés, machines ajoutées et nœuds de
                  télémétrie.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex bg-[#0B0F17] border border-white/10 rounded-lg p-0.5 text-xs">
                  {(
                    [
                      ['all', 'Tous'],
                      ['minecraft', 'Minecraft'],
                      ['fivem', 'FiveM'],
                      ['infra', 'VPS & Nœuds'],
                      ['sandbox', 'Tests Admin'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFleetFilter(id)}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                        fleetFilter === id
                          ? 'bg-[#1BD96A] text-[#0B0F17]'
                          : 'text-slate-300 hover:text-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={fleetQuery}
                    onChange={(e) => setFleetQuery(e.target.value)}
                    placeholder="Filtrer un serveur..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
                  />
                </div>
              </div>
            </div>

            {filteredFleet.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Aucun serveur ou machine ne correspond à ce filtre.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                      <th className="py-2.5 px-5">Serveur / Machine</th>
                      <th className="py-2.5 px-4">Type</th>
                      <th className="py-2.5 px-4">Hôte / Cible</th>
                      <th className="py-2.5 px-4">Moteur / OS</th>
                      <th className="py-2.5 px-4">Ressources</th>
                      <th className="py-2.5 px-4">Statut</th>
                      <th className="py-2.5 px-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/6 text-xs">
                    {filteredFleet.map((row) => (
                      <tr
                        key={row.id}
                        className="hover:bg-white/3 transition-colors"
                      >
                        <td className="py-3 px-5">
                          <div className="font-medium text-slate-100">
                            {row.name}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {row.source} · {formatShortDateTime(row.updatedAt)}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                          {row.categoryLabel}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-300 max-w-xs truncate">
                          {row.hostOrTarget}
                        </td>
                        <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                          {row.runtimeOrOs}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-300 whitespace-nowrap tabular-nums">
                          {[
                            row.ramMb ? formatGbFromMb(row.ramMb) : null,
                            row.cpuPct !== undefined
                              ? `${row.cpuPct}% CPU`
                              : null,
                            row.playersLabel || null,
                            row.uptimePct !== undefined
                              ? `${row.uptimePct}% uptime`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {renderStatusCell(row.status)}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          {row.blueprintId ? (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenBlueprint(
                                  row.blueprintId!,
                                  row.blueprintId!.startsWith('fivem-')
                                    ? 'fivem-console'
                                    : 'console'
                                )
                              }
                              className="px-2.5 py-1 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                            >
                              Ouvrir
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-500">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
