import type { SharePayload } from './IPlatform';

/**
 * Package-relative share cover (WeChat + Douyin).
 * Put the PNG at `assets/share-cover.png` (also copied to public/ on pack).
 * Prefer ~5:4, under ~128KB. No http URLs (Douyin rejects them).
 */
export const SHARE_COVER_PATH = 'assets/share-cover.png';

export const DEFAULT_SHARE: SharePayload = {
  title: '吃饭睡觉打螺丝 — 一起来拧！',
  query: 'from=share',
  desc: '轻松解压的螺丝小游戏',
  imageUrl: SHARE_COVER_PATH,
};

export function resolveShare(
  payload: SharePayload | undefined,
  fallback: () => SharePayload,
): SharePayload {
  const base = fallback();
  if (!payload) return base;
  return {
    title: payload.title || base.title,
    query: payload.query ?? base.query,
    imageUrl: payload.imageUrl || base.imageUrl,
    desc: payload.desc || base.desc,
  };
}
