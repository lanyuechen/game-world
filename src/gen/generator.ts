import { SCREW_RADIUS } from '../physics/ScrewWorld';
import {
  SHAPE_LIBRARY,
  boardWorldAabb,
  boardWorldVertices,
  circleOverlapsPolygon,
  getShape,
  polygonsOverlap,
  transformVertex,
} from '../shapes/library';
import type { LevelBoard, LevelDef, LevelScrew, ScrewColor, ShapeDef, Vec2 } from '../types';
import { mulberry32, pick, shuffle } from './rng';

/** Screws on solid auto-placed holes for a board shape. */
function screwsOnShape(
  boardId: string,
  shapeId: string,
  colors: ScrewColor[],
  idBase: string,
): LevelScrew[] {
  const holes = getShape(shapeId).defaultHoles;
  return holes.map((h, i) => ({
    id: `${idBase}${i}`,
    boardId,
    color: colors[i % colors.length],
    local: { ...h },
  }));
}

const COLORS: ScrewColor[] = ['red', 'blue', 'green', 'orange', 'purple', 'teal', 'brown', 'pink'];

/** Local playfield used during generation (normalizeLevel refits to screen). */
const PLAY_W = 640;
const PLAY_H = 720;
const LAYER_MARGIN = 50;
const MIN_SEPARATION = 28;

export interface GenParams {
  index: number;
  seed: number;
  colors: number;
  layers: number;
  boardsPerLayer: number;
  bufferSlots: number;
  bucketSize: number;
  binSlots: number;
}

/**
 * Difficulty ramp inspired by par-shape-2d (layers grow with level) but
 * capped for short IAA sessions. Early: few large boards; late: denser stacks.
 */
export function difficultyParams(index: number): GenParams {
  const seed = 1000 + index * 9973;
  const t = Math.min(1, (index - 1) / 100);
  const colors = Math.min(7, 2 + Math.floor(t * 5));
  // OSS: 10+ layers; we ramp 2 → 7
  const layers = Math.min(7, 2 + Math.floor(t * 5) + (index > 40 ? 1 : 0));
  // OSS packs 6/layer; mobile playfield uses 2 → 4
  let boardsPerLayer = 2;
  if (index >= 8) boardsPerLayer = 3;
  if (index >= 35) boardsPerLayer = 3 + (index % 2);
  if (index >= 70) boardsPerLayer = 4;
  const bufferSlots = index < 12 ? 5 : index < 45 ? 4 : index < 75 ? 3 : 2;
  return {
    index,
    seed,
    colors,
    layers,
    boardsPerLayer,
    bufferSlots: Math.max(2, bufferSlots),
    bucketSize: 3,
    binSlots: Math.min(4, Math.max(2, colors - 1)),
  };
}

function shapePoolForLevel(index: number): ShapeDef[] {
  if (index < 12) return SHAPE_LIBRARY.filter((s) => s.difficultyTag === 'easy');
  if (index < 40) {
    return SHAPE_LIBRARY.filter((s) => s.difficultyTag !== 'hard');
  }
  return SHAPE_LIBRARY;
}

function boardHalfExtents(shape: ShapeDef, scale: number, angle: number): {
  halfW: number;
  halfH: number;
  radius: number;
} {
  const aabb = boardWorldAabb(shape, 0, 0, angle, scale);
  return {
    halfW: (aabb.maxX - aabb.minX) / 2,
    halfH: (aabb.maxY - aabb.minY) / 2,
    radius: aabb.radius,
  };
}

/**
 * Same-layer non-overlap placement (par-shape-2d ShapeFactory.findValidPosition):
 * preferred → golden-angle spiral → grid → corners/center. Returns null if packed full.
 */
