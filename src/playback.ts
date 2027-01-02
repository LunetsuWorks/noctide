import { resolveEase } from './ease.js';
import { spring, type SpringConfig } from './spring.js';
import { Run } from './run.js';
import type { Cue, Layer, Prop, Props, FxParams, Target, Targets } from './types.js';
import { checkProp, isValue, isLength, isOffset, knownUnit, parseValue, toKebab, type Parsed } from './css.js';
import { DEFAULTS } from './types.js';
import { valuesFor } from './values.js';
import { sameShape, template, toShape, type Shape } from './shape.js';

type Repeats = { repeat?: number; yoyo?: boolean; repeatDelay?: number };

export interface Segment {
  kind: 'seg';
  at: number;
  dur: number;
  actor: string;
  prop: Prop;
  channel: string;
  to: number[];
  from?: number;
  ease: (t: number) => number;
  repeat: number;
  yoyo: boolean;
  times?: number[];
  eases?: ((t: number) => number)[];
  spring?: ReturnType<typeof spring>;
  /** CSS lengths and composite values. No `unit` keeps the element's current one. */
  css?: SeedInfo;
  /** For each value in `to`, how it changes the starting value. */
  relative?: (string | undefined)[];
  /** Plays backwards, inside a yoyo group. */
  mirror?: boolean;
  /** The step this one repeats. */
  of?: Segment;
  loop?: Loop;
  /** Ends on `auto`: the fixed size is dropped when the step completes. */
  auto?: boolean;
  /** Added on top of the property instead of replacing it. */
  add?: boolean;
  modify?: (value: number) => number;
}
/** A stretch that plays forever: `length` ms starting at `at`. */
export interface Loop {
  at: number;
  length: number;
}
export interface SeedInfo {
  unit?: string;
  /** Composite values only. */
  shape?: { template: string; to: number[]; from: boolean };
}
export interface Watch {
  kind: 'update';
  at: number;
  dur: number;
  fn: (progress: number) => void;
  mirror?: boolean;
  loop?: Loop;
}
type Track = Segment & { path: number[]; end: number; v0: number; unit?: string };
type Call = string | ((context: { skipping: boolean }) => void);

const span = (s: Segment) => s.dur * (s.repeat + 1);
const forever = (repeat: unknown) => repeat === Infinity || repeat === -1;
/** Where `now` falls inside a loop: the first pass as is, later passes in (at, at + length]. */
function fold(now: number, loop?: Loop): number {
  if (!loop || now <= loop.at + loop.length) return now;
  const past = now - loop.at;
  return loop.at + (past % loop.length || loop.length);
}

function valueAt(s: Track, ms: number): number {
  if (ms >= span(s) || s.dur === 0) return s.end;
  if (ms <= 0) return s.path[0]!;
  const k = Math.floor(ms / s.dur);
  let p = (ms - k * s.dur) / s.dur;
  const back = s.yoyo && k % 2 === 1;
  // a spring's own yoyo plays forward on the way back; a yoyo group rewinds it like the rest
  if (s.spring) {
    const [a, b] = back ? [s.path[1]!, s.path[0]!] : [s.path[0]!, s.path[1]!];
    return s.spring.at(a, b, k === 0 ? s.v0 : 0, (p * s.dur) / 1000);
  }
  if (back) p = 1 - p;
  const n = s.path.length - 1,
    e = s.ease(p);
  const start = (i: number) => (i === 0 ? 0 : s.times ? s.times[i - 1]! : i / n);
  let i = 0;
  while (i < n - 1 && e >= start(i + 1)) i++;
  let u = s.times ? (e - start(i)) / (start(i + 1) - start(i)) : e * n - i;
  // an overshooting main ease leaves 0..1, where a segment ease means nothing
  if (s.eases && u >= 0 && u <= 1) u = s.eases[i]!(u);
  return s.path[i]! + (s.path[i + 1]! - s.path[i]!) * u;
}
const sample = (s: Track, ms: number) => valueAt(s, s.mirror ? span(s) - ms : ms);
/** Where the step leaves the value. */
const final = (s: Track) => (s.mirror ? s.path[0]! : s.end);
export type Event =
  | { kind: 'call'; at: number; name: Call; arg: unknown; onSkip: 'run' | 'omit'; loop?: Loop }
  | { kind: 'fx'; at: number; actor: string; id: string; name: string; dur?: number; params: FxParams; loop?: Loop }
  | { kind: 'stopFx'; at: number; actor: string; id: string; loop?: Loop }
  | { kind: 'text'; at: number; actor: string; prop: string; value: string; loop?: Loop };
export type Item = Segment | Event | Watch;

export interface Plan {
  items: Item[];
  total: number;
  labels: Record<string, number>;
}

export interface Catalog {
  resolve(target: Target): string;
  /** Turns selectors into their elements. */
  expand(targets: Targets): Target[];
  hasFx(name: string): boolean;
  hasCommand(name: string): boolean;
  /** The value a target has now. */
  current(actor: string, prop: string): number | string;
  /** A variable whose current value has a unit. */
  hasUnit(actor: string, prop: string): boolean;
  /** Builds a scene registered with defineCue(). */
  cue(name: string, params: Record<string, unknown>): Cue;
  /** The values of a `bind()` actor. */
  bound(actor: string): { has(name: string): boolean } | undefined;
  /** Units, besides px, that `x`, `y` or `z` of this actor already use. */
  units(actor: string, axis: string): string[];
  /** The px that `auto` would give this property now. */
  measure(actor: string, prop: 'width' | 'height'): number;
}

