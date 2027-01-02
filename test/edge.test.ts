import { Noctide, stagger } from '../src/index.js';
import { parseColor } from '../src/css.js';
import { toShape } from '../src/shape.js';
import { attachDrag } from '../src/drag.js';
import { attachHover, attachPinch, attachPress } from '../src/gesture.js';
import { mirror } from '../src/native.js';
import { resolveEase } from '../src/ease.js';
import { motionPath } from '../src/path.js';
import { pin } from '../src/pin.js';
import { pointsFrom } from '../src/reach.js';
import { sortable } from '../src/sort.js';
import { splitText } from '../src/split.js';
import { typewrite } from '../src/typewriter.js';
import { measureWarp } from '../src/warp.js';
import { bind } from '../src/bind.js';
import { flat, reach, pose } from '../src/reach.js';
import { rope } from '../src/rope.js';

let passed = 0;
function ok(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  passed++;
}
const make = () => new Noctide({ autoStart: false, reducedMotion: false });
const lin = { duration: 100, ease: 'linear' } as const;
const fake = (css: Record<string, string> = {}) => ({
  css,
  style: {
    getPropertyValue: (k: string) => css[k] ?? '',
    setProperty: (k: string, v: string) => void (css[k] = v),
    removeProperty: (k: string) => void delete css[k],
  },
});

// a one-shot iterable animates its targets
{
  const m = make();
  const els = [fake(), fake()];
  m.play({ actor: els.values(), to: { x: 10 }, ...lin });
  m.update(100);
  ok(
    els.every((el) => el.css.translate?.startsWith('10px')),
    'generator targets',
  );
}
// stands in for elements in a page
(globalThis as unknown as Record<string, unknown>).CSS = { supports: () => true };
(globalThis as unknown as Record<string, unknown>).getComputedStyle = (el: ReturnType<typeof fake>) => ({
  getPropertyValue: (k: string) => (k === 'height' && el.css.height !== '0px' ? '80px' : (el.css[k] ?? '')),
});
const page = (css: Record<string, string>) => Object.assign(fake(css), { nodeType: 1 });

