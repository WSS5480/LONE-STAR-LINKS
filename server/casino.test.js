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
      let a = null; for (let c = 0; c < 5 && !(a && a.hit); c++) for (const dir of ['up', 'down']) { a = await post('/casino/skill', { t: j.t, reel: c, dir }); if (a.hit) break; ok(a.retry, 'wrong move = retry'); }
      ok(a.hit && a.player.balance === bal + a.win && a.win >= 300, 'right move pays'); bal = a.player.balance; ok((await post('/casino/skill', { t: j.t, reel: 0, dir: 'up' })).status === 410, 'skill once'); }
    await new Promise(z => setTimeout(z, 255)); }
  const c = await post('/casino/cashout', { t: j.t }); ok(c.cashed === bal && c.player.balance === 0, 'cash out all');
  ok((await fetch(B + '/casino/admin/summary').then(r => r.status)) === 403, 'admin needs key');
  ok((await fetch(B + '/casino/admin/summary', { headers: { 'x-casino-key': 'wrong' } }).then(r => r.status)) === 403, 'wrong key');
  const sum = await fetch(B + '/casino/admin/summary', { headers: { 'x-casino-key': 'test-key' } }).then(r => r.json());
  ok(sum.totals.bought === 25000 && sum.totals.cashed === bal && sum.totals.house === sum.totals.bet - sum.totals.won, 'books add up');
  ok((await post('/casino/admin/settings', { rtp: 0.5 }, { 'x-casino-key': 'test-key' })).status === 400, 'rtp range');
  ok((await post('/casino/admin/settings', { rtp: 0.9 }, { 'x-casino-key': 'test-key' })).settings.rtp === 0.9, 'rtp set');
  await s.close();
  const C = require('./casino'); const lo = E.rtp(60000, 3, C.lerpTab(0.85, 1, 0), true).rtp, hi = E.rtp(60000, 3, C.lerpTab(0.97, 1, 0), true).rtp; ok(Math.abs(lo - 0.85) < 0.06 && Math.abs(hi - 0.97) < 0.06 && hi > lo, 'payout knob tracks the setting (' + lo.toFixed(3) + ', ' + hi.toFixed(3) + ')');
  console.log(pass + ' passed, ' + fail + ' failed (skill rounds ' + skills + ')'); process.exit(fail ? 1 : 0); })().catch(e => { console.error(e); process.exit(1); });
