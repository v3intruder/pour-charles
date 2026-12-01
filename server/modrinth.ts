import type {
  FallbackModpackSuggestion,
  InstallRole,
  MinecraftLoader,
  ModrinthPackage,
  PackageSide,
  ProjectCategory,
} from '../src/types/craftpilot.ts';
import { sanitizeFilename, validateModrinthUrl } from './security.ts';

const MODRINTH_API_BASE = 'https://api.modrinth.com/v2';
const MODRINTH_USER_AGENT = 'CraftPilot-ServerArchitect/1.0 (https://modrinth.com)';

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
  categories: string[];
  versions: string[];
}

interface ModrinthProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon_url: string | null;
  project_type: string;
  downloads: number;
  client_side: string;
  server_side: string;
  categories: string[];
  game_versions: string[];
  loaders: string[];
}

interface ModrinthVersionFile {
  url: string;
  filename: string;
  primary: boolean;
  size: number;
  hashes?: {
    sha1?: string;
    sha512?: string;
  };
}

interface ModrinthDependency {
  version_id: string | null;
  project_id: string | null;
  file_name: string | null;
  dependency_type: 'required' | 'optional' | 'incompatible' | 'embedded';
}

interface ModrinthVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  game_versions: string[];
  loaders: string[];
  files: ModrinthVersionFile[];
  dependencies: ModrinthDependency[];
  version_type: string;
  date_published: string;
}

