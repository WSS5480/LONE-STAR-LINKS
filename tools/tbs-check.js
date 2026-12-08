// node tools/tbs-check.js -> checks the trackball sensitivity setting through the real pad handlers:
// 2x is the default; at 2x half the roll back gives the same backswing and half the flick speed gives the same power as at 1x; the
// few-px dead zone is the same size at any setting; the scorecard button steps 2 -> 3 -> 1 -> 1.5 -> 2 and the choice is kept on the
// device. Exits non-zero on any failure or page error.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = process.env.DIST || path.join(__dirname, '..', 'dist');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else fail++; console.log((c ? 'ok   ' : 'FAIL ') + m); };
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const open = async (stored, knows) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); r.fulfill({ status: 200, body: fs.readFileSync(f), contentType: f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' }); });
    if (stored != null) await ctx.addInitScript(v => { try { localStorage.setItem('lsl-tbs', v); } catch (e) {} }, String(stored));
    if (knows) await ctx.addInitScript(() => { try { localStorage.setItem('lsl-wheel', '1'); } catch (e) {} });
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.goto('http://golf.local/golf/?seed=5'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
    await p.evaluate(() => { __golf.start({ players: [{ name: 'Tex', color: '#2f6fd6' }], opts: { ctp: false }, course: 'ranch18', holes: [0] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); for (let i = 0; i < 80 && __golf.mode() !== 'aim'; i++) __golf.advance(2, 0, true); });
    p.G = (f, a) => p.evaluate(f, a); p.adv = n => p.G(n => __golf.advance(n, 0, true), n);
    const r = await p.G(() => __golf.rect('#pad')); p.R = r.w / 2; p.x0 = r.x; p.y0 = r.y - p.R * 0.45;
    // roll back `px`, lift: returns the locked backswing (0..1) or null if the roll was too small to count; `reset` taps RESET afterwards
    p.back = async (px, reset) => { await p.G(([x, y]) => __golf.down(x, y), [p.x0, p.y0]); await p.adv(1); for (let i = 1; i <= 8; i++) { await p.G(([x, y]) => __golf.move(x, y), [p.x0, p.y0 + px * i / 8]); await p.adv(1); }
      await p.G(([x, y]) => __golf.up(x, y), [p.x0, p.y0 + px]); await p.adv(3); const L = await p.G(() => __golf.A.lockBS ? __golf.A.lockBS.maxBack : null);
      if (reset && L != null) { await p.G(() => document.getElementById('resetBtn').click()); await p.adv(2); } return L; };
    // roll forward at `step` px per frame (33 ms) until the shot fires: returns the shot's power
    p.fwd = async (step) => { let py = r.y + p.R * 0.2; await p.G(([x, y]) => __golf.down(x, y), [p.x0, py]); await p.adv(1);
      for (let i = 0; i < 30; i++) { py -= step; await p.G(([x, y]) => __golf.move(x, y), [p.x0, py]); if (await p.G(() => __golf.mode()) !== 'swing') break; await p.adv(1); }
      await p.G(([x, y]) => __golf.up(x, y), [p.x0, py]); await p.adv(1); return p.G(() => __golf.A.inp ? __golf.A.inp.power : null); };
    return p;
  };
  const near = (a, b, e) => a != null && Math.abs(a - b) <= (e || 0.006);
  // ---- default (nothing stored): 2x
  let p = await open(null); const R = p.R, full = R * 0.85;
  ok(await p.G(() => __golf.tbs()) === 2, 'default sensitivity is 2x');
  let L = await p.back(0.5 * full / 2, true); ok(near(L, 0.5), '2x: a roll back of ' + (0.5 * full / 2).toFixed(1) + ' px sets a 50% backswing (got ' + L + ')');
  L = await p.back(0.5 * full, true); ok(near(L, 1), '2x: the roll that was 50% at 1x (' + (0.5 * full).toFixed(1) + ' px) is now a full backswing (got ' + L + ')');
  L = await p.back(3, true); ok(L == null, '2x: a 3 px twitch does not set a backswing (got ' + L + ')');
  L = await p.back(5, true); ok(L != null && L > 0.1, '2x: a 5 px roll does (got ' + L + ')');
  const s2 = await p.G(R => [__golf.strokeFrom(1, 0, 0, R * 0.0115 / 2, false, R).power, __golf.strokeFrom(1, 0, 0, R * 0.0115 / 4, false, R).power, __golf.strokeFrom(0.8, 0, 0, R * 0.0115 * 0.45, true, R).power], R);
  ok(near(s2[0], 1) && near(s2[1], 0.5), '2x: half the old full-power flick speed is full power, a quarter is half (' + s2.slice(0, 2).map(x => x.toFixed(3)) + ')');
  ok(near(s2[2], 0.8), '2x: a gentle putting stroke (0.45x the old reference speed) keeps the pace the backswing set (' + s2[2].toFixed(3) + ')');
  L = await p.back(0.6 * full / 2, false); const pw2 = await p.fwd(42 / 2); ok(near(L, 0.6) && near(pw2, 0.6), '2x: real stroke, 60% back + a flick at half the old speed = 60% power (back ' + L + ', power ' + pw2 + ')');
  ok(!p.errs.length, 'no page errors at 2x' + (p.errs.length ? ': ' + p.errs.join(' | ') : '')); await p.context().close();
  // ---- stored 1x: the original feel
  p = await open(1); ok(await p.G(() => __golf.tbs()) === 1, 'a stored 1x is used');
  L = await p.back(0.5 * full, true); ok(near(L, 0.5), '1x: ' + (0.5 * full).toFixed(1) + ' px back = 50% (got ' + L + ')');
  L = await p.back(3, true); ok(L == null, '1x: a 3 px twitch does not set a backswing'); L = await p.back(5, true); ok(L != null, '1x: a 5 px roll does');
  const s1 = await p.G(R => [__golf.strokeFrom(1, 0, 0, R * 0.0115 / 2, false, R).power, __golf.strokeFrom(1, 0, 0, R * 0.0115, false, R).power], R);
  ok(near(s1[0], 0.5) && near(s1[1], 1), '1x: the same flick speeds give half the power they give at 2x (' + s1.map(x => x.toFixed(3)) + ')');
  // ---- the scorecard button steps the setting and it is kept
  const seq = []; for (let i = 0; i < 4; i++) seq.push(await p.G(() => { const g = window.__golf; g.U.card(g.s(), {}); const bt = Array.from(document.querySelectorAll('.screen .btn')).find(x => /TRACKBALL/.test(x.textContent)); if (!bt) return null; bt.click(); return [bt.textContent, g.tbs(), localStorage.getItem('lsl-tbs')]; }));
  ok(seq.every(x => x) && seq.map(x => x[1]).join(',') === '1.5,2,3,1', 'scorecard TRACKBALL button steps 1 -> 1.5 -> 2 -> 3 -> 1 (' + seq.map(x => x && x[1]).join(',') + ')');
  ok(seq.every(x => x && String(x[1]) === x[2] && x[0].indexOf('TRACKBALL ' + x[1] + '×') === 0), 'the button shows the setting and it is saved on the device (' + (seq[0] && seq[0][0]) + ')');
  ok(!p.errs.length, 'no page errors at 1x' + (p.errs.length ? ': ' + p.errs.join(' | ') : '')); await p.context().close();
  // ---- a stored value that is not one of the steps falls back to the default
  p = await open(7); ok(await p.G(() => __golf.tbs()) === 2, 'an unknown stored value falls back to 2x'); await p.context().close();
  // ---- the one-time notice: a player who already knows the game is told once at the next shot; a new player never is
  const tipNow = p => p.G(() => { const e = document.getElementById('tip'); return e && !e.classList.contains('hide') ? e.textContent : ''; });
  const again = p => p.G(() => { const g = window.__golf, b = g.s().balls[g.s().turn]; g.place(b.x, b.y, b.lie); g.advance(1, 0, true); });
  p = await open(null, true); let t1 = await tipNow(p); await again(p); let t2 = await tipNow(p);
  ok(/Trackball now 2× sensitive/.test(t1) && !/Trackball/.test(t2), 'a returning player is told once: "' + t1 + '" then "' + t2 + '"'); await p.context().close();
  p = await open(null, false); t1 = await tipNow(p); await p.G(() => { try { localStorage.setItem('lsl-wheel', '1'); } catch (e) {} }); await again(p); t2 = await tipNow(p);
  ok(!/Trackball/.test(t1) && !/Trackball/.test(t2), 'a new player is not shown the notice: "' + t1 + '" then "' + t2 + '"'); await p.context().close();
  p = await open(1, true); t1 = await tipNow(p); ok(!/Trackball/.test(t1), 'no notice for a player already on 1x: "' + t1 + '"'); await p.context().close();
  await b.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
