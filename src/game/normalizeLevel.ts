import { getShape, transformVertex } from '../shapes/library';
import type { LevelDef } from '../types';

/**
 * Level JSON may carry stale screw locals from an older shape origin.
 * When counts match, rebind each board's screws to the shape's current nail seats
 * so boards and nails stay aligned after design edits.
 */
function syncScrewLocalsToShapes(level: LevelDef): LevelDef {
  const screws = level.screws.map((s) => ({ ...s, local: { ...s.local } }));
  for (const b of level.boards) {
    let holes;
    try {
      holes = getShape(b.shapeId).defaultHoles;
    } catch {
      continue;
    }
    const mine = screws.filter((s) => s.boardId === b.id);
    if (!holes.length || mine.length !== holes.length) continue;
    mine.forEach((s, i) => {
      s.local = { x: holes[i].x, y: holes[i].y };
    });
  }
  return { ...level, screws };
}

/** Fit level boards into play-local rectangle (0..w, 0..h) with padding. */
export function normalizeLevel(level: LevelDef, playW: number, playH: number): LevelDef {
  const synced = syncScrewLocalsToShapes(level);
  const pad = 36;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const b of synced.boards) {
    const shape = getShape(b.shapeId);
    for (const v of shape.vertices) {
      const p = transformVertex(v, b.x, b.y, b.angle, b.scale);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }

  if (!Number.isFinite(minX)) return synced;

  const bw = Math.max(40, maxX - minX);
  const bh = Math.max(40, maxY - minY);
  const availW = playW - pad * 2;
  const availH = playH - pad * 2;
  // Keep authored unit↔hole ratio: never scale UP (screws are fixed design px).
  // Only shrink when the layout overflows the play field.
  const scaleFit = Math.min(1, Math.min(availW / bw, availH / bh) * 0.96);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const tx = playW / 2;
  const ty = playH / 2;

  return {
    ...synced,
    boards: synced.boards.map((b) => ({
      ...b,
      x: tx + (b.x - cx) * scaleFit,
      y: ty + (b.y - cy) * scaleFit,
      scale: b.scale * scaleFit,
    })),
    screws: synced.screws.map((s) => ({ ...s, local: { ...s.local } })),
  };
}
