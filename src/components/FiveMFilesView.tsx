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
  FiveMBlueprint,
  FiveMModifyResult,
  IntegrityCheckItem,
  ServerFileEntry,
} from '../types/craftpilot';
import { downloadFiveMBlueprintZip } from '../utils/exportFiveMZip';
import { adminFetch } from '../utils/adminAuth';

interface FiveMFilesViewProps {
  blueprint: FiveMBlueprint | null;
  onUpdateBlueprint: (bp: FiveMBlueprint) => Promise<void>;
  onNavigateArchitect: () => void;
}

export function FiveMFilesView({
  blueprint,
  onUpdateBlueprint,
  onNavigateArchitect,
}: FiveMFilesViewProps) {
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [draftContent, setDraftContent] = useState<string>('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFilePath, setNewFilePath] = useState('/resources/custom/fxmanifest.lua');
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
          Aucun fichier FiveM généré pour le moment
        </h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Utilisez l’Architecte FiveM pour concevoir votre serveur GTA V :{' '}
          <span className="font-mono text-slate-200">server.cfg</span>,{' '}
          <span className="font-mono text-slate-200">resources.cfg</span>,{' '}
          <span className="font-mono text-slate-200">permissions.cfg</span> et{' '}
          <span className="font-mono text-slate-200">database.sql</span> seront
          préparés ici.
        </p>
        <button
          type="button"
          onClick={onNavigateArchitect}
          className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Ouvrir l’Architecte FiveM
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
          : ext === 'cfg' || ext === 'properties'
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
          : `-- Fichier FiveM créé dans Nexus : ${cleaned}\n`,
      description: 'Fichier FiveM personnalisé',
      language,
    };
    await onUpdateBlueprint({
      ...blueprint,
      files: [...blueprint.files, newEntry],
    });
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
      const res = await adminFetch('/api/fivem/ai/modify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprint,
          instruction: aiInstruction.trim(),
        }),
      });
      const data = (await res.json()) as FiveMModifyResult & { error?: string };
      if (!res.ok || !data.blueprint) {
        throw new Error(data.error || 'Erreur de modification IA FiveM.');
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
        err instanceof Error ? err.message : 'Erreur modification IA FiveM.'
      );
    } finally {
      setAiBusy(false);
    }
  }

  async function handleInspectAndRepairTypos() {
    if (!blueprint) return;
    setInspecting(true);
    setError(null);
    setInspectNotice(null);
    try {
      const res = await adminFetch('/api/fivem/blueprint/inspect-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blueprint }),
      });
      const data = (await res.json()) as {
        blueprint?: FiveMBlueprint;
        items?: IntegrityCheckItem[];
        renamedCount?: number;
        error?: string;
      };
      if (!res.ok || !data.blueprint) {
        throw new Error(data.error || 'Échec inspection fichiers FiveM.');
      }
      await onUpdateBlueprint(data.blueprint);
      setInspectItems(data.items ?? []);
      if (data.renamedCount && data.renamedCount > 0) {
        const nextFirst = data.blueprint.files[0];
        if (nextFirst) {
          setSelectedPath(nextFirst.path);
          setDraftContent(nextFirst.content);
        }
        setInspectNotice(
          `${data.renamedCount} fichier(s) ou dossier(s) FiveM mal orthographié(s) analysé(s) et corrigé(s) automatiquement !`
        );
      } else {
        setInspectNotice(
          'Inspection terminée : tous les fichiers FiveM (/server.cfg, /resources.cfg, /resources/...) sont correctement nommés.'
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur inspection fichiers FiveM.'
      );
    } finally {
      setInspecting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header + AI Modifier */}
      <section className="bg-[#111827] border border-white/8 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-semibold text-slate-100">
              Fichiers FXServer, server.cfg, SQL & Correcteur Typo
            </h1>
            <p className="text-xs text-slate-400">
              Éditez les fichiers du serveur{' '}
              <span className="font-semibold text-slate-200">
                {blueprint.name}
              </span>{' '}
              ou détectez automatiquement les fautes de frappe (ex:{' '}
              <span className="font-mono text-slate-300">servre.cfg</span>,{' '}
              <span className="font-mono text-slate-300">/ressources/</span>).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleInspectAndRepairTypos}
              disabled={inspecting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {inspecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ScanSearch className="w-3.5 h-3.5" />
              )}
              Analyser & Corriger les fautes
            </button>

            <button
              type="button"
              onClick={() => setNewFileOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#161F30] hover:bg-[#1e293b] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              Nouveau fichier
            </button>

            <button
              type="button"
              onClick={() => downloadFiveMBlueprintZip(blueprint)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Exporter ZIP FiveM
            </button>
          </div>
        </div>

        <form
          onSubmit={handleAiModifyFiles}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={aiInstruction}
            onChange={(e) => setAiInstruction(e.target.value)}
            placeholder="Modifier les fichiers par IA (ex: Remplace sv_hostname, ajoute 3 admins dans permissions.cfg, configure mysql_connection_string)..."
            className="flex-1 rounded-lg bg-[#0B0F17] border border-white/10 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1BD96A]/60"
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
            Modifier par IA
          </button>
        </form>

        {newFileOpen && (
          <form
            onSubmit={handleCreateFile}
            className="flex flex-col sm:flex-row gap-2 bg-[#0B0F17] border border-white/10 rounded-lg p-3"
          >
            <input
              type="text"
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="/resources/custom/fxmanifest.lua"
              className="flex-1 rounded-md bg-[#111827] border border-white/10 px-3 py-1.5 text-xs font-mono text-slate-100"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] rounded-md whitespace-nowrap shrink-0"
            >
              Créer le fichier
            </button>
          </form>
        )}

        {aiSummary && (
          <div className="rounded-lg bg-[#1BD96A]/10 border border-[#1BD96A]/30 px-4 py-2.5 text-xs text-[#1BD96A]">
            {aiSummary}
          </div>
        )}
        {inspectNotice && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-4 py-2.5 text-xs text-amber-200 space-y-1.5">
            <div className="font-semibold">{inspectNotice}</div>
            {inspectItems && inspectItems.length > 0 && (
              <ul className="space-y-1 text-[11px] text-slate-300">
                {inspectItems.map((it, idx) => (
                  <li key={idx} className="font-mono">
                    [{it.status.toUpperCase()}] {it.label} — {it.detail}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {error && (
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}
      </section>

      {/* Split Pane Editor & Startup Vars */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* File tree + Egg vars */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-[#111827] border border-white/8 rounded-xl p-4 space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold px-2">
              Fichiers générés ({blueprint.files.length})
            </div>
            <div className="space-y-1">
              {blueprint.files.map((file) => {
                const active = file.path === selectedPath;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => {
                      setSelectedPath(file.path);
                      setDraftContent(file.content);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-start gap-2.5 ${
                      active
                        ? 'bg-[#1BD96A]/10 text-[#1BD96A] border border-[#1BD96A]/30'
                        : 'text-slate-300 hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-mono truncate">{file.path}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {file.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-[#111827] border border-white/8 rounded-xl p-4 space-y-2.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
              Variables Startup Egg FiveM
            </div>
            <div className="space-y-1.5 text-xs">
              {Object.entries(blueprint.startupVariables).map(([k, v]) => (
                <div
                  key={k}
                  className="flex items-center justify-between gap-2 bg-[#0B0F17] border border-white/8 rounded-md px-2.5 py-1.5"
                >
                  <span className="font-mono text-[11px] text-slate-400">
                    {k}
                  </span>
                  <span className="font-mono text-[11px] text-[#1BD96A]">
                    {v}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Code Editor */}
        <div className="lg:col-span-8 bg-[#111827] border border-white/8 rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/8">
            <div>
              <div className="font-mono text-xs font-semibold text-slate-100">
                {activeFile?.path ?? 'Sélectionnez un fichier'}
              </div>
              <div className="text-[11px] text-slate-500">
                {activeFile?.description}
              </div>
            </div>
            <button
              type="button"
              disabled={!hasUnsaved || saving}
              onClick={handleSaveFile}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0B0F17] bg-[#1BD96A] hover:bg-[#22e874] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : savedNotice ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {savedNotice
                ? 'Enregistré'
                : hasUnsaved
                  ? 'Sauvegarder'
                  : 'À jour'}
            </button>
          </div>
          <textarea
            value={draftContent}
            onChange={(e) => setDraftContent(e.target.value)}
            spellCheck={false}
            rows={22}
            className="w-full flex-1 rounded-lg bg-[#0B0F17] border border-white/10 p-4 font-mono text-xs text-slate-200 leading-relaxed focus:outline-none focus:border-[#1BD96A]/50"
          />
        </div>
      </div>
    </div>
  );
}
