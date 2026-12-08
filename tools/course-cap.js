// node tools/course-cap.js [w h] [resaca|padre|ranch18|mesa|bluffs|west18] -> shots/course-<course>-<w>-*.png (rounds 12-13). Title -> PLAY -> course menu ->
// a solo round of the chosen full-swing course played through the real club buttons, course drag and two-step pad (shots planned in the
// page by tools/main-plan.js with the exact seed). Per hole: intro card, tee view + perf, FLY-BY (camera >= 0.8 m over the drawn ground
// every frame, back to the exact aim pose). Bunker scenarios: after the tee shot on some holes the ball is put in a greenside or a
// fairway bunker (address still, splash still) and played out. Every frame the ball check runs (on the drawn turf, in view, unoccluded,
// on the painted surface). Exits non-zero on any check failure, FLY-BY failure, input mismatch or page error.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
const args = process.argv.slice(2), num = args.filter(a => /^\d+$/.test(a)), VW = +num[0] || 390, VH = +num[1] || 844, COURSE = args.find(a => /^[a-z]+\d*$/.test(a)) || 'resaca';
const PLAN = fs.readFileSync(path.join(__dirname, 'main-plan.js'), 'utf8').replace('module.exports =', 'window.MainPlan =');
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': { '.js': 'application/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json' }[e] || 'application/octet-stream' } }); });
  await ctx.addInitScript(PLAN);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=7&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
  const G = (f, a) => p.evaluate(f, a), adv = n => G(n => __golf.advance(n, 1000 / 30, true), n), M = () => G(() => __golf.mode());
  const shot = async n => { await G(() => __golf.render()); await p.screenshot({ path: path.join(OUT, 'course-' + COURSE + '-' + VW + '-' + n + '.png'), timeout: 120000 }); console.log('shot', n); };
  const rect = s => G(s => __golf.rect(s), s), tap = async s => { const r = await rect(s); if (!r) { console.log('no element', s); return false; } await G(([x, y]) => __golf.tap(x, y), [r.x, r.y]); return true; };
  await G(() => __golf.check(true));
  await adv(20); await shot('00-title');
  await tap('[data-a=solo]'); await adv(4); await shot('01-course-menu');
  await tap('.ccard[data-c=' + COURSE + ']'); await adv(6);
  let mism = 0, shots = 0, fbFails = 0, fbFrames = 0; const seen = {}, perf = [], hn = n => 'h' + String(n + 1).padStart(2, '0');
  // bunker scenarios: hole index in the round -> which kind of bunker to drop the ball in after the tee shot
  const SAND = { padre: { 0: 'pot', 4: 'pot', 7: 'pot' }, resaca: { 0: 'green', 2: 'fair', 3: 'green', 6: 'fair', 8: 'green' }, mesa: { 0: 'green', 2: 'fair', 7: 'fair', 8: 'green' }, bluffs: { 0: 'green', 1: 'fair', 6: 'green', 8: 'fair' }, piedra: { 0: 'green', 2: 'green', 4: 'fair' }, west18: { 0: 'green', 2: 'fair', 9: 'green', 10: 'fair' } }[COURSE] || { 0: 'green', 2: 'fair', 3: 'green', 9: 'pot', 13: 'pot' };
  for (let guard = 0; guard < 2000; guard++) {
    const m = await M();
    if (m === 'final') break;
    if (process.env.HOLES && (await G(() => __golf.A.s.h)) >= +process.env.HOLES) break; // quick check: the first N holes only
    if (m === 'flyover') { const h = await G(() => __golf.A.s.h); if (!seen['i' + h]) { seen['i' + h] = 1; await adv(50); await shot(hn(h) + '-a-intro'); } await tap('#skip'); await adv(4); continue; }
    if (m === 'holecard') { await adv(6); await tap('.btns .btn.next'); await adv(4); continue; } // the NEXT HOLE button (the card also carries GAME LOG / TRACKBALL buttons)
    if (m === 'drop') { await adv(10); continue; }
    if (m !== 'aim') { await adv(4); continue; }
    const st = await G(() => { const s = __golf.A.s; return { h: s.h, n: s.balls[s.turn].strokes, lie: s.balls[s.turn].lie, hole: s.holes[s.h] }; });
    if (st.n === 0 && !seen['t' + st.h]) { seen['t' + st.h] = 1; await adv(4); await shot(hn(st.h) + '-b-tee'); const inf = await G(() => __golf.info()); perf.push({ hole: st.h + 1, idx: st.hole, ...inf }); console.log('perf h' + (st.h + 1), JSON.stringify(inf));
      // FLY-BY: clearance every frame, back to the exact pose
      const pre = await G(() => __golf.camPose());
      const r = await G(() => { __golf.flyby(); const W = __golf.world, cam = __golf.camera, out = { n: 0, low: 0, minClr: 99 }; while (__golf.mode() === 'flyby' && out.n < 400) { __golf.advance(1, 1000 / 30, true); const c = cam.position, clr = c.y - W.hAt(c.x, -c.z); out.n++; out.minClr = Math.min(out.minClr, clr); if (clr < 0.8) out.low++; } return out; });
      await adv(2); const post = await G(() => __golf.camPose()), dp = Math.hypot(...post.pos.map((v, k) => v - pre.pos[k])); fbFrames += r.n;
      if (r.low || dp > 0.05 || (await M()) !== 'aim') { fbFails++; console.log('  !! FLY-BY', st.h + 1, JSON.stringify(r), dp.toFixed(3)); } else console.log('  fly-by h' + (st.h + 1), r.n, 'frames, min clearance', r.minClr.toFixed(2), 'm');
      if (st.h === 0) { await G(() => __golf.flyby()); await adv(70); await shot(hn(st.h) + '-b-flyby-mid'); await G(() => __golf.tap(200, 400)); await adv(3); } }
    // bunker scenario: drop the ball in a bunker of the wanted kind (the one nearest the line to the pin) and play it from there
    if (st.n === 1 && SAND[st.h] && !seen['s' + st.h]) { seen['s' + st.h] = 1;
      const pl = await G(kind => { const Gx = window.Golf, A = __golf.A, s = A.s, H = Gx.holeOf(s), bs = Gx.bunkersOf(H).filter(B => B.kind === kind); if (!bs.length) return null; const B = bs.sort((u, v) => Math.hypot(u.x - H.pin.x, u.y - H.pin.y) - Math.hypot(v.x - H.pin.x, v.y - H.pin.y))[kind === 'fair' ? bs.length - 1 : 0];
        const x = B.x - B.fx * Math.min(B.rx, B.ry) * 0.25, y = B.y - B.fy * Math.min(B.rx, B.ry) * 0.25; __golf.place(x, y, 'sand'); return { kind: B.kind, x, y }; }, SAND[st.h]);
      if (pl) { await adv(8); await shot(hn(st.h) + '-c-sand-' + pl.kind + '-address'); seen['splash' + st.h] = 1; continue; } }
    const plan = await G(() => { const s = __golf.A.s; return window.MainPlan.planShot(window.Golf, s, __golf.nextSeed()); });
    // club via the buttons
    for (let i = 0; i < 16; i++) { const c = await G(() => __golf.A.club); if (c === plan.club) break; const order = await G(() => window.Golf.CLUBS.map(c => c.id)); await tap(order.indexOf(plan.club) < order.indexOf(c) ? '#clubUp' : '#clubDn'); await adv(1); }
    // aim: drag the course (rad per px as the handler), a second small drag takes up rounding
    for (let tries = 0; tries < 4; tries++) { const cur = await G(() => __golf.A.aim), k = plan.club === 'PT' ? 0.0011 : 0.0026, dx = (plan.aim - cur) / k; if (Math.abs(plan.aim - cur) < 4e-7) break;
      const y = VH * 0.36, x0 = VW * 0.5, steps = Math.abs(dx) > 3 ? 6 : 1; await G(([x, y]) => __golf.down(x, y), [x0, y]); for (let i = 1; i <= steps; i++) { await G(([x, y]) => __golf.move(x, y), [x0 + dx * i / steps, y]); await adv(1); } await G(([x, y]) => __golf.up(x, y), [x0 + dx, y]); await adv(2); }
    // two-step pad: roll back (sets power), lift, roll forward fast
    const pad = await rect('#pad'), R = pad.w / 2, x0 = pad.x, y0 = pad.y - R * 0.45, TBS = await G(() => __golf.tbs ? __golf.tbs() : 1), back = plan.power * R * 0.85 / TBS; // (trackball sensitivity scales the roll and the flick)
    await G(([x, y]) => __golf.down(x, y), [x0, y0]); await adv(1); for (let i = 1; i <= 8; i++) { await G(([x, y]) => __golf.move(x, y), [x0, y0 + back * i / 8]); await adv(1); }
    await G(([x, y]) => __golf.up(x, y), [x0, y0 + back]); await adv(3);
    let py = pad.y + R * 0.2; await G(([x, y]) => __golf.down(x, y), [x0, py]); await adv(1);
    for (let i = 0; i < 8; i++) { py -= 42 / TBS; await G(([x, y]) => __golf.move(x, y), [x0, py]); if (await M() !== 'swing') break; await adv(1); }
    await G(([x, y]) => __golf.up(x, y), [x0, py]);
    const inp = await G(() => __golf.A.inp); shots++;
    if (!inp || inp.club !== plan.club || Math.abs(inp.power - plan.power) > 0.002 || Math.abs(inp.aim - plan.aim) > 1e-6 || Math.abs((inp.path || 0) - (plan.path || 0)) > 1e-6) { mism++; console.log('  !! mismatch', JSON.stringify(inp), JSON.stringify(plan)); }
    const fromSand = st.lie === 'sand' || st.lie === 'plugged';
    for (let i = 0; i < 4000; i++) { const mm = await M(); if (mm !== 'downswing' && mm !== 'flight' && mm !== 'settle' && mm !== 'swing') break;
      if (fromSand && seen['splash' + st.h] === 1 && mm === 'flight') { seen['splash' + st.h] = 2; await adv(4); await shot(hn(st.h) + '-d-splash'); }
      await adv(mm === 'flight' ? 3 : 4); }
  }
  await adv(20); await shot('z1-final-card');
  const fin = await G(() => { const s = __golf.A.s; return { over: s.over, scores: s.scores[0], pars: s.holes.map(i => window.Golf.hole(i).par), course: s.course }; });
  const ck = await G(() => __golf.checkLog());
  console.log('ballcheck frames', ck.n, 'max turf err m', ck.max.toFixed(4), 'address frames', ck.addrN, 'min address visibility', ck.addrMin == null ? 'n/a' : Math.round(ck.addrMin * 7) + '/7', 'camera canopy frames', ck.canN, 'fails', ck.fails.length, '(covered', ck.fails.filter(f => f.k === 'covered').length + ', canopy', ck.fails.filter(f => f.k === 'canopy').length + ')');
  const byK = {}; ck.fails.forEach(f => { const k = f.hole + ' ' + f.mode + ' ' + f.k + ' ' + f.surf; (byK[k] = byK[k] || []).push(f); }); Object.entries(byK).forEach(([k, v]) => console.log('  BALLCHECK FAIL', k, 'x' + v.length, JSON.stringify(v[0])));
  console.log('perf', JSON.stringify(perf));
  console.log('end', JSON.stringify(fin), 'shots', shots, 'mismatches', mism, 'flyby frames', fbFrames, 'flyby fails', fbFails, 'errors', errs.length ? errs.slice(0, 5) : 'none');
  await b.close();
  if (ck.fails.length || errs.length || mism || fbFails || (!fin.over && !process.env.HOLES)) { console.log('COURSE-CAP FAILED'); process.exit(1); } console.log('COURSE-CAP OK' + (process.env.HOLES ? ' (quick: first ' + process.env.HOLES + ' hole(s) only)' : ''), COURSE, VW + 'x' + VH);
})();
