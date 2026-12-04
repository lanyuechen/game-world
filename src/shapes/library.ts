import shapesJson from '../../configs/shapes/library.json';
import {
  designToShapeDef,
  type ShapeDesign,
} from '../design/model';
import { loadCustomDesigns, loadDeletedDesignIds } from '../design/store';
import type { ShapeDef, Vec2 } from '../types';
import { distToPolygonEdge, pointInPolygon } from './holes';

export {
  circleOverlapsPolygon,
  circleOverlapsSolid,
  pointInPolygon,
  pointInSolid,
  placeHolesInSolid,
  isSolidHoleSite,
} from './holes';

export { SHAPE_UNIT } from './units';

/**
 * Board `scale` must stay ~1 so thin side (1 unit) reads as 2× hole on screen;
 * normalizeLevel must not enlarge boards (screws are fixed design pixels).
 *
 * Authoring source of truth: grid ShapeDesign JSON (configs/shapes + ops saves).
 */

function asDesigns(raw: unknown): ShapeDesign[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const d = item as Partial<ShapeDesign>;
    return {
      id: String(d.id ?? ''),
      name: String(d.name ?? ''),
      gridSize: Number(d.gridSize) || 16,
      cells: Array.isArray(d.cells) ? d.cells.map(String) : [],
      nails: Array.isArray(d.nails) ? d.nails.map(String) : [],
      difficultyTag: d.difficultyTag,
      updatedAt: Number(d.updatedAt) || 0,
    };
  }).filter((d) => d.id);
}

/** Built-in designs shipped in the package. */
export const BUILTIN_DESIGNS: ShapeDesign[] = asDesigns(shapesJson);

function compileDesign(design: ShapeDesign): ShapeDef {
  const shape = designToShapeDef(design);
  if (!shape) {
    throw new Error(`Invalid shape design: ${design.id}`);
  }
  return shape;
}

/** Merged designs: custom/ops overrides builtin by id; deleted ids are hidden. */
export function allDesigns(): ShapeDesign[] {
  const custom = loadCustomDesigns();
  const deleted = loadDeletedDesignIds();
  const byId = new Map<string, ShapeDesign>();
  for (const d of BUILTIN_DESIGNS) {
    if (!deleted.has(d.id)) byId.set(d.id, d);
  }
  for (const d of custom) {
    if (!deleted.has(d.id)) byId.set(d.id, d);
  }
  return [...byId.values()];
}

function compileAll(): ShapeDef[] {
  return allDesigns().map(compileDesign);
}

/** Runtime shape pack compiled from grid designs. */
export const SHAPE_LIBRARY: ShapeDef[] = BUILTIN_DESIGNS.map(compileDesign);

/** Built-in + ops-saved designs (compiled). */
export function allShapes(): ShapeDef[] {
  return compileAll();
}

export function getShape(id: string): ShapeDef {
  const design = allDesigns().find((d) => d.id === id);
  if (!design) throw new Error(`Unknown shape: ${id}`);
  return compileDesign(design);
}

export function getDesign(id: string): ShapeDesign | undefined {
  return allDesigns().find((d) => d.id === id);
}

/** Ensure CCW winding for Matter */
export function ensureCcw(verts: Vec2[]): Vec2[] {
  let a = 0;
  for (let i = 0; i < verts.length; i++) {
    const j = (i + 1) % verts.length;
    a += verts[i].x * verts[j].y - verts[j].x * verts[i].y;
  }
  return a < 0 ? [...verts].reverse() : verts;
}

export function transformVertex(
  v: Vec2,
  x: number,
  y: number,
  angle: number,
  scale: number,
): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const lx = v.x * scale;
  const ly = v.y * scale;
  return { x: x + lx * c - ly * s, y: y + lx * s + ly * c };
}

export function boardWorldVertices(
  shape: ShapeDef,
  x: number,
  y: number,
  angle: number,
  scale: number,
): Vec2[] {
  return shape.vertices.map((v) => transformVertex(v, x, y, angle, scale));
}

/** Axis-aligned bbox of a transformed board (for packing / occlusion). */
export function boardWorldAabb(
  shape: ShapeDef,
  x: number,
  y: number,
  angle: number,
  scale: number,
): { minX: number; maxX: number; minY: number; maxY: number; cx: number; cy: number; radius: number } {
  const verts = boardWorldVertices(shape, x, y, angle, scale);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const v of verts) {
    minX = Math.min(minX, v.x);
    maxX = Math.max(maxX, v.x);
    minY = Math.min(minY, v.y);
    maxY = Math.max(maxY, v.y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const radius = Math.max(maxX - minX, maxY - minY) / 2;
  return { minX, minY, maxX, maxY, cx, cy, radius };
}

function segIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const cross = (p: Vec2, q: Vec2, r: Vec2) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

/**
 * True if two polygons overlap or come within `gap` px (same-layer packing).
 * Uses vertex-in-poly, edge crosses, and edge distance.
 */
export function polygonsOverlap(a: Vec2[], b: Vec2[], gap = 0): boolean {
  if (a.length < 3 || b.length < 3) return false;
  for (const p of a) if (pointInPolygon(p, b)) return true;
  for (const p of b) if (pointInPolygon(p, a)) return true;
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i];
    const a1 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      if (segIntersect(a0, a1, b[j], b[(j + 1) % b.length])) return true;
    }
  }
  if (gap <= 0) return false;
  for (const p of a) {
    if (distToPolygonEdge(p, b) < gap) return true;
  }
  for (const p of b) {
    if (distToPolygonEdge(p, a) < gap) return true;
  }
  return false;
}
