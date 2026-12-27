import { Noctide, stagger, bind, splitText } from '../src/index.js';

let passed = 0;
function ok(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  passed++;
}

const cue = stagger(['a', 'b', 'c'], { to: { x: 1 }, delay: 10 }, 20) as { par: { delay: number }[] };
ok(cue.par.map((c) => c.delay).join() === '10,30,50', 'stagger adds a delay per target');

const plain = stagger(['a', 'b'], { to: { x: 1 } }) as { par: { delay: number }[] };
ok(plain.par[1]!.delay === 80, 'the default gap is 80 ms');

const n = new Noctide({ autoStart: false, reducedMotion: false });
const camera = { zoom: 1 };
bind(n, 'camera', camera, ['zoom']);
n.play({ actor: 'camera', to: { '--zoom': 3 }, duration: 100, ease: 'linear' });
n.update(50);
ok(Math.abs(camera.zoom - 2) < 0.01, 'bind animates a plain object');
n.update(60);
ok(camera.zoom === 3, 'and ends on the target');

let time = 0;
const stop = n.onFrame((dt) => (time += dt));
n.update(16);
n.speed.scene = 0;
n.update(16);
ok(time === 16, 'onFrame pauses with its layer');
n.speed.scene = 1;
stop();
n.update(16);
ok(time === 16, 'and stops');

n.defineFx('float', () => ({ y: 1 }));
n.play({ fx: 'float', actor: 'camera' });
n.update(100);
n.play({ actor: 'camera', to: { opacity: 0.5 } });
ok(Object.keys(camera).join() === 'zoom', 'bind ignores CSS properties');

// just enough DOM for splitText
class Fake {
  childNodes: Fake[] = [];
  parentNode: Fake | null = null;
  nodeType = 1;
  style: Record<string, string> = {};
  attributes: Record<string, string> = {};
  data = '';
  offsetTop = 0;
  offsetHeight = 0;
  ownerDocument = {
    createElement: () => new Fake(),
    createTextNode: (data: string) => text(data),
  };
  get textContent(): string {
    return this.data + this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(value: string) {
    this.childNodes = [];
    this.appendChild(text(value));
  }
  getAttribute(name: string) {
    return this.attributes[name] ?? null;
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  removeAttribute(name: string) {
    delete this.attributes[name];
  }
  appendChild(node: Fake) {
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }
  insertBefore(node: Fake, next: Fake) {
    node.parentNode = this;
    this.childNodes.splice(this.childNodes.indexOf(next), 0, node);
  }
  removeChild(node: Fake) {
    this.childNodes.splice(this.childNodes.indexOf(node), 1);
  }
}
function text(data: string): Fake {
  const node: Fake = new Fake();
  node.nodeType = 3;
  node.data = data;
  return node;
}

const title = new Fake();
const bold = new Fake();
const first = title.appendChild(text('Hi '));
title.appendChild(bold).appendChild(text('you'));
const split = splitText(title as unknown as HTMLElement);
ok(split.words.length === 2 && split.chars.length === 5, 'splitText wraps words and characters');
ok(title.childNodes.includes(bold) && title.attributes['aria-label'] === 'Hi you', 'keeps tags and labels the text');
ok(split.lines().length === 1, 'hidden words stay on one line');
split.revert();
ok(title.childNodes[0] === first && bold.textContent === 'you', 'revert puts the text back');
ok(!('aria-label' in title.attributes), 'and removes the label');

console.log(`extras: ${passed} checks passed`);
