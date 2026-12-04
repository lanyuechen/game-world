import { SHAPE_UNIT } from '../shapes/units';
import type { ShapeDef, Vec2 } from '../types';

function signedArea(verts: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < verts.length; i++) {
    const j = (i + 1) % verts.length;
    a += verts[i].x * verts[j].y - verts[j].x * verts[i].y;
  }
  return a * 0.5;
}

function ensureCcw(verts: Vec2[]): Vec2[] {
  return signedArea(verts) < 0 ? [...verts].reverse() : verts;
}

function ensureCw(verts: Vec2[]): Vec2[] {
  return signedArea(verts) > 0 ? [...verts].reverse() : verts;
}

export type DesignTool = 'board' | 'nail';

export const DESIGN_GRID = 16;

export function cellKey(gx: number, gy: number): string {
  return `${gx},${gy}`;
}

export function parseCellKey(key: string): { gx: number; gy: number } {
  const [gx, gy] = key.split(',').map(Number);
  return { gx, gy };
}

export interface ShapeDesign {
  id: string;
  name: string;
  gridSize: number;
  /** Filled wood cells. */
  cells: string[];
  /** Nail holes on cell centers (subset of cells). */
  nails: string[];
  /** Optional; otherwise inferred from footprint / nail count. */
  difficultyTag?: ShapeDef['difficultyTag'];
  updatedAt: number;
}

export function emptyDesign(name = '未命名木板'): ShapeDesign {
  return {
    id: `draft_${Date.now()}`,
    name,
    gridSize: DESIGN_GRID,
    cells: [],
    nails: [],
    updatedAt: Date.now(),
  };
}

export function cellSet(design: ShapeDesign): Set<string> {
  return new Set(design.cells);
}

export function nailSet(design: ShapeDesign): Set<string> {
  return new Set(design.nails);
}

/** Local-space top-left corner of grid cell. */
export function cellLocalOrigin(gx: number, gy: number, gridSize: number, unit = SHAPE_UNIT): Vec2 {
  return {
    x: (gx - gridSize / 2) * unit,
    y: (gy - gridSize / 2) * unit,
  };
}

/** Local-space center of grid cell (nail snap target). */
export function cellLocalCenter(gx: number, gy: number, gridSize: number, unit = SHAPE_UNIT): Vec2 {
  const o = cellLocalOrigin(gx, gy, gridSize, unit);
  return { x: o.x + unit / 2, y: o.y + unit / 2 };
}

function neighbors4(gx: number, gy: number): Array<[number, number]> {
  return [
    [gx + 1, gy],
    [gx - 1, gy],
    [gx, gy + 1],
    [gx, gy - 1],
  ];
}

/** Largest 4-connected component of filled cells. */
export function largestComponent(cells: Set<string>): Set<string> {
  const seen = new Set<string>();
  let best = new Set<string>();
  for (const start of cells) {
    if (seen.has(start)) continue;
    const q = [start];
    seen.add(start);
    const comp = new Set<string>([start]);
    while (q.length) {
      const cur = q.pop()!;
      const { gx, gy } = parseCellKey(cur);
      for (const [nx, ny] of neighbors4(gx, gy)) {
        const k = cellKey(nx, ny);
        if (!cells.has(k) || seen.has(k)) continue;
        seen.add(k);
        comp.add(k);
        q.push(k);
      }
    }
    if (comp.size > best.size) best = comp;
  }
  return best;
}

