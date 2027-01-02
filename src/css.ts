import type { Prop, Props, StyleTarget } from './types.js';

const FILTERS = ['blur', 'brightness', 'contrast', 'saturate', 'grayscale', 'sepia'];

/** CSS property written for each native prop. */
export const isOffset = (prop: string): boolean => /^[xyz](%$|:)/.test(prop);
export const isLength = (unit: string): boolean => UNITS.has(unit) && !['deg', 'rad', 'turn', 's', 'ms'].includes(unit);

export function cssName(prop: Prop): string {
  if (prop.startsWith('--')) return prop;
  if (['x', 'y', 'z'].includes(prop) || isOffset(prop)) return 'translate';
  if (['rotateX', 'rotateY', 'skewX', 'skewY'].includes(prop)) return 'transform';
  if (prop.startsWith('scale')) return 'scale';
  return FILTERS.includes(prop) ? 'filter' : prop;
}

export const toKebab = (key: string): string => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const LEN = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/;
const UNITS = new Set([
  'px',
  '%',
  'em',
  'rem',
  'vw',
  'vh',
  'vmin',
  'vmax',
  'svw',
  'svh',
  'lvw',
  'lvh',
  'dvw',
  'dvh',
  'ch',
  'ex',
  'pt',
  'pc',
  'cm',
  'mm',
  'in',
  'deg',
  'rad',
  'turn',
  's',
  'ms',
]);
export const knownUnit = (u: string): boolean => UNITS.has(u);

/** [r, g, b] in 0..255, alpha in 0..1. */
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const hue = (h: string) =>
  parseFloat(h) * (h.endsWith('turn') ? 360 : h.endsWith('grad') ? 0.9 : h.endsWith('rad') ? 180 / Math.PI : 1);

function hslToRgb(h: number, s: number, l: number): number[] {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return [f(0), f(8), f(4)];
}

const srgb = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) * 255;

/** OKLab to sRGB, 0..255 and possibly out of range. */
function oklabToRgb(L: number, a: number, b: number): number[] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    srgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    srgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    srgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** CIE Lab (D50 white) to sRGB. */
function labToRgb(L: number, a: number, b: number): number[] {
  const fy = (L + 16) / 116;
  const inverse = (f: number) => (f ** 3 > 216 / 24389 ? f ** 3 : (116 * f - 16) / (24389 / 27));
  const x = inverse(fy + a / 500) * 0.96429567;
  const y = inverse(fy);
  const z = inverse(fy - b / 200) * 0.8251046;
  return [
    srgb(3.1338561 * x - 1.6168667 * y - 0.4906146 * z),
    srgb(-0.9787684 * x + 1.9161415 * y + 0.033454 * z),
    srgb(0.0719453 * x - 0.2289914 * y + 1.4052427 * z),
  ];
}

function canvasColor(text: string): string | null {
  if (typeof document === 'undefined') return null;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return null;
  // Canvas ignores invalid colors, so probe from two different starting values.
  ctx.fillStyle = '#010203';
  ctx.fillStyle = text;
  const a = ctx.fillStyle;
  ctx.fillStyle = '#040506';
  ctx.fillStyle = text;
  const b = ctx.fillStyle;
  return a === b ? a : null;
}

/** Display P3 to sRGB. Colors outside sRGB are clipped later. */
function p3ToRgb(rgb: number[]): number[] {
  const [r = NaN, g = NaN, b = NaN] = rgb.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  const encode = (x: number) => 255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);
  return [
    1.2249401 * r - 0.2249404 * g,
    -0.0420569 * r + 1.0420571 * g,
    -0.0196376 * r - 0.0786361 * g + 1.0982735 * b,
  ].map(encode);
}

/** The number the browser uses for an SVG attribute that is not written, such as 1 for `fill-opacity`. */
export function presentation(el: Element, name: string): string | undefined {
  if (typeof getComputedStyle !== 'function' || el.nodeType !== 1) return;
  return /^(-?(?:\d*\.)?\d+)(?:px)?$/.exec(getComputedStyle(el).getPropertyValue(name).trim())?.[1];
}

