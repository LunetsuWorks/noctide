# Noctide

A TypeScript animation library for the web, with no runtime dependencies.

> Noctide is in early development (0.x). The API may change between versions.

[Documentation](https://lunetsuworks.com/projects/tools/noctide/docs/)

Jump to: [Usage](#usage) · [Effects](#effects) · [Text](#text-and-stagger) · [Modules](#modules)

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

Each animation accepts `from`, `duration`, `delay`, `ease`, `repeat`, `repeatDelay`, `yoyo` and `spring`. Give only `from` to play from those values to the current ones. Use `at` and `label` to position a step inside a group (`at: 'intro+200'`, `at: '<'`, `at: '>-100'`).

`actor` can also be a list, such as `[a, b, c]` or a `NodeList`. It can be a CSS selector that starts with `.`, `#` or `[`, such as `'.card'`; other strings are names registered with `actor()`. A value or `delay` can be a function of each target's position:

```ts
noctide.play({ actor: dots, to: { y: (i) => i * 20 }, delay: (i) => i * 50 });
```

`ease` takes a name (`Quad`, `Cubic`, `Quart`, `Quint`, `Circ`, `Sine`, `Expo`, `Back`, `Bounce` and `Elastic`, such as `outQuint`), a cubic-bezier array, `{ steps: 8 }` or your own function from 0 to 1. With keyframes, `times` says when each one is reached and `eases` gives each stretch its curve:

```ts
noctide.play({ actor: ball, to: { y: [200, 120] }, times: [0.6, 1], eases: ['inQuad', 'outQuad'], duration: 800 });
```

A spring takes `stiffness`, `damping` and `mass`, or `duration` (about how long it takes to arrive) and `bounce` (0 to less than 1).

`repeat: Infinity` (or `-1` in JSON) never ends, on an animation or a group. Nothing can follow it in a `seq`, and `finished` only resolves if you `skip()` or `cancel()` it. Cancel it when you remove its element.

```ts
noctide.play({ actor: dot, to: { opacity: 0.2 }, duration: 600, repeat: Infinity, yoyo: true });
```

To reuse an animation, write a function that returns it:

```ts
import type { Cue, Target } from 'noctide';

const crossfade = (out: Target, into: Target, duration = 700): Cue => ({
  par: [
    { actor: out, to: { opacity: 0 }, duration },
    { actor: into, from: { opacity: 0 }, to: { opacity: 1 }, duration },
  ],
});

noctide.play(crossfade(first, second));
```

Register a scene to use it by name, also from JSON. Labels inside it are only visible inside it:

```ts
noctide.defineCue('pop', ({ actor }: { actor: string }) => ({
  actor, from: { scale: 0.8, opacity: 0 }, to: { scale: 1, opacity: 1 }, duration: 250,
}));

noctide.actor('card', document.querySelector<HTMLElement>('.card')!);
noctide.play({ seq: [{ cue: 'pop', with: { actor: 'card' } }, { wait: 500 }] });
```

## Properties

- Transforms: `x`, `y`, `z` (px or other lengths), `rotate` (degrees), `scale`, `scaleX`, `scaleY`
- 3D and skew: `rotateX`, `rotateY`, `skewX`, `skewY` (degrees)
- Filters: `blur` (px), `brightness`, `contrast`, `saturate`, `grayscale`, `sepia`
- `opacity`
- CSS variables with numbers, lengths or colors
- Other CSS lengths and colors, such as `width: '50%'` or `backgroundColor: '#0a84ff'`, including `lab()` and `oklch()`
- Strings with numbers inside, such as `clip-path` and `box-shadow`: both values need the same shape

A value can be relative to where it starts: `'+=50'`, `'-=10'` or `'*=2'`.

`width` and `height` can go to `'auto'`, to open a list for example. The size is measured when `play()` is called, and afterwards the element follows its content again. Hide the overflow in your CSS.

```ts
noctide.play({ actor: list, from: { height: '0px' }, to: { height: 'auto' } });
noctide.play({ actor: list, to: { height: '0px' } });
```

`x`, `y` and `z` also take other lengths, such as `'50vw'` or `'2rem'`. In `x` and `y`, a percentage is of the element's own size, such as `'-100%'`. A plain value replaces every unit; a relative one changes only its own. `get()` returns the px part.

`rotateX`, `rotateY`, `skewX` and `skewY` are written to `transform`, so they replace a `transform` from your stylesheet. For depth, set the CSS `perspective` property on the parent.

`add: true` adds on top of the other animations of a property instead of replacing them. `to` is how much to add, starting from 0. It works on numbers only, and `snapshot()` doesn't save the added part.

```ts
noctide.play({ actor: card, to: { x: 200 }, duration: 800 });
noctide.play({ actor: card, to: { y: -20 }, duration: 200, add: true, repeat: 1, yoyo: true });
```

`modifier` changes each number before it is applied:

```ts
noctide.play({ actor: card, to: { x: 200 }, modifier: (v) => Math.round(v / 20) * 20 });
```

Plain objects and SVG attributes work as they are. Prefix attributes with `attr:`.

```ts
const camera = { zoom: 1 };
noctide.play({ actor: camera, to: { zoom: 2 } });
noctide.play({ actor: circle, to: { 'attr:r': 40 } });
```

A step with no `duration` can also set text, such as `{ visibility: 'hidden' }` or `{ transformOrigin: 'center top' }`. It is not undone by `reverse()`.

`noctide.clear(element)` removes what Noctide wrote and gives back the styles it had. Use it before changing the style yourself.

Call `removeActor(camera)` when you discard an object. An element has one actor name, so call `removeActor()` before giving it another.

To draw an SVG line, give the `<path>` the attribute `pathLength="1"` and the style `stroke-dasharray: 1`:

```ts
noctide.play({ actor: '#line', from: { strokeDashoffset: 1 }, to: { strokeDashoffset: 0 }, duration: 1500 });
```

## Groups and callbacks

```ts
noctide.play({
  seq: [
    { actor: card, to: { x: '+=100' }, duration: 300 },
    { call: () => console.log('halfway') },
    { actor: card, to: { rotate: 90 }, duration: 300, onUpdate: (progress) => console.log(progress) },
  ],
  repeat: 2,
  yoyo: true,
});
```

`repeat` and `yoyo` work on `seq` and `par` too. Every cue accepts `onStart`, `onUpdate` and `onComplete`. `onStart`, `onComplete` and `call` don't run with `reverse()`. In a `yoyo` group they run again on the way back, in reverse order.

The way back of a `yoyo` group is a rewind of the whole group: springs inside it play backwards, and the `onComplete` of a step runs where the step begins again, before its `onStart`. A spring with its own `yoyo` settles forward in both directions.

To run code on every frame, paused together with the animations:

```ts
const stop = noctide.onFrame((dt) => cable.step(dt)); // a rope, see Modules
```

## Controls

```ts
run.pause();
run.resume();
run.seek(800);
run.reverse();
run.skip();   // jump to the end
run.cancel(); // stop where it is
run.restart(); // from the start again
run.speed = 0.5;
run.progress = 0.25; // 0 to 1
```

With `native`, the browser also shows the motion on its own clock (Web Animations API), so it stays smooth while the page is busy:

```ts
noctide.play({ actor: card, to: { x: 200, opacity: 0.5 }, duration: 600 }, { native: true });
```

It works for `x`, `y`, `z`, `rotate`, `scale`, skew, `opacity` and filters, including springs and sequences. Cues with other properties, callbacks, commands, effects, `add`, `modifier` or an infinite repeat are played as usual. Another animation on the same element also turns it off.

`seek()` and `progress` also work after the end, leaving the animation paused. With an infinite repeat, `progress` covers the first pass.

## Scroll and layout

```ts
// Play once when the element enters the viewport
noctide.onView(card, { actor: card, from: { opacity: 0 }, to: { opacity: 1 }, duration: 400 });

// Play back when it leaves, and again when it returns ('reset' jumps to the start instead, and calls run again)
// With 'reset', leaving before the end settles run.finished as 'skipped'
noctide.onView(card, { actor: card, to: { x: 40 }, duration: 400 }, { leave: 'reverse' });

// Tie the animation to the scroll position (axis: 'x' for horizontal)
noctide.onScroll(article, {
  actor: bar, from: { width: '0%' }, to: { width: '100%' }, duration: 1000, ease: 'linear',
});

// Choose where it starts and ends, follow softly and settle on points.
// [0, 1] is the top of the element at the bottom of the viewport.
noctide.onScroll(
  section,
  { actor: track, to: { x: '-50%' }, duration: 1000, ease: 'linear' },
  { start: [0, 0], end: [1, 1], smooth: 120, snap: [0, 0.5, 1] },
);

// Animate a layout change (FLIP)
noctide.flip(list.children, () => list.append(list.firstElementChild!));

// Also animate added and removed elements
noctide.flip(list.children, () => item.remove(), { enter: true, leave: true });
```

While an element is scaled, its child elements and rounded corners are kept from stretching. Text placed directly in the element still stretches, so wrap it in a tag. `correct: false` turns this off.

The change passed to `flip` can be asynchronous. `flip` then returns a promise of the animation, so update the DOM right before your promise resolves. In React, use `flushSync`.

```ts
await noctide.flip(
  () => document.querySelectorAll('[data-photo]'),
  async () => show(await load(id)),
  { key: (el) => el.getAttribute('data-photo') },
);
```

When the change replaces the elements, pass a function as the first argument, as above, to read them again.

With `native: true`, `onScroll` also hands the motion to the browser (`ViewTimeline`), where it can, so it stays smooth while the page is busy. It is ignored with `start`, `end`, `smooth` or `root`.

With `key`, a different element can take the place of another one, such as a thumbnail that becomes a large image. The one that appears starts from the box of the hidden or removed one with the same key.

```ts
noctide.flip(gallery.children, () => show(photo), { key: (el) => el.getAttribute('data-photo') });
```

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
- `inertia: true` keeps it sliding after release; a number changes how far. Ignored with `snap`.
- `zones` takes elements to drop on. `onMove` and `onEnd` get the one under the pointer as `over`.

```ts
noctide.drag(card, { zones: document.querySelectorAll('.slot'), snap: true, onEnd: ({ over }) => drop(card, over) });
```

To follow something that changes all the time, `quickTo` avoids creating an animation for every value:

```ts
const followX = noctide.quickTo(dot, 'x', { spring: { duration: 250 } });
addEventListener('pointermove', (e) => followX(e.clientX));
followX.stop();
```

It also takes the fields of a plain object or of a `bind()` actor by their names.

## Hover, press and pinch

What the function returns runs when the gesture ends.

```ts
noctide.hover(button, () => {
  noctide.play({ actor: button, to: { y: -4 }, duration: 150 });
  return () => noctide.play({ actor: button, to: { y: 0 }, duration: 150 });
});

noctide.press(button, () => {
  noctide.play({ actor: button, to: { scale: 0.95 }, duration: 80 });
  return (done) => noctide.play({ actor: button, to: { scale: 1 }, spring: true });
});
```

`hover` is for mouse and pen only. `press` also works with Enter and space, and `done` is `false` if the pointer was released elsewhere or the touch became a scroll.

`pinch` moves an element with one finger, and scales it with two:

```ts
noctide.pinch(photo, { scale: [1, 4], rotate: true, inertia: true });
```

Each of these returns a function that removes it.

## Cleanup and screen sizes

`context` collects the animations, drags, gestures, frame callbacks and scroll or view triggers created inside it. `revert()` removes them and restores the styles. Use `add` for things created later, and return a function for your own cleanup.

```ts
const page = noctide.context(() => {
  noctide.drag(card);
  const title = splitText(heading);
  return () => title.revert();
});
page.revert();
```

`media` does the same while a media query matches:

```ts
noctide.media('(min-width: 800px)', () => {
  noctide.play({ actor: menu, from: { x: '-100%' }, to: { x: 0 } });
});
```

## Effects

An effect adds `x`, `y`, `rotate` or `scale` on top of an element, without changing its values. It gets the time in ms and returns the offset.

```ts
noctide.defineFx('float', (ms) => ({ y: Math.sin(ms / 500) * 6 }));

// fades out over its duration
noctide.defineFx('shake', (ms, { duration = 400 }) => ({
  x: Math.sin(ms / 12) * 14 * Math.max(0, 1 - ms / duration),
}));

noctide.play({ fx: 'float', actor: card }); // until { stopFx: 'float', actor: card }
noctide.play({ fx: 'shake', actor: button, duration: 400 });
```

## Text and stagger

```ts
import { Noctide, stagger, splitText, bind } from 'noctide';

const noctide = new Noctide();
const title = splitText(document.querySelector('h1')!);
noctide.play(stagger(title.chars, { from: { opacity: 0, y: 24 }, to: { opacity: 1, y: 0 } }, 30));
// there is also title.words, and title.lines() groups the words by line
// instead of a gap, stagger also takes (i) => delay in ms, or options:
// { each: 40, from: 'center' } ('start', 'end', 'edges', 'random' or an index), and columns for a grid

// bind() names an object or SVG element, to use it from JSON cues
const camera = { zoom: 1 };
bind(noctide, 'camera', camera, ['zoom']);
noctide.play({ actor: 'camera', to: { zoom: 2 } });

// colors and path data work too, on attributes the element already has
bind(noctide, 'shape', document.querySelector('path')!, ['d', 'fill']);
noctide.play({ actor: 'shape', to: { d: 'M0 0L20 40', fill: '#0a84ff' } });
```

Call `title.revert()` before splitting the same element again.

## Modules

Imported on their own path.

### Typewriter

```ts
import { typewrite } from 'noctide/typewriter';

typewrite(noctide, element, 'It {wave}floats{/} and {shake}trembles{/}.', { speed: 40 });
```

`{name}...{/}` adds the class `name` to those characters, so the effect is your CSS. Each of them also gets its position in `--i`. The element gets `noctide-paused` while paused.

```css
.wave, .shake { position: relative; }
.wave { animation: wave 1.2s ease-in-out infinite; }
.shake { animation: shake .25s steps(2) infinite; }
.wave, .shake { animation-delay: calc(var(--i) * -70ms); }
@keyframes wave { 50% { top: -.18em; } }
@keyframes shake {
  25% { top: .05em; left: -.05em; }
  75% { top: -.05em; left: .05em; }
}
.noctide-paused :is(.wave, .shake) { animation-play-state: paused; }
```

### Reach

Bring the tip of a two-part limb to a point, such as a hand to an object or a foot to the floor. The limb is two nested elements: the outer one turns around `root` and the inner one around `joint`.

```ts
import { reach } from 'noctide/reach';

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

#### Other helpers

They all come from `noctide/reach`.

- `aim(origin, tip, target)`: the angle for a single part, such as an eye, an arrow or a turret.
- `chain(points, target)`: any number of segments, for tails and ropes.
- `pivot(element, point)`: sets `transform-origin` from a point, so you don't have to in CSS.
- `pose(elements, angles, options)`: a cue that animates the angles with `play`.
- `toLocal(point, matrix)`: converts a target when a parent is scaled, turned or mirrored.

- `flat(limb, result)`: use `reach` with two sibling elements (their own joint as `transform-origin`). Pass the pose they are in as a fourth argument, `flat(limb, next, 16, previous)`, to move from there.
- `pointsFrom(markers, space)`: reads joint positions from small elements placed at the joints.

`reach` and `chain` accept angle limits. `chain` keeps both ends where you put them (the first point and the target); it does not simulate gravity.

`reach` takes two segments; use `chain` for more. Everything here is 2D.

### Rope

Ropes, chains, cables and tails that fall and swing. `rope` only computes points; you draw them with SVG, canvas or elements.

```ts
import { rope, segments } from 'noctide/rope';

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

On your own loop, pausing a Noctide run does not pause it. Call `step` inside `noctide.onFrame()` to pause it with `speed`. There are no collisions.

### Sort

Drag the children of a list into a new order. They move in the DOM, and the list needs `position: relative`.

```ts
import { sortable } from 'noctide/sort';

const stop = sortable(noctide, list, { onSort: ({ from, to }) => save(from, to) });
```

It works within one list, without scrolling it or keyboard controls. Call it again after adding items.

### Pin

Holds an element on screen while the page scrolls, for when `position: sticky` can't, such as inside a parent with `overflow: hidden`.

```ts
import { pin } from 'noctide/pin';

const unpin = pin(panel, { top: 0, distance: 600, onProgress: (p) => (bar.style.scale = `${p} 1`) });
```

It wraps the element to keep its place, so selectors such as `.parent > .panel` stop matching. No ancestor may have `transform` or `filter`.

Inside a container that scrolls on its own, the element stays at `top` of that container and `distance` counts its scroll. A `signal` in the options removes the pin when aborted.

### Path

`motionPath` returns a cue that moves an element along an SVG path. `rotate: true` makes it face the way it goes.

```ts
import { motionPath } from 'noctide/path';

noctide.play(motionPath(plane, document.querySelector<SVGPathElement>('#route')!, { duration: 2000, rotate: true }));
```

`x` and `y` are measured from the start of the path, so place the element there. Use `absolute: true` to use the path's coordinates.

### Morph

`morph` turns two different outlines into strings that can be animated into each other.

```ts
import { bind } from 'noctide';
import { morph } from 'noctide/morph';

const [from, to] = morph(star, circle); // two <path> elements
bind(noctide, 'shape', star, ['d']);
noctide.play({ actor: 'shape', from: { d: from }, to: { d: to } });
```

The result is made of straight segments; raise `points` for more detail. Holes and separate pieces are not supported.

## More

- **Commands:** run your own code from a sequence with `noctide.command()`
- **Save and restore:** `noctide.snapshot()` and `noctide.restore()`, for named actors (`noctide.actor()`)
- **Reduced motion:** follows `prefers-reduced-motion`. `typewrite` then shows the whole text at once

Call `noctide.destroy()` when you no longer need the instance. It also runs the cleanups returned by `context()`, without restoring the styles of those contexts.

## Browser support

Chrome and Edge 104+, Firefox 72+, Safari 14.1+. Before Firefox 125, `typewrite` and `splitText` may split some emoji. So far it has only been tested manually in Chromium.

## Development

```bash
npm install
npm test
```

## License

[MIT](LICENSE) © 2026 Tsukache (Lunetsu Works)

