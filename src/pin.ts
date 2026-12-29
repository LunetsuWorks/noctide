export interface PinOptions {
  /** Distance from the top of the viewport where the element stays, in px. Default 0. */
  top?: number;
  /** How far the page scrolls while it stays, in px. */
  distance: number;
  /** 0 when the element is pinned, 1 when it is released. */
  onProgress?: (progress: number) => void;
  /** Removes the pin when aborted. */
  signal?: AbortSignal;
}

/** The closest ancestor that scrolls on its own; the page itself does not count. */
function scrollerOf(el: HTMLElement): HTMLElement | undefined {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const root = node.ownerDocument;
    if (node === root.body || node === root.documentElement) return;
    if (/auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return;
}

/**
 * Holds `element` on screen while the page scrolls, for when `position: sticky` can't.
 * Inside a container that scrolls on its own it holds the element at `top` of that container.
 * It wraps the element to keep its place. No ancestor may have `transform` or `filter`.
 * Returns the function that removes it.
 */
export function pin(element: HTMLElement, options: PinOptions): () => void {
  if (!element) throw new Error('Invalid element (did querySelector find anything?)');
  const { top = 0, distance, onProgress, signal } = options;
  if (!(distance > 0)) throw new Error(`invalid distance: ${distance}`);
  if (signal?.aborted) return () => {};
  const box = document.createElement('div');
  box.style.cssText = 'display: flow-root; position: relative';
  element.before(box);
  box.append(element);
  // only what pin() sets goes back, so styles written later by animations survive
  const sides = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'];
  const saved = ['box-sizing', 'width', ...sides, 'position', 'top', 'left'].map(
    (name) => [name, element.style.getPropertyValue(name)] as const,
  );
  const restore = () => {
    element.style.removeProperty('margin');
    for (const [name, value] of saved) {
      if (value) element.style.setProperty(name, value);
      else element.style.removeProperty(name);
    }
  };
  let x = 0;
  let y = 0;
  let width = 0;
  let last = -1;
  let state = '';
  let scroller: HTMLElement | undefined;
  const set = (styles: Record<string, string>) => {
    for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value);
  };
  const update = () => {
    const rect = box.getBoundingClientRect();
    let line = top;
    if (scroller) {
      // `sticky` counts from inside the border and the padding of the container
      const edge = scroller.getBoundingClientRect().top + scroller.clientTop;
      line += edge + (parseFloat(getComputedStyle(scroller).paddingTop) || 0);
    }
    const passed = line - (rect.top + y);
    const next = passed <= 0 ? 'before' : passed < distance ? 'pinned' : 'after';
    if (scroller) {
      // the taller box gives `sticky` its room, and the browser keeps it steady while scrolling
      if (!state) set({ position: 'sticky', top: `${top}px` });
      state = next;
    } else if (next !== state || next === 'pinned') {
      if (next !== state) restore();
      state = next;
      if (next !== 'before') {
        set({ 'box-sizing': 'border-box', width: `${width}px`, margin: '0' });
        if (next === 'pinned') set({ position: 'fixed', top: `${top}px`, left: `${rect.left + x}px` });
        else set({ position: 'absolute', top: `${y + distance}px`, left: `${x}px` });
      }
    }
    const progress = Math.min(1, Math.max(0, passed / distance));
    if (progress !== last) onProgress?.((last = progress));
  };
  const measure = () => {
    restore();
    state = '';
    box.style.height = '';
    const outer = box.getBoundingClientRect();
    const inner = element.getBoundingClientRect();
    x = inner.left - outer.left;
    y = inner.top - outer.top;
    width = inner.width;
    box.style.height = `${outer.height + distance}px`;
    scroller = scrollerOf(box);
    update();
  };
  // capture also hears containers that scroll on their own
  addEventListener('scroll', update, { capture: true, passive: true });
  addEventListener('resize', measure);
  let seen = `${element.offsetWidth}x${element.offsetHeight}`;
  const watcher =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          const size = `${element.offsetWidth}x${element.offsetHeight}`;
          // something else changed height, so the element may have moved
          if (size === seen) return update();
          seen = size;
          measure();
        })
      : undefined;
  watcher?.observe(element);
  if (document.body) watcher?.observe(document.body);
  measure();
  seen = `${element.offsetWidth}x${element.offsetHeight}`;
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    signal?.removeEventListener('abort', remove);
    removeEventListener('scroll', update, { capture: true });
    removeEventListener('resize', measure);
    watcher?.disconnect();
    restore();
    box.replaceWith(element);
  };
  signal?.addEventListener('abort', remove);
  return remove;
}
