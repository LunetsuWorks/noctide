import { resolveEase } from './ease.js';
import { spring, type SpringConfig } from './spring.js';
import { Run } from './run.js';
import type { Cue, Layer, Prop, Props, FxParams, Target } from './types.js';
import { checkProp, knownUnit, parseValue, toKebab, type Parsed } from './css.js';
import { DEFAULTS } from './types.js';
import { sameShape, template, toShape, type Shape } from './shape.js';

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
  spring?: ReturnType<typeof spring>;
  /** CSS lengths and composite values. No `unit` keeps the element's current one. */
  css?: SeedInfo;
  /** For each value in `to`, how it changes the starting value. */
  relative?: (string | undefined)[];
  /** Plays backwards, inside a yoyo group. */
  mirror?: boolean;
  /** The step this one repeats. */
  of?: Segment;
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
}
type Track = Segment & { path: number[]; end: number; v0: number; unit?: string };
type Call = string | ((context: { skipping: boolean }) => void);

const span = (s: Segment) => s.dur * (s.repeat + 1);

function valueAt(s: Track, ms: number): number {
  if (ms >= span(s) || s.dur === 0) return s.end;
  if (ms <= 0) return s.path[0]!;
  const k = Math.floor(ms / s.dur);
  let p = (ms - k * s.dur) / s.dur;
  const back = s.yoyo && k % 2 === 1;
  // springs play forward on the way back too, not time-reversed
  if (s.spring) {
    const [a, b] = back ? [s.path[1]!, s.path[0]!] : [s.path[0]!, s.path[1]!];
    return s.spring.at(a, b, k === 0 ? s.v0 : 0, (p * s.dur) / 1000);
  }
  if (back) p = 1 - p;
  const n = s.path.length - 1,
    u = s.ease(p) * n;
  const i = Math.max(0, Math.min(n - 1, Math.floor(u)));
  return s.path[i]! + (s.path[i + 1]! - s.path[i]!) * (u - i);
}
const sample = (s: Track, ms: number) => valueAt(s, s.mirror ? span(s) - ms : ms);
/** Where the step leaves the value. */
const final = (s: Track) => (s.mirror ? s.path[0]! : s.end);
export type Event =
  | { kind: 'call'; at: number; name: Call; arg: unknown; onSkip: 'run' | 'omit' }
  | { kind: 'fx'; at: number; actor: string; id: string; name: string; dur?: number; params: FxParams }
  | { kind: 'stopFx'; at: number; actor: string; id: string };
export type Item = Segment | Event | Watch;

export interface Plan {
  items: Item[];
  total: number;
  labels: Record<string, number>;
}

export interface Catalog {
  resolve(target: Target): string;
  hasFx(name: string): boolean;
  hasCommand(name: string): boolean;
  /** Builds a scene registered with defineCue(). */
  cue(name: string, params: Record<string, unknown>): Cue;
  /** The values of a `bind()` actor. */
  bound(actor: string): ReadonlySet<string> | undefined;
}

const time = (n: number, label: string) => {
  if (!Number.isFinite(n) || n < 0) throw new Error(`invalid ${label}: ${n}`);
  return n;
};

