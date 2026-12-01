import crypto from 'node:crypto';
import type express from 'express';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AdminAuthStatus } from '../src/types/craftpilot.ts';
import { validateStrongPassword } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const ADMIN_AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');
const SESSION_SECRET_FILE = path.join(DATA_DIR, '.session-secret');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
let cachedSigningKey: Buffer | string | null = null;
let cachedRevokedBefore: number | null = null;

export interface AdminSessionPayload {
  username: string;
  sub: string;
  role: string;
  iat: number;
  exp: number;
}

export interface AuthenticatedAdminRequest extends express.Request {
  adminSession?: AdminSessionPayload;
}

interface StoredAdminCredential {
  username?: string;
  adminLabel: string;
  saltHex: string;
  hashHex: string;
  createdAt: string;
  sessionsRevokedBefore?: number;
}

function getSigningKey(): Buffer | string {
  const envSecret = process.env.NEXUS_SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  if (cachedSigningKey) return cachedSigningKey;

  try {
    const existing = fsSync.readFileSync(SESSION_SECRET_FILE, 'utf8').trim();
    if (existing.length >= 32) {
      cachedSigningKey = existing;
      return existing;
    }
  } catch {
    // Generate persistent local secret
  }

  try {
    fsSync.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    const generated = crypto.randomBytes(32).toString('hex');
    fsSync.writeFileSync(SESSION_SECRET_FILE, generated, { mode: 0o600 });
    cachedSigningKey = generated;
    return generated;
  } catch {
    const ephemeral = crypto.randomBytes(32);
    cachedSigningKey = ephemeral;
    return ephemeral;
  }
}

