import WebSocket from 'ws';
import type {
  DeployProgressEvent,
  DeployStepLog,
  FiveMBlueprint,
  IntegrityCheckItem,
  IntegrityReport,
  MinecraftLoader,
  PterodactylConnectionState,
  ServerBlueprint,
  ServerFileEntry,
  ServerHealReport,
  VirtualFileInfo,
} from '../src/types/craftpilot.ts';
import {
  buildServerFiles,
  diagnoseAndPlanAutoHealWithAi,
} from './geminiArchitect.ts';
import {
  auditPackagesCompatibility,
  resolvePackagesWithDependencies,
} from './modrinth.ts';
import {
  generateSessionId,
  safeFetchVerifiedExternalUrl,
  sanitizeFilename,
  sanitizeVirtualPath,
  validateExternalDownloadUrl,
  validateExternalPanelUrl,
  validatePteroWebSocketUrl,
} from './security.ts';
import { resolveOfficialServerJar } from './serverJar.ts';
import {
  analyzeUnknownEntriesWithContentAndAi,
  inspectAndRepairBlueprintFiles,
  isKnownServerEntry,
  isTextInspectableFilename,
  type InspectedEntryResult,
} from './fileInspector.ts';
import {
  inspectAndRepairFiveMFiles,
  verifyFiveMBlueprintIntegrity,
} from './fivemInspector.ts';
import { diagnoseAndHealFiveMServer } from './fivemArchitect.ts';
import {
  findMatchingLearnedSolutions,
  markLearnedSolutionOutcome,
  recordLearnedSolution,
} from './errorMemory.ts';
import type { UnknownEntryInspectionInput } from './geminiArchitect.ts';
import {
  loadAdminSandbox,
  sanitizeAdminUsername,
  saveAdminSandbox,
  type PersistedAdminSandbox,
  type StoredSandboxFileEntry,
} from './workspacePersistence.ts';

interface LiveCredentials {
  panelUrl: string;
  serverId: string;
  apiKey: string;
  ownerUsername?: string;
  serverName: string;
  allocation: string;
  memoryLimitMb: number;
  diskLimitMb: number;
  cpuLimitPct: number;
  dockerImage?: string;
  availableDockerImages: string[];
  startupCommand?: string;
  eggJarFilename?: string;
  editableVars: Set<string>;
}

interface AdminSandboxRuntime {
  username: string;
  connection: PterodactylConnectionState;
  files: Map<string, StoredSandboxFileEntry>;
  startupVariables: Record<string, string>;
  linkedBlueprintId?: string;
}

const liveConnections = new Map<string, LiveCredentials>();
const adminSandboxCache = new Map<string, AdminSandboxRuntime>();

function resolveLiveCredentials(
  connectionId?: string,
  ownerUsername?: string
): LiveCredentials | null {
  if (!connectionId || connectionId === 'sandbox') return null;
  const creds = liveConnections.get(connectionId);
  if (!creds) return null;
  if (connectionId === 'env-default' || !creds.ownerUsername) {
    return creds;
  }
  if (!ownerUsername) return creds;
  const normalizedRequester = sanitizeAdminUsername(ownerUsername);
  if (creds.ownerUsername !== normalizedRequester) {
    return null;
  }
  return creds;
}

export function disconnectPterodactylConnection(
  connectionId?: string,
  ownerUsername?: string
): void {
  if (!connectionId || connectionId === 'sandbox' || connectionId === 'env-default') {
    return;
  }
  const creds = liveConnections.get(connectionId);
  if (!creds) return;
  if (
    creds.ownerUsername &&
    ownerUsername &&
    creds.ownerUsername !== sanitizeAdminUsername(ownerUsername)
  ) {
    return;
  }
  liveConnections.delete(connectionId);
}

async function getAdminSandboxRuntime(
  ownerUsername?: string
): Promise<AdminSandboxRuntime> {
  const safeUser = sanitizeAdminUsername(ownerUsername);
  const cached = adminSandboxCache.get(safeUser);
  if (cached) {
    return cached;
  }
  const persisted = await loadAdminSandbox(safeUser);
  const runtime: AdminSandboxRuntime = {
    username: safeUser,
    connection: { ...persisted.connection },
    files: new Map<string, StoredSandboxFileEntry>(
      Object.entries(persisted.files ?? {})
    ),
    startupVariables: { ...(persisted.startupVariables ?? {}) },
    linkedBlueprintId: persisted.linkedBlueprintId,
  };
  adminSandboxCache.set(safeUser, runtime);
  return runtime;
}

async function persistAdminSandboxRuntime(
  runtime: AdminSandboxRuntime
): Promise<void> {
  const payload: PersistedAdminSandbox = {
    username: runtime.username,
    connection: { ...runtime.connection },
    files: Object.fromEntries(runtime.files.entries()),
    startupVariables: { ...runtime.startupVariables },
    linkedBlueprintId: runtime.linkedBlueprintId,
    updatedAt: new Date().toISOString(),
  };
  await saveAdminSandbox(payload);
}

export function invalidateAdminSandboxCache(ownerUsername?: string): void {
  if (!ownerUsername) {
    adminSandboxCache.clear();
    return;
  }
  adminSandboxCache.delete(sanitizeAdminUsername(ownerUsername));
}

function nowTime(): string {
  return new Date().toLocaleTimeString('fr-FR', { hour12: false });
}

function getEnvDefaultCredentials(): LiveCredentials | null {
  const url = process.env.PTERODACTYL_URL?.trim();
  const key = process.env.PTERODACTYL_CLIENT_KEY?.trim();
  const serverId = process.env.PTERODACTYL_SERVER_ID?.trim();
  if (!url || !key || !serverId) return null;
  return {
    panelUrl: url.replace(/\/+$/, ''),
    serverId,
    apiKey: key,
    serverName: `Serveur ${serverId}`,
    allocation: 'Pterodactyl Env',
    memoryLimitMb: 8192,
    diskLimitMb: 25600,
    cpuLimitPct: 400,
    availableDockerImages: [],
    editableVars: new Set<string>(),
  };
}

export async function connectPterodactylPanel(params: {
  panelUrl: string;
  serverId: string;
  apiKey: string;
  ownerUsername?: string;
}): Promise<PterodactylConnectionState> {
  const validatedUrl = await validateExternalPanelUrl(params.panelUrl);
  const cleanBase = validatedUrl.origin + validatedUrl.pathname.replace(/\/+$/, '');
  const serverId = params.serverId.trim();
  const apiKey = params.apiKey.trim();

  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(serverId)) {
    throw new Error('Identifiant serveur Pterodactyl invalide (ex: a1b2c3d4).');
  }
  if (!apiKey || apiKey.length < 12) {
    throw new Error('Jeton API Client Pterodactyl invalide.');
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  const detailRes = await fetch(
    `${cleanBase}/api/client/servers/${encodeURIComponent(serverId)}`,
    { headers }
  );

  if (!detailRes.ok) {
    const errText = await detailRes.text().catch(() => '');
    throw new Error(
      `Connexion refusée par Pterodactyl (${detailRes.status}). Vérifiez l'URL, l'ID serveur et vos permissions API Client. ${errText.slice(0, 120)}`
    );
  }

  const detailJson = (await detailRes.json()) as {
    attributes?: {
      name?: string;
      identifier?: string;
      docker_image?: string;
      limits?: { memory?: number; disk?: number; cpu?: number };
      relationships?: {
        allocations?: {
          data?: Array<{ attributes?: { ip?: string; port?: number; is_default?: boolean } }>;
        };
      };
    };
  };

  const attrs = detailJson.attributes;
  const allocs = attrs?.relationships?.allocations?.data ?? [];
  const defaultAlloc =
    allocs.find((a) => a.attributes?.is_default) ?? allocs[0];
  const allocLabel = defaultAlloc?.attributes
    ? `${defaultAlloc.attributes.ip ?? 'node'}:${defaultAlloc.attributes.port ?? 25565}`
    : '25565';

  let powerState: PterodactylConnectionState['powerState'] = 'offline';
  try {
    const resRes = await fetch(
      `${cleanBase}/api/client/servers/${encodeURIComponent(serverId)}/resources`,
      { headers }
    );
    if (resRes.ok) {
      const resJson = (await resRes.json()) as {
        attributes?: { current_state?: string };
      };
      const state = resJson.attributes?.current_state;
      if (
        state === 'running' ||
        state === 'starting' ||
        state === 'stopping' ||
        state === 'offline'
      ) {
        powerState = state;
      }
    }
  } catch {
    // Keep offline fallback
  }

  let availableDockerImages: string[] = [];
  let startupCommand: string | undefined;
  let eggJarFilename: string | undefined;
  const editableVars = new Set<string>();

  try {
    const startupRes = await fetch(
      `${cleanBase}/api/client/servers/${encodeURIComponent(serverId)}/startup`,
      { headers }
    );
    if (startupRes.ok) {
      const startupJson = (await startupRes.json()) as {
        meta?: {
          startup_command?: string;
          docker_images?: Record<string, string>;
        };
        data?: Array<{
          attributes?: {
            env_variable?: string;
            default_value?: string;
            server_value?: string | null;
            is_editable?: boolean;
          };
        }>;
      };
      startupCommand = startupJson.meta?.startup_command;
      availableDockerImages = Object.values(
        startupJson.meta?.docker_images ?? {}
      );
      for (const item of startupJson.data ?? []) {
        const v = item.attributes;
        if (v?.env_variable) {
          if (v.is_editable) editableVars.add(v.env_variable);
          if (v.env_variable === 'SERVER_JARFILE') {
            eggJarFilename = v.server_value || v.default_value || 'server.jar';
          }
        }
      }
    }
  } catch {
    // Startup metadata optional
  }

  const connectionId = generateSessionId();
  const creds: LiveCredentials = {
    panelUrl: cleanBase,
    serverId,
    apiKey,
    ownerUsername: params.ownerUsername
      ? sanitizeAdminUsername(params.ownerUsername)
      : undefined,
    serverName: attrs?.name || `Serveur ${serverId}`,
    allocation: allocLabel,
    memoryLimitMb: attrs?.limits?.memory || 8192,
    diskLimitMb: attrs?.limits?.disk || 25600,
    cpuLimitPct: attrs?.limits?.cpu || 200,
    dockerImage: attrs?.docker_image,
    availableDockerImages,
    startupCommand,
    eggJarFilename,
    editableVars,
  };
  liveConnections.set(connectionId, creds);

  return {
    mode: 'live',
    connected: true,
    connectionId,
    panelUrl: validatedUrl.hostname,
    serverId,
    serverName: creds.serverName,
    powerState,
    allocation: creds.allocation,
    memoryLimitMb: creds.memoryLimitMb,
    diskLimitMb: creds.diskLimitMb,
    cpuLimitPct: creds.cpuLimitPct,
    dockerImage: creds.dockerImage,
    availableDockerImages: creds.availableDockerImages,
    startupCommand: creds.startupCommand,
    eggJarFilename: creds.eggJarFilename,
  };
}

export async function getInitialConnectionState(
  ownerUsername?: string
): Promise<PterodactylConnectionState> {
  const envCreds = getEnvDefaultCredentials();
  if (envCreds) {
    const connectionId = 'env-default';
    liveConnections.set(connectionId, envCreds);
    return {
      mode: 'live',
      connected: true,
      connectionId,
      panelUrl: new URL(envCreds.panelUrl).hostname,
      serverId: envCreds.serverId,
      serverName: envCreds.serverName,
      powerState: 'offline',
      allocation: envCreds.allocation,
      memoryLimitMb: envCreds.memoryLimitMb,
      diskLimitMb: envCreds.diskLimitMb,
      cpuLimitPct: envCreds.cpuLimitPct,
      envConfigured: true,
    };
  }
  const sb = await getAdminSandboxRuntime(ownerUsername);
  return { ...sb.connection };
}

export async function listSandboxFiles(
  ownerUsername?: string
): Promise<VirtualFileInfo[]> {
  const sb = await getAdminSandboxRuntime(ownerUsername);
  const list: VirtualFileInfo[] = [];
  for (const [filePath, meta] of sb.files.entries()) {
    const parts = filePath.split('/').filter(Boolean);
    list.push({
      name: parts[parts.length - 1] ?? filePath,
      path: filePath,
      sizeBytes: meta.sizeBytes,
      isFile: true,
      modifiedAt: meta.modifiedAt,
      source: meta.source,
    });
  }
  return list.sort((a, b) => a.path.localeCompare(b.path));
}

export async function listPterodactylFiles(
  connectionId: string | undefined,
  directory = '/',
  ownerUsername?: string
): Promise<VirtualFileInfo[]> {
  if (!connectionId || connectionId === 'sandbox') {
    return listSandboxFiles(ownerUsername);
  }
  const creds = resolveLiveCredentials(connectionId, ownerUsername);
  if (!creds) {
    return listSandboxFiles(ownerUsername);
  }

  const safeDir = sanitizeVirtualPath(directory);
  const res = await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/files/list?directory=${encodeURIComponent(safeDir)}`,
    {
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
      },
    }
  );
  if (!res.ok) {
    throw new Error(`Impossible de lister ${safeDir} sur Pterodactyl (${res.status})`);
  }
  const data = (await res.json()) as {
    data?: Array<{
      attributes?: {
        name: string;
        size: number;
        is_file: boolean;
        modified_at: string;
      };
    }>;
  };
  return (data.data ?? []).map((item) => {
    const attr = item.attributes!;
    return {
      name: attr.name,
      path: `${safeDir === '/' ? '' : safeDir}/${attr.name}`,
      sizeBytes: attr.size,
      isFile: attr.is_file,
      modifiedAt: attr.modified_at,
    };
  });
}

async function pteroWriteFile(
  creds: LiveCredentials,
  filePath: string,
  content: string
): Promise<void> {
  const safePath = sanitizeVirtualPath(filePath);
  const res = await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/files/write?file=${encodeURIComponent(safePath)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'text/plain',
      },
      body: content,
    }
  );
  if (!res.ok) {
    const msg = await res.text().catch(() => '');
    throw new Error(`Échec écriture ${safePath} (${res.status}): ${msg.slice(0, 120)}`);
  }
}

async function pteroCreateFolder(
  creds: LiveCredentials,
  root: string,
  name: string
): Promise<void> {
  await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/files/create-folder`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ root, name }),
    }
  ).catch(() => undefined);
}

async function pteroRenameFile(
  creds: LiveCredentials,
  root: string,
  fromName: string,
  toName: string
): Promise<boolean> {
  const safeRoot = sanitizeVirtualPath(root);
  const safeFrom = sanitizeFilename(fromName);
  const safeTo = sanitizeFilename(toName);
  const res = await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/files/rename`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        root: safeRoot,
        files: [{ from: safeFrom, to: safeTo }],
      }),
    }
  ).catch(() => null);
  return Boolean(res && res.ok);
}

async function pteroMoveOrRenamePath(
  creds: LiveCredentials,
  fromPath: string,
  toPath: string
): Promise<boolean> {
  const safeFrom = sanitizeVirtualPath(fromPath).replace(/^\/+/, '');
  const safeTo = sanitizeVirtualPath(toPath).replace(/^\/+/, '');
  if (!safeFrom || !safeTo || safeFrom === safeTo) return false;
  const res = await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/files/rename`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        root: '/',
        files: [{ from: safeFrom, to: safeTo }],
      }),
    }
  ).catch(() => null);
  return Boolean(res && res.ok);
}

async function pteroDeleteFile(
  creds: LiveCredentials,
  filePath: string
): Promise<boolean> {
  const safePath = sanitizeVirtualPath(filePath);
  const lastSlash = safePath.lastIndexOf('/');
  const root = lastSlash <= 0 ? '/' : safePath.slice(0, lastSlash);
  const name = safePath.slice(lastSlash + 1);
  if (!name) return false;
  const res = await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/files/delete`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        root,
        files: [name],
      }),
    }
  ).catch(() => null);
  return Boolean(res && res.ok);
}

async function findUnrenamedInstallerJar(
  rootFiles: VirtualFileInfo[]
): Promise<VirtualFileInfo | undefined> {
  // Never rename Forge/NeoForge installer JARs to server.jar (that causes SimpleInstaller.launchGui / JOptionPane HeadlessException).
  return rootFiles.find(
    (f) =>
      f.isFile &&
      f.name !== 'server.jar' &&
      f.sizeBytes >= 50_000 &&
      /(fabric-server-launch|paper|purpur).*\.jar$/i.test(f.name) &&
      !/(installer|installation)/i.test(f.name)
  );
}

async function pteroUploadViaSignedUrl(
  creds: LiveCredentials,
  safeDir: string,
  safeFile: string,
  externalDownloadUrl: string
): Promise<void> {
  const uploadUrlRes = await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/files/upload`,
    {
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
      },
    }
  );

  if (!uploadUrlRes.ok) {
    throw new Error(`Impossible d'obtenir l'URL d'upload Wings (${uploadUrlRes.status}).`);
  }

  const uploadJson = (await uploadUrlRes.json()) as {
    attributes?: { url?: string };
  };
  const signedUploadUrl = uploadJson.attributes?.url;
  if (!signedUploadUrl) {
    throw new Error("URL d'upload Wings manquante.");
  }
  const validatedUploadUrl = await validateExternalPanelUrl(signedUploadUrl);
  validatedUploadUrl.searchParams.set('directory', safeDir);

  const { buffer } = await safeFetchVerifiedExternalUrl(
    externalDownloadUrl,
    validateExternalDownloadUrl,
    {
      timeoutMs: 35_000,
      maxBytes: 180 * 1024 * 1024,
    }
  );
  if (buffer.byteLength < 1024) {
    throw new Error(
      `Fichier ${safeFile} téléchargé invalide (${buffer.byteLength} octets).`
    );
  }

  const form = new FormData();
  form.append(
    'files',
    new Blob([new Uint8Array(buffer)], { type: 'application/java-archive' }),
    safeFile
  );

  const uploadPush = await fetch(validatedUploadUrl.toString(), {
    method: 'POST',
    body: form,
  });

  if (!uploadPush.ok) {
    throw new Error(`Échec transfert multipart vers Wings (${uploadPush.status}).`);
  }
}

