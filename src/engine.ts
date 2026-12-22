import { colorString, convertUnit, cssName, readColorCss, readCss, readLenCss, toKebab } from './css.js';
import { attachDrag, type DragOptions } from './drag.js';
import type { Ease } from './ease.js';
import { BUILTIN_FX } from './fx.js';
import type { SpringConfig } from './spring.js';
import { compile, Playback, type Host } from './playback.js';
import type { Run } from './run.js';
import { mountText, parseMarkup, Typewriter, type TypeOptions } from './typewriter.js';
import {
  DEFAULTS,
  type Cue,
  type Fx,
  type FxParams,
  type Layer,
  type NativeProp,
  type Prop,
  type Props,
  type Snapshot,
  type StyleTarget,
  type Target,
} from './types.js';

interface FxState {
  id: string;
  name: string;
  params: FxParams;
  time: number;
  dur?: number;
  layer: Layer;
}
interface Actor {
  el: StyleTarget | null;
  state: Props;
  initial: Props;
  velocity: Props;
  fx: Map<string, FxState>;
  cache: Map<string, string>;
  seeded: Set<string>;
  units: Record<string, string>;
  anon: boolean;
}

export interface EngineOptions {
  reducedMotion?: boolean;
  /** Set to false to drive `update(ms)` from your own loop. */
  autoStart?: boolean;
  /** Errors thrown by commands, effects and callbacks. Defaults to console.error. */
  onError?: (error: unknown, source: string) => void;
}
export interface ViewOptions {
  /** Visible fraction required, 0 to 1. Default 0. */
  threshold?: number;
  /** Same as IntersectionObserver. */
  rootMargin?: string;
  /** Scroll container. Defaults to the viewport. */
  root?: Element | Document | null;
  layer?: Layer;
  signal?: AbortSignal;
}
export interface ScrollOptions {
  /**
   * 'cover' (default): 0 when `el` starts entering, 1 when it has fully left.
   * 'contain': the span where `el` is fully visible, or fills the viewport if taller.
   */
  range?: 'cover' | 'contain';
  /** Scroll container. Defaults to the viewport. */
  root?: Element | Document | null;
  layer?: Layer;
  signal?: AbortSignal;
}
export interface FlipOptions {
  /** Default 300. Ignored with `spring`. */
  duration?: number;
  ease?: Ease;
  spring?: boolean | SpringConfig;
  /** Also animate size changes by scaling. Default true. */
  scale?: boolean;
  /**
   * Animate elements that are new to `targets`, which must be a live collection such as `list.children`.
   * `true` means `{ opacity: 0, scale: 0.9 }`, or give your own hidden state.
   */
  enter?: boolean | HiddenState;
  /** Animate elements that the change removes from the DOM, then remove them. Same values as `enter`. */
  leave?: boolean | HiddenState;
  layer?: Layer;
  signal?: AbortSignal;
}
/** How an element looks before entering or after leaving. */
export type HiddenState = Partial<Record<NativeProp, number>>;
type Box = Record<'x' | 'y' | 'scaleX' | 'scaleY', number>;
export type Command = (arg: unknown, ctx: { skipping: boolean }) => void;

function hiddenState(option: boolean | HiddenState | undefined): HiddenState | undefined {
  if (!option) return undefined;
  const state: HiddenState = option === true ? { opacity: 0, scale: 0.9 } : option;
  for (const [prop, v] of Object.entries(state)) {
    if (!Object.hasOwn(DEFAULTS, prop) || !Number.isFinite(v)) throw new Error(`Invalid enter/leave value: "${prop}"`);
  }
  return state;
}

/** Puts a removed element back where it was, out of the layout flow. Returns the function that removes it again. */
function overlay(el: HTMLElement, parent: Node, box: DOMRect, width: number, height: number): () => void {
  const { style } = el;
  const css = {
    position: 'absolute',
    'box-sizing': 'border-box',
    margin: '0',
    left: '0px',
    top: '0px',
    width: `${width}px`,
    height: `${height}px`,
    'pointer-events': 'none',
  };
  const saved = Object.keys(css).map((name) => [name, style.getPropertyValue?.(name) ?? ''] as const);
  const aria = el.getAttribute?.('aria-hidden') ?? null;
  for (const [name, value] of Object.entries(css)) style.setProperty(name, value);
  el.setAttribute?.('aria-hidden', 'true');
  parent.appendChild(el);
  const now = el.getBoundingClientRect();
  style.setProperty('left', `${box.left + box.width / 2 - (now.left + now.width / 2)}px`);
  style.setProperty('top', `${box.top + box.height / 2 - (now.top + now.height / 2)}px`);
  return () => {
    if (el.parentNode === parent) el.remove();
    for (const [name, value] of saved) {
      if (value) style.setProperty(name, value);
      else style.removeProperty(name);
    }
    if (aria === null) el.removeAttribute?.('aria-hidden');
    else el.setAttribute?.('aria-hidden', aria);
  };
}

