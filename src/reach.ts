import type { Cue, Target, To } from './types.js';

export interface Point {
  x: number;
  y: number;
}

/** A two-part limb in its rest pose, all points in the same coordinate space. */
export interface Limb {
  root: Point;
  joint: Point;
  tip: Point;
  /** Which way the joint bends. Taken from the rest pose when omitted; 1 for a straight limb. */
  bend?: 1 | -1;
  /** Allowed degrees for `root` and `joint`, measured from the rest pose. */
  limits?: { root?: Range; joint?: Range };
}

/** `[min, max]` in degrees. */
export type Range = readonly [number, number];

/** Keeps an angle inside a range, going around the circle: 170 and -190 are the same pose. */
const clamp = (value: number, range?: Range) => {
  if (!range) return value;
  const [min, max] = range;
  const turn = [value, value + 360, value - 360].find((v) => v >= min - 1e-9 && v <= max + 1e-9);
  if (turn !== undefined) return turn;
  const gap = (edge: number) => Math.abs(((((value - edge) % 360) + 540) % 360) - 180);
  return gap(min) <= gap(max) ? min : max;
};
const spin = (p: Point, around: Point, deg: number): Point => {
  const a = angle(around, p) + (deg * Math.PI) / 180;
  const r = distance(around, p);
  return { x: around.x + r * Math.cos(a), y: around.y + r * Math.sin(a) };
};

export interface Reach {
  /** Degrees for the element that turns around `root`. */
  root: number;
  /** Degrees for its child, which turns around `joint`. */
  joint: number;
  /** `false` when the target is too far or too close. */
  reached: boolean;
}

const angle = (from: Point, to: Point) => Math.atan2(to.y - from.y, to.x - from.x);
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const degrees = (rad: number) => (Math.atan2(Math.sin(rad), Math.cos(rad)) * 180) / Math.PI;

/** Two-joint inverse kinematics: the rotations that bring the tip of a limb to a target. */
export function reach({ root, joint, tip, bend, limits }: Limb, target: Point): Reach {
  const upper = distance(root, joint);
  const lower = distance(joint, tip);
  if (!(upper > 0 && lower > 0)) throw new RangeError('reach: both parts of the limb need a length');

  const side = bend ?? (Math.sin(angle(root, joint) - angle(root, tip)) < -1e-9 ? -1 : 1);
  const wanted = distance(root, target);
  const min = Math.abs(upper - lower);
  const max = upper + lower;
  const length = Math.min(max, Math.max(min, wanted));

  const cos = length > 0 ? (upper * upper + length * length - lower * lower) / (2 * upper * length) : 0;
  const upperAngle = angle(root, target) + side * Math.acos(Math.min(1, Math.max(-1, cos)));
  const elbow = {
    x: root.x + upper * Math.cos(upperAngle),
    y: root.y + upper * Math.sin(upperAngle),
  };
  const end = {
    x: root.x + length * Math.cos(angle(root, target)),
    y: root.y + length * Math.sin(angle(root, target)),
  };
  const rootTurn = upperAngle - angle(root, joint);

  const free = { root: degrees(rootTurn), joint: degrees(angle(elbow, end) - angle(joint, tip) - rootTurn) };
  const out = wanted >= min - 1e-6 && wanted <= max + 1e-6;
  const first = clamp(free.root, limits?.root);
  let second = free.joint;
  // if the first part was held back, aim the second one at the target again
  if (first !== free.root) {
    second = degrees(angle(spin(joint, root, first), target) - angle(joint, tip) - (first * Math.PI) / 180);
  }
  const held = clamp(second, limits?.joint);
  return {
    root: first,
    joint: held,
    reached:
      out &&
      distance(spin(spin(tip, root, first), spin(joint, root, first), held), target) <=
        1e-6 * (distance(root, joint) + distance(joint, tip)),
  };
}

/** Degrees that turn a single element around `origin` so that `tip` points at `target`. */
export function aim(origin: Point, tip: Point, target: Point): number {
  return degrees(angle(origin, target) - angle(origin, tip));
}

