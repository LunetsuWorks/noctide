import type { Cue, Target, To } from './types.js';
import { isSelector, select, valuesFor } from './values.js';

type Animation = Omit<Extract<Cue, { to: To }>, 'actor'>;

export interface StaggerOptions {
  /** ms between neighbours. Default 80. */
  each?: number;
  /** Where it starts. Default 'start'. A number is an index. */
  from?: 'start' | 'center' | 'end' | 'edges' | 'random' | number;
  /** Targets are laid out in rows of this many, and delays follow the distance. */
  columns?: number;
}

function spread(count: number, { each = 80, from = 'start', columns }: StaggerOptions): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  if (from === 'random') {
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [all[i], all[j]] = [all[j]!, all[i]!];
    }
    return all.map((place) => place * each);
  }
  if (columns !== undefined && !(columns >= 1)) throw new RangeError('stagger: columns must be 1 or more');
  if (typeof from === 'number' && count && !(from >= 0 && from < count)) {
    throw new RangeError(`stagger: from ${from} is not one of the ${count} targets`);
  }
  const width = columns ?? count;
  const at = (i: number) => [i % width, Math.floor(i / width)] as const;
  const [right, bottom] = [Math.min(width, count) - 1, Math.ceil(count / width) - 1];
  const origin =
    typeof from === 'number'
      ? at(from)
      : from === 'start'
        ? [0, 0]
        : from === 'end'
          ? at(count - 1)
          : [right / 2, bottom / 2];
  const far = all.map((i) => Math.hypot(at(i)[0] - origin[0]!, at(i)[1] - origin[1]!));
  // 'edges' is 'center' backwards; both start at zero
  const max = Math.max(...far),
    min = Math.min(...far);
  return far.map((d) => (from === 'edges' ? max - d : from === 'center' ? d - min : d) * each);
}

/** The same animation for many targets, each one `each` ms after the previous, at `each(i)`, or spread by options. */
export function stagger(
  targets: Iterable<Target>,
  animation: Animation,
  each: number | ((index: number) => number) | StaggerOptions = 80,
): Cue {
  // without a document a selector matches nothing, instead of being split into characters
  const list: Target[] = isSelector(targets) ? (select(targets) ?? []) : Array.from(targets);
  if (!list.length && isSelector(targets) && typeof document !== 'undefined') {
    throw new Error(`stagger: nothing matches "${targets}"`);
  }
  const delays =
    typeof each === 'object'
      ? spread(list.length, each)
      : list.map((_, i) => (typeof each === 'number' ? i * each : each(i)));
  const par = list.map((actor, i) => {
    const own = valuesFor(animation, i, list.length);
    return { ...own, actor, delay: ((own.delay as number | undefined) ?? 0) + delays[i]! };
  });
  return { par } as Cue;
}
