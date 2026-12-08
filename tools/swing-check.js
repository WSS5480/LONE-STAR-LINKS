// node tools/swing-check.js [dist] (Dec 8 2026) -> real trackball swings (smooth, jiggly, fast, slow, short) through the game loop at ~60 fps with frame-time
// jitter, every bone and the club head recorded per frame. 'pop' = a point moves far more in one frame than in the frames either side; 'rev' =
// it reverses hard. Use it after any golfer change. Expected now: putter 0; full swings only a fast left-elbow turn just after impact (u 0.67-0.73).
// real trackball input through the game loop at 60 fps (with frame-time jitter); per frame record every bone's world position + club head.
// Flags spikes: a point that moves much more in one frame than in the frames either side (pop), or reverses hard (jitter).
const { chromium } = require('/opt/npm-tools/node_modules/playwright'); const fs = require('fs'), path = require('path'); const ROOT = process.argv[2] || '/home/claude/lone-star-links/dist';
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader'] }); const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); r.fulfill({ status: 200, body: fs.readFileSync(f), contentType: f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://golf.local/golf/?seed=3&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title' && __golf.golfer.real, null, { timeout: 90000 });
  const out = await p.evaluate(() => {
    const res = [];
    const PATTERNS = {
      smooth: [['down'], ...Array.from({ length: 30 }, (_, i) => ['move', 0, 3]), ['up'], ['wait', 10], ['down2'], ...Array.from({ length: 6 }, () => ['move', 0, -25]), ['up']],
      jiggle: [['down'], ...Array.from({ length: 20 }, () => ['move', 0, 4]), ['move', 0, -3], ['move', 0, -3], ['move', 0, 2], ['move', 0, 5], ['move', 0, -2], ['move', 0, 6], ['up'], ['wait', 6], ['down2'], ...Array.from({ length: 6 }, () => ['move', 0, -25]), ['up']],
      fastback: [['down'], ['move', 0, 40], ['move', 0, 40], ['up'], ['wait', 3], ['down2'], ...Array.from({ length: 5 }, () => ['move', 0, -30]), ['up']],
      slowfwd: [['down'], ...Array.from({ length: 15 }, () => ['move', 0, 5]), ['up'], ['wait', 20], ['down2'], ...Array.from({ length: 14 }, () => ['move', 0, -8]), ['up']],
      short: [['down'], ...Array.from({ length: 6 }, () => ['move', 0, 2]), ['up'], ['wait', 5], ['down2'], ...Array.from({ length: 5 }, () => ['move', 0, -15]), ['up']],
    };
    for (const club of ['DR', '7I', 'SW', 'PT']) for (const pn of Object.keys(PATTERNS)) {
      __golf.start({ players: [{ name: 'Tex', color: '#2f6fd6' }], opts: { ctp: false }, course: 'ranch18', holes: [0] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); for (let i = 0; i < 120 && __golf.mode() !== 'aim'; i++) __golf.advance(1, 16, true);
      __golf.A.club = club; __golf.golfer.setClub(club); __golf.advance(20, 16, true);
      const g = __golf.golfer, im = g.impl, pad = __golf.rect('#pad'), R = pad.w / 2; let x = pad.x, y = pad.y - R * 0.45;
      const frames = []; let t = 0, seedv = 1; const rnd = () => (seedv = (seedv * 16807) % 2147483647) / 2147483647;
      const rec = () => { im.group && im.group.updateMatrixWorld(true); const pts = im.P.map(v => v.clone()); pts.push(im.headPos.clone()); frames.push({ pts, u: g.u, mode: __golf.mode() }); };
      const frame = () => { const ms = rnd() < 0.08 ? 33 : 14 + rnd() * 5; __golf.advance(1, ms, true); rec(); };
      for (const st of PATTERNS[pn]) {
        if (st[0] === 'down') { __golf.down(x, y); frame(); }
        else if (st[0] === 'down2') { y = pad.y + R * 0.2; __golf.down(x, y); frame(); }
        else if (st[0] === 'move') { y += st[2]; __golf.move(x, y); frame(); }
        else if (st[0] === 'up') { __golf.up(x, y); frame(); }
        else if (st[0] === 'wait') for (let k = 0; k < st[1]; k++) frame();
      }
      for (let k = 0; k < 150 && !['settle', 'aim', 'holecard'].includes(__golf.mode()) || k < 60; k++) frame();
      // analyse: per point per frame displacement d[f]; spike if d[f] > 0.06 m and d[f] > 3.5 * max(d[f-1], d[f+1]) ; reversal if the velocity flips with both steps > 0.03 m
      let worst = [];
      const NP = frames[0].pts.length;
      for (let i = 0; i < NP; i++) for (let f = 2; f < frames.length - 1; f++) {
        const a = frames[f - 2].pts[i], b2 = frames[f - 1].pts[i], c = frames[f].pts[i], d2 = frames[f + 1].pts[i];
        const d0 = c.distanceTo(b2), dm = b2.distanceTo(a), dp = d2.distanceTo(c);
        if (d0 > 0.05 && d0 > 3.5 * Math.max(dm, dp, 0.004)) worst.push(['pop', i, f, d0, dm, dp, frames[f].u.toFixed(3), frames[f - 1].u.toFixed(3), frames[f].mode]);
        const v1 = b2.clone().sub(a), v2 = c.clone().sub(b2); if (v1.length() > 0.03 && v2.length() > 0.03 && v1.dot(v2) / (v1.length() * v2.length()) < -0.5) worst.push(['rev', i, f, v2.length(), v1.length(), 0, frames[f].u.toFixed(3), frames[f - 1].u.toFixed(3), frames[f].mode]);
      }
      // u trace summary
      const us = frames.map(fr => fr.u); let uRev = 0; for (let f = 1; f < us.length; f++) if (us[f] < us[f - 1] - 1e-4 && us[f] > 0) uRev++;
      const names = im.names || Object.keys(im.ix);
      res.push(club + ' ' + pn + ': frames ' + frames.length + ' u-backsteps ' + uRev + ' issues ' + worst.length + (worst.length ? '\n    ' + worst.slice(0, 8).map(w => w[0] + ' ' + (w[1] === NP - 1 ? 'clubhead' : (names[w[1]] || w[1])) + ' f' + w[2] + ' ' + w[3].toFixed(3) + ' (prev ' + w[4].toFixed(3) + ' next ' + w[5].toFixed(3) + ') u ' + w[7] + '->' + w[6] + ' ' + w[8]).join('\n    ') : ''));
    }
    return res;
  });
  console.log(out.join('\n')); console.log('errors', errs); await b.close();
})();
