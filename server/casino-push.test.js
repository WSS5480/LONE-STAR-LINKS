// Player notice when money lands (Dec 19 2026, Steve: "Be sure that casino send update notification when a deposit hits"):
// push to the player's phone on deposit credited / owner adds money, and /casino/cash/news for an open screen. Owner alert still goes to My Apps.
'use strict';
const { startServer } = require('./server.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
(async () => {
  const owner = [], pushed = [];
  const fakeFetch = async (u, o) => { if (/casino-event/.test(u)) owner.push(JSON.parse(o.body)); return { status: /nosuchtag/i.test(u) ? 404 : 200, ok: true, json: async () => ({}) }; };
  const pushSend = async (sub, p) => { pushed.push({ ep: sub.endpoint, ...p }); if (/gone/.test(sub.endpoint)) { const e = new Error('gone'); e.statusCode = 410; throw e; } };
  const s = await startServer({ port: 0, fetch: fakeFetch, pushSend, env: { DATABASE_URL: '', CASINO_KEY: 'test-key', ALLOWED_ORIGINS: '', MYAPPS_URL: 'https://myapps.test' } });
  const B = 'http://127.0.0.1:' + s.port, K = { 'x-casino-key': 'test-key' };
  const post = (u, b, h) => fetch(B + u, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const get = (u, h) => fetch(B + u, { headers: h || {} }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const MC = { lat: 26.2034, lng: -98.23 };
  await post('/casino/admin/settings', { cash: true }, K); await post('/casino/admin/settings', { ownerTag: '$FrontierCasino' }, K); const code = (await get('/casino/admin/cash', K)).joinCode;
  const v = await post('/casino/cash/signup', Object.assign({ phone: '(956) 555-0142', adult: true, texan: true, name: 'Rio', cashtag: '$RioPlayer', pin: '4821', amount: 2000, code }, MC));
  ok(v.t && v.row && v.row.status === 'pending', 'cash player with a waiting first deposit');
  const sub = ep => ({ endpoint: 'https://push.example/' + ep, keys: { p256dh: 'BPk' + ep, auth: 'a' + ep } });
  ok((await post('/casino/push', { t: v.t, sub: sub('phone1') })).ok, 'player turns on notices');
  ok((await post('/casino/push', { t: v.t, sub: sub('gone1') })).ok, 'a second (dead) subscription');
  ok((await post('/casino/push', { t: v.t, sub: { endpoint: 'http://x' } })).status === 400, 'bad subscription refused');
  let n = await get('/casino/cash/news?t=' + v.t); ok(n.waiting === 1 && n.landed.length === 0 && n.player.balance === 0, 'news: one deposit waiting, nothing landed');
  ok((await get('/casino/cash/news?t=nope')).status === 404, 'news needs a real player');
  // the deposit hits (owner confirms in My Apps, or the Cash App email watcher does it)
  const row = (await get('/casino/admin/cash', K)).rows.find(x => x.code === v.row.code);
  const c = await post('/casino/admin/cash/act', { id: row.id, action: 'credit', received: 2000 }, K); ok(c.status !== 400 && c.status !== 409, 'deposit credited');
  await new Promise(r => setTimeout(r, 150));
  const p1 = pushed.find(x => x.ep.endsWith('phone1')); ok(p1 && /Deposit landed: \$20\.00/.test(p1.title) && /Balance \$20\.00/.test(p1.body) && p1.url, 'player phone gets "Deposit landed: $20.00" with the new balance');
  ok(owner.some(x => x.type === 'deposit_ok' && /\$20\.00/.test(x.title)), 'owner still gets "Deposit credited" in My Apps');
  n = await get('/casino/cash/news?t=' + v.t); ok(n.waiting === 0 && n.landed.length === 1 && n.landed[0].code === v.row.code && n.player.balance === 2000, 'news: the deposit shows as landed with the new balance');
  // the dead subscription was dropped: the next money only goes to phone1
  pushed.length = 0; const me = await get('/casino/admin/players', K).catch(() => ({}));
  const pid = (await get('/casino/admin/cash', K)).rows.find(x => x.code === v.row.code).player_id;
  await post('/casino/admin/credit', { id: pid, amount: 500, kind: 'deposit', note: 'cash in hand' }, K); await new Promise(r => setTimeout(r, 150));
  ok(pushed.length === 1 && /Money added: \$5\.00/.test(pushed[0].title) && /Balance \$25\.00/.test(pushed[0].body), 'owner adds money -> player notice; dead phone no longer pushed');
  n = await get('/casino/cash/news?t=' + v.t); ok(n.landed.length === 2, 'news lists the owner add too');
  await s.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
