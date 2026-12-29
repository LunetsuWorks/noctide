/** One browser animation, driven by the position of a playback. */
export function mirror(el: Element, frames: Record<string, string | number>[], duration: number) {
  const animation = el.animate(frames as Keyframe[], { duration, fill: 'both' });
  let speed = 1,
    last = 0;
  return {
    time: () => (speed ? (animation.currentTime as number | null) : null),
    sync(position: number, rate: number, seek = false) {
      // pausing first makes the time set below apply at once
      if (!rate) animation.pause();
      // setting the time of a moving animation on every call would make it stutter
      const now = animation.currentTime as number | null;
      // a jump against the direction of play is a seek, however small
      const jumped = (position - last) * rate < 0;
      last = position;
      if (seek || !rate || rate !== speed || jumped || now === null || Math.abs(now - position) > 40)
        animation.currentTime = position;
      speed = rate;
      if (rate) {
        animation.playbackRate = rate;
        if (animation.playState === 'paused') animation.play();
      }
    },
    cancel: () => animation.cancel(),
  };
}

/** One browser animation that follows a scroll position by itself. */
export function mirrorScroll(el: Element, frames: Record<string, string | number>[], timeline: object, range: string) {
  const options = { fill: 'both', timeline, rangeStart: `${range} 0%`, rangeEnd: `${range} 100%` };
  const animation = el.animate(frames as Keyframe[], options as KeyframeAnimationOptions);
  return () => animation.cancel();
}
