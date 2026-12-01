import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  KeyRound,
  Layers,
  Lock,
  RotateCcw,
  ScrollText,
  ShieldCheck,
  Terminal,
  UserCheck,
} from 'lucide-react';
import type {
  AdminAuthStatus,
  PersonalSandboxSummary,
  PterodactylConnectionState,
  VirtualFileInfo,
} from '../types/craftpilot';
import { adminFetch, setAdminToken } from '../utils/adminAuth';

interface AdminAccountViewProps {
  status: AdminAuthStatus;
  onStatusUpdated: (nextStatus: AdminAuthStatus) => void;
  onLockSession: () => void;
  onOpenAuditLogs: () => void;
  onOpenInventory: () => void;
  onSandboxReset: (
    nextState: PterodactylConnectionState,
    files: VirtualFileInfo[]
  ) => void;
  onBackToExplorer: () => void;
}

export function AdminAccountView({
  status,
  onStatusUpdated,
  onLockSession,
  onOpenAuditLogs,
  onOpenInventory,
  onSandboxReset,
  onBackToExplorer,
}: AdminAccountViewProps) {
  const [username, setUsername] = useState(status.username || 'admin');
  const [adminLabel, setAdminLabel] = useState(
    status.adminLabel || 'Administrateur Nexus'
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null);
  const [passwordErr, setPasswordErr] = useState<string | null>(null);
  const [sandboxSummary, setSandboxSummary] =
    useState<PersonalSandboxSummary | null>(null);
  const [resettingSandbox, setResettingSandbox] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);

  useEffect(() => {
    async function loadPersonalSandbox() {
      try {
        const res = await adminFetch('/api/sandbox/personal');
        if (res.ok) {
          const data = (await res.json()) as {
            summary?: PersonalSandboxSummary;
          };
          if (data.summary) setSandboxSummary(data.summary);
        }
      } catch {
        // Non-blocking
      }
    }
    void loadPersonalSandbox();
  }, [status.username]);

  async function handleResetPersonalSandbox() {
    setResettingSandbox(true);
    try {
      const res = await adminFetch('/api/sandbox/personal/reset', {
        method: 'POST',
      });
      const data = (await res.json()) as {
        summary?: PersonalSandboxSummary;
        connection?: PterodactylConnectionState;
        files?: VirtualFileInfo[];
      };
      if (res.ok && data.summary) {
        setSandboxSummary(data.summary);
        if (data.connection) {
          onSandboxReset(data.connection, data.files ?? []);
        }
      }
    } finally {
      setResettingSandbox(false);
    }
  }

  async function handleUpdateProfile(e: FormEvent) {
    e.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);
    setSavingProfile(true);
    try {
      const res = await adminFetch('/api/admin/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, adminLabel }),
      });
      const data = (await res.json()) as {
        token?: string;
        status?: AdminAuthStatus;
        error?: string;
      };
      if (!res.ok || !data.status || !data.token) {
        setProfileErr(data.error || 'Mise à jour impossible.');
        return;
      }
      setAdminToken(data.token);
      onStatusUpdated(data.status);
      setProfileMsg('Profil et nom d’utilisateur enregistrés.');
    } catch {
      setProfileErr('Erreur réseau lors de la sauvegarde du profil.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPasswordMsg(null);
    setPasswordErr(null);

    if (newPassword.length < 8) {
      setPasswordErr(
        'Le nouveau mot de passe doit contenir au moins 8 caractères.'
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordErr('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await adminFetch('/api/admin/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        status?: AdminAuthStatus;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setPasswordErr(data.error || 'Changement de mot de passe refusé.');
        return;
      }
      if (data.token) {
        setAdminToken(data.token);
      }
      if (data.status) {
        onStatusUpdated(data.status);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordMsg(
        'Mot de passe administrateur mis à jour. Toutes les anciennes sessions ont été révoquées.'
      );
    } catch {
      setPasswordErr('Erreur lors de la mise à jour du mot de passe.');
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleRevokeAllSessions() {
    setRevokingSessions(true);
    try {
      await adminFetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // Lock locally regardless
    } finally {
      setRevokingSessions(false);
      onLockSession();
    }
  }

  return (
    <div className="space-y-8">
      {/* Identity Overview */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 lg:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/8 pb-5">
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
              Compte Administrateur Nexus
            </h1>
            <p className="text-sm text-slate-300">
              Consultez votre identité de session, modifiez votre nom
              d’utilisateur et gérez la sécurité du panel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenAuditLogs}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ScrollText className="w-3.5 h-3.5 text-[#1BD96A]" />
              <span>Voir le fichier log (.log)</span>
            </button>
            <button
              type="button"
              disabled={revokingSessions}
              onClick={() => void handleRevokeAllSessions()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {revokingSessions
                  ? 'Révocation...'
                  : 'Révoquer toutes les sessions'}
              </span>
            </button>
            <button
              type="button"
              onClick={onLockSession}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Verrouiller la session</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-lg bg-[#0B0F17] border border-white/8">
            <div className="text-xs text-slate-400">Nom d’utilisateur</div>
            <div className="text-base font-mono font-semibold text-[#1BD96A] mt-1">
              @{status.username || 'admin'}
            </div>
          </div>
          <div className="p-4 rounded-lg bg-[#0B0F17] border border-white/8">
            <div className="text-xs text-slate-400">Nom affiché</div>
            <div className="text-base font-semibold text-slate-100 mt-1 truncate">
              {status.adminLabel}
            </div>
          </div>
          <div className="p-4 rounded-lg bg-[#0B0F17] border border-white/8">
            <div className="text-xs text-slate-400">Rôle & Accès</div>
            <div className="text-sm font-medium text-slate-100 mt-1.5 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#1BD96A]" />
              <span>Administrateur Complet</span>
            </div>
          </div>
          <div className="p-4 rounded-lg bg-[#0B0F17] border border-white/8">
            <div className="text-xs text-slate-400">Expiration session</div>
            <div className="text-xs font-mono text-slate-200 mt-2 tabular-nums">
              {status.sessionExpiresAt
                ? new Date(status.sessionExpiresAt).toLocaleString('fr-FR')
                : 'Session active (12h)'}
            </div>
          </div>
        </div>
      </section>

      {/* Personal Sandbox Backup Section */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-[#161F30] border border-white/10 flex items-center justify-center shrink-0">
            <Terminal className="w-5 h-5 text-[#1BD96A]" />
          </div>
          <div className="space-y-1 min-w-0">
            <h2 className="font-display text-base font-semibold text-slate-100">
              Panel de test personnel sauvegardé
            </h2>
            <p className="text-xs text-slate-400">
              Fichier isolé pour{' '}
              <code className="text-[#1BD96A]">@{status.username || 'admin'}</code>
              {sandboxSummary
                ? ` · ${sandboxSummary.fileCount} fichier(s) · ${sandboxSummary.allocation} · ${sandboxSummary.powerState}`
                : ' · Chargement...'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenInventory}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Voir Projets &amp; Machines</span>
          </button>
          <button
            type="button"
            disabled={resettingSandbox}
            onClick={() => void handleResetPersonalSandbox()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Réinitialiser</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile Form */}
        <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <UserCheck className="w-4 h-4 text-[#1BD96A] shrink-0" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Identité & Nom d’utilisateur
            </h2>
          </div>

          <form onSubmit={handleUpdateProfile} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="account-username"
                className="block text-xs font-medium text-slate-300"
              >
                Nom d’utilisateur (utilisé dans les logs et la connexion)
              </label>
              <input
                id="account-username"
                type="text"
                disabled={status.configuredViaEnv}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 disabled:opacity-60 focus:outline-none focus:border-[#1BD96A]"
              />
              {status.configuredViaEnv && (
                <p className="text-[11px] text-slate-500">
                  Défini via la variable serveur NEXUS_ADMIN_USERNAME.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="account-label"
                className="block text-xs font-medium text-slate-300"
              >
                Nom complet / affiché
              </label>
              <input
                id="account-label"
                type="text"
                value={adminLabel}
                onChange={(e) => setAdminLabel(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
              />
            </div>

            {profileErr && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                {profileErr}
              </div>
            )}
            {profileMsg && (
              <div className="p-3 rounded-lg bg-[#1BD96A]/10 border border-[#1BD96A]/35 text-xs text-[#1BD96A] flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{profileMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={savingProfile}
              className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {savingProfile ? 'Enregistrement...' : 'Enregistrer le profil'}
            </button>
          </form>
        </section>

        {/* Password Change Form */}
        <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-[#1BD96A] shrink-0" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Mot de passe administrateur
            </h2>
          </div>

          {status.configuredViaEnv ? (
            <div className="p-4 rounded-lg bg-[#0B0F17] border border-white/8 text-xs text-slate-300 leading-relaxed">
              Le mot de passe maître est géré directement par la variable
              d’environnement serveur{' '}
              <code className="text-[#1BD96A]">NEXUS_ADMIN_PASSWORD</code>.
              Modifiez-la dans les paramètres secrets pour changer le mot de
              passe.
            </div>
          ) : (
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="current-pwd"
                  className="block text-xs font-medium text-slate-300"
                >
                  Mot de passe actuel
                </label>
                <input
                  id="current-pwd"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="new-pwd"
                  className="block text-xs font-medium text-slate-300"
                >
                  Nouveau mot de passe (min. 8 caractères)
                </label>
                <input
                  id="new-pwd"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="confirm-new-pwd"
                  className="block text-xs font-medium text-slate-300"
                >
                  Confirmer le nouveau mot de passe
                </label>
                <input
                  id="confirm-new-pwd"
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                />
              </div>

              {passwordErr && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                  {passwordErr}
                </div>
              )}
              {passwordMsg && (
                <div className="p-3 rounded-lg bg-[#1BD96A]/10 border border-[#1BD96A]/35 text-xs text-[#1BD96A] flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{passwordMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={savingPassword}
                className="px-4 py-2 text-xs font-semibold text-slate-100 bg-white/5 hover:bg-white/10 border border-white/10 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {savingPassword
                  ? 'Mise à jour...'
                  : 'Modifier le mot de passe'}
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
