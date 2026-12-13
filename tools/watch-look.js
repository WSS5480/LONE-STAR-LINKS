// node tools/watch-look.js [w h] -> shots/watch-<w>-<spot>.png (Dec 13 2026): the online "Waiting for <name>" view (watchCam) from the tee,
// the fairway, a chip beside the green and a putt, with a stand-in for the waiting banner so the golfer must sit clear of it.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
const num = process.argv.slice(2).filter(a => /^\d+$/.test(a)), VW = +num[0] || 390, VH = +num[1] || 844;
(async () => { fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' });
    const ext = path.extname(f), ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream'; r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': ct } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://golf.local/golf/?seed=5&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 90000 });
  const G = (f, a) => p.evaluate(f, a);
  for (const [name, hi, how] of [['tee', 3, 'tee'], ['fairway', 3, 'fair'], ['chip', 0, 'chip'], ['putt', 0, 'putt']]) {
    await G(hi => { __golf.start({ players: [{ name: 'Vixs', color: '#f4c430' }], opts: { ctp: false }, course: 'ranch18', holes: [hi] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); __golf.advance(40, 1000 / 30, true); }, hi);
    if (how !== 'tee') await G(how => { const Gx = window.Golf, H = Gx.holeOf(__golf.A.s), pin = H.pin, r = H.def.route, a = r[r.length - 2] || r[0], dx = pin.x - a[0], dy = pin.y - a[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
      const back = how === 'fair' ? 150 : how === 'chip' ? 22 : 7; const x = pin.x - ux * back, y = pin.y - uy * back; __golf.place(x, y, Gx.surfaceAt(H, x, y)); }, how);
    await G(() => { __golf.watch(); __golf.advance(10, 1000 / 30, true); __golf.render(); });
    await G(() => { let d = document.getElementById('fakeBar'); if (!d) { d = document.createElement('div'); d.id = 'fakeBar'; document.body.appendChild(d); }
      const w = Math.min(innerWidth - 120, 720); d.style.cssText = `position:fixed;left:50%;top:14px;transform:translateX(-50%);width:${w}px;height:${innerWidth > innerHeight ? 74 : 86}px;background:rgba(20,26,10,.82);border:2px solid #6a6a3a;border-radius:16px;z-index:99;color:#ffd24a;font:800 18px system-ui;text-align:center;padding-top:8px`; d.textContent = 'Waiting for Vixs'; });
    await p.screenshot({ path: path.join(OUT, `watch-${VW}-${name}.png`) }); }
  console.log('errors', errs.length ? errs : 'none'); await b.close(); })();
