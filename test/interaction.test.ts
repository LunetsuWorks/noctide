import { Noctide } from '../src/index.js';

let passed = 0;
function ok(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  passed++;
}
const make = () => new Noctide({ autoStart: false, reducedMotion: false });
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

const fake = (rect = { left: 0, top: 0, width: 100, height: 100 }) => {
  const css: Record<string, string> = {};
  const handlers: Record<string, ((e: unknown) => void)[]> = {};
  const el = {
    css,
    rect,
    isConnected: true,
    children: [] as unknown[],
    style: {
      getPropertyValue: (k: string) => css[k] ?? '',
      setProperty: (k: string, v: string) => void (css[k] = v),
      removeProperty: (k: string) => void delete css[k],
    },
    getBoundingClientRect: () => {
      const r = el.rect;
      return { ...r, right: r.left + r.width, bottom: r.top + r.height };
    },
    addEventListener: (t: string, fn: (e: unknown) => void) => void (handlers[t] ??= []).push(fn),
    removeEventListener: (t: string, fn: (e: unknown) => void) =>
      void (handlers[t] = (handlers[t] ?? []).filter((f) => f !== fn)),
    contains: (o: unknown) => o === el,
    emit: (t: string, e: object = {}) => {
      for (const fn of [...(handlers[t] ?? [])])
        fn({ button: 0, pointerId: 1, type: t, preventDefault() {}, timeStamp: 0, target: el, ...e });
    },
  };
  return el;
};
type Fake = ReturnType<typeof fake>;
const dom = (el: Fake) => el as unknown as Element;

// flip keeps children from stretching
{
  const m = make();
  const kid = fake({ left: 10, top: 10, width: 20, height: 20 });
  const box = fake();
  box.children = [kid];
  const run = m.flip(
    dom(box),
    () => {
      box.rect = { left: 0, top: 0, width: 200, height: 100 };
    },
    { duration: 100, ease: 'linear' },
  );
  // the box starts at half its new width, so the child is doubled back
  ok(kid.css.scale === '2 1', `child scale at the start: ${kid.css.scale}`);
  ok(kid.css.translate === '20px 0px', `child position at the start: ${kid.css.translate}`);
  m.update(50);
  ok(kid.css.scale?.startsWith('1.3333'), 'half way');
  m.update(60);
  ok(run.reason === 'completed' && !kid.css.scale && !kid.css.translate, 'nothing is left on the child');
}

// correct: false leaves children alone
{
  const m = make();
  const kid = fake({ left: 10, top: 10, width: 20, height: 20 });
  const box = fake();
  box.children = [kid];
  m.flip(dom(box), () => void (box.rect = { left: 0, top: 0, width: 200, height: 100 }), { correct: false });
  ok(!kid.css.scale, 'correct: false');
}

// an async change animates after it resolves
{
  const m = make();
  const box = fake();
  const pending = m.flip(
    () => dom(box),
    async () => {
      await Promise.resolve();
      box.rect = { left: 50, top: 0, width: 100, height: 100 };
    },
    { duration: 100 },
  );
  ok(typeof pending.then === 'function', 'returns a promise');
  await pending;
  ok(box.css.translate === '-50px 0px', `async flip: ${box.css.translate}`);
}

// drop zones
{
  const m = make();
  const el = fake();
  const zone = fake({ left: 200, top: 0, width: 100, height: 100 });
  let over: unknown = 'none';
  const stop = m.drag(dom(el), { zones: [dom(zone)], onEnd: (s) => (over = s.over) });
  el.emit('pointerdown', { clientX: 10, clientY: 10 });
  el.emit('pointermove', { clientX: 250, clientY: 50, timeStamp: 16 });
  el.emit('pointerup', { clientX: 250, clientY: 50, timeStamp: 20 });
  ok(over === zone, 'dropped on the zone');
  stop();
}

// hover ignores touch; press reports where it was released
{
  const m = make();
  const el = fake();
  const log: string[] = [];
  const stop = m.hover(dom(el), () => {
    log.push('in');
    return () => log.push('out');
  });
  el.emit('pointerenter', { pointerType: 'touch' });
  el.emit('pointerenter', { pointerType: 'mouse' });
  el.emit('pointerleave', { pointerType: 'mouse' });
  ok(log.join() === 'in,out', 'hover');
  stop();
  el.emit('pointerenter', { pointerType: 'mouse' });
  ok(log.length === 2, 'stopped');

  const ends: boolean[] = [];
  m.press(dom(el), () => (done) => ends.push(done));
  el.emit('pointerdown');
  el.emit('pointerup');
  el.emit('pointerdown');
  el.emit('pointercancel');
  el.emit('keydown', { key: 'Enter' });
  el.emit('keyup', { key: 'Enter' });
  ok(ends.join() === 'true,false,true', `press: ${ends.join()}`);
  m.destroy();
  el.emit('pointerdown');
  el.emit('pointerup');
  ok(ends.length === 3, 'destroy detaches');
}

// pinch keeps the point between the fingers in place
{
  const m = make();
  const el = fake();
  m.pinch(dom(el), { scale: [1, 3], rotate: true });
  const at = (id: number, x: number, y: number) => ({ pointerId: id, clientX: x, clientY: y });
  el.emit('pointerdown', at(1, 50, 50));
  el.emit('pointerdown', at(2, 70, 50));
  el.emit('pointermove', at(2, 90, 50));
  const t = el as unknown as HTMLElement;
  ok(near(m.get(t, 'scale'), 2), 'scale');
  // the centre (50, 50) is where the first finger is; the midpoint moved from 60 to 70
  ok(near(m.get(t, 'x'), -10 * 2 + 70 - 50) && near(m.get(t, 'y'), 0), `position: ${m.get(t, 'x')}`);
  el.emit('pointermove', at(2, 500, 50));
  ok(near(m.get(t, 'scale'), 3), 'largest scale');
  el.emit('pointermove', at(2, 50, 90));
  ok(near(m.get(t, 'rotate'), 90), 'turn');
}

console.log(`interaction: ${passed} checks passed`);
