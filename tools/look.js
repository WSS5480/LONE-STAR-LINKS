// node tools/look.js [w h] -> /tmp/look-*.png : quick stills for visual iteration (aim view, golfer poses close up, green)
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'dist'), VW = +process.argv[2] || 390, VH = +process.argv[3] || 844;
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': f.endsWith('.js') ? 'application/javascript' : f.endsWith('.html') ? 'text/html' : f.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream' } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=3&nopractice'); await p.waitForFunction(() => window.__golf && window.__golf.mode() === 'title', null, { timeout: 60000 });
  const shot = async n => { await p.evaluate(() => __golf.render()); await p.screenshot({ path: '/tmp/look-' + n + '.png', timeout: 120000 }); console.log(n); };
  await p.evaluate(() => { const r = __golf.rect('[data-a=solo]'); __golf.tap(r.x, r.y); __golf.advance(5, 0, true); __golf.tap(__golf.rect('#skip').x, __golf.rect('#skip').y); __golf.advance(20, 0, true); });
  await shot('aim');
  console.log(await p.evaluate(() => JSON.stringify(__golf.info())));
  // golfer close-ups at several swing phases (side view and behind view)
  for (const [u, n] of [[0, 'addr'], [0.5, 'top'], [0.62, 'impact'], [1, 'finish']]) {
    await p.evaluate(u => { const A = __golf.A, g = __golf.golfer; A.mode = 'pose'; g.set(u); const p0 = g.group.position.clone(); const cam = __golf.camera; const d = { x: Math.sin(A.aim), z: -Math.cos(A.aim) }; cam.position.set(p0.x - d.x * 1.5 + d.z * 3.2, p0.y + 1.3, p0.z - d.z * 1.5 - d.x * 3.2); cam.lookAt(p0.x - d.z * 0.6 + d.x * 0.3, p0.y + 0.9, p0.z + d.x * 0.6 + d.z * 0.3); }, u);
    await shot('golfer-' + n);
  }
  console.log('errors', errs.slice(0, 5)); await b.close();
})();