/** Hex, rgb(), hsl(), lab(), lch(), oklab(), oklch(), color(srgb ...), transparent and, in browsers, named colors. */
export function parseColor(text: string, probe = true): number[] | null {
  const t = text.trim().toLowerCase();
  if (t === 'transparent') return [0, 0, 0, 0];
  const hex = /^#([0-9a-f]+)$/.exec(t);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const v = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [v(0), v(2), v(4), h.length === 8 ? v(6) / 255 : 1];
  }
  const fn = /^(rgba?|hsla?|oklab|oklch|lab|lch|color)\((.*)\)$/.exec(t);
  if (fn) {
    const parts = fn[2]!.split(/[\s,/]+/).filter(Boolean);
    const pct = (p: string, full: number) =>
      p === 'none' ? 0 : p.endsWith('%') ? (parseFloat(p) / 100) * full : parseFloat(p);
    let rgb: number[], alpha: string | undefined;
    if (fn[1]!.startsWith('rgb')) {
      rgb = parts.slice(0, 3).map((p) => pct(p, 255));
      alpha = parts[3];
    } else if (fn[1]!.startsWith('hsl')) {
      const deg = parts[0] === 'none' ? 0 : hue(parts[0] ?? '');
      rgb = hslToRgb(((deg % 360) + 360) % 360, pct(parts[1] ?? '', 1), pct(parts[2] ?? '', 1));
      alpha = parts[3];
    } else if (fn[1] !== 'color') {
      const ok = fn[1]!.startsWith('ok');
      const read = (i: number, full: number) => (parts[i] === 'none' ? 0 : pct(parts[i] ?? '', full));
      const L = read(0, ok ? 1 : 100);
      if (fn[1]!.endsWith('ch')) {
        const c = read(1, ok ? 0.4 : 150);
        const h = ((parts[2] === 'none' ? 0 : hue(parts[2] ?? '')) * Math.PI) / 180;
        rgb = (ok ? oklabToRgb : labToRgb)(L, c * Math.cos(h), c * Math.sin(h));
      } else {
        rgb = (ok ? oklabToRgb : labToRgb)(L, read(1, ok ? 0.4 : 125), read(2, ok ? 0.4 : 125));
      }
      alpha = parts[3];
    } else {
      if (parts[0] !== 'srgb' && parts[0] !== 'display-p3') return null;
      rgb = parts.slice(1, 4).map((p) => pct(p, 1) * 255);
      if (parts[0] === 'display-p3') rgb = p3ToRgb(rgb);
      alpha = parts[4];
    }
    const a = alpha === undefined ? 1 : pct(alpha, 1);
    if (rgb.length !== 3 || ![...rgb, a].every(Number.isFinite)) return null;
    return [...rgb.map((v) => clamp(v, 0, 255)), clamp(a, 0, 1)];
  }
  const viaCanvas = probe ? canvasColor(t) : null;
  return viaCanvas ? parseColor(viaCanvas, false) : null;
}

/** Premultiplied alpha avoids muddy grays when fading from transparent. */
export const premultiply = (c: number[]): number[] => [c[0]! * c[3]!, c[1]! * c[3]!, c[2]! * c[3]!, c[3]!];

export function colorString(ch: number[]): string {
  const a = clamp(ch[3] ?? 1, 0, 1);
  const f = (v: number | undefined) => (a > 0 ? clamp(Math.round((v ?? 0) / a), 0, 255) : 0);
  return `rgba(${f(ch[0])}, ${f(ch[1])}, ${f(ch[2])}, ${Math.round(a * 1000) / 1000})`;
}

export type Parsed = { kind: 'len'; n: number; unit?: string } | { kind: 'color'; ch: number[] };

/** Number, length or color. `null` if unrecognized. */
export function parseValue(v: unknown): Parsed | null {
  if (typeof v === 'number') return Number.isFinite(v) ? { kind: 'len', n: v } : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  const m = LEN.exec(t);
  if (m) return m[2] ? { kind: 'len', n: Number(m[1]), unit: m[2] } : { kind: 'len', n: Number(m[1]) };
  const c = parseColor(t);
  return c ? { kind: 'color', ch: premultiply(c) } : null;
}

const MANAGED = new Set(['transform', 'translate', 'rotate', 'scale', 'filter', 'opacity']);

/** `null` if the name is valid, otherwise the reason. */
export function checkProp(name: string): string | null {
  if (!/^-?[a-z][a-z-]*$/.test(name)) return 'Invalid property name';
  if (MANAGED.has(name))
    return `"${name}" is managed by Noctide: use x, y, rotate, scale, opacity, blur... or a wrapper`;
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && !CSS.supports(name, 'initial')) {
    return 'Unknown CSS property';
  }
  return null;
}

/** Whether the browser takes this text for the property. Variables take any. */
export const isValue = (name: string, value: string): boolean =>
  name.startsWith('--') ||
  (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports(name, value));

function computed(el: StyleTarget, name: string): string | undefined {
  if (typeof getComputedStyle !== 'function' || (el as { nodeType?: number }).nodeType !== 1) return undefined;
  return getComputedStyle(el as unknown as Element)
    .getPropertyValue(name)
    .trim();
}

