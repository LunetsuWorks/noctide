import type { Fx } from './types.js';

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};
const noise = (t: number, seed: number) => {
  const i = Math.floor(t),
    f = t - i,
    u = f * f * (3 - 2 * f);
  return hash(i + seed) * (1 - u) + hash(i + 1 + seed) * u;
};

export const BUILTIN_FX: Record<string, Fx> = {
  /** Without `duration`, shakes without decay. */
  shake: (ms, { intensity = 14, rotation = 1, frequency = 28, duration = 0, seed = 1 }) => {
    const k = duration ? Math.max(0, 1 - ms / duration) ** 2 : 1;
    const t = (ms / 1000) * frequency;
    return {
      x: noise(t, seed) * intensity * k,
      y: noise(t, seed + 57) * intensity * k,
      rotate: noise(t, seed + 113) * rotation * k,
    };
  },
  float: (ms, { amplitude = 6, period = 3200 }) => ({
    y: Math.sin((ms / period) * Math.PI * 2) * amplitude,
  }),
  breathe: (ms, { amount = 0.012, period = 4200 }) => ({
    scale: 1 + ((1 - Math.cos((ms / period) * Math.PI * 2)) / 2) * amount,
  }),
};
