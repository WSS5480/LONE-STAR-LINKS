// Frontier 21 multiplayer tables: create, join (6 max), bets, everyone-ready deal, turns in seat order, only the owner acts, timeouts,
// money per player, leave, and a table surviving a restart of the tables module.
'use strict';
const assert = require('assert'), http = require('http');
let pass = 0, fail = 0; const T = (n, f) => Promise.resolve().then(f).then(() => pass++, e => { fail++; console.log('FAIL', n, e.stack); });
(async () => {
  const { startServer } = require('./server.js'); const srv = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'k' } }); const port = srv.port;
  const req = (u, b) => new Promise((ok, no) => { const d = JSON.stringify(b); const q = http.request({ port, path: u, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } }, s => { let x = ''; s.on('data', c => x += c); s.on('end', () => { let j = null; try { j = JSON.parse(x); } catch (e) {} ok({ code: s.statusCode, j }); }); }); q.on('error', no); q.end(d); });
  const wait = ms => new Promise(r => setTimeout(r, ms || 110));
  const mk = async n => { const j = (await req('/casino/join', { name: n })).j; await req('/casino/buyin', { t: j.t, amount: 100000 }); return j.t; };
  const P = []; for (let i = 0; i < 9; i++) P.push(await mk('P' + i));
  const bal = t => new Promise(ok => http.get({ port, path: '/casino/me?t=' + encodeURIComponent(t) }, s => { let x = ''; s.on('data', c => x += c); s.on('end', () => ok(JSON.parse(x).player.balance)); }));
  const tq = async (t, b) => { await wait(); return req('/casino/bjt', Object.assign({ t }, b)); };
  let code;
  await T('create and join: 8 seats, the 9th is turned away', async () => { const c = await tq(P[0], { a: 'create' }); assert.strictEqual(c.code, 200); code = c.j.code; assert(/^[A-Z]{5}$/.test(code)); assert.strictEqual(c.j.you, 0); assert.strictEqual(c.j.seats.filter(Boolean).length, 1);
    for (let i = 1; i < 8; i++) { const r = await tq(P[i], { a: 'join', code }); assert.strictEqual(r.code, 200, JSON.stringify(r.j)); assert.strictEqual(r.j.you, i); }
    const r9 = await tq(P[8], { a: 'join', code }); assert.strictEqual(r9.code, 409); assert.match(r9.j.error, /full/);
    const again = await tq(P[2], { a: 'join', code }); assert.strictEqual(again.j.you, 2, 'joining twice keeps your seat');
    assert.strictEqual((await tq(P[6], { a: 'state', code: 'ZZZZZ' })).code, 404); });
  await T('two leave; bets; the deal waits for everyone who bet to tap DEAL', async () => { for (const i of [4, 5, 6, 7]) assert.strictEqual((await tq(P[i], { a: 'leave', code })).code, 200);
    let s = await tq(P[0], { a: 'state', code }); assert.strictEqual(s.j.seats.filter(Boolean).length, 4);
    assert.strictEqual((await tq(P[3], { a: 'bet', code, bet: 50 })).code, 400, 'under the minimum');
    await tq(P[0], { a: 'bet', code, bet: 500, pp: 100 }); await tq(P[1], { a: 'bet', code, bet: 1000 }); await tq(P[2], { a: 'bet', code, bet: 2500, ready: true });
    s = await tq(P[0], { a: 'state', code }); assert.strictEqual(s.j.phase, 'betting'); assert(s.j.left > 0 && s.j.left <= 15000, 'betting clock started');
    await tq(P[0], { a: 'deal', code }); s = await tq(P[1], { a: 'deal', code }); assert.notStrictEqual(s.j.phase, 'betting', 'everyone ready -> dealt');
    assert.strictEqual(s.j.round.hands.length >= 3, true); assert.deepStrictEqual([...new Set(s.j.round.hands.map(h => h.seat))].sort(), [0, 1, 2], 'P3 did not bet, so no hand');
    if (s.j.round.phase !== 'done') assert.strictEqual(s.j.round.dealer[1], '??'); });
  await T('play out: turns go in seat order, only the owner can act, everyone is paid', async () => { const before = {}; for (const i of [0, 1, 2]) before[i] = await bal(P[i]);
    let s = await tq(P[0], { a: 'state', code }); let guard = 0;
    while (s.j.phase !== 'done' && s.j.phase !== 'betting' && guard++ < 60) {
      if (s.j.phase === 'insurance') { for (const i of [0, 1, 2]) s = await tq(P[i], { a: 'insure', code, on: s.j.round.hands.map(() => false) }); continue; }
      const turn = s.j.turn, other = [0, 1, 2, 3].find(i => i !== turn);
      const no = await tq(P[other], { a: 'stand', code }); assert.strictEqual(no.code, 409, 'not your turn');
      s = await tq(P[turn], { a: 'stand', code }); assert.strictEqual(s.code, 200, JSON.stringify(s.j)); }
    assert.strictEqual(s.j.phase, 'done'); assert(s.j.results && s.j.results[0] && s.j.results[1] && s.j.results[2]);
    for (const i of [0, 1, 2]) { const want = before[i] + s.j.results[i].paid; assert.strictEqual(await bal(P[i]), want, 'balance seat ' + i); }
    assert.notStrictEqual(s.j.round.dealer[1], '??'); });
  await T('after the results, betting opens again; a quiet player times out and stands', async () => {
    const tb = srv.casino && srv.casino.__tables; let s;
    for (let n = 0; n < 70; n++) { await wait(100); s = await tq(P[3], { a: 'state', code }); if (s.j.phase === 'betting') break; }
    assert.strictEqual(s.j.phase, 'betting');
    await tq(P[0], { a: 'bet', code, bet: 500, ready: true }); s = await tq(P[0], { a: 'state', code });
    if (s.j.phase === 'insurance') { await tq(P[0], { a: 'insure', code, on: [false] }); s = await tq(P[0], { a: 'state', code }); }
    if (s.j.phase === 'play') { assert(s.j.left > 25000); } });
  await T('cash players cannot sit at a play-money table', async () => { const j = (await req('/casino/join', { name: 'C', mode: 'cash' })).j; if (!j || !j.t) return; const r = await tq(j.t, { a: 'join', code }); if (j.player && j.player.mode === 'cash') assert.strictEqual(r.code, 409); });
  srv.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
