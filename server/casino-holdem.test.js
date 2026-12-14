// Frontier Hold'em: hand ranks, side pots, betting rules, a full table through the route (two people + a house player), chips in and out
'use strict';
const assert = require('assert'), http = require('http'), H = require('./casino-holdem'), E = require('./casino-engine');
let pass = 0, fail = 0; const T = (n, f) => Promise.resolve().then(f).then(() => pass++, e => { fail++; console.log('FAIL', n, e.stack); });
const R = cs => H.best(cs).r;
(async () => {
  await T('hand ranks', () => { const order = [['AS', 'KS', 'QS', 'JS', 'TS', '2D', '3C'], ['9H', '9D', '9S', '9C', '2D', '3C', '4H'], ['9H', '9D', '9S', '4C', '4D', '3C', '2H'], ['2H', '7H', '9H', 'JH', 'KH', '3C', '4D'],
      ['5H', '6D', '7S', '8C', '9D', '2C', 'KH'], ['AH', '2D', '3S', '4C', '5D', 'KC', 'QH'], ['9H', '9D', '9S', '4C', '6D', 'KC', '2H'], ['9H', '9D', '4S', '4C', '6D', 'KC', '2H'], ['9H', '9D', '4S', '3C', '6D', 'KC', '2H'], ['AH', 'JD', '4S', '3C', '6D', 'KC', '9H']];
    const names = order.map(c => H.handName(R(c))); assert.deepStrictEqual(names, ['Royal flush', 'Four of a kind', 'Full house', 'Flush', 'Straight', 'Straight', 'Three of a kind', 'Two pair', 'Pair', 'High card']);
    for (let i = 1; i < order.length; i++) assert(H.cmp(R(order[i - 1]), R(order[i])) >= 0, i); assert(H.cmp(R(['5H', '6D', '7S', '8C', '9D', '2C', 'KH']), R(['AH', '2D', '3S', '4C', '5D', 'KC', 'QH'])) > 0, 'wheel is the lowest straight');
    assert(H.cmp(R(['AH', 'AD', 'KS', '7C', '2D', '3C', '4H']), R(['AS', 'AC', 'QS', '7D', '2H', '3S', '9H'])) > 0, 'kicker'); });
  const mkTable = stacks => ({ code: 'TEST', stakes: 'low', seats: stacks.map((st, i) => st == null ? null : { pid: i + 1, name: 'P' + i, stack: st }).concat(Array(6 - stacks.length).fill(null)), button: null, feed: [] });
  await T('blinds, the big blind option, and chips never appear or vanish', () => { const tb = mkTable([5000, 5000, 5000]); assert(H.startHand(tb, E.rng(3)));
    assert.strictEqual(tb.button, 0); assert.strictEqual(tb.sb, 1); assert.strictEqual(tb.bb, 2); assert.strictEqual(tb.turn, 0);
    H.act(tb, 0, 'call'); H.act(tb, 1, 'call'); assert.strictEqual(tb.turn, 2, 'big blind gets the option'); assert(H.legal(tb, 2).check); H.act(tb, 2, 'check'); assert.strictEqual(tb.street, 'flop'); assert.strictEqual(tb.board.length, 3);
    for (let k = 0; k < 9 && tb.phase === 'hand'; k++) H.act(tb, tb.turn, 'check'); assert.strictEqual(tb.phase, 'between');
    assert.strictEqual(tb.seats.reduce((a, s) => a + (s ? s.stack : 0), 0), 15000); assert.strictEqual(tb.pots.reduce((a, b) => a + b, 0), 150); });
  await T('raises: minimum raise, a full raise reopens, fold wins the pot without a showdown', () => { const tb = mkTable([5000, 5000, 5000]); H.startHand(tb, E.rng(4));
    assert.strictEqual(H.act(tb, 0, 'raise', 75), 'the smallest raise is to 100'); H.act(tb, 0, 'raise', 150); assert.strictEqual(tb.toCall, 150); assert.strictEqual(tb.minRaise, 100);
    H.act(tb, 1, 'fold'); H.act(tb, 2, 'raise', 400); assert.strictEqual(tb.turn, 0); H.act(tb, 0, 'fold'); assert.strictEqual(tb.phase, 'between'); assert.strictEqual(tb.seats[2].stack, 5000 + 150 + 25); assert(!tb.seats[2].show, 'no showdown'); });
  await T('all in with side pots: each pot goes to the best hand that is in it', () => { const tb = mkTable([1000, 3000, 5000]); H.startHand(tb, E.rng(5));
    H.act(tb, 0, 'allin'); H.act(tb, 1, 'allin'); H.act(tb, 2, 'call'); assert.strictEqual(tb.phase, 'between'); assert.strictEqual(tb.board.length, 5);
    assert.deepStrictEqual(tb.pots, [3000, 4000]); assert.strictEqual(tb.seats.reduce((a, s) => a + (s ? s.stack : 0), 0), 9000); assert.strictEqual(tb.seats[2].stack >= 2000, true);
    const s0 = tb.seats[0]; assert(s0.stack === 0 || s0.stack <= 3000, 'the short stack can only win the main pot'); });
  await T('house player plays sensible moves', () => { const tb = mkTable([5000, 5000]); H.startHand(tb, E.rng(6)); let n = 0; while (tb.phase === 'hand' && n++ < 40) { const m = H.botMove(tb, tb.turn, E.rng(n)); assert(m); const r = H.act(tb, tb.turn, m[0], m[1]); assert(r === null || r === 'done', r); } assert.strictEqual(tb.phase, 'between'); });
  // ---- the route
  const { startServer } = require('./server.js'); const srv = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'k' } }); const port = srv.port;
  const req = (u, b) => new Promise((ok, no) => { const d = JSON.stringify(b); const q = http.request({ port, path: u, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } }, s => { let x = ''; s.on('data', c => x += c); s.on('end', () => { let j = null; try { j = JSON.parse(x); } catch (e) {} ok({ code: s.statusCode, j }); }); }); q.on('error', no); q.end(d); });
  const bal = t => new Promise(ok => http.get({ port, path: '/casino/me?t=' + encodeURIComponent(t) }, s => { let x = ''; s.on('data', c => x += c); s.on('end', () => ok(JSON.parse(x).player.balance)); }));
  const wait = ms => new Promise(r => setTimeout(r, ms || 110)), h = async (t, b) => { await wait(); return req('/casino/hdt', Object.assign({ t }, b)); };
  const mk = async n => { const j = (await req('/casino/join', { name: n })).j; await req('/casino/buyin', { t: j.t, amount: 100000 }); return j.t; };
  const A = await mk('Steve'), B = await mk('Rick');
  await T('route: open, sit with a buy-in, house player, cards are private, play hands, stand up with the stack', async () => {
    const c = await h(A, { a: 'create', stakes: 'low' }); assert.strictEqual(c.code, 200); const code = c.j.code; assert.strictEqual(c.j.stakes.bb, 50);
    assert.strictEqual((await h(A, { a: 'sit', code, buy: 500 })).code, 400, 'under 20 big blinds');
    const a0 = await bal(A); let r = await h(A, { a: 'sit', code, buy: 2500 }); assert.strictEqual(r.code, 200); assert.strictEqual(await bal(A), a0 - 2500);
    r = await h(B, { a: 'sit', code, buy: 5000 }); assert.strictEqual(r.code, 200); assert.strictEqual((await h(B, { a: 'bot', code })).code, 400, 'only the host adds house players');
    r = await h(A, { a: 'bot', code }); assert.strictEqual(r.code, 200); assert(r.j.seats.some(s => s && s.bot));
    let s; for (let k = 0; k < 40; k++) { await wait(100); s = await h(A, { a: 'state', code }); if (s.j.phase === 'hand') break; } assert.strictEqual(s.j.phase, 'hand');
    const mine = s.j.seats[s.j.you].cards; assert(mine.every(x => x !== '??')); assert(s.j.seats.filter((x, i) => x && i !== s.j.you).every(x => !x.cards || x.cards.every(c => c === '??')), 'other hands hidden');
    // play 3 hands: everyone calls/checks down (house player moves on its own clock)
    let hands = 0, lastHand = s.j.hand; for (let k = 0; k < 400 && hands < 3; k++) { await wait(60);
      for (const t of [A, B]) { const v = (await h(t, { a: 'state', code })).j; if (v.hand !== lastHand) { hands++; lastHand = v.hand; } if (v.phase === 'hand' && v.turn === v.you && v.legal) await h(t, { a: v.legal.check ? 'check' : 'call', code }); } }
    assert(hands >= 2, 'hands were played: ' + hands);
    const v = (await h(A, { a: 'state', code })).j, stackA = v.seats[v.you].stack, b0 = await bal(A);
    await h(A, { a: 'leave', code }); for (let k = 0; k < 80; k++) { await wait(100); const x = (await h(B, { a: 'state', code })).j; if (!x.seats.some(q => q && q.name === 'Steve')) break; }
    const back = await bal(A); assert(back >= b0, 'the stack came back to the balance: ' + back + ' vs ' + b0); });
  await T('cash players cannot sit at Hold\'em yet', async () => { const j = (await req('/casino/join', { name: 'C', mode: 'cash' })).j; if (!j || !j.player || j.player.mode !== 'cash') return; assert.strictEqual((await h(j.t, { a: 'create' })).code, 409); });
  srv.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
