import type { GameCanvas } from './canvas';
import type { IPlatform, RewardedResult } from './IPlatform';

export class BrowserPlatform implements IPlatform {
  name = 'browser' as const;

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
    const ok = window.confirm('【模拟激励视频】观看完成并获得奖励？\n确定=发奖，取消=中途关闭');
    return ok ? 'rewarded' : 'closed';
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
    const onPointer = (e: PointerEvent) => {
      e.preventDefault();
      handler(e.clientX, e.clientY);
    };
    canvas.addEventListener?.('pointerdown', onPointer as EventListener);
    return () => canvas.removeEventListener?.('pointerdown', onPointer as EventListener);
  }
}