function findValidPosition(
  preferred: Vec2,
  shape: ShapeDef,
  scale: number,
  angle: number,
  existing: LevelBoard[],
  bounds: { x: number; y: number; width: number; height: number },
): Vec2 | null {
  const { halfW, halfH } = boardHalfExtents(shape, scale, angle);
  const pad = 6;

  const clampPos = (pos: Vec2): Vec2 => ({
    x: Math.max(
      bounds.x + halfW + pad,
      Math.min(bounds.x + bounds.width - halfW - pad, pos.x),
    ),
    y: Math.max(
      bounds.y + halfH + pad,
      Math.min(bounds.y + bounds.height - halfH - pad, pos.y),
    ),
  });

  const gap = 12; // leave air so same-layer physics collision doesn't start jammed
  const overlaps = (pos: Vec2): boolean => {
    const self = boardWorldAabb(shape, pos.x, pos.y, angle, scale);
    const selfPoly = boardWorldVertices(shape, pos.x, pos.y, angle, scale);
    for (const b of existing) {
      // Only same-layer boards are passed in `existing` by placeLayerBoards.
      const other = getShape(b.shapeId);
      const oa = boardWorldAabb(other, b.x, b.y, b.angle, b.scale);
      // Broad phase: skip precise test when AABBs are clearly apart.
      const pad = gap;
      const aabbFar =
        self.maxX + pad < oa.minX ||
        oa.maxX + pad < self.minX ||
        self.maxY + pad < oa.minY ||
        oa.maxY + pad < self.minY;
      if (aabbFar) continue;
      const otherPoly = boardWorldVertices(other, b.x, b.y, b.angle, b.scale);
      if (polygonsOverlap(selfPoly, otherPoly, gap)) return true;
    }
    return false;
  };

  const tryPos = (raw: Vec2): Vec2 | null => {
    const p = clampPos(raw);
    // Strictly within bounds after clamp (half extents may still overflow tiny bounds)
    if (
      p.x - halfW < bounds.x + 2 ||
      p.x + halfW > bounds.x + bounds.width - 2 ||
      p.y - halfH < bounds.y + 2 ||
      p.y + halfH > bounds.y + bounds.height - 2
    ) {
      return null;
    }
    if (overlaps(p)) return null;
    return p;
  };

  const first = tryPos(preferred);
  if (first) return first;

  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 1; i <= 60; i++) {
    const a = i * golden;
    const r = Math.sqrt(i) * MIN_SEPARATION;
    const hit = tryPos({
      x: preferred.x + Math.cos(a) * r,
      y: preferred.y + Math.sin(a) * r,
    });
    if (hit) return hit;
  }

  const grid = Math.max(Math.max(halfW, halfH) * 2 + MIN_SEPARATION, 72);
  const cells: Vec2[] = [];
  for (
    let gx = bounds.x + halfW + 10;
    gx <= bounds.x + bounds.width - halfW - 10;
    gx += grid
  ) {
    for (
      let gy = bounds.y + halfH + 10;
      gy <= bounds.y + bounds.height - halfH - 10;
      gy += grid
    ) {
      cells.push({ x: gx, y: gy });
    }
  }
  cells.sort(
    (a, b) =>
      Math.hypot(a.x - preferred.x, a.y - preferred.y) -
      Math.hypot(b.x - preferred.x, b.y - preferred.y),
  );
  for (const c of cells) {
    const hit = tryPos(c);
    if (hit) return hit;
  }

  const corners = [
    { x: bounds.x + halfW + 18, y: bounds.y + halfH + 18 },
    { x: bounds.x + bounds.width - halfW - 18, y: bounds.y + halfH + 18 },
    { x: bounds.x + halfW + 18, y: bounds.y + bounds.height - halfH - 18 },
    { x: bounds.x + bounds.width - halfW - 18, y: bounds.y + bounds.height - halfH - 18 },
    { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
  ];
  for (const c of corners) {
    const hit = tryPos(c);
    if (hit) return hit;
  }

  return null;
}

function placeLayerBoards(
  rnd: () => number,
  layer: number,
  count: number,
  pool: ShapeDef[],
  index: number,
): LevelBoard[] {
  const bounds = {
    x: LAYER_MARGIN,
    y: LAYER_MARGIN + 40,
    width: PLAY_W - LAYER_MARGIN * 2,
    height: PLAY_H - LAYER_MARGIN * 2 - 80,
  };
  const usableW = Math.max(100, bounds.width - 2 * LAYER_MARGIN);
  const usableH = Math.max(100, bounds.height - 2 * LAYER_MARGIN);
  const placed: LevelBoard[] = [];

  for (let i = 0; i < count; i++) {
    let created: LevelBoard | null = null;

    for (let attempt = 0; attempt < 24 && !created; attempt++) {
      const shape = pick(rnd, pool);
      // Size shrink on retry (par-shape reductionFactor ~0.15)
      const sizeReduction = Math.floor(attempt / 3) * 0.12;
      const baseScale =
        (index < 15 ? 0.95 : 0.78) + rnd() * 0.18 - sizeReduction;
      const scale = Math.max(0.45, baseScale);
      // Bars prefer axis-aligned; others slight tilt
      const isBar =
        shape.id.startsWith('bar_') || shape.id.startsWith('capsule_');
      const angle = isBar
        ? rnd() < 0.5
          ? 0
          : Math.PI / 2
        : ((rnd() - 0.5) * Math.PI) / 5;

      const preferred = {
        x: bounds.x + LAYER_MARGIN + rnd() * usableW,
        y: bounds.y + LAYER_MARGIN + rnd() * usableH,
      };

      const pos = findValidPosition(preferred, shape, scale, angle, placed, bounds);
      if (!pos) continue;

      created = {
        id: `b${layer}_${i}`,
        shapeId: shape.id,
        layer,
        x: pos.x,
        y: pos.y,
        angle,
        scale,
      };
      placed.push(created);
    }
  }

  return placed;
}

