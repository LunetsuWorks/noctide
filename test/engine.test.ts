import { parseColor } from '../src/css.js';
import { parseMarkup } from '../src/typewriter.js';
import { typewrite } from '../src/typewriter.js';
import { Noctide, graphemes, type Cue, type Snapshot } from '../src/index.js';

// cues built by functions, as a project would write them
const throughBlack = (overlay: string, command: string): Cue => ({
  seq: [
    { actor: overlay, to: { opacity: 1 }, duration: 480 },
    { call: command },
    { actor: overlay, to: { opacity: 0 }, duration: 480 },
  ],
});

let passed = 0;
function ok(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  passed++;
}
const throws = (fn: () => unknown, msg: string) => {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  ok(threw, msg);
};
const fake = () => {
  const css: Record<string, string> = {};
  return {
    css,
    style: {
      setProperty: (k: string, v: string) => {
        css[k] = v;
      },
      removeProperty: (k: string) => {
        delete css[k];
      },
    },
  };
};
const float = (ms: number) => ({ y: Math.sin(ms / 500) * 6 });
const shake = (ms: number) => ({ x: Math.sin(ms) * 14 });
const make = () =>
  new Noctide({ autoStart: false, reducedMotion: false }).defineFx('float', float).defineFx('shake', shake);
// Minimal CSS.supports stub for Node.
(globalThis as unknown as { CSS: unknown }).CSS = {
  supports: (n: string, value?: string) =>
    value !== 'bogus' && ['width', 'height', 'background-color', 'line-height'].includes(n),
};

