import type { SpringConfig } from './spring.js';
import type { Layer } from './types.js';

export interface DragState {
  /** Current `x` and `y`, in px. */
  x: number;
  y: number;
  /** Pointer speed, in px per second. */
  vx: number;
  vy: number;
  /** With `zones`: the one under the pointer, or `null`. */
  over?: Element | null;
}
export interface DragOptions {
  /** Move on one axis only. */
  axis?: 'x' | 'y';
  /** The dragged element can't leave this one. */
  bounds?: Element;
  /** Spring back to where it started on release. */
  snap?: boolean | SpringConfig;
  /** Keep sliding after release. A number sets how far: ms of the release speed, default 325. Ignored with `snap`. */
  inertia?: boolean | number;
  /** Places to drop on. `state.over` says which one the pointer is on. */
  zones?: Iterable<Element>;
  onStart?: (state: DragState) => void;
  onMove?: (state: DragState) => void;
  /** Runs after `snap` starts, so an animation played here replaces it. */
  onEnd?: (state: DragState) => void;
  /** Default 'ui'. */
  layer?: Layer;
  signal?: AbortSignal;
}
type Point = { x: number; y: number };

export interface DragHost {
  position(): Point;
  move(to: Point): void;
  /** Returns a check that is true while the spring is still moving. */
  spring(to: Point, velocity: Point, config: SpringConfig): () => boolean;
  glide(to: Point, duration: number): void;
  error(error: unknown): void;
}

type Grab = DragState & {
  id: number;
  time: number;
  px: number;
  py: number;
  from: Point;
  min: Point;
  max: Point;
  /** Layout position when grabbed. */
  slot: Point;
  scroll: Point;
  scale: Point;
  cx: number;
  cy: number;
};