function screwOccludedAtRest(
  screw: LevelScrew,
  boards: LevelBoard[],
  screws: LevelScrew[],
  removed: Set<string>,
): boolean {
  const board = boards.find((b) => b.id === screw.boardId)!;
  const pos = transformVertex(screw.local, board.x, board.y, board.angle, board.scale);
  const aliveBoardIds = new Set(
    boards
      .filter((b) => screws.some((s) => s.boardId === b.id && !removed.has(s.id)))
      .map((b) => b.id),
  );

  for (const b of boards) {
    if (!aliveBoardIds.has(b.id)) continue;
    if (b.layer >= board.layer) continue;
    const shape = SHAPE_LIBRARY.find((s) => s.id === b.shapeId)!;
    const poly = boardWorldVertices(shape, b.x, b.y, b.angle, b.scale);
    // Match runtime: any screw-head overlap with upper wood blocks.
    if (circleOverlapsPolygon(pos, SCREW_RADIUS, poly)) return true;
  }
  return false;
}

/** Discrete solver ignoring swing physics (conservative playability check). */
export function isSolvableDiscrete(level: LevelDef, maxSteps = 4000): boolean {
  const removed = new Set<string>();
  const buffer: ScrewColor[] = [];
  const bins = new Map<ScrewColor, number>();
  let activeColors = new Set<ScrewColor>();

  const refreshBins = () => {
    const remaining = level.screws.filter((s) => !removed.has(s.id)).map((s) => s.color);
    const counts = new Map<ScrewColor, number>();
    for (const c of remaining) counts.set(c, (counts.get(c) ?? 0) + 1);
    for (const c of buffer) counts.set(c, (counts.get(c) ?? 0) + 1);

    const present = [...counts.entries()].filter(([, n]) => n > 0).map(([c]) => c);
    activeColors = new Set(present.slice(0, level.binSlots));
    for (const c of [...bins.keys()]) {
      if (!activeColors.has(c)) bins.delete(c);
    }
    for (const c of activeColors) {
      if (!bins.has(c)) bins.set(c, 0);
    }
  };

  refreshBins();

  const tryFlushBuffer = () => {
    let moved = true;
    while (moved) {
      moved = false;
      for (let i = 0; i < buffer.length; i++) {
        const c = buffer[i];
        if (activeColors.has(c)) {
          buffer.splice(i, 1);
          bins.set(c, (bins.get(c) ?? 0) + 1);
          if ((bins.get(c) ?? 0) >= level.bucketSize) {
            bins.set(c, 0);
            refreshBins();
          }
          moved = true;
          break;
        }
      }
    }
  };

  for (let step = 0; step < maxSteps; step++) {
    if (removed.size === level.screws.length) return true;
    tryFlushBuffer();
    refreshBins();

    const candidates = level.screws.filter(
      (s) => !removed.has(s.id) && !screwOccludedAtRest(s, level.boards, level.screws, removed),
    );
    if (!candidates.length) {
      return false;
    }

    candidates.sort((a, b) => {
      const af = activeColors.has(a.color) ? 0 : 1;
      const bf = activeColors.has(b.color) ? 0 : 1;
      return af - bf;
    });

    let placed = false;
    for (const s of candidates) {
      if (activeColors.has(s.color)) {
        removed.add(s.id);
        bins.set(s.color, (bins.get(s.color) ?? 0) + 1);
        if ((bins.get(s.color) ?? 0) >= level.bucketSize) {
          bins.set(s.color, 0);
          refreshBins();
          tryFlushBuffer();
        }
        placed = true;
        break;
      }
    }
    if (placed) continue;

    if (buffer.length >= level.bufferSlots) return false;
    const s = candidates[0];
    removed.add(s.id);
    buffer.push(s.color);
  }
  return removed.size === level.screws.length;
}

