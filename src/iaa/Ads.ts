import ads from '../../configs/ads.json';
import { getPlatform } from '../platform';
import { track } from '../analytics/track';
import type { AdPlacement } from '../types';
import remote from '../../configs/remote.defaults.json';

export async function showRewarded(placement: AdPlacement): Promise<boolean> {
  if (!remote.adEnabled) return true;
  const platform = getPlatform();
  const unit =
    platform.name === 'wechat'
      ? ads.wechat.rewarded
      : platform.name === 'douyin'
        ? ads.douyin.rewarded
        : ads.browser.rewarded;

  track('ad_request', { placement, platform: platform.name });
  const result = await platform.showRewarded(unit);
  if (result === 'rewarded') {
    track('ad_reward', { placement });
    return true;
  }
  track('ad_fail', { placement, result });
  return false;
}
