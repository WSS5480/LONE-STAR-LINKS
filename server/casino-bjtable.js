'use strict';
// FRONTIER 21 TABLES — multiplayer blackjack, up to 8 players at one table (6 on Dec 14 2026, 8 later that day, Steve: "i need this multiplayer also like golf but
// up to 6 players"). One shared sealed shoe and one dealer; each player bets their own Frontier Casino balance (play or cash — a table is one
// or the other). Share a 5-letter table code (or link) to bring friends in, like golf.
//   betting  -> everyone places bets; when every seated bettor taps DEAL (or 15 s after the first bet) the cards come out
//   insurance-> under a dealer ace, each player answers for their own hands (12 s, then "no")
//   play     -> hands are played in seat order; only the owner can act on a hand (30 s, then it stands)
//   done     -> results show for a few seconds, then betting opens again
// The rules engine is casino-blackjack.js (the same one the solo table uses). Tables are kept in memory and saved to casino_gstate
// (player 0, game 'bjt:CODE') after every change, so a restart mid-hand picks up where it was and nobody's bet is lost.
const BJ = require('./casino-blackjack');

const SEATS = 8, BET_MS = 15000, INS_MS = 12000, TURN_MS = 30000, DONE_MS = 5000, AWAY_MS = 90000, IDLE_MS = 2 * 3600e3;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function makeTables({ db, rand, rulesOf, pub, onSettle, room, capMsg, worst }) {
  const T = new Map(), locks = new Map();
  const now = () => Date.now();
  const lock = (code, fn) => { const prev = locks.get(code) || Promise.resolve(); const next = prev.then(fn, fn); locks.set(code, next.catch(() => {})); return next; };
  const SEATS_N = SEATS; // tables saved with 6 chairs get the 7th and 8th (Dec 14 2026: up to 8 players)
  async function load(code) { code = String(code || '').toUpperCase(); if (T.has(code)) return T.get(code); const st = await db.getGst(0, 'bjt:' + code); if (st && st.code) { while (st.seats.length < SEATS_N) st.seats.push(null); T.set(code, st); return st; } return null; }
  async function save(tb) { tb.ver = (tb.ver || 0) + 1; tb.at = now(); await db.setGst(0, 'bjt:' + tb.code, tb); }
  const seatOf = (tb, pid) => tb.seats.findIndex(s => s && s.pid === pid);
  const R = tb => BJ.rules(rulesOf());

  async function create(p) { let code; for (let i = 0; i < 50; i++) { code = Array.from({ length: 5 }, () => LETTERS[Math.floor(rand() * LETTERS.length)]).join(''); if (!(await load(code))) break; }
    const tb = { code, mode: p.mode === 'cash' ? 'cash' : 'play', host: p.id, created: now(), seats: Array(SEATS).fill(null), phase: 'betting', deadline: 0, round: null, order: [], ins: {}, shoe: BJ.newShoe(R().decks, rand, R().pen), feed: [], ver: 0 };
    tb.seats[0] = seatNew(p); T.set(code, tb); note(tb, p.name + ' opened the table'); await save(tb); return tb; }
  const seatNew = p => ({ pid: p.id, name: String(p.name || 'Player').slice(0, 18), bet: 0, pp: 0, t3: 0, ready: false, seen: now(), net: 0, hands: 0 });
  function note(tb, s) { tb.feed.push({ at: now(), s }); if (tb.feed.length > 12) tb.feed.shift(); }

  async function join(tb, p, want) { if (tb.mode !== (p.mode === 'cash' ? 'cash' : 'play')) return { error: tb.mode === 'cash' ? 'this is a cash table — open it from your cash account' : 'this is a play-money table' };
    let i = seatOf(tb, p.id); if (i >= 0) { tb.seats[i].seen = now(); return { seat: i }; }
    i = Number.isInteger(want) && want >= 0 && want < SEATS && !tb.seats[want] ? want : tb.seats.findIndex(s => !s); if (i < 0) return { error: 'the table is full (8 players)' };
    tb.seats[i] = seatNew(p); note(tb, tb.seats[i].name + ' sat down'); await save(tb); return { seat: i }; }

  // ---- the round
  function inRound(tb, i) { return tb.round && tb.round.phase !== 'done' && tb.order.includes(i); }
  async function deal(tb) { const Rr = R(tb), bettors = [];
    if (tb.shoe.pos >= tb.shoe.cut || tb.shoe.decks !== Rr.decks) { tb.prev = { id: tb.shoe.id, hash: tb.shoe.hash, salt: tb.shoe.salt, cards: tb.shoe.cards }; tb.shoe = BJ.newShoe(Rr.decks, rand, Rr.pen); note(tb, 'New shoe — shuffled and sealed #' + tb.shoe.id.slice(0, 6)); }
    for (let i = 0; i < SEATS; i++) { const s = tb.seats[i]; if (!s || !s.bet) continue; const tot = s.bet + s.pp + s.t3;
      const p = await db.add(s.t, { balance: -tot, bet: tot, spins: 1 }); if (!p) { note(tb, s.name + " didn't have the credit for that bet"); s.bet = s.pp = s.t3 = 0; s.ready = false; continue; }
      bettors.push(i); }
    if (!bettors.length) { tb.phase = 'betting'; tb.deadline = 0; return; }
    let rd = BJ.deal(tb.shoe, bettors.map(i => ({ bet: tb.seats[i].bet, pp: tb.seats[i].pp, t3: tb.seats[i].t3 })), Rr);
    if (rd.error === 'shuffle') { tb.prev = { id: tb.shoe.id, hash: tb.shoe.hash, salt: tb.shoe.salt, cards: tb.shoe.cards }; tb.shoe = BJ.newShoe(Rr.decks, rand, Rr.pen); rd = BJ.deal(tb.shoe, bettors.map(i => ({ bet: tb.seats[i].bet, pp: tb.seats[i].pp, t3: tb.seats[i].t3 })), Rr); }
    if (rd.error) { for (const i of bettors) { const s = tb.seats[i]; await db.add(s.t, { balance: s.bet + s.pp + s.t3, bet: -(s.bet + s.pp + s.t3) }); } note(tb, 'Deal failed: ' + rd.error); tb.phase = 'betting'; return; }
    tb.order = bettors; tb.round = rd; tb.ins = {}; tb.seats.forEach(s => { if (s) s.ready = false; });
    await advance(tb); }
  // after any change: move the phase on and set the clock
  async function advance(tb) { const rd = tb.round;
    if (rd.phase === 'insurance') { tb.phase = 'insurance'; tb.deadline = tb.deadline && tb.phase === 'insurance' && tb.deadline > now() ? tb.deadline : now() + INS_MS; return; }
    if (rd.phase === 'play') { tb.phase = 'play'; tb.deadline = now() + TURN_MS; return; }
    if (rd.phase === 'done' && !rd.settled) await settle(tb); }
  async function settle(tb) { const rd = tb.round; rd.settled = true; const per = {};
    rd.hands.forEach(h => { const i = tb.order[h.seat]; (per[i] = per[i] || { paid: 0, wagered: 0, hands: [] }); per[i].paid += h.pay; per[i].wagered += h.bet + h.ins; per[i].hands.push(h.result); });
    rd.side.forEach(x => { const i = tb.order[x.seat]; per[i].paid += x.pay; per[i].wagered += x.bet; if (x.win) per[i].hands.push(x.win); });
    for (const [i, r] of Object.entries(per)) { const s = tb.seats[i]; if (!s) continue; let p = null; if (r.paid > 0) p = await db.add(s.t, { balance: r.paid, won: r.paid }); s.net = r.paid - r.wagered; s.hands += 1;
      try { await onSettle(s, r, p, tb); } catch (e) { console.error('bjt settle', e.message); } }
    tb.results = Object.fromEntries(Object.entries(per).map(([i, r]) => [i, { net: r.paid - r.wagered, paid: r.paid, hands: r.hands }]));
    tb.phase = 'done'; tb.deadline = now() + DONE_MS; }
  function nextBetting(tb) { tb.phase = 'betting'; tb.deadline = 0; tb.round = null; tb.order = []; tb.results = null; tb.seats.forEach((s, i) => { if (s) { s.ready = false; if (s.leaving || now() - s.seen > AWAY_MS) { note(tb, s.name + ' left the table'); tb.seats[i] = null; } } });
    if (tb.seats[tb.seats.findIndex(s => s && s.pid === tb.host)] === undefined) { const h = tb.seats.find(Boolean); if (h) tb.host = h.pid; } }
  const curSeat = tb => tb.round && tb.round.phase === 'play' ? tb.order[tb.round.hands[tb.round.cur].seat] : -1;

  // the clock: deal when the betting time runs out, "no insurance" for anyone who didn't answer, stand a hand whose owner went quiet
  async function tick(tb) { if (!tb.deadline || now() < tb.deadline) return false;
    if (tb.phase === 'betting') { if (tb.seats.some(s => s && s.bet)) { await deal(tb); return true; } tb.deadline = 0; return true; }
    if (tb.phase === 'insurance') { tb.round = BJ.act(tb.round, tb.shoe, 'insure', R(tb), tb.round.hands.map((h, j) => !!tb.ins[j])); tb.deadline = 0; await advance(tb); return true; }
    if (tb.phase === 'play') { const s = tb.seats[curSeat(tb)]; note(tb, (s ? s.name : 'A player') + ' ran out of time — stand'); tb.round = BJ.act(tb.round, tb.shoe, 'stand', R(tb)); await advance(tb); return true; }
    if (tb.phase === 'done') { nextBetting(tb); return true; }
    return false; }

  async function act(tb, p, a, b) { const i = seatOf(tb, p.id); if (i < 0) return { error: 'sit down first', code: 409 }; const s = tb.seats[i]; s.seen = now(); s.t = String(b.t); const Rr = R(tb);
    if (a === 'bet') { if (tb.phase !== 'betting') return { error: 'wait for the next round', code: 409 };
      const bet = Math.round(+b.bet || 0), pp = Math.round(+b.pp || 0), t3 = Math.round(+b.t3 || 0);
      if (bet && (bet < Rr.min || bet > Rr.max || bet % 25)) return { error: `bets are ${Rr.min / 100}–${Rr.max / 100}` }; if (!bet && (pp || t3)) return { error: 'side bets need a main bet' };
      for (const v of [pp, t3]) if (v && (!Rr.side || v < 100 || v > Rr.sideMax || v % 25)) return { error: Rr.side ? `side bets are $1 to $${Rr.sideMax / 100}` : 'side bets are off' };
      if (bet + pp + t3 > p.balance) return { error: 'not enough credit', code: 402 };
      // cash tables follow the "house never goes negative" cap in My Apps: every bet on the table together must be coverable (casino.js BJ_WORST)
      if (bet && room && worst) { const r = await room(tb); if (r !== Infinity) { const need = worst({ bet, pp, t3 }) + tb.seats.reduce((q, x, j) => q + (x && j !== i && x.bet ? worst(x) : 0), 0);
        if (need > r) return { error: capMsg ? capMsg(r) : 'over the table limit', code: 409 }; } }
      s.bet = bet; s.pp = pp; s.t3 = t3; s.ready = !!b.ready && !!bet; if (bet && !tb.deadline) tb.deadline = now() + BET_MS;
      if (tb.seats.some(x => x && x.bet) && tb.seats.every(x => !x || !x.bet || x.ready)) await deal(tb); // everyone who bet tapped DEAL
      return {}; }
    if (a === 'insure') { if (tb.phase !== 'insurance') return { error: 'no insurance now', code: 409 }; let cost = 0; const on = Array.isArray(b.on) ? b.on : [];
      tb.round.hands.forEach((h, j) => { if (tb.order[h.seat] === i && on[j] && !(j in tb.ins)) cost += Math.floor(h.bet / 2 / 25) * 25; });
      if (cost) { const q = await db.add(s.t, { balance: -cost, bet: cost }); if (!q) return { error: 'not enough credit for insurance', code: 402 }; }
      tb.round.hands.forEach((h, j) => { if (tb.order[h.seat] === i && !(j in tb.ins)) tb.ins[j] = !!on[j]; });
      if (tb.round.hands.every((h, j) => j in tb.ins)) { tb.round = BJ.act(tb.round, tb.shoe, 'insure', Rr, tb.round.hands.map((h, j) => tb.ins[j])); tb.deadline = 0; await advance(tb); }
      return {}; }
    if (['hit', 'stand', 'double', 'split', 'surrender'].includes(a)) { if (tb.phase !== 'play') return { error: 'not your turn', code: 409 }; if (curSeat(tb) !== i) return { error: 'not your turn', code: 409 };
      const c = BJ.cost(tb.round, a, Rr); if (c === null) return { error: "you can't " + a + ' now' };
      if (c > 0) { const q = await db.add(s.t, { balance: -c, bet: c }); if (!q) return { error: 'not enough credit to ' + a, code: 402 }; }
      tb.round = BJ.act(tb.round, tb.shoe, a, Rr); await advance(tb); return {}; }
    if (a === 'leave') { if (inRound(tb, i)) { s.leaving = true; return {}; } note(tb, s.name + ' left the table'); tb.seats[i] = null; if (tb.host === p.id) { const h = tb.seats.find(Boolean); if (h) tb.host = h.pid; } return {}; }
    if (a === 'deal') { if (tb.phase !== 'betting' || !s.bet) return { error: 'place a bet first' }; s.ready = true;
      if (tb.seats.every(x => !x || !x.bet || x.ready)) await deal(tb); return {}; }
    return { error: 'unknown move' }; }

  function view(tb, p) { const me = seatOf(tb, p.id), rd = tb.round, cur = curSeat(tb);
    return { code: tb.code, mode: tb.mode, ver: tb.ver, phase: tb.phase, left: tb.deadline ? Math.max(0, tb.deadline - now()) : 0, you: me, host: tb.host === p.id,
      seats: tb.seats.map((s, i) => s && { name: s.name, bet: s.bet, pp: s.pp, t3: s.t3, ready: s.ready, net: s.net, away: now() - s.seen > 30000, me: i === me }),
      round: rd ? Object.assign(BJ.view(rd), { hands: BJ.view(rd).hands.map(h => Object.assign(h, { seat: tb.order[h.seat] })), side: BJ.view(rd).side.map(x => Object.assign(x, { seat: tb.order[x.seat] })) }) : null,
      turn: cur, can: cur === me && me >= 0 ? BJ.can(rd, R(tb)) : [], ins: tb.phase === 'insurance' ? tb.ins : null, results: tb.results || null,
      shoe: BJ.shoePub(tb.shoe, rd), feed: tb.feed.slice(-6), rules: (({ decks, h17, bjPays, surrender, das, side, min, max, sideMax }) => ({ decks, h17, bjPays, surrender, das, side, min, max, sideMax }))(R(tb)), prev: tb.prev ? { id: tb.prev.id, hash: tb.prev.hash, salt: tb.prev.salt, cards: tb.prev.cards } : null }; }

  // every second: run the clocks of the tables in memory; forget tables nobody has touched for 2 hours
  const timer = setInterval(() => { for (const tb of T.values()) { if (now() - (tb.at || 0) > IDLE_MS && tb.phase === 'betting') { T.delete(tb.code); continue; }
      if (tb.deadline && now() >= tb.deadline) lock(tb.code, async () => { if (await tick(tb)) await save(tb); }).catch(e => console.error('bjt tick', e.message)); } }, 1000);
  if (timer.unref) timer.unref();

  // the route: everything goes through one lock per table, so two players can't change it at the same moment
  async function handle(p, b) { const a = String(b.a || 'state');
    if (a === 'create') { const tb = await create(p); return { body: view(tb, p) }; }
    const tb = await load(b.code); if (!tb) return { code: 404, body: { error: 'no table with that code' } };
    return lock(tb.code, async () => { if (await tick(tb)) await save(tb);
      if (a === 'state') { const i = seatOf(tb, p.id); if (i >= 0) { tb.seats[i].seen = now(); tb.seats[i].t = String(b.t); } if (b.v && +b.v === tb.ver) return { body: { same: true, ver: tb.ver, left: tb.deadline ? Math.max(0, tb.deadline - now()) : 0 } }; return { body: view(tb, p) }; }
      if (a === 'join') { const r = await join(tb, p, b.seat); if (r.error) return { code: 409, body: { error: r.error } }; tb.seats[r.seat].t = String(b.t); await save(tb); return { body: view(tb, p) }; }
      const r = await act(tb, p, a, b); await save(tb); if (r.error) return { code: r.code || 400, body: Object.assign({ error: r.error }, view(tb, p)) };
      return { body: view(tb, p) }; }); }
  return { handle, tables: T, stop: () => clearInterval(timer), _tick: tick };
}
module.exports = { makeTables, SEATS };
