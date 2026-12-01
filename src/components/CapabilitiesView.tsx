import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Download,
  History,
  ListChecks,
  Search,
  X,
} from 'lucide-react';
import type { WorkspaceTab } from '../types/craftpilot';
import {
  buildCapabilitiesMarkdownExport,
  NEXUS_CAPABILITIES,
  NEXUS_CAPABILITY_DOMAINS,
  NEXUS_UPDATES,
  type CapabilityDomainId,
} from '../data/nexusCapabilities';

interface CapabilitiesViewProps {
  onBackToHub: () => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
}

type CapabilitiesViewMode = 'summary' | 'detailed' | 'updates';
type DomainFilter = 'all' | CapabilityDomainId;

function formatFrenchDate(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(`${isoDate}T12:00:00`));
  } catch {
    return isoDate;
  }
}

export function CapabilitiesView({
  onBackToHub,
  onNavigateTab,
}: CapabilitiesViewProps) {
  const [viewMode, setViewMode] = useState<CapabilitiesViewMode>('summary');
  const [domainFilter, setDomainFilter] = useState<DomainFilter>('all');
  const [query, setQuery] = useState('');
  const [copiedSummary, setCopiedSummary] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();

  const updateMap = useMemo(
    () => new Map(NEXUS_UPDATES.map((u) => [u.id, u])),
    []
  );

  const filteredDomains = useMemo(() => {
    return NEXUS_CAPABILITY_DOMAINS.filter((d) =>
      domainFilter === 'all' ? true : d.id === domainFilter
    );
  }, [domainFilter]);

  const filteredCapabilitiesByDomain = useMemo(() => {
    const map = new Map<CapabilityDomainId, typeof NEXUS_CAPABILITIES>();
    for (const domain of filteredDomains) {
      const items = NEXUS_CAPABILITIES.filter((cap) => {
        if (cap.domainId !== domain.id) return false;
        if (!normalizedQuery) return true;
        const haystack = [
          cap.title,
          cap.shortSummary,
          cap.longDescription,
          ...cap.concreteActions,
          ...(cap.apiEndpoints ?? []),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(normalizedQuery);
      });
      if (items.length > 0 || !normalizedQuery) {
        map.set(domain.id, items);
      }
    }
    return map;
  }, [filteredDomains, normalizedQuery]);

  const totalMatchingCapabilities = useMemo(() => {
    let count = 0;
    for (const list of filteredCapabilitiesByDomain.values()) {
      count += list.length;
    }
    return count;
  }, [filteredCapabilitiesByDomain]);

  const filteredUpdates = useMemo(() => {
    return NEXUS_UPDATES.filter((upd) => {
      if (domainFilter !== 'all') {
        const matchesDomain = upd.addedCapabilityIds.some((id) => {
          const cap = NEXUS_CAPABILITIES.find((c) => c.id === id);
          return cap?.domainId === domainFilter;
        });
        if (!matchesDomain && upd.id !== 'upd-09') return false;
      }
      if (!normalizedQuery) return true;
      const haystack = [
        upd.title,
        upd.shortSummary,
        upd.longOverview,
        ...upd.detailedChanges.map((c) => `${c.title} ${c.detail}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [domainFilter, normalizedQuery]);

  async function handleCopySummary() {
    const markdown = buildCapabilitiesMarkdownExport('summary');
    try {
      await navigator.clipboard.writeText(markdown);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  }

  function handleExportMarkdown() {
    const mode = viewMode === 'summary' ? 'summary' : 'full';
    const content = buildCapabilitiesMarkdownExport(mode);
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      mode === 'summary'
        ? 'nexus-capacites-resume.md'
        : 'nexus-capacites-complet-et-updates.md';
    a.click();
    URL.revokeObjectURL(url);
  }

  const latestUpdate = NEXUS_UPDATES[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-white/8">
        <div>
          <h1 className="font-display text-xl lg:text-2xl font-semibold tracking-tight text-slate-50 text-balance">
            Capacités de Nexus &amp; Journal des Mises à jour
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-3xl">
            Tout ce que Nexus sait faire en version résumée ou détaillée, mis à
            jour à chaque nouvelle évolution.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {copiedSummary ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#1BD96A]" />
                <span>Résumé copié</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copier le résumé</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleExportMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter (.md)</span>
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

      {/* Summary KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-white/8 rounded-xl p-4">
          <div className="text-xs text-slate-400">Capacités actives</div>
          <div className="font-display text-2xl font-semibold text-slate-50 tabular-nums mt-1">
            {NEXUS_CAPABILITIES.length}
          </div>
          <div className="text-xs text-slate-400 mt-0.5 tabular-nums">
            Réparties sur {NEXUS_CAPABILITY_DOMAINS.length} pôles
          </div>
        </div>

        <div className="bg-[#111827] border border-white/8 rounded-xl p-4">
          <div className="text-xs text-slate-400">Mises à jour publiées</div>
          <div className="font-display text-2xl font-semibold text-[#1BD96A] tabular-nums mt-1">
            {NEXUS_UPDATES.length}
          </div>
          <div className="text-xs text-slate-400 mt-0.5 truncate">
            Dernière : {formatFrenchDate(latestUpdate.date)}
          </div>
        </div>

        <div className="bg-[#111827] border border-white/8 rounded-xl p-4">
          <div className="text-xs text-slate-400">Jeux automatisés</div>
          <div className="font-display text-2xl font-semibold text-slate-50 tabular-nums mt-1">
            2
          </div>
          <div className="text-xs text-slate-400 mt-0.5">
            Minecraft &amp; FiveM (GTA V)
          </div>
        </div>

        <div className="bg-[#111827] border border-white/8 rounded-xl p-4">
          <div className="text-xs text-slate-400">Dernière nouveauté</div>
          <div className="text-sm font-semibold text-slate-100 mt-1.5 truncate">
            {latestUpdate.title}
          </div>
          <button
            type="button"
            onClick={() => setViewMode('updates')}
            className="text-xs text-[#1BD96A] hover:underline mt-0.5"
          >
            Voir les mises à jour
          </button>
        </div>
      </section>

      {/* Mode Selector + Filter Bar */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Interactive View Mode Tabs */}
          <div
            role="tablist"
            aria-label="Format d’affichage des capacités"
            className="inline-flex flex-wrap bg-[#0B0F17] border border-white/10 rounded-lg p-1 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'summary'}
              onClick={() => setViewMode('summary')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'summary'
                  ? 'bg-[#1BD96A] text-[#0B0F17] font-semibold'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" />
              <span>Version résumée</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'detailed'}
              onClick={() => setViewMode('detailed')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'detailed'
                  ? 'bg-[#1BD96A] text-[#0B0F17] font-semibold'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Version détaillée (en long)</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'updates'}
              onClick={() => setViewMode('updates')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'updates'
                  ? 'bg-[#1BD96A] text-[#0B0F17] font-semibold'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Journal des mises à jour ({NEXUS_UPDATES.length})</span>
            </button>
          </div>

          {/* Search input */}
          <div className="relative w-full lg:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher une capacité ou mise à jour..."
              className="w-full pl-8 pr-8 py-1.5 text-xs bg-[#0B0F17] border border-white/10 focus:border-[#1BD96A] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Effacer le filtre"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Domain filter buttons */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/8">
          <span className="text-[11px] text-slate-400 mr-1">Domaine :</span>
          {(
            [
              ['all', 'Tous les pôles'],
              ['minecraft', 'Minecraft'],
              ['fivem', 'FiveM'],
              ['vps_infra', 'VPS & Stacks'],
              ['ai_support', 'Bot IA & SAV'],
              ['enterprise_stats', 'Stats, Projets & API'],
              ['security_admin', 'Sécurité & Audit'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setDomainFilter(id)}
              className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                domainFilter === id
                  ? 'bg-[#1BD96A]/15 text-[#1BD96A] border border-[#1BD96A]/40 font-medium'
                  : 'bg-[#0B0F17] text-slate-300 hover:text-slate-100 border border-white/8'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* MODE 1: VERSION RESUMEE */}
      {viewMode === 'summary' && (
        <div className="space-y-4">
          <section className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-2">
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Nexus en un coup d’œil · {totalMatchingCapabilities} capacité
              {totalMatchingCapabilities > 1 ? 's' : ''}
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed max-w-4xl">
              Nexus pilote la création et la maintenance de serveurs Minecraft
              et FiveM, l’installation automatique de Pterodactyl et 8 stacks
              Linux sur vos VPS, la gestion du Service Client par IA, le suivi
              statistique et commercial de votre entreprise d’hébergement, la
              Passerelle API multi-domaines ainsi que l’audit de complétude et
              la traçabilité complète dans un fichier .log.
            </p>
          </section>

          {totalMatchingCapabilities === 0 ? (
            <div className="bg-[#111827] border border-white/8 rounded-xl p-8 text-center text-xs text-slate-400">
              Aucune capacité ne correspond à « {query} ».
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredDomains.map((domain) => {
                const items = filteredCapabilitiesByDomain.get(domain.id) ?? [];
                if (items.length === 0) return null;
                return (
                  <section
                    key={domain.id}
                    className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden flex flex-col"
                  >
                    <div className="px-5 py-4 border-b border-white/8 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-display text-base font-semibold text-slate-100">
                          {domain.name}
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {domain.shortTagline}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigateTab(domain.defaultTab)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1BD96A] hover:underline whitespace-nowrap shrink-0"
                      >
                        <span>Ouvrir</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>

                    <ul className="divide-y divide-white/6 flex-1">
                      {items.map((cap) => {
                        const upd = updateMap.get(cap.sinceUpdateId);
                        return (
                          <li
                            key={cap.id}
                            className="px-5 py-3 flex items-start justify-between gap-3 hover:bg-white/2 transition-colors"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="text-xs font-semibold text-slate-100">
                                {cap.title}
                              </div>
                              <p className="text-xs text-slate-400 leading-relaxed">
                                {cap.shortSummary}
                              </p>
                              {upd && (
                                <div className="text-[11px] font-mono text-slate-500 tabular-nums pt-0.5">
                                  Édition {upd.editionNumber} ·{' '}
                                  {formatFrenchDate(upd.date)}
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => onNavigateTab(cap.targetTab)}
                              className="px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                            >
                              {cap.actionLabel}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODE 2: VERSION DETAILLEE (EN LONG) */}
      {viewMode === 'detailed' && (
        <div className="space-y-6">
          {totalMatchingCapabilities === 0 ? (
            <div className="bg-[#111827] border border-white/8 rounded-xl p-8 text-center text-xs text-slate-400">
              Aucune fiche détaillée ne correspond à « {query} ».
            </div>
          ) : (
            filteredDomains.map((domain) => {
              const items = filteredCapabilitiesByDomain.get(domain.id) ?? [];
              if (items.length === 0) return null;
              return (
                <section
                  key={domain.id}
                  className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden"
                >
                  <div className="px-6 py-5 border-b border-white/8 bg-[#0E1420] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="font-display text-lg font-semibold text-slate-100">
                        {domain.name}
                      </h2>
                      <span className="text-xs font-mono text-slate-400 tabular-nums">
                        {items.length} capacité{items.length > 1 ? 's' : ''} détaillée
                        {items.length > 1 ? 's' : ''}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-4xl">
                      {domain.longOverview}
                    </p>
                  </div>

                  <div className="divide-y divide-white/8">
                    {items.map((cap) => {
                      const upd = updateMap.get(cap.sinceUpdateId);
                      return (
                        <article
                          key={cap.id}
                          className="p-6 space-y-3 hover:bg-white/2 transition-colors"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <h3 className="font-display text-base font-semibold text-slate-100">
                                {cap.title}
                              </h3>
                              <div className="text-xs font-mono text-slate-400 tabular-nums">
                                {upd
                                  ? `Introduit dans Édition ${upd.editionNumber} · ${formatFrenchDate(upd.date)}`
                                  : 'Socle Nexus'}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => onNavigateTab(cap.targetTab)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md transition-colors whitespace-nowrap shrink-0"
                            >
                              <span>{cap.actionLabel}</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed max-w-4xl">
                            {cap.longDescription}
                          </p>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                            <div className="space-y-1">
                              <div className="text-[11px] font-medium text-slate-400">
                                Actions concrètes effectuées par Nexus
                              </div>
                              <ul className="space-y-1 text-xs text-slate-300">
                                {cap.concreteActions.map((action) => (
                                  <li key={action}>· {action}</li>
                                ))}
                              </ul>
                            </div>

                            {cap.apiEndpoints && cap.apiEndpoints.length > 0 && (
                              <div className="space-y-1">
                                <div className="text-[11px] font-medium text-slate-400">
                                  Routes serveur associées
                                </div>
                                <ul className="space-y-1 text-xs font-mono text-[#1BD96A]">
                                  {cap.apiEndpoints.map((ep) => (
                                    <li key={ep}>{ep}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      )}

      {/* MODE 3: JOURNAL DES MISES A JOUR */}
      {viewMode === 'updates' && (
        <div className="space-y-4">
          {filteredUpdates.length === 0 ? (
            <div className="bg-[#111827] border border-white/8 rounded-xl p-8 text-center text-xs text-slate-400">
              Aucune mise à jour ne correspond à « {query} ».
            </div>
          ) : (
            filteredUpdates.map((upd, idx) => (
              <article
                key={upd.id}
                className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-white/8 pb-4">
                  <div className="space-y-1">
                    <div className="text-xs font-mono text-[#1BD96A] tabular-nums">
                      Édition {String(upd.editionNumber).padStart(2, '0')} ·{' '}
                      {formatFrenchDate(upd.date)}
                      {idx === 0 ? ' · Dernière mise à jour' : ''}
                    </div>
                    <h2 className="font-display text-lg font-semibold text-slate-50">
                      {upd.title}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigateTab(upd.highlightTab)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-100 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{upd.highlightLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#1BD96A]" />
                  </button>
                </div>

                {/* Short summary + long explanation */}
                <div className="space-y-3">
                  <div>
                    <div className="text-[11px] font-medium text-slate-400 mb-1">
                      Résumé de la mise à jour
                    </div>
                    <p className="text-xs sm:text-sm font-medium text-slate-100 leading-relaxed">
                      {upd.shortSummary}
                    </p>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-slate-400 mb-1">
                      Version détaillée (en long)
                    </div>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-4xl">
                      {upd.longOverview}
                    </p>
                  </div>
                </div>

                {/* Detailed additions */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-white/8">
                  {upd.detailedChanges.map((change) => (
                    <div
                      key={change.title}
                      className="bg-[#0B0F17] border border-white/8 rounded-lg p-3.5 space-y-1"
                    >
                      <div className="text-xs font-semibold text-slate-100">
                        {change.title}
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {change.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </article>
            ))
          )}
        </div>
      )}
    </div>
  );
}
