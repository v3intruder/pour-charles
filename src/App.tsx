import { useEffect, useMemo, useState } from 'react';
import type {
  AdminAuthStatus,
  FiveMBlueprint,
  PterodactylConnectionState,
  ServerBlueprint,
  VirtualFileInfo,
  WorkspaceTab,
} from './types/craftpilot';
import {
  CONTROL_MODULES,
  DEFAULT_CONTROL_FOLDERS,
  loadCustomFolders,
  loadEnabledModuleIds,
  loadPlannedIdeas,
  saveCustomFolders,
  saveEnabledModuleIds,
  savePlannedIdeas,
  type ControlFolderDefinition,
  type PlannedModuleIdea,
} from './modules/registry';
import { Sidebar } from './components/Sidebar';
import { ControlHubView } from './components/ControlHubView';
import { ArchitectView } from './components/ArchitectView';
import { ModrinthCatalogView } from './components/ModrinthCatalogView';
import { FilesConfigView } from './components/FilesConfigView';
import { PterodactylConsoleView } from './components/PterodactylConsoleView';
import { FiveMArchitectView } from './components/FiveMArchitectView';
import { FiveMCatalogView } from './components/FiveMCatalogView';
import { FiveMFilesView } from './components/FiveMFilesView';
import { FiveMConsoleView } from './components/FiveMConsoleView';
import { AiAssistantView } from './components/AiAssistantView';
import { ModulesManagerView } from './components/ModulesManagerView';
import { PterodactylProvisionView } from './components/PterodactylProvisionView';
import { ApiGatewayView } from './components/ApiGatewayView';
import { AdminAccountView } from './components/AdminAccountView';
import { AuditLogsView } from './components/AuditLogsView';
import { ProjectsMachinesView } from './components/ProjectsMachinesView';
import { EnterpriseStatsView } from './components/EnterpriseStatsView';
import { CustomerSupportView } from './components/CustomerSupportView';
import { CompletenessAuditView } from './components/CompletenessAuditView';
import { CapabilitiesView } from './components/CapabilitiesView';
import { AdminAuthGate } from './components/AdminAuthGate';
import { PterodactylConnectModal } from './components/PterodactylConnectModal';
import {
  adminFetch,
  setAdminToken,
  setUnauthorizedHandler,
} from './utils/adminAuth';

