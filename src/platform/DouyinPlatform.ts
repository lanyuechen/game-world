import type { GameCanvas } from './canvas';
import type { IPlatform, RewardedResult, SidebarRevisitApi } from './IPlatform';
import {
  checkSidebarScene,
  getLastShowOptions,
  installDouyinShowListener,
  isSidebarShow,
  navigateToSidebarScene,
  onDouyinShow,
} from './sidebarRevisit';

declare const tt: any;

export class DouyinPlatform implements IPlatform {
  name = 'douyin' as const;
  private rewarded: any = null;
  private sidebarExist = false;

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
      try {
        if (!this.rewarded) {
          this.rewarded = tt.createRewardedVideoAd({ adUnitId });
          this.rewarded.onError(() => resolve('failed'));
        }
        let settled = false;
        const finish = (r: RewardedResult) => {
          if (settled) return;
          settled = true;
          resolve(r);
        };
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
        resolve('failed');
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
    const onTouch = (e: { touches?: Array<{ clientX: number; clientY: number; x?: number; y?: number }> }) => {
      try {
        const touch = e.touches?.[0];
        if (!touch) return;
        handler(touch.clientX ?? touch.x ?? 0, touch.clientY ?? touch.y ?? 0);
      } catch (err) {
        console.error('[douyin] onTouchStart handler failed', err);
      }
    };
    tt.onTouchStart(onTouch);
    return () => {
      try {
        tt.offTouchStart(onTouch);
      } catch {
        /* ignore */
      }
    };
  }
}
