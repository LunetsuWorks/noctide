import type { Measurable } from './path.js';

type Point = { x: number; y: number };
export interface MorphOptions {
  /** Points along each outline. More keeps more detail. Default 100. */
  points?: number;
  /** Join the end back to the start. Default true. */
  closed?: boolean;
}

function sample(path: Measurable, count: number, closed: boolean): Point[] {
  const length = path.getTotalLength();
  if (!(length > 0)) throw new Error('morph: a path has no length');
  return Array.from({ length: count }, (_, i) => path.getPointAtLength((length * i) / (closed ? count : count - 1)));
}

const centre = (list: Point[]): Point => ({
  x: list.reduce((sum, p) => sum + p.x, 0) / list.length,
  y: list.reduce((sum, p) => sum + p.y, 0) / list.length,
});

/** Picks the direction, and for closed outlines the starting point, where the points travel the least. */
function match(from: Point[], to: Point[], closed: boolean): Point[] {
  const n = from.length;
  const a = centre(from),
    b = centre(to);
  let best = to,
    least = Infinity;
  for (const list of [to, [...to].reverse()]) {
    for (let shift = 0; shift < (closed ? n : 1); shift++) {
      let sum = 0;
      for (let i = 0; i < n && sum < least; i++) {
        const p = from[i]!,
          q = list[(i + shift) % n]!;
        sum += (p.x - a.x - (q.x - b.x)) ** 2 + (p.y - a.y - (q.y - b.y)) ** 2;
      }
      if (sum < least) {
        least = sum;
        best = list.map((_, i) => list[(i + shift) % n]!);
      }
    }
  }
  return best;
}

/**
 * Turns two different outlines into two path strings that can be animated into each other.
 * Each path is one outline: holes and separate pieces are not supported.
 */
export function morph(from: Measurable, to: Measurable, opts: MorphOptions = {}): [string, string] {
  const { points = 100, closed = true } = opts;
  if (!Number.isInteger(points) || points < 3) throw new Error('morph: at least 3 points are needed');
  const a = sample(from, points, closed);
  const b = match(a, sample(to, points, closed), closed);
  const n = (v: number) => String(Math.round(v * 10000) / 10000);
  const draw = (list: Point[]) => `M${list.map((p) => `${n(p.x)} ${n(p.y)}`).join('L')}${closed ? 'Z' : ''}`;
  return [draw(a), draw(b)];
}
