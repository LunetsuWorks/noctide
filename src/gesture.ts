import type { Layer } from './types.js';

export interface GestureOptions {
  signal?: AbortSignal;
}
/** Runs when the gesture starts. What it returns runs when it ends. */
export type HoverStart = (event: PointerEvent) => void | ((event: PointerEvent) => void);
/** The returned function gets `true` when the press is released over the element. */
export type PressStart = (event: Event) => void | ((done: boolean) => void);

export interface PinchState {
  x: number;
  y: number;
  scale: number;
  rotate: number;
  /** Speed of the fingers, in px per second. */
  vx: number;
  vy: number;
}
export interface PinchOptions {
  /** Smallest and largest scale. */
  scale?: [number, number];
  /** Also turn with two fingers. */
  rotate?: boolean;
  /** Keep sliding after release, as in `drag`. */
  inertia?: boolean | number;
  onStart?: (state: PinchState) => void;
  onMove?: (state: PinchState) => void;
  onEnd?: (state: PinchState) => void;
  /** Default 'ui'. */
  layer?: Layer;
  signal?: AbortSignal;
}

type Guard = (fn: () => void) => void;

function listen(target: EventTarget, listeners: Record<string, (e: never) => void>): () => void {
  const all = Object.entries(listeners) as [string, EventListener][];
  for (const [type, fn] of all) target.addEventListener(type, fn);
  return () => {
    for (const [type, fn] of all) target.removeEventListener(type, fn);
  };
}

/** Mouse and pen only: a touch has no hover. */
export function attachHover(el: Element, start: HoverStart, guard: Guard): () => void {
  let end: void | ((event: PointerEvent) => void);
  let inside = false;
  let entered: PointerEvent;
  const off = listen(el, {
    pointerenter: (e: PointerEvent) => {
      if (inside || e.pointerType === 'touch') return;
      inside = true;
      end = undefined;
      entered = e;
      guard(() => (end = start(e)));
    },
    pointerleave: (e: PointerEvent) => {
      if (!inside) return;
      inside = false;
      guard(() => end?.(e));
    },
  });
  return () => {
    off();
    if (!inside) return;
    // detached in the middle: the exit still runs, with the event that entered
    inside = false;
    guard(() => end?.(entered));
  };
}

/** Pointer, Enter or space. A touch that turns into a scroll ends with `false`. */
export function attachPress(el: Element, start: PressStart, guard: Guard): () => void {
  let release: ((done: boolean) => void) | undefined;
  const finish = (done: boolean) => {
    const fn = release;
    release = undefined;
    fn?.(done);
  };
  const begin = (e: Event, watch: EventTarget, listeners: (end: (done: boolean) => void) => Record<string, never>) => {
    let end: void | ((done: boolean) => void);
    guard(() => (end = start(e)));
    const off = listen(
      watch,
      listeners((done) => finish(done)),
    );
    release = (done) => {
      off();
      guard(() => end?.(done));
    };
  };
  const off = listen(el, {
    pointerdown: (down: PointerEvent) => {
      if (release || down.button !== 0) return;
      const own = (e: PointerEvent) => e.pointerId === down.pointerId;
      begin(down, el.ownerDocument ?? el, (end) => {
        // inside a shadow root the document only sees the host as the target
        const over = (e: PointerEvent) => e.composedPath?.().includes(el) ?? el.contains(e.target as Node);
        const up = (e: PointerEvent) => own(e) && end(over(e));
        const cancel = (e: PointerEvent) => own(e) && end(false);
        return { pointerup: up, pointercancel: cancel } as unknown as Record<string, never>;
      });
      // touch captures the pointer, which would make every release look like it was inside
      (down.target as Element | null)?.releasePointerCapture?.(down.pointerId);
    },
    keydown: (down: KeyboardEvent) => {
      if (release || down.repeat || (down.key !== 'Enter' && down.key !== ' ')) return;
      begin(down, el, (end) => {
        const up = (e: KeyboardEvent) => e.key === down.key && end(true);
        const blur = () => end(false);
        return { keyup: up, blur } as unknown as Record<string, never>;
      });
    },
  });
  return () => {
    finish(false);
    off();
  };
}

export interface PinchHost {
  read(): { x: number; y: number; scale: number; rotate: number };
  move(to: Partial<PinchState>): void;
  glide(to: { x: number; y: number }, duration: number): void;
}

/** One finger moves, two fingers also scale and turn around the point between them. */
/** The centre of the element seen from its `transform-origin`, in layout px. */
function fromOrigin(el: HTMLElement): { x: number; y: number } {
  if (typeof getComputedStyle !== 'function' || el.nodeType !== 1 || el.offsetWidth === undefined)
    return { x: 0, y: 0 };
  const [x, y] = getComputedStyle(el).transformOrigin.split(' ').map(parseFloat);
  return Number.isFinite(x) && Number.isFinite(y)
    ? { x: el.offsetWidth / 2 - x!, y: el.offsetHeight / 2 - y! }
    : { x: 0, y: 0 };
}

