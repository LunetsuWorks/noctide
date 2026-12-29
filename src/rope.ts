import type { Point } from './reach.js';

export interface RopeOptions {
  /** Indexes of the points that stay where you put them. Default: the first one. */
  pin?: readonly number[];
  /** Pixels per second squared, downward. */
  gravity?: number;
  /** Share of the speed kept after each second, from 0 to 1. */
  damping?: number;
  /** Length of every segment. Default: the distance between the starting points. */
  length?: number;
  /** More iterations make the rope stretch less. */
  iterations?: number;
}

export interface Rope {
  /** Current positions, updated in place by `step`. */
  readonly points: readonly Point[];
  /** Advances the simulation by `ms` milliseconds. */
  step(ms: number): void;
  /** Puts a point somewhere and keeps it there, such as under the pointer. */
  hold(index: number, at: Point): void;
  /** Lets a held point fall again. */
  release(index: number): void;
}

const STEP = 1000 / 120;

/** A chain of points that falls and swings (Verlet integration). No collisions. */
export function rope(start: readonly Point[], options: RopeOptions = {}): Rope {
  if (start.length < 2) throw new RangeError('rope: at least two points are needed');
  const { pin = [0], gravity = 1800, damping = 0.4, iterations = 12, length: each } = options;
  const points = start.map(({ x, y }) => ({ x, y }));
  const before = start.map(({ x, y }) => ({ x, y }));
  const held = new Set<number>(pin);
  const lengths = start.slice(1).map((p, i) => each ?? Math.hypot(p.x - start[i]!.x, p.y - start[i]!.y));
  if (!lengths.every((l) => l > 0)) {
    throw new RangeError('rope: every segment needs a length; pass `length` when points overlap');
  }
  if (!(damping >= 0)) throw new RangeError('rope: damping must be 0 or more');
  const keep = Math.pow(damping, STEP / 1000);
  const fall = gravity * (STEP / 1000) ** 2;
  let pending = 0;

  const tick = () => {
    points.forEach((p, i) => {
      if (held.has(i)) return;
      const old = before[i]!;
      const vx = (p.x - old.x) * keep;
      const vy = (p.y - old.y) * keep;
      old.x = p.x;
      old.y = p.y;
      p.x += vx;
      p.y += vy + fall;
    });
    // a link standing exactly upright would balance forever
    lengths.forEach((_, i) => {
      const a = points[i]!;
      const b = points[i + 1]!;
      if (gravity && !held.has(i + 1) && b.y < a.y && Math.abs(b.x - a.x) < 0.05) b.x += i % 2 ? -0.05 : 0.05;
    });
    for (let n = 0; n < iterations; n++) {
      lengths.forEach((length, i) => {
        const a = points[i]!;
        const b = points[i + 1]!;
        const fixedA = held.has(i);
        const fixedB = held.has(i + 1);
        if (fixedA && fixedB) return;
        let d = Math.hypot(b.x - a.x, b.y - a.y);
        if (!d) {
          // overlapping points have no direction yet: push them apart
          // slightly sideways, or a folded rope could stay balanced upright
          const side = i % 2 ? -1e-3 : 1e-3;
          if (fixedB) a.y -= 1e-3;
          else b.y += 1e-3;
          if (fixedB) a.x -= side;
          else b.x += side;
          d = Math.SQRT2 * 1e-3;
        }
        const off = (d - length) / d / (fixedA || fixedB ? 1 : 2);
        const dx = (b.x - a.x) * off;
        const dy = (b.y - a.y) * off;
        if (!fixedA) {
          a.x += dx;
          a.y += dy;
        }
        if (!fixedB) {
          b.x -= dx;
          b.y -= dy;
        }
      });
    }
  };

  return {
    points,
    step(ms) {
      // fixed steps give the same result at any frame rate; a long pause is not replayed
      pending += Math.min(Math.max(ms, 0) || 0, 100);
      while (pending >= STEP - 1e-9) {
        tick();
        pending -= STEP;
      }
    },
    hold(index, at) {
      held.add(index);
      Object.assign(points[index]!, at);
      Object.assign(before[index]!, at);
    },
    release(index) {
      held.delete(index);
    },
  };
}

/** Middle, angle in degrees and length of every segment, to place one element per link. */
export function segments(points: readonly Point[]) {
  return points.slice(1).map((b, i) => {
    const a = points[i]!;
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      length: Math.hypot(b.x - a.x, b.y - a.y),
    };
  });
}
