import { BrowserPlatform } from './BrowserPlatform';
import { DouyinPlatform } from './DouyinPlatform';
import { detectPlatformName, type IPlatform } from './IPlatform';
import { WechatPlatform } from './WechatPlatform';

let cached: IPlatform | null = null;

export function getPlatform(): IPlatform {
  if (cached) return cached;
  const name = detectPlatformName();
  cached =
    name === 'wechat'
      ? new WechatPlatform()
      : name === 'douyin'
        ? new DouyinPlatform()
        : new BrowserPlatform();
  return cached;
}

export type { IPlatform };
