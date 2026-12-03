import type { GameCanvas } from './canvas';
import type { IPlatform, RewardedResult } from './IPlatform';

declare const wx: any;

export class WechatPlatform implements IPlatform {
  name = 'wechat' as const;
  private rewarded: any = null;

  storage = {
    get(key: string) {
      try {
        return wx.getStorageSync(key) || null;
      } catch {
        return null;
      }
    },
    set(key: string, value: string) {
      try {
        wx.setStorageSync(key, value);
      } catch {
        /* ignore */
      }
    },
  };

  async showRewarded(adUnitId: string): Promise<RewardedResult> {
    return new Promise((resolve) => {
      try {
        if (!this.rewarded) {
          this.rewarded = wx.createRewardedVideoAd({ adUnitId });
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

  vibrate(ms = 20) {
    try {
      if (ms > 30) wx.vibrateLong({});
      else wx.vibrateShort({ type: 'light' });
    } catch {
      /* ignore */
    }
  }

  getSafeArea() {
    try {
      const info = wx.getSystemInfoSync();
      const inset = info.safeArea
        ? {
            top: info.safeArea.top,
            bottom: info.screenHeight - info.safeArea.bottom,
            left: info.safeArea.left,
            right: info.screenWidth - info.safeArea.right,
          }
        : { top: info.statusBarHeight || 20, bottom: 0, left: 0, right: 0 };
      return inset;
    } catch {
      return { top: 40, bottom: 0, left: 0, right: 0 };
    }
  }

  getScreen() {
    try {
      const info = wx.getSystemInfoSync();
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
        console.error('[wechat] onTouchStart handler failed', err);
      }
    };
    wx.onTouchStart(onTouch);
    return () => {
      try {
        wx.offTouchStart(onTouch);
      } catch {
        /* ignore */
      }
    };
  }
}
