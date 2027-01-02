# Changelog

## 0.18.0 - 2026-12-31

### Added

- `clear()` removes what was written on a target and forgets its values.
- Steps with no duration set text values, such as `visibility` or `transformOrigin`.
- A step with only `from` plays to the current values.
- `repeatDelay` on animations and groups.
- `Quint` and `Circ` easings.

## 0.17.3 - 2026-12-30

### Added

- `flat()` can start from the pose the parts are in.

### Fixed

- Finished animations of a `context()` are no longer kept in memory.
- A missing SVG attribute starts at the value the browser shows, such as 1 for `fill-opacity`.
- With an asynchronous `flip()`, children stay corrected while it waits.

### Changed

- `drag` and `pinch` do much less work on each pointer move.

## 0.17.2 - 2026-12-29

### Fixed

- A color animated on a missing field throws again, instead of writing `NaN`.
- `reach` reports `reached` by where the tip ends up.
- `revert()` removes an SVG attribute that did not exist before.
- `splitText().lines()` with positioned elements inside the text.
- A short `seek()` reaches the browser animation of `native: true`.

## 0.17.1 - 2026-12-29

### Fixed

- A `blur` of 0 now writes `filter: none`, so `position: fixed` children are no longer trapped.

## 0.17.0 - 2026-12-28

### Added

- `pin` works inside containers that scroll on their own, and accepts a `signal`.
- `quickTo` takes the fields of a plain object or of a `bind()` actor.

### Changed

- Giving an element a second actor name now throws. Call `removeActor()` first.
- A selector that matches nothing in `stagger()` now throws.
- Invalid values now throw: layer speed, negative `inertia`, `typewrite` speed, `columns` and `from` in `stagger()`, and rope `damping`.
- `pivot()` throws on the outer `<svg>`.
- With reduced motion, `typewrite` shows the whole text at once, without calling `onChar`.
- `destroy()` runs the cleanups returned by `context()`.

### Fixed

- `context().revert()`, `restore()` and snapshots keep the values that were there before.
- Loops, function values, `from`, segment eases and unit conversion in several edge cases.
- `drag` under scaled or scrolled containers, and `pinch` with another `transform-origin`.
- `flip` with uniform scale or percentage corners, `sortable` flickering and `splitText` lines.

## 0.16.0 - 2026-12-28

### Added

- CSS selectors in `actor` and `stagger()`: strings that start with `.`, `#` or `[`.
- `noctide/pin`, to hold an element on screen while the page scrolls.

## 0.15.0 - 2026-12-28

### Added

- `hover()`, `press()` and `pinch()`.
- `zones` in `drag()`, to drop on elements.
- `noctide/sort`, to reorder a list by dragging.
- `flip()` accepts an asynchronous change, and a function that returns the targets.
- `native` in `onScroll()`, using `ViewTimeline`.

### Changed

- `flip()` keeps the children and rounded corners of a scaled element from stretching (`correct: false` turns it off).
- A drag stays under the pointer when the layout moves the element.

### Fixed

- `removeActor` now stops additive (`add`) animations, including infinite ones.

## 0.14.0 - 2026-12-28

### Added

- CSS variables with lengths and colors.
- Any length unit in `x`, `y` and `z`.
- Plain objects and SVG attributes (`attr:`) in `play()`, without `bind()`.
- `add`, to stack animations on the same property.
- `modifier`, to change values before they are applied.
- `key` in `flip()`, to pair different elements.
- `native` in `play()`, to show motion through the Web Animations API.

### Changed

- `reducedMotion` follows changes of the system setting, unless set in the options.
- Targets that iterate numbers, such as vectors, are treated as one object.

### Fixed

- `revert()` restores the values of bound objects and attributes.

## 0.13.0 - 2026-12-27

### Added

- Infinite `repeat` (`Infinity` or `-1`) for animations and groups.
- `speed`, `progress` and `restart()` on a playback.
- Lists of targets in `actor`.
- Functions for values and `delay`, called for each target.
- Percentages in `x` and `y`.
- `z`, `rotateX`, `rotateY`, `skewX` and `skewY`.
- Elastic and bounce easings, `{ steps }` and functions in `ease`.
- `times` and `eases` for keyframes.
- `from` and `columns` options in `stagger()`.
- `duration` and `bounce` for springs.
- `quickTo()`, `context()` and `media()`.
- `inertia` in `drag()`.
- `height: 'auto'` and `width: 'auto'`.
- `motionPath()` in `noctide/path`.
- `morph()` in `noctide/morph`.
- `start`, `end`, `smooth` and `snap` in `onScroll()`.

### Changed

- `seek()` also works on a finished playback.
- `onScroll()` rejects a cue that repeats forever.

### Fixed

- A `translate` in percentages from CSS is kept.
- `seek()` on a held playback now renders right away.

## 0.12.0 - 2026-12-27

### Added

- `splitText()`, `bind()` for plain objects and SVG attributes, and `onFrame()`.
- `repeat` and `yoyo` for `seq` and `par`.
- `onStart`, `onUpdate` and `onComplete` in cues, and functions in `call`.
- Relative values: `'+=50'`, `'-=10'` and `'*=2'`.
- Strings with numbers inside, such as `clip-path` and `box-shadow`.
- `lab()`, `lch()`, `oklab()` and `oklch()` colors.
- `leave` option in `onView()` and `axis` option in `onScroll()`.
- `defineCue()` and `{ cue, with }`, to reuse scenes by name, also from JSON.

### Changed

- `stagger()` also takes any iterable and a delay function.
- `noctide.type()` is now `typewrite(noctide, ...)`.
- `reach` and its helpers are imported from `noctide/reach`, and `rope` and `segments` from `noctide/rope`.
- `typewrite` is imported from `noctide/typewriter`.
- `{name}` in `typewrite()` adds the class `name`. `wave` and `shake` no longer come with CSS. Each of those characters gets `--i` instead of an animation delay.

### Fixed

- `grad` hues in `hsl()`.
- A step with no duration now waits for its `delay`.
- `typewrite()` no longer needs `Intl.Segmenter`.

### Removed

- `enter`, `exit`, `crossfade`, `flash`, `throughBlack`, `impact`, `camera` and `focus`. Write them as functions that return a cue.
- The built-in `shake`, `float` and `breathe` effects. Write them with `defineFx()`.

## 0.11.0 - 2026-12-26

### Added

- `rope()`: ropes, chains and tails that fall and swing.
- `reach()`: two-joint inverse kinematics for limbs built from nested elements.
- `aim()`, `chain()`, `pivot()`, `pose()` `toLocal()`, `flat()` and `pointsFrom()`, with angle limits and SVG support.

## 0.10.2 - 2026-12-24

### Changed

- Maintenance release. No API changes.

## 0.10.1 - 2026-12-23

### Changed

- New package description. The code did not change.

## 0.10.0 - 2026-12-22

### Added

- `drag()`, with mouse, touch and pen. Supports axis lock, bounds and snap back.

## 0.9.0 - 2026-12-22

### Added

- `enter` and `leave` options in `flip`, to animate added and removed elements.

## 0.8.0 - 2026-12-22

- First version published to npm.

