// Owner alerts (Dec 11 2026): casino money moves and new players are reported to My Apps /api/v1/casino-event with the shared key
'use strict';
const http = require('http'); const { startServer } = require('./server.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const wait = ms => new Promise(z => setTimeout(z, ms));
(async () => { const got = []; const my = http.createServer((q, r) => { let d = ''; q.on('data', c => d += c); q.on('end', () => { got.push({ path: q.url, key: q.headers['x-casino-key'], b: JSON.parse(d || '{}') }); r.end('{"ok":true}'); }); }).listen(0);
  const s = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'test-key', ALLOWED_ORIGINS: '', MYAPPS_URL: 'http://127.0.0.1:' + my.address().port } }); const B = 'http://127.0.0.1:' + s.port;
  const post = (u, b, h) => fetch(B + u, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const j = await post('/casino/join', { name: 'Alert Al' }); await post('/casino/buyin', { t: j.t, amount: 2000 }); await post('/casino/installed', { t: j.t, page: 'Padre Reef' }); await post('/casino/installed', { t: j.t });
  await post('/casino/cashout', { t: j.t }); await wait(400);
  const ty = got.map(g => g.b.type); ok(ty.includes('player_new') && ty.includes('buyin') && ty.includes('cashout'), 'join, buy-in and cash-out reported');
  ok(ty.filter(x => x === 'install').length === 1 && got.find(g => g.b.type === 'install').b.title === 'Padre Reef installed by Alert Al', 'install reported once per address per day');
  ok(got.every(g => g.path === '/api/v1/casino-event' && g.key === 'test-key'), 'sent to My Apps with the shared key');
  ok(got.every(g => g.b.title && g.b.title.length <= 80 && !/\d{3}\D?\d{3}\D?\d{4}/.test(g.b.title + g.b.detail)), 'short titles, no phone numbers');
  ok(got.find(g => g.b.type === 'buyin').b.title === 'Alert Al bought in $20.00', 'buy-in title');
  console.log(`${pass} passed, ${fail} failed`); s.close(); my.close(); process.exit(fail ? 1 : 0); })().catch(e => { console.error(e); process.exit(1); });