const time = (n: number, label: string) => {
  if (!Number.isFinite(n) || n < 0) throw new Error(`invalid ${label}: ${n}`);
  return n;
};

/** Numbers additive channels, so two plays never share one. */
let added = 0;

/** Validates everything up front so a bad cue fails as a whole. */
export function compile(cue: Cue, cat: Catalog, pxOnly = false): Plan {
  const items: Item[] = [];
  /** Units used so far by each offset, so a plain value can zero them. */
  const offsets = new Map<string, Set<string>>();

  const labels = new Map<string, number>();
  const declare = (c: Cue, at: number) => {
    if (c.label === undefined) return;
    if (!/^[A-Za-z_]\w*$/.test(c.label)) throw new Error(`Invalid label: "${c.label}" (use letters, digits and _)`);
    if (labels.has(c.label)) throw new Error(`Duplicate label: "${c.label}"`);
    labels.set(c.label, at);
  };
  const where = (p: unknown, base: number, prevStart: number, prevEnd: number): number => {
    let t: number;
    if (typeof p === 'number') {
      if (!Number.isFinite(p)) throw new Error(`Invalid position: ${p}`);
      t = base + p;
    } else {
      const m = typeof p === 'string' ? /^(<|>|[A-Za-z_]\w*)(?:([+-])(\d+(?:\.\d+)?))?$/.exec(p.trim()) : null;
      if (!m) throw new Error(`Invalid position: ${JSON.stringify(p)} (use ms, a label, '<' or '>', with +/- ms)`);
      const anchor = m[1] === '<' ? prevStart : m[1] === '>' ? prevEnd : labels.get(m[1]!);
      if (anchor === undefined) throw new Error(`Unknown label: "${m[1]}" (declare it before use)`);
      t = anchor + (m[2] ? (m[2] === '-' ? -1 : 1) * Number(m[3]) : 0);
    }
    if (!(t >= 0)) throw new Error(`Position before the cue starts: ${JSON.stringify(p)}`);
    return t;
  };
  /** seq: children start where the group ends; par: at group start. `at` overrides. */
  const group = (list: Cue[], at: number, sequential: boolean): number => {
    let end = at,
      prevStart = at,
      prevEnd = at;
    for (const child of list) {
      let start = sequential ? end : at;
      if (child.at !== undefined) start = where(child.at, at, prevStart, prevEnd);
      if (start === Infinity) throw new Error('Nothing can start after an infinite repeat');
      declare(child, start);
      const childEnd = walk(child, start);
      prevStart = start;
      prevEnd = childEnd;
      end = Math.max(end, childEnd);
    }
    return end;
  };

  /** Copies of everything a group added, one set for each extra time. */
  const again = (c: Repeats, first: number, at: number, end: number): number => {
    const gap = time(c.repeatDelay ?? 0, 'repeatDelay');
    if (forever(c.repeat)) return loop(first, at, end, !!c.yoyo, gap);
    const repeat = c.repeat ?? 0;
    if (!Number.isInteger(repeat) || repeat < 0) throw new Error(`Invalid repeat: ${repeat}`);
    if (repeat && end === Infinity) throw new Error('A group with an infinite step cannot repeat');
    if (!repeat) return end;
    const length = end - at;
    const once = items.slice(first);
    for (let k = 1; k <= repeat; k++) {
      const back = !!c.yoyo && k % 2 === 1;
      for (const it of once) {
        const size =
          it.kind === 'seg' ? span(it) : it.kind === 'update' ? it.dur : it.kind === 'fx' ? (it.dur ?? 0) : 0;
        const offset = back ? length - (it.at - at) - size : it.at - at;
        const copy: Item = { ...it, at: at + k * (length + gap) + offset };
        if (copy.kind === 'seg') copy.of = (it as Segment).of ?? (it as Segment);
        if (copy.kind === 'seg' || copy.kind === 'update') copy.mirror = back !== !!copy.mirror;
        items.push(copy);
      }
    }
    return end + (length + gap) * repeat;
  };

  /** Turns everything added since `first` into a stretch that never ends. */
  const loop = (first: number, at: number, end: number, yoyo: boolean, gap = 0): number => {
    if (end === Infinity || items.slice(first).some((it) => it.loop)) {
      throw new Error('An infinite repeat cannot contain another one');
    }
    // there and back is one pass
    if (yoyo) end = again({ repeat: 1, yoyo, repeatDelay: gap }, first, at, end);
    const length = end - at + gap;
    if (!(length > 0)) throw new Error('An infinite repeat needs a duration');
    const stretch = { at, length };
    for (const it of items.slice(first)) it.loop = stretch;
    return Infinity;
  };

  const callback = (at: number, fn?: () => void) => {
    if (fn && at !== Infinity) items.push({ kind: 'call', at, name: () => fn(), arg: undefined, onSkip: 'run' });
  };

  // a one-shot iterable can only be read once
  const seen = new Map<Targets, Target[]>();
  const expand = (targets: Targets): Target[] => {
    let list = seen.get(targets);
    if (!list) seen.set(targets, (list = cat.expand(targets)));
    return list;
  };

  let depth = 0;
  const walk = (c: Cue, at: number): number => {
    // only from: the end is whatever the target has now
    if ('actor' in c && 'from' in c && c.from && !('to' in c && c.to)) c = { ...c, to: {} } as Cue;
    let start = at;
    let own: Extract<Cue, { to: unknown }>[] | undefined;
    if ('to' in c) {
      const count = expand(c.actor).length;
      own = Array.from({ length: count }, (_, i) => valuesFor(c as Extract<Cue, { to: unknown }>, i, count));
      const delays = own.map((v) => time((v.delay as number | undefined) ?? 0, 'delay'));
      if (delays.length) start = at + Math.min(...delays);
    }
    callback(start, c.onStart);
    const end = step(c, at, own);
    if (c.onUpdate && end !== Infinity) items.push({ kind: 'update', at: start, dur: end - start, fn: c.onUpdate });
    callback(end, c.onComplete);
    return end;
  };

  const step = (c: Cue, at: number, own?: Extract<Cue, { to: unknown }>[]): number => {
    if ('cue' in c) {
      if (++depth > 50) throw new Error(`Cue calls itself: "${c.cue}"`);
      // labels inside a cue are its own, so it can be used more than once
      const outer = [...labels];
      labels.clear();
      const end = walk(cat.cue(c.cue, c.with ?? {}), at);
      labels.clear();
      for (const [name, time] of outer) labels.set(name, time);
      depth--;
      return end;
    }
    if ('seq' in c) return again(c, items.length, at, group(c.seq, at, true));
    if ('par' in c) return again(c, items.length, at, group(c.par, at, false));
    if ('wait' in c) return at + time(c.wait, 'wait');
    if ('call' in c) {
      if (typeof c.call === 'string' && !cat.hasCommand(c.call)) throw new Error(`Unregistered command: "${c.call}"`);
      items.push({ kind: 'call', at, name: c.call, arg: c.arg, onSkip: c.onSkip ?? 'run' });
      return at;
    }
    if ('stopFx' in c) {
      for (const t of expand(c.actor)) items.push({ kind: 'stopFx', at, actor: cat.resolve(t), id: c.stopFx });
      return at;
    }
    if ('fx' in c) {
      if (!cat.hasFx(c.fx)) throw new Error(`Unknown effect: "${c.fx}"`);
      const dur = c.duration === undefined ? undefined : time(c.duration, 'duration');
      for (const t of expand(c.actor)) {
        items.push({
          kind: 'fx',
          at,
          actor: cat.resolve(t),
          id: c.id ?? c.fx,
          name: c.fx,
          dur,
          params: { ...c.params, ...(dur === undefined ? {} : { duration: dur }) },
        });
      }
      return at + (dur ?? 0);
    }
    const targets = expand(c.actor);
    // with a pause in between, the step is compiled once and repeated as a group
    const paused = !!c.repeatDelay && !!c.repeat;
    const first = items.length;
    let end = at,
      begin = Infinity;
    targets.forEach((target, i) => {
      const one = paused ? { ...own![i]!, repeat: 0, yoyo: false } : own![i]!;
      begin = Math.min(begin, at + ((one.delay as number | undefined) ?? 0));
      end = Math.max(end, animate(one, target, at));
    });
    return paused && targets.length ? again(c, first, begin, end) : end;
  };

  const animate = (c: Extract<Cue, { to: unknown }>, target: Target, at: number): number => {
    const start = at + time((c.delay as number | undefined) ?? 0, 'delay');
    const first = items.length;
    const sp = c.spring ? spring(c.spring === true ? {} : c.spring) : undefined;
    const dur = sp ? sp.duration : time(c.duration ?? 0, 'duration');
    const infinite = forever(c.repeat);
    const repeat = infinite ? 0 : (c.repeat ?? 0);
    if (!Number.isInteger(repeat) || repeat < 0) throw new Error(`Invalid repeat: ${repeat}`);
    const yoyo = c.yoyo ?? false;
    const ease = resolveEase(c.ease ?? (c.eases ? 'linear' : undefined));
    const times = c.times;
    if (times && (times.some((t, i) => !(t > (times[i - 1] ?? 0))) || times[times.length - 1] !== 1)) {
      throw new Error('times: give increasing values above 0, ending at 1');
    }
    const eases = c.eases?.map((e) => resolveEase(e));
    if (sp && (times || eases)) throw new Error('spring does not accept times or eases');
    const id = cat.resolve(target);
    const bound = cat.bound(id);
    const norm = (k: string) =>
      k.startsWith('attr:')
        ? `--${k}`
        : bound?.has(k)
          ? `--${k}`
          : Object.hasOwn(DEFAULTS, k) || k.startsWith('--')
            ? k
            : toKebab(k);
    const fromMap = new Map(
      Object.entries(c.from ?? {})
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [norm(k), v] as const),
    );
    const current = !Object.keys(c.to).length;
    const to: Record<string, unknown> = current
      ? Object.fromEntries([...fromMap.keys()].map((name) => [name, cat.current(id, name)]))
      : c.to;
    const known = new Set<string>();
    const seg = (
      prop: Prop,
      to: number[],
      from: number | undefined,
      css?: SeedInfo,
      relative?: Segment['relative'],
    ) => {
      if (sp && to.length > 1) throw new Error(`spring does not accept keyframes (${id}.${prop})`);
      for (const [name, list] of [
        ['times', times],
        ['eases', eases],
      ] as const) {
        if (list && list.length !== to.length) throw new Error(`${name}: give one per keyframe (${id}.${prop})`);
      }
      items.push({
        times,
        eases,
        kind: 'seg',
        at: start,
        dur,
        actor: id,
        prop,
        channel: c.add ? `${id}|${prop}|+${++added}` : `${id}|${prop}`,
        add: c.add,
        modify: c.modifier,
        to,
        from,
        ease,
        repeat,
        yoyo,
        spring: sp,
        css,
        relative,
      });
    };
    /** Splits '+=10px' into the operator and the value. */
    const operand = (v: unknown): [string | undefined, unknown] => {
      const m = typeof v === 'string' ? /^\s*([+*-])=\s*(.+)$/.exec(v) : null;
      return m ? [m[1], m[2]] : [undefined, v];
    };
    /** Strings with several numbers: clip-path, box-shadow, a path. */
    const composite = (name: string, key: string, list: unknown[], from: unknown) => {
      const shapes = [...list, ...(from === undefined ? [] : [from])].map((v) =>
        typeof v === 'string' || typeof v === 'number' ? toShape(String(v)) : null,
      );
      const first = shapes[0];
      if (!first || shapes.some((s) => !s || !sameShape(first, s))) {
        throw new Error(`Invalid value in ${id}.${key}: every value needs the same text around the numbers`);
      }
      // a zero may have no unit, so take each unit from whoever has one
      const units = first.units.map((_, i) => shapes.map((s) => s!.units[i]!).find(Boolean) ?? '');
      const start = from === undefined ? undefined : (shapes[shapes.length - 1] as Shape);
      const to = (shapes as Shape[]).slice(0, list.length);
      const saved = template({ ...first, units });
      first.values.forEach((_, i) => {
        const values = to.map((s) => s.values[i]!);
        seg(`${name}~${i}`, values, start?.values[i], {
          shape: { template: saved, to: to[to.length - 1]!.values, from: !!start },
        });
      });
    };
    for (const [key, raw] of Object.entries(to)) {
      if (raw === undefined) continue;
      const name = norm(key);
      known.add(name);
      let from = fromMap.get(name);
      if (from === 'auto' && (name === 'width' || name === 'height')) from = `${cat.measure(id, name)}px`;
      const list = Array.isArray(raw) ? raw : [raw];
      const split = list.map(operand);
      const relative = split.some(([op]) => op) ? split.map(([op]) => op) : undefined;
      let values = split.map(([, v]) => v);
      let auto = false;
      if ((name === 'width' || name === 'height') && values.includes('auto')) {
        auto = values[values.length - 1] === 'auto';
        const size = `${cat.measure(id, name)}px`;
        values = values.map((v) => (v === 'auto' ? size : v));
      }
      const direct = name.startsWith('--') && (name.startsWith('--attr:') || !!bound?.has(name.slice(2)));
      // '+=10' on a variable such as 1rem keeps its unit
      const plain =
        !(relative && name.startsWith('--') && !direct && cat.hasUnit(id, name)) &&
        [...values, from].every(
          (v) => v === undefined || typeof v === 'number' || (!!relative && Number.isFinite(Number(v))),
        );
      const numeric = Object.hasOwn(DEFAULTS, name) || direct || (name.startsWith('--') && plain);
      if (c.add && !numeric) throw new Error(`add only works on numbers (${id}.${key})`);
      if (name === 'x' || name === 'y' || name === 'z') {
        offset(id, name, key, values, from, relative, !!c.add, seg);
        continue;
      }
      if (numeric) {
        if (direct && !relative && [...values, from].some((v) => typeof v === 'string')) {
          composite(name, key, values, from);
          continue;
        }
        const to = values.map((v) => (typeof v === 'string' && relative ? Number(v) : v)) as number[];
        if (!to.length || !to.every(Number.isFinite) || (from !== undefined && !Number.isFinite(from))) {
          throw new Error(
            `Non-numeric value in ${id}.${key} (lengths and colors only work on CSS properties and variables, not opacity, scale...)`,
          );
        }
        seg(name, to, from as number | undefined, undefined, relative);
        continue;
      }
      const bad = name.startsWith('--') ? null : checkProp(name);
      if (bad) throw new Error(`${bad}: "${key}"`);
      // a step with no duration just sets the text, so there is nothing to read or to mix
      const last = values[values.length - 1];
      if (
        !dur &&
        !sp &&
        !relative &&
        from === undefined &&
        typeof last === 'string' &&
        !parseValue(last) &&
        isValue(name, last)
      ) {
        items.push({ kind: 'text', at: start, actor: id, prop: name, value: last });
        continue;
      }
      const parsed = values.map(parseValue);
      const first = parsed[0];
      const f = from === undefined ? undefined : parseValue(from);
      if (!relative && (!first || parsed.some((p) => !p) || (from !== undefined && !f))) {
        composite(name, key, values, from);
        continue;
      }
      if (!first || parsed.some((p) => !p || p.kind !== first.kind) || (from !== undefined && f?.kind !== first.kind)) {
        throw new Error(`Invalid value in ${id}.${key}: use numbers, lengths ('50%') or colors, without mixing`);
      }
      if (first.kind === 'color') {
        if (relative) throw new Error(`Colors can't be relative: ${id}.${key}`);
        for (let i = 0; i < 4; i++) {
          seg(
            `${name}#${i}`,
            (parsed as Extract<Parsed, { kind: 'color' }>[]).map((p) => p.ch[i]!),
            f ? (f as Extract<Parsed, { kind: 'color' }>).ch[i] : undefined,
          );
        }
      } else {
        // the number after *= is a factor, not a length
        const lens = [...parsed.filter((_, i) => relative?.[i] !== '*'), ...(f ? [f] : [])] as Extract<
          Parsed,
          { kind: 'len' }
        >[];
        const units = new Set(lens.flatMap((p) => (p.unit ? [p.unit] : [])));
        if (units.size > 1) throw new Error(`Mixed units in ${id}.${key}: ${[...units].join(' and ')}`);
        const unit = [...units][0];
        if (unit !== undefined && !knownUnit(unit)) throw new Error(`Unknown unit in ${id}.${key}: "${unit}"`);
        seg(
          name,
          (parsed as Extract<Parsed, { kind: 'len' }>[]).map((p) => p.n),
          f ? (f as Extract<Parsed, { kind: 'len' }>).n : undefined,
          { unit },
          relative,
        );
        (items[items.length - 1] as Segment).auto = auto;
      }
    }
    for (const key of fromMap.keys()) {
      if (!known.has(key)) throw new Error(`"from.${key}" without "to.${key}" in ${id}`);
    }
    if (infinite) return loop(first, start, start + dur, yoyo);
    return start + dur * (repeat + 1);
  };

  /**
   * `x`, `y` and `z` are a px part plus one part per other unit. A plain value sets all of them
   * (the others to 0); a relative one changes only its unit.
   */
  const offset = (
    id: string,
    name: string,
    key: string,
    values: unknown[],
    from: unknown,
    relative: Segment['relative'],
    add: boolean,
    seg: (prop: Prop, to: number[], from?: number, css?: SeedInfo, relative?: Segment['relative']) => void,
  ): void => {
    const read = (v: unknown): { n: number; unit: string } => {
      if (typeof v === 'number') return { n: v, unit: 'px' };
      const m =
        typeof v === 'string' ? /^\s*(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z]+|%)?\s*$/.exec(v.toLowerCase()) : null;
      const unit = m?.[2] ?? 'px';
      const ok = m && (m[2] || relative) && isLength(unit) && !(name === 'z' && unit === '%');
      return { n: ok ? Number(m[1]) : NaN, unit };
    };
    const to = values.map(read);
    const start = from === undefined ? undefined : read(from);
    if (!to.length || [...to, ...(start ? [start] : [])].some((v) => !Number.isFinite(v.n))) {
      throw new Error(`Invalid value in ${key}: use a number (px) or a length such as '50vw'`);
    }
    const known = offsets.get(`${id}|${name}`) ?? new Set(cat.units(id, name));
    offsets.set(`${id}|${name}`, known);
    for (const v of [...to, ...(start ? [start] : [])]) if (v.unit !== 'px') known.add(v.unit);
    // % has always been reset together with px
    const all = ['px', ...(name === 'z' || add ? [] : ['%']), ...known];
    for (const unit of new Set(all)) {
      // flip and drag move in px and must leave the other parts as they are
      if (pxOnly && unit !== 'px') continue;
      const touched = (v: { unit: string }, i: number) =>
        relative?.[i] ? relative[i] === '*' || v.unit === unit : !add || v.unit === unit;
      if (!to.some(touched)) continue;
      const list = to.map((v, i) => (relative?.[i] === '*' ? v.n : v.unit === unit ? v.n : 0));
      const ops = relative?.map((op, i) => (op && !touched(to[i]!, i) ? '+' : op));
      const begin = start === undefined ? undefined : start.unit === unit ? start.n : 0;
      seg(unit === 'px' ? name : unit === '%' ? `${name}%` : `${name}:${unit}`, list, begin, undefined, ops);
    }
  };

  if (cue.at !== undefined) throw new Error('"at" only applies to children of seq or par');
  declare(cue, 0);
  const total = walk(cue, 0);
  // One unit per length property per cue.
  const units = new Map<string, string>();
  for (const it of items) {
    if (it.kind !== 'seg' || !it.css?.unit) continue;
    const prev = units.get(it.channel);
    if (prev && prev !== it.css.unit)
      throw new Error(`Mixed units in ${it.actor}.${it.prop} within one cue (${prev} and ${it.css.unit})`);
    units.set(it.channel, it.css.unit);
  }
  for (const it of items)
    if (it.kind === 'seg' && it.css && !it.css.unit && units.has(it.channel)) it.css.unit = units.get(it.channel);
  items.sort((a, b) => a.at - b.at);

  const busyUntil = new Map<string, number>();
  const looping = new Map<string, Loop>();
  for (const it of items) {
    if (it.kind !== 'seg') continue;
    const held = looping.get(it.channel);
    if (it.loop) looping.set(it.channel, it.loop);
    if ((held && held !== it.loop) || it.at < (busyUntil.get(it.channel) ?? 0) - 1e-6) {
      throw new Error(`Cue conflict: two simultaneous steps on ${it.actor}.${it.prop.split('#')[0]}`);
    }
    busyUntil.set(it.channel, it.at + span(it));
  }
  return { items, total, labels: Object.fromEntries(labels) };
}

