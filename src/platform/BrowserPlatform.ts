import type { GameCanvas } from './canvas';
import type { IPlatform, PointerHandler, RewardedResult, ShareApi, SharePayload } from './IPlatform';
import { DEFAULT_SHARE, resolveShare } from './shareHelpers';

export class BrowserPlatform implements IPlatform {
  name = 'browser' as const;
  private defaultShare: () => SharePayload = () => ({ ...DEFAULT_SHARE });

  share: ShareApi = {
    enableShareMenu: () => {
      /* no host menu */
    },
    setDefaultShare: (getPayload) => {
      this.defaultShare = getPayload;
    },
    share: async (payload) => {
      const p = resolveShare(payload, this.defaultShare);
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          await navigator.share({
            title: p.title,
            text: p.desc || p.title,
            url: typeof location !== 'undefined' ? location.href : undefined,
          });
          return true;
        }
      } catch {
        return false;
      }
      try {
        window.alert(`【分享预览】\n${p.title}`);
        return true;
      } catch {
        return false;
      }
    },
  };

  storage = {
    get(key: string) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key: string, value: string) {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* ignore */
      }
    },
  };

  async showRewarded(_adUnitId: string): Promise<RewardedResult> {
    // Web / no real ads: skip straight to rewarded.
    return 'rewarded';
  }

  vibrate(ms = 20) {
    if (navigator.vibrate) navigator.vibrate(ms);
  }

  getSafeArea() {
    return { top: 24, bottom: 16, left: 0, right: 0 };
  }

  getScreen() {
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: Math.min(window.devicePixelRatio || 1, 2),
    };
  }

  onTap(canvas: GameCanvas, handler: (clientX: number, clientY: number) => void) {
    return this.onPointer(canvas, (ev) => {
      if (ev.phase === 'down') handler(ev.clientX, ev.clientY);
    });
  }

  onPointer(canvas: GameCanvas, handler: PointerHandler) {
    const down = (e: PointerEvent) => {
      e.preventDefault();
      try {
        (canvas as HTMLCanvasElement).setPointerCapture?.(e.pointerId);
      } catch {
        /* ignore */
      }
      handler({ phase: 'down', clientX: e.clientX, clientY: e.clientY });
    };
    const move = (e: PointerEvent) => {
      if (e.buttons === 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      handler({ phase: 'move', clientX: e.clientX, clientY: e.clientY });
    };
    const up = (e: PointerEvent) => {
      e.preventDefault();
      handler({ phase: 'up', clientX: e.clientX, clientY: e.clientY });
    };
    canvas.addEventListener?.('pointerdown', down as EventListener);
    canvas.addEventListener?.('pointermove', move as EventListener);
    canvas.addEventListener?.('pointerup', up as EventListener);
    canvas.addEventListener?.('pointercancel', up as EventListener);
    return () => {
      canvas.removeEventListener?.('pointerdown', down as EventListener);
      canvas.removeEventListener?.('pointermove', move as EventListener);
      canvas.removeEventListener?.('pointerup', up as EventListener);
      canvas.removeEventListener?.('pointercancel', up as EventListener);
    };
  }
}
