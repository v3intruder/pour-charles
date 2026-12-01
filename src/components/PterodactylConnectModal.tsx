import { useEffect, useState } from 'react';
import { Lock, Server, X } from 'lucide-react';
import type {
  PterodactylConnectionState,
  ServerBlueprint,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';

interface PterodactylConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  current: PterodactylConnectionState;
  activeBlueprint?: ServerBlueprint | null;
  onConnected: (
    nextState: PterodactylConnectionState,
    files: unknown[],
    updatedBlueprint?: ServerBlueprint
  ) => void;
  onDisconnectToSandbox: () => Promise<void>;
}

export function PterodactylConnectModal({
  isOpen,
  onClose,
  current,
  activeBlueprint,
  onConnected,
  onDisconnectToSandbox,
}: PterodactylConnectModalProps) {
  const [panelUrl, setPanelUrl] = useState('');
  const [serverId, setServerId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [saveToProject, setSaveToProject] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (activeBlueprint?.pterodactylBinding?.targetType === 'linked_panel') {
      setPanelUrl(activeBlueprint.pterodactylBinding.panelUrl ?? '');
      setServerId(activeBlueprint.pterodactylBinding.serverId ?? '');
    }
    setSaveToProject(Boolean(activeBlueprint));
  }, [isOpen, activeBlueprint]);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await adminFetch('/api/pterodactyl/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          panelUrl,
          serverId,
          apiKey,
          blueprintId: activeBlueprint?.id,
          saveToProject: Boolean(activeBlueprint && saveToProject),
        }),
      });
      const data = (await res.json()) as {
        connection?: PterodactylConnectionState;
        files?: unknown[];
        blueprint?: ServerBlueprint;
        error?: string;
      };
      if (!res.ok || !data.connection) {
        throw new Error(data.error || 'Connexion Pterodactyl impossible.');
      }
      setApiKey('');
      onConnected(data.connection, data.files ?? [], data.blueprint);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur lors de la connexion au panel.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ptero-modal-title"
    >
      <div className="w-full max-w-lg bg-[#111827] border border-white/12 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/8 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Server className="w-4 h-4 text-[#1BD96A]" />
            <h2
              id="ptero-modal-title"
              className="font-display text-base font-semibold text-slate-100"
            >
              Connecter un panel Pterodactyl
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 text-slate-400 hover:text-slate-100 rounded-md transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-sm text-slate-300 leading-relaxed">
            Reliez votre serveur Minecraft hébergé sur Pterodactyl pour que
            Nexus écrive vos configurations, installe les paquets Modrinth
            et démarre le conteneur automatiquement.
          </p>

          <div>
            <label
              htmlFor="ptero-url"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              URL du panel Pterodactyl
            </label>
            <input
              id="ptero-url"
              type="url"
              required
              placeholder="http://ip-ou-panel.fr ou https://panel.mondomaine.fr"
              value={panelUrl}
              onChange={(e) => setPanelUrl(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
            />
          </div>

          <div>
            <label
              htmlFor="ptero-server-id"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Identifiant du serveur (dans l’URL du panel)
            </label>
            <input
              id="ptero-server-id"
              type="text"
              required
              placeholder="a1b2c3d4"
              value={serverId}
              onChange={(e) => setServerId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
            />
          </div>

          <div>
            <label
              htmlFor="ptero-token"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Jeton Client Pterodactyl (Account &gt; API Credentials)
            </label>
            <input
              id="ptero-token"
              type="password"
              required
              placeholder="ptlc_..."
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
            />
          </div>

          {activeBlueprint && (
            <label className="flex items-start gap-2.5 p-3 bg-[#0B0F17] border border-white/10 rounded-lg text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToProject}
                onChange={(e) => setSaveToProject(e.target.checked)}
                className="mt-0.5 rounded border-white/20 bg-[#111827] text-[#1BD96A] focus:ring-[#1BD96A]"
              />
              <span>
                Sauvegarder ce lien Pterodactyl (chiffré côté serveur) dans le
                projet « <strong className="text-[#1BD96A]">{activeBlueprint.name}</strong> »
              </span>
            </label>
          )}

          <div className="flex items-start gap-2.5 p-3 bg-[#0B0F17] border border-white/8 rounded-lg text-xs text-slate-400">
            <Lock className="w-4 h-4 text-[#1BD96A] shrink-0 mt-0.5" />
            <span>
              Vos clés API Pterodactyl sont chiffrées côté serveur (AES-256-GCM)
              et ne sont jamais exposées en clair dans le navigateur.
            </span>
          </div>

          {error && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            {current.mode === 'live' ? (
              <button
                type="button"
                onClick={async () => {
                  await onDisconnectToSandbox();
                  onClose();
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Utiliser mon panel de test personnel
              </button>
            ) : (
              <span className="text-xs text-slate-500">
                Panel de test personnel actif
              </span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {loading ? 'Connexion...' : 'Vérifier et connecter'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
