import { useState } from 'react';
import {
  ArrowRight,
  Folder,
  FolderPlus,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { ControlModuleCategory, WorkspaceTab } from '../types/craftpilot';
import {
  CONTROL_MODULES,
  getFolderBreadcrumbChain,
  type ControlFolderDefinition,
  type PlannedModuleIdea,
} from '../modules/registry';

interface ModulesManagerViewProps {
  folders: ControlFolderDefinition[];
  onAddFolder: (folder: Omit<ControlFolderDefinition, 'id' | 'isCustom'>) => void;
  onRemoveFolder: (id: string) => void;
  enabledModuleIds: string[];
  onToggleModule: (id: string) => void;
  plannedIdeas: PlannedModuleIdea[];
  onAddPlannedIdea: (idea: Omit<PlannedModuleIdea, 'id' | 'createdAt'>) => void;
  onRemovePlannedIdea: (id: string) => void;
  onResetDefaults: () => void;
  onOpenModule: (tab: WorkspaceTab) => void;
  onOpenFolder: (folderId: string) => void;
}

const CATEGORY_LABELS: Record<ControlModuleCategory, string> = {
  minecraft: 'Minecraft',
  fivem: 'FiveM (GTA V)',
  infrastructure: 'Infrastructure',
  assistant: 'Outils IA',
  system: 'Système',
};

export function ModulesManagerView({
  folders,
  onAddFolder,
  onRemoveFolder,
  enabledModuleIds,
  onToggleModule,
  plannedIdeas,
  onAddPlannedIdea,
  onRemovePlannedIdea,
  onResetDefaults,
  onOpenModule,
  onOpenFolder,
}: ModulesManagerViewProps) {
  const [folderName, setFolderName] = useState('');
  const [folderDesc, setFolderDesc] = useState('');
  const [folderParentId, setFolderParentId] = useState<string>('');
  const [folderCategory, setFolderCategory] =
    useState<ControlModuleCategory>('minecraft');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [targetFolderId, setTargetFolderId] = useState<string>(
    folders[0]?.id ?? 'server-creation'
  );
  const [priority, setPriority] =
    useState<PlannedModuleIdea['priority']>('Haute');

  const enabledSet = new Set(enabledModuleIds);

  function formatFolderPath(folderId: string): string {
    const chain = getFolderBreadcrumbChain(folders, folderId);
    return chain.map((c) => c.name).join(' > ');
  }

  function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (folderName.trim().length < 2 || folderDesc.trim().length < 4) return;
    onAddFolder({
      name: folderName.trim(),
      parentId: folderParentId || null,
      description: folderDesc.trim(),
      category: folderCategory,
    });
    setFolderName('');
    setFolderDesc('');
  }

  function handleAddIdea(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim().length < 2 || description.trim().length < 4) return;
    const folder = folders.find((f) => f.id === targetFolderId) ?? folders[0];
    onAddPlannedIdea({
      folderId: folder?.id ?? 'extensions',
      title: title.trim(),
      description: description.trim(),
      category: folder?.category ?? 'assistant',
      priority,
    });
    setTitle('');
    setDescription('');
    setPriority('Haute');
  }

  return (
    <div className="space-y-8">
      {/* Section 1: Windows-style Folders & Subfolders Manager */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 lg:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/8 pb-5">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-50 text-balance">
              Dossiers & Capacités de Nexus
            </h1>
            <p className="text-sm text-slate-300 mt-1">
              Organisez vos dossiers et sous-dossiers comme dans Windows, créez
              de nouvelles catégories de jeux ou d’outils et agrandissez Nexus
              étape par étape.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Réinitialiser les outils</span>
          </button>
        </div>

        {/* Create new folder or subfolder */}
        <form
          onSubmit={handleCreateFolder}
          className="grid grid-cols-1 md:grid-cols-12 gap-3 pb-6 border-b border-white/8"
        >
          <div className="md:col-span-3">
            <label
              htmlFor="new-folder-name"
              className="block text-xs text-slate-400 mb-1"
            >
              Nom du dossier
            </label>
            <input
              id="new-folder-name"
              type="text"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="Ex: Terraria ou Bots Discord"
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
            />
          </div>
          <div className="md:col-span-3">
            <label
              htmlFor="new-folder-parent"
              className="block text-xs text-slate-400 mb-1"
            >
              Emplacement parent
            </label>
            <select
              id="new-folder-parent"
              value={folderParentId}
              onChange={(e) => setFolderParentId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-200 focus:outline-none focus:border-[#1BD96A]"
            >
              <option value="">Racine Nexus</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {formatFolderPath(f.id)}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label
              htmlFor="new-folder-desc"
              className="block text-xs text-slate-400 mb-1"
            >
              Description
            </label>
            <input
              id="new-folder-desc"
              type="text"
              value={folderDesc}
              onChange={(e) => setFolderDesc(e.target.value)}
              placeholder="Ex: Outils de création de serveur dédiés"
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={
                folderName.trim().length < 2 || folderDesc.trim().length < 4
              }
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Créer</span>
            </button>
          </div>

          <div className="md:col-span-12 flex items-center gap-3 text-xs text-slate-400">
            <span>Type :</span>
            {(['minecraft', 'infrastructure', 'assistant', 'system'] as const).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFolderCategory(cat)}
                  className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    folderCategory === cat
                      ? 'bg-[#1BD96A]/12 border-[#1BD96A]/40 text-[#1BD96A]'
                      : 'bg-[#0B0F17] border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              )
            )}
          </div>
        </form>

        {/* Folders list */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {folders.map((folder) => (
            <div
              key={folder.id}
              className="bg-[#0B0F17] border border-white/10 rounded-xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
                    <Folder className="w-3.5 h-3.5 text-[#1BD96A] shrink-0" />
                    <span className="truncate">
                      {folder.parentId
                        ? `Dans ${formatFolderPath(folder.parentId)}`
                        : 'Racine Nexus'}
                    </span>
                  </div>
                  {folder.isCustom && (
                    <button
                      type="button"
                      onClick={() => onRemoveFolder(folder.id)}
                      aria-label={`Supprimer le dossier ${folder.name}`}
                      className="p-1 text-slate-500 hover:text-red-400 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="text-sm font-semibold text-slate-100">
                  {folder.name}
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {folder.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenFolder(folder.id)}
                className="text-left text-xs font-medium text-[#1BD96A] hover:underline"
              >
                Ouvrir dans l’explorateur
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Section 2: Active Tools Visibility Table */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 lg:p-8 space-y-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Outils actuels classés par dossier ({CONTROL_MODULES.length})
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Choisissez quels outils secondaires apparaissent dans l’arborescence
            et les dossiers de Nexus.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                <th className="py-2.5 px-4">Outil contrôlé par Nexus</th>
                <th className="py-2.5 px-4">Chemin du dossier</th>
                <th className="py-2.5 px-4">Visibilité</th>
                <th className="py-2.5 px-4 text-right">Accès</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6 text-xs">
              {CONTROL_MODULES.map((mod) => {
                const isEnabled = enabledSet.has(mod.id);
                return (
                  <tr
                    key={mod.id}
                    className="hover:bg-white/3 transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-100">
                        {mod.title}
                      </div>
                      <div className="text-slate-400 max-w-xl mt-0.5">
                        {mod.summary}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-300 whitespace-nowrap">
                      {formatFolderPath(mod.folderId)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {mod.coreRequired ? (
                        <span className="text-slate-400">
                          Essentiel · toujours affiché
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onToggleModule(mod.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                            isEnabled
                              ? 'bg-[#1BD96A]/12 border-[#1BD96A]/40 text-[#1BD96A]'
                              : 'bg-[#0B0F17] border-white/10 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {isEnabled ? 'Affiché' : 'Masqué'}
                        </button>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenModule(mod.targetTab)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <span>Ouvrir</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 3: Add & Track Future Nexus Capabilities */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-6 lg:p-8 space-y-6">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Prochaines fonctionnalités à ajouter à Nexus ({plannedIdeas.length})
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Rangez vos idées directement dans le dossier correspondant pour
            agrandir Nexus étape par étape.
          </p>
        </div>

        <form
          onSubmit={handleAddIdea}
          className="grid grid-cols-1 md:grid-cols-12 gap-3 pb-6 border-b border-white/8"
        >
          <div className="md:col-span-3">
            <label
              htmlFor="idea-title"
              className="block text-xs text-slate-400 mb-1"
            >
              Nom de la capacité
            </label>
            <input
              id="idea-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Sauvegardes automatiques"
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
            />
          </div>
          <div className="md:col-span-4">
            <label
              htmlFor="idea-desc"
              className="block text-xs text-slate-400 mb-1"
            >
              Ce que Nexus doit faire
            </label>
            <input
              id="idea-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex: Planifier des backups avant chaque mise à jour"
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
            />
          </div>
          <div className="md:col-span-3">
            <label
              htmlFor="idea-folder"
              className="block text-xs text-slate-400 mb-1"
            >
              Dossier cible
            </label>
            <select
              id="idea-folder"
              value={targetFolderId}
              onChange={(e) => setTargetFolderId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-200 focus:outline-none focus:border-[#1BD96A]"
            >
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {formatFolderPath(f.id)}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={title.trim().length < 2 || description.trim().length < 4}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ajouter</span>
            </button>
          </div>
        </form>

        {plannedIdeas.length === 0 ? (
          <div className="text-xs text-slate-400 py-4 text-center">
            Aucune capacité planifiée pour le moment.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {plannedIdeas.map((idea) => (
              <div
                key={idea.id}
                className="bg-[#0B0F17] border border-white/10 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs text-slate-400 truncate">
                      {formatFolderPath(idea.folderId) ||
                        CATEGORY_LABELS[idea.category]}{' '}
                      · Priorité {idea.priority}
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemovePlannedIdea(idea.id)}
                      aria-label={`Supprimer ${idea.title}`}
                      className="p-1 text-slate-500 hover:text-red-400 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-sm font-semibold text-slate-100">
                    {idea.title}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {idea.description}
                  </p>
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  Ajouté le {idea.createdAt}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
