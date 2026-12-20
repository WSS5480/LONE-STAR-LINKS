// Rio Fireball roulette + Rio Blaze Fireball slot's growing hold: bet coverage, payouts, bonus, skill move, route checks
'use strict';
const assert = require('assert'), RL = require('./casino-roulette'), E = require('./casino-engine'), http = require('http');
let pass = 0, fail = 0; const T = (n, f) => Promise.resolve().then(f).then(() => pass++, e => { fail++; console.log('FAIL', n, e.message); });
(async () => {
  await T('covers', () => { assert.deepStrictEqual(RL.cover('n-17'), [17]); assert.deepStrictEqual(RL.cover('sp-1-2'), [1, 2]); assert.strictEqual(RL.cover('sp-3-4'), null); assert.deepStrictEqual(RL.cover('sp-2-5'), [2, 5]); assert.deepStrictEqual(RL.cover('sp-0-3'), [0, 3]);
    assert.deepStrictEqual(RL.cover('st-2'), [4, 5, 6]); assert.deepStrictEqual(RL.cover('co-1'), [1, 2, 4, 5]); assert.strictEqual(RL.cover('co-3'), null); assert.strictEqual(RL.cover('ln-1').length, 6);
    assert.strictEqual(RL.cover('dz-3').length, 12); assert.deepStrictEqual(RL.cover('cl-1').slice(0, 3), [1, 4, 7]); assert.strictEqual(RL.cover('red').length, 18); assert.strictEqual(RL.cover('n-37'), null); assert.strictEqual(RL.cover('zz'), null); });
  await T('wheel', () => { assert.strictEqual(RL.WHEEL.length, 37); assert.strictEqual(new Set(RL.WHEEL).size, 37); });
  await T('pays', () => { const r = E.rng(3); for (let i = 0; i < 3000; i++) { const x = RL.spin(r, { 'n-7': 100, red: 100, 'dz-1': 100 }, 1);
      let exp = 0; if (x.n === 7) exp += 2600; if (RL.RED.has(x.n)) exp += 200; if (x.n >= 1 && x.n <= 12) exp += 300; assert.strictEqual(x.base, exp);
      if (x.fire) { assert.strictEqual(x.n, 7); assert(x.bonus.some(b => b.n === 7)); } } });
  await T('bonus numbers 3-7', () => { const r = E.rng(9); for (let i = 0; i < 2000; i++) { const b = RL.bonusNumbers(r); assert(b.length >= 3 && b.length <= 7); assert.strictEqual(new Set(b.map(x => x.n)).size, b.length); } });
  await T('bonus grid rules', () => { const r = E.rng(5); for (let i = 0; i < 3000; i++) { const G = RL.bonusGrid(r, 1); assert.strictEqual(G.board.length, 149); assert.strictEqual(G.board.filter(v => v === 'D').length, 8);
      const last = G.drops[G.drops.length - 1]; G.drops.slice(0, -1).forEach(d => assert(d.double)); if (!last.double) assert.strictEqual(G.x, Math.min(2500, G.board[last.i] * G.m)); assert(G.x <= 2500 && G.x >= 30); } });
  await T('blaze growing hold', () => { const G = E.games.blaze, r = E.rng(8); let n = 0, grew = 0;
    for (let i = 0; i < 40000 && n < 150; i++) { const b = G.spin(r, 5000, false, 1); if (!b.fg) continue; n++; const h = G.hold(r, 5000, 1, b); assert(h.grow); assert.strictEqual(h.steps[0].cells.length, 40);
      const c0 = h.steps[0].cells.filter(Boolean).length; assert.strictEqual(c0, b.coins); h.steps[0].cells.forEach((c, j) => { if (c) assert(j >= 20); }); // 8 rows x 5, reels are rows 4-7
      for (let j = 1; j < h.steps.length; j++) { const st = h.steps[j], pv = h.steps[j - 1]; assert.strictEqual(st.left, st.add.length ? 3 : pv.left - 1); st.add.forEach(x => assert(x >= (8 - pv.rows) * 5)); }
      const cnt = h.steps[h.steps.length - 1].cells.filter(Boolean).length; [10, 14, 18, 22].forEach((u, q) => { if (cnt >= u) assert(h.rows >= 5 + q); }); if (h.rows > 4) grew++; }
    assert(n >= 100 && grew > 10); });
  await T('payback near table', () => { const p = RL.payback(1, 8000, E.rng(77)); assert(Math.abs(p.perfect - 0.9876) < 0.04, p.perfect); });
  // route
  const { startServer } = require('./server.js'); const srv = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'k' } }); const port = srv.port;
  const post = (u, b) => new Promise((ok, no) => { const d = JSON.stringify(b); const q = http.request({ port, path: u, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } }, s => { let x = ''; s.on('data', c => x += c); s.on('end', () => ok({ code: s.statusCode, j: JSON.parse(x || '{}') })); }); q.on('error', no); q.end(d); });
  const j = (await post('/casino/join', { name: 'RT' })).j; await post('/casino/buyin', { t: j.t, amount: 100000 });
  await T('bad bet', async () => { assert.strictEqual((await post('/casino/roulette', { t: j.t, bets: { 'sp-3-4': 100 } })).code, 400); assert.strictEqual((await post('/casino/roulette', { t: j.t, bets: { red: 30 } })).code, 400); assert.strictEqual((await post('/casino/roulette', { t: j.t, bets: { red: 2600 } })).code, 400); });
  await T('spin + move', async () => { let done = 0; for (let i = 0; i < 400 && done < 3; i++) { await new Promise(r => setTimeout(r, 260)); const x = await post('/casino/roulette', { t: j.t, bets: { red: 100, 'n-17': 25 } });
      assert.strictEqual(x.code, 200, JSON.stringify(x.j)); const bal0 = x.j.player.balance;
      if (x.j.skill) { assert.strictEqual(RL.WHEEL[(x.j.idx + (x.j.skill.dir === 'up' ? -1 : 1) + 37) % 37], x.j.skill.at);
        const wrong = await post('/casino/skill', { t: j.t, reel: 0, dir: x.j.skill.dir === 'up' ? 'down' : 'up' }); assert.strictEqual(wrong.j.hit, false);
        const right = await post('/casino/skill', { t: j.t, reel: 0, dir: x.j.skill.dir }); assert.strictEqual(right.j.hit, true); assert.strictEqual(right.j.player.balance, bal0 + x.j.base); done++; } } assert(done >= 3); });
  await T('firecrackers: a fully burnt string starts the bonus', () => { const g = E.games.fire, F = E.FIRE.hold.FULL; assert.strictEqual(F, 120); const r = E.rng(5); let n = 0;
    for (let i = 0; i < 4000 && n < 5; i++) { const b = g.spinFire(r, 100, 1, { fill: [F - 1, 0, 0, 0] }); if (b.fg) continue; const f = g.featureFire(r, 100, 1, b);
      if (b._st.fill[0] >= F) { assert(f.hold, 'bonus started'); assert.strictEqual(f.hold.by, 'string'); assert.deepStrictEqual(f.hold.active, ['triple']); assert.deepStrictEqual(f.st.fill, [0, 0, 0, 0]); n++; }
      else assert(!f.hold, 'no bonus without a burnt string or 6 coins'); } assert(n >= 1); });
  await T('player play detail: every spin recorded, skill collected, by game', async () => { const get = (u) => new Promise((ok, no) => http.get({ port, path: u, headers: { 'x-casino-key': 'k' } }, s => { let x = ''; s.on('data', c => x += c); s.on('end', () => ok({ code: s.statusCode, j: JSON.parse(x || '{}') })); }).on('error', no));
    const k = (await post('/casino/join', { name: 'PD' })).j; await post('/casino/buyin', { t: k.t, amount: 50000 }); let n = 0, hit = 0;
    for (let i = 0; i < 12; i++) { await new Promise(r => setTimeout(r, 260)); const x = await post('/casino/spin', { t: k.t, bet: 100, game: i % 2 ? 'fire' : 'blaze' }); if (x.code !== 200) continue; n++;
      if (x.j.skill) { const g = await post('/casino/skill', { t: k.t, reel: x.j.skill.reel, row: x.j.skill.row, dir: x.j.skill.dir }); if (g.j.hit) hit += g.j.win; } }
    const me = (await get('/casino/admin/summary')).j.players.find(x => x.name === 'PD') || {}; const d = await get('/casino/admin/player?id=' + me.id); assert.strictEqual(d.code, 200, JSON.stringify(d.j));
    assert.strictEqual(d.j.spins.length, n); assert.strictEqual(d.j.games.reduce((a, g) => a + g.spins, 0), n); assert.strictEqual(d.j.spins.reduce((a, x) => a + x.skill_paid, 0), hit);
    assert.strictEqual(d.j.games.reduce((a, g) => a + g.won, 0), d.j.player.won, 'won by game adds up to the account'); assert(d.j.games.some(g => g.name === 'Rio Firecrackers'));
    assert.strictEqual(d.j.player.t, undefined); assert.strictEqual((await get('/casino/admin/player?id=999999')).code, 404); });
  await T('stampede gold: arrows grow only the middle reels; a reel at the top wins its own prize and only it drops back', () => { const g = E.games.stampede, r = E.rng(9), M = g.rise.MAX; let runs = 0, grew = 0; const seen = {};
    for (let i = 0; i < 20000 && Object.keys(seen).length < 3; i++) { const st = { h: [9, M - 1, M - 1, M - 1, 6] }, b = g.spinRise(r, 100, 0.3, st), want = [4, M - 1, M - 1, M - 1, 4];
      b.grid.forEach((col, c) => assert.strictEqual(col.length, want[c], 'reel ' + c + ' height (reels 1 and 5 always 4)'));
      assert(b.grid[0].concat(b.grid[4]).every(x => x !== 'ARROW'), 'no arrows on reels 1 and 5');
      b.rise.grown.forEach((v, c) => assert.strictEqual(v, Math.min(M, want[c] + b.rise.arrows[c]))); if (b.rise.arrows.some(Boolean)) grew++;
      const F = g.featureRise(r, 100, 0.3, b);
      if (b.rise.hit.length) { runs++; assert.strictEqual(F.tops.length, b.rise.hit.length); F.tops.forEach(t => { seen[t.t] = 1; assert.strictEqual(F.st.h[t.reel], 4, 'the reel that won drops to 4');
          if (t.t === 'run') { assert.strictEqual(F.run.n, 8); F.free.slice(-8).forEach(f => { assert.strictEqual(f.grid[t.reel].length, M); assert(f.grid.every(col => !col.includes('ARROW'))); }); } else assert(t.amount > 0); });
        b.rise.grown.forEach((v, c) => { if (!b.rise.hit.includes(c)) assert.strictEqual(F.st.h[c], v, 'other reels keep their height'); }); }
      else assert.deepStrictEqual(F.st.h, b.rise.grown); }
    assert.deepStrictEqual(Object.keys(seen).sort(), ['big', 'run', 'stampede']);
    assert(runs >= 1 && grew >= runs); // Dec 19 2026: 50 lines on the bottom 4 rows of each reel (a grown reel's extra top rows don't count for lines)
    const w = g.evaluate([['T', 'J', 'Q', 'BISON'], ['Q', 'Q', 'T', 'J', 'Q', 'BISON'], ['K', 'J', 'T', 'BISON'], ['A', 'A', 'A', 'A'], ['K', 'K', 'K', 'K']], [[1, 1, 1, 1], [1, 1, 1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1]], 100, false, 1);
    const bw = w.wins.find(x => x.s === 'BISON'); assert(bw && bw.n === 3 && bw.cells[1][1] === 5, 'a line across uneven reels uses each reel\'s bottom rows'); });
  await T('stampede gold route: heights saved per player and returned', async () => { const k = (await post('/casino/join', { name: 'RZ' })).j; await post('/casino/buyin', { t: k.t, amount: 50000 }); let last = null;
    for (let i = 0; i < 25; i++) { await new Promise(r => setTimeout(r, 260)); const x = await post('/casino/spin', { t: k.t, bet: 100, game: 'stampede' }); if (x.code === 409) { await new Promise(r => setTimeout(r, 400)); continue; } if (x.code !== 200) continue;
      assert(x.j.base.rise, 'rise info'); if (last && !x.j.run) assert.deepStrictEqual(x.j.base.rise.h, last, 'next spin starts at the saved heights'); last = x.j.base.rise.grown.map((v, c) => x.j.tops && x.j.tops.some(t => t.reel === c) ? 4 : v);
      if (x.j.skill) await post('/casino/skill', { t: k.t, reel: x.j.skill.reel, row: x.j.skill.row, dir: x.j.skill.dir }); }
    const h = await new Promise((ok, no) => http.get({ port, path: '/casino/rise?game=stampede&t=' + k.t }, s => { let d = ''; s.on('data', c => d += c); s.on('end', () => ok(JSON.parse(d))); }).on('error', no)); assert.deepStrictEqual(h.h, last); });
  await srv.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
