import { useEffect, useRef, useState } from 'react';
import {
  BrainCircuit,
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  ServerCog,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import { StackInstallerPanel } from './StackInstallerPanel';
import type {
  LearnedErrorSolution,
  VpsExecutionMode,
  VpsInstallScope,
  VpsMachineType,
  VpsProvisionJob,
  VpsProvisionProgressEvent,
  VpsProvisionStep,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';
import { safeExternalHref, safeReadJsonResponse } from '../utils/safeUrl';

interface PterodactylProvisionViewProps {
  onBackToFolder: () => void;
}

const MACHINE_OPTIONS: { value: VpsMachineType; label: string }[] = [
  { value: 'ubuntu_24_04', label: 'Ubuntu 24.04 LTS' },
  { value: 'ubuntu_22_04', label: 'Ubuntu 22.04 LTS' },
  { value: 'debian_12', label: 'Debian 12 (Bookworm)' },
  { value: 'rocky_9', label: 'Rocky Linux 9' },
  { value: 'almalinux_9', label: 'AlmaLinux 9' },
];

const SCOPE_OPTIONS: { value: VpsInstallScope; label: string }[] = [
  { value: 'panel_and_wings', label: 'Panel Web + Wings (Complet)' },
  { value: 'panel_only', label: 'Panel Web uniquement' },
  { value: 'wings_only', label: 'Démon Wings uniquement' },
];

export function PterodactylProvisionView({
  onBackToFolder,
}: PterodactylProvisionViewProps) {
  const [subTab, setSubTab] = useState<'installer' | 'stacks' | 'webhook'>(
    'installer'
  );

  // Request Form State
  const [vpsLabel, setVpsLabel] = useState('VPS Gaming Client #1042');
  const [ipAddress, setIpAddress] = useState('203.0.113.42');
  const [sshPort, setSshPort] = useState('22');
  const [sshUser, setSshUser] = useState('root');
  const [authMethod, setAuthMethod] = useState<'password' | 'private_key'>(
    'password'
  );
  const [sshPassword, setSshPassword] = useState('');
  const [sshPrivateKey, setSshPrivateKey] = useState('');
  const [machineType, setMachineType] =
    useState<VpsMachineType>('ubuntu_24_04');
  const [installScope, setInstallScope] =
    useState<VpsInstallScope>('panel_and_wings');
  const [panelDomain, setPanelDomain] = useState('');
  const [enableSsl, setEnableSsl] = useState(false);
  const [customScriptUrl, setCustomScriptUrl] = useState('');
  const [clientEmail, setClientEmail] = useState('client@exemple.fr');
  const [clientUsername, setClientUsername] = useState('client_vps');
  const [executionMode, setExecutionMode] =
    useState<VpsExecutionMode>('live_ssh');

  // Auto-Create Node + Location + Allocations + Wings Token State
  const [autoCreateNode, setAutoCreateNode] = useState(true);
  const [nodeName, setNodeName] = useState('node 1');
  const [nodeLocation, setNodeLocation] = useState('loc1');
  const [nodePublic, setNodePublic] = useState(true);
  const [nodeScheme, setNodeScheme] = useState<'http' | 'https'>('http');
  const [nodeBehindProxy, setNodeBehindProxy] = useState(true);
  const [nodeFqdn, setNodeFqdn] = useState('203.0.113.42');
  const [nodeFqdnCustom, setNodeFqdnCustom] = useState(false);
  const [nodeMemoryMb, setNodeMemoryMb] = useState('1000000');
  const [nodeMemoryOver, setNodeMemoryOver] = useState('-1');
  const [nodeDiskMb, setNodeDiskMb] = useState('1000000');
  const [nodeDiskOver, setNodeDiskOver] = useState('-1');
  const [allocationIp, setAllocationIp] = useState('203.0.113.42');
  const [allocIpCustom, setAllocIpCustom] = useState(false);
  const [allocationPorts, setAllocationPorts] = useState('30120-30220');

  // Execution & History State
  const [running, setRunning] = useState(false);
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [killing, setKilling] = useState(false);
  const provisionAbortRef = useRef<AbortController | null>(null);
  const [steps, setSteps] = useState<VpsProvisionStep[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [activeJob, setActiveJob] = useState<VpsProvisionJob | null>(null);
  const [jobs, setJobs] = useState<VpsProvisionJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [webhookInfo, setWebhookInfo] = useState<{
    configuredInEnv: boolean;
    previewToken: string | null;
  } | null>(null);
  const [learnedSolutions, setLearnedSolutions] = useState<
    LearnedErrorSolution[]
  >([]);

  async function refreshLearnedMemory() {
    try {
      const res = await adminFetch('/api/error-memory');
      if (res.ok) {
        const data = (await res.json()) as {
          solutions?: LearnedErrorSolution[];
        };
        setLearnedSolutions(data.solutions ?? []);
      }
    } catch {
      // Non-fatal
    }
  }

  useEffect(() => {
    async function loadData() {
      try {
        const [jobsRes, webhookRes, memoryRes] = await Promise.all([
          adminFetch('/api/pterodactyl/provision/jobs'),
          adminFetch('/api/pterodactyl/provision/webhook-info'),
          adminFetch('/api/error-memory'),
        ]);
        if (jobsRes.ok) {
          const data = (await jobsRes.json()) as { jobs?: VpsProvisionJob[] };
          const list = data.jobs ?? [];
          setJobs(list);
          if (list.length > 0) {
            setActiveJob(list[0]);
          }
        }
        if (webhookRes.ok) {
          const info = (await webhookRes.json()) as {
            configuredInEnv: boolean;
            previewToken: string | null;
          };
          setWebhookInfo(info);
        }
        if (memoryRes.ok) {
          const mem = (await memoryRes.json()) as {
            solutions?: LearnedErrorSolution[];
          };
          setLearnedSolutions(mem.solutions ?? []);
        }
      } catch {
        // Ignore initial load error
      }
    }
    loadData();
  }, []);

  useEffect(() => {
    if (!nodeFqdnCustom) {
      const cleanedDomain = panelDomain
        .trim()
        .replace(/^https?:\/\//i, '')
        .split('/')[0]
        .split(':')[0];
      setNodeFqdn(cleanedDomain || ipAddress.trim());
    }
  }, [ipAddress, panelDomain, nodeFqdnCustom]);

  useEffect(() => {
    if (!allocIpCustom) {
      setAllocationIp(ipAddress.trim());
    }
  }, [ipAddress, allocIpCustom]);

  function applyDefaultNodePreset() {
    setAutoCreateNode(true);
    setNodeName('node 1');
    setNodeLocation('loc1');
    setNodePublic(true);
    setNodeScheme('http');
    setNodeBehindProxy(true);
    setNodeFqdnCustom(false);
    setNodeFqdn(ipAddress.trim());
    setNodeMemoryMb('1000000');
    setNodeMemoryOver('-1');
    setNodeDiskMb('1000000');
    setNodeDiskOver('-1');
    setAllocIpCustom(false);
    setAllocationIp(ipAddress.trim());
    setAllocationPorts('30120-30220');
  }

  async function handleCopy(key: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  function handleDownloadScript(job: VpsProvisionJob) {
    const blob = new Blob([job.installScript], { type: 'text/x-shellscript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-pterodactyl-${job.ipAddress}.sh`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function runProvisionFlow(
    options: { repairMode?: boolean; nodeOnlyMode?: boolean } = {}
  ) {
    const repairMode = Boolean(options.repairMode);
    const nodeOnlyMode = Boolean(options.nodeOnlyMode);
    if (
      (repairMode || (nodeOnlyMode && executionMode === 'simulate')) &&
      executionMode !== 'live_ssh'
    ) {
      setExecutionMode('live_ssh');
    }
    const effectiveMode: VpsExecutionMode = repairMode
      ? 'live_ssh'
      : nodeOnlyMode && executionMode === 'simulate'
        ? 'live_ssh'
        : executionMode;
    if (effectiveMode === 'live_ssh') {
      if (authMethod === 'password' && !sshPassword.trim()) {
        setError('Saisissez le mot de passe SSH du VPS pour lancer la connexion directe.');
        return;
      }
      if (authMethod === 'private_key' && !sshPrivateKey.trim()) {
        setError('Collez la clé privée SSH du VPS pour lancer la connexion directe.');
        return;
      }
    }

    setRunning(true);
    setRunningJobId(null);
    setKilling(false);
    setError(null);
    setSteps([]);
    setLogs([]);

    const controller = new AbortController();
    provisionAbortRef.current = controller;

    const parsedMem = Number.parseInt(nodeMemoryMb, 10);
    const parsedMemOver = Number.parseInt(nodeMemoryOver, 10);
    const parsedDisk = Number.parseInt(nodeDiskMb, 10);
    const parsedDiskOver = Number.parseInt(nodeDiskOver, 10);

    try {
      const res = await adminFetch('/api/pterodactyl/provision/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          vpsLabel,
          ipAddress,
          sshPort: Number.parseInt(sshPort, 10) || 22,
          sshUser,
          authMethod: effectiveMode === 'live_ssh' ? authMethod : 'none',
          sshPassword:
            effectiveMode === 'live_ssh' && authMethod === 'password'
              ? sshPassword
              : undefined,
          sshPrivateKey:
            effectiveMode === 'live_ssh' && authMethod === 'private_key'
              ? sshPrivateKey
              : undefined,
          machineType,
          installScope,
          panelDomain: panelDomain.trim() || undefined,
          enableSsl,
          customScriptUrl: customScriptUrl.trim() || undefined,
          clientEmail,
          clientUsername,
          executionMode: effectiveMode,
          repairMode,
          nodeOnlyMode,
          nodeConfig: {
            enabled:
              nodeOnlyMode || (installScope !== 'panel_only' && autoCreateNode),
            nodeName: nodeName.trim() || 'node 1',
            locationShort: nodeLocation.trim() || 'loc1',
            public: nodePublic,
            scheme: nodeScheme,
            behindProxy: nodeBehindProxy,
            fqdn: nodeFqdn.trim() || ipAddress.trim(),
            memoryMb: Number.isFinite(parsedMem) ? parsedMem : 1000000,
            memoryOverallocate: Number.isFinite(parsedMemOver)
              ? parsedMemOver
              : -1,
            diskMb: Number.isFinite(parsedDisk) ? parsedDisk : 1000000,
            diskOverallocate: Number.isFinite(parsedDiskOver)
              ? parsedDiskOver
              : -1,
            allocationIp: allocationIp.trim() || ipAddress.trim(),
            allocationPorts: allocationPorts.trim() || '30120-30220',
          },
        }),
      });

      if (!res.ok || !res.body) {
        let message = `Erreur serveur lors du provisioning VPS (HTTP ${res.status}).`;
        try {
          const parsedErr = await safeReadJsonResponse<{ error?: string }>(res);
          if (parsedErr.error) message = parsedErr.error;
        } catch (parseErr) {
          if (parseErr instanceof Error) message = parseErr.message;
        }
        throw new Error(message);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const processBlock = (raw: string) => {
        const line = raw.split('\n').find((l) => l.startsWith('data: '));
        if (!line) return;
        let ev: VpsProvisionProgressEvent | null = null;
        try {
          ev = JSON.parse(line.slice(6)) as VpsProvisionProgressEvent;
        } catch {
          return;
        }
        if (!ev) return;

        if (ev.type === 'started') {
          const id = ev.jobId ?? ev.job?.id ?? null;
          if (id) setRunningJobId(id);
          if (ev.job) {
            setActiveJob(ev.job);
            setJobs((prev) => [
              ev.job!,
              ...prev.filter((item) => item.id !== ev.job!.id),
            ]);
          }
        } else if (ev.type === 'step' && ev.step) {
          if (ev.jobId) setRunningJobId((prev) => prev ?? ev.jobId!);
          setSteps((prev) => {
            const idx = prev.findIndex((s) => s.id === ev.step!.id);
            if (idx >= 0) {
              const copy = [...prev];
              copy[idx] = ev.step!;
              return copy;
            }
            return [...prev, ev.step!];
          });
        } else if (ev.type === 'log' && ev.logLine) {
          if (ev.jobId) setRunningJobId((prev) => prev ?? ev.jobId!);
          setLogs((prev) => [...prev, ev.logLine!]);
        } else if (ev.type === 'complete' && ev.job) {
          setActiveJob(ev.job);
          setJobs((prev) => [
            ev.job!,
            ...prev.filter((item) => item.id !== ev.job!.id),
          ]);
          void refreshLearnedMemory();
        } else if (ev.type === 'error') {
          if (ev.job) {
            setActiveJob(ev.job);
            setJobs((prev) => [
              ev.job!,
              ...prev.filter((item) => item.id !== ev.job!.id),
            ]);
          }
          void refreshLearnedMemory();
          throw new Error(ev.error || 'Échec du provisioning VPS.');
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const raw of events) {
          processBlock(raw);
        }
      }

      if (buffer.trim()) {
        processBlock(buffer);
      }
    } catch (err) {
      const isAbort =
        err instanceof DOMException && err.name === 'AbortError';
      setError(
        isAbort
          ? 'Installation arrêtée manuellement (Kill).'
          : err instanceof Error
            ? err.message
            : 'Erreur lors de l’installation automatique sur le VPS.'
      );
    } finally {
      provisionAbortRef.current = null;
      setRunning(false);
      setRunningJobId(null);
      setKilling(false);
    }
  }

  async function handleKillProvision(targetJobId?: string) {
    const idToKill = targetJobId ?? runningJobId;
    setKilling(true);
    setLogs((prev) => [
      ...prev,
      '[Kill] Envoi du signal d’arrêt immédiat à l’installation...',
    ]);
    try {
      if (idToKill) {
        const res = await adminFetch(
          `/api/pterodactyl/provision/jobs/${encodeURIComponent(idToKill)}/kill`,
          { method: 'POST' }
        );
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(
            (data as { error?: string }).error ||
              'Impossible d’arrêter l’installation côté serveur.'
          );
        }
      }
      if (!targetJobId || targetJobId === runningJobId) {
        window.setTimeout(() => {
          provisionAbortRef.current?.abort();
        }, 1500);
      }
    } catch (killErr) {
      setLogs((prev) => [
        ...prev,
        `[Kill] ${
          killErr instanceof Error
            ? killErr.message
            : 'Arrêt forcé du flux client.'
        }`,
      ]);
      if (!targetJobId || targetJobId === runningJobId) {
        provisionAbortRef.current?.abort();
      }
    } finally {
      if (targetJobId && targetJobId !== runningJobId) {
        setKilling(false);
      }
    }
  }

  async function handleDeleteJob(id: string) {
    await adminFetch(
      `/api/pterodactyl/provision/jobs/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      }
    );
    setJobs((prev) => {
      const next = prev.filter((j) => j.id !== id);
      if (activeJob?.id === id) {
        setActiveJob(next[0] ?? null);
      }
      return next;
    });
  }

  async function handleDeleteLearnedSolution(id: string) {
    await adminFetch(`/api/error-memory/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setLearnedSolutions((prev) => prev.filter((s) => s.id !== id));
  }

  const webhookOrigin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://votre-nexus.app';
  const authHeaderExample = webhookInfo?.configuredInEnv
    ? 'Bearer <NEXUS_PROVISION_API_KEY>'
    : `Bearer ${webhookInfo?.previewToken ?? '<TOKEN_API_NEXUS>'}`;

  const fetchSnippet = `// Appel envoyé par votre site lors du clic client "Installation auto Pterodactyl"
const res = await fetch("${webhookOrigin}/api/webhook/pterodactyl/install", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": "${authHeaderExample}"
  },
  body: JSON.stringify({
    vpsLabel: "VPS Gaming #1042",
    ipAddress: "${ipAddress}",
    sshPort: ${Number.parseInt(sshPort, 10) || 22},
    sshUser: "${sshUser}",
    authMethod: "password",
    sshPassword: "MOT_DE_PASSE_SSH_DU_VPS",
    machineType: "${machineType}",
    installScope: "${installScope}",
    panelDomain: "${panelDomain || ''}",
    enableSsl: ${enableSsl},
    customScriptUrl: "${customScriptUrl || ''}",
    clientEmail: "${clientEmail}",
    clientUsername: "${clientUsername}",
    executionMode: "live_ssh"
  })
});

const data = await res.json();
// Nexus renvoie : data.clientCredentials (panelUrl, loginEmail, username, temporaryPassword, sftpHost, sftpPort)`;

  return (
    <div className="space-y-8">
      {/* Header & Sub-tab Segmented Control */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 lg:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/8 pb-5">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-semibold text-slate-50 text-balance">
              Configuration & Automatisation Pterodactyl sur VPS
            </h1>
            <p className="text-sm text-slate-300 max-w-3xl">
              Permet à votre boutique ou à vous-même de demander à Nexus
              d’installer automatiquement Pterodactyl sur un VPS client (IP,
              utilisateur SSH, type de machine) et de renvoyer immédiatement
              tous les identifiants de connexion au panel.
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToFolder}
            className="px-4 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Retour au dossier
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B0F17] border border-white/8 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setSubTab('installer')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'installer'
                ? 'bg-[#1BD96A] text-[#0B0F17]'
                : 'text-slate-300 hover:text-slate-100 hover:bg-white/5'
            }`}
          >
            <ServerCog className="w-3.5 h-3.5" />
            <span>Installer Pterodactyl &amp; Wings</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('stacks')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'stacks'
                ? 'bg-[#1BD96A] text-[#0B0F17]'
                : 'text-slate-300 hover:text-slate-100 hover:bg-white/5'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Auto-Install Stacks (Docker, Nginx, DB, Sonde...)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('webhook')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'webhook'
                ? 'bg-[#1BD96A] text-[#0B0F17]'
                : 'text-slate-300 hover:text-slate-100 hover:bg-white/5'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>API / Webhook pour site de vente VPS</span>
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl text-sm text-red-300"
        >
          {error}
        </div>
      )}

      {subTab === 'installer' && (
        <>
          {/* VPS Request Form */}
          <section className="bg-[#111827] border border-white/8 rounded-xl p-6 lg:p-8 space-y-6">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">
                Nouvelle requête d’installation automatique Pterodactyl
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Renseignez les informations de la machine achetée par le client
                et choisissez le mode d’exécution.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runProvisionFlow({});
              }}
              className="space-y-5"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="vps-label"
                    className="block text-xs text-slate-300 mb-1.5"
                  >
                    Nom / Référence du VPS
                  </label>
                  <input
                    id="vps-label"
                    type="text"
                    required
                    value={vpsLabel}
                    onChange={(e) => setVpsLabel(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="client-email"
                    className="block text-xs text-slate-300 mb-1.5"
                  >
                    E-mail du client (pour son compte Panel)
                  </label>
                  <input
                    id="client-email"
                    type="email"
                    required
                    value={clientEmail}
                    onChange={(e) => setClientEmail(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="client-username"
                    className="block text-xs text-slate-300 mb-1.5"
                  >
                    Identifiant Panel client
                  </label>
                  <input
                    id="client-username"
                    type="text"
                    required
                    value={clientUsername}
                    onChange={(e) => setClientUsername(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="md:col-span-2">
                  <label
                    htmlFor="vps-ip"
                    className="block text-xs text-slate-300 mb-1.5"
                  >
                    Adresse IP publique ou domaine du VPS
                  </label>
                  <input
                    id="vps-ip"
                    type="text"
                    required
                    value={ipAddress}
                    onChange={(e) => setIpAddress(e.target.value)}
                    placeholder="Ex: 203.0.113.42"
                    className="w-full px-3.5 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vps-port"
                    className="block text-xs text-slate-300 mb-1.5"
                  >
                    Port SSH
                  </label>
                  <input
                    id="vps-port"
                    type="number"
                    min={1}
                    max={65535}
                    required
                    value={sshPort}
                    onChange={(e) => setSshPort(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 tabular-nums focus:outline-none focus:border-[#1BD96A]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vps-user"
                    className="block text-xs text-slate-300 mb-1.5"
                  >
                    Utilisateur SSH
                  </label>
                  <input
                    id="vps-user"
                    type="text"
                    required
                    value={sshUser}
                    onChange={(e) => setSshUser(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="machine-type"
                    className="block text-xs text-slate-300 mb-1.5"
                  >
                    Type de machine / OS du VPS
                  </label>
                  <select
                    id="machine-type"
                    value={machineType}
                    onChange={(e) =>
                      setMachineType(e.target.value as VpsMachineType)
                    }
                    className="w-full px-3.5 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-200 focus:outline-none focus:border-[#1BD96A]"
                  >
                    {MACHINE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="install-scope"
                    className="block text-xs text-slate-300 mb-1.5"
                  >
                    Composants à installer
                  </label>
                  <select
                    id="install-scope"
                    value={installScope}
                    onChange={(e) =>
                      setInstallScope(e.target.value as VpsInstallScope)
                    }
                    className="w-full px-3.5 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-200 focus:outline-none focus:border-[#1BD96A]"
                  >
                    {SCOPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="panel-domain"
                    className="block text-xs text-slate-300 mb-1.5"
                  >
                    URL ou domaine du site Pterodactyl (HTTP par défaut)
                  </label>
                  <input
                    id="panel-domain"
                    type="text"
                    value={panelDomain}
                    onChange={(e) => setPanelDomain(e.target.value)}
                    placeholder="Ex: http://panel.client.fr (sinon http://IP)"
                    className="w-full px-3.5 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                <div>
                  <label
                    htmlFor="custom-script-url"
                    className="block text-xs text-slate-300 mb-1.5"
                  >
                    URL du script ptero personnalisé (optionnel · HTTP ou HTTPS)
                  </label>
                  <input
                    id="custom-script-url"
                    type="url"
                    value={customScriptUrl}
                    onChange={(e) => setCustomScriptUrl(e.target.value)}
                    placeholder="Laisser vide = installation auto complète officielle (http/https)"
                    className="w-full px-3.5 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
                  />
                </div>
                <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableSsl}
                    onChange={(e) => setEnableSsl(e.target.checked)}
                    className="accent-[#1BD96A] rounded"
                  />
                  <span>
                    Activer HTTPS Let’s Encrypt (sinon site HTTP standard sur{' '}
                    <code className="text-[#1BD96A]">http://</code>)
                  </span>
                </label>
              </div>

              {/* Automatic Node + Location + Allocations + Wings Token Section */}
              <div className="p-4 bg-[#0B0F17] border border-white/10 rounded-xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/8 pb-3">
                  <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-100 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoCreateNode}
                      onChange={(e) => setAutoCreateNode(e.target.checked)}
                      className="accent-[#1BD96A] rounded"
                    />
                    <Cpu className="w-4 h-4 text-[#1BD96A]" />
                    <span>
                      Création automatique Location + Node + Allocations + Token Wings &amp;{' '}
                      <code className="text-[#1BD96A]">systemctl restart wings</code>
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={applyDefaultNodePreset}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Pré-remplir Node 1 (loc1 · 30120-30220)</span>
                  </button>
                </div>

                {autoCreateNode && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label
                          htmlFor="node-name"
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          Nom de la Node
                        </label>
                        <input
                          id="node-name"
                          type="text"
                          value={nodeName}
                          onChange={(e) => setNodeName(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="node-location"
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          Location (short)
                        </label>
                        <input
                          id="node-location"
                          type="text"
                          value={nodeLocation}
                          onChange={(e) => setNodeLocation(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="node-fqdn"
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          FQDN de la Node
                        </label>
                        <input
                          id="node-fqdn"
                          type="text"
                          value={nodeFqdn}
                          onChange={(e) => {
                            setNodeFqdnCustom(true);
                            setNodeFqdn(e.target.value);
                          }}
                          placeholder="Ex: 51.222.53.92"
                          className="w-full px-3 py-1.5 text-xs font-mono bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="node-scheme"
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          Connexion Wings
                        </label>
                        <select
                          id="node-scheme"
                          value={nodeScheme}
                          onChange={(e) =>
                            setNodeScheme(e.target.value as 'http' | 'https')
                          }
                          className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                        >
                          <option value="http">Use HTTP connection</option>
                          <option value="https">Use SSL (HTTPS)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label
                          htmlFor="node-memory"
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          Total Memory (MB)
                        </label>
                        <input
                          id="node-memory"
                          type="number"
                          min={256}
                          value={nodeMemoryMb}
                          onChange={(e) => setNodeMemoryMb(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="node-mem-over"
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          Memory Over-Allocation (%)
                        </label>
                        <input
                          id="node-mem-over"
                          type="number"
                          min={-1}
                          value={nodeMemoryOver}
                          onChange={(e) => setNodeMemoryOver(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="node-disk"
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          Total Disk Space (MB)
                        </label>
                        <input
                          id="node-disk"
                          type="number"
                          min={1024}
                          value={nodeDiskMb}
                          onChange={(e) => setNodeDiskMb(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="node-disk-over"
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          Disk Over-Allocation (%)
                        </label>
                        <input
                          id="node-disk-over"
                          type="number"
                          min={-1}
                          value={nodeDiskOver}
                          onChange={(e) => setNodeDiskOver(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                      <div>
                        <label
                          htmlFor="alloc-ip"
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          Étape 2 · IP Address (Allocations)
                        </label>
                        <input
                          id="alloc-ip"
                          type="text"
                          value={allocationIp}
                          onChange={(e) => {
                            setAllocIpCustom(true);
                            setAllocationIp(e.target.value);
                          }}
                          placeholder="Ex: 51.222.53.92"
                          className="w-full px-3 py-1.5 text-xs font-mono bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="alloc-ports"
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          Étape 2 · Ports (plage / liste)
                        </label>
                        <input
                          id="alloc-ports"
                          type="text"
                          value={allocationPorts}
                          onChange={(e) => setAllocationPorts(e.target.value)}
                          placeholder="30120-30220"
                          className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                        />
                      </div>
                      <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-xs text-slate-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={nodePublic}
                          onChange={(e) => setNodePublic(e.target.checked)}
                          className="accent-[#1BD96A] rounded"
                        />
                        <span>Public</span>
                      </label>
                      <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-xs text-slate-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={nodeBehindProxy}
                          onChange={(e) => setNodeBehindProxy(e.target.checked)}
                          className="accent-[#1BD96A] rounded"
                        />
                        <span>Behind Proxy</span>
                      </label>
                    </div>

                    <p className="text-[11px] text-slate-400">
                      Nexus crée automatiquement la Location (<code className="text-slate-200">{nodeLocation || 'loc1'}</code>), la Node (<code className="text-slate-200">{nodeName || 'node 1'}</code>), les allocations (<code className="text-slate-200">{allocationIp || ipAddress}:{allocationPorts || '30120-30220'}</code>), génère le token Wings, exécute <code className="text-[#1BD96A]">wings configure</code> dans la console et lance <code className="text-[#1BD96A]">systemctl restart wings</code>.
                    </p>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-white/8 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[
                    {
                      id: 'live_ssh' as const,
                      title: 'Installation SSH réelle',
                      desc: 'Nexus se connecte en SSH au VPS et installe Pterodactyl + Nginx HTTP en direct.',
                    },
                    {
                      id: 'prepare_bundle' as const,
                      title: 'Script prêt + Identifiants',
                      desc: 'Génère le script autonome complet et les accès client immédiatement.',
                    },
                    {
                      id: 'simulate' as const,
                      title: 'Simulation du flux complet',
                      desc: 'Teste la requête et génère les accès client sans toucher de machine.',
                    },
                  ].map((modeOpt) => (
                    <button
                      key={modeOpt.id}
                      type="button"
                      onClick={() => setExecutionMode(modeOpt.id)}
                      className={`text-left p-3.5 rounded-lg border transition-colors ${
                        executionMode === modeOpt.id
                          ? 'bg-[#1BD96A]/10 border-[#1BD96A]/50 text-slate-100'
                          : 'bg-[#0B0F17] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-semibold">
                        {modeOpt.title}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        {modeOpt.desc}
                      </div>
                    </button>
                  ))}
                </div>

                {executionMode === 'live_ssh' && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 bg-[#0B0F17] border border-white/10 rounded-lg">
                    <div>
                      <label
                        htmlFor="ssh-auth-method"
                        className="block text-xs text-slate-300 mb-1.5"
                      >
                        Méthode SSH
                      </label>
                      <select
                        id="ssh-auth-method"
                        value={authMethod}
                        onChange={(e) =>
                          setAuthMethod(
                            e.target.value as 'password' | 'private_key'
                          )
                        }
                        className="w-full px-3 py-2 text-xs bg-[#111827] border border-white/10 rounded-lg text-slate-200 focus:outline-none focus:border-[#1BD96A]"
                      >
                        <option value="password">Mot de passe SSH</option>
                        <option value="private_key">Clé privée SSH</option>
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      {authMethod === 'password' ? (
                        <>
                          <label
                            htmlFor="ssh-password"
                            className="block text-xs text-slate-300 mb-1.5"
                          >
                            Mot de passe SSH (jamais sauvegardé sur disque)
                          </label>
                          <input
                            id="ssh-password"
                            type="password"
                            required
                            value={sshPassword}
                            onChange={(e) => setSshPassword(e.target.value)}
                            placeholder="Mot de passe root/sudo du VPS"
                            className="w-full px-3 py-2 text-xs bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                          />
                        </>
                      ) : (
                        <>
                          <label
                            htmlFor="ssh-key"
                            className="block text-xs text-slate-300 mb-1.5"
                          >
                            Clé privée SSH (OpenSSH PEM, jamais sauvegardée)
                          </label>
                          <textarea
                            id="ssh-key"
                            rows={3}
                            required
                            value={sshPrivateKey}
                            onChange={(e) => setSshPrivateKey(e.target.value)}
                            placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                            className="w-full px-3 py-2 text-xs font-mono bg-[#111827] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                          />
                        </>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-3">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => void runProvisionFlow({ repairMode: true })}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-amber-200 bg-amber-500/12 hover:bg-amber-500/22 border border-amber-400/35 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Wrench className="w-4 h-4" />
                    <span>Vérifier &amp; Réparer Panel / Nginx existant</span>
                  </button>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => void runProvisionFlow({ nodeOnlyMode: true })}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-sky-200 bg-sky-500/12 hover:bg-sky-500/22 border border-sky-400/35 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Cpu className="w-4 h-4" />
                    <span>Créer Node + Token + Restart Wings (VPS existant)</span>
                  </button>
                  {running && (
                    <button
                      type="button"
                      disabled={killing}
                      onClick={() => void handleKillProvision()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-red-200 bg-red-500/15 hover:bg-red-500/25 border border-red-500/45 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>
                        {killing
                          ? 'Arrêt en cours...'
                          : 'Kill l’installation'}
                      </span>
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={running}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {running ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    <span>
                      {running
                        ? 'Installation / configuration en cours...'
                        : 'Lancer l’installation automatique'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </section>

          {/* Live Steps & Logs */}
          {(steps.length > 0 || logs.length > 0) && (
            <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Exécution Nexus en cours
                </h3>
                <div className="flex items-center gap-3">
                  {running && (
                    <button
                      type="button"
                      disabled={killing}
                      onClick={() => void handleKillProvision()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-200 bg-red-500/15 hover:bg-red-500/25 border border-red-500/45 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>
                        {killing ? 'Arrêt...' : 'Kill l’installation'}
                      </span>
                    </button>
                  )}
                  <span className="text-xs font-mono text-[#1BD96A]">
                    {running ? 'En direct' : 'Terminé'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {steps.map((step) => (
                  <div
                    key={step.id}
                    className={`p-3 rounded-lg border text-xs ${
                      step.status === 'completed'
                        ? 'bg-[#161F30] border-[#1BD96A]/35 text-slate-100'
                        : step.status === 'error'
                          ? 'bg-red-500/10 border-red-500/40 text-red-200'
                          : 'bg-[#0B0F17] border-white/10 text-slate-300'
                    }`}
                  >
                    <div className="font-mono text-[11px] text-slate-400">
                      {step.status === 'completed'
                        ? 'Validé'
                        : step.status === 'error'
                          ? 'Erreur'
                          : step.status === 'running'
                            ? 'En cours'
                            : 'En attente'}
                    </div>
                    <div className="font-semibold mt-1">{step.label}</div>
                    <div className="text-slate-400 mt-0.5">{step.detail}</div>
                  </div>
                ))}
              </div>

              <div className="bg-[#0B0F17] border border-white/8 rounded-lg p-4 font-mono text-xs text-slate-300 space-y-1 max-h-64 overflow-y-auto">
                {logs.map((line, i) => (
                  <div key={i} className="break-all">
                    {line}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Client Return Bundle */}
          {activeJob && activeJob.clientCredentials && (
            <section className="bg-[#111827] border border-[#1BD96A]/35 rounded-xl p-6 lg:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/8 pb-4">
                <div>
                  <div className="text-xs font-medium text-[#1BD96A]">
                    Données renvoyées au client par Nexus
                  </div>
                  <h3 className="font-display text-lg font-semibold text-slate-50 mt-0.5">
                    {activeJob.vpsLabel} · Accès Panel Pterodactyl
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {safeExternalHref(activeJob.clientCredentials.panelUrl) && (
                    <a
                      href={safeExternalHref(activeJob.clientCredentials.panelUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Ouvrir le site Panel</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDownloadScript(activeJob)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Télécharger script .sh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        'json',
                        JSON.stringify(
                          {
                            ok: true,
                            jobId: activeJob.id,
                            clientCredentials: activeJob.clientCredentials,
                          },
                          null,
                          2
                        )
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedKey === 'json' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedKey === 'json'
                        ? 'JSON copié'
                        : 'Copier réponse JSON client'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[
                  {
                    key: 'url',
                    label: 'URL du Panel Pterodactyl',
                    value: activeJob.clientCredentials.panelUrl,
                  },
                  {
                    key: 'email',
                    label: 'E-mail de connexion',
                    value: activeJob.clientCredentials.loginEmail,
                  },
                  {
                    key: 'user',
                    label: 'Identifiant utilisateur',
                    value: activeJob.clientCredentials.username,
                  },
                  {
                    key: 'pass',
                    label: 'Mot de passe temporaire généré',
                    value: activeJob.clientCredentials.temporaryPassword,
                  },
                  {
                    key: 'sftp',
                    label: 'Hôte & Port SFTP',
                    value: `${activeJob.clientCredentials.sftpHost}:${activeJob.clientCredentials.sftpPort}`,
                  },
                  {
                    key: 'wings',
                    label: 'Nœud Wings (FQDN · Port)',
                    value: `${activeJob.clientCredentials.wingsNodeFqdn} · ${activeJob.clientCredentials.wingsDaemonPort}`,
                  },
                ].map((field) => (
                  <div
                    key={field.key}
                    className="bg-[#0B0F17] border border-white/10 rounded-lg p-3.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-400">
                        {field.label}
                      </div>
                      <div className="text-xs font-mono font-semibold text-slate-100 truncate mt-1 tabular-nums">
                        {field.value}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(field.key, field.value)}
                      aria-label={`Copier ${field.label}`}
                      className="p-1.5 text-slate-400 hover:text-[#1BD96A] shrink-0"
                    >
                      {copiedKey === field.key ? (
                        <Check className="w-3.5 h-3.5 text-[#1BD96A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>

              {activeJob.clientCredentials.nodeSetupSummary && (
                <div className="p-4 bg-[#0B0F17] border border-[#1BD96A]/25 rounded-lg space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[#1BD96A] flex items-center gap-2">
                      <Cpu className="w-4 h-4" />
                      <span>
                        Node &amp; Allocations Wings configurées automatiquement
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                      Location: {activeJob.clientCredentials.nodeSetupSummary.locationShort} · Node: {activeJob.clientCredentials.nodeSetupSummary.nodeName}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="bg-[#111827] border border-white/8 rounded-md p-2.5">
                      <div className="text-[11px] text-slate-400">Connexion &amp; Proxy</div>
                      <div className="font-mono text-slate-100 mt-0.5">
                        {activeJob.clientCredentials.nodeSetupSummary.scheme.toUpperCase()} ·{' '}
                        {activeJob.clientCredentials.nodeSetupSummary.behindProxy
                          ? 'Behind Proxy'
                          : 'Direct'}{' '}
                        ·{' '}
                        {activeJob.clientCredentials.nodeSetupSummary.public
                          ? 'Public'
                          : 'Privé'}
                      </div>
                    </div>
                    <div className="bg-[#111827] border border-white/8 rounded-md p-2.5">
                      <div className="text-[11px] text-slate-400">RAM &amp; Disque (Over-Alloc)</div>
                      <div className="font-mono text-slate-100 mt-0.5 tabular-nums">
                        {activeJob.clientCredentials.nodeSetupSummary.memoryMb} MB ({activeJob.clientCredentials.nodeSetupSummary.memoryOverallocate}) /{' '}
                        {activeJob.clientCredentials.nodeSetupSummary.diskMb} MB ({activeJob.clientCredentials.nodeSetupSummary.diskOverallocate})
                      </div>
                    </div>
                    <div className="bg-[#111827] border border-white/8 rounded-md p-2.5">
                      <div className="text-[11px] text-slate-400">Allocations</div>
                      <div className="font-mono text-slate-100 mt-0.5 tabular-nums">
                        {activeJob.clientCredentials.nodeSetupSummary.allocationIp} :{' '}
                        {activeJob.clientCredentials.nodeSetupSummary.allocationPorts}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-[#111827] border border-white/8 rounded-md px-3 py-2">
                    <code className="text-[11px] font-mono text-slate-200 truncate">
                      {activeJob.clientCredentials.nodeSetupSummary.wingsConfigureCommandPreview}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          'wings-cmd',
                          activeJob.clientCredentials!.nodeSetupSummary!
                            .wingsConfigureCommandPreview
                        )
                      }
                      aria-label="Copier commande Wings"
                      className="p-1 text-slate-400 hover:text-[#1BD96A] shrink-0"
                    >
                      {copiedKey === 'wings-cmd' ? (
                        <Check className="w-3.5 h-3.5 text-[#1BD96A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-white/8 space-y-2">
                <div className="text-xs font-medium text-slate-300">
                  Instructions transmises au client ({activeJob.clientCredentials.adminNote})
                </div>
                <ul className="space-y-1 text-xs text-slate-400">
                  {activeJob.clientCredentials.firstSteps.map((step, idx) => (
                    <li key={idx}>
                      {idx + 1}. {step}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          {/* Provisioning Jobs History */}
          {jobs.length > 0 && (
            <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-white/8">
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Historique des installations VPS ({jobs.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                      <th className="py-2.5 px-6">VPS & Client</th>
                      <th className="py-2.5 px-4">IP & Machine</th>
                      <th className="py-2.5 px-4">Mode & État</th>
                      <th className="py-2.5 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/6 text-xs">
                    {jobs.map((job) => (
                      <tr
                        key={job.id}
                        className="hover:bg-white/3 transition-colors"
                      >
                        <td className="py-3 px-6">
                          <div className="font-medium text-slate-100">
                            {job.vpsLabel}
                          </div>
                          <div className="text-slate-400 mt-0.5">
                            {job.clientCredentials?.loginEmail ?? 'En cours'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                          {job.ipAddress}:{job.sshPort} · {job.machineType}
                        </td>
                        <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                          {job.executionMode} ·{' '}
                          <span
                            className={
                              job.status === 'completed'
                                ? 'text-[#1BD96A]'
                                : job.status === 'failed'
                                  ? 'text-red-400'
                                  : 'text-amber-300'
                            }
                          >
                            {job.status === 'completed'
                              ? 'Terminé'
                              : job.status === 'failed'
                                ? 'Échec'
                                : 'En cours'}
                          </span>
                        </td>
                        <td className="py-3 px-6 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {job.status === 'running' && (
                              <button
                                type="button"
                                disabled={killing}
                                onClick={() => void handleKillProvision(job.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-200 bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                              >
                                <Square className="w-3 h-3 fill-current" />
                                <span>Kill</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setActiveJob(job)}
                              className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                            >
                              Voir accès
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteJob(job.id)}
                              aria-label={`Supprimer ${job.vpsLabel}`}
                              className="p-1.5 text-slate-400 hover:text-red-400 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Nexus Self-Learning Error Memory */}
          <section className="bg-[#111827] border border-white/8 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/8 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BrainCircuit className="w-4 h-4 text-[#1BD96A]" />
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Mémoire des erreurs apprises par Nexus ({learnedSolutions.length})
                </h3>
              </div>
              <span className="text-[11px] text-slate-400">
                Chaque erreur résolue via la console, l’IA et Internet est mémorisée automatiquement.
              </span>
            </div>

            {learnedSolutions.length === 0 ? (
              <div className="p-6 text-xs text-slate-400">
                Aucune erreur mémorisée pour le moment. Dès qu’une erreur SSH, Minecraft ou FiveM est détectée et résolue, Nexus enregistre la solution ici pour les prochaines installations.
              </div>
            ) : (
              <div className="divide-y divide-white/6 max-h-80 overflow-y-auto">
                {learnedSolutions.map((sol) => (
                  <div
                    key={sol.id}
                    className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-white/8 text-[11px] font-mono text-[#1BD96A]">
                          {sol.domain === 'vps_ptero'
                            ? 'VPS Pterodactyl'
                            : sol.domain === 'minecraft'
                              ? 'Minecraft'
                              : 'FiveM'}
                        </span>
                        <span className="font-mono font-semibold text-slate-100">
                          {sol.errorSignature}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                          {sol.timesSucceeded}/{sol.timesApplied} réussites
                        </span>
                      </div>
                      <div className="text-slate-300">{sol.diagnosis}</div>
                      <div className="text-[11px] text-slate-400">
                        Solution appliquée : {sol.fixSummary}
                      </div>
                      {sol.sources && sol.sources.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px]">
                          {sol.sources
                            .map((s) => ({
                              ...s,
                              safeHref: safeExternalHref(s.uri),
                            }))
                            .filter(
                              (s): s is typeof s & { safeHref: string } =>
                                Boolean(s.safeHref)
                            )
                            .map((src, idx) => (
                              <a
                                key={idx}
                                href={src.safeHref}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-sky-300 hover:underline truncate max-w-[240px]"
                              >
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span className="truncate">{src.title}</span>
                              </a>
                            ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteLearnedSolution(sol.id)}
                      aria-label={`Supprimer ${sol.errorSignature}`}
                      className="p-1.5 text-slate-400 hover:text-red-400 shrink-0 self-start"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {subTab === 'webhook' && (
        <section className="bg-[#111827] border border-white/8 rounded-xl p-6 lg:p-8 space-y-6">
          <div className="space-y-2">
            <h2 className="font-display text-lg font-semibold text-slate-100">
              Connecter votre site de vente VPS à Nexus
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed max-w-3xl">
              Lorsqu’un client achète un VPS sur votre site et clique sur
              « Installation auto de Pterodactyl », votre serveur backend
              envoie une requête POST authentifiée vers Nexus. Nexus installe
              Pterodactyl sur le VPS et renvoie immédiatement un objet JSON
              contenant les accès à afficher au client.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-[#0B0F17] border border-white/10 rounded-lg p-4 space-y-1">
              <div className="text-xs text-slate-400">
                Endpoint d’installation automatique
              </div>
              <div className="text-xs font-mono text-[#1BD96A] break-all">
                POST {webhookOrigin}/api/webhook/pterodactyl/install
              </div>
            </div>
            <div className="bg-[#0B0F17] border border-white/10 rounded-lg p-4 space-y-1">
              <div className="text-xs text-slate-400">
                Authentification API (Settings &gt; Secrets)
              </div>
              <div className="text-xs font-mono text-slate-200 break-all">
                {webhookInfo?.configuredInEnv
                  ? 'Clé NEXUS_PROVISION_API_KEY configurée côté serveur.'
                  : `Jeton temporaire de test : ${webhookInfo?.previewToken ?? '...'} (définissez NEXUS_PROVISION_API_KEY en production)`}
              </div>
            </div>
          </div>

          <div className="bg-[#0B0F17] border border-white/10 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-white/8 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-200">
                Exemple d’intégration depuis votre site vendeur (Fetch API)
              </span>
              <button
                type="button"
                onClick={() => handleCopy('snippet', fetchSnippet)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 rounded transition-colors whitespace-nowrap shrink-0"
              >
                {copiedKey === 'snippet' ? (
                  <Check className="w-3.5 h-3.5 text-[#1BD96A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'snippet' ? 'Copié' : 'Copier'}</span>
              </button>
            </div>
            <pre className="p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
              {fetchSnippet}
            </pre>
          </div>
        </section>
      )}

      {subTab === 'stacks' && <StackInstallerPanel />}
    </div>
  );
}
