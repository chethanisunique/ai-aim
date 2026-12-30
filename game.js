// The 3D range: mouse look with Valorant's real turn rate, targets, drills, HUD.
(function () {
  'use strict';
  const C = window.Core;
  const RAD = Math.PI / 180;
  const VFOV = 2 * Math.atan(Math.tan(51.5 * RAD) * 9 / 16); // Valorant: 103 degrees wide at 16:9
  const HEAD = 0.14, BODY_W = 0.25, FLOOR = -1.6;

  const canvas = document.getElementById('range');
  const ctx = canvas.getContext('2d');
  let run = null; // the current run, or null in the menus
  let view = { yaw: 0, pitch: 0 };
  let W = 0, H = 0, focal = 1, dpr = 1;

  // ---------- sound ----------
  let audio;
  function beep(freq, len, vol) {
    if (!run || !run.opts.sound) return;
    audio = audio || new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + len);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + len);
  }
  const sounds = {
    kill: () => beep(1150, 0.12, 0.16), body: () => beep(420, 0.07, 0.12),
    miss: () => beep(160, 0.06, 0.1), dead: () => beep(90, 0.3, 0.2),
  };

  // ---------- projection ----------
  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // draw in CSS pixels at any display scaling
    focal = H / 2 / Math.tan(VFOV / 2);
  }
  function toView([x, y, z]) {
    const cy = Math.cos(view.yaw * RAD), sy = Math.sin(view.yaw * RAD);
    const cp = Math.cos(view.pitch * RAD), sp = Math.sin(view.pitch * RAD);
    const z1 = x * sy + z * cy;
    return [x * cy - z * sy, y * cp - z1 * sp, y * sp + z1 * cp];
  }
  const toScreen = v => [W / 2 + focal * v[0] / v[2], H / 2 - focal * v[1] / v[2]];
  const point = (yaw, pitch, d) => [
    Math.sin(yaw * RAD) * Math.cos(pitch * RAD) * d, Math.sin(pitch * RAD) * d,
    Math.cos(yaw * RAD) * Math.cos(pitch * RAD) * d];

  function poly(points, fill) {
    const near = 0.1, v = points.map(toView), out = [];
    v.forEach((a, i) => { // clip against the near plane
      const b = v[(i + 1) % v.length];
      if (a[2] >= near) out.push(a);
      if ((a[2] >= near) !== (b[2] >= near)) {
        const t = (near - a[2]) / (b[2] - a[2]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, near]);
      }
    });
    if (out.length < 3) return;
    ctx.beginPath();
    out.forEach((p, i) => { const s = toScreen(p); if (i) ctx.lineTo(s[0], s[1]); else ctx.moveTo(s[0], s[1]); });
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  }
  function line(a, b) {
    let p = toView(a), q = toView(b);
    if (p[2] < 0.1 && q[2] < 0.1) return;
    if (p[2] < 0.1 || q[2] < 0.1) {
      const t = (0.1 - p[2]) / (q[2] - p[2]);
      const m = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, 0.1];
      if (p[2] < 0.1) p = m; else q = m;
    }
    const s = toScreen(p), e = toScreen(q);
    ctx.moveTo(s[0], s[1]); ctx.lineTo(e[0], e[1]);
  }

  function drawRoom() {
    ctx.fillStyle = '#3b4a4d'; ctx.fillRect(0, 0, W, H);
    const R = 32, T = 9;
    poly([[-R, FLOOR, -R], [R, FLOOR, -R], [R, FLOOR, R], [-R, FLOOR, R]], '#2b3638');
    poly([[-R, T, -R], [R, T, -R], [R, T, R], [-R, T, R]], '#323f42');
    ctx.beginPath();
    for (let i = -R; i <= R; i += 4) {
      line([i, FLOOR, -R], [i, FLOOR, R]); line([-R, FLOOR, i], [R, FLOOR, i]);
      line([i, FLOOR, R], [i, T, R]); line([-R, FLOOR, i], [-R, T, i]); line([R, FLOOR, i], [R, T, i]);
    }
    for (const y of [FLOOR, 0, T]) { // the line at y=0 is head height
      line([-R, y, R], [R, y, R]); line([-R, y, -R], [-R, y, R]); line([R, y, -R], [R, y, R]);
    }
    ctx.strokeStyle = 'rgba(200,220,215,.16)'; ctx.lineWidth = 1; ctx.stroke();
  }

  function drawTarget(t) {
    const c = toView(point(t.yaw, t.pitch, t.d));
    if (c[2] < 0.1) return;
    const [x, y] = toScreen(c), r = focal * Math.sin(t.r * RAD) * t.d / c[2];
    ctx.fillStyle = run.opts.color;
    if (t.bot) {
      const w = BODY_W / t.d / RAD, base = point(t.yaw, 0, t.d)[1];
      const col = (yaw, h) => { const p = point(yaw, 0, t.d); return [p[0], base + h, p[2]]; };
      const headY = Math.sin(t.pitch * RAD) * t.d;
      ctx.globalAlpha = 0.55;
      poly([col(t.yaw - w, headY - HEAD), col(t.yaw + w, headY - HEAD),
        col(t.yaw + w * 0.7, headY - 1.6), col(t.yaw - w * 0.7, headY - 1.6)], run.opts.color);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = run.opts.color;
    ctx.beginPath(); ctx.arc(x, y, Math.max(r, 1.5), 0, 7); ctx.fill();
  }

  // ---------- targets ----------
  const rand = Math.random;
  const lerpGeo = (a, b, level) => a * Math.pow(b / a, level / 100);
  function ball(yaw, pitch, r) { return { yaw, pitch, r, d: 10, hp: 1 }; }
  function bot(yaw, pitch, r) { return { yaw, pitch, r, d: HEAD / Math.sin(r * RAD), hp: 4, bot: true }; }

  function aimAt(t) { // 'head', 'body' or null
    const a = point(view.yaw, view.pitch, 1), b = point(t.yaw, t.pitch, 1);
    const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (Math.acos(C.clamp(dot, -1, 1)) / RAD <= t.r) return 'head';
    if (!t.bot) return null;
    const dp = view.pitch - t.pitch;
    return Math.abs(view.yaw - t.yaw) < BODY_W / t.d / RAD && dp < 0 && dp > -1.6 / t.d / RAD ? 'body' : null;
  }

  // ---------- drills: each has start, update, shoot, draw ----------
  function clickDrill(kind) {
    return {
      spawn(now) {
        const from = run.last || { yaw: 0, pitch: 0 };
        let i = C.pickBucket(run.costs, rand), yaw, pitch = 0, r;
        if (kind === 'micro') {
          i = null;
          yaw = from.yaw + (1.5 + rand() * 4) * (rand() < 0.5 ? -1 : 1);
          pitch = C.clamp(from.pitch + (rand() - 0.5) * 4, -6, 6);
          if (Math.abs(yaw) > 40) yaw = from.yaw - (yaw - from.yaw);
          r = lerpGeo(1.0, 0.28, run.level);
        } else {
          let b = C.BUCKETS[i], step = b.min + rand() * (b.max - b.min);
          if (Math.abs(from.yaw + step) > 45) { step = -step; i = 5 - i; }
          yaw = from.yaw + step;
          if (kind === 'flick') pitch = (rand() - 0.5) * 16;
          r = kind === 'heads' ? lerpGeo(1.3, 0.35, run.level) : lerpGeo(2.2, 0.55, run.level);
        }
        run.target = (kind === 'heads' ? bot : ball)(yaw, pitch, r);
        beginShot(now, i);
      },
      start(now) { this.spawn(now); },
      update(now) {
        if (now - run.shot.t0 > 3500) { finishShot(now, 'timeout'); this.spawn(now); }
      },
      shoot(now) {
        const hit = damage(aimAt(run.target));
        if (hit) { finishShot(now, 'kill'); this.spawn(now); }
      },
      draw() { drawTarget(run.target); },
    };
  }

  function beginShot(now, bucket) {
    const t = run.target;
    const dist = Math.hypot(t.yaw - view.yaw, t.pitch - view.pitch);
    run.shot = { t0: now, bucket, misses: 0, bits: C.bits(dist, t.r), dir: t.yaw < view.yaw ? 'left' : 'right',
      samples: [{ t: 0, yaw: view.yaw, pitch: view.pitch }] };
  }
  // Counts a click; returns true when the target dies.
  function damage(part) {
    run.shots++;
    if (!part) { run.shot.misses++; sounds.miss(); return false; }
    run.hits++;
    if (part === 'head') run.heads++;
    run.target.hp -= part === 'head' ? 99 : 1;
    if (run.target.hp > 0) { sounds.body(); return false; }
    sounds.kill();
    return true;
  }
  function finishShot(now, outcome) {
    const s = run.shot, secs = (now - s.t0) / 1000;
    const flick = C.analyseFlick(s.samples, run.target);
    if (outcome === 'kill') { run.kills++; run.times.push(secs); }
    if (flick) { run.flicks.push(flick); }
    run.pace[s.dir].push(secs / C.parTime(s.bits));
    if (s.bucket !== null && s.bucket !== undefined) C.updateCost(run.costs, s.bucket, secs, s.bits, s.misses);
    run.level = C.stepLevel(run.level, outcome === 'timeout' ? 'timeout'
      : s.misses ? 'miss' : secs < C.parTime(s.bits) * 1.15 ? 'fast' : 'hit');
    run.levels.push(run.level);
    run.last = run.target;
    if (run.opts.auto && (run.drill === 'heads' || run.drill === 'flick')) {
      const step = C.autoStep(run.opts.auto, flick);
      if (step) {
        run.sens = run.opts.auto.sens;
        run.note = { until: now + 2600, text: step.dir
          ? `Sens ${step.dir > 0 ? 'up' : 'down'} to ${run.sens.toFixed(3)}: ${step.reason}`
          : run.opts.auto.settled ? `Sens settled at ${run.sens.toFixed(3)}` : `Sens stays at ${run.sens.toFixed(3)}: ${step.reason}` };
      }
    }
  }

  const peekDrill = {
    start(now) { this.next(now); },
    next(now) {
      const from = run.last ? run.last.yaw : 0;
      let yaw = from + (rand() - 0.5) * 24;
      if (Math.abs(yaw) > 35) yaw *= 0.5;
      const r = lerpGeo(1.2, 0.4, run.level);
      run.target = bot(yaw, 0, r);
      run.wall = { yaw, half: 5 };
      run.peek = { side: rand() < 0.5 ? -1 : 1, go: now + 600 + rand() * 1100, seen: false,
        speed: 5.4 / run.target.d / RAD, stop: 6.2 + rand() * 4 };
      run.shot = null;
    },
    update(now, dt) {
      const p = run.peek, t = run.target;
      if (now < p.go) return;
      const off = Math.min(p.stop, Math.abs(t.yaw - run.wall.yaw) + p.speed * dt);
      t.yaw = run.wall.yaw + p.side * off;
      if (!p.seen && off + t.r > run.wall.half) {
        p.seen = true;
        beginShot(now, null);
        run.shot.limit = lerpGeo(1500, 520, run.level);
      }
      if (p.seen && now - run.shot.t0 > run.shot.limit) {
        run.deaths++; sounds.dead(); run.flash = now + 180;
        finishShot(now, 'timeout'); this.next(now);
      }
    },
    shoot(now) {
      if (!run.peek.seen) { run.shots++; sounds.miss(); return; }
      const wall = Math.abs(view.yaw - run.wall.yaw) < run.wall.half;
      if (damage(wall ? null : aimAt(run.target))) { finishShot(now, 'kill'); this.next(now); }
    },
    draw() {
      drawTarget(run.target);
      const w = run.wall, d = run.target.d * 0.85;
      const at = (yaw, y) => { const p = point(yaw, 0, d); return [p[0], y, p[2]]; };
      poly([at(w.yaw - w.half, FLOOR), at(w.yaw + w.half, FLOOR), at(w.yaw + w.half, 2), at(w.yaw - w.half, 2)], '#8b9a94');
    },
  };

  // A strafing target. `fixed` is used by the sens finder so every sens gets the same path.
  function trackDrill(fixed) {
    const r = fixed ? C.rng(fixed) : rand;
    return {
      start(now) { run.target = fixed ? ball(view.yaw, view.pitch, 1.6) : bot(view.yaw, 0, lerpGeo(1.7, 0.6, run.level)); this.turn = 0; this.v = 12; run.secs = []; this.acc = 0; this.on = 0; },
      update(now, dt) {
        const t = run.target;
        if (now > this.turn) {
          const speed = fixed ? 14 : 8 + run.level * 0.2;
          this.v = -Math.sign(this.v) * speed * (0.7 + r() * 0.6);
          this.turn = now + 350 + r() * 650;
        }
        if (Math.abs(t.yaw) > 40) this.v = -Math.sign(t.yaw) * Math.abs(this.v);
        t.yaw += this.v * dt;
        if (aimAt(t)) this.on += dt;
        this.acc += dt;
        if (this.acc >= 1) {
          const share = this.on / this.acc;
          run.secs.push(share); this.acc = this.on = 0;
          if (!fixed) {
            run.level = C.clamp(run.level + (share > 0.75 ? 2 : share < 0.45 ? -2 : 0.3), 0, 100);
            run.levels.push(run.level);
            t.r = lerpGeo(1.7, 0.6, run.level); t.d = HEAD / Math.sin(t.r * RAD);
          }
        }
      },
      shoot() {},
      draw() { drawTarget(run.target); },
    };
  }

  // Blind sens test: 10 blocks, each 3 warm-up flicks, 12 scored flicks, 6 s tracking.
  const finderDrill = {
    start(now) { run.order = C.finderOrder(rand); run.blocks = []; run.seeds = [1 + rand() * 1e6 | 0, 1 + rand() * 1e6 | 0]; this.block(now); },
    block(now) {
      const i = run.blocks.length;
      run.sens = run.opts.sens * run.order[i];
      run.blocks.push({ mult: run.order[i], flicks: [], track: [] });
      const dists = [5, 8, 12, 16, 22, 30];
      this.queue = [...C.shuffle([-14, 10, 4], rand), ...C.shuffle([...dists, ...dists.map(d => -d)], rand)];
      this.phase = 'rest'; this.until = now + 2500; run.target = null;
      run.last = null; view.yaw = 0; view.pitch = 0;
    },
    spawn(now) {
      let step = this.queue.shift();
      const from = run.last ? run.last.yaw : 0;
      if (Math.abs(from + step) > 48) step = -step;
      run.target = ball(from + step, (rand() - 0.5) * 8, 1.1);
      beginShot(now, null);
    },
    end(now, timeout) {
      const s = run.shot;
      const secs = timeout ? 3.5 : (now - s.t0) / 1000 + 0.15 * s.misses;
      if (this.queue.length < 12) run.blocks[run.blocks.length - 1].flicks.push(s.bits / secs);
      run.last = run.target;
      if (this.queue.length) this.spawn(now);
      else {
        this.phase = 'track'; this.until = now + 6050;
        this.t = trackDrill(run.seeds[run.blocks.length > 5 ? 1 : 0]); this.t.start(now);
      }
    },
    update(now, dt) {
      if (this.phase === 'rest') { if (now > this.until) { this.phase = 'flick'; this.spawn(now); } }
      else if (this.phase === 'flick') { if (now - run.shot.t0 > 3000) this.end(now, true); }
      else {
        this.t.update(now, dt);
        if (now > this.until) {
          run.blocks[run.blocks.length - 1].track = run.secs.length ? run.secs : [0];
          if (run.blocks.length === 10) finish(); else this.block(now);
        }
      }
    },
    shoot(now) { if (this.phase === 'flick' && damage(aimAt(run.target))) this.end(now, false); },
    draw() {
      if (run.target) drawTarget(run.target);
      if (this.phase === 'rest') banner(`Part ${run.blocks.length} of 10`, 'New sens. Move around to feel it.');
      if (this.phase === 'track') hint('Stay on the target. No need to click.');
    },
  };

  // ---------- HUD ----------
  function text(s, x, y, size, align = 'center', alpha = 1) {
    ctx.font = `600 ${size}px Bahnschrift, "DIN Alternate", sans-serif`;
    ctx.textAlign = align; ctx.fillStyle = `rgba(240,244,238,${alpha})`;
    ctx.fillText(s, x, y);
  }
  function banner(a, b) { text(a, W / 2, H * 0.3, 40); text(b, W / 2, H * 0.3 + 34, 19, 'center', 0.8); }
  const hint = s => text(s, W / 2, H - 48, 18, 'center', 0.85);

  function drawHud(now) {
    const o = run.opts;
    ctx.fillStyle = o.crossColor;
    const g = o.crossGap, l = o.crossLen, w = 2, x = Math.round(W / 2), y = Math.round(H / 2);
    ctx.fillRect(x - g - l, y - 1, l, w); ctx.fillRect(x + g, y - 1, l, w);
    ctx.fillRect(x - 1, y - g - l, w, l); ctx.fillRect(x - 1, y + g, w, l);
    if (!g || !l) ctx.fillRect(x - 1, y - 1, 2, 2);
    if (now < run.flash) { ctx.fillStyle = 'rgba(200,40,20,.28)'; ctx.fillRect(0, 0, W, H); }
    if (run.drill === 'finder') return;
    if (run.startAt > now) { banner(C.DRILLS[run.drill].name, C.DRILLS[run.drill].about); return; }
    text(String(Math.max(0, Math.ceil((run.endAt - now) / 1000))), W / 2, 46, 32);
    text(`Level ${Math.round(run.level)}`, 28, 42, 20, 'left');
    const right = run.drill === 'track' ? `${Math.round(C.mean(run.secs || []) * 100)}% on target`
      : run.drill === 'peek' ? `${run.kills} won, ${run.deaths} lost` : `${run.kills} kills`;
    text(right, W - 28, 42, 20, 'right');
    if (run.note && now < run.note.until) hint(run.note.text);
  }

  // ---------- loop ----------
  function frame() {
    if (!run) return;
    requestAnimationFrame(frame);
    tick(performance.now());
  }
  function tick(real) {
    if (run.paused) { run.prev = real; return; }
    const step = Math.min(real - run.prev, 100);
    run.clock += step; run.prev = real;
    const now = run.clock;
    drawRoom();
    if (now >= run.startAt) {
      if (!run.started) { run.started = true; run.active.start(now); }
      if (run.shot && run.shot.samples) run.shot.samples.push({ t: now - run.shot.t0, yaw: view.yaw, pitch: view.pitch });
      if (now >= run.endAt) { finish(); return; }
      run.active.update(now, step / 1000);
      if (!run) return;
      run.active.draw();
    }
    drawHud(now);
  }
  // Clock time right now, including the part of the frame that has already passed.
  const nowClock = () => run.clock + C.clamp(performance.now() - run.prev, 0, 100);

  function look(dx, dy) {
    if (!run || run.paused) return;
    const k = C.YAW * run.sens * run.opts.countScale;
    view.yaw += dx * k;
    view.pitch = C.clamp(view.pitch - dy * k, -85, 85);
  }
  function shoot() { if (run && run.started && !run.paused) run.active.shoot(nowClock()); }

  function begin(drill, opts, onEnd) {
    resize();
    const active = drill === 'finder' ? finderDrill : drill === 'peek' ? peekDrill
      : drill === 'track' ? trackDrill() : clickDrill(drill);
    view = { yaw: 0, pitch: 0 };
    const dur = drill === 'finder' ? Infinity : C.DRILLS[drill].dur * 1000;
    run = { drill, opts, onEnd, active, clock: 0, prev: performance.now(), startAt: drill === 'finder' ? 300 : 2200,
      endAt: (drill === 'finder' ? 0 : 2200) + dur, sens: opts.auto && drill !== 'finder' ? opts.auto.sens : opts.sens,
      level: opts.level, levels: [], costs: opts.costs, shots: 0, hits: 0, heads: 0, kills: 0, deaths: 0,
      times: [], flicks: [], pace: { left: [], right: [] }, flash: 0, paused: false };
    document.body.classList.add('playing');
    requestAnimationFrame(frame);
  }

  function finish() {
    const r = run, half = r.levels.slice(Math.floor(r.levels.length / 2));
    const side = a => (a.length >= 5 ? C.mean(a) : null);
    const summary = r.drill === 'finder' ? { blocks: r.blocks } : {
      drill: r.drill, at: Date.now(), level: half.length ? C.mean(half) : r.level, endLevel: r.level,
      acc: r.shots ? r.hits / r.shots : 0, kills: r.kills, deaths: r.deaths, time: r.times.length ? C.mean(r.times) : null,
      landing: r.flicks.length >= 5 && r.drill !== 'peek' ? C.quantile(r.flicks.map(f => f.landing), 0.5) : null,
      react: r.flicks.length >= 5 ? C.quantile(r.flicks.map(f => f.react), 0.5) : null,
      left: side(r.pace.left), right: side(r.pace.right),
      headRate: r.hits && (r.drill === 'heads' || r.drill === 'peek') ? r.heads / r.hits : null,
      onTarget: r.drill === 'track' ? C.mean(r.secs || []) : null, sens: r.sens,
    };
    stop();
    r.onEnd(summary);
  }
  function stop() {
    run = null;
    document.body.classList.remove('playing', 'paused');
    if (document.pointerLockElement) document.exitPointerLock();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  // ---------- mouse capture ----------
  // Raw input skips Windows pointer acceleration, the same as Valorant does.
  async function lock() {
    try { await canvas.requestPointerLock({ unadjustedMovement: true }); return 'raw'; }
    catch (e) {
      if (e.name !== 'NotSupportedError') throw e;
      await canvas.requestPointerLock();
      return 'accelerated';
    }
  }
  async function play(drill, opts, onEnd) {
    // An unfocused window can leave the request unanswered, so give up after a while.
    const mode = await Promise.race([lock(),
      new Promise((_, no) => setTimeout(() => no(new Error('mouse capture timed out')), 2000))]);
    begin(drill, opts, onEnd);
    // Not awaited: if the browser ignores or refuses fullscreen, windowed is fine.
    document.documentElement.requestFullscreen().catch(() => {});
    return mode;
  }
  function setPaused(p) { if (run) { run.paused = p; document.body.classList.toggle('paused', p); } }

  document.addEventListener('pointerlockchange', () => {
    if (run) setPaused(document.pointerLockElement !== canvas);
    else if (document.pointerLockElement === canvas) { // granted too late, or still being started
      setTimeout(() => { if (!run && document.pointerLockElement === canvas) document.exitPointerLock(); }, 200);
    }
  });
  document.addEventListener('mousemove', e => { if (document.pointerLockElement === canvas) look(e.movementX, e.movementY); });
  document.addEventListener('mousedown', e => { if (e.button === 0 && document.pointerLockElement === canvas) shoot(); });
  addEventListener('resize', resize);

  window.Game = { play, begin, look, shoot, stop, lock, canvas,
    resume: async () => { // rejects if pressed within about a second of Esc
      await lock();
      if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    },
    step: ms => run && tick(run.prev + ms), // advance by hand, for tests
    state: () => run && { view, target: run.target, run } };
})();
