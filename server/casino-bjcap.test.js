// Dec 21 2026 (Steve: "Make sure the blackjack and roulette are tied to the payout max in My Apps"): with "House never goes negative"
// on, cash blackjack (solo and tables) only takes a bet the house can cover; roulette keeps redrawing spins it can't cover.
'use strict';
const { startServer } = require('./server.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const wait = () => new Promise(r => setTimeout(r, 140));
(async () => {
  const s = await startServer({ port: 0, fetch: async () => ({ status: 200 }), env: { DATABASE_URL: '', CASINO_KEY: 'test-key', ALLOWED_ORIGINS: '' } });
  const B = 'http://127.0.0.1:' + s.port, K = { 'x-casino-key': 'test-key' };
  const post = (u, b, h) => fetch(B + u, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const get = (u, h) => fetch(B + u, { headers: h || {} }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const MC = { lat: 26.2034, lng: -98.23 };
  const code = (await post('/casino/admin/settings', { cash: true }, K)).settings.joinCode; await post('/casino/admin/settings', { ownerTag: '$FrontierCasino' }, K);
  const v = await post('/casino/cash/signup', Object.assign({ phone: '(956) 555-0177', adult: true, texan: true, name: 'Cap', cashtag: '$CapPlayer', pin: '4821', amount: 5000, code }, MC));
  const dep = (await get('/casino/admin/cash', K)).rows.find(x => x.code === v.row.code);
  ok((await post('/casino/admin/cash/act', { id: dep.id, action: 'credit', received: 5000 }, K)).row.status === 'credited', 'cash player has $50');
  const T = v.t, bj = async seats => { await wait(); return post('/casino/bj', Object.assign({ t: T, a: 'deal', seats }, MC)); };
  const finish = async x => { while (x.round && x.round.phase !== 'done') { await wait(); x = x.round.phase === 'insurance' ? await post('/casino/bj', Object.assign({ t: T, a: 'insure', on: x.round.hands.map(() => false) }, MC)) : await post('/casino/bj', Object.assign({ t: T, a: 'stand' }, MC)); } return x; };
  // cap off: anything inside the table limits goes
  let r = await bj([{ bet: 1000 }]); ok(r.status === 200, 'cap off: $10 hand dealt'); await finish(r);
  // cap on, no cushion, house has made little or nothing
  await post('/casino/admin/settings', { noNeg: true, bank: 0 }, K);
  r = await bj([{ bet: 500 }]); ok(r.status === 409 && /blackjack|Table limit/.test(r.error), 'cap on with no room: bet refused with a reason (' + r.error + ')');
  // a $40 cushion covers 8x a $5 hand, not a $10 hand, not a $5 hand with a $1 Perfect Pairs (25x)
  await post('/casino/admin/settings', { noNeg: true, bank: 4000 }, K);
  r = await bj([{ bet: 1000 }]); ok(r.status === 409 && /Table limit right now: \$/.test(r.error), 'over the limit: shows the table limit (' + r.error + ')');
  r = await bj([{ bet: 100, pp: 2500 }]); ok(r.status === 409, 'side bets count at their top pay (25x / 100x)');
  await post('/casino/admin/settings', { noNeg: true, bank: 100000 }, K);
  r = await bj([{ bet: 500, pp: 100 }, { bet: 500, t3: 100 }]); ok(r.status === 200, 'with room: two hands and side bets dealt'); await finish(r);
  // cash tables follow the same cap
  await post('/casino/admin/settings', { noNeg: true, bank: 0 }, K);
  await wait(); const tb = await post('/casino/bjt', Object.assign({ t: T, a: 'create' }, MC)); ok(tb.code && tb.mode === 'cash', 'cash table opened');
  await wait(); r = await post('/casino/bjt', Object.assign({ t: T, code: tb.code, a: 'bet', bet: 500 }, MC)); ok(r.status === 409 && /blackjack|Table limit/.test(r.error), 'cash table bet refused when the house cannot cover it');
  await post('/casino/admin/settings', { noNeg: false }, K);
  await wait(); r = await post('/casino/bjt', Object.assign({ t: T, code: tb.code, a: 'bet', bet: 500 }, MC)); ok(r.status === 200 && !r.error, 'cap off: table bet taken');
  // play money is never limited
  await post('/casino/admin/settings', { noNeg: true, bank: 0 }, K);
  const pj = await post('/casino/join', { name: 'Free' }); await post('/casino/buyin', { t: pj.t, amount: 1000 });
  await wait(); r = await post('/casino/bj', { t: pj.t, a: 'deal', seats: [{ bet: 1000 }] }); ok(r.status === 200, 'play money: no cap');
  await s.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
