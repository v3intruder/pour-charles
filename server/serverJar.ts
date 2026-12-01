import type { MinecraftLoader, ServerJarInfo } from '../src/types/craftpilot.ts';
import { validateExternalDownloadUrl } from './security.ts';

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'CraftPilot-ServerArchitect/1.0',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`API ${new URL(url).hostname} (${res.status})`);
  }
  return (await res.json()) as T;
}

async function resolvePaperJar(mcVersion: string): Promise<ServerJarInfo> {
  let chosenVersion = mcVersion;
  let builds = await fetchJson<
    Array<{
      id: number;
      channel?: string;
      downloads?: Record<string, { name?: string; url?: string }>;
    }>
  >(
    `https://fill.papermc.io/v3/projects/paper/versions/${encodeURIComponent(
      chosenVersion
    )}/builds`
  ).catch(() => []);

  if (builds.length === 0) {
    const projectInfo = await fetchJson<{
      versions?: Record<string, string[]>;
    }>('https://fill.papermc.io/v3/projects/paper');
    const allGroups = Object.values(projectInfo.versions ?? {}).flat();
    if (allGroups.length > 0) {
      chosenVersion = allGroups[0];
      builds = await fetchJson<
        Array<{
          id: number;
          channel?: string;
          downloads?: Record<string, { name?: string; url?: string }>;
        }>
      >(
        `https://fill.papermc.io/v3/projects/paper/versions/${encodeURIComponent(
          chosenVersion
        )}/builds`
      );
    }
  }

  const stable =
    builds.find((b) => b.channel === 'STABLE') ?? builds[0];
  const downloadUrl = stable?.downloads?.['server:default']?.url;
  if (!stable || !downloadUrl) {
    throw new Error(`Aucun build PaperMC trouvé pour ${chosenVersion}`);
  }

  validateExternalDownloadUrl(downloadUrl);

  return {
    loader: 'paper',
    mcVersion: chosenVersion,
    filename: 'server.jar',
    downloadUrl,
    sourceName: 'PaperMC Fill v3',
    buildOrVersion: `build #${stable.id}`,
    requiresInstallerStep: false,
    notes: `JAR officiel PaperMC ${chosenVersion} (build #${stable.id}) prêt à démarrer directement.`,
  };
}

async function resolvePurpurJar(mcVersion: string): Promise<ServerJarInfo> {
  const proj = await fetchJson<{ versions?: string[] }>(
    'https://api.purpurmc.org/v2/purpur'
  );
  const versions = proj.versions ?? [];
  const chosenVersion = versions.includes(mcVersion)
    ? mcVersion
    : versions[versions.length - 1] || mcVersion;

  const buildInfo = await fetchJson<{ build?: string }>(
    `https://api.purpurmc.org/v2/purpur/${encodeURIComponent(chosenVersion)}/latest`
  );
  const buildId = buildInfo.build ?? 'latest';
  const downloadUrl = `https://api.purpurmc.org/v2/purpur/${encodeURIComponent(
    chosenVersion
  )}/latest/download`;

  validateExternalDownloadUrl(downloadUrl);

  return {
    loader: 'purpur',
    mcVersion: chosenVersion,
    filename: 'server.jar',
    downloadUrl,
    sourceName: 'PurpurMC API v2',
    buildOrVersion: `build #${buildId}`,
    requiresInstallerStep: false,
    notes: `JAR officiel Purpur ${chosenVersion} (build #${buildId}) prêt à démarrer directement.`,
  };
}

async function resolveFabricJar(mcVersion: string): Promise<ServerJarInfo> {
  const loaders = await fetchJson<
    Array<{ loader?: { version?: string; stable?: boolean } }>
  >(
    `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(
      mcVersion
    )}`
  ).catch(() => []);

  let targetVersion = mcVersion;
  let loaderList = loaders;

  if (loaderList.length === 0) {
    const gameVersions = await fetchJson<
      Array<{ version: string; stable: boolean }>
    >('https://meta.fabricmc.net/v2/versions/game');
    targetVersion =
      gameVersions.find((v) => v.stable)?.version ?? mcVersion;
    loaderList = await fetchJson<
      Array<{ loader?: { version?: string; stable?: boolean } }>
    >(
      `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(
        targetVersion
      )}`
    );
  }

  const stableLoader =
    loaderList.find((l) => l.loader?.stable)?.loader?.version ??
    loaderList[0]?.loader?.version ??
    '0.16.10';

  const installers = await fetchJson<
    Array<{ version: string; stable: boolean }>
  >('https://meta.fabricmc.net/v2/versions/installer');
  const installerVersion =
    installers.find((i) => i.stable)?.version ??
    installers[0]?.version ??
    '1.0.1';

  const downloadUrl = `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(
    targetVersion
  )}/${encodeURIComponent(stableLoader)}/${encodeURIComponent(
    installerVersion
  )}/server/jar`;

  validateExternalDownloadUrl(downloadUrl);

  return {
    loader: 'fabric',
    mcVersion: targetVersion,
    filename: 'server.jar',
    downloadUrl,
    sourceName: 'FabricMC Meta API',
    buildOrVersion: `${stableLoader} (installer ${installerVersion})`,
    requiresInstallerStep: false,
    notes: `JAR serveur tout-en-un officiel Fabric ${stableLoader} pour Minecraft ${targetVersion} (nommé server.jar).`,
  };
}

const FALLBACK_FORGE_STARTER_URL =
  'https://github.com/HellBz/Forge-Server-Starter/releases/download/v3.7.0/minecraft_server-3.7.0.jar';

