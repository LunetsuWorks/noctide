import { Noctide, stagger, type Cue } from '../src/index.js';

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

{
  const m = make();
  m.actor('a');
  const x = () => m.get('a', 'x');
  const run = m.play({ actor: 'a', to: { x: 100 }, repeat: Infinity, ...lin });
  ok(run.duration === Infinity, 'an infinite repeat has no end');
  m.update(100);
  ok(x() === 100, 'first pass ends on the target');
  m.update(50);
  ok(x() === 50 && !run.reason, 'and starts over');
  m.update(100025);
  ok(x() === 75 && run.progress === 1, 'still running much later');
  run.skip();
  ok(run.reason === 'skipped' && x() === 100, 'skip ends a pass');
}
{
  const m = make();
  m.actor('a');
  const x = () => m.get('a', 'x');
  m.play({ actor: 'a', to: { x: 100 }, repeat: -1, yoyo: true, ...lin });
  m.update(150);
  ok(x() === 50, 'yoyo comes back');
  m.update(100);
  ok(x() === 50, 'and goes again');
}
{
  const m = make();
  m.actor('a');
  const x = () => m.get('a', 'x');
  let calls = 0;
  let done = 0;
  const run = m.play({
    seq: [
      { actor: 'a', to: { y: 10 }, ...lin },
      {
        seq: [{ actor: 'a', to: { x: 100 }, ...lin }, { call: () => calls++ }, { actor: 'a', to: { x: 0 }, ...lin }],
        repeat: Infinity,
        onComplete: () => done++,
      },
    ],
  });
  m.update(200);
  ok(x() === 100 && calls === 1 && m.get('a', 'y') === 10, 'intro, then the loop');
  m.update(150);
  ok(x() === 50 && calls === 1, 'second pass');
  m.update(50);
  ok(calls === 2 && done === 0, 'commands run again on each pass');
  run.cancel();
}
{
  const m = make();
  m.actor('a').actor('b');
  m.play({ actor: ['a', 'b'], to: { x: 10 }, delay: (i) => i * 50, repeat: Infinity, ...lin });
  m.update(75);
  ok(m.get('a', 'x') === 7.5 && m.get('b', 'x') === 2.5, 'each target loops on its own');
  throws(
    () => m.play({ seq: [{ actor: 'a', to: { y: 1 }, repeat: Infinity, ...lin }, { wait: 1 }] }),
    'nothing can follow an infinite step',
  );
  throws(() => m.play({ actor: 'a', to: { y: 1 }, repeat: Infinity }), 'needs a duration');
  throws(
    () => m.play({ seq: [{ actor: 'a', to: { y: 1 }, repeat: Infinity, ...lin }], repeat: Infinity }),
    'no loop inside a loop',
  );
  const later: Cue = { actor: 'a', to: { y: 2 }, at: 500, ...lin };
  throws(() => m.play({ par: [{ actor: 'a', to: { y: 1 }, repeat: Infinity, ...lin }, later] }), 'same property');
}
{
  const m = make();
  m.actor('a');
  const run = m.play({ actor: 'a', to: { x: 100 }, ...lin });
  run.speed = 0.5;
  m.update(100);
  ok(m.get('a', 'x') === 50 && run.progress === 0.5, 'speed of one playback');
  throws(() => (run.speed = -1), 'negative speed');
  run.speed = 1;
  run.progress = 0.8;
  ok(m.get('a', 'x') === 80, 'progress can be set');
}
{
  const m = make();
  m.actor('a');
  const x = () => m.get('a', 'x');
  let calls = 0;
  const run = m.play({ seq: [{ actor: 'a', to: { x: 100 }, ...lin }, { call: () => calls++ }] });
  m.update(100);
  run.seek(25);
  ok(x() === 25 && !run.reason && !m.busy, 'seek after the end comes back paused');
  run.resume();
  m.update(75);
  ok(x() === 100 && run.reason === 'completed' && calls === 1, 'and finishes without running commands again');
  run.restart();
  ok(x() === 0 && !run.reason, 'restart goes back to the start');
  m.update(100);
  ok(x() === 100 && calls === 2, 'and runs commands again');
  m.play({ actor: 'a', to: { x: 5 }, ...lin });
  run.restart();
  ok(run.reason === 'completed', 'a playback that lost its values stays finished');
}
{
  const m = make();
  const a = fake();
  const b = fake();
  m.play({ actor: [a, b], to: { x: (i, n) => (i + 1) * 10 * n }, ...lin });
  m.update(100);
  ok(a.css.translate === '20px 0px' && b.css.translate === '40px 0px', 'a value per target');
  m.play(stagger([a, b], { to: { y: (i) => i + 1 }, ...lin }, 0));
  m.update(100);
  ok(m.get(a, 'y') === 1 && m.get(b, 'y') === 2, 'stagger passes the index');
}
{
  const m = make();
  const el = fake();
  m.play({ actor: el, from: { x: '-100%' }, to: { x: 0 }, ...lin });
  ok(el.css.translate === 'calc(-100% + 0px) 0px', 'starts off by its own width');
  m.update(50);
  ok(el.css.translate === 'calc(-50% + 0px) 0px', 'halfway');
  m.update(50);
  ok(el.css.translate === '0px 0px', 'arrives');
  m.play({ actor: el, to: { x: 40 }, ...lin });
  m.update(100);
  m.play({ actor: el, to: { x: '50%' }, ...lin });
  m.update(50);
  ok(el.css.translate === 'calc(25% + 20px) 0px', 'mixes px into %');
  m.update(50);
  m.play({ actor: el, to: { x: '+=10%' }, ...lin });
  m.update(100);
  ok(el.css.translate === 'calc(60% + 0px) 0px', 'relative %');
  m.actor('a');
  m.play({ actor: 'a', to: { x: 5 }, ...lin });
  m.update(100);
  ok(!('x%' in m.snapshot().actors.a!), 'no empty percentage in saves');
  throws(() => m.play({ actor: 'a', to: { x: '5em' as never }, ...lin }), 'other units are rejected');
}
{
  const m = make();
  const el = fake();
  m.play({ actor: el, to: { rotateY: 180, skewX: 10, z: 50 }, ...lin });
  m.update(100);
  ok(el.css.transform === 'rotateY(180deg) skewX(10deg)', '3D turns and skew');
  ok(el.css.translate === '0px 0px 50px', 'depth');
}

console.log(`controls: ${passed} checks passed`);
