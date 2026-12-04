import mainline from '../../configs/levels/mainline.json';
import { generateLevelOrFallback } from '../gen/generator';
import { getDesign } from '../shapes/library';
import type { LevelDef } from '../types';

let cached: LevelDef[] | null = null;

export function getAllLevels(): LevelDef[] {
  if (cached) return cached;
  // Official pack: tutorials (T1…) + generated mainline.
  cached = mainline as LevelDef[];
  return cached;
}

/** Drop cached pack so generator/layout edits apply on reload. */
export function resetLevelCatalog() {
  cached = null;
}

/** Plain-data clone — avoid `structuredClone` (illegal invocation on some TMG/微信 VMs). */
function cloneLevel(level: LevelDef): LevelDef {
  return JSON.parse(JSON.stringify(level)) as LevelDef;
}

function levelUsesKnownShapes(level: LevelDef): boolean {
  return level.boards.every((b) => !!getDesign(b.shapeId));
}

export function getLevel(index: number): LevelDef {
  const all = getAllLevels();
  const packed = all.find((l) => l.index === index) ?? all[0];
  // Packed mainline may reference shapes removed from the library — generate instead.
  if (!levelUsesKnownShapes(packed)) {
    return cloneLevel(generateLevelOrFallback(index));
  }
  return cloneLevel(packed);
}

/** Home “开始游戏”: complex layout, regenerated every open. */
export function getTestLevel(): LevelDef {
  return cloneLevel(generateLevelOrFallback(1, { test: true, seed: Date.now() }));
}

export function levelCount(): number {
  return getAllLevels().length;
}
