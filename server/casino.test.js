// Stampede Gold server test: join, buy in, spin, skill round, cash out, admin key, payout setting, payout math.
'use strict';
const { startServer } = require('./server.js'); const E = require('./casino-engine');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
(async () => { const s = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'test-key', ALLOWED_ORIGINS: '' } }); const B = 'http://127.0.0.1:' + s.port;
  const post = (u, b, h) => fetch(B + u, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const j = await post('/casino/join', { name: 'Tester' }); ok(j.t && j.player.balance === 0, 'join');
  ok((await post('/casino/spin', { t: j.t, bet: 200 })).status === 402, 'no credits = 402');
  ok((await post('/casino/buyin', { t: j.t, amount: 123 })).status === 400, 'odd buy-in refused');
  ok((await post('/casino/buyin', { t: j.t, amount: 25000 })).player.balance === 25000, 'buy-in');
  let bal = 25000, skills = 0;
  for (let i = 0; i < 40; i++) { const r = await post('/casino/spin', { t: j.t, bet: 200 }); if (r.status === 429) { await new Promise(z => setTimeout(z, 260)); continue; }
    ok(r.player.balance === bal - 200 + r.won, 'balance after spin'); bal = r.player.balance;
    if (r.skill) { skills++; const a = await post('/casino/skill', { t: j.t, cell: [1, 0] }); ok(a.player.balance === bal + a.win, 'skill pays'); bal = a.player.balance; ok((await post('/casino/skill', { t: j.t, cell: [1, 0] })).status === 410, 'skill once'); }
    await new Promise(z => setTimeout(z, 255)); }
  const c = await post('/casino/cashout', { t: j.t }); ok(c.cashed === bal && c.player.balance === 0, 'cash out all');
  ok((await fetch(B + '/casino/admin/summary').then(r => r.status)) === 403, 'admin needs key');
  ok((await fetch(B + '/casino/admin/summary', { headers: { 'x-casino-key': 'wrong' } }).then(r => r.status)) === 403, 'wrong key');
  const sum = await fetch(B + '/casino/admin/summary', { headers: { 'x-casino-key': 'test-key' } }).then(r => r.json());
  ok(sum.totals.bought === 25000 && sum.totals.cashed === bal && sum.totals.house === sum.totals.bet - sum.totals.won, 'books add up');
  ok((await post('/casino/admin/settings', { rtp: 0.5 }, { 'x-casino-key': 'test-key' })).status === 400, 'rtp range');
  ok((await post('/casino/admin/settings', { rtp: 0.9 }, { 'x-casino-key': 'test-key' })).settings.rtp === 0.9, 'rtp set');
  await s.close();
  const lo = E.rtp(60000, 3, 0.85 / 1.095, true).rtp, hi = E.rtp(60000, 3, 0.97 / 1.095, true).rtp; ok(Math.abs(lo - 0.85) < 0.06 && Math.abs(hi - 0.97) < 0.06 && hi > lo, 'payout knob tracks the setting (' + lo.toFixed(3) + ', ' + hi.toFixed(3) + ')');
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); })().catch(e => { console.error(e); process.exit(1); });
