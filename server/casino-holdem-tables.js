'use strict';
// Frontier Hold'em tables (Dec 14 2026): the table manager around casino-holdem.js — codes, seats, buy-ins, house players, the clock.
// Same pattern as Frontier 21 tables (casino-bjtable.js): in memory + casino_gstate (player 0, 'hdt:CODE') after every change, one lock
// per table, a 1 s ticker, clients poll {a:'state', v} each second.
const H = require('./casino-holdem');

function makeHoldem({ db, rand }) {
  const T = new Map(), locks = new Map(), now = () => Date.now();
  const lock = (code, fn) => { const prev = locks.get(code) || Promise.resolve(); const next = prev.then(fn, fn); locks.set(code, next.catch(() => {})); return next; };
  const SEATS_N = H.SEATS; // tables saved with 6 chairs get the 7th and 8th (Dec 14 2026: up to 8 players)
  async function load(code) { code = String(code || '').toUpperCase(); if (T.has(code)) return T.get(code); const st = await db.getGst(0, 'hdt:' + code); if (st && st.code) { while (st.seats.length < SEATS_N) st.seats.push(null); T.set(code, st); return st; } return null; }
  async function save(tb) { tb.ver = (tb.ver || 0) + 1; tb.at = now(); await db.setGst(0, 'hdt:' + tb.code, tb); }
  const seatOf = (tb, pid) => tb.seats.findIndex(s => s && !s.bot && s.pid === pid);
  const humans = tb => tb.seats.filter(s => s && !s.bot);
  const bb = tb => H.STAKES[tb.stakes].bb;

  async function create(p, stakes) { let code; for (let i = 0; i < 50; i++) { code = Array.from({ length: 5 }, () => H.LETTERS[Math.floor(rand() * H.LETTERS.length)]).join(''); if (!(await load(code))) break; }
    const tb = { code, stakes: H.STAKES[stakes] ? stakes : 'low', host: p.id, seats: Array(H.SEATS).fill(null), phase: 'waiting', button: null, board: [], turn: -1, deadline: 0, feed: [], ver: 0, created: now() };
    T.set(code, tb); note(tb, p.name + ' opened the table'); await save(tb); return tb; }
  function note(tb, s) { (tb.feed = tb.feed || []).push({ at: now(), s }); if (tb.feed.length > 14) tb.feed.shift(); }

  async function sit(tb, p, seat, buy, t) { if (p.mode === 'cash') return { error: "Hold'em is play money for now" }; if (seatOf(tb, p.id) >= 0) return { seat: seatOf(tb, p.id) };
    const B = bb(tb), amt = Math.round((+buy || B * 50) / 25) * 25; if (amt < B * 20 || amt > B * 100) return { error: `buy in for ${fmt(B * 20)} to ${fmt(B * 100)}` };
    const i = Number.isInteger(seat) && seat >= 0 && seat < H.SEATS && !tb.seats[seat] ? seat : tb.seats.findIndex(s => !s); if (i < 0) return { error: 'the table is full (8 players)' };
    const q = await db.add(t, { balance: -amt }); if (!q) return { error: 'not enough credit for that buy-in', code: 402 };
    await db.log(p.id, 'poker-buyin', amt, q.balance, { table: tb.code });
    tb.seats[i] = { pid: p.id, name: String(p.name || 'Player').slice(0, 16), stack: amt, t, seen: now(), cards: null, folded: true, buyins: amt };
    note(tb, tb.seats[i].name + ' sat down with ' + fmt(amt)); return { seat: i }; }
  async function standUp(tb, i, why) { const s = tb.seats[i]; if (!s) return; if (!s.bot && s.stack > 0) { const q = await db.add(s.t, { balance: s.stack }); if (q) await db.log(s.pid, 'poker-cashout', s.stack, q.balance, { table: tb.code }); }
    note(tb, s.name + (why || ' left the table') + (s.bot ? '' : ' with ' + fmt(s.stack))); tb.seats[i] = null; }
  function addBot(tb) { const i = tb.seats.findIndex(x => !x); if (i < 0) return { error: 'the table is full' }; const used = new Set(tb.seats.filter(Boolean).map(x => x.name)); const name = H.BOTS.find(n => !used.has(n)) || 'House';
    tb.seats[i] = { bot: true, name, stack: bb(tb) * 100, cards: null, folded: true, start: bb(tb) * 100 }; note(tb, name + ' (house player) sat down'); return { seat: i }; }

  // between hands: settle the house players' books, let people who left go, deal the next hand
  async function between(tb) { for (let i = 0; i < H.SEATS; i++) { const s = tb.seats[i]; if (!s) continue;
      if (s.bot) { const d = s.stack - s.start; if (d) await db.gameAdd('holdem', d > 0 ? { bet: d, won: 0, spins: 0 } : { bet: 0, won: -d, spins: 0 }); if (s.stack < bb(tb) * 20) s.stack = bb(tb) * 100; s.start = s.stack; continue; }
      if (s.leaving || now() - s.seen > H.AWAY_MS) await standUp(tb, i, s.leaving ? ' left the table' : ' was away and stood up'); }
    if (!humans(tb).length) { tb.seats.forEach((s, i) => { if (s && s.bot) tb.seats[i] = null; }); tb.phase = 'waiting'; tb.deadline = 0; return; }
    if (H.live(tb).length >= 2 && humans(tb).some(s => s.stack > 0 && !s.out)) { tb.handStart = Object.fromEntries(tb.seats.map((s, i) => [i, s ? s.stack : 0])); H.startHand(tb, rand); if (tb.phase === 'between') await afterHand(tb); else await botTurn(tb); }
    else { tb.phase = 'waiting'; tb.deadline = 0; } }
  async function afterHand(tb) { for (let i = 0; i < H.SEATS; i++) { const s = tb.seats[i]; if (!s || s.bot || !s.cards) continue; const before = (tb.handStart || {})[i] || 0;
      const net = s.stack - before; try { await db.spinAdd({ player_id: s.pid, game: 'holdem', mode: 'play', bet: s.put || 0, won: s.won || 0, gain: 0, bonus: `table ${tb.code} hand ${tb.handNo}: ${s.best ? s.best.name : s.folded ? 'folded' : 'won uncalled'} (${net >= 0 ? '+' : ''}${fmt(net)})`, balance_after: s.stack }); } catch (e) { console.error('holdem log', e.message); } }
    const w = (tb.winners || [])[0]; if (w) note(tb, w.seats.map(i => tb.seats[i] && tb.seats[i].name).join(' & ') + ' won ' + fmt(w.amt) + (tb.seats[w.seats[0]] && tb.seats[w.seats[0]].best ? ' with ' + tb.seats[w.seats[0]].best.name.toLowerCase() : '')); }
  // house players move on their own clock; humans who run out of time check or fold
  async function botTurn(tb) { let guard = 0; while (tb.phase === 'hand' && tb.seats[tb.turn] && tb.seats[tb.turn].bot && now() >= tb.deadline && guard++ < 30) { const m = H.botMove(tb, tb.turn, rand) || ['fold']; if (H.act(tb, tb.turn, m[0], m[1]) === 'done') await afterHand(tb); } }
  async function tick(tb) { if (!tb.deadline || now() < tb.deadline) return false;
    if (tb.phase === 'hand') { const s = tb.seats[tb.turn];
      if (s && s.bot) { await botTurn(tb); return true; }
      const L = H.legal(tb, tb.turn); if (L) { note(tb, (s ? s.name : 'A player') + ' ran out of time — ' + (L.check ? 'check' : 'fold')); if (H.act(tb, tb.turn, L.check ? 'check' : 'fold') === 'done') await afterHand(tb); } return true; }
    if (tb.phase === 'between') { await between(tb); return true; }
    return false; }

  async function act(tb, p, a, b) { const i = seatOf(tb, p.id); const t = String(b.t);
    if (a === 'sit') { const r = await sit(tb, p, b.seat, b.buy, t); if (!r.error && tb.phase === 'waiting') { tb.phase = 'between'; tb.deadline = now() + 1500; } return r; }
    if (i < 0) return { error: 'sit down first', code: 409 }; const s = tb.seats[i]; s.seen = now(); s.t = t;
    if (a === 'bot') { if (tb.host !== p.id) return { error: 'only the player who opened the table can add house players' }; const r = addBot(tb); if (!r.error && tb.phase === 'waiting') { tb.phase = 'between'; tb.deadline = now() + 1500; } return r; }
    if (a === 'kickbot') { const j = +b.seat; if (tb.host !== p.id || !tb.seats[j] || !tb.seats[j].bot) return { error: 'no house player there' }; if (tb.phase === 'hand' && H.inHand(tb, j)) tb.seats[j].leaving = true; else { note(tb, tb.seats[j].name + ' left'); tb.seats[j] = null; } return {}; }
    if (a === 'rebuy') { if (tb.phase === 'hand' && s.cards && !s.folded) return { error: 'after this hand' }; const B = bb(tb), amt = Math.round((+b.buy || B * 50) / 25) * 25; if (s.stack + amt > B * 100 || amt < B) return { error: `you can top up to ${fmt(B * 100)}` };
      const q = await db.add(t, { balance: -amt }); if (!q) return { error: 'not enough credit', code: 402 }; await db.log(p.id, 'poker-buyin', amt, q.balance, { table: tb.code }); s.stack += amt; s.buyins = (s.buyins || 0) + amt; s.out = false; note(tb, s.name + ' added ' + fmt(amt));
      if (tb.phase === 'waiting') { tb.phase = 'between'; tb.deadline = now() + 1500; } return {}; }
    if (a === 'out') { s.out = !s.out; return {}; } // sit out / back in from the next hand
    if (a === 'leave') { if (tb.phase === 'hand' && H.inHand(tb, i)) { s.leaving = true; if (tb.turn === i) { if (H.act(tb, i, 'fold') === 'done') await afterHand(tb); } else s.folded = true; return {}; } await standUp(tb, i); if (tb.host === p.id) { const h = humans(tb)[0]; if (h) tb.host = h.pid; } return {}; }
    if (['fold', 'check', 'call', 'raise', 'allin'].includes(a)) { const r = H.act(tb, i, a, b.to); if (typeof r === 'string' && r !== 'done') return { error: r }; if (r === 'done') await afterHand(tb); else await botTurn(tb); return {}; }
    return { error: 'unknown move' }; }

  function view(tb, p) { const me = seatOf(tb, p.id), pot = tb.seats.reduce((a, s) => a + ((s && s.put) || 0), 0);
    return { code: tb.code, ver: tb.ver, stakes: Object.assign({ key: tb.stakes }, H.STAKES[tb.stakes]), phase: tb.phase, street: tb.street || null, left: tb.deadline ? Math.max(0, tb.deadline - now()) : 0, you: me, host: tb.host === p.id,
      board: tb.board || [], pot, pots: tb.pots || null, button: tb.button, sb: tb.sb, bb: tb.bb, turn: tb.turn, toCall: tb.toCall || 0,
      seats: tb.seats.map((s, i) => s && { name: s.name, bot: !!s.bot, stack: s.stack, bet: s.bet || 0, put: s.put || 0, folded: !!s.folded, allin: !!s.allin, out: !!s.out, inHand: !!s.cards && !s.folded,
        cards: s.cards ? (i === me || s.show ? s.cards : s.cards.map(() => '??')) : null, best: s.show || i === me && s.best ? s.best : null, won: s.won || 0, me: i === me, away: !s.bot && now() - s.seen > 40000 }),
      legal: me >= 0 ? H.legal(tb, me) : null, winners: tb.winners || null, feed: (tb.feed || []).slice(-6), seal: tb.deck ? tb.deck.hash : null, lastDeck: tb.phase !== 'hand' && tb.lastDeck ? tb.lastDeck : null, hand: tb.handNo || 0 }; }

  const timer = setInterval(() => { for (const tb of T.values()) { if (now() - (tb.at || 0) > H.IDLE_MS && tb.phase !== 'hand') { T.delete(tb.code); continue; }
      if (tb.deadline && now() >= tb.deadline) lock(tb.code, async () => { if (await tick(tb)) await save(tb); }).catch(e => console.error('holdem tick', e.message)); } }, 1000);
  if (timer.unref) timer.unref();

  async function handle(p, b) { const a = String(b.a || 'state');
    if (a === 'create') { if (p.mode === 'cash') return { code: 409, body: { error: "Hold'em is play money for now" } }; const tb = await create(p, b.stakes); return { body: view(tb, p) }; }
    const tb = await load(b.code); if (!tb) return { code: 404, body: { error: 'no table with that code' } };
    return lock(tb.code, async () => { if (await tick(tb)) await save(tb); // a state poll can run the clock too — save so the version moves and every screen updates
      if (a === 'state') { const i = seatOf(tb, p.id); if (i >= 0) { tb.seats[i].seen = now(); tb.seats[i].t = String(b.t); } if (b.v && +b.v === tb.ver) return { body: { same: true, ver: tb.ver, left: tb.deadline ? Math.max(0, tb.deadline - now()) : 0 } }; return { body: view(tb, p) }; }
      const r = await act(tb, p, a, b); await save(tb); if (r.error) return { code: r.code || 400, body: Object.assign({ error: r.error }, view(tb, p)) }; return { body: view(tb, p) }; }); }
  return { handle, tables: T, stop: () => clearInterval(timer), _tick: tick };
}
const fmt = c => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
module.exports = { makeHoldem };
