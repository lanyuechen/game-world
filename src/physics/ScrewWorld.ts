/**
 * Board/nail physics — mode switch mirrored from paulrobello/par-shape-2d
 * (ScrewPhysicsService + PhysicsBodyFactory):
 *
 *   ≥2 nails → body isStatic (locked)
 *    1 nail  → dynamic + single soft hinge constraint
 *    0 nails → free fall; velocity from ω×r around last nail
 *
 * Screw anchors never collide (mask:0). Separate blocker circles handle
 * “上层钉子挡下层板”; blockers turn off while embedded in a dynamic board
 * so Matter depenetration cannot yeet the plank.
 */
import Matter from 'matter-js';
import {
  circleOverlapsSolid,
  getShape,
  pointInSolid,
  transformVertex,
} from '../shapes/library';
import type { LevelBoard, LevelDef, LevelScrew, Vec2 } from '../types';
import {
  BOARD_COLLISION_PAD,
  createBoardPhysicsBody,
  createBoardPhysicsBodyFromParts,
  holeRadiusForPolygon,
} from './boardGeometry';

const { Engine, World, Bodies, Body, Constraint, Sleeping, Vector } = Matter;

export const SCREW_RADIUS = 14;
/** Empty socket — slightly smaller than the screw head. */
export const SCREW_HOLE_RADIUS = SCREW_RADIUS * 0.82;
const ANCHOR_RADIUS = 1;
/** Nail blocker radius — contacts ignored when center is inside a board hole. */
const BLOCKER_RADIUS = 5.5;

const CAT_SOLID = 0x0001;
const CAT_WALL = 0x0002;
const CAT_PIN0 = 0x0004;

function pinCategory(layer: number): number {
  const L = Math.max(0, Math.min(12, layer | 0));
  return CAT_PIN0 << L;
}

function upperPinMask(layer: number): number {
  let mask = 0;
  const L = Math.max(0, Math.min(13, layer | 0));
  for (let i = 0; i < L; i++) mask |= pinCategory(i);
  return mask;
}

function boardFilter(layer: number, collidePins: boolean) {
  return {
    // Positive equal group → same-layer boards always collide (Matter rule).
    // Different layers keep distinct groups and fall back to category/mask
    // (mask has no CAT_SOLID) so cross-layer boards pass through each other.
    group: (layer | 0) + 1,
    category: CAT_SOLID,
    mask: collidePins ? CAT_WALL | upperPinMask(layer) : CAT_WALL,
  };
}

function applyFilter(
  body: Matter.Body,
  filter: { group: number; category: number; mask: number },
) {
  body.collisionFilter.group = filter.group;
  body.collisionFilter.category = filter.category;
  body.collisionFilter.mask = filter.mask;
  for (const part of body.parts) {
    part.collisionFilter.group = filter.group;
    part.collisionFilter.category = filter.category;
    part.collisionFilter.mask = filter.mask;
  }
}

function worldToBodyLocal(body: Matter.Body, world: Vec2): Vec2 {
  return Vector.rotate(Vector.sub(world, body.position), -body.angle);
}

function bodyLocalToWorld(body: Matter.Body, local: Vec2): Vec2 {
  return Vector.add(body.position, Vector.rotate(local, body.angle));
}

export interface RuntimeScrew {
  def: LevelScrew;
  worldPos: Vec2;
  /** Non-colliding hinge anchor (par-shape-2d style). */
  body: Matter.Body;
  /** Colliding blocker for deeper boards; mask toggled when embedded. */
  blocker: Matter.Body;
  constraint: Matter.Constraint | null;
  removed: boolean;
  holeIndex: number;
}

export interface RuntimeBoard {
  id: string;
  layer: number;
  shapeId: string;
  body: Matter.Body;
  seed: number;
  alive: boolean;
  pose: LevelBoard;
  playOrigin: Vec2;
  holesLocal: Vec2[];
  holesBodyLocal: Vec2[];
  outlineBodyLocal: Vec2[];
  /** Interior wood cutouts in body-local space (multiple voids). */
  voidsBodyLocal: Vec2[][];
  /** Physics hole radius used for pin pass-through. */
  holeRadius: number;
  /** One-nail mode: screw id for hard pin (no Matter Constraint). */
  hingeScrewId: string | null;
}

