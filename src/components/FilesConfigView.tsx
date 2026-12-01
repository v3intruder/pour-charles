import { useEffect, useState } from 'react';
import {
  Check,
  Download,
  FilePlus2,
  FileText,
  Loader2,
  Save,
  ScanSearch,
  Sparkles,
} from 'lucide-react';
import type {
  AiModifyResult,
  IntegrityCheckItem,
  ServerBlueprint,
  ServerFileEntry,
} from '../types/craftpilot';
import { downloadBlueprintZip } from '../utils/exportZip';
import { adminFetch } from '../utils/adminAuth';

interface FilesConfigViewProps {
  blueprint: ServerBlueprint | null;
  onUpdateBlueprint: (bp: ServerBlueprint) => Promise<void>;
  onNavigateArchitect: () => void;
}

export function FilesConfigView({
  blueprint,
  onUpdateBlueprint,
  onNavigateArchitect,
}: FilesConfigViewProps) {
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [draftContent, setDraftContent] = useState<string>('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFilePath, setNewFilePath] = useState('/config/custom.yml');
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [inspectItems, setInspectItems] = useState<IntegrityCheckItem[] | null>(
    null
  );
  const [inspectNotice, setInspectNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!blueprint || blueprint.files.length === 0) {
      setSelectedPath('');
      setDraftContent('');
      return;
    }
    const existing = blueprint.files.find((f) => f.path === selectedPath);
    const target = existing ?? blueprint.files[0];
    setSelectedPath(target.path);
    setDraftContent(target.content);
  }, [blueprint?.id, blueprint?.files.length, selectedPath]);

  if (!blueprint) {
    return (
      <div className="bg-[#111827] border border-white/8 rounded-xl p-10 text-center space-y-4">
        <h2 className="font-display text-lg font-semibold text-slate-100">
          Aucun fichier généré pour le moment
        </h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Utilisez l’Architecte IA pour concevoir votre serveur Minecraft : tous
          les fichiers de configuration Pterodactyl seront préparés ici.
        </p>
        <button
          type="button"
          onClick={onNavigateArchitect}
          className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Ouvrir l’Architecte IA
        </button>
      </div>
    );
  }

  const activeFile = blueprint.files.find((f) => f.path === selectedPath);
  const hasUnsaved = activeFile ? activeFile.content !== draftContent : false;

  async function handleSaveFile() {
    if (!blueprint || !activeFile) return;
    setSaving(true);
    setError(null);
    try {
      const nextFiles = blueprint.files.map((f) =>
        f.path === activeFile.path ? { ...f, content: draftContent } : f
      );
      await onUpdateBlueprint({ ...blueprint, files: nextFiles });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateFile(e: React.FormEvent) {
    e.preventDefault();
    if (!blueprint) return;
    const cleaned = `/${newFilePath.trim().replace(/^\/+/, '')}`;
    if (cleaned.length < 2 || cleaned.includes('..')) {
      setError('Chemin de fichier invalide.');
      return;
    }
    if (blueprint.files.some((f) => f.path === cleaned)) {
      setSelectedPath(cleaned);
      setNewFileOpen(false);
      return;
    }
    const ext = cleaned.split('.').pop()?.toLowerCase();
    const language: ServerFileEntry['language'] =
      ext === 'json'
        ? 'json'
        : ext === 'yml' || ext === 'yaml'
          ? 'yaml'
          : ext === 'properties'
            ? 'properties'
            : ext === 'sh'
              ? 'bash'
              : ext === 'md'
                ? 'markdown'
                : 'text';

    const newEntry: ServerFileEntry = {
      path: cleaned,
      content:
        language === 'json'
          ? '{}'
          : `# Fichier créé dans Nexus : ${cleaned}\n`,
      description: 'Fichier personnalisé',
      language,
    };
    const nextFiles = [...blueprint.files, newEntry];
    await onUpdateBlueprint({ ...blueprint, files: nextFiles });
    setSelectedPath(cleaned);
    setDraftContent(newEntry.content);
    setNewFileOpen(false);
    setError(null);
  }

  async function handleAiModifyFiles(e: React.FormEvent) {
    e.preventDefault();
    if (!blueprint || aiInstruction.trim().length < 2) return;
    setAiBusy(true);
    setError(null);
    setAiSummary(null);
    try {
      const res = await adminFetch('/api/ai/modify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          instruction: aiInstruction.trim(),
        }),
      });
      const data = (await res.json()) as AiModifyResult & { error?: string };
      if (!res.ok || !data.blueprint) {
        throw new Error(data.error || 'Erreur de modification IA.');
      }
      await onUpdateBlueprint(data.blueprint);
      const updatedTarget =
        data.blueprint.files.find((f) => f.path === selectedPath) ??
        data.blueprint.files[0];
      if (updatedTarget) {
        setSelectedPath(updatedTarget.path);
        setDraftContent(updatedTarget.content);
      }
      setAiSummary(data.summary);
      setAiInstruction('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur modification IA.'
      );
    } finally {
      setAiBusy(false);
    }
  }

  async function handleInspectBlueprintFiles() {
    if (!blueprint) return;
    setInspecting(true);
    setError(null);
    setInspectNotice(null);
    try {
      const res = await adminFetch('/api/blueprint/inspect-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blueprint }),
      });
      const data = (await res.json()) as {
        blueprint?: ServerBlueprint;
        items?: IntegrityCheckItem[];
        renamedCount?: number;
        error?: string;
      };
      if (!res.ok || !data.blueprint) {
        throw new Error(
          data.error || "Erreur lors de l'analyse des fichiers."
        );
      }
      await onUpdateBlueprint(data.blueprint);
      const items = data.items ?? [];
      setInspectItems(items);
      const renamedCount = data.renamedCount ?? 0;
      setInspectNotice(
        renamedCount > 0
          ? `${renamedCount} fichier(s) ou dossier(s) analysé(s) et renommé(s) automatiquement.`
          : items.length > 0
            ? `${items.length} entrée(s) personnalisée(s) inspectée(s) : aucune faute détectée.`
            : 'Tous les fichiers et dossiers du serveur respectent déjà les noms Minecraft standards.'
      );
      const stillExists = data.blueprint.files.find(
        (f) => f.path === selectedPath
      );
      const fallback = stillExists ?? data.blueprint.files[0];
      if (fallback) {
        setSelectedPath(fallback.path);
        setDraftContent(fallback.content);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Erreur lors de l'analyse des fichiers."
      );
    } finally {
      setInspecting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-[#111827] border border-white/8 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-50">
              Fichiers & Variables Pterodactyl
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Éditez manuellement ou demandez à l’IA de modifier n’importe quel
              fichier de configuration avant l’envoi sur Pterodactyl.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={inspecting}
              onClick={handleInspectBlueprintFiles}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#1BD96A] bg-[#1BD96A]/10 hover:bg-[#1BD96A]/20 disabled:opacity-50 border border-[#1BD96A]/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {inspecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ScanSearch className="w-3.5 h-3.5" />
              )}
              <span>
                {inspecting
                  ? 'Analyse en cours...'
                  : 'Analyser & Corriger les fautes'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setNewFileOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>Nouveau fichier</span>
            </button>
            <button
              type="button"
              onClick={() => downloadBlueprintZip(blueprint)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Télécharger l’archive ZIP complète</span>
            </button>
          </div>
        </div>

        {/* AI quick file & config editor */}
        <form
          onSubmit={handleAiModifyFiles}
          className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-white/8"
        >
          <input
            type="text"
            value={aiInstruction}
            onChange={(e) => setAiInstruction(e.target.value)}
            placeholder="Demander à l'IA de modifier un fichier (ex: Ajoute Steve en op dans ops.json, mets view-distance=12 dans server.properties)..."
            className="flex-1 px-3.5 py-2 text-xs bg-[#0B0F17] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]"
          />
          <button
            type="submit"
            disabled={aiBusy || aiInstruction.trim().length < 2}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {aiBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{aiBusy ? 'Modification...' : 'Modifier via l’IA'}</span>
          </button>
        </form>

        {newFileOpen && (
          <form
            onSubmit={handleCreateFile}
            className="flex flex-wrap items-center gap-2 p-3 bg-[#0B0F17] border border-white/10 rounded-lg"
          >
            <input
              type="text"
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="/bukkit.yml"
              className="flex-1 min-w-[200px] px-3 py-1.5 text-xs font-mono bg-[#111827] border border-white/10 rounded-md text-slate-100 focus:outline-none focus:border-[#1BD96A]"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] rounded-md whitespace-nowrap shrink-0"
            >
              Créer le fichier
            </button>
          </form>
        )}

        {aiSummary && (
          <div className="text-xs text-[#1BD96A]">{aiSummary}</div>
        )}
        {inspectNotice && (
          <div className="space-y-2 pt-2 border-t border-white/8">
            <div className="text-xs text-[#1BD96A] font-medium">
              {inspectNotice}
            </div>
            {inspectItems && inspectItems.length > 0 && (
              <div className="max-h-[160px] overflow-y-auto bg-[#0B0F17] border border-white/8 rounded-lg divide-y divide-white/6">
                {inspectItems.map((item, idx) => (
                  <div
                    key={`${item.path}-${item.status}-${idx}`}
                    className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-slate-200">
                        {item.path}
                      </span>
                      <span className="text-slate-400 ml-2">{item.detail}</span>
                    </div>
                    <span
                      className={`font-mono text-[11px] shrink-0 ${
                        item.status === 'warning'
                          ? 'text-amber-400'
                          : 'text-[#1BD96A]'
                      }`}
                    >
                      {item.status === 'repaired'
                        ? 'RENOMMÉ'
                        : item.status === 'warning'
                          ? 'ALERTE'
                          : 'OK'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {error && <div className="text-xs text-red-300">{error}</div>}
      </div>

      {/* Split-pane file tree & editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-4 bg-[#111827] border border-white/8 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-white/8 text-xs font-medium text-slate-300">
            Arborescence préparée ({blueprint.files.length} fichiers)
          </div>
          <div className="p-2 space-y-1 flex-1">
            {blueprint.files.map((file) => {
              const isSelected = file.path === selectedPath;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => {
                    setSelectedPath(file.path);
                    setDraftContent(file.content);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors flex items-start gap-2.5 ${
                    isSelected
                      ? 'bg-[#1BD96A]/12 text-[#1BD96A]'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <FileText className="w-4 h-4 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-mono truncate">{file.path}</div>
                    <div className="text-[11px] text-slate-500 truncate mt-0.5">
                      {file.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="p-4 border-t border-white/8 bg-[#0E1420] space-y-2">
            <div className="text-xs font-medium text-slate-300">
              Variables d’Egg Pterodactyl
            </div>
            <div className="space-y-1.5 font-mono text-[11px]">
              {Object.entries(blueprint.startupVariables).map(([k, v]) => (
                <div
                  key={k}
                  className="flex items-center justify-between gap-2 text-slate-400"
                >
                  <span className="truncate">{k}</span>
                  <span className="text-slate-200 truncate">{v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 bg-[#111827] border border-white/8 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3 border-b border-white/8 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs font-mono text-slate-100 truncate">
                {activeFile?.path}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {activeFile?.description}
              </div>
            </div>

            <button
              type="button"
              disabled={!hasUnsaved || saving}
              onClick={handleSaveFile}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {savedNotice ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>
                {savedNotice
                  ? 'Enregistré'
                  : saving
                    ? 'Sauvegarde...'
                    : 'Sauvegarder'}
              </span>
            </button>
          </div>

          <textarea
            aria-label="Éditeur de fichier serveur"
            value={draftContent}
            onChange={(e) => setDraftContent(e.target.value)}
            spellCheck={false}
            className="w-full flex-1 min-h-[420px] p-5 bg-[#0B0F17] font-mono text-xs text-slate-200 leading-relaxed focus:outline-none resize-none"
          />
        </div>
      </div>
    </div>
  );
}
