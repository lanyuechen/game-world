import type { GameCanvas } from './canvas';
import type {
  IPlatform,
  PointerHandler,
  RewardedResult,
  ShareApi,
  SharePayload,
  SidebarRevisitApi,
} from './IPlatform';
import {
  checkSidebarScene,
  getLastShowOptions,
  installDouyinShowListener,
  isSidebarShow,
  navigateToSidebarScene,
  onDouyinShow,
} from './sidebarRevisit';
import { DEFAULT_SHARE, resolveShare } from './shareHelpers';

declare const tt: any;

export class DouyinPlatform implements IPlatform {
  name = 'douyin' as const;
  private rewarded: any = null;
  private sidebarExist = false;
  private defaultShare: () => SharePayload = () => ({ ...DEFAULT_SHARE });
  private shareMenuReady = false;

  share: ShareApi = {
    enableShareMenu: () => {
      if (this.shareMenuReady) return;
      this.shareMenuReady = true;
      try {
        tt.showShareMenu?.({ success() {}, fail() {} });
      } catch {
        /* ignore */
      }
      try {
        // Passive share from host menu.
        tt.onShareAppMessage?.(() => {
          const p = this.defaultShare();
          return {
            title: p.title,
            desc: p.desc || p.title,
            imageUrl: p.imageUrl || '',
            query: p.query || 'from=share',
          };
        });
      } catch {
        /* ignore */
      }
    },
    setDefaultShare: (getPayload) => {
      this.defaultShare = getPayload;
    },
    share: (payload) =>
      new Promise((resolve) => {
        const p = resolveShare(payload, this.defaultShare);
        let settled = false;
        const done = (ok: boolean) => {
          if (settled) return;
          settled = true;
          resolve(ok);
        };
        try {
          tt.shareAppMessage({
            title: p.title,
            desc: p.desc || p.title,
            imageUrl: p.imageUrl || '',
            query: p.query || 'from=share',
            success: () => done(true),
            fail: () => done(false),
            complete: () => done(true),
          });
        } catch {
          done(false);
        }
      }),
  };

  sidebar: SidebarRevisitApi = {
    isSupported: () => this.sidebarExist,
    checkSupport: async () => {
      this.sidebarExist = await checkSidebarScene();
      return this.sidebarExist;
    },
    isFromSidebar: () => isSidebarShow(getLastShowOptions()),
    navigateToSidebar: () => navigateToSidebarScene(),
    onShow: (cb) => onDouyinShow(() => cb()),
  };

  constructor() {
    // Reinforce early adapter install; no-op if already hooked in game.js.
    installDouyinShowListener();
    void this.sidebar.checkSupport();
  }

  storage = {
    get(key: string) {
      try {
        return tt.getStorageSync(key) || null;
      } catch {
        return null;
      }
    },
    set(key: string, value: string) {
      try {
        tt.setStorageSync(key, value);
      } catch {
        /* ignore */
      }
    },
  };

  async showRewarded(adUnitId: string): Promise<RewardedResult> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (r: RewardedResult) => {
        if (settled) return;
        settled = true;
        resolve(r);
      };
      try {
        if (!this.rewarded) {
          this.rewarded = tt.createRewardedVideoAd({ adUnitId });
          this.rewarded.onError(() => finish('failed'));
        }
        this.rewarded.onClose((res: { isEnded?: boolean }) => {
          finish(res?.isEnded ? 'rewarded' : 'closed');
        });
        this.rewarded
          .show()
          .catch(() =>
            this.rewarded
              .load()
              .then(() => this.rewarded.show())
              .catch(() => finish('failed')),
          );
      } catch {
        finish('failed');
      }
    });
  }

  vibrate(_ms = 20) {
    // Douyin: skip haptic feedback on taps (feels noisy in TMG).
  }

  getSafeArea() {
    try {
      const info = tt.getSystemInfoSync();
      return {
        top: info.statusBarHeight || 40,
        bottom: 0,
        left: 0,
        right: 0,
      };
    } catch {
      return { top: 40, bottom: 0, left: 0, right: 0 };
    }
  }

  getScreen() {
    try {
      const info = tt.getSystemInfoSync();
      return {
        width: info.windowWidth || info.screenWidth || 375,
        height: info.windowHeight || info.screenHeight || 667,
        dpr: Math.min(info.pixelRatio || 2, 2),
      };
    } catch {
      return { width: 375, height: 667, dpr: 2 };
    }
  }

  onTap(_canvas: GameCanvas, handler: (clientX: number, clientY: number) => void) {
    return this.onPointer(_canvas, (ev) => {
      if (ev.phase === 'down') handler(ev.clientX, ev.clientY);
    });
  }

  onPointer(_canvas: GameCanvas, handler: PointerHandler) {
    const xy = (e: {
      touches?: Array<{ clientX: number; clientY: number; x?: number; y?: number }>;
      changedTouches?: Array<{ clientX: number; clientY: number; x?: number; y?: number }>;
    }) => {
      const touch = e.touches?.[0] || e.changedTouches?.[0];
      if (!touch) return null;
      return {
        clientX: touch.clientX ?? touch.x ?? 0,
        clientY: touch.clientY ?? touch.y ?? 0,
      };
    };
    const onStart = (e: any) => {
      try {
        const p = xy(e);
        if (!p) return;
        handler({ phase: 'down', ...p });
      } catch (err) {
        console.error('[douyin] onTouchStart failed', err);
      }
    };
    const onMove = (e: any) => {
      try {
        const p = xy(e);
        if (!p) return;
        handler({ phase: 'move', ...p });
      } catch (err) {
        console.error('[douyin] onTouchMove failed', err);
      }
    };
    const onEnd = (e: any) => {
      try {
        const p = xy(e) || { clientX: 0, clientY: 0 };
        handler({ phase: 'up', ...p });
      } catch (err) {
        console.error('[douyin] onTouchEnd failed', err);
      }
    };
    tt.onTouchStart(onStart);
    tt.onTouchMove(onMove);
    tt.onTouchEnd(onEnd);
    tt.onTouchCancel?.(onEnd);
    return () => {
      try {
        tt.offTouchStart(onStart);
        tt.offTouchMove(onMove);
        tt.offTouchEnd(onEnd);
        tt.offTouchCancel?.(onEnd);
      } catch {
        /* ignore */
      }
    };
  }
}