// reading a value first does not lose it
{
  const m = make();
  const el = page({ '--gap': '1rem' });
  ok(m.get(el, '--gap') === 1, 'get reads a length variable');
  m.play({ actor: el, to: { '--gap': '2rem' }, ...lin });
  m.update(50);
  ok(el.css['--gap'] === '1.5rem', 'the variable still starts from 1rem');
  const node = { ...fake(), getAttribute: () => '5', setAttribute: () => {} };
  ok(m.get(node, 'attr:r') === 5, 'get reads an attribute');
}
ok((stagger('.card', { to: { x: 1 } }) as { par: unknown[] }).par.length === 0, 'selector without a document');
// callbacks of a pose run once
{
  const m = make();
  let n = 0;
  m.play(pose([fake(), fake(), fake()], [1, 2, 3], { ...lin, onComplete: () => n++ }));
  m.update(100);
  ok(n === 1, 'one onComplete');
}
// a bad frame time does not freeze the rope
{
  const r = rope([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]);
  r.step(NaN);
  r.step(100);
  ok(r.points[1]!.y > 0, 'rope still falls');
}
{
  const m = make();
  let threw = false;
  try {
    m.speed.scene = NaN;
  } catch {
    threw = true;
  }
  ok(threw && m.speed.scene === 1, 'invalid layer speed');
}
// skip() hands an auto size back to the layout
{
  const m = make();
  const el = page({ height: '0px' });
  const run = m.play({ actor: el, to: { height: 'auto' }, ...lin });
  m.update(50);
  run.skip();
  ok(el.css.height === 'auto', 'auto after skip');
}
// revert() also restores bound values
{
  const m = make();
  const obj = { v: 3 };
  bind(m, 'o', obj, ['v']);
  const c = m.context(() => void m.play({ actor: 'o', to: { v: 10 }, ...lin }));
  m.update(100);
  c.revert();
  ok(obj.v === 3, 'bound value restored');
}
// restore() keeps the inline style that was there
{
  const m = make();
  const el = fake({ opacity: '0.5' });
  m.actor('a', el);
  const save = m.snapshot();
  m.play({ actor: 'a', from: { opacity: 0 }, to: { opacity: 1 }, ...lin });
  m.update(100);
  m.restore(save);
  ok(el.css.opacity === '0.5', 'inline value kept');
}
// a save made on the way to auto restores auto
{
  const m = make();
  const el = page({ height: '0px' });
  m.actor('a', el);
  m.play({ actor: 'a', to: { height: 'auto' }, ...lin });
  m.update(50);
  const save = m.snapshot();
  m.update(50);
  m.restore(save);
  ok(el.css.height === 'auto', 'auto survives a save');
  m.restore(m.snapshot());
  ok(el.css.height === 'auto', 'and the next one');
}
// cleanup returned after revert() was called inside setup
{
  let cleaned = false;
  make().context((c) => {
    c.revert();
    return () => void (cleaned = true);
  });
  ok(cleaned, 'late cleanup runs');
}
// quickTo keeps working after its element leaves and comes back
{
  const m = make();
  const el = Object.assign(page({}), { isConnected: false });
  const x = m.quickTo(el, 'x');
  m.play({ actor: fake(), to: { x: 1 }, ...lin });
  el.isConnected = true;
  x(20);
  for (let i = 0; i < 200; i++) m.update(16);
  ok(el.css.translate?.startsWith('20px'), 'quickTo after reconnect');
}
// flip: the correction is removed by revert() and ignores a uniform scale
{
  const box = (left: number, size: number) => ({ left, top: 0, width: size, height: size }) as DOMRect;
  const flipped = (uniform: number) => {
    const m = make();
    const kid = Object.assign(page({}), { rect: box(0, 20), getBoundingClientRect: () => kid.rect });
    const el = Object.assign(page({}), {
      rect: box(0, 100 * uniform),
      offsetWidth: 100,
      offsetHeight: 100,
      children: [kid],
      parentNode: null,
      getBoundingClientRect: () => el.rect,
    });
    if (uniform !== 1) m.play({ actor: el, to: { scale: uniform }, duration: 0 });
    m.update(1);
    const c = m.context(
      () =>
        void m.flip(el as unknown as Element, () => {
          el.offsetWidth = el.offsetHeight = 200;
          el.rect = box(0, 200 * uniform);
          kid.rect = box(40 * uniform, 20 * uniform);
        }),
    );
    m.update(10);
    const during = kid.css.translate;
    c.revert();
    return { during, after: kid.css.translate };
  };
  const plain = flipped(1);
  ok(plain.during && !plain.after, 'revert clears the correction');
  ok(flipped(2).during === plain.during, 'same correction with scale 2');
}
// the second pass of a loop rests on the last step during a delay
{
  const m = make();
  const el = fake();
  m.play({
    seq: [
      { actor: el, to: { x: 10 }, delay: 50, ...lin },
      { actor: el, to: { x: 30 }, ...lin },
    ],
    repeat: Infinity,
  });
  for (const dt of [20, 130, 100, 20]) m.update(dt);
  ok(el.css.translate!.startsWith('30px'), 'loop delay');
}
{
  const m = make();
  let calls = 0;
  m.play({ actor: fake(), to: { x: 1 }, delay: () => ++calls, ...lin });
  ok(calls === 1, 'delay function runs once');
}
{
  const m = make();
  const el = page({ height: '40px' });
  m.play({ actor: el, from: { height: 'auto' }, to: { height: '0px' }, ...lin });
  m.update(50);
  ok(el.css.height === '40px', 'from auto');
  m.play({ actor: fake(), from: { width: undefined }, to: { width: '10px' }, ...lin });
  ok(true, 'undefined in from');
}
{
  const m = make();
  const el = fake();
  m.play({
    actor: el,
    to: { x: [10, 20] },
    ease: [0.36, -0.6, 0.66, 1],
    eases: ['inQuad', 'linear'],
    duration: 100,
  });
  m.update(15);
  ok(parseFloat(el.css.translate!) < 0, 'overshoot with segment eases');
}
{
  const m = make();
  const el = page({ '--gap': '1rem' });
  m.play({ actor: el, to: { '--gap': '+=10' }, ...lin });
  m.update(100);
  ok(el.css['--gap'] === '11rem', 'relative variable keeps its unit');
  const bare = fake();
  m.play({ actor: bare, to: { 'font-weight': 700, 'z-index': 10 }, ...lin });
  m.update(100);
  ok(bare.css['font-weight'] === '700' && bare.css['z-index'] === '10', 'no px on unitless properties');
  m.play({ actor: bare, to: { x: '1E2PX' as '1px' }, ...lin });
  m.update(100);
  ok(bare.css.translate!.startsWith('100px'), 'exponent and capitals');
  const obj: { zoom?: number } = {};
  m.play({ actor: obj, from: { zoom: 1 }, to: { zoom: 2 }, ...lin });
  m.update(100);
  ok(obj.zoom === 2, 'from on a missing field');
  ok(parseColor('rgb(none 0 0)')![0] === 0, 'none in rgb');
  ok(Math.round(parseColor('color(display-p3 1 1 1)')![1]!) === 255, 'display-p3');
}
// named colors inside a longer value (a canvas is what knows the names)
{
  const g = globalThis as unknown as Record<string, unknown>;
  let fill = '#000000';
  g.document = {
    createElement: () => ({
      getContext: () => ({
        get fillStyle() {
          return fill;
        },
        set fillStyle(v: string) {
          if (v.startsWith('#')) fill = v;
          else if (v === 'red') fill = '#ff0000';
        },
      }),
    }),
  };
  ok(toShape('0 0 10px red')!.text.join('|').includes('rgba('), 'named color in a shadow');
  delete g.document;
}
// an element that records its listeners, so a test can send events
type Sent = Record<string, unknown>;
const node = (size = 10, extra: Sent = {}) => {
  const on: Record<string, ((e: Sent) => void)[]> = {};
  const doc: Sent = {};
  const self = Object.assign(page({}), {
    addEventListener: (t: string, f: (e: Sent) => void) => void (on[t] ??= []).push(f),
    removeEventListener: (t: string, f: (e: Sent) => void) => void (on[t] = (on[t] ?? []).filter((x) => x !== f)),
    getBoundingClientRect: () => ({ left: 0, top: 0, right: size, bottom: size, width: size, height: size }),
    contains: (other: unknown) => other === self,
    send: (t: string, e: Sent = {}) =>
      (on[t] ?? []).forEach((f) =>
        f({ pointerId: 1, button: 0, clientX: 0, clientY: 0, timeStamp: 0, type: t, preventDefault() {}, ...e }),
      ),
    count: (t: string) => (on[t] ?? []).length,
    doc,
    ...extra,
  });
  return self;
};
const asEl = (n: unknown) => n as HTMLElement;
const dragHost = () => {
  const at = { x: 0, y: 0 };
  return {
    at,
    position: () => ({ ...at }),
    move: (to: { x: number; y: number }) => void Object.assign(at, to),
    spring: () => () => false,
    glide: () => {},
    error: () => {},
  };
};
// an element larger than its bounds keeps covering them
{
  const el = node(200);
  const host = dragHost();
  attachDrag(asEl(el), host, { bounds: asEl(node(100)) });
  el.send('pointerdown');
  el.send('pointermove', { clientX: -30 });
  ok(host.at.x === -30, 'drag inside smaller bounds');
}
// scrolling a container during a drag
{
  const box = { scrollLeft: 0, scrollTop: 0, parentElement: null };
  const el = node(10, { parentElement: box });
  const host = dragHost();
  attachDrag(asEl(el), host, {});
  el.send('pointerdown');
  box.scrollTop = 40;
  el.send('pointermove');
  ok(host.at.y === 40, 'drag follows scroll');
}
// the inner zone wins, and a negative inertia is refused at the start
{
  const inner = node(50);
  const outer = node(100, { contains: (other: unknown) => other === inner });
  const el = node(10);
  let over: unknown;
  attachDrag(asEl(el), dragHost(), { zones: [asEl(outer), asEl(inner)], onMove: (s) => (over = s.over) });
  el.send('pointerdown');
  el.send('pointermove', { clientX: 5, clientY: 5 });
  ok(over === inner, 'inner zone');
  let threw = false;
  try {
    attachDrag(asEl(node()), dragHost(), { inertia: -1 });
  } catch {
    threw = true;
  }
  ok(threw, 'negative inertia');
}
// two fingers on the same spot do not lock the scale
{
  const el = node(100);
  const state = { x: 0, y: 0, scale: 1, rotate: 0 };
  const host = { read: () => ({ ...state }), move: (to: object) => void Object.assign(state, to), glide: () => {} };
  attachPinch(asEl(el), host, {}, (fn) => fn());
  el.send('pointerdown', { pointerId: 1, clientX: 0 });
  el.send('pointerdown', { pointerId: 2, clientX: 10 });
  el.send('pointermove', { pointerId: 2, clientX: 0 });
  el.send('pointermove', { pointerId: 2, clientX: 20 });
  ok(state.scale > 0, 'pinch grows again');
}
{
  const el = node();
  let out = 0;
  let times = 0;
  attachHover(
    asEl(el),
    () => {
      if (times++) throw new Error('second');
      return () => void out++;
    },
    (fn) => {
      try {
        fn();
      } catch {}
    },
  );
  for (let i = 0; i < 2; i++) {
    el.send('pointerenter');
    el.send('pointerleave');
  }
  ok(out === 1, 'a failed hover does not run the old exit');
}
{
  const doc = node();
  const el = node(10, { ownerDocument: doc });
  let done: boolean | undefined;
  attachPress(
    asEl(el),
    () => (d) => void (done = d),
    (fn) => fn(),
  );
  el.send('pointerdown');
  doc.send('pointerup', { target: {}, composedPath: () => [{}, el] });
  ok(done === true, 'press inside a shadow root');
}
// removeActor() detaches the drag
{
  const m = make();
  const el = node();
  m.drag(asEl(el));
  m.removeActor(asEl(el));
  ok(el.count('pointerdown') === 0, 'drag removed with its actor');
}
{
  const m = make();
  const obj = { n: '0' as unknown };
  bind(m, 'o', obj, ['n']);
  m.play({ actor: 'o', to: { n: 5 }, ...lin });
  m.update(100);
  ok(obj.n === '5', 'a string stays a string');
}
// a small seek backwards reaches the browser animation
{
  const animation = { currentTime: 0 as number, playState: 'running', playbackRate: 1, pause() {}, play() {} };
  const one = mirror({ animate: () => animation } as unknown as Element, [], 100);
  one.sync(30, 1);
  animation.currentTime = 30;
  one.sync(0, 1);
  ok((animation.currentTime as number) === 0, 'restart within 40 ms');
}
// the frame loop stops while everything is paused
{
  const g = globalThis as unknown as Record<string, unknown>;
  let queued: ((now: number) => void) | undefined;
  g.requestAnimationFrame = (f: (now: number) => void) => ((queued = f), 1);
  g.cancelAnimationFrame = () => {};
  const m = new Noctide({ reducedMotion: false });
  const run = m.play({ actor: fake(), to: { x: 10 }, ...lin });
  run.pause();
  const tick = queued!;
  queued = undefined;
  tick(16);
  ok(!queued, 'no frames while paused');
  run.resume();
  ok(queued, 'and they come back');
  delete g.requestAnimationFrame;
  delete g.cancelAnimationFrame;
}
const throws = (fn: () => unknown) => {
  try {
    fn();
  } catch {
    return true;
  }
  return false;
};
{
  const g = globalThis as unknown as Record<string, unknown>;
  let resize = () => {};
  g.addEventListener = (t: string, f: () => void) => void (t === 'resize' && (resize = f));
  g.removeEventListener = () => {};
  const rect = () => ({ left: 0, top: 500, width: 10, height: 10 });
  g.document = { createElement: () => ({ style: {}, append() {}, getBoundingClientRect: rect, replaceWith() {} }) };
  const el = Object.assign(fake(), { before() {}, getBoundingClientRect: rect, offsetWidth: 10, offsetHeight: 10 });
  const off = pin(el as unknown as HTMLElement, { distance: 100 });
  el.style.setProperty('opacity', '0.3');
  resize();
  ok(el.css.opacity === '0.3', 'pin keeps later styles');
  off();
  delete g.document;
  delete g.addEventListener;
  delete g.removeEventListener;
}
// a small item over a big one swaps once, not back and forth
{
  const item = (left: number, width: number) => ({
    offsetLeft: left,
    offsetTop: 0,
    offsetWidth: width,
    offsetHeight: 10,
    nextSibling: null,
    style: fake().style,
  });
  const small = item(0, 10);
  const big = item(10, 100);
  let onMove = (_: { x: number; y: number }) => {};
  let flips = 0;
  const m = {
    drag: (el: unknown, o: { onMove: typeof onMove }) => {
      if (el === small) onMove = o.onMove;
      return () => {};
    },
    flip: () => void flips++,
  };
  sortable(m as unknown as Noctide, { children: [small, big] } as unknown as HTMLElement);
  onMove({ x: 20, y: 0 });
  onMove({ x: 21, y: 0 });
  ok(flips === 1, 'sort does not flicker');
}
{
  const g = globalThis as unknown as Record<string, unknown>;
  const before = g.getComputedStyle;
  g.getComputedStyle = () => ({ getPropertyValue: () => '50%' });
  const el = { nodeType: 1, offsetWidth: 80, offsetHeight: 40, children: [], style: fake().style };
  const warp = measureWarp(el as unknown as Element, {} as DOMRect, { x: 1, y: 1 }, { x: 1, y: 1 });
  ok(warp.radius![0]!.x === 40 && warp.radius![0]!.y === 20, 'percent corners');
  g.getComputedStyle = before;
}
ok(
  throws(() => pointsFrom([], { getScreenCTM: () => null } as unknown as Element)),
  'hidden svg',
);
{
  const text = { nodeType: 3, data: 'hi' };
  const svg = { nodeType: 1, nodeName: 'svg', childNodes: [text] };
  const el = { childNodes: [svg], textContent: 'hi', getAttribute: () => null, setAttribute() {}, ownerDocument: {} };
  ok(splitText(el as unknown as HTMLElement).words.length === 0, 'svg text is left alone');
}
{
  const m = make();
  const seen: number[] = [];
  const run = typewrite(m, (i) => void seen.push(i), 'abc', { speed: 10, onChar: () => run.skip() });
  m.update(100);
  ok(seen.join() === '0,1,2', 'skip inside onChar');
  ok(
    throws(() => typewrite(m, () => {}, 'a', { speed: 0 })),
    'speed 0',
  );
}
ok(
  throws(() => stagger([fake()], { to: { x: 1 } }, { columns: 0 })),
  'columns 0',
);
ok(
  throws(() => stagger([fake()], { to: { x: 1 } }, { from: 5 })),
  'from out of range',
);
ok(
  throws(() => resolveEase([NaN, 0, 0.2, 1])),
  'NaN bezier',
);
{
  // a path that goes down and then stays on the same spot
  const path = { getTotalLength: () => 1, getPointAtLength: (d: number) => ({ x: 0, y: Math.min(d, 0.25) }) };
  const cue = motionPath(fake(), path, { rotate: true, samples: 4 }) as unknown as { to: { rotate: number[] } };
  ok(
    cue.to.rotate.every((a) => a === 90),
    'no turn on repeated points',
  );
}
// reduced motion shows the whole text at once
{
  const m = new Noctide({ autoStart: false, reducedMotion: true });
  let n = 0;
  typewrite(m, () => n++, 'hello');
  m.update(1);
  ok(n === 5, 'no typing with reduced motion');
}
// pinch around a corner: the point between the fingers stays put
{
  const g = globalThis as unknown as Record<string, unknown>;
  const before = g.getComputedStyle;
  g.getComputedStyle = () => ({ transformOrigin: '0px 0px' });
  const el = Object.assign(node(100), { offsetWidth: 100, offsetHeight: 100 });
  const state = { x: 0, y: 0, scale: 1, rotate: 0 };
  const host = { read: () => ({ ...state }), move: (to: object) => void Object.assign(state, to), glide: () => {} };
  attachPinch(asEl(el), host, {}, (fn) => fn());
  el.send('pointerdown', { pointerId: 1, clientX: 40, clientY: 50 });
  el.send('pointerdown', { pointerId: 2, clientX: 60, clientY: 50 });
  el.send('pointermove', { pointerId: 1, clientX: 30, clientY: 50 });
  el.send('pointermove', { pointerId: 2, clientX: 70, clientY: 50 });
  // the middle of the element (50, 50) is still there: x + 50 * scale
  ok(Math.abs(state.x + 50 * state.scale - 50) < 1e-9, 'pinch origin');
  g.getComputedStyle = before;
}
// pin: a signal removes it, and a change in the page is noticed without scrolling
{
  const g = globalThis as unknown as Record<string, unknown>;
  let top = -50;
  let changed = () => {};
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  g.ResizeObserver = class {
    constructor(f: () => void) {
      changed = f;
    }
    observe() {}
    disconnect() {}
  };
  const rect = () => ({ left: 0, top, width: 10, height: 10 });
  g.document = {
    body: {},
    createElement: () => ({ style: {}, append() {}, getBoundingClientRect: rect, replaceWith() {} }),
  };
  const el = Object.assign(fake(), { before() {}, getBoundingClientRect: rect, offsetWidth: 10, offsetHeight: 10 });
  const stop = new AbortController();
  pin(el as unknown as HTMLElement, { distance: 100, signal: stop.signal });
  ok(el.css.position === 'fixed', 'pinned');
  top = 300;
  changed();
  ok(!el.css.position, 'pin follows the page');
  top = -50;
  changed();
  stop.abort();
  ok(!el.css.position, 'pin removed by its signal');
  delete g.document;
  delete g.ResizeObserver;
  delete g.addEventListener;
  delete g.removeEventListener;
}
// destroy() runs context cleanups once and leaves the styles
{
  const m = make();
  const el = fake();
  let n = 0;
  const c = m.context(() => {
    m.play({ actor: el, to: { x: 10 }, ...lin });
    return () => void n++;
  });
  m.update(100);
  m.destroy();
  c.revert();
  ok(n === 1, 'cleanup runs once');
}
{
  const m = make();
  const el = fake();
  m.actor('a', el).actor('a', el);
  ok(
    throws(() => m.actor('b', el)),
    'one name per element',
  );
  m.removeActor('a');
  m.actor('b', el);
  ok(true, 'free after removeActor');
}
{
  const m = make();
  const plain = { zoom: 1 };
  const bound = { v: 2 };
  bind(m, 'o', bound, ['v']);
  const zoom = m.quickTo(plain, 'zoom');
  const v = m.quickTo('o', 'v');
  zoom(3);
  v(4);
  for (let i = 0; i < 200; i++) m.update(16);
  ok(plain.zoom === 3 && bound.v === 4, 'quickTo on fields');
  ok(
    throws(() => m.quickTo(fake(), 'nope')),
    'unknown property',
  );
}
// detaching a hover in the middle runs its exit, once
{
  const el = node();
  let out = 0;
  const off = attachHover(
    asEl(el),
    () => () => void out++,
    (fn) => fn(),
  );
  el.send('pointerenter');
  off();
  el.send('pointerleave');
  ok(out === 1, 'exit on detach');
}
ok(resolveEase(null as unknown as undefined)(1) === 1, 'null ease');
{
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = { querySelectorAll: () => [] };
  ok(
    throws(() => stagger('.nothing', { to: { x: 1 } })),
    'empty selector',
  );
  delete g.document;
}
// a finished unblur leaves no filter behind
{
  const m = make();
  const el = fake();
  m.play({ actor: el, from: { blur: 8 }, to: { blur: 0 }, ...lin });
  m.update(100);
  ok(el.css.filter === 'none', 'no filter at blur 0');
}
// a target on the root is reached, even with the shoulder held by a limit
{
  const limb = {
    root: { x: 0, y: 0 },
    joint: { x: 50, y: 0 },
    tip: { x: 100, y: 0 },
    limits: { root: [10, 20] as const },
  };
  ok(reach(limb, { x: 0, y: 0 }).reached, 'reached under a limit');
}
// revert() removes an attribute that was not there
{
  const attrs: Record<string, string> = {};
  const circle = {
    ...fake(),
    getAttribute: (k: string) => attrs[k] ?? null,
    setAttribute: (k: string, v: string) => void (attrs[k] = v),
    removeAttribute: (k: string) => void delete attrs[k],
  };
  const m = make();
  bind(m, 'c', circle, ['r']);
  const c = m.context(() => void m.play({ actor: 'c', to: { r: 20 }, ...lin }));
  m.update(100);
  c.revert();
  ok(!('r' in attrs), 'attribute removed');
}
// a missing color is an error, not NaN
{
  const obj: { color?: string } = {};
  ok(
    throws(() => make().play({ actor: obj, from: { color: '#f00' }, to: { color: '#00f' }, ...lin })),
    'missing color',
  );
}
// later moves of a drag write directly, and take the element back from another animation
{
  const m = make();
  const el = node();
  m.drag(asEl(el));
  el.send('pointerdown');
  el.send('pointermove', { clientX: 20 });
  el.send('pointermove', { clientX: 50 });
  ok(el.css.translate!.startsWith('50px'), 'drag follows');
  m.play({ actor: el, to: { x: 300 }, ...lin });
  m.update(50);
  el.send('pointermove', { clientX: 80 });
  m.update(200);
  ok(el.css.translate!.startsWith('80px'), 'drag takes over again');
}
// flat() can start from the pose the parts are in
{
  const limb = { root: { x: 0, y: 0 }, joint: { x: 50, y: 0 }, tip: { x: 100, y: 0 } };
  const [upper] = flat(limb, { root: 40, joint: 0, reached: true }, 4, { root: 20, joint: 0 });
  ok(upper.rotate.join() === '25,30,35,40', 'flat from a pose');
}
// a missing attribute starts at what the browser shows
{
  const g = globalThis as unknown as Record<string, unknown>;
  const before = g.getComputedStyle;
  g.getComputedStyle = () => ({ getPropertyValue: () => '1' });
  const attrs: Record<string, string> = {};
  const rect = () =>
    Object.assign(page({}), {
      getAttribute: (k: string) => attrs[k] ?? null,
      setAttribute: (k: string, v: string) => void (attrs[k] = v),
      removeAttribute: (k: string) => void delete attrs[k],
    });
  for (const bound of [false, true]) {
    delete attrs['fill-opacity'];
    const m = make();
    const el = rect();
    if (bound) bind(m, 'r', el, ['fill-opacity']);
    const c = m.context(() => {
      if (bound) m.play({ actor: 'r', to: { 'fill-opacity': 0.5 }, ...lin });
      else m.play({ actor: el, to: { 'attr:fill-opacity': 0.5 }, ...lin });
    });
    m.update(50);
    ok(attrs['fill-opacity'] === '0.75', `starts at the default, bound: ${bound}`);
    c.revert();
    m.update(1);
    ok(!('fill-opacity' in attrs), 'and leaves no attribute behind');
  }
  g.getComputedStyle = before;
}
// a step with no duration sets text
{
  const m = make();
  const el = page({});
  m.play({
    seq: [{ actor: el, to: { visibility: 'hidden' } }, { wait: 100 }, { actor: el, to: { visibility: 'visible' } }],
  });
  ok(el.css.visibility === 'hidden', 'text at the start');
  m.update(150);
  ok(el.css.visibility === 'visible', 'text later');
}
// clear() gives the styles back and forgets the values
{
  const m = make();
  const el = page({ opacity: '0.8' });
  m.play({ actor: el, to: { x: 50, opacity: 0.2 }, ...lin });
  m.update(50);
  m.clear(el);
  m.update(100);
  ok(el.css.opacity === '0.8' && !el.css.translate, 'cleared');
  ok(m.get(el, 'x') === 0, 'values forgotten');
}
// only from: plays to what the target has
{
  const m = make();
  const el = fake();
  m.play({ actor: el, from: { x: 100 }, ...lin });
  m.update(50);
  ok(el.css.translate!.startsWith('50px'), 'from only');
}
{
  const m = make();
  const el = fake();
  m.play({ actor: el, from: { x: 0 }, to: { x: 100 }, repeat: 1, repeatDelay: 100, ...lin });
  const seen = [150, 100].map((dt) => (m.update(dt), parseFloat(el.css.translate!)));
  ok(seen.join() === '100,50', 'pause between repeats');
}
console.log(`edge: ${passed} checks passed`);
