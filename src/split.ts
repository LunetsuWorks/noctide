/** Splits by grapheme so emoji and accents stay whole. Older browsers split by code point. */
export const graphemes = (text: string): string[] =>
  Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(text), (s) => s.segment) : Array.from(text);

export interface Split {
  words: HTMLElement[];
  chars: HTMLElement[];
  /** The words grouped by the line they are on now. Call again after the width changes. */
  lines(): HTMLElement[][];
  /** Puts the original text nodes back. */
  revert(): void;
}

/**
 * Wraps each word and character in its own inline block, keeping the tags inside the element.
 * The element gets an `aria-label` with the full text and the pieces are hidden from screen
 * readers, so use it on headings and short text, not around links or buttons.
 * Call `revert()` before splitting the same element again.
 */
export function splitText(el: HTMLElement): Split {
  const doc = el.ownerDocument;
  const words: HTMLElement[] = [];
  const chars: HTMLElement[] = [];
  const undo: (() => void)[] = [];
  const label = el.getAttribute('aria-label');
  const block = (text?: string) => {
    const span = doc.createElement('span');
    span.style.display = 'inline-block';
    if (text !== undefined) span.textContent = text;
    return span;
  };

  const texts: Text[] = [];
  const visit = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) texts.push(child as Text);
      else visit(child);
    }
  };
  visit(el);
  el.setAttribute('aria-label', label ?? (el.textContent ?? '').replace(/\s+/g, ' ').trim());

  for (const node of texts) {
    const added = (node.data.match(/\s+|\S+/g) ?? []).map((part) => {
      if (/^\s/.test(part)) return doc.createTextNode(part);
      const word = block();
      word.setAttribute('aria-hidden', 'true');
      word.style.whiteSpace = 'nowrap';
      for (const g of graphemes(part)) chars.push(word.appendChild(block(g)));
      words.push(word);
      return word;
    });
    if (!added.length) continue;
    const parent = node.parentNode!;
    for (const piece of added) parent.insertBefore(piece, node);
    parent.removeChild(node);
    undo.push(() => {
      parent.insertBefore(node, added[0]!);
      for (const piece of added) parent.removeChild(piece);
    });
  }

  return {
    words,
    chars,
    lines() {
      const lines: HTMLElement[][] = [];
      let top = NaN;
      for (const word of words) {
        // offsetTop ignores transforms, so words that are still animating stay on their line
        if (!(Math.abs(word.offsetTop - top) < Math.max(1, word.offsetHeight / 2))) {
          top = word.offsetTop;
          lines.push([]);
        }
        lines[lines.length - 1]!.push(word);
      }
      return lines;
    },
    revert() {
      for (const restore of undo.splice(0)) restore();
      if (label === null) el.removeAttribute('aria-label');
      else el.setAttribute('aria-label', label);
    },
  };
}
