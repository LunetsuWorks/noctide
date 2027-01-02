import type { Ease } from './ease.js';
import type { SpringConfig } from './spring.js';

export const DEFAULTS = {
  x: 0,
  y: 0,
  z: 0,
  rotate: 0,
  rotateX: 0,
  rotateY: 0,
  skewX: 0,
  skewY: 0,
  scale: 1,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  blur: 0,
  brightness: 1,
  contrast: 1,
  saturate: 1,
  grayscale: 0,
  sepia: 0,
};

export type NativeProp = keyof typeof DEFAULTS;
/** Native prop, numeric CSS variable or any CSS property. */
export type Prop = NativeProp | `--${string}` | (string & {});
export type Props = Partial<Record<Prop, number>>;
export type Layer = 'scene' | 'ui';

export interface FxParams {
  [k: string]: number;
}
/** Added at render time; never changes base state. */
export interface Offset {
  x?: number;
  y?: number;
  rotate?: number;
  scale?: number;
}
/** Must be a pure function of time and params. */
export type Fx = (ms: number, params: FxParams) => Offset;

export type CssValue = number | string;
type Numeric = { [P in NativeProp]?: number };
/** A change from the starting value, such as '+=50', '-=10' or '*=2'. */
export type Relative = `${'+' | '-' | '*'}=${number}`;
/** A value worked out for each target: `(i) => i * 20`. */
export type PerTarget<T> = T | ((index: number, count: number) => T);
/** `x`, `y` and `z` are px, or a length such as '50vw'. A percentage is of the element's own size. */
type Offset3 = 'x' | 'y' | 'z';
type Unit =
  | 'px'
  | '%'
  | 'em'
  | 'rem'
  | 'ch'
  | 'ex'
  | 'pt'
  | 'pc'
  | 'cm'
  | 'mm'
  | 'in'
  | `${'' | 's' | 'l' | 'd'}${'vw' | 'vh'}`
  | 'vmin'
  | 'vmax';
type Length = `${number}${Unit}`;
type Step = number | Relative | Length | `${'+' | '-' | '*'}=${Length}`;
/** Native props and variables are numbers. Other CSS properties also take lengths and colors. */
export type To = { [P in keyof Numeric]?: PerTarget<Step> | PerTarget<Step>[] } & {
  [css: string]: PerTarget<CssValue> | PerTarget<CssValue>[] | undefined;
};
export type From = { [P in keyof Numeric]?: PerTarget<number | (P extends Offset3 ? Length : number)> } & {
  [css: string]: PerTarget<CssValue> | undefined;
};

/** A name registered with `actor()`, or the element itself. */
export type Target = string | StyleTarget | object;
/** One target, or several that get the same animation. */
export type Targets = Target | Iterable<Target>;

/**
 * Where a seq/par child starts: ms from group start, a label, '<' (previous start)
 * or '>' (previous end), with an optional offset like 'name+200'.
 */
export type Position = number | string;
export interface Timing {
  /** Overrides the default start position. */
  at?: Position;
  /** Names this cue's start. Letters, digits and _; declare before use. */
  label?: string;
  /** Runs when playback reaches the start of this cue. Forward only. */
  onStart?: () => void;
  /** Runs when the progress of this cue changes, from 0 to 1, in both directions. */
  onUpdate?: (progress: number) => void;
  /** Runs when playback reaches the end of this cue. Forward only. */
  onComplete?: () => void;
}
export interface Looping {
  /** Extra times the group plays. `Infinity` (or -1, for JSON) never ends. */
  repeat?: number;
  /** Every other time, the group plays backwards. */
  repeatDelay?: number;
  yoyo?: boolean;
}

export type Cue = Timing &
  (
    | {
        actor: Targets;
        /** Number is the target; array is keyframes. */
        to: To;
        from?: From;
        duration?: number;
        ease?: Ease;
        /** When each keyframe is reached, from above 0 up to 1. Default: evenly spaced. */
        times?: number[];
        /** One curve per keyframe, for the stretch that ends on it. `ease` then defaults to linear. */
        eases?: Ease[];
        delay?: PerTarget<number>;
        /** Extra times it plays. `Infinity` (or -1, for JSON) never ends. */
        repeat?: number;
        /** Pause between one time and the next. */
        repeatDelay?: number;
        yoyo?: boolean;
        /** Replaces duration/ease. */
        spring?: true | SpringConfig;
        /** Adds on top of the other animations of the property. `to` is how much to add, from 0. */
        add?: boolean;
        /** Changes each number before it is applied, such as `Math.round`. */
        modifier?: (value: number) => number;
      }
    | ({ seq: Cue[] } & Looping)
    | ({ par: Cue[] } & Looping)
    /** Only `from`: plays from these values to the ones the target has now. */
    | {
        actor: Targets;
        from: From;
        to?: undefined;
        duration?: number;
        ease?: Ease;
        delay?: PerTarget<number>;
        repeat?: number;
        repeatDelay?: number;
        yoyo?: boolean;
        spring?: true | SpringConfig;
        times?: undefined;
        eases?: undefined;
        add?: undefined;
        modifier?: (value: number) => number;
      }
    | { wait: number }
    | { call: string | ((context: { skipping: boolean }) => void); arg?: unknown; onSkip?: 'run' | 'omit' }
    | { fx: string; actor: Targets; id?: string; duration?: number; params?: FxParams }
    | { stopFx: string; actor: Targets }
    /** A scene registered with defineCue(), by name. */
    | { cue: string; with?: Record<string, unknown> }
  );

export type EndReason = 'completed' | 'skipped' | 'cancelled' | 'interrupted' | 'reversed';

export interface Snapshot {
  v: 1;
  actors: Record<string, Props>;
  units?: Record<string, Record<string, string>>;
  /** Sizes left to the layout (`auto`). */
  auto?: Record<string, string[]>;
  /** Values such as `visibility: hidden`, set without animating. */
  text?: Record<string, Record<string, string>>;
  fx: { actor: string; id: string; name: string; params: FxParams; layer?: Layer }[];
}

export interface StyleTarget {
  style: { setProperty(name: string, value: string): void; removeProperty(name: string): unknown };
}
