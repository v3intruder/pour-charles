import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

const ALLOWED_MODRINTH_HOSTS = new Set([
  'api.modrinth.com',
  'cdn.modrinth.com',
  'modrinth.com',
]);

const ALLOWED_SERVER_JAR_HOSTS = new Set([
  'api.papermc.io',
  'fill-data.papermc.io',
  'api.purpurmc.org',
  'meta.fabricmc.net',
  'maven.fabricmc.net',
  'maven.neoforged.net',
  'files.minecraftforge.net',
  'maven.minecraftforge.net',
  'piston-meta.mojang.com',
  'piston-data.mojang.com',
  'launchermeta.mojang.com',
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

function isPrivateOrLoopbackIPv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
    return true;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateOrLoopbackIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('fe80:')) return true;
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice('::ffff:'.length);
    if (net.isIPv4(v4)) {
      return isPrivateOrLoopbackIPv4(v4);
    }
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    return isPrivateOrLoopbackIPv4(ip);
  }
  if (net.isIPv6(ip)) {
    return isPrivateOrLoopbackIPv6(ip);
  }
  return true;
}

export async function validateExternalPanelUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("L'URL du panel Pterodactyl est invalide.");
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Seuls les protocoles HTTP et HTTPS sont autorisés.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Les adresses locales ou internes ne sont pas autorisées.');
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      throw new Error('Les adresses IP privées ou de boucle locale sont bloquées.');
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      throw new Error("Impossible de résoudre le nom de domaine du panel.");
    }
    for (const record of records) {
      if (isBlockedIpAddress(record.address)) {
        throw new Error(
          'Ce domaine pointe vers une adresse réseau privée non autorisée.'
        );
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('adresse réseau privée')) {
      throw err;
    }
    throw new Error("Impossible de vérifier l'hôte du panel Pterodactyl.");
  }

  return parsed;
}

export function validateModrinthUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('URL Modrinth non sécurisée.');
  }
  if (!ALLOWED_MODRINTH_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Hôte non autorisé pour téléchargement : ${parsed.hostname}`);
  }
  return parsed;
}

export function validateExternalDownloadUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('URL de téléchargement non sécurisée (HTTPS requis).');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_MODRINTH_HOSTS.has(host) && !ALLOWED_SERVER_JAR_HOSTS.has(host)) {
    throw new Error(`Hôte de téléchargement non autorisé : ${host}`);
  }
  return parsed;
}

export function sanitizeVirtualPath(rawPath: string): string {
  const cleaned = rawPath.replace(/\\/g, '/').trim();
  const segments = cleaned.split('/').filter((seg) => seg.length > 0 && seg !== '.');
  if (segments.some((seg) => seg === '..')) {
    throw new Error('Chemin de fichier non autorisé.');
  }
  return `/${segments.join('/')}`;
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function generateSessionId(): string {
  return crypto.randomBytes(24).toString('hex');
}

export async function validateVpsTargetHost(
  rawHost: string,
  options?: { allowTestPlaceholder?: boolean }
): Promise<string> {
  const host = rawHost.trim().toLowerCase();
  if (!host || host.length > 253) {
    throw new Error("L'adresse IP ou le nom d'hôte du VPS est invalide.");
  }
  if (/[\s/\\;|&$`'"<>]/.test(host)) {
    throw new Error("Caractères non autorisés dans l'adresse du VPS.");
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Les adresses locales ou internes ne sont pas autorisées.');
  }

  if (net.isIP(host) !== 0) {
    if (isBlockedIpAddress(host)) {
      throw new Error(
        'Les adresses IP privées, réservées ou de boucle locale sont bloquées.'
      );
    }
    return host;
  }

  if (!/^[a-z0-9.-]+$/.test(host)) {
    throw new Error("Nom d'hôte VPS invalide.");
  }

  if (options?.allowTestPlaceholder) {
    return host;
  }

  const records = await dns.lookup(host, { all: true }).catch(() => null);
  if (!records || records.length === 0) {
    throw new Error("Impossible de résoudre le nom d'hôte du VPS.");
  }
  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw new Error(
        "Ce nom d'hôte pointe vers une adresse réseau privée non autorisée."
      );
    }
  }
  return host;
}

export function verifyBearerSecret(
  authHeader: string | undefined,
  expectedSecret: string
): boolean {
  if (!authHeader || !expectedSecret) return false;
  const prefix = 'Bearer ';
  if (!authHeader.startsWith(prefix)) return false;
  const provided = authHeader.slice(prefix.length).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expectedSecret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isValidResourceId(rawId: unknown): boolean {
  if (typeof rawId !== 'string') return false;
  const trimmed = rawId.trim();
  if (!trimmed || trimmed.length > 120) return false;
  if (trimmed === '.' || trimmed === '..' || trimmed.includes('..')) {
    return false;
  }
  return /^[a-zA-Z0-9._-]+$/.test(trimmed);
}

const WEAK_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '12345678',
  '123456789',
  '1234567890',
  'admin123',
  'admin1234',
  'adminadmin',
  'administrator',
  'qwertyui',
  'qwerty123',
  'azertyui',
  'azerty123',
  'letmein1',
  'welcome1',
  'nexus123',
  'nexusadmin',
  'changeme',
  'motdepasse',
]);

