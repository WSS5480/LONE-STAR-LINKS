// Phone + PIN sign-in for play-money players on other devices (Dec 11 2026)
'use strict';
const { startServer } = require('./server.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
(async () => { const s = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'test-key', ALLOWED_ORIGINS: '' } }); const B = 'http://127.0.0.1:' + s.port;
  const post = (u, b) => fetch(B + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const a = await post('/casino/join', { name: 'Phone A' }); await post('/casino/buyin', { t: a.t, amount: 2500 });
  ok(!(await post('/casino/join', { name: 'x' })).player.phone4, 'new player has no phone');
  ok((await post('/casino/pin', { t: a.t, phone: '956-555-0101', pin: '12' })).status === 400, 'short PIN refused');
  const s1 = await post('/casino/pin', { t: a.t, phone: '(956) 555-0101', pin: '4321' }); ok(s1.player && s1.player.phone4 === '0101', 'PIN saved');
  const b = await post('/casino/join', { name: 'Phone B' }); ok((await post('/casino/pin', { t: b.t, phone: '9565550101', pin: '1111' })).status === 409, 'phone used by another player refused');
  const bad = await post('/casino/login', { phone: '9565550101', pin: '0000' }); ok(bad.status === 400, 'wrong PIN refused');
  const lg = await post('/casino/login', { phone: '1-956-555-0101', pin: '4321' }); ok(lg.t === a.t && lg.player.balance === 2500, 'sign in on another device gets the same account and balance');
  for (let i = 0; i < 6; i++) await post('/casino/login', { phone: '9565550101', pin: '9999' }); ok((await post('/casino/login', { phone: '9565550101', pin: '4321' })).status === 429, 'locks after too many wrong PINs');
  const ch = await post('/casino/pin', { t: a.t, phone: '9565550202', pin: '5555' }); ok(ch.player.phone4 === '0202', 'phone + PIN can be changed');
  ok((await post('/casino/login', { phone: '9565550202', pin: '5555' })).t === a.t, 'new phone + PIN signs in');
  console.log(`${pass} passed, ${fail} failed`); s.close(); process.exit(fail ? 1 : 0); })().catch(e => { console.error(e); process.exit(1); });
