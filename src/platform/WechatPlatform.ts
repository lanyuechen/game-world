import type { GameCanvas } from './canvas';
import type { IPlatform, PointerHandler, RewardedResult, ShareApi, SharePayload } from './IPlatform';
import { DEFAULT_SHARE, resolveShare } from './shareHelpers';

declare const wx: any;

export class WechatPlatform implements IPlatform {
  name = 'wechat' as const;
  private rewarded: any = null;
  private defaultShare: () => SharePayload = () => ({ ...DEFAULT_SHARE });
  private shareMenuReady = false;

  share: ShareApi = {
    enableShareMenu: () => {
      if (this.shareMenuReady) return;
      this.shareMenuReady = true;
      try {
        wx.showShareMenu?.({
          withShareTicket: true,
          menus: ['shareAppMessage', 'shareTimeline'],
        });
      } catch {
        /* ignore */
      }
      try {
        wx.onShareAppMessage?.(() => {
          const p = this.defaultShare();
          return {
            title: p.title,
            imageUrl: p.imageUrl || '',
            query: p.query || 'from=share',
          };
        });
      } catch {
        /* ignore */
      }
      try {
        wx.onShareTimeline?.(() => {
          const p = this.defaultShare();
          return {
            title: p.title,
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
          wx.shareAppMessage({
            title: p.title,
            imageUrl: p.imageUrl || '',
            query: p.query || 'from=share',
            success: () => done(true),
            fail: () => done(false),
            // Host often omits success — treat sheet open as ok.
            complete: () => done(true),
          });
        } catch {
          done(false);
        }
      }),
  };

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
      let settled = false;
      const finish = (r: RewardedResult) => {
        if (settled) return;
        settled = true;
        resolve(r);
      };
      try {
        if (!this.rewarded) {
          this.rewarded = wx.createRewardedVideoAd({ adUnitId });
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
    // WeChat: skip haptic feedback on taps.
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
        console.error('[wechat] onTouchStart failed', err);
      }
    };
    const onMove = (e: any) => {
      try {
        const p = xy(e);
        if (!p) return;
        handler({ phase: 'move', ...p });
      } catch (err) {
        console.error('[wechat] onTouchMove failed', err);
      }
    };
    const onEnd = (e: any) => {
      try {
        const p = xy(e) || { clientX: 0, clientY: 0 };
        handler({ phase: 'up', ...p });
      } catch (err) {
        console.error('[wechat] onTouchEnd failed', err);
      }
    };
    wx.onTouchStart(onStart);
    wx.onTouchMove(onMove);
    wx.onTouchEnd(onEnd);
    wx.onTouchCancel?.(onEnd);
    return () => {
      try {
        wx.offTouchStart(onStart);
        wx.offTouchMove(onMove);
        wx.offTouchEnd(onEnd);
        wx.offTouchCancel?.(onEnd);
      } catch {
        /* ignore */
      }
    };
  }
}