function pointInPoly(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function loopCentroid(verts: Vec2[]): Vec2 {
  let a = 0;
  let cx = 0;
  let cy = 0;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const cross = verts[i].x * verts[j].y - verts[j].x * verts[i].y;
    a += cross;
    cx += (verts[i].x + verts[j].x) * cross;
    cy += (verts[i].y + verts[j].y) * cross;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-6) {
    const sx = verts.reduce((s, v) => s + v.x, 0) / n;
    const sy = verts.reduce((s, v) => s + v.y, 0) / n;
    return { x: sx, y: sy };
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

/**
 * All boundary loops of the union of unit squares.
 * Outer = largest |area| (CCW); voids = remaining loops whose centroid lies
 * inside the outer (CW) — supports multiple interior cutouts.
 */
export function cellsToLoops(
  cells: Set<string>,
  gridSize: number,
  unit = SHAPE_UNIT,
): { outer: Vec2[]; voids: Vec2[][] } {
  if (cells.size === 0) return { outer: [], voids: [] };

  const has = (gx: number, gy: number) => cells.has(cellKey(gx, gy));
  const outs = new Map<string, string[]>();
  const addEdge = (x0: number, y0: number, x1: number, y1: number) => {
    const a = `${x0},${y0}`;
    const b = `${x1},${y1}`;
    const list = outs.get(a);
    if (list) list.push(b);
    else outs.set(a, [b]);
  };

  for (const key of cells) {
    const { gx, gy } = parseCellKey(key);
    if (!has(gx, gy - 1)) addEdge(gx, gy, gx + 1, gy);
    if (!has(gx + 1, gy)) addEdge(gx + 1, gy, gx + 1, gy + 1);
    if (!has(gx, gy + 1)) addEdge(gx + 1, gy + 1, gx, gy + 1);
    if (!has(gx - 1, gy)) addEdge(gx, gy + 1, gx, gy);
  }

  if (outs.size === 0) return { outer: [], voids: [] };

  const half = gridSize / 2;
  const toVerts = (loop: string[]): Vec2[] => {
    let keys = loop;
    if (keys[0] === keys[keys.length - 1]) keys = keys.slice(0, -1);
    return keys.map((k) => {
      const [cx, cy] = k.split(',').map(Number);
      return { x: (cx - half) * unit, y: (cy - half) * unit };
    });
  };

  const loops: Vec2[][] = [];
  const usedGlobal = new Set<string>();
  const starts = [...outs.keys()];

  for (const start of starts) {
    const firstEnds = outs.get(start);
    if (!firstEnds?.length) continue;
    for (const firstEnd of firstEnds) {
      const firstEdge = `${start}>${firstEnd}`;
      if (usedGlobal.has(firstEdge)) continue;

      const loop: string[] = [start];
      let cur = start;
      let next = firstEnd;
      const used = new Set<string>();
      let guard = 0;
      while (guard++ < cells.size * 8) {
        const edge = `${cur}>${next}`;
        if (used.has(edge)) break;
        used.add(edge);
        usedGlobal.add(edge);
        loop.push(next);
        if (next === start) break;
        const options = outs.get(next) ?? [];
        const pick = options.find((e) => !used.has(`${next}>${e}`)) ?? options[0];
        if (!pick) break;
        cur = next;
        next = pick;
      }
      if (loop.length >= 4) {
        const verts = toVerts(loop);
        if (verts.length >= 3) loops.push(verts);
      }
    }
  }

  if (loops.length === 0) return { outer: [], voids: [] };

  loops.sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)));
  const outer = ensureCcw(loops[0]);
  const voids: Vec2[][] = [];
  for (let i = 1; i < loops.length; i++) {
    const c = loopCentroid(loops[i]);
    if (!pointInPoly(c, outer)) continue;
    voids.push(ensureCw(loops[i]));
  }
  return { outer, voids };
}

/** Outline only (no voids) — kept for callers that need a single ring. */
export function cellsToPolygon(cells: Set<string>, gridSize: number, unit = SHAPE_UNIT): Vec2[] {
  return cellsToLoops(cells, gridSize, unit).outer;
}

/** Difficulty from nail count / footprint. */
function tagForDesign(cellCount: number, nailCount: number): ShapeDef['difficultyTag'] {
  if (nailCount <= 3 && cellCount <= 16) return 'easy';
  if (nailCount <= 5 && cellCount <= 40) return 'mid';
  return 'hard';
}

