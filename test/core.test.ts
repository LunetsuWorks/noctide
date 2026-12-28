import { Noctide, type Cue } from '../src/index.js';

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
      getPropertyValue: (k: string) => css[k] ?? '',
      setProperty: (k: string, v: string) => void (css[k] = v),
      removeProperty: (k: string) => void delete css[k],
    },
  };
};

// variables with lengths and colors
{
  const m = make();
  const el = fake();
  m.play({
    actor: el,
    from: { '--gap': '1rem', '--accent': '#000000' },
    to: { '--gap': '3rem', '--accent': '#ffffff' },
    ...lin,
  });
  m.update(50);
  ok(el.css['--gap'] === '2rem', 'length variable');
  ok(el.css['--accent'] === 'rgba(128, 128, 128, 1)', 'color variable');
  m.play({ actor: el, to: { '--n': 10 }, ...lin });
  m.update(100);
  ok(el.css['--n'] === '10', 'number variable has no unit');
}
// offsets in any unit
{
  const m = make();
  const el = fake();
  m.play({ actor: el, to: { x: '50vw', z: '2rem' }, ...lin });
  m.update(100);
  ok(el.css.translate === 'calc(50vw + 0px) 0px calc(2rem + 0px)', 'vw and rem');
  m.play({ actor: el, to: { x: 10 }, ...lin });
  m.update(100);
  ok(el.css.translate!.startsWith('10px 0px'), 'a plain value zeroes the other units');
}
// plain objects
{
  const m = make();
  const camera = { zoom: 1, tint: '#000000' };
  m.play({ actor: camera, to: { zoom: 3, tint: '#ffffff' }, ...lin });
  m.update(50);
  ok(camera.zoom === 2 && camera.tint === 'rgba(127.5, 127.5, 127.5, 1)', 'object values');
  m.update(50);
  camera.zoom = 10;
  ok(m.get(camera, 'zoom') === 10, 'reads changes made outside');
  m.play({ actor: camera, to: { zoom: '+=2' }, ...lin });
  m.update(100);
  ok((camera.zoom as number) === 12, 'relative from the current value');
}
{
  const m = make();
  const vector = {
    x: 0,
    *[Symbol.iterator]() {
      yield this.x;
    },
  };
  m.play({ actor: vector, to: { x: 8 }, ...lin });
  m.update(100);
  ok(vector.x === 8, 'an iterable vector is one target');
}
// attributes, and revert
{
  const m = make();
  const attrs: Record<string, string> = { r: '5' };
  const el = {
    ...fake(),
    getAttribute: (k: string) => attrs[k] ?? null,
    setAttribute: (k: string, v: string) => void (attrs[k] = v),
    removeAttribute: (k: string) => void delete attrs[k],
  };
  const context = m.context(() => void m.play({ actor: el, to: { 'attr:r': 25 }, ...lin }));
  m.update(50);
  ok(attrs.r === '15', 'attribute');
  context.revert();
  ok((attrs.r as string) === '5', 'attribute restored');
  const data = { value: 1 };
  const other = m.context(() => void m.play({ actor: data, to: { value: 9 }, ...lin }));
  m.update(100);
  other.revert();
  ok(data.value === 1, 'object restored');
}
// modifier
{
  const m = make();
  const el = fake();
  m.play({ actor: el, to: { x: 100 }, modifier: (v) => Math.round(v / 30) * 30, ...lin });
  m.update(50);
  ok(el.css.translate === '60px 0px', 'modifier');
}
// additive
{
  const m = make();
  const el = fake();
  m.play({ actor: el, to: { y: 100 }, ...lin });
  const bump: Cue = { actor: el, to: { y: 10 }, add: true, yoyo: true, repeat: 1, ...lin };
  m.play(bump);
  m.update(50);
  ok(el.css.translate === '0px 55px', 'adds on top without replacing');
  m.update(50);
  ok(el.css.translate === '0px 110px', 'both at their ends');
  m.update(100);
  ok(el.css.translate === '0px 100px', 'the added part returns to zero');
  m.play({ actor: el, to: { rotate: 90 }, add: true, ...lin });
  m.play({ actor: el, to: { rotate: 90 }, add: true, ...lin });
  m.update(100);
  ok(el.css.rotate === '180deg', 'additions stack');
}
// reducedMotion follows the system
{
  let change = () => {};
  const list = {
    matches: false,
    addEventListener: (_: string, f: () => void) => (change = f),
    removeEventListener() {},
  };
  (globalThis as any).matchMedia = () => list;
  const m = new Noctide({ autoStart: false });
  list.matches = true;
  change();
  ok(m.reducedMotion, 'follows the change');
  delete (globalThis as any).matchMedia;
}
// native
{
  const m = make();
  const log: string[] = [];
  let frames: any[] = [];
  const animation = {
    currentTime: 0 as number,
    playbackRate: 1,
    playState: 'running',
    pause: () => void log.push('pause'),
    play: () => void log.push('play'),
    cancel: () => void log.push('cancel'),
  };
  const el = { ...fake(), animate: (f: any[]) => ((frames = f), animation) };
  const run = m.play({ actor: el, to: { x: 100, opacity: 0 }, ...lin }, { native: true });
  ok(frames.length === 7 && frames[6].translate === '100px 0px' && frames[6].opacity === '0', 'keyframes');
  run.pause();
  ok(log.includes('pause'), 'pause reaches the browser');
  run.resume();
  run.speed = 2;
  ok(animation.playbackRate === 2, 'speed reaches the browser');
  m.play({ actor: el, to: { y: 5 }, ...lin });
  ok(log.includes('cancel'), 'another animation on the element drops it');
  log.length = 0;
  m.play({ actor: el, to: { width: '10px' }, from: { width: '1px' }, ...lin }, { native: true });
  ok(!log.length && frames.length === 7, 'other properties stay in the engine');
}

// removeActor stops additive animations too
{
  const m = new Noctide({ autoStart: false });
  m.actor('a');
  const run = m.play({ actor: 'a', to: { x: 10 }, add: true, duration: 100, repeat: Infinity });
  m.update(50);
  m.removeActor('a');
  ok(run.reason === 'interrupted', 'an infinite additive animation ends with its actor');
}

console.log(`core: ${passed} checks passed`);
