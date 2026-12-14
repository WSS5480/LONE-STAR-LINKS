'use strict';
// Frontier 21 — blackjack for Frontier Casino (Dec 14 2026, Steve: "build me a blackjack game ... build a best of the best game. allow for me
// to change number of decks in the my apps").
// What players say they want from the top blackjack apps (App Store / Google Play reviews): a REAL shoe that is never fixed against big bets,
// casino rules they can see (decks, soft 17, 3:2), every move (double, split, insurance, surrender), more than one hand at a time, side bets,
// a strategy coach, stats, a card-count trainer, big clear cards, no ads. This file is the dealer: a pure rules engine the server route drives.
//
// Fairness: the whole shoe is shuffled up front (crypto RNG on the server) and cards come off the top in order, whatever anyone bets. When a
// shoe starts, the player is shown a SHA-256 "seal" of its exact order; when it's used up the server shows the order and the salt, so anyone
// can check the cards came out exactly as sealed.
const crypto = require('crypto');

const RANKS = 'A23456789TJQK', SUITS = 'SHDC';
const DEFAULTS = { decks: 6, h17: false, bjPays: '3:2', surrender: true, das: true, side: true, pen: 0.75, min: 100, max: 10000, sideMax: 2500 };
const DECKS = [1, 2, 4, 6, 8];

function rules(s) { const r = Object.assign({}, DEFAULTS, s || {});
  r.decks = DECKS.includes(+r.decks) ? +r.decks : DEFAULTS.decks; r.h17 = !!r.h17; r.bjPays = r.bjPays === '6:5' ? '6:5' : '3:2'; r.surrender = r.surrender !== false; r.das = r.das !== false; r.side = r.side !== false;
  r.pen = Math.max(0.5, Math.min(0.85, +r.pen || DEFAULTS.pen)); return r; }

const rankOf = c => c[0], val = c => { const k = c[0]; return k === 'A' ? 11 : 'TJQK'.includes(k) ? 10 : +k; };
const ten = c => 'TJQK'.includes(c[0]);
function total(cards) { let t = 0, aces = 0; for (const c of cards) { t += val(c); if (c[0] === 'A') aces++; } while (t > 21 && aces) { t -= 10; aces--; } return { t, soft: aces > 0 && t <= 21 }; }
const isBJ = cards => cards.length === 2 && total(cards).t === 21;
const hilo = c => { const k = c[0]; return '23456'.includes(k) ? 1 : 'TJQKA'.includes(k) ? -1 : 0; };

// a fresh shoe, shuffled with the given RNG (0..1); sealed with SHA-256(salt + order)
function newShoe(decks, rand, pen) { const cards = [];
  for (let d = 0; d < decks; d++) for (const s of SUITS) for (const k of RANKS) cards.push(k + s);
  for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
  const salt = crypto.randomBytes(12).toString('hex'), hash = crypto.createHash('sha256').update(salt + ':' + cards.join(',')).digest('hex');
  // cut card: deal to about pen of the shoe (a little random so the cut isn't always the same card)
  const n = cards.length, cut = Math.max(n - 52 * decks + 15, Math.min(n - 15, Math.round(n * pen + (rand() - 0.5) * 20)));
  return { decks, cards, pos: 0, cut, salt, hash, id: hash.slice(0, 10), at: Date.now() };
}
const verify = (salt, cards, hash) => crypto.createHash('sha256').update(salt + ':' + cards.join(',')).digest('hex') === hash;

// the 3-card 21+3 hand (player's two + dealer up) and Perfect Pairs
const color = c => 'HD'.includes(c[1]) ? 'r' : 'b';
function perfectPairs(a, b) { if (a[0] !== b[0]) return null; if (a === b || a[1] === b[1]) return { name: 'Perfect pair', x: 25 }; if (color(a) === color(b)) return { name: 'Colored pair', x: 12 }; return { name: 'Mixed pair', x: 6 }; }
function twentyOne3(cs) { const ix = cs.map(c => RANKS.indexOf(c[0])).sort((a, b) => a - b), flush = cs.every(c => c[1] === cs[0][1]), trips = ix[0] === ix[1] && ix[1] === ix[2];
  const run = (ix[0] + 1 === ix[1] && ix[1] + 1 === ix[2]) || (ix[0] === 0 && ix[1] === 11 && ix[2] === 12) /* Q-K-A */;
  if (trips && flush) return { name: 'Suited trips', x: 100 }; if (run && flush) return { name: 'Straight flush', x: 40 }; if (trips) return { name: 'Three of a kind', x: 30 };
  if (run) return { name: 'Straight', x: 10 }; if (flush) return { name: 'Flush', x: 5 }; return null; }