export interface Host {
  read(actor: string, prop: Prop): number;
  /** Reads the CSS once, before the first write. Returns the stored unit. */
  seed(actor: string, prop: Prop, css?: SeedInfo): string | undefined;
  write(actor: string, prop: Prop, v: number, velocity?: number, add?: string): void;
  velocity(actor: string, prop: Prop): number;
  /** Writes a value that is not animated. */
  text(actor: string, prop: string, value: string): void;
  call(name: Call, arg: unknown, skipping: boolean): void;
  startFx(actor: string, id: string, name: string, params: FxParams, dur?: number): void;
  stopFx(actor: string, id: string): void;
  readonly reducedMotion: boolean;
  wake(): void;
  /** Hands a size back to the layout. */
  release(actor: string, prop: Prop): void;
  /** Renders what was written outside a frame. */
  flush(): void;
}

const MOTION = new Set<string>([
  ...['x', 'y', 'z', 'rotate', 'rotateX', 'rotateY', 'skewX', 'skewY', 'scale', 'scaleX', 'scaleY'],
]);

/** The browser animation that shows a run off the main thread. */
export interface Mirror {
  /** ms on the browser clock, or `null` while it can't lead. */
  time(): number | null;
  sync(position: number, rate: number, seek?: boolean): void;
}
export interface Value {
  s: Track;
  v: number;
  velocity: number;
}

