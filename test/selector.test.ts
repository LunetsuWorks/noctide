import { Noctide, stagger } from '../src/index.js';

let passed = 0;
function ok(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  passed++;
}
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
const cards = [fake(), fake()];
Object.assign(globalThis, { document: { querySelectorAll: (s: string) => (s === '.card' ? cards : []) } });
const make = () => new Noctide({ autoStart: false, reducedMotion: false });
const fade = { to: { opacity: 0 }, duration: 100 };

{
  const m = make();
  m.play({ actor: '.card', ...fade });
  m.update(100);
  ok(
    cards.every((c) => c.css.opacity === '0'),
    'a selector animates every match',
  );
  m.removeActor('.card');
}
{
  const m = make();
  const own = fake();
  cards.forEach((c) => delete c.css.opacity);
  m.actor('.card', own);
  m.play({ actor: '.card', ...fade });
  m.update(100);
  ok(own.css.opacity === '0' && !cards[0]!.css.opacity, 'a registered name wins over the selector');
}
{
  const throws = (actor: string, text: string) => {
    try {
      make().play({ actor, ...fade });
    } catch (error) {
      return (error as Error).message.startsWith(text);
    }
    return false;
  };
  ok(throws('.nothing', 'Nothing matches'), 'an empty selector is an error');
  ok(throws('card', 'Unregistered actor'), 'a plain word stays a name');
  ok((stagger('.card', fade) as { par: unknown[] }).par.length === 2, 'stagger takes a selector');
}

console.log(`selector: ${passed} checks passed`);