export interface Chain {
  /** One rotation per segment, for nested elements, from the fixed end outward. */
  turns: number[];
  /** Where the joints and the tip end up. */
  points: Point[];
  reached: boolean;
}

function solve(
  rest: readonly Point[],
  target: Point,
  iterations: number,
  limits: readonly (Range | undefined)[],
  curl: number,
): Chain {
  if (rest.length < 2) throw new RangeError('chain: at least two points are needed');
  const lengths = rest.slice(1).map((p, i) => distance(rest[i]!, p));
  if (!lengths.every((l) => l > 0)) throw new RangeError('chain: every segment needs a length');

  const base = rest[0]!;
  // A tiny sideways nudge lets a straight chain bend.
  const points = rest.map((p, i) => ({ x: p.x + (i % 2) * 1e-3, y: p.y + (i % 2) * 1e-3 }));
  points[0] = { ...base };
  if (curl) rest.forEach((_, i) => i && (points[i] = spin(rest[i]!, base, curl * i)));
  const last = points.length - 1;
  const toward = (from: Point, to: Point, length: number): Point => {
    const a = angle(from, to);
    return { x: from.x + length * Math.cos(a), y: from.y + length * Math.sin(a) };
  };
  // from the fixed end outward, keeping every joint inside its limits
  const forward = (toward_: readonly Point[]) => {
    let turned = 0;
    for (let i = 1; i <= last; i++) {
      const from = points[i - 1]!;
      const still = angle(rest[i - 1]!, rest[i]!);
      const own = clamp(degrees(angle(from, toward_[i]!) - still - (turned * Math.PI) / 180), limits[i - 1]);
      turned += own;
      const a = still + (turned * Math.PI) / 180;
      points[i] = { x: from.x + lengths[i - 1]! * Math.cos(a), y: from.y + lengths[i - 1]! * Math.sin(a) };
    }
  };

  if (distance(base, target) > lengths.reduce((sum, l) => sum + l, 0)) {
    forward(points.map(() => target));
  } else {
    for (let n = 0; n < iterations && distance(points[last]!, target) > 0.01; n++) {
      points[last] = { ...target };
      for (let i = last - 1; i >= 0; i--) points[i] = toward(points[i + 1]!, points[i]!, lengths[i]!);
      points[0] = { ...base };
      forward(points.map((p) => ({ ...p })));
    }
  }

  let before = 0;
  const turns = lengths.map((_, i) => {
    const total = angle(points[i]!, points[i + 1]!) - angle(rest[i]!, rest[i + 1]!);
    const turn = degrees(total - before);
    before = total;
    return turn;
  });
  return { turns, points, reached: distance(points[last]!, target) <= 0.5 };
}

/**
 * Inverse kinematics for any number of segments (FABRIK). The first point stays in place.
 * With limits, several starting shapes are tried and the closest result wins.
 */
export function chain(
  rest: readonly Point[],
  target: Point,
  iterations = 50,
  limits: readonly (Range | undefined)[] = [],
): Chain {
  const miss = (c: Chain) => distance(c.points[c.points.length - 1]!, target);
  let best = solve(rest, target, iterations, limits, 0);
  if (limits.some(Boolean)) {
    for (const curl of [20, -20, 50, -50, 90, -90]) {
      if (best.reached) break;
      const next = solve(rest, target, iterations, limits, curl);
      if (miss(next) < miss(best)) best = next;
    }
  }
  return best;
}

/** The 2D matrix of a parent, such as a `DOMMatrix`. */
export interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/** Brings a point into the space of a parent that is moved, turned, scaled or mirrored. */
export function toLocal({ x, y }: Point, { a, b, c, d, e, f }: Matrix): Point {
  const det = a * d - b * c;
  if (!det) throw new RangeError('toLocal: the matrix cannot be inverted');
  return { x: (d * (x - e) - c * (y - f)) / det, y: (a * (y - f) - b * (x - e)) / det };
}

/**
 * Sets `transform-origin` so that an element turns around a point. HTML: a point of `space`,
 * before its transforms. SVG: a point in the user units of the drawing, with no transformed ancestors.
 */
