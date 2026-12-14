'use strict';
// FRONTIER HOLD'EM — No-Limit Texas Hold'em for Frontier Casino (Dec 14 2026, Steve: "need one for texas holdem game also", after asking for
// blackjack "multiplayer also like golf but up to 6 players"). Up to 8 players at a table, a 5-letter code to share, like golf and Frontier 21.
// Players buy chips from their casino balance when they sit (20 to 100 big blinds) and get the stack back on their balance when they stand up.
// Empty seats can be filled with house players ("Dusty", "Lupe" ...) so one person can play; their chips are the house's.
// The deck is shuffled with the server's crypto RNG and sealed (SHA-256) before each hand; after the hand the order and key are shown.
// PLAY MONEY ONLY for now: real-money poker needs its own legal look (David), so cash players can't open or sit at a table yet.
const crypto = require('crypto');
const RANKS = '23456789TJQKA', SUITS = 'SHDC';
const STAKES = { low: { sb: 25, bb: 50, name: '25¢ / 50¢' }, mid: { sb: 100, bb: 200, name: '$1 / $2' }, high: { sb: 500, bb: 1000, name: '$5 / $10' } };
const BOTS = ['Dusty', 'Lupe', 'Hank', 'Rosa', 'Tex', 'Marisol', 'Boone', 'Coyote Kate'];
const SEATS = 8, TURN_MS = 30000, BOT_MS = 1400, NEXT_MS = 6000, AWAY_MS = 120000, IDLE_MS = 3 * 3600e3, LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

// ---------------------------------------------------------------- hand ranking: best 5 of 7
const rv = c => RANKS.indexOf(c[0]);
function rank5(cs) { const v = cs.map(rv).sort((a, b) => b - a), s = cs.map(c => c[1]), flush = s.every(x => x === s[0]);
  const cnt = {}; v.forEach(x => { cnt[x] = (cnt[x] || 0) + 1; }); const groups = Object.entries(cnt).map(([r, n]) => [n, +r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const uniq = [...new Set(v)]; let straight = -1; if (uniq.length === 5) { if (v[0] - v[4] === 4) straight = v[0]; else if (v[0] === 12 && v[1] === 3) straight = 3; }
  const kick = groups.map(g => g[1]);
  if (straight >= 0 && flush) return [8, straight]; if (groups[0][0] === 4) return [7, ...kick]; if (groups[0][0] === 3 && groups[1][0] === 2) return [6, ...kick];
  if (flush) return [5, ...v]; if (straight >= 0) return [4, straight]; if (groups[0][0] === 3) return [3, ...kick]; if (groups[0][0] === 2 && groups[1][0] === 2) return [2, ...kick]; if (groups[0][0] === 2) return [1, ...kick]; return [0, ...v]; }
const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
function best(cards) { let top = null, hand = null; const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) { const h = [cards[a], cards[b], cards[c], cards[d], cards[e]], r = rank5(h); if (!top || cmp(r, top) > 0) { top = r; hand = h; } }
  return { r: top, hand }; }
const NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];
const handName = r => r[0] === 8 && r[1] === 12 ? 'Royal flush' : NAMES[r[0]];

function newDeck(rand) { const d = []; for (const s of SUITS) for (const k of RANKS) d.push(k + s); for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  const salt = crypto.randomBytes(12).toString('hex'); return { cards: d, pos: 0, salt, hash: crypto.createHash('sha256').update(salt + ':' + d.join(',')).digest('hex') }; }

// ---------------------------------------------------------------- the hand
// seats[i] = { pid|bot, name, stack, ... }; hand fields on the seat: cards, bet (this street), put (this hand), folded, allin, acted
function live(tb) { return tb.seats.map((s, i) => s && !s.out && s.stack > 0 ? i : -1).filter(i => i >= 0); }
const nextOf = (tb, from, ok) => { for (let k = 1; k <= SEATS; k++) { const i = (from + k) % SEATS; if (ok(i)) return i; } return -1; };
function startHand(tb, rand) { const ids = live(tb); if (ids.length < 2) return false;
  tb.seats.forEach(s => { if (s) { s.cards = null; s.bet = 0; s.put = 0; s.folded = true; s.allin = false; s.acted = false; s.show = false; s.won = 0; s.best = null; } });
  ids.forEach(i => { const s = tb.seats[i]; s.folded = false; });
  tb.button = nextOf(tb, tb.button == null ? -1 : tb.button, i => ids.includes(i)); const St = STAKES[tb.stakes];
  const heads = ids.length === 2, sb = heads ? tb.button : nextOf(tb, tb.button, i => ids.includes(i)), bb = nextOf(tb, sb, i => ids.includes(i));
  tb.deck = newDeck(rand); tb.board = []; tb.street = 'preflop'; tb.pots = null; tb.winners = null; tb.handNo = (tb.handNo || 0) + 1; tb.log = [];
  const post = (i, amt) => { const s = tb.seats[i], a = Math.min(s.stack, amt); s.stack -= a; s.bet += a; s.put += a; if (!s.stack) s.allin = true; };
  post(sb, St.sb); post(bb, St.bb); tb.sb = sb; tb.bb = bb;
  for (let r = 0; r < 2; r++) { let i = sb; for (let k = 0; k < ids.length; k++) { const s = tb.seats[i]; (s.cards = s.cards || []).push(tb.deck.cards[tb.deck.pos++]); i = nextOf(tb, i, j => ids.includes(j)); } }
  tb.toCall = St.bb; tb.minRaise = St.bb; tb.lastAggr = bb; tb.phase = 'hand';
  tb.turn = nextOf(tb, bb, i => canAct(tb, i)); if (tb.turn < 0 || onlyOneCanAct(tb)) return runout(tb), true;
  tb.deadline = Date.now() + (tb.seats[tb.turn].bot ? BOT_MS : TURN_MS); return true; }