/** `null`: the current value can't be preserved. `{}`: nothing to read. */
export function readCss(el: StyleTarget, name: string): Props | null {
  const value = computed(el, name);
  if (!value || value === 'none') return {};
  if (name.startsWith('--')) {
    const v = Number(value);
    return Number.isFinite(v) ? { [name]: v } : null;
  }
  const parts = value.split(/\s+/);
  const num = (text: string, unit = ''): number => {
    if (!text.endsWith(unit)) return NaN;
    const raw = text.slice(0, text.length - unit.length);
    return raw === '' ? NaN : Number(raw);
  };
  if (name === 'translate') {
    const out: Props = {};
    for (const [i, key] of (['x', 'y'] as const).entries()) {
      const part = parts[i] ?? '0px';
      const pct = part.endsWith('%');
      out[key] = pct ? 0 : num(part, 'px');
      if (pct) out[`${key}%`] = num(part, '%');
    }
    if (parts[2]) out.z = num(parts[2], 'px');
    return Object.values(out).every(Number.isFinite) ? out : null;
  }
  // a computed transform is a matrix, which cannot be split back into angles
  if (name === 'transform') return null;
  if (name === 'scale') {
    const [x = 1, y = x, z = 1] = parts.map((p) => num(p));
    if (!Number.isFinite(x) || !Number.isFinite(y) || z !== 1) return null;
    return x === y ? { scale: x } : { scaleX: x, scaleY: y };
  }
  if (name === 'rotate') {
    const deg = parts.length === 1 ? num(value, 'deg') : NaN;
    return Number.isFinite(deg) ? { rotate: deg } : null;
  }
  if (name === 'opacity') return { opacity: Number(value) };
  const out: Props = {};
  for (const part of value.match(/[a-z-]+\([^()]*(\([^()]*\))?[^()]*\)/g) ?? []) {
    const fn = part.slice(0, part.indexOf('('));
    const v = num(part.slice(fn.length + 1, -1), fn === 'blur' ? 'px' : '');
    if (!FILTERS.includes(fn) || !Number.isFinite(v)) return null;
    out[fn as Prop] = v;
  }
  return out;
}

/** `undefined`: nothing to read. `null`: not a length (auto, calc...). */
export function readLenCss(el: StyleTarget, name: string): { n: number; unit: string } | null | undefined {
  const v = computed(el, name);
  if (!v) return undefined;
  const m = LEN.exec(v.toLowerCase());
  return m ? { n: Number(m[1]), unit: m[2]! } : null;
}

/** Premultiplied. */
export function readColorCss(el: StyleTarget, name: string): number[] | null | undefined {
  const v = computed(el, name);
  if (!v) return undefined;
  const c = parseColor(v);
  return c ? premultiply(c) : null;
}

/** Pixels per 1 `unit`, measured on the element since % depends on the parent. */
function pxPer(el: StyleTarget, name: string, unit: string, inline: string | undefined): number | null {
  if (unit === 'px') return 1;
  const style = el.style as StyleTarget['style'] & { getPropertyValue?: (n: string) => string };
  // max-width: 50% stays a percentage when computed, so a size is measured on width or height
  const probe = name.replace(/^(min|max)-(?=width$|height$)/, '');
  // whatever would hold the probed value back is lifted while measuring
  const lifted: [string, string][] = [['transition-property', 'none']];
  if (probe === 'width' || probe === 'height') {
    lifted.push([`min-${probe}`, '0px'], [`max-${probe}`, 'none']);
    lifted.push(['flex-grow', '0'], ['flex-shrink', '0'], ['flex-basis', 'auto']);
  }
  const read = (n: string) => style.getPropertyValue?.(n) ?? '';
  const write = (n: string, value: string) => (value ? style.setProperty(n, value) : style.removeProperty(n));
  const saved = lifted.map(([n]) => [n, read(n)] as const);
  const prev = probe === name ? (inline ?? read(name)) : read(probe);
  for (const [n, value] of lifted) write(n, value);
  write(probe, `100${unit}`);
  const got = computed(el, probe) ?? '';
  write(probe, prev);
  for (const [n, value] of saved.slice(1)) write(n, value);
  // settle the old value before transitions come back, or one would start from the probe
  computed(el, probe);
  write(...(saved[0] as [string, string]));
  const m = LEN.exec(got.toLowerCase());
  const px = m && m[2] === 'px' ? Number(m[1]) : 0;
  return px ? px / 100 : null;
}

/** `null` if the conversion fails. */
export function convertUnit(
  el: StyleTarget,
  name: string,
  v: number,
  from: string,
  to: string,
  inline?: string,
): number | null {
  if (from === to) return v;
  const a = pxPer(el, name, from, inline),
    b = pxPer(el, name, to, inline);
  return a && b ? (v * a) / b : null;
}
