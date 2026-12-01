import JSZip from 'jszip';
import type { FiveMBlueprint, FiveMResource } from '../src/types/craftpilot.ts';
import { sortFiveMResourcesForBoot } from './fivemCatalog.ts';
import { safeFetchVerifiedExternalUrl, sanitizeVirtualPath } from './security.ts';

const ALLOWED_DOWNLOAD_HOSTS = new Set<string>([
  'github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
  'raw.githubusercontent.com',
]);

const MAX_ARCHIVE_BYTES = 45 * 1024 * 1024; // 45 MB compressed download cap per resource
const MAX_ENTRIES_PER_RESOURCE = 600;
const MAX_UNCOMPRESSED_ENTRY_BYTES = 25 * 1024 * 1024; // 25 MB per file
const MAX_TOTAL_UNCOMPRESSED_BYTES = 120 * 1024 * 1024; // 120 MB across entire zip pack

function validateAllowedResourceDownloadUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Protocole HTTPS requis pour télécharger une ressource FiveM.');
  }
  if (!ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error('Domaine de téléchargement GitHub non autorisé.');
  }
  return parsed;
}

function sanitizeSafeInnerEntryPath(rawRel: string): string | null {
  if (!rawRel || rawRel.includes('\0') || rawRel.includes('\\')) {
    return null;
  }
  const parts = rawRel.split('/');
  if (parts.some((seg) => !seg || seg === '.' || seg === '..')) {
    return null;
  }
  return parts.join('/');
}

async function fetchVerifiedArchiveBuffer(url: string): Promise<Buffer> {
  const { buffer } = await safeFetchVerifiedExternalUrl(
    url,
    validateAllowedResourceDownloadUrl,
    {
      headers: { 'User-Agent': 'Nexus-FiveM-Packager/1.0' },
      timeoutMs: 18_000,
      maxRedirects: 4,
      maxBytes: MAX_ARCHIVE_BYTES,
    }
  );
  return buffer;
}

export async function buildFiveMResourcesZipBuffer(
  blueprint: FiveMBlueprint
): Promise<{
  buffer: Buffer;
  filename: string;
  includedCount: number;
  skippedResources: string[];
}> {
  const zip = new JSZip();
  const ordered = sortFiveMResourcesForBoot(blueprint.resources);

  // Include server configs at root of resources pack for easy drag-and-drop reference
  for (const f of blueprint.files) {
    const cleanPath = sanitizeVirtualPath(f.path).replace(/^\/+/, '');
    if (cleanPath) {
      zip.file(cleanPath, f.content);
    }
  }

  let includedCount = 0;
  let totalUncompressedBytes = 0;
  const skippedResources: string[] = [];

  for (const resource of ordered as FiveMResource[]) {
    const cleanTarget = sanitizeVirtualPath(resource.targetDirectory).replace(
      /^\/+/,
      ''
    );
    const cleanEnsure = resource.ensureName.replace(/[^a-zA-Z0-9._-]/g, '_');
    try {
      const archiveBuf = await fetchVerifiedArchiveBuffer(resource.downloadUrl);
      const innerZip = await JSZip.loadAsync(archiveBuf);
      const entries = Object.values(innerZip.files).filter((e) => !e.dir);

      if (entries.length > MAX_ENTRIES_PER_RESOURCE) {
        throw new Error('Nombre maximal de fichiers par ressource dépassé.');
      }

      // GitHub zip archives wrap contents in a top folder like "ox_lib-master/..."
      let commonPrefix = '';
      if (entries.length > 0) {
        const firstSeg = entries[0].name.split('/')[0];
        if (
          firstSeg &&
          entries.every((e) => e.name.startsWith(`${firstSeg}/`))
        ) {
          commonPrefix = `${firstSeg}/`;
        }
      }

      for (const entry of entries) {
        const rel = commonPrefix
          ? entry.name.slice(commonPrefix.length)
          : entry.name;
        const safeRel = sanitizeSafeInnerEntryPath(rel);
        if (!safeRel) continue;

        const data = await entry.async('nodebuffer');
        if (data.byteLength > MAX_UNCOMPRESSED_ENTRY_BYTES) {
          throw new Error('Fichier décompressé trop volumineux dans la ressource.');
        }
        totalUncompressedBytes += data.byteLength;
        if (totalUncompressedBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
          throw new Error('Taille décompressée totale du pack dépassée.');
        }

        zip.file(`${cleanTarget}/${cleanEnsure}/${safeRel}`, data);
      }
      includedCount += 1;
    } catch {
      skippedResources.push(resource.ensureName);
      zip.file(
        `${cleanTarget}/${cleanEnsure}/README-TELECHARGEMENT.txt`,
        `Impossible de récupérer automatiquement cette ressource pendant l'assemblage.\nTéléchargez-la manuellement ici : ${resource.repositoryUrl}\nArchive : ${resource.downloadUrl}\n`
      );
    }
  }

  const safeSlug = blueprint.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    buffer,
    filename: `${safeSlug || 'serveur-fivem'}-pack-ressources.zip`,
    includedCount,
    skippedResources,
  };
}
