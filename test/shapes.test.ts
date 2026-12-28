import { Noctide } from '../src/index.js';
import { motionPath, type Measurable } from '../src/path.js';
import { morph } from '../src/morph.js';

let passed = 0;
function ok(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  passed++;
}
const make = () => new Noctide({ autoStart: false, reducedMotion: false });
const polyline = (...points: [number, number][]): Measurable => {
  const sizes = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i]![0], p[1] - points[i]![1]));
  return {
    getTotalLength: () => sizes.reduce((a, b) => a + b, 0),
    getPointAtLength(length) {
      let i = 0;
      while (i < sizes.length - 1 && length > sizes[i]!) length -= sizes[i++]!;
      const [a, b] = [points[i]!, points[i + 1]!];
      const t = Math.min(1, length / sizes[i]!);
      return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t };
    },
  };
};

{
  const m = make();
  m.actor('a');
  const path = polyline([10, 10], [110, 10], [110, 110]);
  m.play(motionPath('a', path, { duration: 200, ease: 'linear', rotate: true }));
  m.update(50);
  ok(m.get('a', 'x') === 50 && m.get('a', 'y') === 0 && m.get('a', 'rotate') === 0, 'along the first side');
  m.update(150);
  ok(m.get('a', 'x') === 100 && m.get('a', 'y') === 100 && m.get('a', 'rotate') === 90, 'ends facing down');
}
{
  const square = polyline([0, 0], [10, 0], [10, 10], [0, 10], [0, 0]);
  // the same square, drawn the other way round from another corner
  const other = polyline([10, 10], [10, 0], [0, 0], [0, 10], [10, 10]);
  const [a, b] = morph(square, other, { points: 8 });
  ok(a === b && a.startsWith('M0 0L5 0') && a.endsWith('Z'), 'points are matched up');
  const [c] = morph(square, other, { points: 5, closed: false });
  ok(!c.endsWith('Z'), 'open outline');
}
{
  const css: Record<string, string> = { height: '0px' };
  const el = {
    nodeType: 1,
    style: {
      setProperty: (k: string, v: string) => void (css[k] = v),
      removeProperty: (k: string) => void delete css[k],
      getPropertyValue: (k: string) => css[k] ?? '',
    },
  };
  (globalThis as unknown as Record<string, unknown>).CSS = { supports: () => true };
  (globalThis as unknown as Record<string, unknown>).getComputedStyle = () => ({
    getPropertyValue: (k: string) => (k === 'height' ? (css.height === 'auto' ? '80px' : (css.height ?? '80px')) : ''),
  });
  const m = make();
  m.play({ actor: el, to: { height: 'auto' }, duration: 100, ease: 'linear' });
  m.update(50);
  ok(css.height === '40px', 'halfway to the measured size');
  m.update(50);
  ok(css.height === 'auto', 'then the layout takes over');
  m.play({ actor: el, to: { height: '0px' }, duration: 100, ease: 'linear' });
  m.update(50);
  ok(css.height === '40px', 'and it closes from the real size');
}

console.log(`shapes: ${passed} checks passed`);
