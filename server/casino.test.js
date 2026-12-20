// Stampede Gold server test: join, buy in, spin, skill round, cash out, admin key, payout setting, payout math.
'use strict';
const { startServer } = require('./server.js'); const E = require('./casino-engine');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
(async () => { const s = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'test-key', ALLOWED_ORIGINS: '' } }); const B = 'http://127.0.0.1:' + s.port;
  const post = (u, b, h) => fetch(B + u, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const j = await post('/casino/join', { name: 'Tester' }); ok(j.t && j.player.balance === 0, 'join');
  ok((await post('/casino/spin', { t: j.t, bet: 100 })).status === 402, 'no credits = 402'); ok((await post('/casino/spin', { t: j.t, bet: 30 })).status === 400, 'bet must be quarters');
  ok((await post('/casino/buyin', { t: j.t, amount: 123 })).status === 400, 'odd buy-in refused'); ok((await post('/casino/buyin', { t: j.t, amount: 400 })).status === 400, 'under $5 refused');
  ok((await post('/casino/buyin', { t: j.t, amount: 25000 })).player.balance === 25000, 'buy-in');
  let bal = 25000, skills = 0;
  for (let i = 0; i < 70; i++) { const r = await post('/casino/spin', { t: j.t, bet: 100 }); if (r.status === 429) { await new Promise(z => setTimeout(z, 260)); continue; }
    ok(r.player.balance === bal - 100 + r.won, 'balance after spin'); bal = r.player.balance;
    if (r.skill) { skills++; await new Promise(z => setTimeout(z, 260)); ok((await post('/casino/spin', { t: j.t, bet: 100 })).status === 409, 'must finish the nudge first');
      ok(r.skill.reel >= 0 && r.skill.reel < 5 && r.skill.row >= 0 && ['up', 'down', 'left', 'right'].includes(r.skill.dir), 'skill names the symbol and the way it slides');
      { const S = r.skill, g = r.base.grid, [c2, r2] = S.to; ok(Math.abs(c2 - S.reel) + Math.abs(r2 - S.row) === 1 && g[c2] && g[c2][r2] != null, 'the move is one spot, onto a symbol on the board');
        const fin = g.map(col => col.slice()), x = fin[S.reel][S.row]; fin[S.reel][S.row] = fin[c2][r2]; fin[c2][r2] = x; }
      let a = await post('/casino/skill', { t: j.t, reel: r.skill.reel, row: r.skill.row, dir: r.skill.dir === 'up' ? 'down' : r.skill.dir === 'down' ? 'up' : r.skill.dir === 'left' ? 'right' : 'left' }); ok(a.retry, 'wrong move = retry');
      a = await post('/casino/skill', { t: j.t, reel: r.skill.reel, row: (r.skill.row + 1) % 3, dir: r.skill.dir }); ok(a.retry || a.hit === false, 'right way, wrong symbol = retry');
      a = await post('/casino/skill', { t: j.t, reel: r.skill.reel, row: r.skill.row, dir: r.skill.dir });
      ok(a.hit && a.player.balance === bal + a.win && a.win > 0 && Array.isArray(a.wins), 'right move pays'); bal = a.player.balance; ok((await post('/casino/skill', { t: j.t, reel: 0, dir: 'up' })).status === 410, 'skill once'); }
    await new Promise(z => setTimeout(z, 255)); }
  const c = await post('/casino/cashout', { t: j.t }); ok(c.cashed === bal && c.player.balance === 0, 'cash out all');
  ok((await fetch(B + '/casino/admin/summary').then(r => r.status)) === 403, 'admin needs key');
  ok((await fetch(B + '/casino/admin/summary', { headers: { 'x-casino-key': 'wrong' } }).then(r => r.status)) === 403, 'wrong key');
  await post('/casino/buyin', { t: j.t, amount: 2000 }); let mg = null; for (let i = 0; i < 30; i++) { const r = await post('/casino/spin', { t: j.t, bet: 50, game: 'mustang' }); if (r.status === 409) { await post('/casino/skill', { t: j.t, giveup: true }); continue; } if (r.game) mg = r; if (r.skill) await post('/casino/skill', { t: j.t, giveup: true }); await new Promise(z => setTimeout(z, 255)); }
  ok(mg && mg.game === 'mustang' && Array.isArray(mg.base.expanded), 'mustang spins');
  await post('/casino/buyin', { t: j.t, amount: 5000 }); for (const g of ['ridge', 'reef']) { let gr = null; for (let i = 0; i < 12; i++) { const r = await post('/casino/spin', { t: j.t, bet: 100, game: g }); if (r.status === 409) { await post('/casino/skill', { t: j.t, giveup: true }); continue; } if (r.game) gr = r; if (r.skill) await post('/casino/skill', { t: j.t, giveup: true }); await new Promise(z => setTimeout(z, 255)); } ok(gr && gr.game === g, g + ' spins'); if (g === 'reef') ok(gr.jackpots && gr.jackpots.grand > 100000 && gr.base.grid.length === 3 && gr.base.grid[0].length === 3, 'reef 3x3 + pools grow'); } await post('/casino/cashout', { t: j.t });
  const sum = await fetch(B + '/casino/admin/summary', { headers: { 'x-casino-key': 'test-key' } }).then(r => r.json());
  ok(sum.games.length === 4 && sum.jackpots.grand > 100000 && sum.games.reduce((a, g) => a + g.bet, 0) === sum.totals.bet && sum.games.reduce((a, g) => a + g.won, 0) === sum.totals.won, 'per-game books add up');
  ok(sum.totals.bought === 32000 && sum.totals.house === sum.totals.bet - sum.totals.won, 'books add up');
  ok((await post('/casino/admin/settings', { rtp: 0.5 }, { 'x-casino-key': 'test-key' })).status === 400, 'rtp range');
  ok((await post('/casino/admin/settings', { rtp: 0.9 }, { 'x-casino-key': 'test-key' })).settings.rtp === 0.9, 'rtp set');
  await s.close();
  const C = require('./casino'); const lo = E.games.stampede.rtpRise(120000, 3, C.lerpTab(0.85, 1, 0), true).rtp, hi = E.games.stampede.rtpRise(120000, 3, C.lerpTab(0.97, 1, 0), true).rtp; // Stampede Gold's growing reels (Dec 13 2026) const M = E.games.mustang, mlo = M.rtp(80000, 4, C.lerpTab(0.85, 1, 0, 'mustang'), true).rtp; ok(Math.abs(mlo - 0.85) < 0.07, 'mustang knob (' + mlo.toFixed(3) + ')'); ok(Math.abs(lo - 0.85) < 0.06 && Math.abs(hi - 0.97) < 0.06 && hi > lo, 'payout knob tracks the setting (' + lo.toFixed(3) + ', ' + hi.toFixed(3) + ')');
  console.log(pass + ' passed, ' + fail + ' failed (skill rounds ' + skills + ')'); process.exit(fail ? 1 : 0); })().catch(e => { console.error(e); process.exit(1); });
