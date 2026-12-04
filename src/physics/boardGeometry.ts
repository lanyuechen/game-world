/**
 * Board rigid bodies for Matter.js.
 * - Concave outlines: Bodies.fromVertices + poly-decomp
 * - Nail holes: not CSG-cut (unstable hinges on long levers). Pass-through is
 *   enforced in ScrewWorld by ignoring pin contacts inside hole radii.
 */
import decomp from 'poly-decomp';
import Matter from 'matter-js';
import type { Vec2 } from '../types';

const { Bodies, Body, Common, Vertices } = Matter;

Common.setDecomp(decomp);

export const PHYSICS_HOLE_RADIUS = 15;

type BodyOpts = {
  friction: number;
  frictionAir: number;
  restitution: number;
  density: number;
  label: string;
  collisionFilter: { group: number; category: number; mask: number };
};

function signedArea(verts: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < verts.length; i++) {
    const j = (i + 1) % verts.length;
    a += verts[i].x * verts[j].y - verts[j].x * verts[i].y;
  }
  return a * 0.5;
}

export function ensureCcw(verts: Vec2[]): Vec2[] {
  return signedArea(verts) < 0 ? [...verts].reverse() : [...verts];
}

/** Extra collision padding so physics covers the white torn-paper rim. */
export const BOARD_COLLISION_PAD = 4;

/**
 * Expand a CCW polygon outward along averaged edge normals (mitered).
 * Used so board colliders enclose the visible sticker white lip.
 */
export function inflatePolygon(verts: Vec2[], pad: number): Vec2[] {
  if (pad <= 0 || verts.length < 3) return verts.map((v) => ({ ...v }));
  const outer = ensureCcw(verts);
  const n = outer.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = outer[(i - 1 + n) % n];
    const cur = outer[i];
    const next = outer[(i + 1) % n];
    const e1x = cur.x - prev.x;
    const e1y = cur.y - prev.y;
    const e2x = next.x - cur.x;
    const e2y = next.y - cur.y;
    const l1 = Math.hypot(e1x, e1y) || 1;
    const l2 = Math.hypot(e2x, e2y) || 1;
    // CCW outward normal = (dy, -dx)
    const n1x = e1y / l1;
    const n1y = -e1x / l1;
    const n2x = e2y / l2;
    const n2y = -e2x / l2;
    let nx = n1x + n2x;
    let ny = n1y + n2y;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    const cos = Math.max(0.25, n1x * nx + n1y * ny);
    const miter = Math.min(2.2, 1 / cos);
    out.push({ x: cur.x + nx * pad * miter, y: cur.y + ny * pad * miter });
  }
  return out;
}

export function holeRadiusForPolygon(outer: Vec2[], scale: number): number {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const v of outer) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  const minDim = Math.min(maxX - minX, maxY - minY);
  const wanted = PHYSICS_HOLE_RADIUS * Math.max(0.75, scale);
  return Math.max(8, Math.min(wanted, minDim * 0.28));
}

/**
 * Compound body from grid cell AABBs (used when the board has interior voids).
 * `parts` are already in world space (center + size); `angle` rotates each cell.
 */
export function createBoardPhysicsBodyFromParts(
  parts: Array<{ x: number; y: number; w: number; h: number }>,
  opts: BodyOpts,
  angle = 0,
): Matter.Body | null {
  if (!parts.length) return null;
  const pad = BOARD_COLLISION_PAD;
  const pieces = parts.map((p, i) =>
    Bodies.rectangle(p.x, p.y, Math.max(2, p.w + pad * 2), Math.max(2, p.h + pad * 2), {
      ...opts,
      angle,
      label: `${opts.label}:part${i}`,
    }),
  );
  const body = Body.create({
    parts: pieces,
    ...opts,
  });
  Body.setVelocity(body, { x: 0, y: 0 });
  Body.setAngularVelocity(body, 0);
  return body;
}

/**
 * Prefer a single rectangle when the outline is an axis-aligned box (stable hinges).
 * Otherwise concave-capable fromVertices + poly-decomp.
 * Nail holes are NOT cut here — pass-through is handled in ScrewWorld.
 * Interior wood voids use createBoardPhysicsBodyFromParts instead.
 */
export function createBoardPhysicsBody(
  outerWorld: Vec2[],
  _holeWorlds: Vec2[],
  _holeRadius: number,
  opts: BodyOpts,
): Matter.Body | null {
  const outer = ensureCcw(outerWorld);
  if (outer.length < 3) return null;

  const centre = Vertices.centre(outer as Matter.Vector[]);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const v of outer) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  const w = maxX - minX;
  const h = maxY - minY;

  const isAxisBox =
    outer.length === 4 &&
    outer.every(
      (v) =>
        (Math.abs(v.x - minX) < 0.6 || Math.abs(v.x - maxX) < 0.6) &&
        (Math.abs(v.y - minY) < 0.6 || Math.abs(v.y - maxY) < 0.6),
    );

  let body: Matter.Body | null = null;
  if (isAxisBox) {
    const pad = BOARD_COLLISION_PAD;
    body = Bodies.rectangle(centre.x, centre.y, w + pad * 2, h + pad * 2, opts);
  } else {
    const fat = inflatePolygon(outer, BOARD_COLLISION_PAD);
    const fatCentre = Vertices.centre(fat as Matter.Vector[]);
    body =
      Bodies.fromVertices(
        fatCentre.x,
        fatCentre.y,
        [fat as Matter.Vector[]],
        opts,
        true,
        0.01,
        10,
      ) ?? null;
  }
  if (!body) return null;

  Body.setVelocity(body, { x: 0, y: 0 });
  Body.setAngularVelocity(body, 0);
  return body;
}
