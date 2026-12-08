// node tools/putt-cap.js [w h] [famous|classic|putt18] -> shots/putt-<course>-<w>-*.png: title, PUTTING COURSE (course cards), the
// course menu, its hole list, then a 2-player pass & play round of that course played through the real pad (two-step gesture, planned
// by Golf.planPutt), intro card + tee view + MAP (hole 1) + mid-roll / rest views per hole, final card, player detail, hole detail.
// Every frame: the ball check (on the drawn turf, in view, unoccluded, right surface) and the camera check (>= 0.5 m above the ground,
// no terrain between camera and ball). Player 1's tee putt is deliberately left awkward (at the foot of a wrinkle / off the green) so
// every hole gets an awkward second putt. Exits non-zero on any check failure, input mismatch or page error.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = process.env.DIST || path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
const VW = +process.argv[2] || 390, VH = +process.argv[3] || 844, COURSE = process.argv[4] || 'famous';
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': { '.js': 'application/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json' }[e] || 'application/octet-stream' } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=5'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
  const G = (f, a) => p.evaluate(f, a), adv = n => G(n => __golf.advance(n, 0, true), n), M = () => G(() => __golf.mode());
  const shot = async n => { await G(() => __golf.render()); await p.screenshot({ path: path.join(OUT, 'putt-' + COURSE + '-' + VW + '-' + n + '.png'), timeout: 120000 }); console.log('shot', n); };
  const rect = s => G(s => __golf.rect(s), s), tap = async s => { const r = await rect(s); if (!r) { console.log('no element', s); return; } await G(([x, y]) => __golf.tap(x, y), [r.x, r.y]); };
  await G(() => __golf.check(true));
  await adv(20); await shot('00-title');
  await tap('[data-a=putt]'); await adv(4); await shot('01-courses');
  await tap('.ccard[data-c=' + COURSE + ']'); await adv(4); await shot('02-course-menu');
  await tap('[data-a=list]'); await adv(4); await shot('03-hole-list'); await G(() => { const r = document.querySelector('.screen .rows'); if (r) r.parentElement.scrollTop = 9999; }); await adv(2); await shot('04-hole-list-end'); await tap('.back'); await adv(3);
  await tap('[data-a=pass]'); await adv(4);
  await G(() => { const ins = document.querySelectorAll('.prow input'); ins[0].value = 'Tex'; ins[0].dispatchEvent(new Event('input')); ins[1].value = 'Rosa'; ins[1].dispatchEvent(new Event('input')); });
  await tap('.go'); await adv(6);
  let mism = 0, shots = 0, plan_ms = [], seenIntro = {}, seenMid = {};
  for (let guard = 0; guard < 900; guard++) {
    const m = await M();
    if (m === 'final') break;
    if (process.env.HOLES && (await G(() => __golf.A.s.h)) >= +process.env.HOLES) break; // quick check: the first N holes only
    const hn = n => 'h' + String(n + 1).padStart(2, '0');
    if (m === 'flyover') { const h = await G(() => __golf.A.s.h); if (!seenIntro[h]) { seenIntro[h] = 1; await adv(60); await shot(hn(h) + '-a-intro'); } await tap('#skip'); await adv(4); continue; }
    if (m === 'handoff') { await tap('#handoff .btn'); await adv(3); continue; }
    if (m === 'holecard') { await adv(6); await tap('.btns .btn.next'); await adv(4); continue; } // the NEXT HOLE button (the card also carries GAME LOG / TRACKBALL buttons)
    if (m !== 'aim') { await adv(4); continue; }
    const st = await G(() => { const s = __golf.A.s; return { h: s.h, n: s.balls[s.turn].strokes, p: s.turn }; });
    if (st.n === 0 && !seenMid['t' + st.h]) { seenMid['t' + st.h] = 1; await adv(4); await shot(hn(st.h) + '-b-tee'); console.log('perf h' + (st.h + 1), JSON.stringify(await G(() => __golf.info())));
      if (st.h === 0) { await tap('#mapBtn'); await adv(3); await shot(hn(st.h) + '-b-map'); await tap('#mapOv .btn'); await adv(3); } }
    if (st.n === 1 && !seenMid[st.h]) { seenMid[st.h] = 1; await adv(4); await shot(hn(st.h) + '-c-second'); }
    const t0 = Date.now(); let plan = await G(() => __golf.auto.plan({}));
    // player 1's tee shot is played to finish against a bank / in a bowl, so the second putt starts from an awkward spot
    if (st.n === 0 && st.p === 0) { const bk = await G(() => { const Gx = window.Golf, s = __golf.A.s, H = Gx.holeOf(s), b = s.balls[s.turn], sd = __golf.nextSeed(); let best = null;
        for (let a = -1.3; a <= 1.3001; a += 0.07) for (let pw = 0.12; pw <= 1.0001; pw += 0.05) { const r = Gx.applyShot(s, { p: s.turn, club: 'PT', aim: H.teeHead + a, power: +pw.toFixed(2), seed: sd }).result; if (r.holed || r.penalty || r.endD < 0.9 || r.endD > 5) continue; const e = Gx.playE(H, r.sim.rest.x, r.sim.rest.y), rode = r.sim.events.some(ev => ev.type === 'rail') ? 0.3 : 0; const sc = Math.abs(e + 0.12) - rode + r.endD * 0.05; if (!best || sc < best.sc) best = { sc, aim: +(H.teeHead + a).toFixed(5), power: +pw.toFixed(2), e }; }
        return best; }); if (bk) { plan = { aim: bk.aim, power: bk.power }; } } plan_ms.push(Date.now() - t0);
    for (let tries = 0; tries < 4; tries++) { // drag the course to the planned aim; a second small drag takes up any sub-pixel rounding of the pointer position
      const cur = await G(() => __golf.A.aim), dx = (plan.aim - cur) / 0.0011; if (Math.abs(plan.aim - cur) < 4e-7) break;
      const y = VH * 0.36, x0 = VW * 0.5, steps = Math.abs(dx) > 3 ? 6 : 1; await G(([x, y]) => __golf.down(x, y), [x0, y]); for (let i = 1; i <= steps; i++) { await G(([x, y]) => __golf.move(x, y), [x0 + dx * i / steps, y]); await adv(1); } await G(([x, y]) => __golf.up(x, y), [x0 + dx, y]); await adv(2); }
    const pad = await rect('#pad'), R = pad.w / 2, x0 = pad.x, y0 = pad.y - R * 0.45, TBS = await G(() => __golf.tbs ? __golf.tbs() : 1), back = plan.power * R * 0.85 / TBS; // (trackball sensitivity scales the roll and the flick)
    await G(([x, y]) => __golf.down(x, y), [x0, y0]); await adv(1); for (let i = 1; i <= 8; i++) { await G(([x, y]) => __golf.move(x, y), [x0, y0 + back * i / 8]); await adv(1); }
    await G(([x, y]) => __golf.up(x, y), [x0, y0 + back]); await adv(3);
    let py = pad.y + R * 0.2; await G(([x, y]) => __golf.down(x, y), [x0, py]); await adv(1);
    for (let i = 0; i < 8; i++) { py -= 42 / TBS; await G(([x, y]) => __golf.move(x, y), [x0, py]); if (await M() !== 'swing') break; await adv(1); }
    await G(([x, y]) => __golf.up(x, y), [x0, py]);
    const inp = await G(() => __golf.A.inp); shots++;
    if (!inp || Math.abs(inp.power - plan.power) > 0.002 || Math.abs(inp.aim - plan.aim) > 1e-6) { mism++; console.log('  !! mismatch', JSON.stringify(inp), plan.power, plan.aim); }
    for (let i = 0; i < 6000; i++) { const mm = await M(); if (mm !== 'downswing' && mm !== 'flight' && mm !== 'settle' && mm !== 'swing') break;
      if (mm === 'flight' && !seenMid['m' + st.h] && st.n === 0) { const t = await G(() => __golf.A.pb.t); if (t > 1.2) { seenMid['m' + st.h] = 1; await shot(hn(st.h) + '-d-midroll'); } }
      if (mm === 'flight' && !seenMid['f' + st.h]) { const nearCup = await G(() => { const B = __golf.world.ball.position, H = window.Golf.holeOf(__golf.A.s); return __golf.A.res.out === 'cup' && Math.hypot(B.x - H.pin.x, -B.z - H.pin.y) < 0.7; }); if (nearCup) { seenMid['f' + st.h] = 1; await shot(hn(st.h) + '-f-finish'); } }
      if (mm === 'flight' && !seenMid['b' + st.h]) { const onBank = await G(() => { const B = __golf.world.ball.position, H = window.Golf.holeOf(__golf.A.s), x = B.x, y = -B.z; return window.Golf.surfaceAt(H, x, y) === 'bank' && window.Golf.playE(H, x, y) > H.bankW * 0.45; }); if (onBank) { seenMid['b' + st.h] = 1; await shot(hn(st.h) + '-d-wrinkle'); } }
      if (mm === 'settle' && !seenMid['r' + st.h]) { const z = await G(() => ({ t: __golf.A.settleT, cup: __golf.A.res.out === 'cup' || __golf.A.res.holed })); if (!z.cup && z.t > 1.0) { seenMid['r' + st.h] = 1; await shot(hn(st.h) + '-e-rest'); } }
      await adv(1); } // every frame: the ball check runs per frame
  }
  await adv(20); await shot('z1-final-card');
  await tap('.pcard'); await adv(4); await shot('z2-player-detail');
  await tap('.hrow'); await adv(4); await shot('z3-hole-detail');
  const fin = await G(() => { const s = __golf.A.s; return { over: s.over, scores: s.scores, pars: s.holes.map(i => window.Golf.hole(i, 'putt').par), course: s.course }; });
  const ck = await G(() => __golf.checkLog());
  console.log('ballcheck frames', ck.n, 'max turf err m', ck.max.toFixed(4), 'fails', ck.fails.length);
  const byK = {}; ck.fails.forEach(f => { const k = f.hole + ' ' + f.mode + ' ' + f.k; (byK[k] = byK[k] || []).push(f); }); Object.entries(byK).forEach(([k, v]) => console.log('  BALLCHECK FAIL', k, 'x' + v.length, JSON.stringify(v[0])));
  console.log('end', JSON.stringify(fin), 'shots', shots, 'mismatches', mism, 'plan ms avg', Math.round(plan_ms.reduce((a, b) => a + b, 0) / Math.max(1, plan_ms.length)), 'errors', errs.length ? errs.slice(0, 5) : 'none');
  await b.close();
  if (ck.fails.length || errs.length || mism) { console.log('PUTT-CAP FAILED'); process.exit(1); } console.log('PUTT-CAP OK', COURSE, VW + 'x' + VH);
})();
