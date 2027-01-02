import { isSelector, listTargets, select } from './values.js';
import {
  colorString,
  convertUnit,
  cssName,
  isOffset,
  readColorCss,
  readCss,
  readLenCss,
  toKebab,
  presentation,
} from './css.js';
import { mirror, mirrorScroll } from './native.js';
import { attachHover, attachPinch, attachPress } from './gesture.js';
import type { GestureOptions, HoverStart, PinchOptions, PressStart } from './gesture.js';
import { counter, measureWarp, type Counter, type Warp } from './warp.js';
import { attachDrag, type DragOptions } from './drag.js';
import type { Ease } from './ease.js';
import type { SpringConfig } from './spring.js';
import { compile, Playback, type Host, type SeedInfo } from './playback.js';
import { spring } from './spring.js';
import { fromTemplate, join, sameShape, template, toShape } from './shape.js';
import type { Run } from './run.js';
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
  Targets,
} from './types.js';

interface FxState {
  id: string;
  name: string;
  params: FxParams;
  time: number;
  dur?: number;
  layer: Layer;
}
const ATTR = '--attr:';
const EVERY = { has: () => true };

/** Stands in for a plain object, so its values can be written like styles. */
function wrap(source: object): StyleTarget {
  const values = source as Record<string, unknown>;
  const style = {
    getPropertyValue: (name: string) => String(values[name.slice(2)] ?? ''),
    setProperty(property: string, value: string) {
      const name = property.slice(2);
      if (!property.startsWith('--') || !(name in values)) return;
      values[name] = typeof values[name] === 'string' ? value : Number(value);
    },
    removeProperty() {},
  };
  return { style };
}
const isStyled = (t: object): t is StyleTarget => !!(t as Partial<StyleTarget>).style;

/**
 * Ends a run when its context is reverted. A weak reference: a run that nothing else holds can't
 * come back, so it is left to be collected.
 */
function revertRun(ref: WeakRef<Playback>, owners: Map<string, unknown>): () => void {
  return () => {
    const run = ref.deref();
    if (!run) return;
    run.cancel();
    // a finished run must not come back through reverse() or seek()
    for (const c of [...run.channels]) {
      if (owners.get(c) === run) owners.delete(c);
      run.lose(c);
    }
  };
}

/** Writes a CSS property, or an attribute for names starting with `--attr:`. */
function put(el: StyleTarget, name: string, value: string | null): void {
  if (name.startsWith(ATTR)) {
    const element = el as unknown as Element;
    if (value === null) element.removeAttribute(name.slice(ATTR.length));
    else element.setAttribute(name.slice(ATTR.length), value);
  } else if (value === null) el.style.removeProperty(name);
  else el.style.setProperty(name, value);
}

/** Extras that `bind()` puts on its target. */
interface Bound {
  bound?: ReadonlySet<string>;
  shapes?: Record<string, string>;
}
interface Actor {
  /** Set on an element that `flip` stretches. */
  warp?: Warp;
  /** Set on a child of one, to undo the stretching. */
  counter?: Counter;
  el: StyleTarget | null;
  state: Props;
  initial: Props;
  velocity: Props;
  fx: Map<string, FxState>;
  cache: Map<string, string>;
  /** Inline values from before the first write. */
  original: Map<string, string>;
  seeded: Set<string>;
  /** Sizes that ended on `auto`. */
  auto?: Set<string>;
  /** Values set without animating. */
  text?: Map<string, string>;
  units: Record<string, string>;
  anon: boolean;
  /** The plain object behind `el`. */
  source?: object;
  /** What each additive channel adds to a property. */
  added: Map<string, { prop: Prop; v: number }>;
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
  /**
   * What happens when the element leaves. 'reverse' plays back, 'reset' jumps to the start, and calls run again.
   * Both play again on the next entry. By default it plays only once.
   */
  leave?: 'reverse' | 'reset';
  layer?: Layer;
  signal?: AbortSignal;
}
export interface ScrollOptions {
  /** Direction of the scroll. Default 'y'. */
  axis?: 'x' | 'y';
  /**
   * 'cover' (default): 0 when `el` starts entering, 1 when it has fully left.
   * 'contain': the span where `el` is fully visible, or fills the viewport if taller.
   */
  range?: 'cover' | 'contain';
  /** Scroll container. Defaults to the viewport. */
  root?: Element | Document | null;
  /**
   * Where progress is 0 and 1, as [point of `el`, point of the viewport], each from 0 (top or left)
   * to 1 (bottom or right). `start: [0, 0.5]` begins when the top of `el` reaches the middle. Replaces `range`.
   */
  start?: [number, number];
  end?: [number, number];
  /** Catch up with the scroll softly: the time constant in ms. */
  smooth?: number;
  /** Progress values to settle on when scrolling stops, such as [0, 0.5, 1]. */
  snap?: number[];
  /**
   * The browser also drives the motion from the scroll (ViewTimeline), where it can. Same properties as `play` with
   * `native`. Ignored with `start`, `end`, `smooth` or `root`, and in browsers without it.
   */
  native?: boolean;
  layer?: Layer;
  signal?: AbortSignal;
}
export interface QuickOptions {
  /** How it follows. Default { duration: 300 }. */
  spring?: SpringConfig;
  layer?: Layer;
}
/** Sends the value toward a new goal. */
export type QuickTo = ((value: number) => void) & { stop: () => void };
/** What was set up inside `context()`. */
export interface Context {
  /** Also collects what `fn` creates, such as inside an event handler. */
  add(fn: () => void): void;
  /** Stops everything and puts the styles back as they were. */
  revert(): void;
}
interface Saved {
  state: Props;
  units: Record<string, string>;
  css: Map<string, string>;
  fx: Set<string>;
}
interface Scope {
  stops: (() => void)[];
  saved: Map<Actor, Saved>;
}
export interface FlipOptions {
  /** Default 300. Ignored with `spring`. */
  duration?: number;
  ease?: Ease;
  spring?: boolean | SpringConfig;
  /** Also animate size changes by scaling. Default true. */
  scale?: boolean;
  /** While scaling, keep the children and rounded corners from stretching. Default true. */
  correct?: boolean;
  /**
   * Animate elements that are new to `targets`, which must be a live collection such as `list.children`.
   * `true` means `{ opacity: 0, scale: 0.9 }`, or give your own hidden state.
   */
  enter?: boolean | HiddenState;
  /** Animate elements that the change removes from the DOM, then remove them. Same values as `enter`. */
  leave?: boolean | HiddenState;
  /**
   * Pairs different elements: one that appears starts from the box of one with the same key that
   * was hidden or removed, such as a thumbnail and its large image.
   */
  key?: (el: Element) => string | null | undefined;
  layer?: Layer;
  signal?: AbortSignal;
}
/** How an element looks before entering or after leaving. */
export type HiddenState = Partial<Record<NativeProp, number>>;
type Box = Record<'x' | 'y' | 'scaleX' | 'scaleY', number>;
/** Elements, or a function that returns them, read again after the change. */
export type FlipTargets = Element | Iterable<Element> | (() => Element | Iterable<Element>);
export type Command = (arg: unknown, ctx: { skipping: boolean }) => void;

const UNITLESS = new Set(
  'font-weight z-index flex-grow flex-shrink fill-opacity stroke-opacity stop-opacity flood-opacity order'.split(' '),
);

