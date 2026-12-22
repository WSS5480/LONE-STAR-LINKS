// Frontier Craps (Dec 21 2026): rules, pays, locked line bets, and the money on the server.
'use strict';
const CR = require('./casino-craps');
const { startServer } = require('./server.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const R = (point, bets, a, b) => CR.resolve({ point, bets }, a, b);
// come-out
let r = R(null, { pass: 1000, dp: 1000 }, 3, 4); ok(r.paid === 1000 && r.bets.pass === 1000 && !r.bets.dp && r.point === null, 'come-out 7: pass wins even and stays up, dp loses');
r = R(null, { pass: 1000, dp: 1000 }, 6, 6); ok(r.paid === 0 && !r.bets.pass && r.bets.dp === 1000 && r.res.find(x => x.k === 'dp').r === 'push', 'come-out 12: pass loses, dp pushes (bar 12)');
r = R(null, { pass: 1000, dp: 1000 }, 1, 2); ok(r.paid === 1000 && !r.bets.pass && r.bets.dp === 1000, 'come-out 3: dp wins');
r = R(null, { pass: 1000, p6: 600, h8: 500 }, 2, 4); ok(r.point === 6 && r.bets.p6 === 600 && r.paid === 0, 'come-out 6 sets the point; place bets are off on the come-out');
// point on
r = R(6, { pass: 1000, podds: 5000, p8: 600 }, 3, 3); ok(r.point === null && r.paid === 1000 + 6000 + 5000 && r.bets.pass === 1000 && !r.bets.podds, 'point 6 made: pass even, odds 6:5 plus stake back');
r = R(6, { pass: 1000, podds: 5000, p8: 600, dp: 1000, dodds: 1200 }, 3, 4); ok(r.point === null && !r.bets.pass && !r.bets.podds && !r.bets.p8 && r.paid === 1000 + 1000 + 1200 && r.bets.dp === 1000, 'seven out: line + place lose; dp wins; lay 6 pays 5:6 + stake');
r = R(4, { p6: 600, p5: 500, p4: 500, p10: 500 }, 4, 2); ok(r.paid === 700 && r.bets.p6 === 600, 'place 6 pays 7:6 and stays up');
r = R(4, { p5: 500 }, 4, 1); ok(r.paid === 700, 'place 5 pays 7:5');
r = R(5, { p4: 500 }, 3, 1); ok(r.paid === 900, 'place 4 pays 9:5');
r = R(5, { h8: 500 }, 4, 4); ok(r.paid === 4500 && r.bets.h8 === 500, 'hard 8 pays 9:1 and stays');
r = R(5, { h8: 500 }, 5, 3); ok(r.paid === 0 && !r.bets.h8, 'easy 8 loses hard 8');
r = R(5, { field: 1000 }, 1, 1); ok(r.paid === 2000 && r.bets.field === 1000, 'field 2 pays double');
r = R(5, { field: 1000 }, 6, 6); ok(r.paid === 3000, 'field 12 pays triple');
r = R(5, { field: 1000 }, 3, 3); ok(r.paid === 0 && !r.bets.field, 'field 6 loses');
r = R(5, { yo: 100, any7: 100, anyc: 100 }, 5, 6); ok(r.paid === 1500 && r.bets.yo === 100 && !r.bets.any7 && !r.bets.anyc, 'yo 15:1; any 7 and any craps lose');
r = R(5, { come: 1000 }, 2, 2); ok(r.bets.c4 === 1000 && !r.bets.come && r.paid === 0, 'come bet moves to its number');
r = R(5, { c4: 1000 }, 3, 1); ok(r.paid === 2000 && !r.bets.c4, 'come bet on 4 wins even and comes down');
r = R(5, { c4: 1000, come: 500 }, 3, 4); ok(!r.bets.c4 && r.bets.come === 500 && r.paid === 500, 'seven: come bets on numbers lose, a new come bet wins');
// don't come + come odds + lay odds (Dec 21 2026)
r = R(5, { c6: 1000, o6: 2000 }, 4, 2); ok(r.paid === 1000 + 1000 + 2400 + 2000 && !r.bets.c6 && !r.bets.o6, 'come 6 with odds: even + 6:5 odds, both come down');
r = R(5, { c6: 1000, o6: 2000 }, 3, 4); ok(r.paid === 0 && !r.bets.c6 && !r.bets.o6, 'seven: come and its odds lose');
r = R(null, { c6: 1000, o6: 2000, pass: 500 }, 3, 4); ok(r.paid === 2000 + 500 && !r.bets.c6 && r.res.find(x => x.k === 'o6').r === 'push', 'come-out seven: come bet loses, its odds come back (off)');
r = R(null, { c6: 1000, o6: 2000 }, 4, 2); ok(r.paid === 2000 + 2000, 'come-out 6: come wins even, odds returned without pay');
r = R(5, { dc: 1000 }, 4, 4); ok(r.bets.d8 === 1000 && !r.bets.dc, "don't come moves to 8");
r = R(5, { dc: 1000 }, 6, 6); ok(r.bets.dc === 1000 && r.paid === 0, "don't come pushes on 12");
r = R(5, { dc: 1000 }, 5, 6); ok(!r.bets.dc && r.paid === 0, "don't come loses on 11");
r = R(5, { d8: 1000, l8: 1200 }, 3, 4); ok(r.paid === 1000 + 1000 + 1000 + 1200 && !r.bets.d8 && !r.bets.l8, "seven: don't come wins even, lay 8 pays 5:6, both down");
r = R(5, { d8: 1000, l8: 1200 }, 5, 3); ok(r.paid === 0 && !r.bets.d8 && !r.bets.l8, "8 rolls: don't come and lay lose");
ok(CR.check({ point: 5, bets: { c6: 1000 } }, { c6: 1000, o6: 6000 }).error && !CR.check({ point: 5, bets: { c6: 1000 } }, { o6: 5000 }).error, 'come odds up to 5x on 6');
ok(CR.check({ point: 5, bets: {} }, { o6: 500 }).error, 'come odds need a come bet there');
ok(!CR.check({ point: 5, bets: { d4: 1000 } }, { l4: 6000 }).error && CR.check({ point: 5, bets: { d4: 1000 } }, { l4: 6100 }).error, 'lay up to 6x');
ok(CR.check({ point: null, bets: {} }, { dc: 500 }).error, "no don't come on the come-out");
ok(!CR.check({ point: 5, bets: { pass: 500, c6: 1000 } }, { pass: 500, c6: 1000, come: 500 }).error, 'regression: layout sent back with a come bet on 6 is accepted (new come bet takes)');
ok(CR.check({ point: 5, bets: { pass: 500, c6: 1000 } }, { pass: 500, c6: 9999, come: 500 }).want.c6 === 1000, 'come bet on a number cannot be changed from the phone');
// checks
ok(CR.check({ point: 6, bets: { pass: 1000 } }, { pass: 2000 }).error, 'pass locked once a point is on');
ok(CR.check({ point: null, bets: {} }, { podds: 1000, pass: 1000 }).error, 'no odds without a point');
ok(CR.check({ point: 6, bets: { pass: 1000 } }, { pass: 1000, podds: 6000 }).error && !CR.check({ point: 6, bets: { pass: 1000 } }, { pass: 1000, podds: 5000 }).error, '5x odds on 6, not more');
ok(CR.check({ point: 4, bets: { pass: 1000 } }, { pass: 1000, podds: 4000 }).error, '3x on 4');
ok(CR.check({ point: null, bets: {} }, { field: 150 }).error, 'whole dollars');
ok(CR.check({ point: 5, bets: { c6: 1000 } }, {}).want.c6 === 1000, 'come bets on numbers stay put');
// house edge sanity: pass line + field over many rolls, every roll from all 36 dice
{ let bet = 0, won = 0; const S = { point: null, bets: {} }; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 400000; i++) { if (!S.point && !S.bets.pass) { S.bets.pass = 1000; bet += 1000; } const x = CR.resolve(S, 1 + Math.floor(rnd() * 6), 1 + Math.floor(rnd() * 6)); won += x.paid; S.bets = x.bets; S.point = x.point; if (S.bets.pass && !S.point) { won += S.bets.pass; delete S.bets.pass; } }
  const rtp = won / bet; ok(rtp > 0.97 && rtp < 0.995, 'pass line returns about 98.6% (' + rtp.toFixed(4) + ')'); }
