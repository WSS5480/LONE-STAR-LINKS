// node tools/address-look.js [w h] -> shots/address-<w>-<lie>.png (round 12b): the ball at address on every main-course lie (tee, fairway,
// rough, greenside sand, fairway sand, links pot) plus a bunker-face close-up, with the address visibility (share of the ball's on-screen
// disk not covered by the golfer / club / aim preview; the check needs >= 4/7) and the per-frame ball check. Exits non-zero on a failure.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
const num = process.argv.slice(2).filter(a => /^\d+$/.test(a)), VW = +num[0] || 390, VH = +num[1] || 844;
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': { '.js': 'application/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json' }[e] || 'application/octet-stream' } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=5&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
  try { await p.evaluate(() => { localStorage.setItem('lsl-wheel', '1'); }); } catch (e) {} // a returning player: no first-swing tip over the pad
  const G = (f, a) => p.evaluate(f, a), shot = async n => { await G(() => __golf.render()); await p.screenshot({ path: path.join(OUT, 'address-' + VW + '-' + n + '.png'), timeout: 120000 }); };
  await G(() => __golf.check(true));
  const start = hi => G(hi => { __golf.start({ players: [{ name: 'You', color: '#ffffff' }], opts: { ctp: false }, course: 'ranch18', holes: [hi] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); __golf.advance(30, 0, true); }, hi);
  const measure = () => G(() => { const A = __golf.A; A.addrMin = null; __golf.advance(12, 1000 / 30, true); return A.addrMin; });
  const rows = [];
  // spots: [name, hole, how]
  const SPOTS = [['tee', 0, 'tee'], ['fairway', 3, 'fair'], ['rough', 7, 'rough'], ['sand-greenside', 0, 'green'], ['sand-fairway', 6, 'fairb'], ['sand-pot', 9, 'pot'], ['tee-links', 9, 'tee'], ['fairway-links', 14, 'fair']];
  for (const [name, hi, how] of SPOTS) {
    await start(hi);
    if (how !== 'tee') await G(([how]) => { const Gx = window.Golf, H = Gx.holeOf(__golf.A.s), r = H.def.route, P = (window.MainPlan || {}).routeAhead;
      const at = d => { let acc = 0; for (let i = 0; i < r.length - 1; i++) { const L = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]); if (acc + L >= d) { const t = (d - acc) / L; return [r[i][0] + (r[i + 1][0] - r[i][0]) * t, r[i][1] + (r[i + 1][1] - r[i][1]) * t, r[i][2] + (r[i + 1][2] - r[i][2]) * t, (r[i + 1][0] - r[i][0]) / L, (r[i + 1][1] - r[i][1]) / L]; } acc += L; } return r[r.length - 1]; };
      let x, y, lie;
      if (how === 'fair') { const q = at(200); x = q[0]; y = q[1]; lie = 'fairway'; }
      else if (how === 'rough') { const q = at(210); x = q[0] + q[4] * (q[2] + 5); y = q[1] - q[3] * (q[2] + 5); lie = Gx.surfaceAt(H, x, y); }
      else { const kind = how === 'fairb' ? 'fair' : how, B = Gx.bunkersOf(H).filter(B => B.kind === kind)[0]; x = B.x - B.fx * Math.min(B.rx, B.ry) * 0.25; y = B.y - B.fy * Math.min(B.rx, B.ry) * 0.25; lie = 'sand'; }
      __golf.place(x, y, lie); }, [how]);
    const v = await measure(), lie = await G(() => __golf.A.s.balls[__golf.A.s.turn].lie);
    await shot(name); rows.push(name + ' (' + lie + '): ' + (v == null ? 'n/a' : Math.round(v * 7) + '/7 visible'));
  }
  // a bunker face close-up (Windmill Bend greenside bunker): from the sand, low, across to the face and its lip
  await start(3); await G(() => { const Gx = window.Golf, H = Gx.holeOf(__golf.A.s), B = Gx.bunkersOf(H).filter(B => B.kind === 'green')[0], cam = __golf.camera, A = __golf.A; A.mode = 'pose'; __golf.golfer.group.visible = false; __golf.world.ball.visible = false;
    const R = Math.min(B.rx, B.ry), cx = B.x - B.fx * R * 0.2, cy = B.y - B.fy * R * 0.2; cam.position.set(cx, Gx.heightAt(H, cx, cy) + 1.1, -cy); const tx = B.x + B.fx * (R + 1.4), ty = B.y + B.fy * (R + 1.4); cam.lookAt(tx, Gx.heightAt(H, tx, ty) - 0.1, -ty); });
  await G(() => { document.getElementById('hud').classList.add('hide'); }); await shot('bunker-face-closeup');
  const ck = await G(() => __golf.checkLog());
  rows.forEach(r => console.log('address', r));
  console.log('ballcheck frames', ck.n, 'address frames', ck.addrN, 'min visible', ck.addrMin, 'fails', ck.fails.length); const byK = {}; ck.fails.forEach(f => { const k = f.hole + ' ' + f.mode + ' ' + f.k + ' ' + f.surf; (byK[k] = byK[k] || []).push(f); }); Object.entries(byK).forEach(([k, v]) => console.log('  FAIL', k, 'x' + v.length, JSON.stringify(v[0])));
  console.log('errors', errs.length ? errs.slice(0, 5) : 'none'); await b.close(); if (ck.fails.length || errs.length) process.exit(1);
})();