async function main() {
  {
    const errs: string[] = [];
    const m = new Noctide({ autoStart: false, reducedMotion: false, onError: (_, c) => errs.push(c) });
    let writes = 0;
    const el = Object.assign(fake(), { isConnected: true });
    const set = el.style.setProperty;
    el.style.setProperty = (k, v) => {
      writes++;
      set(k, v);
    };
    m.actor('a', el).defineFx('float', float);
    m.play({ fx: 'float', actor: 'a' });
    m.update(100);
    m.speed.scene = 0;
    let n = writes;
    m.update(500);
    ok(writes === n, 'paused does not render');
    m.speed.scene = 1;
    el.isConnected = false;
    n = writes;
    m.update(500);
    ok(writes === n, 'detached loop freezes');
    m.actor('a', fake());
    ok(el.css.translate === undefined, 're-registering cleans the old one');
    m.command('x', () => {
      throw new Error('x');
    }).play({ call: 'x' });
    ok(errs[0] === 'x', 'onError');
  }
  {
    const m = make();
    m.actor('a');
    const p = m.play({ actor: 'a', to: { x: 100 }, spring: true, repeat: 1, yoyo: true });
    const one = p.duration / 2;
    m.update(one + 16);
    ok(m.get('a', 'x') < 100 && m.get('a', 'x') > 90, 'spring reverse starts smoothly');
    m.update(one);
    ok(m.get('a', 'x') === 0, 'yoyo spring ends at the start');
    const r = new Noctide({ autoStart: false, reducedMotion: true });
    r.actor('a');
    r.play({ actor: 'a', from: { x: -100 }, to: { x: 0 }, delay: 200, duration: 100 });
    ok(r.get('a', 'x') === 0, 'no flash with reduced motion');
    const q = parseMarkup('{wave}a{shake}b{/}c{/} \\{wave\\}');
    ok(q.text === 'abc {wave}' && q.fx.slice(0, 3).join() === 'wave,shake,wave', 'nesting and escaping');
  }
  ok(parseMarkup('a {wave}ü{/}').text === 'a ü' && parseMarkup('a {wave}ü{/}').fx[2] === 'wave', 'text markup');
  {
    const m = make();
    m.actor('a');
    m.play({ actor: 'a', to: { x: 100 }, duration: 100, ease: 'linear' });
    m.update(50);
    const p = m.play({ actor: 'a', to: { x: 0 }, spring: true });
    m.update(16);
    ok(m.get('a', 'x') > 50, 'spring keeps momentum before returning');
    m.update(p.duration);
    ok(m.get('a', 'x') === 0 && !m.busy, 'spring settles');
  }
  {
    const m = make();
    m.actor('a');
    const k = m.play({ actor: 'a', to: { x: [10, 0] }, duration: 100, ease: 'linear' });
    k.pause();
    k.seek(50);
    ok(m.get('a', 'x') === 10, 'middle keyframe');
    k.seek(25);
    ok(m.get('a', 'x') === 5, 'seek backwards');
    m.update(500);
    ok(m.get('a', 'x') === 5, 'paused does not move');
    k.reverse();
    m.update(100);
    ok(m.get('a', 'x') === 0 && (await k.finished) === 'reversed', 'reverse');
    m.play({ actor: 'a', to: { y: 8 }, duration: 100, repeat: 1, yoyo: true });
    ok(m.snapshot().actors.a!.y === 0, 'yoyo save stores the real end');
    m.skip();
    ok(m.get('a', 'y') === 0, 'yoyo skip');
  }
  {
    const m = make(),
      el = fake();
    m.actor('a', el);
    const p = m.play({
      actor: 'a',
      from: { opacity: 0 },
      to: { opacity: 1 },
      duration: 100,
      delay: 50,
      ease: 'linear',
    });
    ok(el.css.opacity === '0', 'from applied on play');
    m.update(100);
    ok(m.get('a', 'opacity') === 0.5, 'halfway');
    m.update(100);
    ok((await p.finished) === 'completed', 'completes');
    ok(!m.busy, 'no leftovers');
  }
  {
    const m = make();
    m.actor('a');
    const first = m.play({ actor: 'a', to: { x: 100 }, duration: 100, ease: 'linear' });
    m.update(50);
    m.play({ actor: 'a', to: { x: 0 }, duration: 100, ease: 'linear' });
    ok((await first.finished) === 'interrupted', 'interrupted');
    m.update(50);
    ok(m.get('a', 'x') === 25, 'starts from the current value');
  }
  {
    const m = make();
    const log: string[] = [];
    m.actor('black', null, { opacity: 0 })
      .actor('a')
      .command('bg', () => log.push('bg'))
      .command('sfx', () => log.push('sfx'));
    const p = m.play({
      seq: [
        { call: 'sfx', onSkip: 'omit', arg: 1 },
        throughBlack('black', 'bg'),
        { actor: 'a', to: { x: 10 }, duration: 100 },
        { actor: 'a', to: { x: 30 }, duration: 100 },
      ],
    });
    log.length = 0;
    m.skip();
    ok((await p.finished) === 'skipped', 'skipped');
    ok(log.join() === 'bg', 'essential command runs on skip');
    ok(m.get('a', 'x') === 30 && m.get('black', 'opacity') === 0, 'end state');
  }
  {
    const m = make();
    m.actor('a');
    m.play({
      seq: [
        { actor: 'a', to: { x: 10 }, duration: 10 },
        { actor: 'a', to: { x: 20 }, duration: 10, ease: 'linear' },
      ],
    });
    m.update(15);
    ok(m.get('a', 'x') === 15, 'correct chaining');
  }
  {
    const m = make(),
      el = fake();
    m.actor('a', el, { x: 50 });
    m.play({ fx: 'shake', actor: 'a', duration: 200 });
    m.update(33);
    ok(el.css.translate !== '50px 0px' && m.get('a', 'x') === 50, 'shakes without moving the base');
    m.update(300);
    ok(el.css.translate === '50px 0px', 'returns exactly');
  }
  {
    const m = make(),
      el = fake();
    m.actor('a', el).actor('bg');
    const before = m.snapshot();
    m.play({
      par: [
        { actor: 'a', to: { x: 80 }, duration: 500 },
        { fx: 'float', actor: 'a' },
        { actor: 'bg', to: { x: -50 }, duration: 500 },
      ],
    });
    m.update(100);
    const save = JSON.parse(JSON.stringify(m.snapshot())) as Snapshot;
    ok(save.actors.a?.x === 80 && save.actors.bg?.x === -50 && save.fx.length === 1, 'saves the destination');
    m.restore(before);
    ok(m.get('a', 'x') === 0 && el.css.translate === undefined, 'rollback cleans the DOM');
    m.restore(save);
    ok(m.get('a', 'x') === 80, 'load');
  }
  {
    const m = make();
    m.actor('a');
    throws(() => m.play({ actor: 'nope', to: { x: 1 } }), 'missing actor');
    throws(() => m.play({ actor: 'a', to: { opactiy: 1 } as never }), 'typo');
    throws(
      () =>
        m.play({
          par: [
            { actor: 'a', to: { x: 1 }, duration: 9 },
            { actor: 'a', to: { x: 2 }, duration: 9 },
          ],
        }),
      'parallel conflict',
    );
    ok(!m.busy, 'nothing started');
  }
  {
    const m = make();
    m.actor('a');
    const ac = new AbortController();
    const p = m.play({ actor: 'a', to: { x: 100 }, duration: 100, ease: 'linear' }, { signal: ac.signal });
    m.speed.scene = 0;
    m.update(50);
    ok(m.get('a', 'x') === 0, 'paused');
    ac.abort();
    ok((await p.finished) === 'cancelled', 'abort');
    m.speed.scene = 1;
    m.reducedMotion = true;
    m.play({ actor: 'a', to: { x: 9, opacity: 0 }, duration: 100, ease: 'linear' });
    m.update(50);
    ok(m.get('a', 'x') === 9 && m.get('a', 'opacity') === 0.5, 'reduced motion');
  }
  {
    const m = make();
    let n = 0;
    const t = typewrite(m, () => n++, 'Hey. 👩‍👩‍👧', { speed: 100 });
    m.update(20);
    ok(n === 2, 'typing');
    m.skip('ui');
    ok(n === graphemes('Hey. 👩‍👩‍👧').length && n === 6, 'graphemes');
    ok((await t.finished) === 'skipped', 'text skip');
  }
  {
    const errs: string[] = [];
    const m = new Noctide({ autoStart: false, reducedMotion: false, onError: (_, s) => errs.push(s) });
    m.actor('a', fake()).defineFx('bad', () => {
      throw new Error('fx');
    });
    const t = typewrite(m, () => {}, 'abc', {
      onChar: () => {
        throw new Error('cb');
      },
    });
    const p = m.play({ actor: 'a', to: { x: 10 }, duration: 10 });
    m.play({ fx: 'bad', actor: 'a' });
    m.update(100);
    ok((await t.finished) === 'cancelled' && (await p.finished) === 'completed', 'other runs continue');
    ok(errs.includes('run') && errs.includes('fx:bad') && !m.busy, 'errors reported');
    m.restore({ v: 1, actors: {}, fx: [{ actor: 'a', id: 'z', name: 'gone', params: {} }] });
    ok(errs.includes('fx:gone'), 'save with removed effect');
  }
  {
    const m = make(),
      el = fake();
    const p = m.play({ actor: el, to: { x: 10 }, duration: 100, ease: 'linear' });
    m.update(100);
    ok((await p.finished) === 'completed' && el.css.translate === '10px 0px', 'animates without actor()');
    ok(Object.keys(m.snapshot().actors).length === 0, 'unnamed stays out of the save');
    m.actor('name', el);
    ok(el.css.translate === undefined, 'naming replaces the anonymous actor');
    m.play({ actor: el, to: { x: 5 } });
    ok(m.get('name', 'x') === 5, 'element and name are the same actor');
    throws(() => m.play({ actor: null as never, to: { x: 1 } }), 'null element');
    const before = make();
    throws(
      () =>
        before.play({
          par: [
            { actor: el, to: { x: 1 } },
            { actor: 'missing', to: { x: 1 } },
          ],
        }),
      'invalid scene',
    );
    ok(before.get(el, 'x') === 0 && el.css.translate === '5px 0px', 'invalid scene registers nothing');
  }
  {
    const g = globalThis as unknown as { getComputedStyle?: unknown };
    const real = g.getComputedStyle;
    const comp: Record<string, string> = {
      opacity: '0',
      translate: '10px 20px',
      scale: '2',
      filter: 'brightness(0.5)',
    };
    g.getComputedStyle = () => ({ getPropertyValue: (k: string) => comp[k] ?? '' });
    const errs: string[] = [];
    const m = new Noctide({ autoStart: false, reducedMotion: false, onError: (_, s) => errs.push(s) });
    const el = Object.assign(fake(), { nodeType: 1 });
    const p = m.play({ actor: el, to: { x: 110, opacity: 1, blur: 2 }, duration: 100, ease: 'linear' });
    m.update(50);
    ok(m.get(el, 'opacity') === 0.5 && m.get(el, 'x') === 60 && m.get(el, 'y') === 20, 'starts from the CSS value');
    ok(el.css.translate === '60px 20px' && el.css.filter === 'blur(1px) brightness(0.5)', 'keeps y and other filters');
    m.update(50);
    await p.finished;
    comp.translate = '-50% -50%';
    const q = new Noctide({ autoStart: false, reducedMotion: false, onError: (_, s) => errs.push(s) });
    const centred = Object.assign(fake(), { nodeType: 1 });
    q.play({ actor: centred, to: { x: '+=5' } });
    ok(errs.length === 0 && centred.css.translate === 'calc(-50% + 5px) calc(-50% + 0px)', 'keeps translate in %');
    g.getComputedStyle = real;
  }
  {
    const m = make();
    m.actor('a');
    const p = m.play({ actor: 'a', to: { x: 100 }, duration: 100, ease: 'linear' });
    m.update(100);
    await p.finished;
    p.reverse();
    ok(m.busy, 'runs again');
    m.update(50);
    ok(m.get('a', 'x') === 50, 'halfway back');
    m.update(50);
    ok((await p.finished) === 'reversed' && m.get('a', 'x') === 0, 'returned');
    p.reverse();
    m.update(100);
    ok(m.get('a', 'x') === 100, 'goes again');
    p.reverse();
    m.skip();
    ok(m.get('a', 'x') === 0, 'skip while reversing goes to the start');
    m.play({ actor: 'a', to: { x: 7 } });
    p.reverse();
    m.update(100);
    ok(m.get('a', 'x') === 7 && !m.busy, 'replaced run does not revive');
    const q = m.play({ actor: 'a', to: { x: 9 } });
    m.restore({ v: 1, actors: {}, fx: [] });
    q.reverse();
    ok(!m.busy, 'restore invalidates old runs');
  }
  {
    ok(
      parseColor('#f00')!.join() === '255,0,0,1' && parseColor('rgb(0 0 255 / 50%)')!.join() === '0,0,255,0.5',
      'hex and rgb',
    );
    ok(
      parseColor('hsl(120, 100%, 50%)')!.map(Math.round).join() === '0,255,0,1' && parseColor('transparent')![3] === 0,
      'hsl and transparent',
    );
    ok(
      parseColor('color(srgb 1 0 0 / .5)')!.join() === '255,0,0,0.5' && parseColor('color-like') === null,
      'color() and invalid',
    );
    const g = globalThis as unknown as { getComputedStyle?: unknown };
    const real = g.getComputedStyle;
    const base: Record<string, string> = { width: '200px', 'background-color': 'rgb(255, 0, 0)' };
    g.getComputedStyle = (el: ReturnType<typeof fake>) => ({
      getPropertyValue: (k: string) => {
        const w = el.css[k];
        if (w?.endsWith('%')) return `${parseFloat(w) * 4}px`; // parent is 400px wide
        if (w?.endsWith('rem')) return `${parseFloat(w) * 16}px`;
        return w ?? base[k] ?? '';
      },
    });
    const m = make();
    const el = Object.assign(fake(), { nodeType: 1 });
    m.actor('box', el);
    const p = m.play({
      actor: 'box',
      to: { width: '100%', backgroundColor: '#0000ff' },
      duration: 100,
      ease: 'linear',
    });
    m.update(50);
    ok(el.css.width === '75%', 'converts px to % by measuring the parent (200px = 50%)');
    ok(el.css['background-color'] === 'rgba(128, 0, 128, 1)', 'color mixing');
    m.update(50);
    await p.finished;
    ok(m.snapshot().units?.box?.width === '%', 'unit goes into the save');
    m.play({ actor: 'box', to: { width: '10px' }, duration: 100, ease: 'linear' });
    ok(m.get('box', 'width') === 400 && m.get(el, 'width') === 400, 'converts back to px (100% = 400px)');
    m.update(100);
    ok(el.css.width === '10px', 'arrives in px');
    m.play({ actor: 'box', to: { width: 20 }, duration: 0 });
    ok(el.css.width === '20px', 'number keeps the current unit');
    const fade = Object.assign(fake(), { nodeType: 1 });
    base['background-color'] = 'rgba(0, 0, 0, 0)';
    m.play({ actor: fade, to: { 'background-color': '#ff0000' }, duration: 100, ease: 'linear' });
    m.update(50);
    ok(fade.css['background-color'] === 'rgba(255, 0, 0, 0.5)', 'transparent does not go through gray');
    const lh = Object.assign(fake(), { nodeType: 1 });
    base['line-height'] = '24px';
    base['font-size'] = '16px';
    m.play({ actor: lh, to: { lineHeight: 2 }, duration: 100, ease: 'linear' });
    m.update(100);
    ok(lh.css['line-height'] === '2', 'numeric line-height is a multiplier, not px');
    throws(() => m.play({ actor: 'box', to: { width: '10foo' } }), 'unknown unit');
    throws(() => m.play({ actor: 'box', to: { width: 'bogus' } }), 'invalid value');
    throws(() => m.play({ actor: 'box', to: { transform: 'none' } }), 'transform belongs to Noctide');
    throws(
      () =>
        m.play({
          seq: [
            { actor: 'box', to: { width: '10px' } },
            { actor: 'box', to: { width: '5%' } },
          ],
        }),
      'mixed units',
    );
    throws(() => m.play({ actor: 'box', to: { width: '10px' }, from: { height: 0 } }), 'from without to');
    m.restore(m.snapshot());
    g.getComputedStyle = real;
  }
  {
    const m = make();
    m.actor('a').actor('b').actor('c');
    const lin = { duration: 100, ease: 'linear' } as const;
    const p = m.play({
      seq: [
        { actor: 'a', to: { x: 100 }, ...lin, label: 'open' },
        { actor: 'a', to: { y: 100 }, ...lin },
        { actor: 'b', to: { x: 50 }, ...lin, at: 'open+30' },
        { actor: 'c', to: { x: 80 }, ...lin, at: '<+60' },
      ],
    });
    ok(p.duration === 200 && p.labels.open === 0, 'duration is the end of the last to finish');
    m.update(80);
    ok(m.get('a', 'x') === 80 && m.get('b', 'x') === 25 && m.get('c', 'x') === 0, 'label and offset');
    m.update(40);
    ok(m.get('c', 'x') === 24, '< = previous sibling start (30) + 60');
    m.update(80);
    ok(m.get('b', 'x') === 50 && m.get('c', 'x') === 80 && m.get('a', 'y') === 100, 'everything ends correctly');
    const q = make();
    q.actor('a').actor('b');
    const r = q.play({
      seq: [
        { actor: 'a', to: { x: 100 }, ...lin },
        { actor: 'b', to: { x: 100 }, ...lin, at: '>-50' },
        { par: [{ actor: 'a', to: { y: 10 }, ...lin, at: 200 }], at: 400 },
      ],
    });
    q.update(100);
    ok(
      q.get('a', 'x') === 100 && q.get('b', 'x') === 50 && r.duration === 700,
      '>-50 overlaps and numeric at is relative to the group (400 + 200 + 100)',
    );
    r.seek(0);
    r.seek(75);
    ok(q.get('b', 'x') === 25, 'seek goes back in time');
    const s = make();
    s.actor('a');
    const t = s.play({
      seq: [
        { actor: 'a', to: { x: 10 }, ...lin },
        { wait: 0, label: 'end' },
        { actor: 'a', to: { x: 20 }, ...lin },
      ],
    });
    t.seek('end');
    ok(s.get('a', 'x') === 10 && t.labels.end === 100, 'seek by label');
    throws(() => t.seek('nothing'), 'seek with unknown label');
    throws(() => s.play({ seq: [{ wait: 1, at: 'later' }] }), 'unknown label');
    throws(
      () =>
        s.play({
          seq: [
            { wait: 1, label: 'a' },
            { wait: 1, label: 'a' },
          ],
        }),
      'duplicate label',
    );
    throws(() => s.play({ seq: [{ wait: 1, label: 'a-b' }] }), 'invalid label name');
    throws(() => s.play({ seq: [{ wait: 1, at: -5 }] }), 'negative position');
    throws(() => s.play({ seq: [{ wait: 1, at: '++' }] }), 'unreadable position');
    throws(() => s.play({ wait: 1, at: 5 }), 'at on the root');
    throws(
      () =>
        s.play({
          par: [
            { actor: 'a', to: { x: 1 }, duration: 100 },
            { actor: 'a', to: { x: 2 }, duration: 100, at: 50 },
          ],
        }),
      'overlap on the same property is still an error',
    );
  }
  {
    let fire: (ratio: number) => void = () => {};
    let off = 0;
    const g = globalThis as unknown as { IntersectionObserver?: unknown };
    g.IntersectionObserver = class {
      constructor(cb: (e: unknown[]) => void) {
        fire = (r) => cb([{ isIntersecting: r > 0, intersectionRatio: r }]);
      }
      observe() {}
      disconnect() {
        off++;
      }
    };
    const m = make();
    let calls = 0;
    m.command('hi', () => {
      calls++;
    });
    const el = fake();
    const cue = {
      seq: [
        { call: 'hi' },
        { actor: el, from: { opacity: 0 }, to: { opacity: 1 }, duration: 100, ease: 'linear' as const },
      ],
    };
    const p = m.onView(el as unknown as Element, cue, { threshold: 0.5 });
    ok(el.css.opacity === '0' && calls === 0 && !m.busy, 'holds at from without firing anything');
    m.update(500);
    fire(0.2);
    m.update(500);
    ok(el.css.opacity === '0', 'below threshold does not play');
    fire(0.6);
    m.update(50);
    ok(el.css.opacity === '0.5' && calls === 1 && m.busy && off === 1, 'plays when visible');
    m.update(50);
    ok(el.css.opacity === '1' && !m.busy, 'completes');
    const s = m.onView(el as unknown as Element, cue);
    m.skip();
    ok(el.css.opacity === '1' && s.reason !== undefined, 'skip reveals waiting runs');
    const c = m.onView(el as unknown as Element, cue);
    c.cancel();
    await c.finished;
    ok(off >= 3, 'cancel disconnects the observer');
    delete g.IntersectionObserver;
    const n = m.onView(el as unknown as Element, cue);
    m.update(100);
    ok(!n.held && el.css.opacity === '1', 'without IntersectionObserver plays right away');
  }
  {
    let top = 100;
    let onScroll: () => void = () => {};
    let removed = 0;
    const root = {
      clientHeight: 100,
      clientTop: 0,
      getBoundingClientRect: () => ({ top: 0 }),
      addEventListener: (type: string, fn: () => void) => {
        if (type === 'scroll') onScroll = fn;
      },
      removeEventListener: () => {
        removed++;
      },
    } as unknown as Element;
    const el = fake();
    const box = { getBoundingClientRect: () => ({ top, height: 100 }) } as unknown as Element;
    const cue = { actor: el, from: { opacity: 0 }, to: { opacity: 1 }, duration: 100, ease: 'linear' as const };
    const m = make();
    const p = m.onScroll(box, cue, { root });
    ok(el.css.opacity === '0' && !m.busy, 'starts at 0 before entering');
    top = 0;
    onScroll();
    ok(el.css.opacity === '0.5', 'halfway through cover');
    top = -100;
    onScroll();
    ok(el.css.opacity === '1' && p.reason === null, 'end keeps the run alive');
    top = 50;
    onScroll();
    ok(el.css.opacity === '0.25', 'scrubs backwards');
    p.cancel();
    await p.finished;
    ok(removed > 0, 'cancel removes listeners');
    top = 0;
    m.onScroll(box, cue, { root, range: 'contain' });
    ok(el.css.opacity === '1', 'contain range');
    const n = m.onScroll(box, cue);
    ok(el.css.opacity === '1' && n.reason === 'skipped', 'without a window shows the end state');
  }
  {
    const item = () => {
      const el = fake();
      const rect = { left: 0, top: 0, width: 100, height: 50 };
      return Object.assign(el, { rect, getBoundingClientRect: () => ({ ...rect }) });
    };
    const a = item(),
      b = item();
    b.rect.top = 50;
    const m = make();
    const list = [a, b] as unknown as Element[];
    const opts = { duration: 100, ease: 'linear' as const };
    const swap = () => {
      const t = a.rect.top;
      a.rect.top = b.rect.top;
      b.rect.top = t;
    };
    const p = m.flip(list, swap, opts);
    ok(m.get(a as never, 'y') === -50 && m.get(b as never, 'y') === 50, 'starts at the old position');
    m.update(50);
    ok(m.get(a as never, 'y') === -25, 'moves toward the new position');
    m.flip(list, swap, opts);
    ok(m.get(a as never, 'y') === 25 && p.reason === 'interrupted', 'reversing mid-way keeps the visual position');
    m.update(100);
    ok(m.get(a as never, 'y') === 0 && m.get(b as never, 'y') === 0, 'ends at rest');
    m.flip(
      a as unknown as Element,
      () => {
        a.rect.width = 200;
      },
      opts,
    );
    ok(m.get(a as never, 'scaleX') === 0.5 && m.get(a as never, 'x') === -50, 'size change scales from the old box');
    m.update(100);
    ok(m.get(a as never, 'scaleX') === 1 && m.get(a as never, 'x') === 0, 'scale ends at 1');
    const still = m.flip(list, () => {}, opts);
    ok(still.reason === 'completed' && !m.busy, 'no change means no animation');
    const c = m.flip(list, swap, opts);
    c.cancel();
    m.flip(list, swap, opts);
    m.update(100);
    ok(m.get(a as never, 'y') === 0, 'a cancelled flip does not move the resting place');
  }
  {
    const nodes: Element[] = [];
    const parent = {
      isConnected: true,
      appendChild: (el: Node) => {
        const node = el as unknown as { isConnected: boolean; parentNode: unknown };
        node.isConnected = true;
        node.parentNode = parent;
        nodes.push(el as Element);
      },
    };
    const item = (top: number) => {
      const el = fake();
      const node = Object.assign(el, {
        isConnected: false,
        parentNode: null as unknown,
        remove: () => {
          const i = nodes.indexOf(node as unknown as Element);
          if (i >= 0) nodes.splice(i, 1);
          node.isConnected = false;
          node.parentNode = null;
        },
        getBoundingClientRect: () => ({ left: 0, top, width: 100, height: 50 }),
      });
      return node;
    };
    const add = (el: unknown) => parent.appendChild(el as Node);
    const a = item(0),
      b = item(50);
    add(a);
    const m = make();
    const opts = { duration: 100, ease: 'linear' as const, enter: true, leave: true };

    m.flip(nodes, () => add(b), opts);
    ok(b.css.opacity === '0', 'a new element starts hidden');
    m.update(50);
    ok(b.css.opacity === '0.5', 'and fades in');
    m.update(50);
    ok(b.css.opacity === '1' && a.css.opacity === undefined, 'only the new one');

    const out = m.flip(nodes, () => b.remove(), opts);
    ok(b.isConnected && b.css.position === 'absolute', 'a removed element stays while leaving');
    m.update(50);
    ok(b.css.opacity === '0.5', 'and fades out');
    m.update(50);
    await out.finished;
    ok(!b.isConnected && b.css.position === undefined, 'then it is removed and its styles restored');
    ok(b.css.opacity === '1', 'and can be added again');

    add(b);
    m.flip(nodes, () => b.remove(), opts);
    let seen = 0;
    m.flip(nodes, () => (seen = nodes.length), opts);
    ok(seen === 1 && !b.isConnected, 'the next flip finishes a pending exit before the change');

    m.flip(nodes, () => add(b), opts);
    m.update(50);
    const mid = m.flip(nodes, () => b.remove(), opts);
    m.update(100);
    await mid.finished;
    ok(b.css.opacity === '1', 'removed halfway through entering, it still rests visible');

    add(b);
    m.flip(nodes, () => b.remove(), opts);
    m.destroy();
    ok(!b.isConnected, 'destroy removes elements still leaving');

    let changed = false;
    throws(() => make().flip(nodes, () => (changed = true), { leave: { width: 0 } as never }), 'invalid hidden state');
    ok(!changed, 'and nothing changes');
  }
  {
    const listeners = new Map<string, (e: unknown) => void>();
    const el = Object.assign(fake(), {
      addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 50 }),
    });
    const bounds = { getBoundingClientRect: () => ({ left: -20, top: -20, right: 300, bottom: 200 }) };
    const fire = (type: string, clientX: number, clientY: number, timeStamp: number) =>
      listeners.get(type)?.({ type, clientX, clientY, timeStamp, pointerId: 1, button: 0, preventDefault: () => {} });
    const m = make();
    const at = () => [m.get(el, 'x'), m.get(el, 'y')].join();

    let speed = 0;
    let stop = m.drag(el as never, { bounds: bounds as never, onEnd: (s) => (speed = s.vx) });
    ok(el.css['touch-action'] === 'none', 'drag takes over touch');
    fire('pointerdown', 10, 10, 0);
    fire('pointermove', 60, 40, 100);
    ok(at() === '50,30', 'follows the pointer');
    fire('pointermove', -500, 900, 200);
    ok(at() === '-20,150', 'stays inside bounds');
    fire('pointermove', 100, 10, 300);
    fire('pointerup', 100, 10, 310);
    ok(at() === '90,0' && speed > 0, 'stays where released and reports speed');
    stop();
    ok(!listeners.size && el.css['touch-action'] === undefined, 'stop detaches and restores');

    stop = m.drag(el as never, { axis: 'x', snap: true });
    fire('pointerdown', 0, 0, 0);
    fire('pointermove', 40, 40, 16);
    ok(at() === '130,0', 'axis lock');
    fire('pointerup', 40, 40, 20);
    m.update(16);
    ok(m.get(el, 'x') > 130, 'the spring keeps the pointer speed');
    fire('pointerdown', 0, 0, 40);
    const held = m.get(el, 'x');
    m.update(100);
    ok(m.get(el, 'x') === held, 'grabbing stops the spring');
    fire('pointerup', 0, 0, 500);
    m.update(5000);
    ok(at() === '90,0', 'snaps back to the first place');

    m.destroy();
    ok(!listeners.size, 'destroy detaches');
    const abort = new AbortController();
    const other = make();
    other.drag(el as never, { signal: abort.signal });
    abort.abort();
    ok(!listeners.size, 'signal detaches');
  }
  console.log(`OK: ${passed} checks`);
}
main().catch((e) => {
  console.error(e);
  throw e;
});
