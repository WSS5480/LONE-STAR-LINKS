// Cash mode: off by default, Texas GPS check, phone code sign-in, deposit credited by admin, payout with code, mark paid, cancel refunds.
'use strict';
const { startServer } = require('./server.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
(async () => {
  const fakeFetch = async u => ({ status: /nosuchtag/i.test(u) ? 404 : 200 });
  const s = await startServer({ port: 0, fetch: fakeFetch, env: { DATABASE_URL: '', CASINO_KEY: 'test-key', ALLOWED_ORIGINS: '' } });
  const B = 'http://127.0.0.1:' + s.port, K = { 'x-casino-key': 'test-key' };
  const post = (u, b, h) => fetch(B + u, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const get = (u, h) => fetch(B + u, { headers: h || {} }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const MC = { lat: 26.2034, lng: -98.23 }, OK_CITY = { lat: 35.47, lng: -97.52 }, who = Object.assign({ phone: '(956) 555-0142', adult: true, texan: true, name: 'Rio', cashtag: '$RioPlayer', pin: '4821', amount: 2000 }, MC);
  ok((await get('/casino/config')).cash === false, 'cash off by default');
  ok((await post('/casino/cash/signup', who)).status === 403, 'sign-up refused while off');
  const on = await post('/casino/admin/settings', { cash: true }, K); ok(on.settings.cash === true && /^[A-Z2-9]{6}$/.test(on.settings.joinCode), 'owner turns cash on; sign-up code made');
  ok((await post('/casino/admin/settings', { ownerTag: '$NoSuchTag1' }, K)).status === 400, 'a $cashtag that does not exist on Cash App is refused');
  ok((await post('/casino/admin/settings', { ownerTag: '$FrontierCasino' }, K)).settings.ownerTag === 'FrontierCasino', 'owner sets $cashtag in My Apps');
  ok((await post('/casino/admin/settings', { rtp: 0.9 }, K)).settings.cash === true, 'payout change keeps cash on');
  const code = (await get('/casino/admin/cash', K)).joinCode; ok(code === on.settings.joinCode, 'admin sees sign-up code');
  const W = Object.assign({}, who, { code });
  ok((await post('/casino/cash/signup', Object.assign({}, W, OK_CITY))).status === 451, 'Oklahoma blocked');
  ok((await post('/casino/cash/signup', Object.assign({}, W, { adult: false }))).status === 400, 'must confirm age');
  ok((await post('/casino/cash/signup', Object.assign({}, W, { code: 'AAAAAA' }))).status === 400, 'wrong sign-up code');
  ok((await post('/casino/cash/signup', Object.assign({}, W, { cashtag: '' }))).status === 400, 'Cash App $cashtag required');
  ok((await post('/casino/cash/signup', Object.assign({}, W, { cashtag: '$NoSuchTag9' }))).status === 400, 'player $cashtag must exist on Cash App');
  ok((await post('/casino/cash/signup', Object.assign({}, W, { cashtag: '$frontiercasino' }))).status === 400, "player can't use the casino's own Cash App");
  ok((await post('/casino/cash/signup', Object.assign({}, W, { amount: 300 }))).status === 400, 'first deposit at least $5');
  const v = await post('/casino/cash/signup', W); ok(v.t && v.player.mode === 'cash' && v.player.cashtag === 'RioPlayer' && v.player.phone4 === '0142', 'signed up');
  ok(/^FC[A-Z2-9]{4}$/.test(v.row.code) && v.row.kind === 'first-deposit' && v.row.amount === 2000 && v.link === 'https://cash.app/$FrontierCasino/20', 'first deposit: short note code, whole-dollar link');
  ok((await post('/casino/cash/signup', W)).status === 409, 'one account per phone');
  ok((await post('/casino/cash/login', Object.assign({}, who, { pin: '0000' }))).status === 400, 'wrong PIN');
  ok((await post('/casino/cash/login', who)).t === v.t, 'sign back in with phone + PIN');
  const nc = (await post('/casino/admin/settings', { newJoinCode: true }, K)).settings.joinCode; ok(nc !== code, 'new sign-up code');
  ok((await post('/casino/cash/signup', Object.assign({}, W, { phone: '9565550199' }))).status === 400, 'old sign-up code stops working');
  const T = v.t, at = o => Object.assign({ t: T }, MC, o);
  ok((await post('/casino/buyin', at({ amount: 1000 }))).status === 400, 'no play-money buy-in on cash account');
  const d = { row: v.row }; const DA = v.row.amount;
  ok((await post('/casino/spin', at({ bet: 100 }))).status === 402, 'no money until credited');
  const adm = await get('/casino/admin/cash', K); const dep = adm.rows.find(x => x.code === d.row.code); ok(dep && dep.status === 'pending', 'admin sees deposit');
  ok((await post('/casino/admin/cash/act', { id: dep.id, action: 'credit', note: 'received', received: DA }, K)).row.status === 'credited', 'owner credits deposit');
  ok((await post('/casino/admin/cash/act', { id: dep.id, action: 'credit', received: DA }, K)).status === 409, 'no double credit');
  let me = await post('/casino/cash/mine', at({})); ok(me.player.balance === DA, 'balance after credit');
  ok((await post('/casino/spin', Object.assign({ t: T, bet: 100 }, OK_CITY))).status === 451, 'spin outside Texas blocked');
  ok((await post('/casino/cash/payout', at({ amount: 9999 }))).status === 400, 'payout over balance refused');
  const po = await post('/casino/cash/payout', at({ amount: 1500, cashtag: '$SomeoneElse' })); ok(/^PO-\d{6}-[A-Z2-9]{6}$/.test(po.row.code) && po.player.balance === DA - 1500, 'payout request holds the money, code made');
  const rows = (await get('/casino/admin/cash', K)).rows, pr = rows.find(x => x.code === po.row.code); ok(pr && pr.cashtag === 'RioPlayer' && pr.amount === 1500, 'payout goes only to the sign-up Cash App');
  const paid = await post('/casino/admin/cash/act', { id: pr.id, action: 'paid' }, K); ok(paid.row.status === 'paid' && paid.row.note.includes(po.row.code), 'paid; payout code in the audit note');
  const po2 = await post('/casino/cash/payout', at({ amount: 500 })); const pr2 = (await get('/casino/admin/cash', K)).rows.find(x => x.code === po2.row.code);
  await post('/casino/admin/cash/act', { id: pr2.id, action: 'cancel', note: 'wrong tag' }, K); me = await post('/casino/cash/mine', at({})); ok(me.player.balance === DA - 1500, 'cancel refunds');
  ok((await get('/casino/admin/cash')).status === 403, 'admin needs key');
  // referrals: share a code, $10 when the new player's first Cash App deposit is confirmed
  const rf = await post('/casino/ref', at({})); ok(/^[A-Z2-9]{6}$/.test(rf.code) && rf.link.endsWith('?join=' + rf.code) && rf.bonus === 1000 && rf.cash, 'player gets a share code + link');
  const bal0 = (await post('/casino/cash/mine', at({}))).player.balance;
  const nv = await post('/casino/cash/signup', Object.assign({}, W, { code: rf.code, phone: '9565550177', cashtag: '$Friend1' })); ok(nv.t, 'friend signs up with the share code');
  ok((await post('/casino/cash/mine', at({}))).player.balance === bal0, 'no bonus before the friend deposits');
  const fr = (await get('/casino/admin/cash', K)).rows.find(x => x.code === nv.row.code); ok((await post('/casino/admin/cash/act', { id: fr.id, action: 'credit', received: 1500 }, K)).status === 400, 'amount must match'); await post('/casino/admin/cash/act', { id: fr.id, action: 'credit', received: fr.amount }, K);
  ok((await post('/casino/cash/mine', at({}))).player.balance === bal0 + 1000, '$10 credit after the friend first deposit');
  ok((await get('/casino/admin/cash', K)).rows.some(x => x.kind === 'referral' && /^RF-/.test(x.code) && x.status === 'credited'), 'referral bonus in the audit log');
  ok((await post('/casino/ref', at({}))).joined === 1 && (await post('/casino/ref', at({}))).earned === 1000, 'share stats');
  // the same note code paid 3 times (Dec 11 2026): the owner credits the total, 3 x the amount; 2.5 x is refused
  { const b0 = (await post('/casino/cash/mine', at({}))).player.balance, dq = await post('/casino/cash/deposit', at({ amount: 1000 })), row = (await get('/casino/admin/cash', K)).rows.find(x => x.code === dq.row.code);
    ok((await post('/casino/admin/cash/act', { id: row.id, action: 'credit', received: 2500 }, K)).status === 400, '2.5 payments refused');
    const cr = await post('/casino/admin/cash/act', { id: row.id, action: 'credit', received: 3000 }, K); ok(cr.row && /3 payments/.test(cr.row.note), 'three payments with one code credited, noted');
    ok((await post('/casino/cash/mine', at({}))).player.balance === b0 + 3000, 'balance gets all three payments'); }
  // owner undoes that credited deposit: $30 back off the balance and out of deposits (Dec 11 2026)
  { const sm = await get('/casino/admin/summary', K), bt = sm.cashBooks.totals.bought, row = (await get('/casino/admin/cash', K)).rows.find(x => /3 payments/.test(x.note || ''));
    const b1 = (await post('/casino/cash/mine', at({}))).player.balance, u = await post('/casino/admin/cash/act', { id: row.id, action: 'void' }, K);
    ok(u.row && u.row.status === 'voided' && u.amount === 3000, 'credited deposit undone (all 3 payments)');
    ok((await post('/casino/cash/mine', at({}))).player.balance === b1 - Math.min(3000, b1), 'taken back off the balance');
    ok((await get('/casino/admin/summary', K)).cashBooks.totals.bought === bt - 3000, 'deposits total corrected');
    ok((await post('/casino/admin/cash/act', { id: row.id, action: 'void' }, K)).status === 409, 'cannot undo twice'); }
  const pj = await post('/casino/join', { name: 'Play1' }), prf = await post('/casino/ref', { t: pj.t }); await post('/casino/join', { name: 'Play2', ref: prf.code });
  ok((await get('/casino/me?t=' + pj.t)).player.balance === 1000 && prf.link.includes('?ref='), 'play-money share gives $10 play credits');
  // owner adds money from My Apps
  const sm0 = await get('/casino/admin/summary', K), cp = sm0.cashBooks.players.find(x => x.name === 'Rio'); const b0 = cp.balance;
  ok((await post('/casino/admin/credit', { id: cp.id, amount: 500, kind: 'promo', note: 'birthday' }, K)).player.balance === b0 + 500, 'owner adds a free credit');
  ok((await post('/casino/admin/credit', { id: cp.id, amount: 1000, kind: 'deposit' }, K)).player.balance === b0 + 1500, 'owner adds cash received');
  ok((await get('/casino/admin/cash', K)).rows.some(x => /^MD-/.test(x.code) && x.note === 'birthday'), 'owner credits in the audit log');
  ok((await post('/casino/admin/credit', { id: cp.id, amount: 500 })).status === 403, 'owner credit needs the key');
  // owner changes a credited row from cash to free credit and back; balance unchanged, books move (Dec 11 2026)
  { const sm0 = await get('/casino/admin/summary', K), t0 = sm0.cashBooks.totals, b0 = (await post('/casino/cash/mine', at({}))).player.balance;
    const row = (await get('/casino/admin/cash', K)).rows.find(x => x.kind === 'owner-deposit' && x.status === 'credited');
    const r1 = await post('/casino/admin/cash/act', { id: row.id, action: 'tocredit' }, K); ok(r1.row && r1.row.kind === 'owner-promo', 'cash changed to free credit');
    const t1 = (await get('/casino/admin/summary', K)).cashBooks.totals; ok(t1.bought === t0.bought - row.amount && t1.credited === t0.credited + row.amount, 'books moved from deposits to credits');
    ok((await post('/casino/admin/cash/act', { id: row.id, action: 'tocredit' }, K)).status === 400, 'already a credit');
    ok((await post('/casino/admin/cash/act', { id: row.id, action: 'tocash' }, K)).row.kind === 'owner-deposit', 'and back to cash');
    const t2 = (await get('/casino/admin/summary', K)).cashBooks.totals; ok(t2.bought === t0.bought && t2.credited === t0.credited, 'books back where they were'); }
  // free credits are kept out of winnings (Dec 11 2026)
  const sm1 = await get('/casino/admin/summary', K), cp1 = sm1.cashBooks.players.find(x => x.name === 'Rio');
  ok(cp1.won === cp.won && cp1.credited === (cp.credited || 0) + 500 && cp1.bought === cp.bought + 1000, 'promo credit is booked as credited, not won');
  ok(sm1.cashBooks.totals.credited >= 500 && sm1.cashBooks.totals.won === sm0.cashBooks.totals.won, 'books total credits apart from winnings');
  const prc = (await get('/casino/admin/summary', K)).players.find(x => x.credited >= 1000); ok(prc && prc.won === 0, 'share & earn bonus is credited, not won');
  // books never merge; house-never-negative switch
  ok((await post('/casino/admin/settings', { noNeg: true, bank: 0 }, K)).settings.noNeg === true, 'never-negative switch on');
  const d1 = await post('/casino/cash/deposit', at({ amount: 50000 })), d2 = await post('/casino/cash/deposit', at({ amount: 1000 })); ok(d2.row.code !== d1.row.code && d2.row.amount === 1000, 'different amount replaces the waiting deposit');
  const d3 = await post('/casino/cash/deposit', at({ amount: 50000 })), d4 = await post('/casino/cash/deposit', at({ amount: 50000 })); ok(d4.again && d4.row.code === d3.row.code, 'same amount again: same code comes back');
  ok((await get('/casino/admin/cash', K)).rows.find(x => x.code === d1.row.code).status === 'canceled', 'replaced deposit is canceled in the log'); const d1b = d3;
  await post('/casino/admin/cash/act', { id: d1b.row.id, action: 'credit', received: d1b.row.amount }, K);
  let minHouse = 0; for (let i = 0; i < 120; i++) { const r = await post('/casino/spin', at({ bet: 500, game: ['stampede', 'mustang', 'ridge', 'reef'][i % 4] })); if (r.status === 429) { await new Promise(z => setTimeout(z, 260)); continue; } if (r.status) break;
    if (r.skill) { for (const dir of ['up', 'down']) { const a = await post('/casino/skill', at({ reel: r.skill.reel, dir })); if (a.hit) break; } }
    const sm = await get('/casino/admin/summary', K); minHouse = Math.min(minHouse, sm.cashBooks.totals.house); await new Promise(z => setTimeout(z, 255)); }
  const sm = await get('/casino/admin/summary', K); ok(minHouse >= 0 && sm.cashBooks.totals.bet > 0, 'cash house never went negative (' + minHouse + ')');
  ok(sm.totals.bet === 0 && sm.games.every(g => !g.game.startsWith('cash')) && sm.cashBooks.games.length > 0, 'play and cash books kept apart');
  ok((await get('/casino/jackpots?mode=cash')).jackpots.grand >= 100000, 'cash jackpot pool separate');
  await post('/casino/admin/settings', { cash: false }, K); ok((await post('/casino/spin', at({ bet: 100 }))).status === 403, 'switch off stops cash play');
  console.log(pass + ' passed, ' + fail + ' failed'); await s.close(); process.exit(fail ? 1 : 0); })().catch(e => { console.error(e); process.exit(1); });
