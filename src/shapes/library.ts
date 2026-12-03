import type { ShapeDef, Vec2 } from '../types';
import { distToPolygonEdge, placeHolesInSolid, pointInPolygon } from './holes';

export {
  circleOverlapsPolygon,
  pointInPolygon,
  placeHolesInSolid,
  isSolidHoleSite,
} from './holes';

function polygonAreaCentroid(verts: Vec2[]): { area: number; com: Vec2 } {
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
    return { area: 0, com: { x: sx, y: sy } };
  }
  cx /= 6 * a;
  cy /= 6 * a;
  return { area: Math.abs(a), com: { x: cx, y: cy } };
}

/** Screw count by solid area — mirrors par-shape-2d byArea table (min 2 for hinge/static). */
function screwCountForArea(area: number): number {
  if (area <= 9000) return 2;
  if (area <= 14000) return 3;
  return 4;
}

function makeShape(
  id: string,
  name: string,
  vertices: Vec2[],
  difficultyTag: ShapeDef['difficultyTag'] = 'mid',
  holeOverride?: number,
): ShapeDef {
  const verts = ensureCcw(vertices);
  const { area, com } = polygonAreaCentroid(verts);
  const holeCount = Math.max(2, holeOverride ?? screwCountForArea(area));
  let defaultHoles = placeHolesInSolid(verts, holeCount, {
    margin: 20,
    minSep: 44,
  });
  // Thin / small boards: relax until we have at least 2 solid sites.
  if (defaultHoles.length < 2) {
    defaultHoles = placeHolesInSolid(verts, 2, { margin: 12, minSep: 28 });
  }
  if (defaultHoles.length < 2) {
    defaultHoles = placeHolesInSolid(verts, 2, { margin: 8, minSep: 22 });
  }
  return { id, name, vertices: verts, com, defaultHoles, difficultyTag };
}

/** Ensure CCW winding for Matter */
function ensureCcw(verts: Vec2[]): Vec2[] {
  let a = 0;
  for (let i = 0; i < verts.length; i++) {
    const j = (i + 1) % verts.length;
    a += verts[i].x * verts[j].y - verts[j].x * verts[i].y;
  }
  return a < 0 ? [...verts].reverse() : verts;
}

function rect(w: number, h: number): Vec2[] {
  const hw = w / 2;
  const hh = h / 2;
  return ensureCcw([
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ]);
}

/** Approximate capsule (stadium) as a thick rounded bar via octagon ends. */
function capsule(length: number, thickness: number): Vec2[] {
  const hl = length / 2;
  const ht = thickness / 2;
  const r = ht;
  const body = hl - r;
  return ensureCcw([
    { x: -body, y: -ht },
    { x: body, y: -ht },
    { x: body + r * 0.7, y: -ht * 0.7 },
    { x: body + r, y: 0 },
    { x: body + r * 0.7, y: ht * 0.7 },
    { x: body, y: ht },
    { x: -body, y: ht },
    { x: -body - r * 0.7, y: ht * 0.7 },
    { x: -body - r, y: 0 },
    { x: -body - r * 0.7, y: -ht * 0.7 },
  ]);
}

