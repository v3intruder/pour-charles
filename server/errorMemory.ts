import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  GroundingSource,
  LearnedErrorDomain,
  LearnedErrorSolution,
} from '../src/types/craftpilot.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const MEMORY_FILE = path.join(DATA_DIR, 'learned-solutions.json');
const MAX_LEARNED_SOLUTIONS = 250;

const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'error',
  'failed',
  'erreur',
  'dans',
  'pour',
  'avec',
  'une',
  'des',
  'les',
  'sur',
  'par',
  'est',
  'pas',
  'line',
  'code',
  'exit',
  'info',
  'warn',
  'stderr',
  'nexus',
]);

async function ensureDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
}

function normalizeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_./:-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));
}

export function extractErrorKeywords(text: string): string[] {
  const counts = new Map<string, number>();
  for (const tok of normalizeTokens(text.slice(-4000))) {
    counts.set(tok, (counts.get(tok) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 14)
    .map(([tok]) => tok);
}

/**
 * Blocks any dangerous system-wiping shell commands before storing or replaying
 * learned VPS remediation scripts.
 */
export function sanitizeRemediationCommands(commands: string[]): string[] {
  const forbiddenPatterns = [
    /\brm\s+-[a-z]*rf?\s+\/(\s|$|\*)/i,
    /\bmkfs\b/i,
    /\bdd\s+if=/i,
    /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;/,
    /\bshutdown\b|\breboot\b|\bhalt\b/i,
    />\s*\/dev\/sd[a-z]/i,
    /\bwhile\s+(?:true|:|\[\s*1\s*\])\b/i,
    /\buntil\s+false\b/i,
    /\bfor\s*\(\(\s*;\s*;\s*\)\)/,
  ];
  return commands
    .map((cmd) => cmd.trim())
    .filter((cmd) => {
      if (!cmd || cmd.length > 600) return false;
      return !forbiddenPatterns.some((re) => re.test(cmd));
    })
    .slice(0, 10);
}

export async function listLearnedSolutions(
  domain?: LearnedErrorDomain
): Promise<LearnedErrorSolution[]> {
  try {
    const raw = await fs.readFile(MEMORY_FILE, 'utf8');
    const parsed = JSON.parse(raw) as LearnedErrorSolution[];
    if (!Array.isArray(parsed)) return [];
    const sorted = parsed.sort(
      (a, b) =>
        b.timesSucceeded - a.timesSucceeded ||
        b.lastUsedAt.localeCompare(a.lastUsedAt)
    );
    return domain ? sorted.filter((s) => s.domain === domain) : sorted;
  } catch {
    return [];
  }
}

async function writeAllSolutions(list: LearnedErrorSolution[]): Promise<void> {
  await ensureDir();
  await fs.writeFile(
    MEMORY_FILE,
    JSON.stringify(list.slice(0, MAX_LEARNED_SOLUTIONS), null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
}

export interface MatchedLearnedSolution {
  solution: LearnedErrorSolution;
  score: number;
}

export async function findMatchingLearnedSolutions(
  domain: LearnedErrorDomain,
  consoleText: string,
  limit = 3
): Promise<MatchedLearnedSolution[]> {
  const trimmed = consoleText.trim();
  if (trimmed.length < 4) return [];

  const all = await listLearnedSolutions(domain);
  if (all.length === 0) return [];

  const lowerConsole = trimmed.toLowerCase();
  const consoleTokens = new Set(normalizeTokens(lowerConsole));

  const scored: MatchedLearnedSolution[] = [];
  for (const item of all) {
    // Skip solutions that consistently failed more than succeeded
    if (item.timesApplied >= 3 && item.timesSucceeded === 0) {
      continue;
    }

    let score = 0;
    const sig = item.errorSignature.toLowerCase().trim();
    if (sig.length >= 4 && lowerConsole.includes(sig)) {
      score += 5;
    }

    let keywordHits = 0;
    for (const kw of item.keywords) {
      const k = kw.toLowerCase();
      if (consoleTokens.has(k) || (k.length >= 5 && lowerConsole.includes(k))) {
        keywordHits++;
      }
    }
    const denom = Math.max(1, Math.min(item.keywords.length, 6));
    const overlapRatio = keywordHits / denom;
    score += overlapRatio * 4;

    if (item.timesSucceeded > 0) {
      score += Math.min(2, item.timesSucceeded * 0.4);
    }

    if (score >= 1.8) {
      scored.push({ solution: item, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export async function recordLearnedSolution(params: {
  domain: LearnedErrorDomain;
  errorSignature: string;
  sampleError: string;
  diagnosis: string;
  fixSummary: string;
  remediationCommands?: string[];
  configHints?: string[];
  sources?: GroundingSource[];
  succeeded?: boolean;
}): Promise<LearnedErrorSolution> {
  const all = await listLearnedSolutions();
  const cleanSignature =
    params.errorSignature.trim().slice(0, 120) || 'unknown-error';
  const cleanCommands = sanitizeRemediationCommands(
    params.remediationCommands ?? []
  );
  const keywords = Array.from(
    new Set([
      ...extractErrorKeywords(cleanSignature),
      ...extractErrorKeywords(params.sampleError),
    ])
  ).slice(0, 16);

  const now = new Date().toISOString();
  const existingIdx = all.findIndex(
    (s) =>
      s.domain === params.domain &&
      s.errorSignature.toLowerCase() === cleanSignature.toLowerCase()
  );

  if (existingIdx >= 0) {
    const existing = all[existingIdx];
    const merged: LearnedErrorSolution = {
      ...existing,
      diagnosis: params.diagnosis || existing.diagnosis,
      fixSummary: params.fixSummary || existing.fixSummary,
      sampleError: params.sampleError.slice(-800) || existing.sampleError,
      keywords: Array.from(new Set([...existing.keywords, ...keywords])).slice(
        0,
        18
      ),
      remediationCommands:
        cleanCommands.length > 0 ? cleanCommands : existing.remediationCommands,
      configHints:
        params.configHints && params.configHints.length > 0
          ? params.configHints
          : existing.configHints,
      sources:
        params.sources && params.sources.length > 0
          ? params.sources.slice(0, 6)
          : existing.sources,
      timesApplied: existing.timesApplied + 1,
      timesSucceeded: existing.timesSucceeded + (params.succeeded ? 1 : 0),
      lastUsedAt: now,
    };
    all[existingIdx] = merged;
    await writeAllSolutions(all);
    return merged;
  }

  const created: LearnedErrorSolution = {
    id: `err-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    domain: params.domain,
    errorSignature: cleanSignature,
    keywords,
    sampleError: params.sampleError.slice(-800),
    diagnosis: params.diagnosis,
    fixSummary: params.fixSummary,
    remediationCommands: cleanCommands,
    configHints: params.configHints,
    sources: (params.sources ?? []).slice(0, 6),
    timesApplied: 1,
    timesSucceeded: params.succeeded ? 1 : 0,
    createdAt: now,
    lastUsedAt: now,
  };

  all.unshift(created);
  await writeAllSolutions(all);
  return created;
}

export async function markLearnedSolutionOutcome(
  id: string,
  succeeded: boolean
): Promise<void> {
  const all = await listLearnedSolutions();
  const idx = all.findIndex((s) => s.id === id);
  if (idx < 0) return;
  all[idx] = {
    ...all[idx],
    timesApplied: all[idx].timesApplied + 1,
    timesSucceeded: all[idx].timesSucceeded + (succeeded ? 1 : 0),
    lastUsedAt: new Date().toISOString(),
  };
  await writeAllSolutions(all);
}

export async function deleteLearnedSolution(id: string): Promise<void> {
  const all = await listLearnedSolutions();
  await writeAllSolutions(all.filter((s) => s.id !== id));
}
