import remote from '../../configs/remote.defaults.json';
import {
  COLOR_HEX,
  INK,
  drawBroomIcon,
  drawCrayonText,
  drawGiftIcon,
  drawLockIcon,
  drawMusicNoteIcon,
  drawPaperBackground,
  drawBackIcon,
  drawPauseIcon,
  drawPlusIcon,
  drawRefreshIcon,
  drawSpeakerIcon,
  drawTornPaperRim,
  hashStr,
  roundRectPath,
} from '../crayon/draw';
import {
  binPanelSprite,
  boardSprite,
  bufferTraySprite,
  circleBtnSprite,
  clearCrayonSprites,
  drawSprite,
  drawSpriteAt,
  holeSprite,
  levelTagSprite,
  lockedBinSprite,
  playFieldFrameSprite,
  playFieldSprite,
  progressFillSprite,
  progressTrackSprite,
  propBadgeSprite,
  propBtnSprite,
  screwSprite,
  uiBtnSprite,
} from '../crayon/sprites';
import { withDialogShell } from '../ui/dialogShell';
import {
  BTN_PULSE_DUR,
  DIALOG_IN,
  DIALOG_OUT,
  INTRO_FALL,
  INTRO_WAVE_X,
  INTRO_WAVE_Y,
  btnPressScale,
  fallBouncePose,
  introDelayAt,
  introPose,
} from '../ui/motion';
import { getLevel, getTestLevel, levelCount } from '../game/LevelCatalog';
import { GameSession } from '../game/GameSession';
import {
  cellKey,
  designToShapeDef,
  emptyDesign,
  findDuplicateDesign,
  parseCellKey,
  type DesignTool,
  type ShapeDesign,
} from '../design/model';
import {
  clearDraft,
  deleteDesign,
  downloadLibraryJson,
  saveDraft,
  undeleteDesign,
  upsertCustomDesign,
} from '../design/store';
import { allDesigns, allShapes, getDesign, SHAPE_UNIT } from '../shapes/library';
import { paintShapePreview, shapeLocalBBox } from '../shapes/previewPaint';
import {
  claimSidebarGift,
  getPropCount,
  grantProp,
  hasClaimedSidebarToday,
  loadSave,
  markLevelCleared,
  tryConsumeProp,
  writeSave,
} from '../game/Save';
import { showRewarded } from '../iaa/Ads';
import { getPlatform } from '../platform';
import type { GameCanvas } from '../platform/canvas';
import { SHARE_COVER_PATH } from '../platform/shareHelpers';
import {
  getMusicVolume,
  getSfxVolume,
  setMusicVolume,
  setSfxVolume,
  sfxClear,
  sfxFail,
  sfxIntroLand,
  sfxIntroWhoosh,
  sfxTap,
  sfxUi,
  sfxWin,
  isBgmPlaying,
  startHomeBgm,
  unlockAudio,
} from '../audio/Audio';
import { track } from '../analytics/track';
import type { AdPlacement, PropKind, ScreenId } from '../types';
import {
  SCREW_HOLE_RADIUS,
  SCREW_RADIUS,
  type RuntimeBoard,
  type RuntimeScrew,
} from '../physics/ScrewWorld';
import {
  LAYOUT,
  VIEW_H,
  VIEW_W,
  adaptViewToScreen,
  binRect,
  bufferProgressRow,
  bufferTrayRect,
  playRect,
  propBtnRect,
  topHudRow,
} from '../ui/layout';
// VIEW_W / VIEW_H are live bindings — updated by adaptViewToScreen().

type Button = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  onClick: () => void;
  /** Optional: volume/slider hit with local X (design coords). */
  onHitX?: (localX: number) => void;
};

type DialogId =
  | 'settings'
  | 'pause'
  | 'propConfirm'
  | 'propOffer'
  | 'fail'
  | 'sidebar'
  | 'designDelete';

type DialogState = {
  id: DialogId;
  prop?: PropKind;
  phase: 'in' | 'idle' | 'out';
  /** 0..1 progress within the current phase. */
  t: number;
};

export class GameApp {
  canvas: GameCanvas;
  ctx: CanvasRenderingContext2D;
  screen: ScreenId = 'home';
  session: GameSession | null = null;
  levelIndex = 1;
  buttons: Button[] = [];
  lastTs = 0;
  doubleRewardAvailable = false;
  toast: string | null = null;
  toastT = 0;
  /** Fail dialog sfx/track once while overlay sits on the play page. */
  failAnnounced = false;
  /** Active modal (settings / pause / props / fail) with enter/leave motion. */
  private dialog: DialogState | null = null;
  private dialogAfterClose: (() => void) | null = null;
  /** Click outside panel (mask) to dismiss — not used for fail dialog. */
  overlayPanel: { x: number; y: number; w: number; h: number } | null = null;
  overlayMaskDismiss: (() => void) | null = null;
  scale = 1;
  offsetX = 0;
  offsetY = 0;
  levelsPage = 0;
  /** Vertical scroll offset on the shapes gallery (design px). */
  shapesScrollY = 0;
  /** Max scroll computed while drawing shapes (for drag clamp). */
  private shapesScrollMax = 0;
  /** Drag-to-scroll on shapes gallery. */
  private shapesDrag: { y: number; scroll: number; moved: boolean } | null = null;
  /** Level-design draft (grid wood + nails). */
  private designDraft: ShapeDesign = emptyDesign();
  private designTool: DesignTool = 'board';
  /** Grid rect in design pixels (set while drawing). */
  private designGridRect = { x: 0, y: 0, w: 0, h: 0, cell: 0 };
  /** Horizontal works strip rect (set while drawing). */
  private designWorksRect = { x: 0, y: 0, w: 0, h: 0 };
  /** Works strip horizontal scroll. */
  private designWorksScrollX = 0;
  private designWorksScrollMax = 0;
  /** Drag on works strip: horizontal scroll + tap-to-select. */
  private designWorksDrag: {
    x: number;
    y: number;
    scroll: number;
    moved: boolean;
  } | null = null;
  /** Hit targets for works strip items (design coords, after scroll). */
  private designWorksHits: Array<{ id: string; x: number; y: number; w: number; h: number }> =
    [];
  /** Long-press on a work thumb → delete confirm. */
  private designWorksLongPress: {
    id: string;
    timer: ReturnType<typeof setTimeout>;
    fired: boolean;
  } | null = null;
  /** Pending delete target for designDelete dialog. */
  private designDeleteTarget: { id: string; name: string } | null = null;
  /** Board paint stroke: first cell decides fill vs erase. */
  private designStroke: { fill: boolean; lastKey: string | null } | null = null;
  /** Button press juice: id → elapsed seconds since tap. */
  private btnPulse = new Map<string, number>();
  /** Elapsed intro time; `null` when play UI has finished falling in. */
  private playIntroT: number | null = null;
  /** How many intro-land SFX beats have already played this fall-in. */
  private introLandIdx = 0;
  /** Staggered land times (seconds) matching the intro wave. */
  private static readonly INTRO_LAND_BEATS = [0.14, 0.28, 0.42, 0.56, 0.7, 0.84];
  /**
   * Per-layer fade-in when a deeper stack enters the visible window
   * after the front boards clear (0 → 1).
   */
  private layerReveal = new Map<number, number>();
  private layerRevealDrawMax = -1;
  /** Ghost → wood color + nail fade when a layer enters the playable window. */
  private layerAwaken = new Map<number, number>();
  private layerAwakenPlayMax = -1;
  private layerRevealArmed = false;
  private static readonly LAYER_REVEAL_DUR = 0.85;
  private static readonly LAYER_AWAKEN_DUR = 0.95;
  /** Debug: paint Matter collision parts over boards (check spawn overlaps). */
  private static readonly DEBUG_BOARD_COLLISION = true;
  /** Home-screen BGM autoplay retry accumulator. */
  private homeBgmRetryT = 0;
  /** Active volume-slider drag (survives button rebuild each frame). */
  private sliderDrag: {
    id: string;
    onHitX: (localX: number) => void;
  } | null = null;
  /** Douyin: host supports sidebar jump (tt.checkScene). */
  private sidebarSupported = false;
  /** Open claim dialog once when returning from sidebar. */
  private pendingSidebarDialog = false;

  constructor(canvas: GameCanvas) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d context missing');
    this.ctx = ctx;
    this.resize();
    const platform = getPlatform();
    if (platform.name === 'browser' && typeof window !== 'undefined') {
      window.addEventListener('resize', () => this.resize());
      window.addEventListener(
        'wheel',
        (e) => {
          if (this.screen === 'shapes') {
            e.preventDefault();
            this.shapesScrollY = Math.max(
              0,
              Math.min(this.shapesScrollMax, this.shapesScrollY + e.deltaY),
            );
            return;
          }
          if (this.screen === 'design') {
            e.preventDefault();
            const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
            this.designWorksScrollX = Math.max(
              0,
              Math.min(this.designWorksScrollMax, this.designWorksScrollX + dx),
            );
          }
        },
        { passive: false },
      );
    }
    if (platform.onPointer) {
      platform.onPointer(canvas, (ev) => this.onPointerPhase(ev.phase, ev.clientX, ev.clientY));
    } else {
      platform.onTap(canvas, (clientX, clientY) =>
        this.onPointerPhase('down', clientX, clientY),
      );
    }
    track('app_open', { platform: platform.name });

    const save = loadSave();
    if (!save.privacyAccepted) {
      // soft gate: still allow home, privacy in settings
    }