// ---------------------------------------------------------------- a round
// seats: [{bet, pp, t3}] (cents, 1 to 3 seats). Returns a round, or {error}. Cards come off shoe.pos.
function deal(shoe, seats, R) {
  if (!Array.isArray(seats) || seats.length < 1 || seats.length > 3) return { error: 'play 1 to 3 hands' };
  for (const s of seats) { if (!Number.isInteger(s.bet) || s.bet < R.min || s.bet > R.max || s.bet % 25) return { error: `each hand is $${R.min / 100} to $${R.max / 100}` };
    for (const k of ['pp', 't3']) { const v = s[k] || 0; if (v && (!R.side || !Number.isInteger(v) || v < 100 || v > R.sideMax || v % 25)) return { error: R.side ? `side bets are $1 to $${R.sideMax / 100}` : 'side bets are off' }; } }
  if (shoe.cards.length - shoe.pos < 15 + seats.length * 12) return { error: 'shuffle' };
  const take = () => shoe.cards[shoe.pos++];
  const hands = seats.map((s, i) => ({ seat: i, cards: [], bet: s.bet, pp: s.pp || 0, t3: s.t3 || 0, done: false, doubled: false, split: false, aces: false, ins: 0 }));
  const dealer = [];
  for (let r = 0; r < 2; r++) { hands.forEach(h => h.cards.push(take())); dealer.push(take()); }
  const round = { n: hands.length, hands, dealer, cur: 0, phase: 'play', side: [], log: [], shoe: shoe.id, start: shoe.pos - hands.length * 2 - 2 };
  // side bets settle on the deal
  hands.forEach(h => { if (h.pp) { const w = perfectPairs(h.cards[0], h.cards[1]); round.side.push({ seat: h.seat, kind: 'pp', bet: h.pp, win: w ? w.name : null, pay: w ? h.pp * (w.x + 1) : 0 }); }
    if (h.t3) { const w = twentyOne3([h.cards[0], h.cards[1], dealer[0]]); round.side.push({ seat: h.seat, kind: 't3', bet: h.t3, win: w ? w.name : null, pay: w ? h.t3 * (w.x + 1) : 0 }); } });
  if (dealer[0][0] === 'A') round.phase = 'insurance'; // offer insurance / even money first
  else peek(round, R);
  return round;
}
// dealer peeks under a 10 or ace; a dealer blackjack ends the round at once
function peek(round, R) { const d = round.dealer;
  if ((d[0][0] === 'A' || ten(d[0])) && isBJ(d)) { round.dealerBJ = true; round.hands.forEach(h => { h.done = true; }); return finish(round, R, null); }
  round.phase = 'play'; round.cur = -1; return next(round, R, null); }
// move to the next hand that still needs a decision (naturals stand on their own)
function next(round, R, shoe) { for (let i = round.cur + 1; i < round.hands.length; i++) { const h = round.hands[i];
    if (!h.done && h.cards.length === 2 && !h.split && isBJ(h.cards)) { h.done = true; continue; }
    if (!h.done) { round.cur = i; return round; } }
  round.cur = -1; return finish(round, R, shoe); }

// what a move costs before it can be made (cents); null = not allowed now
function cost(round, a, R, extra) { if (!round || round.phase === 'done') return null;
  if (round.phase === 'insurance') { if (a !== 'insure') return null; return (extra || []).reduce((s, on, i) => s + (on && round.hands[i] ? Math.floor(round.hands[i].bet / 2 / 25) * 25 : 0), 0); }
  const h = round.hands[round.cur]; if (!h) return null; const two = h.cards.length === 2;
  if (a === 'hit' || a === 'stand') return h.aces && a === 'hit' ? null : 0;
  if (a === 'double') return two && !h.aces && (!h.split || R.das) ? h.bet : null;
  if (a === 'split') return two && h.cards[0][0] === h.cards[1][0] && !h.aces && round.hands.filter(x => x.seat === h.seat).length < 4 ? h.bet : null; // up to 4 hands a seat; split aces get one card and can't split again
  if (a === 'surrender') return R.surrender && two && !h.split && round.hands.filter(x => x.seat === h.seat).length === 1 && h.cards.length === 2 && !h.acted ? 0 : null;
  return null; }
