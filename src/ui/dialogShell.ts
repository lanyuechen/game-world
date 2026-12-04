import { drawCrayonText } from '../crayon/draw';
import { drawSpriteAt, failPanelSprite, settingsPanelSprite } from '../crayon/sprites';
import { dialogMotion, type DialogPhase } from './motion';

export type DialogRect = { x: number; y: number; w: number; h: number };

export type DialogShellOptions = {
  ctx: CanvasRenderingContext2D;
  viewW: number;
  viewH: number;
  phase: DialogPhase;
  t: number;
  /** Panel size. */
  w: number;
  h: number;
  /** Panel top Y; omit to vertically center in viewH. */
  y?: number;
  title?: string;
  titleSize?: number;
  /** Title baseline offset from panel top. */
  titleY?: number;
  panel?: 'settings' | 'fail';
  dismissible?: boolean;
  onDismiss?: () => void;
  /** Wire tap-outside-to-close while interactive. */
  enableMaskDismiss?: (panel: DialogRect, onDismiss: () => void) => void;
};

/**
 * Shared modal chrome: dim → enter/leave transform → panel sprite → optional title.
 * Returns whether hit-testing should be active; caller should clear buttons when false.
 */
export function withDialogShell(
  opts: DialogShellOptions,
  paint: (panel: DialogRect) => void,
): boolean {
  const {
    ctx,
    viewW,
    viewH,
    phase,
    t,
    w,
    h,
    y,
    title,
    titleSize = 42,
    titleY = 64,
    panel: panelKind = 'settings',
    dismissible = false,
    onDismiss,
    enableMaskDismiss,
  } = opts;

  const m = dialogMotion(phase, t);
  const panel: DialogRect = {
    x: (viewW - w) / 2,
    y: y ?? Math.round((viewH - h) / 2),
    w,
    h,
  };

  ctx.save();
  ctx.fillStyle = `rgba(40, 28, 18, ${m.dim})`;
  ctx.fillRect(0, 0, viewW, viewH);
  ctx.restore();

  if (m.interactive && dismissible && onDismiss && enableMaskDismiss) {
    enableMaskDismiss(panel, onDismiss);
  }

  const cx = panel.x + panel.w / 2;
  const cy = panel.y + panel.h / 2;
  ctx.save();
  ctx.globalAlpha = m.alpha;
  ctx.translate(cx, cy + m.dy);
  ctx.scale(m.scale, m.scale);
  ctx.translate(-cx, -cy);

  const spr =
    panelKind === 'fail'
      ? failPanelSprite(panel.w, panel.h)
      : settingsPanelSprite(panel.w, panel.h);
  drawSpriteAt(ctx, spr, panel.x, panel.y);

  if (title) {
    drawCrayonText(ctx, title, viewW / 2, panel.y + titleY, { size: titleSize });
  }

  paint(panel);
  ctx.restore();

  return m.interactive;
}
