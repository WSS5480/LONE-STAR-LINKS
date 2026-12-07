// node tools/bunker-look.js [w h] [hole:bunker ...] -> shots/bunker-<w>-*.png (round 12): main-course bunkers. Per bunker: the ball at
// address in the sand (aim view), the bunker seen from the fairway (depth + face), and a splash mid-shot. Prints the ball check and perf.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots');
const num = process.argv.slice(2).filter(a => /^\d+$/.test(a)), VW = +num[0] || 390, VH = +num[1] || 844;
const list = process.argv.slice(2).filter(a => /:/.test(a)).map(a => a.split(':').map(Number)); if (!list.length) list.push([0, 1], [0, 0]);
(async () => {
  const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); const e = path.extname(f); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': { '.js': 'application/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json' }[e] || 'application/octet-stream' } }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://golf.local/golf/?seed=4&nopractice'); await p.waitForFunction(() => window.__golf && __golf.mode() === 'title', null, { timeout: 60000 });
  const G = (f, a) => p.evaluate(f, a), shot = async n => { await G(() => __golf.render()); await p.screenshot({ path: path.join(OUT, 'bunker-' + VW + '-' + n + '.png'), timeout: 120000 }); console.log('shot', n); };
  await G(() => __golf.check(true));
  for (const [hi, bi] of list) {
    await G(hi => { __golf.start({ players: [{ name: 'You', color: '#ffffff' }], opts: { ctp: false }, course: 'ranch18', holes: [hi] }); __golf.advance(3, 0, true); const s = __golf.rect('#skip'); if (s) __golf.tap(s.x, s.y); __golf.advance(30, 0, true); }, hi);
    const info = await G(([hi, bi]) => { const Gx = window.Golf, H = Gx.holeOf(__golf.A.s), B = Gx.bunkersOf(H)[bi]; // a spot in the sand a little toward the entry side
      const x = B.x - B.fx * Math.min(B.rx, B.ry) * 0.3, y = B.y - B.fy * Math.min(B.rx, B.ry) * 0.3; __golf.place(x, y, 'sand'); __golf.advance(30, 0, true); return { kind: B.kind, x, y, fine: __golf.world.fineCells, perf: __golf.info() }; }, [hi, bi]);
    console.log('hole', hi + 1, 'bunker', bi, info.kind, 'fine cells', info.fine, 'perf', JSON.stringify(info.perf));
    await shot('h' + (hi + 1) + 'b' + bi + '-address');
    // from the fairway (round 12b: the game's own aim camera, golfer and ball in view): the ball on the line of play ~20 m short of the
    // bunker, aimed at it, as a player laying up short of it sees it
    await G(([hi, bi]) => { const Gx = window.Golf, A = __golf.A, H = Gx.holeOf(A.s), B = Gx.bunkersOf(H)[bi], r = H.def.route;
      let best = 1e9, bx = 0, by = 0, dxs = 0, dys = 1; for (let i = 0; i < r.length - 1; i++) { const dx = r[i + 1][0] - r[i][0], dy = r[i + 1][1] - r[i][1], L = Math.hypot(dx, dy); for (let t = 0; t <= 1; t += 0.02) { const x = r[i][0] + dx * t, y = r[i][1] + dy * t, d = Math.hypot(x - B.x, y - B.y); if (d < best) { best = d; bx = x; by = y; dxs = dx / L; dys = dy / L; } } }
      const back = Math.max(B.rx, B.ry) + 20; let x = bx - dxs * back, y = by - dys * back; if (Gx.surfaceAt(H, x, y) === 'sand' || Gx.surfaceAt(H, x, y) === 'water') { x -= dxs * 10; y -= dys * 10; }
      __golf.place(x, y); A.aim = Math.atan2(B.x - x, B.y - y); A.aimDirty = true; __golf.advance(40, 1000 / 30, true); }, [hi, bi]);
    await shot('h' + (hi + 1) + 'b' + bi + '-from-fairway');
    // back in the sand for the close look and the splash
    await G(([hi, bi]) => { const Gx = window.Golf, H = Gx.holeOf(__golf.A.s), B = Gx.bunkersOf(H)[bi], x = B.x - B.fx * Math.min(B.rx, B.ry) * 0.3, y = B.y - B.fy * Math.min(B.rx, B.ry) * 0.3; __golf.place(x, y, 'sand'); __golf.advance(30, 0, true); }, [hi, bi]);
    // close, from the entry side: across the bowl at the face (depth, damp sand and shadow under the lip, the grass face). A debug pose:
    // round 12b: walk round the bowl from the entry side to the first spot clear of every tree canopy (padded 1.5 m)
    await G(([hi, bi]) => { const Gx = window.Golf, H = Gx.holeOf(__golf.A.s), B = Gx.bunkersOf(H)[bi], cam = __golf.camera, R = Math.max(B.rx, B.ry), A = __golf.A; A.mode = 'pose'; __golf.golfer.group.visible = false; __golf.world.ball.visible = false;
      const a0 = Math.atan2(-B.fy, -B.fx); let cx, cy, cz, k;
      for (k = 0; k < 24; k++) { const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.26; cx = B.x + Math.cos(a) * (R + 7); cy = B.y + Math.sin(a) * (R + 7); cz = __golf.world.drawnH(cx, cy) + 2.4; let clear = !__golf.treeAt(cx, cy, cz, 1.5); for (let d = 1; clear && d < R + 7; d += 1) { const u = d / (R + 7); clear = !__golf.treeAt(cx + (B.x - cx) * u, cy + (B.y - cy) * u, cz, 3); } if (clear) break; } /* no tree on or near the view either */
      cam.position.set(cx, cz, -cy); const tx = B.x - (cx - B.x) * 0.55 * R / (R + 7), ty = B.y - (cy - B.y) * 0.55 * R / (R + 7); cam.lookAt(tx, Gx.heightAt(H, tx, ty) + 0.2, -ty); window.__poseK = k; }, [hi, bi]);
    console.log('  across-the-bowl pose: clear of trees after', await G(() => window.__poseK), 'steps');
    await shot('h' + (hi + 1) + 'b' + bi + '-across-the-bowl');
    // the splash: a sand wedge out of the bunker, caught mid-flight
    await G(([hi, bi]) => { const A = __golf.A; __golf.golfer.group.visible = true; __golf.world.ball.visible = true; const Gx = window.Golf, H = Gx.holeOf(A.s), b = A.s.balls[A.s.turn]; A.mode = 'aim'; A.club = 'SW'; A.pending = [{ club: 'SW', aim: Math.atan2(H.pin.x - b.x, H.pin.y - b.y), power: 0.55, path: 0, type: 'normal', spin: 'none' }, 0.55]; for (let i = 0; i < 40 && A.mode !== 'flight'; i++) __golf.advance(1, 1000 / 60, true); __golf.advance(13, 1000 / 60, true); /* round 12b: ~0.2 s in, the spray at the top of its arc */ }, [hi, bi]);
    await shot('h' + (hi + 1) + 'b' + bi + '-splash');
    await G(() => { for (let i = 0; i < 900 && ['flight', 'settle', 'downswing'].includes(__golf.mode()); i++) __golf.advance(1, 1000 / 30, true); });
  }
  const ck = await G(() => __golf.checkLog()); console.log('ballcheck frames', ck.n, 'max turf err', ck.max.toFixed(4), 'fails', ck.fails.length); const byK = {}; ck.fails.forEach(f => { const k = f.hole + ' ' + f.mode + ' ' + f.k + ' ' + f.surf; (byK[k] = byK[k] || []).push(f); }); Object.entries(byK).forEach(([k, v]) => console.log('  FAIL', k, 'x' + v.length, JSON.stringify(v[0])));
  console.log('errors', errs.length ? errs.slice(0, 5) : 'none'); await b.close();
})();
