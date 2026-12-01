import { useEffect, useState } from 'react';
import { Check, Loader2, Package, Plus, Search, Trash2 } from 'lucide-react';
import type {
  MinecraftLoader,
  ModrinthPackage,
  ProjectCategory,
  ServerBlueprint,
} from '../types/craftpilot';
import { adminFetch } from '../utils/adminAuth';

interface ModrinthSearchHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  icon_url: string | null;
  project_type: string;
  downloads: number;
  client_side: string;
  server_side: string;
}

interface ModrinthCatalogViewProps {
  blueprint: ServerBlueprint | null;
  onUpdateBlueprint: (bp: ServerBlueprint) => Promise<void>;
}

const CATEGORIES: { id: ProjectCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'Tout Modrinth' },
  { id: 'mod', label: 'Mods' },
  { id: 'plugin', label: 'Plugins' },
  { id: 'modpack', label: 'Modpacks' },
  { id: 'datapack', label: 'Maps & Datapacks' },
];

function CatalogIcon({
  iconUrl,
  title,
}: {
  iconUrl: string | null;
  title: string;
}) {
  const [broken, setBroken] = useState(false);
  if (!iconUrl || broken) {
    return (
      <div className="w-10 h-10 rounded-lg bg-[#161F30] border border-white/10 flex items-center justify-center shrink-0">
        <Package className="w-4 h-4 text-slate-400" />
      </div>
    );
  }
  return (
    <img
      src={iconUrl}
      alt={`Icône ${title}`}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className="w-10 h-10 rounded-lg object-cover bg-[#161F30] border border-white/10 shrink-0"
    />
  );
}

