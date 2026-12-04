import type { GameCanvas } from './canvas';

export type RewardedResult = 'rewarded' | 'closed' | 'failed';

/** Payload for system menu share + button share. */
export type SharePayload = {
  title: string;
  /** Launch query, e.g. from=share&level=3 */
  query?: string;
  imageUrl?: string;
  desc?: string;
};

export type ShareApi = {
  /** Show host share menu (… → 转发). */
  enableShareMenu(): void;
  /** Default title/query for passive (menu) share. */
  setDefaultShare(getPayload: () => SharePayload): void;
  /** Active share from a button (must run in user gesture). */
  share(payload?: SharePayload): Promise<boolean>;
};

/** Douyin 侧边栏复访 (optional — only Douyin implements). */
export type SidebarRevisitApi = {
  /** Host supports navigateToScene('sidebar'). */
  isSupported(): boolean;
  /** Refresh via tt.checkScene; resolves to isExist. */
  checkSupport(): Promise<boolean>;
  /** Latest onShow is from homepage sidebar_card. */
  isFromSidebar(): boolean;
  /** Jump to Douyin homepage sidebar. */
  navigateToSidebar(): Promise<boolean>;
  /** Listen for subsequent onShow (after early install). */
  onShow(cb: () => void): () => void;
};

export type PointerPhase = 'down' | 'move' | 'up';

export type PointerHandler = (ev: {
  phase: PointerPhase;
  clientX: number;
  clientY: number;
}) => void;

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
  /**
   * Pointer/touch stream for drag gestures (volume sliders, etc.).
   * Defaults can fall back to onTap-only if a platform omits this.
   */
  onPointer?(canvas: GameCanvas, handler: PointerHandler): () => void;
  /** Present on Douyin when 侧边栏复访 is wired. */
  sidebar?: SidebarRevisitApi;
  /** Share / 转发 (WeChat + Douyin + browser fallback). */
  share: ShareApi;
}

declare const wx: any;
declare const tt: any;

export function detectPlatformName(): IPlatform['name'] {
  // Douyin / TMG often injects a `wx` shim — prefer `tt` when both exist.
  if (typeof tt !== 'undefined' && tt?.getSystemInfoSync) return 'douyin';
  if (typeof wx !== 'undefined' && wx?.getSystemInfoSync) return 'wechat';
  return 'browser';
}
