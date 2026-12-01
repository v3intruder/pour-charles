import JSZip from 'jszip';
import type { FiveMBlueprint } from '../types/craftpilot';
import { adminFetch } from './adminAuth';

export async function downloadFiveMBlueprintZip(
  blueprint: FiveMBlueprint
): Promise<void> {
  const zip = new JSZip();

  for (const file of blueprint.files) {
    const cleanPath = file.path.replace(/^\/+/, '');
    zip.file(cleanPath, file.content);
  }

  const manifest = {
    formatVersion: 1,
    game: 'fivem',
    name: blueprint.name,
    summary: blueprint.summary,
    framework: blueprint.framework,
    gameBuild: blueprint.gameBuild,
    onesync: blueprint.onesync,
    maxPlayers: blueprint.maxPlayers,
    gamePort: blueprint.gamePort,
    txAdminPort: blueprint.txAdminPort,
    artifact: blueprint.artifact,
    resources: blueprint.resources.map((r) => ({
      ensureName: r.ensureName,
      name: r.name,
      category: r.category,
      targetDirectory: r.targetDirectory,
      loadOrder: r.loadOrder,
      repositoryUrl: r.repositoryUrl,
      downloadUrl: r.downloadUrl,
      sqlRequired: r.sqlRequired,
    })),
  };

  zip.file('nexus-fivem-manifest.json', JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeSlug = blueprint.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  anchor.href = url;
  anchor.download = `${safeSlug || 'serveur-fivem'}-configs-pterodactyl.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function downloadFiveMResourcesZip(
  blueprint: FiveMBlueprint
): Promise<{
  filename: string;
  includedCount: number;
  skippedCount: number;
}> {
  const res = await adminFetch('/api/fivem/blueprint/resources-zip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blueprint }),
  });

  if (!res.ok) {
    let errMsg = 'Impossible d’assembler le pack .zip des ressources FiveM.';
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
  let filename = `${safeSlug || 'serveur-fivem'}-pack-ressources.zip`;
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
