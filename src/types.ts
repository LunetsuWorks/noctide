import type { Ease } from './ease.js';
import type { SpringConfig } from './spring.js';

export const DEFAULTS = {
  x: 0,
  y: 0,
  rotate: 0,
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
type Numeric = { [P in NativeProp | `--${string}`]?: number };
/** A change from the starting value, such as '+=50', '-=10' or '*=2'. */
export type Relative = `${'+' | '-' | '*'}=${number}`;
/** Native props and variables are numbers. Other CSS properties also take lengths and colors. */
export type To = { [P in keyof Numeric]?: number | Relative | (number | Relative)[] } & {
  [css: string]: CssValue | CssValue[] | undefined;
};
export type From = Numeric & { [css: string]: CssValue | undefined };

/** A name registered with `actor()`, or the element itself. */
export type Target = string | StyleTarget;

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
  /** Extra times the group plays. */
  repeat?: number;
  /** Every other time, the group plays backwards. */
  yoyo?: boolean;
}

export type Cue = Timing &
  (
    | {
        actor: Target;
        /** Number is the target; array is keyframes. */
        to: To;
        from?: From;
        duration?: number;
        ease?: Ease;
        delay?: number;
        repeat?: number;
        yoyo?: boolean;
        /** Replaces duration/ease. */
        spring?: true | SpringConfig;
      }
    | ({ seq: Cue[] } & Looping)
    | ({ par: Cue[] } & Looping)
    | { wait: number }
    | { call: string | ((context: { skipping: boolean }) => void); arg?: unknown; onSkip?: 'run' | 'omit' }
    | { fx: string; actor: Target; id?: string; duration?: number; params?: FxParams }
    | { stopFx: string; actor: Target }
    /** A scene registered with defineCue(), by name. */
    | { cue: string; with?: Record<string, unknown> }
  );

export type EndReason = 'completed' | 'skipped' | 'cancelled' | 'interrupted' | 'reversed';

export interface Snapshot {
  v: 1;
  actors: Record<string, Props>;
  units?: Record<string, Record<string, string>>;
  fx: { actor: string; id: string; name: string; params: FxParams; layer?: Layer }[];
}

export interface StyleTarget {
  style: { setProperty(name: string, value: string): void; removeProperty(name: string): unknown };
}