/** Translate cells/nails so the wood AABB sits at (0,0). */
function translateToOrigin(cells: string[], nails: string[]): {
  cells: string[];
  nails: string[];
} {
  let minX = Infinity;
  let minY = Infinity;
  for (const key of cells) {
    const { gx, gy } = parseCellKey(key);
    if (gx < minX) minX = gx;
    if (gy < minY) minY = gy;
  }
  if (!Number.isFinite(minX)) return { cells: [], nails: [] };
  const shift = (key: string) => {
    const { gx, gy } = parseCellKey(key);
    return cellKey(gx - minX, gy - minY);
  };
  return {
    cells: cells.map(shift).sort(),
    nails: nails.map(shift).sort(),
  };
}

/** 90° clockwise: (x,y) → (y, −x). */
function rotateCellsCw90(keys: string[]): string[] {
  return keys.map((key) => {
    const { gx, gy } = parseCellKey(key);
    return cellKey(gy, -gx);
  });
}

/**
 * Rotation + translation invariant fingerprint of wood + nails
 * (largest connected component only). Used to detect duplicate shapes.
 */
export function designGeometryKey(
  design: Pick<ShapeDesign, 'cells' | 'nails'>,
): string {
  const solid = largestComponent(new Set(design.cells));
  if (solid.size === 0) return '';
  let cells = [...solid];
  let nails = design.nails.filter((k) => solid.has(k));
  let best = '';
  for (let i = 0; i < 4; i++) {
    const t = translateToOrigin(cells, nails);
    const fp = `${t.cells.join(';')}|${t.nails.join(';')}`;
    if (!best || fp < best) best = fp;
    cells = rotateCellsCw90(t.cells);
    nails = rotateCellsCw90(t.nails);
  }
  return best;
}

/** Another library entry with the same wood/nail geometry (ignores id/name). */
export function findDuplicateDesign(
  design: ShapeDesign,
  library: ShapeDesign[],
): ShapeDesign | null {
  const key = designGeometryKey(design);
  if (!key) return null;
  for (const other of library) {
    if (other.id === design.id) continue;
    if (designGeometryKey(other) === key) return other;
  }
  return null;
}

/**
 * Refine a grid design into a game ShapeDef (largest connected wood only).
 * Supports multiple interior voids; emits solidParts for compound physics.
 */
export function designToShapeDef(design: ShapeDesign): ShapeDef | null {
  const all = cellSet(design);
  if (all.size === 0) return null;
  const solid = largestComponent(all);
  if (solid.size === 0) return null;

  const { outer, voids } = cellsToLoops(solid, design.gridSize);
  if (outer.length < 3) return null;

  const nails: Vec2[] = [];
  for (const nk of design.nails) {
    if (!solid.has(nk)) continue;
    const { gx, gy } = parseCellKey(nk);
    nails.push(cellLocalCenter(gx, gy, design.gridSize));
  }

  // COM from solid cells (stable with voids).
  let sx = 0;
  let sy = 0;
  for (const key of solid) {
    const { gx, gy } = parseCellKey(key);
    const c = cellLocalCenter(gx, gy, design.gridSize);
    sx += c.x;
    sy += c.y;
  }
  const com = { x: sx / solid.size, y: sy / solid.size };

  const solidParts = [...solid].map((key) => {
    const { gx, gy } = parseCellKey(key);
    const c = cellLocalCenter(gx, gy, design.gridSize);
    return { x: c.x, y: c.y, w: SHAPE_UNIT, h: SHAPE_UNIT };
  });

  return {
    id: design.id,
    name: design.name || `作品·${nails.length}钉`,
    vertices: outer,
    voids: voids.length ? voids : undefined,
    // Always emit cell AABBs — compound physics matches the grid and avoids
    // fromVertices/decomp blowing up on collinear outline verts.
    solidParts,
    com,
    difficultyTag: design.difficultyTag ?? tagForDesign(solid.size, nails.length),
    defaultHoles: nails,
  };
}
