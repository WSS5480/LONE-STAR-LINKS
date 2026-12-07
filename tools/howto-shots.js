// node tools/howto-shots.js [w h] -> shots/howto-<w>-NN.png (title with the HOW TO PLAY offer + every guide page)
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', 'dist'), VW = +process.argv[2] || 390, VH = +process.argv[3] || 844;
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': { '.js': 'application/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png' }[e] || 'application/octet-stream' } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://golf.local/golf/?seed=3&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
  await p.evaluate(() => __golf.advance(20, 0, false)); fs.mkdirSync('shots', { recursive: true });
  await p.screenshot({ path: `shots/howto-${VW}-00-title.png` });
  await p.evaluate(() => { const r = __golf.rect('#howBtn'); __golf.tap(r.x, r.y); });
  const n = await p.evaluate(() => __golf.howto().n);
  for (let i = 0; i < n; i++) { await p.evaluate(i => __golf.howto().go(i), i); await p.screenshot({ path: `shots/howto-${VW}-${String(i + 1).padStart(2, '0')}.png` }); }
  // overflow check: the sheet must fit the screen with no sideways scroll
  const fit = await p.evaluate(() => { const s = document.querySelector('#howto .sheet'); return { sw: s.scrollWidth, cw: s.clientWidth, sh: s.scrollHeight, ch: s.clientHeight }; });
  console.log(VW + 'x' + VH, 'pages', n, 'fit', JSON.stringify(fit), 'errors', errs.length ? errs : 'none'); await b.close();
})();
