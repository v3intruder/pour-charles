import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  HardDrive,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  FiveMBlueprint,
  NexusMachineKind,
  NexusMachineRecord,
  PersonalSandboxSummary,
  ProjectPterodactylBinding,
  PterodactylConnectionState,
  ServerBlueprint,
  VirtualFileInfo,
  WorkspaceInventoryResponse,
  WorkspaceTab,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';

interface ProjectsMachinesViewProps {
  adminUsername?: string;
  activeBlueprintId: string | null;
  activeFiveMBlueprintId?: string | null;
  pterodactyl: PterodactylConnectionState;
  onBlueprintUpdated: (bp: ServerBlueprint) => void;
  onFiveMBlueprintUpdated?: (fv: FiveMBlueprint) => void;
  onSelectBlueprintAndOpen: (id: string, tab: WorkspaceTab) => void;
  onConnectedPanel: (
    nextState: PterodactylConnectionState,
    files: VirtualFileInfo[],
    updatedBlueprint?: ServerBlueprint | FiveMBlueprint
  ) => void;
  onNewMinecraftServer: () => void;
  onNewFiveMServer?: () => void;
  onBackToExplorer: () => void;
}

interface UnifiedProjectItem {
  id: string;
  game: 'minecraft' | 'fivem';
  gameLabel: string;
  name: string;
  metaLine: string;
  pterodactylBinding?: ProjectPterodactylBinding;
  editTab: WorkspaceTab;
  consoleTab: WorkspaceTab;
  apiBase: '/api/blueprints' | '/api/fivem/blueprints';
}

const MACHINE_KIND_LABELS: Record<NexusMachineKind, string> = {
  personal_sandbox: 'Panel de test admin',
  vps_ssh: 'Serveur VPS (SSH)',
  pterodactyl_panel: 'Panel Pterodactyl',
  pterodactyl_server: 'Serveur Pterodactyl lié',
};

const MACHINE_SOURCE_LABELS: Record<NexusMachineRecord['source'], string> = {
  personal_sandbox: 'Sauvegarde compte',
  vps_provision: 'Auto-Install VPS',
  project_panel: 'Lié à un projet',
  manual: 'Ajout manuel',
};

