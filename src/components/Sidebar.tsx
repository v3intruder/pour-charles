import { useState, type ReactNode } from 'react';
import {
  BarChart3,
  BookOpen,
  Boxes,
  Car,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  FolderKanban,
  Home,
  KeyRound,
  Layers,
  LifeBuoy,
  Lock,
  ScrollText,
  Server,
  ServerCog,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  UserCheck,
} from 'lucide-react';
import type {
  PterodactylConnectionState,
  WorkspaceTab,
} from '../types/craftpilot';
import {
  CONTROL_MODULES,
  type ControlFolderDefinition,
} from '../modules/registry';

export type { WorkspaceTab };

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  folders: ControlFolderDefinition[];
  currentFolderId: string | null;
  onOpenFolder: (folderId: string | null) => void;
  enabledModuleIds: string[];
  pterodactyl: PterodactylConnectionState;
  onOpenConnectModal: () => void;
  adminUsername?: string;
  adminLabel?: string;
  onOpenAccount: () => void;
  onOpenAuditLogs: () => void;
  onLockSession?: () => void;
}

const MODULE_ICONS: Record<string, typeof Boxes> = {
  'mc-modpacks': Boxes,
  'mc-modrinth': FolderKanban,
  'mc-files': FileCode2,
  'mc-console': Terminal,
  'fivem-architect': Car,
  'fivem-catalog': FolderKanban,
  'fivem-files': FileCode2,
  'fivem-console': Terminal,
  'nexus-inventory': Layers,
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

export function Sidebar({
  activeTab,
  onSelectTab,
  folders,
  currentFolderId,
  onOpenFolder,
  enabledModuleIds,
  pterodactyl,
  onOpenConnectModal,
  adminUsername,
  adminLabel,
  onOpenAccount,
  onOpenAuditLogs,
  onLockSession,
}: SidebarProps) {
  const [expandedFolders, setExpandedFolders] = useState<
    Record<string, boolean>
  >({
    'server-creation': true,
    'server-creation-minecraft': true,
    'server-creation-fivem': true,
    'ptero-automation': true,
    'ai-admin': true,
    extensions: false,
  });

  const enabledSet = new Set(enabledModuleIds);

  function toggleExpand(folderId: string) {
    setExpandedFolders((prev) => ({
      ...prev,
      [folderId]: !(prev[folderId] ?? false),
    }));
  }

  function renderFolderNode(
    folder: ControlFolderDefinition,
    depth = 0
  ): ReactNode {
    const isExpanded = expandedFolders[folder.id] ?? false;
    const childFolders = folders.filter(
      (f) => (f.parentId ?? null) === folder.id
    );
    const folderModules = CONTROL_MODULES.filter(
      (m) => m.folderId === folder.id && enabledSet.has(m.id)
    );
    const isFolderActive =
      activeTab === 'hub' && currentFolderId === folder.id;

    return (
      <div key={folder.id} className="space-y-0.5">
        <div
          style={depth > 0 ? { paddingLeft: `${depth * 14}px` } : undefined}
          className={`flex items-center gap-1 rounded-lg transition-colors ${
            isFolderActive
              ? 'bg-[#1BD96A]/12 text-[#1BD96A]'
              : 'text-slate-300 hover:bg-white/5 hover:text-slate-100'
          }`}
        >
          <button
            type="button"
            onClick={() => toggleExpand(folder.id)}
            aria-label={
              isExpanded ? `Replier ${folder.name}` : `Déplier ${folder.name}`
            }
            className="p-1.5 pl-2 text-slate-400 hover:text-slate-100 shrink-0"
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setExpandedFolders((prev) => ({
                ...prev,
                [folder.id]: true,
              }));
              onOpenFolder(folder.id);
            }}
            className="flex-1 flex items-center gap-2 py-2 pr-2.5 text-left text-xs font-medium min-w-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A]"
          >
            {isExpanded ? (
              <FolderOpen className="w-4 h-4 text-[#1BD96A] shrink-0" />
            ) : (
              <Folder className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span className="truncate">{folder.name}</span>
          </button>
        </div>

        {isExpanded && (childFolders.length > 0 || folderModules.length > 0) && (
          <div className="space-y-0.5">
            {childFolders.map((child) => renderFolderNode(child, depth + 1))}

            {folderModules.map((mod) => {
              const Icon = MODULE_ICONS[mod.id] ?? Boxes;
              const isActive = activeTab === mod.targetTab;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onSelectTab(mod.targetTab)}
                  style={{ paddingLeft: `${(depth + 1) * 14 + 14}px` }}
                  className={`w-full flex items-center gap-2.5 pr-2.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A] ${
                    isActive
                      ? 'bg-[#1BD96A]/12 text-[#1BD96A] font-medium'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{mod.title}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const rootFolders = folders.filter((f) => !f.parentId);

  return (
    <aside className="w-full lg:w-[276px] shrink-0 bg-[#111827] border-b lg:border-b-0 lg:border-r border-white/8 flex flex-col">
      {/* Brand zone */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-white/8 shrink-0">
        <button
          type="button"
          onClick={() => onOpenFolder(null)}
          className="font-display text-lg font-semibold tracking-tight text-slate-50 hover:text-[#1BD96A] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A]"
        >
          Nexus
        </button>
        <button
          type="button"
          onClick={onOpenAuditLogs}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A] ${
            activeTab === 'audit-logs'
              ? 'text-[#0B0F17] bg-[#1BD96A] border-[#1BD96A]'
              : 'text-slate-200 bg-white/5 hover:bg-white/10 border-white/10'
          }`}
          title="Ouvrir le fichier log Nexus"
        >
          <ScrollText className="w-3.5 h-3.5" />
          <span>Logs</span>
        </button>
      </div>

      {/* Windows-style Recursive Explorer Tree */}
      <nav
        aria-label="Explorateur Nexus"
        className="p-3 space-y-1.5 flex-1 overflow-y-auto"
      >
        <button
          type="button"
          onClick={() => onOpenFolder(null)}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A] ${
            activeTab === 'hub' && currentFolderId === null
              ? 'bg-[#1BD96A]/12 text-[#1BD96A]'
              : 'text-slate-200 hover:bg-white/5'
          }`}
        >
          <Home className="w-4 h-4 shrink-0" />
          <span className="truncate">Racine Nexus</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('stats')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A] ${
            activeTab === 'stats'
              ? 'bg-[#1BD96A]/12 text-[#1BD96A]'
              : 'text-slate-200 hover:bg-white/5'
          }`}
        >
          <BarChart3 className="w-4 h-4 shrink-0" />
          <span className="truncate">Statistiques Entreprise</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('support')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A] ${
            activeTab === 'support'
              ? 'bg-[#1BD96A]/12 text-[#1BD96A]'
              : 'text-slate-200 hover:bg-white/5'
          }`}
        >
          <LifeBuoy className="w-4 h-4 shrink-0" />
          <span className="truncate">Service Client IA</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('completeness')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A] ${
            activeTab === 'completeness'
              ? 'bg-[#1BD96A]/12 text-[#1BD96A]'
              : 'text-slate-200 hover:bg-white/5'
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span className="truncate">Contrôle Infos Manquantes</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('assistant')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A] ${
            activeTab === 'assistant'
              ? 'bg-[#1BD96A]/12 text-[#1BD96A]'
              : 'text-slate-200 hover:bg-white/5'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span className="truncate">Bot &amp; Copilote Nexus</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('capabilities')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A] ${
            activeTab === 'capabilities'
              ? 'bg-[#1BD96A]/12 text-[#1BD96A]'
              : 'text-slate-200 hover:bg-white/5'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span className="truncate">Capacités &amp; Updates</span>
        </button>

        <div className="pt-2 space-y-1">
          <div className="px-3 pb-1 text-[11px] font-medium text-slate-400">
            Dossiers de catégories
          </div>

          {rootFolders.map((folder) => renderFolderNode(folder, 0))}
        </div>
      </nav>

      {/* Target Pterodactyl & Connected Admin Account summary */}
      <div className="p-4 border-t border-white/8 bg-[#0E1420] space-y-4 shrink-0">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-200 mb-1">
            <Server className="w-3.5 h-3.5 text-[#1BD96A] shrink-0" />
            <span className="truncate">{pterodactyl.serverName}</span>
          </div>
          <div className="text-[11px] font-mono text-slate-400 mb-2.5 truncate tabular-nums">
            {pterodactyl.mode === 'live'
              ? `${pterodactyl.panelUrl} · ${pterodactyl.powerState}`
              : `Test personnel (@${adminUsername || 'admin'}) · ${pterodactyl.powerState}`}
          </div>
          <button
            type="button"
            onClick={onOpenConnectModal}
            className="w-full py-2 px-3 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A]"
          >
            {pterodactyl.mode === 'live'
              ? 'Changer de panel Pterodactyl'
              : 'Connecter un panel Pterodactyl'}
          </button>
        </div>

        {/* Connected Admin Account Card */}
        <div className="pt-3 border-t border-white/8 space-y-2.5">
          <button
            type="button"
            onClick={onOpenAccount}
            className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
              activeTab === 'account'
                ? 'bg-[#1BD96A]/10 border-[#1BD96A]/40'
                : 'bg-[#111827] border-white/8 hover:border-white/20'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-md bg-[#161F30] border border-white/10 flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4 text-[#1BD96A]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {adminLabel || 'Administrateur Nexus'}
                </div>
                <div className="text-[11px] font-mono text-[#1BD96A] truncate">
                  @{adminUsername || 'admin'}
                </div>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenAccount}
              className="flex-1 py-1.5 px-2.5 text-[11px] font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              Mon compte
            </button>
            {onLockSession && (
              <button
                type="button"
                onClick={onLockSession}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 text-[11px] font-medium text-slate-300 hover:text-red-300 bg-white/5 hover:bg-red-500/10 border border-white/10 hover:border-red-500/25 rounded-md transition-colors whitespace-nowrap shrink-0"
                title="Verrouiller l’accès administrateur"
              >
                <Lock className="w-3 h-3" />
                <span>Verrouiller</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
