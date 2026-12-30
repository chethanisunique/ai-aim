// Menus, results, saved progress.
(function () {
  'use strict';
  const C = window.Core, G = window.Game;
  const $ = id => document.getElementById(id);
  const KEY = 'headline-v1';

  const defaults = {
    dpi: 800, sens: 0.35, countScale: 1, sound: true, color: '#ff5a2a', crossColor: '#5dffb0',
    crossGap: 3, crossLen: 6, autoOn: true, auto: null, costs: C.freshCosts(), levels: {}, history: [], tests: [],
  };
  let S = { ...defaults };
  try { S = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { /* start fresh */ }
  if (!S.auto) S.auto = C.freshAuto(S.sens);
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));

  function el(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k in n) n[k] = v;
      else n.setAttribute(k, v);
    }
    n.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
    return n;
  }
  const btn = (label, onclick, primary) => el('button', { type: 'button', className: primary ? 'primary' : '', onclick }, label);
  const fmt = s => s.toFixed(3);
  const pct = v => `${Math.round(v * 100)}%`;
  const stats = pairs => el('dl', { className: 'stats' }, pairs.filter(Boolean).map(([k, v]) =>
    el('div', {}, el('dt', {}, k), el('dd', {}, v))));
  function notice(text) { $('notice').textContent = text || ''; $('notice').hidden = !text; }
  function show(...nodes) { $('main').replaceChildren(...nodes); scrollTo(0, 0); }

  // ---------- gear ----------
  function gearText() {
    $('gearOut').textContent = `${Math.round(S.dpi * S.sens)} eDPI, ${C.cm360(S.dpi, S.sens).toFixed(1)} cm per 360`;
  }
  function setSens(sens) {
    S.sens = +sens.toFixed(3);
    S.auto = C.freshAuto(S.sens);
    $('sens').value = S.sens;
    gearText(); save();
  }
  $('dpi').value = S.dpi; $('sens').value = S.sens; gearText();
  $('gear').addEventListener('submit', e => e.preventDefault());
  $('gear').addEventListener('change', () => {
    if (!$('gear').reportValidity()) return;
    S.dpi = +$('dpi').value;
    setSens(+$('sens').value);
    open(tab);
  });

  // ---------- running ----------
  async function play(drill) {
    notice('');
    const opts = { ...S, level: Math.max(0, (S.levels[drill] ?? 20) - 4), auto: S.autoOn ? S.auto : null };
    try {
      const mode = await G.play(drill, opts, r => (drill === 'finder' ? endFinder(r) : endDrill(r)));
      if (mode === 'accelerated') notice('This browser cannot read raw mouse input, so turning may not match Valorant. Use Chrome or Edge.');
    } catch (e) {
      if (document.fullscreenElement) document.exitFullscreen();
      notice('The browser would not capture the mouse. Wait a second and press start again. If it keeps happening, open this page in Chrome or Edge.');
    }
  }
  function endDrill(r) {
    S.levels[r.drill] = r.endLevel;
    S.history.push(r);
    S.history = S.history.slice(-500);
    save();
    results(r);
  }
  $('resume').onclick = async () => {
    try { await G.resume(); $('resume').textContent = 'Resume'; }
    catch (e) { $('resume').textContent = 'Not ready yet, press again'; }
  };
  $('quit').onclick = () => { G.stop(); save(); open(tab); };

  function results(r) {
    const before = S.history.slice(0, -1).filter(h => h.drill === r.drill);
    const best = before.length ? Math.max(...before.map(h => h.level)) : null;
    const next = C.nextDrill(S.history);
    show(
      el('section', { className: 'hero' },
        el('h2', {}, `${C.DRILLS[r.drill].name}: level ${Math.round(r.level)}`),
        el('p', { className: 'soft' }, best === null ? 'First run. This is your baseline.'
          : r.level > best ? `New best, up from ${Math.round(best)}.` : `Your best is ${Math.round(best)}.`),
        stats([
          r.onTarget !== null ? ['Time on target', pct(r.onTarget)] : ['Accuracy', pct(r.acc)],
          r.drill === 'peek' ? ['Duels won', `${r.kills} of ${r.kills + r.deaths}`] : r.drill !== 'track' && ['Kills', r.kills],
          r.time && ['Average kill time', `${r.time.toFixed(2)} s`],
          r.landing && ['First swipe covers', pct(r.landing)],
          r.headRate !== null && ['Headshots', pct(r.headRate)],
          r.react && r.drill === 'peek' && ['Reaction', `${Math.round(r.react)} ms`],
        ]),
        el('div', { className: 'row' }, btn('Play again', () => play(r.drill), true), btn('Back to training', () => open('train')))),
      el('div', { className: 'two' },
        el('section', { className: 'panel' }, el('h3', {}, 'What the coach saw'),
          el('ul', { className: 'notes' }, C.coachNotes(r).map(n => el('li', {}, n)))),
        el('section', { className: 'panel' }, el('h3', {}, `Next: ${C.DRILLS[next.drill].name}`),
          el('p', {}, next.why), btn(`Start ${C.DRILLS[next.drill].name}`, () => play(next.drill)))),
      ...(S.autoOn && (r.drill === 'heads' || r.drill === 'flick') ? [autoPanel()] : []));
  }

  // ---------- auto-adjust ----------
  function autoPanel() {
    const a = S.auto, moved = Math.abs(a.sens / a.base - 1) > 0.005;
    const box = el('input', { type: 'checkbox', checked: S.autoOn, onchange: () => { S.autoOn = box.checked; save(); open('train'); } });
    let status = 'It starts from your Valorant sens and changes a little after every 8 flicks in Head clicks and Flicks. Overshooting lowers it, stopping short raises it.';
    if (a.settled) status = `Settled at ${fmt(a.sens)} after ${a.log.length * 8} flicks. Run the blind test around it to confirm.`;
    else if (a.log.length) status = `Still adjusting: ${a.log.length * 8} flicks watched, moved from ${fmt(a.base)} to ${fmt(a.sens)}.`;
    return el('section', { className: 'panel' },
      el('h3', {}, 'Auto-adjust sens'),
      el('label', {}, box, 'Change my sens to fit how I move'),
      S.autoOn && el('p', { className: 'big' }, fmt(a.sens)),
      S.autoOn && el('p', {}, status),
      S.autoOn && el('div', { className: 'row' },
        moved && btn(`Make ${fmt(a.sens)} my sens`, () => {
          setSens(a.sens); open('train');
          notice(`Saved. Now type ${fmt(S.sens)} into Valorant: Settings, General, Sensitivity: Aim.`);
        }, a.settled),
        a.log.length > 0 && btn(`Start over from ${fmt(S.sens)}`, () => { S.auto = C.freshAuto(S.sens); save(); open('train'); })));
  }

  // ---------- pages ----------
  const pages = {
    train() {
      const next = C.nextDrill(S.history), d = C.DRILLS[next.drill];
      show(
        el('section', { className: 'hero' },
          el('h2', {}, `Coach's pick: ${d.name}`), el('p', {}, d.about), el('p', { className: 'soft' }, next.why),
          btn(`Start ${d.name}`, () => play(next.drill), true)),
        el('div', { className: 'two' },
          el('section', { className: 'stack' }, el('h3', {}, 'All drills'),
            el('ul', { className: 'drills' }, Object.entries(C.DRILLS).map(([id, dr]) => el('li', {},
              el('div', {}, el('strong', {}, dr.name), el('p', { className: 'soft' }, dr.about)),
              el('span', {}, S.levels[id] === undefined ? 'Not played' : `Level ${Math.round(S.levels[id])}`),
              btn('Start', () => play(id)))))),
          autoPanel()));
    },

    sens() {
      const last = S.tests[S.tests.length - 1];
      const style = el('select', {}, [['wrist', 'Mostly wrist'], ['mixed', 'Wrist and arm'], ['arm', 'Mostly arm']]
        .map(([value, t]) => el('option', { value, selected: value === 'mixed' }, t)));
      const pad = el('input', { type: 'number', min: 15, max: 120, value: 40 });
      const start = el('p', {});
      const use = btn('Use it', () => { setSens(C.starterSens(S.dpi, style.value, +pad.value || 40)); open('sens'); });
      const upd = () => {
        const v = C.starterSens(S.dpi, style.value, +pad.value || 40);
        start.textContent = `Start at ${fmt(v)} (${Math.round(v * S.dpi)} eDPI, ${C.cm360(S.dpi, v).toFixed(0)} cm per 360).`;
      };
      style.onchange = pad.oninput = upd; upd();

      const from = el('select', {}, Object.keys(C.GAME_YAW).map(k => el('option', { value: k }, k)));
      const other = el('input', { type: 'number', min: 0.01, step: 'any', value: 1 });
      const conv = el('p', {});
      const updC = () => { conv.textContent = `Valorant sens ${fmt(C.convertSens(+other.value || 0, C.GAME_YAW[from.value]))}`; };
      from.onchange = other.oninput = updC; updC();

      show(
        el('section', { className: 'hero' },
          el('h2', {}, 'Blind sens test'),
          el('p', {}, `You play the same targets on five hidden sensitivities, from ${fmt(S.sens * C.MULTS[0])} to ${fmt(S.sens * C.MULTS[4])}. It measures which one you actually aim best on, not which one feels best.`),
          el('p', { className: 'soft' }, 'About 5 minutes. Warm up first and use your normal posture. Repeating the test at the same sens adds to the earlier result and makes it more certain.'),
          btn('Start the test', () => play('finder'), true)),
        ...(last ? [testPanel(last)] : []),
        el('div', { className: 'two' },
          el('section', { className: 'panel' }, el('h3', {}, 'No idea where to start?'),
            el('div', { className: 'row' }, el('label', {}, 'I aim with ', style), el('label', {}, 'Mousepad width (cm) ', pad)),
            start, use),
          el('section', { className: 'panel' }, el('h3', {}, 'Coming from another game?'),
            el('div', { className: 'row' }, el('label', {}, 'Game ', from), el('label', {}, 'Sens there ', other)),
            conv, el('p', { className: 'soft' }, 'Assumes the same DPI in both games.'))));
    },

    progress() {
      if (!S.history.length) {
        show(el('section', { className: 'stack' }, el('h2', {}, 'No runs yet'),
          el('p', {}, 'Play a drill and your level will be charted here.'), btn('Go to training', () => open('train'), true)));
        return;
      }
      const worst = C.BUCKETS.map((b, i) => ({ ...b, cost: S.costs[i] })).sort((a, b) => b.cost - a.cost);
      show(
        el('section', { className: 'stack' }, el('h2', {}, 'Your level over time'),
          el('p', { className: 'soft' }, 'Level sets target size and speed, from 0 to 100. It rises when you hit fast and falls when you miss.')),
        el('div', { className: 'two' }, Object.entries(C.DRILLS).map(([id, d]) => {
          const runs = S.history.filter(r => r.drill === id);
          return el('section', { className: 'panel' }, el('h3', {}, d.name),
            runs.length ? chart(runs, d.name) : el('p', { className: 'soft' }, 'Not played yet.'));
        }),
        el('section', { className: 'panel' }, el('h3', {}, 'Flick directions, slowest first'),
          el('p', { className: 'soft' }, 'Slower directions are served more often. 1.0 is a solid pace.'),
          el('div', { className: 'scroll' }, el('table', {}, el('tbody', {}, worst.map(b =>
            el('tr', {}, el('td', {}, b.name[0].toUpperCase() + b.name.slice(1)), el('td', {}, b.cost.toFixed(2))))))))));
    },

    setup() {
      const sound = el('input', { type: 'checkbox', checked: S.sound, onchange: e => { S.sound = e.target.checked; save(); } });
      const bind = (key, props) => el('input', { ...props, value: S[key], onchange: e => {
        S[key] = props.type === 'number' ? C.clamp(+e.target.value || 0, props.min, props.max) : e.target.value; save();
      } });
      const calOut = el('p', { role: 'status' }, S.countScale === 1 ? 'Not corrected. Most setups do not need it.'
        : `Correction in use: ${S.countScale.toFixed(3)}x.`);
      const calBtn = btn('Start the ruler check', () => calibrate(calOut));
      show(el('div', { className: 'two' },
        el('section', { className: 'panel' }, el('h3', {}, 'Check that turning matches Valorant'),
          el('p', {}, 'Put a ruler along your mousepad. Click start and let go. Then hold the left button down while you slide the mouse exactly 10 cm to the right, and let go at the end.'),
          calBtn, calOut,
          S.countScale !== 1 && btn('Remove correction', () => { S.countScale = 1; save(); open('setup'); })),
        el('section', { className: 'panel' }, el('h3', {}, 'Crosshair and targets'),
          el('label', {}, 'Crosshair colour ', bind('crossColor', { type: 'color' })),
          el('label', {}, 'Line length ', bind('crossLen', { type: 'number', min: 0, max: 30 })),
          el('label', {}, 'Gap ', bind('crossGap', { type: 'number', min: 0, max: 30 })),
          el('label', {}, 'Target colour ', bind('color', { type: 'color' })),
          el('label', {}, sound, 'Hit sounds'))),
      el('section', { className: 'stack' }, el('h3', {}, 'Erase saved data'),
        el('p', { className: 'soft' }, 'Everything is stored only in this browser. Nothing is sent anywhere.'),
        btn('Erase my runs and settings', () => {
          if (confirm('Erase all runs, sens tests and settings? This cannot be undone.')) { localStorage.removeItem(KEY); location.reload(); }
        })));
    },
  };

  // ---------- sens finder ----------
  function endFinder(r) {
    const same = S.tests.filter(t => t.base === S.sens && t.dpi === S.dpi);
    const sessions = [...same.map(t => t.blocks), r.blocks];
    const test = { at: Date.now(), base: S.sens, dpi: S.dpi, blocks: r.blocks, runs: sessions.length, result: C.recommend(sessions, S.sens) };
    S.tests.push(test); S.tests = S.tests.slice(-30);
    save();
    tab = 'sens'; mark();
    show(testPanel(test, true));
  }
  function testPanel(t, fresh) {
    const r = t.result, range = `${fmt(r.low)} to ${fmt(r.high)}`;
    const text = {
      change: `You aimed best around ${fmt(r.sens)}. The likely range is ${range}.`,
      keep: `Your current ${fmt(t.base)} is already in your best range (${range}), so there is no good reason to change.`,
      edge: `Your best was at the edge of what was tested. Switch to ${fmt(r.sens)}, then run the test again from there.`,
      unsure: `Your results were too close to call: anywhere from ${range}. Keep ${fmt(t.base)} for now, or run the test again to add more data.`,
    }[r.verdict];
    const show = r.verdict === 'keep' || r.verdict === 'unsure' ? t.base : r.sens;
    const top = Math.max(...r.scores.map(s => s.score)), floor = Math.min(...r.scores.map(s => s.score)) - 5;
    return el('section', { className: 'panel' },
      el('h3', {}, fresh ? 'Your result' : 'Latest test result'),
      el('p', { className: 'big' }, fmt(show)),
      el('p', {}, text),
      el('p', { className: 'soft' }, `Confidence: ${r.confidence}. Based on ${t.runs} ${t.runs === 1 ? 'test' : 'tests'} at ${t.dpi} DPI.`),
      el('div', { className: 'scroll' }, el('table', {},
        el('thead', {}, el('tr', {}, el('th', {}, 'Sens'), el('th', {}, 'Score'), el('th', { style: 'width:60%' }, 'Compared (bars zoomed in)'))),
        el('tbody', {}, r.scores.map(s => el('tr', {}, el('td', {}, fmt(s.sens)), el('td', {}, s.score.toFixed(0)),
          el('td', {}, el('div', { className: s.score === top ? 'bar best' : 'bar', style: `width:${(s.score - floor) / (top - floor) * 100}%` }))))))),
      el('p', { className: 'soft' }, '100 is your average across the test.'),
      el('div', { className: 'row' },
        show !== t.base && S.sens === t.base && btn(`Make ${fmt(show)} my sens`, () => {
          setSens(show); open('train');
          notice(`Saved. Now type ${fmt(S.sens)} into Valorant: Settings, General, Sensitivity: Aim.`);
        }, true),
        fresh && btn('Back to Find my sens', () => open('sens'))));
  }

  // ---------- chart ----------
  function chart(runs, name) {
    const pts = runs.slice(-40), w = 420, h = 150, L = 30, R = 34, T = 12, B = 12;
    const x = i => L + (pts.length === 1 ? 0 : i / (pts.length - 1)) * (w - L - R);
    const y = v => T + (1 - v / 100) * (h - T - B);
    const svg = (tag, a, text) => {
      const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const k in a) n.setAttribute(k, a[k]);
      if (text !== undefined) n.textContent = text;
      return n;
    };
    const last = pts[pts.length - 1];
    const root = svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': `${name}: ${pts.length} runs, latest level ${Math.round(last.level)}` });
    for (const v of [0, 50, 100]) {
      root.append(svg('line', { x1: L, x2: w - R, y1: y(v), y2: y(v), stroke: '#b9c4be' }),
        svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 12, fill: '#53625f' }, v));
    }
    root.append(svg('polyline', { points: pts.map((p, i) => `${x(i)},${y(p.level)}`).join(' '), fill: 'none', stroke: '#1c2829', 'stroke-width': 2 }));
    pts.forEach((p, i) => {
      const c = svg('circle', { cx: x(i), cy: y(p.level), r: 4, fill: p === last ? '#c93a14' : '#1c2829' });
      c.append(svg('title', {}, `${new Date(p.at).toLocaleString()}: level ${Math.round(p.level)}, sens ${fmt(p.sens)}`));
      root.append(c);
    });
    root.append(svg('text', { x: x(pts.length - 1) + 9, y: y(last.level) + 5, 'font-size': 15, 'font-weight': 600, fill: '#1c2829' }, Math.round(last.level)));
    return root;
  }

  // ---------- ruler check ----------
  // Some Windows scaling and browser combinations report mouse counts differently.
  async function calibrate(out) {
    let sum = 0, down = false;
    const catcher = document.body;
    try {
      try { await catcher.requestPointerLock({ unadjustedMovement: true }); }
      catch (e) { if (e.name !== 'NotSupportedError') throw e; await catcher.requestPointerLock(); }
    } catch (e) { out.textContent = 'The browser would not capture the mouse. Wait a second and try again.'; return; }
    const ask = 'Now hold the left button down, slide 10 cm to the right, then let go. Esc cancels.';
    out.textContent = ask;
    const move = e => {
      if (!down) return;
      sum += e.movementX;
      out.textContent = `Keep holding and sliding. Mouse counts so far: ${Math.abs(Math.round(sum))}`;
    };
    const press = e => { if (e.button === 0) { down = true; sum = 0; } };
    const clean = () => {
      document.removeEventListener('mousemove', move); document.removeEventListener('mousedown', press);
      document.removeEventListener('mouseup', release); document.removeEventListener('pointerlockchange', lost);
    };
    const lost = () => { if (!document.pointerLockElement) { clean(); out.textContent = 'Cancelled.'; } };
    const release = () => {
      if (!down) return;
      down = false;
      const r = C.readRuler(sum, S.dpi, window.devicePixelRatio || 1);
      if (r.kind === 'click') { out.textContent = `That was only a click. ${ask}`; return; }
      clean(); document.exitPointerLock();
      S.countScale = +r.scale.toFixed(3);
      save();
      const seen = Math.round(r.seen);
      if (r.kind === 'ok') out.textContent = `All good. Measured about ${seen} DPI, which matches your ${S.dpi}.`;
      else if (r.kind === 'scaling') out.textContent = `Fixed. Your Windows display scaling was changing the mouse counts, so a ${S.countScale}x correction is now on.`;
      else {
        out.replaceChildren(`Measured about ${seen} DPI, but you entered ${S.dpi}. Repeat the slide once. If you get a similar number, your real DPI is probably near ${r.suggest}. `,
          btn(`Set DPI to ${r.suggest}`, () => {
            S.dpi = r.suggest; $('dpi').value = S.dpi; gearText(); save();
            out.textContent = `DPI set to ${S.dpi}. Your Valorant sens has not changed.`;
          }));
      }
    };
    document.addEventListener('mousemove', move); document.addEventListener('mousedown', press);
    document.addEventListener('mouseup', release); document.addEventListener('pointerlockchange', lost);
  }

  // ---------- navigation ----------
  let tab = 'train';
  function mark() {
    for (const b of $('tabs').children) {
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
  }
  function open(t) { tab = t; mark(); notice(''); pages[t](); }
  $('tabs').addEventListener('click', e => { if (e.target.dataset.tab) open(e.target.dataset.tab); });
  open('train');
  window.App = { S, endDrill, endFinder };
})();
