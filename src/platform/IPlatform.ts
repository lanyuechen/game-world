import type { GameCanvas } from './canvas';

export type RewardedResult = 'rewarded' | 'closed' | 'failed';

export interface IPlatform {
  name: 'browser' | 'wechat' | 'douyin';
  storage: {
    get(key: string): string | null;
    set(key: string, value: string): void;
  };
  showRewarded(adUnitId: string): Promise<RewardedResult>;
  vibrate(ms?: number): void;
  getSafeArea(): { top: number; bottom: number; left: number; right: number };
  /** Window size in CSS pixels + device pixel ratio. */
  getScreen(): { width: number; height: number; dpr: number };
  /**
   * Register a primary tap/touch listener. Returns an unsubscribe fn.
   * Mini-games use tt/wx touch APIs; browser uses pointerdown on the canvas.
   */
  onTap(
    canvas: GameCanvas,
    handler: (clientX: number, clientY: number) => void,
  ): () => void;
}

declare const wx: any;
declare const tt: any;

export function detectPlatformName(): IPlatform['name'] {
  // Douyin / TMG often injects a `wx` shim — prefer `tt` when both exist.
  if (typeof tt !== 'undefined' && tt?.getSystemInfoSync) return 'douyin';
  if (typeof wx !== 'undefined' && wx?.getSystemInfoSync) return 'wechat';
  return 'browser';
}
