import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Globe,
  KeyRound,
  LifeBuoy,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  NexusApiScope,
  NexusGatewayEvent,
  NexusIntegration,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';

interface ApiGatewayViewProps {
  onBackToFolder: () => void;
}

const SCOPE_OPTIONS: {
  id: NexusApiScope;
  label: string;
  description: string;
}[] = [
  {
    id: 'support:assist',
    label: 'Aide & Diagnostic IA',
    description: 'Permet au site d’envoyer une erreur/question et recevoir la solution Nexus.',
  },
  {
    id: 'vps:provision',
    label: 'Installation VPS Pterodactyl',
    description: 'Déclenche l’installation auto de Pterodactyl quand un client achète un VPS.',
  },
  {
    id: 'servers:manage',
    label: 'Création Serveurs Minecraft',
    description: 'Génère des blueprints ou modpacks prêts pour Pterodactyl via API.',
  },
  {
    id: 'events:write',
    label: 'Événements & Télémétrie',
    description: 'Remonte des logs métier, achats ou alertes système vers Nexus.',
  },
  {
    id: '*',
    label: 'Accès Entreprise Complet (*)',
    description: 'Autorise toutes les routes Nexus v1 et futures capacités.',
  },
];

const EVENT_TYPE_LABELS: Record<NexusGatewayEvent['eventType'], string> = {
  help_request: 'Demande d’aide',
  vps_install: 'Installation VPS',
  server_create: 'Création serveur',
  telemetry: 'Événement / Alerte',
};

