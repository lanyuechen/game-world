import { getPlatform } from '../platform';

export function track(name: string, props: Record<string, unknown> = {}) {
  const platform = getPlatform();
  if (platform.name === 'browser') {
    // eslint-disable-next-line no-console
    console.info('[analytics]', name, props);
  }
  // Hook native SDK here later
}