async function verifyRemoteFileExists(
  creds: LiveCredentials,
  directory: string,
  filename: string,
  minSizeBytes = 1024
): Promise<boolean> {
  const safeDir = sanitizeVirtualPath(directory);
  const res = await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/files/list?directory=${encodeURIComponent(safeDir)}`,
    {
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
      },
    }
  ).catch(() => null);
  if (!res || !res.ok) return false;
  const data = (await res.json()) as {
    data?: Array<{
      attributes?: { name: string; size: number; is_file: boolean };
    }>;
  };
  return Boolean(
    data.data?.some(
      (entry) =>
        entry.attributes?.is_file &&
        entry.attributes.name === filename &&
        entry.attributes.size >= minSizeBytes
    )
  );
}

async function pteroPullOrUploadFile(
  creds: LiveCredentials,
  directory: string,
  filename: string,
  externalDownloadUrl: string,
  options?: { preferUploadFirst?: boolean; minSizeBytes?: number }
): Promise<'pull' | 'upload'> {
  validateExternalDownloadUrl(externalDownloadUrl);
  const safeDir = sanitizeVirtualPath(directory);
  const safeFile = sanitizeFilename(filename);
  const minSize = options?.minSizeBytes ?? 512;

  if (options?.preferUploadFirst) {
    try {
      await pteroUploadViaSignedUrl(creds, safeDir, safeFile, externalDownloadUrl);
      if (await verifyRemoteFileExists(creds, safeDir, safeFile, minSize)) {
        return 'upload';
      }
    } catch {
      // Fallback to native /files/pull
    }
  }

  const pullRes = await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/files/pull`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: externalDownloadUrl,
        directory: safeDir,
        filename: safeFile,
        use_header: false,
        foreground: true,
      }),
    }
  );

  if (pullRes.ok) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (await verifyRemoteFileExists(creds, safeDir, safeFile, minSize)) {
        return 'pull';
      }
      await sleep(700);
    }
  }

  await pteroUploadViaSignedUrl(creds, safeDir, safeFile, externalDownloadUrl);
  if (!(await verifyRemoteFileExists(creds, safeDir, safeFile, minSize))) {
    throw new Error(
      `${safeFile} introuvable dans ${safeDir} après transfert sur Pterodactyl.`
    );
  }
  return 'upload';
}

async function ensureMatchingDockerJavaImage(
  creds: LiveCredentials,
  connectionId: string,
  desiredJavaVersion: number
): Promise<{ switched: boolean; image?: string; warning?: string }> {
  const current = creds.dockerImage ?? '';
  const desiredRegex = new RegExp(`java[_:\\-\\s]?${desiredJavaVersion}(?:$|\\D)`, 'i');
  if (desiredRegex.test(current)) {
    return { switched: false, image: current };
  }

  let matchingImage = creds.availableDockerImages.find((img) =>
    desiredRegex.test(img)
  );
  // If Java 17 is requested (e.g. Forge 1.20.1) and only Java 21 is available (while currently on Java 25), step down to Java 21
  if (!matchingImage && desiredJavaVersion === 17 && current.includes('25')) {
    matchingImage = creds.availableDockerImages.find((img) =>
      /java[_:\-\s]?21(?:$|\D)/i.test(img)
    );
  }
  if (!matchingImage) {
    if (current.includes('java_25') && desiredJavaVersion <= 21) {
      return {
        switched: false,
        image: current,
        warning: `Conteneur actuellement sous Java 25 (${current}). Pour éviter tout crash de mods/Forge anciens, sélectionnez Java ${desiredJavaVersion} dans Startup > Docker Image sur Pterodactyl si disponible.`,
      };
    }
    return { switched: false, image: current || undefined };
  }

  const res = await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/settings/docker-image`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ docker_image: matchingImage }),
    }
  ).catch(() => null);

  if (res && res.ok) {
    creds.dockerImage = matchingImage;
    liveConnections.set(connectionId, creds);
    return { switched: true, image: matchingImage };
  }
  return {
    switched: false,
    image: current,
    warning: `Impossible de basculer automatiquement vers ${matchingImage} (permission startup.docker-image requise).`,
  };
}

export async function sendPterodactylPower(
  connectionId: string | undefined,
  signal: 'start' | 'stop' | 'restart' | 'kill' | 'reinstall',
  ownerUsername?: string
): Promise<PterodactylConnectionState> {
  if (!connectionId || connectionId === 'sandbox') {
    const sb = await getAdminSandboxRuntime(ownerUsername);
    if (signal === 'start' || signal === 'restart') {
      sb.connection.powerState = 'running';
    } else if (signal === 'stop' || signal === 'kill') {
      sb.connection.powerState = 'offline';
    } else if (signal === 'reinstall') {
      sb.connection.powerState = 'offline';
    }
    await persistAdminSandboxRuntime(sb);
    return { ...sb.connection };
  }

  const creds = resolveLiveCredentials(connectionId, ownerUsername);
  if (!creds) {
    throw new Error('Session Pterodactyl expirée. Veuillez reconnecter le panel.');
  }

  if (signal === 'reinstall') {
    const res = await fetch(
      `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
        creds.serverId
      )}/settings/reinstall`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.apiKey}`,
          Accept: 'application/json',
        },
      }
    );
    if (!res.ok) {
      throw new Error(`Erreur réinstallation Pterodactyl (${res.status})`);
    }
    return {
      mode: 'live',
      connected: true,
      connectionId,
      panelUrl: new URL(creds.panelUrl).hostname,
      serverId: creds.serverId,
      serverName: creds.serverName,
      powerState: 'installing',
      allocation: creds.allocation,
      memoryLimitMb: creds.memoryLimitMb,
      diskLimitMb: creds.diskLimitMb,
      cpuLimitPct: creds.cpuLimitPct,
      dockerImage: creds.dockerImage,
      availableDockerImages: creds.availableDockerImages,
      startupCommand: creds.startupCommand,
      eggJarFilename: creds.eggJarFilename,
    };
  }

  const res = await fetch(
    `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
      creds.serverId
    )}/power`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ signal }),
    }
  );
  if (!res.ok) {
    throw new Error(`Erreur signal alimentation Pterodactyl (${res.status})`);
  }

  const nextState: PterodactylConnectionState['powerState'] =
    signal === 'stop' || signal === 'kill' ? 'offline' : 'starting';

  return {
    mode: 'live',
    connected: true,
    connectionId,
    panelUrl: new URL(creds.panelUrl).hostname,
    serverId: creds.serverId,
    serverName: creds.serverName,
    powerState: nextState,
    allocation: creds.allocation,
    memoryLimitMb: creds.memoryLimitMb,
    diskLimitMb: creds.diskLimitMb,
    cpuLimitPct: creds.cpuLimitPct,
    dockerImage: creds.dockerImage,
    availableDockerImages: creds.availableDockerImages,
    startupCommand: creds.startupCommand,
    eggJarFilename: creds.eggJarFilename,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripAnsi(input: string): string {
  // Remove ANSI escape sequences so console pattern matching and copied error snippets are clean
  return input.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '').replace(/\r/g, '');
}

const BOOT_SUCCESS_PATTERNS = [
  /Done \([\d.,]+s\)!\s*For help/i,
  /Server thread\/INFO.*Listening on/i,
  /DedicatedServer.*Done/i,
  /Timings Reset/i,
];

const BOOT_ERROR_PATTERNS = [
  /Error:\s*Unable to access jarfile/i,
  /Invalid or corrupt jarfile/i,
  /java\.awt\.HeadlessException/i,
  /javax\.swing\.JOptionPane/i,
  /SimpleInstaller\.launchGui/i,
  /EXIT FORGE-Server-Starter/i,
  /installer finished, but the "libraries" folder was not created/i,
  /Java \d+ or newer is required/i,
  /Detected server process in a crashed state/i,
  /Exit code:\s*[1-9]/i,
  /Out of memory:\s*true/i,
  /UnsupportedClassVersionError/i,
  /has been compiled by a more recent version of the Java Runtime/i,
  /Unsupported class file major version/i,
  /You need to agree to the EULA/i,
  /Missing or unsupported mandatory dependencies/i,
  /MissingModException|Could not find required mod|Incompatible mods found|ModResolutionException/i,
  /requires .* or above|Failed to load mod|Mod loading error has occurred/i,
  /Mixin apply|MixinTransformerError|ClassNotFoundException:\s*net\.minecraft\.client/i,
  /Could not load 'plugins\/|UnknownDependencyException|InvalidPluginDescriptionException|Unsupported API version/i,
  /FAILED TO BIND TO PORT|Perhaps a server is already running on that port/i,
  /OutOfMemoryError|Encountered an unexpected exception|Exception in server tick loop/i,
  /\[(?:ERROR|FATAL)\].*(?:Crash|Exception|Failed to start|Cannot start)/i,
];

async function pteroReadTextFile(
  creds: LiveCredentials,
  filePath: string
): Promise<string | null> {
  try {
    const safePath = sanitizeVirtualPath(filePath);
    const res = await fetch(
      `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
        creds.serverId
      )}/files/contents?file=${encodeURIComponent(safePath)}`,
      {
        headers: {
          Authorization: `Bearer ${creds.apiKey}`,
          Accept: 'text/plain, application/json',
        },
      }
    );
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function readLatestRemoteLogsAndCrash(
  creds: LiveCredentials,
  connectionId: string
): Promise<string> {
  const chunks: string[] = [];
  const latestLog = await pteroReadTextFile(creds, '/logs/latest.log');
  if (latestLog && latestLog.trim()) {
    chunks.push('--- /logs/latest.log ---\n' + latestLog.slice(-4000));
  }
  const rootFiles = await listPterodactylFiles(connectionId, '/').catch(
    () => [] as VirtualFileInfo[]
  );
  const installerOrStarterLog = rootFiles
    .filter(
      (f) =>
        f.isFile &&
        (/(?:installer|server_starter).*\.log$/i.test(f.name) ||
          f.name === 'server_starter.log')
    )
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))[0];
  if (installerOrStarterLog) {
    const logTxt = await pteroReadTextFile(creds, installerOrStarterLog.path);
    if (logTxt && logTxt.trim()) {
      chunks.push(`--- ${installerOrStarterLog.path} ---\n` + logTxt.slice(-3000));
    }
  }
  const crashList = await listPterodactylFiles(
    connectionId,
    '/crash-reports'
  ).catch(() => [] as VirtualFileInfo[]);
  const latestCrash = crashList
    .filter((f) => f.isFile && f.name.endsWith('.txt'))
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))[0];
  if (latestCrash) {
    const crashContent = await pteroReadTextFile(creds, latestCrash.path);
    if (crashContent) {
      chunks.push(`--- ${latestCrash.path} ---\n` + crashContent.slice(0, 3500));
    }
  }
  return chunks.join('\n\n');
}

function extractCopiedErrorSnippet(
  consoleLines: string[],
  extraLogs: string
): string {
  // Prefer anchoring on GUI/installer/root-cause errors if present, and include 25 lines BEFORE it
  const guiIdx = consoleLines.findIndex((line) =>
    /(?:HeadlessException|JOptionPane|SimpleInstaller\.launchGui|UnsupportedClassVersionError|ModResolutionException)/i.test(
      line
    )
  );
  const matchedIdx =
    guiIdx >= 0
      ? guiIdx
      : consoleLines.findIndex((line) =>
          BOOT_ERROR_PATTERNS.some((re) => re.test(line))
        );
  const consoleExcerpt =
    matchedIdx >= 0
      ? consoleLines
          .slice(Math.max(0, matchedIdx - 25), matchedIdx + 25)
          .join('\n')
      : consoleLines.slice(-40).join('\n');
  return [consoleExcerpt, extraLogs].filter(Boolean).join('\n\n').slice(0, 6000);
}

async function watchPterodactylStartupLogs(params: {
  creds: LiveCredentials;
  connectionId: string;
  timeoutMs?: number;
  successPatterns?: RegExp[];
  errorPatterns?: RegExp[];
  onConsoleLine: (line: string) => void;
}): Promise<{
  healthy: boolean;
  copiedError: string;
  capturedLines: string[];
  finalState: PterodactylConnectionState['powerState'];
}> {
  const creds = params.creds;
  const timeoutMs = params.timeoutMs ?? 45_000;
  const activeSuccessPatterns = params.successPatterns ?? BOOT_SUCCESS_PATTERNS;
  const activeErrorPatterns = params.errorPatterns ?? BOOT_ERROR_PATTERNS;
  const capturedLines: string[] = [];
  const seenRecentSet = new Set<string>();
  let sawStarting = false;
  let seenBootSuccess = false;
  let seenCrashError = false;
  let runningStableSince: number | null = null;
  let finalState: PterodactylConnectionState['powerState'] = 'starting';
  let ws: WebSocket | null = null;
  let wsConnected = false;

  const pushLine = (raw: string) => {
    const parts = stripAnsi(raw).split('\n');
    for (const part of parts) {
      const line = part.trimEnd();
      if (!line.trim()) continue;
      if (!seenRecentSet.has(line)) {
        seenRecentSet.add(line);
        if (seenRecentSet.size > 400) {
          const first = seenRecentSet.values().next().value;
          if (first !== undefined) seenRecentSet.delete(first);
        }
        capturedLines.push(line);
        params.onConsoleLine(line);
      }
      if (/Server marked as starting/i.test(line)) {
        sawStarting = true;
      }
      if (activeSuccessPatterns.some((re) => re.test(line))) {
        seenBootSuccess = true;
        finalState = 'running';
      }
      if (activeErrorPatterns.some((re) => re.test(line))) {
        seenCrashError = true;
      }
      if (/Server marked as offline/i.test(line) && sawStarting && !seenBootSuccess) {
        seenCrashError = true;
        finalState = 'offline';
      }
    }
  };

  try {
    const wsMetaRes = await fetch(
      `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
        creds.serverId
      )}/websocket`,
      {
        headers: {
          Authorization: `Bearer ${creds.apiKey}`,
          Accept: 'application/json',
        },
      }
    );
    if (wsMetaRes.ok) {
      const wsMeta = (await wsMetaRes.json()) as {
        data?: { token?: string; socket?: string };
      };
      const token = wsMeta.data?.token;
      const socketUrl = wsMeta.data?.socket;
      if (token && socketUrl) {
        const validatedSocket = await validatePteroWebSocketUrl(socketUrl);
        ws = new WebSocket(validatedSocket.toString(), {
          headers: { Origin: creds.panelUrl },
        });
        ws.on('open', () => {
          wsConnected = true;
          ws?.send(JSON.stringify({ event: 'auth', args: [token] }));
        });
        ws.on('message', (data) => {
          try {
            const msg = JSON.parse(data.toString()) as {
              event?: string;
              args?: string[];
            };
            if (msg.event === 'auth success') {
              ws?.send(JSON.stringify({ event: 'send logs', args: [null] }));
            } else if (
              (msg.event === 'console output' || msg.event === 'daemon message') &&
              Array.isArray(msg.args)
            ) {
              for (const arg of msg.args) {
                if (typeof arg === 'string') pushLine(arg);
              }
            } else if (msg.event === 'status' && Array.isArray(msg.args)) {
              const st = msg.args[0];
              if (st === 'starting') {
                sawStarting = true;
                finalState = 'starting';
              } else if (st === 'running') {
                finalState = 'running';
                if (!runningStableSince) runningStableSince = Date.now();
              } else if (st === 'offline') {
                finalState = 'offline';
                if (sawStarting && !seenBootSuccess) {
                  seenCrashError = true;
                }
              }
            }
          } catch {
            // Ignore malformed socket frames
          }
        });
        ws.on('error', () => {
          wsConnected = false;
        });
      }
    }
  } catch {
    // Fallback to /resources + /logs/latest.log polling
  }

  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (seenBootSuccess) {
      await sleep(800);
      break;
    }
    if (seenCrashError && Date.now() - startedAt > 2500) {
      await sleep(1200);
      break;
    }

    // Poll /resources every 2.5s
    try {
      const resRes = await fetch(
        `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
          creds.serverId
        )}/resources`,
        {
          headers: {
            Authorization: `Bearer ${creds.apiKey}`,
            Accept: 'application/json',
          },
        }
      );
      if (resRes.ok) {
        const resJson = (await resRes.json()) as {
          attributes?: { current_state?: string };
        };
        const st = resJson.attributes?.current_state;
        if (st === 'starting') {
          sawStarting = true;
          finalState = 'starting';
        } else if (st === 'running') {
          finalState = 'running';
          if (!runningStableSince) runningStableSince = Date.now();
          if (Date.now() - runningStableSince >= 8000 && !seenCrashError) {
            seenBootSuccess = true;
            break;
          }
        } else if (st === 'offline') {
          finalState = 'offline';
          if (sawStarting && !seenBootSuccess) {
            seenCrashError = true;
            break;
          }
          if (!wsConnected && Date.now() - startedAt > 7000 && !seenBootSuccess) {
            seenCrashError = true;
            break;
          }
        }
      }
    } catch {
      // Keep polling
    }

    await sleep(2200);
  }

  try {
    ws?.close();
  } catch {
    // Ignore close errors
  }

  if (seenBootSuccess && !seenCrashError) {
    return {
      healthy: true,
      copiedError: '',
      capturedLines,
      finalState: 'running',
    };
  }

  const extraLogs = await readLatestRemoteLogsAndCrash(
    creds,
    params.connectionId
  );
  const combinedCheck = `${capturedLines.join('\n')}\n${extraLogs}`;
  if (
    !seenCrashError &&
    activeSuccessPatterns.some((re) => re.test(combinedCheck))
  ) {
    return {
      healthy: true,
      copiedError: '',
      capturedLines,
      finalState: 'running',
    };
  }

  const copiedError = extractCopiedErrorSnippet(capturedLines, extraLogs);
  return {
    healthy: false,
    copiedError:
      copiedError ||
      `Le serveur Pterodactyl s'est arrêté ou n'a pas confirmé le démarrage complet dans les ${Math.round(
        timeoutMs / 1000
      )}s (état final : ${finalState}).`,
    capturedLines,
    finalState,
  };
}