export function attachPinch(el: HTMLElement, host: PinchHost, opts: PinchOptions, guard: Guard): () => void {
  const [low, high] = opts.scale ?? [0, Infinity];
  if (typeof opts.inertia === 'number' && !(opts.inertia >= 0))
    throw new RangeError('pinch: inertia must be 0 or more');
  const fingers = new Map<number, { x: number; y: number }>();
  let state: PinchState | undefined;
  let home = { x: 0, y: 0 };
  let last = { x: 0, y: 0, distance: 0, angle: 0, time: 0 };
  /** The scale before limits, so the fingers can come back from past one. */
  let free = 1;

  const measure = (time: number) => {
    const [a, b = a] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }?];
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      distance: Math.hypot(b.x - a.x, b.y - a.y),
      angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      time,
    };
  };
  const notify = (fn: ((s: PinchState) => void) | undefined) => {
    const copy = { ...state! };
    guard(() => fn?.(copy));
  };

  const down = (e: PointerEvent) => {
    if (fingers.size >= 2 || e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) {
      const now = host.read();
      host.move(now);
      state = { ...now, vx: 0, vy: 0 };
      free = now.scale;
      // the centre of the element before it is moved
      const r = el.getBoundingClientRect();
      // scaling and turning happen around `transform-origin`, which may not be the centre
      const off = fromOrigin(el);
      const turn = (now.rotate * Math.PI) / 180;
      home = {
        x: r.left + r.width / 2 - now.x - now.scale * (off.x * Math.cos(turn) - off.y * Math.sin(turn)),
        y: r.top + r.height / 2 - now.y - now.scale * (off.x * Math.sin(turn) + off.y * Math.cos(turn)),
      };
      notify(opts.onStart);
    }
    last = measure(e.timeStamp);
  };

  const move = (e: PointerEvent) => {
    if (!state || !fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const next = measure(e.timeStamp);
    let k = 1,
      turn = 0;
    // fingers on the same spot would leave a scale of 0 that nothing can grow back
    if (fingers.size === 2 && last.distance && next.distance) {
      free *= next.distance / last.distance;
      const scale = Math.max(low, Math.min(free, high));
      k = state.scale ? scale / state.scale : 1;
      state.scale = scale;
      if (opts.rotate) {
        turn = ((((next.angle - last.angle + 180) % 360) + 360) % 360) - 180;
        state.rotate += turn;
      }
    }
    // the point under the fingers stays under them
    const dx = (home.x + state.x - last.x) * k;
    const dy = (home.y + state.y - last.y) * k;
    const rad = (turn * Math.PI) / 180;
    const x = next.x + dx * Math.cos(rad) - dy * Math.sin(rad) - home.x;
    const y = next.y + dx * Math.sin(rad) + dy * Math.cos(rad) - home.y;
    const dt = (next.time - last.time) / 1000;
    if (dt > 0) {
      state.vx = 0.2 * state.vx + (0.8 * (next.x - last.x)) / dt;
      state.vy = 0.2 * state.vy + (0.8 * (next.y - last.y)) / dt;
    }
    state.x = x;
    state.y = y;
    last = next;
    host.move({ x, y, scale: state.scale, rotate: state.rotate });
    notify(opts.onMove);
  };

  const up = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId) || !state) return;
    if (fingers.size) {
      // the finger that stays carries on from where the element is
      state.vx = state.vy = 0;
      last = measure(e.timeStamp);
      return;
    }
    if (e.type !== 'pointerup' || e.timeStamp - last.time > 100) state.vx = state.vy = 0;
    if (opts.inertia && (state.vx || state.vy)) {
      const tau = opts.inertia === true ? 325 : opts.inertia;
      const to = { x: state.x + (state.vx * tau) / 1000, y: state.y + (state.vy * tau) / 1000 };
      host.glide(to, tau * 6.93);
    }
    notify(opts.onEnd);
    state = undefined;
  };

  const off = listen(el, {
    pointerdown: down,
    pointermove: move,
    pointerup: up,
    pointercancel: up,
    lostpointercapture: up,
    dragstart: (e: Event) => e.preventDefault(),
  });
  const css = { 'touch-action': 'none', 'user-select': 'none' };
  const saved = Object.keys(css).map((name) => [name, el.style.getPropertyValue?.(name) ?? ''] as const);
  for (const [name, value] of Object.entries(css)) el.style.setProperty(name, value);
  return () => {
    off();
    fingers.clear();
    state = undefined;
    for (const [name, value] of saved) {
      if (value) el.style.setProperty(name, value);
      else el.style.removeProperty(name);
    }
  };
}