export function ApiGatewayView({ onBackToFolder }: ApiGatewayViewProps) {
  const [integrations, setIntegrations] = useState<NexusIntegration[]>([]);
  const [events, setEvents] = useState<NexusGatewayEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [allowedOrigin, setAllowedOrigin] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<NexusApiScope[]>([
    'support:assist',
    'vps:provision',
    'events:write',
  ]);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<{
    name: string;
    allowedOrigin: string;
    apiKey: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [testDomain, setTestDomain] = useState('https://monsite.fr');
  const [testSummary, setTestSummary] = useState(
    'Erreur 502 après redémarrage Nginx sur un nœud client Ubuntu 24.04'
  );
  const [testLogs, setTestLogs] = useState(
    'connect() failed (111: Connection refused) while connecting to upstream 127.0.0.1:8080'
  );
  const [testApiKey, setTestApiKey] = useState('');
  const [testingHelp, setTestingHelp] = useState(false);
  const [testResult, setTestResult] = useState<{
    answer: string;
    aiUnavailable?: boolean;
  } | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  async function refreshAll() {
    setLoading(true);
    try {
      const [intRes, evtRes] = await Promise.all([
        adminFetch('/api/gateway/integrations'),
        adminFetch('/api/gateway/events'),
      ]);
      if (intRes.ok) {
        const data = (await intRes.json()) as {
          integrations?: NexusIntegration[];
        };
        setIntegrations(data.integrations ?? []);
      }
      if (evtRes.ok) {
        const data = (await evtRes.json()) as { events?: NexusGatewayEvent[] };
        setEvents(data.events ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshAll();
  }, []);

  function toggleScope(scope: NexusApiScope) {
    setSelectedScopes((prev) =>
      prev.includes(scope)
        ? prev.filter((item) => item !== scope)
        : [...prev, scope]
    );
  }

  async function handleCreateIntegration(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setCreating(true);
    try {
      const res = await adminFetch('/api/gateway/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          allowedOrigin,
          scopes: selectedScopes,
        }),
      });
      const data = (await res.json()) as {
        integration?: NexusIntegration;
        apiKey?: string;
        error?: string;
      };
      if (!res.ok || !data.integration || !data.apiKey) {
        setFormError(data.error || 'Création de connexion impossible.');
        return;
      }
      setIntegrations((prev) => [data.integration!, ...prev]);
      setNewlyCreatedKey({
        name: data.integration.name,
        allowedOrigin: data.integration.allowedOrigin,
        apiKey: data.apiKey,
      });
      setTestDomain(data.integration.allowedOrigin);
      setTestApiKey(data.apiKey);
      setName('');
      setAllowedOrigin('');
    } catch {
      setFormError('Erreur réseau lors de la création de la clé.');
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(id: string) {
    const res = await adminFetch(
      `/api/gateway/integrations/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      }
    );
    if (res.ok) {
      setIntegrations((prev) => prev.filter((item) => item.id !== id));
    }
  }

  async function handleClearEvents() {
    const res = await adminFetch('/api/gateway/events', { method: 'DELETE' });
    if (res.ok) {
      setEvents([]);
    }
  }

  async function handleSimulateHelpRequest(e: FormEvent) {
    e.preventDefault();
    setTestError(null);
    setTestResult(null);

    if (!testApiKey.trim()) {
      setTestError(
        'Collez la clé API générée pour ce domaine afin de tester un appel externe authentifié.'
      );
      return;
    }

    setTestingHelp(true);
    try {
      const res = await fetch('/api/nexus/v1/help', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${testApiKey.trim()}`,
        },
        body: JSON.stringify({
          sourceDomain: testDomain,
          summary: testSummary,
          errorLogs: testLogs,
          context: { origin: 'test-panel-entreprise' },
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        answer?: string;
        aiUnavailable?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setTestError(data.error || 'Appel API refusé.');
        return;
      }
      setTestResult({
        answer: data.answer || 'Diagnostic enregistré.',
        aiUnavailable: data.aiUnavailable,
      });
      await refreshAll();
    } catch {
      setTestError('Impossible de joindre /api/nexus/v1/help.');
    } finally {
      setTestingHelp(false);
    }
  }

  async function copyText(id: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1800);
  }

  const originBase =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://votre-nexus.exemple';

  const curlSnippet = `curl -X POST "${originBase}/api/nexus/v1/help" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer VOTRE_CLE_NX_LIVE" \\
  -d '{
    "sourceDomain": "https://monsite.fr",
    "summary": "Erreur lors du provisionnement ou crash serveur client",
    "errorLogs": "Collez ici les logs complets de l incident",
    "context": { "clientId": "cli-482", "machine": "ubuntu_24_04" }
  }'`;

  const fetchSnippet = `const response = await fetch("${originBase}/api/nexus/v1/help", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": "Bearer " + process.env.NEXUS_API_KEY
  },
  body: JSON.stringify({
    sourceDomain: "https://monsite.fr",
    summary: "Le site rencontre une erreur de connexion Wings",
    errorLogs: errorStack,
    context: { vpsIp: "203.0.113.42" }
  })
});
const solution = await response.json();
// solution.answer + solution.artifacts contiennent le correctif`;

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <button
              type="button"
              onClick={onBackToFolder}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-[#1BD96A] transition-colors mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Retour au dossier API & Connexions Entreprise</span>
            </button>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-50">
              Passerelle API & Domaines Connectés
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Reliez Nexus à l’ensemble de votre entreprise : autorisez vos
              sites web et domaines, générez des clés d’accès ciblées et
              recevez leurs incidents ou demandes d’installation en temps réel.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshAll()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualiser</span>
          </button>
        </div>

        <div className="pt-4 border-t border-white/8 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <div className="text-xs text-slate-400">Domaines autorisés</div>
            <div className="text-sm font-mono font-semibold text-slate-100 mt-1 tabular-nums">
              {integrations.length} connexion{integrations.length > 1 ? 's' : ''}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Requêtes reçues</div>
            <div className="text-sm font-mono font-semibold text-slate-100 mt-1 tabular-nums">
              {events.length} événement{events.length > 1 ? 's' : ''}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Endpoint Assistance</div>
            <div className="text-xs font-mono text-[#1BD96A] mt-1.5 truncate">
              POST /api/nexus/v1/help
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Endpoint VPS</div>
            <div className="text-xs font-mono text-[#1BD96A] mt-1.5 truncate">
              POST /api/nexus/v1/vps/install
            </div>
          </div>
        </div>
      </section>

      {/* Register new domain / API key */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-[#1BD96A] shrink-0" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Connecter un site ou service
            </h2>
          </div>

          <form onSubmit={handleCreateIntegration} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="gateway-name"
                className="block text-xs font-medium text-slate-300"
              >
                Nom du service / site
              </label>
              <input
                id="gateway-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Site Boutique VPS, Espace Client..."
                className="w-full px-3.5 py-2 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="gateway-origin"
                className="block text-xs font-medium text-slate-300"
              >
                Domaine / Origine autorisée (CORS)
              </label>
              <input
                id="gateway-origin"
                type="text"
                value={allowedOrigin}
                onChange={(e) => setAllowedOrigin(e.target.value)}
                placeholder="https://monsite.fr"
                className="w-full px-3.5 py-2 text-sm font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
              />
              <p className="text-[11px] text-slate-500">
                Seul ce domaine exact sera autorisé par les en-têtes CORS.
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300">
                Permissions accordées à ce domaine
              </div>
              <div className="space-y-2">
                {SCOPE_OPTIONS.map((scope) => {
                  const checked = selectedScopes.includes(scope.id);
                  return (
                    <label
                      key={scope.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#1BD96A]/8 border-[#1BD96A]/40'
                          : 'bg-[#0B0F17] border-white/8 hover:border-white/15'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleScope(scope.id)}
                        className="mt-0.5 accent-[#1BD96A]"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-100">
                          {scope.label}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {scope.description}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={creating}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>
                {creating ? 'Génération...' : 'Générer une clé API Nexus'}
              </span>
            </button>
          </form>

          {newlyCreatedKey && (
            <div className="p-4 rounded-xl bg-[#0E1420] border border-[#1BD96A]/40 space-y-2.5">
              <div className="text-xs font-semibold text-[#1BD96A]">
                Clé API générée pour {newlyCreatedKey.name}
              </div>
              <p className="text-[11px] text-slate-300">
                Copiez cette clé maintenant : pour votre sécurité, seul son
                empreinte chiffrée est conservée sur le serveur.
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-md text-slate-100 break-all">
                  {newlyCreatedKey.apiKey}
                </code>
                <button
                  type="button"
                  onClick={() =>
                    void copyText('new-key', newlyCreatedKey.apiKey)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-md whitespace-nowrap shrink-0"
                >
                  {copiedId === 'new-key' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedId === 'new-key' ? 'Copié' : 'Copier'}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Registered domains list + live tester */}
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Globe className="w-4 h-4 text-[#1BD96A] shrink-0" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Domaines & Clés actives ({integrations.length})
                </h2>
              </div>
            </div>

            {loading ? (
              <p className="text-xs text-slate-400">Chargement...</p>
            ) : integrations.length === 0 ? (
              <div className="p-6 text-center rounded-lg bg-[#0B0F17] border border-white/8 text-xs text-slate-400">
                Aucun domaine externe enregistré pour le moment. Ajoutez votre
                site web à gauche pour lui délivrer une clé API.
              </div>
            ) : (
              <div className="space-y-3">
                {integrations.map((item) => (
                  <div
                    key={item.id}
                    className="p-4 rounded-lg bg-[#0B0F17] border border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-sm font-semibold text-slate-100">
                          {item.name}
                        </span>
                        <span className="text-xs font-mono text-[#1BD96A]">
                          {item.allowedOrigin}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-400 truncate">
                        Préfixe : {item.keyPrefix}•••••••• · Permissions :{' '}
                        {item.scopes.join(', ')}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Créée le{' '}
                        {new Date(item.createdAt).toLocaleString('fr-FR')}
                        {item.lastUsedAt
                          ? ` · Dernier appel le ${new Date(
                              item.lastUsedAt
                            ).toLocaleString('fr-FR')}`
                          : ' · Jamais utilisée'}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleRevoke(item.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Révoquer</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Interactive site -> Nexus help simulator */}
          <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <LifeBuoy className="w-4 h-4 text-[#1BD96A] shrink-0" />
              <h2 className="font-display text-base font-semibold text-slate-100">
                Tester une demande d’aide depuis un site externe
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Simule un appel authentifié de votre site web vers{' '}
              <code className="text-slate-200">/api/nexus/v1/help</code> lorsqu’il
              rencontre un problème.
            </p>

            <form onSubmit={handleSimulateHelpRequest} className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={testDomain}
                  onChange={(e) => setTestDomain(e.target.value)}
                  placeholder="https://monsite.fr"
                  aria-label="Domaine appelant"
                  className="px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                />
                <input
                  type="password"
                  value={testApiKey}
                  onChange={(e) => setTestApiKey(e.target.value)}
                  placeholder="Clé nx_live_... générée"
                  aria-label="Clé API du domaine"
                  className="px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
                />
              </div>

              <input
                type="text"
                value={testSummary}
                onChange={(e) => setTestSummary(e.target.value)}
                placeholder="Résumé du problème rencontré par le site..."
                aria-label="Résumé du problème"
                className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
              />

              <textarea
                rows={2}
                value={testLogs}
                onChange={(e) => setTestLogs(e.target.value)}
                placeholder="Logs ou stacktrace envoyés par le site..."
                aria-label="Logs techniques"
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 focus:outline-none focus:border-[#1BD96A]"
              />

              {testError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                  {testError}
                </div>
              )}

              {testResult && (
                <div className="p-4 rounded-lg bg-[#0E1420] border border-[#1BD96A]/35 space-y-2">
                  <div className="text-xs font-semibold text-[#1BD96A]">
                    Réponse renvoyée par Nexus au site
                  </div>
                  <div className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {testResult.answer}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={testingHelp}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-100 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5 text-[#1BD96A]" />
                <span>
                  {testingHelp
                    ? 'Analyse par Nexus en cours...'
                    : 'Envoyer la requête test à Nexus'}
                </span>
              </button>
            </form>
          </section>
        </div>
      </div>

      {/* Incoming Events & Help Requests Log */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#1BD96A] shrink-0" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Journal des requêtes & incidents entrants ({events.length})
            </h2>
          </div>

          {events.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearEvents()}
              className="px-3 py-1.5 text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              Effacer le journal
            </button>
          )}
        </div>

        {events.length === 0 ? (
          <div className="p-6 text-center rounded-lg bg-[#0B0F17] border border-white/8 text-xs text-slate-400">
            Aucune requête externe reçue pour l’instant. Dès qu’un site ou VPS
            appellera l’API Nexus, l’incident et la réponse apparaîtront ici.
          </div>
        ) : (
          <div className="space-y-3">
            {events.map((ev) => (
              <article
                key={ev.id}
                className="p-4 rounded-lg bg-[#0B0F17] border border-white/8 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="font-semibold text-slate-100">
                      {EVENT_TYPE_LABELS[ev.eventType]}
                    </span>
                    <span className="font-mono text-[#1BD96A]">
                      {ev.sourceDomain}
                    </span>
                    <span className="text-slate-400">
                      via {ev.integrationName}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[11px]">
                    <span
                      className={
                        ev.status === 'resolved'
                          ? 'text-[#1BD96A]'
                          : ev.status === 'pending'
                            ? 'text-amber-300'
                            : 'text-red-400'
                      }
                    >
                      {ev.status === 'resolved'
                        ? 'Traité'
                        : ev.status === 'pending'
                          ? 'En attente'
                          : 'Échec'}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      {new Date(ev.timestamp).toLocaleString('fr-FR')}
                    </span>
                  </div>
                </div>

                <div className="text-xs text-slate-200 font-medium">
                  {ev.summary}
                </div>

                {ev.responseSummary && (
                  <div className="pt-2 border-t border-white/6 text-xs text-slate-400 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                    {ev.responseSummary}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Integration Snippets */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Terminal className="w-4 h-4 text-[#1BD96A] shrink-0" />
          <h2 className="font-display text-base font-semibold text-slate-100">
            Documentation rapide pour votre site & vos VPS
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">
                cURL — Demander de l’aide à Nexus
              </span>
              <button
                type="button"
                onClick={() => void copyText('curl', curlSnippet)}
                className="inline-flex items-center gap-1 text-xs text-[#1BD96A] hover:underline"
              >
                {copiedId === 'curl' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedId === 'curl' ? 'Copié' : 'Copier'}</span>
              </button>
            </div>
            <pre className="p-3.5 rounded-lg bg-[#0B0F17] border border-white/8 text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
              {curlSnippet}
            </pre>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">
                TypeScript / Node.js — Backend de votre site
              </span>
              <button
                type="button"
                onClick={() => void copyText('fetch', fetchSnippet)}
                className="inline-flex items-center gap-1 text-xs text-[#1BD96A] hover:underline"
              >
                {copiedId === 'fetch' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedId === 'fetch' ? 'Copié' : 'Copier'}</span>
              </button>
            </div>
            <pre className="p-3.5 rounded-lg bg-[#0B0F17] border border-white/8 text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
              {fetchSnippet}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
