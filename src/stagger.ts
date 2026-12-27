import type { Cue, Target, To } from './types.js';

type Animation = Omit<Extract<Cue, { to: To }>, 'actor'>;

/** The same animation for many targets, each one `each` ms after the previous, or at `each(i)`. */
export function stagger(
  targets: Iterable<Target>,
  animation: Animation,
  each: number | ((index: number) => number) = 80,
): Cue {
  const delay = typeof each === 'number' ? (i: number) => i * each : each;
  const base = animation.delay ?? 0;
  return { par: Array.from(targets, (actor, i) => ({ ...animation, actor, delay: base + delay(i) })) } as Cue;
}
