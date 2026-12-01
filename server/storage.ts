import fs from 'node:fs/promises';
import path from 'node:path';
import type { ServerBlueprint } from '../src/types/craftpilot.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const BLUEPRINTS_FILE = path.join(DATA_DIR, 'blueprints.json');

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
}

export async function listBlueprints(): Promise<ServerBlueprint[]> {
  try {
    const raw = await fs.readFile(BLUEPRINTS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as ServerBlueprint[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveBlueprint(
  blueprint: ServerBlueprint
): Promise<ServerBlueprint> {
  await ensureDataDir();
  const existing = await listBlueprints();
  const idx = existing.findIndex((b) => b.id === blueprint.id);
  if (idx >= 0) {
    existing[idx] = blueprint;
  } else {
    existing.unshift(blueprint);
  }
  const trimmed = existing.slice(0, 20);
  await fs.writeFile(BLUEPRINTS_FILE, JSON.stringify(trimmed, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return blueprint;
}

export async function deleteBlueprint(id: string): Promise<void> {
  await ensureDataDir();
  const existing = await listBlueprints();
  const filtered = existing.filter((b) => b.id !== id);
  await fs.writeFile(
    BLUEPRINTS_FILE,
    JSON.stringify(filtered, null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
}
