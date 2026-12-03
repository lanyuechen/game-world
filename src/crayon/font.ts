/** Bundled OFL handwriting face — 站酷快乐体 ZCOOL KuaiLe. */
export const HAND_FONT_FAMILY = 'ZCOOL KuaiLe';

const FONT_URL = './fonts/ZCOOLKuaiLe-Regular.ttf';

let loadPromise: Promise<boolean> | null = null;

/**
 * Load ZCOOL KuaiLe for Canvas text. Safe to call multiple times.
 * Uses FontFace in browser; falls back to wx/tt loadFontFace when present.
 */
export function loadHandFont(): Promise<boolean> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const wxApi = (globalThis as { wx?: { loadFontFace?: (o: object) => void } }).wx;
      const ttApi = (globalThis as { tt?: { loadFontFace?: (o: object) => void } }).tt;
      const mini = wxApi?.loadFontFace ? wxApi : ttApi?.loadFontFace ? ttApi : null;
      if (mini?.loadFontFace) {
        await new Promise<void>((resolve, reject) => {
          mini.loadFontFace!({
            family: HAND_FONT_FAMILY,
            source: `url("${FONT_URL}")`,
            success: () => resolve(),
            fail: (err: unknown) => reject(err),
          });
        });
        return true;
      }

      if (typeof FontFace !== 'undefined' && document?.fonts) {
        const face = new FontFace(HAND_FONT_FAMILY, `url(${FONT_URL})`, {
          style: 'normal',
          weight: '400',
          display: 'swap',
        });
        const loaded = await face.load();
        document.fonts.add(loaded);
        await document.fonts.ready;
        return true;
      }
    } catch (err) {
      console.warn('[font] ZCOOL KuaiLe load failed, using fallback', err);
    }
    return false;
  })();
  return loadPromise;
}

export function handFontCss(sizePx: number): string {
  return `${sizePx}px "${HAND_FONT_FAMILY}", "Comic Sans MS", "Chalkboard SE", cursive`;
}
