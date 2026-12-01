import JSZip from 'jszip';
import type { ModrinthPackage, ServerBlueprint } from '../src/types/craftpilot.ts';
import {
  safeFetchVerifiedExternalUrl,
  sanitizeFilename,
  validateExternalDownloadUrl,
} from './security.ts';

export function collectClientModsForBlueprint(
  blueprint: ServerBlueprint,
  includeClientOnly = true
): ModrinthPackage[] {
  const seenIds = new Set<string>();
  const seenFilenames = new Set<string>();
  const collected: ModrinthPackage[] = [];

  const pushUnique = (pkg: ModrinthPackage) => {
    const cleanFile = sanitizeFilename(pkg.filename).toLowerCase();
    if (seenIds.has(pkg.projectId) || seenFilenames.has(cleanFile)) {
      return;
    }
    seenIds.add(pkg.projectId);
    seenFilenames.add(cleanFile);
    collected.push(pkg);
  };

  for (const pkg of blueprint.packages) {
    if (
      pkg.side === 'server_and_client' &&
      (pkg.projectType === 'mod' ||
        pkg.targetDirectory === '/mods' ||
        pkg.filename.toLowerCase().endsWith('.jar'))
    ) {
      pushUnique(pkg);
    }
  }

  if (includeClientOnly) {
    for (const pkg of blueprint.clientOnlyPackages ?? []) {
      pushUnique(pkg);
    }
  }

  return collected;
}

function getClientArchiveFolder(pkg: ModrinthPackage): string {
  const target = (pkg.targetDirectory || '').toLowerCase();
  if (target.includes('shader')) return 'shaderpacks';
  if (target.includes('resource')) return 'resourcepacks';
  return 'mods';
}

async function fetchModBuffer(url: string): Promise<Buffer> {
  const { buffer } = await safeFetchVerifiedExternalUrl(
    url,
    validateExternalDownloadUrl,
    {
      headers: {
        'User-Agent': 'Nexus-Minecraft-Packager/1.0',
      },
      timeoutMs: 25_000,
      maxRedirects: 4,
      maxBytes: 80 * 1024 * 1024,
    }
  );
  return buffer;
}

export async function buildClientModsZipArchive(params: {
  blueprint: ServerBlueprint;
  includeClientOnly?: boolean;
}): Promise<{
  buffer: Buffer;
  filename: string;
  included: ModrinthPackage[];
  skipped: Array<{ pkg: ModrinthPackage; reason: string }>;
}> {
  const includeClientOnly = params.includeClientOnly ?? true;
  const candidates = collectClientModsForBlueprint(
    params.blueprint,
    includeClientOnly
  );

  if (candidates.length === 0) {
    throw new Error(
      'Aucun mod côté joueur à regrouper dans une archive .zip pour ce serveur.'
    );
  }

  const zip = new JSZip();
  const included: ModrinthPackage[] = [];
  const skipped: Array<{ pkg: ModrinthPackage; reason: string }> = [];

  // Download with controlled concurrency (4 at a time)
  const CONCURRENCY = 4;
  for (let i = 0; i < candidates.length; i += CONCURRENCY) {
    const chunk = candidates.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (pkg) => {
        try {
          const buf = await fetchModBuffer(pkg.downloadUrl);
          const folder = getClientArchiveFolder(pkg);
          const safeName = sanitizeFilename(pkg.filename);
          zip.file(`${folder}/${safeName}`, buf);
          included.push(pkg);
        } catch (err) {
          skipped.push({
            pkg,
            reason:
              err instanceof Error ? err.message : 'Erreur de téléchargement',
          });
        }
      })
    );
  }

  if (included.length === 0) {
    throw new Error(
      'Impossible de télécharger les fichiers .jar depuis Modrinth pour générer le pack client.'
    );
  }

  const readmeLines = [
    `Pack Mods Client — ${params.blueprint.name}`,
    `==================================================`,
    `Version Minecraft : ${params.blueprint.mcVersion}`,
    `Loader requis     : ${params.blueprint.loader.toUpperCase()} (${params.blueprint.loaderVersion})`,
    ``,
    `COMMENT INSTALLER EN 1 ÉTAPE :`,
    `1. Ouvrez votre dossier .minecraft (ou le dossier de votre instance Modrinth App / Prism Launcher).`,
    `2. Extrayez le contenu de cette archive .zip directement dedans : tous les fichiers .jar seront placés dans le dossier mods/.`,
    `3. Lancez Minecraft avec le profil ${params.blueprint.loader.toUpperCase()} ${params.blueprint.mcVersion}.`,
    ``,
    `MODS INCLUS (${included.length}) :`,
    ...included.map(
      (m) =>
        `- ${m.title} (${m.versionNumber}) -> ${getClientArchiveFolder(m)}/${sanitizeFilename(m.filename)}`
    ),
  ];

  if (skipped.length > 0) {
    readmeLines.push(
      '',
      `MODS NON INCLUS (${skipped.length}) — à télécharger manuellement :`,
      ...skipped.map(
        (s) => `- ${s.pkg.title} (${s.reason}) : ${s.pkg.downloadUrl}`
      )
    );
  }

  zip.file('LISEZMOI-INSTALLATION.txt', readmeLines.join('\n'));

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const safeSlug = params.blueprint.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return {
    buffer,
    filename: `${safeSlug || 'serveur-minecraft'}-mods-client.zip`,
    included,
    skipped,
  };
}
