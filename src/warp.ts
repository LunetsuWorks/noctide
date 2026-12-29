import type { StyleTarget } from './types.js';

/** Undoes, on the children and corners, the stretching of an element that `flip` scales. */
export interface Warp {
  /** Resting scale of the element. */
  rest: { x: number; y: number };
  /** Each child with its centre, in px from the top left corner of the element. */
  kids: { el: StyleTarget; x: number; y: number }[];
  /** Half of the layout size. */
  half: { x: number; y: number };
  /** Corner radii in px, and the inline value they had. */
  radius?: { name: string; x: number; y: number; inline: string }[];
}

export interface Counter {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
}

const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((c) => `border-${c}-radius`);

export function measureWarp(el: Element, box: DOMRect, scale: { x: number; y: number }, rest: Warp['rest']): Warp {
  const width = (el as HTMLElement).offsetWidth ?? box.width / scale.x;
  const height = (el as HTMLElement).offsetHeight ?? box.height / scale.y;
  const kids: Warp['kids'] = [];
  for (const kid of Array.from(el.children ?? [])) {
    if (!('style' in kid)) continue;
    const r = kid.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    kids.push({
      el: kid as unknown as StyleTarget,
      x: (r.left + r.width / 2 - box.left) / scale.x,
      y: (r.top + r.height / 2 - box.top) / scale.y,
    });
  }
  const radius: NonNullable<Warp['radius']> = [];
  if (typeof getComputedStyle === 'function' && (el as { nodeType?: number }).nodeType === 1) {
    const style = getComputedStyle(el);
    for (const name of CORNERS) {
      const value = style.getPropertyValue(name);
      // one or two values, in px or in % of the size
      const parts = value.split(' ');
      if (!parts.every((p) => /^[\d.]+(px|%)$/.test(p))) continue;
      const read = (p: string, size: number) => (p.endsWith('%') ? (parseFloat(p) / 100) * size : parseFloat(p));
      const x = read(parts[0]!, width);
      const y = read(parts[1] ?? parts[0]!, height);
      if (x || y) radius.push({ name, x, y, inline: (el as HTMLElement).style.getPropertyValue(name) });
    }
  }
  return { rest, kids, half: { x: width / 2, y: height / 2 }, ...(radius.length && { radius }) };
}

/** What keeps a child in place and undistorted while its parent is scaled by `sx` and `sy`. */
export const counter = (kid: { x: number; y: number }, sx: number, sy: number): Counter => ({
  x: kid.x * (1 / sx - 1),
  y: kid.y * (1 / sy - 1),
  scaleX: 1 / sx,
  scaleY: 1 / sy,
});
