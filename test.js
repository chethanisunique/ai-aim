// Run with: node test.js
const assert = require('assert');
const C = require('./core.js');
const near = (a, b, tol) => assert(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

// Known values: 800 DPI at 0.35 is about 46.7 cm/360; CS2 1.0 is Valorant 0.314.
near(C.cm360(800, 0.35), 46.65, 0.1);
near(C.convertSens(1, 0.022), 0.3143, 0.001);

// Ruler check: 10 cm at 800 DPI is 3150 counts.
assert.strictEqual(C.readRuler(3150, 800, 1.75).kind, 'ok');
assert.strictEqual(C.readRuler(5, 800, 1.75).kind, 'click');
assert.strictEqual(C.readRuler(3150 / 1.75, 800, 1.75).scale, 1.75);
assert.deepStrictEqual((({ kind, scale, suggest }) => [kind, scale, suggest])(C.readRuler(-6300, 800, 1.75)), ['dpi', 1, 1600]);

// Starter sens respects a tiny mousepad.
near(C.starterSens(800, 'arm', 90) * 800, 230, 0.01);
assert(C.starterSens(800, 'arm', 25) * 800 > 300);

// A swipe that goes 10% too far and then comes back is read as an overshoot.
const path = [0, 0, 0, 2, 8, 16, 21, 22, 22, 21, 20, 20].map((yaw, i) => ({ t: i * 16, yaw, pitch: 0 }));
const f = C.analyseFlick(path, { yaw: 20, pitch: 0 });
near(f.landing, 1.1, 0.02);
assert.strictEqual(f.react, 48);

const peak = C.fitPeak([-2, -1, 0, 1, 2].map(x => ({ x, y: 5 - (x - 0.5) ** 2 })), -2, 2);
near(peak.x, 0.5, 1e-9);

// Simulated players whose true best sens is known.
function session(bestMult, strength, seed) {
  const r = C.rng(seed);
  const noise = () => (r() + r() + r() - 1.5) / 1.5;
  return C.finderOrder(r).map(mult => {
    // the last part is focus drifting from block to block
    const skill = (1 - strength * Math.log(mult / bestMult) ** 2) * (1 + 0.06 * noise());
    return {
      mult,
      flicks: Array.from({ length: 12 }, () => 4 * skill * (1 + 0.35 * noise())),
      track: Array.from({ length: 6 }, () => 0.6 * skill * (1 + 0.3 * noise())),
    };
  });
}
let err = 0;
for (let s = 1; s <= 40; s++) err += Math.abs(Math.log(C.recommend([session(0.85, 1.5, s)], 0.4).sens / 0.34));
console.log('average sens finder error, one test, clear preference:', (err / 40 * 100).toFixed(1) + '%');
assert(err / 40 < 0.1);

// When sens makes no difference it must rarely claim that a change is needed.
let wrong = 0;
for (let s = 1; s <= 100; s++) {
  const v = C.recommend([session(1, 0, s)], 0.4).verdict;
  if (v === 'change' || v === 'edge') wrong++;
}
console.log('false "change your sens" verdicts when sens does not matter:', wrong + '/100');
assert(wrong <= 15);

// Weak spots are served more often.
const costs = C.freshCosts(); costs[0] = 2;
const r = C.rng(3); let hits = 0;
for (let i = 0; i < 2000; i++) if (C.pickBucket(costs, r) === 0) hits++;
near(hits / 2000, 4 / 9, 0.05);

// Auto-adjust: a player whose hand is used to 0.30 starts at 0.42 (then at 0.22).
for (const start of [0.42, 0.22]) {
  const a = C.freshAuto(start), rr = C.rng(11);
  let n = 0;
  while (!a.settled && n < 600) {
    n++;
    C.autoStep(a, { dist: 20, landing: 0.96 * (a.sens / 0.30) ** 0.8 + (rr() - 0.5) * 0.24 });
  }
  console.log(`auto-adjust from ${start}: settled at ${a.sens.toFixed(3)} after ${n} flicks (true 0.300)`);
  assert(a.settled);
  near(a.sens, 0.30, 0.03);
}
assert.strictEqual(C.autoStep(C.freshAuto(0.3), null), null);

assert.strictEqual(C.nextDrill([]).drill, 'heads');
assert.strictEqual(C.nextDrill([{ drill: 'heads', level: 20 }]).drill, 'peek');
console.log('all tests passed');
