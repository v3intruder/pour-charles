import { useState, type FormEvent } from 'react';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import type { AdminAuthStatus } from '../types/craftpilot';

interface AdminAuthGateProps {
  status: AdminAuthStatus;
  onAuthenticated: (token: string, nextStatus: AdminAuthStatus) => void;
}

export function AdminAuthGate({
  status,
  onAuthenticated,
}: AdminAuthGateProps) {
  const [username, setUsername] = useState(
    status.needsSetup ? 'admin' : status.username || ''
  );
  const [adminLabel, setAdminLabel] = useState('Administrateur Principal');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (status.needsSetup) {
      if (username.trim().length < 2) {
        setError(
          'Choisissez un nom d’utilisateur d’au moins 2 caractères.'
        );
        return;
      }
      if (password.length < 8) {
        setError(
          'Choisissez un mot de passe administrateur d’au moins 8 caractères.'
        );
        return;
      }
      if (password !== confirmPassword) {
        setError('Les deux mots de passe ne correspondent pas.');
        return;
      }
    } else if (password.length === 0) {
      setError('Entrez votre mot de passe administrateur.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = status.needsSetup
        ? '/api/admin/setup'
        : '/api/admin/login';
      const body = status.needsSetup
        ? { username: username.trim(), password, adminLabel }
        : { username: username.trim() || undefined, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        token?: string;
        status?: AdminAuthStatus;
        error?: string;
      };
      if (!res.ok || !data.token || !data.status) {
        setError(data.error || 'Authentification refusée.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(data.token, data.status);
    } catch {
      setError('Impossible de joindre le serveur Nexus.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[#111827] border border-white/10 rounded-xl p-7 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5 text-[#1BD96A] text-xs font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Panel réservé aux administrateurs</span>
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-50">
            Nexus · Accès Administrateur
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {status.needsSetup
              ? 'Définissez le mot de passe maître pour verrouiller l’accès au panel Nexus et à la gestion de vos domaines.'
              : 'Connectez-vous pour piloter vos serveurs, l’automatisation VPS et la passerelle API entreprise.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="admin-username"
              className="block text-xs font-medium text-slate-300"
            >
              Nom d’utilisateur
            </label>
            <input
              id="admin-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={
                status.needsSetup
                  ? 'admin'
                  : 'Nom d’utilisateur ou nom affiché (optionnel)'
              }
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
            />
          </div>

          {status.needsSetup && (
            <div className="space-y-1.5">
              <label
                htmlFor="admin-label"
                className="block text-xs font-medium text-slate-300"
              >
                Nom complet / affiché
              </label>
              <input
                id="admin-label"
                type="text"
                value={adminLabel}
                onChange={(e) => setAdminLabel(e.target.value)}
                placeholder="Administrateur Principal"
                className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="admin-password"
              className="block text-xs font-medium text-slate-300"
            >
              {status.needsSetup
                ? 'Nouveau mot de passe administrateur'
                : 'Mot de passe administrateur'}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="admin-password"
                type="password"
                autoComplete={
                  status.needsSetup ? 'new-password' : 'current-password'
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  status.needsSetup
                    ? 'Minimum 8 caractères...'
                    : 'Saisissez le mot de passe...'
                }
                className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
              />
            </div>
          </div>

          {status.needsSetup && (
            <div className="space-y-1.5">
              <label
                htmlFor="admin-password-confirm"
                className="block text-xs font-medium text-slate-300"
              >
                Confirmer le mot de passe
              </label>
              <input
                id="admin-password-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Répétez le mot de passe..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1BD96A]"
          >
            <Lock className="w-4 h-4" />
            <span>
              {submitting
                ? 'Vérification...'
                : status.needsSetup
                  ? 'Activer le panel administrateur'
                  : 'Déverrouiller Nexus'}
            </span>
          </button>
        </form>

        <div className="pt-4 border-t border-white/8 text-[11px] text-slate-500 leading-relaxed">
          {status.configuredViaEnv
            ? 'Le mot de passe maître est géré via la variable serveur NEXUS_ADMIN_PASSWORD.'
            : 'Astuce : vous pouvez aussi définir NEXUS_ADMIN_PASSWORD dans les secrets serveur à tout moment.'}
        </div>
      </div>
    </div>
  );
}
