import type { Vec2 } from '../types';
import { handFontCss } from './font';

export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const PAPER = '#F3E6D0';
export const INK = '#3A2A1A';

export const COLOR_HEX: Record<string, { fill: string; stroke: string }> = {
  red: { fill: '#E85D4C', stroke: '#8B2E22' },
  blue: { fill: '#4C8FE8', stroke: '#1E4A8B' },
  green: { fill: '#5CB85C', stroke: '#2E6B2E' },
  orange: { fill: '#F0A04B', stroke: '#8B5A1E' },
  purple: { fill: '#9B6BDF', stroke: '#4A2A7A' },
  teal: { fill: '#3CB8A8', stroke: '#1E6B60' },
  brown: { fill: '#C48A5A', stroke: '#6B3E1E' },
  pink: { fill: '#E87AA8', stroke: '#8B3A5A' },
};

function parseHex(hex: string): { r: number; g: number; b: number } {
  const n = hex.replace('#', '');
  return {
    r: parseInt(n.slice(0, 2), 16),
    g: parseInt(n.slice(2, 4), 16),
    b: parseInt(n.slice(4, 6), 16),
  };
}

function toHex(r: number, g: number, b: number): string {
  const to = (c: number) =>
    Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** Mix hex color toward white (t=0 same, t=1 white). */
export function lightenHex(hex: string, t = 0.72): string {
  const { r, g, b } = parseHex(hex);
  const mix = (c: number) => c + (255 - c) * t;
  return toHex(mix(r), mix(g), mix(b));
}

/** Mix hex toward black. */
export function darkenHex(hex: string, t = 0.35): string {
  const { r, g, b } = parseHex(hex);
  const mix = (c: number) => c * (1 - t);
  return toHex(mix(r), mix(g), mix(b));
}

/**
 * Per-layer board wax fills — muted / creamy so they never read as screw heads
 * (screws stay saturated in COLOR_HEX). Index = absolute board.layer.
 */
export const BOARD_LAYER_FILLS = [
  '#E8D29A', // butter honey
  '#A9C9B4', // sage wash
  '#C8B6DA', // lilac chalk
  '#E2BBA0', // apricot cream
  '#A9BDCF', // powder slate
  '#D2C67A', // straw
  '#D4AAB8', // dusty rose chalk
  '#B5C9A0', // olive mist
] as const;

/** Fill for a board at absolute `layer` (cycles if stack is deeper than palette). */
export function boardLayerFill(layer: number, variant: 'top' | 'under' | 'gray' = 'top'): string {
  if (variant === 'gray') return '#9A9590';
  const idx =
    ((layer % BOARD_LAYER_FILLS.length) + BOARD_LAYER_FILLS.length) % BOARD_LAYER_FILLS.length;
  const base = BOARD_LAYER_FILLS[idx];
  return variant === 'under' ? darkenHex(base, 0.12) : base;
}

/**
 * Wax crayon fill: paper peeks through dense diagonal strokes with uneven pressure.
 * Matches the “手绘蜡笔涂色” look (not a flat solid fill).
 */
function paintCrayonWax(
  ctx: CanvasRenderingContext2D,
  clipPath: () => void,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  fill: string,
  seed: number,
  alpha: number,
) {
  const rnd = mulberry32(seed);
  const { minX, maxX, minY, maxY } = bounds;
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const base = lightenHex(fill, 0.55);
  const mid = fill;
  const shade = darkenHex(fill, 0.28);
  const hi = lightenHex(fill, 0.78);

  ctx.save();
  clipPath();
  ctx.clip();

  // Soft underlayer — crayon covers most of it with thick wax strokes
  ctx.globalAlpha = alpha * 0.42;
  ctx.fillStyle = base;
  ctx.fillRect(minX - 2, minY - 2, w + 4, h + 4);

  const strokePass = (
    color: string,
    a: number,
    step: number,
    angle: number,
    width: number,
  ) => {
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // Cover the bbox with parallel scribble lines in `angle` direction.
    const diag = Math.hypot(w, h);
    for (let d = -diag; d <= diag; d += step) {
      ctx.globalAlpha = alpha * a * (0.62 + rnd() * 0.38);
      ctx.lineWidth = width * (0.75 + rnd() * 0.55);
      const ox = minX + w / 2 + cos * d;
      const oy = minY + h / 2 + sin * d;
      // Perpendicular direction for the stroke run
      const px = -sin;
      const py = cos;
      const jitter = (rnd() - 0.5) * 4.5;
      ctx.beginPath();
      const segs = 4 + ((rnd() * 4) | 0);
      for (let s = 0; s <= segs; s++) {
        const t = (s / segs) * 2 - 1;
        const len = diag * 0.55;
        const x = ox + px * t * len + (rnd() - 0.5) * 3.2 + jitter;
        const y = oy + py * t * len + (rnd() - 0.5) * 3.2;
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  };

  // Chunky wax crayon — strokes run top-right → bottom-left (／)
  strokePass(mid, 0.72, 5.8, 0.78, 7.2);
  strokePass(shade, 0.38, 7.5, 0.62, 5.4);
  strokePass(hi, 0.28, 8.5, 0.92, 4.6);
  // Light cross grain (near-perpendicular)
  strokePass(mid, 0.22, 9.5, -0.72, 4.2);

  // Paper tooth speckles
  ctx.globalAlpha = alpha * 0.18;
  ctx.fillStyle = '#FFF8EE';
  const dots = Math.min(120, ((w * h) / 140) | 0);
  for (let i = 0; i < dots; i++) {
    ctx.fillRect(minX + rnd() * w, minY + rnd() * h, 1.4, 1.4);
  }

  ctx.restore();
}

export function drawPaperBackground(ctx: CanvasRenderingContext2D, w: number, h: number, seed = 1) {
  const rnd = mulberry32(seed);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#F7EBDA');
  g.addColorStop(0.5, PAPER);
  g.addColorStop(1, '#E8D4B8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.globalAlpha = 0.08;
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = rnd() > 0.5 ? '#8B6914' : '#5A4632';
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h, 0.6 + rnd() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(90,70,50,0.04)';
  ctx.lineWidth = 1;
  for (let y = 40; y < h; y += 28) {
    ctx.beginPath();
    ctx.moveTo(0, y + Math.sin(y * 0.05) * 2);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.restore();
}

function wobblePoly(points: Vec2[], seed: number, amount = 2.2): Vec2[] {
  const rnd = mulberry32(seed);
  return points.map((p) => ({
    x: p.x + (rnd() - 0.5) * amount * 2,
    y: p.y + (rnd() - 0.5) * amount * 2,
  }));
}

/**
 * Resample closed polygon edges and jitter along the normal so long sides
 * look hand-drawn instead of ruler-straight.
 */
function crayonOutline(
  points: Vec2[],
  seed: number,
  amount: number,
  spacing = 10,
): Vec2[] {
  const rnd = mulberry32(seed);
  const n = points.length;
  if (n < 3) return wobblePoly(points, seed, amount);
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const steps = Math.max(1, Math.ceil(len / spacing));
    const nx = -dy / len;
    const ny = dx / len;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      // Soften jitter near vertices so corners don't explode
      const edgeFade = Math.sin(t * Math.PI);
      const j = (rnd() - 0.5) * amount * 2 * (0.35 + 0.65 * edgeFade);
      const along = (rnd() - 0.5) * amount * 0.45 * edgeFade;
      out.push({
        x: a.x + dx * t + nx * j + (dx / len) * along,
        y: a.y + dy * t + ny * j + (dy / len) * along,
      });
    }
  }
  return out;
}

function strokePolyline(
  ctx: CanvasRenderingContext2D,
  pts: Vec2[],
  closed = true,
) {
  if (pts.length < 2) return;
  ctx.beginPath();
  appendPolyline(ctx, pts, closed);
}

/** Append a closed/open polyline to the current path (no beginPath). */
function appendPolyline(
  ctx: CanvasRenderingContext2D,
  pts: Vec2[],
  closed = true,
) {
  if (pts.length < 2) return;
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  if (closed) ctx.closePath();
}

/**
 * Jagged outline biased along edge normals — torn / ripped paper edge.
 * `bias` > 0 pushes mostly outward, < 0 inward.
 */
function tornOutline(
  points: Vec2[],
  seed: number,
  amount: number,
  spacing: number,
  bias: number,
): Vec2[] {
  const rnd = mulberry32(seed);
  const n = points.length;
  if (n < 3) return points;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const steps = Math.max(2, Math.ceil(len / spacing));
    const nx = -dy / len;
    const ny = dx / len;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const edgeFade = 0.35 + 0.65 * Math.sin(t * Math.PI);
      // Mild fiber variation — avoid deep nicks
      const nick = amount * (0.35 + rnd() * 0.55);
      const j = (bias >= 0 ? nick : -nick) * Math.abs(bias) * edgeFade;
      const along = (rnd() - 0.5) * amount * 0.55 * edgeFade;
      out.push({
        x: a.x + dx * t + nx * j + (dx / len) * along,
        y: a.y + dy * t + ny * j + (dy / len) * along,
      });
    }
  }
  return out;
}

/**
 * Cream torn-paper backing under a board (sticker / ripped edge).
 * Fills only the outer lip ring (evenodd), not the board interior — so
 * interior voids stay empty instead of solid white. Optional void polys get
 * a white stroke rim (no fill). Place UNDER the board so the lip peeks out.
 */
export function drawTornPaperRim(
  ctx: CanvasRenderingContext2D,
  points: Vec2[],
  opts: {
    seed: number;
    /** Approximate rim thickness peeking outside the board. */
    width?: number;
    color?: string;
    alpha?: number;
    /** Interior cutouts — stroked white, never filled. */
    voids?: Vec2[][];
  },
) {
  if (points.length < 3) return;
  const width = opts.width ?? 8;
  const color = opts.color ?? '#FFFCF6';
  // Mild jaggedness only — mostly a soft white lip, not shredded
  const outer = tornOutline(points, opts.seed, width * 0.28, 7, 1);
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  cx /= points.length;
  cy /= points.length;
  const inflated = outer.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    const push = width * 0.75;
    return { x: p.x + (dx / len) * push, y: p.y + (dy / len) * push };
  });

  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.fillStyle = color;
  // Outer inflated ∪ board outline → evenodd leaves only the rim annulus.
  ctx.beginPath();
  appendPolyline(ctx, inflated, true);
  appendPolyline(ctx, points, true);
  ctx.fill('evenodd');

  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.8, width * 0.22);
  strokePolyline(ctx, inflated, true);
  ctx.stroke();

  // Void cutouts: white paper edge only (no interior fill).
  const voids = opts.voids;
  if (voids?.length) {
    ctx.lineWidth = Math.max(2.4, width * 0.42);
    for (let i = 0; i < voids.length; i++) {
      const voidPoly = voids[i];
      if (voidPoly.length < 3) continue;
      const jagged = tornOutline(voidPoly, opts.seed + 41 + i * 9, width * 0.18, 6, -1);
      strokePolyline(ctx, jagged, true);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawCrayonPolygon(
  ctx: CanvasRenderingContext2D,
  points: Vec2[],
  opts: {
    fill: string;
    stroke?: string;
    seed: number;
    lineWidth?: number;
    alpha?: number;
    /** edge jitter in px; boards want ~2.5–3.5 for crayon outline */
    wobble?: number;
    /** Wax scribble fill (paper tooth + directional strokes). */
    crayonFill?: boolean;
  },
) {
  if (points.length < 3) return;
  const amount = opts.wobble ?? 2.4;
  const wob = crayonOutline(points, opts.seed, amount, 12);
  const alpha = opts.alpha ?? 1;
  ctx.save();

  const path = () => strokePolyline(ctx, wob, true);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of wob) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }

  if (opts.crayonFill) {
    paintCrayonWax(ctx, path, { minX, maxX, minY, maxY }, opts.fill, opts.seed + 99, alpha);
  } else {
    ctx.globalAlpha = alpha;
    path();
    ctx.fillStyle = opts.fill;
    ctx.fill();
    const wob2 = crayonOutline(points, opts.seed + 17, amount * 0.65, 11);
    ctx.globalAlpha = alpha * 0.35;
    ctx.fillStyle = opts.fill;
    strokePolyline(ctx, wob2, true);
    ctx.fill();
  }

  // Uneven marker outline — width varies along the path
  const lw = opts.lineWidth ?? 3.2;
  const ink = opts.stroke ?? INK;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = ink;

  // Base dark pass
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lw * (0.85 + (mulberry32(opts.seed + 3)() * 0.35));
  path();
  ctx.stroke();

  // Soft second pass (light hand re-trace)
  const wob2 = crayonOutline(points, opts.seed + 41, amount * 1.05, 13);
  ctx.globalAlpha = alpha * 0.4;
  ctx.lineWidth = lw * 0.55;
  strokePolyline(ctx, wob2, true);
  ctx.stroke();

  // Sparse third scribble — hint of uneven pressure, not ragged
  const wob3 = crayonOutline(points, opts.seed + 77, amount * 1.15, 18);
  const rnd = mulberry32(opts.seed + 91);
  ctx.strokeStyle = ink;
  ctx.globalAlpha = alpha * 0.22;
  for (let i = 0; i < wob3.length; i++) {
    if (rnd() < 0.55) continue;
    const a = wob3[i];
    const b = wob3[(i + 1) % wob3.length];
    ctx.lineWidth = lw * (0.3 + rnd() * 0.4);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

/** Empty screw socket — bin/buffer fill, or transparent punched board seats. */
export function drawScrewHole(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  opts: {
    seed: number;
    alpha?: number;
    /** Optional rim tint (defaults to ink). */
    stroke?: string;
    /** Seat fill; `null` = fully transparent (board punch rim only). */
    fill?: string | null;
    /** Outline width; defaults match bin sockets. */
    lineWidth?: number;
  },
) {
  drawCrayonCircle(ctx, x, y, r, {
    fill: opts.fill === null ? 'rgba(0,0,0,0)' : (opts.fill ?? '#EDE0CC'),
    stroke: opts.stroke ?? INK,
    seed: opts.seed,
    lineWidth: opts.lineWidth ?? Math.max(2, r * 0.16),
    alpha: opts.alpha ?? 1,
    wobble: 0.07,
    crayonFill: opts.fill === null ? false : undefined,
  });
}

/** Colored screw head with center cross — used on boards, flights, bins, buffer. */
export function drawScrew(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  colorKey: string,
  opts: {
    seed: number;
    alpha?: number;
    angle?: number;
    scale?: number;
    muted?: boolean;
  },
) {
  const hex = COLOR_HEX[colorKey] ?? { fill: '#888', stroke: '#444' };
  const fill = opts.muted ? '#A09080' : hex.fill;
  const stroke = opts.muted ? '#5A5048' : hex.stroke;
  const scale = opts.scale ?? 1;
  const angle = opts.angle ?? 0;
  const alpha = opts.alpha ?? 1;
  const rr = r * scale;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha = alpha;

  drawCrayonCircle(ctx, 0, 0, rr, {
    fill,
    stroke,
    seed: opts.seed,
    lineWidth: Math.max(2, rr * 0.16),
    wobble: 0.08,
    alpha: 1,
  });

  // Rim highlight
  ctx.globalAlpha = alpha * 0.35;
  ctx.strokeStyle = '#FFF8EE';
  ctx.lineWidth = Math.max(1.2, rr * 0.1);
  ctx.beginPath();
  ctx.arc(0, 0, rr * 0.72, -0.9, 0.6);
  ctx.stroke();

  // Center cross slot
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(2, rr * 0.18);
  ctx.lineCap = 'round';
  const arm = rr * 0.42;
  ctx.beginPath();
  ctx.moveTo(-arm, 0);
  ctx.lineTo(arm, 0);
  ctx.moveTo(0, -arm);
  ctx.lineTo(0, arm);
  ctx.stroke();
  ctx.restore();
}

export function drawCrayonCircle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  opts: {
    fill: string;
    stroke?: string;
    seed: number;
    alpha?: number;
    lineWidth?: number;
    /** 0 = perfect circle (for nail holes); default crayon wobble */
    wobble?: number;
    crayonFill?: boolean;
  },
) {
  const wobble = opts.wobble ?? 0.16;
  const rnd = mulberry32(opts.seed);
  const pts: Vec2[] = [];
  const n = wobble < 0.04 ? 20 : 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (1 - wobble * 0.5 + rnd() * wobble);
    pts.push({ x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr });
  }
  drawCrayonPolygon(ctx, pts, { ...opts, seed: opts.seed });
}

