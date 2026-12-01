import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import type {
  CompletenessCheckItem,
  CompletenessReport,
  CompletenessSeverity,
  FiveMBlueprint,
  ServerBlueprint,
  WorkspaceTab,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';

interface CompletenessAuditViewProps {
  onBackToHub: () => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
  onOpenBlueprint: (blueprintId: string, tab: WorkspaceTab) => void;
  onBlueprintRepaired?: (
    updated: ServerBlueprint | FiveMBlueprint,
    isFiveM?: boolean
  ) => void;
}

const SEVERITY_META: Record<
  CompletenessSeverity,
  { label: string; dot: string; text: string }
> = {
  critical: {
    label: 'Critique',
    dot: 'bg-red-400',
    text: 'text-red-300',
  },
  warning: {
    label: 'Important',
    dot: 'bg-amber-400',
    text: 'text-amber-300',
  },
  info: {
    label: 'Recommandé',
    dot: 'bg-sky-400',
    text: 'text-sky-300',
  },
};

export function CompletenessAuditView({
  onBackToHub,
  onNavigateTab,
  onOpenBlueprint,
  onBlueprintRepaired,
}: CompletenessAuditViewProps) {
  const [report, setReport] = useState<CompletenessReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<'all' | CompletenessSeverity>('all');
  const [fixingId, setFixingId] = useState<string | null>(null);

  async function loadAudit() {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch('/api/completeness');
      const data = (await res.json()) as CompletenessReport & { error?: string };
      if (!res.ok) {
        setError(data.error || 'Impossible de lancer le contrôle de complétude.');
        return;
      }
      setReport(data);
    } catch {
      setError('Erreur réseau lors du contrôle.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAudit();
  }, []);

  const filteredItems = useMemo(() => {
    if (!report) return [];
    if (severityFilter === 'all') return report.items;
    return report.items.filter((i) => i.severity === severityFilter);
  }, [report, severityFilter]);

  async function handleAutoFix(item: CompletenessCheckItem) {
    if (!item.blueprintId || !item.autoFixKey) return;
    setFixingId(item.id);
    setError(null);
    try {
      const res = await adminFetch('/api/completeness/autofix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprintId: item.blueprintId,
          autoFixKey: item.autoFixKey,
        }),
      });
      const data = (await res.json()) as {
        blueprint?: ServerBlueprint | FiveMBlueprint;
        isFiveM?: boolean;
        report?: CompletenessReport;
        error?: string;
      };
      if (!res.ok || !data.report) {
        setError(data.error || 'Impossible de corriger automatiquement.');
        return;
      }
      setReport(data.report);
      if (data.blueprint && onBlueprintRepaired) {
        onBlueprintRepaired(data.blueprint, Boolean(data.isFiveM));
      }
    } catch {
      setError('Erreur réseau lors de la réparation automatique.');
    } finally {
      setFixingId(null);
    }
  }

  function handleResolveItem(item: CompletenessCheckItem) {
    if (item.blueprintId) {
      onOpenBlueprint(item.blueprintId, item.targetTab);
      return;
    }
    onNavigateTab(item.targetTab);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-white/8">
        <div>
          <h1 className="font-display text-xl lg:text-2xl font-semibold tracking-tight text-slate-50">
            Contrôle &amp; Informations Manquantes
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Nexus inspecte en temps réel vos serveurs, VPS, sécurité, API,
            télémétrie et service client pour signaler tout ce qu’il manque.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAudit()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Relancer l’inspection</span>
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

      {error && (
        <div className="bg-red-500/10 border border-red-500/25 rounded-xl p-3.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {report && (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#111827] border border-white/8 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Score de complétude</span>
                <ShieldCheck className="w-4 h-4 text-[#1BD96A]" />
              </div>
              <div className="font-display text-2xl font-semibold text-[#1BD96A] tabular-nums mt-1">
                {report.scorePct}%
              </div>
              <div className="text-xs text-slate-400 tabular-nums mt-1">
                {report.passedCount} / {report.totalChecks} contrôles validés
              </div>
            </div>

            <div className="bg-[#111827] border border-white/8 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Critiques</span>
                <AlertTriangle className="w-4 h-4 text-red-400" />
              </div>
              <div className="font-display text-2xl font-semibold text-red-300 tabular-nums mt-1">
                {report.criticalCount}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                À régler prioritairement
              </div>
            </div>

            <div className="bg-[#111827] border border-white/8 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Importants</span>
                <Info className="w-4 h-4 text-amber-400" />
              </div>
              <div className="font-display text-2xl font-semibold text-amber-300 tabular-nums mt-1">
                {report.warningCount}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Sécurité, SSL ou métadonnées
              </div>
            </div>

            <div className="bg-[#111827] border border-white/8 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Total à compléter</span>
                <CheckCircle2 className="w-4 h-4 text-slate-400" />
              </div>
              <div className="font-display text-2xl font-semibold text-slate-100 tabular-nums mt-1">
                {report.missingCount}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Actions directes disponibles
              </div>
            </div>
          </section>

          <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/8 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-slate-100">
                Éléments manquants ou à vérifier ({filteredItems.length})
              </h2>
              <div className="inline-flex bg-[#0B0F17] border border-white/10 rounded-lg p-0.5 text-xs">
                {(
                  [
                    ['all', 'Tous'],
                    ['critical', 'Critiques'],
                    ['warning', 'Importants'],
                    ['info', 'Recommandés'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSeverityFilter(id)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                      severityFilter === id
                        ? 'bg-[#1BD96A] text-[#0B0F17]'
                        : 'text-slate-300 hover:text-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-[#1BD96A] mx-auto" />
                <div className="text-sm font-semibold text-slate-100">
                  Tout est complet dans cette catégorie
                </div>
                <p className="text-xs text-slate-400">
                  Aucune information manquante ou anomalie critique détectée.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/6">
                {filteredItems.map((item) => {
                  const meta = SEVERITY_META[item.severity];
                  return (
                    <div
                      key={item.id}
                      className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/2 transition-colors"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          <span className={`inline-flex items-center gap-1.5 font-medium ${meta.text}`}>
                            <span className={`w-2 h-2 rounded-full ${meta.dot}`} />
                            <span>{meta.label}</span>
                          </span>
                          <span className="text-slate-500">·</span>
                          <span className="font-mono text-slate-400">
                            {item.domain}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-slate-100">
                          {item.title}
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed max-w-3xl">
                          {item.detail}
                        </p>
                        {item.missingFields.length > 0 && (
                          <div className="text-xs text-slate-300 pt-1">
                            <span className="text-slate-500">Manquant : </span>
                            <span className="font-mono text-slate-200">
                              {item.missingFields.join(' · ')}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {item.autoFixKey && item.blueprintId && (
                          <button
                            type="button"
                            onClick={() => void handleAutoFix(item)}
                            disabled={fixingId === item.id}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            {fixingId === item.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Wrench className="w-3.5 h-3.5" />
                            )}
                            <span>Corriger automatiquement</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleResolveItem(item)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>Compléter</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