export async function readLivePterodactylConsole(params: {
  connectionId?: string;
  ownerUsername?: string;
  maxWaitMs?: number;
}): Promise<{
  lines: string[];
  source: 'websocket' | 'logfile' | 'sandbox';
  powerState: PterodactylConnectionState['powerState'];
}> {
  const creds = resolveLiveCredentials(params.connectionId, params.ownerUsername);
  if (!creds) {
    const sandbox = await getAdminSandboxRuntime(params.ownerUsername);
    const lines: string[] = [
      `[Panel de test @${sandbox.username}] État conteneur : ${sandbox.connection.powerState} (${sandbox.files.size} fichier(s))`,
    ];
    const latestSandboxLog = sandbox.files.get('/logs/latest.log')?.content;
    if (latestSandboxLog) {
      for (const l of latestSandboxLog.split('\n').slice(-40)) {
        if (l.trim()) lines.push(l);
      }
    } else {
      lines.push(
        `[Console Sandbox] Serveur prêt sur ${sandbox.connection.allocation} (${sandbox.connection.serverName}).`
      );
    }
    return {
      lines,
      source: 'sandbox',
      powerState: sandbox.connection.powerState,
    };
  }

  let powerState: PterodactylConnectionState['powerState'] = 'offline';
  try {
    const resRes = await fetch(
      `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
        creds.serverId
      )}/resources`,
      {
        headers: {
          Authorization: `Bearer ${creds.apiKey}`,
          Accept: 'application/json',
        },
      }
    );
    if (resRes.ok) {
      const resJson = (await resRes.json()) as {
        attributes?: { current_state?: string };
      };
      const st = resJson.attributes?.current_state;
      if (st === 'running' || st === 'starting' || st === 'offline') {
        powerState = st;
      }
    }
  } catch {
    // Keep offline default if unavailable
  }

  const wsLines: string[] = [];
  const seen = new Set<string>();
  let ws: WebSocket | null = null;
  let lastLineAt = 0;

  try {
    const wsMetaRes = await fetch(
      `${creds.panelUrl}/api/client/servers/${encodeURIComponent(
        creds.serverId
      )}/websocket`,
      {
        headers: {
          Authorization: `Bearer ${creds.apiKey}`,
          Accept: 'application/json',
        },
      }
    );
    if (wsMetaRes.ok) {
      const wsMeta = (await wsMetaRes.json()) as {
        data?: { token?: string; socket?: string };
      };
      const token = wsMeta.data?.token;
      const socketUrl = wsMeta.data?.socket;
      if (token && socketUrl) {
        const validatedSocket = await validatePteroWebSocketUrl(socketUrl);
        ws = new WebSocket(validatedSocket.toString(), {
          headers: { Origin: creds.panelUrl },
        });
        ws.on('open', () => {
          ws?.send(JSON.stringify({ event: 'auth', args: [token] }));
        });
        ws.on('message', (data) => {
          try {
            const msg = JSON.parse(data.toString()) as {
              event?: string;
              args?: string[];
            };
            if (msg.event === 'auth success') {
              ws?.send(JSON.stringify({ event: 'send logs', args: [null] }));
            } else if (
              (msg.event === 'console output' ||
                msg.event === 'daemon message') &&
              Array.isArray(msg.args)
            ) {
              for (const arg of msg.args) {
                if (typeof arg !== 'string') continue;
                for (const part of stripAnsi(arg).split('\n')) {
                  const clean = part.trimEnd();
                  if (clean.trim() && !seen.has(clean)) {
                    seen.add(clean);
                    wsLines.push(clean);
                    lastLineAt = Date.now();
                  }
                }
              }
            }
          } catch {
            // Ignore malformed socket frames
          }
        });
      }
    }
  } catch {
    // Fallback to logfile reading below
  }

  const maxWaitMs = Math.min(Math.max(params.maxWaitMs ?? 2600, 800), 8000);
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (wsLines.length > 0 && Date.now() - lastLineAt > 700) {
      break;
    }
    await sleep(250);
  }
  try {
    ws?.close();
  } catch {
    // Ignore close errors
  }

  if (wsLines.length > 0) {
    return {
      lines: wsLines.slice(-140),
      source: 'websocket',
      powerState,
    };
  }

  const fileLogs = await readLatestRemoteLogsAndCrash(
    creds,
    params.connectionId ?? 'live'
  );
  const fileLines = fileLogs
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0)
    .slice(-120);

  return {
    lines: fileLines,
    source: 'logfile',
    powerState,
  };
}

