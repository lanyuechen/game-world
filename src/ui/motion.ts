import { LAYOUT, VIEW_W, propBarY } from './layout';

/** Dialog enter / leave durations (seconds). */
export const DIALOG_IN = 0.28;
export const DIALOG_OUT = 0.18;

/** Play-page intro fall. */
export const INTRO_FALL = 0.5;
export const INTRO_WAVE_Y = 0.48;
export const INTRO_WAVE_X = 0.16;
/** Start a short distance above the resting pose. */
export const INTRO_DROP = 56;

/** Button press punch duration. */
export const BTN_PULSE_DUR = 0.18;

export type DialogPhase = 'in' | 'idle' | 'out';

export type FallPose = {
  dy: number;
  sx: number;
  sy: number;
  alpha: number;
};

export type DialogMotion = {
  dim: number;
  scale: number;
  dy: number;
  alpha: number;
  interactive: boolean;
};

export function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}

/**
 * Accelerate-fall + bounce. `t` is 0..1 within the fall; outside values clamp.
 * Shared by screw-bin enter and play-page intro.
 */
export function fallBouncePose(t: number, drop: number): FallPose {
  if (t <= 0) return { dy: -drop, sx: 1, sy: 1, alpha: 0 };
  if (t >= 1) return { dy: 0, sx: 1, sy: 1, alpha: 1 };
  const fallEnd = 0.6;
  let dy: number;
  let sx = 1;
  let sy = 1;
  if (t < fallEnd) {
    const p = t / fallEnd;
    const overshoot = drop * 0.1;
    dy = -drop + (drop + overshoot) * (p * p * p);
    const stretch = p > 0.72 ? ((p - 0.72) / 0.28) * 0.07 : 0;
    sx = 1 - stretch * 0.45;
    sy = 1 + stretch;
  } else {
    const p = (t - fallEnd) / (1 - fallEnd);
    const overshoot = drop * 0.1;
    dy = overshoot * Math.exp(-3.4 * p) * Math.cos(p * Math.PI * 2.5);
    const squash =
      Math.sin(Math.min(1, p * 2.4) * Math.PI) * 0.1 * Math.exp(-2.8 * p);
    sx = 1 + squash;
    sy = 1 - squash;
  }
  return { dy, sx, sy, alpha: Math.min(1, t * 4) };
}

/** Dim + panel transform for dialog enter / idle / leave. */
export function dialogMotion(phase: DialogPhase, t: number): DialogMotion {
  if (phase === 'in') {
    const u = t;
    const e = easeOutBack(u);
    return {
      dim: 0.52 * Math.min(1, u * 1.25),
      scale: 0.84 + 0.16 * e,
      dy: (1 - Math.min(1, e)) * -40,
      alpha: Math.min(1, 0.35 + u * 0.9),
      interactive: false,
    };
  }
  if (phase === 'out') {
    const u = t;
    const e = u * u;
    return {
      dim: 0.52 * (1 - u),
      scale: 1 - 0.12 * e,
      dy: e * 32,
      alpha: 1 - u,
      interactive: false,
    };
  }
  return { dim: 0.52, scale: 1, dy: 0, alpha: 1, interactive: true };
}

/**
 * Lower on screen → earlier; further right → earlier.
 * Top-left waits the longest.
 */
export function introDelayAt(cx: number, cy: number): number {
  const yBottom = propBarY() + LAYOUT.propBtnH;
  const yTop = 36;
  const uy = Math.max(0, Math.min(1, (yBottom - cy) / Math.max(1, yBottom - yTop)));
  const xLeft = LAYOUT.sidePad;
  const xRight = VIEW_W - LAYOUT.sidePad;
  const ux = Math.max(0, Math.min(1, (xRight - cx) / Math.max(1, xRight - xLeft)));
  return uy * INTRO_WAVE_Y + ux * INTRO_WAVE_X;
}

export function introPose(
  elapsed: number | null,
  delay: number,
  drop = INTRO_DROP,
): FallPose & { started: boolean; done: boolean } {
  if (elapsed == null) {
    return { dy: 0, sx: 1, sy: 1, alpha: 1, started: true, done: true };
  }
  const t = (elapsed - delay) / INTRO_FALL;
  const pose = fallBouncePose(t, drop);
  return {
    ...pose,
    started: t > 0,
    done: t >= 1,
  };
}

/** Press punch scale from elapsed time since tap (undefined = idle). */
export function btnPressScale(elapsed: number | undefined, dur = BTN_PULSE_DUR): number {
  if (elapsed == null) return 1;
  const u = Math.min(1, elapsed / dur);
  return 1 - 0.11 * Math.sin(u * Math.PI);
}
