import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Layers,
  Loader2,
  Play,
  Trash2,
} from 'lucide-react';
import type {
  InstallableStackId,
  StackCatalogItem,
  StackInstallJob,
  VpsExecutionMode,
  VpsMachineType,
  VpsProvisionProgressEvent,
  VpsProvisionStep,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';

const MACHINE_OPTIONS: { value: VpsMachineType; label: string }[] = [
  { value: 'ubuntu_24_04', label: 'Ubuntu 24.04 LTS' },
  { value: 'ubuntu_22_04', label: 'Ubuntu 22.04 LTS' },
  { value: 'debian_12', label: 'Debian 12 (Bookworm)' },
  { value: 'rocky_9', label: 'Rocky Linux 9' },
  { value: 'almalinux_9', label: 'AlmaLinux 9' },
];

export function StackInstallerPanel() {
  const [catalog, setCatalog] = useState<StackCatalogItem[]>([]);
  const [selectedStacks, setSelectedStacks] = useState<InstallableStackId[]>([
    'docker_compose',
    'security_ufw_fail2ban',
    'nexus_telemetry_agent',
  ]);
  const [vpsLabel, setVpsLabel] = useState('Nœud Production #01');
  const [ipAddress, setIpAddress] = useState('203.0.113.55');
  const [sshPort, setSshPort] = useState('22');
  const [sshUser, setSshUser] = useState('root');
  const [authMethod, setAuthMethod] = useState<'password' | 'private_key'>(
    'password'
  );
  const [sshPassword, setSshPassword] = useState('');
  const [sshPrivateKey, setSshPrivateKey] = useState('');
  const [machineType, setMachineType] =
    useState<VpsMachineType>('ubuntu_24_04');
  const [executionMode, setExecutionMode] =
    useState<VpsExecutionMode>('simulate');
  const [domain, setDomain] = useState('');
  const [adminEmail, setAdminEmail] = useState('');

  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<VpsProvisionStep[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [activeJob, setActiveJob] = useState<StackInstallJob | null>(null);
  const [jobs, setJobs] = useState<StackInstallJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const [catRes, jobsRes] = await Promise.all([
          adminFetch('/api/stacks/catalog'),
          adminFetch('/api/stacks/jobs'),
        ]);
        if (catRes.ok) {
          const d = (await catRes.json()) as { catalog?: StackCatalogItem[] };
          setCatalog(d.catalog ?? []);
        }
        if (jobsRes.ok) {
          const d = (await jobsRes.json()) as { jobs?: StackInstallJob[] };
          const list = d.jobs ?? [];
          setJobs(list);
          if (list.length > 0) setActiveJob(list[0]);
        }
      } catch {
        // Ignore load errors
      }
    }
    void load();
  }, []);

  function toggleStack(id: InstallableStackId) {
    setSelectedStacks((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleRun(e: FormEvent) {
    e.preventDefault();
    if (selectedStacks.length === 0) {
      setError('Sélectionnez au moins un module à installer.');
      return;
    }
    setRunning(true);
    setError(null);
    setSteps([]);
    setLogs([]);

    try {
      const res = await adminFetch('/api/stacks/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vpsLabel,
          ipAddress,
          sshPort: Number.parseInt(sshPort, 10) || 22,
          sshUser,
          authMethod: executionMode === 'live_ssh' ? authMethod : 'none',
          sshPassword:
            executionMode === 'live_ssh' && authMethod === 'password'
              ? sshPassword
              : undefined,
          sshPrivateKey:
            executionMode === 'live_ssh' && authMethod === 'private_key'
              ? sshPrivateKey
              : undefined,
          machineType,
          executionMode,
          stacks: selectedStacks,
          domain: domain.trim() || undefined,
          adminEmail: adminEmail.trim() || undefined,
          nexusTelemetryEndpoint: `${window.location.origin}/api/nexus/v1/telemetry`,
        }),
      });

      if (!res.ok || !res.body) {
        const txt = await res.text().catch(() => '');
        throw new Error(txt || 'Erreur serveur lors de l’installation.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const raw of events) {
          const line = raw.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          const ev = JSON.parse(line.slice(6)) as VpsProvisionProgressEvent & {
            job?: StackInstallJob;
          };
          if (ev.type === 'step' && ev.step) {
            setSteps((prev) => {
              const idx = prev.findIndex((s) => s.id === ev.step!.id);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = ev.step!;
                return next;
              }
              return [...prev, ev.step!];
            });
          } else if (ev.type === 'log' && ev.logLine) {
            setLogs((prev) => [...prev, ev.logLine!]);
          } else if (ev.type === 'complete' && ev.job) {
            setActiveJob(ev.job);
            setJobs((prev) => [
              ev.job!,
              ...prev.filter((item) => item.id !== ev.job!.id),
            ]);
          } else if (ev.type === 'error') {
            throw new Error(ev.error || 'Échec du déploiement multi-stacks.');
          }
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible d’exécuter l’installation.'
      );
    } finally {
      setRunning(false);
    }
  }

  async function handleCopyScript(script: string) {
    await navigator.clipboard.writeText(script);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 1800);
  }

  function handleDownloadScript(job: StackInstallJob) {
    const blob = new Blob([job.installScript], { type: 'text/x-shellscript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-stacks-${job.ipAddress}.sh`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleDeleteJob(id: string) {
    const res = await adminFetch(`/api/stacks/jobs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setJobs((prev) => {
        const next = prev.filter((j) => j.id !== id);
        if (activeJob?.id === id) setActiveJob(next[0] ?? null);
        return next;
      });
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-200">
          {error}
        </div>
      )}

      <form
        onSubmit={handleRun}
        className="bg-[#111827] border border-white/8 rounded-xl p-6 lg:p-8 space-y-6"
      >
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Auto-Installation Multi-Stacks &amp; Services Hébergeur
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Installez en une seule commande Docker, Nginx + SSL Let’s Encrypt,
            MariaDB, PostgreSQL + Redis, Pare-feu UFW + Fail2Ban, Node.js, Java
            21 et la sonde de télémétrie Nexus sur n’importe quel VPS.
          </p>
        </div>

        {/* Stack Catalog Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {catalog.map((item) => {
            const checked = selectedStacks.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleStack(item.id)}
                className={`text-left p-4 rounded-xl border transition-colors space-y-2 ${
                  checked
                    ? 'bg-[#1BD96A]/10 border-[#1BD96A]/50'
                    : 'bg-[#0B0F17] border-white/8 hover:border-white/20'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-mono text-slate-400">
                    {item.category}
                  </span>
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                      checked
                        ? 'bg-[#1BD96A] border-[#1BD96A] text-[#0B0F17]'
                        : 'border-white/20'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" />}
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-100">
                  {item.name}
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {item.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* Target VPS Form */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-white/8">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Nom du serveur / VPS
            </label>
            <input
              type="text"
              value={vpsLabel}
              onChange={(e) => setVpsLabel(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              IP ou Hôte SSH
            </label>
            <input
              type="text"
              required
              value={ipAddress}
              onChange={(e) => setIpAddress(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Système Linux
            </label>
            <select
              value={machineType}
              onChange={(e) =>
                setMachineType(e.target.value as VpsMachineType)
              }
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            >
              {MACHINE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Domaine SSL (si Nginx sélectionné)
            </label>
            <input
              type="text"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="Ex: app.monhebergeur.fr"
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              E-mail Certbot SSL (optionnel)
            </label>
            <input
              type="email"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              placeholder="admin@monhebergeur.fr"
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Mode d’exécution
            </label>
            <select
              value={executionMode}
              onChange={(e) =>
                setExecutionMode(e.target.value as VpsExecutionMode)
              }
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100"
            >
              <option value="simulate">Simulation + Vérification script</option>
              <option value="prepare_bundle">Préparer le script .sh uniquement</option>
              <option value="live_ssh">Déploiement SSH réel en direct</option>
            </select>
          </div>
        </div>

        {executionMode === 'live_ssh' && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 bg-[#0B0F17] border border-white/10 rounded-lg">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Utilisateur SSH
              </label>
              <input
                type="text"
                value={sshUser}
                onChange={(e) => setSshUser(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono bg-[#111827] border border-white/10 rounded-md text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Port SSH
              </label>
              <input
                type="number"
                value={sshPort}
                onChange={(e) => setSshPort(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono bg-[#111827] border border-white/10 rounded-md text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Méthode SSH
              </label>
              <select
                value={authMethod}
                onChange={(e) =>
                  setAuthMethod(e.target.value as 'password' | 'private_key')
                }
                className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-white/10 rounded-md text-slate-100"
              >
                <option value="password">Mot de passe SSH</option>
                <option value="private_key">Clé privée SSH</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                {authMethod === 'password' ? 'Mot de passe SSH' : 'Clé privée PEM'}
              </label>
              {authMethod === 'password' ? (
                <input
                  type="password"
                  value={sshPassword}
                  onChange={(e) => setSshPassword(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-white/10 rounded-md text-slate-100"
                />
              ) : (
                <textarea
                  rows={2}
                  value={sshPrivateKey}
                  onChange={(e) => setSshPrivateKey(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-[#111827] border border-white/10 rounded-md text-slate-100"
                />
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400">
            <Layers className="w-3.5 h-3.5 inline mr-1.5 text-[#1BD96A]" />
            <span>{selectedStacks.length} module(s) sélectionné(s)</span>
          </div>
          <button
            type="submit"
            disabled={running}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {running ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            <span>
              {running
                ? 'Installation en cours...'
                : 'Lancer l’auto-installation'}
            </span>
          </button>
        </div>
      </form>

      {(steps.length > 0 || logs.length > 0) && (
        <section className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {steps.map((s) => (
              <div
                key={s.id}
                className="bg-[#0B0F17] border border-white/8 rounded-lg p-3 space-y-1"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                  <CheckCircle2
                    className={`w-3.5 h-3.5 ${
                      s.status === 'completed'
                        ? 'text-[#1BD96A]'
                        : s.status === 'error'
                          ? 'text-red-400'
                          : 'text-amber-300'
                    }`}
                  />
                  <span>{s.label}</span>
                </div>
                <div className="text-[11px] text-slate-400">{s.detail}</div>
              </div>
            ))}
          </div>
          {logs.length > 0 && (
            <pre className="p-3.5 bg-[#0B0F17] border border-white/8 rounded-lg text-[11px] font-mono text-slate-300 max-h-56 overflow-y-auto">
              {logs.join('\n')}
            </pre>
          )}
        </section>
      )}

      {activeJob && (
        <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-100">
                Résultat : {activeJob.vpsLabel} ({activeJob.ipAddress})
              </h3>
              <p className="text-xs text-[#1BD96A] mt-0.5">
                {activeJob.summaryNote}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyScript(activeJob.installScript)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md whitespace-nowrap shrink-0"
              >
                {copiedScript ? (
                  <Check className="w-3.5 h-3.5 text-[#1BD96A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedScript ? 'Copié' : 'Copier le script'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadScript(activeJob)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Télécharger .sh</span>
              </button>
            </div>
          </div>

          <pre className="p-4 bg-[#0B0F17] border border-white/8 rounded-lg text-[11px] font-mono text-slate-300 overflow-x-auto max-h-72">
            {activeJob.installScript}
          </pre>

          {jobs.length > 1 && (
            <div className="pt-3 border-t border-white/8 space-y-2">
              <div className="text-xs font-medium text-slate-400">
                Historique des déploiements multi-stacks ({jobs.length})
              </div>
              <div className="space-y-1.5">
                {jobs.slice(0, 6).map((j) => (
                  <div
                    key={j.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0B0F17] border border-white/8 rounded-lg text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveJob(j)}
                      className="text-left flex-1 truncate text-slate-200 hover:text-[#1BD96A]"
                    >
                      {j.vpsLabel} · {j.ipAddress} · {j.stacks.length} modules
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteJob(j.id)}
                      className="text-slate-500 hover:text-red-400 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
