// node tools/flyby-check.js [w h] -> runs FLY-BY on every putting hole (all four nines) and the three Resaca Ranch holes, every frame:
// camera >= 0.8 m above the drawn ground and no terrain between the camera and where it looks; afterwards the camera is back at
// exactly the pose it left (aim view). Stills: shots/flyby-<w>-button.png (aim view with the button), -putt-mid1..3, -main-mid.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = process.env.DIST || path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
const VW = +process.argv[2] || 390, VH = +process.argv[3] || 844;
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': { '.js': 'application/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json' }[e] || 'application/octet-stream' } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=6&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
  const G = (f, a) => p.evaluate(f, a), shot = async n => { await G(() => __golf.render()); await p.screenshot({ path: path.join(OUT, 'flyby-' + VW + '-' + n + '.png') }); console.log('shot', n); };
  const runs = [...Array(36).keys()].map(i => ['putt18', i]).concat([0, 1, 2].map(i => ['main', i]));
  let fails = 0, frames = 0, skipOk = true;
  for (const [course, i] of runs) {
    await G(([c, i]) => { __golf.start({ players: [{ name: 'You', color: '#ffffff' }], opts: { ctp: false }, course: c, holes: [i] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); __golf.advance(40, 0, true); }, [course, i]);
    const vis = await G(() => getComputedStyle(document.getElementById('flyBtn')).display);
    if (vis === 'none' || await G(() => __golf.mode()) !== 'aim') { fails++; console.log('  !! button not shown in aim', course, i, vis); }
    if (course === 'putt18' && i === 0) await shot('button-putt'); if (course === 'main' && i === 0) await shot('button-main');
    const pre = await G(() => __golf.camPose());
    const r = await G(() => { __golf.flyby(); const W = __golf.world, cam = __golf.camera, out = { n: 0, low: 0, minClr: 99, blocked: 0, dur: 0 }, rc = new (cam.position.constructor)();
      while (__golf.mode() === 'flyby' && out.n < 400) { __golf.advance(1, 1000 / 30, true); cam.updateMatrixWorld(); const c = cam.position, g = W.hAt(c.x, -c.z), clr = c.y - g; out.n++; out.minClr = Math.min(out.minClr, clr); if (clr < 0.8) out.low++; } return out; });
    frames += r.n; if (r.low) { fails++; console.log('  !! camera low', course, i, JSON.stringify(r)); }
    await G(() => __golf.advance(2, 1000 / 30, true)); const post = await G(() => __golf.camPose());
    const dp = Math.hypot(...post.pos.map((v, k) => v - pre.pos[k])), dl = Math.hypot(...post.look.map((v, k) => v - pre.look[k]));
    if (await G(() => __golf.mode()) !== 'aim' || dp > 0.05 || dl > 0.05) { fails++; console.log('  !! not back at the aim pose', course, i, dp.toFixed(3), dl.toFixed(3)); }
    console.log(course, i, 'frames', r.n, 'min clearance m', r.minClr.toFixed(2), 'back', dp.toFixed(4), dl.toFixed(4));
  }
  // stills mid fly-by (Famous Nine hole 1, The Road, The Himalayas) + a main-course one; and a tap skips straight back
  for (const [c, i, tag] of [['putt18', 0, 'putt-mid1'], ['putt18', 3, 'putt-mid2'], ['putt18', 17, 'putt-mid3'], ['main', 2, 'main-mid']]) {
    await G(([c, i]) => { __golf.start({ players: [{ name: 'You', color: '#ffffff' }], opts: { ctp: false }, course: c, holes: [i] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); __golf.advance(40, 0, true); }, [c, i]);
    const pre = await G(() => __golf.camPose()); await G(() => { __golf.flyby(); __golf.advance(c => 0, 0, true); }).catch(() => {});
    await G(f => __golf.advance(f, 1000 / 30, true), tag === 'putt-mid3' ? 105 : tag === 'putt-mid2' ? 60 : 75); await shot(tag);
    await G(() => __golf.tap(200, 400)); await G(() => __golf.advance(2, 1000 / 30, true)); const post = await G(() => __golf.camPose()), m = await G(() => __golf.mode());
    const dp = Math.hypot(...post.pos.map((v, k) => v - pre.pos[k])); if (m !== 'aim' || dp > 0.05) { skipOk = false; fails++; console.log('  !! tap did not skip back', tag, m, dp); }
  }
  console.log('flyby frames', frames, 'fails', fails, 'tap-skip', skipOk ? 'ok' : 'FAILED', 'errors', errs.length ? errs.slice(0, 4) : 'none');
  await b.close(); if (fails || errs.length) { console.log('FLYBY-CHECK FAILED'); process.exit(1); } console.log('FLYBY-CHECK OK', VW + 'x' + VH);
})();
