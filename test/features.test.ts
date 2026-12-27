import { parseColor } from '../src/css.js';
import { Noctide, bind } from '../src/index.js';

let passed = 0;
function ok(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  passed++;
}
const make = () => new Noctide({ autoStart: false, reducedMotion: false });
const lin = { duration: 100, ease: 'linear' } as const;
const fake = () => {
  const css: Record<string, string> = {};
  return {
    css,
    style: {
      setProperty: (k: string, v: string) => void (css[k] = v),
      removeProperty: (k: string) => void delete css[k],
    },
  };
};
(globalThis as unknown as { CSS: unknown }).CSS = { supports: () => true };

{
  const m = make();
  m.actor('a');
  const x = () => m.get('a', 'x');
  const run = m.play({ seq: [{ actor: 'a', to: { x: 100 }, ...lin }], repeat: 2 });
  ok(run.duration === 300, 'a repeated group is three times as long');
  m.update(50);
  ok(x() === 50, 'first time');
  m.update(100);
  ok(x() === 50, 'starts over from the same value');
  m.update(150);
  ok(x() === 100, 'ends on the target');
}
{
  const m = make();
  m.actor('a');
  const x = () => m.get('a', 'x');
  let calls = 0;
  const run = m.play({
    seq: [{ actor: 'a', to: { x: 100 }, ...lin }, { call: () => calls++ }, { actor: 'a', to: { y: 10 }, ...lin }],
    repeat: 1,
    yoyo: true,
  });
  m.update(200);
  ok(x() === 100 && calls === 1, 'forward');
  m.update(125);
  ok(m.get('a', 'y') === 0 && x() === 75 && calls === 2, 'then the steps run backwards, last one first');
  m.update(75);
  ok(x() === 0 && run.reason === 'completed', 'yoyo ends where it began');
}
{
  const m = make();
  m.actor('a');
  const log: string[] = [];
  const run = m.play({
    actor: 'a',
    to: { x: 10 },
    delay: 50,
    ...lin,
    onStart: () => log.push('start'),
    onUpdate: (p) => log.push(String(p)),
    onComplete: () => log.push('end'),
  });
  m.update(25);
  ok(log.length === 0, 'nothing during the delay');
  m.update(75);
  m.update(50);
  ok(log.join() === 'start,0.5,1,end', 'callbacks in order');
  run.reverse();
  m.update(50);
  ok(log[log.length - 1] === '0.5', 'onUpdate follows reverse');
}
{
  const m = make();
  m.actor('a');
  m.play({ actor: 'a', to: { x: '+=50' }, ...lin });
  m.update(100);
  m.play({ actor: 'a', to: { x: '*=3' }, ...lin });
  m.update(100);
  ok(m.get('a', 'x') === 150, 'relative values');
  const el = fake();
  m.play({ actor: el, from: { width: '10px' }, to: { width: '+=10px' }, ...lin });
  m.update(100);
  ok(el.css.width === '20px', 'relative length');
}
{
  const m = make();
  const el = fake();
  m.play({ actor: el, from: { clipPath: 'inset(0 100% 0 0)' }, to: { clipPath: 'inset(0% 0% 0% 0%)' }, ...lin });
  m.update(50);
  ok(el.css['clip-path'] === 'inset(0% 50% 0% 0%)', 'numbers inside a string');
  const box = fake();
  m.play({ actor: box, from: { boxShadow: '0 0 0 #000' }, to: { boxShadow: '0px 10px 20px #f00' }, ...lin });
  m.update(50);
  ok(box.css['box-shadow'] === '0px 5px 10px rgba(127.5, 0, 0, 1)', 'shadow with a color');
  let threw = false;
  try {
    m.play({ actor: el, from: { clipPath: 'circle(0%)' }, to: { clipPath: 'inset(0%)' } });
  } catch {
    threw = true;
  }
  ok(threw, 'different shapes throw');
}
{
  const m = make();
  const data = { zoom: 1, x: 0, color: '#000000' };
  bind(m, 'data', data, ['zoom', 'x', 'color']);
  m.play({ actor: 'data', to: { zoom: 3, x: '+=10', color: '#ff0000' }, ...lin });
  m.update(50);
  ok(data.zoom === 2 && data.x === 5 && data.color === 'rgba(127.5, 0, 0, 1)', 'bind without --, numbers and colors');
  ok(m.get('data', 'x') === 5, 'and get');

  const attributes: Record<string, string> = { d: 'M0 0L10-5', fill: 'red' };
  const path = {
    getAttribute: (k: string) => attributes[k] ?? null,
    setAttribute: (k: string, v: string) => void (attributes[k] = v),
  };
  bind(m, 'path', path, ['d']);
  m.play({ actor: 'path', to: { d: 'M0 0L20 5' }, ...lin });
  m.update(50);
  ok(attributes.d === 'M0 0L15 0', 'path data');
  m.update(50);
  ok(attributes.d === 'M0 0L20 5', 'keeps the numbers apart');
}
{
  const near = (color: string) => parseColor(color)!.map(Math.round);
  for (const color of ['oklch(62.8% 0.2577 29.23)', 'oklab(0.628 0.2249 0.1258)', 'lab(54.29 80.8 69.89)']) {
    const [r, g, b] = near(color);
    ok(r! >= 253 && g! <= 3 && b! <= 3, `${color} is red`);
  }
  ok(near('lch(100 0 0)').slice(0, 3).join() === '255,255,255', 'lch white');
}
{
  let fire: (ratio: number) => void = () => {};
  (globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
    constructor(cb: (e: unknown[]) => void) {
      fire = (r) => cb([{ isIntersecting: r > 0, intersectionRatio: r }]);
    }
    observe() {}
    disconnect() {}
  };
  for (const leave of ['reverse', 'reset'] as const) {
    const m = make();
    const el = fake();
    m.onView(el as unknown as Element, { actor: el, from: { opacity: 0 }, to: { opacity: 1 }, ...lin }, { leave });
    fire(1);
    m.update(100);
    fire(0);
    m.update(50);
    ok(el.css.opacity === (leave === 'reverse' ? '0.5' : '0'), `leave: ${leave}`);
    fire(1);
    m.update(100);
    ok(el.css.opacity === '1', `plays again after ${leave}`);
    let calls = 0;
    m.onView(
      el as unknown as Element,
      { seq: [{ call: () => calls++ }, { actor: el, to: { x: 1 }, ...lin }] },
      { leave },
    );
    for (const ratio of [1, 0, 1]) {
      fire(ratio);
      m.update(100);
    }
    ok(calls === (leave === 'reset' ? 2 : 1), `calls after ${leave}`);
  }
}
{
  let scroll: () => void = () => {};
  let left = 0;
  const root = {
    clientWidth: 100,
    clientLeft: 0,
    getBoundingClientRect: () => ({ left: 0 }),
    addEventListener: (type: string, fn: () => void) => void (type === 'scroll' && (scroll = fn)),
    removeEventListener: () => {},
  } as unknown as Element;
  const box = { getBoundingClientRect: () => ({ left, width: 100 }) } as unknown as Element;
  const el = fake();
  left = 100;
  make().onScroll(box, { actor: el, from: { opacity: 0 }, to: { opacity: 1 }, ...lin }, { root, axis: 'x' });
  left = 0;
  scroll();
  ok(el.css.opacity === '0.5', 'horizontal scroll');
}