/** Follows one pointer at a time. Returns the function that detaches it. */
export function attachDrag(el: HTMLElement, host: DragHost, opts: DragOptions): () => void {
  const { axis, bounds, snap, inertia } = opts;
  // an element larger than its bounds has the limits the other way round: it keeps covering them
  const clamp = (v: number, a: number, b: number) => Math.max(Math.min(a, b), Math.min(v, Math.max(a, b)));
  if (typeof inertia === 'number' && !(inertia >= 0)) throw new RangeError('drag: inertia must be 0 or more');
  let home: Point = { x: 0, y: 0 };
  let returning: (() => boolean) | undefined;
  let grab: Grab | undefined;

  const notify = (callback: ((state: DragState) => void) | undefined, state: DragState) => {
    try {
      callback?.(state);
    } catch (err) {
      host.error(err);
    }
  };
  const read = ({ x, y, vx, vy, over }: DragState): DragState => ({
    x,
    y,
    vx,
    vy,
    ...(over !== undefined && { over }),
  });
  const slot = (): Point => ({ x: el.offsetLeft ?? 0, y: el.offsetTop ?? 0 });
  const zoneAt = (x: number, y: number) => {
    const hits = Array.from(opts.zones!).filter((zone) => {
      if (zone === el) return false;
      const r = zone.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
    // a zone inside another one wins
    return hits.find((zone) => !hits.some((other) => other !== zone && zone.contains?.(other))) ?? null;
  };
  /** Screen px per layout px, from the `scale` of the ancestors. */
  const scaleOf = (node: HTMLElement | null | undefined): Point => {
    const of = (screen: number, layout: number) => {
      const k = screen / layout;
      // layout sizes are whole numbers, so a small difference is only rounding
      return Number.isFinite(k) && k > 0 && Math.abs(k - 1) > 0.02 ? k : 1;
    };
    if (!node?.offsetWidth) return { x: 1, y: 1 };
    const r = node.getBoundingClientRect();
    return { x: of(r.width, node.offsetWidth), y: of(r.height, node.offsetHeight) };
  };
  /** How far the page and the containers around the element have scrolled. */
  const scrolled = (): Point => {
    const sum = { x: 0, y: 0 };
    // a fixed element does not move with the page
    if (typeof getComputedStyle === 'function' && el.nodeType === 1 && getComputedStyle(el).position === 'fixed')
      return sum;
    for (let node = el.parentElement; node; node = node.parentElement) {
      const k = scaleOf(node);
      sum.x += (node.scrollLeft || 0) * k.x;
      sum.y += (node.scrollTop || 0) * k.y;
    }
    return sum;
  };
  /** Keeps the element under the pointer, even if the layout moved it. */
  const place = (g: Grab) => {
    const now = slot();
    const dx = now.x - g.slot.x;
    const dy = now.y - g.slot.y;
    // scrolling moves the element and its bounds together, but not the pointer
    const scroll = scrolled();
    const sx = (scroll.x - g.scroll.x) / g.scale.x;
    const sy = (scroll.y - g.scroll.y) / g.scale.y;
    g.x = axis === 'y' ? g.from.x : clamp(g.from.x + (g.cx - g.px) / g.scale.x - dx + sx, g.min.x - dx, g.max.x - dx);
    g.y = axis === 'x' ? g.from.y : clamp(g.from.y + (g.cy - g.py) / g.scale.y - dy + sy, g.min.y - dy, g.max.y - dy);
    host.move({ x: g.x, y: g.y });
  };

  const down = (e: PointerEvent) => {
    if (grab || e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    const from = host.position();
    // Grabbed while springing back: it still returns to the first place.
    if (!returning?.()) home = from;
    returning = undefined;
    host.move(from);
    const min = { x: -Infinity, y: -Infinity };
    const max = { x: Infinity, y: Infinity };
    const scale = scaleOf(el.parentElement);
    if (bounds) {
      const a = el.getBoundingClientRect();
      const b = bounds.getBoundingClientRect();
      Object.assign(min, { x: from.x + (b.left - a.left) / scale.x, y: from.y + (b.top - a.top) / scale.y });
      Object.assign(max, { x: from.x + (b.right - a.right) / scale.x, y: from.y + (b.bottom - a.bottom) / scale.y });
    }
    const at = { id: e.pointerId, time: e.timeStamp, px: e.clientX, py: e.clientY };
    grab = {
      ...at,
      ...from,
      vx: 0,
      vy: 0,
      from,
      min,
      max,
      slot: slot(),
      scroll: scrolled(),
      scale,
      cx: e.clientX,
      cy: e.clientY,
    };
    el.ownerDocument?.addEventListener('scroll', scroll, true);
    if (opts.zones) grab.over = zoneAt(e.clientX, e.clientY);
    notify(opts.onStart, read(grab));
  };

  const move = (e: PointerEvent) => {
    if (!grab || e.pointerId !== grab.id) return;
    const g = grab;
    // speed comes from the pointer, so a layout change doesn't count as motion
    const vx = axis === 'y' ? 0 : (e.clientX - g.cx) / g.scale.x;
    const vy = axis === 'x' ? 0 : (e.clientY - g.cy) / g.scale.y;
    g.cx = e.clientX;
    g.cy = e.clientY;
    const before = { x: g.x, y: g.y };
    place(g);
    const dt = (e.timeStamp - g.time) / 1000;
    if (dt > 0) {
      // Mostly the latest sample, smoothed against jitter. Nothing counts past the bounds.
      g.vx = 0.2 * g.vx + (0.8 * (g.x === before.x ? 0 : vx)) / dt;
      g.vy = 0.2 * g.vy + (0.8 * (g.y === before.y ? 0 : vy)) / dt;
      g.time = e.timeStamp;
    }
    if (opts.zones) g.over = zoneAt(e.clientX, e.clientY);
    const was = slot();
    notify(opts.onMove, read(g));
    const is = slot();
    if (grab === g && (is.x !== was.x || is.y !== was.y)) place(g);
  };

  const scroll = () => {
    if (grab) place(grab);
  };

  const up = (e: PointerEvent) => {
    if (!grab || e.pointerId !== grab.id) return;
    const state = read(grab);
    const { min, max } = grab;
    if (opts.zones && e.type === 'pointercancel') state.over = null;
    // A pointer that rested before release has no speed.
    if (e.type !== 'pointerup' || e.timeStamp - grab.time > 100) state.vx = state.vy = 0;
    grab = undefined;
    el.ownerDocument?.removeEventListener('scroll', scroll, true);
    if (snap) returning = host.spring(home, { x: state.vx, y: state.vy }, snap === true ? {} : snap);
    else if (inertia && (state.vx || state.vy)) {
      const tau = inertia === true ? 325 : inertia;
      const x = clamp(state.x + (state.vx * tau) / 1000, min.x, max.x);
      const y = clamp(state.y + (state.vy * tau) / 1000, min.y, max.y);
      // outExpo lasting 6.93 tau leaves at the release speed
      host.glide({ x, y }, tau * 6.93);
    }
    notify(opts.onEnd, state);
  };
  const block = (e: Event) => e.preventDefault();

  const listeners = {
    pointerdown: down,
    pointermove: move,
    pointerup: up,
    pointercancel: up,
    lostpointercapture: up,
    dragstart: block,
  } as unknown as Record<string, EventListener>;
  for (const [type, fn] of Object.entries(listeners)) el.addEventListener(type, fn);

  // Keeps touch scrolling and text selection from taking the gesture.
  const css = {
    'touch-action': axis === 'x' ? 'pan-y' : axis === 'y' ? 'pan-x' : 'none',
    'user-select': 'none',
  };
  const saved = Object.keys(css).map((name) => [name, el.style.getPropertyValue?.(name) ?? ''] as const);
  for (const [name, value] of Object.entries(css)) el.style.setProperty(name, value);

  return () => {
    grab = undefined;
    el.ownerDocument?.removeEventListener('scroll', scroll, true);
    for (const [type, fn] of Object.entries(listeners)) el.removeEventListener(type, fn);
    for (const [name, value] of saved) {
      if (value) el.style.setProperty(name, value);
      else el.style.removeProperty(name);
    }
  };
}