export function drawCrayonText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: { size?: number; color?: string; align?: CanvasTextAlign; baseline?: CanvasTextBaseline } = {},
) {
  ctx.save();
  // ZCOOL KuaiLe is single-weight — avoid synthetic bold.
  ctx.font = handFontCss(opts.size ?? 28);
  ctx.fillStyle = opts.color ?? INK;
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = opts.baseline ?? 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Small padlock icon (body + shackle), bbox centered at (x, y). */
export function drawLockIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 22,
  color = INK,
) {
  const s = size;
  const bodyW = s * 0.7;
  const bodyH = s * 0.48;
  const shackleR = bodyW * 0.3;
  const totalH = shackleR + bodyH;
  const bodyY = y - totalH / 2 + shackleR;
  const bodyX = x - bodyW / 2;
  const shackleCy = bodyY;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.8, s * 0.11);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Shackle
  ctx.beginPath();
  ctx.arc(x, shackleCy, shackleR, Math.PI, 0, false);
  ctx.stroke();
  // Body
  const rr = Math.max(1.6, s * 0.07);
  ctx.beginPath();
  ctx.moveTo(bodyX + rr, bodyY);
  ctx.lineTo(bodyX + bodyW - rr, bodyY);
  ctx.quadraticCurveTo(bodyX + bodyW, bodyY, bodyX + bodyW, bodyY + rr);
  ctx.lineTo(bodyX + bodyW, bodyY + bodyH - rr);
  ctx.quadraticCurveTo(bodyX + bodyW, bodyY + bodyH, bodyX + bodyW - rr, bodyY + bodyH);
  ctx.lineTo(bodyX + rr, bodyY + bodyH);
  ctx.quadraticCurveTo(bodyX, bodyY + bodyH, bodyX, bodyY + bodyH - rr);
  ctx.lineTo(bodyX, bodyY + rr);
  ctx.quadraticCurveTo(bodyX, bodyY, bodyX + rr, bodyY);
  ctx.closePath();
  ctx.globalAlpha = 0.92;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.stroke();
  // Keyhole
  ctx.fillStyle = '#F3E6D0';
  ctx.beginPath();
  ctx.arc(x, bodyY + bodyH * 0.36, s * 0.065, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(x - s * 0.035, bodyY + bodyH * 0.36, s * 0.07, bodyH * 0.34);
  ctx.restore();
}

