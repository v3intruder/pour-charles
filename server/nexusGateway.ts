import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  NexusApiScope,
  NexusGatewayEvent,
  NexusIntegration,
} from '../src/types/craftpilot.ts';
import { runGeneralAiAssistant } from './geminiArchitect.ts';
import { verifyBearerSecret } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const INTEGRATIONS_FILE = path.join(DATA_DIR, 'nexus-integrations.json');
const EVENTS_FILE = path.join(DATA_DIR, 'nexus-events.json');

interface StoredIntegration extends NexusIntegration {
  keyHash: string;
}

const VALID_SCOPES: NexusApiScope[] = [
  'vps:provision',
  'servers:manage',
  'support:assist',
  'events:write',
  '*',
];

function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

function toPublicIntegration(item: StoredIntegration): NexusIntegration {
  return {
    id: item.id,
    name: item.name,
    allowedOrigin: item.allowedOrigin,
    scopes: item.scopes,
    keyPrefix: item.keyPrefix,
    createdAt: item.createdAt,
    lastUsedAt: item.lastUsedAt,
  };
}

export function normalizeAllowedOrigin(rawOrigin: string): string {
  const trimmed = rawOrigin.trim();
  if (!trimmed) {
    throw new Error(
      'Indiquez un domaine ou une URL d’origine valide (ex: https://monsite.fr).'
    );
  }
  if (trimmed === '*') {
    throw new Error(
      'Le domaine générique "*" est interdit par sécurité. Indiquez un domaine précis.'
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(
      trimmed.startsWith('http://') || trimmed.startsWith('https://')
        ? trimmed
        : `https://${trimmed}`
    );
  } catch {
    throw new Error('URL de domaine invalide.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Seuls HTTP et HTTPS sont autorisés.');
  }
  return parsed.origin;
}

async function readStoredIntegrations(): Promise<StoredIntegration[]> {
  try {
    const raw = await fs.readFile(INTEGRATIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoredIntegration[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeStoredIntegrations(
  list: StoredIntegration[]
): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  await fs.writeFile(INTEGRATIONS_FILE, JSON.stringify(list, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

export async function listIntegrations(): Promise<NexusIntegration[]> {
  const list = await readStoredIntegrations();
  return list.map(toPublicIntegration);
}

export async function createIntegration(params: {
  name: string;
  allowedOrigin: string;
  scopes: NexusApiScope[];
}): Promise<{ integration: NexusIntegration; apiKey: string }> {
  const name = String(params.name ?? '').trim().slice(0, 80);
  if (name.length < 2) {
    throw new Error('Donnez un nom clair à cette connexion (ex: Site Principal).');
  }
  const allowedOrigin = normalizeAllowedOrigin(params.allowedOrigin);
  const scopes = Array.from(
    new Set(
      (params.scopes ?? []).filter((s): s is NexusApiScope =>
        VALID_SCOPES.includes(s)
      )
    )
  );
  if (scopes.length === 0) {
    throw new Error('Sélectionnez au moins une permission API.');
  }

  const rawKey = `nx_live_${crypto.randomBytes(24).toString('hex')}`;
  const stored: StoredIntegration = {
    id: `int-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    name,
    allowedOrigin,
    scopes,
    keyPrefix: rawKey.slice(0, 14),
    keyHash: hashApiKey(rawKey),
    createdAt: new Date().toISOString(),
  };

  const existing = await readStoredIntegrations();
  existing.unshift(stored);
  await writeStoredIntegrations(existing.slice(0, 50));

  return {
    integration: toPublicIntegration(stored),
    apiKey: rawKey,
  };
}

export async function revokeIntegration(id: string): Promise<void> {
  const existing = await readStoredIntegrations();
  const next = existing.filter((item) => item.id !== id);
  await writeStoredIntegrations(next);
}

export async function resolveAllowedCorsOrigin(
  requestOrigin: string | undefined
): Promise<string | null> {
  if (!requestOrigin) return null;
  let normalized: string;
  try {
    normalized = new URL(requestOrigin).origin;
  } catch {
    return null;
  }

  const envOrigins = (process.env.NEXUS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const raw of envOrigins) {
    try {
      if (new URL(raw).origin === normalized) {
        return normalized;
      }
    } catch {
      // Ignore malformed env origin
    }
  }

  const integrations = await readStoredIntegrations();
  if (integrations.some((i) => i.allowedOrigin === normalized)) {
    return normalized;
  }

  return null;
}

export async function verifyGatewayAuthorization(params: {
  authHeader: string | undefined;
  requiredScope?: NexusApiScope;
}): Promise<{ authorized: boolean; integrationName: string; allowedOrigin: string }> {
  const authHeader = params.authHeader;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { authorized: false, integrationName: '', allowedOrigin: '' };
  }

  const envKey = process.env.NEXUS_PROVISION_API_KEY?.trim();
  if (envKey && verifyBearerSecret(authHeader, envKey)) {
    return {
      authorized: true,
      integrationName: 'Clé Principale Environnement',
      allowedOrigin: 'env',
    };
  }

  const rawToken = authHeader.slice('Bearer '.length).trim();
  const tokenHash = hashApiKey(rawToken);
  const integrations = await readStoredIntegrations();

  for (const item of integrations) {
    const a = Buffer.from(tokenHash, 'utf8');
    const b = Buffer.from(item.keyHash, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      const hasScope =
        !params.requiredScope ||
        item.scopes.includes('*') ||
        item.scopes.includes(params.requiredScope);
      if (!hasScope) {
        return { authorized: false, integrationName: item.name, allowedOrigin: '' };
      }
      item.lastUsedAt = new Date().toISOString();
      await writeStoredIntegrations(integrations).catch(() => undefined);
      return {
        authorized: true,
        integrationName: item.name,
        allowedOrigin: item.allowedOrigin,
      };
    }
  }

  return { authorized: false, integrationName: '', allowedOrigin: '' };
}

export async function listGatewayEvents(): Promise<NexusGatewayEvent[]> {
  try {
    const raw = await fs.readFile(EVENTS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as NexusGatewayEvent[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function recordGatewayEvent(
  event: Omit<NexusGatewayEvent, 'id' | 'timestamp'>
): Promise<NexusGatewayEvent> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const existing = await listGatewayEvents();
  const entry: NexusGatewayEvent = {
    ...event,
    id: `evt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
  };
  const next = [entry, ...existing].slice(0, 80);
  await fs.writeFile(EVENTS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return entry;
}

export async function clearGatewayEvents(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(EVENTS_FILE, '[]', 'utf8');
}

export async function handleGatewayHelpRequest(params: {
  integrationName: string;
  sourceDomain: string;
  summary: string;
  errorLogs?: string;
  context?: Record<string, unknown>;
}) {
  const summary = String(params.summary ?? '').trim();
  if (summary.length < 4) {
    throw new Error("Décrivez le problème ou la question envoyée à Nexus.");
  }

  const promptParts = [
    `Source / Domaine appelant : ${params.sourceDomain}`,
    `Problème ou demande : ${summary}`,
  ];
  if (params.errorLogs) {
    promptParts.push(
      `Logs / Erreur technique :\n${String(params.errorLogs).slice(0, 6000)}`
    );
  }
  if (params.context && Object.keys(params.context).length > 0) {
    promptParts.push(
      `Contexte JSON envoyé par le site :\n${JSON.stringify(params.context, null, 2).slice(0, 3000)}`
    );
  }

  const aiResult = await runGeneralAiAssistant({
    prompt: promptParts.join('\n\n'),
    mode: 'diagnostic',
    activeBlueprint: null,
  });

  const recorded = await recordGatewayEvent({
    integrationName: params.integrationName,
    sourceDomain: params.sourceDomain,
    eventType: 'help_request',
    summary: summary.slice(0, 200),
    status: aiResult.aiUnavailable ? 'pending' : 'resolved',
    responseSummary: aiResult.answer,
    artifacts: aiResult.artifacts,
    sources: aiResult.sources,
  });

  return {
    eventId: recorded.id,
    aiUnavailable: Boolean(aiResult.aiUnavailable),
    answer: aiResult.answer,
    artifacts: aiResult.artifacts,
    sources: aiResult.sources,
  };
}
