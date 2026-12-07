// node cap.js shots [w h]  -> shots/golf-<w>-NN-<name>.png (DPR 2). A scripted player goes title -> practice tee ->
//                              pass & play (2 players) -> all three holes -> final card. Every input is a touch gesture
//                              through the real handlers (pad pull + flick, course drag, club buttons), planned by src/auto.js.
// node cap.js video [w h]  -> shots/golf-highlight-<w>.webm (~60 s, 30 fps, frame-stepped so it is smooth on a slow box)
// Serves dist/ under /golf/ through Playwright routing. Run `node build.js` first.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const mode = process.argv[2] || 'shots', num = process.argv.slice(3).filter(a => /^\d+$/.test(a));
const VW = +num[0] || 390, VH = +num[1] || 844, VIDEO = mode === 'video';
const OUT = path.join(__dirname, 'shots'); fs.mkdirSync(OUT, { recursive: true });
const ROOT = path.join(__dirname, 'dist');
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const SEED = process.env.SEED || 7;
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: VIDEO ? 1 : 2, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, decodeURIComponent(u)); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } }); });
  const p = await ctx.newPage();
  const errs = []; p.on('crash', () => console.log('PAGE CRASHED')); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); else if (/quality|painted/.test(m.text())) console.log('page:', m.text()); });
  const FR = '/tmp/golf-frames'; let fr = 0, sn = 0, rec = !VIDEO ? false : true;
  if (VIDEO) { fs.rmSync(FR, { recursive: true, force: true }); fs.mkdirSync(FR); }
  const adv = async (n) => {
    if (!VIDEO || !rec) return p.evaluate(n => window.__golf.advance(n, 0, true), n);
    for (let i = 0; i < n; i++) { await p.evaluate(() => window.__golf.advance(1)); await p.screenshot({ path: FR + '/' + String(fr++).padStart(5, '0') + '.jpg', type: 'jpeg', quality: 82 }); }
  };
  const shot = async (name) => { if (VIDEO) return; await p.evaluate(() => window.__golf.render()); await p.screenshot({ timeout: 120000, path: path.join(OUT, 'golf-' + VW + '-' + String(++sn).padStart(2, '0') + '-' + name + '.png') }); console.log('shot', name); };
  const M = () => p.evaluate(() => window.__golf.mode());
  const ev = (k) => p.evaluate(k => window.__golf.evc()[k] || 0, k);
  const rect = (sel) => p.evaluate(s => window.__golf.rect(s), sel);
  const tap = async (sel) => { const r = await rect(sel); if (!r) { console.log('no element', sel); return false; } await p.evaluate(([x, y]) => window.__golf.tap(x, y), [r.x, r.y]); return true; };
  const G = (fn, a) => p.evaluate(fn, a);
  const boot = async (url) => { await p.goto(url); await p.waitForFunction(() => window.__golf && window.__golf.mode() === 'title', null, { timeout: 60000 }); };
  const waitMode = async (ms, maxF) => { for (let i = 0; i < (maxF || 600); i++) { const m = await M(); if (ms.includes(m)) return m; await adv(VIDEO && rec ? 1 : 3); } return M(); };

  // ---- one shot: plan in the page, then perform it as touches. caps = which stills to take on this shot
  let firstSwing = true; const did = {};
  async function playShot(opt, caps) {
    caps = caps || {};
    const st = await G(() => { const A = window.__golf.A; return { club: A.club, aim: A.aim, type: A.type, turn: A.s.turn, h: A.s.h, lie: A.s.balls[A.s.turn].lie, strokes: A.s.balls[A.s.turn].strokes }; });
    const plan = await G(o => window.__golf.auto.plan(o), opt || {});
    if (!plan) { console.log('no plan'); return; }
    console.log('  h' + (st.h + 1) + ' p' + st.turn + ' s' + (st.strokes + 1), st.lie, '->', plan.club, plan.name, plan.type, 'pw', plan.power, 'path', plan.path, '=>', plan.out, plan.lie, plan.holed ? 'HOLED' : '', opt && opt.want || '');
    // club via the buttons
    for (let i = 0; i < 16; i++) { const c = await G(() => window.__golf.A.club); if (c === plan.club) break; const order = await G(() => window.Golf.CLUBS.map(c => c.id)); await tap(order.indexOf(plan.club) < order.indexOf(c) ? '#clubUp' : '#clubDn'); await adv(1); }
    for (let i = 0; i < 3; i++) { const t = await G(() => window.__golf.A.type); if (t === plan.type || plan.club === 'PT') break; await tap('#typeBtn'); await adv(1); }
    // aim: drag on the course (k rad per px, the same constant the handler uses)
    const cur = await G(() => window.__golf.A.aim), k = plan.club === 'PT' ? 0.0011 : 0.0026, dx = (plan.aim - cur) / k;
    if (Math.abs(dx) > 0.01) { const y = VH * 0.36, x0 = VW * 0.5; await G(([x, y]) => window.__golf.down(x, y), [x0, y]); for (let i = 1; i <= 6; i++) { await G(([x, y]) => window.__golf.move(x, y), [x0 + dx * i / 6, y]); await adv(1); } await G(([x, y]) => window.__golf.up(x, y), [x0 + dx, y]); await adv(2); }
    if (caps.aim) { await adv(4); await shot(caps.aim); }
    if (caps.read) { await tap('#readBtn'); await adv(12); await shot(caps.read); await tap('#readBtn'); await adv(8); }
    // swing: thumb down on the ball, pull back power * 0.95 R, flick up at the shape angle
    // two-step trackball: (1) roll back in the plan's back zone, lift (the backswing locks); (2) roll forward in its forward zone
    const pad = await rect('#pad'), R = pad.w / 2, x0 = pad.x, y0 = pad.y - R * 0.45, back = plan.power * R * 0.85, T35 = Math.tan(35 * Math.PI / 180);
    const bx = (plan.b || 0) * T35 * back;
    await G(([x, y]) => window.__golf.down(x, y), [x0, y0]); await adv(1);
    const steps = VIDEO ? 12 : 8;
    for (let i = 1; i <= steps; i++) { await G(([x, y]) => window.__golf.move(x, y), [x0 + bx * i / steps, y0 + back * i / steps]); await adv(1); }
    await G(([x, y]) => window.__golf.up(x, y), [x0 + bx, y0 + back]); await adv(VIDEO ? 10 : 3);
    if (caps.back) await shot(caps.back);
    if (caps.locked) { await adv(4); await shot(caps.locked); }
    const ang = (plan.f || 0) * 35 * Math.PI / 180, ux = Math.sin(ang), uy = -Math.cos(ang);
    let px = x0, py = pad.y + R * 0.2;
    await G(([x, y]) => window.__golf.down(x, y), [px, py]); await adv(1);
    for (let i = 0; i < 8; i++) { px += ux * 42; py += uy * 42; await G(([x, y]) => window.__golf.move(x, y), [px, py]); if (await M() !== 'swing') break; await adv(1); }
    await G(([x, y]) => window.__golf.up(x, y), [px, py]);
    const inp = await G(() => window.__golf.A.inp);
    if (!inp || Math.abs(inp.power - plan.power) > 0.002 || Math.abs(inp.aim - plan.shotAim) > 1e-6 || Math.abs(inp.path - plan.path) > 1e-6) console.log('  !! gesture mismatch', JSON.stringify(inp), plan.power, plan.aim);
    // watch the shot
    let settleF = 0, shotFlight = false, shotLand = false, lastEv = await G(() => window.__golf.evc());
    for (let i = 0; i < 2000; i++) {
      const m = await M();
      if (m === 'flight' && caps.impact) { await shot(caps.impact); caps.impact = null; }
      if (m !== 'downswing' && m !== 'flight' && m !== 'settle') break;
      await adv(VIDEO && rec ? 1 : (m === 'flight' ? 2 : 4));
      const info = await G(() => { const A = window.__golf.A, pb = A.pb; return pb ? { t: pb.t, apex: pb.apexT, land: pb.landT, cut: pb.cut, m: A.mode } : {}; });
      if (caps.flight && !shotFlight && info.apex != null && info.t > info.apex - 0.6) { shotFlight = true; await shot(caps.flight); }
      if (caps.land && !shotLand && info.land != null && info.t > info.land - 0.12) { shotLand = true; await shot(caps.land); }
      const e = await G(() => window.__golf.evc());
      for (const kk of ['tree', 'splash', 'cup', 'sand']) if ((e[kk] || 0) > (lastEv[kk] || 0) && caps[kk]) { await adv(kk === 'cup' ? 4 : 5); await shot(caps[kk]); caps[kk] = null; }
      lastEv = e;
      if (VIDEO && m === 'settle') { settleF = (settleF || 0) + 1; if (settleF > 40) rec = false; }
      if (m === 'settle' && caps.result) { await adv(45); await shot(caps.result); caps.result = null; }
      if (!VIDEO && m === 'settle' && !did.replay && await rect('#replay')) { did.replay = 1; await adv(6); await tap('#replay'); await adv(VIDEO ? 1 : 40); await shot('replay'); }
    }
    if (caps.drop) { const m = await M(); if (m === 'drop') { await adv(10); await shot(caps.drop); } }
  }
  // ---- turn loop: drives the screens between shots, plays a scenario per (hole, player, stroke)
  async function toAim(capsScreens) {
    for (let i = 0; i < 400; i++) {
      const m = await M();
      if (m === 'aim') return true;
      if (m === 'final') return false;
      if (m === 'flyover') { if (capsScreens.fly) { if (VIDEO) { rec = true; await adv(80); rec = false; } else { await adv(70); await shot(capsScreens.fly); } capsScreens.fly = null; } await tap('#skip'); await adv(4); continue; }
      if (m === 'handoff') { if (capsScreens.hand) { if (VIDEO) { rec = true; await adv(30); rec = false; } else { await adv(6); await shot(capsScreens.hand); } capsScreens.hand = null; } await tap('#handoff .btn'); await adv(3); continue; }
      if (m === 'holecard') { await adv(8); if (capsScreens.card) { if (VIDEO) { rec = true; await adv(45); rec = false; } else { await shot(capsScreens.card); await tap('.pcard'); await adv(4); await shot('score-detail'); await tap('.back'); await adv(4); } capsScreens.card = null; } await tap('.btns .btn'); await adv(4); continue; }
      await adv(4);
    }
    return false;
  }

  // ================= 1) title + practice tee (fresh phone)
  await boot('http://golf.local/golf/?seed=' + SEED);
  await adv(VIDEO ? 60 : 40); await shot('title'); if (VIDEO) rec = false;
  if (!VIDEO) {
    await tap('[data-a=solo]'); await adv(4); await tap('.ccard[data-c=resaca]'); await adv(20); await shot('practice-tee'); // round 13: PLAY opens the course menu first
    // step 1 aim drag, step 2-3 pull + flick (performed by the planner as a normal shot)
    await G(([x, y]) => window.__golf.down(x, y), [VW * 0.5, VH * 0.35]); for (let i = 1; i <= 6; i++) { await G(([x, y]) => window.__golf.move(x, y), [VW * 0.5 + i * 9, VH * 0.35]); await adv(1); } await G(([x, y]) => window.__golf.up(x, y), [VW * 0.5 + 54, VH * 0.35]); await adv(4);
    await shot('practice-step2');
    await playShot({ club: 'DR' }, {}); await adv(6); await shot('practice-step4');
    await tap('#skip2'); await adv(10);
  }
  // ================= 2) pass & play, two players, three holes
  await p.evaluate(() => { try { localStorage.setItem('lsl-practiced', '1'); } catch (e) {} });
  await boot('http://golf.local/golf/?seed=' + SEED);
  await G(() => window.__golf.check(true)); // per-frame ball-on-turf / visibility check (main course)
  await adv(4);
  await tap('[data-a=pass]'); await adv(6);
  await p.evaluate(() => { const ins = document.querySelectorAll('.prow input'); ins[0].value = 'Tex'; ins[0].dispatchEvent(new Event('input')); ins[1].value = 'Rosa'; ins[1].dispatchEvent(new Event('input')); });
  await adv(2); if (!VIDEO) await shot('pass-and-play-setup');
  await p.evaluate(() => { window.__golf.A.cfg.course = 'main'; }); // round 13: these scenarios are written for the original three holes (the legacy 'main' key)
  await tap('.go'); await adv(6);
  const screens = { fly: 'flyover', hand: 'handoff', card: 'scorecard-hole' };
  let shots = 0, holedCaps = 0, recN = 0;
  if (VIDEO) rec = false;
  while (shots < 70) {
    const ok = await toAim(screens); if (!ok) break;
    const st = await G(() => { const A = window.__golf.A, s = A.s, b = s.balls[s.turn]; return { h: s.h, p: s.turn, n: b.strokes, lie: b.lie, club: A.club, d: window.Golf.distToPin(s, s.turn) }; });
    const key = st.h + ':' + st.p + ':' + st.n;
    let opt = {}, caps = {};
    // scenarios
    if (key === '0:0:0') { caps = { aim: 'aim-view', back: 'backswing-locked-reset', impact: 'impact', flight: 'ball-in-flight', land: 'landing-cam', result: 'drive-result' }; }
    else if (key === '0:1:0') { opt = { want: 'tree', club: 'DR', spread: 0.3, target: { x: -40, y: 210 } }; caps = { tree: 'tree-hit' }; }
    else if (st.h === 0 && st.p === 0 && st.n === 1) { opt = { want: 'water', target: { x: 66, y: 330 } }; caps = { splash: 'water-splash', drop: 'drop' }; }
    else if (st.h === 0 && st.p === 1 && st.lie !== 'sand' && st.lie !== 'green' && !did.sand) { opt = { want: 'sand', target: { x: 33, y: 366 }, spread: 0.2 }; did.sandTry = (did.sandTry || 0) + 1; if (did.sandTry > 2) opt = {}; caps = { sand: 'into-bunker' }; }
    else if (st.lie === 'sand' && !did.bunker) { did.bunker = 1; did.sand = 1; caps = { aim: 'bunker-shot-aim', impact: 'bunker-blast' }; }
    else if (key === '2:0:0') { opt = { target: { x: -74, y: 246 }, club: 'DR', spread: 0.12 }; caps = { aim: 'par5-shortcut-aim', flight: 'shortcut-flight' }; }
    else if (st.club === 'PT' || st.lie === 'green') {
      opt = { want: 'hole' }; if (!did.read) { did.read = 1; caps.read = 'green-read'; caps.aim = 'putt-aim'; }
      if (holedCaps < 2) caps.cup = 'putt-drop-' + (holedCaps + 1);
    }
    if (VIDEO) { const keep = ['0:0:0', '0:1:0'].includes(key) || opt.want === 'water' || caps.impact === 'bunker-blast' || key === '2:0:0' || (opt.want === 'hole' && holedCaps < 1 && !did.vputt); rec = keep; if (keep) { recN++; if (opt.want === 'hole') did.vputt = 1; } }
    const before = await ev('cup');
    await playShot(opt, caps); shots++;
    if (VIDEO && process.env.SHORT && shots >= +process.env.SHORT) break;
    if ((await ev('cup')) > before && caps.cup) holedCaps++;
    if (VIDEO) rec = false;
  }
  // final
  if (!(VIDEO && process.env.SHORT)) await waitMode(['final'], 300);
  rec = true; await adv(VIDEO ? 70 : 20); await shot('final-card');
  if (!VIDEO) { await tap('.pcard'); await adv(4); await shot('final-detail'); await tap('.back'); await adv(4); }
  const fin = await G(() => { const s = window.__golf.A.s; return { over: s.over, scores: s.scores, totals: window.Golf.totals(s), skins: s.skins.won, ctp: s.ctp }; });
  console.log('end', JSON.stringify(fin), 'events', JSON.stringify(await G(() => window.__golf.evc())));
  if (VIDEO) {
    const out = path.join(OUT, process.env.SHORT ? 'golf-swing-' + VW + '.webm' : 'golf-highlight-' + VW + '.webm');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', FR + '/%05d.jpg', '-c:v', 'libvpx-vp9', '-crf', '34', '-b:v', '0', '-deadline', 'good', '-cpu-used', '5', '-row-mt', '1', '-pix_fmt', 'yuv420p', out]);
    console.log('video', out, fr, 'frames', (fr / 30).toFixed(1) + ' s');
  }
  { const ck = await G(() => window.__golf.checkLog()), gr = ck.fails.filter(f => f.surf === 'green' || f.surf === 'fringe'), byK = {};
    ck.fails.forEach(f => { const k = f.hole + ' ' + f.mode + ' ' + f.k + ' ' + f.surf; (byK[k] = byK[k] || []).push(f); });
    console.log('ballcheck frames', ck.n, 'max turf err m', ck.max.toFixed(4), 'fails', ck.fails.length, 'on greens', gr.length); Object.entries(byK).forEach(([k, v]) => console.log('  ballcheck', k, 'x' + v.length, JSON.stringify(v[0]))); }
  console.log('errors:', errs.length ? errs.slice(0, 10) : 'none');
  await b.close();
})();
