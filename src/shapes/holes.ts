import type { Vec2 } from '../types';

export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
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

function dist2(a: Vec2, b: Vec2) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const ab2 = abx * abx + aby * aby;
  if (ab2 < 1e-9) return Math.hypot(apx, apy);
  let t = (apx * abx + apy * aby) / ab2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}

/** Shortest distance from point to any polygon edge. */
export function distToPolygonEdge(p: Vec2, poly: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    best = Math.min(best, distToSegment(p, poly[i], poly[j]));
  }
  return best;
}

/**
 * Circle overlaps polygon (filled) — center inside, or edge within radius.
 * Used so a screw is blocked when any part of its head is covered by wood.
 */
export function circleOverlapsPolygon(c: Vec2, radius: number, poly: Vec2[]): boolean {
  if (poly.length < 3 || radius < 0) return false;
  if (pointInPolygon(c, poly)) return true;
  return distToPolygonEdge(c, poly) <= radius;
}

/** Point in outer wood and not inside any interior void. */
export function pointInSolid(
  p: Vec2,
  outer: Vec2[],
  voids?: Vec2[][] | null,
): boolean {
  if (!pointInPolygon(p, outer)) return false;
  if (voids) {
    for (const v of voids) {
      if (v.length >= 3 && pointInPolygon(p, v)) return false;
    }
  }
  return true;
}

/**
 * Circle overlaps solid wood (outer minus voids).
 * Deep inside a void → no hit; near void rim can still touch wood.
 */
export function circleOverlapsSolid(
  c: Vec2,
  radius: number,
  outer: Vec2[],
  voids?: Vec2[][] | null,
): boolean {
  if (!circleOverlapsPolygon(c, radius, outer)) return false;
  if (voids) {
    for (const v of voids) {
      if (v.length < 3) continue;
      if (pointInPolygon(c, v) && distToPolygonEdge(c, v) >= radius) return false;
    }
  }
  return true;
}

/**
 * Valid nail site: inside solid wood, with clearance from the outline
 * (never in concave hollows / outside the polygon / inside voids).
 */
export function isSolidHoleSite(
  p: Vec2,
  poly: Vec2[],
  margin: number,
  voids?: Vec2[][] | null,
): boolean {
  if (!pointInSolid(p, poly, voids)) return false;
  if (distToPolygonEdge(p, poly) < margin) return false;
  if (voids) {
    for (const v of voids) {
      if (v.length >= 3 && distToPolygonEdge(p, v) < margin) return false;
    }
  }
  return true;
}

function bbox(poly: Vec2[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const v of poly) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  return { minX, maxX, minY, maxY };
}

function collectCandidates(
  poly: Vec2[],
  margin: number,
  step: number,
  voids?: Vec2[][] | null,
): Vec2[] {
  const { minX, maxX, minY, maxY } = bbox(poly);
  const out: Vec2[] = [];
  for (let y = minY + margin; y <= maxY - margin; y += step) {
    for (let x = minX + margin; x <= maxX - margin; x += step) {
      const p = { x, y };
      if (isSolidHoleSite(p, poly, margin, voids)) out.push(p);
    }
  }
  return out;
}

/**
 * Place `count` holes on solid wood only, spread evenly (farthest-point),
 * with minimum separation so they never stack.
 */
export function placeHolesInSolid(
  vertices: Vec2[],
  count: number,
  opts?: { margin?: number; minSep?: number; voids?: Vec2[][] | null },
): Vec2[] {
  if (count <= 0 || vertices.length < 3) return [];

  const voids = opts?.voids ?? null;
  let margin = opts?.margin ?? 18;
  let minSep = opts?.minSep ?? 44;
  let step = 8;

  let candidates = collectCandidates(vertices, margin, step, voids);
  // Relax margins if the shape is too thin to host holes.
  while (candidates.length < count && margin > 8) {
    margin -= 2;
    minSep = Math.max(28, minSep - 4);
    candidates = collectCandidates(vertices, margin, step, voids);
  }
  while (candidates.length < count && step > 4) {
    step -= 1;
    candidates = collectCandidates(vertices, margin, step, voids);
  }
  if (!candidates.length) {
    // Last resort: polygon centroid if inside solid wood.
    let cx = 0;
    let cy = 0;
    for (const v of vertices) {
      cx += v.x;
      cy += v.y;
    }
    cx /= vertices.length;
    cy /= vertices.length;
    const c = { x: cx, y: cy };
    return pointInSolid(c, vertices, voids) ? [c] : [{ ...vertices[0] }];
  }

  const chosen: Vec2[] = [];
  // Seed with candidate closest to bbox center among valid sites.
  const { minX, maxX, minY, maxY } = bbox(vertices);
  const center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  let seed = candidates[0];
  let seedD = dist2(seed, center);
  for (const c of candidates) {
    const d = dist2(c, center);
    if (d < seedD) {
      seed = c;
      seedD = d;
    }
  }
  chosen.push(seed);

  const minSep2 = minSep * minSep;
  while (chosen.length < count) {
    let best: Vec2 | null = null;
    let bestScore = -1;
    for (const c of candidates) {
      let nearest = Infinity;
      let tooClose = false;
      for (const h of chosen) {
        const d = dist2(c, h);
        if (d < minSep2) {
          tooClose = true;
          break;
        }
        if (d < nearest) nearest = d;
      }
      if (tooClose) continue;
      if (nearest > bestScore) {
        bestScore = nearest;
        best = c;
      }
    }
    if (!best) {
      // Relax separation and retry once.
      if (minSep > 24) {
        minSep -= 6;
        continue;
      }
      break;
    }
    chosen.push(best);
  }

  return chosen.map((p) => ({ x: p.x, y: p.y }));
}

/** Drop / nudge authored holes that sit outside solid wood or overlap. */
export function sanitizeHoles(
  vertices: Vec2[],
  holes: Vec2[],
  opts?: { margin?: number; minSep?: number; voids?: Vec2[][] | null },
): Vec2[] {
  const margin = opts?.margin ?? 16;
  const minSep = opts?.minSep ?? 40;
  const minSep2 = minSep * minSep;
  const voids = opts?.voids ?? null;
  const solid = holes.filter((h) => isSolidHoleSite(h, vertices, margin * 0.6, voids));
  if (solid.length < holes.length || solid.length === 0) {
    return placeHolesInSolid(vertices, Math.max(holes.length, 3), opts);
  }
  const kept: Vec2[] = [];
  for (const h of solid) {
    if (kept.every((k) => dist2(k, h) >= minSep2)) kept.push({ ...h });
  }
  if (kept.length < holes.length) {
    return placeHolesInSolid(vertices, holes.length, opts);
  }
  return kept;
}
