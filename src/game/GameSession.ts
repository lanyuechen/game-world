import remoteDefaults from '../../configs/remote.defaults.json';
import { sfxBinLand, sfxBinLeave, sfxBufferIn, sfxScrewIn, sfxShuffle } from '../audio/Audio';
import { ScrewWorld } from '../physics/ScrewWorld';
import { LAYOUT, playRect, binSlotCenter, bufferSlotCenter, binRect } from '../ui/layout';
import type { LevelDef, ScrewColor } from '../types';
import { normalizeLevel } from './normalizeLevel';
import { resetLevelCatalog } from './LevelCatalog';

resetLevelCatalog();

export type SessionStatus = 'playing' | 'won' | 'lost';

export interface BinState {
  color: ScrewColor | null;
  count: number;
  locked: boolean;
  /** leave = full box drops away; enter = new box falls in with bounce */
  anim: 'idle' | 'leave' | 'enter';
  animT: number;
  /** Color shown while leaving (before swap). */
  leaveColor: ScrewColor | null;
}

export interface FlyingScrew {
  id: string;
  color: ScrewColor;
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** 0..1 fly progress after extract */
  t: number;
  kind: 'bin' | 'buffer';
  binIndex?: number;
  bufferIndex?: number;
  phase: 'extract' | 'fly';
  extractT: number;
  angle: number;
  scale: number;
  startX: number;
  startY: number;
  /** Started from buffer tray (skip extract, direct arc to bin). */
  fromBuffer?: boolean;
}

/** In-place color crossfade while the shuffle prop runs. */
export interface ShuffleFade {
  screwId: string;
  from: ScrewColor;
  to: ScrewColor;
  /** 0..1 */
  t: number;
}

/** Per-seat draw pose while buffer items slide left after a removal. */
export type BufferDrawPos = { x: number; y: number; wait: number };

interface UndoFrame {
  screwId: string;
  color: ScrewColor;
  to: 'bin' | 'buffer';
  binIndex?: number;
  bufferSnapshot: ScrewColor[];
  binsSnapshot: BinState[];
}

const TOTAL_BIN_SLOTS = 4;
const DEFAULT_UNLOCKED = 2;
/** Hit radius for the locked buffer seat. */
const BUFFER_LOCK_HIT_R = 28;