export function validateStrongPassword(
  password: string,
  username?: string
): string | null {
  if (!password || password.length < 8) {
    return 'Le mot de passe doit contenir au moins 8 caractères.';
  }
  if (password.length > 128) {
    return 'Le mot de passe ne doit pas dépasser 128 caractères.';
  }
  const lower = password.toLowerCase().trim();
  if (WEAK_PASSWORDS.has(lower)) {
    return 'Ce mot de passe est trop courant ou prévisible. Choisissez une phrase secrète plus robuste.';
  }
  if (/^(.)\1+$/.test(password)) {
    return 'Le mot de passe ne peut pas être composé d’un seul caractère répété.';
  }
  if (username && username.trim().length >= 2) {
    const cleanUser = username.trim().toLowerCase();
    if (lower === cleanUser || lower === `${cleanUser}123`) {
      return 'Le mot de passe ne doit pas être identique au nom d’utilisateur.';
    }
  }
  return null;
}

export interface RateLimiterBucket {
  count: number;
  resetAt: number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export class SlidingRateLimiter {
  private readonly buckets = new Map<string, RateLimiterBucket>();
  private readonly windowMs: number;
  private readonly maxAttempts: number;
  private readonly maxEntries: number;

  constructor(options: {
    windowMs: number;
    maxAttempts: number;
    maxEntries?: number;
  }) {
    this.windowMs = options.windowMs;
    this.maxAttempts = options.maxAttempts;
    this.maxEntries = options.maxEntries ?? 5000;
  }

  private prune(now: number): void {
    if (this.buckets.size < this.maxEntries) return;
    for (const [key, bucket] of this.buckets.entries()) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
      }
    }
    if (this.buckets.size >= this.maxEntries) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }
  }

  consume(key: string): RateLimitCheckResult {
    const now = Date.now();
    this.prune(now);
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, this.maxAttempts - 1),
        retryAfterSec: Math.ceil(this.windowMs / 1000),
      };
    }

    existing.count += 1;
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    if (existing.count > this.maxAttempts) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec,
      };
    }
    return {
      allowed: true,
      remaining: Math.max(0, this.maxAttempts - existing.count),
      retryAfterSec,
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }
}

export async function validatePteroWebSocketUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL WebSocket Pterodactyl invalide.');
  }
  if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') {
    throw new Error('Protocole WebSocket non autorisé.');
  }
  const httpEquivalent = `${parsed.protocol === 'wss:' ? 'https:' : 'http:'}//${parsed.host}${parsed.pathname}`;
  await validateExternalPanelUrl(httpEquivalent);
  return parsed;
}

export async function safeFetchVerifiedExternalUrl(
  rawUrl: string,
  validator: (url: string) => URL | Promise<URL>,
  options?: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxRedirects?: number;
    maxBytes?: number;
  }
): Promise<{ response: Response; finalUrl: string; buffer: Buffer }> {
  const maxRedirects = options?.maxRedirects ?? 4;
  const timeoutMs = options?.timeoutMs ?? 25_000;
  const maxBytes = options?.maxBytes ?? 150 * 1024 * 1024; // 150 MB safety cap

  let currentUrl = (await validator(rawUrl)).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const res = await fetch(currentUrl, {
        headers: options?.headers,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error('Redirection HTTP sans cible valide.');
        }
        const resolvedNext = new URL(location, currentUrl).toString();
        currentUrl = (await validator(resolvedNext)).toString();
        continue;
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const contentLengthHeader = res.headers.get('content-length');
      if (contentLengthHeader) {
        const declaredSize = Number.parseInt(contentLengthHeader, 10);
        if (!Number.isNaN(declaredSize) && declaredSize > maxBytes) {
          throw new Error('Fichier distant trop volumineux.');
        }
      }

      const arrayBuf = await res.arrayBuffer();
      if (arrayBuf.byteLength > maxBytes) {
        throw new Error('Fichier distant au-delà de la limite de taille autorisée.');
      }

      return {
        response: res,
        finalUrl: currentUrl,
        buffer: Buffer.from(arrayBuf),
      };
    }
    throw new Error('Trop de redirections HTTP lors du téléchargement.');
  } finally {
    clearTimeout(timer);
  }
}

export function securityHeadersMiddleware(
  req: { secure?: boolean; headers: Record<string, string | string[] | undefined> },
  res: { setHeader: (name: string, value: string) => void },
  next: () => void
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
  );
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

  const proto = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase();
  if (req.secure || proto === 'https') {
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains'
    );
  }
  next();
}