function getEffectiveRevokedBefore(): number {
  if (cachedRevokedBefore !== null) {
    return cachedRevokedBefore;
  }
  try {
    const raw = fsSync.readFileSync(ADMIN_AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoredAdminCredential;
    const val =
      typeof parsed?.sessionsRevokedBefore === 'number'
        ? parsed.sessionsRevokedBefore
        : 0;
    cachedRevokedBefore = val;
    return val;
  } catch {
    cachedRevokedBefore = 0;
    return 0;
  }
}

function setEffectiveRevokedBefore(timestampMs: number): void {
  cachedRevokedBefore = timestampMs;
}

function normalizeUsername(raw: string | undefined): string {
  return String(raw ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
}

function hashPasswordScrypt(password: string, saltHex: string): string {
  return crypto
    .scryptSync(password, Buffer.from(saltHex, 'hex'), 64)
    .toString('hex');
}

function safeTimingEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function readStoredAdmin(): Promise<StoredAdminCredential | null> {
  try {
    const raw = await fs.readFile(ADMIN_AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoredAdminCredential;
    if (parsed && parsed.saltHex && parsed.hashHex) {
      if (typeof parsed.sessionsRevokedBefore === 'number') {
        cachedRevokedBefore = Math.max(
          cachedRevokedBefore ?? 0,
          parsed.sessionsRevokedBefore
        );
      }
      return parsed;
    }
  } catch {
    // Not initialized yet
  }
  return null;
}

async function writeStoredAdmin(record: StoredAdminCredential): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  await fs.writeFile(ADMIN_AUTH_FILE, JSON.stringify(record, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

function getEnvUsername(): string {
  return normalizeUsername(process.env.NEXUS_ADMIN_USERNAME) || 'admin';
}

export async function getAdminAuthStatus(
  authHeader?: string
): Promise<AdminAuthStatus> {
  const envPassword = process.env.NEXUS_ADMIN_PASSWORD?.trim();
  const stored = await readStoredAdmin();
  const needsSetup = !envPassword && !stored;
  const session = verifyAdminSessionToken(authHeader);

  if (session) {
    return {
      authenticated: true,
      needsSetup,
      configuredViaEnv: Boolean(envPassword),
      username: session.username,
      adminLabel: session.sub,
      createdAt: stored?.createdAt,
      sessionExpiresAt: session.exp,
    };
  }

  return {
    authenticated: false,
    needsSetup,
    configuredViaEnv: Boolean(envPassword),
    username: '',
    adminLabel: 'Administrateur Nexus',
  };
}

export async function claimInitialAdminPassword(params: {
  password: string;
  username?: string;
  adminLabel?: string;
}): Promise<{ token: string; status: AdminAuthStatus }> {
  const envPassword = process.env.NEXUS_ADMIN_PASSWORD?.trim();
  if (envPassword) {
    throw new Error(
      'Un mot de passe administrateur est déjà défini via NEXUS_ADMIN_PASSWORD.'
    );
  }
  const existing = await readStoredAdmin();
  if (existing) {
    throw new Error(
      'Le compte administrateur Nexus est déjà configuré. Connectez-vous.'
    );
  }

  const username = normalizeUsername(params.username) || 'admin';
  if (username.length < 2 || username.length > 32) {
    throw new Error(
      'Le nom d’utilisateur doit contenir entre 2 et 32 caractères (lettres, chiffres, . _ -).'
    );
  }

  const passwordError = validateStrongPassword(params.password, username);
  if (passwordError) {
    throw new Error(passwordError);
  }

  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashHex = hashPasswordScrypt(params.password, saltHex);
  const label =
    String(params.adminLabel ?? '').trim().slice(0, 60) ||
    'Administrateur Nexus';

  const nowMs = Date.now();
  const record: StoredAdminCredential = {
    username,
    adminLabel: label,
    saltHex,
    hashHex,
    createdAt: new Date(nowMs).toISOString(),
    sessionsRevokedBefore: nowMs,
  };
  await writeStoredAdmin(record);
  setEffectiveRevokedBefore(nowMs);

  const issued = issueAdminSessionToken({ username, label, issuedAt: nowMs });
  return {
    token: issued.token,
    status: {
      authenticated: true,
      needsSetup: false,
      configuredViaEnv: false,
      username,
      adminLabel: label,
      createdAt: record.createdAt,
      sessionExpiresAt: issued.exp,
    },
  };
}

export async function loginAdminWithPassword(
  password: string,
  usernameInput?: string
): Promise<{ token: string; status: AdminAuthStatus }> {
  const envPassword = process.env.NEXUS_ADMIN_PASSWORD?.trim();
  const providedUsername = normalizeUsername(usernameInput);

  if (envPassword) {
    const expectedUser = getEnvUsername();
    if (
      (providedUsername && !safeTimingEqualStrings(providedUsername, expectedUser)) ||
      !safeTimingEqualStrings(password, envPassword)
    ) {
      throw new Error('Identifiant ou mot de passe administrateur incorrect.');
    }
    const label = 'Administrateur Nexus';
    const issued = issueAdminSessionToken({ username: expectedUser, label });
    return {
      token: issued.token,
      status: {
        authenticated: true,
        needsSetup: false,
        configuredViaEnv: true,
        username: expectedUser,
        adminLabel: label,
        sessionExpiresAt: issued.exp,
      },
    };
  }

  const stored = await readStoredAdmin();
  if (!stored) {
    throw new Error(
      'Aucun mot de passe administrateur configuré. Effectuez la configuration initiale.'
    );
  }

  const candidateHash = hashPasswordScrypt(password, stored.saltHex);
  const expectedBuf = Buffer.from(stored.hashHex, 'hex');
  const candidateBuf = Buffer.from(candidateHash, 'hex');
  if (
    expectedBuf.length !== candidateBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, candidateBuf)
  ) {
    throw new Error('Identifiant ou mot de passe administrateur incorrect.');
  }

  let effectiveUsername = normalizeUsername(stored.username);
  if (!effectiveUsername) {
    effectiveUsername =
      (providedUsername.length >= 2 && providedUsername.length <= 32
        ? providedUsername
        : '') ||
      normalizeUsername(stored.adminLabel) ||
      'admin';

    const migrated: StoredAdminCredential = {
      ...stored,
      username: effectiveUsername,
    };
    await writeStoredAdmin(migrated);
  } else if (providedUsername) {
    if (!safeTimingEqualStrings(providedUsername, effectiveUsername)) {
      throw new Error('Identifiant ou mot de passe administrateur incorrect.');
    }
  }

  const issued = issueAdminSessionToken({
    username: effectiveUsername,
    label: stored.adminLabel,
  });
  return {
    token: issued.token,
    status: {
      authenticated: true,
      needsSetup: false,
      configuredViaEnv: false,
      username: effectiveUsername,
      adminLabel: stored.adminLabel,
      createdAt: stored.createdAt,
      sessionExpiresAt: issued.exp,
    },
  };
}

export async function updateAdminProfile(params: {
  username?: string;
  adminLabel?: string;
}): Promise<{ token: string; status: AdminAuthStatus }> {
  const envPassword = process.env.NEXUS_ADMIN_PASSWORD?.trim();
  const nextUsername = normalizeUsername(params.username);
  const nextLabel = String(params.adminLabel ?? '').trim().slice(0, 60);

  if (nextUsername && (nextUsername.length < 2 || nextUsername.length > 32)) {
    throw new Error(
      'Le nom d’utilisateur doit contenir entre 2 et 32 caractères.'
    );
  }

  if (envPassword) {
    const finalUsername = getEnvUsername();
    const finalLabel = nextLabel || 'Administrateur Nexus';
    const issued = issueAdminSessionToken({
      username: finalUsername,
      label: finalLabel,
    });
    return {
      token: issued.token,
      status: {
        authenticated: true,
        needsSetup: false,
        configuredViaEnv: true,
        username: finalUsername,
        adminLabel: finalLabel,
        sessionExpiresAt: issued.exp,
      },
    };
  }

  const stored = await readStoredAdmin();
  if (!stored) {
    throw new Error('Compte administrateur non initialisé.');
  }

  const nowMs = Date.now();
  const updated: StoredAdminCredential = {
    ...stored,
    username: nextUsername || stored.username || 'admin',
    adminLabel: nextLabel || stored.adminLabel,
    sessionsRevokedBefore: nowMs,
  };
  await writeStoredAdmin(updated);
  setEffectiveRevokedBefore(nowMs);

  const issued = issueAdminSessionToken({
    username: updated.username || 'admin',
    label: updated.adminLabel,
    issuedAt: nowMs,
  });

  return {
    token: issued.token,
    status: {
      authenticated: true,
      needsSetup: false,
      configuredViaEnv: false,
      username: updated.username || 'admin',
      adminLabel: updated.adminLabel,
      createdAt: updated.createdAt,
      sessionExpiresAt: issued.exp,
    },
  };
}

export async function changeAdminPassword(params: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ token: string; status: AdminAuthStatus }> {
  const envPassword = process.env.NEXUS_ADMIN_PASSWORD?.trim();
  if (envPassword) {
    throw new Error(
      'Le mot de passe est défini via la variable serveur NEXUS_ADMIN_PASSWORD.'
    );
  }
  const stored = await readStoredAdmin();
  if (!stored) {
    throw new Error('Compte administrateur non initialisé.');
  }
  const currentHash = hashPasswordScrypt(params.currentPassword, stored.saltHex);
  const expectedBuf = Buffer.from(stored.hashHex, 'hex');
  const candidateBuf = Buffer.from(currentHash, 'hex');
  if (
    expectedBuf.length !== candidateBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, candidateBuf)
  ) {
    throw new Error('Le mot de passe actuel est incorrect.');
  }

  const effectiveUsername = normalizeUsername(stored.username) || 'admin';
  const passwordError = validateStrongPassword(
    params.newPassword,
    effectiveUsername
  );
  if (passwordError) {
    throw new Error(passwordError);
  }

  const nowMs = Date.now();
  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashHex = hashPasswordScrypt(params.newPassword, saltHex);
  const updated: StoredAdminCredential = {
    ...stored,
    saltHex,
    hashHex,
    sessionsRevokedBefore: nowMs,
  };
  await writeStoredAdmin(updated);
  setEffectiveRevokedBefore(nowMs);

  const issued = issueAdminSessionToken({
    username: effectiveUsername,
    label: stored.adminLabel,
    issuedAt: nowMs,
  });

  return {
    token: issued.token,
    status: {
      authenticated: true,
      needsSetup: false,
      configuredViaEnv: false,
      username: effectiveUsername,
      adminLabel: stored.adminLabel,
      createdAt: stored.createdAt,
      sessionExpiresAt: issued.exp,
    },
  };
}

export async function revokeAllAdminSessions(): Promise<void> {
  const nowMs = Date.now();
  setEffectiveRevokedBefore(nowMs);
  const stored = await readStoredAdmin();
  if (stored) {
    await writeStoredAdmin({
      ...stored,
      sessionsRevokedBefore: nowMs,
    });
  }
}

function issueAdminSessionToken(params: {
  username: string;
  label: string;
  issuedAt?: number;
}): { token: string; exp: number } {
  const iat = params.issuedAt ?? Date.now();
  const exp = iat + SESSION_TTL_MS;
  const payload: AdminSessionPayload = {
    username: params.username,
    sub: params.label,
    role: 'admin',
    iat,
    exp,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');
  return { token: `${encodedPayload}.${sig}`, exp };
}

export function verifyAdminSessionToken(
  authHeader?: string
): AdminSessionPayload | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');

  const sigBufA = Buffer.from(providedSig, 'utf8');
  const sigBufB = Buffer.from(expectedSig, 'utf8');
  if (sigBufA.length !== sigBufB.length) return null;
  if (!crypto.timingSafeEqual(sigBufA, sigBufB)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as {
      username?: string;
      sub?: string;
      role?: string;
      iat?: number;
      exp?: number;
    };
    const revokedBefore = getEffectiveRevokedBefore();
    if (
      parsed.role !== 'admin' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number' ||
      Date.now() > parsed.exp ||
      parsed.iat < revokedBefore
    ) {
      return null;
    }
    return {
      username: parsed.username || 'admin',
      sub: parsed.sub || 'Administrateur Nexus',
      role: parsed.role,
      iat: parsed.iat,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const session = verifyAdminSessionToken(req.headers.authorization);
  if (!session) {
    res.status(401).json({
      error: 'Accès réservé aux administrateurs Nexus. Veuillez vous connecter.',
    });
    return;
  }
  (req as AuthenticatedAdminRequest).adminSession = session;
  next();
}

