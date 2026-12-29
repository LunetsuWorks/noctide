import type { Cue, Targets } from './types.js';
import type { Ease } from './ease.js';

/** An SVG `<path>`, or anything that can be measured like one. */
export interface Measurable {
  getTotalLength(): number;
  getPointAtLength(length: number): { x: number; y: number };
}
export interface PathOptions {
  duration?: number;
  ease?: Ease;
  /** Turn to face the direction of travel. A number is added to the angle, in degrees. */
  rotate?: boolean | number;
  /**
   * By default `x` and `y` are measured from the start of the path, for an element already placed there.
   * With `absolute`, they are the path's own coordinates, in px.
   */
  absolute?: boolean;
  /** How closely the path is followed. Default 100. */
  samples?: number;
  repeat?: number;
  yoyo?: boolean;
}

/** A cue that moves `actor` along `path`. */
export function motionPath(actor: Targets, path: Measurable, opts: PathOptions = {}): Cue {
  const { rotate = false, absolute = false, samples = 100, duration = 1000, ease, repeat, yoyo } = opts;
  const length = path.getTotalLength();
  if (!(length > 0)) throw new Error('motionPath: the path has no length');
  if (!Number.isInteger(samples) || samples < 1) throw new Error('motionPath: samples must be a whole number above 0');
  const at = (i: number) => path.getPointAtLength((length * i) / samples);
  const points = Array.from({ length: samples + 1 }, (_, i) => at(i));
  const origin = absolute ? { x: 0, y: 0 } : points[0]!;
  const x = points.map((p) => p.x - origin.x);
  const y = points.map((p) => p.y - origin.y);
  let angles: number[] | undefined;
  if (rotate !== false) {
    const extra = typeof rotate === 'number' ? rotate : 0;
    let previous: number | undefined;
    angles = points.map((_, i) => {
      const a = points[Math.max(0, i - 1)]!;
      const b = points[Math.min(samples, i + 1)]!;
      // two points on the same spot have no direction
      if (previous !== undefined && a.x === b.x && a.y === b.y) return previous;
      let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + extra;
      // no full turn when the angle wraps around
      if (previous !== undefined) angle -= 360 * Math.round((angle - previous) / 360);
      return (previous = angle);
    });
  }
  const values = { x, y, ...(angles && { rotate: angles }) };
  return {
    actor,
    from: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v[0]!])),
    to: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.slice(1)])),
    duration,
    ...(ease !== undefined && { ease }),
    ...(repeat !== undefined && { repeat }),
    ...(yoyo !== undefined && { yoyo }),
  };
}
