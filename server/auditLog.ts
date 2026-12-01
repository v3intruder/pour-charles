import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AuditActorType,
  AuditCategory,
  AuditStatus,
  NexusAuditLogEntry,
} from '../src/types/craftpilot.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const AUDIT_JSON_FILE = path.join(DATA_DIR, 'nexus-audit-logs.json');
const AUDIT_RAW_LOG_FILE = path.join(DATA_DIR, 'nexus-audit.log');
const MAX_STORED_ENTRIES = 500;

let writeChain: Promise<void> = Promise.resolve();

function formatLogLine(entry: NexusAuditLogEntry): string {
  const actor = `${entry.actorType.toUpperCase()}:${entry.actorName}`;
  const target = entry.target ? ` [${entry.target}]` : '';
  const details = entry.details ? ` — ${entry.details.replace(/\r?\n/g, ' ')}` : '';
  return `[${entry.timestamp}] [${actor}] [${entry.category.toUpperCase()}] [${entry.status.toUpperCase()}] ${entry.action}${target}${details}\n`;
}

async function readStoredAuditLogs(): Promise<NexusAuditLogEntry[]> {
  try {
    const raw = await fs.readFile(AUDIT_JSON_FILE, 'utf8');
    const parsed = JSON.parse(raw) as NexusAuditLogEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function appendAuditLog(params: {
  actorType: AuditActorType;
  actorName: string;
  category: AuditCategory;
  action: string;
  target?: string;
  status?: AuditStatus;
  details?: string;
}): Promise<NexusAuditLogEntry> {
  const entry: NexusAuditLogEntry = {
    id: `log-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    actorType: params.actorType,
    actorName: String(params.actorName || 'Système').slice(0, 80),
    category: params.category,
    action: String(params.action || '').slice(0, 220),
    target: params.target ? String(params.target).slice(0, 120) : undefined,
    status: params.status ?? 'success',
    details: params.details ? String(params.details).slice(0, 800) : undefined,
  };

  writeChain = writeChain
    .then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const existing = await readStoredAuditLogs();
      const next = [entry, ...existing].slice(0, MAX_STORED_ENTRIES);
      await fs.writeFile(AUDIT_JSON_FILE, JSON.stringify(next, null, 2), 'utf8');
      await fs.appendFile(AUDIT_RAW_LOG_FILE, formatLogLine(entry), 'utf8');
    })
    .catch(() => undefined);

  await writeChain;
  return entry;
}

export async function listAuditLogs(filters?: {
  actorType?: AuditActorType;
  category?: AuditCategory;
  limit?: number;
}): Promise<NexusAuditLogEntry[]> {
  await writeChain;
  let logs = await readStoredAuditLogs();
  if (filters?.actorType) {
    logs = logs.filter((l) => l.actorType === filters.actorType);
  }
  if (filters?.category) {
    logs = logs.filter((l) => l.category === filters.category);
  }
  const limit = Math.min(Math.max(filters?.limit ?? 250, 1), MAX_STORED_ENTRIES);
  return logs.slice(0, limit);
}

export async function getRawAuditLogText(): Promise<string> {
  await writeChain;
  try {
    return await fs.readFile(AUDIT_RAW_LOG_FILE, 'utf8');
  } catch {
    const existing = await readStoredAuditLogs();
    return [...existing].reverse().map(formatLogLine).join('');
  }
}

export async function clearAuditLogs(actorName: string): Promise<void> {
  writeChain = writeChain.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const resetEntry: NexusAuditLogEntry = {
      id: `log-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      actorType: 'admin',
      actorName,
      category: 'system',
      action: 'Réinitialisation du fichier log d’audit',
      status: 'warning',
      details: 'Les entrées précédentes ont été archivées/effacées par l’administrateur.',
    };
    await fs.writeFile(
      AUDIT_JSON_FILE,
      JSON.stringify([resetEntry], null, 2),
      'utf8'
    );
    await fs.writeFile(AUDIT_RAW_LOG_FILE, formatLogLine(resetEntry), 'utf8');
  });
  await writeChain;
}
