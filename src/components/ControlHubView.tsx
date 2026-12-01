import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  BarChart3,
  BookOpen,
  Boxes,
  Car,
  ChevronRight,
  CornerDownLeft,
  FileCode2,
  Folder,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  KeyRound,
  Layers,
  LifeBuoy,
  Plus,
  ScrollText,
  Search,
  ServerCog,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  CompletenessReport,
  EnterpriseStatsOverview,
  FiveMBlueprint,
  PterodactylConnectionState,
  ServerBlueprint,
  SupportTicket,
  WorkspaceTab,
} from '../types/craftpilot';
import {
  CONTROL_MODULES,
  getFolderBreadcrumbChain,
  type ControlFolderDefinition,
  type ControlModuleDefinition,
  type PlannedModuleIdea,
} from '../modules/registry';
import {
  searchNexusSmart,
  type SmartSearchResult,
} from '../utils/smartSearch';
import { adminFetch } from '../utils/adminAuth';

interface ControlHubViewProps {
  folders: ControlFolderDefinition[];
  currentFolderId: string | null;
  onSelectFolder: (folderId: string | null) => void;
  enabledModuleIds: string[];
  plannedIdeas: PlannedModuleIdea[];
  blueprints: ServerBlueprint[];
  activeBlueprint: ServerBlueprint | null;
  fivemBlueprints: FiveMBlueprint[];
  activeFiveMBlueprint: FiveMBlueprint | null;
  pterodactyl: PterodactylConnectionState;
  adminUsername?: string;
  onSelectTab: (tab: WorkspaceTab) => void;
  onSelectBlueprintAndOpen: (id: string, tab: WorkspaceTab) => void;
  onDeleteBlueprint?: (id: string) => void;
  onSelectFiveMAndOpen: (id: string, tab: WorkspaceTab) => void;
  onDeleteFiveMBlueprint?: (id: string) => void;
  onNewMinecraftServer: () => void;
  onNewFiveMServer: () => void;
  onOpenConnectModal: () => void;
}

const MODULE_ICONS: Record<string, typeof Boxes> = {
  'mc-modpacks': Boxes,
  'mc-console': Terminal,
  'fivem-architect': Car,
  'fivem-catalog': FolderKanban,
  'fivem-files': FileCode2,
  'fivem-console': Terminal,
  'nexus-inventory': Layers,
  'mc-modrinth': FolderKanban,
  'mc-files': FileCode2,
  'ptero-auto-install': ServerCog,
  'ai-assistant': Sparkles,
  'nexus-support': LifeBuoy,
  'nexus-api-gateway': KeyRound,
  'nexus-stats': BarChart3,
  'nexus-completeness': ShieldCheck,
  'nexus-capabilities': BookOpen,
  'nexus-audit-logs': ScrollText,
  'nexus-admin-account': UserCheck,
  'modules-manager': SlidersHorizontal,
};

