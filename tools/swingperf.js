// node tools/swingperf.js -> real-time (not frame-stepped) swing: rAF frame intervals, pointer-handler cost, preview cost
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', 'dist');
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': { '.js': 'application/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png' }[e] || 'application/octet-stream' } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://golf.local/golf/?nopractice&nopost&q=3' + (process.argv[2] || '')); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
  await p.evaluate(() => { const r = __golf.rect('[data-a=solo]'); __golf.tap(r.x, r.y); __golf.advance(3, 0, true); const cc = __golf.rect('.ccard[data-c=resaca]'); if (cc) __golf.tap(cc.x, cc.y); /* round 13: course menu */ });
  await p.waitForFunction(() => __golf.mode() === 'flyover', null, { timeout: 20000 }); await p.evaluate(() => { const r = __golf.rect('#skip'); __golf.tap(r.x, r.y); });
  await p.waitForFunction(() => __golf.mode() === 'aim', null, { timeout: 20000 }); await p.waitForTimeout(1500);
  // software GL here renders a frame in ~0.5 s, so wall-clock frame intervals are meaningless in this sandbox. Instead the swing
  // runs on the game clock at 60 Hz with two pointer samples per frame, timing the per-frame JS (step without render) and each handler.
  const res = await p.evaluate(() => {
    const pad = document.getElementById('pad'), r = pad.getBoundingClientRect(), x0 = r.left + r.width / 2, y0 = r.top + r.height * 0.3, R = r.width / 2;
    const fcost = [], hcost = [], ev = (type, x, y) => { const a = performance.now(); (type === 'pointerdown' ? pad : window).dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 9, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true })); hcost.push(performance.now() - a); };
    const frame = () => { const a = performance.now(); __golf.advance(1, 1000 / 60, true); fcost.push(performance.now() - a); };
    __golf.advance(1, 1000 / 60, true); ev('pointerdown', x0, y0); let t = 0; const backMs = 450, fwdMs = 90;
    while (t < backMs) { for (let k = 0; k < 2; k++) { t += 8.33; ev('pointermove', x0, y0 + R * 0.95 * Math.min(1, t / backMs)); } frame(); }
    const t1 = t; while (t < t1 + fwdMs && __golf.mode() === 'swing') { for (let k = 0; k < 2 && __golf.mode() === 'swing'; k++) { t += 8.33; const u = (t - t1) / fwdMs; ev('pointermove', x0 + u * 20, y0 + R * 0.95 - u * (R * 0.95 + 30)); } frame(); }
    if (__golf.mode() === 'swing') ev('pointerup', x0 + 20, y0 - 30);
    for (let i = 0; i < 30; i++) frame();
    return { frames: fcost, hcost, inp: __golf.A.inp, mode: __golf.mode() };
  });
  const pre = await p.evaluate(() => { const s = __golf.A.s, t = performance.now(); for (let i = 0; i < 10; i++) __golf.G.predict(s, { club: 'DR', aim: 0, power: 1, path: 0 }); const full = (performance.now() - t) / 10; const t2 = performance.now(); for (let i = 0; i < 10; i++) __golf.G.predict(s, { club: 'DR', aim: 0, power: 1, path: 0, flightOnly: true }); return { full, flight: (performance.now() - t2) / 10 }; });
  const st = a => { const s = a.slice().sort((x, y) => x - y); return { n: a.length, avg: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2), p50: +s[Math.floor(s.length / 2)].toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2), max: +s[s.length - 1].toFixed(2) }; };
  console.log('per-frame JS (step, no render) ms', JSON.stringify(st(res.frames))); console.log('pointer handler ms', JSON.stringify(st(res.hcost)));
  console.log('predict ms (full arc+roll / flight only)', pre.full.toFixed(1), pre.flight.toFixed(1)); console.log('shot input', JSON.stringify(res.inp), 'mode', res.mode, 'errors', errs.length ? errs : 'none');
  await b.close();
})();
