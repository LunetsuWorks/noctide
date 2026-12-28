import type { Cue, Target, Targets } from './types.js';

export function listTargets(t: Targets): Target[] {
  // a name is iterable too, and a missing element must still reach the engine's error
  if (typeof t === 'string' || !t || 'style' in t || !(Symbol.iterator in t)) return [t as Target];
  const list = Array.from(t as Iterable<Target>);
  // a vector that iterates its own numbers is one target
  return list.length && typeof list[0] === 'number' ? [t as Target] : list;
}

type Animate = Omit<Extract<Cue, { to: unknown }>, 'actor'>;

/** Replaces the functions in `to`, `from` and `delay` with their value for one target. */
export function valuesFor<T extends Animate>(cue: T, index: number, count: number): T {
  const one = (v: unknown): unknown => (typeof v === 'function' ? v(index, count) : v);
  const all = (o: object) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.map(one) : one(v)]));
  return {
    ...cue,
    to: all(cue.to),
    ...(cue.from && { from: all(cue.from) }),
    ...(cue.delay !== undefined && { delay: one(cue.delay) }),
  } as T;
}
