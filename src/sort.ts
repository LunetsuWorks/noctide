import type { Noctide } from './engine.js';
import type { SpringConfig } from './spring.js';

export interface SortOptions {
  /** How the items move. Default true (the default spring). */
  spring?: boolean | SpringConfig;
  onStart?: (item: HTMLElement) => void;
  /** Runs on release, when the item ended in another position. */
  onSort?: (change: { item: HTMLElement; from: number; to: number }) => void;
}

/**
 * Lets the children of `list` be dragged into a new order, moving them in the DOM.
 * The list needs `position: relative`. Call it again after adding items.
 * Returns the function that stops it.
 */
export function sortable(noctide: Noctide, list: HTMLElement, opts: SortOptions = {}): () => void {
  const spring = opts.spring ?? true;
  const items = () => Array.from(list.children) as HTMLElement[];
  const stops = items().map((item) => {
    let from = 0;
    /** The item just swapped with: items of other sizes would swap back right away. */
    let last: HTMLElement | undefined;
    const stop = noctide.drag(item, {
      onStart: () => {
        from = items().indexOf(item);
        last = undefined;
        item.style.setProperty('z-index', '1');
        opts.onStart?.(item);
      },
      onMove: ({ x, y }) => {
        const all = items();
        const own = all.indexOf(item);
        // layout boxes ignore transforms, so items still moving don't make the order flicker
        const cx = item.offsetLeft + x + item.offsetWidth / 2;
        const cy = item.offsetTop + y + item.offsetHeight / 2;
        const over = all.findIndex(
          (o) =>
            o !== item &&
            cx > o.offsetLeft &&
            cx < o.offsetLeft + o.offsetWidth &&
            cy > o.offsetTop &&
            cy < o.offsetTop + o.offsetHeight,
        );
        const target = all[over];
        if (target === last) return;
        last = target;
        if (!target) return;
        // the others move around the dragged one, which keeps its pointer capture
        noctide.flip(
          all.filter((o) => o !== item),
          () => {
            const next = item.nextSibling;
            if (over > own) for (const o of all.slice(own + 1, over + 1)) list.insertBefore(o, item);
            else for (const o of all.slice(over, own)) list.insertBefore(o, next);
          },
          { spring, scale: false },
        );
      },
      onEnd: () => {
        const to = items().indexOf(item);
        const run = noctide.play({ actor: item, to: { x: 0, y: 0 }, ...(spring && { spring }) }, { layer: 'ui' });
        void run.finished.then((reason) => {
          if (reason === 'completed' || reason === 'skipped') item.style.removeProperty('z-index');
        });
        if (to !== from) opts.onSort?.({ item, from, to });
      },
    });
    return stop;
  });
  return () => {
    for (const stop of stops) stop();
  };
}