export function ModrinthCatalogView({
  blueprint,
  onUpdateBlueprint,
}: ModrinthCatalogViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ProjectCategory | 'all'>('all');
  const [filterCompat, setFilterCompat] = useState(true);
  const [hits, setHits] = useState<ModrinthSearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mcVersion = blueprint?.mcVersion ?? '1.21.1';
  const loader: MinecraftLoader = blueprint?.loader ?? 'fabric';

  async function runSearch(searchTerm: string, cat: ProjectCategory | 'all') {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        query: searchTerm,
        limit: '18',
      });
      if (cat !== 'all') params.set('projectType', cat);
      if (filterCompat && blueprint) {
        params.set('mcVersion', mcVersion);
        params.set('loader', loader);
      }
      const res = await adminFetch(`/api/modrinth/search?${params.toString()}`);
      const data = (await res.json()) as {
        hits?: ModrinthSearchHit[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Erreur recherche Modrinth.');
      }
      setHits(data.hits ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossible de joindre Modrinth.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    runSearch('', category);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, filterCompat, mcVersion, loader]);

  async function handleAddPackage(hit: ModrinthSearchHit) {
    if (!blueprint) return;
    setMutatingId(hit.project_id);
    setError(null);
    try {
      const res = await adminFetch('/api/modrinth/resolve-add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectIdOrSlug: hit.project_id,
          loader: blueprint.loader,
          mcVersion: blueprint.mcVersion,
          installRole: hit.project_type === 'datapack' ? 'map' : 'primary',
        }),
      });
      const data = (await res.json()) as {
        addedPackages?: ModrinthPackage[];
        clientOnlyPackages?: ModrinthPackage[];
        compatibilityNotes?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Ajout impossible.');
      }

      const added = data.addedPackages ?? [];
      if (added.length === 0) {
        if ((data.compatibilityNotes ?? []).length > 0) {
          throw new Error(data.compatibilityNotes![0]);
        }
        if ((data.clientOnlyPackages ?? []).length > 0) {
          throw new Error(
            `${hit.title} est un mod exclusivement client : il ne doit pas être installé sur le serveur Pterodactyl.`
          );
        }
        throw new Error(
          `Aucune version de ${hit.title} compatible avec ${blueprint.loader} ${blueprint.mcVersion}.`
        );
      }

      const existingIds = new Set(blueprint.packages.map((p) => p.projectId));
      const mergedPackages = [
        ...blueprint.packages,
        ...added.filter((p) => !existingIds.has(p.projectId)),
      ];

      const rebuildRes = await adminFetch('/api/blueprint/rebuild-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint: { ...blueprint, packages: mergedPackages },
        }),
      });
      if (!rebuildRes.ok) {
        throw new Error('Erreur lors de la mise à jour des scripts serveur.');
      }
      const rebuilt = (await rebuildRes.json()) as {
        blueprint: ServerBlueprint;
      };
      await onUpdateBlueprint(rebuilt.blueprint);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur lors de l’ajout Modrinth.'
      );
    } finally {
      setMutatingId(null);
    }
  }

  async function handleRemovePackage(projectId: string) {
    if (!blueprint) return;
    setMutatingId(projectId);
    try {
      const filtered = blueprint.packages.filter(
        (p) => p.projectId !== projectId
      );
      const rebuildRes = await adminFetch('/api/blueprint/rebuild-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint: { ...blueprint, packages: filtered },
        }),
      });
      if (rebuildRes.ok) {
        const rebuilt = (await rebuildRes.json()) as {
          blueprint: ServerBlueprint;
        };
        await onUpdateBlueprint(rebuilt.blueprint);
      }
    } finally {
      setMutatingId(null);
    }
  }

  const installedIds = new Set(
    (blueprint?.packages ?? []).map((p) => p.projectId)
  );

  return (
    <div className="space-y-6">
      <div className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-50">
              Catalogue Modrinth en direct
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {blueprint
                ? `Cible active : ${blueprint.name} (${blueprint.loader} · ${blueprint.mcVersion})`
                : 'Explorez mods, plugins, modpacks et datapacks directement depuis Modrinth.'}
            </p>
          </div>

          {blueprint && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={filterCompat}
                onChange={(e) => setFilterCompat(e.target.checked)}
                className="accent-[#1BD96A] rounded"
              />
              <span>
                Filtrer pour {blueprint.loader} {blueprint.mcVersion}
              </span>
            </label>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(query, category);
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un mod, plugin, modpack ou map (ex: create, luckperms, terralith...)"
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 text-sm font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {loading ? 'Recherche...' : 'Rechercher'}
          </button>
        </form>

        {/* Category segmented buttons */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                category === cat.id
                  ? 'bg-[#1BD96A]/15 text-[#1BD96A] border border-[#1BD96A]/35'
                  : 'bg-[#0B0F17] text-slate-300 border border-white/8 hover:text-slate-100'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-300"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-36 bg-[#111827] border border-white/8 rounded-xl p-5 animate-pulse"
            />
          ))}
        </div>
      ) : hits.length === 0 ? (
        <div className="bg-[#111827] border border-white/8 rounded-xl p-10 text-center space-y-2">
          <div className="text-sm font-medium text-slate-200">
            Aucun résultat Modrinth trouvé
          </div>
          <p className="text-xs text-slate-400">
            Essayez d’autres mots-clés ou décochez le filtre strict de version.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {hits.map((hit) => {
            const isInstalled = installedIds.has(hit.project_id);
            const isMutating = mutatingId === hit.project_id;
            return (
              <div
                key={hit.project_id}
                className="bg-[#111827] border border-white/8 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <CatalogIcon iconUrl={hit.icon_url} title={hit.title} />
                    <div className="min-w-0 flex-1">
                      <a
                        href={`https://modrinth.com/${hit.project_type}/${hit.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-semibold text-slate-100 hover:text-[#1BD96A] truncate block"
                      >
                        {hit.title}
                      </a>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                        {hit.project_type} ·{' '}
                        {hit.downloads.toLocaleString('fr-FR')} téléchargements
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed line-clamp-2">
                    {hit.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-white/8 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    Serveur : {hit.server_side || 'inconnu'}
                  </span>

                  {blueprint ? (
                    isInstalled ? (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => handleRemovePackage(hit.project_id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-red-500/15 hover:text-red-300 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        {isMutating ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5 text-[#1BD96A]" />
                        )}
                        <span>
                          <Check className="w-3 h-3 inline mr-1 text-[#1BD96A]" />
                          Inclus (Retirer)
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => handleAddPackage(hit)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        {isMutating ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        <span>Ajouter au serveur</span>
                      </button>
                    )
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      Créez d’abord un plan serveur
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