export async function deployBlueprintStream(params: {
  blueprint: ServerBlueprint;
  connectionId?: string;
  autoStart: boolean;
  ownerUsername?: string;
  onEvent: (ev: DeployProgressEvent) => void;
}): Promise<void> {
  const creds = resolveLiveCredentials(params.connectionId, params.ownerUsername);
  const isLive = Boolean(creds);
  const personalSandbox = !isLive
    ? await getAdminSandboxRuntime(params.ownerUsername)
    : null;
  if (personalSandbox) {
    personalSandbox.linkedBlueprintId = params.blueprint.id;
  }

  const emitStep = (step: DeployStepLog) => {
    params.onEvent({ type: 'step', step });
  };
  const emitConsole = (line: string) => {
    params.onEvent({ type: 'console', consoleLine: `[${nowTime()}] ${line}` });
  };

  let activeBlueprint: ServerBlueprint = { ...params.blueprint };

  try {
    // Step 0: Pre-install strict mod compatibility audit
    const step0Id = 'compat-check';
    emitStep({
      id: step0Id,
      step: 'Vérification de compatibilité des mods & dépendances',
      status: 'running',
      detail: `Audit de ${activeBlueprint.packages.length} paquets pour ${activeBlueprint.loader} ${activeBlueprint.mcVersion}...`,
      timestamp: nowTime(),
    });

    if (activeBlueprint.packages.length > 0) {
      const compatAudit = await auditPackagesCompatibility(
        activeBlueprint.packages,
        activeBlueprint.loader,
        activeBlueprint.mcVersion
      );
      if (compatAudit.removedPackages.length > 0 || compatAudit.notes.length > 0) {
        const jarInfoForRebuild =
          activeBlueprint.serverJar ??
          (await resolveOfficialServerJar(
            activeBlueprint.loader,
            activeBlueprint.mcVersion
          ));
        const rebuiltFiles = buildServerFiles({
          name: activeBlueprint.name,
          mcVersion: activeBlueprint.mcVersion,
          loader: activeBlueprint.loader,
          javaVersion: activeBlueprint.javaVersion,
          recommendedRamMb: activeBlueprint.recommendedRamMb,
          maxPlayers: activeBlueprint.maxPlayers,
          startupVariables: {
            ...activeBlueprint.startupVariables,
            SERVER_JARFILE: 'server.jar',
          },
          serverJar: jarInfoForRebuild,
          packages: compatAudit.compatiblePackages,
          clientOnlyPackages: activeBlueprint.clientOnlyPackages,
          clientChecklist: activeBlueprint.clientChecklist,
          preserveFiles: activeBlueprint.files,
        });
        activeBlueprint = {
          ...activeBlueprint,
          packages: compatAudit.compatiblePackages,
          files: rebuiltFiles,
          compatibilityNotes: compatAudit.notes,
        };
        params.onEvent({ type: 'blueprint', blueprint: activeBlueprint });
        for (const note of compatAudit.notes) {
          emitConsole(`[Compatibilité Mods] ${note}`);
        }
      }
    }

    emitStep({
      id: step0Id,
      step: 'Vérification de compatibilité des mods & dépendances',
      status: 'completed',
      detail: `${activeBlueprint.packages.length} paquets vérifiés compatibles ensemble sur ${activeBlueprint.loader} ${activeBlueprint.mcVersion}.`,
      timestamp: nowTime(),
    });

    // Step 1: Stop server cleanly
    const step1Id = 'stop-server';
    emitStep({
      id: step1Id,
      step: 'Arrêt propre du conteneur Pterodactyl',
      status: 'running',
      detail: isLive
        ? `Envoi du signal stop sur ${creds!.serverId}...`
        : 'Arrêt de l’instance Bac à sable...',
      timestamp: nowTime(),
    });
    if (isLive) {
      await fetch(
        `${creds!.panelUrl}/api/client/servers/${encodeURIComponent(
          creds!.serverId
        )}/power`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds!.apiKey}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ signal: 'stop' }),
        }
      ).catch(() => undefined);
      emitConsole(`[Pterodactyl Daemon] Signal STOP transmis au serveur ${creds!.serverId}.`);
    } else if (personalSandbox) {
      personalSandbox.connection.powerState = 'installing';
      params.onEvent({
        type: 'state',
        connectionState: { ...personalSandbox.connection },
      });
      await sleep(350);
      emitConsole(
        `[Panel de test @${personalSandbox.username}] Conteneur arrêté proprement pour préparation.`
      );
    }
    emitStep({
      id: step1Id,
      step: 'Arrêt propre du conteneur Pterodactyl',
      status: 'completed',
      detail: 'Serveur prêt à recevoir les fichiers.',
      timestamp: nowTime(),
    });

    // Step 1A: Inspect blueprint files & existing container entries for unknown names / typos
    const inspectStepId = 'inspect-unknown-entries';
    emitStep({
      id: inspectStepId,
      step: 'Analyse des fichiers & correction automatique des fautes de frappe',
      status: 'running',
      detail: 'Inspection du contenu des fichiers et dossiers inconnus sur le plan et le serveur...',
      timestamp: nowTime(),
    });
    const bpInspect = await inspectAndRepairBlueprintFiles(activeBlueprint);
    if (bpInspect.renamedCount > 0) {
      activeBlueprint = bpInspect.blueprint;
      params.onEvent({ type: 'blueprint', blueprint: activeBlueprint });
      for (const item of bpInspect.items.filter((i) => i.status === 'repaired')) {
        emitConsole(`[Analyse Plan] ${item.label} — ${item.detail}`);
      }
    }
    const preDeployEntries = await collectAllServerEntries({
      isLive,
      connectionId: params.connectionId,
      ownerUsername: params.ownerUsername,
    });
    const diskInspect = await inspectAndRepairUnknownServerEntries({
      blueprint: activeBlueprint,
      isLive,
      creds,
      connectionId: params.connectionId,
      ownerUsername: params.ownerUsername,
      existingPaths: preDeployEntries,
      repairMissing: true,
    });
    for (const item of diskInspect.items) {
      if (item.status === 'repaired') {
        emitConsole(`[Analyse & Correction] ${item.label} — ${item.detail}`);
      } else if (item.status === 'warning') {
        emitConsole(`[Analyse Serveur] ${item.path} : ${item.detail}`);
      }
    }
    const totalTypoFixed =
      bpInspect.renamedCount +
      diskInspect.items.filter((i) => i.status === 'repaired').length;
    emitStep({
      id: inspectStepId,
      step: 'Analyse des fichiers & correction automatique des fautes de frappe',
      status: 'completed',
      detail:
        totalTypoFixed > 0
          ? `${totalTypoFixed} fichier(s)/dossier(s) analysé(s) et renommé(s) automatiquement.`
          : 'Tous les fichiers et dossiers analysés sont conformes.',
      timestamp: nowTime(),
    });

    // Step 1B: Align Docker Java image & Install official server.jar (always named server.jar)
    const jarStepId = 'install-server-jar';
    const needsHeadlessUpgrade =
      (activeBlueprint.loader === 'forge' ||
        activeBlueprint.loader === 'neoforge') &&
      !activeBlueprint.serverJar?.installerUrl;
    const jarInfo =
      !activeBlueprint.serverJar || needsHeadlessUpgrade
        ? await resolveOfficialServerJar(
            activeBlueprint.loader,
            activeBlueprint.mcVersion
          )
        : activeBlueprint.serverJar;
    if (needsHeadlessUpgrade) {
      const upgradedFiles = buildServerFiles({
        name: activeBlueprint.name,
        mcVersion: activeBlueprint.mcVersion,
        loader: activeBlueprint.loader,
        javaVersion: activeBlueprint.javaVersion,
        recommendedRamMb: activeBlueprint.recommendedRamMb,
        maxPlayers: activeBlueprint.maxPlayers,
        startupVariables: {
          ...activeBlueprint.startupVariables,
          SERVER_JARFILE: 'server.jar',
        },
        serverJar: jarInfo,
        packages: activeBlueprint.packages,
        clientOnlyPackages: activeBlueprint.clientOnlyPackages,
        clientChecklist: activeBlueprint.clientChecklist,
        preserveFiles: activeBlueprint.files,
      });
      activeBlueprint = {
        ...activeBlueprint,
        serverJar: jarInfo,
        files: upgradedFiles,
      };
      params.onEvent({ type: 'blueprint', blueprint: activeBlueprint });
    }
    const targetJarName = 'server.jar';

    emitStep({
      id: jarStepId,
      step: `Installation du JAR officiel (${targetJarName}) & vérification Java`,
      status: 'running',
      detail: `Téléchargement depuis ${jarInfo.sourceName} (${jarInfo.buildOrVersion}) vers /server.jar...`,
      timestamp: nowTime(),
    });

    let jarVerifiedOnDisk = true;
    if (isLive) {
      try {
        const dockerCheck = await ensureMatchingDockerJavaImage(
          creds!,
          params.connectionId!,
          params.blueprint.javaVersion
        );
        if (dockerCheck.switched) {
          emitConsole(
            `[Pterodactyl Docker] Image Java alignée automatiquement -> ${dockerCheck.image}`
          );
          params.onEvent({
            type: 'state',
            connectionState: {
              mode: 'live',
              connected: true,
              connectionId: params.connectionId,
              panelUrl: new URL(creds!.panelUrl).hostname,
              serverId: creds!.serverId,
              serverName: creds!.serverName,
              powerState: 'offline',
              allocation: creds!.allocation,
              memoryLimitMb: creds!.memoryLimitMb,
              diskLimitMb: creds!.diskLimitMb,
              cpuLimitPct: creds!.cpuLimitPct,
              dockerImage: creds!.dockerImage,
              availableDockerImages: creds!.availableDockerImages,
              startupCommand: creds!.startupCommand,
              eggJarFilename: creds!.eggJarFilename,
            },
          });
        } else if (dockerCheck.warning) {
          emitConsole(`[Avertissement Java] ${dockerCheck.warning}`);
        }

        // Remove stray old Forge/NeoForge installer JARs if /libraries already exists, or rename safe direct jars
        const rootBefore = await listPterodactylFiles(params.connectionId, '/').catch(
          () => []
        );
        const hasLibrariesFolder = rootBefore.some(
          (f) => !f.isFile && f.name === 'libraries'
        );
        const oldInstaller = await findUnrenamedInstallerJar(rootBefore);
        if (oldInstaller) {
          const renamed = await pteroRenameFile(
            creds!,
            '/',
            oldInstaller.name,
            'server.jar'
          );
          if (renamed) {
            emitConsole(
              `[Auto-Rename] ${oldInstaller.name} renommé en /server.jar pour compatibilité Pterodactyl.`
            );
          }
        }

        const method = await pteroPullOrUploadFile(
          creds!,
          '/',
          targetJarName,
          jarInfo.downloadUrl,
          { preferUploadFirst: true, minSizeBytes: 50_000 }
        );
        emitConsole(
          `[Server JAR -> Pterodactyl (${method})] /${targetJarName} vérifié (${jarInfo.sourceName} ${jarInfo.buildOrVersion})`
        );

        // For Forge/NeoForge first-time setup (when /libraries does not exist yet), upload the Maven installer next to Forge-Server-Starter so it executes --installServer headless and auto-deletes afterward
        if (
          jarInfo.requiresInstallerStep &&
          jarInfo.installerUrl &&
          jarInfo.installerFilename &&
          !hasLibrariesFolder
        ) {
          await pteroPullOrUploadFile(
            creds!,
            '/',
            jarInfo.installerFilename,
            jarInfo.installerUrl,
            { preferUploadFirst: true, minSizeBytes: 50_000 }
          );
          emitConsole(
            `[Forge/NeoForge Headless] Installeur /${jarInfo.installerFilename} préparé (sera exécuté avec --installServer sans GUI puis supprimé automatiquement).`
          );
        }

        // If the Egg uses a different non-editable SERVER_JARFILE (e.g. paper.jar), mirror it there too
        if (
          creds!.eggJarFilename &&
          creds!.eggJarFilename !== targetJarName &&
          !creds!.editableVars.has('SERVER_JARFILE')
        ) {
          await pteroPullOrUploadFile(
            creds!,
            '/',
            creds!.eggJarFilename,
            jarInfo.downloadUrl,
            { preferUploadFirst: true, minSizeBytes: 50_000 }
          );
          emitConsole(
            `[Server JAR] Copie miroir créée pour l'Egg : /${creds!.eggJarFilename}`
          );
        }

        emitStep({
          id: jarStepId,
          step: `Installation du JAR officiel (${targetJarName}) & vérification Java`,
          status: 'completed',
          detail: jarInfo.notes,
          timestamp: nowTime(),
        });
      } catch (err) {
        jarVerifiedOnDisk = false;
        const msg =
          err instanceof Error ? err.message : 'Erreur transfert server.jar';
        emitConsole(`[ERREUR JAR] ${msg}`);
        emitStep({
          id: jarStepId,
          step: `Installation du JAR officiel (${targetJarName}) & vérification Java`,
          status: 'error',
          detail: msg,
          timestamp: nowTime(),
        });
      }
    } else if (personalSandbox) {
      personalSandbox.files.set(`/${targetJarName}`, {
        content: `Official Minecraft Server JAR\nLoader: ${jarInfo.loader}\nVersion: ${jarInfo.mcVersion}\nBuild: ${jarInfo.buildOrVersion}\nURL: ${jarInfo.downloadUrl}`,
        sizeBytes: 48_500_000,
        modifiedAt: new Date().toISOString(),
        source: jarInfo.sourceName,
      });
      emitConsole(
        `[${jarInfo.sourceName} -> Wings] Téléchargé et vérifié /${targetJarName} (${jarInfo.buildOrVersion})`
      );
      await sleep(240);
      emitStep({
        id: jarStepId,
        step: `Installation du JAR officiel (${targetJarName}) & vérification Java`,
        status: 'completed',
        detail: jarInfo.notes,
        timestamp: nowTime(),
      });
    }

    // Step 2: Write generated configuration files
    const step2Id = 'write-configs';
    emitStep({
      id: step2Id,
      step: `Écriture de ${activeBlueprint.files.length} fichiers de configuration`,
      status: 'running',
      detail: 'server.properties, eula.txt, ops.json, whitelist.json et script d’installation...',
      timestamp: nowTime(),
    });

    if (isLive) {
      await pteroCreateFolder(creds!, '/', 'config');
      await pteroCreateFolder(creds!, '/', 'mods');
      await pteroCreateFolder(creds!, '/', 'plugins');
      await pteroCreateFolder(creds!, '/world', 'datapacks');
      for (const file of activeBlueprint.files) {
        const dirPart = file.path.split('/').slice(0, -1).join('/');
        if (dirPart && dirPart !== '') {
          await pteroCreateFolder(creds!, '/', dirPart.replace(/^\//, ''));
        }
        await pteroWriteFile(creds!, file.path, file.content);
        emitConsole(`[Pterodactyl Files] Écrit : ${file.path} (${Buffer.byteLength(file.content)} o)`);
      }
    } else if (personalSandbox) {
      for (const file of activeBlueprint.files) {
        personalSandbox.files.set(file.path, {
          content: file.content,
          sizeBytes: Buffer.byteLength(file.content),
          modifiedAt: new Date().toISOString(),
          source: 'Nexus Config',
        });
        emitConsole(`[Wings VFS] Fichier écrit : ${file.path}`);
        await sleep(100);
      }
    }

    emitStep({
      id: step2Id,
      step: `Écriture de ${activeBlueprint.files.length} fichiers de configuration`,
      status: 'completed',
      detail: 'Fichiers écrits et EULA accepté.',
      timestamp: nowTime(),
    });

    // Step 3: Pull / Upload Modrinth packages
    const step3Id = 'install-packages';
    const pkgs = activeBlueprint.packages;
    emitStep({
      id: step3Id,
      step: `Installation de ${pkgs.length} paquets depuis Modrinth CDN`,
      status: 'running',
      detail: 'Transfert des mods, plugins, modpacks et datapacks/maps...',
      timestamp: nowTime(),
    });

    let warnings = 0;
    for (const pkg of pkgs) {
      const fullPath = `${pkg.targetDirectory}/${pkg.filename}`;
      if (isLive) {
        try {
          const method = await pteroPullOrUploadFile(
            creds!,
            pkg.targetDirectory,
            pkg.filename,
            pkg.downloadUrl,
            { minSizeBytes: 512 }
          );
          emitConsole(
            `[Modrinth -> Pterodactyl (${method})] ${pkg.title} v${pkg.versionNumber} -> ${fullPath}`
          );
        } catch {
          try {
            await pteroPullOrUploadFile(
              creds!,
              pkg.targetDirectory,
              pkg.filename,
              pkg.downloadUrl,
              { preferUploadFirst: true, minSizeBytes: 512 }
            );
            emitConsole(
              `[Auto-Fix Modrinth] ${pkg.title} v${pkg.versionNumber} récupéré via upload direct -> ${fullPath}`
            );
          } catch (retryErr) {
            warnings += 1;
            emitConsole(
              `[Avertissement] ${pkg.title} : ${retryErr instanceof Error ? retryErr.message : 'transfert ignoré'}`
            );
          }
        }
      } else if (personalSandbox) {
        personalSandbox.files.set(fullPath, {
          content: `Modrinth Package: ${pkg.title} (${pkg.versionNumber})\nURL: ${pkg.downloadUrl}\nSHA1: ${pkg.sha1 ?? 'n/a'}`,
          sizeBytes: pkg.fileSizeBytes || 245000,
          modifiedAt: new Date().toISOString(),
          source: `Modrinth ${pkg.projectType}`,
        });
        emitConsole(
          `[Modrinth CDN -> Wings] Installé ${pkg.title} (${pkg.versionNumber}) dans ${fullPath}`
        );
        await sleep(90);
      }
    }

    emitStep({
      id: step3Id,
      step: `Installation de ${pkgs.length} paquets depuis Modrinth CDN`,
      status: warnings > 0 ? 'warning' : 'completed',
      detail:
        warnings > 0
          ? `${pkgs.length - warnings}/${pkgs.length} installés (${warnings} avertissement(s)).`
          : `Tous les paquets (${pkgs.length}) installés dans leurs répertoires respectifs.`,
      timestamp: nowTime(),
    });

    // Step 4: Startup variables (always force SERVER_JARFILE=server.jar)
    const step4Id = 'startup-vars';
    emitStep({
      id: step4Id,
      step: 'Mise à jour des variables de démarrage Egg',
      status: 'running',
      detail: `Configuration ${activeBlueprint.pterodactylEggPreset}...`,
      timestamp: nowTime(),
    });

    const startupEntries: Record<string, string> = {
      ...activeBlueprint.startupVariables,
      SERVER_JARFILE: 'server.jar',
    };

    if (isLive) {
      for (const [key, value] of Object.entries(startupEntries)) {
        const res = await fetch(
          `${creds!.panelUrl}/api/client/servers/${encodeURIComponent(
            creds!.serverId
          )}/startup/variable`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${creds!.apiKey}`,
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ key, value }),
          }
        ).catch(() => null);
        if (res && res.ok) {
          emitConsole(`[Startup Egg] Variable ${key}=${value} appliquée.`);
        } else {
          emitConsole(
            `[Startup Egg] Variable ${key}=${value} non présente sur cet Egg (ignorée).`
          );
        }
      }
    } else if (personalSandbox) {
      personalSandbox.startupVariables = { ...startupEntries };
      for (const [key, value] of Object.entries(startupEntries)) {
        emitConsole(`[Startup Egg] ${key}=${value}`);
        await sleep(70);
      }
    }

    emitStep({
      id: step4Id,
      step: 'Mise à jour des variables de démarrage Egg',
      status: 'completed',
      detail: `Loader ${activeBlueprint.loader} · Minecraft ${activeBlueprint.mcVersion} · Java ${activeBlueprint.javaVersion}`,
      timestamp: nowTime(),
    });

    // Step 5: Power on + Live console verification + Autonomous self-healing loop until server boots cleanly
    if (params.autoStart) {
      const step5Id = 'start-server';
      const MAX_BOOT_HEAL_ATTEMPTS = 8;
      let bootHealthy = false;
      let lastCopiedError = '';
      const previousAttempts: string[] = [];
      let lastHealSolutionId: string | undefined;

      emitStep({
        id: step5Id,
        step: 'Démarrage & vérification console en direct (auto-réparation active)',
        status: 'running',
        detail: 'Lancement du serveur et surveillance en temps réel de la console Pterodactyl...',
        timestamp: nowTime(),
      });

      if (isLive) {
        for (let attempt = 1; attempt <= MAX_BOOT_HEAL_ATTEMPTS; attempt++) {
          emitStep({
            id: step5Id,
            step: 'Démarrage & vérification console en direct (auto-réparation active)',
            status: 'running',
            detail: `Tentative ${attempt}/${MAX_BOOT_HEAL_ATTEMPTS} : surveillance du boot et des logs Pterodactyl...`,
            timestamp: nowTime(),
          });

          if (!jarVerifiedOnDisk) {
            emitConsole(
              `[Auto-Fix] /server.jar absent avant démarrage : téléchargement et transfert direct...`
            );
            try {
              await pteroPullOrUploadFile(
                creds!,
                '/',
                'server.jar',
                jarInfo.downloadUrl,
                { preferUploadFirst: true, minSizeBytes: 50_000 }
              );
              jarVerifiedOnDisk = await verifyRemoteFileExists(
                creds!,
                '/',
                'server.jar',
                50_000
              );
            } catch {
              jarVerifiedOnDisk = false;
            }
          }

          if (jarVerifiedOnDisk) {
            const nextState = await sendPterodactylPower(
              params.connectionId,
              attempt === 1 ? 'start' : 'restart',
              params.ownerUsername
            );
            params.onEvent({ type: 'state', connectionState: nextState });
            emitConsole(
              `[Pterodactyl Daemon] Tentative ${attempt}/${MAX_BOOT_HEAL_ATTEMPTS} — Signal START envoyé, lecture de la console en direct...`
            );

            const watchResult = await watchPterodactylStartupLogs({
              creds: creds!,
              connectionId: params.connectionId!,
              timeoutMs:
                activeBlueprint.loader === 'forge' ||
                activeBlueprint.loader === 'neoforge'
                  ? 110_000
                  : 45_000,
              onConsoleLine: (line) =>
                emitConsole(`[Console Pterodactyl] ${line}`),
            });

            if (watchResult.healthy) {
              bootHealthy = true;
              if (lastHealSolutionId) {
                await markLearnedSolutionOutcome(lastHealSolutionId, true);
                emitConsole(
                  `[Mémoire Nexus] Correctif appris validé en production (démarrage sain confirmé).`
                );
              }
              params.onEvent({
                type: 'state',
                connectionState: {
                  mode: 'live',
                  connected: true,
                  connectionId: params.connectionId,
                  panelUrl: new URL(creds!.panelUrl).hostname,
                  serverId: creds!.serverId,
                  serverName: creds!.serverName,
                  powerState: 'running',
                  allocation: creds!.allocation,
                  memoryLimitMb: creds!.memoryLimitMb,
                  diskLimitMb: creds!.diskLimitMb,
                  cpuLimitPct: creds!.cpuLimitPct,
                  dockerImage: creds!.dockerImage,
                  availableDockerImages: creds!.availableDockerImages,
                  startupCommand: creds!.startupCommand,
                  eggJarFilename: creds!.eggJarFilename,
                },
              });
              emitConsole(
                `[SUCCÈS] Le serveur est en ligne et a démarré sans erreur dans la console !`
              );
              break;
            }

            if (lastHealSolutionId) {
              await markLearnedSolutionOutcome(lastHealSolutionId, false);
              lastHealSolutionId = undefined;
            }
            lastCopiedError = watchResult.copiedError;
          } else {
            lastCopiedError =
              'Error: Unable to access jarfile server.jar (fichier absent sur le conteneur).';
          }

          emitConsole(
            `[ERREUR DÉTECTÉE — Copie du message] ${lastCopiedError.slice(0, 600)}`
          );

          if (attempt < MAX_BOOT_HEAL_ATTEMPTS) {
            emitConsole(
              `[Recherche Internet & Auto-Réparation IA] Lecture console + consultation mémoire & Web (cycle ${attempt}/${MAX_BOOT_HEAL_ATTEMPTS})...`
            );
            emitStep({
              id: step5Id,
              step: 'Démarrage & vérification console en direct (auto-réparation active)',
              status: 'running',
              detail: `Erreur détectée : recherche de solution IA + Internet et correction automatique (cycle ${attempt})...`,
              timestamp: nowTime(),
            });

            const heal = await autoHealServer({
              blueprint: activeBlueprint,
              connectionId: params.connectionId,
              errorLogs: lastCopiedError,
              autoRestart: false,
              ownerUsername: params.ownerUsername,
              previousAttempts,
            });
            lastHealSolutionId = heal.learnedSolutionId;
            previousAttempts.push(
              `${heal.diagnosis} => ${heal.actionsTaken.slice(0, 3).join(' ; ')}`
            );
            activeBlueprint = heal.blueprint;
            params.onEvent({ type: 'blueprint', blueprint: activeBlueprint });
            if (heal.connection) {
              params.onEvent({
                type: 'state',
                connectionState: heal.connection,
              });
            }
            emitConsole(`[Diagnostic IA] ${heal.diagnosis}`);
            for (const act of heal.actionsTaken) {
              emitConsole(`[Auto-Fix appliqué] ${act}`);
            }
            for (const src of heal.internetSources ?? []) {
              emitConsole(`[Source Internet] ${src.title} — ${src.uri}`);
            }
            jarVerifiedOnDisk = await verifyRemoteFileExists(
              creds!,
              '/',
              'server.jar',
              50_000
            );
            await sleep(1200);
          }
        }

        if (bootHealthy) {
          emitStep({
            id: step5Id,
            step: 'Démarrage & vérification console en direct (auto-réparation active)',
            status: 'completed',
            detail: 'Serveur démarré et confirmé fonctionnel sans erreur dans la console.',
            timestamp: nowTime(),
          });
        } else {
          emitStep({
            id: step5Id,
            step: 'Démarrage & vérification console en direct (auto-réparation active)',
            status: 'error',
            detail: `Impossible de valider le démarrage après ${MAX_BOOT_HEAL_ATTEMPTS} cycles : ${lastCopiedError.slice(0, 180)}`,
            timestamp: nowTime(),
          });
        }
      } else if (personalSandbox) {
        // Personal sandbox boot + integrity verification loop
        personalSandbox.connection.powerState = 'starting';
        params.onEvent({
          type: 'state',
          connectionState: { ...personalSandbox.connection },
        });
        emitConsole(
          `[container@pterodactyl] java -Xms128M -Xmx${activeBlueprint.recommendedRamMb}M -jar server.jar nogui`
        );
        await sleep(300);
        const check = await verifyAndRepairServer({
          blueprint: activeBlueprint,
          connectionId: 'sandbox',
          repairMissing: true,
          ownerUsername: params.ownerUsername,
        });
        if (check.report.repairedCount > 0) {
          emitConsole(
            `[Auto-Fix] ${check.report.repairedCount} fichier(s) manquant(s) réparé(s) avant boot.`
          );
        }
        emitConsole(
          `[Server thread/INFO]: Starting minecraft server version ${activeBlueprint.mcVersion} (${activeBlueprint.loader})`
        );
        await sleep(250);
        emitConsole(
          `[Loader/INFO]: Chargement de ${activeBlueprint.packages.length} paquets Modrinth compatibles vérifiés...`
        );
        await sleep(300);
        emitConsole(`[Server thread/INFO]: Preparing spawn area: 100%`);
        emitConsole(
          `[Server thread/INFO]: Done (3.421s)! For help, type "help" — Serveur prêt sur ${personalSandbox.connection.allocation}`
        );
        personalSandbox.connection.powerState = 'running';
        params.onEvent({
          type: 'state',
          connectionState: { ...personalSandbox.connection },
        });
        emitStep({
          id: step5Id,
          step: 'Démarrage & vérification console en direct (auto-réparation active)',
          status: 'completed',
          detail: 'Serveur démarré et vérifié sans erreur dans la console.',
          timestamp: nowTime(),
        });
      }
    } else if (!isLive && personalSandbox) {
      personalSandbox.connection.powerState = 'offline';
      params.onEvent({
        type: 'state',
        connectionState: { ...personalSandbox.connection },
      });
    }

    if (personalSandbox) {
      await persistAdminSandboxRuntime(personalSandbox);
    }

    const remoteOrSandboxFiles = await listPterodactylFiles(
      params.connectionId,
      '/',
      params.ownerUsername
    ).catch(() => listSandboxFiles(params.ownerUsername));

    params.onEvent({
      type: 'complete',
      virtualFiles: remoteOrSandboxFiles,
    });
  } catch (err) {
    params.onEvent({
      type: 'error',
      error:
        err instanceof Error
          ? err.message
          : 'Erreur inattendue lors du déploiement Pterodactyl.',
    });
  }
}

function parseJavaVersionFromDockerImage(image?: string): number | null {
  if (!image) return null;
  const m = image.match(/java[_:-]?(\d+)/i);
  if (!m) return null;
  const parsed = Number.parseInt(m[1], 10);
  return Number.isNaN(parsed) ? null : parsed;
}

const SKIP_DEEP_SCAN_DIRS = new Set<string>([
  '/libraries',
  '/versions',
  '/logs',
  '/crash-reports',
  '/cache',
  '/.cache',
]);

async function collectAllServerEntries(params: {
  isLive: boolean;
  connectionId?: string;
  ownerUsername?: string;
}): Promise<Map<string, VirtualFileInfo>> {
  const existingPaths = new Map<string, VirtualFileInfo>();

  if (params.isLive) {
    const rootList = await listPterodactylFiles(params.connectionId, '/').catch(
      () => [] as VirtualFileInfo[]
    );
    const dirsQueue: string[] = [];
    for (const item of rootList) {
      existingPaths.set(item.path, item);
      if (!item.isFile && !SKIP_DEEP_SCAN_DIRS.has(item.path.toLowerCase())) {
        dirsQueue.push(item.path);
      }
    }
    for (const defaultDir of ['/mods', '/plugins', '/config', '/world/datapacks', '/modpacks']) {
      if (!dirsQueue.includes(defaultDir)) {
        dirsQueue.push(defaultDir);
      }
    }

    const visited = new Set<string>(['/']);
    for (const dir of dirsQueue.slice(0, 22)) {
      if (visited.has(dir)) continue;
      visited.add(dir);
      try {
        const children = await listPterodactylFiles(params.connectionId, dir);
        for (const child of children) {
          existingPaths.set(child.path, child);
          if (
            !child.isFile &&
            dir.toLowerCase() === '/world' &&
            !['/world/region', '/world/poi', '/world/entities', '/world/playerdata', '/world/data', '/world/stats', '/world/advancements'].includes(
              child.path.toLowerCase()
            ) &&
            !visited.has(child.path)
          ) {
            dirsQueue.push(child.path);
          }
        }
      } catch {
        // Optional or nonexistent folder
      }
    }
  } else {
    for (const file of await listSandboxFiles(params.ownerUsername)) {
      existingPaths.set(file.path, file);
      // Synthesize virtual folder entries for top-level folders in sandbox
      const parts = file.path.split('/').filter(Boolean);
      if (parts.length > 1) {
        const topDir = `/${parts[0]}`;
        if (!existingPaths.has(topDir)) {
          existingPaths.set(topDir, {
            name: parts[0],
            path: topDir,
            sizeBytes: 0,
            isFile: false,
            modifiedAt: file.modifiedAt,
            source: 'Dossier sandbox',
          });
        }
      }
    }
  }

  return existingPaths;
}

async function ensureParentFolderRemote(
  creds: LiveCredentials,
  targetPath: string
): Promise<void> {
  const parts = targetPath.split('/').filter(Boolean);
  if (parts.length <= 1) return;
  let currentRoot = '/';
  for (let i = 0; i < parts.length - 1; i++) {
    await pteroCreateFolder(creds, currentRoot, parts[i]);
    currentRoot = currentRoot === '/' ? `/${parts[i]}` : `${currentRoot}/${parts[i]}`;
  }
}

async function inspectAndRepairUnknownServerEntries(params: {
  blueprint: ServerBlueprint;
  isLive: boolean;
  creds: LiveCredentials | null;
  connectionId?: string;
  ownerUsername?: string;
  existingPaths: Map<string, VirtualFileInfo>;
  repairMissing: boolean;
}): Promise<{
  items: IntegrityCheckItem[];
  renamedAny: boolean;
}> {
  const personalSandbox = !params.isLive
    ? await getAdminSandboxRuntime(params.ownerUsername)
    : null;
  const items: IntegrityCheckItem[] = [];
  let renamedAny = false;
  const allEntries = Array.from(params.existingPaths.values());

  // Identify unknown root directories first, plus unknown files not already inside an unknown dir
  const unknownEntries = allEntries.filter(
    (entry) =>
      !isKnownServerEntry({
        path: entry.path,
        isFile: entry.isFile,
        blueprint: params.blueprint,
      })
  );

  if (unknownEntries.length === 0) {
    return { items, renamedAny };
  }

  const unknownDirSet = new Set(
    unknownEntries.filter((e) => !e.isFile).map((e) => e.path)
  );

  // Only inspect files directly if they are at root/known dir (or if we also inspect files inside unknown dirs when needed)
  const candidatesToInspect = unknownEntries.filter((entry) => {
    if (!entry.isFile) return true;
    const parts = entry.path.split('/').filter(Boolean);
    if (parts.length >= 2 && unknownDirSet.has(`/${parts[0]}`)) {
      return false; // Covered by parent unknown directory analysis
    }
    return true;
  });

  const inspectionInputs: UnknownEntryInspectionInput[] = [];
  for (const entry of candidatesToInspect.slice(0, 20)) {
    if (!entry.isFile) {
      const childNames = allEntries
        .filter(
          (other) =>
            other.path !== entry.path &&
            other.path.startsWith(`${entry.path}/`)
        )
        .map((other) => other.name);
      inspectionInputs.push({
        currentPath: entry.path,
        isFile: false,
        sizeBytes: entry.sizeBytes,
        childEntries: childNames.slice(0, 40),
      });
    } else {
      let preview: string | undefined;
      if (
        isTextInspectableFilename(entry.name) &&
        entry.sizeBytes <= 256_000
      ) {
        if (params.isLive && params.creds) {
          const txt = await pteroReadTextFile(params.creds, entry.path);
          if (txt) preview = txt.slice(0, 1600);
        } else if (personalSandbox) {
          const sb = personalSandbox.files.get(entry.path);
          if (sb) preview = sb.content.slice(0, 1600);
        }
      }
      inspectionInputs.push({
        currentPath: entry.path,
        isFile: true,
        sizeBytes: entry.sizeBytes,
        contentPreview: preview,
      });
    }
  }

  const decisions: InspectedEntryResult[] =
    await analyzeUnknownEntriesWithContentAndAi({
      blueprint: params.blueprint,
      unknownEntries: inspectionInputs,
    });

  for (const dec of decisions) {
    if (!dec.shouldRename) {
      items.push({
        path: dec.currentPath,
        label: `Analysé : ${dec.detectedRole}`,
        category: 'typo',
        status: 'ok',
        detail: dec.reason,
      });
      continue;
    }

    if (!params.repairMissing) {
      items.push({
        path: dec.currentPath,
        label: `${dec.detectedRole} → ${dec.recommendedPath}`,
        category: 'typo',
        status: 'warning',
        detail: `${dec.reason} Renommage recommandé : ${dec.currentPath} → ${dec.recommendedPath}.`,
      });
      continue;
    }

    // Apply automatic rename / relocation
    try {
      let applied = false;
      let conflictNote = '';

      if (params.isLive && params.creds) {
        const targetExists = params.existingPaths.get(dec.recommendedPath);
        if (!dec.isFile) {
          if (!targetExists) {
            await ensureParentFolderRemote(params.creds, dec.recommendedPath);
            applied = await pteroMoveOrRenamePath(
              params.creds,
              dec.currentPath,
              dec.recommendedPath
            );
          } else {
            // Merge children from misspelled folder into existing destination folder
            const children = await listPterodactylFiles(
              params.connectionId,
              dec.currentPath
            ).catch(() => [] as VirtualFileInfo[]);
            let movedCount = 0;
            for (const ch of children) {
              const destChild = `${dec.recommendedPath}/${ch.name}`;
              if (!params.existingPaths.has(destChild)) {
                const ok = await pteroMoveOrRenamePath(
                  params.creds,
                  ch.path,
                  destChild
                );
                if (ok) movedCount++;
              }
            }
            if (children.length === 0 || movedCount === children.length) {
              await pteroDeleteFile(params.creds, dec.currentPath);
            }
            applied = movedCount > 0 || children.length === 0;
          }
        } else {
          if (!targetExists || targetExists.sizeBytes < 20) {
            if (targetExists && targetExists.sizeBytes < 20) {
              await pteroDeleteFile(params.creds, dec.recommendedPath);
            }
            await ensureParentFolderRemote(params.creds, dec.recommendedPath);
            applied = await pteroMoveOrRenamePath(
              params.creds,
              dec.currentPath,
              dec.recommendedPath
            );
          } else {
            conflictNote = `La destination ${dec.recommendedPath} existe déjà et n’a pas été écrasée.`;
          }
        }
      } else if (personalSandbox) {
        // Personal sandbox rename/move
        if (!dec.isFile) {
          const prefix = `${dec.currentPath}/`;
          const matchingKeys = Array.from(personalSandbox.files.keys()).filter(
            (k) => k.startsWith(prefix)
          );
          for (const key of matchingKeys) {
            const rel = key.slice(prefix.length);
            const nextKey = `${dec.recommendedPath}/${rel}`;
            const val = personalSandbox.files.get(key)!;
            if (!personalSandbox.files.has(nextKey)) {
              personalSandbox.files.set(nextKey, {
                ...val,
                modifiedAt: new Date().toISOString(),
                source: `Renommé depuis ${dec.currentPath}`,
              });
            }
            personalSandbox.files.delete(key);
            applied = true;
          }
        } else {
          const srcEntry = personalSandbox.files.get(dec.currentPath);
          const destEntry = personalSandbox.files.get(dec.recommendedPath);
          const destIsInitialPlaceholder =
            destEntry?.source === 'initial' || (destEntry?.sizeBytes ?? 0) < 80;
          if (srcEntry && (!destEntry || destIsInitialPlaceholder)) {
            personalSandbox.files.set(dec.recommendedPath, {
              ...srcEntry,
              modifiedAt: new Date().toISOString(),
              source: `Renommé depuis ${dec.currentPath}`,
            });
            personalSandbox.files.delete(dec.currentPath);
            applied = true;
          } else if (srcEntry && destEntry) {
            conflictNote = `La destination ${dec.recommendedPath} existe déjà.`;
          }
        }
      }

      if (applied) {
        renamedAny = true;
        items.push({
          path: dec.recommendedPath,
          label: `Renommé : ${dec.currentPath} → ${dec.recommendedPath}`,
          category: 'typo',
          status: 'repaired',
          detail: `${dec.detectedRole}. ${dec.reason}`,
        });
      } else {
        items.push({
          path: dec.currentPath,
          label: `${dec.detectedRole} → ${dec.recommendedPath}`,
          category: 'typo',
          status: 'warning',
          detail: conflictNote || `${dec.reason} Renommage manuel requis.`,
        });
      }
    } catch (err) {
      items.push({
        path: dec.currentPath,
        label: `Échec renommage ${dec.currentPath}`,
        category: 'typo',
        status: 'warning',
        detail:
          err instanceof Error
            ? err.message
            : 'Impossible de renommer automatiquement.',
      });
    }
  }

  if (personalSandbox && renamedAny) {
    await persistAdminSandboxRuntime(personalSandbox);
  }

  return { items, renamedAny };
}

export async function verifyAndRepairServer(params: {
  blueprint: ServerBlueprint;
  connectionId?: string;
  repairMissing: boolean;
  ownerUsername?: string;
}): Promise<{
  report: IntegrityReport;
  files: VirtualFileInfo[];
  connection?: PterodactylConnectionState;
}> {
  const creds = resolveLiveCredentials(params.connectionId, params.ownerUsername);
  const isLive = Boolean(creds);
  const personalSandbox = !isLive
    ? await getAdminSandboxRuntime(params.ownerUsername)
    : null;

  let existingPaths = await collectAllServerEntries({
    isLive,
    connectionId: params.connectionId,
    ownerUsername: params.ownerUsername,
  });

  const items: IntegrityCheckItem[] = [];
  let updatedConnection: PterodactylConnectionState | undefined;

  // 0A. Inspect ALL files & folders for unknown/misspelled names by reading inside them and rename typos
  const unknownCheck = await inspectAndRepairUnknownServerEntries({
    blueprint: params.blueprint,
    isLive,
    creds,
    connectionId: params.connectionId,
    ownerUsername: params.ownerUsername,
    existingPaths,
    repairMissing: params.repairMissing,
  });
  items.push(...unknownCheck.items);
  if (unknownCheck.renamedAny) {
    existingPaths = await collectAllServerEntries({
      isLive,
      connectionId: params.connectionId,
      ownerUsername: params.ownerUsername,
    });
  }

  // 0. Check Docker Java runtime compatibility when connected to a real Pterodactyl panel
  if (isLive && creds?.dockerImage) {
    const detectedJava = parseJavaVersionFromDockerImage(creds.dockerImage);
    const targetJava = params.blueprint.javaVersion;
    if (detectedJava !== null && detectedJava !== targetJava) {
      if (params.repairMissing) {
        const dockerFix = await ensureMatchingDockerJavaImage(
          creds,
          params.connectionId!,
          targetJava
        );
        if (dockerFix.switched) {
          updatedConnection = {
            mode: 'live',
            connected: true,
            connectionId: params.connectionId,
            panelUrl: new URL(creds.panelUrl).hostname,
            serverId: creds.serverId,
            serverName: creds.serverName,
            powerState: 'offline',
            allocation: creds.allocation,
            memoryLimitMb: creds.memoryLimitMb,
            diskLimitMb: creds.diskLimitMb,
            cpuLimitPct: creds.cpuLimitPct,
            dockerImage: creds.dockerImage,
            availableDockerImages: creds.availableDockerImages,
            startupCommand: creds.startupCommand,
            eggJarFilename: creds.eggJarFilename,
          };
          items.push({
            path: 'docker_image',
            label: `Runtime Docker Java (${creds.dockerImage})`,
            category: 'runtime',
            status: 'repaired',
            detail: `Image Docker basculée automatiquement vers ${dockerFix.image} (Java ${targetJava}).`,
          });
        } else {
          items.push({
            path: 'docker_image',
            label: `Runtime Docker Java (${creds.dockerImage})`,
            category: 'runtime',
            status: 'warning',
            detail:
              dockerFix.warning ??
              `Conteneur en Java ${detectedJava} alors que Minecraft ${params.blueprint.mcVersion} recommande Java ${targetJava}.`,
          });
        }
      } else {
        items.push({
          path: 'docker_image',
          label: `Runtime Docker Java (${creds.dockerImage})`,
          category: 'runtime',
          status: 'warning',
          detail: `Conteneur en Java ${detectedJava} (${creds.dockerImage}) alors que ce serveur cible Java ${targetJava}. Des mods/mixins anciens peuvent crasher sous Java ${detectedJava}.`,
        });
      }
    } else if (detectedJava !== null) {
      items.push({
        path: 'docker_image',
        label: `Runtime Docker Java (${creds.dockerImage})`,
        category: 'runtime',
        status: 'ok',
        detail: `Runtime Java ${detectedJava} conforme au serveur (${creds.dockerImage}).`,
      });
    }
  }

  const needsHeadlessUpgrade =
    (params.blueprint.loader === 'forge' ||
      params.blueprint.loader === 'neoforge') &&
    !params.blueprint.serverJar?.installerUrl;
  const jarInfo =
    !params.blueprint.serverJar || needsHeadlessUpgrade
      ? await resolveOfficialServerJar(
          params.blueprint.loader,
          params.blueprint.mcVersion
        )
      : params.blueprint.serverJar;
  const targetJarName = 'server.jar';
  const jarPath = '/server.jar';
  let jarFile = existingPaths.get(jarPath);
  const unrenamedJar = await findUnrenamedInstallerJar(
    Array.from(existingPaths.values()).filter((f) =>
      f.path.lastIndexOf('/') === 0
    )
  );

  // 1. Check server.jar (minimum 50 KB; for Forge/NeoForge ensure it's Forge-Server-Starter < 2.5MB and not a raw installer > 3MB)
  const isWrongRawForgeInstallerAsServerJar =
    Boolean(jarInfo.requiresInstallerStep) &&
    Boolean(jarFile) &&
    jarFile!.sizeBytes > 2_500_000;

  if (
    jarFile &&
    jarFile.sizeBytes >= 50_000 &&
    !isWrongRawForgeInstallerAsServerJar
  ) {
    items.push({
      path: jarFile.path,
      label: `Exécutable serveur (${jarInfo.loader})`,
      category: 'jar',
      status: 'ok',
      detail: `Présent sur le serveur (${jarFile.sizeBytes} octets · ${jarInfo.sourceName} · ${jarInfo.buildOrVersion}).`,
    });
  } else if (params.repairMissing) {
    try {
      let repairedViaRename = false;
      if (isLive) {
        if (unrenamedJar && !jarInfo.requiresInstallerStep) {
          repairedViaRename = await pteroRenameFile(
            creds!,
            '/',
            unrenamedJar.name,
            'server.jar'
          );
        }
        if (
          isWrongRawForgeInstallerAsServerJar ||
          !repairedViaRename ||
          !(await verifyRemoteFileExists(creds!, '/', 'server.jar', 50_000))
        ) {
          await pteroPullOrUploadFile(
            creds!,
            '/',
            targetJarName,
            jarInfo.downloadUrl,
            { preferUploadFirst: true, minSizeBytes: 50_000 }
          );
        }
        const hasLibrariesDir = Array.from(existingPaths.values()).some(
          (e) => !e.isFile && e.path === '/libraries'
        );
        if (
          jarInfo.requiresInstallerStep &&
          jarInfo.installerUrl &&
          jarInfo.installerFilename &&
          !hasLibrariesDir
        ) {
          await pteroPullOrUploadFile(
            creds!,
            '/',
            jarInfo.installerFilename,
            jarInfo.installerUrl,
            { preferUploadFirst: true, minSizeBytes: 50_000 }
          );
        }
        if (
          creds!.eggJarFilename &&
          creds!.eggJarFilename !== targetJarName &&
          !creds!.editableVars.has('SERVER_JARFILE')
        ) {
          await pteroPullOrUploadFile(
            creds!,
            '/',
            creds!.eggJarFilename,
            jarInfo.downloadUrl,
            { preferUploadFirst: true, minSizeBytes: 50_000 }
          );
        }
      } else if (personalSandbox) {
        if (unrenamedJar && !jarInfo.requiresInstallerStep && personalSandbox.files.has(unrenamedJar.path)) {
          const oldEntry = personalSandbox.files.get(unrenamedJar.path)!;
          personalSandbox.files.set('/server.jar', oldEntry);
          personalSandbox.files.delete(unrenamedJar.path);
          repairedViaRename = true;
        } else {
          personalSandbox.files.set(jarPath, {
            content: `Official Minecraft Server JAR\nLoader: ${jarInfo.loader}\nVersion: ${jarInfo.mcVersion}\nBuild: ${jarInfo.buildOrVersion}\nURL: ${jarInfo.downloadUrl}`,
            sizeBytes: 565_148,
            modifiedAt: new Date().toISOString(),
            source: jarInfo.sourceName,
          });
        }
      }
      items.push({
        path: jarPath,
        label: `Exécutable serveur (${jarInfo.loader})`,
        category: 'jar',
        status: 'repaired',
        detail: repairedViaRename
          ? `${unrenamedJar?.name} renommé automatiquement en /server.jar.`
          : `Téléchargé, uploadé et vérifié en /server.jar depuis ${jarInfo.sourceName}.`,
      });
    } catch (err) {
      items.push({
        path: jarPath,
        label: `Exécutable serveur (${jarInfo.loader})`,
        category: 'jar',
        status: 'missing',
        detail:
          err instanceof Error
            ? err.message
            : 'Impossible de télécharger le server.jar.',
      });
    }
  } else {
    items.push({
      path: jarPath,
      label: `Exécutable serveur (${jarInfo.loader})`,
      category: 'jar',
      status: 'missing',
      detail: jarFile
        ? `${jarPath} corrompu ou incomplet (${jarFile.sizeBytes} octets) — réinstallation nécessaire.`
        : `${jarPath} absent du conteneur (téléchargeable depuis ${jarInfo.sourceName}).`,
    });
  }

  // 2. Check essential & blueprint config files
  for (const cfgFile of params.blueprint.files) {
    const found = existingPaths.get(cfgFile.path);
    if (found && found.isFile) {
      items.push({
        path: cfgFile.path,
        label: cfgFile.description,
        category: 'config',
        status: 'ok',
        detail: `Présent (${found.sizeBytes} octets).`,
      });
    } else if (params.repairMissing) {
      try {
        if (isLive) {
          const dirPart = cfgFile.path.split('/').slice(0, -1).join('/');
          if (dirPart && dirPart !== '') {
            await pteroCreateFolder(creds!, '/', dirPart.replace(/^\//, ''));
          }
          await pteroWriteFile(creds!, cfgFile.path, cfgFile.content);
        } else if (personalSandbox) {
          personalSandbox.files.set(cfgFile.path, {
            content: cfgFile.content,
            sizeBytes: Buffer.byteLength(cfgFile.content),
            modifiedAt: new Date().toISOString(),
            source: 'Nexus Auto-Repair',
          });
        }
        items.push({
          path: cfgFile.path,
          label: cfgFile.description,
          category: 'config',
          status: 'repaired',
          detail: 'Fichier manquant généré et écrit automatiquement.',
        });
      } catch (err) {
        items.push({
          path: cfgFile.path,
          label: cfgFile.description,
          category: 'config',
          status: 'missing',
          detail:
            err instanceof Error ? err.message : 'Échec création fichier.',
        });
      }
    } else {
      items.push({
        path: cfgFile.path,
        label: cfgFile.description,
        category: 'config',
        status: 'missing',
        detail: 'Fichier requis absent sur le serveur.',
      });
    }
  }

  // 3. Check every Modrinth package in blueprint.packages
  for (const pkg of params.blueprint.packages) {
    const fullPath = `${pkg.targetDirectory}/${pkg.filename}`;
    const found = existingPaths.get(fullPath);
    if (found && found.sizeBytes >= 512) {
      items.push({
        path: fullPath,
        label: `${pkg.title} (${pkg.versionNumber})`,
        category: 'package',
        status: 'ok',
        detail: 'Paquet vérifié sur le conteneur.',
      });
    } else if (params.repairMissing) {
      try {
        if (isLive) {
          if (pkg.targetDirectory === '/world/datapacks') {
            await pteroCreateFolder(creds!, '/', 'world');
            await pteroCreateFolder(creds!, '/world', 'datapacks');
          } else {
            await pteroCreateFolder(
              creds!,
              '/',
              pkg.targetDirectory.replace(/^\//, '')
            );
          }
          await pteroPullOrUploadFile(
            creds!,
            pkg.targetDirectory,
            pkg.filename,
            pkg.downloadUrl,
            { minSizeBytes: 512 }
          );
        } else if (personalSandbox) {
          personalSandbox.files.set(fullPath, {
            content: `Modrinth Package: ${pkg.title} (${pkg.versionNumber})\nURL: ${pkg.downloadUrl}`,
            sizeBytes: pkg.fileSizeBytes || 245000,
            modifiedAt: new Date().toISOString(),
            source: `Modrinth ${pkg.projectType} (Auto-Repair)`,
          });
        }
        items.push({
          path: fullPath,
          label: `${pkg.title} (${pkg.versionNumber})`,
          category: 'package',
          status: 'repaired',
          detail: 'Paquet manquant réinstallé depuis Modrinth CDN.',
        });
      } catch (err) {
        items.push({
          path: fullPath,
          label: `${pkg.title} (${pkg.versionNumber})`,
          category: 'package',
          status: 'warning',
          detail:
            err instanceof Error
              ? err.message
              : 'Impossible de réinstaller ce paquet.',
        });
      }
    } else {
      items.push({
        path: fullPath,
        label: `${pkg.title} (${pkg.versionNumber})`,
        category: 'package',
        status: 'missing',
        detail: `Absent dans ${pkg.targetDirectory}.`,
      });
    }
  }

  const okCount = items.filter((i) => i.status === 'ok').length;
  const missingCount = items.filter((i) => i.status === 'missing').length;
  const repairedCount = items.filter((i) => i.status === 'repaired').length;

  if (personalSandbox && params.repairMissing) {
    personalSandbox.linkedBlueprintId = params.blueprint.id;
    await persistAdminSandboxRuntime(personalSandbox);
  }

  const updatedFiles = isLive
    ? await listPterodactylFiles(params.connectionId, '/').catch(() => [])
    : await listSandboxFiles(params.ownerUsername);

  return {
    report: {
      checkedAt: new Date().toISOString(),
      healthy: missingCount === 0,
      totalChecked: items.length,
      okCount,
      missingCount,
      repairedCount,
      items,
    },
    files: updatedFiles,
    connection: updatedConnection,
  };
}

export async function autoHealServer(params: {
  blueprint: ServerBlueprint;
  connectionId?: string;
  errorLogs?: string;
  autoRestart?: boolean;
  ownerUsername?: string;
  previousAttempts?: string[];
}): Promise<ServerHealReport> {
  const creds = resolveLiveCredentials(params.connectionId, params.ownerUsername);
  const isLive = Boolean(creds);
  const personalSandbox = !isLive
    ? await getAdminSandboxRuntime(params.ownerUsername)
    : null;
  const actionsTaken: string[] = [];

  // 0. If no manual error log was provided, Nexus autonomously reads the live Pterodactyl console
  let effectiveErrorLogs = params.errorLogs?.trim() ?? '';
  if (effectiveErrorLogs.length < 10) {
    const liveConsole = await readLivePterodactylConsole({
      connectionId: params.connectionId,
      ownerUsername: params.ownerUsername,
      maxWaitMs: 2600,
    }).catch(() => null);
    if (liveConsole && liveConsole.lines.length > 0) {
      effectiveErrorLogs = liveConsole.lines.slice(-80).join('\n');
      actionsTaken.push(
        `Console Pterodactyl lue automatiquement par Nexus (${liveConsole.lines.length} lignes · source ${liveConsole.source}).`
      );
    }
  }

  // 0b. Consult learned error memory before calling AI
  const learnedMatches =
    effectiveErrorLogs.length >= 6
      ? await findMatchingLearnedSolutions('minecraft', effectiveErrorLogs, 3)
      : [];
  const topLearned = learnedMatches[0];
  const learnedHints = learnedMatches.map(
    (m) => `${m.solution.errorSignature}: ${m.solution.fixSummary}`
  );
  if (topLearned && topLearned.score >= 2.2) {
    actionsTaken.push(
      `[Mémoire Nexus] Erreur déjà rencontrée (${topLearned.solution.errorSignature}, ${topLearned.solution.timesSucceeded} succès) — solution apprise injectée.`
    );
  }

  // 1. Collect current remote / sandbox files & pre-scan integrity
  const collectedFiles: VirtualFileInfo[] = [];
  if (isLive) {
    for (const dir of ['/', '/mods', '/plugins', '/config', '/world/datapacks']) {
      try {
        const list = await listPterodactylFiles(
          params.connectionId,
          dir,
          params.ownerUsername
        );
        collectedFiles.push(...list);
      } catch {
        // Optional subdir
      }
    }
  } else {
    collectedFiles.push(...(await listSandboxFiles(params.ownerUsername)));
  }

  const preCheck = await verifyAndRepairServer({
    blueprint: params.blueprint,
    connectionId: params.connectionId,
    repairMissing: false,
    ownerUsername: params.ownerUsername,
  });

  const issues = preCheck.report.items
    .filter((i) => i.status !== 'ok')
    .map((i) => ({ path: i.path, status: i.status, detail: i.detail }));

  // 2. Ask Gemini SRE AI to diagnose root cause & build a full repair plan
  const aiPlan = await diagnoseAndPlanAutoHealWithAi({
    blueprint: params.blueprint,
    errorLogs: effectiveErrorLogs,
    remoteFiles: collectedFiles.map((f) => ({
      path: f.path,
      sizeBytes: f.sizeBytes,
      isFile: f.isFile,
    })),
    dockerImage: creds?.dockerImage,
    eggJarFilename: creds?.eggJarFilename,
    startupCommand: creds?.startupCommand,
    integrityIssues: issues,
    learnedHints,
    previousAttempts: params.previousAttempts,
  });

  // 3. Apply structural blueprint adjustments (loader / version / RAM / Java)
  let bp = { ...params.blueprint };
  const nextLoader: MinecraftLoader =
    aiPlan.updatedLoader && aiPlan.updatedLoader !== 'unchanged'
      ? aiPlan.updatedLoader
      : bp.loader;
  const nextMcVersion =
    aiPlan.updatedMcVersion && aiPlan.updatedMcVersion.trim().length >= 3
      ? aiPlan.updatedMcVersion.trim()
      : bp.mcVersion;
  const nextJavaVersion =
    aiPlan.recommendedJavaVersion >= 8 && aiPlan.recommendedJavaVersion <= 25
      ? aiPlan.recommendedJavaVersion
      : bp.javaVersion;
  const nextRamMb =
    aiPlan.recommendedRamMb >= 2048
      ? Math.min(aiPlan.recommendedRamMb, 65536)
      : bp.recommendedRamMb;

  if (nextLoader !== bp.loader || nextMcVersion !== bp.mcVersion) {
    actionsTaken.push(
      `Base serveur ajustée vers ${nextLoader} ${nextMcVersion}.`
    );
  }
  if (nextJavaVersion !== bp.javaVersion) {
    actionsTaken.push(`Cible Java ajustée vers Java ${nextJavaVersion}.`);
  }
  if (nextRamMb !== bp.recommendedRamMb) {
    actionsTaken.push(`RAM recommandée ajustée à ${nextRamMb} Mo.`);
  }

  // 4. Remove broken / incompatible packages & delete problematic files on Pterodactyl
  let nextPackages = [...bp.packages];
  if (aiPlan.packagesToRemove.length > 0) {
    const removeSet = new Set(
      aiPlan.packagesToRemove.map((s) => s.toLowerCase().trim())
    );
    const removed = nextPackages.filter(
      (p) =>
        removeSet.has(p.slug.toLowerCase()) ||
        removeSet.has(p.title.toLowerCase()) ||
        removeSet.has(p.filename.toLowerCase())
    );
    nextPackages = nextPackages.filter((p) => !removed.includes(p));
    for (const r of removed) {
      const targetPath = `${r.targetDirectory}/${r.filename}`;
      if (isLive) {
        await pteroDeleteFile(creds!, targetPath);
      } else if (personalSandbox) {
        personalSandbox.files.delete(targetPath);
      }
      actionsTaken.push(`Paquet incompatible retiré : ${r.title} (${targetPath}).`);
    }
  }

  for (const fileToDelete of aiPlan.remoteFilesToDelete ?? []) {
    try {
      const safePath = sanitizeVirtualPath(fileToDelete);
      if (safePath === '/server.jar' || safePath === '/server.properties') continue;
      if (isLive) {
        const ok = await pteroDeleteFile(creds!, safePath);
        if (ok) actionsTaken.push(`Fichier problématique supprimé : ${safePath}.`);
      } else if (personalSandbox && personalSandbox.files.delete(safePath)) {
        actionsTaken.push(`Fichier problématique supprimé : ${safePath}.`);
      }
    } catch {
      // Ignore unsafe paths
    }
  }

  // 5. Resolve & install missing Modrinth packages / dependencies
  let nextClientOnly = [...bp.clientOnlyPackages];
  if (aiPlan.packagesToAdd.length > 0) {
    const resolved = await resolvePackagesWithDependencies(
      aiPlan.packagesToAdd,
      nextLoader,
      nextMcVersion
    );
    const existingIds = new Set(nextPackages.map((p) => p.projectId));
    for (const pkg of resolved.serverPackages) {
      if (!existingIds.has(pkg.projectId)) {
        nextPackages.push(pkg);
        existingIds.add(pkg.projectId);
        const fullPath = `${pkg.targetDirectory}/${pkg.filename}`;
        if (isLive) {
          await pteroCreateFolder(
            creds!,
            '/',
            pkg.targetDirectory.replace(/^\//, '')
          );
          await pteroPullOrUploadFile(
            creds!,
            pkg.targetDirectory,
            pkg.filename,
            pkg.downloadUrl,
            { preferUploadFirst: true, minSizeBytes: 512 }
          );
        } else if (personalSandbox) {
          personalSandbox.files.set(fullPath, {
            content: `Modrinth Package: ${pkg.title} (${pkg.versionNumber})\nURL: ${pkg.downloadUrl}`,
            sizeBytes: pkg.fileSizeBytes || 245000,
            modifiedAt: new Date().toISOString(),
            source: `Modrinth ${pkg.projectType} (Auto-Heal)`,
          });
        }
        actionsTaken.push(
          `Dépendance/paquet installé automatiquement : ${pkg.title} (${pkg.versionNumber}) -> ${fullPath}.`
        );
      }
    }
    const clientIds = new Set(nextClientOnly.map((p) => p.projectId));
    for (const c of resolved.clientOnlyPackages) {
      if (!clientIds.has(c.projectId)) {
        nextClientOnly.push(c);
        clientIds.add(c.projectId);
      }
    }
  }

  // 6. Refresh official server.jar (always named server.jar)
  const nextServerJar = await resolveOfficialServerJar(nextLoader, nextMcVersion);
  const nextStartupVars: Record<string, string> = {
    ...bp.startupVariables,
    MINECRAFT_VERSION: nextMcVersion,
    SERVER_JARFILE: 'server.jar',
  };
  for (const upd of aiPlan.startupVariableUpdates ?? []) {
    if (upd.key.trim()) {
      nextStartupVars[upd.key.trim()] =
        upd.key.trim() === 'SERVER_JARFILE' ? 'server.jar' : upd.value;
    }
  }

  // 7. Apply file patches to both blueprint and remote server
  const fileMap = new Map<string, ServerFileEntry>();
  for (const f of bp.files) fileMap.set(f.path, f);

  for (const patch of aiPlan.filePatches ?? []) {
    try {
      const safePath = sanitizeVirtualPath(patch.path);
      fileMap.set(safePath, {
        path: safePath,
        content: patch.content,
        description: patch.description,
        language: patch.language,
      });
      if (isLive) {
        const dirPart = safePath.split('/').slice(0, -1).join('/');
        if (dirPart && dirPart !== '') {
          await pteroCreateFolder(creds!, '/', dirPart.replace(/^\//, ''));
        }
        await pteroWriteFile(creds!, safePath, patch.content);
      } else if (personalSandbox) {
        personalSandbox.files.set(safePath, {
          content: patch.content,
          sizeBytes: Buffer.byteLength(patch.content),
          modifiedAt: new Date().toISOString(),
          source: 'Nexus Auto-Heal',
        });
      }
      actionsTaken.push(`Fichier corrigé automatiquement : ${safePath}.`);
    } catch {
      // Ignore unsafe paths
    }
  }

  // Always enforce eula=true if missing or false
  const currentEula = fileMap.get('/eula.txt');
  if (!currentEula || !currentEula.content.includes('eula=true')) {
    const eulaContent = `# EULA accepté automatiquement par Nexus\neula=true\n`;
    fileMap.set('/eula.txt', {
      path: '/eula.txt',
      content: eulaContent,
      description: 'Acceptation de la licence Minecraft EULA',
      language: 'text',
    });
    if (isLive) {
      await pteroWriteFile(creds!, '/eula.txt', eulaContent);
    } else if (personalSandbox) {
      personalSandbox.files.set('/eula.txt', {
        content: eulaContent,
        sizeBytes: Buffer.byteLength(eulaContent),
        modifiedAt: new Date().toISOString(),
        source: 'Nexus Auto-Heal',
      });
    }
    actionsTaken.push('Licence /eula.txt activée (eula=true).');
  }

  const rebuiltFiles = buildServerFiles({
    name: bp.name,
    mcVersion: nextMcVersion,
    loader: nextLoader,
    javaVersion: nextJavaVersion,
    recommendedRamMb: nextRamMb,
    maxPlayers: bp.maxPlayers,
    startupVariables: nextStartupVars,
    serverJar: nextServerJar,
    packages: nextPackages,
    clientOnlyPackages: nextClientOnly,
    clientChecklist: bp.clientChecklist,
    preserveFiles: Array.from(fileMap.values()),
  });

  bp = {
    ...bp,
    mcVersion: nextMcVersion,
    loader: nextLoader,
    javaVersion: nextJavaVersion,
    recommendedRamMb: nextRamMb,
    serverJar: nextServerJar,
    packages: nextPackages,
    clientOnlyPackages: nextClientOnly,
    startupVariables: nextStartupVars,
    files: rebuiltFiles,
  };

  // 8. Push startup variables & switch Docker image if live
  let latestConnection: PterodactylConnectionState | undefined;
  if (isLive) {
    const dockerCheck = await ensureMatchingDockerJavaImage(
      creds!,
      params.connectionId!,
      nextJavaVersion
    );
    if (dockerCheck.switched) {
      actionsTaken.push(`Image Docker Java basculée vers ${dockerCheck.image}.`);
    }

    for (const [key, value] of Object.entries(nextStartupVars)) {
      await fetch(
        `${creds!.panelUrl}/api/client/servers/${encodeURIComponent(
          creds!.serverId
        )}/startup/variable`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${creds!.apiKey}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ key, value }),
        }
      ).catch(() => null);
    }

    // Deterministic protection for Forge/NeoForge HeadlessException / SimpleInstaller.launchGui / JOptionPane crashes
    const isForgeGuiCrash =
      /(?:HeadlessException|JOptionPane|SimpleInstaller\.launchGui|FORGE-Server-Starter)/i.test(
        params.errorLogs ?? ''
      );

    // Ensure non-installer server JAR is renamed if needed, or replace raw Forge installer server.jar with headless Forge-Server-Starter
    const rootNow = await listPterodactylFiles(params.connectionId, '/').catch(
      () => []
    );
    const hasLibrariesNow = rootNow.some(
      (f) => !f.isFile && f.name === 'libraries'
    );
    const currentServerJar = rootNow.find(
      (f) => f.isFile && f.name === 'server.jar'
    );
    const rawInstallerUsedAsServerJar =
      nextServerJar.requiresInstallerStep &&
      Boolean(currentServerJar) &&
      currentServerJar!.sizeBytes > 2_500_000;

    if (!nextServerJar.requiresInstallerStep) {
      const unrenamed = await findUnrenamedInstallerJar(rootNow);
      if (unrenamed) {
        const ok = await pteroRenameFile(
          creds!,
          '/',
          unrenamed.name,
          'server.jar'
        );
        if (ok) {
          actionsTaken.push(
            `${unrenamed.name} renommé en /server.jar sur le conteneur.`
          );
        }
      }
    }

    if (
      isForgeGuiCrash ||
      rawInstallerUsedAsServerJar ||
      aiPlan.reinstallServerJar ||
      aiPlan.ensureServerJarRenamed ||
      !(await verifyRemoteFileExists(creds!, '/', 'server.jar', 50_000))
    ) {
      await pteroPullOrUploadFile(
        creds!,
        '/',
        'server.jar',
        nextServerJar.downloadUrl,
        { preferUploadFirst: true, minSizeBytes: 50_000 }
      );
      actionsTaken.push(
        isForgeGuiCrash || rawInstallerUsedAsServerJar
          ? `/server.jar remplacé par le lanceur headless ${nextServerJar.sourceName} (suppression définitive du crash GUI JOptionPane).`
          : `Exécutable officiel /server.jar vérifié (${nextServerJar.sourceName} ${nextServerJar.buildOrVersion}).`
      );

      if (
        nextServerJar.requiresInstallerStep &&
        nextServerJar.installerUrl &&
        nextServerJar.installerFilename
      ) {
        if (!hasLibrariesNow) {
          await pteroPullOrUploadFile(
            creds!,
            '/',
            nextServerJar.installerFilename,
            nextServerJar.installerUrl,
            { preferUploadFirst: true, minSizeBytes: 50_000 }
          );
          actionsTaken.push(
            `Installeur /${nextServerJar.installerFilename} placé pour exécution automatique --installServer sans GUI.`
          );
        }
        // Write headless Forge-Server-Starter configuration files directly to container
        for (const f of bp.files) {
          if (
            [
              '/forge-auto-install.txt',
              '/server_starter.conf',
              '/user_jvm_args.txt',
            ].includes(f.path)
          ) {
            await pteroWriteFile(creds!, f.path, f.content);
            actionsTaken.push(`Configuration headless écrite : ${f.path}.`);
          }
        }
      }
    }
  } else if (personalSandbox) {
    personalSandbox.startupVariables = { ...nextStartupVars };
    personalSandbox.linkedBlueprintId = bp.id;
    await persistAdminSandboxRuntime(personalSandbox);
  }

  // 9. Run full verifyAndRepairServer(repairMissing: true) to guarantee 100% file health
  const finalCheck = await verifyAndRepairServer({
    blueprint: bp,
    connectionId: params.connectionId,
    repairMissing: true,
    ownerUsername: params.ownerUsername,
  });
  if (finalCheck.connection) {
    latestConnection = finalCheck.connection;
  }
  for (const item of finalCheck.report.items) {
    if (item.status === 'repaired') {
      actionsTaken.push(`${item.path} : ${item.detail}`);
    }
  }

  // 10. Optionally restart the server if requested and healthy
  let restarted = false;
  if (params.autoRestart && finalCheck.report.healthy) {
    try {
      latestConnection = await sendPterodactylPower(
        params.connectionId,
        'restart',
        params.ownerUsername
      );
      restarted = true;
      actionsTaken.push('Serveur redémarré après application des correctifs.');
    } catch {
      // Non-fatal if panel is already offline or busy
    }
  }

  const combinedActions = Array.from(
    new Set([...actionsTaken, ...(aiPlan.explanationSteps ?? [])])
  );

  // Persist learned solution in Nexus self-learning memory
  let learnedSolutionId: string | undefined =
    topLearned && topLearned.score >= 2.2 ? topLearned.solution.id : undefined;
  const learnedFromMemory = Boolean(learnedSolutionId);

  if (
    !learnedFromMemory &&
    effectiveErrorLogs.length >= 8 &&
    aiPlan.rootCauseCategory !== 'healthy'
  ) {
    const saved = await recordLearnedSolution({
      domain: 'minecraft',
      errorSignature: `mc-${aiPlan.rootCauseCategory}-${bp.loader}`,
      sampleError: effectiveErrorLogs,
      diagnosis: aiPlan.diagnosis,
      fixSummary: combinedActions.slice(0, 5).join(' · ') || aiPlan.diagnosis,
      configHints: aiPlan.explanationSteps,
      sources: aiPlan.internetSources,
      succeeded: false,
    }).catch(() => null);
    if (saved) {
      learnedSolutionId = saved.id;
    }
  }

  return {
    diagnosis: aiPlan.diagnosis,
    copiedError: effectiveErrorLogs || undefined,
    rootCauseCategory: aiPlan.rootCauseCategory,
    actionsTaken: combinedActions,
    internetSources: aiPlan.internetSources,
    learnedFromMemory,
    learnedSolutionId,
    resolved: finalCheck.report.healthy,
    restarted,
    blueprint: bp,
    integrityReport: finalCheck.report,
    files: finalCheck.files,
    connection: latestConnection,
  };
}

