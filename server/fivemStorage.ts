import fs from 'node:fs/promises';
import path from 'node:path';
import type { FiveMBlueprint } from '../src/types/craftpilot.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const FIVEM_BLUEPRINTS_FILE = path.join(DATA_DIR, 'fivem-blueprints.json');

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
}

export async function listFiveMBlueprints(): Promise<FiveMBlueprint[]> {
  try {
    const raw = await fs.readFile(FIVEM_BLUEPRINTS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as FiveMBlueprint[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveFiveMBlueprint(
  blueprint: FiveMBlueprint
): Promise<FiveMBlueprint> {
  await ensureDataDir();
  const existing = await listFiveMBlueprints();
  const idx = existing.findIndex((b) => b.id === blueprint.id);
  if (idx >= 0) {
    existing[idx] = blueprint;
  } else {
    existing.unshift(blueprint);
  }
  const trimmed = existing.slice(0, 20);
  await fs.writeFile(
    FIVEM_BLUEPRINTS_FILE,
    JSON.stringify(trimmed, null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
  return blueprint;
}

export async function deleteFiveMBlueprint(id: string): Promise<void> {
  await ensureDataDir();
  const existing = await listFiveMBlueprints();
  const filtered = existing.filter((b) => b.id !== id);
  await fs.writeFile(
    FIVEM_BLUEPRINTS_FILE,
    JSON.stringify(filtered, null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
}