/** Parse space-separated "x y x y …" path (par-shape-2d style) and center it. */
function pathPoly(raw: string, scale = 1): Vec2[] {
  const nums = raw.trim().split(/\s+/).map(Number);
  const pts: Vec2[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push({ x: nums[i] * scale, y: nums[i + 1] * scale });
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return ensureCcw(pts.map((p) => ({ x: p.x - cx, y: p.y - cy })));
}

/**
 * Shape set inspired by par-shape-2d: thick bars/capsules, high-aspect planks,
 * and path boards (arrow/chevron/horseshoe) with solid limbs that host screws.
 */
export const SHAPE_LIBRARY: ShapeDef[] = [
  // —— easy: bars & planks ——
  makeShape('bar_h', '横条', rect(220, 54), 'easy'),
  makeShape('bar_v', '竖条', rect(54, 220), 'easy'),
  makeShape('capsule_h', '胶囊横', capsule(200, 52), 'easy'),
  makeShape('capsule_v', '胶囊竖', (() => {
    const c = capsule(200, 52);
    // rotate 90°
    return c.map((p) => ({ x: -p.y, y: p.x }));
  })(), 'easy'),
  makeShape('plank', '长板', rect(170, 70), 'easy'),
  makeShape('plank_wide', '宽板', rect(150, 100), 'easy'),
  makeShape('square', '方块', rect(110, 110), 'easy'),

  // —— mid: classic wood letters (thick arms ~50) ——
  makeShape(
    'L',
    'L形',
    ensureCcw([
      { x: -95, y: -95 },
      { x: -35, y: -95 },
      { x: -35, y: 35 },
      { x: 95, y: 35 },
      { x: 95, y: 95 },
      { x: -95, y: 95 },
    ]),
    'mid',
  ),
  makeShape(
    'J',
    'J形',
    ensureCcw([
      { x: 35, y: -95 },
      { x: 95, y: -95 },
      { x: 95, y: 95 },
      { x: -95, y: 95 },
      { x: -95, y: 35 },
      { x: 35, y: 35 },
    ]),
    'mid',
  ),
  makeShape(
    'U',
    'U形',
    ensureCcw([
      { x: -105, y: -85 },
      { x: -45, y: -85 },
      { x: -45, y: 25 },
      { x: 45, y: 25 },
      { x: 45, y: -85 },
      { x: 105, y: -85 },
      { x: 105, y: 85 },
      { x: -105, y: 85 },
    ]),
    'mid',
  ),
  makeShape(
    'C',
    'C形',
    ensureCcw([
      { x: 85, y: -95 },
      { x: -95, y: -95 },
      { x: -95, y: 95 },
      { x: 85, y: 95 },
      { x: 85, y: 35 },
      { x: -35, y: 35 },
      { x: -35, y: -35 },
      { x: 85, y: -35 },
    ]),
    'mid',
  ),
  makeShape(
    'T',
    'T形',
    ensureCcw([
      { x: -115, y: -85 },
      { x: 115, y: -85 },
      { x: 115, y: -25 },
      { x: 40, y: -25 },
      { x: 40, y: 95 },
      { x: -40, y: 95 },
      { x: -40, y: -25 },
      { x: -115, y: -25 },
    ]),
    'mid',
  ),
  makeShape(
    'trap',
    '梯形',
    ensureCcw([
      { x: -55, y: -70 },
      { x: 55, y: -70 },
      { x: 110, y: 70 },
      { x: -110, y: 70 },
    ]),
    'mid',
  ),
  makeShape(
    'para',
    '平行四边',
    ensureCcw([
      { x: -70, y: -55 },
      { x: 95, y: -55 },
      { x: 70, y: 55 },
      { x: -95, y: 55 },
    ]),
    'mid',
  ),
  makeShape(
    'tri_iso',
    '等腰三角',
    ensureCcw([
      { x: 0, y: -95 },
      { x: 105, y: 75 },
      { x: -105, y: 75 },
    ]),
    'mid',
  ),

  // —— hard: path boards from par-shape-2d + dense joins ——
  makeShape(
    'arrow',
    '箭头',
    pathPoly('40 0 40 20 100 20 100 80 40 80 40 100 0 50', 1.7),
    'hard',
  ),
  makeShape(
    'chevron',
    '人字',
    pathPoly('100 0 75 50 100 100 25 100 0 50 25 0', 1.65),
    'hard',
  ),
  makeShape(
    'horseshoe',
    '马蹄',
    pathPoly(
      '35 7 19 17 14 38 14 58 25 79 45 85 65 84 65 66 46 67 34 59 30 44 33 29 45 23 66 23 66 7 53 7',
      1.9,
    ),
    'hard',
  ),
  makeShape(
    'cross',
    '十字',
    ensureCcw([
      { x: -32, y: -115 },
      { x: 32, y: -115 },
      { x: 32, y: -32 },
      { x: 115, y: -32 },
      { x: 115, y: 32 },
      { x: 32, y: 32 },
      { x: 32, y: 115 },
      { x: -32, y: 115 },
      { x: -32, y: 32 },
      { x: -115, y: 32 },
      { x: -115, y: -32 },
      { x: -32, y: -32 },
    ]),
    'hard',
  ),
  makeShape(
    'Z',
    'Z形',
    ensureCcw([
      { x: -105, y: -75 },
      { x: 25, y: -75 },
      { x: 25, y: -20 },
      { x: 105, y: -20 },
      { x: 105, y: 75 },
      { x: -25, y: 75 },
      { x: -25, y: 20 },
      { x: -105, y: 20 },
    ]),
    'hard',
  ),
  makeShape(
    'step',
    '台阶',
    ensureCcw([
      { x: -115, y: -15 },
      { x: -15, y: -15 },
      { x: -15, y: -85 },
      { x: 115, y: -85 },
      { x: 115, y: 85 },
      { x: -115, y: 85 },
    ]),
    'hard',
  ),
  makeShape(
    'notch',
    '缺口板',
    ensureCcw([
      { x: -115, y: -70 },
      { x: 115, y: -70 },
      { x: 115, y: 70 },
      { x: 35, y: 70 },
      { x: 35, y: 15 },
      { x: -35, y: 15 },
      { x: -35, y: 70 },
      { x: -115, y: 70 },
    ]),
    'hard',
  ),
];

export function getShape(id: string): ShapeDef {
  const s = SHAPE_LIBRARY.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown shape: ${id}`);
  return s;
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
): { minX: number; minY: number; maxX: number; maxY: number; cx: number; cy: number; radius: number } {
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
