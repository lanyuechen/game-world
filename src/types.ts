export type Vec2 = { x: number; y: number };

export type ScrewColor =
  | 'red'
  | 'blue'
  | 'green'
  | 'orange'
  | 'purple'
  | 'teal'
  | 'brown'
  | 'pink';

export interface ShapeDef {
  id: string;
  name: string;
  /** Local-space polygon vertices around origin-ish layout */
  vertices: Vec2[];
  /** Area centroid in local space */
  com: Vec2;
  difficultyTag: 'easy' | 'mid' | 'hard';
  defaultHoles: Vec2[];
}

export interface LevelScrew {
  id: string;
  boardId: string;
  color: ScrewColor;
  /** Position in board local space */
  local: Vec2;
}

export interface LevelBoard {
  id: string;
  shapeId: string;
  layer: number;
  x: number;
  y: number;
  angle: number;
  scale: number;
}

export interface LevelDef {
  id: string;
  index: number;
  seed: number;
  name: string;
  bufferSlots: number;
  bucketSize: number;
  binSlots: number;
  boards: LevelBoard[];
  screws: LevelScrew[];
  tutorial?: boolean;
  hint?: string;
  /** Keep boards static even with 1 nail left (FTUE — no swing yet). */
  noHinge?: boolean;
}

export type ScreenId =
  | 'home'
  | 'play'
  | 'levels'
  | 'result'
  | 'settings'
  | 'privacy'
  | 'agreement'
  | 'age';

export type PropKind = 'hole' | 'clear' | 'shuffle';

export type AdPlacement =
  | 'extra_buffer'
  | 'clear_buffer'
  | 'prop_hole'
  | 'prop_clear'
  | 'prop_shuffle'
  | 'undo'
  | 'hint'
  | 'double_reward'
  | 'unlock_bin';
