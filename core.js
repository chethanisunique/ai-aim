// Pure logic: sensitivity maths, flick analysis, sens fitting, coaching.
// No DOM here, so it can be tested with `node test.js`.
(function (root) {
  'use strict';

  const YAW = 0.07; // Valorant: degrees turned per mouse count at sens 1
  const GAME_YAW = { 'CS2 / Apex': 0.022, 'Overwatch 2 / CoD': 0.0066 };

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  const quantile = (a, q) => {
    const s = [...a].sort((x, y) => x - y);
    const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return s[lo] + (s[hi] - s[lo]) * (i - lo);
  };
  // Small seeded random generator (mulberry32) so tests and paths are repeatable.
  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(a, rand) {
    const out = [...a];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // ---------- sensitivity ----------
  const cm360 = (dpi, sens) => (360 / (YAW * sens * dpi)) * 2.54;
  const convertSens = (sens, yaw) => (sens * yaw) / YAW;

  // Reads a 10 cm slide. Turning per mouse count is already right whatever the DPI,
  // so only a mismatch that equals the Windows display scaling needs correcting.
  // Any other mismatch means the DPI number typed in is wrong.
  function readRuler(counts, dpi, scaling) {
    counts = Math.abs(counts);
    if (counts < 100) return { kind: 'click', scale: 1 };
    const seen = counts / (10 / 2.54), ratio = dpi / seen;
    const close = x => Math.abs(ratio / x - 1) < 0.08;
    if (close(1)) return { kind: 'ok', seen, scale: 1 };
    if (close(scaling)) return { kind: 'scaling', seen, scale: scaling };
    if (close(1 / scaling)) return { kind: 'scaling', seen, scale: 1 / scaling };
    return { kind: 'dpi', seen, scale: 1, suggest: Math.max(100, Math.round(seen / 50) * 50) };
  }

  // Starting point before any testing: grip style, limited by mousepad width
  // (a 180 has to fit in 80% of the pad).
  function starterSens(dpi, style, padCm) {
    const edpi = { wrist: 380, mixed: 300, arm: 230 }[style];
    const minEdpi = (180 / YAW) * 2.54 / (padCm * 0.8);
    return Math.max(edpi, minEdpi) / dpi;
  }

  // ---------- flicks ----------
  // Fitts' law difficulty: far and small targets are worth more bits.
  const bits = (dist, radius) => Math.log2(dist / (2 * radius) + 1);

  // samples: [{t (ms since spawn), yaw, pitch}], first one is the view at spawn.
  // landing = how much of the distance the first big swipe covered (1 = perfect).
  function analyseFlick(samples, target) {
    if (samples.length < 4) return null;
    const s0 = samples[0];
    const dy = target.yaw - s0.yaw, dp = target.pitch - s0.pitch;
    const D = Math.hypot(dy, dp);
    if (D < 1) return null;
    const proj = s => ((s.yaw - s0.yaw) * dy + (s.pitch - s0.pitch) * dp) / (D * D);
    let react = null, peak = 0, peakI = 0;
    const speed = [0];
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i];
      if (react === null && Math.hypot(b.yaw - s0.yaw, b.pitch - s0.pitch) > 0.4) react = b.t;
      const v = Math.hypot(b.yaw - a.yaw, b.pitch - a.pitch) / Math.max(1, b.t - a.t);
      speed.push(v);
      if (v > peak) { peak = v; peakI = i; }
    }
    if (react === null) return null;
    let end = samples.length - 1;
    for (let i = peakI + 1; i < samples.length; i++) {
      if (speed[i] < peak * 0.15) { end = i; break; }
    }
    return { react, landing: proj(samples[end]), dist: D, dir: dy < 0 ? 'left' : 'right' };
  }

  // ---------- sens finder ----------
  const MULTS = [0.7, 0.84, 1, 1.19, 1.42];

  // Round 2 is round 1 reversed, so warming up or getting tired cancels out.
  function finderOrder(rand) {
    const a = shuffle(MULTS, rand);
    return [...a, ...[...a].reverse()];
  }

  // Least squares y = a + bx + cx^2, then the best x inside [lo, hi].
  function fitPeak(pts, lo, hi) {
    const S = [0, 0, 0, 0, 0], T = [0, 0, 0];
    for (const { x, y } of pts) {
      let p = 1;
      for (let k = 0; k < 5; k++) { S[k] += p; if (k < 3) T[k] += p * y; p *= x; }
    }
    const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
      - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
      + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const M = [[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]];
    const d = det(M);
    const [a, b, c] = [0, 1, 2].map(col =>
      det(M.map((row, r) => row.map((v, k) => (k === col ? T[r] : v)))) / d);
    const f = x => a + b * x + c * x * x;
    let best = f(lo) > f(hi) ? lo : hi;
    if (c < 0) best = clamp(-b / (2 * c), lo, hi);
    return { x: best, f };
  }

  // sessions: [[{mult, flicks:[bits/s], track:[0..1 per second]}]], all around the
  // same base sens. Fits a curve, then redraws it many times using the leftover
  // scatter between blocks to see how stable the answer is.
  function recommend(sessions, base, seed = 7) {
    const rand = rng(seed);
    const lo = Math.log(MULTS[0]), hi = Math.log(MULTS[MULTS.length - 1]);
    const pts = sessions.flatMap(blocks => {
      const raw = blocks.map(b => ({
        x: Math.log(b.mult),
        f: mean(b.flicks),
        t: mean(b.track),
      }));
      const mf = mean(raw.map(r => r.f)) || 1, mt = mean(raw.map(r => r.t)) || 1;
      return raw.map(r => ({ x: r.x, y: 0.75 * (r.f / mf) + 0.25 * (r.t / mt) }));
    });
    const { f } = fitPeak(pts, lo, hi);
    const widen = Math.sqrt(pts.length / (pts.length - 3)); // the fit hides some scatter
    const left = pts.map(p => (p.y - f(p.x)) * widen);
    const peaks = [];
    for (let i = 0; i < 500; i++) {
      peaks.push(fitPeak(pts.map(p => ({ x: p.x, y: f(p.x) + left[Math.floor(rand() * left.length)] })), lo, hi).x);
    }
    const best = Math.exp(quantile(peaks, 0.5));
    const low = Math.exp(quantile(peaks, 0.05)), high = Math.exp(quantile(peaks, 0.95));
    const scores = MULTS.map(m => ({
      sens: base * m,
      score: mean(pts.filter(p => Math.abs(p.x - Math.log(m)) < 1e-6).map(p => p.y)) * 100,
    }));
    const spread = high / low;
    const confidence = spread < 1.25 ? 'high' : spread < 1.5 ? 'medium' : 'low';
    let verdict = 'change';
    if (confidence === 'low') verdict = 'unsure';
    else if (low <= 1.03 && high >= 0.97) verdict = 'keep';
    else if (best < MULTS[0] * 1.04 || best > MULTS[4] / 1.04) verdict = 'edge';
    return { sens: base * best, low: base * low, high: base * high, scores, confidence, verdict };
  }

  // ---------- auto-adjust ----------
  // Watches groups of 8 flicks and nudges the trainer's sens. Every time the
  // direction flips the largest allowed nudge halves, so it homes in and settles.
  const AUTO_GROUP = 8;
  const GOAL_LANDING = 0.96; // good players land just short, then finish
  const freshAuto = sens => ({ base: sens, sens, limit: 0.06, dir: 0, calm: 0, settled: false, flicks: [], log: [] });

  // Returns null until a group is complete, then {dir, reason}.
  function autoStep(auto, flick) {
    if (auto.settled || !flick || flick.dist < 6) return null;
    auto.flicks.push(flick.landing);
    if (auto.flicks.length < AUTO_GROUP) return null;
    const land = quantile(auto.flicks, 0.5);
    const spread = quantile(auto.flicks, 0.75) - quantile(auto.flicks, 0.25);
    auto.flicks = [];
    const err = land - GOAL_LANDING;
    let change = 0, reason = 'swipes landing well';
    if (err > 0.05) { change = -Math.min(auto.limit, err * 0.5); reason = 'you were overshooting'; }
    else if (err < -0.07) { change = Math.min(auto.limit, -err * 0.5); reason = 'you were stopping short'; }
    else if (spread > 0.3) { change = -Math.min(auto.limit, 0.02); reason = 'swipes were scattered'; }
    const dir = Math.sign(change);
    if (dir) {
      if (auto.dir && dir !== auto.dir) auto.limit /= 2;
      auto.dir = dir;
      auto.calm = 0;
      auto.sens = clamp(auto.sens * (1 + change), auto.base * 0.6, auto.base * 1.6);
    } else auto.calm++;
    auto.settled = auto.calm >= 4 || auto.limit < 0.01;
    auto.log.push(auto.sens);
    return { dir, reason };
  }

  // ---------- adaptive training ----------
  // Six kinds of flick; the ones you are slow at get picked more often.
  const BUCKETS = [
    { id: 'left-far', name: 'far left', min: -36, max: -20 },
    { id: 'left-mid', name: 'mid left', min: -20, max: -9 },
    { id: 'left-near', name: 'close left', min: -9, max: -3 },
    { id: 'right-near', name: 'close right', min: 3, max: 9 },
    { id: 'right-mid', name: 'mid right', min: 9, max: 20 },
    { id: 'right-far', name: 'far right', min: 20, max: 36 },
  ];
  const freshCosts = () => BUCKETS.map(() => 1);

  function pickBucket(costs, rand) {
    const w = costs.map(c => c * c);
    let r = rand() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0) return i;
    return w.length - 1;
  }
  const parTime = b => 0.32 + 0.16 * b; // seconds a solid flick of b bits takes
  function updateCost(costs, i, seconds, b, misses) {
    const cost = clamp(seconds / parTime(b) + 0.3 * misses, 0.4, 3);
    costs[i] = costs[i] * 0.85 + cost * 0.15;
  }
  function stepLevel(level, outcome) {
    const d = { fast: 1.6, hit: 0.5, miss: -1.8, timeout: -3 }[outcome];
    return clamp(level + d, 0, 100);
  }

  // ---------- coach ----------
  const DRILLS = {
    heads: { name: 'Head clicks', dur: 45, about: 'Bots at head height. Heads die in one shot, bodies take four.' },
    peek: { name: 'Peek duel', dur: 45, about: 'A bot swings out from cover. Kill it before it kills you.' },
    micro: { name: 'Micro-adjust', dur: 45, about: 'Tiny corrections of a few degrees, like fixing a near miss.' },
    flick: { name: 'Flicks', dur: 45, about: 'One target at a time, spawning more where you are slowest.' },
    track: { name: 'Tracking', dur: 45, about: 'Stay on a strafing target. Useful for sprays and Odin or Ares fights.' },
  };

  function coachNotes(s) {
    const out = [];
    if (s.drill === 'track') {
      out.push(s.onTarget < 0.5
        ? 'You were off target more than half the time. Match its speed first, then close the gap, instead of chasing in jerks.'
        : 'Good contact. Now focus on the direction changes, which is where most of the remaining time is lost.');
      return out;
    }
    if (s.acc < 0.7) out.push(`Only ${Math.round(s.acc * 100)}% of shots hit. Wait until the crosshair is on the target before you click; speed will follow.`);
    if (s.landing > 1.05) out.push(`Your first swipe overshoots by about ${Math.round((s.landing - 1) * 100)}%. Swipe a little softer. If this happens every run, your sens may be too high.`);
    else if (s.landing && s.landing < 0.85) out.push(`Your first swipe stops about ${Math.round((1 - s.landing) * 100)}% short. Commit to the full distance. If this happens every run, your sens may be too low.`);
    if (s.left && s.right) {
      const gap = s.left / s.right;
      if (gap > 1.15) out.push(`You are ${Math.round((gap - 1) * 100)}% slower to the left than to the right. Expect more left targets next run.`);
      else if (gap < 1 / 1.15) out.push(`You are ${Math.round((1 / gap - 1) * 100)}% slower to the right than to the left. Expect more right targets next run.`);
    }
    if (s.headRate !== null && s.headRate !== undefined && s.headRate < 0.6) out.push('Many hits landed on the body. Keep the crosshair at head height while you move it sideways.');
    if (s.drill === 'peek' && s.deaths > s.kills) out.push('The bot is winning most duels. Hold your crosshair a little outside the edge of the cover, not on the wall.');
    if (s.acc > 0.92 && out.length < 2) out.push('Very clean accuracy. You have room to push the speed.');
    if (!out.length) out.push('Balanced run with no obvious leak. Repeat it and try to hold the higher level for longer.');
    return out.slice(0, 3);
  }

  function nextDrill(history) {
    const last = {};
    for (const r of history) last[r.drill] = r;
    const ids = Object.keys(DRILLS);
    const untried = ids.find(id => !last[id]);
    if (untried) {
      const done = ids.filter(id => last[id]).length;
      return { drill: untried, why: done
        ? `You have tried ${done} of 5 drills. The coach needs one run of each to find your weak spot.`
        : 'Start here. It is the closest to what wins Valorant fights, and it gives the coach a baseline.' };
    }
    const land = history.slice(-6).filter(r => r.landing).map(r => r.landing);
    const latest = history[history.length - 1].drill;
    if (land.length >= 3 && mean(land) > 1.06 && latest !== 'micro') {
      return { drill: 'micro', why: 'You keep overshooting on recent runs. This drill trains the small correction after the swipe.' };
    }
    const weakest = ids.filter(id => id !== latest).sort((a, b) => last[a].level - last[b].level)[0];
    return { drill: weakest, why: `At level ${Math.round(last[weakest].level)}, this is your lowest drill apart from the one you just played.` };
  }

  const api = { YAW, GAME_YAW, MULTS, BUCKETS, DRILLS, clamp, mean, quantile, rng, shuffle, cm360, convertSens, readRuler,
    starterSens, bits, analyseFlick, finderOrder, fitPeak, recommend, freshCosts, pickBucket, parTime,
    updateCost, stepLevel, freshAuto, autoStep, coachNotes, nextDrill };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Core = api;
})(this);