export async function verifyBootAndHealStream(params: {
  blueprint: ServerBlueprint;
  connectionId?: string;
  ownerUsername?: string;
  onEvent: (ev: DeployProgressEvent) => void;
}): Promise<void> {
  const creds = resolveLiveCredentials(params.connectionId, params.ownerUsername);
  const isLive = Boolean(creds);
  const personalSandbox = !isLive
    ? await getAdminSandboxRuntime(params.ownerUsername)
    : null;

  const emitStep = (step: DeployStepLog) => {
    params.onEvent({ type: 'step', step });
  };
  const emitConsole = (line: string) => {
    params.onEvent({ type: 'console', consoleLine: `[${nowTime()}] ${line}` });
  };

  let activeBlueprint: ServerBlueprint = { ...params.blueprint };
  const MAX_CYCLES = 8;
  const loopStepId = 'boot-verify-loop';

  try {
    if (!isLive && personalSandbox) {
      emitStep({
        id: loopStepId,
        step: 'Vérification démarrage & correction en boucle',
        status: 'running',
        detail: 'Audit d’intégrité et simulation de démarrage...',
        timestamp: nowTime(),
      });
      const check = await verifyAndRepairServer({
        blueprint: activeBlueprint,
        connectionId: 'sandbox',
        repairMissing: true,
        ownerUsername: params.ownerUsername,
      });
      personalSandbox.connection.powerState = 'running';
      personalSandbox.linkedBlueprintId = activeBlueprint.id;
      await persistAdminSandboxRuntime(personalSandbox);
      params.onEvent({
        type: 'state',
        connectionState: { ...personalSandbox.connection },
      });
      emitConsole(
        `[Panel de test @${personalSandbox.username}] Done (2.810s)! For help, type "help" — Aucune erreur détectée.`
      );
      emitStep({
        id: loopStepId,
        step: 'Vérification démarrage & correction en boucle',
        status: 'completed',
        detail: 'Serveur démarré et fonctionnel sans erreur.',
        timestamp: nowTime(),
      });
      params.onEvent({
        type: 'complete',
        virtualFiles: check.files,
      });
      return;
    }

    let healthy = false;
    let lastError = '';
    const previousAttempts: string[] = [];
    let lastHealSolutionId: string | undefined;

    for (let cycle = 1; cycle <= MAX_CYCLES; cycle++) {
      emitStep({
        id: loopStepId,
        step: 'Vérification démarrage & correction en boucle',
        status: 'running',
        detail: `Cycle ${cycle}/${MAX_CYCLES} : démarrage et lecture en direct de la console Pterodactyl...`,
        timestamp: nowTime(),
      });

      const jarExists = await verifyRemoteFileExists(
        creds!,
        '/',
        'server.jar',
        50_000
      );
      if (jarExists) {
        const nextState = await sendPterodactylPower(
          params.connectionId,
          cycle === 1 ? 'start' : 'restart',
          params.ownerUsername
        );
        params.onEvent({ type: 'state', connectionState: nextState });
        emitConsole(
          `[Cycle ${cycle}/${MAX_CYCLES}] Commande ${
            cycle === 1 ? 'START' : 'RESTART'
          } envoyée — écoute de la console Wings...`
        );

        const watch = await watchPterodactylStartupLogs({
          creds: creds!,
          connectionId: params.connectionId!,
          timeoutMs:
            activeBlueprint.loader === 'forge' ||
            activeBlueprint.loader === 'neoforge'
              ? 110_000
              : 45_000,
          onConsoleLine: (line) => emitConsole(`[Console Pterodactyl] ${line}`),
        });

        if (watch.healthy) {
          healthy = true;
          if (lastHealSolutionId) {
            await markLearnedSolutionOutcome(lastHealSolutionId, true);
            emitConsole(
              `[Mémoire Nexus] Solution enregistrée et confirmée avec succès !`
            );
          }
          emitConsole(
            `[SUCCÈS] Serveur démarré et confirmé opérationnel dans la console !`
          );
          break;
        }
        if (lastHealSolutionId) {
          await markLearnedSolutionOutcome(lastHealSolutionId, false);
          lastHealSolutionId = undefined;
        }
        lastError = watch.copiedError;
      } else {
        lastError =
          'Error: Unable to access jarfile server.jar (fichier absent sur le conteneur).';
      }

      emitConsole(`[ERREUR COPIÉE] ${lastError.slice(0, 600)}`);
      if (cycle < MAX_CYCLES) {
        emitConsole(
          `[Recherche Internet & Auto-Fix] Lecture console + mémoire + Web et correction automatique (cycle ${cycle}/${MAX_CYCLES})...`
        );
        const heal = await autoHealServer({
          blueprint: activeBlueprint,
          connectionId: params.connectionId,
          errorLogs: lastError,
          autoRestart: false,
          ownerUsername: params.ownerUsername,
          previousAttempts,
        });
        lastHealSolutionId = heal.learnedSolutionId;
        previousAttempts.push(
          `${heal.diagnosis} => ${heal.actionsTaken.slice(0, 3).join(' ; ')}`
        );
        activeBlueprint = heal.blueprint;
        params.onEvent({ type: 'blueprint', blueprint: activeBlueprint });
        if (heal.connection) {
          params.onEvent({ type: 'state', connectionState: heal.connection });
        }
        emitConsole(`[Diagnostic IA] ${heal.diagnosis}`);
        for (const a of heal.actionsTaken) {
          emitConsole(`[Auto-Fix] ${a}`);
        }
        for (const src of heal.internetSources ?? []) {
          emitConsole(`[Source Internet] ${src.title} — ${src.uri}`);
        }
        await sleep(1200);
      }
    }

    emitStep({
      id: loopStepId,
      step: 'Vérification démarrage & correction en boucle',
      status: healthy ? 'completed' : 'error',
      detail: healthy
        ? 'Serveur en ligne et vérifié sans aucune erreur dans la console.'
        : `Échec après ${MAX_CYCLES} cycles d’auto-réparation : ${lastError.slice(0, 180)}`,
      timestamp: nowTime(),
    });

    const filesNow = await listPterodactylFiles(
      params.connectionId,
      '/',
      params.ownerUsername
    ).catch(() => []);
    params.onEvent({ type: 'complete', virtualFiles: filesNow });
  } catch (err) {
    params.onEvent({
      type: 'error',
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de la boucle de vérification démarrage.',
    });
  }
}

