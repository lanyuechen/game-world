/**
 * Shared in-game style board paint for shape gallery.
 * Always authors at design scale 1 (same as play), then fits via ctx transform
 * so board∶nail∶stroke ratios stay correct when shrunk into a cell.
 */
import { drawTornPaperRim, hashStr } from '../crayon/draw';
import { boardSprite, drawSprite, screwSprite } from '../crayon/sprites';
import { SCREW_HOLE_RADIUS, SCREW_RADIUS } from '../physics/ScrewWorld';
import type { ScrewColor, ShapeDef, Vec2 } from '../types';

const NAIL_COLORS: ScrewColor[] = [
  'red',
  'blue',
  'green',
  'orange',
  'purple',
  'teal',
  'brown',
  'pink',
];

export function shapeLocalBBox(shape: ShapeDef) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const v of shape.vertices) {
    minX = Math.min(minX, v.x);
    maxX = Math.max(maxX, v.x);
    minY = Math.min(minY, v.y);
    maxY = Math.max(maxY, v.y);
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
}

function seedFromId(id: string) {
  return [...id].reduce((a, c) => a + c.charCodeAt(0), 0);
}

/**
 * Paint a shape centered at (cx,cy). `fit` uniformly scales the whole stack
 * (board + rim + screws) so proportions match in-game scale=1.
 * `cacheKey` overrides sprite cache id (needed while live-editing a draft).
 * `centerOnBBox` (default true) centers the vertex AABB on (cx,cy) — needed for
 * user shapes that aren't drawn around the design-grid origin.
 */
export function paintShapePreview(
  ctx: CanvasRenderingContext2D,
  shape: ShapeDef,
  cx: number,
  cy: number,
  fit: number,
  opts?: {
    cacheKey?: string;
    /** Force wood tone layer; default from difficultyTag. */
    layer?: number;
    /** When false, keep local origin at (cx,cy) (editor grid alignment). */
    centerOnBBox?: boolean;
  },
) {
  const seed = seedFromId(shape.id);
  const layer =
    opts?.layer ??
    (shape.difficultyTag === 'hard' ? 2 : shape.difficultyTag === 'mid' ? 1 : 0);
  const outline = shape.vertices.map((v) => ({ ...v }));
  const holes = shape.defaultHoles.map((h) => ({ ...h }));
  const voids = (shape.voids ?? []).map((v) => v.map((p) => ({ ...p })));
  const spr = boardSprite(
    opts?.cacheKey ?? `preview:${shape.id}`,
    outline,
    'top',
    seed,
    holes,
    SCREW_HOLE_RADIUS,
    layer,
    voids,
  );

  const poly: Vec2[] = outline.map((v) => ({ x: v.x, y: v.y }));
  const lift = 2.4;
  const s = Math.max(0.05, fit);
  const centerOnBBox = opts?.centerOnBBox !== false;
  const box = shapeLocalBBox(shape);
  const ox = centerOnBBox ? (box.minX + box.maxX) / 2 : 0;
  const oy = centerOnBBox ? (box.minY + box.maxY) / 2 : 0;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.translate(-ox, -oy);

  ctx.save();
  ctx.shadowColor = `rgba(18, 10, 6, ${0.58 + lift * 0.06})`;
  ctx.shadowBlur = 11 + lift * 4.5;
  ctx.shadowOffsetX = 3 + lift * 1.8;
  ctx.shadowOffsetY = 4 + lift * 2.4;
  drawSprite(ctx, spr, 0, 0, { alpha: 1 });
  ctx.restore();

  if (poly.length >= 3) {
    drawTornPaperRim(ctx, poly, {
      seed: seed * 13 + 5,
      width: 7 + lift * 0.6,
      color: '#FFFCF6',
      alpha: 1,
      voids,
    });
  }

  drawSprite(ctx, spr, 0, 0, { alpha: 1 });

  shape.defaultHoles.forEach((h, i) => {
    const color = NAIL_COLORS[i % NAIL_COLORS.length];
    drawSprite(
      ctx,
      screwSprite(color, SCREW_RADIUS, { seed: hashStr(`${shape.id}-n${i}`) }),
      h.x,
      h.y,
    );
  });

  ctx.restore();
}