export class ScrewWorld {
  engine: Matter.Engine;
  boards = new Map<string, RuntimeBoard>();
  screws = new Map<string, RuntimeScrew>();
  width: number;
  height: number;
  /** Play-field box — boards outside this are culled / visually clipped. */
  playArea = { x: 0, y: 0, w: 0, h: 0 };
  /** FTUE: keep boards static even with 1 nail (no gravity swing). */
  noHinge = false;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.engine = Engine.create({
      // Match par-shape-2d gravity scale
      gravity: { x: 0, y: 1, scale: 0.001 },
      enableSleeping: true,
    });
    // Compound (triangulated) boards need more constraint passes to keep hinges glued.
    this.engine.constraintIterations = 6;
    this.engine.positionIterations = 10;

    // No walls / floor — boards fall or swing out of the play box and are pruned.
  }

  clearLevel() {
    this.noHinge = false;
    for (const s of this.screws.values()) {
      if (s.constraint) World.remove(this.engine.world, s.constraint);
      World.remove(this.engine.world, s.body);
      World.remove(this.engine.world, s.blocker);
    }
    for (const b of this.boards.values()) {
      World.remove(this.engine.world, b.body);
    }
    this.screws.clear();
    this.boards.clear();
  }

  private authoredWorld(bd: LevelBoard, origin: Vec2, local: Vec2): Vec2 {
    const p = transformVertex(local, bd.x, bd.y, bd.angle, bd.scale);
    return { x: origin.x + p.x, y: origin.y + p.y };
  }

  private makeBoardBody(
    bd: LevelBoard,
    origin: Vec2,
    holesLocal: Vec2[],
  ): { body: Matter.Body; holeRadius: number } {
    const shape = getShape(bd.shapeId);
    const worldVerts = shape.vertices.map((v) => this.authoredWorld(bd, origin, v));
    const holeWorlds = holesLocal.map((h) => this.authoredWorld(bd, origin, h));
    const holeR = holeRadiusForPolygon(worldVerts, bd.scale);
    const filter = boardFilter(bd.layer, false);
    const opts = {
      friction: 0.1,
      frictionAir: 0.001,
      restitution: 0.05,
      density: 0.006,
      label: `board:${bd.id}`,
      collisionFilter: filter,
    };
    // Prefer grid cell compound (stable, matches art). Fallback: outline poly.
    let body: Matter.Body | null = null;
    if (shape.solidParts?.length) {
      const parts = shape.solidParts.map((p) => {
        const c = this.authoredWorld(bd, origin, { x: p.x, y: p.y });
        return {
          x: c.x,
          y: c.y,
          w: p.w * bd.scale,
          h: p.h * bd.scale,
        };
      });
      // Centers already world-posed; angle orients each cell AABB with the board.
      body = createBoardPhysicsBodyFromParts(parts, opts, bd.angle);
    } else {
      body = createBoardPhysicsBody(worldVerts, holeWorlds, holeR, opts);
    }
    if (!body) {
      const c = this.authoredWorld(bd, origin, shape.com);
      const pad = BOARD_COLLISION_PAD;
      body = Bodies.rectangle(
        c.x,
        c.y,
        120 * bd.scale + pad * 2,
        80 * bd.scale + pad * 2,
        { ...opts },
      );
      Body.setAngle(body, bd.angle);
    }
    applyFilter(body, filter);
    Body.setVelocity(body, { x: 0, y: 0 });
    Body.setAngularVelocity(body, 0);
    return { body, holeRadius: holeR };
  }

  private bakeBoardLocals(board: RuntimeBoard, origin: Vec2, holesLocal: Vec2[]) {
    const shape = getShape(board.shapeId);
    board.outlineBodyLocal = shape.vertices.map((v) => {
      const p = worldToBodyLocal(board.body, this.authoredWorld(board.pose, origin, v));
      return { x: p.x, y: p.y };
    });
    board.voidsBodyLocal = (shape.voids ?? []).map((voidPoly) =>
      voidPoly.map((v) => {
        const p = worldToBodyLocal(board.body, this.authoredWorld(board.pose, origin, v));
        return { x: p.x, y: p.y };
      }),
    );
    board.holesBodyLocal = holesLocal.map((h) => {
      const p = worldToBodyLocal(board.body, this.authoredWorld(board.pose, origin, h));
      return { x: p.x, y: p.y };
    });
    board.holesLocal = holesLocal.map((h) => ({ ...h }));
  }

  private attachScrew(board: RuntimeBoard, sc: LevelScrew, holeIndex: number) {
    const pointA = board.holesBodyLocal[holeIndex];
    if (!pointA) return;
    const holeWorld = bodyLocalToWorld(board.body, pointA);

    // Anchor: constraint only — never collides (par-shape-2d).
    const anchor = Bodies.circle(holeWorld.x, holeWorld.y, ANCHOR_RADIUS, {
      isStatic: true,
      isSensor: true,
      label: `anchor:${sc.id}`,
      collisionFilter: { group: -1, category: 0, mask: 0 },
    });

    // Blocker: upper-nail solid for deeper dynamic boards.
    const blocker = Bodies.circle(holeWorld.x, holeWorld.y, BLOCKER_RADIUS, {
      isStatic: true,
      friction: 0.8,
      restitution: 0,
      label: `pin:${sc.id}`,
      collisionFilter: {
        group: 0,
        category: pinCategory(board.layer),
        mask: CAT_SOLID,
      },
    });

    World.add(this.engine.world, [anchor, blocker]);

    this.screws.set(sc.id, {
      def: sc,
      worldPos: { x: holeWorld.x, y: holeWorld.y },
      body: anchor,
      blocker,
      constraint: null,
      removed: false,
      holeIndex,
    });
  }

  private clearBoardConstraints(boardId: string) {
    for (const s of this.screws.values()) {
      if (s.def.boardId !== boardId || !s.constraint) continue;
      World.remove(this.engine.world, s.constraint);
      s.constraint = null;
    }
  }

  /** Soft pin hinge (par-shape-2d single-screw stiffness) — lets gravity swing the plank. */
  private attachHingeConstraint(board: RuntimeBoard, screw: RuntimeScrew) {
    if (screw.constraint) {
      World.remove(this.engine.world, screw.constraint);
      screw.constraint = null;
    }
    const local = board.holesBodyLocal[screw.holeIndex];
    if (!local) return;
    // solidParts compounds go numerically unstable above ~0.2 stiffness
    // (solver ↔ multi-part mass feedback). Keep outline bodies firmer.
    const composite = board.body.parts.length > 1;
    screw.constraint = Constraint.create({
      bodyA: board.body,
      pointA: { x: local.x, y: local.y },
      bodyB: screw.body,
      pointB: { x: 0, y: 0 },
      stiffness: composite ? 0.14 : 0.85,
      damping: composite ? 0.22 : 0.18,
      length: 0,
    });
    World.add(this.engine.world, screw.constraint);
  }

  /**
   * Hard revolute correction after the solver: keep hole on pin without killing ω.
   * Only for non-compound (outline) bodies — solidParts compounds use a soft
   * constraint; hard correction here fights board–board contacts and jitters.
   */
  private enforceHardHinges() {
    for (const board of this.boards.values()) {
      if (!board.alive || !board.hingeScrewId || board.body.isStatic) continue;
      // Compound: soft hinge only. Hard snap vs neighbor contacts → buzz.
      if (board.body.parts.length > 1) continue;
      const screw = this.screws.get(board.hingeScrewId);
      if (!screw || screw.removed) continue;
      const local = board.holesBodyLocal[screw.holeIndex];
      if (!local) continue;

      const pin = { x: screw.body.position.x, y: screw.body.position.y };
      const hole = bodyLocalToWorld(board.body, local);
      const dx = pin.x - hole.x;
      const dy = pin.y - hole.y;
      const slip2 = dx * dx + dy * dy;
      // Ignore sub-pixel slip — correcting every frame fights the soft constraint.
      if (slip2 > 0.35 * 0.35) {
        Sleeping.set(board.body, false);
        Body.translate(board.body, { x: dx, y: dy });
      }

      const r = Vector.rotate({ x: local.x, y: local.y }, board.body.angle);
      const w = board.body.angularVelocity;
      const vx = board.body.velocity.x;
      const vy = board.body.velocity.y;
      const vPinX = vx - w * r.y;
      const vPinY = vy + w * r.x;
      if (vPinX * vPinX + vPinY * vPinY > 0.0004) {
        Sleeping.set(board.body, false);
        Body.setVelocity(board.body, { x: vx - vPinX, y: vy - vPinY });
      }
    }
  }

  /**
   * Hole pass-through + avoid depenetration yeet.
   * Hysteresis on mask so pins at the wood edge don't flicker solid↔sensor each frame.
   */
  private syncBlockerMasks() {
    for (const s of this.screws.values()) {
      if (s.removed) continue;

      let disable = false;
      const wasOff = s.blocker.collisionFilter.mask === 0;
      const pos = s.blocker.position;

      for (const board of this.boards.values()) {
        if (!board.alive || board.body.isStatic) continue;
        const pinBoard = this.boards.get(s.def.boardId);
        if (!pinBoard?.alive || pinBoard.layer >= board.layer) continue;

        const poly = this.boardWorldPolygon(board.id);
        const voids = this.boardWorldVoids(board.id);
        const holeR = board.holeRadius + BLOCKER_RADIUS + (wasOff ? 3 : 0);
        let inHole = false;
        for (const local of board.holesBodyLocal) {
          const h = bodyLocalToWorld(board.body, local);
          if (Math.hypot(pos.x - h.x, pos.y - h.y) <= holeR) {
            inHole = true;
            break;
          }
        }
        const inWood =
          poly.length >= 3 && pointInSolid({ x: pos.x, y: pos.y }, poly, voids);
        // Stay disabled a bit longer after leaving the exact outline (hysteresis).
        const nearWood =
          wasOff &&
          poly.length >= 3 &&
          poly.some((p) => Math.hypot(p.x - pos.x, p.y - pos.y) < 28);

        if (inHole || inWood || nearWood) {
          disable = true;
          break;
        }
      }

      s.blocker.collisionFilter.mask = disable ? 0 : CAT_SOLID;
    }
  }

  /**
   * par-shape-2d applyPostRemovalDynamics:
   *   0 → fully dynamic (ω×r)
   *   1 → partially dynamic + hinge
   *  ≥2 → static
   */
  private syncBoardMode(
    board: RuntimeBoard,
    opts?: { lastScrewWorld?: Vec2; capturedW?: number },
  ) {
    if (!board.alive) return;
    const left = this.remainingScrewsOnBoard(board.id);
    this.clearBoardConstraints(board.id);
    board.hingeScrewId = null;

    if (left.length >= 2 || (this.noHinge && left.length === 1)) {
      // Stay locked — avoid re-setStatic churn (can micro-pop compound bodies).
      // FTUE noHinge: also stay locked with the last nail (teach swing later).
      Body.setVelocity(board.body, { x: 0, y: 0 });
      Body.setAngularVelocity(board.body, 0);
      if (!board.body.isStatic) Body.setStatic(board.body, true);
      board.body.frictionAir = 0.001;
      applyFilter(board.body, boardFilter(board.layer, false));
      Sleeping.set(board.body, true);
      return;
    }

    if (left.length === 1) {
      const hinge = left[0];
      board.hingeScrewId = hinge.def.id;
      const local = board.holesBodyLocal[hinge.holeIndex];

      // Snap hole onto pin, then unlock from rest — gravity × COM lever does the rest.
      // (If COM is exactly under the pin, torque is 0 and it simply stays still.)
      if (local) {
        const holeWorld = bodyLocalToWorld(board.body, local);
        const pin = hinge.body.position;
        Body.translate(board.body, { x: pin.x - holeWorld.x, y: pin.y - holeWorld.y });
        Body.setPosition(hinge.body, { x: pin.x, y: pin.y });
        Body.setPosition(hinge.blocker, { x: pin.x, y: pin.y });
      }

      if (board.body.isStatic) Body.setStatic(board.body, false);
      applyFilter(board.body, boardFilter(board.layer, true));
      Sleeping.set(board.body, false);
      this.attachHingeConstraint(board, hinge);
      // Extra air drag + no bounce so resting against neighbors settles
      // instead of buzzing (constraint ↔ contact solver).
      board.body.frictionAir = 0.045;
      board.body.restitution = 0;
      for (const part of board.body.parts) {
        part.frictionAir = 0.045;
        part.restitution = 0;
      }
      // Allow sleep once nearly still (was Infinity → perpetual micro-jitter).
      board.body.sleepThreshold = 60;
      Body.setVelocity(board.body, { x: 0, y: 0 });
      Body.setAngularVelocity(board.body, 0);
      return;
    }

    // Become (or stay) dynamic for free fall
    if (board.body.isStatic) Body.setStatic(board.body, false);
    applyFilter(board.body, boardFilter(board.layer, true));
    Sleeping.set(board.body, false);

    board.body.sleepThreshold = 60;

    // 0 nails — free fall with momentum from last hinge pivot (v = ω × r).
    board.body.frictionAir = 0.012;
    board.body.restitution = 0.02;
    const pivot = opts?.lastScrewWorld;
    const w = opts?.capturedW ?? board.body.angularVelocity;
    let vx = 0;
    let vy = 0;
    if (pivot && Math.abs(w) > 0.01) {
      const dx = board.body.position.x - pivot.x;
      const dy = board.body.position.y - pivot.y;
      vx = -w * dy;
      vy = w * dx;
    }
    const speed = Math.hypot(vx, vy);
    if (speed > 5) {
      const s = 5 / speed;
      vx *= s;
      vy *= s;
    }
    Body.setVelocity(board.body, { x: vx, y: vy });
    Body.setAngularVelocity(board.body, Math.max(-0.15, Math.min(0.15, w)));
    if (Math.abs(vx) < 0.1 && Math.abs(vy) < 0.1) {
      Body.setVelocity(board.body, { x: 0, y: 0.2 });
    }
  }

  loadLevel(level: LevelDef, playArea: { x: number; y: number; w: number; h: number }) {
    this.clearLevel();
    this.playArea = { ...playArea };
    this.noHinge = !!level.noHinge;
    const origin = { x: playArea.x, y: playArea.y };

    const holesByBoard = new Map<string, Vec2[]>();
    const screwHoleIndex = new Map<string, number>();
    for (const sc of level.screws) {
      const list = holesByBoard.get(sc.boardId) ?? [];
      screwHoleIndex.set(sc.id, list.length);
      list.push({ ...sc.local });
      holesByBoard.set(sc.boardId, list);
    }

    for (const bd of level.boards) {
      const holesLocal = holesByBoard.get(bd.id) ?? [];
      const { body, holeRadius } = this.makeBoardBody(bd, origin, holesLocal);
      World.add(this.engine.world, body);
      const board: RuntimeBoard = {
        id: bd.id,
        layer: bd.layer,
        shapeId: bd.shapeId,
        body,
        seed: [...bd.id].reduce((a, c) => a + c.charCodeAt(0), 0),
        alive: true,
        pose: bd,
        playOrigin: origin,
        holesLocal: [],
        holesBodyLocal: [],
        outlineBodyLocal: [],
        voidsBodyLocal: [],
        holeRadius,
        hingeScrewId: null,
      };
      this.bakeBoardLocals(board, origin, holesLocal);
      this.boards.set(bd.id, board);
    }

    for (const sc of level.screws) {
      const rb = this.boards.get(sc.boardId);
      const idx = screwHoleIndex.get(sc.id);
      if (!rb || idx == null) continue;
      this.attachScrew(rb, sc, idx);
    }

    for (const b of this.boards.values()) {
      this.syncBoardMode(b);
    }
    this.syncBlockerMasks();
  }

  remainingScrewsOnBoard(boardId: string): RuntimeScrew[] {
    return [...this.screws.values()].filter((s) => !s.removed && s.def.boardId === boardId);
  }

  removeScrew(screwId: string): RuntimeScrew | null {
    const s = this.screws.get(screwId);
    if (!s || s.removed) return null;

    const board = this.boards.get(s.def.boardId);
    const leftAfter = board
      ? this.remainingScrewsOnBoard(board.id).filter((x) => x.def.id !== screwId).length
      : 0;

    // Capture hinge spin BEFORE teardown (Matter clears it on constraint remove / setStatic).
    const lastScrewWorld = { x: s.body.position.x, y: s.body.position.y };
    const capturedW = board ? board.body.angularVelocity : 0;

    s.removed = true;
    if (s.constraint) {
      World.remove(this.engine.world, s.constraint);
      s.constraint = null;
    }
    World.remove(this.engine.world, s.body);
    World.remove(this.engine.world, s.blocker);

    if (board?.alive) {
      this.syncBoardMode(
        board,
        leftAfter === 0 ? { lastScrewWorld, capturedW } : undefined,
      );
    }
    this.syncBlockerMasks();
    return s;
  }

  step(dtMs: number) {
    this.syncBlockerMasks();
    Engine.update(this.engine, Math.min(dtMs, 1000 / 50));
    this.enforceHardHinges();
    this.clampExplosiveMotion();
    this.pruneFallenBoards();
  }

  /** Safety net only — real swings can be fast; block solver explosions. */
  private clampExplosiveMotion() {
    for (const board of this.boards.values()) {
      if (!board.alive || board.body.isStatic) continue;
      const v = board.body.velocity;
      const speed = Math.hypot(v.x, v.y);
      if (speed > 70) {
        const s = 70 / speed;
        Body.setVelocity(board.body, { x: v.x * s, y: v.y * s });
      }
      if (Math.abs(board.body.angularVelocity) > 1.2) {
        Body.setAngularVelocity(
          board.body,
          Math.sign(board.body.angularVelocity) * 1.2,
        );
      }
    }
  }

  private pruneFallenBoards() {
    const area = this.playArea;
    const pad = 40;
    const left = area.x - pad;
    const right = area.x + area.w + pad;
    const top = area.y - pad;
    const bottom = area.y + area.h + pad;
    for (const b of this.boards.values()) {
      if (!b.alive) continue;
      if (this.remainingScrewsOnBoard(b.id).length > 0) continue;
      const { x, y } = b.body.position;
      // Left the play-field box (clear / free-fall) → cull.
      const offBox = y > bottom || y < top || x < left || x > right;
      if (offBox) {
        b.alive = false;
        World.remove(this.engine.world, b.body);
      }
    }
  }

  boardWorldPolygon(boardId: string): Vec2[] {
    const b = this.boards.get(boardId);
    if (!b || !b.alive) return [];
    return b.outlineBodyLocal.map((local) => bodyLocalToWorld(b.body, local));
  }

  boardHoleWorldPositions(
    boardId: string,
  ): { x: number; y: number; filled: boolean; index: number }[] {
    const b = this.boards.get(boardId);
    if (!b || !b.alive) return [];
    const filledByIndex = new Set(
      this.remainingScrewsOnBoard(boardId).map((s) => s.holeIndex),
    );
    return b.holesBodyLocal.map((local, index) => {
      const screw = [...this.screws.values()].find(
        (s) => !s.removed && s.def.boardId === boardId && s.holeIndex === index,
      );
      if (screw) {
        return {
          x: screw.body.position.x,
          y: screw.body.position.y,
          filled: true,
          index,
        };
      }
      const p = bodyLocalToWorld(b.body, local);
      return { x: p.x, y: p.y, filled: filledByIndex.has(index), index };
    });
  }

  screwWorldPos(screwId: string): Vec2 | null {
    const s = this.screws.get(screwId);
    if (!s || s.removed) return null;
    return { x: s.body.position.x, y: s.body.position.y };
  }

  hitTestScrew(x: number, y: number, maxLayerWindow: number): string | null {
    const aliveBoards = [...this.boards.values()].filter((b) => b.alive);
    if (!aliveBoards.length) return null;
    const minLayer = this.minAliveLayer();
    const maxVisible = minLayer + maxLayerWindow - 1;

    // Prefer free screws, then frontmost layer (so a blocked nail still receives
    // the tap for reject juice when nothing freer is under the finger).
    let best: { id: string; layer: number; occluded: boolean } | null = null;
    for (const s of this.screws.values()) {
      if (s.removed) continue;
      const board = this.boards.get(s.def.boardId);
      if (!board || !board.alive || board.layer > maxVisible) continue;
      const pos = this.screwWorldPos(s.def.id);
      if (!pos) continue;
      const dx = pos.x - x;
      const dy = pos.y - y;
      const hitR = SCREW_RADIUS * Math.max(0.35, board.pose.scale) + 10;
      if (dx * dx + dy * dy > hitR * hitR) continue;
      const occluded = this.isScrewOccluded(s.def.id, maxVisible);
      if (
        !best ||
        Number(occluded) < Number(best.occluded) ||
        (occluded === best.occluded && board.layer < best.layer)
      ) {
        best = { id: s.def.id, layer: board.layer, occluded };
      }
    }
    return best?.id ?? null;
  }

  isScrewOccluded(screwId: string, maxVisibleLayer: number): boolean {
    const s = this.screws.get(screwId);
    if (!s || s.removed) return true;
    const pos = this.screwWorldPos(screwId);
    if (!pos) return true;
    const myBoard = this.boards.get(s.def.boardId);
    if (!myBoard) return true;

    for (const b of this.boards.values()) {
      // Falling boards still occupy their layer for occlusion / z-order.
      if (!b.alive || b.layer >= myBoard.layer || b.layer > maxVisibleLayer) continue;
      const poly = this.boardWorldPolygon(b.id);
      // Any overlap of the screw head with upper wood blocks unscrewing.
      const headR = SCREW_RADIUS * Math.max(0.35, myBoard.pose.scale);
      const voids = this.boardWorldVoids(b.id);
      if (circleOverlapsSolid(pos, headR, poly, voids)) return true;
    }
    return false;
  }

  /** Interior void polygons in world space. */
  boardWorldVoids(boardId: string): Vec2[][] {
    const b = this.boards.get(boardId);
    if (!b) return [];
    return b.voidsBodyLocal.map((voidPoly) =>
      voidPoly.map((local) => bodyLocalToWorld(b.body, local)),
    );
  }

  /**
   * Frontmost alive layer including free-falling debris.
   * Used for play window, hit-tests, and draw stacking — layer order never jumps.
   */
  minAliveLayer(): number {
    const layers = [...this.boards.values()].filter((b) => b.alive).map((b) => b.layer);
    return layers.length ? Math.min(...layers) : 0;
  }

  /**
   * Frontmost layer that still has pinned screws — STYLE only (opacity / wood tone).
   * Does not change draw order or occlusion; falling boards keep covering deeper ones.
   */
  minPinnedLayer(): number {
    const pinned = [...this.boards.values()].filter(
      (b) => b.alive && this.remainingScrewsOnBoard(b.id).length > 0,
    );
    if (pinned.length) return Math.min(...pinned.map((b) => b.layer));
    return Number.POSITIVE_INFINITY;
  }

  /** Board still contributes to the screw stack (not free-falling). */
  isBoardPinned(boardId: string): boolean {
    const b = this.boards.get(boardId);
    return !!b?.alive && this.remainingScrewsOnBoard(boardId).length > 0;
  }

  destroy() {
    this.clearLevel();
    Engine.clear(this.engine);
  }
}