/** Plus / add icon centered at (x, y). */
export function drawPlusIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 20,
  color = INK,
) {
  const arm = size * 0.42;
  const thick = Math.max(2.4, size * 0.16);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = thick;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - arm, y);
  ctx.lineTo(x + arm, y);
  ctx.moveTo(x, y - arm);
  ctx.lineTo(x, y + arm);
  ctx.stroke();
  ctx.restore();
}

/** Pause icon (two bars). */
export function drawPauseIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 22,
  color = INK,
) {
  const barW = size * 0.18;
  const barH = size * 0.55;
  const gap = size * 0.14;
  const drawBar = (bx: number) => {
    roundRectPath(ctx, bx, y - barH / 2, barW, barH, barW * 0.35);
    ctx.fill();
  };
  ctx.save();
  ctx.fillStyle = color;
  drawBar(x - gap / 2 - barW);
  drawBar(x + gap / 2);
  ctx.restore();
}

/** Back chevron (←) for circular corner buttons. */
export function drawBackIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 26,
  color = INK,
) {
  const s = size;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, s * 0.14);
  // Shaft
  ctx.beginPath();
  ctx.moveTo(x + s * 0.28, y);
  ctx.lineTo(x - s * 0.22, y);
  ctx.stroke();
  // Arrow head
  ctx.beginPath();
  ctx.moveTo(x - s * 0.08, y - s * 0.28);
  ctx.lineTo(x - s * 0.32, y);
  ctx.lineTo(x - s * 0.08, y + s * 0.28);
  ctx.stroke();
  ctx.restore();
}

