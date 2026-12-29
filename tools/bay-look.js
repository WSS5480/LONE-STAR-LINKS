// node tools/bay-look.js -> shots/bay-*.png: Laguna Madre's horizon (skyline, causeway, launch) from the tee, from LOOK turned toward the bay, and during a launch (src/bay.js).
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] }), ctx = await b.newContext({ viewport: { width: +process.argv[3] || 867, height: +process.argv[4] || 669 }, deviceScaleFactor: 1.5, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, contentType: { '.html': 'text/html', '.js': 'application/javascript', '.wasm': 'application/wasm' }[e] || 'application/octet-stream', body: fs.readFileSync(f) }); });
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=3&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 90000 }); const G = (f, a) => p.evaluate(f, a);
  for (const [i, views] of (process.argv[2] ? JSON.parse(process.argv[2]) : [[54, [[0, 0, 0], [40, 0, 0], [75, 9, 0]]], [55, [[0, 12, 0], [12, 16, 1], [38, 0, 0]]]])) {
    const s = await G(i => { __golf.start({ players: [{ name: 'You', color: '#ffffff' }], opts: { ctp: false }, course: 'champ18', holes: [i] }); for (let k = 0; k < 400 && __golf.mode() !== 'aim'; k++) { const x = document.querySelector('#skip'); if (x) x.click(); __golf.advance(1, 33, true); } __golf.advance(30, 33, true); return window.Golf.holeOf(__golf.A.s).data ? 0 : 0; }, i);
    for (const [turn, sec, zoom] of views) { await G(({ turn, sec, zoom, i }) => { const g = __golf, W = g.world, cam = g.camera; if (!g._p) g._p = {}; if (g._i !== i) { g._i = i; g._p = cam.position.clone(); } W.t = 1000; W.bay.update(1000); W.bay.update(1000 + sec); if (!W.bay._u) { W.bay._u = W.bay.update; } W.bay.update = () => W.bay._u(1000 + sec); const s = i === 54 || i === 56 || i === 58 || i === 60 ? 1 : -1; g.A.mode = 'pose'; cam.position.copy(g._p); const a = turn * Math.PI / 180; cam.lookAt(g._p.x + s * Math.sin(a) * 100, g._p.y + 0.5, g._p.z - Math.cos(a) * 100); cam.fov = zoom ? 14 : 48; cam.updateProjectionMatrix(); g.golfer.group.visible = turn === 0; document.getElementById('ui').style.display = 'none'; g.render(); }, { turn, sec, zoom, i });
      await p.screenshot({ path: path.join(OUT, `bay-${i}-${turn}-${sec}.png`), timeout: 120000 }); }
    await G(() => { __golf.camera.fov = 48; __golf.camera.updateProjectionMatrix(); });
  }
  console.log('errors', errs.length ? errs.slice(0, 5) : 'none'); await b.close();
})();
