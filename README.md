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
