# Changelog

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