export class Playback extends Run {
  private time = 0;
  private skipping = false;
  private dir = 1;
  private rate = 1;
  paused = false;
  /** @internal */
  mirror?: Mirror;
  /** @internal Speed of the layer, for the mirror. */
  layerSpeed: () => number = () => 1;
  /** Driven by the viewport, not the clock: not `busy`, no loop. */
  held = false;
  private readonly tracks = new Map<string, Track[]>();
  /** `due` is the next time each command or effect runs. */
  private readonly events: (Event & { due: number })[];
  private readonly watches: (Watch & { last?: number })[];
  private myFx: { actor: string; id: string }[] = [];
  /** Channels still owned by this playback. */
  readonly channels: Set<string>;
  private readonly hadChannels: boolean;

  constructor(
    private readonly plan: Plan,
    private readonly host: Host,
    layer: Layer,
    onEnd: (r: Run) => void,
    private readonly onRevive: () => boolean,
  ) {
    super(layer, onEnd);
    this.channels = new Set(plan.items.flatMap((i) => (i.kind === 'seg' ? [i.channel] : [])));
    this.hadChannels = this.channels.size > 0;
    this.events = plan.items.flatMap((i) => (i.kind !== 'seg' && i.kind !== 'update' ? [{ ...i, due: i.at }] : []));
    this.watches = plan.items.flatMap((i) => (i.kind === 'update' ? [{ ...i }] : []));
  }

