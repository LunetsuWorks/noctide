/** Cinematic helpers: pure functions that return cues. */
import type { Cue, Target } from './types.js';

export const enter = (actor: Target, side: 'left' | 'right' = 'left', duration = 600): Cue => ({
  actor,
  duration,
  from: { x: side === 'left' ? -120 : 120, opacity: 0 },
  to: { x: 0, opacity: 1 },
});

export const exit = (actor: Target, side: 'left' | 'right' = 'left', duration = 450): Cue => ({
  actor,
  duration,
  ease: 'inCubic',
  to: { x: side === 'left' ? -120 : 120, opacity: 0 },
});

export const crossfade = (outgoing: Target, incoming: Target, duration = 700): Cue => ({
  par: [
    { actor: outgoing, to: { opacity: 0 }, duration, ease: 'inOutSine' },
    { actor: incoming, from: { opacity: 0 }, to: { opacity: 1 }, duration, ease: 'inOutSine' },
  ],
});

/** `overlay`: a white div covering the stage, starting at opacity 0. */
export const flash = (overlay: Target, duration = 350): Cue => ({
  seq: [
    { actor: overlay, to: { opacity: 1 }, duration: duration * 0.15, ease: 'linear' },
    { actor: overlay, to: { opacity: 0 }, duration: duration * 0.85 },
  ],
});

/** Fades to black, runs the command, fades back in. The command also runs on skip. */
export const throughBlack = (
  overlay: Target,
  command: string,
  arg?: unknown,
  duration = 1200,
): Cue => ({
  seq: [
    { actor: overlay, to: { opacity: 1 }, duration: duration * 0.4, ease: 'inSine' },
    { call: command, arg },
    { wait: duration * 0.2 },
    { actor: overlay, to: { opacity: 0 }, duration: duration * 0.4, ease: 'outSine' },
  ],
});

export const impact = (stage: Target, overlay: Target): Cue => ({
  par: [
    flash(overlay, 250),
    { fx: 'shake', actor: stage, duration: 450, params: { intensity: 18 } },
  ],
});

/** Parallax camera. depth 0 stays still, 1 is the main plane. */
export const camera = (
  layers: Record<string, number>,
  shot: { x?: number; y?: number; zoom?: number },
  duration = 1800,
): Cue => ({
  par: Object.entries(layers).map(([actor, depth]): Cue => ({
    actor,
    duration,
    ease: 'inOutCubic',
    to: {
      x: -(shot.x ?? 0) * depth,
      y: -(shot.y ?? 0) * depth,
      scale: 1 + ((shot.zoom ?? 1) - 1) * depth,
    },
  })),
});

/** Blurs and dims everyone except the speaker. */
export const focus = (speaker: Target, cast: Target[], duration = 300): Cue => ({
  par: cast.map((actor): Cue => ({
    actor,
    duration,
    to:
      actor === speaker
        ? { blur: 0, brightness: 1, scale: 1.03 }
        : { blur: 2, brightness: 0.6, scale: 1 },
  })),
});

/** Staggers the same tween across several actors. */
export const stagger = (
  actors: Target[],
  step: Omit<Extract<Cue, { to: object }>, 'actor' | 'at' | 'label'>,
  gap = 80,
): Cue => ({
  par: actors.map((actor, i): Cue => ({ ...step, actor, delay: (step.delay ?? 0) + i * gap })),
});