/** Validates everything up front so a bad cue fails as a whole. */
export function compile(cue: Cue, cat: Catalog): Plan {
  const items: Item[] = [];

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
      declare(child, start);
      const childEnd = walk(child, start);
      prevStart = start;
      prevEnd = childEnd;
      end = Math.max(end, childEnd);
    }
    return end;
  };

  /** Copies of everything a group added, one set for each extra time. */
  const again = (c: { repeat?: number; yoyo?: boolean }, first: number, at: number, end: number): number => {
    const repeat = c.repeat ?? 0;
    if (!Number.isInteger(repeat) || repeat < 0) throw new Error(`Invalid repeat: ${repeat}`);
    const length = end - at;
    const once = items.slice(first);
    for (let k = 1; k <= repeat; k++) {
      const back = !!c.yoyo && k % 2 === 1;
      for (const it of once) {
        const size =
          it.kind === 'seg' ? span(it) : it.kind === 'update' ? it.dur : it.kind === 'fx' ? (it.dur ?? 0) : 0;
        const offset = back ? length - (it.at - at) - size : it.at - at;
        const copy: Item = { ...it, at: at + k * length + offset };
        if (copy.kind === 'seg') copy.of = (it as Segment).of ?? (it as Segment);
        if (copy.kind === 'seg' || copy.kind === 'update') copy.mirror = back !== !!copy.mirror;
        items.push(copy);
      }
    }
    return end + length * repeat;
  };

  const callback = (at: number, fn?: () => void) => {
    if (fn) items.push({ kind: 'call', at, name: () => fn(), arg: undefined, onSkip: 'run' });
  };

  let depth = 0;
  const walk = (c: Cue, at: number): number => {
    const start = 'to' in c ? at + time(c.delay ?? 0, 'delay') : at;
    callback(start, c.onStart);
    const end = step(c, at);
    if (c.onUpdate) items.push({ kind: 'update', at: start, dur: end - start, fn: c.onUpdate });
    callback(end, c.onComplete);
    return end;
  };

  const step = (c: Cue, at: number): number => {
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
      items.push({ kind: 'stopFx', at, actor: cat.resolve(c.actor), id: c.stopFx });
      return at;
    }
    if ('fx' in c) {
      if (!cat.hasFx(c.fx)) throw new Error(`Unknown effect: "${c.fx}"`);
      const dur = c.duration === undefined ? undefined : time(c.duration, 'duration');
      items.push({
        kind: 'fx',
        at,
        actor: cat.resolve(c.actor),
        id: c.id ?? c.fx,
        name: c.fx,
        dur,
        params: { ...c.params, ...(dur === undefined ? {} : { duration: dur }) },
      });
      return at + (dur ?? 0);
    }
    const start = at + time(c.delay ?? 0, 'delay');
    const sp = c.spring ? spring(c.spring === true ? {} : c.spring) : undefined;
    const dur = sp ? sp.duration : time(c.duration ?? 0, 'duration');
    const repeat = c.repeat ?? 0;
    // Cues must end; infinite loops belong to fx.
    if (!Number.isInteger(repeat) || repeat < 0) throw new Error(`Invalid repeat: ${repeat}`);
    const yoyo = c.yoyo ?? false;
    const ease = resolveEase(c.ease);
    const id = cat.resolve(c.actor);
    const bound = cat.bound(id);
    const norm = (k: string) =>
      bound?.has(k) ? `--${k}` : Object.hasOwn(DEFAULTS, k) || k.startsWith('--') ? k : toKebab(k);
    const fromMap = new Map(Object.entries(c.from ?? {}).map(([k, v]) => [norm(k), v] as const));
    const known = new Set<string>();
    const seg = (
      prop: Prop,
      to: number[],
      from: number | undefined,
      css?: SeedInfo,
      relative?: Segment['relative'],
    ) => {
      if (sp && to.length > 1) throw new Error(`spring does not accept keyframes (${id}.${prop})`);
      items.push({
        kind: 'seg',
        at: start,
        dur,
        actor: id,
        prop,
        channel: `${id}|${prop}`,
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
    for (const [key, raw] of Object.entries(c.to)) {
      if (raw === undefined) continue;
      const name = norm(key);
      known.add(name);
      const from = fromMap.get(name);
      const list = Array.isArray(raw) ? raw : [raw];
      const split = list.map(operand);
      const relative = split.some(([op]) => op) ? split.map(([op]) => op) : undefined;
      const values = split.map(([, v]) => v);
      if (Object.hasOwn(DEFAULTS, name) || name.startsWith('--')) {
        if (bound?.has(name.slice(2)) && !relative && [...values, from].some((v) => typeof v === 'string')) {
          composite(name, key, values, from);
          continue;
        }
        const to = values.map((v) => (typeof v === 'string' && relative ? Number(v) : v)) as number[];
        if (!to.length || !to.every(Number.isFinite) || (from !== undefined && !Number.isFinite(from))) {
          throw new Error(
            `Non-numeric value in ${id}.${key} (lengths like '50%' and colors only work on CSS properties, not x, y, opacity...)`,
          );
        }
        seg(name, to, from as number | undefined, undefined, relative);
        continue;
      }
      const bad = checkProp(name);
      if (bad) throw new Error(`${bad}: "${key}"`);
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
      }
    }
    for (const key of fromMap.keys()) {
      if (!known.has(key)) throw new Error(`"from.${key}" without "to.${key}" in ${id}`);
    }
    return start + dur * (repeat + 1);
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
  for (const it of items) {
    if (it.kind !== 'seg') continue;
    if (it.at < (busyUntil.get(it.channel) ?? 0) - 1e-6) {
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
  write(actor: string, prop: Prop, v: number, velocity?: number): void;
  velocity(actor: string, prop: Prop): number;
  call(name: Call, arg: unknown, skipping: boolean): void;
  startFx(actor: string, id: string, name: string, params: FxParams, dur?: number): void;
  stopFx(actor: string, id: string): void;
  readonly reducedMotion: boolean;
  wake(): void;
}

const MOTION = new Set<string>(['x', 'y', 'rotate', 'scale', 'scaleX', 'scaleY']);

export class Playback extends Run {
  private time = 0;
  private cursor = 0;
  private skipping = false;
  private dir = 1;
  paused = false;
  /** Driven by the viewport, not the clock: not `busy`, no loop. */
  held = false;
  private readonly tracks = new Map<string, Track[]>();
  private readonly events: Event[];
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
    this.events = plan.items.filter((i): i is Event => i.kind !== 'seg' && i.kind !== 'update');
    this.watches = plan.items.flatMap((i) => (i.kind === 'update' ? [{ ...i }] : []));
  }

  /** Total duration in ms. */
  get duration(): number {
    return this.plan.total;
  }
  get position(): number {
    return this.time;
  }
  /** Time (ms) of each label. */
  get labels(): Readonly<Record<string, number>> {
    return this.plan.labels;
  }

  /** Resolves every start value up front: exact seek/reverse, no flash before `from`. */
  prime(): void {
    const built = new Map<Segment, Track>();
    for (const it of this.plan.items) {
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
      const start = it.from ?? (prev ? final(prev) : this.host.read(it.actor, it.prop));
      const to = it.to.map((v, i) => {
        const op = it.relative?.[i];
        return op === '+' ? start + v : op === '-' ? start - v : op === '*' ? start * v : v;
      });
      const path = [start, ...to];
      const end = it.yoyo && it.repeat % 2 ? start : path[path.length - 1]!;
      // A spring interrupting another animation inherits its velocity.
      const v0 = !prev && it.from === undefined ? this.host.velocity(it.actor, it.prop) : 0;
      const track = { ...it, path, end, v0, unit };
      built.set(it, track);
      list.push(track);
      if (!prev && it.from !== undefined) this.host.write(it.actor, it.prop, it.from);
    }
  }

  update(dt: number): void {
    if (this.reason || this.paused) return;
    const t = Math.max(0, Math.min(this.time + dt * this.dir, this.plan.total));
    if (this.dir > 0) {
      if (!this.fire(t)) return;
    }
    this.apply(t);
    this.time = t;
    if (this.dir < 0) {
      if (t <= 0) this.end('reversed');
    } else if (t >= this.plan.total && this.cursor >= this.events.length) {
      this.end(this.skipping ? 'skipped' : 'completed');
    }
  }

  /** Commands and effects fire once, forward only. */
  private fire(t: number): boolean {
    while (this.cursor < this.events.length && this.events[this.cursor]!.at <= t) {
      const it = this.events[this.cursor++]!;
      this.apply(it.at);
      if (it.kind === 'call') {
        if (!this.skipping || it.onSkip === 'run') this.host.call(it.name, it.arg, this.skipping);
      } else if (it.kind === 'stopFx') {
        this.host.stopFx(it.actor, it.id);
      } else if (!(this.skipping && it.dur !== undefined)) {
        this.host.startFx(it.actor, it.id, it.name, it.params, it.dur);
        if (it.dur !== undefined) this.myFx.push({ actor: it.actor, id: it.id });
      }
      if (this.reason) return false;
    }
    return true;
  }

  private apply(now: number): void {
    for (const channel of this.channels) {
      const list = this.tracks.get(channel)!;
      let s = list[0]!;
      for (const next of list) if (next.at <= now) s = next;
      let ms = now - s.at;
      const rewound = this.dir < 0 && now <= 0;
      if (this.host.reducedMotion && MOTION.has(s.prop) && !rewound && (ms >= 0 || s.from !== undefined)) ms = span(s);
      const before = ms < 0 || (ms === 0 && s.dur > 0);
      const v = ms < 0 ? s.path[0]! : sample(s, before ? 0 : ms);
      const moving = !before && ms < span(s);
      this.host.write(s.actor, s.prop, v, moving ? (sample(s, ms + 1) - v) * 1000 * this.dir : 0);
    }
    for (const w of this.watches) {
      if (w.last === undefined && (now < w.at || (now === w.at && w.dur > 0))) continue;
      const raw = w.dur ? Math.max(0, Math.min(1, (now - w.at) / w.dur)) : Number(now >= w.at);
      const progress = w.mirror ? 1 - raw : raw;
      if (progress === w.last) continue;
      w.last = progress;
      this.host.call(() => w.fn(progress), undefined, this.skipping);
    }
  }

  pause(): void {
    this.paused = true;
  }
  resume(): void {
    this.paused = false;
    if (!this.held) return;
    this.held = false;
    this.host.wake();
  }
  /** @internal */
  hold(): void {
    this.held = this.paused = true;
  }
  /** @internal Lets calls and effects run again, after going back to the start. */
  rewind(): void {
    this.cursor = 0;
  }
  /** Flips direction, even after finishing. Commands and effects aren't undone. */
  reverse(): void {
    if (this.reason) {
      const done = this.reason === 'completed' || this.reason === 'skipped' || this.reason === 'reversed';
      if (!done || !this.channels.size || !this.onRevive()) return;
      this.revive();
      this.skipping = false;
    }
    this.dir = -this.dir;
    this.resume();
  }

  /** @internal Plays in one direction, from wherever it is. */
  toward(direction: 1 | -1): void {
    if (this.dir === direction) this.resume();
    else this.reverse();
  }

  /** Scrubs to a time or label. Seeking back doesn't undo commands. */
  seek(to: number | string): void {
    const ms = typeof to === 'string' ? this.plan.labels[to] : to;
    if (ms === undefined) throw new Error(`Unknown label: "${to}"`);
    if (this.reason || !Number.isFinite(ms)) return;
    const t = Math.max(0, Math.min(ms, this.plan.total));
    if (t > this.time && !this.fire(t)) return;
    this.apply(t);
    this.time = t;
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
    this.update(this.plan.total);
  }

  override cancel(): void {
    if (this.reason) return;
    for (const f of this.myFx) this.host.stopFx(f.actor, f.id);
    // Zero velocity so the next spring starts from rest.
    for (const c of this.channels) {
      const s = this.tracks.get(c)![0]!;
      this.host.write(s.actor, s.prop, this.host.read(s.actor, s.prop), 0);
    }
    super.cancel();
  }

  lose(channel: string): void {
    if (!this.channels.delete(channel)) return;
    const pendingWork = this.cursor < this.events.length;
    if (this.hadChannels && this.channels.size === 0 && !pendingWork) this.end('interrupted');
  }

  /** Writes where this playback will end up, for snapshots. */
  settle(
    put: (actor: string, prop: Prop, v: number, unit?: string) => void,
    fx: (e: Extract<Event, { kind: 'fx' | 'stopFx' }>) => void,
  ): void {
    for (const c of this.channels) {
      const list = this.tracks.get(c)!;
      const last = list[list.length - 1]!;
      put(last.actor, last.prop, this.dir < 0 ? list[0]!.path[0]! : final(last), last.unit);
    }
    for (const it of this.events.slice(this.cursor)) if (it.kind !== 'call') fx(it);
  }
}

export type { Props };
