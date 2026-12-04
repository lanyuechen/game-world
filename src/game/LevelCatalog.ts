import mainline from '../../configs/levels/mainline.json';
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

export function getLevel(index: number): LevelDef {
  const all = getAllLevels();
  const level = all.find((l) => l.index === index) ?? all[0];
  return cloneLevel(level);
}

export function levelCount(): number {
  return getAllLevels().length;
}