async function modrinthFetch<T>(pathWithQuery: string): Promise<T> {
  const res = await fetch(`${MODRINTH_API_BASE}${pathWithQuery}`, {
    headers: {
      'User-Agent': MODRINTH_USER_AGENT,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Erreur API Modrinth (${res.status}): ${body.slice(0, 180)}`);
  }
  return (await res.json()) as T;
}

function mapLoaderToModrinthCategory(loader: MinecraftLoader): string[] {
  switch (loader) {
    case 'fabric':
      return ['fabric', 'quilt'];
    case 'neoforge':
      return ['neoforge'];
    case 'forge':
      return ['forge'];
    case 'paper':
      return ['paper', 'spigot', 'bukkit', 'purpur'];
    case 'purpur':
      return ['purpur', 'paper', 'spigot', 'bukkit'];
    default:
      return [];
  }
}

const STRICT_CLIENT_ONLY_SLUGS = new Set([
  'sodium',
  'iris',
  'oculus',
  'rubidium',
  'embeddium',
  'modmenu',
  'dynamic-fps',
  'immediatelyfast',
  'entityculling',
  'continuity',
  'indium',
  'reeses-sodium-options',
  'sodium-extra',
  'zoomify',
  'lambdynamiclights',
  'replaymod',
  'moreculling',
  'citresewn',
  'notenoughanimations',
  '3dskinlayers',
  'optifine',
  'fabrishot',
  'betterf3',
]);

export function classifyPackageSide(
  clientSide: string,
  serverSide: string,
  slug?: string
): PackageSide {
  if (slug && STRICT_CLIENT_ONLY_SLUGS.has(slug.toLowerCase())) {
    return 'client_only';
  }
  const s = (serverSide || '').toLowerCase();
  const c = (clientSide || '').toLowerCase();
  if (s === 'unsupported' && (c === 'required' || c === 'optional')) {
    return 'client_only';
  }
  if (c === 'unsupported' && (s === 'required' || s === 'optional')) {
    return 'server_only';
  }
  if (s === 'required' || s === 'optional') {
    return 'server_and_client';
  }
  return 'unknown';
}

function getTargetDirectory(
  projectType: ProjectCategory,
  loader: MinecraftLoader
): string {
  if (projectType === 'modpack') return '/modpacks';
  if (projectType === 'plugin') return '/plugins';
  if (projectType === 'datapack') return '/world/datapacks';
  if (loader === 'paper' || loader === 'purpur') return '/plugins';
  return '/mods';
}

function normalizeProjectType(raw: string): ProjectCategory {
  if (raw === 'modpack') return 'modpack';
  if (raw === 'plugin') return 'plugin';
  if (raw === 'datapack') return 'datapack';
  return 'mod';
}

function isVersionCompatibleWithLoader(
  ver: ModrinthVersion,
  loader: MinecraftLoader,
  projectType: ProjectCategory
): boolean {
  if (projectType === 'datapack' || projectType === 'modpack' || loader === 'vanilla') {
    return true;
  }
  const allowed = mapLoaderToModrinthCategory(loader);
  if (allowed.length === 0) return true;
  const verLoaders = (ver.loaders ?? []).map((l) => l.toLowerCase());
  // Never mix Forge with NeoForge unless the JAR explicitly supports both
  return allowed.some((a) => verLoaders.includes(a));
}

export async function searchModrinthProjects(params: {
  query: string;
  projectType?: ProjectCategory;
  loader?: MinecraftLoader;
  mcVersion?: string;
  limit?: number;
}): Promise<ModrinthSearchHit[]> {
  const facets: string[][] = [];
  if (params.projectType) {
    facets.push([`project_type:${params.projectType}`]);
  }
  if (params.mcVersion) {
    facets.push([`versions:${params.mcVersion}`]);
  }
  if (params.loader && params.loader !== 'vanilla' && params.projectType !== 'datapack') {
    const loaderCats = mapLoaderToModrinthCategory(params.loader);
    if (loaderCats.length > 0 && params.projectType !== 'plugin') {
      facets.push(loaderCats.map((cat) => `categories:${cat}`));
    } else if (params.projectType === 'plugin') {
      facets.push([
        'categories:paper',
        'categories:spigot',
        'categories:purpur',
        'categories:bukkit',
      ]);
    }
  }

  const searchParams = new URLSearchParams({
    query: params.query || '',
    limit: String(Math.min(Math.max(params.limit ?? 12, 1), 30)),
    index: params.query ? 'relevance' : 'downloads',
  });
  if (facets.length > 0) {
    searchParams.set('facets', JSON.stringify(facets));
  }

  const data = await modrinthFetch<{ hits: ModrinthSearchHit[] }>(
    `/search?${searchParams.toString()}`
  );
  return data.hits ?? [];
}

export async function getModrinthProject(
  idOrSlug: string
): Promise<ModrinthProject | null> {
  try {
    return await modrinthFetch<ModrinthProject>(
      `/project/${encodeURIComponent(idOrSlug)}`
    );
  } catch {
    return null;
  }
}

export async function getCompatibleModrinthVersion(
  projectIdOrSlug: string,
  loader: MinecraftLoader,
  mcVersion: string,
  projectType: ProjectCategory
): Promise<ModrinthVersion | null> {
  const loaders =
    projectType === 'datapack'
      ? ['datapack', 'minecraft']
      : loader === 'vanilla'
        ? []
        : mapLoaderToModrinthCategory(loader);

  const queryParams = new URLSearchParams();
  if (mcVersion) {
    queryParams.set('game_versions', JSON.stringify([mcVersion]));
  }
  if (loaders.length > 0 && projectType !== 'modpack') {
    queryParams.set('loaders', JSON.stringify(loaders));
  }

  const queryString = queryParams.toString();
  const versions = await modrinthFetch<ModrinthVersion[]>(
    `/project/${encodeURIComponent(projectIdOrSlug)}/version${
      queryString ? `?${queryString}` : ''
    }`
  ).catch(() => [] as ModrinthVersion[]);

  const strictMatches = versions.filter(
    (v) =>
      (!mcVersion || v.game_versions.includes(mcVersion)) &&
      isVersionCompatibleWithLoader(v, loader, projectType)
  );

  if (strictMatches.length > 0) {
    return (
      strictMatches.find((v) => v.version_type === 'release') ??
      strictMatches[0]
    );
  }

  // Fallback without loader filter ONLY for datapacks & modpacks (NEVER mix Forge/Fabric/NeoForge jars!)
  if (mcVersion && (projectType === 'datapack' || projectType === 'modpack')) {
    const versionOnly = await modrinthFetch<ModrinthVersion[]>(
      `/project/${encodeURIComponent(projectIdOrSlug)}/version?game_versions=${encodeURIComponent(
        JSON.stringify([mcVersion])
      )}`
    ).catch(() => [] as ModrinthVersion[]);
    if (versionOnly.length > 0) {
      return (
        versionOnly.find((v) => v.version_type === 'release') ?? versionOnly[0]
      );
    }
  }

  return null;
}

export interface PackageCandidateInput {
  slugOrQuery: string;
  projectType: ProjectCategory;
  installRole: InstallRole;
  reason: string;
}

function isModernMcLightingBuiltIn(mcVersion: string): boolean {
  // Minecraft 1.20+ rebuilt the lighting engine; Starlight crashes or is obsolete on 1.20.5+ / 1.21+
  return (
    mcVersion.startsWith('1.21') ||
    mcVersion.startsWith('1.20.5') ||
    mcVersion.startsWith('1.20.6')
  );
}

export async function resolvePackagesWithDependencies(
  candidates: PackageCandidateInput[],
  loader: MinecraftLoader,
  mcVersion: string
): Promise<{
  serverPackages: ModrinthPackage[];
  clientOnlyPackages: ModrinthPackage[];
  compatibilityNotes: string[];
}> {
  const visitedProjectIds = new Set<string>();
  const serverPackages: ModrinthPackage[] = [];
  const clientOnlyPackages: ModrinthPackage[] = [];
  const compatibilityNotes: string[] = [];
  const incompatibleByProject = new Map<string, Set<string>>();

  async function resolveSingle(
    project: ModrinthProject,
    installRole: InstallRole,
    reason: string,
    depth: number
  ): Promise<boolean> {
    if (visitedProjectIds.has(project.id)) {
      return (
        serverPackages.some((p) => p.projectId === project.id) ||
        clientOnlyPackages.some((p) => p.projectId === project.id)
      );
    }
    visitedProjectIds.add(project.id);

    const slugLower = project.slug.toLowerCase();
    if (slugLower === 'starlight' && isModernMcLightingBuiltIn(mcVersion)) {
      compatibilityNotes.push(
        `Starlight exclu automatiquement : inutile et incompatible avec le moteur de lumière natif de Minecraft ${mcVersion}.`
      );
      return false;
    }

    const pType = normalizeProjectType(project.project_type);

    // Block mods on Paper/Purpur/Vanilla and block plugins on Fabric/Forge/NeoForge
    if ((loader === 'paper' || loader === 'purpur') && pType === 'mod') {
      compatibilityNotes.push(
        `${project.title} ignoré : mod incompatible avec le serveur à plugins ${loader}.`
      );
      return false;
    }
    if (
      (loader === 'fabric' || loader === 'forge' || loader === 'neoforge') &&
      pType === 'plugin'
    ) {
      compatibilityNotes.push(
        `${project.title} ignoré : plugin Spigot/Paper incompatible avec ${loader}.`
      );
      return false;
    }

    const compatibleVersion = await getCompatibleModrinthVersion(
      project.id,
      loader,
      mcVersion,
      pType
    );

    if (!compatibleVersion || compatibleVersion.files.length === 0) {
      compatibilityNotes.push(
        `${project.title} écarté : aucune version compatible ${loader} ${mcVersion} disponible sur Modrinth.`
      );
      return false;
    }

    const primaryFile =
      compatibleVersion.files.find((f) => f.primary) ??
      compatibleVersion.files[0];

    try {
      validateModrinthUrl(primaryFile.url);
    } catch {
      return false;
    }

    const side = classifyPackageSide(
      project.client_side,
      project.server_side,
      project.slug
    );
    const requiredDepIds = (compatibleVersion.dependencies ?? [])
      .filter((d) => d.dependency_type === 'required' && d.project_id)
      .map((d) => d.project_id as string);

    const incompatibleIds = (compatibleVersion.dependencies ?? [])
      .filter((d) => d.dependency_type === 'incompatible' && d.project_id)
      .map((d) => d.project_id as string);

    const resolvedPkg: ModrinthPackage = {
      projectId: project.id,
      slug: project.slug,
      title: project.title,
      description: project.description,
      iconUrl: project.icon_url,
      projectType: pType,
      side,
      clientSide: project.client_side,
      serverSide: project.server_side,
      downloads: project.downloads,
      versionId: compatibleVersion.id,
      versionNumber: compatibleVersion.version_number,
      filename: sanitizeFilename(primaryFile.filename),
      downloadUrl: primaryFile.url,
      fileSizeBytes: primaryFile.size,
      sha1: primaryFile.hashes?.sha1,
      targetDirectory: getTargetDirectory(pType, loader),
      installRole,
      reason,
      dependencies: requiredDepIds,
      modrinthUrl: `https://modrinth.com/${pType}/${project.slug}`,
    };

    if (side === 'client_only') {
      clientOnlyPackages.push(resolvedPkg);
      return true;
    }

    // Verify all mandatory dependencies resolve cleanly BEFORE committing this mod!
    if (depth < 2 && requiredDepIds.length > 0) {
      for (const depId of requiredDepIds.slice(0, 8)) {
        if (!visitedProjectIds.has(depId)) {
          const depProj = await getModrinthProject(depId);
          if (!depProj) {
            compatibilityNotes.push(
              `${project.title} écarté : dépendance requise (${depId}) introuvable.`
            );
            return false;
          }
          const depOk = await resolveSingle(
            depProj,
            'dependency',
            `Dépendance requise par ${project.title}`,
            depth + 1
          );
          if (!depOk) {
            compatibilityNotes.push(
              `${project.title} écarté : sa dépendance obligatoire "${depProj.title}" n'a pas de version compatible ${loader} ${mcVersion}.`
            );
            return false;
          }
        } else if (
          !serverPackages.some((p) => p.projectId === depId) &&
          !clientOnlyPackages.some((p) => p.projectId === depId)
        ) {
          compatibilityNotes.push(
            `${project.title} écarté : dépendance obligatoire incompatible avec ${loader} ${mcVersion}.`
          );
          return false;
        }
      }
    }

    incompatibleByProject.set(project.id, new Set(incompatibleIds));
    serverPackages.push(resolvedPkg);
    return true;
  }

  for (const candidate of candidates) {
    let project = await getModrinthProject(candidate.slugOrQuery);

    // If direct slug/ID didn't resolve, search Modrinth using candidate query and pick the best compatible hit
    if (!project) {
      const hits = await searchModrinthProjects({
        query: candidate.slugOrQuery,
        projectType: candidate.projectType,
        loader,
        mcVersion,
        limit: 5,
      });
      for (const hit of hits) {
        const altProj = await getModrinthProject(hit.project_id);
        if (altProj) {
          const altVer = await getCompatibleModrinthVersion(
            altProj.id,
            loader,
            mcVersion,
            normalizeProjectType(altProj.project_type)
          );
          if (altVer) {
            project = altProj;
            break;
          }
        }
      }
      if (!project && hits.length > 0) {
        project = await getModrinthProject(hits[0].project_id);
      }
    }

    if (project) {
      await resolveSingle(
        project,
        candidate.installRole,
        candidate.reason,
        0
      );
    }
  }

  // Prune mutually incompatible mods declared in Modrinth dependency metadata
  const keptPackages: ModrinthPackage[] = [];
  const droppedIds = new Set<string>();
  for (const pkg of serverPackages) {
    if (droppedIds.has(pkg.projectId)) continue;
    const pkgIncompat = incompatibleByProject.get(pkg.projectId) ?? new Set<string>();
    const conflictWithKept = keptPackages.find((kept) => {
      const keptIncompat =
        incompatibleByProject.get(kept.projectId) ?? new Set<string>();
      return (
        pkgIncompat.has(kept.projectId) || keptIncompat.has(pkg.projectId)
      );
    });
    if (conflictWithKept) {
      droppedIds.add(pkg.projectId);
      compatibilityNotes.push(
        `Conflit détecté entre ${pkg.title} et ${conflictWithKept.title} (métadonnées Modrinth) : ${pkg.title} retiré pour garantir la stabilité.`
      );
      continue;
    }
    keptPackages.push(pkg);
  }

  // Prune any package whose required dependency got dropped
  const finalIds = new Set(keptPackages.map((p) => p.projectId));
  const validatedPackages = keptPackages.filter((pkg) => {
    const missingDep = pkg.dependencies.find((depId) => !finalIds.has(depId));
    if (missingDep) {
      compatibilityNotes.push(
        `${pkg.title} retiré car sa dépendance requise (${missingDep}) n'est plus présente.`
      );
      return false;
    }
    return true;
  });

  return {
    serverPackages: validatedPackages,
    clientOnlyPackages,
    compatibilityNotes,
  };
}

export async function auditPackagesCompatibility(
  packages: ModrinthPackage[],
  loader: MinecraftLoader,
  mcVersion: string
): Promise<{
  compatiblePackages: ModrinthPackage[];
  removedPackages: ModrinthPackage[];
  notes: string[];
}> {
  const candidates: PackageCandidateInput[] = packages.map((p) => ({
    slugOrQuery: p.projectId || p.slug,
    projectType: p.projectType,
    installRole: p.installRole,
    reason: p.reason,
  }));
  const resolved = await resolvePackagesWithDependencies(
    candidates,
    loader,
    mcVersion
  );
  const keptIds = new Set(resolved.serverPackages.map((p) => p.projectId));
  const removedPackages = packages.filter((p) => !keptIds.has(p.projectId));
  return {
    compatiblePackages: resolved.serverPackages,
    removedPackages,
    notes: resolved.compatibilityNotes,
  };
}

export async function resolveSingleModrinthPackage(
  projectIdOrSlug: string,
  loader: MinecraftLoader,
  mcVersion: string,
  installRole: InstallRole = 'primary',
  reason = 'Ajouté manuellement depuis le catalogue Modrinth'
): Promise<{
  addedPackages: ModrinthPackage[];
  clientOnlyPackages: ModrinthPackage[];
  compatibilityNotes: string[];
}> {
  const proj = await getModrinthProject(projectIdOrSlug);
  const pType = proj ? normalizeProjectType(proj.project_type) : 'mod';
  const { serverPackages, clientOnlyPackages, compatibilityNotes } =
    await resolvePackagesWithDependencies(
      [{ slugOrQuery: projectIdOrSlug, projectType: pType, installRole, reason }],
      loader,
      mcVersion
    );
  return {
    addedPackages: serverPackages,
    clientOnlyPackages,
    compatibilityNotes,
  };
}

const FRENCH_TO_MODRINTH_KEYWORDS: Array<[RegExp, string]> = [
  [/\b(cobblemon|pokemon|pok[eé]mon|pixelmon)\b/i, 'cobblemon'],
  [/\b(create|industriel|usine|m[eé]canique|trains?)\b/i, 'create'],
  [/\b(m[eé]di[eé]val|medieval|rpg|donjons?|dungeons?|qu[eê]tes?|quests?|boss)\b/i, 'medieval rpg'],
  [/\b(horreur|horror|zombie|apocalypse|effrayant)\b/i, 'horror'],
  [/\b(skyblock|oneblock|[îi]le)\b/i, 'skyblock'],
  [/\b(magie|magic|sorcier|ars nouveau|thaumcraft)\b/i, 'magic'],
  [/\b(optimisation|performance|fps|fluide|l[eé]ger|vanilla\+)\b/i, 'vanilla plus optimization'],
  [/\b(exploration|aventure|adventure|biomes?)\b/i, 'adventure exploration'],
  [/\b(tech|technologique|machines?|espace|space)\b/i, 'tech'],
  [/\b(survie|survival|coop|amis|multi)\b/i, 'survival'],
];

function buildFallbackSearchQueries(prompt: string): string[] {
  const queries: string[] = [];
  for (const [regex, enKeyword] of FRENCH_TO_MODRINTH_KEYWORDS) {
    if (regex.test(prompt) && !queries.includes(enKeyword)) {
      queries.push(enKeyword);
    }
  }
  const stripped = prompt
    .toLowerCase()
    .replace(
      /\b(je|veux|voudrais|faire|cr[eé]er|un|une|des|le|la|les|de|du|pour|avec|sans|serveur|minecraft|modd[eé]|modpack|mods?|plugins?|panel|pterodactyl|entre|amis|joueurs?|et|ou|qui|dans|sur)\b/gi,
      ' '
    )
    .replace(/[^a-z0-9+.\s-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length >= 3) {
    queries.unshift(stripped.slice(0, 60));
  }
  if (queries.length === 0) {
    queries.push('survival', 'adventure');
  }
  return queries.slice(0, 3);
}

function pickRecommendedLoaderFromList(
  loaders: string[],
  preferredLoader?: MinecraftLoader
): MinecraftLoader {
  const normalized = loaders.map((l) => l.toLowerCase());
  if (preferredLoader && normalized.includes(preferredLoader)) {
    return preferredLoader;
  }
  if (normalized.includes('fabric')) return 'fabric';
  if (normalized.includes('neoforge')) return 'neoforge';
  if (normalized.includes('forge')) return 'forge';
  if (normalized.includes('paper')) return 'paper';
  if (normalized.includes('purpur')) return 'purpur';
  return 'fabric';
}

function pickLatestStableMcVersion(
  versions: string[],
  preferredMcVersion?: string
): string {
  if (preferredMcVersion && versions.includes(preferredMcVersion)) {
    return preferredMcVersion;
  }
  const stable = versions.filter((v) => /^1\.\d+(?:\.\d+)?$/.test(v));
  if (stable.length > 0) {
    return stable[stable.length - 1];
  }
  return versions[versions.length - 1] || preferredMcVersion || '1.21.1';
}

export async function searchFallbackModpacksForPrompt(params: {
  prompt: string;
  preferredLoader?: MinecraftLoader;
  preferredMcVersion?: string;
  limit?: number;
}): Promise<FallbackModpackSuggestion[]> {
  const limit = params.limit ?? 6;
  const queries = buildFallbackSearchQueries(params.prompt);
  const collected = new Map<string, ModrinthSearchHit>();

  for (const q of queries) {
    if (collected.size >= limit) break;
    const hits = await searchModrinthProjects({
      query: q,
      projectType: 'modpack',
      loader: params.preferredLoader,
      mcVersion: params.preferredMcVersion,
      limit: 6,
    }).catch(() => []);
    for (const h of hits) {
      if (!collected.has(h.project_id)) {
        collected.set(h.project_id, h);
      }
    }
  }

  // Broaden without strict loader/version filter if few hits matched
  if (collected.size < 3) {
    for (const q of queries) {
      if (collected.size >= limit) break;
      const hits = await searchModrinthProjects({
        query: q,
        projectType: 'modpack',
        limit: 6,
      }).catch(() => []);
      for (const h of hits) {
        if (!collected.has(h.project_id)) {
          collected.set(h.project_id, h);
        }
      }
    }
  }

  // Ultimate fallback: top popular Modrinth modpacks
  if (collected.size === 0) {
    const popularHits = await searchModrinthProjects({
      query: '',
      projectType: 'modpack',
      limit: 6,
    }).catch(() => []);
    for (const h of popularHits) {
      collected.set(h.project_id, h);
    }
  }

  const topHits = Array.from(collected.values()).slice(0, limit);
  const suggestions = await Promise.all(
    topHits.map(async (hit): Promise<FallbackModpackSuggestion> => {
      const proj = await getModrinthProject(hit.project_id).catch(() => null);
      const rawLoaders = proj?.loaders ?? [];
      const rawVersions = proj?.game_versions ?? hit.versions ?? [];
      const recommendedLoader = pickRecommendedLoaderFromList(
        rawLoaders,
        params.preferredLoader
      );
      const latestMcVersion = pickLatestStableMcVersion(
        rawVersions,
        params.preferredMcVersion
      );
      return {
        projectId: hit.project_id,
        slug: hit.slug,
        title: hit.title,
        description: hit.description,
        iconUrl: hit.icon_url,
        downloads: hit.downloads,
        projectType: 'modpack',
        modrinthUrl: `https://modrinth.com/modpack/${hit.slug}`,
        latestMcVersion,
        recommendedLoader,
        loaders: rawLoaders.filter((l) =>
          ['fabric', 'neoforge', 'forge', 'quilt'].includes(l.toLowerCase())
        ),
      };
    })
  );

  return suggestions;
}
