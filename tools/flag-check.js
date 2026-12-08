// node tools/flag-check.js -> the flag is pulled out of the cup before the ball gets there (Steve, Dec 7 2026).
// Main course chips and putts + putting-course putts: for every shot whose ball comes low within 0.7 m of the cup the flag starts out
// before the ball is within 0.35 m and is fully out (hidden) before the ball reaches the cup; a ball that strikes the flagstick in the
// air leaves the flag in; the flag is back in at the next turn's address. Stills: shots/flag-*.png. Exits non-zero on any failure.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = process.env.DIST || path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const ext = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), contentType: { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.webmanifest': 'application/json' }[ext] || 'application/octet-stream' }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=7'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 90000 });
  const G = (f, a) => p.evaluate(f, a); let fails = 0, cases = 0, pulledN = 0, stills = 0; const fail = m => { fails++; console.log('  FAIL', m); };
  const start = (course, hi) => G(([course, hi]) => { __golf.start({ players: [{ name: 'Tex', color: '#ffffff' }, { name: 'Rosa', color: '#e2b93b' }], opts: { ctp: false }, course, holes: [hi] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); for (let i = 0; i < 80 && __golf.mode() !== 'aim'; i++) { if (__golf.mode() === 'handoff') { const h = __golf.rect('#handoff .btn'); if (h) __golf.tap(h.x, h.y); } __golf.advance(2, 0, true); } return __golf.mode(); }, [course, hi]);
  // play one shot from (x,y) with a plan (want: 'hole' | 'miss' | 'pin'); trace every frame
  async function play(label, x, y, want) {
    const m0 = await G(([x, y]) => { __golf.place(x, y); return __golf.mode(); }, [x, y]); if (m0 !== 'aim') return fail(label + ' not at address: ' + m0);
    const back = await G(() => ({ pull: __golf.world.flagPull, vis: __golf.world.flagG.visible }));
    if (back.pull != null || !back.vis) fail(label + ' flag not back in at address');
    const plan = await G(want => { const Gx = window.Golf, s = __golf.A.s, H = Gx.holeOf(s), b = s.balls[s.turn], sd = __golf.nextSeed();
      if (want === 'pin') { // a chip that strikes the flagstick in the air
        for (const club of ['LW', 'SW', 'PW', '9I']) for (let pw = 0.3; pw <= 1.0001; pw += 0.01) for (let da = -0.03; da <= 0.0301; da += 0.002) { const aim = Math.atan2(H.pin.x - b.x, H.pin.y - b.y) + da, inp = { p: s.turn, club, aim, power: +pw.toFixed(3), path: 0, seed: sd }; const r = Gx.applyShot(s, inp).result; if (r.sim.events.some(e => e.type === 'pin')) return { club, aim, power: inp.power, path: 0 }; }
        return null; }
      const pl = __golf.auto.plan(want === 'miss' ? { miss: true } : { want: 'hole' }); return pl && { club: pl.club, aim: pl.shotAim, power: pl.power, path: pl.path, type: pl.type };
    }, want);
    if (!plan) { console.log('  (no plan for', label, ')'); return; }
    await G(pl => __golf.shoot(pl), plan); cases++;
    const tr = []; let shotDone = false;
    for (let i = 0; i < 4000; i++) {
      const f = await G(() => { const A = __golf.A, Hh = window.Golf.holeOf(A.s), B = __golf.world.ball.position, w = __golf.world; return { m: A.mode, t: A.pb ? A.pb.t : 0, d: Math.hypot(B.x - Hh.pin.x, -B.z - Hh.pin.y), h: B.y - window.Golf.heightAt(Hh, B.x, -B.z), pull: w.flagPull, vis: w.flagG.visible, pullT: A.pb ? A.pb.pullT : null }; });
      if (f.m === 'flight' || f.m === 'settle') tr.push(f);
      if (f.m === 'flight' && f.pull != null && f.pull > 0.12 && f.pull < 0.4 && stills < 3) { stills++; await G(() => __golf.render()); await p.screenshot({ path: path.join(OUT, 'flag-' + stills + '-' + label.replace(/\W+/g, '_') + '.png') }); }
      if (f.m !== 'flight' && f.m !== 'downswing' && f.m !== 'swing' && f.m !== 'settle') { shotDone = true; break; }
      await G(() => __golf.advance(1, 0, true));
    }
    const res = await G(() => { const r = __golf.A.res; return { out: r.out, holed: r.holed, pin: r.sim.events.some(e => e.type === 'pin'), endD: r.endD }; });
    const lastFl = tr.filter(f => f.m === 'flight').pop();
    if (res.holed && !res.pin && lastFl && lastFl.vis) fail(label + ' flag still showing as the ball dropped (pull ' + lastFl.pull + ')');
    const near = tr.find(f => f.d < 0.7 && f.h < 0.4), close = tr.find(f => f.d < 0.35 && f.h < 0.4), atCup = tr.find(f => f.d < 0.12), firstPull = tr.find(f => f.pull != null);
    let note = '';
    if (res.pin) { if (firstPull) fail(label + ' ball struck the flagstick but the flag was pulled'); note = 'off the stick, flag stayed in'; }
    else if (near) {
      if (!firstPull) fail(label + ' ball came within 0.7 m but the flag was never pulled');
      else { pulledN++; if (close && close.pull == null) fail(label + ' flag still in when the ball was within 0.35 m'); if (atCup && atCup.vis) fail(label + ' flag still showing when the ball reached the cup (pull ' + atCup.pull + ')');
        note = 'pulled at ball ' + firstPull.d.toFixed(2) + ' m from the cup' + (res.holed && lastFl ? ', gone as it dropped: ' + (lastFl.vis ? 'NO' : 'yes') : '') + (atCup ? ', fully out ' + (atCup.vis ? 'NO' : 'yes') + ' at the cup' : ''); }
    } else { if (firstPull) fail(label + ' flag pulled though the ball never came near'); note = 'never near, flag stayed in'; }
    console.log(label.padEnd(30), (res.holed ? 'HOLED' : res.out + ' ' + (res.endD || 0).toFixed(2) + ' m').padEnd(12), note, shotDone ? '' : '(timeout)');
  }
  await G(() => __golf.check(false));
  for (const [course, hi, cases2] of [['ranch18', 0, [['chip 12 m', -12, 'hole'], ['chip 9 m miss', -9, 'miss'], ['putt 2.5 m', -2.5, 'hole'], ['putt 6 m miss', -6, 'miss'], ['chip 15 m off stick', -15, 'pin']]],
                                       ['ranch18', 4, [['chip 10 m', -10, 'hole'], ['putt 1 m', -1, 'hole'], ['chip 18 m off stick', -18, 'pin']]],
                                       ['famous', 0, [['putt-course 3 m', -3, 'hole'], ['putt-course 5 m miss', -5, 'miss']]], ['famous', 3, [['putt-course 4 m', -4, 'hole']]]]) {
    for (const [label, off, want] of cases2) {
      const m = await start(course, hi); if (m !== 'aim') { fail(course + ' ' + hi + ' did not reach address: ' + m); continue; }
      const xy = await G(off => { const H = window.Golf.holeOf(__golf.A.s), t = H.teeHead != null ? H.teeHead : 0, a = Math.atan2(H.tee.x - H.pin.x, H.tee.y - H.pin.y); return [H.pin.x + Math.sin(a) * -off, H.pin.y + Math.cos(a) * -off]; }, off);
      await play(course + ' h' + (hi + 1) + ' ' + label, xy[0], xy[1], want);
    }
  }
  // the flag comes back at the next turn without a fresh place(): miss a putt, let the game hand over to the next player
  { await start('ranch18', 0); const xy = await G(() => { const H = window.Golf.holeOf(__golf.A.s), a = Math.atan2(H.tee.x - H.pin.x, H.tee.y - H.pin.y); return [H.pin.x + Math.sin(a) * 4, H.pin.y + Math.cos(a) * 4]; });
    await G(([x, y]) => { __golf.place(x, y); const pl = __golf.auto.plan({ miss: true }); __golf.shoot({ club: pl.club, aim: pl.shotAim, power: pl.power, path: pl.path }); }, xy);
    let saw = false; for (let i = 0; i < 3000; i++) { const f = await G(() => ({ m: __golf.mode(), pull: __golf.world.flagPull, vis: __golf.world.flagG.visible })); if (f.m === 'flight' && f.pull != null) saw = true; if (saw && f.m === 'aim') { console.log('next turn after a near miss: flag', f.pull == null && f.vis ? 'back in' : 'STILL OUT'); if (f.pull != null || !f.vis) fail('flag not back for the next turn'); break; } if (f.m === 'handoff') await G(() => { const r = __golf.rect('#handoff .btn'); if (r) __golf.tap(r.x, r.y); }); await G(() => __golf.advance(1, 0, true)); }
    if (!saw) console.log('  (near-miss case did not pull the flag; skipped)'); }
  console.log('cases', cases, 'flag pulled in', pulledN, 'stills', stills, 'fails', fails, 'errors', errs.length ? errs.slice(0, 5) : 'none');
  await b.close(); process.exit(fails || errs.length ? 1 : 0);
})();