/** Music note icon (eighth note). */
export function drawMusicNoteIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 26,
  color = INK,
) {
  const s = size;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2.4, s * 0.12);

  // Note head (tilted oval).
  ctx.beginPath();
  ctx.ellipse(x - s * 0.18, y + s * 0.22, s * 0.22, s * 0.16, -0.45, 0, Math.PI * 2);
  ctx.fill();

  // Stem.
  ctx.beginPath();
  ctx.moveTo(x - s * 0.02, y + s * 0.18);
  ctx.lineTo(x - s * 0.02, y - s * 0.34);
  ctx.stroke();

  // Flag.
  ctx.beginPath();
  ctx.moveTo(x - s * 0.02, y - s * 0.34);
  ctx.bezierCurveTo(
    x + s * 0.18,
    y - s * 0.28,
    x + s * 0.28,
    y - s * 0.08,
    x + s * 0.12,
    y + s * 0.02,
  );
  ctx.bezierCurveTo(x + s * 0.22, y - s * 0.06, x + s * 0.12, y - s * 0.22, x - s * 0.02, y - s * 0.26);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Speaker / volume icon. */
export function drawSpeakerIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 26,
  color = INK,
) {
  const s = size;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2.2, s * 0.11);

  // Horn body.
  ctx.beginPath();
  ctx.moveTo(x - s * 0.28, y - s * 0.16);
  ctx.lineTo(x - s * 0.06, y - s * 0.16);
  ctx.lineTo(x + s * 0.16, y - s * 0.34);
  ctx.lineTo(x + s * 0.16, y + s * 0.34);
  ctx.lineTo(x - s * 0.06, y + s * 0.16);
  ctx.lineTo(x - s * 0.28, y + s * 0.16);
  ctx.closePath();
  ctx.fill();

  // Sound waves.
  ctx.beginPath();
  ctx.arc(x + s * 0.12, y, s * 0.22, -0.7, 0.7);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + s * 0.12, y, s * 0.36, -0.7, 0.7);
  ctx.stroke();
  ctx.restore();
}