  /** Total duration in ms. */
  get duration(): number {
    return this.plan.total;
  }
  get position(): number {
    return this.time;
  }
  /** Rate of this playback, on top of its layer. 1 is normal, 0 freezes it. */
  get speed(): number {
    return this.rate;
  }
  set speed(v: number) {
    if (!Number.isFinite(v) || v < 0) throw new Error(`Invalid speed: ${v} (use reverse() to go back)`);
    this.rate = v;
    this.syncMirror();
    this.host.wake();
  }
  /** 0 to 1. With an infinite repeat it measures the first pass and then stays at 1. */
  get progress(): number {
    const end = this.firstPass();
    return end ? Math.min(1, this.time / end) : Number(!!this.reason);
  }
  set progress(p: number) {
    this.seek(p * this.firstPass());
  }

  private firstPass(): number {
    if (Number.isFinite(this.plan.total)) return this.plan.total;
    return Math.max(
      ...this.plan.items.map((i) =>
        i.loop ? i.loop.at + i.loop.length : i.at + (i.kind === 'seg' ? span(i) : 'dur' in i ? (i.dur ?? 0) : 0),
      ),
    );
  }
  /** Time (ms) of each label. */
  get labels(): Readonly<Record<string, number>> {
    return this.plan.labels;
  }

