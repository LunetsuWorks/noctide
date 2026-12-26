# Noctide

A TypeScript animation library for the web, with no runtime dependencies.

> Noctide is in early development (0.x). The API may change between versions.

[Documentation](https://lunetsuworks.com/projects/tools/noctide/docs/)

## Install

```bash
npm install noctide
```

## Usage

```ts
import { Noctide } from 'noctide';

const noctide = new Noctide();
const card = document.querySelector<HTMLElement>('.card')!;

const run = noctide.play({
  actor: card,
  from: { opacity: 0, y: 24 },
  to: { opacity: 1, y: 0 },
  duration: 400,
});

await run.finished;
```

Without `from`, the animation starts at the element's current CSS value. Don't use CSS `transition` on the properties that Noctide animates.

## Sequences

Animations are plain objects. Use `seq`, `par` and `wait` to combine them.

```ts
noctide.play({
  seq: [
    { actor: title, to: { opacity: 1 }, duration: 400 },
    { wait: 200 },
    {
      par: [
        { actor: photo, to: { x: 0 }, spring: true },
        { actor: button, to: { scale: 1 }, duration: 300, ease: 'outBack' },
      ],
    },
  ],
});
```

Each animation accepts `from`, `duration`, `delay`, `ease`, `repeat`, `yoyo` and `spring`. Use `at` and `label` to position a step inside a group (`at: 'intro+200'`, `at: '<'`, `at: '>-100'`).

## Properties

- Transforms: `x`, `y` (px), `rotate` (degrees), `scale`, `scaleX`, `scaleY`
- Filters: `blur` (px), `brightness`, `contrast`, `saturate`, `grayscale`, `sepia`
- `opacity`
- CSS variables (numbers only)
- Other CSS lengths and colors, such as `width: '50%'` or `backgroundColor: '#0a84ff'` (`oklch()` and `lab()` are not supported)

## Controls

```ts
run.pause();
run.resume();
run.seek(800);
run.reverse();
run.skip();   // jump to the end
run.cancel(); // stop where it is
```

## Scroll and layout

```ts
// Play once when the element enters the viewport
noctide.onView(card, { actor: card, from: { opacity: 0 }, to: { opacity: 1 }, duration: 400 });

// Tie the animation to the scroll position
noctide.onScroll(article, {
  actor: bar, from: { width: '0%' }, to: { width: '100%' }, duration: 1000, ease: 'linear',
});

// Animate a layout change (FLIP)
noctide.flip(list.children, () => list.append(list.firstElementChild!));

// Also animate added and removed elements
noctide.flip(list.children, () => item.remove(), { enter: true, leave: true });
```

The change passed to `flip` must be synchronous (in React, use `flushSync`).

`enter` and `leave` are off by default. `true` fades and scales from `{ opacity: 0, scale: 0.9 }`, or pass your own values, such as `{ opacity: 0, x: -40 }`.

- `enter` needs a live collection, such as `list.children`.
- A removed element stays in its parent, with `position: absolute`, until the animation ends or the next `flip` on that list.

## Drag

```ts
const stop = noctide.drag(card, {
  bounds: board,
  snap: true,
  onEnd: ({ x, y, vx, vy }) => console.log(x, y, vx, vy),
});

stop(); // remove the listeners
```

Works with mouse, touch and pen. The element moves through `x` and `y`.

- `axis: 'x'` or `'y'` locks the other one.
- `bounds` keeps it inside another element.
- `snap: true` springs it back on release, or pass a spring config.
- `onStart`, `onMove` and `onEnd` receive the position and the speed in px per second.

## Reach

Bring the tip of a two-part limb to a point, such as a hand to an object or a foot to the floor. The limb is two nested elements: the outer one turns around `root` and the inner one around `joint`.

```ts
import { reach } from 'noctide';

const arm = { root: { x: 0, y: 0 }, joint: { x: -40, y: 60 }, tip: { x: -30, y: 130 } };
const pose = reach(arm, { x: 50, y: 80 });

noctide.play({
  par: [
    { actor: shoulder, to: { rotate: pose.root } },
    { actor: elbow, to: { rotate: pose.joint } },
  ],
});
```

Set each element's `transform-origin` to its joint. The points describe the rest pose, before any rotation.

### Other helpers

- `aim(origin, tip, target)`: the angle for a single part, such as an eye, an arrow or a turret.
- `chain(points, target)`: any number of segments, for tails and ropes.
- `pivot(element, point)`: sets `transform-origin` from a point, so you don't have to in CSS.
- `pose(elements, angles, options)`: a cue that animates the angles with `play`.
- `toLocal(point, matrix)`: converts a target when a parent is scaled, turned or mirrored.

- `flat(limb, result)`: use `reach` with two sibling elements (their own joint as `transform-origin`).
- `pointsFrom(markers, space)`: reads joint positions from small elements placed at the joints.

`reach` and `chain` accept angle limits. `chain` keeps both ends where you put them (the first point and the target); it does not simulate gravity.

`reach` takes two segments; use `chain` for more. Everything here is 2D.

## Rope

Ropes, chains, cables and tails that fall and swing. `rope` only computes points; you draw them with SVG, canvas or elements.

```ts
import { rope } from 'noctide';

const cable = rope(points, { pin: [0, points.length - 1] });
let last = performance.now();
requestAnimationFrame(function frame(now) {
  cable.step(now - last);
  last = now;
  draw(cable.points);
  requestAnimationFrame(frame);
});
```

With one element per link, `segments(cable.points)` gives each one its `x`, `y`, `angle` and `length`. `x` and `y` are the middle of the link, so place each element with its centre at the container’s top-left corner (negative margins of half its size) and keep the default `transform-origin`.

It runs on your own loop, so pausing a Noctide run does not pause it: stop calling `step`. There are no collisions.

## More

- **Effects:** `shake`, `float` and `breathe`, or your own with `noctide.defineFx()`
- **Commands:** run your own code from a sequence with `noctide.command()`
- **Typewriter:** `noctide.type(element, text, { speed: 40 })`
- **Presets:** `enter`, `exit`, `crossfade`, `flash`, `throughBlack`, `impact`, `camera`, `focus`, `stagger`
- **Save and restore:** `noctide.snapshot()` and `noctide.restore()`, for named actors (`noctide.actor()`)
- **Reduced motion:** follows `prefers-reduced-motion`

Call `noctide.destroy()` when you no longer need the instance.

## Browser support

Chrome and Edge 104+, Firefox 72+, Safari 14.1+. The typewriter needs Firefox 125+. So far it has only been tested manually in Chromium.

## Development

```bash
npm install
npm test
```

## License

[MIT](LICENSE) © 2026 Tsukache (Lunetsu Works)