{
  ok(parseColor('oklch(0.6 0.2 0.5turn)')!.join() === parseColor('oklch(0.6 0.2 180)')!.join(), 'oklch turn');
  ok(parseColor('hsl(200grad 100% 50%)')!.join() === parseColor('hsl(180 100% 50%)')!.join(), 'hsl grad');
  const g = globalThis as unknown as { document?: unknown };
  // a canvas that only knows red
  g.document = {
    createElement: () => {
      let style = '';
      const set = (v: string) => (style = v === 'red' ? '#ff0000' : v.startsWith('#') ? v : style);
      return { getContext: () => Object.defineProperty({}, 'fillStyle', { get: () => style, set }) };
    },
  };
  const m = make();
  const data = { fill: 'red', fade: 'transparent' };
  bind(m, 'data', data, ['fill', 'fade']);
  m.play({ actor: 'data', to: { fill: '#0000ff', fade: 'red' }, ...lin });
  m.update(50);
  ok(data.fill === 'rgba(127.5, 0, 127.5, 1)', 'named colors');
  ok(data.fade === 'rgba(255, 0, 0, 0.5)', 'fading from transparent keeps the color');
  delete g.document;
}

{
  const m = make();
  const data = { a: 0, b: 0 };
  bind(m, 'steps', data, ['a', 'b']);
  m.play({ actor: 'steps', to: { b: 1 }, delay: 100 });
  m.update(50);
  ok(data.b === 0, 'no duration waits for its delay');
  m.update(50);
  ok(data.b === 1, 'no duration applies after its delay');
}

{
  const m = make();
  const data = { a: 0 };
  bind(m, 'scene', data, ['a']);
  m.defineCue('set', ({ value }: { value: number }) => ({ actor: 'scene', to: { a: value }, duration: 100 }));
  m.play(JSON.parse('{"seq":[{"cue":"set","with":{"value":5}}]}'));
  m.update(100);
  ok(data.a === 5, 'cue by name from JSON');
  m.defineCue('loop', () => ({ cue: 'loop' }));
  for (const name of ['loop', 'missing']) {
    let failed = false;
    try {
      m.play({ cue: name });
    } catch {
      failed = true;
    }
    ok(failed, name + ' cue throws');
  }
}

{
  const m = make();
  m.defineCue('hit', () => ({ seq: [{ wait: 10, label: 'a' }, { wait: 10 }], label: 'x' }));
  const run = m.play({ seq: [{ cue: 'hit', label: 'first' }, { cue: 'hit' }] });
  ok(Object.keys(run.labels).join() === 'first', 'labels inside a cue stay inside');
}
{
  const { mountText } = await import('../src/typewriter.js');
  const set: string[] = [];
  const node = () => ({
    style: { setProperty: (k: string, v: string) => set.push(k + v) },
    setAttribute() {},
    appendChild: (child: unknown) => child,
  });
  const box = { ownerDocument: { createElement: node }, replaceChildren() {} };
  mountText(box as unknown as HTMLElement, 'abc', ['wave', undefined, 'wave']);
  ok(set.join() === '--i0,--i2', 'marked characters get their position');
}

console.log(`features: ${passed} checks passed`);

// typewrite pauses the CSS effects of its element and replaces the previous text
{
  const { typewrite } = await import('../src/typewriter.js');
  const classes = new Set<string>();
  const node = (): Record<string, unknown> => ({
    style: {},
    setAttribute() {},
    appendChild() {},
  });
  const box = {
    ownerDocument: { createElement: node },
    replaceChildren() {},
    classList: { toggle: (name: string, on: boolean) => void (on ? classes.add(name) : classes.delete(name)) },
  } as unknown as HTMLElement;
  const m = make();
  const first = typewrite(m, box, 'one');
  typewrite(m, box, 'two');
  m.speed.ui = 0;
  if (first.reason !== 'cancelled' || !classes.has('noctide-paused')) throw new Error('FAILED: typewrite');
  console.log('typewrite: ok');
}