  /** Resolves every start value up front: exact seek/reverse, no flash before `from`. */
  prime(): void {
    const built = new Map<Segment, Track>();
    for (const it of this.plan.items) {
      // set before the steps that follow read their start values
      if (it.kind === 'text' && it.at === 0) this.host.text(it.actor, it.prop, it.value);
      if (it.kind !== 'seg') continue;
      const list = this.tracks.get(it.channel) ?? [];
      const prev = list[list.length - 1];
      this.tracks.set(it.channel, list);
      // a repeated step moves between the same two values as the first time
      const original = it.of && built.get(it.of);
      if (original) {
        list.push({ ...original, at: it.at, mirror: it.mirror, v0: 0 });
        continue;
      }
      const unit = this.host.seed(it.actor, it.prop, it.css);
      const start = it.from ?? (prev ? final(prev) : it.add ? 0 : this.host.read(it.actor, it.prop));
      const to = it.to.map((v, i) => {
        const op = it.relative?.[i];
        return op === '+' ? start + v : op === '-' ? start - v : op === '*' ? start * v : v;
      });
      const path = [start, ...to];
      const end = it.yoyo && it.repeat % 2 ? start : path[path.length - 1]!;
      // A spring interrupting another animation inherits its velocity.
      const v0 = !prev && !it.add && it.from === undefined ? this.host.velocity(it.actor, it.prop) : 0;
      const track = { ...it, path, end, v0, unit };
      built.set(it, track);
      list.push(track);
      if (!prev && it.from !== undefined) {
        this.host.write(it.actor, it.prop, it.from, 0, it.add ? it.channel : undefined);
      }
    }
  }

