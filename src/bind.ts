import type { Noctide } from './engine.js';
import { template, toShape } from './shape.js';
import type { Props } from './types.js';

/**
 * Lets Noctide animate the values of a plain object, or the attributes of an SVG element.
 * Registers the actor `id`. Values are numbers or strings with numbers, such as colors and paths.
 */
export function bind(noctide: Noctide, id: string, target: object, names: readonly string[]): void {
  const element = 'setAttribute' in target ? (target as Element) : null;
  const values = target as Record<string, number | string>;
  const initial: Props = {};
  const shapes: Record<string, string> = {};
  const text = new Set<string>();
  const missing = new Set(element ? names.filter((name) => element.getAttribute(name) === null) : []);
  for (const name of names) {
    const raw: unknown = element ? (element.getAttribute(name) ?? 0) : values[name];
    const number = typeof raw === 'string' && !raw.trim() ? NaN : Number(raw);
    if (Number.isFinite(number)) {
      if (!missing.has(name)) initial[`--${name}`] = number;
      if (typeof raw === 'string' && !element) text.add(name);
      continue;
    }
    const shape = typeof raw === 'string' ? toShape(raw) : null;
    if (!shape) throw new TypeError(`bind: "${name}" has no number to animate`);
    text.add(name);
    shapes[`--${name}`] = template(shape);
    shape.values.forEach((v, i) => (initial[`--${name}~${i}`] = v));
  }
  const style = {
    setProperty(property: string, value: string) {
      // effects and props like x or opacity are CSS, not values of the target
      const name = property.slice(2);
      if (!property.startsWith('--') || !names.includes(name)) return;
      if (element) element.setAttribute(name, value);
      else values[name] = text.has(name) ? value : Number(value);
    },
    getPropertyValue(property: string): string {
      const name = property.slice(2);
      if (!property.startsWith('--') || !names.includes(name)) return '';
      return String(element ? (element.getAttribute(name) ?? '') : values[name]);
    },
    removeProperty(property: string) {
      const name = property.slice(2);
      if (property.startsWith('--') && missing.has(name)) element!.removeAttribute(name);
    },
  };
  noctide.actor(id, { style, bound: new Set(names), shapes } as unknown as HTMLElement, initial);
}
