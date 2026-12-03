/**
 * Douyin homepage sidebar revisit (侧边栏复访).
 * onShow must be registered as early as game.js — see pack-minigame adapter + install below.
 */

export type ShowOptions = {
  launch_from?: string;
  location?: string;
  scene?: string | number;
  query?: Record<string, unknown>;
};

declare const tt: any;

type G = typeof globalThis & {
  __ttLastShow?: ShowOptions | null;
  __sidebarShowInstalled?: boolean;
  __ttShowListeners?: Array<(res: ShowOptions) => void>;
};

function g(): G {
  return globalThis as G;
}

/** launch_from=homepage + location=sidebar_card → entered from 首页侧边栏. */
export function isSidebarShow(opts: ShowOptions | null | undefined): boolean {
  if (!opts) return false;
  return opts.launch_from === 'homepage' && opts.location === 'sidebar_card';
}

export function getLastShowOptions(): ShowOptions | null {
  return g().__ttLastShow ?? null;
}

/**
 * Register tt.onShow immediately. Safe to call multiple times.
 * Prefer also installing from web-adapter.js before the game bundle loads.
 */
export function installDouyinShowListener() {
  const glob = g();
  if (typeof tt === 'undefined' || typeof tt.onShow !== 'function') return;
  if (glob.__sidebarShowInstalled) return;
  glob.__sidebarShowInstalled = true;

  try {
    if (typeof tt.getEnterOptionsSync === 'function') {
      glob.__ttLastShow = tt.getEnterOptionsSync();
    } else if (typeof tt.getLaunchOptionsSync === 'function') {
      glob.__ttLastShow = tt.getLaunchOptionsSync();
    }
  } catch {
    /* ignore */
  }

  tt.onShow((res: ShowOptions) => {
    glob.__ttLastShow = res;
    const cbs = glob.__ttShowListeners;
    if (!cbs) return;
    for (const cb of cbs) {
      try {
        cb(res);
      } catch {
        /* ignore listener errors */
      }
    }
  });
}

/** Subscribe to later onShow updates (after early install). */
export function onDouyinShow(cb: (res: ShowOptions) => void): () => void {
  const glob = g();
  if (!glob.__ttShowListeners) glob.__ttShowListeners = [];
  glob.__ttShowListeners.push(cb);
  return () => {
    glob.__ttShowListeners = (glob.__ttShowListeners ?? []).filter((x) => x !== cb);
  };
}

export function checkSidebarScene(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof tt === 'undefined' || typeof tt.checkScene !== 'function') {
      resolve(false);
      return;
    }
    try {
      tt.checkScene({
        scene: 'sidebar',
        success: (res: { isExist?: boolean }) => resolve(!!res?.isExist),
        fail: () => resolve(false),
      });
    } catch {
      resolve(false);
    }
  });
}

export function navigateToSidebarScene(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof tt === 'undefined' || typeof tt.navigateToScene !== 'function') {
      resolve(false);
      return;
    }
    try {
      tt.navigateToScene({
        scene: 'sidebar',
        success: () => resolve(true),
        fail: () => resolve(false),
      });
    } catch {
      resolve(false);
    }
  });
}
