import ads from '../../configs/ads.json';
import { getPlatform } from '../platform';
import { track } from '../analytics/track';
import type { AdPlacement } from '../types';
import remote from '../../configs/remote.defaults.json';

/** Placeholder / unset ad unit — treat as not wired yet. */
function isAdNotWired(unit: string): boolean {
  return !unit || /REPLACE|mock|placeholder|TODO/i.test(unit);
}

/**
 * Show a rewarded video. Returns true when the player should get the reward.
 * - No ad wired / load-show failure: skip and grant (same as web mock).
 * - Player closes early: deny.
 */
export async function showRewarded(placement: AdPlacement): Promise<boolean> {
  if (!remote.adEnabled) return true;
  const platform = getPlatform();
  const unit =
    platform.name === 'wechat'
      ? ads.wechat.rewarded
      : platform.name === 'douyin'
        ? ads.douyin.rewarded
        : ads.browser.rewarded;

  if (isAdNotWired(unit)) {
    track('ad_skip', { placement, platform: platform.name, reason: 'not_wired' });
    return true;
  }

  track('ad_request', { placement, platform: platform.name });
  const result = await platform.showRewarded(unit);
  if (result === 'rewarded') {
    track('ad_reward', { placement });
    return true;
  }
  // No-fill / SDK error: grant so gameplay is not blocked before ads are live.
  if (result === 'failed') {
    track('ad_skip', { placement, platform: platform.name, reason: 'failed' });
    return true;
  }
  track('ad_fail', { placement, result });
  return false;
}
