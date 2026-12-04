import { getPlatform } from '../platform';
import type { PropKind } from '../types';

const KEY = 'crayon_screw_save_v1';

export interface SaveData {
  unlocked: number;
  cleared: number[];
  stars: Record<string, number>;
  /** @deprecated migrated into musicMuted + sfxMuted */
  mute?: boolean;
  /** @deprecated derived from musicVolume <= 0 */
  musicMuted: boolean;
  /** @deprecated derived from sfxVolume <= 0 */
  sfxMuted: boolean;
  /** 0..1 music level; 0 = off. Default 0.5. */
  musicVolume: number;
  /** 0..1 sfx level; 0 = off. Default 0.5. */
  sfxVolume: number;
  privacyAccepted: boolean;
  /** Inventory for play props. */
  props: Record<PropKind, number>;
  /** Local YYYY-MM-DD when Douyin sidebar gift was claimed. */
  sidebarClaimDay: string;
}

const defaultProps = (): Record<PropKind, number> => ({
  hole: 1,
  clear: 1,
  shuffle: 1,
});

const defaultSave = (): SaveData => ({
  unlocked: 1,
  cleared: [],
  stars: {},
  musicMuted: false,
  sfxMuted: false,
  musicVolume: 0.5,
  sfxVolume: 0.5,
  privacyAccepted: false,
  props: defaultProps(),
  sidebarClaimDay: '',
});

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

export function localDayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function hasClaimedSidebarToday(): boolean {
  return loadSave().sidebarClaimDay === localDayKey();
}

/** Grant daily sidebar gift (one of each prop). */
export function claimSidebarGift(): boolean {
  const s = loadSave();
  const day = localDayKey();
  if (s.sidebarClaimDay === day) return false;
  s.sidebarClaimDay = day;
  s.props.hole = Math.max(0, (s.props.hole ?? 0) + 1);
  s.props.clear = Math.max(0, (s.props.clear ?? 0) + 1);
  s.props.shuffle = Math.max(0, (s.props.shuffle ?? 0) + 1);
  writeSave(s);
  return true;
}

export function loadSave(): SaveData {
  const raw = getPlatform().storage.get(KEY);
  if (!raw) return defaultSave();
  try {
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const base = { ...defaultSave(), ...parsed };
    base.props = { ...defaultProps(), ...(parsed.props ?? {}) };
    // Migrate legacy single mute flag once.
    if (parsed.mute != null && parsed.musicMuted == null && parsed.sfxMuted == null) {
      base.musicMuted = !!parsed.mute;
      base.sfxMuted = !!parsed.mute;
    }
    // Migrate mute toggles → volume sliders (default 50%, muted → 0).
    if (parsed.musicVolume == null) {
      base.musicVolume = base.musicMuted ? 0 : 0.5;
    } else {
      base.musicVolume = clamp01(parsed.musicVolume);
    }
    if (parsed.sfxVolume == null) {
      base.sfxVolume = base.sfxMuted ? 0 : 0.5;
    } else {
      base.sfxVolume = clamp01(parsed.sfxVolume);
    }
    base.musicMuted = base.musicVolume <= 0;
    base.sfxMuted = base.sfxVolume <= 0;
    return base;
  } catch {
    return defaultSave();
  }
}

export function writeSave(data: SaveData) {
  getPlatform().storage.set(KEY, JSON.stringify(data));
}

export function markLevelCleared(levelIndex: number, stars = 1) {
  const s = loadSave();
  if (!s.cleared.includes(levelIndex)) s.cleared.push(levelIndex);
  s.stars[String(levelIndex)] = Math.max(s.stars[String(levelIndex)] ?? 0, stars);
  s.unlocked = Math.max(s.unlocked, levelIndex + 1);
  writeSave(s);
  return s;
}

export function getPropCount(kind: PropKind): number {
  return Math.max(0, loadSave().props[kind] ?? 0);
}

/** Spend one prop if available. */
export function tryConsumeProp(kind: PropKind): boolean {
  const s = loadSave();
  const n = s.props[kind] ?? 0;
  if (n <= 0) return false;
  s.props[kind] = n - 1;
  writeSave(s);
  return true;
}

export function grantProp(kind: PropKind, amount = 1): number {
  const s = loadSave();
  s.props[kind] = Math.max(0, (s.props[kind] ?? 0) + amount);
  writeSave(s);
  return s.props[kind];
}
