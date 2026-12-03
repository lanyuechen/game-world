/**
 * Canvas-like surface used by the game (DOM canvas or tt/wx createCanvas).
 * Avoid referencing the `HTMLCanvasElement` global — it does not exist on TMG/微信.
 */
export type GameCanvas = {
  width: number;
  height: number;
  style?: { width: string; height: string };
  getContext: (contextId: '2d') => CanvasRenderingContext2D | null;
  getBoundingClientRect?: () => { left: number; top: number; width: number; height: number };
  addEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => void;
  removeEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ) => void;
};

function looksLikeCanvas(el: unknown): el is GameCanvas {
  return !!el && typeof (el as GameCanvas).getContext === 'function';
}

/** Create an offscreen (or secondary) canvas for sprite baking. */
export function createOffscreenCanvas(w: number, h: number): GameCanvas {
  const g = globalThis as {
    tt?: { createCanvas?: () => GameCanvas };
    wx?: { createCanvas?: () => GameCanvas };
    document?: { createElement?: (tag: string) => GameCanvas };
    OffscreenCanvas?: new (w: number, h: number) => GameCanvas;
  };

  let c: GameCanvas | null = null;
  if (typeof g.tt?.createCanvas === 'function') {
    c = g.tt.createCanvas();
  } else if (typeof g.wx?.createCanvas === 'function') {
    c = g.wx.createCanvas();
  } else if (typeof g.OffscreenCanvas === 'function') {
    c = new g.OffscreenCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
  } else if (typeof g.document?.createElement === 'function') {
    c = g.document.createElement('canvas');
  }

  if (!c || typeof c.getContext !== 'function') {
    throw new Error('cannot create offscreen canvas');
  }
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

/**
 * Resolve the main game canvas for browser or WeChat/Douyin mini-game runtimes.
 * Mini-games have no index.html `#game` node — use createCanvas() instead.
 */
export function resolveGameCanvas(): GameCanvas {
  const g = globalThis as {
    document?: { getElementById?: (id: string) => unknown; body?: unknown; createElement?: (tag: string) => GameCanvas };
    tt?: { createCanvas?: () => GameCanvas };
    wx?: { createCanvas?: () => GameCanvas };
  };

  if (typeof g.document?.getElementById === 'function') {
    const el = g.document.getElementById('game');
    // Duck-type only — never `instanceof HTMLCanvasElement` (undefined on TMG).
    if (looksLikeCanvas(el)) return el;
  }

  if (typeof g.tt?.createCanvas === 'function') {
    return g.tt.createCanvas();
  }
  if (typeof g.wx?.createCanvas === 'function') {
    return g.wx.createCanvas();
  }

  if (typeof g.document?.createElement === 'function' && g.document.body) {
    const c = g.document.createElement('canvas');
    if (looksLikeCanvas(c)) {
      (c as { id?: string }).id = 'game';
      (g.document.body as { appendChild?: (n: unknown) => void }).appendChild?.(c);
      return c;
    }
  }

  throw new Error('game canvas not found (no DOM #game and no tt/wx.createCanvas)');
}
