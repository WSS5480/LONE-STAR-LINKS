// node tools/spot-look.js [label ...] -> shots/spot-<label>.png (Dec 8 2026). Puts the ball at awkward spots on the themed holes (foot of a
// canyon wall, on a wall face, on top of a butte, by a rock spire, under a bluff, at the foot of the tee mesa) and checks the address
// view: the camera is above the drawn ground, the ball is in view and not hidden. Exits non-zero on a failure or a page error.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
const SPOTS = [ // [label, hole index, x, y, lie]
  ['narrows-wall-foot', 22, -25, 190, 'rough'], ['narrows-wall-face', 22, -38, 190, 'deep'], ['narrows-right-face', 22, 40, 260, 'deep'],
  ['bandit-butte-top', 24, 48, 204, 'deep'], ['bandit-butte-foot', 24, 22, 212, 'rough'],
  ['hoodoo-spire', 23, -28, 190, 'deep'], ['rimrock-mesa-foot', 18, 0, 37, 'rough'], ['mirage-mesa-foot', 25, 4, 36, 'deep'],
  ['sundown-under-mesa', 26, -2, 419, 'deep'], ['bluff-foot', 31, 0, 42, 'rough'], ['bluff-left-hill', 31, -44, 200, 'deep'],
  ['swim-behind-green', 29, 0, 175, 'deep'], ['whitetail-fall-away', 28, -40, 170, 'deep'], ['riverroad-bank', 27, -24, 200, 'deep'], ['dryguch-in-gulch', 21, 10, 186, 'sand']
];
const want = process.argv.slice(2), list = want.length ? SPOTS.filter(s => want.includes(s[0])) : SPOTS;
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': { '.js': 'application/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.bin': 'application/octet-stream' }[e] || 'application/octet-stream' } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=3&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
  const G = (f, a) => p.evaluate(f, a); let bad = 0, cur = -1;
  for (const [label, hi, x, y, lie] of list) {
    if (hi !== cur) { cur = hi; await G(i => { __golf.start({ players: [{ name: 'You', color: '#ffffff' }], opts: { ctp: false }, course: 'west18', holes: [i] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); for (let k = 0; k < 80 && __golf.mode() !== 'aim'; k++) __golf.advance(2, 0, true); }, hi); }
    const r = await G(([x, y, lie]) => { __golf.check(true); const n0 = __golf.checkLog().fails.length; __golf.place(x, y, lie); for (let k = 0; k < 60 && __golf.mode() !== 'aim'; k++) __golf.advance(2, 1000 / 30, true); __golf.advance(14, 1000 / 30, true); __golf.render();
      const W = __golf.world, c = __golf.camera.position, Gx = window.Golf, H = Gx.holeOf(__golf.A.s), ck = __golf.checkLog(), gr = Gx.gradAt(H, x, y);
      return { mode: __golf.mode(), clr: +(c.y - W.hAt(c.x, -c.z)).toFixed(2), camH: +(c.y - W.hAt(x, y)).toFixed(1), slope: +Math.hypot(gr[0], gr[1]).toFixed(2), surf: Gx.surfaceAt(H, x, y), fails: ck.fails.slice(n0).map(f => f.k), addrMin: ck.addrMin }; }, [x, y, lie]);
    await p.screenshot({ path: path.join(OUT, 'spot-' + label + '.png') });
    const okk = r.mode === 'aim' && r.clr >= 0.5 && !r.fails.length; if (!okk) bad++;
    console.log((okk ? 'ok  ' : 'FAIL') + ' ' + label.padEnd(22), JSON.stringify(r));
  }
  console.log('errors', errs.length ? errs.slice(0, 4) : 'none'); await b.close();
  if (bad || errs.length) { console.log('SPOT-LOOK FAILED', bad); process.exit(1); } console.log('SPOT-LOOK OK', list.length, 'spots');
})();