async function resolveForgeServerStarterJar(): Promise<{
  url: string;
  tag: string;
}> {
  try {
    const release = await fetchJson<{
      tag_name?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    }>('https://api.github.com/repos/HellBz/Forge-Server-Starter/releases/latest');
    const jarAsset = (release.assets ?? []).find(
      (a) =>
        a.name &&
        a.name.endsWith('.jar') &&
        a.browser_download_url
    );
    if (jarAsset?.browser_download_url) {
      validateExternalDownloadUrl(jarAsset.browser_download_url);
      return {
        url: jarAsset.browser_download_url,
        tag: release.tag_name ?? 'latest',
      };
    }
  } catch {
    // Use verified fallback release
  }
  validateExternalDownloadUrl(FALLBACK_FORGE_STARTER_URL);
  return { url: FALLBACK_FORGE_STARTER_URL, tag: 'v3.7.0' };
}

async function resolveNeoForgeJar(mcVersion: string): Promise<ServerJarInfo> {
  const mavenData = await fetchJson<{ versions?: string[] }>(
    'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge'
  );
  const versions = mavenData.versions ?? [];
  // NeoForge uses <minor>.<patch>.<build> matching MC 1.<minor>.<patch> (e.g. 1.21.1 -> 21.1.x)
  const parts = mcVersion.split('.');
  const prefix =
    parts.length >= 2
      ? `${parts[1]}.${parts[2] ?? '0'}.`
      : '21.1.';
  const matching = versions.filter((v) => v.startsWith(prefix));
  const chosen =
    matching[matching.length - 1] ??
    versions[versions.length - 1] ??
    '21.1.119';

  const installerFilename = `neoforge-${chosen}-installer.jar`;
  const installerUrl = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${encodeURIComponent(
    chosen
  )}/${encodeURIComponent(installerFilename)}`;

  validateExternalDownloadUrl(installerUrl);
  const starter = await resolveForgeServerStarterJar();

  return {
    loader: 'neoforge',
    mcVersion,
    filename: 'server.jar',
    downloadUrl: starter.url,
    installerUrl,
    installerFilename,
    sourceName: `NeoForged ${chosen} + ServerStarter ${starter.tag}`,
    buildOrVersion: chosen,
    requiresInstallerStep: true,
    notes: `Launcher headless Forge-Server-Starter (${starter.tag}) en /server.jar : exécute automatiquement --installServer sans interface graphique (aucun crash JOptionPane) et démarre NeoForge ${chosen}.`,
  };
}

async function resolveForgeJar(mcVersion: string): Promise<ServerJarInfo> {
  const promoData = await fetchJson<{
    promos?: Record<string, string>;
  }>(
    'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
  );
  const promos = promoData.promos ?? {};
  const forgeVer =
    promos[`${mcVersion}-recommended`] ??
    promos[`${mcVersion}-latest`] ??
    promos['1.20.1-recommended'] ??
    '47.3.0';

  const fullTag = `${mcVersion}-${forgeVer}`;
  const installerFilename = `forge-${fullTag}-installer.jar`;
  const installerUrl = `https://maven.minecraftforge.net/net/minecraftforge/forge/${encodeURIComponent(
    fullTag
  )}/${encodeURIComponent(installerFilename)}`;

  validateExternalDownloadUrl(installerUrl);
  const starter = await resolveForgeServerStarterJar();

  return {
    loader: 'forge',
    mcVersion,
    filename: 'server.jar',
    downloadUrl: starter.url,
    installerUrl,
    installerFilename,
    sourceName: `MinecraftForge ${fullTag} + ServerStarter ${starter.tag}`,
    buildOrVersion: forgeVer,
    requiresInstallerStep: true,
    notes: `Launcher headless Forge-Server-Starter (${starter.tag}) en /server.jar : exécute automatiquement --installServer sans fenêtre GUI (évite HeadlessException/JOptionPane) et démarre Forge ${fullTag}.`,
  };
}

async function resolveVanillaJar(mcVersion: string): Promise<ServerJarInfo> {
  const manifest = await fetchJson<{
    latest?: { release?: string };
    versions?: Array<{ id: string; url: string }>;
  }>('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');

  const versions = manifest.versions ?? [];
  const target =
    versions.find((v) => v.id === mcVersion) ??
    versions.find((v) => v.id === manifest.latest?.release) ??
    versions[0];

  if (!target) {
    throw new Error('Manifeste Mojang inaccessible.');
  }

  const versionDetail = await fetchJson<{
    downloads?: { server?: { url: string } };
  }>(target.url);

  const downloadUrl = versionDetail.downloads?.server?.url;
  if (!downloadUrl) {
    throw new Error(`URL server.jar introuvable pour ${target.id}`);
  }
  validateExternalDownloadUrl(downloadUrl);

  return {
    loader: 'vanilla',
    mcVersion: target.id,
    filename: 'server.jar',
    downloadUrl,
    sourceName: 'Mojang Piston Meta',
    buildOrVersion: target.id,
    requiresInstallerStep: false,
    notes: `JAR officiel Vanilla Mojang ${target.id}.`,
  };
}

export async function resolveOfficialServerJar(
  loader: MinecraftLoader,
  mcVersion: string
): Promise<ServerJarInfo> {
  try {
    switch (loader) {
      case 'paper':
        return await resolvePaperJar(mcVersion);
      case 'purpur':
        return await resolvePurpurJar(mcVersion);
      case 'fabric':
        return await resolveFabricJar(mcVersion);
      case 'neoforge':
        return await resolveNeoForgeJar(mcVersion);
      case 'forge':
        return await resolveForgeJar(mcVersion);
      default:
        return await resolveVanillaJar(mcVersion);
    }
  } catch {
    return await resolveVanillaJar(mcVersion);
  }
}
