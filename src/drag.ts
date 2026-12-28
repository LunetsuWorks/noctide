import type { SpringConfig } from './spring.js';
import type { Layer } from './types.js';

export interface DragState {
  /** Current `x` and `y`, in px. */
  x: number;
  y: number;
  /** Pointer speed, in px per second. */
  vx: number;
  vy: number;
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

/** Follows one pointer at a time. Returns the function that detaches it. */
export function attachDrag(el: HTMLElement, host: DragHost, opts: DragOptions): () => void {
  const { axis, bounds, snap, inertia } = opts;
  const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(v, high));
  let home: Point = { x: 0, y: 0 };
  let returning: (() => boolean) | undefined;
  let grab:
    (DragState & { id: number; time: number; px: number; py: number; from: Point; min: Point; max: Point }) | undefined;

  const notify = (callback: ((state: DragState) => void) | undefined, state: DragState) => {
    try {
      callback?.(state);
    } catch (err) {
      host.error(err);
    }
  };
  const read = ({ x, y, vx, vy }: DragState): DragState => ({ x, y, vx, vy });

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
    if (bounds) {
      const a = el.getBoundingClientRect();
      const b = bounds.getBoundingClientRect();
      Object.assign(min, { x: from.x + b.left - a.left, y: from.y + b.top - a.top });
      Object.assign(max, { x: from.x + b.right - a.right, y: from.y + b.bottom - a.bottom });
    }
    const at = { id: e.pointerId, time: e.timeStamp, px: e.clientX, py: e.clientY };
    grab = { ...at, ...from, vx: 0, vy: 0, from, min, max };
    notify(opts.onStart, read(grab));
  };

  const move = (e: PointerEvent) => {
    if (!grab || e.pointerId !== grab.id) return;
    const x = axis === 'y' ? grab.from.x : clamp(grab.from.x + e.clientX - grab.px, grab.min.x, grab.max.x);
    const y = axis === 'x' ? grab.from.y : clamp(grab.from.y + e.clientY - grab.py, grab.min.y, grab.max.y);
    const dt = (e.timeStamp - grab.time) / 1000;
    if (dt > 0) {
      // Mostly the latest sample, smoothed against jitter.
      grab.vx = 0.2 * grab.vx + (0.8 * (x - grab.x)) / dt;
      grab.vy = 0.2 * grab.vy + (0.8 * (y - grab.y)) / dt;
      grab.time = e.timeStamp;
    }
    grab.x = x;
    grab.y = y;
    host.move({ x, y });
    notify(opts.onMove, read(grab));
  };

  const up = (e: PointerEvent) => {
    if (!grab || e.pointerId !== grab.id) return;
    const state = read(grab);
    const { min, max } = grab;
    // A pointer that rested before release has no speed.
    if (e.type !== 'pointerup' || e.timeStamp - grab.time > 100) state.vx = state.vy = 0;
    grab = undefined;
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
    for (const [type, fn] of Object.entries(listeners)) el.removeEventListener(type, fn);
    for (const [name, value] of saved) {
      if (value) el.style.setProperty(name, value);
      else el.style.removeProperty(name);
    }
  };
}