export function ProjectsMachinesView({
  adminUsername,
  activeBlueprintId,
  activeFiveMBlueprintId,
  pterodactyl,
  onBlueprintUpdated,
  onFiveMBlueprintUpdated,
  onSelectBlueprintAndOpen,
  onConnectedPanel,
  onNewMinecraftServer,
  onNewFiveMServer,
  onBackToExplorer,
}: ProjectsMachinesViewProps) {
  const [inventory, setInventory] = useState<WorkspaceInventoryResponse | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [resettingSandbox, setResettingSandbox] = useState(false);
  const [activatingSandbox, setActivatingSandbox] = useState(false);
  const [connectingProjectId, setConnectingProjectId] = useState<string | null>(
    null
  );

  // Inline link editor per project
  const [editingLinkProjectId, setEditingLinkProjectId] = useState<
    string | null
  >(null);
  const [linkTargetType, setLinkTargetType] = useState<
    'linked_panel' | 'personal_sandbox'
  >('linked_panel');
  const [linkPanelUrl, setLinkPanelUrl] = useState('');
  const [linkServerId, setLinkServerId] = useState('');
  const [linkApiKey, setLinkApiKey] = useState('');
  const [savingLink, setSavingLink] = useState(false);

  // Add manual machine form
  const [showAddMachine, setShowAddMachine] = useState(false);
  const [machineLabel, setMachineLabel] = useState('');
  const [machineKind, setMachineKind] = useState<NexusMachineKind>('vps_ssh');
  const [machineHost, setMachineHost] = useState('');
  const [machineOs, setMachineOs] = useState('');
  const [machineSshUser, setMachineSshUser] = useState('root');
  const [machineSshPort, setMachineSshPort] = useState('22');
  const [machineServerId, setMachineServerId] = useState('');
  const [machineNotes, setMachineNotes] = useState('');
  const [savingMachine, setSavingMachine] = useState(false);

  async function fetchInventory() {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch('/api/inventory');
      const data = (await res.json()) as WorkspaceInventoryResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(
          data.error || 'Impossible de charger les projets et machines.'
        );
      }
      setInventory(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur lors du chargement de l’inventaire.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchInventory();
  }, []);

  async function handleActivatePersonalSandbox() {
    setActivatingSandbox(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await adminFetch('/api/pterodactyl/disconnect', {
        method: 'POST',
      });
      const data = (await res.json()) as {
        connection?: PterodactylConnectionState;
        files?: VirtualFileInfo[];
        error?: string;
      };
      if (!res.ok || !data.connection) {
        throw new Error(
          data.error || 'Impossible d’activer votre panel de test personnel.'
        );
      }
      onConnectedPanel(data.connection, data.files ?? []);
      setFeedback(
        `Panel de test personnel (@${adminUsername || 'admin'}) activé dans la console.`
      );
      await fetchInventory();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur activation panel de test.'
      );
    } finally {
      setActivatingSandbox(false);
    }
  }

  async function handleResetPersonalSandbox() {
    setResettingSandbox(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await adminFetch('/api/sandbox/personal/reset', {
        method: 'POST',
      });
      const data = (await res.json()) as {
        summary?: PersonalSandboxSummary;
        connection?: PterodactylConnectionState;
        files?: VirtualFileInfo[];
        error?: string;
      };
      if (!res.ok || !data.connection) {
        throw new Error(
          data.error || 'Impossible de réinitialiser le panel de test.'
        );
      }
      if (pterodactyl.mode === 'sandbox') {
        onConnectedPanel(data.connection, data.files ?? []);
      }
      setFeedback(
        `Votre fichier de sauvegarde de test (@${adminUsername || 'admin'}) a été réinitialisé.`
      );
      await fetchInventory();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur réinitialisation du panel de test.'
      );
    } finally {
      setResettingSandbox(false);
    }
  }

  function openLinkEditor(project: UnifiedProjectItem) {
    const binding = project.pterodactylBinding;
    setEditingLinkProjectId(project.id);
    setLinkTargetType(
      binding?.targetType === 'linked_panel'
        ? 'linked_panel'
        : binding?.targetType === 'personal_sandbox'
          ? 'personal_sandbox'
          : 'linked_panel'
    );
    setLinkPanelUrl(binding?.panelUrl ?? '');
    setLinkServerId(binding?.serverId ?? '');
    setLinkApiKey('');
    setError(null);
    setFeedback(null);
  }

  async function handleSaveProjectLink(
    e: FormEvent,
    project: UnifiedProjectItem
  ) {
    e.preventDefault();
    setSavingLink(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await adminFetch(
        `${project.apiBase}/${encodeURIComponent(project.id)}/pterodactyl-link`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetType: linkTargetType,
            panelUrl: linkPanelUrl,
            serverId: linkServerId,
            apiKey: linkApiKey,
          }),
        }
      );
      const data = (await res.json()) as {
        blueprint?: ServerBlueprint | FiveMBlueprint;
        connection?: PterodactylConnectionState;
        files?: VirtualFileInfo[];
        error?: string;
      };
      if (!res.ok || !data.blueprint) {
        throw new Error(
          data.error || 'Impossible d’enregistrer la liaison Pterodactyl.'
        );
      }
      if (project.game === 'fivem') {
        onFiveMBlueprintUpdated?.(data.blueprint as FiveMBlueprint);
      } else {
        onBlueprintUpdated(data.blueprint as ServerBlueprint);
      }
      if (data.connection) {
        onConnectedPanel(data.connection, data.files ?? [], data.blueprint);
      }
      setEditingLinkProjectId(null);
      setLinkApiKey('');
      setFeedback(
        linkTargetType === 'personal_sandbox'
          ? `Le projet « ${data.blueprint.name} » utilise désormais votre panel de test personnel.`
          : `Panel Pterodactyl (${data.blueprint.pterodactylBinding?.serverId}) chiffré et enregistré dans « ${data.blueprint.name} ».`
      );
      await fetchInventory();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur enregistrement liaison Pterodactyl.'
      );
    } finally {
      setSavingLink(false);
    }
  }

  async function handleConnectProjectPanel(
    project: UnifiedProjectItem,
    openConsoleAfter: boolean
  ) {
    setConnectingProjectId(project.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await adminFetch(
        `${project.apiBase}/${encodeURIComponent(project.id)}/connect-panel`,
        { method: 'POST' }
      );
      const data = (await res.json()) as {
        blueprint?: ServerBlueprint | FiveMBlueprint;
        connection?: PterodactylConnectionState;
        files?: VirtualFileInfo[];
        error?: string;
      };
      if (!res.ok || !data.connection) {
        throw new Error(
          data.error || 'Connexion impossible avec les identifiants enregistrés.'
        );
      }
      if (data.blueprint) {
        if (project.game === 'fivem') {
          onFiveMBlueprintUpdated?.(data.blueprint as FiveMBlueprint);
        } else {
          onBlueprintUpdated(data.blueprint as ServerBlueprint);
        }
      }
      onConnectedPanel(data.connection, data.files ?? [], data.blueprint);
      if (openConsoleAfter) {
        onSelectBlueprintAndOpen(project.id, project.consoleTab);
      } else {
        setFeedback(
          `Panel connecté pour « ${project.name} » (${data.connection.serverName}).`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur connexion au panel du projet.'
      );
    } finally {
      setConnectingProjectId(null);
    }
  }

  async function handleAddMachine(e: FormEvent) {
    e.preventDefault();
    setSavingMachine(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await adminFetch('/api/machines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: machineLabel,
          kind: machineKind,
          hostOrUrl: machineHost,
          osOrRuntime: machineOs || undefined,
          sshUser: machineKind === 'vps_ssh' ? machineSshUser : undefined,
          sshPort:
            machineKind === 'vps_ssh'
              ? Number.parseInt(machineSshPort, 10) || 22
              : undefined,
          serverId:
            machineKind === 'pterodactyl_server' ? machineServerId : undefined,
          notes: machineNotes || undefined,
        }),
      });
      const data = (await res.json()) as {
        machine?: NexusMachineRecord;
        error?: string;
      };
      if (!res.ok || !data.machine) {
        throw new Error(
          data.error || 'Impossible d’enregistrer cette machine.'
        );
      }
      setMachineLabel('');
      setMachineHost('');
      setMachineOs('');
      setMachineServerId('');
      setMachineNotes('');
      setShowAddMachine(false);
      setFeedback(`Machine « ${data.machine.label} » ajoutée à Nexus.`);
      await fetchInventory();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur ajout de machine.'
      );
    } finally {
      setSavingMachine(false);
    }
  }

  async function handleDeleteMachine(id: string) {
    setError(null);
    setFeedback(null);
    try {
      const res = await adminFetch(`/api/machines/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error('Impossible de supprimer cette machine.');
      }
      setFeedback('Machine retirée du registre Nexus.');
      await fetchInventory();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur suppression machine.'
      );
    }
  }

  const personal = inventory?.personalSandbox;
  const mcProjects = inventory?.projects ?? [];
  const fvProjects = inventory?.fivemProjects ?? [];
  const projects: UnifiedProjectItem[] = [
    ...mcProjects.map((proj) => ({
      id: proj.id,
      game: 'minecraft' as const,
      gameLabel: 'Minecraft',
      name: proj.name,
      metaLine: `${proj.loader} · Minecraft ${proj.mcVersion} · Java ${proj.javaVersion} · ${proj.packages.length} paquets · ${proj.files.length} fichiers`,
      pterodactylBinding: proj.pterodactylBinding,
      editTab: 'architect' as WorkspaceTab,
      consoleTab: 'console' as WorkspaceTab,
      apiBase: '/api/blueprints' as const,
    })),
    ...fvProjects.map((fv) => ({
      id: fv.id,
      game: 'fivem' as const,
      gameLabel: 'FiveM',
      name: fv.name,
      metaLine: `${fv.framework.toUpperCase()} · Build ${fv.gameBuild} · ${fv.maxPlayers} slots · ${fv.resources.length} ressources · ${fv.files.length} fichiers`,
      pterodactylBinding: fv.pterodactylBinding,
      editTab: 'fivem-architect' as WorkspaceTab,
      consoleTab: 'fivem-console' as WorkspaceTab,
      apiBase: '/api/fivem/blueprints' as const,
    })),
  ];
  const machines = inventory?.machines ?? [];
  const otherSandboxes = (inventory?.allSandboxes ?? []).filter(
    (s) => s.username !== personal?.username
  );

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/8 pb-5">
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
            Projets, Panels de test &amp; Machines Nexus
          </h1>
          <p className="text-sm text-slate-300 max-w-3xl">
            Chaque administrateur dispose de son propre fichier de sauvegarde de
            panel de test, et chaque projet (Minecraft ou FiveM) conserve ses
            accès API Pterodactyl chiffrés côté serveur.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void fetchInventory()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
            />
            <span>Actualiser</span>
          </button>
          <button
            type="button"
            onClick={onNewMinecraftServer}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nouveau Minecraft</span>
          </button>
          {onNewFiveMServer && (
            <button
              type="button"
              onClick={onNewFiveMServer}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-100 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#1BD96A]" />
              <span>Nouveau FiveM</span>
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-[#1BD96A]/10 border border-[#1BD96A]/35 text-xs text-[#1BD96A] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* 1. Personal Admin Test Panel Backup */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/8 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#161F30] border border-white/10 flex items-center justify-center shrink-0">
              <Terminal className="w-5 h-5 text-[#1BD96A]" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Mon panel de test personnel · @{personal?.username || adminUsername || 'admin'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Sauvegarde isolée dans{' '}
                <code className="text-[#1BD96A]">
                  .data/sandboxes/{personal?.username || adminUsername || 'admin'}.json
                </code>{' '}
                (fichiers, variables Egg, état d’alimentation).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={activatingSandbox}
              onClick={() => void handleActivatePersonalSandbox()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {activatingSandbox ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Terminal className="w-3.5 h-3.5" />
              )}
              <span>Activer dans la console</span>
            </button>
            <button
              type="button"
              disabled={resettingSandbox}
              onClick={() => void handleResetPersonalSandbox()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Réinitialiser mon panel</span>
            </button>
          </div>
        </div>

        {personal ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-lg bg-[#0B0F17] border border-white/8">
              <div className="text-[11px] text-slate-400">Identifiant test</div>
              <div className="text-xs font-mono font-semibold text-slate-100 mt-1 truncate">
                {personal.serverId}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#0B0F17] border border-white/8">
              <div className="text-[11px] text-slate-400">Adresse locale</div>
              <div className="text-xs font-mono text-slate-200 mt-1 truncate">
                {personal.allocation}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#0B0F17] border border-white/8">
              <div className="text-[11px] text-slate-400">État actuel</div>
              <div
                className={`text-xs font-mono font-semibold mt-1 ${
                  personal.powerState === 'running'
                    ? 'text-[#1BD96A]'
                    : 'text-slate-300'
                }`}
              >
                {personal.powerState}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#0B0F17] border border-white/8">
              <div className="text-[11px] text-slate-400">Fichiers sauvegardés</div>
              <div className="text-xs font-mono font-semibold text-slate-100 mt-1 tabular-nums">
                {personal.fileCount} fichier{personal.fileCount > 1 ? 's' : ''}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#0B0F17] border border-white/8">
              <div className="text-[11px] text-slate-400">Dernière sauvegarde</div>
              <div className="text-xs font-mono text-slate-300 mt-1 tabular-nums truncate">
                {new Date(personal.updatedAt).toLocaleString('fr-FR')}
              </div>
            </div>
          </div>
        ) : (
          <div className="text-xs text-slate-400">
            Chargement de votre sauvegarde personnelle...
          </div>
        )}

        {otherSandboxes.length > 0 && (
          <div className="pt-2 border-t border-white/8 text-xs text-slate-400 flex flex-wrap items-center gap-3">
            <span>Autres sauvegardes admin détectées :</span>
            {otherSandboxes.map((sb) => (
              <span
                key={sb.username}
                className="font-mono text-slate-300 bg-[#0B0F17] border border-white/8 px-2.5 py-1 rounded-md"
              >
                @{sb.username} ({sb.fileCount} fichiers)
              </span>
            ))}
          </div>
        )}
      </section>

      {/* 2. All Created Projects & Linked Pterodactyl API Info */}
      <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/8 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-[#1BD96A]" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Tous les projets créés ({projects.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Chaque projet sauvegarde son panel Pterodactyl associé (URL,
                ID serveur et clé API chiffrée côté serveur).
              </p>
            </div>
          </div>
        </div>

        {projects.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <div className="text-sm font-medium text-slate-200">
              Aucun projet enregistré pour le moment
            </div>
            <p className="text-xs text-slate-400">
              Créez un serveur Minecraft dans l’architecte pour qu’il apparaisse
              ici avec sa liaison Pterodactyl.
            </p>
            <button
              type="button"
              onClick={onNewMinecraftServer}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Créer un premier projet</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/8">
            {projects.map((proj) => {
              const binding = proj.pterodactylBinding;
              const hasLinkedPanel =
                binding?.targetType === 'linked_panel' &&
                Boolean(binding.panelUrl) &&
                Boolean(binding.serverId);
              const isEditing = editingLinkProjectId === proj.id;
              const isActive =
                proj.id === activeBlueprintId ||
                proj.id === activeFiveMBlueprintId;
              const isConnecting = connectingProjectId === proj.id;

              return (
                <div key={proj.id} className="p-6 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="px-2 py-0.5 text-[11px] font-mono bg-[#0B0F17] text-slate-300 border border-white/10 rounded">
                          {proj.gameLabel}
                        </span>
                        <h3 className="font-display text-base font-semibold text-slate-100 truncate">
                          {proj.name}
                        </h3>
                        {isActive && (
                          <span className="px-2 py-0.5 text-[11px] font-medium bg-[#1BD96A]/15 text-[#1BD96A] border border-[#1BD96A]/35 rounded">
                            Projet actif
                          </span>
                        )}
                      </div>

                      <div className="text-xs font-mono text-slate-400 tabular-nums">
                        {proj.metaLine}
                      </div>

                      <div className="text-xs flex flex-wrap items-center gap-2 pt-0.5">
                        <KeyRound className="w-3.5 h-3.5 text-[#1BD96A] shrink-0" />
                        {hasLinkedPanel ? (
                          <span className="text-slate-200 font-mono">
                            Panel lié : {binding?.panelUrl} · ID{' '}
                            {binding?.serverId} · Clé {binding?.keyHint || 'chiffrée'}
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            Cible actuelle : Panel de test personnel (@
                            {adminUsername || 'admin'}) — aucun panel externe
                            lié
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {hasLinkedPanel && (
                        <button
                          type="button"
                          disabled={isConnecting}
                          onClick={() =>
                            void handleConnectProjectPanel(proj, true)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          {isConnecting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5" />
                          )}
                          <span>Connecter &amp; Ouvrir Console</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          isEditing
                            ? setEditingLinkProjectId(null)
                            : openLinkEditor(proj)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-[#1BD96A]" />
                        <span>
                          {hasLinkedPanel
                            ? 'Modifier API Ptero'
                            : 'Lier un panel Ptero'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSelectBlueprintAndOpen(proj.id, proj.editTab)
                        }
                        className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        Éditer
                      </button>
                      {!hasLinkedPanel && (
                        <button
                          type="button"
                          onClick={() =>
                            onSelectBlueprintAndOpen(proj.id, proj.consoleTab)
                          }
                          className="px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          Tester / Déployer
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <form
                      onSubmit={(e) => void handleSaveProjectLink(e, proj)}
                      className="p-4 rounded-lg bg-[#0B0F17] border border-white/10 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-200">
                          Configuration Pterodactyl enregistrée pour « {proj.name} »
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setLinkTargetType('linked_panel')}
                            className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                              linkTargetType === 'linked_panel'
                                ? 'bg-[#1BD96A]/15 border-[#1BD96A]/45 text-[#1BD96A]'
                                : 'bg-white/5 border-white/10 text-slate-300'
                            }`}
                          >
                            Panel Pterodactyl externe
                          </button>
                          <button
                            type="button"
                            onClick={() => setLinkTargetType('personal_sandbox')}
                            className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                              linkTargetType === 'personal_sandbox'
                                ? 'bg-[#1BD96A]/15 border-[#1BD96A]/45 text-[#1BD96A]'
                                : 'bg-white/5 border-white/10 text-slate-300'
                            }`}
                          >
                            Panel de test personnel
                          </button>
                        </div>
                      </div>

                      {linkTargetType === 'linked_panel' ? (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              URL du panel Pterodactyl
                            </label>
                            <input
                              type="url"
                              required
                              placeholder="https://panel.mondomaine.fr"
                              value={linkPanelUrl}
                              onChange={(e) => setLinkPanelUrl(e.target.value)}
                              className="w-full px-3 py-2 text-xs bg-[#111827] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Identifiant serveur Pterodactyl
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="a1b2c3d4"
                              value={linkServerId}
                              onChange={(e) => setLinkServerId(e.target.value)}
                              className="w-full px-3 py-2 text-xs font-mono bg-[#111827] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Clé API Client{' '}
                              {binding?.hasApiKey
                                ? '(laisser vide pour garder l’actuelle)'
                                : '(ptlc_...)'}
                            </label>
                            <input
                              type="password"
                              required={!binding?.hasApiKey}
                              placeholder={
                                binding?.hasApiKey
                                  ? binding.keyHint || 'Clé enregistrée'
                                  : 'ptlc_...'
                              }
                              value={linkApiKey}
                              onChange={(e) => setLinkApiKey(e.target.value)}
                              className="w-full px-3 py-2 text-xs font-mono bg-[#111827] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                            />
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400">
                          Le déploiement et les tests de ce projet utiliseront
                          votre panel de test personnel sauvegardé (@
                          {adminUsername || 'admin'}).
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingLinkProjectId(null)}
                          className="px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:text-slate-100"
                        >
                          Annuler
                        </button>
                        <button
                          type="submit"
                          disabled={savingLink}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          {savingLink && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          <span>
                            {linkTargetType === 'linked_panel'
                              ? 'Vérifier & sauvegarder dans le projet'
                              : 'Enregistrer sur le projet'}
                          </span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. All Machines & Panels Accessible by Nexus */}
      <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/8 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-4 h-4 text-[#1BD96A]" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Machines &amp; panels accessibles par Nexus ({machines.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Vue unifiée des VPS clients provisionnés, panels Pterodactyl
                liés, sauvegardes de test et machines ajoutées manuellement.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAddMachine((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-100 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[#1BD96A]" />
            <span>
              {showAddMachine ? 'Fermer le formulaire' : 'Ajouter une machine'}
            </span>
          </button>
        </div>

        {showAddMachine && (
          <form
            onSubmit={(e) => void handleAddMachine(e)}
            className="p-6 border-b border-white/8 bg-[#0E1420] space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Nom de la machine / du panel
                </label>
                <input
                  type="text"
                  required
                  placeholder="VPS Production EU-02"
                  value={machineLabel}
                  onChange={(e) => setMachineLabel(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Type d’accès
                </label>
                <select
                  value={machineKind}
                  onChange={(e) =>
                    setMachineKind(e.target.value as NexusMachineKind)
                  }
                  className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                >
                  <option value="vps_ssh">Serveur VPS (SSH / IP)</option>
                  <option value="pterodactyl_panel">
                    Panel Pterodactyl complet
                  </option>
                  <option value="pterodactyl_server">
                    Serveur Pterodactyl spécifique
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  {machineKind === 'vps_ssh'
                    ? 'Adresse IP ou nom d’hôte'
                    : 'URL HTTPS du panel Pterodactyl'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={
                    machineKind === 'vps_ssh'
                      ? '51.91.120.44'
                      : 'https://panel.mondomaine.fr'
                  }
                  value={machineHost}
                  onChange={(e) => setMachineHost(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Système / Environnement
                </label>
                <input
                  type="text"
                  placeholder="Ubuntu 24.04 LTS"
                  value={machineOs}
                  onChange={(e) => setMachineOs(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                />
              </div>

              {machineKind === 'vps_ssh' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Utilisateur SSH
                    </label>
                    <input
                      type="text"
                      value={machineSshUser}
                      onChange={(e) => setMachineSshUser(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Port SSH
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={machineSshPort}
                      onChange={(e) => setMachineSshPort(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                    />
                  </div>
                </>
              ) : (
                machineKind === 'pterodactyl_server' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      ID serveur Pterodactyl
                    </label>
                    <input
                      type="text"
                      placeholder="a1b2c3d4"
                      value={machineServerId}
                      onChange={(e) => setMachineServerId(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                    />
                  </div>
                )
              )}

              <div className="md:col-span-1">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Notes
                </label>
                <input
                  type="text"
                  placeholder="Rôle, client ou région..."
                  value={machineNotes}
                  onChange={(e) => setMachineNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddMachine(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:text-slate-100"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingMachine}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {savingMachine && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>Enregistrer la machine</span>
              </button>
            </div>
          </form>
        )}

        {machines.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            Aucune machine accessible enregistrée.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                  <th className="py-2.5 px-6">Machine / Panel</th>
                  <th className="py-2.5 px-4">Type &amp; Source</th>
                  <th className="py-2.5 px-4">Adresse / URL</th>
                  <th className="py-2.5 px-4">Environnement</th>
                  <th className="py-2.5 px-6 text-right">État</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-xs">
                {machines.map((m) => (
                  <tr key={m.id} className="hover:bg-white/3 transition-colors">
                    <td className="py-3 px-6">
                      <div className="font-medium text-slate-100 flex items-center gap-2">
                        <Server className="w-3.5 h-3.5 text-[#1BD96A] shrink-0" />
                        <span>{m.label}</span>
                      </div>
                      {m.notes && (
                        <div className="text-[11px] text-slate-400 mt-0.5 truncate max-w-md">
                          {m.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-slate-200">
                        {MACHINE_KIND_LABELS[m.kind]}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {MACHINE_SOURCE_LABELS[m.source]}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                      <div>{m.hostOrUrl}</div>
                      {m.sshUser && (
                        <div className="text-[11px] text-slate-400">
                          {m.sshUser}@{m.hostOrUrl}:{m.sshPort ?? 22}
                        </div>
                      )}
                      {m.serverId && (
                        <div className="text-[11px] text-slate-400">
                          ID : {m.serverId}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                      <div>{m.osOrRuntime || '—'}</div>
                      {m.linkedProjectIds.length > 0 && (
                        <div className="text-[11px] text-[#1BD96A] tabular-nums">
                          {m.linkedProjectIds.length} projet
                          {m.linkedProjectIds.length > 1 ? 's' : ''} lié
                          {m.linkedProjectIds.length > 1 ? 's' : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <span
                          className={`font-mono text-xs ${
                            m.status === 'connected' ||
                            m.status === 'provisioned' ||
                            m.status === 'ready'
                              ? 'text-[#1BD96A]'
                              : 'text-slate-400'
                          }`}
                        >
                          {m.status}
                        </span>
                        {m.source === 'manual' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteMachine(m.id)}
                            aria-label={`Supprimer ${m.label}`}
                            className="p-1.5 text-slate-400 hover:text-red-400 bg-white/5 hover:bg-red-500/10 border border-white/10 rounded-md transition-colors"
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
    </div>
  );
}
