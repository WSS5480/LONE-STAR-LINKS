// node tools/putt-look.js [w h] [hole indexes...] -> shots/plook-<w>-<i>-tee.png : the tee view of putting holes (quick visual iteration)
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
const VW = +process.argv[2] || 390, VH = +process.argv[3] || 844, IDS = process.argv.slice(4).map(Number);
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': { '.js': 'application/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json' }[e] || 'application/octet-stream' } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=4&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
  for (const i of (IDS.length ? IDS : [...Array(18).keys()])) {
    await p.evaluate(i => { __golf.start({ players: [{ name: 'You', color: '#ffffff' }], opts: { ctp: false }, course: 'putt18', holes: [i] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); __golf.advance(40, 0, true); }, i);
    await p.evaluate(() => __golf.render()); await p.screenshot({ path: path.join(OUT, 'plook-' + VW + '-' + i + '-tee.png') });
    console.log(i, JSON.stringify(await p.evaluate(() => __golf.info())), await p.evaluate(() => __golf.mode()));
  }
  console.log('errors', errs.slice(0, 5)); await b.close();
})();