function assignColors(
  screws: LevelScrew[],
  colorPool: ScrewColor[],
  bucketSize: number,
  rnd: () => number,
): void {
  const need = Math.ceil(screws.length / bucketSize) * bucketSize;
  const bag: ScrewColor[] = [];
  while (bag.length < need) bag.push(pick(rnd, colorPool));
  const shuffled = shuffle(rnd, bag.slice(0, need));

  const counts = new Map<ScrewColor, number>();
  for (const c of shuffled) counts.set(c, (counts.get(c) ?? 0) + 1);
  for (const [c, n] of counts) {
    const rem = n % bucketSize;
    if (rem !== 0) {
      const add = bucketSize - rem;
      for (let i = 0; i < add; i++) shuffled.push(c);
    }
  }
  while (shuffled.length > screws.length) shuffled.pop();
  while (shuffled.length < screws.length) shuffled.push(pick(rnd, colorPool));

  const finalCounts = new Map<ScrewColor, number>();
  for (let i = 0; i < screws.length; i++) {
    screws[i].color = shuffled[i];
    finalCounts.set(shuffled[i], (finalCounts.get(shuffled[i]) ?? 0) + 1);
  }
  for (const [c, n] of finalCounts) {
    const rem = n % bucketSize;
    if (rem === 0) continue;
    let needFix = bucketSize - rem;
    for (const s of screws) {
      if (needFix <= 0) break;
      if (s.color === c) continue;
      const other = finalCounts.get(s.color)!;
      if (other <= bucketSize) continue;
      finalCounts.set(s.color, other - 1);
      s.color = c;
      finalCounts.set(c, (finalCounts.get(c) ?? 0) + 1);
      needFix--;
    }
  }
}

export function generateLevel(params: GenParams): LevelDef | null {
  const rnd = mulberry32(params.seed);
  const colorPool = COLORS.slice(0, params.colors);
  const pool = shapePoolForLevel(params.index);
  const boards: LevelBoard[] = [];
  const screws: LevelScrew[] = [];
  let screwSeq = 0;

  // Every layer uses the same bounds → natural cross-layer occlusion (OSS style).
  for (let layer = 0; layer < params.layers; layer++) {
    const layerBoards = placeLayerBoards(
      rnd,
      layer,
      params.boardsPerLayer,
      pool,
      params.index,
    );
    for (const b of layerBoards) {
      boards.push(b);
      const shape = getShape(b.shapeId);
      for (const h of shape.defaultHoles) {
        screws.push({
          id: `s${screwSeq++}`,
          boardId: b.id,
          color: 'red',
          local: { ...h },
        });
      }
    }
  }

  if (!boards.length || !screws.length) return null;

  assignColors(screws, colorPool, params.bucketSize, rnd);

  const level: LevelDef = {
    id: `L${params.index}`,
    index: params.index,
    seed: params.seed,
    name: `第 ${params.index} 关`,
    bufferSlots: params.bufferSlots,
    bucketSize: params.bucketSize,
    binSlots: params.binSlots,
    boards,
    screws,
  };

  if (!isSolvableDiscrete(level)) return null;
  return level;
}

export function generateMany(count: number, startIndex = 6): LevelDef[] {
  const out: LevelDef[] = [];
  for (let i = startIndex; i < startIndex + count; i++) {
    const base = difficultyParams(i);
    let level: LevelDef | null = null;
    for (let attempt = 0; attempt < 48; attempt++) {
      level = generateLevel({ ...base, seed: base.seed + attempt * 17 });
      if (level) break;
    }
    if (!level) {
      level = generateLevel({
        ...base,
        seed: base.seed + 999,
        colors: Math.max(2, base.colors - 1),
        layers: Math.max(2, base.layers - 1),
        boardsPerLayer: Math.max(2, base.boardsPerLayer - 1),
        bufferSlots: base.bufferSlots + 1,
      });
    }
    if (level) out.push(level);
  }
  return out;
}

/** Force a solvable level with fixed params (for test packs). */
export function generateForced(params: GenParams, name: string): LevelDef {
  for (let attempt = 0; attempt < 80; attempt++) {
    const level = generateLevel({ ...params, seed: params.seed + attempt * 31 });
    if (level) {
      level.name = name;
      return level;
    }
  }
  // Last resort: ease buffer / colors until something passes the discrete solver.
  for (let ease = 0; ease < 8; ease++) {
    const level = generateLevel({
      ...params,
      seed: params.seed + 9000 + ease,
      colors: Math.max(2, params.colors - Math.floor(ease / 2)),
      bufferSlots: params.bufferSlots + ease,
      boardsPerLayer: Math.max(2, params.boardsPerLayer - (ease > 4 ? 1 : 0)),
    });
    if (level) {
      level.name = name;
      return level;
    }
  }
  throw new Error(`Failed to generate test level: ${name}`);
}