const can = (round, R) => { if (!round || round.phase !== 'play') return []; return ['hit', 'stand', 'double', 'split', 'surrender'].filter(a => cost(round, a, R) !== null); };

// apply a move (the route has already taken cost() from the balance). Returns the round.
function act(round, shoe, a, R, extra) {
  const take = () => shoe.cards[shoe.pos++];
  if (round.phase === 'insurance') { (extra || []).forEach((on, i) => { const h = round.hands[i]; if (on && h) h.ins = Math.floor(h.bet / 2 / 25) * 25; }); round.log.push({ a: 'insure', on: extra || [] }); return peek(round, R); }
  const h = round.hands[round.cur]; round.log.push({ a, h: round.cur });
  if (a === 'stand') { h.done = true; return next(round, R, shoe); }
  if (a === 'surrender') { h.done = true; h.surrendered = true; return next(round, R, shoe); }
  if (a === 'hit') { h.acted = true; h.cards.push(take()); const t = total(h.cards).t; if (t >= 21) { h.done = true; return next(round, R, shoe); } return round; }
  if (a === 'double') { h.acted = true; h.bet *= 2; h.doubled = true; h.cards.push(take()); h.done = true; return next(round, R, shoe); }
  if (a === 'split') { const aces = h.cards[0][0] === 'A', b = { seat: h.seat, cards: [h.cards.pop()], bet: h.bet, pp: 0, t3: 0, done: false, doubled: false, split: true, aces, ins: 0 };
    h.split = true; h.aces = aces; h.acted = true; round.hands.splice(round.cur + 1, 0, b);
    h.cards.push(take()); b.cards.push(take());
    if (aces) { h.done = true; b.done = true; return next(round, R, shoe); } // split aces: one card each
    if (total(h.cards).t === 21) { h.done = true; return next(round, R, shoe); }
    return round; }
  return round;
}

// dealer plays (unless every hand busted / surrendered / was a natural), then everything is paid
function finish(round, R, shoe) {
  const d = round.dealer, live = round.hands.some(h => !h.surrendered && total(h.cards).t <= 21 && !(h.cards.length === 2 && !h.split && isBJ(h.cards)));
  if (!round.dealerBJ && live && shoe) { for (;;) { const t = total(d); if (t.t > 21 || t.t > 17 || (t.t === 17 && !(t.soft && R.h17))) break; d.push(shoe.cards[shoe.pos++]); } }
  const dt = total(d).t, dBJ = isBJ(d) && !!round.dealerBJ, bjx = R.bjPays === '6:5' ? 1.2 : 1.5;
  let paid = 0, wagered = 0;
  round.hands.forEach(h => { const t = total(h.cards).t, nat = h.cards.length === 2 && !h.split && isBJ(h.cards); wagered += h.bet + h.ins;
    let r, pay = 0;
    if (h.surrendered) { r = 'surrender'; pay = Math.floor(h.bet / 2 / 25) * 25 || Math.floor(h.bet / 2); }
    else if (dBJ) { r = nat ? 'push' : 'lose'; pay = nat ? h.bet : 0; }
    else if (t > 21) { r = 'bust'; }
    else if (nat) { r = 'blackjack'; pay = h.bet + Math.floor(h.bet * bjx); }
    else if (dt > 21 || t > dt) { r = 'win'; pay = h.bet * 2; }
    else if (t === dt) { r = 'push'; pay = h.bet; }
    else r = 'lose';
    if (h.ins) { h.insWon = dBJ; if (dBJ) pay += h.ins * 3; }
    h.result = r; h.pay = pay; paid += pay; });
  round.side.forEach(s => { paid += s.pay; wagered += s.bet; });
  round.phase = 'done'; round.cur = -1; round.paid = paid; round.wagered = wagered; round.dealerTotal = dt; return round;
}

