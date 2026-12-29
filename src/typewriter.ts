import type { Noctide } from './engine.js';
import { Run } from './run.js';
import { graphemes } from './split.js';
import type { Layer } from './types.js';

export { graphemes };

export interface TypeOptions {
  /** Characters per second. */
  speed?: number;
  /** Extra pause (ms) after punctuation. */
  pauses?: Record<string, number>;
  layer?: Layer;
  onChar?: (char: string, index: number) => void;
}

const PAUSES: Record<string, number> = {
  '.': 260,
  '!': 260,
  '?': 260,
  '…': 420,
  ',': 110,
  ';': 160,
  ':': 160,
  '—': 160,
};

export class Typewriter extends Run {
  private index = 0;
  private budget = 0;
  private readonly chars: string[];

  constructor(
    text: string,
    private readonly reveal: (index: number) => void,
    private readonly opts: TypeOptions,
    onEnd: (r: Run) => void,
    private readonly instant = false,
  ) {
    super(opts.layer ?? 'ui', onEnd);
    if (opts.speed !== undefined && !(opts.speed > 0)) throw new RangeError('typewrite: speed must be above 0');
    this.chars = graphemes(text);
  }

  update(dt: number): void {
    if (this.reason) return;
    if (this.instant) {
      while (this.index < this.chars.length) this.reveal(this.index++);
      return this.end('completed');
    }
    const step = 1000 / (this.opts.speed ?? 45);
    this.budget += dt;
    while (this.index < this.chars.length) {
      const prev = this.chars[this.index - 1];
      const cost = step + (prev ? ((this.opts.pauses ?? PAUSES)[prev] ?? 0) : 0);
      if (this.budget < cost) return;
      this.budget -= cost;
      const index = this.index++;
      this.reveal(index);
      // counted first, so a skip() in here does not reveal it again
      this.opts.onChar?.(this.chars[index]!, index);
      if (this.reason) return;
    }
    this.end('completed');
  }

  skip(): void {
    if (this.reason) return;
    while (this.index < this.chars.length) this.reveal(this.index++);
    this.end('skipped');
  }
}

/** Turns tags like {wave}...{/} into a class name for each grapheme inside. */
export function parseMarkup(raw: string): { text: string; fx: (string | undefined)[] } {
  let text = '';
  const stack: string[] = [];
  const fx: (string | undefined)[] = [];
  for (const part of raw.split(/(\\[{}]|\{(?:[a-z][\w-]*|\/)\})/i)) {
    if (part === '{/}') stack.pop();
    else if (/^\{[a-z][\w-]*\}$/i.test(part)) stack.push(part.slice(1, -1));
    else {
      const plain = part === '\\{' || part === '\\}' ? part[1]! : part;
      text += plain;
      for (const _ of graphemes(plain)) fx.push(stack[stack.length - 1]);
    }
  }
  return { text, fx };
}

/** Renders the full text hidden to avoid reflow, plus a copy for screen readers. */
export function mountText(box: HTMLElement, text: string, fx: (string | undefined)[] = []): (index: number) => void {
  const doc = box.ownerDocument;
  const full = doc.createElement('span');
  full.textContent = text;
  full.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  const visual = doc.createElement('span');
  visual.setAttribute('aria-hidden', 'true');
  const spans = graphemes(text).map((g, i) => {
    const s = doc.createElement('span');
    s.textContent = g;
    s.style.visibility = 'hidden';
    if (fx[i]) {
      s.className = fx[i]!;
      s.style.setProperty('--i', String(i));
    }
    visual.appendChild(s);
    return s;
  });
  box.replaceChildren(full, visual);
  return (i) => {
    const s = spans[i];
    if (s) s.style.visibility = 'visible';
  };
}

/**
 * Reveals text one character at a time, in an element or through a callback.
 * `{name}...{/}` adds the class `name` to those characters, to be styled with your own CSS.
 * The element gets `noctide-paused` while its layer is paused.
 */
export function typewrite(
  noctide: Noctide,
  box: HTMLElement | ((index: number) => void),
  text: string,
  opts: TypeOptions = {},
): Typewriter {
  const marked = parseMarkup(text);
  const reveal = typeof box === 'function' ? box : mountText(box, marked.text, noctide.reducedMotion ? [] : marked.fx);
  const run = noctide.adopt(box, (onEnd) => new Typewriter(marked.text, reveal, opts, onEnd, noctide.reducedMotion));
  if (typeof box !== 'function') {
    noctide.follow(box, () => {
      if (box.isConnected === false) return false;
      box.classList?.toggle('noctide-paused', noctide.speed[run.layer] === 0);
      return true;
    });
  }
  return run;
}
