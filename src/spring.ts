export interface SpringConfig {
  stiffness?: number;
  damping?: number;
  mass?: number;
  /** Roughly the ms it takes to arrive. Replaces stiffness, damping and mass. */
  duration?: number;
  /** 0 doesn't overshoot, closer to 1 bounces more. Default 0 with `duration`. */
  bounce?: number;
}

/** Analytic spring: a pure function of time, so seek, reverse and skip work. */
export function spring(cfg: SpringConfig) {
  let { stiffness: k = 170, damping: c = 18, mass: m = 1 } = cfg;
  if (cfg.duration !== undefined || cfg.bounce !== undefined) {
    const { duration = 500, bounce = 0 } = cfg;
    if (!(duration > 0 && bounce >= 0 && bounce < 1)) {
      throw new Error('spring: duration must be > 0 and bounce from 0 to less than 1');
    }
    const natural = (2 * Math.PI * 1000) / duration;
    [k, c, m] = [natural * natural, 2 * (1 - bounce) * natural, 1];
  }
  if (!(k > 0 && c > 0 && m > 0)) throw new Error('spring: stiffness, damping and mass must be > 0');
  const w = Math.sqrt(k / m),
    z = c / (2 * Math.sqrt(k * m));
  const critical = Math.abs(z - 1) < 1e-4;
  const rate = z <= 1 || critical ? z * w : w * (z - Math.sqrt(z * z - 1));
  return {
    /** Time (ms) until about 0.1% of the motion remains. */
    duration: ((critical || z > 1 ? 9.2 : 6.9) / rate) * 1000,
    at(from: number, to: number, v0: number, sec: number): number {
      const x0 = from - to;
      if (critical) return to + (x0 + (v0 + w * x0) * sec) * Math.exp(-w * sec);
      if (z < 1) {
        const wd = w * Math.sqrt(1 - z * z);
        return to + Math.exp(-z * w * sec) * (x0 * Math.cos(wd * sec) + ((v0 + z * w * x0) / wd) * Math.sin(wd * sec));
      }
      const s = w * Math.sqrt(z * z - 1),
        r1 = -z * w + s,
        r2 = -z * w - s;
      const c2 = (v0 - r1 * x0) / (r2 - r1);
      return to + (x0 - c2) * Math.exp(r1 * sec) + c2 * Math.exp(r2 * sec);
    },
  };
}