const inHand = (tb, i) => tb.seats[i] && !tb.seats[i].folded && tb.seats[i].cards;
const canAct = (tb, i) => inHand(tb, i) && !tb.seats[i].allin;
const onlyOneCanAct = tb => { const can = tb.seats.map((s, i) => i).filter(i => canAct(tb, i)); return can.length <= 1 && can.every(i => tb.seats[i].bet >= tb.toCall); };
function legal(tb, i) { const s = tb.seats[i]; if (tb.phase !== 'hand' || tb.turn !== i) return null; const owe = Math.min(s.stack, tb.toCall - s.bet);
  const minTo = Math.min(s.stack + s.bet, tb.toCall + tb.minRaise), maxTo = s.stack + s.bet;
  return { fold: owe > 0, check: owe === 0, call: owe > 0 ? owe : 0, raise: maxTo > tb.toCall ? { min: minTo, max: maxTo, bet: tb.toCall === 0 } : null }; }
// a = fold | check | call | raise (to = total bet for this street) | allin
function act(tb, i, a, to) { const L = legal(tb, i); if (!L) return 'not your turn'; const s = tb.seats[i];
  if (a === 'fold') { if (!L.fold) a = 'check'; else { s.folded = true; tb.log.push([i, 'fold']); } }
  if (a === 'check') { if (!L.check) return 'you need to call ' + L.call; tb.log.push([i, 'check']); }
  if (a === 'call') { if (!L.call) { a = 'check'; tb.log.push([i, 'check']); } else { s.stack -= L.call; s.bet += L.call; s.put += L.call; if (!s.stack) s.allin = true; tb.log.push([i, 'call', L.call]); } }
  if (a === 'allin') { to = s.stack + s.bet; a = to > tb.toCall ? 'raise' : 'call'; if (a === 'call') { const c = s.stack; s.bet += c; s.put += c; s.stack = 0; s.allin = true; tb.log.push([i, 'call', c]); } }
  if (a === 'raise') { if (!L.raise) return "you can't raise now"; to = Math.round((+to || 0) / 25) * 25; if (to > L.raise.max) to = L.raise.max; if (to < L.raise.min) return 'the smallest raise is to ' + L.raise.min;
    const add = to - s.bet, inc = to - tb.toCall; s.stack -= add; s.bet = to; s.put += add; if (!s.stack) s.allin = true;
    if (inc >= tb.minRaise) { tb.minRaise = inc; tb.seats.forEach((x, j) => { if (x && j !== i) x.acted = false; }); } // a full raise reopens the betting
    tb.toCall = Math.max(tb.toCall, to); tb.lastAggr = i; tb.log.push([i, L.raise.bet ? 'bet' : 'raise', to]); }
  s.acted = true; return advance(tb); }
function advance(tb) { const inH = tb.seats.map((s, i) => i).filter(i => inHand(tb, i));
  if (inH.length === 1) return finish(tb, inH);
  const pending = tb.seats.map((s, i) => i).filter(i => canAct(tb, i) && (!tb.seats[i].acted || tb.seats[i].bet < tb.toCall));
  if (pending.length) { tb.turn = nextOf(tb, tb.turn, i => pending.includes(i)); tb.deadline = Date.now() + (tb.seats[tb.turn].bot ? BOT_MS : TURN_MS); return null; }
  return nextStreet(tb); }
function nextStreet(tb) { tb.seats.forEach(s => { if (s) { s.bet = 0; s.acted = false; } }); tb.toCall = 0; tb.minRaise = STAKES[tb.stakes].bb;
  const deal = n => { tb.deck.pos++; for (let k = 0; k < n; k++) tb.board.push(tb.deck.cards[tb.deck.pos++]); }; // burn one, then deal
  if (tb.street === 'preflop') { deal(3); tb.street = 'flop'; } else if (tb.street === 'flop') { deal(1); tb.street = 'turn'; } else if (tb.street === 'turn') { deal(1); tb.street = 'river'; } else return finish(tb);
  const can = tb.seats.map((s, i) => i).filter(i => canAct(tb, i)); if (can.length <= 1) return nextStreet(tb); // everyone else is all in: run the board out
  tb.turn = nextOf(tb, tb.button, i => can.includes(i)); tb.deadline = Date.now() + (tb.seats[tb.turn].bot ? BOT_MS : TURN_MS); return null; }