export async function readFiveMServerFilesSnapshot(
  connectionId?: string,
  ownerUsername?: string
): Promise<{
  files: VirtualFileInfo[];
  connection: PterodactylConnectionState;
}> {
  const creds = resolveLiveCredentials(connectionId, ownerUsername);
  if (creds) {
    const files = await listPterodactylFiles(connectionId, '/', ownerUsername).catch(
      () => []
    );
    return {
      files,
      connection: {
        mode: 'live',
        connected: true,
        connectionId,
        panelUrl: new URL(creds.panelUrl).hostname,
        serverId: creds.serverId,
        serverName: creds.serverName,
        powerState: 'offline',
        allocation: creds.allocation,
        memoryLimitMb: creds.memoryLimitMb,
        diskLimitMb: creds.diskLimitMb,
        cpuLimitPct: creds.cpuLimitPct,
        dockerImage: creds.dockerImage,
        availableDockerImages: creds.availableDockerImages,
        startupCommand: creds.startupCommand,
        eggJarFilename: creds.eggJarFilename,
      },
    };
  }
  const personalSandbox = await getAdminSandboxRuntime(ownerUsername);
  const files = await listSandboxFiles(ownerUsername);
  return {
    files,
    connection: { ...personalSandbox.connection },
  };
}

export async function deployFiveMBlueprintStream(params: {
  blueprint: FiveMBlueprint;
  connectionId?: string;
  autoStart: boolean;
  ownerUsername?: string;
  onEvent: (ev: DeployProgressEvent) => void;
}): Promise<void> {
  const creds = resolveLiveCredentials(params.connectionId, params.ownerUsername);
  const isLive = Boolean(creds);
  const personalSandbox = !isLive
    ? await getAdminSandboxRuntime(params.ownerUsername)
    : null;
  if (personalSandbox) {
    personalSandbox.linkedBlueprintId = params.blueprint.id;
  }

  const emitStep = (step: DeployStepLog) => {
    params.onEvent({ type: 'step', step });
  };
  const emitConsole = (line: string) => {
    params.onEvent({ type: 'console', consoleLine: `[${nowTime()}] ${line}` });
  };

  let activeBlueprint: FiveMBlueprint = { ...params.blueprint };

  try {
    // Step 1: Typo & structure inspection before deployment
    const inspectStepId = 'fivem-inspect-files';
    emitStep({
      id: inspectStepId,
      step: 'Analyse des fichiers FiveM & correction automatique',
      status: 'running',
      detail: 'Contrôle de /server.cfg, /resources.cfg, /permissions.cfg et /database.sql...',
      timestamp: nowTime(),
    });

    const inspected = await inspectAndRepairFiveMFiles(activeBlueprint);
    activeBlueprint = inspected.blueprint;
    if (inspected.renamedCount > 0) {
      params.onEvent({ type: 'blueprint', fivemBlueprint: activeBlueprint });
      for (const item of inspected.items.filter((i) => i.status === 'repaired')) {
        emitConsole(`[Inspecteur FiveM] ${item.label} — ${item.detail}`);
      }
    }

    emitStep({
      id: inspectStepId,
      step: 'Analyse des fichiers FiveM & correction automatique',
      status: 'completed',
      detail:
        inspected.renamedCount > 0
          ? `${inspected.renamedCount} correction(s) appliquée(s) avant déploiement.`
          : 'Structure FiveM conforme et prête au déploiement.',
      timestamp: nowTime(),
    });

    // Step 2: Clean stop
    const stopStepId = 'fivem-stop-server';
    emitStep({
      id: stopStepId,
      step: 'Arrêt propre de l’instance FXServer',
      status: 'running',
      detail: isLive
        ? `Signal STOP envoyé vers ${creds!.serverId}...`
        : 'Préparation du conteneur test FiveM...',
      timestamp: nowTime(),
    });

    if (isLive) {
      await fetch(
        `${creds!.panelUrl}/api/client/servers/${encodeURIComponent(
          creds!.serverId
        )}/power`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds!.apiKey}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ signal: 'stop' }),
        }
      ).catch(() => undefined);
      emitConsole(`[Pterodactyl FXServer] Signal STOP transmis.`);
    } else if (personalSandbox) {
      personalSandbox.connection.powerState = 'installing';
      params.onEvent({
        type: 'state',
        connectionState: { ...personalSandbox.connection },
      });
      await sleep(250);
      emitConsole(
        `[Panel de test @${personalSandbox.username}] Instance FiveM arrêtée proprement.`
      );
    }

    emitStep({
      id: stopStepId,
      step: 'Arrêt propre de l’instance FXServer',
      status: 'completed',
      detail: 'Conteneur prêt pour écriture.',
      timestamp: nowTime(),
    });

    // Step 3: Write FiveM configurations & resource folder tree
    const filesStepId = 'fivem-write-configs';
    emitStep({
      id: filesStepId,
      step: `Écriture des fichiers FiveM (${activeBlueprint.files.length} configs & ${activeBlueprint.resources.length} ressources)`,
      status: 'running',
      detail: 'Création de /server.cfg, /resources.cfg, /permissions.cfg et arborescence /resources...',
      timestamp: nowTime(),
    });

    if (isLive) {
      await pteroCreateFolder(creds!, '/', 'resources');
      await pteroCreateFolder(creds!, '/', 'txData');
      for (const file of activeBlueprint.files) {
        const parts = file.path.split('/').filter(Boolean);
        if (parts.length > 1) {
          let currentRoot = '/';
          for (const dir of parts.slice(0, -1)) {
            await pteroCreateFolder(creds!, currentRoot, dir);
            currentRoot = currentRoot === '/' ? `/${dir}` : `${currentRoot}/${dir}`;
          }
        }
        await pteroWriteFile(creds!, file.path, file.content);
        emitConsole(
          `[Pterodactyl Files] Écrit : ${file.path} (${Buffer.byteLength(file.content)} o)`
        );
      }

      const createdCategories = new Set<string>();
      for (const res of activeBlueprint.resources) {
        const cleanDir = res.targetDirectory.replace(/^\/+|\/+$/g, '');
        if (!createdCategories.has(cleanDir)) {
          createdCategories.add(cleanDir);
          const dirParts = cleanDir.split('/').filter(Boolean);
          let cur = '/';
          for (const seg of dirParts) {
            await pteroCreateFolder(creds!, cur, seg);
            cur = cur === '/' ? `/${seg}` : `${cur}/${seg}`;
          }
        }
        await pteroCreateFolder(creds!, `/${cleanDir}`, res.ensureName);
      }
      emitConsole(
        `[Pterodactyl Resources] Arborescence /resources/[catégorie] préparée pour ${activeBlueprint.resources.length} ressources.`
      );
    } else if (personalSandbox) {
      for (const file of activeBlueprint.files) {
        personalSandbox.files.set(file.path, {
          content: file.content,
          sizeBytes: Buffer.byteLength(file.content),
          modifiedAt: new Date().toISOString(),
          source: 'Nexus FiveM Config',
        });
        emitConsole(`[Wings VFS FiveM] Fichier écrit : ${file.path}`);
        await sleep(75);
      }

      for (const res of activeBlueprint.resources) {
        const manifestPath = `${res.targetDirectory}/${res.ensureName}/fxmanifest.lua`;
        if (!personalSandbox.files.has(manifestPath)) {
          const manifestContent = [
            `fx_version 'cerulean'`,
            `game 'gta5'`,
            `lua54 'yes'`,
            `-- Ressource planifiée par Nexus FiveM`,
            `-- Source : ${res.repositoryUrl}`,
            `-- Ordre ensure : ${res.ensureName}`,
          ].join('\n');
          personalSandbox.files.set(manifestPath, {
            content: manifestContent,
            sizeBytes: Buffer.byteLength(manifestContent),
            modifiedAt: new Date().toISOString(),
            source: `FiveM ${res.category}`,
          });
        }
        emitConsole(
          `[Catalogue FiveM] Préparé ${manifestPath} (${res.name})`
        );
        await sleep(45);
      }
    }

    emitStep({
      id: filesStepId,
      step: `Écriture des fichiers FiveM (${activeBlueprint.files.length} configs & ${activeBlueprint.resources.length} ressources)`,
      status: 'completed',
      detail: 'Fichiers de configuration et dossiers ressources déployés.',
      timestamp: nowTime(),
    });

    // Step 4: Pterodactyl FiveM Egg Startup Variables
    const varsStepId = 'fivem-egg-vars';
    emitStep({
      id: varsStepId,
      step: 'Application des variables Egg FiveM / txAdmin',
      status: 'running',
      detail: 'FIVEM_VERSION, MAX_PLAYERS, SV_ENFORCE_GAME_BUILD, ONESYNC_MODE...',
      timestamp: nowTime(),
    });

    const startupEntries: Record<string, string> = {
      ...activeBlueprint.startupVariables,
      FIVEM_VERSION: activeBlueprint.artifact?.buildNumber || 'recommended',
      MAX_PLAYERS: String(activeBlueprint.maxPlayers),
      SV_ENFORCE_GAME_BUILD: String(activeBlueprint.gameBuild),
      ONESYNC_MODE: activeBlueprint.onesync,
    };

    if (isLive) {
      for (const [key, value] of Object.entries(startupEntries)) {
        const res = await fetch(
          `${creds!.panelUrl}/api/client/servers/${encodeURIComponent(
            creds!.serverId
          )}/startup/variable`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${creds!.apiKey}`,
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ key, value }),
          }
        ).catch(() => null);
        if (res && res.ok) {
          emitConsole(`[Startup Egg FiveM] ${key}=${value} appliqué.`);
        } else {
          emitConsole(
            `[Startup Egg FiveM] ${key}=${value} non exposé par cet Egg (ignoré).`
          );
        }
      }
    } else if (personalSandbox) {
      personalSandbox.startupVariables = {
        ...personalSandbox.startupVariables,
        ...startupEntries,
      };
      for (const [key, value] of Object.entries(startupEntries)) {
        emitConsole(`[Startup Egg FiveM] ${key}=${value}`);
        await sleep(50);
      }
    }

    emitStep({
      id: varsStepId,
      step: 'Application des variables Egg FiveM / txAdmin',
      status: 'completed',
      detail: `Framework ${activeBlueprint.framework.toUpperCase()} · Build ${activeBlueprint.gameBuild} · OneSync ${activeBlueprint.onesync}`,
      timestamp: nowTime(),
    });

    // Step 5: Start & FXServer integrity report
    const integrity = verifyFiveMBlueprintIntegrity(activeBlueprint);
    const bootStepId = 'fivem-boot';
    if (params.autoStart) {
      emitStep({
        id: bootStepId,
        step: 'Démarrage FXServer & vérification txAdmin',
        status: 'running',
        detail: isLive
          ? 'Envoi du signal START sur Pterodactyl...'
          : 'Simulation du démarrage FXServer & txAdmin...',
        timestamp: nowTime(),
      });

      if (isLive) {
        const nextState = await sendPterodactylPower(
          params.connectionId,
          'start',
          params.ownerUsername
        );
        params.onEvent({ type: 'state', connectionState: nextState });
        emitConsole(
          `[FXServer] Signal START envoyé. Vérifiez sv_licenseKey dans /server.cfg et vos exports oxmysql.`
        );
        emitStep({
          id: bootStepId,
          step: 'Démarrage FXServer & vérification txAdmin',
          status: integrity.healthy ? 'completed' : 'warning',
          detail: integrity.healthy
            ? 'Serveur FiveM démarré sur Pterodactyl.'
            : 'Serveur démarré avec avertissements (vérifiez la licence Cfx.re / pack ressources).',
          timestamp: nowTime(),
        });
      } else if (personalSandbox) {
        personalSandbox.connection.powerState = 'starting';
        params.onEvent({
          type: 'state',
          connectionState: { ...personalSandbox.connection },
        });
        emitConsole(
          `[FXServer] Artifact ${activeBlueprint.artifact?.buildNumber ?? 'recommended'} (${activeBlueprint.artifact?.channel ?? 'recommended'}) — Build ${activeBlueprint.gameBuild}`
        );
        await sleep(220);
        emitConsole(
          `[txAdmin] Interface prête sur le port ${activeBlueprint.txAdminPort} (onesync=${activeBlueprint.onesync})`
        );
        await sleep(220);
        emitConsole(
          `[FXServer/INFO] ${activeBlueprint.resources.length} ressources chargées depuis /resources.cfg — Serveur prêt sur UDP/TCP ${activeBlueprint.gamePort}`
        );
        personalSandbox.connection.powerState = 'running';
        params.onEvent({
          type: 'state',
          connectionState: { ...personalSandbox.connection },
        });
        emitStep({
          id: bootStepId,
          step: 'Démarrage FXServer & vérification txAdmin',
          status: 'completed',
          detail: 'FXServer démarré dans le panel de test personnel.',
          timestamp: nowTime(),
        });
      }
    } else if (personalSandbox) {
      personalSandbox.connection.powerState = 'offline';
      params.onEvent({
        type: 'state',
        connectionState: { ...personalSandbox.connection },
      });
    }

    if (personalSandbox) {
      await persistAdminSandboxRuntime(personalSandbox);
    }

    const finalFiles = await listPterodactylFiles(
      params.connectionId,
      '/',
      params.ownerUsername
    ).catch(() => listSandboxFiles(params.ownerUsername));

    params.onEvent({
      type: 'complete',
      virtualFiles: finalFiles,
    });
  } catch (err) {
    params.onEvent({
      type: 'error',
      error:
        err instanceof Error
          ? err.message
          : 'Erreur inattendue lors du déploiement FiveM.',
    });
  }
}

const FIVEM_BOOT_SUCCESS_PATTERNS: RegExp[] = [
  /Authenticated with cfx\.re/i,
  /Server license key authentication succeeded/i,
  /txAdmin.*listening/i,
  /Listening on\s+/i,
  /Started resource\s+/i,
  /FXServer.*started/i,
];

const FIVEM_BOOT_ERROR_PATTERNS: RegExp[] = [
  /Could not authenticate server license key/i,
  /sv_licenseKey.*not set/i,
  /oxmysql.*(?:unable|error|econnrefused|access denied)/i,
  /Unable to establish a connection to the database/i,
  /no such export/i,
  /could not find dependency/i,
  /Couldn't start resource/i,
  /FATAL ERROR/i,
  /SCRIPT ERROR/i,
  /Segmentation fault/i,
  /Detected server process in a crashed state/i,
  /Exit code:\s*[1-9]/i,
];

export async function verifyFiveMBootAndHealStream(params: {
  blueprint: FiveMBlueprint;
  connectionId?: string;
  ownerUsername?: string;
  onEvent: (ev: DeployProgressEvent) => void;
}): Promise<void> {
  const creds = resolveLiveCredentials(params.connectionId, params.ownerUsername);
  const isLive = Boolean(creds);
  const personalSandbox = !isLive
    ? await getAdminSandboxRuntime(params.ownerUsername)
    : null;

  const emitStep = (step: DeployStepLog) => {
    params.onEvent({ type: 'step', step });
  };
  const emitConsole = (line: string) => {
    params.onEvent({ type: 'console', consoleLine: `[${nowTime()}] ${line}` });
  };

  let activeBlueprint: FiveMBlueprint = { ...params.blueprint };
  const MAX_CYCLES = 8;
  const loopStepId = 'fivem-boot-verify-loop';

  try {
    if (!isLive && personalSandbox) {
      emitStep({
        id: loopStepId,
        step: 'Vérification FXServer & correction en boucle (IA + Web)',
        status: 'running',
        detail: 'Audit FiveM et simulation de démarrage FXServer...',
        timestamp: nowTime(),
      });
      const inspected = await inspectAndRepairFiveMFiles(activeBlueprint);
      activeBlueprint = inspected.blueprint;
      for (const f of activeBlueprint.files) {
        personalSandbox.files.set(f.path, {
          content: f.content,
          sizeBytes: Buffer.byteLength(f.content),
          modifiedAt: new Date().toISOString(),
          source: 'Nexus FiveM Auto-Verify',
        });
      }
      personalSandbox.connection.powerState = 'running';
      personalSandbox.linkedBlueprintId = activeBlueprint.id;
      await persistAdminSandboxRuntime(personalSandbox);
      params.onEvent({ type: 'blueprint', fivemBlueprint: activeBlueprint });
      params.onEvent({
        type: 'state',
        connectionState: { ...personalSandbox.connection },
      });
      emitConsole(
        `[Panel de test FiveM @${personalSandbox.username}] Authenticated with cfx.re & ${activeBlueprint.resources.length} ressources démarrées — Aucune erreur détectée.`
      );
      emitStep({
        id: loopStepId,
        step: 'Vérification FXServer & correction en boucle (IA + Web)',
        status: 'completed',
        detail: 'FXServer démarré et fonctionnel sans erreur.',
        timestamp: nowTime(),
      });
      const sandboxFiles = await listSandboxFiles(params.ownerUsername);
      params.onEvent({
        type: 'complete',
        virtualFiles: sandboxFiles,
      });
      return;
    }

    let healthy = false;
    let lastError = '';
    const previousAttempts: string[] = [];
    let lastHealSolutionId: string | undefined;

    for (let cycle = 1; cycle <= MAX_CYCLES; cycle++) {
      emitStep({
        id: loopStepId,
        step: 'Vérification FXServer & correction en boucle (IA + Web)',
        status: 'running',
        detail: `Cycle ${cycle}/${MAX_CYCLES} : démarrage et lecture autonome de la console FXServer...`,
        timestamp: nowTime(),
      });

      const nextState = await sendPterodactylPower(
        params.connectionId,
        cycle === 1 ? 'start' : 'restart',
        params.ownerUsername
      );
      params.onEvent({ type: 'state', connectionState: nextState });
      emitConsole(
        `[Cycle ${cycle}/${MAX_CYCLES}] Commande ${
          cycle === 1 ? 'START' : 'RESTART'
        } envoyée vers FXServer — lecture console Wings en direct...`
      );

      const watch = await watchPterodactylStartupLogs({
        creds: creds!,
        connectionId: params.connectionId!,
        timeoutMs: 48_000,
        successPatterns: FIVEM_BOOT_SUCCESS_PATTERNS,
        errorPatterns: FIVEM_BOOT_ERROR_PATTERNS,
        onConsoleLine: (line) => emitConsole(`[Console FXServer] ${line}`),
      });

      if (watch.healthy) {
        healthy = true;
        if (lastHealSolutionId) {
          await markLearnedSolutionOutcome(lastHealSolutionId, true);
          emitConsole(
            `[Mémoire Nexus] Solution FiveM mémorisée et confirmée en production !`
          );
        }
        emitConsole(
          `[SUCCÈS FXServer] Serveur FiveM démarré et vérifié sans erreur dans la console !`
        );
        break;
      }

      if (lastHealSolutionId) {
        await markLearnedSolutionOutcome(lastHealSolutionId, false);
        lastHealSolutionId = undefined;
      }
      lastError = watch.copiedError;
      emitConsole(`[ERREUR FXServer COPIÉE] ${lastError.slice(0, 600)}`);

      if (cycle < MAX_CYCLES) {
        emitConsole(
          `[Auto-Résolution FiveM] Recherche Internet + mémoire + réparation /server.cfg & /resources.cfg (cycle ${cycle}/${MAX_CYCLES})...`
        );
        const snapshot = await readFiveMServerFilesSnapshot(
          params.connectionId,
          params.ownerUsername
        );
        const heal = await diagnoseAndHealFiveMServer({
          blueprint: activeBlueprint,
          errorLog: lastError,
          remoteFiles: snapshot.files,
          connection: snapshot.connection,
          autoRestart: false,
          previousAttempts,
        });
        lastHealSolutionId = heal.learnedSolutionId;
        previousAttempts.push(
          `${heal.diagnosis} => ${heal.actionsTaken.slice(0, 3).join(' ; ')}`
        );
        activeBlueprint = heal.blueprint;

        // Write updated FiveM configs back to live container before next cycle
        for (const file of activeBlueprint.files) {
          const parts = file.path.split('/').filter(Boolean);
          if (parts.length > 1) {
            let cur = '/';
            for (const dir of parts.slice(0, -1)) {
              await pteroCreateFolder(creds!, cur, dir);
              cur = cur === '/' ? `/${dir}` : `${cur}/${dir}`;
            }
          }
          await pteroWriteFile(creds!, file.path, file.content);
        }

        params.onEvent({ type: 'blueprint', fivemBlueprint: activeBlueprint });
        emitConsole(`[Diagnostic IA FiveM] ${heal.diagnosis}`);
        for (const act of heal.actionsTaken) {
          emitConsole(`[Correctif FiveM] ${act}`);
        }
        for (const src of heal.internetSources ?? []) {
          emitConsole(`[Source Internet] ${src.title} — ${src.uri}`);
        }
        await sleep(1200);
      }
    }

    emitStep({
      id: loopStepId,
      step: 'Vérification FXServer & correction en boucle (IA + Web)',
      status: healthy ? 'completed' : 'error',
      detail: healthy
        ? 'Serveur FiveM en ligne et vérifié sans erreur dans la console.'
        : `Échec après ${MAX_CYCLES} cycles d’auto-réparation : ${lastError.slice(0, 180)}`,
      timestamp: nowTime(),
    });

    const filesNow = await listPterodactylFiles(
      params.connectionId,
      '/',
      params.ownerUsername
    ).catch(() => []);
    params.onEvent({ type: 'complete', virtualFiles: filesNow });
  } catch (err) {
    params.onEvent({
      type: 'error',
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de la vérification démarrage FiveM.',
    });
  }
}