/** Derangement so every screw leaves its hole (n ≥ 2). */
function derangeIndices(n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  for (let i = 0; i < n; i++) {
    if (a[i] === i) {
      const j = (i + 1) % n;
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
  }
  return a;
}

export class GameSession {
  level: LevelDef;
  world: ScrewWorld;
  status: SessionStatus = 'playing';
  buffer: ScrewColor[] = [];
  bufferSlots: number;
  bins: BinState[] = [];
  bucketSize: number;
  flying: FlyingScrew[] = [];
  /** Shuffle-prop in-place color fades (visible nails only). */
  shuffleFades: ShuffleFade[] = [];
  private shuffleFadeById = new Map<string, ShuffleFade>();
  /** Visual positions for buffer screws (lerps toward slot centers). */
  bufferDrawPos: BufferDrawPos[] = [];
  undoStack: UndoFrame[] = [];
  hintScrewId: string | null = null;
  private bufferFlySeq = 0;
  /** Occluded screw pulse (scale + wobble) after a blocked tap. */
  rejectScrewId: string | null = null;
  rejectT = 0;
  /** Smoothed 0..1 board-clear progress for the HUD bar. */
  displayProgress = 0;
  shake = 0;
  message: string | null = null;
  visibleLayerWindow = remoteDefaults.visibleLayerWindow;
  underOpacity = remoteDefaults.underOpacity;
  safeTop = 0;
  playArea = playRect();
  unlockedBins = DEFAULT_UNLOCKED;

  constructor(level: LevelDef, viewW: number, viewH: number, safeTop = 0) {
    this.safeTop = safeTop;
    const area = playRect(safeTop);
    this.playArea = area;
    this.level = normalizeLevel(level, area.w, area.h);
    // Usable buffer seats default to 5; a locked +1 seat is drawn after them.
    this.bufferSlots = Math.max(
      remoteDefaults.defaultBufferSlots,
      this.level.bufferSlots,
    );
    this.bucketSize = this.level.bucketSize;
    // Honor level.binSlots (tutorial L1 uses 1); default still 2 open boxes.
    this.unlockedBins = Math.min(
      TOTAL_BIN_SLOTS,
      Math.max(1, this.level.binSlots || DEFAULT_UNLOCKED),
    );
    this.bins = Array.from({ length: TOTAL_BIN_SLOTS }, (_, i) => ({
      color: null,
      count: 0,
      locked: i >= this.unlockedBins,
      anim: 'idle',
      animT: 0,
      leaveColor: null,
    }));
    this.world = new ScrewWorld(viewW, viewH);
    this.world.loadLevel(this.level, this.playArea);
    // Intro fall on the play page owns the first entrance; skip per-bin enter here.
    this.refreshBinColors({ enterAnim: false });
  }

  destroy() {
    this.world.destroy();
  }

  totalBinSlots() {
    return TOTAL_BIN_SLOTS;
  }

  private remainingColors(): Map<ScrewColor, number> {
    const m = new Map<ScrewColor, number>();
    for (const s of this.world.screws.values()) {
      if (s.removed) continue;
      m.set(s.def.color, (m.get(s.def.color) ?? 0) + 1);
    }
    for (const c of this.buffer) m.set(c, (m.get(c) ?? 0) + 1);
    for (const b of this.bins) {
      if (b.locked) continue;
      const c = b.anim === 'leave' ? b.leaveColor : b.color;
      if (c) m.set(c, (m.get(c) ?? 0) + (b.anim === 'leave' ? this.bucketSize : b.count));
    }
    return m;
  }

  /** Assign colors only to unlocked idle/enter bins that need a color. */
  refreshBinColors(opts?: { enterAnim?: boolean }) {
    const enterAnim = opts?.enterAnim !== false;
    const remaining = this.remainingColors();
    const ordered = [...remaining.entries()]
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([c]) => c);

    const used = new Set(
      this.bins
        .filter((b) => !b.locked && b.anim !== 'leave' && b.color)
        .map((b) => b.color as ScrewColor),
    );

    for (const bin of this.bins) {
      if (bin.locked || bin.anim === 'leave') continue;
      if (bin.color && (remaining.get(bin.color) ?? 0) > 0) continue;
      bin.color = null;
      bin.count = 0;
      const next = ordered.find((c) => !used.has(c));
      if (next) {
        bin.color = next;
        used.add(next);
        if (enterAnim && bin.anim === 'idle') {
          bin.anim = 'enter';
          bin.animT = 0;
        }
      }
    }

    for (const bin of this.bins) {
      if (bin.locked || bin.anim === 'leave' || bin.color) continue;
      const next = ordered.find((c) => !used.has(c));
      if (next) {
        bin.color = next;
        used.add(next);
        if (enterAnim) {
          bin.anim = 'enter';
          bin.animT = 0;
        }
      }
    }
  }

  private flyingToBin(binIndex: number): number {
    return this.flying.filter((f) => f.kind === 'bin' && f.binIndex === binIndex).length;
  }

  private flyingToBuffer(): number {
    return this.flying.filter((f) => f.kind === 'buffer').length;
  }

  /** Occupied + in-flight seats in a bin (prevents double-booking while several fly). */
  private binReservedCount(binIndex: number): number {
    return this.bins[binIndex].count + this.flyingToBin(binIndex);
  }

  private bufferReservedCount(): number {
    return this.buffer.length + this.flyingToBuffer();
  }

  private binIndexFor(color: ScrewColor): number {
    return this.bins.findIndex(
      (b, i) =>
        !b.locked &&
        b.anim === 'idle' &&
        b.color === color &&
        this.binReservedCount(i) < this.bucketSize,
    );
  }

  /** True while shuffle color fades are running. */
  isShuffling(): boolean {
    return this.shuffleFades.length > 0;
  }

  shuffleFadeFor(screwId: string): ShuffleFade | null {
    return this.shuffleFadeById.get(screwId) ?? null;
  }

  /** `true` unscrewed; `'blocked'` occluded; `false` miss. */
  tap(x: number, y: number): boolean | 'blocked' {
    if (this.status !== 'playing' || this.isShuffling()) return false;
    const id = this.world.hitTestScrew(x, y, this.visibleLayerWindow);
    if (!id) return false;
    return this.unscrew(id);
  }

  /** Tray seats still sliding left, or a buffer→bin flight is mid-air. */
  isBufferBusy(): boolean {
    if (this.flying.some((f) => f.fromBuffer)) return true;
    return this.bufferSeatsShifting();
  }

  /** True while buffer screws are waiting/sliding toward packed seats. */
  private bufferSeatsShifting(): boolean {
    for (let i = 0; i < this.buffer.length; i++) {
      const vis = this.bufferDrawPos[i];
      if (!vis) continue;
      if (vis.wait > 0) return true;
      const target = this.bufferSlotPos(i);
      if (Math.hypot(vis.x - target.x, vis.y - target.y) > 2) return true;
    }
    return false;
  }

  /**
   * Landing pose for a new buffer arrival. Fly straight to the reserved seat
   * unless the tray is mid left-shift — then queue behind the movers.
   */
  private bufferArrivalTarget(): { x: number; y: number; bufferIndex: number } {
    const bufferIndex = this.bufferReservedCount();
    const home = this.bufferSlotPos(bufferIndex);
    if (!this.bufferSeatsShifting()) {
      return { x: home.x, y: home.y, bufferIndex };
    }

    let tailX = home.x;
    for (let i = 0; i < this.buffer.length; i++) {
      tailX = Math.max(tailX, this.getBufferDrawPos(i).x);
    }
    // Use landing targets only — mid-flight board X would falsely push arrivals right.
    for (const f of this.flying) {
      if (f.kind === 'buffer') tailX = Math.max(tailX, f.tx);
    }
    const x = Math.max(home.x, tailX + LAYOUT.bufferSlotGap * 0.95);
    return { x, y: home.y, bufferIndex };
  }

  /** Punch scale + shake for a screw that cannot be removed. */
  pulseBlockedScrew(screwId: string) {
    this.rejectScrewId = screwId;
    this.rejectT = 0;
  }

  /** Draw-time scale/offset for the blocked-tap juice (identity when idle). */
  rejectDraw(screwId: string): { scale: number; ox: number; oy: number } {
    if (this.rejectScrewId !== screwId) return { scale: 1, ox: 0, oy: 0 };
    const u = Math.min(1, this.rejectT / 0.28);
    const fall = 1 - u;
    const scale = 1 + 0.24 * Math.sin(u * Math.PI);
    const ox = Math.sin(this.rejectT * 58) * 4.2 * fall;
    const oy = Math.cos(this.rejectT * 51) * 3.2 * fall;
    return { scale, ox, oy };
  }

  /** Fraction of nails removed from boards (flying/buffer count as cleared). */
  clearProgress(): number {
    const total = this.level.screws.length;
    if (total <= 0) return 1;
    const left = [...this.world.screws.values()].filter((s) => !s.removed).length;
    return Math.max(0, Math.min(1, (total - left) / total));
  }

  /** Hit-test a locked bin for ad unlock. */
  lockedBinAt(x: number, y: number): number | null {
    for (let i = 0; i < this.bins.length; i++) {
      if (!this.bins[i].locked) continue;
      const r = binRect(i, TOTAL_BIN_SLOTS, this.safeTop);
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i;
    }
    return null;
  }

  unlockBinSlot(): boolean {
    const idx = this.bins.findIndex((b) => b.locked);
    if (idx < 0) return false;
    this.bins[idx].locked = false;
    this.unlockedBins = this.bins.filter((b) => !b.locked).length;
    this.bins[idx].anim = 'enter';
    this.bins[idx].animT = 0;
    this.refreshBinColors();
    if (this.status === 'lost') this.status = 'playing';
    this.message = '螺丝盒 +1';
    return true;
  }

  /** Usable seats + optional trailing locked seat for rewarded unlock. */
  bufferTraySlotCount() {
    return this.canAddBufferSlot() ? this.bufferSlots + 1 : this.bufferSlots;
  }

  canAddBufferSlot() {
    return this.bufferSlots < remoteDefaults.extraBufferCap;
  }

  /** Index of the locked trailing buffer seat, or null if at cap. */
  lockedBufferIndex(): number | null {
    return this.canAddBufferSlot() ? this.bufferSlots : null;
  }

  lockedBufferAt(x: number, y: number): boolean {
    const idx = this.lockedBufferIndex();
    if (idx == null) return false;
    const p = this.bufferSlotPos(idx);
    return Math.hypot(x - p.x, y - p.y) <= BUFFER_LOCK_HIT_R;
  }

  unscrew(screwId: string): boolean | 'blocked' {
    const rs = this.world.screws.get(screwId);
    if (!rs || rs.removed) return false;
    if (this.world.isScrewOccluded(screwId, this.world.minAliveLayer() + this.visibleLayerWindow - 1)) {
      this.pulseBlockedScrew(screwId);
      return 'blocked';
    }

    const color = rs.def.color;
    const pos = this.world.screwWorldPos(screwId)!;
    const binIndex = this.binIndexFor(color);

    const bufferSnapshot = [...this.buffer];
    const binsSnapshot = this.bins.map((b) => ({ ...b }));

    const pushFlight = (kind: 'bin' | 'buffer', tx: number, ty: number, extra: Partial<FlyingScrew>) => {
      this.world.removeScrew(screwId);
      this.flying.push({
        id: screwId,
        color,
        x: pos.x,
        y: pos.y,
        startX: pos.x,
        startY: pos.y,
        tx,
        ty,
        t: 0,
        kind,
        phase: 'extract',
        extractT: 0,
        angle: 0,
        scale: 1,
        ...extra,
      });
      this.hintScrewId = null;
    };

    if (binIndex >= 0) {
      const slot = this.binReservedCount(binIndex);
      const target = this.binSlotPos(binIndex, slot);
      pushFlight('bin', target.x, target.y, { binIndex });
      this.undoStack.push({
        screwId,
        color,
        to: 'bin',
        binIndex,
        bufferSnapshot,
        binsSnapshot,
      });
      return true;
    }

    if (this.bufferReservedCount() >= this.bufferSlots) {
      this.status = 'lost';
      this.shake = 10;
      this.message = '暂存满了！';
      return false;
    }

    // Queue behind any left-shifting seats, then settle into the packed slot.
    const arrival = this.bufferArrivalTarget();
    pushFlight('buffer', arrival.x, arrival.y, { bufferIndex: arrival.bufferIndex });
    this.undoStack.push({
      screwId,
      color,
      to: 'buffer',
      bufferSnapshot,
      binsSnapshot,
    });
    return true;
  }

  private startBinLeave(binIndex: number) {
    const bin = this.bins[binIndex];
    if (!bin || bin.locked) return;
    bin.leaveColor = bin.color;
    bin.anim = 'leave';
    bin.animT = 0;
    // Keep count at full during leave so the packed screws stay visible.
    bin.count = this.bucketSize;
    sfxBinLeave();
  }

  private finishBinLeave(binIndex: number) {
    const bin = this.bins[binIndex];
    bin.count = 0;
    bin.color = null;
    bin.leaveColor = null;
    bin.anim = 'enter';
    bin.animT = 0;
    // Buffer→bin flush waits until the new box finishes falling in.
    this.refreshBinColors();
    // Last bucket leave used to skip win forever: checkEnd during `leave` bails,
    // and nothing re-checked after the anim. Tutorial L1 is all-in-one-bin.
    this.checkEnd();
  }

  private commitFlight(f: FlyingScrew) {
    if (f.kind === 'bin' && f.binIndex != null) {
      const bin = this.bins[f.binIndex];
      if (bin && !bin.locked && bin.anim !== 'leave') {
        bin.count += 1;
        if (bin.count >= this.bucketSize) {
          this.startBinLeave(f.binIndex);
        } else {
          sfxScrewIn();
        }
      }
      // Chain: next matching buffer screw can fly after this one lands.
      this.flushBufferToBins();
    } else {
      sfxBufferIn();
      this.buffer.push(f.color);
      const dest = this.bufferSlotPos(this.buffer.length - 1);
      // If we flew straight to the seat, snap; otherwise keep offset and lerp in.
      const direct = Math.hypot(f.x - dest.x, f.y - dest.y) < 4;
      this.bufferDrawPos.push({
        x: direct ? dest.x : f.x,
        y: direct ? dest.y : f.y,
        wait: 0,
      });
      this.flushBufferToBins();
    }
    this.checkEnd();
  }

  /** Current draw position for a buffer seat (may be mid-slide). */
  getBufferDrawPos(i: number): { x: number; y: number } {
    const vis = this.bufferDrawPos[i];
    if (vis) return { x: vis.x, y: vis.y };
    return this.bufferSlotPos(i);
  }

  /**
   * Auto-move matching buffer screws into open bins — one at a time with fly
   * juice; remaining tray screws then slide left in sequence.
   */
  flushBufferToBins() {
    // Wait until tray seats finish sliding and any buffer→bin flight lands.
    if (this.isBufferBusy()) return;

    for (let i = 0; i < this.buffer.length; i++) {
      const c = this.buffer[i];
      const idx = this.binIndexFor(c);
      if (idx < 0) continue;

      const start = this.getBufferDrawPos(i);
      const slot = this.binReservedCount(idx);
      if (slot >= this.bucketSize) continue;
      const target = this.binSlotPos(idx, slot);

      // Snapshot seat positions before removal (for left-shift).
      const oldPos = this.buffer.map((_, j) => this.getBufferDrawPos(j));
      this.buffer.splice(i, 1);

      // Items that were to the right of `i` start at their old seats and slide left.
      this.bufferDrawPos = this.buffer.map((_, k) => {
        const src = k < i ? oldPos[k] : oldPos[k + 1];
        return {
          x: src.x,
          y: src.y,
          wait: k < i ? 0 : (k - i) * 0.05,
        };
      });

      this.bufferFlySeq += 1;
      this.flying.push({
        id: `buf2bin-${this.bufferFlySeq}`,
        color: c,
        x: start.x,
        y: start.y,
        startX: start.x,
        startY: start.y,
        tx: target.x,
        ty: target.y,
        t: 0,
        kind: 'bin',
        binIndex: idx,
        phase: 'fly',
        extractT: 1,
        angle: 0,
        scale: 1,
        fromBuffer: true,
      });
      return;
    }
  }

  checkEnd() {
    const left = [...this.world.screws.values()].filter((s) => !s.removed).length;
    if (left === 0 && this.buffer.length === 0 && this.flying.length === 0) {
      const leaving = this.bins.some((b) => b.anim === 'leave');
      if (!leaving) {
        this.status = 'won';
        this.message = '过关！';
      }
      return;
    }
    // Buffer seats full (flights settled) → fail dialog / clear-buffer revive.
    if (this.flying.length === 0 && this.buffer.length >= this.bufferSlots) {
      this.status = 'lost';
      this.message = '暂存满了！';
    }
  }

  update(dt: number) {
    this.world.step(dt * 1000);
    this.tickShuffleFades(dt);
    if (this.shake > 0) this.shake *= 0.85;
    if (this.rejectScrewId) {
      this.rejectT += dt;
      if (this.rejectT >= 0.32) {
        this.rejectScrewId = null;
        this.rejectT = 0;
      }
    }
    {
      const target = this.clearProgress();
      const k = 1 - Math.exp(-dt * 9);
      this.displayProgress += (target - this.displayProgress) * k;
      if (Math.abs(target - this.displayProgress) < 0.001) this.displayProgress = target;
    }

    for (let bi = 0; bi < this.bins.length; bi++) {
      const bin = this.bins[bi];
      if (bin.anim === 'leave') {
        bin.animT += dt * 2.4;
        if (bin.animT >= 1) this.finishBinLeave(bi);
      } else if (bin.anim === 'enter') {
        bin.animT += dt * 2.8;
        if (bin.animT >= 1) {
          bin.anim = 'idle';
          bin.animT = 0;
          sfxBinLand();
          // Only after the box lands may buffer screws fly up into it.
          this.flushBufferToBins();
          this.checkEnd();
        }
      }
    }

    // Buffer tray left-shift after a screw flies out.
    for (let i = 0; i < this.buffer.length; i++) {
      const target = this.bufferSlotPos(i);
      let vis = this.bufferDrawPos[i];
      if (!vis) {
        this.bufferDrawPos[i] = { x: target.x, y: target.y, wait: 0 };
        continue;
      }
      if (vis.wait > 0) {
        vis.wait -= dt;
        if (vis.wait > 0) continue;
        vis.wait = 0;
      }
      const k = 1 - Math.exp(-dt * 16);
      vis.x += (target.x - vis.x) * k;
      vis.y += (target.y - vis.y) * k;
      if (Math.hypot(target.x - vis.x, target.y - vis.y) < 0.4) {
        vis.x = target.x;
        vis.y = target.y;
      }
    }
    this.bufferDrawPos.length = this.buffer.length;
    // After seats settle, continue flushing any remaining matches.
    if (!this.isBufferBusy()) this.flushBufferToBins();

    for (const f of this.flying) {
      if (f.phase === 'extract' && !f.fromBuffer) {
        f.extractT = Math.min(1, f.extractT + dt * 3.2);
        const e = f.extractT;
        f.angle = e * Math.PI * 3.2;
        f.scale = 1;
        f.x = f.startX;
        f.y = f.startY - e * 28;
        if (f.extractT >= 1) {
          f.phase = 'fly';
          f.t = 0;
          f.startX = f.x;
          f.startY = f.y;
        }
        continue;
      }
      if (f.phase === 'extract') {
        f.phase = 'fly';
        f.t = 0;
      }
      f.t = Math.min(1, f.t + dt * (f.fromBuffer ? 3.2 : 2.6));
      const ease = 1 - Math.pow(1 - f.t, 3);
      f.x = f.startX + (f.tx - f.startX) * ease;
      f.y = f.startY + (f.ty - f.startY) * ease;
      // Slight hop on buffer→bin flights.
      const hop = f.fromBuffer ? Math.sin(ease * Math.PI) * 18 : 0;
      f.y -= hop;
      f.angle = f.fromBuffer ? ease * Math.PI * 1.2 : Math.PI * 3.2 + ease * Math.PI * 0.6;
      f.scale = f.fromBuffer ? 1 + Math.sin(ease * Math.PI) * 0.08 : 1;
    }

    const done = this.flying.filter((f) => f.phase === 'fly' && f.t >= 1);
    if (done.length) {
      // Remove first so flushBufferToBins can chain the next buffer→bin flight.
      this.flying = this.flying.filter((f) => !(f.phase === 'fly' && f.t >= 1));
      for (const f of done) this.commitFlight(f);
      this.checkEnd();
    }
  }

  addBufferSlot(): boolean {
    if (!this.canAddBufferSlot()) return false;
    this.bufferSlots += 1;
    if (this.status === 'lost') this.status = 'playing';
    this.message = '暂存 +1';
    return true;
  }

  /** Rewarded revive: dump buffer seats and resume the level. */
  clearBufferContinue(): boolean {
    this.clearBufferSlots();
    this.status = 'playing';
    this.message = '备选已清空';
    this.checkEnd();
    return true;
  }

  /** Prop: clear screws sitting in buffer seats (and pending buffer flights). */
  clearBufferSlots(): boolean {
    const had =
      this.buffer.length > 0 ||
      this.flying.some((f) => f.kind === 'buffer' || f.fromBuffer);
    this.buffer = [];
    this.bufferDrawPos = [];
    this.flying = this.flying.filter((f) => f.kind !== 'buffer' && !f.fromBuffer);
    this.undoStack = [];
    this.hintScrewId = null;
    this.refreshBinColors();
    this.message = had ? '备选已清空' : '备选是空的';
    return had;
  }

  /** True if this nail is on the playable visible layers (same window as draw/tap). */
  private screwOnPlayLayers(screwId: string): boolean {
    const sc = this.world.screws.get(screwId);
    if (!sc || sc.removed) return false;
    const board = this.world.boards.get(sc.def.boardId);
    if (!board?.alive) return false;
    const playMax = this.world.minAliveLayer() + this.visibleLayerWindow - 1;
    return board.layer <= playMax;
  }

  /**
   * Prop: randomly reassign colors among remaining board screws.
   * Visible nails crossfade in place; deep-layer nails swap instantly.
   */
  shuffleBoardScrews(): boolean {
    if (this.status !== 'playing' || this.flying.length > 0 || this.isShuffling()) {
      return false;
    }
    const active = [...this.world.screws.values()].filter((s) => !s.removed);
    if (active.length < 2) return false;

    const n = active.length;
    const perm = derangeIndices(n);
    const nextColors: ScrewColor[] = active.map((_, i) => active[perm[i]].def.color);

    this.shuffleFades = [];
    this.shuffleFadeById.clear();

    for (let i = 0; i < n; i++) {
      const screw = active[i];
      const from = screw.def.color;
      const to = nextColors[i];
      if (from === to) continue;

      if (this.screwOnPlayLayers(screw.def.id)) {
        const fade: ShuffleFade = { screwId: screw.def.id, from, to, t: 0 };
        this.shuffleFades.push(fade);
        this.shuffleFadeById.set(screw.def.id, fade);
      } else {
        screw.def.color = to;
      }
    }

    this.hintScrewId = null;
    this.undoStack = [];
    this.message = '螺丝已打乱';
    sfxShuffle();
    this.shake = 3;
    return true;
  }

  private tickShuffleFades(dt: number) {
    if (this.shuffleFades.length === 0) return;

    const speed = 2.4; // ~0.4s
    let done = true;
    for (const f of this.shuffleFades) {
      f.t = Math.min(1, f.t + dt * speed);
      if (f.t < 1) done = false;
    }

    if (!done) return;

    for (const f of this.shuffleFades) {
      const screw = this.world.screws.get(f.screwId);
      if (screw && !screw.removed) screw.def.color = f.to;
    }
    this.shuffleFades = [];
    this.shuffleFadeById.clear();
  }

  canUndo() {
    return this.undoStack.length > 0 && this.status !== 'won' && this.flying.length === 0;
  }

  undo(): boolean {
    return false;
  }

  binSlotPos(binIndex: number, slot: number) {
    return binSlotCenter(binIndex, TOTAL_BIN_SLOTS, slot, this.bucketSize, this.safeTop);
  }

  bufferSlotPos(i: number) {
    return bufferSlotCenter(this.bufferTraySlotCount(), i, this.safeTop);
  }
}