    this.initShare();
    void this.initSidebarRevisit();
  }

  /** Host share menu + dynamic title (level-aware after clear). */
  private initShare() {
    const platform = getPlatform();
    platform.share.enableShareMenu();
    platform.share.setDefaultShare(() => this.buildSharePayload());
  }

  private buildSharePayload() {
    const lv = this.levelIndex;
    const cleared =
      this.screen === 'result' || (this.session?.status === 'won' && this.screen === 'play');
    const title = cleared
      ? `我过了第 ${lv} 关「吃饭睡觉打螺丝」，你也来拧！`
      : `吃饭睡觉打螺丝 — 一起来拧！`;
    return {
      title,
      desc: '轻松解压的螺丝小游戏',
      query: `from=share&level=${lv}`,
      // One local cover for WeChat + Douyin (platform console assets are not shared).
      imageUrl: SHARE_COVER_PATH,
    };
  }

  private async initSidebarRevisit() {
    const api = getPlatform().sidebar;
    if (!api) return;
    this.sidebarSupported = await api.checkSupport();
    if (api.isFromSidebar() && !hasClaimedSidebarToday()) {
      this.pendingSidebarDialog = true;
    }
    api.onShow(() => {
      if (api.isFromSidebar() && !hasClaimedSidebarToday()) {
        this.pendingSidebarDialog = true;
      }
    });
    track('sidebar_support', { supported: this.sidebarSupported });
  }

  resize() {
    const screen = getPlatform().getScreen();
    const dpr = screen.dpr;
    const sw = Math.max(1, screen.width);
    const sh = Math.max(1, screen.height);

    // Design canvas matches device aspect (width-locked 750) → fill screen.
    adaptViewToScreen(sw, sh);
    this.scale = sw / VIEW_W;
    const drawnH = VIEW_H * this.scale;
    this.offsetX = 0;
    this.offsetY = (sh - drawnH) / 2;

    if (getPlatform().name === 'browser' && this.canvas.style) {
      // Full window CSS; internal buffer is design size.
      this.canvas.style.width = `${sw}px`;
      this.canvas.style.height = `${sh}px`;
      this.canvas.width = Math.floor(VIEW_W * dpr);
      this.canvas.height = Math.floor(VIEW_H * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.offsetX = 0;
      this.offsetY = 0;
    } else {
      this.canvas.width = Math.floor(sw * dpr);
      this.canvas.height = Math.floor(sh * dpr);
      this.ctx.setTransform(
        dpr * this.scale,
        0,
        0,
        dpr * this.scale,
        this.offsetX * dpr,
        this.offsetY * dpr,
      );
    }

    // Keep an active session's HUD/play metrics in sync with new design height.
    if (this.session) {
      const safeTop = getPlatform().getSafeArea().top / this.scale;
      this.session.safeTop = safeTop;
      this.session.playArea = playRect(safeTop);
    }
  }

  /** Safe-area top in design pixels. */
  private designSafeTop() {
    return getPlatform().getSafeArea().top / Math.max(0.001, this.scale);
  }

  /** Safe-area bottom in design pixels. */
  private designSafeBottom() {
    return getPlatform().getSafeArea().bottom / Math.max(0.001, this.scale);
  }

  toLocal(clientX: number, clientY: number) {
    if (getPlatform().name === 'browser' && typeof this.canvas.getBoundingClientRect === 'function') {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return {
          x: ((clientX - rect.left) / rect.width) * VIEW_W,
          y: ((clientY - rect.top) / rect.height) * VIEW_H,
        };
      }
    }
    return {
      x: (clientX - this.offsetX) / this.scale,
      y: (clientY - this.offsetY) / this.scale,
    };
  }

  onPointerPhase(phase: 'down' | 'move' | 'up', clientX: number, clientY: number) {
    const { x, y } = this.toLocal(clientX, clientY);

    // Shapes gallery: drag to scroll; tap (no drag) fires buttons on up.
    if (this.screen === 'shapes') {
      if (phase === 'down') {
        unlockAudio();
        this.shapesDrag = { y, scroll: this.shapesScrollY, moved: false };
        return;
      }
      if (phase === 'move' && this.shapesDrag) {
        const dy = y - this.shapesDrag.y;
        if (Math.abs(dy) > 8) this.shapesDrag.moved = true;
        this.shapesScrollY = Math.max(
          0,
          Math.min(this.shapesScrollMax, this.shapesDrag.scroll - dy),
        );
        return;
      }
      if (phase === 'up') {
        const drag = this.shapesDrag;
        this.shapesDrag = null;
        if (drag && !drag.moved) {
          for (let i = this.buttons.length - 1; i >= 0; i--) {
            const b = this.buttons[i];
            if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
              this.triggerBtnPulse(b.id);
              sfxUi();
              getPlatform().vibrate(12);
              b.onClick();
              return;
            }
          }
        }
        return;
      }
    }

    // Level design: works strip scroll/select/long-press, then paint board / nails.
    if (this.screen === 'design') {
      // Modal absorbs input (delete confirm).
      if (this.dialog?.id === 'designDelete') {
        if (phase === 'down') {
          unlockAudio();
          for (let i = this.buttons.length - 1; i >= 0; i--) {
            const b = this.buttons[i];
            if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
              this.triggerBtnPulse(b.id);
              sfxUi();
              getPlatform().vibrate(12);
              b.onClick();
              return;
            }
          }
          if (this.overlayMaskDismiss && this.overlayPanel) {
            const p = this.overlayPanel;
            const inside =
              x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
            if (!inside) this.overlayMaskDismiss();
          }
        }
        return;
      }

      const wr = this.designWorksRect;
      const inWorks =
        wr.w > 0 && x >= wr.x && x <= wr.x + wr.w && y >= wr.y && y <= wr.y + wr.h;

      if (phase === 'down') {
        unlockAudio();
        if (inWorks) {
          this.designWorksDrag = {
            x,
            y,
            scroll: this.designWorksScrollX,
            moved: false,
          };
          this.designStroke = null;
          this.clearDesignWorksLongPress();
          let hitId: string | null = null;
          for (let i = this.designWorksHits.length - 1; i >= 0; i--) {
            const h = this.designWorksHits[i];
            if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) {
              hitId = h.id;
              break;
            }
          }
          if (hitId && hitId !== '__new__') {
            const id = hitId;
            const timer = setTimeout(() => {
              if (!this.designWorksLongPress || this.designWorksLongPress.id !== id) return;
              if (this.designWorksDrag?.moved) return;
              this.designWorksLongPress.fired = true;
              this.openDesignDeleteConfirm(id);
            }, 480);
            this.designWorksLongPress = { id, timer, fired: false };
          }
          return;
        }
        for (let i = this.buttons.length - 1; i >= 0; i--) {
          const b = this.buttons[i];
          if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
            this.triggerBtnPulse(b.id);
            sfxUi();
            getPlatform().vibrate(12);
            b.onClick();
            return;
          }
        }
        const hit = this.designHitCell(x, y);
        if (!hit) return;
        if (this.designTool === 'nail') {
          this.toggleDesignNail(hit.gx, hit.gy);
          sfxTap();
          getPlatform().vibrate(10);
          return;
        }
        const key = cellKey(hit.gx, hit.gy);
        const fill = !this.designDraft.cells.includes(key);
        this.designStroke = { fill, lastKey: key };
        this.applyDesignBoardCell(hit.gx, hit.gy, fill);
        sfxTap();
        getPlatform().vibrate(8);
        return;
      }
      if (phase === 'move') {
        if (this.designWorksDrag) {
          const dx = x - this.designWorksDrag.x;
          if (Math.abs(dx) > 8 || Math.abs(y - this.designWorksDrag.y) > 8) {
            this.designWorksDrag.moved = true;
            this.clearDesignWorksLongPress();
          }
          this.designWorksScrollX = Math.max(
            0,
            Math.min(this.designWorksScrollMax, this.designWorksDrag.scroll - dx),
          );
          return;
        }
        if (this.designTool !== 'board' || !this.designStroke) return;
        const hit = this.designHitCell(x, y);
        if (!hit) return;
        const key = cellKey(hit.gx, hit.gy);
        if (key === this.designStroke.lastKey) return;
        const prev = this.designStroke.lastKey
          ? parseCellKey(this.designStroke.lastKey)
          : null;
        if (prev) {
          this.applyDesignStrokeLine(
            prev.gx,
            prev.gy,
            hit.gx,
            hit.gy,
            this.designStroke.fill,
          );
        } else {
          this.applyDesignBoardCell(hit.gx, hit.gy, this.designStroke.fill);
        }
        this.designStroke.lastKey = key;
        return;
      }
      if (phase === 'up') {
        const worksDrag = this.designWorksDrag;
        const longPress = this.designWorksLongPress;
        const longFired = !!longPress?.fired;
        this.designWorksDrag = null;
        this.designStroke = null;
        this.clearDesignWorksLongPress();
        if (worksDrag && !worksDrag.moved && !longFired) {
          for (let i = this.designWorksHits.length - 1; i >= 0; i--) {
            const h = this.designWorksHits[i];
            if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) {
              this.selectDesignWork(h.id);
              sfxUi();
              getPlatform().vibrate(12);
              return;
            }
          }
        }
        return;
      }
    }

    if (phase === 'move') {
      if (this.sliderDrag) this.sliderDrag.onHitX(x);
      return;
    }

    if (phase === 'up') {
      if (this.sliderDrag) {
        if (this.sliderDrag.id === 'vol_sfx' && getSfxVolume() > 0) sfxTap();
        this.sliderDrag = null;
      }
      return;
    }

    // phase === 'down'
    unlockAudio();
    for (let i = this.buttons.length - 1; i >= 0; i--) {
      const b = this.buttons[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        this.triggerBtnPulse(b.id);
        if (b.onHitX) {
          this.sliderDrag = { id: b.id, onHitX: b.onHitX };
          b.onHitX(x);
          getPlatform().vibrate(12);
          return;
        }
        sfxUi();
        getPlatform().vibrate(12);
        b.onClick();
        return;
      }
    }
    // Mask tap closes dismissible overlays (panel interior is ignored here).
    if (this.overlayMaskDismiss && this.overlayPanel) {
      const p = this.overlayPanel;
      const inside =
        x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
      if (!inside) {
        this.overlayMaskDismiss();
        return;
      }
      return; // absorb clicks on empty panel chrome
    }
    // Gameplay input only while actively playing (overlays / intro / shuffle block the board).
    if (
      this.screen === 'play' &&
      this.session?.status === 'playing' &&
      !this.dialog &&
      this.playIntroT == null &&
      !this.session.isShuffling()
    ) {
      const locked = this.session.lockedBinAt(x, y);
      if (locked != null) {
        void (async () => {
          const ok = await showRewarded('unlock_bin');
          if (ok && this.session?.unlockBinSlot()) {
            sfxClear();
            this.showToast('新螺丝盒已解锁');
          } else this.showToast('广告未完成');
        })();
        return;
      }
      if (this.session.lockedBufferAt(x, y)) {
        void (async () => {
          const ok = await showRewarded('extra_buffer');
          if (ok && this.session?.addBufferSlot()) {
            sfxClear();
            this.warmBufferTraySprites();
            this.showToast('暂存格 +1');
          } else if (!this.session?.canAddBufferSlot()) {
            this.showToast('暂存已满');
          } else this.showToast('广告未完成');
        })();
        return;
      }
      const result = this.session.tap(x, y);
      if (result === true) {
        sfxTap();
        getPlatform().vibrate(15);
      } else if (result === 'blocked') {
        getPlatform().vibrate(10);
      }
      this.enterFailIfLost();
    }
  }

  /** Announce fail once; dialog is drawn as an overlay on the play page. */
  private enterFailIfLost() {
    if (this.screen !== 'play' || !this.session || this.session.status !== 'lost') return;
    if (this.failAnnounced) return;
    this.failAnnounced = true;
    // Dialog pauses session.update, which would freeze shake mid-decay → perpetual jitter.
    this.session.shake = 0;
    sfxFail();
    track('level_fail', { index: this.levelIndex });
    this.openDialog('fail');
  }

  private openDialog(id: DialogId, prop?: PropKind) {
    this.dialogAfterClose = null;
    this.dialog = { id, prop, phase: 'in', t: 0 };
  }

  private closeDialog(after?: () => void) {
    if (!this.dialog) {
      after?.();
      return;
    }
    if (this.dialog.phase === 'out') {
      if (after) this.dialogAfterClose = after;
      return;
    }
    const closingId = this.dialog.id;
    this.dialog.phase = 'out';
    this.dialog.t = 0;
    this.dialogAfterClose = () => {
      if (closingId === 'designDelete') this.designDeleteTarget = null;
      after?.();
    };
  }

  private clearDialog() {
    this.dialog = null;
    this.dialogAfterClose = null;
  }

  /**
   * Shared modal chrome (dim + motion + panel + title).
   * Clears hit targets while enter/leave so taps don't fire mid-anim.
   */
  private dialogShell(
    opts: {
      w: number;
      h: number;
      /** Omit to vertically center the panel. */
      y?: number;
      title?: string;
      titleSize?: number;
      titleY?: number;
      panel?: 'settings' | 'fail';
      dismissible?: boolean;
    },
    paint: (panel: { x: number; y: number; w: number; h: number }) => void,
  ) {
    const d = this.dialog;
    if (!d) return;
    const interactive = withDialogShell(
      {
        ctx: this.ctx,
        viewW: VIEW_W,
        viewH: VIEW_H,
        phase: d.phase,
        t: d.t,
        ...opts,
        onDismiss: () => this.closeDialog(),
        enableMaskDismiss: (panel, onDismiss) => this.enableMaskDismiss(panel, onDismiss),
      },
      paint,
    );
    if (!interactive) {
      this.buttons = [];
      this.overlayPanel = null;
      this.overlayMaskDismiss = null;
    }
  }

  startLevel(index: number) {
    this.beginPlay(index, () => getLevel(index));
  }

  /** Home entry: dense dynamic test level (not the campaign L1). */
  startTestLevel() {
    this.beginPlay(1, () => getTestLevel());
  }

  private beginPlay(index: number, load: () => ReturnType<typeof getLevel>) {
    this.session?.destroy();
    this.session = null;
    this.levelIndex = index;
    this.resize();
    let level;
    try {
      level = load();
    } catch (err) {
      console.error(err);
      this.showToast('无法生成关卡，请先在关卡设计里保存木板');
      this.screen = 'home';
      return;
    }
    try {
      const safeTop = this.designSafeTop();
      this.session = new GameSession(level, VIEW_W, VIEW_H, safeTop);
    } catch (err) {
      console.error(err);
      this.showToast('关卡加载失败');
      this.screen = 'home';
      return;
    }
    this.screen = 'play';
    this.failAnnounced = false;
    this.clearDialog();
    this.doubleRewardAvailable = true;
    this.playIntroT = 0;
    this.introLandIdx = 0;
    this.layerReveal.clear();
    this.layerRevealDrawMax = -1;
    this.layerAwaken.clear();
    this.layerAwakenPlayMax = -1;
    this.layerRevealArmed = false;
    unlockAudio();
    sfxIntroWhoosh();
    this.warmPlaySprites();
    track('level_start', { index, test: level.id === 'TEST' });
  }

  /** Advance deeper-layer fade-ins after the front stack clears. */
  private updateLayerReveal(dt: number) {
    const s = this.session;
    if (!s || this.screen !== 'play') return;
    const stackFront = s.world.minAliveLayer();
    const playMax = stackFront + s.visibleLayerWindow - 1;
    const showGhost = remote.ghostLayerEnabled !== false;
    const drawMax = showGhost ? playMax + 1 : playMax;

    if (!this.layerRevealArmed) {
      // Seed currently visible layers as fully shown (no fade on level start / intro).
      for (let L = stackFront; L <= drawMax; L++) this.layerReveal.set(L, 1);
      for (let L = stackFront; L <= playMax; L++) this.layerAwaken.set(L, 1);
      this.layerRevealDrawMax = drawMax;
      this.layerAwakenPlayMax = playMax;
      if (this.playIntroT == null) this.layerRevealArmed = true;
      return;
    }

    for (let L = stackFront; L <= drawMax; L++) {
      if (L > this.layerRevealDrawMax || !this.layerReveal.has(L)) {
        this.layerReveal.set(L, 0);
      }
    }
    this.layerRevealDrawMax = Math.max(this.layerRevealDrawMax, drawMax);

    // Ghost (or hidden) → playable: start gray→wood + nail fade.
    for (let L = stackFront; L <= playMax; L++) {
      if (L > this.layerAwakenPlayMax || !this.layerAwaken.has(L)) {
        this.layerAwaken.set(L, 0);
      }
    }
    this.layerAwakenPlayMax = Math.max(this.layerAwakenPlayMax, playMax);

    const revealStep = dt / GameApp.LAYER_REVEAL_DUR;
    for (const [L, t] of [...this.layerReveal]) {
      if (L < stackFront || L > drawMax) {
        this.layerReveal.delete(L);
        continue;
      }
      if (t < 1) this.layerReveal.set(L, Math.min(1, t + revealStep));
    }

    const awakenStep = dt / GameApp.LAYER_AWAKEN_DUR;
    for (const [L, t] of [...this.layerAwaken]) {
      if (L < stackFront || L > playMax) {
        this.layerAwaken.delete(L);
        continue;
      }
      if (t < 1) this.layerAwaken.set(L, Math.min(1, t + awakenStep));
    }
  }

  /** Smoothstep reveal 0..1 and slight float-up offset for a board layer. */
  private layerRevealPose(layer: number): { alpha: number; dy: number } {
    const t = this.layerReveal.get(layer) ?? 1;
    const ease = t * t * (3 - 2 * t);
    return { alpha: ease, dy: (1 - ease) * 18 };
  }

  /** 0 = still gray silhouette; 1 = full wood + nails. */
  private layerAwakenEase(layer: number): number {
    const t = this.layerAwaken.get(layer) ?? 1;
    return t * t * (3 - 2 * t);
  }

  /** Overlay Matter part polygons (debug: front layer only, gray fill). */
  private drawBoardCollisionDebug(
    ctx: CanvasRenderingContext2D,
    boards: RuntimeBoard[],
  ) {
    ctx.save();
    ctx.fillStyle = 'rgba(90, 90, 90, 0.5)';
    ctx.strokeStyle = 'rgba(30, 30, 30, 0.9)';
    ctx.lineWidth = 1.25;
    for (const b of boards) {
      const body = b.body;
      // Compound: parts[0] is the parent; only child convex parts collide.
      const parts = body.parts.length > 1 ? body.parts.slice(1) : [body];
      for (const part of parts) {
        const verts = part.vertices;
        if (!verts || verts.length < 3) continue;
        let area = 0;
        for (let i = 0; i < verts.length; i++) {
          const j = (i + 1) % verts.length;
          area += verts[i].x * verts[j].y - verts[j].x * verts[i].y;
        }
        if (Math.abs(area) < 2) continue;
        ctx.beginPath();
        ctx.moveTo(verts[0].x, verts[0].y);
        for (let i = 1; i < verts.length; i++) {
          ctx.lineTo(verts[i].x, verts[i].y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Bake crayon sprites once per level — runtime only blits textures. */
  private warmPlaySprites() {
    const s = this.session;
    if (!s) return;
    clearCrayonSprites();
    const field = playRect(s.safeTop);
    playFieldSprite(field.w, field.h);
    levelTagSprite(LAYOUT.levelTagW, LAYOUT.levelTagH);
    {
      const row = bufferProgressRow(s.bufferTraySlotCount(), s.safeTop);
      progressTrackSprite(row.progress.w, row.progress.h);
      const pad = 4;
      progressFillSprite(row.progress.w - pad * 2, row.progress.h - pad * 2);
    }
    this.warmBufferTraySprites();

    const colors = new Set<string>();
    for (const sc of s.world.screws.values()) colors.add(sc.def.color);

    const binCount = s.totalBinSlots();
    for (let i = 0; i < binCount; i++) {
      const r = binRect(i, binCount, s.safeTop);
      lockedBinSprite(i, r.w, r.h);
      binPanelSprite(i, r.w, r.h, null);
      for (const color of colors) {
        binPanelSprite(i, r.w, r.h, color);
        const stroke = COLOR_HEX[color]?.fill ?? INK;
        for (let k = 0; k < s.bucketSize; k++) {
          screwSprite(color, SCREW_RADIUS, {
            seed: hashStr(`${color}-${k}-${i}`),
          });
          holeSprite(SCREW_HOLE_RADIUS, {
            seed: hashStr(`empty-${i}-${k}`),
            stroke,
          });
        }
      }
    }

    for (const b of s.world.boards.values()) {
      if (!b.outlineBodyLocal.length) continue;
      boardSprite(
        b.id,
        b.outlineBodyLocal,
        'top',
        b.seed,
        b.holesBodyLocal,
        SCREW_HOLE_RADIUS,
        b.layer,
        b.voidsBodyLocal,
      );
      boardSprite(
        b.id,
        b.outlineBodyLocal,
        'under',
        b.seed,
        b.holesBodyLocal,
        SCREW_HOLE_RADIUS,
        b.layer,
        b.voidsBodyLocal,
      );
      // Ghost boards: solid silhouette — no punched seats
      boardSprite(
        b.id,
        b.outlineBodyLocal,
        'gray',
        b.seed,
        [],
        0,
        b.layer,
        b.voidsBodyLocal,
      );
    }

    for (const sc of s.world.screws.values()) {
      screwSprite(sc.def.color, SCREW_RADIUS, {
        seed: hashStr(sc.def.id),
      });
    }
  }

  private warmBufferTraySprites() {
    const s = this.session;
    if (!s) return;
    const tray = bufferTrayRect(s.bufferTraySlotCount(), s.safeTop);
    bufferTraySprite(tray.w, tray.h);
    const row = bufferProgressRow(s.bufferTraySlotCount(), s.safeTop);
    progressTrackSprite(row.progress.w, row.progress.h);
    const pad = 4;
    progressFillSprite(row.progress.w - pad * 2, row.progress.h - pad * 2);
    for (let i = 0; i < s.bufferTraySlotCount(); i++) {
      holeSprite(SCREW_HOLE_RADIUS, { seed: 9 + i });
    }
  }

  /** Top toast banner for all success / tip messages. */
  showToast(msg: string) {
    this.toast = msg;
    this.toastT = 2.2;
  }

  frame = (ts: number) => {
    const dt = this.lastTs ? Math.min(0.05, (ts - this.lastTs) / 1000) : 0.016;
    this.lastTs = ts;
    this.update(dt);
    this.draw();
    requestAnimationFrame(this.frame);
  };

  start() {
    // Entering the app lands on home — kick BGM immediately (mini-games OK;
    // browser may still need a tap if autoplay is blocked).
    startHomeBgm();
    requestAnimationFrame(this.frame);
  }

  update(dt: number) {
    if (this.screen === 'home' && !isBgmPlaying()) {
      // Retry quietly while sitting on home until playback actually starts.
      this.homeBgmRetryT += dt;
      if (this.homeBgmRetryT >= 0.8) {
        this.homeBgmRetryT = 0;
        startHomeBgm();
      }
    }
    if (
      this.pendingSidebarDialog &&
      this.sidebarSupported &&
      this.screen === 'home' &&
      !this.dialog &&
      !hasClaimedSidebarToday()
    ) {
      this.pendingSidebarDialog = false;
      this.openDialog('sidebar');
    }
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.toast = null;
    }
    if (this.btnPulse.size) {
      for (const [id, t] of [...this.btnPulse]) {
        const next = t + dt;
        if (next >= BTN_PULSE_DUR) this.btnPulse.delete(id);
        else this.btnPulse.set(id, next);
      }
    }
    if (this.dialog) {
      if (this.dialog.phase === 'in') {
        this.dialog.t = Math.min(1, this.dialog.t + dt / DIALOG_IN);
        if (this.dialog.t >= 1) {
          this.dialog.phase = 'idle';
          this.dialog.t = 1;
        }
      } else if (this.dialog.phase === 'out') {
        this.dialog.t = Math.min(1, this.dialog.t + dt / DIALOG_OUT);
        if (this.dialog.t >= 1) {
          const after = this.dialogAfterClose;
          this.dialog = null;
          this.dialogAfterClose = null;
          after?.();
        }
      }
    }
    if (this.playIntroT != null) {
      this.playIntroT += dt;
      const beats = GameApp.INTRO_LAND_BEATS;
      while (
        this.introLandIdx < beats.length &&
        this.playIntroT >= beats[this.introLandIdx]
      ) {
        sfxIntroLand(this.introLandIdx);
        this.introLandIdx += 1;
      }
      const maxDelay = INTRO_WAVE_Y + INTRO_WAVE_X;
      if (this.playIntroT > maxDelay + INTRO_FALL + 0.08) {
        this.playIntroT = null;
      }
    }
    if (this.screen === 'play' && this.session) {
      this.updateLayerReveal(dt);
    }
    if (this.screen === 'play' && this.session && !this.dialog && this.playIntroT == null) {
      const prev = this.session.status;
      this.session.update(dt);
      if (prev !== 'won' && this.session.status === 'won') {
        sfxWin();
        markLevelCleared(this.levelIndex, 1);
        track('level_clear', { index: this.levelIndex });
        this.screen = 'result';
      } else if (prev !== 'lost' && this.session.status === 'lost') {
        this.enterFailIfLost();
      }
    }
  }

  /** Enable tap-outside-to-close for the current overlay (skip fail dialog). */
  private enableMaskDismiss(
    panel: { x: number; y: number; w: number; h: number },
    onDismiss: () => void,
  ) {
    this.overlayPanel = panel;
    this.overlayMaskDismiss = onDismiss;
  }

  draw() {
    const ctx = this.ctx;
    this.buttons = [];
    this.overlayPanel = null;
    this.overlayMaskDismiss = null;
    drawPaperBackground(ctx, VIEW_W, VIEW_H, 42);
    const safeTop = this.designSafeTop();

    if (this.screen === 'home') {
      this.drawHome(safeTop);
      if (this.dialog?.id === 'settings') {
        this.buttons = [];
        this.drawSettingsOverlay();
      } else if (this.dialog?.id === 'sidebar') {
        this.buttons = [];
        this.drawSidebarOverlay();
      }
    } else if (this.screen === 'levels') this.drawLevels(safeTop);
    else if (this.screen === 'design') {
      this.drawDesign(safeTop);
      if (this.dialog?.id === 'designDelete') {
        this.buttons = [];
        this.drawDesignDeleteOverlay();
      }
    } else if (this.screen === 'shapes') this.drawShapes(safeTop);
    else if (this.screen === 'play') {
      this.drawPlay(safeTop);
      if (this.dialog) {
        this.buttons = [];
        if (this.dialog.id === 'fail') this.drawFailOverlay();
        else if (this.dialog.id === 'pause') this.drawPauseOverlay();
        else if (this.dialog.id === 'propConfirm' && this.dialog.prop) {
          this.drawPropConfirmOverlay(this.dialog.prop);
        } else if (this.dialog.id === 'propOffer' && this.dialog.prop) {
          this.drawPropOfferOverlay(this.dialog.prop);
        }
      }
    } else if (this.screen === 'result') this.drawResult();
    else if (this.screen === 'settings') this.drawTextPage('设置', this.drawSettingsBody);
    else if (this.screen === 'privacy') this.drawTextPage('隐私政策', () => this.drawLegal('privacy'));
    else if (this.screen === 'agreement') this.drawTextPage('用户协议', () => this.drawLegal('agreement'));
    else if (this.screen === 'age') this.drawTextPage('适龄提示', () => this.drawLegal('age'));

    if (this.toast) {
      const toastH = 56;
      const toastY = safeTop + 18;
      const toastW = Math.min(620, Math.max(280, this.toast.length * 28 + 80));
      const toastX = (VIEW_W - toastW) / 2;
      const fade =
        this.toastT > 2
          ? Math.min(1, (2.2 - this.toastT) / 0.2)
          : this.toastT < 0.35
            ? Math.max(0, this.toastT / 0.35)
            : 1;
      ctx.save();
      ctx.globalAlpha = 0.2 + 0.8 * fade;
      drawSpriteAt(ctx, uiBtnSprite(toastW, toastH, 'toast', { fill: '#FFF4E4' }), toastX, toastY);
      drawCrayonText(ctx, this.toast, VIEW_W / 2, toastY + toastH / 2, {
        size: 26,
        color: '#8B2E22',
      });
      ctx.restore();
    }
  }

  private triggerBtnPulse(id: string) {
    this.btnPulse.set(id, 0);
  }

  /** Draw a control with tap squash around its center. */
  private withBtnJuice(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    draw: () => void,
  ) {
    const s = btnPressScale(this.btnPulse.get(id));
    if (s === 1) {
      draw();
      return;
    }
    const ctx = this.ctx;
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.save();
    ctx.translate(cx, cy + (1 - s) * 5);
    ctx.scale(s, s * 0.94 + 0.06);
    ctx.translate(-cx, -cy);
    draw();
    ctx.restore();
  }

  /** Short drop from just above rest; bottom-right leads. */
  private withIntroFall(
    x: number,
    y: number,
    w: number,
    h: number,
    draw: () => void,
  ) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const pose = introPose(this.playIntroT, introDelayAt(cx, cy));
    if (!pose.started && this.playIntroT != null) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha *= pose.alpha;
    ctx.translate(cx, cy + pose.dy);
    ctx.scale(pose.sx, pose.sy);
    ctx.translate(-cx, -cy);
    draw();
    ctx.restore();
  }

  /** Top-left circular back (same chrome as pause). */
  private addCornerBackBtn(top: number, onClick: () => void, id = 'corner_back') {
    const d = LAYOUT.cornerBtnR * 2;
    const x = LAYOUT.sidePad;
    const y = top + LAYOUT.topRowPad;
    const cx = x + d / 2;
    const cy = y + d / 2;
    this.withBtnJuice(id, x, y, d, d, () => {
      drawSpriteAt(this.ctx, circleBtnSprite(d, id), x, y);
      drawBackIcon(this.ctx, cx, cy, 26);
    });
    this.buttons.push({
      id,
      x,
      y,
      w: d,
      h: d,
      label: '',
      onClick,
    });
  }

  addBtn(
    partial: Omit<Button, 'onClick'> & { onClick: () => void },
    opts?: { fill?: string; fontSize?: number },
  ) {
    this.buttons.push(partial);
    const ctx = this.ctx;
    this.withBtnJuice(partial.id, partial.x, partial.y, partial.w, partial.h, () => {
      drawSpriteAt(
        ctx,
        uiBtnSprite(partial.w, partial.h, partial.id, { fill: opts?.fill }),
        partial.x,
        partial.y,
      );
      drawCrayonText(ctx, partial.label, partial.x + partial.w / 2, partial.y + partial.h / 2, {
        size: opts?.fontSize ?? 28,
      });
    });
  }

  drawHome(top: number) {
    const ctx = this.ctx;
    const bottom = this.designSafeBottom();
    const titleSize = 54;
    const subSize = 26;
    const btnW = 280;
    const btnH = 76;
    const btnGap = 24;
    const titleToSub = 58;
    const subToBtn = 64;

    // Title → last button as one block; pin its midpoint to the screen midpoint.
    const titleHalf = titleSize * 0.5;
    const blockH = titleHalf + titleToSub + subSize * 0.5 + subToBtn + btnH * 4 + btnGap * 3;
    // Use full canvas center (not safe-only) so it doesn't sit optically high on tall phones.
    const midY = VIEW_H * 0.5;
    let titleY = midY - blockH / 2 + titleHalf;
    // Keep the block inside the safe area if the screen is very short.
    const minTitleY = top + titleHalf + 8;
    const maxTitleY =
      VIEW_H - bottom - (blockH - titleHalf) - 8;
    titleY = Math.max(minTitleY, Math.min(maxTitleY, titleY));
    const subY = titleY + titleToSub;
    const playY = subY + subSize * 0.5 + subToBtn;
    const btnX = VIEW_W / 2 - btnW / 2;

    drawCrayonText(ctx, '吃饭睡觉打螺丝', VIEW_W / 2, titleY, { size: titleSize });
    drawCrayonText(ctx, '测试版，一切免费', VIEW_W / 2, subY, {
      size: subSize,
      color: '#6B4E32',
    });

    if (this.sidebarSupported) {
      const d = LAYOUT.cornerBtnR * 2;
      const gx = LAYOUT.sidePad;
      const gy = top + LAYOUT.topRowPad;
      const claimed = hasClaimedSidebarToday();
      this.withBtnJuice('sidebar_gift', gx, gy, d, d, () => {
        ctx.save();
        if (claimed) ctx.globalAlpha *= 0.55;
        drawSpriteAt(ctx, circleBtnSprite(d, 'sidebar_gift'), gx, gy);
        drawGiftIcon(ctx, gx + d / 2, gy + d / 2 + 1, 28);
        ctx.restore();
      });
      this.buttons.push({
        id: 'sidebar_gift',
        x: gx,
        y: gy,
        w: d,
        h: d,
        label: '',
        onClick: () => {
          if (claimed) {
            this.showToast('今日礼包已领取');
            return;
          }
          this.openDialog('sidebar');
          track('sidebar_entry_tap', {
            fromSidebar: !!getPlatform().sidebar?.isFromSidebar(),
          });
        },
      });
    }

    this.addBtn({
      id: 'play',
      x: btnX,
      y: playY,
      w: btnW,
      h: btnH,
      label: '开始游戏',
      onClick: () => this.startTestLevel(),
    });
    this.addBtn({
      id: 'levels',
      x: btnX,
      y: playY + btnH + btnGap,
      w: btnW,
      h: btnH,
      label: '选择关卡',
      onClick: () => {
        this.clearDialog();
        this.screen = 'levels';
      },
    });
    this.addBtn({
      id: 'settings',
      x: btnX,
      y: playY + 2 * (btnH + btnGap),
      w: btnW,
      h: btnH,
      label: '设置',
      onClick: () => {
        this.openDialog('settings');
      },
    });
    this.addBtn({
      id: 'design',
      x: btnX,
      y: playY + 3 * (btnH + btnGap),
      w: btnW,
      h: btnH,
      label: '关卡设计',
      onClick: () => {
        this.clearDialog();
        this.resetDesignEditor();
        this.screen = 'design';
      },
    });
  }

  /** Fresh blank editor (also used when leaving the design screen). */
  private resetDesignEditor() {
    this.designDraft = emptyDesign();
    this.designTool = 'board';
    this.designStroke = null;
    this.designWorksDrag = null;
    this.designWorksScrollX = 0;
    this.clearDesignWorksLongPress();
    clearDraft();
  }

  /** Persist draft after edits. */
  private commitDesignDraft() {
    saveDraft(this.designDraft);
  }

  private designHitCell(x: number, y: number): { gx: number; gy: number } | null {
    const g = this.designGridRect;
    if (g.cell <= 0) return null;
    if (x < g.x || y < g.y || x >= g.x + g.w || y >= g.y + g.h) return null;
    const gx = Math.floor((x - g.x) / g.cell);
    const gy = Math.floor((y - g.y) / g.cell);
    const n = this.designDraft.gridSize;
    if (gx < 0 || gy < 0 || gx >= n || gy >= n) return null;
    return { gx, gy };
  }

  private applyDesignBoardCell(gx: number, gy: number, fill: boolean) {
    const key = cellKey(gx, gy);
    const cells = new Set(this.designDraft.cells);
    const nails = new Set(this.designDraft.nails);
    if (fill) cells.add(key);
    else {
      cells.delete(key);
      nails.delete(key);
    }
    this.designDraft.cells = [...cells];
    this.designDraft.nails = [...nails];
    this.commitDesignDraft();
  }

  /**
   * Stroke from last cell → current. When the pointer crosses a grid corner,
   * only the diagonal cells would otherwise light up — also paint the two
   * orthogonal bridges so wood stays 4-connected (no corner-only touch).
   */
  private applyDesignStrokeLine(
    gx0: number,
    gy0: number,
    gx1: number,
    gy1: number,
    fill: boolean,
  ) {
    let x = gx0;
    let y = gy0;
    const dx = Math.abs(gx1 - gx0);
    const dy = Math.abs(gy1 - gy0);
    const sx = gx0 < gx1 ? 1 : -1;
    const sy = gy0 < gy1 ? 1 : -1;
    let err = dx - dy;
    // Start already painted on pointer-down; walk until we reach the new cell.
    while (x !== gx1 || y !== gy1) {
      const e2 = 2 * err;
      const stepX = e2 > -dy;
      const stepY = e2 < dx;
      if (stepX && stepY) {
        // Corner cross: fill both side cells so we never leave a diagonal pinch.
        this.applyDesignBoardCell(x + sx, y, fill);
        this.applyDesignBoardCell(x, y + sy, fill);
      }
      if (stepX) {
        err -= dy;
        x += sx;
      }
      if (stepY) {
        err += dx;
        y += sy;
      }
      this.applyDesignBoardCell(x, y, fill);
    }
  }

  private toggleDesignNail(gx: number, gy: number) {
    const key = cellKey(gx, gy);
    if (!this.designDraft.cells.includes(key)) {
      this.showToast('请先画木板');
      return;
    }
    const nails = new Set(this.designDraft.nails);
    if (nails.has(key)) nails.delete(key);
    else nails.add(key);
    this.designDraft.nails = [...nails];
    this.commitDesignDraft();
  }

  /** Load a library / saved design into the editor (keeps same id for in-place save). */
  private selectDesignWork(id: string) {
    if (id === '__new__') {
      this.designDraft = emptyDesign();
      this.commitDesignDraft();
      this.designTool = 'board';
      this.showToast('新建木板');
      return;
    }
    const design = getDesign(id);
    if (!design) {
      this.showToast('无法载入该形状');
      return;
    }
    this.designDraft = {
      ...design,
      cells: [...design.cells],
      nails: [...design.nails],
    };
    this.commitDesignDraft();
    this.designTool = 'board';
    this.showToast(`编辑：${design.name}`);
  }

  /** Persist current grid design; updates the selected shape in place by id. */
  private saveDesign() {
    if (this.designDraft.cells.length === 0) {
      this.showToast('请先绘制木板');
      return;
    }
    if (this.designDraft.nails.length === 0) {
      this.showToast('请至少放一颗钉子');
      return;
    }
    const compiled = designToShapeDef(this.designDraft);
    if (!compiled) {
      this.showToast('图形无效（需连通木板）');
      return;
    }
    // Keep original id when editing an existing work; only mint id for brand-new drafts.
    let id = this.designDraft.id;
    const isNew = !id || id.startsWith('draft_');
    if (isNew) id = `shape_${Date.now()}`;
    const name =
      !this.designDraft.name || this.designDraft.name.startsWith('未命名')
        ? `作品·${this.designDraft.nails.length}钉`
        : this.designDraft.name;
    const design: ShapeDesign = {
      ...this.designDraft,
      id,
      name,
      updatedAt: Date.now(),
    };
    const dup = findDuplicateDesign(design, allDesigns());
    if (dup) {
      this.showToast(`已存在相同形状：${dup.name}`);
      return;
    }
    undeleteDesign(design.id);
    upsertCustomDesign(design);
    this.showToast(isNew ? `已保存：${design.name}` : `已更新：${design.name}`);
    // Jump to a blank canvas so the next shape can be drawn immediately.
    this.designDraft = emptyDesign();
    this.commitDesignDraft();
    this.designTool = 'board';
    this.designStroke = null;
  }

  private clearDesignWorksLongPress() {
    if (this.designWorksLongPress) {
      clearTimeout(this.designWorksLongPress.timer);
      this.designWorksLongPress = null;
    }
  }

  /** Manual export of merged shapes → library.json download. */
  private exportLibraryJson() {
    if (getPlatform().name !== 'browser') {
      this.showToast('请在网页端导出');
      return;
    }
    if (!downloadLibraryJson(allDesigns())) {
      this.showToast('导出失败');
      return;
    }
    this.showToast('已导出 library.json');
  }

  private openDesignDeleteConfirm(id: string) {
    const design = getDesign(id);
    if (!design) {
      this.showToast('图形不存在');
      return;
    }
    this.designDeleteTarget = { id: design.id, name: design.name };
    getPlatform().vibrate(25);
    sfxUi();
    this.openDialog('designDelete');
  }

  private confirmDeleteDesign() {
    const target = this.designDeleteTarget;
    this.designDeleteTarget = null;
    if (!target) {
      this.closeDialog();
      return;
    }
    deleteDesign(target.id);
    if (this.designDraft.id === target.id) {
      this.designDraft = emptyDesign();
      this.commitDesignDraft();
    }
    this.closeDialog();
    this.showToast(`已删除：${target.name}`);
  }

  private drawDesignDeleteOverlay() {
    const target = this.designDeleteTarget;
    this.dialogShell(
      {
        w: 520,
        h: 320,
        title: '删除图形',
        dismissible: true,
      },
      (panel) => {
        const cx = panel.x + panel.w / 2;
        drawCrayonText(
          this.ctx,
          target ? `确定删除「${target.name}」？` : '确定删除？',
          cx,
          panel.y + 140,
          { size: 26, color: '#6B4E32' },
        );
        drawCrayonText(this.ctx, '仅更新本地缓存，发版请点导出', cx, panel.y + 180, {
          size: 18,
          color: '#8B5A2B',
        });
        const btnW = 160;
        const btnH = 64;
        const gap = 24;
        const y = panel.y + panel.h - 100;
        this.addBtn({
          id: 'design_del_cancel',
          x: cx - btnW - gap / 2,
          y,
          w: btnW,
          h: btnH,
          label: '取消',
          onClick: () => {
            this.designDeleteTarget = null;
            this.closeDialog();
          },
        });
        this.addBtn(
          {
            id: 'design_del_ok',
            x: cx + gap / 2,
            y,
            w: btnW,
            h: btnH,
            label: '删除',
            onClick: () => this.confirmDeleteDesign(),
          },
          { fill: '#E8A090' },
        );
      },
    );
  }

  /** Grid editor: edit grid → works strip → board/nail → back/save/delete. */
  drawDesign(top: number) {
    const ctx = this.ctx;
    const bottom = this.designSafeBottom();
    this.addCornerBackBtn(top, () => {
      this.resetDesignEditor();
      this.screen = 'home';
    }, 'design_back');
    drawCrayonText(ctx, '关卡设计', VIEW_W / 2, top + 32, { size: 30 });
    drawCrayonText(
      ctx,
      `${this.designDraft.name || '未命名'} · 木板${this.designDraft.cells.length} · 钉${this.designDraft.nails.length}`,
      VIEW_W / 2,
      top + 54,
      { size: 14, color: '#6B4E32' },
    );

    const sidePad = 24;
    const pad = 20;
    const actionH = 56;
    const toolH = 44;
    const worksH = 118;
    const gap = 10;

    // Bottom-up: actions → works → tools(木板/钉子/清空) → grid
    const actionY = VIEW_H - bottom - actionH - 12;
    const worksY = actionY - worksH - gap;
    const toolY = worksY - toolH - gap;
    const gridTop = top + 68;
    const gridBottom = toolY - gap;

    const n = this.designDraft.gridSize;
    const maxW = VIEW_W - sidePad * 2;
    const maxH = Math.max(100, gridBottom - gridTop);
    const cell = Math.floor(Math.min(maxW / n, maxH / n));
    const gridW = cell * n;
    const gridH = cell * n;
    const gridX = (VIEW_W - gridW) / 2;
    const gridY = gridTop + Math.max(0, (maxH - gridH) / 2);
    this.designGridRect = { x: gridX, y: gridY, w: gridW, h: gridH, cell };

    // —— Editor grid: same hand-drawn play-field frame as in-game ——
    const framePad = 14;
    const frameX = gridX - framePad;
    const frameY = gridY - framePad;
    const frameW = gridW + framePad * 2;
    const frameH = gridH + framePad * 2;
    drawSpriteAt(ctx, playFieldFrameSprite(frameW, frameH), frameX, frameY);

    const previewShape = designToShapeDef(this.designDraft);
    if (previewShape) {
      ctx.save();
      roundRectPath(ctx, frameX + 4, frameY + 4, frameW - 8, frameH - 8, 16);
      ctx.clip();
      const fit = cell / SHAPE_UNIT;
      const liveKey = `design-live:${hashStr(
        `${this.designDraft.cells.join(';')}|${this.designDraft.nails.join(';')}`,
      )}`;
      paintShapePreview(
        ctx,
        previewShape,
        gridX + gridW / 2,
        gridY + gridH / 2,
        fit,
        { cacheKey: liveKey, layer: 0, centerOnBBox: false },
      );
      ctx.restore();
    }

    // Mark selected cells (on top of preview) so paint vs empty is obvious.
    ctx.save();
    ctx.fillStyle = 'rgba(60, 36, 16, 0.22)';
    for (const key of this.designDraft.cells) {
      const { gx, gy } = parseCellKey(key);
      ctx.fillRect(gridX + gx * cell, gridY + gy * cell, cell, cell);
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(107, 78, 50, 0.28)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= n; i++) {
      const x = gridX + i * cell;
      const y = gridY + i * cell;
      ctx.beginPath();
      ctx.moveTo(x, gridY);
      ctx.lineTo(x, gridY + gridH);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(gridX, y);
      ctx.lineTo(gridX + gridW, y);
      ctx.stroke();
    }
    ctx.restore();

    // —— Tools under editor, above works: 木板/钉子 靠左，清空靠右 ——
    const toolW = 110;
    const toolGap = 10;
    const clearW = 110;
    this.addBtn(
      {
        id: 'tool_board',
        x: pad,
        y: toolY,
        w: toolW,
        h: toolH,
        label: '木板',
        onClick: () => {
          this.designTool = 'board';
        },
      },
      {
        fill: this.designTool === 'board' ? '#E8C07A' : undefined,
        fontSize: 22,
      },
    );
    this.addBtn(
      {
        id: 'tool_nail',
        x: pad + toolW + toolGap,
        y: toolY,
        w: toolW,
        h: toolH,
        label: '钉子',
        onClick: () => {
          this.designTool = 'nail';
        },
      },
      {
        fill: this.designTool === 'nail' ? '#E8C07A' : undefined,
        fontSize: 22,
      },
    );
    this.addBtn(
      {
        id: 'design_clear',
        x: VIEW_W - pad - clearW,
        y: toolY,
        w: clearW,
        h: toolH,
        label: '清空',
        onClick: () => {
          this.designDraft = {
            ...this.designDraft,
            cells: [],
            nails: [],
          };
          this.commitDesignDraft();
          this.showToast('已清空画板');
        },
      },
      { fontSize: 22 },
    );

    // —— Works strip (below tools); tap=edit, long-press=delete ——
    const worksPad = 16;
    this.designWorksRect = { x: 0, y: worksY, w: VIEW_W, h: worksH };
    ctx.save();
    ctx.fillStyle = 'rgba(255, 248, 238, 0.55)';
    ctx.fillRect(0, worksY, VIEW_W, worksH);
    ctx.restore();
    drawCrayonText(ctx, '点选编辑 · 长按删除', VIEW_W / 2, worksY + worksH - 10, {
      size: 12,
      color: '#8B5A2B',
    });

    const shapes = allShapes();
    const thumbSize = 88;
    const thumbW = thumbSize;
    const thumbH = thumbSize;
    const thumbGap = 10;
    const newW = thumbSize;
    const contentW = worksPad + newW + thumbGap + shapes.length * (thumbW + thumbGap);
    this.designWorksScrollMax = Math.max(0, contentW - VIEW_W + worksPad);
    this.designWorksScrollX = Math.max(
      0,
      Math.min(this.designWorksScrollMax, this.designWorksScrollX),
    );
    const scrollX = this.designWorksScrollX;
    this.designWorksHits = [];

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, worksY, VIEW_W, worksH);
    ctx.clip();

    const thumbTop = worksY + 6;
    const previewInset = 10;
    const labelH = 16;
    {
      const x = worksPad - scrollX;
      const y = thumbTop;
      const selectedNew =
        !this.designDraft.id || this.designDraft.id.startsWith('draft_');
      ctx.save();
      roundRectPath(ctx, x, y, newW, thumbH, 12);
      ctx.fillStyle = selectedNew ? 'rgba(232, 192, 122, 0.9)' : 'rgba(255, 252, 246, 0.9)';
      ctx.fill();
      ctx.strokeStyle = selectedNew ? '#8B5A2B' : 'rgba(107, 78, 50, 0.25)';
      ctx.lineWidth = selectedNew ? 3 : 1;
      ctx.stroke();
      ctx.restore();
      drawCrayonText(ctx, '+', x + newW / 2, y + thumbH / 2 - 6, { size: 32 });
      drawCrayonText(ctx, '新建', x + newW / 2, y + thumbH - 14, {
        size: 13,
        color: '#6B4E32',
      });
      this.designWorksHits.push({ id: '__new__', x, y, w: newW, h: thumbH });
    }

    shapes.forEach((shape, i) => {
      const x = worksPad + newW + thumbGap + i * (thumbW + thumbGap) - scrollX;
      const y = thumbTop;
      const selected = this.designDraft.id === shape.id;
      ctx.save();
      roundRectPath(ctx, x, y, thumbW, thumbH, 12);
      ctx.fillStyle = selected ? 'rgba(232, 192, 122, 0.85)' : 'rgba(255, 252, 246, 0.9)';
      ctx.fill();
      ctx.strokeStyle = selected ? '#8B5A2B' : 'rgba(107, 78, 50, 0.22)';
      ctx.lineWidth = selected ? 3 : 1;
      ctx.stroke();
      ctx.restore();
      // Each preview scales to fit its own card (contain, keep aspect).
      const box = shapeLocalBBox(shape);
      const fit = Math.min(
        (thumbW - previewInset * 2) / Math.max(1, box.w),
        (thumbH - previewInset * 2 - labelH) / Math.max(1, box.h),
      );
      paintShapePreview(ctx, shape, x + thumbW / 2, y + (thumbH - labelH) / 2, fit);
      drawCrayonText(ctx, shape.name, x + thumbW / 2, y + thumbH - 11, {
        size: 11,
        color: '#6B4E32',
      });
      this.designWorksHits.push({ id: shape.id, x, y, w: thumbW, h: thumbH });
    });
    ctx.restore();

    // —— Bottom row: 导出 / 保存 ——
    const actionIds: Array<{ id: string; label: string; onClick: () => void }> = [
      {
        id: 'design_export',
        label: '导出',
        onClick: () => this.exportLibraryJson(),
      },
      {
        id: 'design_save',
        label: '保存',
        onClick: () => this.saveDesign(),
      },
    ];
    const actionGap = 10;
    const actionBtnW =
      (VIEW_W - pad * 2 - actionGap * (actionIds.length - 1)) / actionIds.length;
    actionIds.forEach((a, i) => {
      this.addBtn(
        {
          id: a.id,
          x: pad + i * (actionBtnW + actionGap),
          y: actionY,
          w: actionBtnW,
          h: actionH,
          label: a.label,
          onClick: a.onClick,
        },
        { fontSize: 22 },
      );
    });
  }

  /** Compact scrollable grid of board templates (in-game crayon look). */
  drawShapes(top: number) {
    const ctx = this.ctx;
    const bottom = this.designSafeBottom();
    drawCrayonText(ctx, '我的作品', VIEW_W / 2, top + 52, { size: 36 });
    drawCrayonText(ctx, '点选载入编辑 · 上下滑动', VIEW_W / 2, top + 82, {
      size: 18,
      color: '#6B4E32',
    });

    const shapes = allShapes();
    const cols = 3;
    const rows = Math.ceil(shapes.length / cols);
    const gridPadX = 28;
    const gridTop = top + 108;
    const backH = 64;
    const gridBottom = VIEW_H - bottom - backH - 36;
    const gap = 14;
    const cellW = (VIEW_W - gridPadX * 2 - gap * (cols - 1)) / cols;
    const cellH = 210;
    const contentH = rows * cellH + Math.max(0, rows - 1) * gap;
    const viewH = Math.max(1, gridBottom - gridTop);
    this.shapesScrollMax = Math.max(0, contentH - viewH);
    this.shapesScrollY = Math.max(0, Math.min(this.shapesScrollMax, this.shapesScrollY));
    const scroll = this.shapesScrollY;

    const inset = 10;
    const labelReserve = 18;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, gridTop, VIEW_W, viewH);
    ctx.clip();

    shapes.forEach((shape, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = gridPadX + col * (cellW + gap);
      const y = gridTop + row * (cellH + gap) - scroll;
      if (y + cellH < gridTop || y > gridBottom) return;

      ctx.save();
      roundRectPath(ctx, x, y, cellW, cellH, 14);
      ctx.fillStyle = 'rgba(255, 248, 238, 0.55)';
      ctx.fill();
      ctx.restore();

      const cx = x + cellW / 2;
      const cy = y + (cellH - labelReserve) / 2;
      const box = shapeLocalBBox(shape);
      const fit = Math.min(
        (cellW - inset * 2) / Math.max(1, box.w),
        (cellH - inset * 2 - labelReserve) / Math.max(1, box.h),
      );
      paintShapePreview(ctx, shape, cx, cy, fit);

      drawCrayonText(ctx, shape.name, x + cellW / 2, y + cellH - 12, {
        size: 16,
        color: '#6B4E32',
      });

      // Invisible hit target (scroll gallery fires buttons on tap-without-drag).
      this.buttons.push({
        id: `shape_open_${shape.id}`,
        x,
        y,
        w: cellW,
        h: cellH,
        label: '',
        onClick: () => {
          const design = getDesign(shape.id);
          if (!design) {
            this.showToast('无法载入该形状');
            return;
          }
          this.designDraft = {
            ...design,
            cells: [...design.cells],
            nails: [...design.nails],
          };
          this.commitDesignDraft();
          this.designTool = 'board';
          this.shapesDrag = null;
          this.screen = 'design';
          this.showToast(`已载入：${design.name}`);
        },
      });
    });
    ctx.restore();

    this.addBtn({
      id: 'shapes_back',
      x: VIEW_W / 2 - 120,
      y: VIEW_H - bottom - backH - 12,
      w: 240,
      h: backH,
      label: '返回',
      onClick: () => {
        this.shapesDrag = null;
        this.screen = 'design';
      },
    });
  }

  /** Douyin sidebar revisit gift: guide jump or claim. */
  drawSidebarOverlay() {
    const fromSidebar = !!getPlatform().sidebar?.isFromSidebar();
    const claimed = hasClaimedSidebarToday();
    const canClaim = fromSidebar && !claimed;
    const panelH = canClaim ? 420 : 460;

    this.dialogShell(
      {
        w: 540,
        h: panelH,
        title: '侧边栏礼包',
        dismissible: true,
      },
      (panel) => {
        const cx = panel.x + panel.w / 2;
        if (canClaim) {
          drawCrayonText(this.ctx, '欢迎从侧边栏回来！', cx, panel.y + 130, {
            size: 26,
            color: '#6B4E32',
          });
          drawCrayonText(this.ctx, '今日礼包：加孔 / 清空 / 打乱 各×1', cx, panel.y + 180, {
            size: 24,
            color: '#8B2E22',
          });
          this.addBtn(
            {
              id: 'sidebar_claim',
              x: cx - 130,
              y: panel.y + panel.h - 120,
              w: 260,
              h: 72,
              label: '领取奖励',
              onClick: () => {
                if (!getPlatform().sidebar?.isFromSidebar()) {
                  this.showToast('请从侧边栏进入后再领');
                  return;
                }
                if (!claimSidebarGift()) {
                  this.showToast('今日礼包已领取');
                  this.closeDialog();
                  return;
                }
                track('sidebar_claim', {});
                sfxClear();
                this.showToast('礼包已到账');
                this.closeDialog();
              },
            },
            { fill: '#F4C96A' },
          );
        } else {
          drawCrayonText(this.ctx, '① 点击下方按钮打开侧边栏', cx, panel.y + 128, {
            size: 24,
            color: '#6B4E32',
          });
          drawCrayonText(this.ctx, '② 在侧边栏点本游戏图标回来', cx, panel.y + 172, {
            size: 24,
            color: '#6B4E32',
          });
          drawCrayonText(this.ctx, '③ 回来后领取每日道具礼包', cx, panel.y + 216, {
            size: 24,
            color: '#6B4E32',
          });
          this.addBtn(
            {
              id: 'sidebar_go',
              x: cx - 140,
              y: panel.y + panel.h - 120,
              w: 280,
              h: 72,
              label: '去侧边栏',
              onClick: () => {
                track('sidebar_navigate', {});
                this.closeDialog(() => {
                  void getPlatform().sidebar?.navigateToSidebar().then((ok) => {
                    if (!ok) this.showToast('暂无法打开侧边栏');
                  });
                });
              },
            },
            { fill: '#F4C96A' },
          );
        }
      },
    );
  }

  /** Draw a crayon volume track; tap / drag sets 0..1 (0 = off). */
  private drawVolumeSlider(
    id: string,
    track: { x: number; y: number; w: number; h: number },
    volume: number,
    onChange: (v: number) => void,
  ) {
    const ctx = this.ctx;
    const pad = 4;
    const pct = Math.round(volume * 100);
    const fillW = Math.max(0, (track.w - pad * 2) * volume);
    const fillH = track.h - pad * 2;
    drawSpriteAt(ctx, progressTrackSprite(track.w, track.h), track.x, track.y);
    if (fillW > 2) {
      drawSpriteAt(
        ctx,
        progressFillSprite(Math.max(8, fillW), fillH),
        track.x + pad,
        track.y + pad,
      );
    }

    drawCrayonText(ctx, volume <= 0 ? '关' : `${pct}%`, track.x + track.w / 2, track.y + track.h / 2, {
      size: 22,
      color: '#5A4030',
    });
    this.buttons.push({
      id,
      x: track.x - 8,
      y: track.y - 12,
      w: track.w + 16,
      h: track.h + 24,
      label: '',
      onClick: () => {},
      onHitX: (localX) => {
        const t = Math.max(0, Math.min(1, (localX - track.x) / track.w));
        // Snap near ends so 0% / 100% are easy to hit; steps of 5%.
        const snapped = t < 0.04 ? 0 : t > 0.96 ? 1 : Math.round(t * 20) / 20;
        onChange(snapped);
      },
    });
  }

  /** Shared music/sfx settings dialog — volume sliders (default 50%). */
  drawSettingsOverlay() {
    const ctx = this.ctx;
    this.dialogShell(
      { w: 560, h: 420, title: '设置', dismissible: true },
      (panel) => {
        const labelX = panel.x + 40;
        const trackX = panel.x + 150;
        const trackW = panel.w - 190;
        const trackH = 36;

        const musicY = panel.y + 140;
        drawMusicNoteIcon(ctx, labelX + 14, musicY + trackH / 2, 28);
        drawCrayonText(ctx, '音乐', labelX + 40, musicY + trackH / 2, {
          size: 28,
          align: 'left',
        });
        this.drawVolumeSlider(
          'vol_music',
          { x: trackX, y: musicY, w: trackW, h: trackH },
          getMusicVolume(),
          (v) => {
            unlockAudio();
            setMusicVolume(v);
          },
        );

        const sfxY = panel.y + 230;
        drawSpeakerIcon(ctx, labelX + 14, sfxY + trackH / 2, 28);
        drawCrayonText(ctx, '音效', labelX + 40, sfxY + trackH / 2, {
          size: 28,
          align: 'left',
        });
        this.drawVolumeSlider(
          'vol_sfx',
          { x: trackX, y: sfxY, w: trackW, h: trackH },
          getSfxVolume(),
          (v) => setSfxVolume(v),
        );

        this.addBtn({
          id: 'settings_close',
          x: VIEW_W / 2 - 100,
          y: panel.y + 320,
          w: 200,
          h: 64,
          label: '关闭',
          onClick: () => this.closeDialog(),
        });
      },
    );
  }

  drawPauseOverlay() {
    this.dialogShell(
      { w: 520, h: 420, title: '暂停', dismissible: true },
      (panel) => {
        this.addBtn({
          id: 'pause_home',
          x: VIEW_W / 2 - 150,
          y: panel.y + 130,
          w: 300,
          h: 70,
          label: '返回主页',
          onClick: () => {
            this.closeDialog(() => {
              this.session?.destroy();
              this.session = null;
              this.screen = 'home';
            });
          },
        });
        this.addBtn({
          id: 'pause_restart',
          x: VIEW_W / 2 - 150,
          y: panel.y + 220,
          w: 300,
          h: 70,
          label: '重新开始',
          onClick: () => this.startLevel(this.levelIndex),
        });
        this.addBtn({
          id: 'pause_resume',
          x: VIEW_W / 2 - 150,
          y: panel.y + 310,
          w: 300,
          h: 70,
          label: '继续游戏',
          onClick: () => this.closeDialog(),
        });
      },
    );
  }

  drawLevels(top: number) {
    this.addCornerBackBtn(top, () => {
      this.screen = 'home';
    }, 'levels_back');
    drawCrayonText(this.ctx, '选择关卡', VIEW_W / 2, 100 + top * 0.15, { size: 40 });
    const save = loadSave();
    const per = 20;
    const start = this.levelsPage * per;
    const total = levelCount();
    for (let i = 0; i < per; i++) {
      const idx = start + i + 1;
      if (idx > total) break;
      const col = i % 5;
      const row = Math.floor(i / 5);
      const x = 70 + col * 130;
      const y = 180 + row * 130;
      const locked = idx > save.unlocked;
      this.addBtn({
        id: `lv${idx}`,
        x,
        y,
        w: 100,
        h: 100,
        label: locked ? '🔒' : String(idx),
        onClick: () => {
          if (locked) {
            this.showToast('关卡未解锁');
            return;
          }
          this.startLevel(idx);
        },
      });
    }
    this.addBtn({
      id: 'prev',
      x: 80,
      y: VIEW_H - 160,
      w: 160,
      h: 64,
      label: '上一页',
      onClick: () => {
        this.levelsPage = Math.max(0, this.levelsPage - 1);
      },
    });
    this.addBtn({
      id: 'next',
      x: VIEW_W - 240,
      y: VIEW_H - 160,
      w: 160,
      h: 64,
      label: '下一页',
      onClick: () => {
        this.levelsPage = Math.min(Math.floor((total - 1) / per), this.levelsPage + 1);
      },
    });
  }

  drawPlay(_safeTop: number) {
    const s = this.session;
    if (!s) return;
    const ctx = this.ctx;
    // No camera shake under fail overlay (update is paused; residual shake would loop forever).
    const shakeAmt = this.dialog?.id === 'fail' ? 0 : s.shake;
    const shakeX = (Math.random() - 0.5) * shakeAmt;
    const shakeY = (Math.random() - 0.5) * shakeAmt;
    ctx.save();
    ctx.translate(shakeX, shakeY);

    const hud = topHudRow(s.safeTop);
    const binCount = s.totalBinSlots();
    const introBusy = this.playIntroT != null;

    // Row 1 — pause | level tag (highest → latest)
    {
      const d = hud.pause.r * 2;
      const px = hud.pause.x - hud.pause.r;
      const py = hud.pause.y - hud.pause.r;
      this.withIntroFall(px, py, d, d, () => {
        this.withBtnJuice('pause', px, py, d, d, () => {
          drawSpriteAt(ctx, circleBtnSprite(d, 'pause'), px, py);
          drawPauseIcon(ctx, hud.pause.x, hud.pause.y, 26);
        });
      });
      if (!introBusy) {
        this.buttons.push({
          id: 'pause',
          x: px,
          y: py,
          w: d,
          h: d,
          label: '',
          onClick: () => {
            if (s.status !== 'playing') return;
            this.openDialog('pause');
          },
        });
      }

      this.withIntroFall(hud.tag.x, hud.tag.y, hud.tag.w, hud.tag.h, () => {
        drawSpriteAt(ctx, levelTagSprite(hud.tag.w, hud.tag.h), hud.tag.x, hud.tag.y);
        drawCrayonText(ctx, `第${this.levelIndex}关`, VIEW_W / 2, hud.tag.cy, {
          size: 24,
          color: INK,
        });
      });
    }

    // Row 2 — screw bins (unlocked + locked)
    s.bins.forEach((bin, i) => {
      const r = binRect(i, binCount, s.safeTop);
      const drop = r.h + 40;
      let dy = 0;
      let sx = 1;
      let sy = 1;
      let alphaBox = 1;

      if (introBusy) {
        const pose = introPose(
          this.playIntroT,
          introDelayAt(r.x + r.w / 2, r.y + r.h / 2),
        );
        if (!pose.started) return;
        dy = pose.dy;
        sx = pose.sx;
        sy = pose.sy;
        alphaBox = pose.alpha;
      } else if (bin.anim === 'leave') {
        const t = Math.min(1, bin.animT);
        const e = t * t * t;
        dy = e * drop;
        alphaBox = 1 - t;
      } else if (bin.anim === 'enter') {
        const pose = fallBouncePose(Math.min(1, bin.animT), drop);
        dy = pose.dy;
        sx = pose.sx;
        sy = pose.sy;
        alphaBox = pose.alpha;
      }

      ctx.save();
      ctx.translate(r.x + r.w / 2, r.y + r.h / 2 + dy);
      ctx.scale(sx, sy);
      ctx.translate(-(r.x + r.w / 2), -(r.y + r.h / 2));

      if (bin.locked) {
        drawSpriteAt(ctx, lockedBinSprite(i, r.w, r.h), r.x, r.y, { alpha: alphaBox });
        drawLockIcon(ctx, r.x + r.w / 2, r.y + r.h / 2 - 8, 26, '#6B4E32');
        drawCrayonText(ctx, '看视频解锁', r.x + r.w / 2, r.y + r.h / 2 + 22, {
          size: 15,
          color: '#6B4E32',
        });
        ctx.restore();
        return;
      }

      const showColor =
        bin.anim === 'leave' ? bin.leaveColor ?? bin.color : bin.color;

      drawSpriteAt(ctx, binPanelSprite(i, r.w, r.h, showColor), r.x, r.y, {
        alpha: alphaBox,
      });

      if (showColor) {
        const filled =
          bin.anim === 'leave' ? s.bucketSize : Math.min(bin.count, s.bucketSize);
        const stroke = COLOR_HEX[showColor]?.fill ?? INK;
        for (let k = 0; k < s.bucketSize; k++) {
          const p = s.binSlotPos(i, k);
          if (k < filled) {
            drawSprite(
              ctx,
              screwSprite(showColor, SCREW_RADIUS, {
                seed: hashStr(`${showColor}-${k}-${i}`),
              }),
              p.x,
              p.y,
              { alpha: alphaBox },
            );
          } else {
            drawSprite(
              ctx,
              holeSprite(SCREW_HOLE_RADIUS, {
                seed: hashStr(`empty-${i}-${k}`),
                stroke,
              }),
              p.x,
              p.y,
              { alpha: alphaBox },
            );
          }
        }
      }
      ctx.restore();
    });

    // Row 3 — buffer tray + progress
    const traySlots = s.bufferTraySlotCount();
    const row = bufferProgressRow(traySlots, s.safeTop);
    const tray = row.tray;
    this.withIntroFall(tray.x, tray.y, tray.w, tray.h, () => {
      drawSpriteAt(ctx, bufferTraySprite(tray.w, tray.h), tray.x, tray.y);
      const addBuf = s.lockedBufferIndex();
      for (let i = 0; i < traySlots; i++) {
        const p = s.bufferSlotPos(i);
        if (i === addBuf) {
          drawSprite(ctx, holeSprite(SCREW_HOLE_RADIUS, { seed: 9 + i }), p.x, p.y);
          drawLockIcon(ctx, p.x, p.y, SCREW_HOLE_RADIUS * 1.15, INK);
          continue;
        }
        drawSprite(ctx, holeSprite(SCREW_HOLE_RADIUS, { seed: 9 + i }), p.x, p.y);
        if (s.buffer[i]) {
          const draw = s.getBufferDrawPos(i);
          drawSprite(
            ctx,
            screwSprite(s.buffer[i], SCREW_RADIUS, {
              seed: hashStr('buf' + i + s.buffer[i]),
            }),
            draw.x,
            draw.y,
          );
        }
      }
    });

    {
      const pr = row.progress;
      const pctW = 72;
      const wrapX = pr.x;
      const wrapY = Math.min(pr.y, row.pct.y - 14);
      const wrapW = Math.max(pr.w, row.pct.x - pr.x + pctW / 2);
      const wrapH = Math.max(pr.h, row.pct.y + 14 - wrapY);
      this.withIntroFall(wrapX, wrapY, wrapW, wrapH, () => {
        const p = Math.max(0, Math.min(1, s.displayProgress));
        const pctLabel = `${Math.round(p * 100)}%`;
        const pad = 4;
        const innerW = Math.max(1, pr.w - pad * 2);
        const innerH = Math.max(1, pr.h - pad * 2);
        drawSpriteAt(ctx, progressTrackSprite(pr.w, pr.h), pr.x, pr.y);
        if (p > 0.01 && innerW > 2) {
          const fw = Math.min(innerW, Math.max(Math.min(innerH, innerW), innerW * p));
          ctx.save();
          roundRectPath(ctx, pr.x + pad, pr.y + pad, fw, innerH, innerH / 2);
          ctx.clip();
          drawSpriteAt(
            ctx,
            progressFillSprite(innerW, innerH),
            pr.x + pad,
            pr.y + pad,
          );
          ctx.restore();
        }
        drawCrayonText(ctx, pctLabel, row.pct.x, row.pct.y, {
          size: 20,
          color: INK,
        });
      });
    }

    // Play field + boards fall in together
    const field = playRect(s.safeTop);
    this.withIntroFall(field.x, field.y, field.w, field.h, () => {
      drawSpriteAt(ctx, playFieldSprite(field.w, field.h), field.x, field.y);

    // Boards / holes / seated screws stay inside the play box (including clear fall).
    ctx.save();
    roundRectPath(ctx, field.x, field.y, field.w, field.h, 18);
    ctx.clip();

    // Layer display relative to frontmost alive:
    //   depth 0–2 → normal wood + screws (playable window)
    //   depth 3   → gray silhouette, no nails (optional ghost)
    //   depth 4+  → hidden
    const stackFront = s.world.minAliveLayer();
    const playMax = stackFront + s.visibleLayerWindow - 1;
    const showGhost = remote.ghostLayerEnabled !== false;
    const drawMax = showGhost ? playMax + 1 : playMax;

    const boards = [...s.world.boards.values()]
      .filter((b) => b.alive && b.layer <= drawMax)
      .sort((a, b) => b.layer - a.layer); // far → near

    const screwsByBoard = new Map<string, RuntimeScrew[]>();
    for (const sc of s.world.screws.values()) {
      if (sc.removed) continue;
      const board = s.world.boards.get(sc.def.boardId);
      // Screws only on the front 3 playable layers
      if (!board?.alive || board.layer > playMax) continue;
      const list = screwsByBoard.get(board.id) ?? [];
      list.push(sc);
      screwsByBoard.set(board.id, list);
    }

    // Draw layer-by-layer so deeper screws never paint over falling front boards.
    let i = 0;
    while (i < boards.length) {
      const layer = boards[i].layer;
      const layerBoards = [];
      while (i < boards.length && boards[i].layer === layer) {
        layerBoards.push(boards[i]);
        i++;
      }

      const isGhost = layer > playMax;
      const depth = layer - stackFront; // 0 = frontmost
      const reveal = this.layerRevealPose(layer);
      const awaken = isGhost ? 0 : this.layerAwakenEase(layer);

      for (const b of layerBoards) {
        // Sticker stack: shadow → white torn rim → board (rim sits above shadow)
        const poly = s.world.boardWorldPolygon(b.id);
        const lift = isGhost ? 0.55 : Math.max(0.75, 3.1 - depth * 0.85);
        const boardAlpha =
          (isGhost ? (remote.ghostLayerOpacity ?? 0.85) : (remote.topOpacity ?? 1)) *
          reveal.alpha;
        if (boardAlpha < 0.02) continue;
        const boardScale = Math.max(0.35, b.pose.scale);
        const holeR = SCREW_HOLE_RADIUS * boardScale;
        const screwR = SCREW_RADIUS * boardScale;
        const graySpr = boardSprite(
          b.id,
          b.outlineBodyLocal,
          'gray',
          b.seed,
          [],
          0,
          b.layer,
          b.voidsBodyLocal,
        );
        const woodSpr = boardSprite(
          b.id,
          b.outlineBodyLocal,
          'top',
          b.seed,
          b.holesBodyLocal,
          holeR,
          b.layer,
          b.voidsBodyLocal,
        );
        const bx = b.body.position.x;
        const by = b.body.position.y + reveal.dy;
        const bang = b.body.angle;

        const rimPoly =
          reveal.dy === 0
            ? poly
            : poly.map((p) => ({ x: p.x, y: p.y + reveal.dy }));
        const rimVoids = s.world.boardWorldVoids(b.id).map((vp) =>
          reveal.dy === 0 ? vp : vp.map((p) => ({ x: p.x, y: p.y + reveal.dy })),
        );
        const shadowSpr = awaken >= 0.5 ? woodSpr : graySpr;
        // 1) Soft drop shadow (once)
        ctx.save();
        ctx.shadowColor = `rgba(18, 10, 6, ${isGhost ? 0.48 : 0.58 + lift * 0.06})`;
        ctx.shadowBlur = 11 + lift * 4.5;
        ctx.shadowOffsetX = 3 + lift * 1.8;
        ctx.shadowOffsetY = 4 + lift * 2.4;
        drawSprite(ctx, shadowSpr, bx, by, { angle: bang, alpha: boardAlpha });
        ctx.restore();

        // 2) White torn lip
        if (poly.length >= 3) {
          drawTornPaperRim(ctx, rimPoly, {
            seed: b.seed * 13 + 5,
            width: 7 + lift * 0.6,
            color: '#FFFCF6',
            alpha: (isGhost ? 0.85 : 1) * boardAlpha,
            voids: rimVoids,
          });
        }

        // 3) Board body — ghost stays gray; playable morphs gray → wood.
        if (isGhost || awaken < 0.001) {
          drawSprite(ctx, graySpr, bx, by, { angle: bang, alpha: boardAlpha });
          continue;
        }
        if (awaken < 0.999) {
          drawSprite(ctx, graySpr, bx, by, {
            angle: bang,
            alpha: boardAlpha * (1 - awaken),
          });
          drawSprite(ctx, woodSpr, bx, by, {
            angle: bang,
            alpha: boardAlpha * awaken,
          });
        } else {
          drawSprite(ctx, woodSpr, bx, by, { angle: bang, alpha: boardAlpha });
        }

        const nailAlpha = boardAlpha * awaken;
        if (nailAlpha < 0.02) continue;

        for (const sc of screwsByBoard.get(b.id) ?? []) {
          const pos = s.world.screwWorldPos(sc.def.id);
          if (!pos) continue;
          const juice = s.rejectDraw(sc.def.id);
          const px = pos.x + juice.ox;
          const py = pos.y + juice.oy + reveal.dy;
          const seed = hashStr(sc.def.id);
          const fade = s.shuffleFadeFor(sc.def.id);
          if (fade) {
            const ease = fade.t * fade.t * (3 - 2 * fade.t);
            drawSprite(
              ctx,
              screwSprite(fade.from, screwR, { seed }),
              px,
              py,
              { alpha: nailAlpha * (1 - ease), scale: juice.scale },
            );
            drawSprite(
              ctx,
              screwSprite(fade.to, screwR, { seed }),
              px,
              py,
              { alpha: nailAlpha * ease, scale: juice.scale },
            );
          } else {
            drawSprite(
              ctx,
              screwSprite(sc.def.color, screwR, { seed }),
              px,
              py,
              { alpha: nailAlpha, scale: juice.scale },
            );
          }
        }
      }
    }

    if (GameApp.DEBUG_BOARD_COLLISION) {
      const front = s.world.minAliveLayer();
      this.drawBoardCollisionDebug(
        ctx,
        [...s.world.boards.values()].filter((b) => b.alive && b.layer === front),
      );
    }

    ctx.restore();

    for (const f of s.flying) {
      drawSprite(
        ctx,
        screwSprite(f.color, SCREW_RADIUS, { seed: hashStr(f.id) }),
        f.x,
        f.y,
        { angle: f.angle, scale: f.scale },
      );
    }
    }); // end play-field intro fall

    ctx.restore();

    // Bottom prop bar
    const props: {
      kind: PropKind;
      id: string;
      label: string;
      drawIcon: (x: number, y: number) => void;
      use: () => boolean;
    }[] = [
      {
        kind: 'hole',
        id: 'prop_hole',
        label: '加孔',
        drawIcon: (x, y) => drawPlusIcon(ctx, x, y, 44),
        use: () => {
          if (!s.canAddBufferSlot()) {
            this.showToast('备选已满');
            return false;
          }
          if (!s.addBufferSlot()) return false;
          sfxClear();
          this.warmBufferTraySprites();
          this.showToast('备选空位 +1');
          return true;
        },
      },
      {
        kind: 'clear',
        id: 'prop_clear',
        label: '清空',
        drawIcon: (x, y) => drawBroomIcon(ctx, x, y, 44),
        use: () => {
          if (!s.clearBufferSlots()) {
            this.showToast('备选是空的');
            return false;
          }
          sfxClear();
          this.showToast('备选已清空');
          return true;
        },
      },
      {
        kind: 'shuffle',
        id: 'prop_shuffle',
        label: '打乱',
        drawIcon: (x, y) => drawRefreshIcon(ctx, x, y, 44),
        use: () => {
          if (s.isShuffling()) {
            this.showToast('打乱中…');
            return false;
          }
          if (!s.shuffleBoardScrews()) {
            this.showToast('暂时无法打乱');
            return false;
          }
          this.showToast('螺丝已打乱');
          return true;
        },
      },
    ];

    props.forEach((item, i) => {
      const r = propBtnRect(i);
      const count = getPropCount(item.kind);
      const badgeD = 34;
      const bx = r.x + r.w - badgeD * 0.55;
      const by = r.y - badgeD * 0.2;
      this.withIntroFall(r.x, r.y, r.w, r.h, () => {
        this.withBtnJuice(item.id, r.x, r.y, r.w, r.h, () => {
          drawSpriteAt(ctx, propBtnSprite(r.w, r.h, item.id), r.x, r.y);
          item.drawIcon(r.x + r.w / 2, r.y + r.h * 0.36);
          drawCrayonText(ctx, item.label, r.x + r.w / 2, r.y + r.h * 0.8, { size: 24 });
          drawSpriteAt(ctx, propBadgeSprite(badgeD, count <= 0), bx, by);
          drawCrayonText(ctx, String(count), bx + badgeD / 2, by + badgeD / 2, {
            size: 18,
            color: count <= 0 ? '#6B4E32' : '#FFF8F0',
          });
        });
      });
      if (!introBusy) {
        this.buttons.push({
          id: item.id,
          x: r.x,
          y: r.y,
          w: r.w,
          h: r.h,
          label: item.label,
          onClick: () => {
            if (getPropCount(item.kind) <= 0) {
              this.openDialog('propOffer', item.kind);
              return;
            }
            this.openDialog('propConfirm', item.kind);
          },
        });
      }
    });
  }

  private propMeta(kind: PropKind): {
    label: string;
    placement: AdPlacement;
    tip: string;
  } {
    if (kind === 'hole') {
      return {
        label: '加孔',
        placement: 'prop_hole',
        tip: '增加一个临时孔位（仅在本关生效）',
      };
    }
    if (kind === 'clear') {
      return {
        label: '清空',
        placement: 'prop_clear',
        tip: '清空临时孔位上的所有螺丝',
      };
    }
    return {
      label: '打乱',
      placement: 'prop_shuffle',
      tip: '随机打乱木板上的螺丝位置',
    };
  }

  /** Run a prop effect; returns false if it could not apply. */
  private applyProp(kind: PropKind): boolean {
    const s = this.session;
    if (!s || s.status !== 'playing') return false;
    if (kind === 'hole') {
      if (!s.canAddBufferSlot()) {
        this.showToast('备选已满');
        return false;
      }
      if (!s.addBufferSlot()) return false;
      sfxClear();
      this.warmBufferTraySprites();
      this.showToast('备选空位 +1');
      return true;
    }
    if (kind === 'clear') {
      if (!s.clearBufferSlots()) {
        this.showToast('备选是空的');
        return false;
      }
      sfxClear();
      this.showToast('备选已清空');
      return true;
    }
    if (s.isShuffling()) {
      this.showToast('打乱中…');
      return false;
    }
    if (!s.shuffleBoardScrews()) {
      this.showToast('暂时无法打乱');
      return false;
    }
    this.showToast('螺丝已打乱');
    return true;
  }

  drawPropConfirmOverlay(kind: PropKind) {
    const ctx = this.ctx;
    const meta = this.propMeta(kind);
    const left = getPropCount(kind);
    this.dialogShell(
      {
        w: 560,
        h: 300,
        title: '确认使用',
        titleSize: 36,
        titleY: 56,
        dismissible: true,
      },
      (panel) => {
        drawCrayonText(ctx, meta.tip, VIEW_W / 2, panel.y + 108, {
          size: 20,
          color: '#6B4E32',
        });
        drawCrayonText(ctx, `当前剩余 ${left}`, VIEW_W / 2, panel.y + 148, {
          size: 20,
          color: '#6B4E32',
        });

        const btnY = panel.y + panel.h - 86;
        this.addBtn({
          id: 'prop_confirm_ok',
          x: VIEW_W / 2 - 150,
          y: btnY,
          w: 140,
          h: 58,
          label: '确认',
          onClick: () => {
            if (!tryConsumeProp(kind)) {
              this.openDialog('propOffer', kind);
              return;
            }
            this.closeDialog();
            if (!this.applyProp(kind)) {
              grantProp(kind, 1);
            }
          },
        });
        this.addBtn({
          id: 'prop_confirm_cancel',
          x: VIEW_W / 2 + 10,
          y: btnY,
          w: 140,
          h: 58,
          label: '取消',
          onClick: () => this.closeDialog(),
        });
      },
    );
  }

  drawPropOfferOverlay(kind: PropKind) {
    const ctx = this.ctx;
    const meta = this.propMeta(kind);
    this.dialogShell(
      {
        w: 520,
        h: 280,
        title: '道具不足',
        titleSize: 36,
        titleY: 56,
        dismissible: true,
      },
      (panel) => {
        drawCrayonText(ctx, `看完视频可获得 1 个「${meta.label}」`, VIEW_W / 2, panel.y + 118, {
          size: 20,
          color: '#6B4E32',
        });

        const btnY = panel.y + panel.h - 86;
        this.addBtn({
          id: 'prop_watch',
          x: VIEW_W / 2 - 170,
          y: btnY,
          w: 170,
          h: 58,
          label: '看视频获取',
          onClick: async () => {
            const ok = await showRewarded(meta.placement);
            if (ok) {
              const n = grantProp(kind, 1);
              this.closeDialog();
              this.showToast(`${meta.label} +1（剩余 ${n}）`);
              sfxClear();
            } else {
              this.showToast('广告未完成');
            }
          },
        });
        this.addBtn({
          id: 'prop_cancel',
          x: VIEW_W / 2 + 10,
          y: btnY,
          w: 140,
          h: 58,
          label: '取消',
          onClick: () => this.closeDialog(),
        });
      },
    );
  }

  drawResult() {
    const btnX = VIEW_W / 2 - 140;
    const btnW = 280;
    const btnH = 76;
    const gap = 20;
    let y = 460;

    drawCrayonText(this.ctx, '过关！', VIEW_W / 2, 340, { size: 64 });
    drawCrayonText(this.ctx, `第 ${this.levelIndex} 关`, VIEW_W / 2, 400, {
      size: 26,
      color: '#6B4E32',
    });

    this.addBtn({
      id: 'next',
      x: btnX,
      y,
      w: btnW,
      h: btnH,
      label: '下一关',
      onClick: () => this.startLevel(Math.min(levelCount(), this.levelIndex + 1)),
    });
    y += btnH + gap;

    this.addBtn({
      id: 'share',
      x: btnX,
      y,
      w: btnW,
      h: btnH,
      label: '炫耀一下',
      onClick: async () => {
        const payload = this.buildSharePayload();
        track('share_tap', { placement: 'result', level: this.levelIndex });
        const ok = await getPlatform().share.share(payload);
        track(ok ? 'share_ok' : 'share_fail', {
          placement: 'result',
          level: this.levelIndex,
        });
        if (ok) this.showToast('感谢分享！');
        else this.showToast('暂无法分享');
      },
    });
    y += btnH + gap;

    this.addBtn({
      id: 'double',
      x: btnX,
      y,
      w: btnW,
      h: btnH,
      label: '双倍奖励',
      onClick: async () => {
        if (!this.doubleRewardAvailable) {
          this.showToast('已领取');
          return;
        }
        const ok = await showRewarded('double_reward');
        if (ok) {
          this.doubleRewardAvailable = false;
          this.showToast('奖励翻倍！');
          sfxClear();
        }
      },
    });
    y += btnH + gap;

    this.addBtn({
      id: 'home',
      x: btnX,
      y,
      w: btnW,
      h: btnH,
      label: '回首页',
      onClick: () => {
        this.screen = 'home';
      },
    });
  }

  /** Fail revive dialog layered over the live play field. */
  drawFailOverlay() {
    const ctx = this.ctx;
    this.dialogShell(
      {
        w: 560,
        h: 440,
        title: '游戏结束',
        titleSize: 48,
        titleY: 72,
        panel: 'fail',
      },
      (panel) => {
        drawCrayonText(ctx, '备选空位已满', VIEW_W / 2, panel.y + 130, {
          size: 26,
          color: '#6B4E32',
        });
        drawCrayonText(ctx, '看完视频可清空备选，继续本关', VIEW_W / 2, panel.y + 172, {
          size: 22,
          color: '#6B4E32',
        });

        this.addBtn({
          id: 'clear_buffer',
          x: VIEW_W / 2 - 160,
          y: panel.y + 220,
          w: 320,
          h: 76,
          label: '看视频复活',
          onClick: async () => {
            const ok = await showRewarded('clear_buffer');
            if (ok && this.session?.clearBufferContinue()) {
              this.failAnnounced = false;
              this.closeDialog();
              this.warmBufferTraySprites();
              this.showToast('备选已清空，继续！');
              sfxClear();
            } else {
              this.showToast('广告未完成，可重开');
            }
          },
        });
        this.addBtn({
          id: 'retry',
          x: VIEW_W / 2 - 160,
          y: panel.y + 312,
          w: 150,
          h: 64,
          label: '重开本关',
          onClick: () => this.startLevel(this.levelIndex),
        });
        this.addBtn({
          id: 'home',
          x: VIEW_W / 2 + 10,
          y: panel.y + 312,
          w: 150,
          h: 64,
          label: '回首页',
          onClick: () => {
            this.closeDialog(() => {
              this.session?.destroy();
              this.session = null;
              this.screen = 'home';
            });
          },
        });
      },
    );
  }

  drawTextPage(title: string, body: () => void) {
    drawCrayonText(this.ctx, title, VIEW_W / 2, 120, { size: 40 });
    body();
    this.addBtn({
      id: 'back',
      x: VIEW_W / 2 - 100,
      y: VIEW_H - 140,
      w: 200,
      h: 64,
      label: '返回',
      onClick: () => {
        this.screen = 'settings';
      },
    });
  }

  drawSettingsBody = () => {
    this.addBtn({
      id: 'privacy',
      x: VIEW_W / 2 - 160,
      y: 240,
      w: 320,
      h: 70,
      label: '隐私政策',
      onClick: () => {
        this.screen = 'privacy';
      },
    });
    this.addBtn({
      id: 'agreement',
      x: VIEW_W / 2 - 160,
      y: 340,
      w: 320,
      h: 70,
      label: '用户协议',
      onClick: () => {
        this.screen = 'agreement';
      },
    });
    this.addBtn({
      id: 'age',
      x: VIEW_W / 2 - 160,
      y: 440,
      w: 320,
      h: 70,
      label: '适龄提示',
      onClick: () => {
        this.screen = 'age';
      },
    });
    this.addBtn({
      id: 'accept',
      x: VIEW_W / 2 - 160,
      y: 540,
      w: 320,
      h: 70,
      label: '同意隐私政策',
      onClick: () => {
        const s = loadSave();
        s.privacyAccepted = true;
        writeSave(s);
        this.showToast('已记录同意');
      },
    });
    this.addBtn({
      id: 'home',
      x: VIEW_W / 2 - 160,
      y: 640,
      w: 320,
      h: 70,
      label: '回首页',
      onClick: () => {
        this.screen = 'home';
      },
    });
  };

  drawLegal(kind: 'privacy' | 'agreement' | 'age') {
    const lines =
      kind === 'privacy'
        ? [
            '我们仅在本地保存关卡进度与静音设置。',
            '激励视频由微信/抖音平台提供。',
            '上架前请替换为贵司正式隐私政策 URL。',
            '不会上传个人身份信息到自建服务器。',
          ]
        : kind === 'agreement'
          ? [
              '本游戏为休闲益智玩法，仅供娱乐。',
              '禁止利用本游戏从事违法违规活动。',
              '广告与第三方 SDK 适用其各自条款。',
              '上架前请替换为正式用户协议文本。',
            ]
          : [
              '适龄提示：8+',
              '本游戏无血腥暴力与不良价值导向。',
              '含广告内容，请在家长指导下使用。',
              '单局时间短，注意休息护眼。',
            ];
    lines.forEach((line, i) => {
      drawCrayonText(this.ctx, line, VIEW_W / 2, 220 + i * 48, { size: 22, color: '#5A4030' });
    });
  }
}