/** Gift box icon for Douyin sidebar revisit entry. */
export function drawGiftIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 26,
  color = INK,
) {
  const s = size;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, s * 0.1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Box
  const bw = s * 0.72;
  const bh = s * 0.48;
  const bx = x - bw / 2;
  const by = y - bh * 0.15;
  ctx.strokeRect(bx, by, bw, bh);
  // Lid
  const lw = bw * 1.12;
  const lh = s * 0.16;
  ctx.strokeRect(x - lw / 2, by - lh * 0.85, lw, lh);
  // Ribbon vertical + horizontal
  ctx.beginPath();
  ctx.moveTo(x, by - lh * 0.85);
  ctx.lineTo(x, by + bh);
  ctx.moveTo(bx, by + bh * 0.45);
  ctx.lineTo(bx + bw, by + bh * 0.45);
  ctx.stroke();
  // Bow
  ctx.beginPath();
  ctx.ellipse(x - s * 0.14, by - lh * 1.15, s * 0.12, s * 0.08, -0.4, 0, Math.PI * 2);
  ctx.ellipse(x + s * 0.14, by - lh * 1.15, s * 0.12, s * 0.08, 0.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Gear / settings icon. */
export function drawGearIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 22,
  color = INK,
) {
  const teeth = 8;
  const outer = size * 0.48;
  const inner = size * 0.32;
  const hub = size * 0.16;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.1);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = ((i + 0.35) / teeth) * Math.PI * 2;
    const a2 = ((i + 0.65) / teeth) * Math.PI * 2;
    const a3 = ((i + 1) / teeth) * Math.PI * 2;
    const p = (ang: number, r: number) => ({
      x: x + Math.cos(ang) * r,
      y: y + Math.sin(ang) * r,
    });
    const p0 = p(a0, inner);
    const p1 = p(a1, outer);
    const p2 = p(a2, outer);
    const p3 = p(a3, inner);
    if (i === 0) ctx.moveTo(p0.x, p0.y);
    else ctx.lineTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, hub, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Broom / clear icon — tilted top-right → bottom-left. */
export function drawBroomIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 22,
  color = INK,
) {
  // Axis from upper-right to lower-left.
  const ang = (Math.PI * 3) / 4; // 135°
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const px = -uy;
  const py = ux;
  const along = (t: number) => ({ x: x + ux * size * t, y: y + uy * size * t });
  const off = (t: number, o: number) => {
    const p = along(t);
    return { x: p.x + px * size * o, y: p.y + py * size * o };
  };

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Handle (toward top-right → mid)
  const h0 = along(-0.42);
  const h1 = along(0.02);
  ctx.lineWidth = Math.max(2.6, size * 0.14);
  ctx.beginPath();
  ctx.moveTo(h0.x, h0.y);
  ctx.lineTo(h1.x, h1.y);
  ctx.stroke();

  // Ferrule
  const f0 = off(0.02, -0.14);
  const f1 = off(0.02, 0.14);
  ctx.lineWidth = Math.max(2, size * 0.1);
  ctx.beginPath();
  ctx.moveTo(f0.x, f0.y);
  ctx.lineTo(f1.x, f1.y);
  ctx.stroke();

  // Bristle fan toward bottom-left
  const b0 = off(0.06, -0.12);
  const b1 = off(0.06, 0.12);
  const b2 = off(0.44, 0.34);
  const b3 = off(0.44, -0.34);
  ctx.beginPath();
  ctx.moveTo(b0.x, b0.y);
  ctx.lineTo(b1.x, b1.y);
  ctx.lineTo(b2.x, b2.y);
  ctx.lineTo(b3.x, b3.y);
  ctx.closePath();
  ctx.globalAlpha = 0.88;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineWidth = Math.max(1.8, size * 0.08);
  ctx.stroke();

  ctx.lineWidth = Math.max(1.3, size * 0.06);
  for (let i = -2; i <= 2; i++) {
    const a = off(0.1, i * 0.05);
    const b = off(0.4, i * 0.14);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawRefreshIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 22,
  color = INK,
) {
  const s = size * 0.4;
  const ah = size * 0.16;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2.4, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const arrow = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    // Arrowhead at (x1, y1)
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - ux * ah + px * ah * 0.7, y1 - uy * ah + py * ah * 0.7);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - ux * ah - px * ah * 0.7, y1 - uy * ah - py * ah * 0.7);
    ctx.stroke();
  };

  // ↘ top-left → bottom-right
  arrow(x - s, y - s * 0.85, x + s, y + s * 0.85);
  // ↗ bottom-left → top-right
  arrow(x - s, y + s * 0.85, x + s, y - s * 0.85);
  ctx.restore();
}

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Approximate a rounded rect as polygon points (for crayon stroke/fill). */
export function roundRectPoints(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  cornerSteps = 4,
): Vec2[] {
  const rr = Math.min(r, w / 2, h / 2);
  const pts: Vec2[] = [];
  const corners: { cx: number; cy: number; a0: number; a1: number }[] = [
    { cx: x + w - rr, cy: y + rr, a0: -Math.PI / 2, a1: 0 },
    { cx: x + w - rr, cy: y + h - rr, a0: 0, a1: Math.PI / 2 },
    { cx: x + rr, cy: y + h - rr, a0: Math.PI / 2, a1: Math.PI },
    { cx: x + rr, cy: y + rr, a0: Math.PI, a1: (Math.PI * 3) / 2 },
  ];
  for (const c of corners) {
    for (let i = 0; i <= cornerSteps; i++) {
      const a = c.a0 + ((c.a1 - c.a0) * i) / cornerSteps;
      pts.push({ x: c.cx + Math.cos(a) * rr, y: c.cy + Math.sin(a) * rr });
    }
  }
  return pts;
}

/** Hand-drawn rounded panel with wax fill — bins, buffer tray, play frame. */
export function drawCrayonRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  opts: {
    fill: string;
    stroke?: string;
    seed: number;
    lineWidth?: number;
    alpha?: number;
    wobble?: number;
    crayonFill?: boolean;
  },
) {
  drawCrayonPolygon(ctx, roundRectPoints(x, y, w, h, r), {
    fill: opts.fill,
    stroke: opts.stroke ?? INK,
    seed: opts.seed,
    lineWidth: opts.lineWidth ?? 3,
    alpha: opts.alpha ?? 1,
    wobble: opts.wobble ?? 1.4,
    crayonFill: opts.crayonFill ?? true,
  });
}
