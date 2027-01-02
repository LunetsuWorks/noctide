const out = (f: (t: number) => number) => (t: number) => 1 - f(1 - t);
const inOut = (f: (t: number) => number) => (t: number) => (t < 0.5 ? f(t * 2) / 2 : 1 - f((1 - t) * 2) / 2);

const quad = (t: number) => t * t;
const cubic = (t: number) => t * t * t;
const quart = (t: number) => t * t * t * t;
const quint = (t: number) => t * t * t * t * t;
const circ = (t: number) => 1 - Math.sqrt(1 - t * t);
const sine = (t: number) => 1 - Math.cos((t * Math.PI) / 2);
const expo = (t: number) => (t === 0 ? 0 : 2 ** (10 * t - 10));
const back = (t: number) => t * t * (2.70158 * t - 1.70158);

const bounceOut = (t: number): number => {
  const k = 7.5625,
    d = 2.75;
  if (t < 1 / d) return k * t * t;
  if (t < 2 / d) return k * (t - 1.5 / d) ** 2 + 0.75;
  if (t < 2.5 / d) return k * (t - 2.25 / d) ** 2 + 0.9375;
  return k * (t - 2.625 / d) ** 2 + 0.984375;
};
const bounce = out(bounceOut);
const elastic = (t: number) =>
  t === 0 || t === 1 ? t : -(2 ** (10 * t - 10)) * Math.sin(((t * 10 - 10.75) * 2 * Math.PI) / 3);

export const EASES = {
  linear: (t: number) => t,
  inQuad: quad,
  outQuad: out(quad),
  inOutQuad: inOut(quad),
  inCubic: cubic,
  outCubic: out(cubic),
  inOutCubic: inOut(cubic),
  inQuart: quart,
  outQuart: out(quart),
  inOutQuart: inOut(quart),
  inQuint: quint,
  outQuint: out(quint),
  inOutQuint: inOut(quint),
  inCirc: circ,
  outCirc: out(circ),
  inOutCirc: inOut(circ),
  inSine: sine,
  outSine: out(sine),
  inOutSine: inOut(sine),
  inExpo: expo,
  outExpo: out(expo),
  inOutExpo: inOut(expo),
  inBack: back,
  outBack: out(back),
  inOutBack: inOut(back),
  inBounce: bounce,
  outBounce: bounceOut,
  inOutBounce: inOut(bounce),
  inElastic: elastic,
  outElastic: out(elastic),
  inOutElastic: inOut(elastic),
};

/** Name, cubic-bezier [x1, y1, x2, y2], a number of jumps, or your own function from 0..1. */
export type Ease =
  keyof typeof EASES | readonly [number, number, number, number] | { steps: number } | ((t: number) => number);

export function resolveEase(e: Ease = 'outCubic'): (t: number) => number {
  // null, as from JSON data, means the default, as leaving it out does
  if ((e as unknown) === null) e = 'outCubic';
  if (typeof e === 'function') return e;
  if (typeof e === 'object' && 'steps' in e) {
    const { steps } = e;
    if (!Number.isInteger(steps) || steps < 1) throw new Error(`steps: ${steps} is not a whole number above 0`);
    return (t) => (t >= 1 ? 1 : Math.floor(Math.max(0, t) * steps) / steps);
  }
  if (typeof e === 'string') {
    const fn = EASES[e];
    if (!fn) throw new Error(`Unknown easing: "${e}"`);
    return fn;
  }
  const [x1, y1, x2, y2] = e;
  if (!e.every(Number.isFinite)) throw new Error('cubic-bezier: every value must be a number');
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) throw new Error('cubic-bezier: x must be within [0,1]');
  const bez = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (t) => {
    if (t <= 0 || t >= 1) return t <= 0 ? 0 : 1;
    let lo = 0,
      hi = 1,
      s = t;
    for (let i = 0; i < 24; i++) {
      if (bez(x1, x2, s) < t) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
    return bez(y1, y2, s);
  };
}
