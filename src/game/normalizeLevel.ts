import { getShape, transformVertex } from '../shapes/library';
import type { LevelDef } from '../types';

/** Fit level boards into play-local rectangle (0..w, 0..h) with padding. */
export function normalizeLevel(level: LevelDef, playW: number, playH: number): LevelDef {
  const pad = 36;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const b of level.boards) {
    const shape = getShape(b.shapeId);
    for (const v of shape.vertices) {
      const p = transformVertex(v, b.x, b.y, b.angle, b.scale);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }

  if (!Number.isFinite(minX)) return level;

  const bw = Math.max(40, maxX - minX);
  const bh = Math.max(40, maxY - minY);
  const availW = playW - pad * 2;
  const availH = playH - pad * 2;
  // Fill most of the play field (scale up small tutorial boards too)
  const scaleFit = Math.min(availW / bw, availH / bh) * 0.88;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const tx = playW / 2;
  const ty = playH / 2;

  return {
    ...level,
    boards: level.boards.map((b) => ({
      ...b,
      x: tx + (b.x - cx) * scaleFit,
      y: ty + (b.y - cy) * scaleFit,
      scale: b.scale * scaleFit,
    })),
    screws: level.screws.map((s) => ({ ...s })),
  };
}
