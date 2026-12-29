import { parseColor } from './css.js';

/** A string split around its numbers, such as `inset(10% 0)` or a path. */
export interface Shape {
  text: string[];
  units: string[];
  values: number[];
}

const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklab|oklch|lab|lch|color)\([^()]*\)|\btransparent\b/gi;
const NUMBER = /(-?(?:\d*\.)?\d+(?:e[+-]?\d+)?)([a-z%]*)/gi;

// any word standing alone may be a named color, as in '0 0 10px red'
const NAME = /(?<![\w#.-])(?!currentcolor\b)[a-z]+(?![\w(.-])/gi;
const rgba = (color: string, probe: boolean) => {
  const c = parseColor(color, probe);
  return c ? `rgba(${c.join(', ')})` : color;
};

// colors mix premultiplied, so fading from transparent does not go through black
function eachColor({ text, values }: Shape, f: (v: number, a: number) => number): number[] {
  const out = [...values];
  text.forEach((t, i) => {
    if (!t.endsWith('rgba(') || i + 3 >= values.length) return;
    const a = Math.min(1, Math.max(0, values[i + 3]!));
    for (let k = i; k < i + 3; k++) out[k] = f(values[k]!, a);
  });
  return out;
}

/** `null` if there is no number to animate. Colors become rgba(), so they can be mixed. */
export function toShape(source: string): Shape | null {
  const plain = source
    .trim()
    .replace(/\s+/g, ' ')
    // paths may write "10-5" for "10 -5"
    .replace(/(\d)-(?=[\d.])/g, '$1 -')
    .replace(NAME, (name) => rgba(name, true))
    .replace(COLOR, (color) => rgba(color, false));
  const shape: Shape = { text: [], units: [], values: [] };
  let last = 0;
  for (const m of plain.matchAll(NUMBER)) {
    shape.text.push(plain.slice(last, m.index));
    shape.values.push(Number(m[1]));
    shape.units.push(m[2]!);
    last = m.index + m[0].length;
  }
  shape.text.push(plain.slice(last));
  shape.values = eachColor(shape, (v, a) => v * a);
  return shape.values.length ? shape : null;
}

/** Same text around the numbers. A zero may come without a unit. */
export function sameShape(a: Shape, b: Shape): boolean {
  return (
    a.values.length === b.values.length &&
    a.text.every((t, i) => t === b.text[i]) &&
    a.units.every((u, i) => u === b.units[i] || (!u && !a.values[i]) || (!b.units[i] && !b.values[i]))
  );
}

/** What is stored next to the numbers to build the string again. */
export const template = ({ text, units }: Shape): string => JSON.stringify([text, units]);

export function fromTemplate(saved: string, values: number[]): Shape {
  const [text, units] = JSON.parse(saved) as [string[], string[]];
  return { text, units, values };
}

export function join(shape: Shape): string {
  const { text, units } = shape;
  const values = eachColor(shape, (v, a) => (a ? v / a : 0));
  return values.reduce((out, v, i) => {
    // paths allow "10-5", which needs a space once the second number is positive
    const gap = i && !text[i] && !units[i - 1] && v >= 0 ? ' ' : '';
    return out + gap + String(Math.round(v * 10000) / 10000) + units[i] + text[i + 1];
  }, text[0]!);
}
