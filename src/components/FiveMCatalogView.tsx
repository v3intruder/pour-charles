import { useEffect, useState } from 'react';
import {
  Check,
  Database,
  ExternalLink,
  Loader2,
  Package,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  FiveMBlueprint,
  FiveMResource,
  FiveMResourceCategory,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';
import { safeExternalHref } from '../utils/safeUrl';

interface FiveMCatalogViewProps {
  blueprint: FiveMBlueprint | null;
  onUpdateBlueprint: (bp: FiveMBlueprint) => Promise<void>;
}

const CATEGORIES: { id: FiveMResourceCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'Tout le catalogue' },
  { id: 'framework', label: 'Frameworks & Core' },
  { id: 'library', label: 'Librairies (ox, SQL, Vocal)' },
  { id: 'jobs', label: 'Métiers & Économie' },
  { id: 'vehicles', label: 'Véhicules & Essence' },
  { id: 'mapping', label: 'Mappings & MLO' },
  { id: 'ui_hud', label: 'Inventaire, HUD & Téléphone' },
  { id: 'anticheat', label: 'Anticheat & Sécurité' },
  { id: 'admin', label: 'Admin & Modération' },
];

export function FiveMCatalogView({
  blueprint,
  onUpdateBlueprint,
}: FiveMCatalogViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<FiveMResourceCategory | 'all'>(
    'all'
  );
  const [filterCompat, setFilterCompat] = useState(true);
  const [includeGitHub, setIncludeGitHub] = useState(false);
  const [resources, setResources] = useState<FiveMResource[]>([]);
  const [loading, setLoading] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeFramework = blueprint?.framework ?? 'qbox';

  async function runSearch(searchTerm: string) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (searchTerm.trim()) params.set('query', searchTerm.trim());
      if (category !== 'all') params.set('category', category);
      if (filterCompat && blueprint) {
        params.set('framework', activeFramework);
      } else {
        params.set('framework', 'all');
      }
      if (includeGitHub && searchTerm.trim().length >= 2) {
        params.set('includeGitHub', 'true');
      }
      const res = await adminFetch(
        `/api/fivem/catalog/search?${params.toString()}`
      );
      const data = (await res.json()) as {
        resources?: FiveMResource[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Erreur recherche catalogue FiveM.');
      }
      setResources(data.resources ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger le catalogue FiveM.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    runSearch(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, filterCompat, includeGitHub, activeFramework]);

  async function handleAddResource(resource: FiveMResource) {
    if (!blueprint) return;
    setMutatingId(resource.id);
    setError(null);
    setNotice(null);
    try {
      const res = await adminFetch('/api/fivem/catalog/resolve-add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blueprint, resource }),
      });
      const data = (await res.json()) as {
        blueprint?: FiveMBlueprint;
        addedResources?: FiveMResource[];
        notes?: string[];
        error?: string;
      };
      if (!res.ok || !data.blueprint) {
        throw new Error(
          data.error || 'Impossible d’ajouter cette ressource FiveM.'
        );
      }
      await onUpdateBlueprint(data.blueprint);
      const addedList = (data.addedResources ?? [])
        .map((r) => r.ensureName)
        .join(', ');
      setNotice(
        `Ressource(s) ajoutée(s) et triée(s) dans /resources.cfg : ${addedList || resource.ensureName}.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur lors de l’ajout de la ressource.'
      );
    } finally {
      setMutatingId(null);
    }
  }

  async function handleRemoveResource(resource: FiveMResource) {
    if (!blueprint) return;
    setMutatingId(resource.id);
    setError(null);
    setNotice(null);
    try {
      const remaining = blueprint.resources.filter(
        (r) => r.ensureName.toLowerCase() !== resource.ensureName.toLowerCase()
      );
      const res = await adminFetch('/api/fivem/blueprint/rebuild-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint: { ...blueprint, resources: remaining },
        }),
      });
      const data = (await res.json()) as {
        blueprint?: FiveMBlueprint;
        error?: string;
      };
      if (!res.ok || !data.blueprint) {
        throw new Error(data.error || 'Suppression impossible.');
      }
      await onUpdateBlueprint(data.blueprint);
      setNotice(`Ressource ${resource.ensureName} retirée de /resources.cfg.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression.');
    } finally {
      setMutatingId(null);
    }
  }

  const installedSet = new Set(
    (blueprint?.resources ?? []).map((r) => r.ensureName.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-lg font-semibold text-slate-100">
              Catalogue Ressources FiveM & Recherche GitHub
            </h1>
            <p className="text-sm text-slate-400">
              Ajoutez des scripts vérifiés (Overextended, jobs, véhicules, MLO,
              anticheat) ou recherchez des dépôts GitHub{' '}
              <span className="font-mono text-slate-300">topic:fivem</span> avec
              résolution automatique des dépendances et ordre{' '}
              <span className="font-mono text-slate-300">ensure</span>.
            </p>
          </div>
          {blueprint && (
            <div className="bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs">
              <span className="text-slate-400">Serveur actif :</span>{' '}
              <span className="font-semibold text-[#1BD96A]">
                {blueprint.name} ({blueprint.framework.toUpperCase()})
              </span>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(query);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher une ressource FiveM (ex: ox_inventory, police, fuel, mlo, drift...)"
              className="w-full rounded-lg bg-[#0B0F17] border border-white/10 pl-10 pr-4 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]/60"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            Rechercher
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors ${
                  category === cat.id
                    ? 'bg-[#1BD96A]/15 border-[#1BD96A] text-[#1BD96A]'
                    : 'bg-[#0B0F17] border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={filterCompat}
                onChange={(e) => setFilterCompat(e.target.checked)}
                className="rounded border-white/20 bg-[#0B0F17] text-[#1BD96A]"
              />
              Compatibles {activeFramework.toUpperCase()}
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeGitHub}
                onChange={(e) => setIncludeGitHub(e.target.checked)}
                className="rounded border-white/20 bg-[#0B0F17] text-[#1BD96A]"
              />
              Inclure recherche GitHub en direct
            </label>
          </div>
        </div>

        {notice && (
          <div className="rounded-lg bg-[#1BD96A]/10 border border-[#1BD96A]/30 px-4 py-2.5 text-xs text-[#1BD96A]">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}
      </section>

      {!blueprint && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 text-xs text-amber-300">
          Créez ou sélectionnez d’abord un serveur FiveM dans l’Architecte pour
          y ajouter ces ressources en un clic.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {resources.map((res) => {
          const isInstalled = installedSet.has(res.ensureName.toLowerCase());
          const busy = mutatingId === res.id;
          return (
            <div
              key={res.id}
              className="bg-[#111827] border border-white/8 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-white/15 transition-colors"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#161F30] border border-white/10 flex items-center justify-center shrink-0">
                      <Package className="w-4 h-4 text-[#1BD96A]" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-100 truncate">
                        {res.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        ensure {res.ensureName} · par {res.author}
                      </div>
                    </div>
                  </div>
                  {safeExternalHref(res.repositoryUrl) && (
                    <a
                      href={safeExternalHref(res.repositoryUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1.5 text-slate-400 hover:text-slate-200 bg-[#0B0F17] border border-white/10 rounded-md shrink-0"
                      title="Dépôt GitHub"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                <p className="text-xs text-slate-400 line-clamp-2">
                  {res.description}
                </p>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span className="px-2 py-0.5 rounded bg-[#0B0F17] border border-white/8 text-slate-300">
                    {res.targetDirectory}
                  </span>
                  {res.sqlRequired && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-300">
                      <Database className="w-3 h-3" />
                      SQL
                    </span>
                  )}
                  {typeof res.stars === 'number' && res.stars > 0 && (
                    <span className="text-slate-400 tabular-nums">
                      ★ {res.stars.toLocaleString('fr-FR')}
                    </span>
                  )}
                </div>

                {res.dependencies.length > 0 && (
                  <div className="text-[11px] text-slate-500 font-mono">
                    Dépendances auto : {res.dependencies.join(', ')}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-white/5 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 font-mono">
                  {res.frameworks.join(', ')}
                </span>
                {blueprint && (
                  isInstalled ? (
                    <button
                      type="button"
                      disabled={busy || res.isCore}
                      onClick={() => handleRemoveResource(res)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-300 bg-[#1BD96A]/10 hover:bg-rose-500/15 hover:text-rose-300 border border-[#1BD96A]/30 hover:border-rose-500/30 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : res.isCore ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      {res.isCore ? 'Noyau requis' : 'Inclus (Retirer)'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAddResource(res)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      Ajouter + Dépendances
                    </button>
                  )
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