export function pivot(target: HTMLElement | SVGElement, point: Point, space?: Element | null): void {
  if ('ownerSVGElement' in target && target.ownerSVGElement) {
    target.style.transformBox = 'view-box';
    target.style.transformOrigin = `${point.x}px ${point.y}px`;
    return;
  }
  if ('ownerSVGElement' in target) {
    throw new TypeError('pivot: the outer <svg> is not supported; use an element inside it or an HTML wrapper');
  }
  const el = target as HTMLElement;
  const stop = space === undefined ? el.offsetParent : space;
  let x = point.x;
  let y = point.y;
  for (let node: HTMLElement | null = el; node && node !== stop; node = node.offsetParent as HTMLElement | null) {
    x -= node.offsetLeft;
    y -= node.offsetTop;
  }
  el.style.transformOrigin = `${x}px ${y}px`;
}

type Animation = Omit<Extract<Cue, { to: To }>, 'actor' | 'to'>;

/** A cue that moves each element to its angle (or an object of properties, such as from `flat`), ready for `play`. */
export function pose(
  actors: readonly Target[],
  turns: readonly (number | Exclude<To, number | unknown[]>)[],
  anim: Animation = {},
): Cue {
  if (actors.length !== turns.length) throw new RangeError('pose: one angle per element is needed');
  // callbacks go on the first element only, so they run once
  const { onStart, onUpdate, onComplete, ...shared } = anim;
  return {
    par: actors.map((actor, i) => {
      const turn = turns[i]!;
      const own = i ? shared : anim;
      return { ...own, actor, to: typeof turn === 'number' ? { rotate: turn } : turn };
    }),
  } as Cue;
}

/**
 * The result of `reach` for two sibling elements instead of nested ones. Returns keyframes from
 * the rest pose, or from `from` (the `reach` result the parts are in), so the second element stays
 * attached while it moves. Use `ease: 'linear'`
 * or an ease without overshoot.
 */
export function flat(
  { root, joint }: Limb,
  turn: Reach,
  steps = 16,
  from: Pick<Reach, 'root' | 'joint'> = { root: 0, joint: 0 },
) {
  const at = Array.from({ length: steps }, (_, i) => (i + 1) / steps);
  const first = at.map((t) => from.root + (turn.root - from.root) * t);
  const second = at.map((t) => from.joint + (turn.joint - from.joint) * t);
  const moved = first.map((angle) => spin(joint, root, angle));
  return [
    { rotate: first, x: at.map(() => 0), y: at.map(() => 0) },
    {
      rotate: first.map((angle, i) => angle + second[i]!),
      x: moved.map((p) => p.x - joint.x),
      y: moved.map((p) => p.y - joint.y),
    },
  ] as const;
}

/** Reads points from marker elements (their centres), in the space of `space`. */
export function pointsFrom(markers: readonly Element[], space: Element): Point[] {
  const centre = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const svg = (space as SVGGraphicsElement).getScreenCTM?.();
  if (svg === null) throw new Error('pointsFrom: the <svg> is not rendered (is it hidden?)');
  if (svg) return markers.map((m) => toLocal(centre(m), svg));
  // three probes give the whole 2D transform: rotation, skew and scale, from every ancestor
  const el = space as HTMLElement;
  const position = el.style.position;
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  const probe = (x: number, y: number) => {
    const dot = el.ownerDocument.createElement('i');
    dot.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:0;height:0;margin:0;padding:0;border:0`;
    el.appendChild(dot);
    const at = centre(dot);
    dot.remove();
    return at;
  };
  const o = probe(0, 0);
  const x = probe(100, 0);
  const y = probe(0, 100);
  el.style.position = position;
  const matrix = {
    a: (x.x - o.x) / 100,
    b: (x.y - o.y) / 100,
    c: (y.x - o.x) / 100,
    d: (y.y - o.y) / 100,
    e: o.x,
    f: o.y,
  };
  return markers.map((m) => toLocal(centre(m), matrix));
}
