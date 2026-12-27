import { rope, segments } from '../src/rope.js';

let passed = 0;
function ok(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  passed++;
}
const line = [0, 1, 2, 3, 4].map((i) => ({ x: i * 25, y: 0 }));
const run = (r: ReturnType<typeof rope>, ms: number, frame: number) => {
  for (let t = 0; t < ms - 1e-6; t += frame) r.step(frame);
};
const worstStretch = (r: ReturnType<typeof rope>) =>
  Math.max(...r.points.slice(1).map((p, i) => Math.abs(Math.hypot(p.x - r.points[i]!.x, p.y - r.points[i]!.y) - 25)));

const hanging = rope(line);
run(hanging, 15000, 1000 / 60);
ok(hanging.points[0]!.x === 0 && hanging.points[0]!.y === 0, 'the pinned point stays');
ok(Math.abs(hanging.points[4]!.x) < 3 && hanging.points[4]!.y > 90, 'a free rope ends up hanging');
ok(worstStretch(hanging) < 2, 'segments keep their length');

const bridge = rope(line, { pin: [0, 4] });
run(bridge, 3000, 1000 / 60);
ok(bridge.points[4]!.x === 100 && bridge.points[2]!.y > 0, 'two pinned ends sag in the middle');

const fast = rope(line);
const slow = rope(line);
run(fast, 1000, 1000 / 120);
run(slow, 1000, 1000 / 30);
ok(Math.abs(fast.points[4]!.x - slow.points[4]!.x) < 1e-6, 'the frame rate does not change the result');

bridge.hold(2, { x: 50, y: 60 });
run(bridge, 500, 1000 / 60);
ok(bridge.points[2]!.y === 60, 'a held point follows the caller');
bridge.release(2);
run(bridge, 500, 1000 / 60);
ok(bridge.points[2]!.y !== 60, 'a released point moves again');

const coiled = rope(
  line.map(() => ({ x: 0, y: 0 })),
  { length: 25 },
);
run(coiled, 4000, 1000 / 60);
ok(coiled.points[4]!.y > 90 && worstStretch(coiled) < 2, 'a coiled rope unrolls');

let threw = false;
try {
  rope([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);
} catch {
  threw = true;
}
ok(threw, 'overlapping points need a length');

const [link] = segments([
  { x: 0, y: 0 },
  { x: 0, y: 10 },
]);
ok(link!.y === 5 && link!.angle === 90 && link!.length === 10, 'segments describes each link');

console.log(`rope: ${passed} checks passed`);
