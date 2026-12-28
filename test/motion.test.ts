import { Noctide, stagger, EASES, type Cue } from '../src/index.js';
import { spring } from '../src/spring.js';

let passed = 0;
function ok(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  passed++;
}
function throws(fn: () => unknown, msg: string): void {
  try {
    fn();
  } catch {
    passed++;
    return;
  }
  throw new Error(`FAILED: ${msg}`);
}
const make = () => new Noctide({ autoStart: false, reducedMotion: false });
const near = (a: number, b: number, tolerance = 0.01) => Math.abs(a - b) <= tolerance;
const fake = (inline: Record<string, string> = {}) => {
  const css: Record<string, string> = { ...inline };
  return {
    css,
    style: {
      setProperty: (k: string, v: string) => void (css[k] = v),
      removeProperty: (k: string) => void delete css[k],
      getPropertyValue: (k: string) => css[k] ?? '',
    },
  };
};
const g = globalThis as unknown as Record<string, unknown>;

{
  for (const [name, ease] of Object.entries(EASES)) {
    ok(near(ease(0), 0, 0.002) && near(ease(1), 1, 0.002), `${name} goes from 0 to 1`);
  }
  const m = make();
  m.actor('a').actor('b');
  m.play({ actor: 'a', to: { x: 100 }, duration: 100, ease: { steps: 4 } });
  m.play({ actor: 'b', to: { x: 100 }, duration: 100, ease: (t) => t * t });
  m.update(60);
  ok(m.get('a', 'x') === 50 && near(m.get('b', 'x'), 36), 'steps and own curve');
  throws(() => m.play({ actor: 'a', to: { y: 1 }, duration: 1, ease: { steps: 0 } }), 'bad steps');
}
{
  const m = make();
  m.actor('a');
  const x = () => m.get('a', 'x');
  m.play({ actor: 'a', to: { x: [100, 0] }, times: [0.8, 1], eases: ['linear', (t) => t * t], duration: 1000 });
  m.update(400);
  ok(near(x(), 50), 'first stretch takes 80% of the time');
  m.update(500);
  ok(near(x(), 75), 'second stretch has its own curve');
  throws(() => m.play({ actor: 'a', to: { y: [1, 2] }, times: [1], duration: 1 }), 'one time per keyframe');
  throws(() => m.play({ actor: 'a', to: { y: [1, 2] }, times: [0.9, 0.5], duration: 1 }), 'times in order');
}
{
  const names = ['a', 'b', 'c', 'd', 'e'];
  const delays = (cue: Cue) => (cue as unknown as { par: { delay: number }[] }).par.map((c) => c.delay).join();
  const by = (from: 'center' | 'edges' | 'end' | 1) => delays(stagger(names, { to: { x: 1 } }, { each: 10, from }));
  ok(by('center') === '20,10,0,10,20', 'from the centre');
  ok(by('edges') === '0,10,20,10,0', 'from the edges');
  ok(by('end') === '40,30,20,10,0' && by(1) === '10,0,10,20,30', 'from the end or an index');
  ok(delays(stagger(names.slice(0, 4), { to: { x: 1 } }, { each: 10, columns: 2 })).startsWith('0,10,10,14'), 'grid');
  const random = delays(stagger(names, { to: { x: 1 } }, { each: 10, from: 'random' }));
  ok(
    random
      .split(',')
      .map(Number)
      .sort((a, b) => a - b)
      .join() === '0,10,20,30,40',
    'random uses every slot',
  );
}
{
  const calm = spring({ duration: 400 });
  const lively = spring({ duration: 400, bounce: 0.5 });
  ok(calm.at(0, 100, 0, 0.4) > 95 && calm.at(0, 100, 0, 0.3) <= 100, 'spring by duration arrives');
  ok(lively.at(0, 100, 0, 0.2) > 100, 'bounce overshoots');
  throws(() => spring({ bounce: 1 }), 'bounce limit');
}
{
  const m = make();
  const el = fake();
  const follow = m.quickTo(el, 'x');
  follow(100);
  m.update(100);
  const mid = m.get(el, 'x');
  ok(mid > 0 && mid < 100 && el.css.translate !== '0px 0px', 'quickTo moves and renders');
  follow(-50);
  for (let i = 0; i < 100; i++) m.update(16);
  ok(m.get(el, 'x') === -50 && !m.busy, 'arrives at the latest goal');
  follow(100);
  m.play({ actor: el, to: { x: 5 }, duration: 100 });
  m.update(200);
  ok(m.get(el, 'x') === 5, 'an animation takes the value over');
  follow(20);
  follow.stop();
  m.update(100);
  ok(m.get(el, 'x') === 5, 'stop');
}
{
  const m = make();
  const el = fake({ opacity: '0.5' });
  m.play({ actor: el, to: { x: 10 }, duration: 0 });
  const other = fake({ opacity: '0.5' });
  let frames = 0;
  let cleaned = false;
  let kept: ReturnType<Noctide['play']> | undefined;
  const context = m.context(() => {
    kept = m.play({ actor: el, to: { x: 50, opacity: 1 }, duration: 100 });
    m.play({ actor: other, to: { opacity: 0 }, duration: 100, repeat: Infinity });
    m.onFrame(() => frames++);
    return () => void (cleaned = true);
  });
  m.update(50);
  context.revert();
  ok(el.css.translate === '10px 0px' && el.css.opacity === '0.5', 'back to how it was before the context');
  ok(other.css.opacity === '0.5' && m.get(el, 'x') === 10, 'inline styles return');
  m.update(50);
  kept!.restart();
  m.update(50);
  ok(frames === 1 && cleaned && el.css.translate === '10px 0px', 'nothing keeps running or comes back');
}
{
  const listeners = new Set<() => void>();
  const query = {
    matches: true,
    addEventListener: (_: string, fn: () => void) => void listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => void listeners.delete(fn),
  };
  g.matchMedia = () => query;
  const m = make();
  const el = fake();
  let runs = 0;
  const stop = m.media('(min-width: 600px)', () => {
    runs++;
    m.play({ actor: el, to: { x: 10 }, duration: 0 });
  });
  const set = (matches: boolean) => {
    query.matches = matches;
    for (const fn of listeners) fn();
  };
  ok(el.css.translate === '10px 0px', 'applies while it matches');
  set(false);
  ok(el.css.translate === undefined, 'reverts when it stops');
  set(true);
  ok(runs === 2, 'and applies again');
  stop();
  ok(el.css.translate === undefined && listeners.size === 0, 'can be removed');
  delete g.matchMedia;
}
{
  // a window 100 px tall and an element 50 px tall
  let top = 100;
  const scrolled: number[] = [];
  const listeners = new Map<string, () => void>();
  g.window = {
    addEventListener: (type: string, fn: () => void) => void listeners.set(type, fn),
    removeEventListener: () => {},
    scrollBy: (o: { top: number }) => scrolled.push(o.top),
    document: { documentElement: { clientHeight: 100 } },
  };
  const el = { getBoundingClientRect: () => ({ top, height: 50 }) } as unknown as Element;
  const m = make();
  m.actor('a');
  const x = () => m.get('a', 'x');
  const cue: Cue = { actor: 'a', to: { x: 100 }, duration: 100, ease: 'linear' };
  const run = m.onScroll(el, cue, { start: [0, 1], end: [0, 0], smooth: 100, snap: [0, 1] });
  ok(x() === 0, 'starts when the top enters');
  top = 30;
  listeners.get('scroll')!();
  m.update(100);
  ok(x() > 30 && x() < 70, 'smooth is still catching up');
  for (let i = 0; i < 100; i++) m.update(16);
  ok(near(x(), 70), 'and gets there');
  await new Promise((r) => setTimeout(r, 200));
  ok(scrolled.length === 1 && near(scrolled[0]!, 30), 'snaps to the closest point');
  run.cancel();
  throws(() => m.onScroll(el, cue, { start: [0, 1] }), 'start needs end');
  delete g.window;
}
{
  const m = make();
  const listeners: Record<string, (e: unknown) => void> = {};
  const el = Object.assign(fake(), {
    addEventListener: (type: string, fn: (e: unknown) => void) => void (listeners[type] = fn),
    removeEventListener: () => {},
  });
  const stop = m.drag(el as unknown as Element, { inertia: 100 });
  const event = (type: string, x: number, timeStamp: number) =>
    listeners[type]!({ type, pointerId: 1, button: 0, clientX: x, clientY: 0, timeStamp, preventDefault() {} });
  event('pointerdown', 0, 0);
  event('pointermove', 50, 50);
  event('pointerup', 50, 60);
  m.update(2000);
  ok(near(m.get(el, 'x'), 130, 0.5), 'slides on after release');
  stop();
}

console.log(`motion: ${passed} checks passed`);
