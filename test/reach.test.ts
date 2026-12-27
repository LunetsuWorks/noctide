import { reach, aim, chain, toLocal, pose, flat, type Limb, type Point } from '../src/reach.js';

let passed = 0;
function ok(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  passed++;
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

const turn = (p: Point, around: Point, deg: number): Point => {
  const a = (deg * Math.PI) / 180;
  const x = p.x - around.x;
  const y = p.y - around.y;
  return { x: around.x + x * Math.cos(a) - y * Math.sin(a), y: around.y + x * Math.sin(a) + y * Math.cos(a) };
};
/** Where the tip ends up with nested CSS rotations. */
const tipAfter = (l: Limb, r: { root: number; joint: number }) => turn(turn(l.tip, l.joint, r.joint), l.root, r.root);

const arm: Limb = { root: { x: 0, y: 0 }, joint: { x: -40, y: 60 }, tip: { x: -30, y: 130 } };

const rest = reach(arm, arm.tip);
ok(near(rest.root, 0) && near(rest.joint, 0) && rest.reached, 'the rest pose needs no rotation');

for (const target of [
  { x: 50, y: 80 },
  { x: -90, y: 20 },
  { x: 0, y: -100 },
  { x: 70, y: -10 },
]) {
  const r = reach(arm, target);
  const end = tipAfter(arm, r);
  ok(r.reached && near(end.x, target.x) && near(end.y, target.y), `tip reaches ${target.x},${target.y}`);
}

const far = reach(arm, { x: 1000, y: 0 });
const stretched = tipAfter(arm, far);
ok(!far.reached && near(stretched.y, 0) && stretched.x > 0, 'a far target stretches the limb toward it');

ok(!reach(arm, arm.root).reached, 'a target that is too close is reported');

const straight: Limb = { root: { x: 0, y: 0 }, joint: { x: 0, y: 50 }, tip: { x: 0, y: 100 } };
const one = reach({ ...straight, bend: 1 }, { x: 0, y: 60 });
const other = reach({ ...straight, bend: -1 }, { x: 0, y: 60 });
ok(near(one.root, -other.root) && !near(one.root, 0), 'bend picks the side of the joint');

let threw = false;
try {
  reach({ root: { x: 0, y: 0 }, joint: { x: 0, y: 0 }, tip: { x: 1, y: 1 } }, { x: 1, y: 1 });
} catch {
  threw = true;
}
ok(threw, 'a part without length throws');

ok(near(aim({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }), 90), 'aim turns toward the target');

const tail: Point[] = [0, 1, 2, 3, 4].map((i) => ({ x: i * 40, y: 0 }));
for (const target of [
  { x: 60, y: 90 },
  { x: 100, y: 0 },
  { x: -50, y: -60 },
]) {
  const c = chain(tail, target);
  // walk the nested rotations the way CSS applies them
  let pts = tail.map((p) => ({ ...p }));
  for (let i = c.turns.length - 1; i >= 0; i--) pts = pts.map((p, j) => (j > i ? turn(p, tail[i]!, c.turns[i]!) : p));
  const end = pts[pts.length - 1]!;
  ok(c.reached && Math.hypot(end.x - target.x, end.y - target.y) < 0.5, `chain reaches ${target.x},${target.y}`);
}
ok(!chain(tail, { x: 900, y: 0 }).reached, 'a far target is reported');

const mirrored = { a: -2, b: 0, c: 0, d: 2, e: 100, f: 10 };
const local = toLocal({ x: 80, y: 30 }, mirrored);
ok(near(local.x, 10) && near(local.y, 10), 'toLocal undoes a mirrored, scaled parent');

const cue = pose(['#a', '#b'], [10, -5], { duration: 200 }) as { par: unknown[] };
ok(cue.par.length === 2, 'pose builds one animation per element');

const stiff = reach({ ...arm, limits: { joint: [-10, 10] } }, { x: 50, y: 80 });
ok(!stiff.reached && Math.abs(stiff.joint) <= 10, 'reach keeps the joint inside its limits');

const bent = chain(
  tail,
  { x: 60, y: 90 },
  50,
  tail.slice(1).map(() => [-20, 20] as const),
);
ok(
  bent.turns.every((v) => Math.abs(v) <= 20 + 1e-9),
  'chain keeps every joint inside its limits',
);

const turns = reach(arm, { x: 50, y: 80 });
const [upperKeys, lowerKeys] = flat(arm, turns);
const attached = lowerKeys.rotate.every((_, i) => {
  const elbow = turn(arm.joint, arm.root, upperKeys.rotate[i]!);
  return Math.hypot(arm.joint.x + lowerKeys.x[i]! - elbow.x, arm.joint.y + lowerKeys.y[i]! - elbow.y) < 1e-6;
});
ok(attached, 'flat keeps sibling elements attached on every keyframe');

const wide = reach(
  { root: { x: 0, y: 0 }, joint: { x: 50, y: 0 }, tip: { x: 100, y: 0 }, limits: { root: [90, 270] } },
  { x: -80, y: -60 },
);
ok(wide.root >= 90 && wide.root <= 270, 'limits work past 180 degrees');

console.log(`reach: ${passed} checks passed`);