// what the player may see: the hole card stays face down until the dealer turns it
function view(round) { if (!round) return null; const open = round.phase === 'done' || round.dealerBJ;
  const v = JSON.parse(JSON.stringify(round)); if (!open) v.dealer = [v.dealer[0], '??']; delete v.log; return v; }
// Hi-Lo running count of every card the player has seen in this shoe (the hole card counts once it's turned)
function seenCount(shoe, round) { const hole = round && round.phase !== 'done' && !round.dealerBJ ? round.start + holeIndex(round) : -1; let rc = 0;
  for (let i = 0; i < shoe.pos; i++) if (i !== hole) rc += hilo(shoe.cards[i]); return rc; }
// where the dealer's hole card sits in the shoe: deal order is h1 h2 .. d1, h1 h2 .. d2 -> 2n + 1 after the round's first card
function holeIndex(round) { return 2 * (round.n || 1) + 1; }
function shoePub(shoe, round) { return { id: shoe.id, decks: shoe.decks, total: shoe.cards.length, left: shoe.cards.length - shoe.pos, cutLeft: Math.max(0, shoe.cut - shoe.pos), hash: shoe.hash, rc: seenCount(shoe, round) }; }

// basic strategy (multi-deck numbers; tweaked for H17 / no DAS / single deck where it matters) -> 'H','S','D','P','R' (R = surrender)
function strategy(cards, up, R, opts) { opts = opts || {}; const u = val(up), t = total(cards), two = cards.length === 2;
  const canD = two && opts.canDouble !== false, canP = two && opts.canSplit !== false && cards[0][0] === cards[1][0], canR = two && R.surrender && opts.canSurrender !== false;
  if (canR && !t.soft) { if (t.t === 16 && !(canP && cards[0][0] === '8') && [9, 10, 11].includes(u)) return 'R'; if (t.t === 15 && u === 10) return 'R'; if (R.h17 && t.t === 15 && u === 11) return 'R'; if (R.h17 && t.t === 17 && u === 11 && !(canP)) return 'R'; }
  if (canP) { const k = cards[0][0], v = val(cards[0]);
    if (k === 'A' || v === 8) return 'P'; if (v === 10) return 'S'; if (v === 9) return [2, 3, 4, 5, 6, 8, 9].includes(u) ? 'P' : 'S';
    if (v === 7) return u <= 7 ? 'P' : 'H'; if (v === 6) return (u >= 3 && u <= 6) || (u === 2 && R.das) ? 'P' : 'H'; if (v === 5) return canD && u <= 9 ? 'D' : 'H';
    if (v === 4) return R.das && (u === 5 || u === 6) ? 'P' : 'H'; if (v === 2 || v === 3) return u <= 7 && (u >= 4 || R.das) ? 'P' : 'H'; }
  if (t.soft) { const o = t.t - 11; // the other card(s)
    if (t.t >= 20) return 'S'; if (t.t === 19) return canD && u === 6 && R.h17 ? 'D' : 'S';
    if (t.t === 18) { if (canD && u >= 2 && u <= 6) return 'D'; return u >= 9 ? 'H' : 'S'; }
    if (t.t === 17) return canD && u >= 3 && u <= 6 ? 'D' : 'H'; if (o === 5 || o === 4) return canD && u >= 4 && u <= 6 ? 'D' : 'H'; return canD && u >= 5 && u <= 6 ? 'D' : 'H'; }
  const n = t.t; if (n >= 17) return 'S'; if (n >= 13) return u <= 6 ? 'S' : 'H'; if (n === 12) return u >= 4 && u <= 6 ? 'S' : 'H';
  if (n === 11) return canD && (u <= 10 || R.h17 || R.decks <= 2) ? 'D' : 'H'; if (n === 10) return canD && u <= 9 ? 'D' : 'H'; if (n === 9) return canD && (u >= 3 && u <= 6 || (u === 2 && R.decks <= 2)) ? 'D' : 'H'; return 'H'; }

module.exports = { DEFAULTS, DECKS, rules, newShoe, verify, deal, act, cost, can, finish, view, shoePub, total, isBJ, strategy, perfectPairs, twentyOne3, hilo, holeIndex };