export function ControlHubView({
  folders,
  currentFolderId,
  onSelectFolder,
  enabledModuleIds,
  plannedIdeas,
  blueprints,
  activeBlueprint,
  fivemBlueprints,
  activeFiveMBlueprint,
  pterodactyl,
  adminUsername,
  onSelectTab,
  onSelectBlueprintAndOpen,
  onDeleteBlueprint,
  onSelectFiveMAndOpen,
  onDeleteFiveMBlueprint,
  onNewMinecraftServer,
  onNewFiveMServer,
  onOpenConnectModal,
}: ControlHubViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [liveOverview, setLiveOverview] = useState<{
    completenessScore: number | null;
    missingCritical: number;
    missingTotal: number;
    openTickets: number;
    urgentTickets: number;
    onlineServers: number;
    totalServers: number;
    gatewayPct: number;
  }>({
    completenessScore: null,
    missingCritical: 0,
    missingTotal: 0,
    openTickets: 0,
    urgentTickets: 0,
    onlineServers: 0,
    totalServers: 0,
    gatewayPct: 100,
  });

  useEffect(() => {
    let active = true;
    async function loadLiveSummary() {
      try {
        const [compRes, tickRes, statsRes] = await Promise.all([
          adminFetch('/api/completeness'),
          adminFetch('/api/support/tickets'),
          adminFetch('/api/stats'),
        ]);
        let completenessScore: number | null = null;
        let missingCritical = 0;
        let missingTotal = 0;
        let openTickets = 0;
        let urgentTickets = 0;
        let onlineServers = 0;
        let totalServers = 0;
        let gatewayPct = 100;

        if (compRes.ok) {
          const report = (await compRes.json()) as CompletenessReport;
          completenessScore = report.scorePct;
          missingCritical = report.criticalCount;
          missingTotal = report.items.length;
        }
        if (tickRes.ok) {
          const data = (await tickRes.json()) as { tickets?: SupportTicket[] };
          const open = (data.tickets ?? []).filter((t) => t.status !== 'resolu');
          openTickets = open.length;
          urgentTickets = open.filter(
            (t) => t.priority === 'urgente' || t.priority === 'haute'
          ).length;
        }
        if (statsRes.ok) {
          const stats = (await statsRes.json()) as EnterpriseStatsOverview;
          onlineServers = stats.kpis.onlineOrReadyCount;
          totalServers = stats.kpis.totalManagedServers;
          gatewayPct = stats.kpis.gatewayResolvedPct;
        }

        if (active) {
          setLiveOverview({
            completenessScore,
            missingCritical,
            missingTotal,
            openTickets,
            urgentTickets,
            onlineServers,
            totalServers,
            gatewayPct,
          });
        }
      } catch {
        // Keep silent fallback if background summary fails
      }
    }
    void loadLiveSummary();
    return () => {
      active = false;
    };
  }, [blueprints.length, fivemBlueprints.length]);

  useEffect(() => {
    function handleGlobalSlash(e: KeyboardEvent) {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener('keydown', handleGlobalSlash);
    return () => window.removeEventListener('keydown', handleGlobalSlash);
  }, []);

  const enabledSet = useMemo(
    () => new Set(enabledModuleIds),
    [enabledModuleIds]
  );

  const breadcrumbChain = useMemo(
    () => getFolderBreadcrumbChain(folders, currentFolderId),
    [folders, currentFolderId]
  );

  const currentFolder =
    breadcrumbChain.length > 0
      ? breadcrumbChain[breadcrumbChain.length - 1]
      : null;

  const isMinecraftContext =
    currentFolder?.id === 'server-creation-minecraft' ||
    currentFolder?.id === 'server-creation';
  const isFiveMContext = currentFolder?.id === 'server-creation-fivem';

  const query = searchQuery.trim();

  const smartResults = useMemo(
    () =>
      searchNexusSmart({
        query,
        folders,
        modules: CONTROL_MODULES,
        enabledModuleIds,
        blueprints,
        fivemBlueprints,
        limit: 6,
      }),
    [query, folders, enabledModuleIds, blueprints, fivemBlueprints]
  );

  function executeSearchResult(result: SmartSearchResult) {
    setSearchQuery('');
    if (result.specialAction === 'new_minecraft_server') {
      onNewMinecraftServer();
      return;
    }
    if (result.specialAction === 'new_fivem_server') {
      onNewFiveMServer();
      return;
    }
    if (result.specialAction === 'open_connect_modal') {
      onOpenConnectModal();
      return;
    }
    if (result.blueprintId) {
      if (result.blueprintId.startsWith('fivem-')) {
        onSelectFiveMAndOpen(
          result.blueprintId,
          result.targetTab ?? 'fivem-architect'
        );
      } else {
        onSelectBlueprintAndOpen(
          result.blueprintId,
          result.targetTab ?? 'architect'
        );
      }
      return;
    }
    if (result.targetFolderId !== undefined) {
      onSelectFolder(result.targetFolderId);
      return;
    }
    if (result.targetTab) {
      onSelectTab(result.targetTab);
    }
  }

  const visibleFolders = useMemo(() => {
    return folders.filter((f) => (f.parentId ?? null) === currentFolderId);
  }, [folders, currentFolderId]);

  const visibleModules = useMemo(() => {
    if (!currentFolderId) return [];
    return CONTROL_MODULES.filter(
      (mod) => enabledSet.has(mod.id) && mod.folderId === currentFolderId
    );
  }, [enabledSet, currentFolderId]);

  const folderIdeas = useMemo(() => {
    if (!currentFolderId) return [];
    return plannedIdeas.filter((idea) => idea.folderId === currentFolderId);
  }, [plannedIdeas, currentFolderId]);

  const quickShortcuts = useMemo(
    () => [
      {
        id: 'nexus-stats',
        title: 'Statistiques Entreprise',
        detail: `${liveOverview.totalServers} machines · Parc & Revenus`,
        tab: 'stats' as WorkspaceTab,
        icon: BarChart3,
      },
      {
        id: 'nexus-support',
        title: 'Service Client IA',
        detail: `${liveOverview.openTickets} ticket${liveOverview.openTickets > 1 ? 's' : ''} ouvert${liveOverview.openTickets > 1 ? 's' : ''}`,
        tab: 'support' as WorkspaceTab,
        icon: LifeBuoy,
      },
      {
        id: 'nexus-completeness',
        title: 'Infos Manquantes',
        detail:
          liveOverview.completenessScore !== null
            ? `${liveOverview.completenessScore}% complet · ${liveOverview.missingTotal} alerte${liveOverview.missingTotal > 1 ? 's' : ''}`
            : 'Audit & auto-fix 1 clic',
        tab: 'completeness' as WorkspaceTab,
        icon: ShieldCheck,
      },
      {
        id: 'ai-assistant',
        title: 'Bot Contrôle Nexus',
        detail: 'Copilote temps réel IA',
        tab: 'assistant' as WorkspaceTab,
        icon: Sparkles,
      },
      {
        id: 'ptero-auto-install',
        title: 'Auto-Install VPS & Stacks',
        detail: 'Ptero, Docker, Nginx, DB',
        tab: 'ptero-provision' as WorkspaceTab,
        icon: ServerCog,
      },
      {
        id: 'nexus-inventory',
        title: 'Projets & Machines',
        detail: `${blueprints.length + fivemBlueprints.length} projet${blueprints.length + fivemBlueprints.length > 1 ? 's' : ''} · @${adminUsername || 'admin'}`,
        tab: 'inventory' as WorkspaceTab,
        icon: Layers,
      },
    ],
    [
      blueprints.length,
      fivemBlueprints.length,
      adminUsername,
      liveOverview.completenessScore,
      liveOverview.missingTotal,
      liveOverview.openTickets,
      liveOverview.totalServers,
    ]
  );

  function getFolderStats(folder: ControlFolderDefinition): string {
    const subFoldersCount = folders.filter(
      (f) => (f.parentId ?? null) === folder.id
    ).length;
    const toolsCount = CONTROL_MODULES.filter(
      (m) => m.folderId === folder.id && enabledSet.has(m.id)
    ).length;
    const ideasCount = plannedIdeas.filter(
      (i) => i.folderId === folder.id
    ).length;
    const parts: string[] = [];
    if (subFoldersCount > 0) {
      parts.push(
        `${subFoldersCount} sous-dossier${subFoldersCount > 1 ? 's' : ''}`
      );
    }
    if (toolsCount > 0) {
      parts.push(`${toolsCount} outil${toolsCount > 1 ? 's' : ''}`);
    }
    if (folder.id === 'server-creation-minecraft') {
      parts.push(
        `${blueprints.length} serveur${blueprints.length > 1 ? 's' : ''}`
      );
    }
    if (folder.id === 'server-creation-fivem') {
      parts.push(
        `${fivemBlueprints.length} serveur${fivemBlueprints.length > 1 ? 's' : ''}`
      );
    }
    if (ideasCount > 0) {
      parts.push(`${ideasCount} prévu${ideasCount > 1 ? 's' : ''}`);
    }
    return parts.length > 0 ? parts.join(' · ') : 'Dossier vide';
  }

  function getModuleContextLine(mod: ControlModuleDefinition): string {
    if (mod.id === 'mc-modpacks') {
      return `${blueprints.length} projet${blueprints.length > 1 ? 's' : ''} enregistré${blueprints.length > 1 ? 's' : ''}`;
    }
    if (mod.id === 'mc-console') {
      return pterodactyl.mode === 'live'
        ? `Panel connecté · ${pterodactyl.powerState}`
        : `Test personnel (@${adminUsername || 'admin'}) · ${pterodactyl.powerState}`;
    }
    if (mod.id === 'fivem-architect') {
      return `${fivemBlueprints.length} projet${fivemBlueprints.length > 1 ? 's' : ''} FiveM`;
    }
    if (mod.id === 'fivem-catalog') {
      return activeFiveMBlueprint
        ? `${activeFiveMBlueprint.resources.length} ressources actives`
        : 'Catalogue FiveM & GitHub API';
    }
    if (mod.id === 'fivem-files') {
      return activeFiveMBlueprint
        ? `${activeFiveMBlueprint.files.length} fichiers prêts`
        : 'server.cfg, SQL & Typo';
    }
    if (mod.id === 'fivem-console') {
      return pterodactyl.mode === 'live'
        ? `Panel connecté · ${pterodactyl.powerState}`
        : `Test personnel (@${adminUsername || 'admin'}) · ${pterodactyl.powerState}`;
    }
    if (mod.id === 'nexus-inventory') {
      const totalProj = blueprints.length + fivemBlueprints.length;
      return `${totalProj} projet${totalProj > 1 ? 's' : ''} · Machines & API`;
    }
    if (mod.id === 'nexus-stats') {
      return 'Entreprise, revenus & parc serveurs';
    }
    if (mod.id === 'mc-files') {
      return activeBlueprint
        ? `${activeBlueprint.files.length} fichiers prêts`
        : 'Sélectionnez ou créez un serveur';
    }
    if (mod.id === 'mc-modrinth') {
      return activeBlueprint
        ? `${activeBlueprint.packages.length} paquets installables`
        : 'Accès direct Modrinth API v2';
    }
    if (mod.id === 'ptero-auto-install') {
      return 'Pterodactyl, Docker, Nginx, DB, Firewall & Sonde';
    }
    if (mod.id === 'ai-assistant') {
      return activeBlueprint
        ? `Copilote actif · ${activeBlueprint.name}`
        : 'Bot connecté au parc, SAV & audit';
    }
    if (mod.id === 'nexus-support') {
      return `${liveOverview.openTickets} ticket${liveOverview.openTickets > 1 ? 's' : ''} ouvert${liveOverview.openTickets > 1 ? 's' : ''} · Triage IA`;
    }
    if (mod.id === 'nexus-completeness') {
      return liveOverview.completenessScore !== null
        ? `${liveOverview.completenessScore}% complet · ${liveOverview.missingTotal} point${liveOverview.missingTotal > 1 ? 's' : ''}`
        : 'Audit complet & réparation 1 clic';
    }
    if (mod.id === 'nexus-capabilities') {
      return 'Version résumée, version longue & mises à jour';
    }
    if (mod.id === 'nexus-api-gateway') {
      return 'Clés par domaine · API Entreprise v1';
    }
    if (mod.id === 'nexus-audit-logs') {
      return 'Fichier nexus-audit.log';
    }
    if (mod.id === 'nexus-admin-account') {
      return `Session @${adminUsername || 'admin'}`;
    }
    return `${folders.length} dossiers · ${enabledModuleIds.length} outils`;
  }

  const topSmartMatch = smartResults[0] ?? null;
  const secondaryMatches = smartResults.slice(1);

  return (
    <div className="space-y-6">
      {/* Compact Workspace Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-white/8">
        <div className="space-y-1">
          <h1 className="font-display text-xl lg:text-2xl font-semibold tracking-tight text-slate-50 text-balance">
            {currentFolder
              ? currentFolder.name
              : 'Centre de contrôle Nexus'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
            {currentFolder
              ? currentFolder.description
              : 'Tapez ce que vous voulez faire ci-dessous ou ouvrez directement un raccourci ou une catégorie.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isFiveMContext ? (
            <button
              type="button"
              onClick={onNewFiveMServer}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nouveau serveur FiveM</span>
            </button>
          ) : isMinecraftContext ? (
            <button
              type="button"
              onClick={onNewMinecraftServer}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nouveau serveur Minecraft</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onNewMinecraftServer}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Créer un serveur</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectTab('modules')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A]"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#1BD96A]" />
            <span>Organiser les dossiers</span>
          </button>
        </div>
      </header>

      {/* Intelligent Intent Search Bar Above Categories */}
      <section
        aria-label="Recherche intelligente Nexus"
        className="bg-[#111827] border border-white/10 rounded-xl p-3 sm:p-4 space-y-3"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (topSmartMatch) {
              executeSearchResult(topSmartMatch);
            }
          }}
          className="flex flex-col sm:flex-row sm:items-center gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#1BD96A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder='Recherche intelligente (ex: "installer ptero vps", "mdp", "stats entreprise", "pack zip mods", "reparer crash")...'
              aria-label="Recherche intelligente d'action, page, bouton ou projet"
              className="w-full pl-10 pr-24 py-2.5 text-xs sm:text-sm bg-[#0B0F17] border border-white/10 focus:border-[#1BD96A] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
              {query ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Effacer la recherche"
                  className="p-1 text-slate-400 hover:text-slate-200 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-white/5 border border-white/10 rounded">
                  /
                </kbd>
              )}
            </div>
          </div>

          {topSmartMatch && (
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>Ouvrir le meilleur résultat</span>
              <CornerDownLeft className="w-3.5 h-3.5" />
            </button>
          )}
        </form>

        {/* Intelligent Ranked Intent Results */}
        {query && (
          <div className="space-y-2.5 pt-1 border-t border-white/8">
            {topSmartMatch ? (
              <>
                <button
                  type="button"
                  onClick={() => executeSearchResult(topSmartMatch)}
                  className="w-full text-left bg-[#0B0F17] hover:bg-[#161F30] border border-[#1BD96A]/45 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-semibold text-[#1BD96A]">
                        Meilleure correspondance · Entrée pour ouvrir
                      </span>
                      <span className="text-slate-500">·</span>
                      <span className="font-mono text-slate-400">
                        {topSmartMatch.breadcrumb}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-100">
                      {topSmartMatch.title}
                    </div>
                    <div className="text-xs text-slate-400">
                      {topSmartMatch.subtitle}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {topSmartMatch.matchReason}
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1BD96A] shrink-0">
                    <span>Ouvrir</span>
                    <ArrowRight className="w-4 h-4" />
                  </div>
                </button>

                {secondaryMatches.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400 px-0.5">
                      Autres correspondances proches ({secondaryMatches.length})
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                      {secondaryMatches.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => executeSearchResult(item)}
                          className="text-left bg-[#0B0F17] hover:bg-[#161F30] border border-white/8 hover:border-white/20 rounded-lg px-3 py-2.5 flex items-center justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="text-[10px] font-mono text-slate-400 truncate">
                              {item.kindLabel} · {item.breadcrumb}
                            </div>
                            <div className="text-xs font-medium text-slate-100 truncate mt-0.5">
                              {item.title}
                            </div>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="text-xs text-slate-400 py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Aucune page ou bouton exact détecté pour « {query} ». Essayez
                  un mot-clé comme{' '}
                  <button
                    type="button"
                    onClick={() => setSearchQuery('stats entreprise')}
                    className="text-[#1BD96A] hover:underline"
                  >
                    stats entreprise
                  </button>
                  ,{' '}
                  <button
                    type="button"
                    onClick={() => setSearchQuery('installer ptero vps')}
                    className="text-[#1BD96A] hover:underline"
                  >
                    installer ptero vps
                  </button>{' '}
                  ou{' '}
                  <button
                    type="button"
                    onClick={() => setSearchQuery('mdp')}
                    className="text-[#1BD96A] hover:underline"
                  >
                    mdp
                  </button>
                  .
                </span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-slate-300 hover:text-slate-100 underline"
                >
                  Réinitialiser
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Live Enterprise Control Strip + Quick Launch (Root View Only) */}
      {!currentFolder && (
        <>
          <section
            aria-label="État opérationnel de l’entreprise"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
          >
            <button
              type="button"
              onClick={() => onSelectTab('completeness')}
              className="bg-[#111827] hover:bg-[#161F30] border border-white/8 hover:border-[#1BD96A]/45 rounded-xl p-4 text-left transition-colors"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>Complétude Système</span>
                <ShieldCheck className="w-4 h-4 text-[#1BD96A] shrink-0" />
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold text-slate-50 tabular-nums">
                {liveOverview.completenessScore !== null
                  ? `${liveOverview.completenessScore}%`
                  : '—'}
              </div>
              <div className="mt-1 text-xs text-slate-400 tabular-nums">
                {liveOverview.missingTotal > 0
                  ? `${liveOverview.missingTotal} élément${liveOverview.missingTotal > 1 ? 's' : ''} manquant${liveOverview.missingTotal > 1 ? 's' : ''}${
                      liveOverview.missingCritical > 0
                        ? ` (${liveOverview.missingCritical} critique${liveOverview.missingCritical > 1 ? 's' : ''})`
                        : ''
                    }`
                  : 'Tous les contrôles sont conformes'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('support')}
              className="bg-[#111827] hover:bg-[#161F30] border border-white/8 hover:border-[#1BD96A]/45 rounded-xl p-4 text-left transition-colors"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>Service Client (SAV)</span>
                <LifeBuoy className="w-4 h-4 text-[#1BD96A] shrink-0" />
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold text-slate-50 tabular-nums">
                {liveOverview.openTickets}
              </div>
              <div className="mt-1 text-xs text-slate-400 tabular-nums">
                {liveOverview.urgentTickets > 0
                  ? `${liveOverview.urgentTickets} priorité haute / urgente`
                  : 'Tickets ouverts · Triage IA actif'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('stats')}
              className="bg-[#111827] hover:bg-[#161F30] border border-white/8 hover:border-[#1BD96A]/45 rounded-xl p-4 text-left transition-colors"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>Parc Serveurs &amp; VPS</span>
                <BarChart3 className="w-4 h-4 text-[#1BD96A] shrink-0" />
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold text-slate-50 tabular-nums">
                {liveOverview.onlineServers} / {liveOverview.totalServers}
              </div>
              <div className="mt-1 text-xs text-slate-400 tabular-nums">
                En ligne / prêts · Passerelle {liveOverview.gatewayPct}%
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('assistant')}
              className="bg-[#111827] hover:bg-[#161F30] border border-white/8 hover:border-[#1BD96A]/45 rounded-xl p-4 text-left transition-colors"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>Bot Contrôle Nexus</span>
                <Sparkles className="w-4 h-4 text-[#1BD96A] shrink-0" />
              </div>
              <div className="mt-2 text-base font-semibold text-slate-50">
                Copilote Temps Réel
              </div>
              <div className="mt-1 text-xs text-[#1BD96A]">
                Ouvrir le bot &amp; actions directes
              </div>
            </button>
          </section>

          <section className="space-y-2.5">
            <div className="text-xs font-medium text-slate-400 px-0.5">
              Accès directs les plus utilisés
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {quickShortcuts.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTab(item.tab)}
                    className="bg-[#111827] hover:bg-[#161F30] border border-white/8 hover:border-[#1BD96A]/45 rounded-xl px-3.5 py-3 flex items-center justify-between gap-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#1BD96A]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#0B0F17] border border-white/10 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-[#1BD96A]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {item.title}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate tabular-nums mt-0.5">
                          {item.detail}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}

      {/* Breadcrumb Navigation */}
      <div className="bg-[#111827] border border-white/8 rounded-xl p-2.5 flex flex-wrap items-center gap-2">
        {currentFolder && (
          <button
            type="button"
            onClick={() => onSelectFolder(currentFolder.parentId ?? null)}
            title="Revenir au dossier parent"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#0B0F17] hover:bg-white/6 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowUp className="w-3.5 h-3.5" />
            <span>Parent</span>
          </button>
        )}

        <nav
          aria-label="Chemin du dossier"
          className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-[#0B0F17] border border-white/8 rounded-md text-xs min-w-0 flex-1"
        >
          <button
            type="button"
            onClick={() => onSelectFolder(null)}
            className={`inline-flex items-center gap-1.5 font-medium transition-colors whitespace-nowrap shrink-0 ${
              !currentFolder
                ? 'text-[#1BD96A]'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Racine Nexus</span>
          </button>

          {breadcrumbChain.map((crumb, idx) => {
            const isLast = idx === breadcrumbChain.length - 1;
            return (
              <Fragment key={crumb.id}>
                <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <button
                  type="button"
                  onClick={() => onSelectFolder(crumb.id)}
                  className={`font-medium transition-colors truncate ${
                    isLast
                      ? 'text-slate-100'
                      : 'text-slate-300 hover:text-slate-100'
                  }`}
                >
                  {crumb.name}
                </button>
              </Fragment>
            );
          })}
        </nav>
      </div>

      {/* Categories / Folders Grid */}
      {visibleFolders.length > 0 && (
        <section className="space-y-3">
          <div className="text-xs font-medium text-slate-400 px-0.5">
            {currentFolder
              ? `Sous-dossiers (${visibleFolders.length})`
              : `Catégories principales (${visibleFolders.length})`}
          </div>
          <div
            className={`grid grid-cols-1 gap-4 ${
              !currentFolder
                ? 'md:grid-cols-2'
                : 'md:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {visibleFolders.map((folder) => {
              const subFolders = folders.filter(
                (f) => (f.parentId ?? null) === folder.id
              );
              const directTools = CONTROL_MODULES.filter(
                (m) => m.folderId === folder.id && enabledSet.has(m.id)
              );

              return (
                <div
                  key={folder.id}
                  onClick={() => onSelectFolder(folder.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectFolder(folder.id);
                    }
                  }}
                  className="bg-[#111827] border border-white/8 hover:border-[#1BD96A]/45 rounded-xl p-5 flex flex-col justify-between gap-4 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[#1BD96A]"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-[#161F30] border border-white/10 flex items-center justify-center shrink-0">
                          <Folder className="w-5 h-5 text-[#1BD96A]" />
                        </div>
                        <div className="min-w-0">
                          <h2 className="font-display text-base font-semibold text-slate-100 truncate">
                            {folder.name}
                          </h2>
                          <div className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                            {getFolderStats(folder)}
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">
                      {folder.description}
                    </p>

                    {(subFolders.length > 0 || directTools.length > 0) && (
                      <div className="pt-2 border-t border-white/8 space-y-1.5">
                        {subFolders.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectFolder(sub.id);
                            }}
                            className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] hover:bg-[#161F30] border border-white/8 hover:border-[#1BD96A]/35 flex items-center justify-between gap-2 text-xs text-slate-100 transition-colors"
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <FolderOpen className="w-3.5 h-3.5 text-[#1BD96A] shrink-0" />
                              <span className="font-medium truncate">
                                Dossier {sub.name}
                              </span>
                            </span>
                            <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                              {sub.id === 'server-creation-minecraft'
                                ? `${blueprints.length} srv`
                                : sub.id === 'server-creation-fivem'
                                  ? `${fivemBlueprints.length} srv`
                                  : 'Ouvrir'}
                            </span>
                          </button>
                        ))}

                        {directTools.map((tool) => {
                          const Icon = MODULE_ICONS[tool.id] ?? Boxes;
                          return (
                            <button
                              key={tool.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectTab(tool.targetTab);
                              }}
                              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] hover:bg-[#161F30] border border-white/8 hover:border-white/20 flex items-center justify-between gap-2 text-xs text-slate-200 transition-colors"
                            >
                              <span className="inline-flex items-center gap-2 min-w-0">
                                <Icon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="truncate">{tool.title}</span>
                              </span>
                              <ArrowRight className="w-3 h-3 text-slate-500 shrink-0" />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs font-medium text-[#1BD96A] pt-1">
                    <span>Ouvrir le dossier</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Direct Tools inside the Open Folder */}
      {currentFolder && (
        <section className="space-y-3">
          {visibleModules.length > 0 && (
            <>
              <div className="text-xs font-medium text-slate-400 px-0.5">
                Outils dans ce dossier ({visibleModules.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visibleModules.map((mod) => {
                  const Icon = MODULE_ICONS[mod.id] ?? Boxes;
                  return (
                    <article
                      key={mod.id}
                      className="bg-[#111827] border border-white/8 hover:border-white/20 rounded-xl p-5 flex flex-col justify-between gap-5 transition-colors"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-[#161F30] border border-white/10 flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4 text-[#1BD96A]" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs text-slate-400 truncate">
                              {getModuleContextLine(mod)}
                            </div>
                            <h3 className="font-display text-base font-semibold text-slate-100 leading-snug mt-0.5">
                              {mod.title}
                            </h3>
                          </div>
                        </div>

                        <p className="text-xs text-slate-300 leading-relaxed">
                          {mod.summary}
                        </p>

                        <ul className="space-y-1 pt-3 border-t border-white/8 text-xs text-slate-400">
                          {mod.capabilities.map((cap) => (
                            <li key={cap}>· {cap}</li>
                          ))}
                        </ul>
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectTab(mod.targetTab)}
                        className={`w-full inline-flex items-center justify-between px-4 py-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A] ${
                          mod.featured
                            ? 'text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874]'
                            : 'text-slate-100 bg-white/5 hover:bg-white/10 border border-white/10'
                        }`}
                      >
                        <span>{mod.actionLabel}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </article>
                  );
                })}
              </div>
            </>
          )}

          {folderIdeas.length > 0 && (
            <div className="pt-2 space-y-3">
              <div className="flex items-center justify-between px-0.5">
                <div className="text-xs font-medium text-slate-400">
                  Capacités prévues dans ce dossier ({folderIdeas.length})
                </div>
                <button
                  type="button"
                  onClick={() => onSelectTab('modules')}
                  className="text-xs text-[#1BD96A] hover:underline"
                >
                  Gérer la liste
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {folderIdeas.map((idea) => (
                  <div
                    key={idea.id}
                    className="bg-[#111827] border border-white/8 rounded-xl p-4 space-y-1.5"
                  >
                    <div className="text-[11px] font-mono text-slate-400">
                      À venir · Priorité {idea.priority}
                    </div>
                    <div className="text-sm font-semibold text-slate-100">
                      {idea.title}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {idea.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {visibleFolders.length === 0 &&
            visibleModules.length === 0 &&
            folderIdeas.length === 0 && (
              <div className="bg-[#111827] border border-white/8 rounded-xl p-8 text-center space-y-3">
                <FolderOpen className="w-8 h-8 text-slate-500 mx-auto" />
                <div className="text-sm font-medium text-slate-200">
                  Ce dossier ne contient pas encore d’outil actif
                </div>
                <p className="text-xs text-slate-400">
                  Ajoutez de futures capacités Nexus dans ce dossier ou revenez au
                  dossier parent.
                </p>
                <div className="pt-1 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectTab('modules')}
                    className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Ajouter une capacité ici
                  </button>
                </div>
              </div>
            )}
        </section>
      )}

      {/* Saved Servers ONLY inside the Minecraft category */}
      {currentFolder?.id === 'server-creation-minecraft' && (
        <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-white/8 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Serveurs Minecraft ({blueprints.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Ouvrez un serveur Minecraft existant pour le modifier avec Nexus
                ou le déployer sur Pterodactyl.
              </p>
            </div>
            <button
              type="button"
              onClick={onNewMinecraftServer}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nouveau serveur</span>
            </button>
          </div>

          {blueprints.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <div className="text-sm font-medium text-slate-200">
                Aucun serveur Minecraft enregistré
              </div>
              <p className="text-xs text-slate-400">
                Lancez l’architecte Nexus pour générer votre premier serveur ou
                modpack compatible.
              </p>
              <button
                type="button"
                onClick={onNewMinecraftServer}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Créer un serveur Minecraft</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                    <th className="py-2.5 px-6">Nom du serveur</th>
                    <th className="py-2.5 px-4">Moteur &amp; Version</th>
                    <th className="py-2.5 px-4 text-right">Paquets</th>
                    <th className="py-2.5 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6 text-xs">
                  {blueprints.map((bp) => (
                    <tr
                      key={bp.id}
                      className="hover:bg-white/3 transition-colors"
                    >
                      <td className="py-3 px-6">
                        <div className="font-medium text-slate-100">
                          {bp.name}
                        </div>
                        <div className="text-slate-400 truncate max-w-md mt-0.5">
                          {bp.summary}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                        {bp.loader} · {bp.mcVersion} · Java {bp.javaVersion}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300 text-right whitespace-nowrap tabular-nums">
                        {bp.packages.length}
                      </td>
                      <td className="py-3 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onSelectBlueprintAndOpen(bp.id, 'architect')
                            }
                            className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            Éditer
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectBlueprintAndOpen(bp.id, 'console')
                            }
                            className="px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            Déployer
                          </button>
                          {onDeleteBlueprint && (
                            <button
                              type="button"
                              onClick={() => onDeleteBlueprint(bp.id)}
                              aria-label={`Supprimer ${bp.name}`}
                              className="p-1.5 text-slate-400 hover:text-red-400 bg-white/5 hover:bg-red-500/10 border border-white/10 rounded-md transition-colors shrink-0"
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
          )}
        </section>
      )}

      {/* Saved Servers ONLY inside the FiveM category */}
      {currentFolder?.id === 'server-creation-fivem' && (
        <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-white/8 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Serveurs FiveM ({fivemBlueprints.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Ouvrez un serveur FiveM existant pour modifier ses ressources,
                sa config server.cfg ou le déployer sur Pterodactyl.
              </p>
            </div>
            <button
              type="button"
              onClick={onNewFiveMServer}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nouveau serveur FiveM</span>
            </button>
          </div>

          {fivemBlueprints.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <div className="text-sm font-medium text-slate-200">
                Aucun serveur FiveM enregistré
              </div>
              <p className="text-xs text-slate-400">
                Lancez l’architecte FiveM pour générer votre première base Qbox,
                QBCore, ESX ou Standalone avec ses ressources et son SQL.
              </p>
              <button
                type="button"
                onClick={onNewFiveMServer}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Créer un serveur FiveM</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                    <th className="py-2.5 px-6">Nom du serveur</th>
                    <th className="py-2.5 px-4">Framework &amp; Build</th>
                    <th className="py-2.5 px-4 text-right">Ressources</th>
                    <th className="py-2.5 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6 text-xs">
                  {fivemBlueprints.map((fv) => (
                    <tr
                      key={fv.id}
                      className="hover:bg-white/3 transition-colors"
                    >
                      <td className="py-3 px-6">
                        <div className="font-medium text-slate-100">
                          {fv.name}
                        </div>
                        <div className="text-slate-400 truncate max-w-md mt-0.5">
                          {fv.summary}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                        {fv.framework.toUpperCase()} · b{fv.gameBuild} · OneSync{' '}
                        {fv.onesync}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300 text-right whitespace-nowrap tabular-nums">
                        {fv.resources.length}
                      </td>
                      <td className="py-3 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onSelectFiveMAndOpen(fv.id, 'fivem-architect')
                            }
                            className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            Éditer
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectFiveMAndOpen(fv.id, 'fivem-console')
                            }
                            className="px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            Déployer
                          </button>
                          {onDeleteFiveMBlueprint && (
                            <button
                              type="button"
                              onClick={() => onDeleteFiveMBlueprint(fv.id)}
                              aria-label={`Supprimer ${fv.name}`}
                              className="p-1.5 text-slate-400 hover:text-red-400 bg-white/5 hover:bg-red-500/10 border border-white/10 rounded-md transition-colors shrink-0"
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
          )}
        </section>
      )}
    </div>
  );
}
