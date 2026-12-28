export interface PinOptions {
  /** Distance from the top of the viewport where the element stays, in px. Default 0. */
  top?: number;
  /** How far the page scrolls while it stays, in px. */
  distance: number;
  /** 0 when the element is pinned, 1 when it is released. */
  onProgress?: (progress: number) => void;
}

/**
 * Holds `element` on screen while the page scrolls, for when `position: sticky` can't.
 * It wraps the element to keep its place. No ancestor may have `transform` or `filter`.
 * Returns the function that removes it.
 */
export function pin(element: HTMLElement, options: PinOptions): () => void {
  if (!element) throw new Error('Invalid element (did querySelector find anything?)');
  const { top = 0, distance, onProgress } = options;
  if (!(distance > 0)) throw new Error(`invalid distance: ${distance}`);
  const box = document.createElement('div');
  box.style.cssText = 'display: flow-root; position: relative';
  element.before(box);
  box.append(element);
  const original = element.getAttribute('style');
  const restore = () => {
    if (original === null) element.removeAttribute('style');
    else element.setAttribute('style', original);
  };
  let x = 0;
  let y = 0;
  let width = 0;
  let last = -1;
  let state = '';
  const set = (styles: Record<string, string>) => {
    for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value);
  };
  const update = () => {
    const rect = box.getBoundingClientRect();
    const passed = top - (rect.top + y);
    const next = passed <= 0 ? 'before' : passed < distance ? 'pinned' : 'after';
    if (next !== state || next === 'pinned') {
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
          if (size === seen) return;
          seen = size;
          measure();
        })
      : undefined;
  watcher?.observe(element);
  measure();
  seen = `${element.offsetWidth}x${element.offsetHeight}`;
  return () => {
    removeEventListener('scroll', update, { capture: true });
    removeEventListener('resize', measure);
    watcher?.disconnect();
    restore();
    box.replaceWith(element);
  };
}