function runout(tb) { while (tb.board.length < 5 && tb.street !== 'done') { const r = nextStreet(tb); if (tb.phase !== 'hand') return r; } return finish(tb); }
// pots (with side pots) go to the best hands among the players in each one
function finish(tb, only) { const inH = tb.seats.map((s, i) => i).filter(i => inHand(tb, i));
  const puts = tb.seats.map(s => (s && s.put) || 0), levels = [...new Set(puts.filter(Boolean))].sort((a, b) => a - b); const pots = []; let prev = 0;
  for (const lv of levels) { const amt = puts.reduce((a, p) => a + Math.max(0, Math.min(p, lv) - prev), 0), who = inH.filter(i => puts[i] >= lv); if (amt) { if (who.length) pots.push({ amt, who }); else if (pots.length) pots[pots.length - 1].amt += amt; } prev = lv; }
  const showdown = !only && inH.length > 1; if (showdown) inH.forEach(i => { const s = tb.seats[i]; const b = best(s.cards.concat(tb.board)); s.best = { r: b.r, name: handName(b.r), hand: b.hand }; s.show = true; });
  tb.winners = [];
  for (const p of pots) { let win = p.who; if (showdown && p.who.length > 1) { let top = null; for (const i of p.who) { const r = tb.seats[i].best.r; if (!top || cmp(r, top) > 0) top = r; } win = p.who.filter(i => cmp(tb.seats[i].best.r, top) === 0); }
    const share = Math.floor(p.amt / win.length / 25) * 25, odd = p.amt - share * win.length;
    win.forEach((i, k) => { const got = share + (k === 0 ? odd : 0); tb.seats[i].stack += got; tb.seats[i].won += got; }); tb.winners.push({ amt: p.amt, seats: win }); }
  tb.pots = pots.map(p => p.amt); tb.street = 'done'; tb.phase = 'between'; tb.turn = -1; tb.deadline = Date.now() + NEXT_MS; tb.lastDeck = { salt: tb.deck.salt, hash: tb.deck.hash, cards: tb.deck.cards }; return 'done'; }

// ---------------------------------------------------------------- house players: a quick, sensible bot (hand strength by simulation)
function strength(cards, board, opp, rand, n) { let w = 0; const known = new Set(cards.concat(board)), rest = []; for (const s of SUITS) for (const k of RANKS) if (!known.has(k + s)) rest.push(k + s);
  for (let t = 0; t < n; t++) { const d = rest.slice(); for (let i = 0; i < Math.min(d.length, 5 - board.length + opp * 2); i++) { const j = i + Math.floor(rand() * (d.length - i)); [d[i], d[j]] = [d[j], d[i]]; }
    const bd = board.concat(d.slice(0, 5 - board.length)); let k = 5 - board.length; const me = best(cards.concat(bd)).r; let beat = true, tie = false;
    for (let o = 0; o < opp; o++) { const r = best([d[k++], d[k++]].concat(bd)).r, c = cmp(me, r); if (c < 0) { beat = false; break; } if (c === 0) tie = true; }
    if (beat) w += tie ? 0.5 : 1; } return w / n; }
function botMove(tb, i, rand) { const s = tb.seats[i], L = legal(tb, i); if (!L) return null; const opp = tb.seats.filter((x, j) => j !== i && inHand(tb, j)).length;
  const eq = strength(s.cards, tb.board, Math.max(1, opp), rand, 160), pot = tb.seats.reduce((a, x) => a + ((x && x.put) || 0), 0), odds = L.call / (pot + L.call || 1), bb = STAKES[tb.stakes].bb;
  const r = rand(), fair = 1 / (opp + 1);
  if (L.raise && (eq > fair * 1.9 || (eq > fair * 1.4 && r < 0.35) || (r < 0.06))) { const size = Math.max(L.raise.min, Math.min(L.raise.max, Math.round((tb.toCall + Math.max(bb * 2.5, pot * (0.5 + rand() * 0.5))) / 25) * 25)); return ['raise', size]; }
  if (L.check) return ['check']; if (eq >= odds * 1.05 || L.call <= bb && eq > fair * 0.7) return ['call']; return ['fold']; }

module.exports = { STAKES, BOTS, SEATS, TURN_MS, BOT_MS, NEXT_MS, AWAY_MS, IDLE_MS, LETTERS, rank5, best, cmp, handName, newDeck, startHand, legal, act, advance, finish, botMove, inHand, live, strength };