  update(dt: number): void {
    const clock = !this.paused && dt > 0 ? this.mirror?.time() : null;
    // while mirrored, the browser clock leads, so both stay together when frames are late
    this.advance(clock == null ? dt * this.rate : Math.max(0, (clock - this.time) * this.dir));
  }

  /** @internal Keeps the browser animation in step. */
  syncMirror(seek = false): void {
    this.mirror?.sync(this.time, this.paused ? 0 : this.rate * this.layerSpeed() * this.dir, seek);
  }

  /** @internal The steps, if this run can be shown by the browser. */
  get steps(): readonly Segment[] | null {
    const { items, total } = this.plan;
    const simple = items.every((i) => i.kind === 'seg' && !i.add && !i.modify && !i.auto);
    return simple && total > 0 && Number.isFinite(total) ? (items as Segment[]) : null;
  }

  private advance(dt: number): void {
    if (this.reason || this.paused) return;
    const t = Math.max(0, Math.min(this.time + dt * this.dir, this.plan.total));
    if (this.dir > 0) {
      if (!this.fire(t)) return;
    }
    this.apply(t);
    this.time = t;
    if (this.dir < 0) {
      if (t <= 0) this.end('reversed');
    } else if (t >= this.plan.total && !this.events.some((e) => e.due <= t)) {
      this.releaseAuto();
      this.end(this.skipping ? 'skipped' : 'completed');
    }
  }

  /** Commands and effects fire forward only, once per pass. */
  private fire(t: number): boolean {
    const offset = (e: Event) => (e.loop ? e.at - e.loop.at : 0);
    for (;;) {
      let it: (Event & { due: number }) | undefined;
      // on a tie, the end of one pass comes before the start of the next
      for (const e of this.events) {
        if (e.due <= t && (!it || e.due < it.due || (e.due === it.due && offset(e) > offset(it)))) it = e;
      }
      if (!it) return true;
      const now = it.due;
      // passes missed by a long jump are not replayed
      it.due = it.loop ? now + it.loop.length * Math.max(1, Math.floor((t - now) / it.loop.length)) : Infinity;
      this.apply(now);
      if (it.kind === 'call') {
        if (!this.skipping || it.onSkip === 'run') this.host.call(it.name, it.arg, this.skipping);
      } else if (it.kind === 'text') {
        this.host.text(it.actor, it.prop, it.value);
      } else if (it.kind === 'stopFx') {
        this.host.stopFx(it.actor, it.id);
      } else if (!(this.skipping && it.dur !== undefined)) {
        const { actor, id } = it;
        this.host.startFx(actor, id, it.name, it.params, it.dur);
        if (it.dur !== undefined && !this.myFx.some((f) => f.actor === actor && f.id === id)) {
          this.myFx.push({ actor, id });
        }
      }
      if (this.reason) return false;
      if (this.skipping && it.loop) it.due = Infinity;
    }
  }

  /** @internal The value of every channel at a time. */
  valuesAt(now: number): Value[] {
    const out: Value[] = [];
    const local = (loop?: Loop) => (this.skipping && loop ? Math.min(now, loop.at + loop.length) : fold(now, loop));
    for (const channel of this.channels) {
      const list = this.tracks.get(channel)!;
      let s = list[0]!;
      let wrapped = false;
      for (const next of list) {
        // between passes the value rests where the last step of the loop left it
        if (next.loop && local(next.loop) < now) {
          if (next.at <= local(next.loop) || !wrapped) s = next;
          wrapped = true;
        } else if (next.at <= now) s = next;
      }
      const t = local(s.loop);
      // before the first step of a new pass, the value rests where the last step left it
      if (wrapped && t < s.at) s = list.filter((x) => x.loop).pop()!;
      let ms = t - s.at;
      if (wrapped && ms < 0) ms = span(s);
      const rewound = this.dir < 0 && now <= 0;
      if (
        this.host.reducedMotion &&
        (MOTION.has(s.prop) || isOffset(s.prop)) &&
        !rewound &&
        (ms >= 0 || s.from !== undefined)
      )
        ms = span(s);
      const before = ms < 0 || (ms === 0 && s.dur > 0);
      const v = ms < 0 ? s.path[0]! : sample(s, before ? 0 : ms);
      const moving = !before && ms < span(s);
      const velocity = moving ? (sample(s, ms + 1) - v) * 1000 * this.dir * this.rate : 0;
      out.push({ s, v: s.modify && !s.prop.includes('#') ? s.modify(v) : v, velocity });
    }
    return out;
  }