/** Two fixed test levels: simple 3-layer + dense multi-layer. */
export function makeTestLevels(): LevelDef[] {
  const simple = generateForced(
    {
      index: 12, // mid shape pool (easy+mid)
      seed: 42001,
      colors: 3,
      layers: 3,
      boardsPerLayer: 3,
      bufferSlots: 5,
      bucketSize: 3,
      binSlots: 2, // 2 open boxes; 2 more via rewarded unlock
    },
    '简单 · 3 层',
  );
  simple.hint = '3 层叠板，颜色少、暂存宽，用来验证基础流程';

  const hard = generateForced(
    {
      index: 80, // unlocks hard shapes
      seed: 88013,
      colors: 6,
      layers: 7,
      boardsPerLayer: 4,
      bufferSlots: 3,
      bucketSize: 3,
      binSlots: 2,
    },
    '复杂 · 多层',
  );
  hard.hint = '7 层密铺，颜色多、暂存紧，用来压测遮挡与难度';

  return [simple, hard].map((l, i) => {
    l.index = i + 1;
    l.id = `TEST${l.index}`;
    l.tutorial = false;
    return l;
  });
}

export function makeTutorialLevels(): LevelDef[] {
  const mk = (
    index: number,
    name: string,
    hint: string,
    boards: LevelBoard[],
    screws: LevelScrew[],
    bufferSlots = 5,
  ): LevelDef => ({
    id: `T${index}`,
    index,
    seed: index,
    name,
    hint,
    tutorial: true,
    bufferSlots,
    bucketSize: 3,
    binSlots: 2,
    boards,
    screws,
  });

  return [
    (() => {
      const level = mk(
        1,
        '第一课：拧下来',
        '点击螺丝拧下，同色收满 3 颗会消除',
        [
          {
            id: 'b0',
            shapeId: 'plank',
            layer: 0,
            x: 320,
            y: 360,
            angle: 0,
            scale: 1.25,
          },
        ],
        screwsOnShape('b0', 'plank', ['red', 'red', 'red'], 's'),
      );
      level.binSlots = 1;
      return level;
    })(),
    mk(
      2,
      '第二课：两种颜色',
      '先收一种颜色，再收下一种',
      [
        {
          id: 'b0',
          shapeId: 'capsule_h',
          layer: 0,
          x: 200,
          y: 340,
          angle: 0,
          scale: 1.05,
        },
        {
          id: 'b1',
          shapeId: 'capsule_h',
          layer: 0,
          x: 440,
          y: 340,
          angle: 0,
          scale: 1.05,
        },
      ],
      [
        ...screwsOnShape('b0', 'capsule_h', ['blue', 'blue', 'blue'], 's'),
        ...screwsOnShape('b1', 'capsule_h', ['green', 'green', 'green'], 't'),
      ],
    ),
    mk(
      3,
      '第三课：暂存位',
      '没有对应颜色盒子时，螺丝会进入中间暂存',
      [
        {
          id: 'b0',
          shapeId: 'L',
          layer: 0,
          x: 200,
          y: 320,
          angle: 0,
          scale: 0.95,
        },
        {
          id: 'b1',
          shapeId: 'plank',
          layer: 0,
          x: 440,
          y: 340,
          angle: -0.12,
          scale: 0.9,
        },
      ],
      [
        ...screwsOnShape('b0', 'L', ['orange', 'orange', 'orange'], 's'),
        ...screwsOnShape('b1', 'plank', ['purple', 'purple', 'purple'], 't'),
      ],
      4,
    ),
    mk(
      4,
      '第四课：遮挡',
      '被上层木板挡住的螺丝不能拧，先拆上层',
      [
        {
          id: 'b0',
          shapeId: 'bar_h',
          layer: 0,
          x: 320,
          y: 280,
          angle: 0,
          scale: 0.95,
        },
        {
          id: 'b1',
          shapeId: 'plank_wide',
          layer: 1,
          x: 320,
          y: 340,
          angle: 0.08,
          scale: 1,
        },
      ],
      [
        ...screwsOnShape('b0', 'bar_h', ['teal', 'teal', 'teal'], 's'),
        ...screwsOnShape('b1', 'plank_wide', ['brown', 'brown', 'brown'], 't'),
      ],
    ),
    mk(
      5,
      '第五课：单钉会转',
      '木板只剩一颗螺丝时会在重力下转动',
      [
        {
          id: 'b0',
          shapeId: 'T',
          layer: 0,
          x: 320,
          y: 300,
          angle: 0,
          scale: 0.9,
        },
      ],
      screwsOnShape('b0', 'T', ['pink', 'pink', 'pink'], 's'),
    ),
  ];
}
