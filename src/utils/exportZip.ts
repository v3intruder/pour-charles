import JSZip from 'jszip';
import type { ServerBlueprint } from '../types/craftpilot';
import { adminFetch } from './adminAuth';

export async function downloadBlueprintZip(
  blueprint: ServerBlueprint
): Promise<void> {
  const zip = new JSZip();

  for (const file of blueprint.files) {
    const cleanPath = file.path.replace(/^\/+/, '');
    zip.file(cleanPath, file.content);
  }

  // Generate a standard Modrinth .mrpack manifest for client/launcher import
  const modrinthDependencies: Record<string, string> = {
    minecraft: blueprint.mcVersion,
  };
  if (blueprint.loader === 'fabric') {
    modrinthDependencies['fabric-loader'] = blueprint.loaderVersion;
  } else if (blueprint.loader === 'neoforge') {
    modrinthDependencies['neoforge'] = blueprint.loaderVersion;
  } else if (blueprint.loader === 'forge') {
    modrinthDependencies['forge'] = blueprint.loaderVersion;
  }

  const mrpackManifest = {
    formatVersion: 1,
    game: 'minecraft',
    versionId: '1.0.0',
    name: blueprint.name,
    summary: blueprint.summary,
    dependencies: modrinthDependencies,
    files: blueprint.packages
      .filter((p) => p.projectType === 'mod' || p.projectType === 'datapack')
      .map((p) => ({
        path: `${p.targetDirectory.replace(/^\/+/, '')}/${p.filename}`,
        hashes: p.sha1 ? { sha1: p.sha1 } : {},
        env: {
          client: p.clientSide || 'required',
          server: p.serverSide || 'required',
        },
        downloads: [p.downloadUrl],
        fileSize: p.fileSizeBytes,
      })),
  };

  zip.file(
    'modrinth.index.json',
    JSON.stringify(mrpackManifest, null, 2)
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeSlug = blueprint.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  anchor.href = url;
  anchor.download = `${safeSlug || 'serveur-minecraft'}-pterodactyl.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function downloadClientModsZip(
  blueprint: ServerBlueprint,
  includeClientOnly = true
): Promise<{
  filename: string;
  includedCount: number;
  skippedCount: number;
}> {
  const res = await adminFetch('/api/blueprint/client-mods-zip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blueprint, includeClientOnly }),
  });

  if (!res.ok) {
    let errMsg = 'Impossible de générer le pack .zip des mods client.';
    try {
      const errData = (await res.json()) as { error?: string };
      if (errData?.error) errMsg = errData.error;
    } catch {
      // ignore non-json
    }
    throw new Error(errMsg);
  }

  const blob = await res.blob();
  const safeSlug = blueprint.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  let filename = `${safeSlug || 'serveur-minecraft'}-mods-client.zip`;
  const disposition = res.headers.get('Content-Disposition');
  const match = disposition?.match(/filename="([^"]+)"/i);
  if (match?.[1]) {
    filename = match[1];
  }

  const includedCount = Number.parseInt(
    res.headers.get('X-Nexus-Included-Count') || '0',
    10
  );
  const skippedCount = Number.parseInt(
    res.headers.get('X-Nexus-Skipped-Count') || '0',
    10
  );

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);

  return {
    filename,
    includedCount: Number.isNaN(includedCount) ? 0 : includedCount,
    skippedCount: Number.isNaN(skippedCount) ? 0 : skippedCount,
  };
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go'];
  const idx = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}
