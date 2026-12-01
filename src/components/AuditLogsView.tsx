import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileText,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  AuditActorType,
  AuditCategory,
  NexusAuditLogEntry,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';

interface AuditLogsViewProps {
  onBackToExplorer: () => void;
}

const ACTOR_LABELS: Record<AuditActorType, string> = {
  admin: 'Administrateur',
  nexus: 'Nexus (IA / Auto)',
  api: 'API Externe',
};

const CATEGORY_LABELS: Record<AuditCategory, string> = {
  auth: 'Authentification',
  server: 'Serveurs',
  pterodactyl: 'Pterodactyl',
  vps: 'VPS Auto',
  gateway: 'Passerelle API',
  ai: 'IA Nexus',
  system: 'Système',
};

export function AuditLogsView({ onBackToExplorer }: AuditLogsViewProps) {
  const [logs, setLogs] = useState<NexusAuditLogEntry[]>([]);
  const [rawText, setRawText] = useState('');
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'table' | 'raw'>('table');
  const [actorFilter, setActorFilter] = useState<AuditActorType | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<AuditCategory | 'all'>(
    'all'
  );
  const [search, setSearch] = useState('');

  async function loadLogs() {
    setLoading(true);
    try {
      const res = await adminFetch('/api/audit-logs');
      if (res.ok) {
        const data = (await res.json()) as {
          logs?: NexusAuditLogEntry[];
          rawText?: string;
        };
        setLogs(data.logs ?? []);
        setRawText(data.rawText ?? '');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLogs();
  }, []);

  async function handleDownloadLogFile() {
    const res = await adminFetch('/api/audit-logs/download');
    if (!res.ok) return;
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-audit-${new Date().toISOString().slice(0, 10)}.log`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleClearLogs() {
    const res = await adminFetch('/api/audit-logs', { method: 'DELETE' });
    if (res.ok) {
      await loadLogs();
    }
  }

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (actorFilter !== 'all' && entry.actorType !== actorFilter) {
        return false;
      }
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.actorName.toLowerCase().includes(q) ||
        (entry.target ?? '').toLowerCase().includes(q) ||
        (entry.details ?? '').toLowerCase().includes(q)
      );
    });
  }, [logs, actorFilter, categoryFilter, search]);

  return (
    <div className="space-y-6">
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/8 pb-5">
          <div className="space-y-1">
            <button
              type="button"
              onClick={onBackToExplorer}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-[#1BD96A] transition-colors mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Retour à l’explorateur Nexus</span>
            </button>
            <h1 className="font-display text-2xl font-semibold text-slate-50">
              Journal d’activité &amp; Fichier Log (.log)
            </h1>
            <p className="text-sm text-slate-300">
              Traçabilité complète de chaque action importante exécutée par un
              administrateur, par Nexus ou via l’API entreprise, enregistrée
              dans <code className="text-[#1BD96A]">nexus-audit.log</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualiser</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadLogFile()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Télécharger nexus-audit.log</span>
            </button>
            <button
              type="button"
              onClick={() => void handleClearLogs()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Réinitialiser</span>
            </button>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrer par action, utilisateur, cible..."
                aria-label="Filtrer les logs"
                className="pl-8 pr-3 py-1.5 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A] w-64"
              />
            </div>

            <select
              value={actorFilter}
              onChange={(e) =>
                setActorFilter(e.target.value as AuditActorType | 'all')
              }
              aria-label="Filtrer par acteur"
              className="px-3 py-1.5 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-200 focus:outline-none focus:border-[#1BD96A]"
            >
              <option value="all">Tous les acteurs</option>
              <option value="admin">Administrateur</option>
              <option value="nexus">Nexus (IA / Auto)</option>
              <option value="api">API Externe</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as AuditCategory | 'all')
              }
              aria-label="Filtrer par catégorie"
              className="px-3 py-1.5 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-200 focus:outline-none focus:border-[#1BD96A]"
            >
              <option value="all">Toutes catégories</option>
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-white/8 rounded-lg w-fit shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'table'
                  ? 'bg-[#1BD96A] text-[#0B0F17]'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Vue structurée ({filteredLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'raw'
                  ? 'bg-[#1BD96A] text-[#0B0F17]'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Fichier .log brut</span>
            </button>
          </div>
        </div>
      </section>

      {loading ? (
        <div className="bg-[#111827] border border-white/8 rounded-xl p-8 text-center text-xs text-slate-400">
          Chargement du journal d’audit...
        </div>
      ) : viewMode === 'raw' ? (
        <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-white/8 flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono">.data/nexus-audit.log</span>
            <span>Format texte brut horodaté</span>
          </div>
          <pre className="p-5 bg-[#0B0F17] font-mono text-[11px] text-slate-200 overflow-x-auto max-h-[600px] leading-relaxed whitespace-pre-wrap">
            {rawText || 'Aucune ligne dans le fichier log pour le moment.'}
          </pre>
        </section>
      ) : filteredLogs.length === 0 ? (
        <div className="bg-[#111827] border border-white/8 rounded-xl p-10 text-center text-xs text-slate-400">
          Aucun événement enregistré pour ces critères.
        </div>
      ) : (
        <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                  <th className="py-2.5 px-5">Date / Heure</th>
                  <th className="py-2.5 px-4">Acteur</th>
                  <th className="py-2.5 px-4">Catégorie</th>
                  <th className="py-2.5 px-4">Action &amp; Détails</th>
                  <th className="py-2.5 px-5 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-xs">
                {filteredLogs.map((entry) => (
                  <tr
                    key={entry.id}
                    className="hover:bg-white/3 transition-colors"
                  >
                    <td className="py-3 px-5 font-mono text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
                      {new Date(entry.timestamp).toLocaleString('fr-FR')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-100">
                        {entry.actorName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {ACTOR_LABELS[entry.actorType]}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                      {CATEGORY_LABELS[entry.category]}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-100 font-medium">
                        {entry.action}
                        {entry.target ? (
                          <span className="font-mono text-[#1BD96A] ml-2">
                            [{entry.target}]
                          </span>
                        ) : null}
                      </div>
                      {entry.details && (
                        <div className="text-[11px] text-slate-400 mt-0.5 max-w-2xl">
                          {entry.details}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right font-mono text-[11px] whitespace-nowrap">
                      <span
                        className={
                          entry.status === 'success'
                            ? 'text-[#1BD96A]'
                            : entry.status === 'warning'
                              ? 'text-amber-300'
                              : 'text-red-400'
                        }
                      >
                        {entry.status === 'success'
                          ? 'Succès'
                          : entry.status === 'warning'
                            ? 'Alerte'
                            : 'Erreur'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