(async () => {
  let db_;
  const s = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'k', ALLOWED_ORIGINS: '' } }); const B = 'http://127.0.0.1:' + s.port;
  const post = (u, b) => fetch(B + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async x => Object.assign(await x.json(), { status: x.status }));
  db_ = async t => (await fetch(B + '/casino/me?t=' + encodeURIComponent(t)).then(r => r.json())).player.balance;
  const wait = () => new Promise(r => setTimeout(r, 420));
  const j = await post('/casino/join', { name: 'Shooter' }); await post('/casino/buyin', { t: j.t, amount: 10000 });
  let st = await post('/casino/craps', { t: j.t, a: 'state' }); ok(st.player.balance === 10000 && st.point === null, 'state: fresh table');
  let bal = 10000, onTable = 0, n = 0;
  for (; n < 30; n++) { await wait(); const want = Object.assign({}, st.bets); if (!st.point) want.pass = want.pass || 500; want.field = 100;
    const x = await post('/casino/craps', { t: j.t, a: 'roll', bets: want }); if (x.status !== 200) { ok(false, 'roll ' + x.error); break; }
    const put = x.roll.put - x.roll.back; bal = bal - put + x.roll.paid; onTable = Object.values(x.bets).reduce((a, b) => a + b, 0);
    if (x.player.balance !== bal) { ok(false, 'balance ' + x.player.balance + ' vs ' + bal); break; } st = x; }
  ok(n === 30, '30 rolls: balance always = start - money put up + paid back');
  await wait(); ok((await post('/casino/craps', { t: j.t, a: 'roll', bets: {} })).status === 400 || st.point, 'empty table refused (or contract bets up)');
  await wait(); ok((await post('/casino/craps', { t: j.t, a: 'roll', bets: Object.assign({}, st.bets, { yo: 999999 }) })).status === 400, 'over the table max refused');
  // ---- live table: two players, one shooter, shared roll, dice pass on seven-out
  const h = await post('/casino/join', { name: 'Host' }), g = await post('/casino/join', { name: 'Guest' });
  await post('/casino/buyin', { t: h.t, amount: 10000 }); await post('/casino/buyin', { t: g.t, amount: 10000 });
  let T1 = await post('/casino/crt', { t: h.t, a: 'create' }); ok(T1.code && T1.shooter === 0 && T1.you === 0, 'table created, host has the dice');
  let T2 = await post('/casino/crt', { t: g.t, a: 'join', code: T1.code.toLowerCase() }); ok(T2.you === 1, 'guest sits in seat 2 with a lower-case code');
  await wait(); let x = await post('/casino/crt', { t: g.t, a: 'roll', code: T1.code, bets: { pass: 500 } }); ok(x.status === 400 && /has the dice/.test(x.error), 'only the shooter throws');
  await wait(); x = await post('/casino/crt', { t: h.t, a: 'roll', code: T1.code, bets: { field: 500 } }); ok(x.status === 400 && /Pass Line/.test(x.error), 'shooter needs a line bet to come out');
  await wait(); x = await post('/casino/crt', { t: g.t, a: 'bets', code: T1.code, bets: { dp: 500 } }); ok(x.status === 200 && x.balance === 9500 && x.seats[1].bets.dp === 500, 'guest bets Don\'t Pass, money comes off');
  let shooterChanged = false, guard = 0, ver = 0, hb = 9500 + 500;
  while (!shooterChanged && guard++ < 80) { await wait(); const st = await post('/casino/crt', { t: h.t, a: 'state', code: T1.code });
    const want = Object.assign({}, st.seats[0].bets); if (!st.point && !want.pass) want.pass = 500;
    if (st.shooter !== 0) { shooterChanged = true; break; }
    x = await post('/casino/crt', { t: h.t, a: 'roll', code: T1.code, bets: want }); if (x.status !== 200) { ok(false, 'host roll ' + x.error); break; }
    const L = x.last; ok(L && L.n === x.n, 'roll recorded'); if (L.sevenOut) { ok(x.shooter === 1, 'seven out passes the dice to the guest'); shooterChanged = true; }
    // guest's dp mirrors the host's pass on every decision
    if (L.per[0] && L.per[1]) { const a0 = L.per[0].res.find(r => r.k === 'pass'), a1 = L.per[1].res.find(r => r.k === 'dp'); if (a0 && a1 && a1.r !== 'push') ok(a0.r !== a1.r, 'pass and dont pass settle opposite on the same dice'); }
    if (!x.seats[1].bets.dp) { await wait(); await post('/casino/crt', { t: g.t, a: 'bets', code: T1.code, bets: Object.assign({}, x.seats[1].bets, x.point ? {} : { dp: 500 }) }); } }
  ok(shooterChanged, 'the dice moved on within 80 rolls');
  // balances add up: player balance + chips on the felt = what the server says they started with + net
  const fin = await post('/casino/crt', { t: g.t, a: 'state', code: T1.code }); const felt = Object.values(fin.seats[1].bets).reduce((a, b) => a + b, 0);
  ok(fin.balance + felt === 10000 + fin.seats[1].net, 'guest balance + felt = start + net (' + fin.balance + '+' + felt + ' vs ' + (10000 + fin.seats[1].net) + ')');
  ok((await post('/casino/crt', { t: g.t, a: 'state', code: 'ZZZZZ' })).status === 404, 'bad code is a 404');
  // ---- free table with friends + tracked wagers (like golf)
  const a1 = await post('/casino/join', { name: 'Ann' }), b1 = await post('/casino/join', { name: 'Bo' }); // no buy-in: free tables never touch the balance
  let F1 = await post('/casino/crt', { t: a1.t, a: 'create', free: true }); ok(F1.free && F1.balance === 100000, 'free table: $1,000 practice chips');
  let F2 = await post('/casino/crt', { t: b1.t, a: 'join', code: F1.code }); ok(F2.balance === 100000 && F2.you === 1, 'friend gets practice chips too');
  await wait(); x = await post('/casino/crt', { t: a1.t, a: 'wager_add', code: F1.code, type: 'sevenout', amt: 5 }); ok(x.wagers.length === 1 && x.wagers[0].amt === 5, 'wager added');
  await wait(); x = await post('/casino/crt', { t: b1.t, a: 'wager_add', code: F1.code, type: 'match', amt: 2.5 }); ok(x.wagers.length === 2, 'friend adds a match wager');
  await wait(); x = await post('/casino/crt', { t: b1.t, a: 'wager_del', code: F1.code, id: x.wagers[0].id }); ok(x.status === 400, 'only the adder or host removes a wager');
  let outs = 0; for (let k = 0; k < 60 && !outs; k++) { await wait(); const st2 = await post('/casino/crt', { t: a1.t, a: 'state', code: F1.code }); if (st2.shooter !== 0) break;
    const want = Object.assign({}, st2.seats[0].bets); if (!st2.point && !want.pass) want.pass = 1000; x = await post('/casino/crt', { t: a1.t, a: 'roll', code: F1.code, bets: want }); if (x.last && x.last.sevenOut) outs++; }
  const me1 = await db_(a1.t); ok(me1 === 0, 'free play never touched the casino balance');
  if (outs) { ok(x.tally.seats[0] <= -5 + 2.5 + 0.001, 'seven-out wager: shooter pays (' + x.tally.seats[0] + ')'); ok(Math.abs(x.tally.seats[0] + x.tally.seats[1]) < 0.001, 'wagers net to zero'); }
  await wait(); x = await post('/casino/crt', { t: a1.t, a: 'refill', code: F1.code }); ok(x.balance === 100000, 'refill');
  await s.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
