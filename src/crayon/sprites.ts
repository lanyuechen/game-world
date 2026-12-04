import type { Vec2 } from '../types';
import { createOffscreenCanvas, type GameCanvas } from '../platform/canvas';
import {
  COLOR_HEX,
  INK,
  boardLayerFill,
  drawCrayonPolygon,
  drawCrayonRoundRect,
  drawScrew,
  drawScrewHole,
  hashStr,
  lightenHex,
} from './draw';

export type CrayonSprite = {
  canvas: GameCanvas;
  /** Local-space origin on the canvas (drawImage at world - ax/-ay after rotate). */
  ax: number;
  ay: number;
};

const cache = new Map<string, CrayonSprite>();

export function clearCrayonSprites() {
  cache.clear();
}

function makeCanvas(w: number, h: number): GameCanvas {
  return createOffscreenCanvas(w, h);
}

function getOrBake(key: string, bake: () => CrayonSprite): CrayonSprite {
  const hit = cache.get(key);
  if (hit) return hit;
  const spr = bake();
  cache.set(key, spr);
  return spr;
}

/** Bake a crayon polygon in local space; (0,0) stays the draw origin. */
export function bakeCrayonPolygonSprite(
  key: string,
  points: Vec2[],
  opts: {
    fill: string;
    stroke?: string;
    seed: number;
    lineWidth?: number;
    wobble?: number;
    crayonFill?: boolean;
    pad?: number;
    /** Body-local hole centers punched fully transparent. */
    holesLocal?: Vec2[];
    holeRadius?: number;
    /** Interior wood cutouts (polygons) punched transparent. */
    voidsLocal?: Vec2[][];
  },
): CrayonSprite {
  return getOrBake(key, () => {
    const pad = opts.pad ?? 10;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const lw = opts.lineWidth ?? 3.2;
    const wob = opts.wobble ?? 0.55;
    const holeR = opts.holeRadius ?? 0;
    const margin = pad + lw + wob * 2 + 4 + holeR * 0.15;
    const ax = -minX + margin;
    const ay = -minY + margin;
    const canvas = makeCanvas(maxX - minX + margin * 2, maxY - minY + margin * 2);
    const ctx = canvas.getContext('2d')!;
    const shifted = points.map((p) => ({ x: p.x + ax, y: p.y + ay }));
    drawCrayonPolygon(ctx, shifted, {
      fill: opts.fill,
      stroke: opts.stroke ?? INK,
      seed: opts.seed,
      lineWidth: lw,
      wobble: wob,
      crayonFill: opts.crayonFill ?? true,
      alpha: 1,
    });
    // Punch interior voids, then stroke their rims.
    if (opts.voidsLocal?.length) {
      for (let vi = 0; vi < opts.voidsLocal.length; vi++) {
        const voidPoly = opts.voidsLocal[vi];
        if (voidPoly.length < 3) continue;
        const vs = voidPoly.map((p) => ({ x: p.x + ax, y: p.y + ay }));
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        ctx.moveTo(vs[0].x, vs[0].y);
        for (let i = 1; i < vs.length; i++) ctx.lineTo(vs[i].x, vs[i].y);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        // Ink edge on the wood; cream lip for the cutout is drawn by torn-paper rim.
        drawCrayonPolygon(ctx, vs, {
          fill: 'rgba(0,0,0,0)',
          stroke: opts.stroke ?? INK,
          seed: opts.seed * 17 + vi * 13,
          lineWidth: lw,
          wobble: wob * 0.85,
          crayonFill: false,
          alpha: 1,
        });
      }
    }
    // Punch seats transparent, then crayon rim (same hand-drawn stroke as bin holes /
    // board border width, ink black only — no cream fill).
    if (opts.holesLocal?.length && holeR > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000';
      for (const h of opts.holesLocal) {
        ctx.beginPath();
        ctx.arc(h.x + ax, h.y + ay, holeR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      for (let i = 0; i < opts.holesLocal.length; i++) {
        const h = opts.holesLocal[i];
        drawScrewHole(ctx, h.x + ax, h.y + ay, holeR, {
          seed: opts.seed * 31 + i * 17 + 3,
          stroke: opts.stroke ?? INK,
          fill: null,
          lineWidth: lw,
        });
      }
    }
    return { canvas, ax, ay };
  });
}

export function bakeRoundRectSprite(
  key: string,
  w: number,
  h: number,
  r: number,
  opts: {
    fill: string;
    stroke?: string;
    seed: number;
    lineWidth?: number;
    wobble?: number;
    crayonFill?: boolean;
    alpha?: number;
  },
): CrayonSprite {
  return getOrBake(key, () => {
    const pad = 8;
    const canvas = makeCanvas(w + pad * 2, h + pad * 2);
    const ctx = canvas.getContext('2d')!;
    drawCrayonRoundRect(ctx, pad, pad, w, h, r, {
      fill: opts.fill,
      stroke: opts.stroke ?? INK,
      seed: opts.seed,
      lineWidth: opts.lineWidth ?? 3,
      wobble: opts.wobble ?? 1.5,
      crayonFill: opts.crayonFill ?? true,
      alpha: opts.alpha ?? 1,
    });
    return { canvas, ax: pad, ay: pad };
  });
}

export function boardSprite(
  boardId: string,
  outlineLocal: Vec2[],
  variant: 'top' | 'under' | 'gray',
  seed: number,
  holesLocal: Vec2[] = [],
  holeRadius = 0,
  /** Absolute stack layer — drives distinct wood tone vs screws. */
  layer = 0,
  voidsLocal: Vec2[][] = [],
): CrayonSprite {
  const fill = boardLayerFill(layer, variant);
  const lineWidth = variant === 'top' ? 3.8 : variant === 'under' ? 2.8 : 2.4;
  const stroke = variant === 'gray' ? '#5A5652' : INK;
  const voidKey = voidsLocal.length
    ? `:v${voidsLocal.length}:${voidsLocal.reduce((n, v) => n + v.length, 0)}`
    : '';
  return bakeCrayonPolygonSprite(
    `board:${boardId}:L${layer}:${variant}:h${holesLocal.length}:r${holeRadius}${voidKey}`,
    outlineLocal,
    {
      fill,
      stroke,
      seed,
      lineWidth,
      // Subtle hand-drawn edge jitter (keep holes visually glued)
      wobble: variant === 'top' ? 0.8 : variant === 'under' ? 0.65 : 0.55,
      crayonFill: true,
      pad: 12,
      holesLocal,
      holeRadius,
      voidsLocal,
    },
  );
}

export function screwSprite(
  colorKey: string,
  r: number,
  opts: { muted?: boolean; seed: number },
): CrayonSprite {
  const muted = opts.muted ? 1 : 0;
  const key = `screw:${colorKey}:r${r}:m${muted}:s${opts.seed}`;
  return getOrBake(key, () => {
    const pad = Math.ceil(r * 0.45 + 6);
    const size = r * 2 + pad * 2;
    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const cy = size / 2;
    drawScrew(ctx, cx, cy, r, colorKey, {
      seed: opts.seed,
      muted: !!opts.muted,
      alpha: 1,
    });
    return { canvas, ax: cx, ay: cy };
  });
}

export function holeSprite(
  r: number,
  opts: { seed: number; stroke?: string },
): CrayonSprite {
  const stroke = opts.stroke ?? INK;
  const key = `hole:r${r}:s${opts.seed}:${stroke}`;
  return getOrBake(key, () => {
    const pad = Math.ceil(r * 0.35 + 5);
    const size = r * 2 + pad * 2;
    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const cy = size / 2;
    drawScrewHole(ctx, cx, cy, r, {
      seed: opts.seed,
      stroke,
      alpha: 1,
    });
    return { canvas, ax: cx, ay: cy };
  });
}

export function binPanelSprite(
  index: number,
  w: number,
  h: number,
  colorKey: string | null,
): CrayonSprite {
  const hex = colorKey ? COLOR_HEX[colorKey] : null;
  const key = `bin:${index}:${colorKey ?? 'empty'}:${w}x${h}`;
  return bakeRoundRectSprite(key, w, h, 14, {
    fill: hex ? lightenHex(hex.fill, 0.78) : '#EFE0C8',
    stroke: hex ? hex.fill : INK,
    seed: 800 + index * 17 + (colorKey ? hashStr(colorKey) % 50 : 0),
    lineWidth: hex ? 3.4 : 2.8,
    wobble: 1.5,
    crayonFill: true,
  });
}

export function lockedBinSprite(index: number, w: number, h: number): CrayonSprite {
  return bakeRoundRectSprite(`bin:locked:${index}:${w}x${h}`, w, h, 14, {
    fill: '#D9CBB4',
    stroke: 'rgba(58,42,26,0.45)',
    seed: 700 + index,
    lineWidth: 2.8,
    wobble: 1.5,
    crayonFill: true,
  });
}

export function bufferTraySprite(w: number, h: number): CrayonSprite {
  return bakeRoundRectSprite(`buffer:${w}x${h}`, w, h, 16, {
    fill: '#EAD7B8',
    stroke: INK,
    seed: 901,
    lineWidth: 3,
    wobble: 1.6,
    crayonFill: true,
  });
}

export function playFieldSprite(w: number, h: number): CrayonSprite {
  return bakeRoundRectSprite(`field:${w}x${h}`, w, h, 20, {
    fill: '#F8F0E2',
    stroke: 'rgba(58,42,26,0.55)',
    seed: 42,
    lineWidth: 3.2,
    wobble: 2.2,
    crayonFill: true,
    alpha: 0.92,
  });
}

/**
 * Editor play-field frame: flat cream panel + hand-drawn stroke
 * (no wax scribble fill — keeps a clean white/cream ground).
 */
export function playFieldFrameSprite(w: number, h: number): CrayonSprite {
  return bakeRoundRectSprite(`fieldFrame:${w}x${h}`, w, h, 20, {
    fill: '#F8F0E2',
    stroke: 'rgba(58,42,26,0.55)',
    seed: 42,
    lineWidth: 3.2,
    wobble: 2.2,
    crayonFill: false,
    alpha: 0.92,
  });
}

/** HUD level name chip (e.g. 第2关) — wobble stroke + wax fill. */
export function levelTagSprite(w: number, h: number): CrayonSprite {
  return bakeRoundRectSprite(`levelTag:${w}x${h}`, w, h, 14, {
    fill: '#F0E2CC',
    stroke: INK,
    seed: 311,
    lineWidth: 2.8,
    wobble: 1.35,
    crayonFill: true,
  });
}

/** Modal panel for fail / revive dialog. */
export function failPanelSprite(w: number, h: number): CrayonSprite {
  return bakeRoundRectSprite(`failPanel:${w}x${h}`, w, h, 28, {
    fill: '#F6E8D0',
    stroke: INK,
    seed: 808,
    lineWidth: 3.4,
    wobble: 2.0,
    crayonFill: true,
  });
}

/** Shared settings / home modal panel. */
export function settingsPanelSprite(w: number, h: number): CrayonSprite {
  return bakeRoundRectSprite(`settingsPanel:${w}x${h}`, w, h, 28, {
    fill: '#F6E8D0',
    stroke: INK,
    seed: 909,
    lineWidth: 3.4,
    wobble: 2.0,
    crayonFill: true,
  });
}

/** Hand-drawn UI button face (stable wobble via seed). */
export function uiBtnSprite(
  w: number,
  h: number,
  seedKey: string,
  opts?: { fill?: string },
): CrayonSprite {
  const seed = 1000 + (hashStr(seedKey) % 9000);
  return bakeRoundRectSprite(`uiBtn:${w}x${h}:${seedKey}:${opts?.fill ?? ''}`, w, h, 18, {
    fill: opts?.fill ?? '#F7D9A8',
    stroke: INK,
    seed,
    lineWidth: 3.1,
    wobble: 1.55,
    crayonFill: true,
  });
}

/** Compact toggle chip for settings rows. */
export function toggleChipSprite(w: number, h: number, on: boolean): CrayonSprite {
  return bakeRoundRectSprite(`toggle:${w}x${h}:${on ? 1 : 0}`, w, h, h / 2, {
    fill: on ? '#8FBF6A' : '#D9CBB4',
    stroke: on ? '#3F6A38' : INK,
    seed: on ? 1201 : 1202,
    lineWidth: 2.6,
    wobble: 1.15,
    crayonFill: true,
  });
}

/** Circular crayon HUD button (pause / settings). */
export function circleBtnSprite(diameter: number, seedKey: string): CrayonSprite {
  const seed = 2000 + (hashStr(seedKey) % 7000);
  return bakeRoundRectSprite(`circleBtn:${diameter}:${seedKey}`, diameter, diameter, diameter / 2, {
    fill: '#F7D9A8',
    stroke: INK,
    seed,
    lineWidth: 3,
    wobble: 1.25,
    crayonFill: true,
  });
}

/** Prop card on the bottom bar. */
export function propBtnSprite(w: number, h: number, seedKey: string): CrayonSprite {
  return bakeRoundRectSprite(`propBtn:${w}x${h}:${seedKey}`, w, h, 20, {
    fill: '#F3E0C4',
    stroke: INK,
    seed: 3000 + (hashStr(seedKey) % 5000),
    lineWidth: 3.1,
    wobble: 1.5,
    crayonFill: true,
  });
}

/** Small count badge for prop cards. */
export function propBadgeSprite(diameter: number, empty: boolean): CrayonSprite {
  return bakeRoundRectSprite(
    `propBadge:${diameter}:${empty ? 0 : 1}`,
    diameter,
    diameter,
    diameter / 2,
    {
      fill: empty ? '#D9CBB4' : '#E85D4C',
      stroke: empty ? '#6B4E32' : '#8B2E22',
      seed: empty ? 4102 : 4101,
      lineWidth: 2.2,
      wobble: 0.9,
      crayonFill: true,
    },
  );
}

/** Empty progress track (cream tray). */
export function progressTrackSprite(w: number, h: number): CrayonSprite {
  return bakeRoundRectSprite(`progressTrack:${w}x${h}`, w, h, h / 2, {
    fill: '#EFE0C8',
    stroke: INK,
    seed: 515,
    lineWidth: 2.6,
    wobble: 1.2,
    crayonFill: true,
  });
}

/** Full-width wax fill; clip horizontally when drawing partial progress. */
export function progressFillSprite(w: number, h: number): CrayonSprite {
  return bakeRoundRectSprite(`progressFill:${w}x${h}`, w, h, h / 2, {
    fill: '#8FBF6A',
    stroke: '#3F6A38',
    seed: 617,
    lineWidth: 2.2,
    wobble: 1.05,
    crayonFill: true,
  });
}

export function drawSprite(
  ctx: CanvasRenderingContext2D,
  spr: CrayonSprite,
  x: number,
  y: number,
  opts?: { angle?: number; scale?: number; alpha?: number },
) {
  const angle = opts?.angle ?? 0;
  const scale = opts?.scale ?? 1;
  const alpha = opts?.alpha ?? 1;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  if (angle) ctx.rotate(angle);
  if (scale !== 1) ctx.scale(scale, scale);
  ctx.drawImage(spr.canvas as CanvasImageSource, -spr.ax, -spr.ay);
  ctx.restore();
}

export function drawSpriteAt(
  ctx: CanvasRenderingContext2D,
  spr: CrayonSprite,
  x: number,
  y: number,
  opts?: { alpha?: number },
) {
  ctx.save();
  ctx.globalAlpha *= opts?.alpha ?? 1;
  ctx.drawImage(spr.canvas as CanvasImageSource, x - spr.ax, y - spr.ay);
  ctx.restore();
}
