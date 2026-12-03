/** Design width stays fixed; height adapts to device aspect ratio. */
export const DESIGN_W = 750;
/** Reference height for 750×1334 (≈16:9 portrait). */
export const DESIGN_H_REF = 1334;

/** Mutable design canvas size — updated by `adaptViewToScreen`. */
export let VIEW_W = DESIGN_W;
export let VIEW_H = DESIGN_H_REF;

export const LAYOUT = {
  sidePad: 28,
  topRowPad: 14,
  cornerBtnR: 28,
  levelTagW: 120,
  levelTagH: 44,
  rowGap: 12,
  binH: 72,
  binW: 108,
  binGap: 12,
  bufferH: 58,
  bufferPadX: 18,
  bufferSlotR: 16,
  bufferSlotGap: 50,
  /** Gap between buffer tray and progress bar. */
  bufferProgressGap: 12,
  progressH: 28,
  progressPctW: 52,
  progressPctGap: 8,
  /** Min progress track width when buffer is wide. */
  progressMinW: 72,
  playGapAfterHud: 16,
  /** Space reserved below play field for the prop bar. */
  playBottomPad: 168,
  propBarH: 118,
  propBtnW: 150,
  propBtnH: 108,
  propBtnGap: 28,
} as const;

/**
 * Fit design canvas to the physical screen: lock width to 750, set height from
 * aspect ratio so scale fills the screen with no letterbox bars.
 */
export function adaptViewToScreen(screenW: number, screenH: number) {
  const w = Math.max(1, screenW);
  const h = Math.max(1, screenH);
  VIEW_W = DESIGN_W;
  // Exact device aspect → scale fills width & height with no letterbox.
  VIEW_H = Math.max(1, Math.round((DESIGN_W * h) / w));
  return { viewW: VIEW_W, viewH: VIEW_H };
}

export function propBarY() {
  return VIEW_H - 148;
}

/** Vertical HUD metrics from safe-area top inset (design pixels). */
export function hudLayout(safeTop = 0) {
  const topRowTop = safeTop + LAYOUT.topRowPad;
  const topRowH = Math.max(LAYOUT.cornerBtnR * 2, LAYOUT.levelTagH);
  const topCy = topRowTop + topRowH / 2;
  const binY = topRowTop + topRowH + LAYOUT.rowGap;
  const bufferY = binY + LAYOUT.binH + LAYOUT.rowGap;
  const playTop = bufferY + LAYOUT.bufferH + LAYOUT.playGapAfterHud;
  return { topRowTop, topRowH, topCy, binY, bufferY, playTop };
}

export function propBarRect() {
  const n = 3;
  const totalW = n * LAYOUT.propBtnW + (n - 1) * LAYOUT.propBtnGap;
  return {
    x: (VIEW_W - totalW) / 2,
    y: propBarY(),
    w: totalW,
    h: LAYOUT.propBarH,
  };
}

export function propBtnRect(index: number) {
  const bar = propBarRect();
  return {
    x: bar.x + index * (LAYOUT.propBtnW + LAYOUT.propBtnGap),
    y: bar.y + (bar.h - LAYOUT.propBtnH) / 2,
    w: LAYOUT.propBtnW,
    h: LAYOUT.propBtnH,
  };
}

/** Pause / level-tag centers on the top HUD row. */
export function topHudRow(safeTop = 0) {
  const hud = hudLayout(safeTop);
  const r = LAYOUT.cornerBtnR;
  const tagW = LAYOUT.levelTagW;
  const tagH = LAYOUT.levelTagH;
  return {
    ...hud,
    pause: { x: LAYOUT.sidePad + r, y: hud.topCy, r },
    tag: {
      x: (VIEW_W - tagW) / 2,
      y: hud.topCy - tagH / 2,
      w: tagW,
      h: tagH,
      cy: hud.topCy,
    },
  };
}

export function playRect(safeTop = 0) {
  const { playTop } = hudLayout(safeTop);
  return {
    x: 40,
    y: playTop,
    w: VIEW_W - 80,
    h: Math.max(200, VIEW_H - playTop - LAYOUT.playBottomPad),
  };
}

/**
 * Buffer tray (left, grows with slots) + progress bar (right, fills remainder).
 * Left edge aligns with the play-field frame; right edge matches play-field right.
 */
export function bufferProgressRow(slots: number, safeTop = 0) {
  const hud = hudLayout(safeTop);
  const field = playRect(safeTop);
  const left = field.x;
  const right = field.x + field.w;
  const gap = LAYOUT.bufferProgressGap;
  const pctW = LAYOUT.progressPctW;
  const pctGap = LAYOUT.progressPctGap;

  const innerW = Math.max(1, slots) * LAYOUT.bufferSlotGap;
  const trayW = innerW + LAYOUT.bufferPadX * 2;
  const tray = {
    x: left,
    y: hud.bufferY,
    w: trayW,
    h: LAYOUT.bufferH,
  };

  const afterTray = tray.x + tray.w + gap;
  const remain = right - afterTray;
  const barW = Math.max(LAYOUT.progressMinW, remain - pctGap - pctW);
  const barH = LAYOUT.progressH;
  const progress = {
    x: afterTray,
    y: tray.y + (tray.h - barH) / 2,
    w: barW,
    h: barH,
  };
  const pct = {
    x: progress.x + progress.w + pctGap + pctW / 2,
    y: tray.y + tray.h / 2,
  };
  return { tray, progress, pct };
}

/** @deprecated use bufferProgressRow */
export function bufferTrayRect(slots: number, safeTop = 0) {
  return bufferProgressRow(slots, safeTop).tray;
}

export function progressBarRect(slots: number, safeTop = 0) {
  return bufferProgressRow(slots, safeTop).progress;
}

export function binRect(index: number, binCount: number, safeTop = 0) {
  const { binY } = hudLayout(safeTop);
  const totalW = binCount * LAYOUT.binW + (binCount - 1) * LAYOUT.binGap;
  const startX = (VIEW_W - totalW) / 2;
  return {
    x: startX + index * (LAYOUT.binW + LAYOUT.binGap),
    y: binY,
    w: LAYOUT.binW,
    h: LAYOUT.binH,
  };
}

export function bufferSlotCenter(slots: number, i: number, safeTop = 0) {
  const tray = bufferTrayRect(slots, safeTop);
  return {
    x: tray.x + LAYOUT.bufferPadX + LAYOUT.bufferSlotGap / 2 + i * LAYOUT.bufferSlotGap,
    y: tray.y + tray.h / 2,
  };
}

export function binSlotCenter(
  binIndex: number,
  binCount: number,
  slot: number,
  bucketSize: number,
  safeTop = 0,
) {
  const r = binRect(binIndex, binCount, safeTop);
  const margin = 18;
  const usable = r.w - margin * 2;
  const step = bucketSize <= 1 ? 0 : usable / (bucketSize - 1);
  return {
    x: r.x + margin + slot * step,
    y: r.y + r.h / 2 + 4,
  };
}