  private apply(now: number): void {
    const local = (loop?: Loop) => (this.skipping && loop ? Math.min(now, loop.at + loop.length) : fold(now, loop));
    for (const { s, v, velocity } of this.valuesAt(now)) {
      this.host.write(s.actor, s.prop, v, velocity, s.add ? s.channel : undefined);
    }
    for (const w of this.watches) {
      const t = local(w.loop);
      if (w.last === undefined && (t < w.at || (t === w.at && w.dur > 0))) continue;
      const raw = w.dur ? Math.max(0, Math.min(1, (t - w.at) / w.dur)) : Number(t >= w.at);
      const progress = w.mirror ? 1 - raw : raw;
      if (progress === w.last) continue;
      w.last = progress;
      this.host.call(() => w.fn(progress), undefined, this.skipping);
    }
  }

  pause(): void {
    this.paused = true;
    this.syncMirror();
  }
  resume(): void {
    this.paused = false;
    this.syncMirror();
    this.held = false;
    this.host.wake();
  }
  /** @internal */
  hold(): void {
    this.held = this.paused = true;
  }
  /** @internal Lets calls and effects run again, after going back to the start. */
  rewind(): void {
    for (const e of this.events) e.due = e.at;
    for (const w of this.watches) delete w.last;
  }

  /** Brings a finished playback back, if it still owns something to play. */
  private reopen(): boolean {
    const done = this.reason === 'completed' || this.reason === 'skipped' || this.reason === 'reversed';
    if (!done || (this.hadChannels && !this.channels.size) || !this.onRevive()) return false;
    this.revive();
    this.skipping = false;
    return true;
  }

  /** Plays again from the start, commands included. Does nothing if cancelled or interrupted. */
  restart(): void {
    if (this.reason && !this.reopen()) return;
    for (const f of this.myFx) this.host.stopFx(f.actor, f.id);
    this.rewind();
    this.time = 0;
    this.dir = 1;
    this.skipping = false;
    this.paused = this.held = false;
    this.advance(0);
    this.syncMirror(true);
    this.host.flush();
    this.host.wake();
  }
  /** Flips direction, even after finishing. Commands and effects aren't undone. */
  reverse(): void {
    if (this.reason) {
      if (!this.channels.size || !this.reopen()) return;
    }
    this.dir = -this.dir;
    this.resume();
  }

  /** @internal Plays in one direction, from wherever it is. */
  toward(direction: 1 | -1): void {
    if (this.dir === direction) this.resume();
    else this.reverse();
  }

  /** Scrubs to a time or label. Seeking back doesn't undo commands. A finished playback comes back paused. */
  seek(to: number | string): void {
    const ms = typeof to === 'string' ? this.plan.labels[to] : to;
    if (ms === undefined) throw new Error(`Unknown label: "${to}"`);
    if (!Number.isFinite(ms)) return;
    const reopened = !!this.reason;
    if (reopened) {
      if (!this.reopen()) return;
      this.dir = 1;
      this.hold();
    }
    const t = Math.max(0, Math.min(ms, this.plan.total));
    if (t > this.time && !this.fire(t)) return;
    this.apply(t);
    this.time = t;
    this.syncMirror(true);
    this.host.flush();
    if (reopened && t >= this.plan.total) this.end('completed');
  }

  private releaseAuto(): void {
    for (const channel of this.channels) {
      const list = this.tracks.get(channel)!;
      const last = list[list.length - 1]!;
      if (last.auto) this.host.release(last.actor, last.prop);
    }
  }

  /** Jumps to the end state through the same path as normal playback. */
  skip(): void {
    if (this.reason || this.skipping) return;
    this.skipping = true;
    this.resume();
    for (const f of this.myFx) this.host.stopFx(f.actor, f.id);
    if (this.dir < 0) {
      this.apply(0);
      this.time = 0;
      this.end('skipped');
      return;
    }
    // an infinite repeat skips to the end of a pass
    const end = Number.isFinite(this.plan.total) ? this.plan.total : Math.max(this.firstPass(), this.time);
    if (!this.fire(end)) return;
    this.apply(end);
    this.time = end;
    this.releaseAuto();
    this.end('skipped');
  }

  override cancel(): void {
    if (this.reason) return;
    for (const f of this.myFx) this.host.stopFx(f.actor, f.id);
    // Zero velocity so the next spring starts from rest.
    for (const c of this.channels) {
      const s = this.tracks.get(c)![0]!;
      if (s.add) continue;
      this.host.write(s.actor, s.prop, this.host.read(s.actor, s.prop), 0);
    }
    super.cancel();
  }

  lose(channel: string): void {
    if (!this.channels.delete(channel)) return;
    const pendingWork = this.events.some((e) => !e.loop && e.due < Infinity);
    if (this.hadChannels && this.channels.size === 0 && !pendingWork) this.end('interrupted');
  }

  /** Writes where this playback will end up, for snapshots. */
  settle(
    put: (actor: string, prop: Prop, v: number, unit?: string, auto?: boolean) => void,
    fx: (e: Extract<Event, { kind: 'fx' | 'stopFx' | 'text' }>) => void,
  ): void {
    for (const c of this.channels) {
      const list = this.tracks.get(c)!;
      const last = list[list.length - 1]!;
      if (last.add) continue;
      const v = this.dir < 0 ? list[0]!.path[0]! : final(last);
      put(
        last.actor,
        last.prop,
        last.modify && !last.prop.includes('#') ? last.modify(v) : v,
        last.unit,
        this.dir > 0 && last.auto,
      );
    }
    for (const it of this.events) if (it.due < Infinity && it.kind !== 'call') fx(it);
  }
}

export type { Props };
