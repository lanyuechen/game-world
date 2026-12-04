/** Bundled OFL handwriting face — 站酷快乐体 ZCOOL KuaiLe. */
export const HAND_FONT_FAMILY = 'ZCOOL KuaiLe';

/** Code-package path for WeChat / Douyin `loadFont`. */
const FONT_PATH = 'fonts/ZCOOLKuaiLe-Regular.ttf';
/** Browser / FontFace URL (relative to page / bundle). */
const FONT_URL = `./${FONT_PATH}`;

let loadPromise: Promise<boolean> | null = null;
/** Family name returned by wx/tt.loadFont; may differ from HAND_FONT_FAMILY. */
let resolvedFamily = HAND_FONT_FAMILY;

type MiniLoadFont = { loadFont?: (path: string) => string | null };

/**
 * Load ZCOOL KuaiLe for Canvas text. Safe to call multiple times.
 * Mini-games: wx/tt.loadFont(local path) → use returned family.
 * Browser: FontFace API.
 */
export function loadHandFont(): Promise<boolean> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const g = globalThis as {
        wx?: MiniLoadFont;
        tt?: MiniLoadFont;
        document?: Document;
      };
      const mini = g.wx?.loadFont ? g.wx : g.tt?.loadFont ? g.tt : null;
      if (mini?.loadFont) {
        // Prefer package-relative path; some runtimes want a leading slash.
        const family =
          mini.loadFont(FONT_PATH) || mini.loadFont(`/${FONT_PATH}`) || mini.loadFont(FONT_URL);
        if (family) {
          resolvedFamily = family;
          return true;
        }
        throw new Error('loadFont returned null');
      }

      if (typeof FontFace !== 'undefined' && g.document?.fonts) {
        const face = new FontFace(HAND_FONT_FAMILY, `url(${FONT_URL})`, {
          style: 'normal',
          weight: '400',
          display: 'swap',
        });
        const loaded = await face.load();
        g.document.fonts.add(loaded);
        await g.document.fonts.ready;
        resolvedFamily = HAND_FONT_FAMILY;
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
  return `${sizePx}px "${resolvedFamily}", "${HAND_FONT_FAMILY}", "Comic Sans MS", "Chalkboard SE", cursive`;
}
