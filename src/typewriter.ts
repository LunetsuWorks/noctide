import { Run } from './run.js';
import type { Layer } from './types.js';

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

/** Splits by grapheme so emoji and accents stay whole. */
export const graphemes = (text: string): string[] =>
  Array.from(new Intl.Segmenter().segment(text), (s) => s.segment);

export class Typewriter extends Run {
  private index = 0;
  private budget = 0;
  private readonly chars: string[];

  constructor(
    text: string,
    private readonly reveal: (index: number) => void,
    private readonly opts: TypeOptions,
    onEnd: (r: Run) => void,
  ) {
    super(opts.layer ?? 'ui', onEnd);
    this.chars = graphemes(text);
  }

  update(dt: number): void {
    if (this.reason) return;
    const step = 1000 / (this.opts.speed ?? 45);
    this.budget += dt;
    while (this.index < this.chars.length) {
      const prev = this.chars[this.index - 1];
      const cost = step + (prev ? ((this.opts.pauses ?? PAUSES)[prev] ?? 0) : 0);
      if (this.budget < cost) return;
      this.budget -= cost;
      this.reveal(this.index);
      this.opts.onChar?.(this.chars[this.index]!, this.index);
      this.index++;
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

export type TextFx = 'wave' | 'shake' | undefined;

/** Strips tags like {shake}...{/} and records the effect of each grapheme. */
export function parseMarkup(raw: string): { text: string; fx: TextFx[] } {
  let text = '';
  const stack: TextFx[] = [];
  const fx: TextFx[] = [];
  for (const part of raw.split(/(\\[{}]|\{(?:wave|shake|\/)\})/)) {
    if (part === '{wave}') stack.push('wave');
    else if (part === '{shake}') stack.push('shake');
    else if (part === '{/}') stack.pop();
    else {
      const plain = part === '\\{' || part === '\\}' ? part[1]! : part;
      text += plain;
      for (const _ of graphemes(plain)) fx.push(stack[stack.length - 1]);
    }
  }
  return { text, fx };
}

// position/top/left work on inline letters without affecting line breaks.
const TEXT_CSS = `
.motide-paused .motide-wave,.motide-paused .motide-shake{animation-play-state:paused!important}
.motide-wave{position:relative;animation:motide-wave 1.2s ease-in-out infinite}
.motide-shake{position:relative;animation:motide-shake .25s steps(2) infinite}
@keyframes motide-wave{0%,100%{top:0}50%{top:-.18em}}
@keyframes motide-shake{0%,100%{top:0;left:0}25%{top:.05em;left:-.05em}75%{top:-.05em;left:.05em}}`;

/** Renders the full text hidden to avoid reflow, plus a copy for screen readers. */
export function mountText(
  box: HTMLElement,
  text: string,
  fx: TextFx[] = [],
): (index: number) => void {
  const doc = box.ownerDocument;
  const full = doc.createElement('span');
  full.textContent = text;
  full.style.cssText =
    'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  const visual = doc.createElement('span');
  visual.setAttribute('aria-hidden', 'true');
  if (fx.some(Boolean) && !doc.getElementById('motide-text-fx')) {
    const style = doc.createElement('style');
    style.id = 'motide-text-fx';
    style.textContent = TEXT_CSS;
    doc.head.appendChild(style);
  }
  const spans = graphemes(text).map((g, i) => {
    const s = doc.createElement('span');
    s.textContent = g;
    s.style.visibility = 'hidden';
    if (fx[i]) {
      s.className = `motide-${fx[i]}`;
      s.style.animationDelay = `${-i * 70}ms`;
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