const DEFAULT_PTERODACTYL: PterodactylConnectionState = {
  mode: 'sandbox',
  connected: true,
  serverId: 'mc-test-admin',
  serverName: 'Panel de test personnel',
  powerState: 'offline',
  allocation: 'test.admin.nexus.local:25565',
  memoryLimitMb: 8192,
  diskLimitMb: 25600,
  cpuLimitPct: 400,
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('hub');
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [blueprints, setBlueprints] = useState<ServerBlueprint[]>([]);
  const [activeBlueprintId, setActiveBlueprintId] = useState<string | null>(
    null
  );
  const [fivemBlueprints, setFivemBlueprints] = useState<FiveMBlueprint[]>([]);
  const [activeFiveMBlueprintId, setActiveFiveMBlueprintId] = useState<
    string | null
  >(null);
  const [pterodactyl, setPterodactyl] =
    useState<PterodactylConnectionState>(DEFAULT_PTERODACTYL);
  const [remoteFiles, setRemoteFiles] = useState<VirtualFileInfo[]>([]);
  const [connectModalOpen, setConnectModalOpen] = useState(false);

  const [customFolders, setCustomFolders] = useState<ControlFolderDefinition[]>(
    () => loadCustomFolders()
  );
  const [enabledModuleIds, setEnabledModuleIds] = useState<string[]>(() =>
    loadEnabledModuleIds()
  );
  const [plannedIdeas, setPlannedIdeas] = useState<PlannedModuleIdea[]>(() =>
    loadPlannedIdeas()
  );

  const allFolders = useMemo(
    () => [...DEFAULT_CONTROL_FOLDERS, ...customFolders],
    [customFolders]
  );

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAdminToken(null);
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: false } : prev
      );
    });

    async function checkAdminStatus() {
      try {
        const res = await fetch('/api/admin/status');
        if (res.ok) {
          const data = (await res.json()) as AdminAuthStatus;
          setAuthStatus(data);
        } else {
          setAuthStatus({
            authenticated: false,
            needsSetup: false,
            configuredViaEnv: false,
            username: '',
            adminLabel: 'Administrateur Nexus',
          });
        }
      } catch {
        setAuthStatus({
          authenticated: false,
          needsSetup: false,
          configuredViaEnv: false,
          username: '',
          adminLabel: 'Administrateur Nexus',
        });
      } finally {
        setAuthChecking(false);
      }
    }
    void checkAdminStatus();
  }, []);

  useEffect(() => {
    if (!authStatus?.authenticated) return;

    async function loadInitial() {
      try {
        const [bpRes, fvRes, pteroRes] = await Promise.all([
          adminFetch('/api/blueprints'),
          adminFetch('/api/fivem/blueprints'),
          adminFetch('/api/pterodactyl/status'),
        ]);
        if (bpRes.ok) {
          const bpData = (await bpRes.json()) as {
            blueprints?: ServerBlueprint[];
          };
          const list = bpData.blueprints ?? [];
          setBlueprints(list);
          if (list.length > 0) {
            setActiveBlueprintId(list[0].id);
          }
        }
        if (fvRes.ok) {
          const fvData = (await fvRes.json()) as {
            blueprints?: FiveMBlueprint[];
          };
          const fvList = fvData.blueprints ?? [];
          setFivemBlueprints(fvList);
          if (fvList.length > 0) {
            setActiveFiveMBlueprintId(fvList[0].id);
          }
        }
        if (pteroRes.ok) {
          const pData = (await pteroRes.json()) as {
            connection?: PterodactylConnectionState;
            files?: VirtualFileInfo[];
          };
          if (pData.connection) setPterodactyl(pData.connection);
          if (pData.files) setRemoteFiles(pData.files);
        }
      } catch {
        // Keep defaults on initial fetch error
      }
    }
    void loadInitial();
  }, [authStatus?.authenticated]);

  const activeBlueprint =
    blueprints.find((b) => b.id === activeBlueprintId) ?? null;

  const activeFiveMBlueprint =
    fivemBlueprints.find((b) => b.id === activeFiveMBlueprintId) ?? null;

  function handleBlueprintReady(bp: ServerBlueprint) {
    setBlueprints((prev) => [bp, ...prev.filter((item) => item.id !== bp.id)]);
    setActiveBlueprintId(bp.id);
  }

  async function handleUpdateBlueprint(updated: ServerBlueprint) {
    setBlueprints((prev) =>
      prev.map((b) => (b.id === updated.id ? updated : b))
    );
    await adminFetch(`/api/blueprints/${encodeURIComponent(updated.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updated),
    });
  }

  async function handleDeleteBlueprint(id: string) {
    await adminFetch(`/api/blueprints/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setBlueprints((prev) => {
      const next = prev.filter((b) => b.id !== id);
      if (activeBlueprintId === id) {
        setActiveBlueprintId(next[0]?.id ?? null);
      }
      return next;
    });
  }

  function handleFiveMReady(fv: FiveMBlueprint) {
    setFivemBlueprints((prev) => [
      fv,
      ...prev.filter((item) => item.id !== fv.id),
    ]);
    setActiveFiveMBlueprintId(fv.id);
  }

  async function handleUpdateFiveMBlueprint(updated: FiveMBlueprint) {
    setFivemBlueprints((prev) =>
      prev.map((b) => (b.id === updated.id ? updated : b))
    );
    await adminFetch(
      `/api/fivem/blueprints/${encodeURIComponent(updated.id)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      }
    );
  }

  async function handleDeleteFiveMBlueprint(id: string) {
    await adminFetch(`/api/fivem/blueprints/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setFivemBlueprints((prev) => {
      const next = prev.filter((b) => b.id !== id);
      if (activeFiveMBlueprintId === id) {
        setActiveFiveMBlueprintId(next[0]?.id ?? null);
      }
      return next;
    });
  }

  async function handleDisconnectToSandbox() {
    const res = await adminFetch('/api/pterodactyl/disconnect', {
      method: 'POST',
    });
    if (res.ok) {
      const data = (await res.json()) as {
        connection: PterodactylConnectionState;
        files: VirtualFileInfo[];
      };
      setPterodactyl(data.connection);
      setRemoteFiles(data.files);
    }
  }

  function handleOpenFolder(folderId: string | null) {
    setCurrentFolderId(folderId);
    setActiveTab('hub');
  }

  function handleToggleModule(id: string) {
    const def = CONTROL_MODULES.find((m) => m.id === id);
    if (def?.coreRequired) return;
    setEnabledModuleIds((prev) => {
      const next = prev.includes(id)
        ? prev.filter((item) => item !== id)
        : [...prev, id];
      saveEnabledModuleIds(next);
      return next;
    });
  }

  function handleResetModules() {
    const allIds = CONTROL_MODULES.map((m) => m.id);
    setEnabledModuleIds(allIds);
    saveEnabledModuleIds(allIds);
  }

  function handleAddFolder(
    folder: Omit<ControlFolderDefinition, 'id' | 'isCustom'>
  ) {
    const entry: ControlFolderDefinition = {
      ...folder,
      id: `folder-${Date.now()}`,
      isCustom: true,
    };
    setCustomFolders((prev) => {
      const next = [...prev, entry];
      saveCustomFolders(next);
      return next;
    });
  }

  function handleRemoveFolder(id: string) {
    setCustomFolders((prev) => {
      const next = prev
        .filter((f) => f.id !== id)
        .map((f) => (f.parentId === id ? { ...f, parentId: null } : f));
      saveCustomFolders(next);
      return next;
    });
    if (currentFolderId === id) {
      setCurrentFolderId(null);
    }
  }

  function handleAddPlannedIdea(
    idea: Omit<PlannedModuleIdea, 'id' | 'createdAt'>
  ) {
    const entry: PlannedModuleIdea = {
      ...idea,
      id: `idea-${Date.now()}`,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setPlannedIdeas((prev) => {
      const next = [entry, ...prev];
      savePlannedIdeas(next);
      return next;
    });
  }

  function handleRemovePlannedIdea(id: string) {
    setPlannedIdeas((prev) => {
      const next = prev.filter((item) => item.id !== id);
      savePlannedIdeas(next);
      return next;
    });
  }

  function handleLockSession() {
    void adminFetch('/api/admin/logout', { method: 'POST' }).catch(
      () => undefined
    );
    setAdminToken(null);
    setAuthStatus((prev) =>
      prev ? { ...prev, authenticated: false } : prev
    );
  }

  if (authChecking || !authStatus) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-300 flex items-center justify-center text-sm">
        Vérification de la session administrateur Nexus...
      </div>
    );
  }

  if (!authStatus.authenticated) {
    return (
      <AdminAuthGate
        status={authStatus}
        onAuthenticated={(token, nextStatus) => {
          setAdminToken(token);
          setAuthStatus(nextStatus);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col lg:flex-row">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        folders={allFolders}
        currentFolderId={currentFolderId}
        onOpenFolder={handleOpenFolder}
        enabledModuleIds={enabledModuleIds}
        pterodactyl={pterodactyl}
        onOpenConnectModal={() => setConnectModalOpen(true)}
        adminUsername={authStatus.username}
        adminLabel={authStatus.adminLabel}
        onOpenAccount={() => setActiveTab('account')}
        onOpenAuditLogs={() => setActiveTab('audit-logs')}
        onLockSession={handleLockSession}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <main className="flex-1 p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
          {activeTab === 'hub' && (
            <ControlHubView
              folders={allFolders}
              currentFolderId={currentFolderId}
              onSelectFolder={setCurrentFolderId}
              enabledModuleIds={enabledModuleIds}
              plannedIdeas={plannedIdeas}
              blueprints={blueprints}
              activeBlueprint={activeBlueprint}
              fivemBlueprints={fivemBlueprints}
              activeFiveMBlueprint={activeFiveMBlueprint}
              pterodactyl={pterodactyl}
              adminUsername={authStatus.username}
              onSelectTab={setActiveTab}
              onSelectBlueprintAndOpen={(id, tab) => {
                setActiveBlueprintId(id);
                setActiveTab(tab);
              }}
              onDeleteBlueprint={handleDeleteBlueprint}
              onSelectFiveMAndOpen={(id, tab) => {
                setActiveFiveMBlueprintId(id);
                setActiveTab(tab);
              }}
              onDeleteFiveMBlueprint={handleDeleteFiveMBlueprint}
              onNewMinecraftServer={() => {
                setActiveBlueprintId(null);
                setActiveTab('architect');
              }}
              onNewFiveMServer={() => {
                setActiveFiveMBlueprintId(null);
                setActiveTab('fivem-architect');
              }}
              onOpenConnectModal={() => setConnectModalOpen(true)}
            />
          )}

          {activeTab === 'stats' && (
            <EnterpriseStatsView
              onBackToHub={() => handleOpenFolder(null)}
              onOpenApiGateway={() => setActiveTab('api-gateway')}
              onOpenBlueprint={(id, tab) => {
                if (id.startsWith('fivem-')) {
                  setActiveFiveMBlueprintId(id);
                } else {
                  setActiveBlueprintId(id);
                }
                setActiveTab(tab);
              }}
            />
          )}

          {activeTab === 'architect' && (
            <ArchitectView
              blueprint={activeBlueprint}
              onBlueprintReady={handleBlueprintReady}
              onUpdateBlueprint={handleUpdateBlueprint}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onLaunchDeploy={() => setActiveTab('console')}
            />
          )}

          {activeTab === 'catalog' && (
            <ModrinthCatalogView
              blueprint={activeBlueprint}
              onUpdateBlueprint={handleUpdateBlueprint}
            />
          )}

          {activeTab === 'files' && (
            <FilesConfigView
              blueprint={activeBlueprint}
              onUpdateBlueprint={handleUpdateBlueprint}
              onNavigateArchitect={() => setActiveTab('architect')}
            />
          )}

          {activeTab === 'console' && (
            <PterodactylConsoleView
              blueprint={activeBlueprint}
              pterodactyl={pterodactyl}
              remoteFiles={remoteFiles}
              onBlueprintUpdate={handleUpdateBlueprint}
              onStateChange={setPterodactyl}
              onFilesChange={setRemoteFiles}
              onOpenConnectModal={() => setConnectModalOpen(true)}
              onNavigateArchitect={() => setActiveTab('architect')}
            />
          )}

          {activeTab === 'fivem-architect' && (
            <FiveMArchitectView
              blueprint={activeFiveMBlueprint}
              onBlueprintReady={handleFiveMReady}
              onUpdateBlueprint={handleUpdateFiveMBlueprint}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onLaunchDeploy={() => setActiveTab('fivem-console')}
            />
          )}

          {activeTab === 'fivem-catalog' && (
            <FiveMCatalogView
              blueprint={activeFiveMBlueprint}
              onUpdateBlueprint={handleUpdateFiveMBlueprint}
            />
          )}

          {activeTab === 'fivem-files' && (
            <FiveMFilesView
              blueprint={activeFiveMBlueprint}
              onUpdateBlueprint={handleUpdateFiveMBlueprint}
              onNavigateArchitect={() => setActiveTab('fivem-architect')}
            />
          )}

          {activeTab === 'fivem-console' && (
            <FiveMConsoleView
              blueprint={activeFiveMBlueprint}
              pterodactyl={pterodactyl}
              remoteFiles={remoteFiles}
              onBlueprintUpdate={handleUpdateFiveMBlueprint}
              onStateChange={setPterodactyl}
              onFilesChange={setRemoteFiles}
              onOpenConnectModal={() => setConnectModalOpen(true)}
              onNavigateArchitect={() => setActiveTab('fivem-architect')}
            />
          )}

          {activeTab === 'assistant' && (
            <AiAssistantView
              activeBlueprint={activeBlueprint}
              onBackToHub={() => handleOpenFolder('ai-admin')}
              onNavigateTab={setActiveTab}
              onOpenConnectModal={() => setConnectModalOpen(true)}
            />
          )}

          {activeTab === 'support' && (
            <CustomerSupportView
              onBackToHub={() => handleOpenFolder('ai-admin')}
              onOpenApiGateway={() => setActiveTab('api-gateway')}
            />
          )}

          {activeTab === 'completeness' && (
            <CompletenessAuditView
              onBackToHub={() => handleOpenFolder('extensions')}
              onNavigateTab={setActiveTab}
              onOpenBlueprint={(id, tab) => {
                if (id.startsWith('fivem-')) {
                  setActiveFiveMBlueprintId(id);
                } else {
                  setActiveBlueprintId(id);
                }
                setActiveTab(tab);
              }}
              onBlueprintRepaired={(updated, isFiveM) => {
                if (isFiveM || 'framework' in updated) {
                  const fv = updated as FiveMBlueprint;
                  setFivemBlueprints((prev) =>
                    prev.map((b) => (b.id === fv.id ? fv : b))
                  );
                } else {
                  const bp = updated as ServerBlueprint;
                  setBlueprints((prev) =>
                    prev.map((b) => (b.id === bp.id ? bp : b))
                  );
                }
              }}
            />
          )}

          {activeTab === 'capabilities' && (
            <CapabilitiesView
              onBackToHub={() => handleOpenFolder('extensions')}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'modules' && (
            <ModulesManagerView
              folders={allFolders}
              onAddFolder={handleAddFolder}
              onRemoveFolder={handleRemoveFolder}
              enabledModuleIds={enabledModuleIds}
              onToggleModule={handleToggleModule}
              plannedIdeas={plannedIdeas}
              onAddPlannedIdea={handleAddPlannedIdea}
              onRemovePlannedIdea={handleRemovePlannedIdea}
              onResetDefaults={handleResetModules}
              onOpenModule={setActiveTab}
              onOpenFolder={handleOpenFolder}
            />
          )}

          {activeTab === 'ptero-provision' && (
            <PterodactylProvisionView
              onBackToFolder={() => handleOpenFolder('ptero-automation')}
            />
          )}

          {activeTab === 'api-gateway' && (
            <ApiGatewayView
              onBackToFolder={() => handleOpenFolder('ai-admin')}
            />
          )}

          {activeTab === 'inventory' && (
            <ProjectsMachinesView
              adminUsername={authStatus.username}
              activeBlueprintId={activeBlueprintId}
              activeFiveMBlueprintId={activeFiveMBlueprintId}
              pterodactyl={pterodactyl}
              onBlueprintUpdated={(updated) => {
                setBlueprints((prev) =>
                  prev.map((b) => (b.id === updated.id ? updated : b))
                );
              }}
              onFiveMBlueprintUpdated={(updated) => {
                setFivemBlueprints((prev) =>
                  prev.map((b) => (b.id === updated.id ? updated : b))
                );
              }}
              onSelectBlueprintAndOpen={(id, tab) => {
                if (id.startsWith('fivem-')) {
                  setActiveFiveMBlueprintId(id);
                } else {
                  setActiveBlueprintId(id);
                }
                setActiveTab(tab);
              }}
              onConnectedPanel={(nextState, files, updatedBlueprint) => {
                setPterodactyl(nextState);
                setRemoteFiles(files);
                if (updatedBlueprint) {
                  if ('framework' in updatedBlueprint) {
                    setFivemBlueprints((prev) =>
                      prev.map((b) =>
                        b.id === updatedBlueprint.id ? updatedBlueprint : b
                      )
                    );
                  } else {
                    setBlueprints((prev) =>
                      prev.map((b) =>
                        b.id === updatedBlueprint.id ? updatedBlueprint : b
                      )
                    );
                  }
                }
              }}
              onNewMinecraftServer={() => {
                setActiveBlueprintId(null);
                setActiveTab('architect');
              }}
              onNewFiveMServer={() => {
                setActiveFiveMBlueprintId(null);
                setActiveTab('fivem-architect');
              }}
              onBackToExplorer={() => handleOpenFolder('server-creation')}
            />
          )}

          {activeTab === 'account' && (
            <AdminAccountView
              status={authStatus}
              onStatusUpdated={(nextStatus) => setAuthStatus(nextStatus)}
              onLockSession={handleLockSession}
              onOpenAuditLogs={() => setActiveTab('audit-logs')}
              onOpenInventory={() => setActiveTab('inventory')}
              onSandboxReset={(conn, files) => {
                setPterodactyl(conn);
                setRemoteFiles(files);
              }}
              onBackToExplorer={() => handleOpenFolder(null)}
            />
          )}

          {activeTab === 'audit-logs' && (
            <AuditLogsView onBackToExplorer={() => handleOpenFolder(null)} />
          )}
        </main>
      </div>

      <PterodactylConnectModal
        isOpen={connectModalOpen}
        onClose={() => setConnectModalOpen(false)}
        current={pterodactyl}
        activeBlueprint={activeBlueprint}
        onConnected={(nextState, files, updatedBlueprint) => {
          setPterodactyl(nextState);
          setRemoteFiles(files as VirtualFileInfo[]);
          if (updatedBlueprint) {
            setBlueprints((prev) =>
              prev.map((b) =>
                b.id === updatedBlueprint.id ? updatedBlueprint : b
              )
            );
          }
        }}
        onDisconnectToSandbox={handleDisconnectToSandbox}
      />
    </div>
  );
}
