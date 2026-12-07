// node tools/course-look.js [w h] [hole idx ...] [--high] -> shots/course-<w>-hNN-tee.png (+ -high.png): quick tee views of main-course
// holes (0-8 Resaca Ranch, 9-17 Padre Dunes) with draw calls / triangles. For design iteration (round 13).
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
const args = process.argv.slice(2), num = args.filter(a => /^\d+$/.test(a)).map(Number), VW = num[0] > 100 ? num.shift() : 390, VH = num[0] > 100 ? num.shift() : 844, HIGH = args.includes('--high');
const holes = num.length ? num : [...Array(18).keys()];
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': { '.js': 'application/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json' }[e] || 'application/octet-stream' } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=3&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
  const G = (f, a) => p.evaluate(f, a), shot = async n => { await G(() => __golf.render()); await p.screenshot({ path: path.join(OUT, 'course-' + VW + '-' + n + '.png'), timeout: 120000 }); };
  for (const i of holes) {
    const t0 = Date.now();
    const info = await G(i => { __golf.start({ players: [{ name: 'You', color: '#ffffff' }], opts: { ctp: false }, course: 'ranch18', holes: [i] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); __golf.advance(40, 0, true); __golf.render(); return __golf.info(); }, i);
    const nn = 'h' + String(i + 1).padStart(2, '0'); await shot(nn + '-tee');
    console.log('hole', i + 1, JSON.stringify(info), 'load+40 frames ms', Date.now() - t0);
    if (HIGH) { await G(i => { const Gx = window.Golf, H = Gx.holeOf(__golf.A.s), cam = __golf.camera, A = __golf.A; A.mode = 'pose'; const g = H.green.c; cam.position.set(H.tee.x - 0, H.teeH + 70, 60); cam.lookAt(g[0] * 0.6, 0, -g[1] * 0.55); __golf.golfer.group.visible = false; }, i); await shot(nn + '-high'); }
  }
  console.log('errors', errs.length ? errs.slice(0, 5) : 'none'); await b.close();
})();