/** The computed value as text, for elements in a page. */
function readText(el: StyleTarget, name: string): string | undefined {
  if (typeof getComputedStyle !== 'function' || (el as { nodeType?: number }).nodeType !== 1) return undefined;
  return getComputedStyle(el as unknown as Element)
    .getPropertyValue(name)
    .trim();
}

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
  private readonly cues = new Map<string, (params: any) => Cue>();
  private readonly fxLib = new Map<string, Fx>();
  private readonly runs = new Set<Run>();
  private readonly gestures = new Set<() => void>();
  private readonly owners = new Map<string, { lose(channel: string): void }>();
  private scope: Scope | undefined;
  private readonly scopes = new Set<() => void>();
  /** Actors released because their element left the page. */
  private readonly pruned = new WeakSet<Actor>();
  /** Cleanups returned by `context()` setups that are still to run. */
  private readonly cleanups = new Set<() => void>();
  private readonly dirty = new Set<Actor>();
  private readonly auto: boolean;
  private readonly onError: (error: unknown, source: string) => void;
  /** Told about speed changes, until they return false. */
  private readonly followers = new Map<object, () => boolean>();
  private readonly keyed = new WeakMap<object, Run>();
  private readonly ids = new Map<object, string>();
  /** Browser animations by actor, to drop them when something else touches it. */
  private readonly mirrors = new Map<string, () => void>();
  private unwatch: (() => void) | undefined;
  private nextId = 0;
  /** Where each flipped element rests, kept while its flip is unfinished. */
  private readonly flips = new WeakMap<Element, { rest: Box; run: Playback }>();
  /** The same for the values changed by enter. */
  private readonly fades = new WeakMap<Element, { rest: Props; run: Playback }>();
  /** Removed elements that are still animating out. */
  private readonly leaving = new Map<Element, { parent: Node; done: () => void }>();
  private readonly drags = new Map<Element, () => void>();
  private readonly loops = new Set<{ fn: (dt: number) => void; layer: Layer }>();
  private frame = 0;
  private last = 0;

  constructor(opts: EngineOptions = {}) {
    this.onError = opts.onError ?? ((err, name) => console.error(`[noctide] error in "${name}"`, err));
    // Followers such as text CSS animations bypass update(), so pausing applies on assignment.
    const values: Record<Layer, number> = { scene: 1, ui: 1 };
    const sync = () => this.syncSpeed();
    const set = (layer: Layer, v: number) => {
      if (!Number.isFinite(v) || v < 0) throw new Error(`Invalid speed: ${v}`);
      values[layer] = v;
      sync();
    };
    this.speed = {
      get scene() {
        return values.scene;
      },
      set scene(v) {
        set('scene', v);
      },
      get ui() {
        return values.ui;
      },
      set ui(v) {
        set('ui', v);
      },
    };
    const query =
      opts.reducedMotion === undefined && typeof matchMedia === 'function'
        ? matchMedia('(prefers-reduced-motion: reduce)')
        : undefined;
    this.reducedMotion = opts.reducedMotion ?? !!query?.matches;
    if (query?.addEventListener) {
      const change = () => {
        this.reducedMotion = query.matches;
        for (const drop of [...this.mirrors.values()]) drop();
      };
      query.addEventListener('change', change);
      this.unwatch = () => query.removeEventListener('change', change);
    }
    this.auto = opts.autoStart ?? typeof requestAnimationFrame === 'function';
  }

  /** Name an element to use it in JSON cues and snapshots. */
  actor(id: string, el: StyleTarget | null = null, initial: Props = {}): this {
    const known = el ? this.ids.get(el) : undefined;
    if (known !== undefined && known !== id && this.actors.get(known)?.anon === false) {
      throw new Error(`actor: this element is already "${known}"; call removeActor("${known}") first`);
    }
    this.discard(id);
    if (known && this.actors.get(known)?.anon) this.discard(known);
    this.register(id, el, initial, false);
    return this;
  }

  removeActor(target: Target): void {
    if (isSelector(target) && !this.actors.has(target)) {
      for (const el of select(target) ?? []) this.removeActor(el);
      return;
    }
    const id = typeof target === 'string' ? target : this.ids.get(target);
    if (id === undefined) return;
    const el = this.actors.get(id)?.el;
    if (el) this.drags.get(el as unknown as HTMLElement)?.();
    this.forget(id);
  }

  /** Drops the actor but leaves its drag or pinch attached, such as when it is renamed. */
  private forget(id: string): void {
    this.mirrors.get(id)?.();
    this.disown(id);
    const a = this.actors.get(id);
    if (a) this.dirty.delete(a);
    const key = a?.source ?? a?.el;
    if (key && this.ids.get(key) === id) this.ids.delete(key);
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
    // additive channels have no owner, so look for them in the running animations
    for (const run of [...this.runs]) {
      if (!(run instanceof Playback)) continue;
      for (const c of [...run.channels]) if (c.startsWith(`${id}|`) && c.includes('|+')) run.lose(c);
    }
  }

  private register(id: string, target: object | null, initial: Props, anon: boolean): void {
    const source = target && !isStyled(target) ? target : undefined;
    const el = source ? wrap(source) : (target as StyleTarget | null);
    const a: Actor = {
      source,
      added: new Map(),
      el,
      state: { ...initial },
      initial: { ...initial },
      velocity: {},
      fx: new Map(),
      cache: new Map(),
      original: new Map(),
      seeded: new Set(),
      units: { ...(el as Bound | null)?.shapes },
      anon,
    };
    this.actors.set(id, a);
    if (target) this.ids.set(target, id);
    this.render(a);
  }

  /** Removes the actor and the styles written to its element. */
  private discard(id: string): void {
    const old = this.actors.get(id);
    if (!old) return;
    if (old.el) for (const key of old.cache.keys()) put(old.el, key, null);
    this.forget(id);
  }

  private resolve(target: Target, pending: Map<object, string>): string {
    if (typeof target === 'string') {
      if (this.actors.has(target)) return target;
      const found = isSelector(target) ? select(target) : undefined;
      if (!found) throw new Error(`Unregistered actor: "${target}"`);
      if (!found[0]) throw new Error(`Nothing matches: "${target}"`);
      return this.resolve(found[0], pending);
    }
    if (!target || typeof target !== 'object') throw new Error('Invalid element (did querySelector find anything?)');
    let id = this.ids.get(target) ?? pending.get(target);
    if (id === undefined) pending.set(target, (id = `@el${++this.nextId}`));
    return id;
  }

  private expand(targets: Targets): Target[] {
    return listTargets(targets).flatMap((t) => {
      if (!isSelector(t) || this.actors.has(t)) return [t];
      const found = select(t);
      if (found && !found.length) throw new Error(`Nothing matches: "${t}"`);
      return found ?? [t];
    });
  }

  /** Releases idle unnamed elements that left the DOM. */
  private prune(): void {
    for (const [id, a] of this.actors) {
      if (!a.anon || a.fx.size || (a.el as { isConnected?: boolean } | null)?.isConnected !== false) continue;
      if (a.added.size) continue;
      const active = [...this.owners].some(([c, p]) => c.startsWith(`${id}|`) && (this.runs as Set<unknown>).has(p));
      if (active) continue;
      this.pruned.add(a);
      this.forget(id);
    }
  }

  /** Reads the starting value. For lengths, returns the stored unit. */
  private seed(id: string, prop: Prop, css?: SeedInfo): string | undefined {
    const a = this.actors.get(id);
    if (!a) return css?.unit;
    if (css?.shape) return this.seedShape(a, prop.slice(0, prop.lastIndexOf('~')), css.shape);
    const number =
      Object.hasOwn(DEFAULTS, prop) || isOffset(prop) || (prop.startsWith('--') && !css && !prop.includes('#'));
    if (!number) {
      if (!prop.includes('#')) return this.seedLength(a, prop, css?.unit);
      this.seedColor(a, prop.slice(0, prop.indexOf('#')));
      return undefined;
    }
    const name = cssName(prop);
    if (!a.el || name.startsWith(ATTR) || a.cache.has(name) || a.seeded.has(name)) return undefined;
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

  /** Reads the current value of an object property or attribute. */
  private learn(a: Actor, prop: string): void {
    const name = prop.slice(2);
    const attr = prop.startsWith(ATTR);
    const element = a.el as unknown as Element;
    const missing = attr && element.getAttribute?.(name.slice(5)) === null;
    const raw: unknown = attr
      ? (element.getAttribute?.(name.slice(5)) ?? presentation(element, name.slice(5)) ?? 0)
      : (a.source as Record<string, unknown>)[name];
    const number = typeof raw === 'string' && !raw.trim() ? NaN : Number(raw);
    const shape = !Number.isFinite(number) && typeof raw === 'string' ? toShape(raw) : null;
    if (!Number.isFinite(number) && !shape) throw new TypeError(`"${name}" has no number to animate`);
    if (!a.original.has(prop) && raw !== 0 && !missing) a.original.set(prop, String(raw));
    a.cache.delete(prop);
    if (shape) {
      a.units[prop] = template(shape);
      shape.values.forEach((v, i) => (a.state[`${prop}~${i}`] = v));
    } else a.state[prop] = number;
  }

  private seedShape(a: Actor, name: string, next: NonNullable<SeedInfo['shape']>): string {
    const saved = a.units[name];
    if (saved === next.template) return saved;
    const wanted = fromTemplate(next.template, next.to);
    let current = saved ? fromTemplate(saved, []) : null;
    if (current) current.values = current.text.slice(1).map((_, i) => a.state[`${name}~${i}`]!);
    if (!current && a.el) {
      const css = a.cache.get(name) ?? readText(a.el, name);
      current = css ? toShape(css) : null;
    }
    const usable = current && sameShape(current, wanted) ? current : null;
    if (!usable && !next.from) {
      this.onError(new Error(`the current value of "${name}" has another shape; set "from"`), `css:${name}`);
    }
    for (const key of Object.keys(a.state)) if (key.startsWith(`${name}~`)) delete a.state[key];
    (usable ?? wanted).values.forEach((v, i) => (a.state[`${name}~${i}`] = v));
    return (a.units[name] = next.template);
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
    if (a.state[prop] === undefined) return (a.units[prop] = want ?? a.units[prop] ?? (UNITLESS.has(prop) ? '' : 'px'));
    const have = (a.units[prop] ??= want ?? (UNITLESS.has(prop) ? '' : 'px'));
    if (want === undefined || want === have) return have;
    // a variable has no layout of its own, so its units are measured as a width
    const variable = prop.startsWith('--');
    const v = a.el
      ? convertUnit(
          a.el,
          variable ? 'width' : prop,
          a.state[prop]!,
          have,
          want,
          variable ? undefined : a.cache.get(prop),
        )
      : null;
    if (v === null)
      this.onError(
        new Error(`could not convert "${prop}" from ${have} to ${want}; set "from" or use the same unit`),
        `css:${prop}`,
      );
    a.state[prop] = v ?? 0;
    a.velocity[prop] = 0;
    return (a.units[prop] = want);
  }

  private measure(el: StyleTarget | null | undefined, prop: string): number {
    const style = el?.style as (StyleTarget['style'] & { getPropertyValue?: (n: string) => string }) | undefined;
    const before = style?.getPropertyValue?.(prop) ?? '';
    style?.setProperty(prop, 'auto');
    const found = el ? Number.parseFloat(readText(el, prop) ?? '') : NaN;
    if (before) style?.setProperty(prop, before);
    else style?.removeProperty(prop);
    if (!Number.isFinite(found)) throw new Error(`Cannot measure ${prop}: auto (is the element displayed?)`);
    return found;
  }

  /** Drops a fixed size, so the element follows its content again. */
  private unsize(id: string, prop: Prop): void {
    const a = this.actors.get(id);
    if (!a) return;
    (a.auto ??= new Set()).add(prop);
    delete a.state[prop];
    delete a.velocity[prop];
    a.seeded.delete(prop);
    a.cache.delete(prop);
    a.el?.style.setProperty(prop, 'auto');
  }

  private value(id: string, prop: Prop): number {
    return this.actors.get(id)?.state[prop] ?? DEFAULTS[prop as NativeProp] ?? 0;
  }

  command(name: string, fn: Command): this {
    this.commands.set(name, fn);
    return this;
  }
  /**
   * Registers a scene by name, to be used as { cue: name, with: params }, also from JSON.
   * It is built each time it is played.
   */
  defineCue<P = Record<string, unknown>>(name: string, fn: (params: P) => Cue): this {
    this.cues.set(name, fn);
    return this;
  }
  defineFx(name: string, fn: Fx): this {
    this.fxLib.set(name, fn);
    return this;
  }

  /**
   * Calls `fn` on every frame, after the animations are applied, with the elapsed milliseconds.
   * Follows `speed`, so it pauses with its layer. Returns a function that stops it.
   */
  onFrame(fn: (dt: number) => void, layer: Layer = 'scene'): () => void {
    const loop = { fn, layer };
    this.loops.add(loop);
    this.wake();
    const stop = () => void this.loops.delete(loop);
    this.scope?.stops.push(stop);
    return stop;
  }

  /**
   * For values that change all the time, such as following the pointer: returns a function that
   * sends `prop` toward a new value with a spring, without creating an animation each time.
   */
  quickTo(target: Target, name: NativeProp | `--${string}` | (string & {}), opts: QuickOptions = {}): QuickTo {
    const { layer = 'ui' } = opts;
    const motion = spring(opts.spring ?? { duration: 300 });
    let id = this.hold(target);
    const first = this.actors.get(id)!;
    // a field of a plain object or of bind() goes by its own name, as in play()
    const field = (first.el as Bound | null)?.bound?.has(name) || (first.source !== undefined && name in first.source);
    if (!field && !Object.hasOwn(DEFAULTS, name) && !name.startsWith('--')) {
      throw new Error(`quickTo: "${name}" is not a number property`);
    }
    const prop = (field ? `--${name}` : name) as Prop;
    let channel = `${id}|${prop}`;
    const scope = this.scope;
    let goal = 0,
      speed = 0,
      stop: (() => void) | undefined;
    const halt = () => {
      stop?.();
      stop = undefined;
      speed = 0;
    };
    const owner = { lose: (c: string) => c === channel && halt() };
    const write = (v: number) => {
      const a = this.actors.get(id);
      if (!a) return halt();
      a.velocity[prop] = speed;
      a.state[prop] = v;
      this.dirty.add(a);
    };
    const step = (dt: number) => {
      const from = this.value(id, prop);
      const sec = dt / 1000;
      const v = motion.at(from, goal, speed, sec);
      speed = (motion.at(from, goal, speed, sec + 0.001) - v) * 1000;
      if (Math.abs(goal - v) < 0.001 && Math.abs(speed) < 0.01) {
        halt();
        write(goal);
      } else write(v);
    };
    const set = ((value: number) => {
      if (!Number.isFinite(value)) return;
      // the element may come back after being released for leaving the page
      if (!this.actors.has(id) && this.pruned.has(first) && (target as { isConnected?: boolean }).isConnected) {
        id = this.hold(target);
        channel = `${id}|${prop}`;
      }
      if (!this.actors.has(id)) return;
      this.mirrors.get(id)?.();
      this.track(id, scope);
      const old = this.owners.get(channel);
      if (old !== owner) {
        this.owners.set(channel, owner);
        old?.lose(channel);
      }
      const a = this.actors.get(id)!;
      if (field && a.state[prop] === undefined) this.learn(a, prop);
      this.seed(id, prop);
      goal = value;
      if (this.reducedMotion) {
        halt();
        write(value);
        this.flush();
      } else if (!stop) {
        speed = this.actors.get(id)!.velocity[prop] ?? 0;
        stop = this.onFrame(step, layer);
      }
    }) as QuickTo;
    set.stop = halt;
    scope?.stops.push(halt);
    return set;
  }

  /**
   * Runs `setup` and remembers the animations, drags, frame callbacks and scroll or view triggers
   * it creates. `revert()` removes them and restores the styles. `setup` may return its own cleanup.
   * Code that runs later, such as in an event handler, is only collected through `add()`.
   */
  context(setup: (context: Context) => void | (() => void)): Context {
    const scope: Scope = { stops: [], saved: new Map() };
    let reverted = false;
    const undo = () => {
      for (const stop of scope.stops.splice(0).reverse()) {
        try {
          stop();
        } catch (err) {
          this.onError(err, 'revert');
        }
      }
      for (const [actor, saved] of scope.saved) this.putBack(actor, saved);
      scope.saved.clear();
    };
    const collect = (fn: () => void | (() => void)) => {
      const outer = this.scope;
      this.scope = scope;
      try {
        const cleanup = fn();
        if (typeof cleanup === 'function') {
          // runs once, from revert() or destroy()
          const once = () => {
            if (this.cleanups.delete(once)) cleanup();
          };
          this.cleanups.add(once);
          scope.stops.push(once);
        }
      } finally {
        this.scope = outer;
      }
      // revert() was called while fn was still running
      if (reverted) undo();
    };
    const context: Context = {
      add: (fn) => {
        if (!reverted) collect(fn);
      },
      revert: () => {
        if (reverted) return;
        reverted = true;
        undo();
      },
    };
    this.scope?.stops.push(context.revert);
    collect(() => setup(context));
    return context;
  }

  /**
   * Runs `setup` as a context while the media query matches, reverts it when it stops matching,
   * and runs it again when it matches again. Returns the function that removes the rule.
   */
  media(query: string, setup: (context: Context) => void | (() => void)): () => void {
    if (typeof matchMedia !== 'function') return () => {};
    const list = matchMedia(query);
    let active: Context | undefined;
    const sync = () => {
      if (list.matches && !active) active = this.context(setup);
      else if (!list.matches && active) {
        active.revert();
        active = undefined;
      }
    };
    const stop = () => {
      list.removeEventListener('change', sync);
      this.scopes.delete(stop);
      active?.revert();
      active = undefined;
    };
    list.addEventListener('change', sync);
    this.scopes.add(stop);
    this.scope?.stops.push(stop);
    sync();
    return stop;
  }

  /** Remembers how an actor was before the current context first touched it. */
  private track(id: string, scope = this.scope): void {
    const a = this.actors.get(id);
    if (!a || !scope || scope.saved.has(a)) return;
    scope.saved.set(a, {
      state: { ...a.state },
      units: { ...a.units },
      css: new Map(a.cache),
      fx: new Set(a.fx.keys()),
    });
  }

  /** Writes a value such as visibility: hidden, which has nothing to mix. */
  private setText(id: string, prop: string, value: string): void {
    const a = this.actors.get(id);
    if (!a) return;
    if (a.source) {
      const fields = a.source as Record<string, unknown>;
      if (prop in fields) fields[prop] = value;
      else this.onError(new Error(`"${prop}" is not a field of ${id}`), `css:${prop}`);
      return;
    }
    if (!a.el) return;
    if (!prop.startsWith('--') && typeof CSS !== 'undefined' && CSS.supports && !CSS.supports(prop, value)) {
      this.onError(new Error(`"${value}" is not a value of ${prop}`), `css:${prop}`);
      return;
    }
    for (const key of Object.keys(a.state)) {
      if (key === prop || key.startsWith(`${prop}~`) || key.startsWith(`${prop}#`)) delete a.state[key as Prop];
    }
    if (!a.original.has(prop))
      a.original.set(prop, (a.el as unknown as HTMLElement).style.getPropertyValue?.(prop) ?? '');
    a.cache.set(prop, value);
    (a.text ??= new Map()).set(prop, value);
    put(a.el, prop, value);
  }

  /**
   * Removes what Noctide wrote on a target, gives back the styles it had and forgets its values.
   * Use it before changing the style yourself. Drag and other gestures stay attached.
   */
  clear(target: Target): void {
    if (isSelector(target) && !this.actors.has(target)) {
      for (const el of select(target) ?? []) this.clear(el);
      return;
    }
    const id = typeof target === 'string' ? target : this.ids.get(target);
    const a = id === undefined ? undefined : this.actors.get(id);
    if (!a) return;
    this.mirrors.get(id!)?.();
    for (const run of this.runs) {
      if (!(run instanceof Playback)) continue;
      for (const c of [...run.channels]) if (c.startsWith(`${id}|`)) run.lose(c);
    }
    for (const c of [...this.owners.keys()]) if (c.startsWith(`${id}|`)) this.owners.delete(c);
    if (a.el && !a.source) for (const key of a.cache.keys()) put(a.el, key, a.original.get(key) || null);
    a.cache.clear();
    a.original.clear();
    a.seeded.clear();
    a.added.clear();
    a.fx.clear();
    a.state = {};
    a.units = {};
    a.velocity = {};
    a.warp = a.counter = a.auto = a.text = undefined;
    this.dirty.delete(a);
  }

  private putBack(a: Actor, saved: Saved): void {
    for (const prop of a.text?.keys() ?? []) if (!saved.css.has(prop)) a.text!.delete(prop);
    // a flip half way leaves a correction on the children and corners
    if (a.warp) this.stretch(a, 1, 1);
    a.warp = undefined;
    a.counter = undefined;
    for (const key of a.fx.keys()) if (!saved.fx.has(key)) a.fx.delete(key);
    for (const name of new Set([...a.cache.keys(), ...a.original.keys()])) {
      const value = saved.css.get(name) ?? a.original.get(name);
      if (a.el) put(a.el, name, value || null);
    }
    a.cache = new Map(saved.css);
    a.state = { ...saved.state };
    a.units = { ...saved.units };
    a.velocity = {};
    a.seeded.clear();
    a.added.clear();
    this.dirty.delete(a);
  }

  get(target: Target, prop: Prop): number {
    const id = this.hold(target);
    const a = this.actors.get(id);
    if (a?.source) {
      this.learn(a, `--${prop}`);
      return this.value(id, `--${prop}`);
    }
    if (a && prop.startsWith('attr:')) {
      const key = `--${prop}` as Prop;
      if (a.state[key] === undefined) this.learn(a, key);
      return this.value(id, key);
    }
    const bound = (a?.el as Bound | null | undefined)?.bound;
    const p = bound?.has(prop)
      ? `--${prop}`
      : Object.hasOwn(DEFAULTS, prop) || prop.startsWith('--')
        ? prop
        : toKebab(prop);
    // a variable such as 1rem is a length: keep its unit for the next animation
    const length =
      p.startsWith('--') && a?.el && a.state[p as Prop] === undefined
        ? /^-?(\d*\.)?\d+([a-z]+|%)$/i.test(readText(a.el, p)?.trim() ?? '')
        : false;
    this.seed(id, p, length ? { unit: undefined } : undefined);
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
    const { threshold = 0, rootMargin, root, leave } = opts;
    let run: Playback | undefined;
    let inside = false;
    const stop = () => observer.disconnect();
    const watch = () =>
      void run!.finished.then((reason) => {
        if (!leave || reason === 'cancelled' || reason === 'interrupted') stop();
      });
    const toward = (direction: 1 | -1) => {
      const ended = run!.reason;
      run!.toward(direction);
      if (ended && !run!.reason) watch();
    };
    // Created before play() so invalid options throw without side effects.
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1]!;
        if (entry.isIntersecting && entry.intersectionRatio >= threshold - 0.001) {
          if (inside) return;
          inside = true;
          if (!leave) stop();
          toward(1);
        } else if (leave && inside && !entry.isIntersecting) {
          inside = false;
          toward(-1);
          if (leave === 'reset') {
            run!.skip();
            run!.rewind();
          }
          this.flush();
        }
      },
      {
        threshold: leave ? [0, threshold] : threshold,
        ...(rootMargin !== undefined && { rootMargin }),
        ...(root !== undefined && { root }),
      },
    );
    run = this.play(cue, { ...opts, hold: true });
    if (run.held) {
      observer.observe(el);
      this.scope?.stops.push(stop);
      opts.signal?.addEventListener('abort', stop, { once: true });
      watch();
    }
    return run;
  }

  /**
   * Scrubs the scene with the scroll position of `el`, in both directions.
   * `duration` and `delay` act as proportions. Without a window, shows the end state.
   */
  onScroll(el: Element, cue: Cue, opts: ScrollOptions = {}): Playback {
    if (!el) throw new Error('Invalid element (did querySelector find anything?)');
    const { range = 'cover', root, axis = 'y', start, end, smooth = 0, snap } = opts;
    if ((start === undefined) !== (end === undefined)) throw new Error('onScroll: give both start and end');
    const x = axis === 'x';
    const box = root && (x ? 'clientWidth' : 'clientHeight') in root ? (root as Element) : undefined;
    const win = typeof window === 'object' ? window : undefined;
    const target = box ?? win;
    const run = this.play(cue, { ...opts, hold: true });
    if (!Number.isFinite(run.duration)) {
      run.cancel();
      throw new Error('onScroll: the cue cannot repeat forever');
    }
    if (!target) {
      run.skip();
      this.flush();
      return run;
    }
    if (!run.held) return run;

    let resizer: ResizeObserver | undefined;
    let goal = 0,
      shown: number | undefined,
      follow: (() => void) | undefined,
      idle: ReturnType<typeof setTimeout> | undefined;
    const show = (p: number) => {
      shown = p;
      run.seek(p * run.duration);
      this.flush();
    };
    const chase = (dt: number) => {
      const next = goal + (shown! - goal) * Math.exp(-dt / smooth);
      const there = Math.abs(goal - next) < 0.0005;
      show(there ? goal : next);
      if (there || run.reason || !run.held) {
        follow?.();
        follow = undefined;
      }
    };
    /** Scrolls to the closest snap point; `length` is the px between progress 0 and 1. */
    const settle = (length: number) => {
      if (!snap?.length || goal <= 0 || goal >= 1) return;
      const nearest = snap.reduce((a, b) => (Math.abs(b - goal) < Math.abs(a - goal) ? b : a));
      const by = (nearest - goal) * length;
      if (Math.abs(by) < 1) return;
      const behavior = this.reducedMotion ? 'auto' : 'smooth';
      (box ?? win!).scrollBy({ [x ? 'left' : 'top']: by, behavior });
    };
    const detach = () => {
      follow?.();
      clearTimeout(idle);
      target.removeEventListener('scroll', sync);
      target.removeEventListener('resize', sync);
      win?.removeEventListener('resize', sync);
      resizer?.disconnect();
    };
    const sync = () => {
      // resume() or reverse() hand the scene back to the clock.
      if (!run.held || run.reason) return detach();
      const rect = el.getBoundingClientRect();
      const client = x ? 'clientWidth' : 'clientHeight';
      const view = box ? box[client] : (win!.document.scrollingElement ?? win!.document.documentElement)[client];
      const edge = x ? 'left' : 'top';
      const top = rect[edge] - (box ? box.getBoundingClientRect()[edge] + box[x ? 'clientLeft' : 'clientTop'] : 0);
      const height = x ? rect.width : rect.height;
      let p: number;
      let length = range === 'cover' ? view + height : Math.abs(height - view);
      if (start && end) {
        // px still to scroll before the point of el meets the point of the viewport
        const left = ([own, port]: [number, number]) => top + own * height - port * view;
        length = (end[0] - start[0]) * height - (end[1] - start[1]) * view;
        // an end that comes before the start makes a single switch
        p = length > 0 ? -left(start) / length : Number(left(start) <= 0);
      } else if (range === 'cover') p = (view - top) / (view + height);
      else if (height > view) p = -top / (height - view);
      else p = view > height ? (view - height - top) / (view - height) : Number(top <= 0);
      goal = Math.max(0, Math.min(p, 1));
      // the first position is shown as it is
      if (!smooth || this.reducedMotion || shown === undefined) show(goal);
      else follow ??= this.onFrame(chase, run.layer);
      if (snap) {
        clearTimeout(idle);
        idle = setTimeout(settle, 150, length);
      }
    };
    target.addEventListener('scroll', sync, { passive: true });
    win?.addEventListener('resize', sync, { passive: true });
    if (typeof ResizeObserver === 'function') {
      resizer = new ResizeObserver(sync);
      resizer.observe(el);
      if (box) resizer.observe(box);
    }
    void run.finished.then(detach);
    this.scope?.stops.push(detach);
    sync();
    const plain = !start && !smooth && !root;
    if (opts.native && plain && !this.reducedMotion && !run.reason) this.scrollMirror(run, el, x ? 'x' : 'y', range);
    return run;
  }

  /**
   * Animates a layout change: measures, calls `mutate` (synchronous DOM change),
   * then moves each element from its old box to the new one.
   * With `enter` and `leave`, added and removed elements are animated too.
   */
  flip(targets: FlipTargets, mutate: () => PromiseLike<unknown>, opts?: FlipOptions): Promise<Playback>;
  flip(targets: FlipTargets, mutate: () => void, opts?: FlipOptions): Playback;
  flip(targets: FlipTargets, mutate: () => unknown, opts: FlipOptions = {}): Playback | Promise<Playback> {
    const read = () => {
      const now = typeof targets === 'function' ? targets() : targets;
      return 'style' in now ? [now as Element] : Array.from(now as Iterable<Element>);
    };
    const { duration = 300, ease, spring, scale = true, correct = true } = opts;
    const enter = hiddenState(opts.enter);
    const leave = hiddenState(opts.leave);
    const timing = { duration, ...(ease !== undefined && { ease }), ...(spring && { spring }) };
    if (this.leaving.size) this.finishLeaving(read());
    const list = read();
    const warped = list.flatMap((el) => {
      const id = this.ids.get(el);
      const a = id === undefined ? undefined : this.actors.get(id);
      return a?.warp ? [{ a, warp: a.warp }] : [];
    });
    for (const el of list) this.unwarp(el);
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
    const keys = opts.key ? new Map(before.map((item) => [item.el, opts.key!(item.el)])) : undefined;
    const change = mutate() as PromiseLike<unknown> | undefined;
    const animate = (): Playback => {
      // Elements that take the place of another one with the same key.
      const pairs = new Map<Element, (typeof before)[number]>();
      const replaced = new Set<Element>();
      if (keys) {
        const shows = (r: DOMRect) => !!(r.width && r.height);
        const gone = before.filter(
          (i) => shows(i.rect) && (i.el.isConnected === false || !shows(i.el.getBoundingClientRect())),
        );
        for (const el of read()) {
          const own = before.find((i) => i.el === el);
          if ((own && shows(own.rect)) || el.isConnected === false) continue;
          const key = opts.key!(el);
          const from = key == null ? undefined : gone.find((i) => keys.get(i.el) === key && !replaced.has(i.el));
          if (!from) continue;
          pairs.set(el, from);
          replaced.add(from.el);
        }
      }

      // The values an element returns to, even if it is halfway through entering.
      const resting = (el: Element, state: HiddenState): Props => {
        const prev = this.fades.get(el);
        const pending = prev && (prev.run.reason === null || prev.run.reason === 'cancelled');
        const target = el as unknown as StyleTarget;
        return Object.fromEntries(
          Object.keys(state).map((p) => [p, (pending ? prev.rest[p] : undefined) ?? this.get(target, p)]),
        );
      };
      // the box on screen also includes the uniform scale
      const shown = (target: StyleTarget, now: Box) => {
        const all = this.get(target, 'scale');
        return { x: now.scaleX * all, y: now.scaleY * all };
      };
      const moved: { el: Element; rest: Box }[] = [];
      const removed: ((typeof before)[number] & { parent: ParentNode; rest: Props })[] = [];
      const entered: { el: Element; rest: Props }[] = [];
      const par: Cue[] = [];
      const warps: { el: Element; warp: Warp }[] = [];
      const late = [...pairs.keys()].filter((el) => !before.some((i) => i.el === el));
      const all = [
        ...before,
        ...late.map((el) => {
          const target = el as unknown as StyleTarget;
          const now: Box = {
            x: this.get(target, 'x'),
            y: this.get(target, 'y'),
            scaleX: this.get(target, 'scaleX'),
            scaleY: this.get(target, 'scaleY'),
          };
          return { ...pairs.get(el)!, el, target, now, parent: el.parentNode };
        }),
      ];
      for (const item of all) {
        if (replaced.has(item.el)) continue;
        const { el, target, now, parent } = item;
        const a = pairs.get(el)?.rect ?? item.rect;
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
        if (correct && (from.scaleX !== undefined || from.scaleY !== undefined)) {
          // measured before anything moves, in the new layout
          warps.push({
            el,
            warp: measureWarp(el, b, shown(target, now), { x: rest.scaleX, y: rest.scaleY }),
          });
        }
        par.push({ actor: target, from, to, ...timing });
      }

      if (enter) {
        const old = new Set(list);
        for (const el of read()) {
          if (old.has(el) || pairs.has(el) || el.isConnected === false) continue;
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

      // children that are flipped themselves keep their own motion
      const flipped = new Set<unknown>(moved.map((m) => m.el));
      for (const { el, warp } of warps) {
        warp.kids = warp.kids.filter((k) => !flipped.has(k.el));
        const a = this.actors.get(this.hold(el as unknown as StyleTarget))!;
        a.warp = warp;
        for (const kid of warp.kids) this.hold(kid.el);
      }
      const run = this.start({ par }, opts, true);
      for (const { el } of warps) {
        const a = this.actors.get(this.ids.get(el)!);
        if (a) this.render(a);
        // a cancelled flip stays half way, so its correction stays too
        void run.finished.then(
          (reason) => reason !== 'cancelled' && this.flips.get(el)?.run === run && this.unwarp(el),
        );
      }
      for (const { el, rest } of moved) this.flips.set(el, { rest, run });
      for (const { el, rest } of entered) this.fades.set(el, { rest, run });
      for (const { done } of exits) void run.finished.then(done);
      return run;
    };
    if (typeof change?.then !== 'function') return animate();
    // a flip still in flight keeps moving during the wait, so its correction comes back until then
    for (const { a, warp } of warped) {
      a.warp = warp;
      this.render(a);
    }
    return Promise.resolve(change).then(() => {
      for (const el of list) this.unwarp(el);
      return animate();
    });
  }

  private unwarp(el: Element): void {
    const id = this.ids.get(el);
    const a = id === undefined ? undefined : this.actors.get(id);
    if (!a?.warp) return;
    this.stretch(a, 1, 1);
    a.warp = undefined;
  }

  /** Applies the correction of a warp for an element scaled `sx` by `sy` times its resting scale. */
  private stretch(a: Actor, sx: number, sy: number): void {
    const { kids, radius } = a.warp!;
    const still = Math.abs(sx - 1) < 0.0005 && Math.abs(sy - 1) < 0.0005;
    for (const kid of kids) {
      const k = this.actors.get(this.ids.get(kid.el)!);
      if (!k) continue;
      k.counter = still || !sx || !sy ? undefined : counter(kid, sx, sy);
      this.render(k);
    }
    const style = a.el!.style as { setProperty(n: string, v: string): void; removeProperty(n: string): void };
    for (const { name, x, y, inline } of radius ?? []) {
      if (!still && sx && sy) style.setProperty(name, `${x / Math.abs(sx)}px ${y / Math.abs(sy)}px`);
      else if (inline) style.setProperty(name, inline);
      else style.removeProperty(name);
    }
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

  /**
   * Moves what a pointer holds. The first move starts an instant animation, which takes the
   * properties. While nothing else takes them, the next moves only write the values.
   */
  private carry(target: StyleTarget, layer: Layer): (to: Partial<Record<NativeProp, number>>) => void {
    let last: Playback | undefined;
    return (to) => {
      const id = this.ids.get(target);
      const a = id === undefined ? undefined : this.actors.get(id);
      const moves = Object.entries(to) as [Prop, number][];
      const held =
        a &&
        last?.reason === 'completed' &&
        moves.every(
          ([prop, v]) =>
            Number.isFinite(v) &&
            this.owners.get(`${id}|${prop}`) === last &&
            // a % or unit part set meanwhile has to be cleared by a full animation
            !Object.entries(a.state).some(([k, n]) => n && (k === `${prop}%` || k.startsWith(`${prop}:`))),
        );
      if (!held) {
        last = this.start({ actor: target, to }, { layer }, true);
        return;
      }
      this.mirrors.get(id!)?.();
      for (const [prop, v] of moves) {
        a.velocity[prop] = 0;
        a.state[prop] = v;
      }
      this.dirty.add(a);
      this.flush();
    };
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
        move: this.carry(target, layer),
        spring: (to, velocity, spring) => {
          // The spring starts with the speed of the pointer.
          const a = this.actors.get(this.ids.get(target)!);
          if (a) Object.assign(a.velocity, velocity);
          const run = this.start({ actor: target, to, spring }, { layer }, true);
          return () => run.reason === null;
        },
        glide: (to, duration) => void this.start({ actor: target, to, duration, ease: 'outExpo' }, { layer }, true),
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
    this.track(this.ids.get(target) ?? this.hold(target));
    this.scope?.stops.push(stop);
    opts.signal?.addEventListener('abort', stop, { once: true });
    return stop;
  }

  /** `start` runs when a mouse or pen comes over `el`, and what it returns when it leaves. */
  hover(el: Element, start: HoverStart, opts: GestureOptions = {}): () => void {
    if (!el) throw new Error('Invalid element (did querySelector find anything?)');
    return this.gesture(() => attachHover(el, start, (fn) => this.guard('hover', fn)), opts.signal);
  }

  /** `start` runs on press, and what it returns on release, with `true` if it happened over `el`. */
  press(el: Element, start: PressStart, opts: GestureOptions = {}): () => void {
    if (!el) throw new Error('Invalid element (did querySelector find anything?)');
    return this.gesture(() => attachPress(el, start, (fn) => this.guard('press', fn)), opts.signal);
  }

  /** One finger moves `el`, two fingers also scale it (and turn it, with `rotate`). */
  pinch(el: Element, opts: PinchOptions = {}): () => void {
    if (!el) throw new Error('Invalid element (did querySelector find anything?)');
    this.drags.get(el)?.();
    const target = el as unknown as StyleTarget;
    const layer = opts.layer ?? 'ui';
    const stop = this.gesture(
      () =>
        attachPinch(
          el as HTMLElement,
          {
            read: () => ({
              x: this.get(target, 'x'),
              y: this.get(target, 'y'),
              scale: this.get(target, 'scale'),
              rotate: this.get(target, 'rotate'),
            }),
            move: this.carry(target, layer),
            glide: (to, duration) => void this.start({ actor: target, to, duration, ease: 'outExpo' }, { layer }, true),
          },
          opts,
          (fn) => this.guard('pinch', fn),
        ),
      opts.signal,
      (off) => {
        if (this.drags.get(el) === off) this.drags.delete(el);
      },
    );
    this.drags.set(el, stop);
    this.track(this.ids.get(target) ?? this.hold(target));
    return stop;
  }

  private guard(source: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      this.onError(err, source);
    }
  }

  private gesture(attach: () => () => void, signal?: AbortSignal, after?: (stop: () => void) => void): () => void {
    if (signal?.aborted) return () => {};
    const detach = attach();
    const stop = () => {
      if (!this.gestures.delete(stop)) return;
      signal?.removeEventListener('abort', stop);
      detach();
      after?.(stop);
    };
    this.gestures.add(stop);
    this.scope?.stops.push(stop);
    signal?.addEventListener('abort', stop, { once: true });
    return stop;
  }

  private hold(el: Target): string {
    const pending = new Map<object, string>();
    const id = this.resolve(el, pending);
    for (const [target, newId] of pending) this.register(newId, target, {}, true);
    return id;
  }

  /**
   * With `native`, the browser also shows the motion on its own clock, so it stays smooth while the
   * page is busy. Only for x, y, z, rotate, scale, skew, opacity and filters; otherwise it is ignored.
   */
  play(cue: Cue, opts: { layer?: Layer; signal?: AbortSignal; hold?: boolean; native?: boolean } = {}): Playback {
    return this.start(cue, opts);
  }

  /** `keepPercent`: numbers in `x` and `y` leave their percentage part alone. */
  private start(
    cue: Cue,
    opts: { layer?: Layer; signal?: AbortSignal; hold?: boolean; native?: boolean },
    pxOnly = false,
  ): Playback {
    this.prune();
    const pending = new Map<object, string>();
    const lookup = (id: string) => [...pending].find(([, other]) => other === id)?.[0];
    const plan = compile(
      cue,
      {
        resolve: (t) => this.resolve(t, pending),
        expand: (t) => this.expand(t),
        hasFx: (n) => this.fxLib.has(n),
        hasCommand: (n) => this.commands.has(n),
        cue: (name, params) => {
          const make = this.cues.get(name);
          if (!make) throw new Error(`Unknown cue: "${name}"`);
          return make(params);
        },
        bound: (id) => {
          const a = this.actors.get(id);
          const fresh = lookup(id);
          if (a?.source || (fresh && !isStyled(fresh))) return EVERY;
          return (a?.el as Bound | null | undefined)?.bound;
        },
        current: (id, prop) => {
          const a = this.actors.get(id);
          if (a) {
            if (Object.hasOwn(DEFAULTS, prop) || prop.startsWith('--')) return this.get(id, prop as NativeProp);
            if (a.el) return a.cache.get(prop) ?? readText(a.el, prop) ?? '';
          }
          // a target seen for the first time: the style it has, or the default of the property
          const el = lookup(id) as StyleTarget | undefined;
          const text = el ? readText(el, prop) : undefined;
          if (!Object.hasOwn(DEFAULTS, prop)) return text ?? '';
          const own = prop === 'opacity' ? parseFloat(text ?? '') : NaN;
          return Number.isFinite(own) ? own : DEFAULTS[prop as keyof typeof DEFAULTS];
        },
        hasUnit: (id, prop) => {
          const a = this.actors.get(id);
          if (a?.state[prop as Prop] !== undefined) return !!a.units[prop];
          const el = a?.el ?? (lookup(id) as StyleTarget | undefined);
          return !!el && /^-?(\d*\.)?\d+([a-z]+|%)$/i.test(readText(el, prop) ?? '');
        },
        measure: (id, prop) => this.measure(this.actors.get(id)?.el ?? (lookup(id) as StyleTarget), prop),
        units: (id, axis) =>
          Object.keys(this.actors.get(id)?.state ?? {}).flatMap((k) =>
            k === `${axis}%` ? ['%'] : k.startsWith(`${axis}:`) ? [k.slice(2)] : [],
          ),
      },
      pxOnly,
    );
    // Register only after the whole cue validates.
    for (const [el, id] of pending) this.register(id, el, {}, true);
    const learned = new Set<string>();
    for (const item of plan.items) {
      if (!('actor' in item)) continue;
      this.mirrors.get(item.actor)?.();
      if (item.kind !== 'seg') continue;
      const a = this.actors.get(item.actor);
      const prop = item.prop.split('~')[0]!;
      if (!a || !prop.startsWith('--') || !(a.source || prop.startsWith(ATTR))) continue;
      // a field that does not exist yet starts at from
      const values = a.source as Record<string, unknown> | undefined;
      if (values && item.from !== undefined && !/[#~]/.test(item.prop)) values[prop.slice(2)] ??= item.from;
      if (!learned.has(`${item.actor}|${prop}`)) this.learn(a, prop);
      learned.add(`${item.actor}|${prop}`);
    }
    for (const item of plan.items) if ('actor' in item) this.track(item.actor);
    const layer = opts.layer ?? 'scene';
    const abort = () => run.cancel();
    const run: Playback = new Playback(
      plan,
      this.host(layer),
      layer,
      (r) => {
        this.runs.delete(r);
        drop?.();
        // Keep owners: a finished run loses the channel if another takes it.
        opts.signal?.removeEventListener('abort', abort);
      },
      () => {
        if (opts.signal?.aborted) return false;
        opts.signal?.addEventListener('abort', abort, { once: true });
        this.runs.add(run);
        attach();
        this.wake();
        return true;
      },
    );
    run.layerSpeed = () => this.speed[layer];
    let drop: (() => void) | undefined;
    const attach = () => {
      if (opts.native && !this.reducedMotion) drop = this.mirrorRun(run);
    };
    if (opts.signal?.aborted) {
      run.cancel();
      return run;
    }
    this.scope?.stops.push(revertRun(new WeakRef(run), this.owners));
    opts.signal?.addEventListener('abort', abort, { once: true });
    this.runs.add(run);

    // Newest animation wins, per property.
    for (const c of run.channels) {
      // additive channels are unique and replace nothing
      if (c.includes('|+')) {
        // a browser animation would cover what is added inline
        this.mirrors.get(c.slice(0, c.indexOf('|')))?.();
        continue;
      }
      const old = this.owners.get(c);
      this.owners.set(c, run);
      old?.lose(c);
    }
    run.prime();
    if (opts.hold) run.hold();
    run.update(0); // apply instant steps now
    this.flush();
    if (!run.reason) attach();
    run.syncMirror();
    this.wake();
    return run;
  }

  /** Shows a run with one browser animation per element. Returns the function that removes it. */
  private mirrorRun(run: Playback): (() => void) | undefined {
    const frames = this.keyframes(run);
    if (!frames) return undefined;
    const { ids, shown, keys } = frames;
    const list = shown.map((a, n) => mirror(a.el as unknown as Element, keys[n]!, run.duration));
    const drop = () => {
      if (run.mirror !== handle) return;
      run.mirror = undefined;
      for (const id of ids) if (this.mirrors.get(id) === drop) this.mirrors.delete(id);
      for (const one of list) one.cancel();
    };
    const handle = {
      time: () => (this.auto ? list[0]!.time() : null),
      sync: (position: number, rate: number, seek?: boolean) => {
        for (const one of list) one.sync(position, rate, seek);
      },
    };
    for (const id of ids) this.mirrors.get(id)?.();
    run.mirror = handle;
    for (const id of ids) this.mirrors.set(id, drop);
    return drop;
  }

  private scrollMirror(run: Playback, subject: Element, axis: 'x' | 'y', range: string): void {
    const Timeline = (globalThis as { ViewTimeline?: new (o: object) => object }).ViewTimeline;
    const frames = Timeline && this.keyframes(run);
    if (!frames) return;
    const { ids, shown, keys } = frames;
    const timeline = new Timeline({ subject, axis });
    const list = shown.map((a, n) => mirrorScroll(a.el as unknown as Element, keys[n]!, timeline, range));
    const drop = () => {
      if (run.mirror !== handle) return;
      run.mirror = undefined;
      for (const id of ids) if (this.mirrors.get(id) === drop) this.mirrors.delete(id);
      for (const cancel of list) cancel();
    };
    // resume() and reverse() hand the scene back to the clock
    const handle = { time: () => null, sync: () => void (run.held || drop()) };
    for (const id of ids) this.mirrors.get(id)?.();
    run.mirror = handle;
    for (const id of ids) this.mirrors.set(id, drop);
    void run.finished.then(drop);
    this.scope?.stops.push(drop);
  }

  /** The run sampled as browser keyframes, or `undefined` if the browser can't show it. */
  private keyframes(run: Playback) {
    const steps = run.steps;
    if (!steps) return undefined;
    const ids = [...new Set(steps.map((s) => s.actor))];
    const shown = ids.map((id) => this.actors.get(id)!);
    const ok = steps.every((s) => Object.hasOwn(DEFAULTS, s.prop) || isOffset(s.prop));
    if (!ok || shown.some((a) => !a.el || a.source || a.fx.size || a.added.size || !('animate' in a.el)))
      return undefined;
    const names = new Set(steps.map((s) => `${s.actor}|${cssName(s.prop)}`));
    const frames = Math.min(600, Math.ceil(run.duration / (1000 / 60)));
    const keys = ids.map(() => [] as Record<string, string | number>[]);
    for (let i = 0; i <= frames; i++) {
      const values = run.valuesAt((i / frames) * run.duration);
      ids.forEach((id, n) => {
        const state: Props = { ...shown[n]!.state };
        for (const { s, v } of values) if (s.actor === id) state[s.prop] = v;
        const frame: Record<string, string | number> = { offset: i / frames };
        this.paint(shown[n]!, state, (name, value) => {
          if (value !== null && names.has(`${id}|${name}`)) frame[name] = value;
        });
        keys[n]!.push(frame);
      });
    }
    return { ids, shown, keys };
  }

  /**
   * @internal Drives a run that isn't a cue, such as a typewriter. It follows `speed`, `skip()` and
   * `cancelAll()`, and replaces the previous run with the same key.
   */
  adopt<T extends Run>(key: object, create: (onEnd: (run: Run) => void) => T): T {
    this.keyed.get(key)?.cancel();
    const run = create((r) => this.runs.delete(r));
    this.keyed.set(key, run);
    this.runs.add(run);
    this.scope?.stops.push(() => run.cancel());
    this.wake();
    return run;
  }

  /** @internal Calls `sync` now and on every speed change. */
  follow(key: object, sync: () => boolean): void {
    this.followers.set(key, sync);
    this.syncSpeed();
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
    for (const loop of [...this.loops]) {
      const step = dt * this.speed[loop.layer];
      if (!step) continue;
      try {
        loop.fn(step);
      } catch (err) {
        this.loops.delete(loop);
        this.onError(err, 'frame');
      }
    }
    this.flush();
  }

  /** Settled state: saving mid-transition stores the destination. */
  snapshot(): Snapshot {
    const actors: Record<string, Props> = {};
    const units: Record<string, Record<string, string>> = {};
    const auto = new Map<string, Set<string>>();
    const text: Record<string, Record<string, string>> = {};
    const fx = new Map<string, Snapshot['fx'][number]>();
    for (const [id, a] of this.actors) {
      if (a.anon) continue;
      const sizes = [...(a.auto ?? [])].filter((p) => a.state[p as Prop] === undefined);
      auto.set(id, new Set(sizes));
      // a value set without animating, unless an animation has taken the property since
      const set = [...(a.text ?? [])].filter(
        ([p]) => !Object.keys(a.state).some((k) => k === p || k.startsWith(`${p}~`) || k.startsWith(`${p}#`)),
      );
      if (set.length) text[id] = Object.fromEntries(set);
      actors[id] = Object.fromEntries(Object.entries(a.state).filter(([k, v]) => v !== 0 || !isOffset(k)));
      if (Object.keys(a.units).length) units[id] = { ...a.units };
      for (const f of a.fx.values()) {
        if (f.dur === undefined)
          fx.set(`${id}|${f.id}`, { actor: id, id: f.id, name: f.name, params: { ...f.params }, layer: f.layer });
      }
    }
    for (const r of this.runs) {
      if (!(r instanceof Playback)) continue;
      r.settle(
        (id, prop, v, unit, toAuto) => {
          const s = actors[id];
          if (!s) return;
          if (toAuto) {
            auto.get(id)!.add(prop);
            delete s[prop];
            delete units[id]?.[prop];
            return;
          }
          auto.get(id)!.delete(prop);
          s[prop] = v;
          if (unit !== undefined) (units[id] ??= {})[prop] = unit;
        },
        (e) => {
          if (!actors[e.actor]) return;
          if (e.kind === 'text') {
            (text[e.actor] ??= {})[e.prop] = e.value;
            delete actors[e.actor]![e.prop as Prop];
            return;
          }
          const key = `${e.actor}|${e.id}`;
          if (e.kind === 'stopFx' || e.dur !== undefined) fx.delete(key);
          else fx.set(key, { actor: e.actor, id: e.id, name: e.name, params: { ...e.params }, layer: r.layer });
        },
      );
    }
    const sizes = Object.fromEntries([...auto].filter(([, set]) => set.size).map(([id, set]) => [id, [...set]]));
    return {
      v: 1,
      actors,
      fx: [...fx.values()],
      ...(Object.keys(units).length ? { units } : {}),
      ...(Object.keys(sizes).length ? { auto: sizes } : {}),
      ...(Object.keys(text).length ? { text } : {}),
    };
  }

  /** Register actors before calling. */
  restore(snap: Snapshot): void {
    this.finishLeaving();
    this.cancelAll();
    this.release();
    for (const [id, a] of this.actors) {
      if (a.anon) continue;
      a.fx.clear();
      a.added.clear();
      a.velocity = {};
      a.seeded.clear();
      a.units = { ...(a.el as Bound | null)?.shapes, ...snap.units?.[id] };
      a.state = { ...a.initial, ...snap.actors[id] };
      if (a.el) for (const key of a.cache.keys()) put(a.el, key, a.original.get(key) || null);
      a.cache.clear();
      a.text = undefined;
      for (const [prop, value] of Object.entries(snap.text?.[id] ?? {})) this.setText(id, prop, value);
      a.auto = new Set(snap.auto?.[id]);
      for (const prop of a.auto) {
        delete a.state[prop as Prop];
        a.el?.style.setProperty(prop, 'auto');
      }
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
    for (const stop of [...this.scopes]) stop();
    // other contexts keep their styles, but their listeners and timers must go
    for (const cleanup of [...this.cleanups].reverse()) {
      try {
        cleanup();
      } catch (err) {
        this.onError(err, 'destroy');
      }
    }
    this.loops.clear();
    for (const stop of [...this.drags.values()]) stop();
    for (const stop of [...this.gestures]) stop();
    this.finishLeaving();
    this.cancelAll();
    this.release();
    this.unwatch?.();
    for (const drop of [...this.mirrors.values()]) drop();
    this.ids.clear();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.actors.clear();
    this.followers.clear();
    this.dirty.clear();
  }

  private syncSpeed(): void {
    for (const r of this.runs) if (r instanceof Playback) r.syncMirror();
    for (const [key, sync] of this.followers) if (!sync()) this.followers.delete(key);
  }

  private host(layer: Layer): Host {
    const engine = this;
    return {
      get reducedMotion() {
        return engine.reducedMotion;
      },
      wake: () => engine.wake(),
      flush: () => engine.flush(),
      release: (id, prop) => engine.unsize(id, prop),
      read: (id, prop) => engine.value(id, prop),
      seed: (id, prop, css) => engine.seed(id, prop, css),
      velocity: (id, prop) => engine.actors.get(id)?.velocity[prop] ?? 0,
      write: (id, prop, v, velocity = 0, add) => {
        const a = engine.actors.get(id);
        if (!a) return;
        if (add !== undefined) {
          if (v === (a.added.get(add)?.v ?? 0)) return;
          if (v) a.added.set(add, { prop, v });
          else a.added.delete(add);
          engine.dirty.add(a);
          return;
        }
        a.velocity[prop] = velocity;
        if (a.state[prop] !== v) {
          a.state[prop] = v;
          engine.dirty.add(a);
        }
      },
      call: (name, arg, skipping) => {
        try {
          if (typeof name === 'function') name({ skipping });
          else engine.commands.get(name)?.(arg, { skipping });
        } catch (err) {
          engine.onError(err, typeof name === 'string' ? name : 'callback');
        }
      },
      text: (id, prop, value) => this.setText(id, prop, value),
      startFx: (id, fxId, name, params, dur) => {
        const a = engine.actors.get(id);
        if (a) {
          engine.mirrors.get(id)?.();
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
    let state = a.state;
    if (a.warp) {
      const { rest } = a.warp;
      this.stretch(a, (state.scaleX ?? 1) / rest.x, (state.scaleY ?? 1) / rest.y);
    }
    if (a.counter) {
      const c = a.counter;
      state = {
        ...state,
        x: (state.x ?? 0) + c.x,
        y: (state.y ?? 0) + c.y,
        scaleX: (state.scaleX ?? 1) * c.scaleX,
        scaleY: (state.scaleY ?? 1) * c.scaleY,
      };
    }
    if (a.added.size) {
      state = { ...state };
      for (const { prop, v } of a.added.values()) {
        state[prop] = (state[prop] ?? DEFAULTS[prop as NativeProp] ?? 0) + v;
      }
    }
    this.paint(a, state, (name, value) => {
      if ((a.cache.get(name) ?? null) === value) return;
      if (value === null) a.cache.delete(name);
      else {
        if (!a.original.has(name) && !name.startsWith(ATTR)) {
          const style = a.el!.style as { getPropertyValue?: (n: string) => string };
          a.original.set(name, style.getPropertyValue?.(name) ?? '');
        }
        a.cache.set(name, value);
      }
      put(a.el!, name, value);
    });
  }

  /** Turns values into CSS, handed to `set` one property at a time. */
  private paint(a: Actor, s: Props, set: (name: string, value: string | null) => void): void {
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
    const n = (v: number) => String(Math.round(v * 10000) / 10000);

    // Individual properties leave the user's transform intact.
    const parts: Record<string, string[]> = { x: [], y: [], z: [] };
    for (const [k, v] of Object.entries(s)) {
      if (v && isOffset(k)) parts[k[0]!]!.push(k.endsWith('%') ? `${n(v)}%` : `${n(v)}${k.slice(2)}`);
    }
    const length = (axis: string, px: number) => {
      const list = parts[axis]!;
      return list.length ? `calc(${[...list, `${n(px)}px`].join(' + ')})` : `${n(px)}px`;
    };
    const offsets = Object.keys(s).some(isOffset);
    const depth = s.z === undefined && !parts.z!.length ? '' : ` ${length('z', s.z ?? 0)}`;
    set('translate', moving || offsets || has('x', 'y', 'z') ? `${length('x', x)} ${length('y', y)}${depth}` : null);
    // There is no individual property for these, so they use transform.
    const turns: string[] = [];
    for (const p of ['rotateX', 'rotateY', 'skewX', 'skewY'] as const) {
      if (has(p)) turns.push(`${p}(${n(s[p]!)}deg)`);
    }
    if (turns.length) set('transform', turns.join(' '));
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
    // even blur(0px) traps position: fixed children, while none also keeps a CSS blur away
    const clear = filters.length === 1 && filters[0] === 'blur(0px)';
    if (filters.length) set('filter', clear ? 'none' : filters.join(' '));
    const colors = new Map<string, number[]>();
    const shapes = new Map<string, number[]>();
    for (const [k, v] of Object.entries(s)) {
      if (v === undefined || Object.hasOwn(DEFAULTS, k) || isOffset(k)) continue;
      const tilde = k.lastIndexOf('~');
      if (tilde > 0) {
        const name = k.slice(0, tilde);
        const values = shapes.get(name) ?? [];
        values[Number(k.slice(tilde + 1))] = v;
        shapes.set(name, values);
      } else if (k.includes('#')) {
        const name = k.slice(0, k.indexOf('#'));
        const ch = colors.get(name) ?? [];
        ch[Number(k.slice(k.indexOf('#') + 1))] = v;
        colors.set(name, ch);
      } else set(k, `${n(v)}${a.units[k] ?? (k.startsWith('--') ? '' : 'px')}`);
    }
    for (const [name, values] of shapes) {
      const shape = fromTemplate(a.units[name]!, []);
      // an older cue with a longer shape may still write extra numbers
      set(name, join({ ...shape, values: values.slice(0, shape.text.length - 1) }));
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
        [...this.runs].some((r) => !(r instanceof Playback && (r.held || r.paused))) ||
        this.loops.size > 0 ||
        [...this.actors.values()].some(
          (a) =>
            [...a.fx.values()].some((f) => this.speed[f.layer] > 0) &&
            (a.el as { isConnected?: boolean } | null)?.isConnected !== false,
        );
      this.frame = alive ? requestAnimationFrame(tick) : 0;
    };
    this.frame = requestAnimationFrame(tick);
  }
}