export class Noctide {
  reducedMotion: boolean;
  /** Per-layer playback rate. 0 pauses. */
  readonly speed: Record<Layer, number>;

  private readonly actors = new Map<string, Actor>();
  private readonly commands = new Map<string, Command>();
  private readonly fxLib = new Map<string, Fx>(Object.entries(BUILTIN_FX));
  private readonly runs = new Set<Run>();
  private readonly owners = new Map<string, Playback>();
  private readonly dirty = new Set<Actor>();
  private readonly auto: boolean;
  private readonly onError: (error: unknown, source: string) => void;
  private readonly texts = new Map<HTMLElement, Layer>();
  private readonly writers = new WeakMap<object, Typewriter>();
  private readonly ids = new Map<StyleTarget, string>();
  private nextId = 0;
  /** Where each flipped element rests, kept while its flip is unfinished. */
  private readonly flips = new WeakMap<Element, { rest: Box; run: Playback }>();
  /** The same for the values changed by enter. */
  private readonly fades = new WeakMap<Element, { rest: Props; run: Playback }>();
  /** Removed elements that are still animating out. */
  private readonly leaving = new Map<Element, { parent: Node; done: () => void }>();
  private readonly drags = new Map<Element, () => void>();
  private frame = 0;
  private last = 0;

  constructor(opts: EngineOptions = {}) {
    this.onError = opts.onError ?? ((err, name) => console.error(`[noctide] error in "${name}"`, err));
    // Text CSS animations bypass update(), so pausing must apply on assignment.
    const values: Record<Layer, number> = { scene: 1, ui: 1 };
    const sync = () => this.syncText();
    this.speed = {
      get scene() {
        return values.scene;
      },
      set scene(v) {
        values.scene = v;
        sync();
      },
      get ui() {
        return values.ui;
      },
      set ui(v) {
        values.ui = v;
        sync();
      },
    };
    this.reducedMotion =
      opts.reducedMotion ??
      (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.auto = opts.autoStart ?? typeof requestAnimationFrame === 'function';
  }

  /** Name an element to use it in JSON cues and snapshots. */
  actor(id: string, el: StyleTarget | null = null, initial: Props = {}): this {
    this.discard(id);
    const known = el ? this.ids.get(el) : undefined;
    if (known && this.actors.get(known)?.anon) this.discard(known);
    this.register(id, el, initial, false);
    return this;
  }

  removeActor(target: Target): void {
    const id = typeof target === 'string' ? target : this.ids.get(target);
    if (id === undefined) return;
    this.disown(id);
    const a = this.actors.get(id);
    if (a) this.dirty.delete(a);
    if (a?.el && this.ids.get(a.el) === id) this.ids.delete(a.el);
    this.actors.delete(id);
  }

  /** Stops every animation of one actor. */
  private disown(id: string): void {
    for (const [channel, p] of this.owners) {
      if (channel.startsWith(`${id}|`)) {
        this.owners.delete(channel);
        p.lose(channel);
      }
    }
  }

  private register(id: string, el: StyleTarget | null, initial: Props, anon: boolean): void {
    const a: Actor = {
      el,
      state: { ...initial },
      initial: { ...initial },
      velocity: {},
      fx: new Map(),
      cache: new Map(),
      seeded: new Set(),
      units: {},
      anon,
    };
    this.actors.set(id, a);
    if (el) this.ids.set(el, id);
    this.render(a);
  }

  /** Removes the actor and the styles written to its element. */
  private discard(id: string): void {
    const old = this.actors.get(id);
    if (!old) return;
    for (const key of old.cache.keys()) old.el?.style.removeProperty(key);
    this.removeActor(id);
  }

  private resolve(target: Target, pending: Map<StyleTarget, string>): string {
    if (typeof target === 'string') {
      if (!this.actors.has(target)) throw new Error(`Unregistered actor: "${target}"`);
      return target;
    }
    if (!target?.style) throw new Error('Invalid element (did querySelector find anything?)');
    let id = this.ids.get(target) ?? pending.get(target);
    if (id === undefined) pending.set(target, (id = `@el${++this.nextId}`));
    return id;
  }

  /** Releases idle unnamed elements that left the DOM. */
  private prune(): void {
    for (const [id, a] of this.actors) {
      if (!a.anon || a.fx.size || (a.el as { isConnected?: boolean } | null)?.isConnected !== false) continue;
      const active = [...this.owners].some(([c, p]) => c.startsWith(`${id}|`) && this.runs.has(p));
      if (!active) this.removeActor(id);
    }
  }

  /** Reads the starting value. For lengths, returns the stored unit. */
  private seed(id: string, prop: Prop, css?: { unit?: string }): string | undefined {
    const a = this.actors.get(id);
    if (!a) return css?.unit;
    if (!Object.hasOwn(DEFAULTS, prop) && !prop.startsWith('--')) {
      if (!prop.includes('#')) return this.seedLength(a, prop, css?.unit);
      this.seedColor(a, prop.slice(0, prop.indexOf('#')));
      return undefined;
    }
    const name = cssName(prop);
    if (!a.el || a.cache.has(name) || a.seeded.has(name)) return undefined;
    a.seeded.add(name);
    const found = readCss(a.el, name);
    if (!found) {
      this.onError(
        new Error(`the CSS value of "${name}" can\'t be preserved and will be overwritten; animate a wrapper`),
        `css:${name}`,
      );
      return undefined;
    }
    for (const [k, v] of Object.entries(found)) a.state[k as Prop] ??= v;
    return undefined;
  }

  private seedColor(a: Actor, name: string): void {
    if (!a.el || a.cache.has(name) || a.seeded.has(name)) return;
    a.seeded.add(name);
    const ch = readColorCss(a.el, name);
    if (ch === null)
      this.onError(
        new Error(`unrecognized current color for "${name}" (hex, rgb() and hsl() work); set "from"`),
        `css:${name}`,
      );
    else if (ch)
      ch.forEach((v, i) => {
        a.state[`${name}#${i}`] ??= v;
      });
  }

  private seedLength(a: Actor, prop: Prop, want?: string): string {
    if (a.el && a.state[prop] === undefined && !a.cache.has(prop) && !a.seeded.has(prop)) {
      a.seeded.add(prop);
      let found = readLenCss(a.el, prop);
      if (prop === 'line-height' && want === undefined && found?.unit === 'px') {
        // computed line-height is in px, the number is a multiplier
        const size = readLenCss(a.el, 'font-size');
        if (size?.n) found = { n: found.n / size.n, unit: '' };
      }
      if (found === null)
        this.onError(
          new Error(`the current value of "${prop}" is not a length (auto, calc...); set "from"`),
          `css:${prop}`,
        );
      else if (found) {
        a.state[prop] = found.n;
        a.units[prop] = found.unit;
      }
    }
    if (a.state[prop] === undefined) return (a.units[prop] = want ?? a.units[prop] ?? 'px');
    const have = (a.units[prop] ??= want ?? 'px');
    if (want === undefined || want === have) return have;
    const v = a.el ? convertUnit(a.el, prop, a.state[prop]!, have, want, a.cache.get(prop)) : null;
    if (v === null)
      this.onError(
        new Error(`could not convert "${prop}" from ${have} to ${want}; set "from" or use the same unit`),
        `css:${prop}`,
      );
    a.state[prop] = v ?? 0;
    a.velocity[prop] = 0;
    return (a.units[prop] = want);
  }

  private value(id: string, prop: Prop): number {
    return this.actors.get(id)?.state[prop] ?? DEFAULTS[prop as NativeProp] ?? 0;
  }

  command(name: string, fn: Command): this {
    this.commands.set(name, fn);
    return this;
  }
  defineFx(name: string, fn: Fx): this {
    this.fxLib.set(name, fn);
    return this;
  }

  get(target: Target, prop: Prop): number {
    const pending = new Map<StyleTarget, string>();
    const id = this.resolve(target, pending);
    for (const [el, newId] of pending) this.register(newId, el, {}, true);
    const p = Object.hasOwn(DEFAULTS, prop) || prop.startsWith('--') ? prop : toKebab(prop);
    this.seed(id, p);
    return this.value(id, p);
  }

  get busy(): boolean {
    return [...this.runs].some((r) => !(r instanceof Playback && r.held));
  }

  /**
   * Plays once when `el` enters the viewport. `from` applies immediately.
   * Plays right away without IntersectionObserver.
   */
  onView(el: Element, cue: Cue, opts: ViewOptions = {}): Playback {
    if (!el) throw new Error('Invalid element (did querySelector find anything?)');
    if (typeof IntersectionObserver !== 'function') return this.play(cue, opts);
    const { threshold = 0, rootMargin, root } = opts;
    let run: Playback | undefined;
    // Created before play() so invalid options throw without side effects.
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting && e.intersectionRatio >= threshold - 0.001)) return;
        observer.disconnect();
        run?.resume();
      },
      { threshold, ...(rootMargin !== undefined && { rootMargin }), ...(root !== undefined && { root }) },
    );
    run = this.play(cue, { ...opts, hold: true });
    if (run.held) {
      observer.observe(el);
      void run.finished.then(() => observer.disconnect());
    }
    return run;
  }

  /**
   * Scrubs the scene with the scroll position of `el`, in both directions.
   * `duration` and `delay` act as proportions. Without a window, shows the end state.
   */
  onScroll(el: Element, cue: Cue, opts: ScrollOptions = {}): Playback {
    if (!el) throw new Error('Invalid element (did querySelector find anything?)');
    const { range = 'cover', root } = opts;
    const box = root && 'clientHeight' in root ? root : undefined;
    const win = typeof window === 'object' ? window : undefined;
    const target = box ?? win;
    const run = this.play(cue, { ...opts, hold: true });
    if (!target) {
      run.skip();
      this.flush();
      return run;
    }
    if (!run.held) return run;

    let resizer: ResizeObserver | undefined;
    const detach = () => {
      target.removeEventListener('scroll', sync);
      target.removeEventListener('resize', sync);
      win?.removeEventListener('resize', sync);
      resizer?.disconnect();
    };
    const sync = () => {
      // resume() or reverse() hand the scene back to the clock.
      if (!run.held || run.reason) return detach();
      const rect = el.getBoundingClientRect();
      const view = box
        ? box.clientHeight
        : (win!.document.scrollingElement ?? win!.document.documentElement).clientHeight;
      const top = rect.top - (box ? box.getBoundingClientRect().top + box.clientTop : 0);
      const { height } = rect;
      let p: number;
      if (range === 'cover') p = (view - top) / (view + height);
      else if (height > view) p = -top / (height - view);
      else p = view > height ? (view - height - top) / (view - height) : Number(top <= 0);
      run.seek(Math.max(0, Math.min(p, 1)) * run.duration);
      this.flush();
    };
    target.addEventListener('scroll', sync, { passive: true });
    win?.addEventListener('resize', sync, { passive: true });
    if (typeof ResizeObserver === 'function') {
      resizer = new ResizeObserver(sync);
      resizer.observe(el);
    }
    void run.finished.then(detach);
    sync();
    return run;
  }

  /**
   * Animates a layout change: measures, calls `mutate` (synchronous DOM change),
   * then moves each element from its old box to the new one.
   * With `enter` and `leave`, added and removed elements are animated too.
   */
  flip(targets: Element | Iterable<Element>, mutate: () => void, opts: FlipOptions = {}): Playback {
    const read = () => ('style' in targets ? [targets as Element] : Array.from(targets as Iterable<Element>));
    const { duration = 300, ease, spring, scale = true } = opts;
    const enter = hiddenState(opts.enter);
    const leave = hiddenState(opts.leave);
    const timing = { duration, ...(ease !== undefined && { ease }), ...(spring && { spring }) };
    if (this.leaving.size) this.finishLeaving(read());
    const list = read();
    const before = list.map((el) => {
      const target = el as unknown as StyleTarget;
      const now: Box = {
        x: this.get(target, 'x'),
        y: this.get(target, 'y'),
        scaleX: this.get(target, 'scaleX'),
        scaleY: this.get(target, 'scaleY'),
      };
      const rect = el.getBoundingClientRect();
      const { offsetWidth: width = rect.width, offsetHeight: height = rect.height } = el as HTMLElement;
      return { el, target, now, rect, width, height, parent: el.parentNode };
    });
    mutate();

    // The values an element returns to, even if it is halfway through entering.
    const resting = (el: Element, state: HiddenState): Props => {
      const prev = this.fades.get(el);
      const pending = prev && (prev.run.reason === null || prev.run.reason === 'cancelled');
      const target = el as unknown as StyleTarget;
      return Object.fromEntries(
        Object.keys(state).map((p) => [p, (pending ? prev.rest[p] : undefined) ?? this.get(target, p)]),
      );
    };
    const moved: { el: Element; rest: Box }[] = [];
    const removed: ((typeof before)[number] & { parent: ParentNode; rest: Props })[] = [];
    const entered: { el: Element; rest: Props }[] = [];
    const par: Cue[] = [];
    for (const item of before) {
      const { el, target, now, rect: a, parent } = item;
      const prev = this.flips.get(el);
      const pending = prev && (prev.run.reason === null || prev.run.reason === 'cancelled');
      const rest = pending ? prev.rest : now;
      if (leave && el.isConnected === false && parent && parent.isConnected !== false && a.width && a.height) {
        removed.push({ ...item, parent, rest: { ...rest, ...resting(el, leave) } });
        continue;
      }
      const b = el.getBoundingClientRect();
      if (!a.width || !a.height || !b.width || !b.height) continue;
      const dx = a.left + a.width / 2 - (b.left + b.width / 2);
      const dy = a.top + a.height / 2 - (b.top + b.height / 2);
      const sx = scale ? a.width / b.width : 1;
      const sy = scale ? a.height / b.height : 1;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.001 && Math.abs(sy - 1) < 0.001) continue;

      const from: Props = { x: now.x + dx, y: now.y + dy };
      const to: Props = { x: rest.x, y: rest.y };
      for (const [prop, ratio] of [
        ['scaleX', sx],
        ['scaleY', sy],
      ] as const) {
        const start = now[prop] * ratio;
        if (Math.abs(start - rest[prop]) < 0.001) continue;
        from[prop] = start;
        to[prop] = rest[prop];
      }
      moved.push({ el, rest });
      par.push({ actor: target, from, to, ...timing });
    }

    if (enter) {
      const old = new Set(list);
      for (const el of read()) {
        if (old.has(el) || el.isConnected === false) continue;
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        const rest = resting(el, enter);
        entered.push({ el, rest });
        par.push({ actor: el as unknown as StyleTarget, from: { ...enter }, to: { ...rest }, ...timing });
      }
    }

    // Only after every new box is measured, so these elements can't affect them.
    const exits = removed.map(({ el, target, now, rect, width, height, parent, rest }) => {
      // The current position is repeated to hold it, in case the element was still moving.
      par.push({ actor: target, to: { ...now, ...leave }, ...timing });
      return { el, done: this.keep(el as HTMLElement, parent, rect, width, height, rest) };
    });

    const run = this.play({ par }, opts);
    for (const { el, rest } of moved) this.flips.set(el, { rest, run });
    for (const { el, rest } of entered) this.fades.set(el, { rest, run });
    for (const { done } of exits) void run.finished.then(done);
    return run;
  }

  /** Shows a removed element until `done` is called, then restores its values. */
  private keep(el: HTMLElement, parent: Node, box: DOMRect, width: number, height: number, rest: Props): () => void {
    const remove = overlay(el, parent, box, width, height);
    const done = () => {
      // An older run must not end a newer exit of the same element.
      if (this.leaving.get(el)?.done !== done) return;
      this.leaving.delete(el);
      remove();
      const id = this.ids.get(el);
      const a = id === undefined ? undefined : this.actors.get(id);
      if (id === undefined || !a) return;
      this.disown(id);
      Object.assign(a.state, rest);
      a.velocity = {};
      this.render(a);
    };
    this.leaving.set(el, { parent, done });
    return done;
  }

  /** Removes elements still leaving from these lists, so a new change starts from a clean DOM. */
  private finishLeaving(list?: Element[]): void {
    const parents = new Set(list?.map((el) => el.parentNode));
    for (const [el, { parent, done }] of this.leaving) {
      if (!list || list.includes(el) || parents.has(parent as ParentNode)) done();
    }
  }

  /** Lets the pointer move `el` through its `x` and `y`. Returns the function that stops it. */
  drag(el: Element, opts: DragOptions = {}): () => void {
    if (!el) throw new Error('Invalid element (did querySelector find anything?)');
    this.drags.get(el)?.();
    if (opts.signal?.aborted) return () => {};
    const target = el as unknown as StyleTarget;
    const layer = opts.layer ?? 'ui';
    const detach = attachDrag(
      el as HTMLElement,
      {
        position: () => ({ x: this.get(target, 'x'), y: this.get(target, 'y') }),
        move: (to) => void this.play({ actor: target, to }, { layer }),
        spring: (to, velocity, spring) => {
          // The spring starts with the speed of the pointer.
          const a = this.actors.get(this.ids.get(target)!);
          if (a) Object.assign(a.velocity, velocity);
          const run = this.play({ actor: target, to, spring }, { layer });
          return () => run.reason === null;
        },
        error: (err) => this.onError(err, 'drag'),
      },
      opts,
    );
    const stop = () => {
      if (this.drags.get(el) !== stop) return;
      this.drags.delete(el);
      opts.signal?.removeEventListener('abort', stop);
      detach();
    };
    this.drags.set(el, stop);
    opts.signal?.addEventListener('abort', stop, { once: true });
    return stop;
  }

  play(cue: Cue, opts: { layer?: Layer; signal?: AbortSignal; hold?: boolean } = {}): Playback {
    this.prune();
    const pending = new Map<StyleTarget, string>();
    const plan = compile(cue, {
      resolve: (t) => this.resolve(t, pending),
      hasFx: (n) => this.fxLib.has(n),
      hasCommand: (n) => this.commands.has(n),
    });
    // Register only after the whole cue validates.
    for (const [el, id] of pending) this.register(id, el, {}, true);
    const layer = opts.layer ?? 'scene';
    const abort = () => run.cancel();
    const run: Playback = new Playback(
      plan,
      this.host(layer),
      layer,
      (r) => {
        this.runs.delete(r);
        // Keep owners: a finished run loses the channel if another takes it.
        opts.signal?.removeEventListener('abort', abort);
      },
      () => {
        if (opts.signal?.aborted) return false;
        opts.signal?.addEventListener('abort', abort, { once: true });
        this.runs.add(run);
        this.wake();
        return true;
      },
    );
    if (opts.signal?.aborted) {
      run.cancel();
      return run;
    }
    opts.signal?.addEventListener('abort', abort, { once: true });
    this.runs.add(run);

    // Newest animation wins, per property.
    for (const c of run.channels) {
      const old = this.owners.get(c);
      this.owners.set(c, run);
      old?.lose(c);
    }
    run.prime();
    if (opts.hold) run.hold();
    run.update(0); // apply instant steps now
    this.flush();
    this.wake();
    return run;
  }

  type(box: HTMLElement | ((index: number) => void), text: string, opts: TypeOptions = {}): Typewriter {
    this.writers.get(box)?.cancel();
    const marked = parseMarkup(text);
    const reveal = typeof box === 'function' ? box : mountText(box, marked.text, this.reducedMotion ? [] : marked.fx);
    const run = new Typewriter(marked.text, reveal, opts, (r) => this.runs.delete(r));
    this.writers.set(box, run);
    if (typeof box !== 'function') {
      this.texts.set(box, opts.layer ?? 'ui');
      this.syncText();
    }
    this.runs.add(run);
    this.wake();
    return run;
  }

  /** Completes everything in progress. */
  skip(layer?: Layer): void {
    for (const r of [...this.runs]) if (!layer || r.layer === layer) r.skip();
    this.flush();
  }

  cancelAll(): void {
    for (const r of [...this.runs]) r.cancel();
  }

  update(dt: number): void {
    if (!(dt >= 0)) return;
    // Copy: commands may start animations mid-frame.
    const running = [...this.runs];
    for (const a of this.actors.values()) {
      const detached = (a.el as { isConnected?: boolean } | null)?.isConnected === false;
      for (const f of a.fx.values()) {
        const step = dt * this.speed[f.layer];
        // Detached loops freeze and resume if the node is reattached.
        if (step === 0 || (detached && f.dur === undefined)) continue;
        f.time += step;
        if (f.dur !== undefined && f.time >= f.dur) a.fx.delete(f.id);
        this.dirty.add(a);
      }
    }
    for (const r of running) {
      // An error in user code ends only this run.
      try {
        r.update(dt * this.speed[r.layer]);
      } catch (err) {
        r.cancel();
        this.onError(err, 'run');
      }
    }
    this.flush();
  }

  /** Settled state: saving mid-transition stores the destination. */
  snapshot(): Snapshot {
    const actors: Record<string, Props> = {};
    const units: Record<string, Record<string, string>> = {};
    const fx = new Map<string, Snapshot['fx'][number]>();
    for (const [id, a] of this.actors) {
      if (a.anon) continue;
      actors[id] = { ...a.state };
      if (Object.keys(a.units).length) units[id] = { ...a.units };
      for (const f of a.fx.values()) {
        if (f.dur === undefined)
          fx.set(`${id}|${f.id}`, { actor: id, id: f.id, name: f.name, params: { ...f.params }, layer: f.layer });
      }
    }
    for (const r of this.runs) {
      if (!(r instanceof Playback)) continue;
      r.settle(
        (id, prop, v, unit) => {
          const s = actors[id];
          if (!s) return;
          s[prop] = v;
          if (unit !== undefined) (units[id] ??= {})[prop] = unit;
        },
        (e) => {
          if (!actors[e.actor]) return;
          const key = `${e.actor}|${e.id}`;
          if (e.kind === 'stopFx' || e.dur !== undefined) fx.delete(key);
          else fx.set(key, { actor: e.actor, id: e.id, name: e.name, params: { ...e.params }, layer: r.layer });
        },
      );
    }
    return { v: 1, actors, fx: [...fx.values()], ...(Object.keys(units).length ? { units } : {}) };
  }

  /** Register actors before calling. */
  restore(snap: Snapshot): void {
    this.finishLeaving();
    this.cancelAll();
    this.release();
    for (const [id, a] of this.actors) {
      if (a.anon) continue;
      a.fx.clear();
      a.velocity = {};
      a.seeded.clear();
      a.units = { ...snap.units?.[id] };
      a.state = { ...a.initial, ...snap.actors[id] };
      for (const key of a.cache.keys()) a.el?.style.removeProperty(key);
      a.cache.clear();
      this.dirty.add(a);
    }
    for (const f of snap.fx) {
      // Old saves may reference removed effects.
      if (!this.fxLib.has(f.name)) {
        this.onError(new Error('unknown effect in save'), `fx:${f.name}`);
        continue;
      }
      this.actors
        .get(f.actor)
        ?.fx.set(f.id, { id: f.id, name: f.name, params: f.params, time: 0, layer: f.layer ?? 'scene' });
    }
    this.flush();
    this.wake();
  }

  /** Finished runs can no longer reverse(). */
  private release(): void {
    for (const [channel, p] of this.owners) p.lose(channel);
    this.owners.clear();
  }

  destroy(): void {
    for (const stop of [...this.drags.values()]) stop();
    this.finishLeaving();
    this.cancelAll();
    this.release();
    this.ids.clear();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.actors.clear();
    this.texts.clear();
    this.dirty.clear();
  }

  private syncText(): void {
    for (const [box, layer] of this.texts) {
      if (box.isConnected === false) this.texts.delete(box);
      else box.classList?.toggle('noctide-paused', this.speed[layer] === 0);
    }
  }

  private host(layer: Layer): Host {
    const engine = this;
    return {
      get reducedMotion() {
        return engine.reducedMotion;
      },
      wake: () => engine.wake(),
      read: (id, prop) => engine.value(id, prop),
      seed: (id, prop, css) => engine.seed(id, prop, css),
      velocity: (id, prop) => engine.actors.get(id)?.velocity[prop] ?? 0,
      write: (id, prop, v, velocity = 0) => {
        const a = engine.actors.get(id);
        if (!a) return;
        a.velocity[prop] = velocity;
        if (a.state[prop] !== v) {
          a.state[prop] = v;
          engine.dirty.add(a);
        }
      },
      call: (name, arg, skipping) => {
        try {
          engine.commands.get(name)?.(arg, { skipping });
        } catch (err) {
          engine.onError(err, name);
        }
      },
      startFx: (id, fxId, name, params, dur) => {
        const a = engine.actors.get(id);
        if (a) {
          for (const p of ['x', 'rotate', 'scale'] as const) engine.seed(id, p);
          a.fx.set(fxId, { id: fxId, name, params, dur, time: 0, layer });
          engine.dirty.add(a);
        }
      },
      stopFx: (id, fxId) => {
        const a = engine.actors.get(id);
        if (a?.fx.delete(fxId)) engine.dirty.add(a);
      },
    };
  }

  private flush(): void {
    for (const a of this.dirty) this.render(a);
    this.dirty.clear();
  }

  private render(a: Actor): void {
    if (!a.el) return;
    const s = a.state;
    let x = s.x ?? 0,
      y = s.y ?? 0,
      rotate = s.rotate ?? 0,
      scale = s.scale ?? 1;
    let moving = false,
      scaling = false;
    if (!this.reducedMotion) {
      for (const f of a.fx.values()) {
        let o: ReturnType<Fx>;
        try {
          o = this.fxLib.get(f.name)!(f.time, f.params);
        } catch (err) {
          a.fx.delete(f.id);
          this.onError(err, `fx:${f.name}`);
          continue;
        }
        x += o.x ?? 0;
        y += o.y ?? 0;
        rotate += o.rotate ?? 0;
        scale *= o.scale ?? 1;
        moving = true;
        if (o.scale !== undefined) scaling = true;
      }
    }
    const has = (...k: Prop[]) => k.some((p) => s[p] !== undefined);
    const set = (name: string, value: string | null) => {
      if ((a.cache.get(name) ?? null) === value) return;
      if (value === null) {
        a.el!.style.removeProperty(name);
        a.cache.delete(name);
      } else {
        a.el!.style.setProperty(name, value);
        a.cache.set(name, value);
      }
    };
    const n = (v: number) => String(Math.round(v * 10000) / 10000);

    // Individual properties leave the user's transform intact.
    set('translate', moving || has('x', 'y') ? `${n(x)}px ${n(y)}px` : null);
    set('rotate', moving || has('rotate') ? `${n(rotate)}deg` : null);
    set(
      'scale',
      scaling || has('scale', 'scaleX', 'scaleY')
        ? `${n(scale * (s.scaleX ?? 1))} ${n(scale * (s.scaleY ?? 1))}`
        : null,
    );
    if (has('opacity')) set('opacity', n(s.opacity!));

    const filters: string[] = [];
    if (has('blur')) filters.push(`blur(${n(Math.max(0, s.blur!))}px)`);
    for (const p of ['brightness', 'contrast', 'saturate', 'grayscale', 'sepia'] as const) {
      if (has(p)) filters.push(`${p}(${n(Math.max(0, s[p]!))})`);
    }
    if (filters.length) set('filter', filters.join(' '));
    const colors = new Map<string, number[]>();
    for (const [k, v] of Object.entries(s)) {
      if (v === undefined || Object.hasOwn(DEFAULTS, k)) continue;
      if (k.startsWith('--')) set(k, n(v));
      else if (k.includes('#')) {
        const name = k.slice(0, k.indexOf('#'));
        const ch = colors.get(name) ?? [];
        ch[Number(k.slice(k.indexOf('#') + 1))] = v;
        colors.set(name, ch);
      } else set(k, `${n(v)}${a.units[k] ?? 'px'}`);
    }
    for (const [name, ch] of colors) if (ch.filter((x) => x !== undefined).length === 4) set(name, colorString(ch));
  }

  /** The loop only runs while something is animating. */
  private wake(): void {
    if (!this.auto || this.frame) return;
    this.last = 0;
    const tick = (now: number) => {
      // Cap dt so background tabs don't jump ahead.
      const dt = this.last ? Math.min(100, Math.max(0, now - this.last)) : 0;
      this.last = now;
      this.update(dt);
      const alive =
        this.busy ||
        [...this.actors.values()].some(
          (a) => a.fx.size > 0 && (a.el as { isConnected?: boolean } | null)?.isConnected !== false,
        );
      this.frame = alive ? requestAnimationFrame(tick) : 0;
    };
    this.frame = requestAnimationFrame(tick);
  }
}
