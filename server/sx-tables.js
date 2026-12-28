'use strict';
// GAMEDAY CARDS TABLES (Dec 27 2026, Steve: "Build me games of poker and a black jack using games and prop bets... Multi player with wager"). Five games
// where the cards are real game lines (sx-deck.js) and a card counts only when its real game makes it hit. Same pattern as the hold'em tables: in memory
// + casino_gstate (player 0, 'sxt:CODE') after every change, one lock per table, a 1 s ticker, clients poll {a:'state', v}.
//   gameday, stud, draw, squares -> players against each other: antes, bet-or-check rounds, one pot | line21 -> each player against the house
// PLAY MONEY ONLY. Bets leave the wallet when they are made. What the table owes is written to tb.payq first and paid from there, so a restart still pays it.
const D = require('./sx-deck'), PK = require('./sx-poker'), X = require('./sx-espn'), { dayOf, DEMO } = require('./sx-feed');

const SEATS = 8, IDLE_MS = 2 * 3600e3, RESUME_MS = 90e3, LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', STAKES = { low: 100, mid: 500, high: 2500 };
const NAMES = { gameday: "Gameday Hold'em", stud: 'Parlay Stud', squares: 'Scoreboard Poker', line21: 'Line 21', draw: 'Draw Duel' };
const PLAY_ONLY = 'Gameday Cards is play money only for now';
const WIN = tb => tb.demo ? 20e3 : 180e3, MORE = tb => tb.demo ? 10e3 : 60e3, READ = tb => tb.demo ? 2000 : 30e3;
const ENDS = { nfl: [1, 2, 3, 4], ncaaf: [1, 2, 3, 4], nba: [1, 2, 3, 4], ncaab: [1, 2], nhl: [1, 2, 3], mlb: [3, 6, 9], demo: [1, 2, 3, 4] }; // the period that ends each scoring part
const partName = (lg, k) => lg === 'ncaab' ? (k === 1 ? 'Halftime' : 'Final') : 'After ' + (lg === 'nhl' ? 'period ' : lg === 'mlb' ? 'inning ' : 'quarter ') + ENDS[lg][k - 1];
const fmt = c => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
const names = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const kOf = c => c.lg + '|' + c.gid;

function makeSx({ db, rand, feed, now }) {
  const T = new Map(), locks = new Map(), busy = new Set(), born = now(); let resumed = false;
  const lock = (code, fn) => { const prev = locks.get(code) || Promise.resolve(); const next = prev.then(fn, fn); locks.set(code, next.catch(() => {})); return next; };
  const clean = c => String(c || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
  async function load(code) { code = clean(code); if (!code) return null; if (T.has(code)) return T.get(code); const st = await db.getGst(0, 'sxt:' + code); if (T.has(code)) return T.get(code); if (st && st.code) { T.set(code, st); return st; } return null; }
  async function save(tb) { tb.ver = (tb.ver || 0) + 1; tb.at = now(); await db.setGst(0, 'sxt:' + tb.code, tb); }
  // the list of tables that are not finished, so a restarted server finds them without anyone opening the page
  const openList = (code, on) => lock('#open', async () => { const o = (await db.getGst(0, 'sx:open')) || {}, L = (o.codes || []).filter(c => c !== code); if (on) L.push(code); await db.setGst(0, 'sx:open', { codes: L.slice(-500) }); });
  const mineList = (pid, code, on) => lock('#' + pid, async () => { const o = (await db.getGst(pid, 'sx:mine')) || {}, L = (o.codes || []).filter(c => c !== code); if (on) L.unshift(code); await db.setGst(pid, 'sx:mine', { codes: L.slice(0, 20) }); });
  const seatOf = (tb, pid) => tb.seats.findIndex(s => s && s.pid === pid), all = tb => tb.seats.map((s, i) => i).filter(i => tb.seats[i]);
  const dealt = tb => all(tb).filter(i => tb.seats[i].cards && !tb.seats[i].out), live = tb => dealt(tb).filter(i => !tb.seats[i].folded), actors = tb => live(tb).filter(i => !tb.seats[i].allin);
  const potOf = tb => all(tb).reduce((a, i) => a + tb.seats[i].put, 0), is21 = tb => tb.game === 'line21';
  function note(tb, s) { tb.feed.push({ at: now(), s }); if (tb.feed.length > 14) tb.feed.shift(); }
  const seatNew = (p, t) => ({ pid: p.id, name: String(p.name || 'Player').slice(0, 16), t, cards: null, folded: false, out: false, put: 0, won: 0, acted: null, allin: false, show: false, l21: null });

  // ---- games
  const slateOf = async tb => tb.demo ? feed.demoSlate(tb.code, tb.t0 == null ? now() : tb.t0) : [].concat(...await Promise.all(tb.lgs.map(lg => feed.slate(lg, tb.day)))).map(g => Object.assign({}, g, { day: tb.day }));
  const small = g => { const side = x => ({ abbr: x.abbr, name: x.name, short: x.short, score: x.score, ls: x.ls }); return { lg: g.lg, id: g.id, start: g.start, state: g.state, done: g.done, off: g.off, period: g.period, clock: g.clock, home: side(g.home), away: side(g.away) }; };
  const keep = (tb, games, cards) => { const want = new Set(cards.map(kOf)); for (const g of games) { const k = g.lg + '|' + g.id; if (want.has(k)) tb.games[k] = small(g); } };
  const cardsOf = tb => tb.game === 'squares' ? [] : [].concat(tb.board, tb.dealer || [], ...all(tb).map(i => tb.seats[i].cards || []));

  // ---- opening a table
  async function create(p, b, t) { const game = String(b.game || ''); if (!NAMES[game]) return { error: 'Pick a game' }; const stake = STAKES[b.stake] ? b.stake : 'low';
    const demo = Array.isArray(b.lgs) && b.lgs.includes('demo'), lgs = demo ? ['demo'] : [...new Set(Array.isArray(b.lgs) ? b.lgs : [])].filter(l => X.LG[l]); if (!lgs.length) return { error: 'Pick at least one sport' };
    const today = dayOf(now()), day = !demo && b.day === dayOf(now() + 864e5) ? b.day : today;
    let code; for (let i = 0; i < 50; i++) { code = Array.from({ length: 5 }, () => LETTERS[Math.floor(rand() * LETTERS.length)]).join(''); if (!(await load(code))) break; }
    const tb = { code, game, stake, demo, lgs, day, host: p.id, seats: Array(SEATS).fill(null), phase: 'open', board: [], dealer: null, deck: null, games: {}, round: null, stage: 0, draw: null, part: 0, gkey: null, closeAt: 0, t0: demo && game === 'line21' ? now() : null, result: null, payq: [], feed: [], ver: 0, readAt: 0, created: now() };
    const L = await slateOf(tb);
    if (game === 'squares') { const g = L.find(x => x.id === String(b.gid || (demo ? 'demo-0' : ''))); if (!g) return { error: 'Pick a game to play on' }; if (g.state !== 'pre' || g.off || g.start <= now()) return { error: 'That game already started. Pick another one' }; tb.gkey = g.lg + '|' + g.id; tb.lgs = [g.lg]; tb.games[tb.gkey] = small(g); }
    else if (L.filter(g => D.usable(g, now())).length < 2) return { error: 'Not enough games with lines on that day' };
    if (game === 'line21') { const deck = D.buildDeck(L, rand, now()); if (deck.error) return deck; const d = D.shuffle(deck.slice(), rand); tb.dealer = []; while (D.bjTotal(tb.dealer) < 17) tb.dealer.push(d.pop());
      const mine = new Set(tb.dealer.map(c => c.id)); tb.deck = deck.filter(c => !mine.has(c.id)); keep(tb, L, deck); tb.closeAt = Math.min(...tb.dealer.map(c => c.start)); }
    tb.seats[0] = seatNew(p, t); note(tb, tb.seats[0].name + ' opened the table'); await openList(code, true); await save(tb); T.set(code, tb); await mineList(p.id, code, true); return { tb }; }

  async function sit(tb, p, t) { const at = seatOf(tb, p.id); if (at >= 0) return {}; if (tb.phase !== 'open') return { error: 'This game already started' }; const i = tb.seats.findIndex(s => !s); if (i < 0) return { error: 'The table is full (8 players)' };
    if (!all(tb).length) tb.host = p.id; tb.seats[i] = seatNew(p, t); note(tb, tb.seats[i].name + ' sat down'); await mineList(p.id, tb.code, true); return {}; }

  // money out of a wallet and into the pot
  async function take(tb, i, amt, kind) { const s = tb.seats[i]; if (amt <= 0) return true; const q = await db.add(s.t, { balance: -amt }); if (!q) return false; s.put += amt; await db.log(s.pid, kind, amt, q.balance, { table: tb.code }); return true; }

  async function start(tb) { if (is21(tb)) return { error: 'No need to start. Pick your cards and lock in' }; if (tb.phase !== 'open') return { error: 'This game already started' }; if (all(tb).length < 2) return { error: 'You need at least 2 players' };
    if (tb.demo) tb.t0 = now(); const L = await slateOf(tb), undo = e => { if (tb.demo) tb.t0 = null; return { error: e }; }; let stock = null;
    if (tb.game === 'squares') { const g = L.find(x => x.lg + '|' + x.id === tb.gkey); if (!g) return undo('We cannot read that game right now. Try again'); if (g.state !== 'pre' || g.off || g.start <= now()) return undo('That game already started. Open a new table'); tb.games[tb.gkey] = small(g);
      stock = D.shuffle([].concat(...['S', 'H', 'D', 'C'].map(s => Object.keys(D.P).map(r => ({ r: +r, s, st: 'hit', plain: true })))), rand); }
    else { stock = D.buildDeck(L, rand, now()); if (stock.error) return undo(stock.error); D.shuffle(stock, rand); }
    const ante = STAKES[tb.stake], paid = []; for (const i of all(tb)) { if (await take(tb, i, ante, 'sx-ante')) paid.push(i); else tb.seats[i].out = true; }
    if (paid.length < 2) { for (const i of all(tb)) { const s = tb.seats[i]; s.out = false; if (s.put) { const q = await db.add(s.t, { balance: s.put }); if (q) await db.log(s.pid, 'sx-refund', s.put, q.balance, { table: tb.code }); s.put = 0; } } return undo('At least 2 players need ' + fmt(ante) + ' for the ante'); }
    all(tb).filter(i => tb.seats[i].out).forEach(i => note(tb, tb.seats[i].name + ' could not pay the ante and sits out'));
    const n = { gameday: 2, squares: 2, stud: 5, draw: 5 }[tb.game]; for (const i of paid) tb.seats[i].cards = stock.splice(0, n); if (tb.game === 'gameday') tb.board = stock.splice(0, 5);
    tb.phase = 'play'; tb.readAt = now(); keep(tb, L, cardsOf(tb)); note(tb, 'Cards are out. Everyone paid ' + fmt(ante));
    if (tb.game === 'draw') { tb.deck = stock; for (const g of L) if (stock.some(c => kOf(c) === g.lg + '|' + g.id)) tb.games[g.lg + '|' + g.id] = small(g); tb.draw = { open: true, deadline: now() + WIN(tb), done: [] }; }
    advance(tb); return {}; }

  // ---- bet or check
  function openRound(tb, name, x) { tb.stage++; tb.round = { n: tb.stage, name, bet: STAKES[tb.stake] * x, open: true, deadline: now() + WIN(tb), better: null }; tb.seats.forEach(s => { if (s) s.acted = null; }); note(tb, name + ': check or bet ' + fmt(tb.round.bet)); }
  function closeRound(tb) { const R = tb.round; if (!R || !R.open) return; R.open = false; R.deadline = 0; if (R.better == null) note(tb, 'No bets'); for (const i of live(tb)) if (tb.seats[i].leaving && live(tb).length > 1) tb.seats[i].folded = true; }
  const waitingOn = tb => tb.round && tb.round.open ? actors(tb).filter(i => !tb.seats[i].acted) : [];
  async function move(tb, i, a) { const s = tb.seats[i], R = tb.round; if (!R || !R.open || s.folded || !s.cards || s.out) return { error: 'There is no bet to answer right now' }; if (s.allin) return { error: 'You are all in' };
    if (a === 'check') { if (R.better != null) return { error: 'Someone bet. Call or fold' }; s.acted = 'check'; note(tb, s.name + ' checked'); }
    else if (a === 'bet') { if (R.better != null) return { error: 'Someone already bet. Call or fold' }; if (!(await take(tb, i, R.bet, 'sx-bet'))) return { error: 'Not enough credit for that bet', code: 402 };
      R.better = i; tb.seats.forEach(x => { if (x) x.acted = null; }); s.acted = 'bet'; R.deadline = Math.max(R.deadline, now() + MORE(tb)); note(tb, s.name + ' bet ' + fmt(R.bet)); }
    else { if (R.better == null) return { error: 'Nobody has bet yet. Check or bet' }; if (s.acted) return { error: 'You are already in for this round' };
      if (a === 'fold') { s.acted = 'fold'; s.folded = true; note(tb, s.name + ' folded'); }
      else { if (await take(tb, i, R.bet, 'sx-bet')) { s.acted = 'call'; note(tb, s.name + ' called'); } // cannot cover it: all in with what is there
        else { const p = await db.get(s.t), amt = Math.min(R.bet, Math.max(0, (p && p.balance) || 0)); if (!(await take(tb, i, amt, 'sx-bet'))) return { error: 'Your balance just changed. Try again', code: 409 }; s.acted = 'call'; s.allin = amt < R.bet; note(tb, s.name + (s.allin ? ' is all in' + (amt ? ' with ' + fmt(amt) : '') : ' called')); } } }
    advance(tb); return {}; }

  // ---- moving the game on (no waiting on anything outside in here)
  const undecided = cs => cs.filter(c => !c.st).length;
  const pending = tb => tb.game === 'squares' ? ENDS[tb.lgs[0]].length - tb.part : undecided([].concat(tb.board, ...live(tb).map(i => tb.seats[i].cards)));
  function nextRound(tb) { const n = tb.stage; if (tb.game === 'gameday') { const k = 5 - undecided(tb.board); return n === 0 ? ['First bet', 2] : n === 1 && k >= 3 ? ['The flop', 2] : n === 2 && k >= 4 ? ['The turn', 4] : null; }
    if (tb.game === 'stud') { const cs = [].concat(...live(tb).map(i => tb.seats[i].cards)), k = (cs.length - undecided(cs)) / cs.length; return n === 0 ? ['First bet', 2] : n === 1 && k >= 0.4 ? ['Second bet', 2] : n === 2 && k >= 0.75 ? ['Last bet', 4] : null; }
    if (tb.game === 'draw') return n === 0 ? ['The bet', 2] : null;
    const lg = tb.lgs[0], parts = ENDS[lg].length; return n === 0 ? ['First bet', 2] : n < parts && tb.part >= n ? [partName(lg, n), n === parts - 1 ? 4 : 2] : null; }
  function advance(tb) { if (tb.phase !== 'play') return; if (is21(tb)) return pay21(tb);
    for (let guard = 0; guard < 12; guard++) { if (live(tb).length === 1) { closeRound(tb); return finish(tb, true); }
      if (tb.round && tb.round.open) { if (waitingOn(tb).length) return; closeRound(tb); continue; }
      if (tb.draw && tb.draw.open) { if (live(tb).some(i => !tb.draw.done.includes(i))) return; closeDraw(tb); }
      if (tb.stage && !pending(tb)) return finish(tb); // every card is in: straight to the showdown, a round not opened yet is skipped
      const r = nextRound(tb); if (!r) return; if (tb.stage && actors(tb).length < 2) { tb.stage++; continue; } // nobody left who can bet against someone
      openRound(tb, r[0], r[1]); } }
  function closeDraw(tb) { tb.draw.open = false; tb.draw.deadline = 0; tb.deck = null; const want = new Set(cardsOf(tb).map(kOf)); for (const k of Object.keys(tb.games)) if (!want.has(k)) delete tb.games[k]; }

  const madeOf = (tb, i) => PK.bestOf(tb.seats[i].cards.concat(tb.board).filter(c => c.st === 'hit'));
  function owe(tb, i, amt, text, kind) { const s = tb.seats[i]; s.won = amt; tb.payq.push({ pid: s.pid, t: s.t, amt, put: s.put, text, kind: kind || 'sx-win' }); }
  function done(tb, text, winners) { tb.phase = 'done'; tb.deck = null; if (tb.round) tb.round.open = false; if (tb.draw) tb.draw.open = false; tb.result = { winners: winners || [], text }; note(tb, text); }
  // the pot, in layers: a player can only win from each other player as much as he put in himself
  function finish(tb, alone) { const L = live(tb), puts = tb.seats.map(s => (s && s.put) || 0), got = {}, made = {}, real = new Set(); let pots = [];
    if (alone) pots = [{ amt: potOf(tb), who: L, own: 0 }];
    else { let prev = 0; for (const lv of [...new Set(puts.filter(Boolean))].sort((a, b) => a - b)) { const amt = puts.reduce((a, p) => a + Math.max(0, Math.min(p, lv) - prev), 0), who = L.filter(i => puts[i] >= lv); if (who.length) pots.push({ amt, who, own: lv - prev }); else pots[pots.length - 1].amt += amt; prev = lv; }
      for (const i of L) { made[i] = madeOf(tb, i); tb.seats[i].show = true; } }
    for (const p of pots) { let win = p.who; if (!alone) { const top = p.who.reduce((a, i) => !a || PK.cmp(made[i].rank, a) > 0 ? made[i].rank : a, null); win = p.who.filter(i => PK.cmp(made[i].rank, top) === 0); }
      const share = Math.floor(p.amt / win.length); win.forEach((i, k) => { if (p.who.length > 1 || p.amt > p.own) real.add(i); got[i] = (got[i] || 0) + share + (k ? 0 : p.amt - share * win.length); }); }
    for (const i of dealt(tb)) { const s = tb.seats[i], net = (got[i] || 0) - s.put; owe(tb, i, got[i] || 0, `table ${tb.code}: ${made[i] ? made[i].name : s.folded ? 'folded' : 'everyone else folded'} (${net < 0 ? '-' : '+'}${fmt(Math.abs(net))})`); }
    // money nobody matched goes back to the one who bet it: that alone does not make him a winner
    const W = Object.keys(got).filter(i => real.has(+i)).map(i => ({ seat: +i, amt: got[i], hand: made[i] ? made[i].name : 'Everyone else folded' })), nm = w => tb.seats[w.seat].name, same = !alone && W.length > 1 && W.every(w => PK.cmp(made[w.seat].rank, made[W[0].seat].rank) === 0);
    done(tb, alone ? `${nm(W[0])} wins ${fmt(W[0].amt)}. Everyone else folded` : same ? `${names(W.map(nm))} split ${fmt(W.reduce((a, w) => a + w.amt, 0))} (${W[0].hand})` : W.map(w => `${nm(w)} wins ${fmt(w.amt)} (${w.hand})`).join('. '), W); }
  function callOff(tb) { for (const i of dealt(tb)) owe(tb, i, tb.seats[i].put, `table ${tb.code}: no game, money back`, 'sx-refund'); done(tb, 'No game. Everyone gets their money back'); }

  // Line 21: each hand pays when all its cards and all the dealer's cards are in
  const score = cs => { const h = cs.filter(c => c.st === 'hit'), total = D.bjTotal(h); return { total, bust: total > 21, n: h.length }; };
  function pay21(tb) { const L = dealt(tb).filter(i => tb.seats[i].l21); if (!L.length) return done(tb, 'No hands were played');
    if (!undecided(tb.dealer)) { const d = score(tb.dealer); for (const i of L) { const s = tb.seats[i], h = s.l21; if (h.result || undecided(s.cards)) continue; const m = score(s.cards), w = h.wager;
        h.result = m.bust ? 'lose' : m.total === 21 && d.total !== 21 && m.n >= 2 ? '21' : d.bust || m.total > d.total ? 'win' : m.total === d.total ? 'push' : 'lose';
        const back = { '21': w + Math.floor(w * 3 / 2), win: 2 * w, push: w, lose: 0 }[h.result]; owe(tb, i, back, `table ${tb.code}: ${m.bust ? 'over 21' : m.total} against ${d.bust ? 'over 21' : d.total}, ${h.result === '21' ? 'pays 3 to 2' : h.result}`);
        note(tb, s.name + (h.result === 'push' ? ' ties the dealer and gets ' + fmt(w) + ' back' : h.result === 'lose' ? ' loses ' + fmt(w) : ' wins ' + fmt(back - w))); } }
    if (L.every(i => tb.seats[i].l21.result)) { const d = score(tb.dealer), W = L.filter(i => ['win', '21'].includes(tb.seats[i].l21.result)).map(i => ({ seat: i, amt: tb.seats[i].won, hand: String(score(tb.seats[i].cards).total) }));
      done(tb, `Dealer ${d.bust ? 'went over with ' + d.total : 'has ' + d.total}. ` + (W.length ? names(W.map(w => tb.seats[w.seat].name)) + (W.length > 1 ? ' win' : ' wins') : L.some(i => tb.seats[i].l21.result === 'push') ? 'Nobody beat it' : 'The house wins'), W); } }
  async function pick(tb, i, b, t) { const s = tb.seats[i]; if (!is21(tb)) return { error: 'Not in this game' }; if (tb.phase !== 'open') return { error: 'This table is closed to new hands' }; if (s.l21) return { error: 'You are locked in' };
    const ids = [...new Set((Array.isArray(b.cards) ? b.cards : []).map(String))], cs = ids.map(id => tb.deck.find(c => c.id === id)); if (ids.length < 2 || ids.length > 5) return { error: 'Pick 2 to 5 cards' };
    if (cs.some(c => !c)) return { error: 'One of those cards is not in the deck' }; if (cs.some(c => c.start <= now())) return { error: 'One of those games already started. Pick another card' }; if (D.bjTotal(cs) > 31) return { error: 'Your cards can add up to 31 at most' };
    const ante = STAKES[tb.stake], w = +b.wager > 0 && +b.wager <= 10 ? +b.wager * ante : +b.wager; if (!Number.isInteger(w) || w < ante || w > ante * 10 || w % ante) return { error: `Wager ${fmt(ante)} to ${fmt(ante * 10)}, in steps of ${fmt(ante)}` };
    const q = await db.add(t, { balance: -w, bet: w, spins: 1 }); if (!q) return { error: 'Not enough credit for that wager', code: 402 }; await db.log(s.pid, 'sx-bet', w, q.balance, { table: tb.code });
    s.put = w; s.cards = cs.map(c => Object.assign({}, c)); s.l21 = { wager: w, result: null }; note(tb, `${s.name} locked in ${cs.length} cards for ${fmt(w)}`); return {}; }

  function trade(tb, i, b) { const s = tb.seats[i], W = tb.draw; if (!W || !W.open || !s.cards || s.folded || s.out) return { error: 'You cannot trade cards now' }; if (W.done.includes(i)) return { error: 'You already traded' };
    const ids = [...new Set((Array.isArray(b.discard) ? b.discard : []).map(String))]; if (ids.length > 3) return { error: 'You can trade 3 cards at most' }; if (ids.some(id => !s.cards.find(c => c.id === id))) return { error: 'That card is not in your hand' };
    const fresh = tb.deck.filter(c => c.start > now()).slice(0, ids.length); if (fresh.length < ids.length) return { error: 'Not enough new cards left. Trade fewer' };
    const old = s.cards.filter(c => ids.includes(c.id)); tb.deck = tb.deck.filter(c => !fresh.includes(c)).concat(D.shuffle(old, rand)); s.cards = s.cards.filter(c => !ids.includes(c.id)).concat(fresh); // traded cards go to the bottom for the players after him
    W.done.push(i); note(tb, s.name + (ids.length ? ' traded ' + ids.length + (ids.length > 1 ? ' cards' : ' card') : ' kept all 5')); advance(tb); return {}; }

  async function leave(tb, i) { const s = tb.seats[i], p = s.pid;
    if (tb.phase === 'open' && !s.l21) { tb.seats[i] = null; note(tb, s.name + ' left'); if (tb.host === p) { const h = tb.seats.find(Boolean); if (h) tb.host = h.pid; } await mineList(p, tb.code, false); return {}; }
    if (tb.phase !== 'play' || is21(tb) || s.folded || s.out) return {}; // a locked Line 21 hand rides to the end and pays the wallet
    if (tb.round && tb.round.open && (s.acted === 'bet' || s.acted === 'call')) { s.leaving = true; note(tb, s.name + ' is leaving after this round'); return {}; } // his money is in this round already
    s.folded = true; s.acted = 'fold'; note(tb, s.name + ' left and folded'); advance(tb); return {}; }

  // ---- the clock. true when something changed
  function tick(tb) { const n = now(), v = JSON.stringify([tb.phase, tb.stage, tb.round, tb.draw]);
    if (tb.phase === 'open' && is21(tb) && n >= tb.closeAt) { tb.phase = 'play'; tb.deck = null; tb.readAt = 0; all(tb).forEach(i => { if (!tb.seats[i].l21) tb.seats[i].out = true; }); const want = new Set(cardsOf(tb).map(kOf)); for (const k of Object.keys(tb.games)) if (!want.has(k)) delete tb.games[k]; note(tb, 'The first dealer game started. No more hands'); }
    if (tb.phase !== 'play') return false;
    if (tb.round && tb.round.open && n >= tb.round.deadline) { if (tb.round.better != null) for (const i of waitingOn(tb)) { tb.seats[i].folded = true; tb.seats[i].acted = 'fold'; note(tb, tb.seats[i].name + ' ran out of time and folded'); } closeRound(tb); }
    if (tb.draw && tb.draw.open && n >= tb.draw.deadline) closeDraw(tb);
    advance(tb); return v !== JSON.stringify([tb.phase, tb.stage, tb.round, tb.draw]); }

  // ---- real scores. A locked Line 21 hand follows its games while the table is still open
  const playing = tb => tb.phase === 'play' || (tb.phase === 'open' && is21(tb));
  function dealParts(tb) { const g = tb.games[tb.gkey], E = ENDS[g.lg]; if (g.off && g.state === 'post' || !g.done && now() > g.start + D.VOID_MS) { callOff(tb); return true; } let moved = false;
    for (let k = tb.part; k < E.length; k++) { const last = k === E.length - 1, ls = [g.home.ls || [], g.away.ls || []], add = a => a.slice(0, E[k]).reduce((x, y) => x + y, 0); if (last ? !g.done || g.home.score == null || g.away.score == null : g.done ? !ls[0].length || !ls[1].length : !(g.period > E[k] && ls[0].length >= E[k] && ls[1].length >= E[k])) break;
      const h = last ? g.home.score : add(ls[0]), a = last ? g.away.score : add(ls[1]), r = v => { const d = v % 10; return d === 0 ? 10 : d === 1 ? 14 : d; }; tb.part = k + 1; moved = true;
      tb.board.push({ r: r(h), s: k % 2 ? 'H' : 'S', st: 'hit', part: k + 1, from: 'home' }, { r: r(a), s: k % 2 ? 'C' : 'D', st: 'hit', part: k + 1, from: 'away' }); note(tb, `${last ? 'Final' : partName(g.lg, k + 1)}: ${g.away.abbr} ${a}, ${g.home.abbr} ${h}. Two new cards`); }
    if (g.done && tb.part < E.length && now() > g.start + D.VOID_MS) { callOff(tb); return true; } return moved; }
  function absorb(tb, fresh) { if (!playing(tb)) return false; let ch = false; // fresh: [game...] just read
    for (const g of fresh) { const k = g.lg + '|' + g.id; if (!tb.games[k]) continue; const x = small(g); if (JSON.stringify(x) !== JSON.stringify(tb.games[k])) { tb.games[k] = x; ch = true; } }
    if (tb.game === 'squares') ch = dealParts(tb) || ch; else for (const c of cardsOf(tb)) if (!c.st) { const st = D.settle(c, tb.games[kOf(c)], now()); if (st) { c.st = st; ch = true; } }
    if (tb.phase === 'play') advance(tb); return ch; }
  async function readGames(tb) { if (tb.demo) return feed.demoSlate(tb.code, tb.t0); const n = now(), keys = new Set(tb.game === 'squares' ? [tb.gkey] : cardsOf(tb).filter(c => !c.st).map(kOf)), out = [];
    await Promise.all([...keys].map(async k => { const g = tb.games[k], id = k.slice(k.indexOf('|') + 1), lg = k.slice(0, k.indexOf('|')); if (g && g.start > n) return; try { const x = await feed.game(lg, id, tb.day); if (x) out.push(x); } catch (e) { console.error('sx feed', e.message); } })); return out; }

  // ---- paying out what tb.payq says, one at a time, saved after each one
  async function flush(tb) { while (tb.payq.length) { const q = tb.payq[0]; let p = null;
      if (q.amt > 0) { const d = is21(tb) ? { balance: q.amt, won: q.amt } : { balance: q.amt }; p = await db.add(q.t, d) || await db.addById(q.pid, d); }
      tb.payq.shift(); await save(tb);
      try { if (p) await db.log(q.pid, q.kind, q.amt, p.balance, { table: tb.code }); else p = await db.getById(q.pid); if (is21(tb)) await db.gameAdd('sx-line21', { bet: q.put, won: q.amt, spins: 1 });
        await db.spinAdd({ player_id: q.pid, game: 'sx-' + tb.game, mode: 'play', bet: q.put, won: q.amt, gain: 0, bonus: q.text, balance_after: p ? p.balance : 0 }); } catch (e) { console.error('sx log', e.message); } }
    if (tb.phase === 'done' && !tb.closed) { tb.closed = true; await openList(tb.code, false); await save(tb); } }
  const commit = async tb => { await save(tb); await flush(tb).catch(e => console.error('sx pay', e.message)); }; // a payout that fails stays in tb.payq and the ticker tries again

  // ---- what a player sees. Private cards of the others are { hidden: true } until the showdown, and nothing else on the screen gives them away
  const seen = (tb, i, me) => { const s = tb.seats[i]; if (!s.cards) return []; const open = i === me || s.show || is21(tb); return s.cards.map((c, k) => open || (tb.game === 'stud' && k >= 2) ? c : { hidden: true }); };
  const cv = c => c.hidden || c.part || c.plain ? c : Object.assign({}, c, { st: c.st || null });
  function can(tb, me) { const s = me >= 0 ? tb.seats[me] : null, R = tb.round, on = !!(R && R.open && s && s.cards && !s.out && !s.folded && !s.allin && !s.acted); return { toCall: on && R.better != null ? R.bet : 0, canCheck: on && R.better == null, canBet: on && R.better == null, canCall: on && R.better != null, canFold: on && R.better != null }; }
  function nextText(tb, me) { if (tb.phase === 'done') return tb.result.text; const nm = i => tb.seats[i].name, s = me >= 0 ? tb.seats[me] : null, host = seatOf(tb, tb.host);
    if (is21(tb)) { if (tb.phase === 'open') return !s ? 'Sit down to play' : s.l21 ? 'You are locked in. Waiting for the games' : 'Pick 2 to 5 cards and lock in before the first dealer game starts'; const n = undecided(cardsOf(tb)); return `Waiting on the games. ${n} ${n === 1 ? 'card' : 'cards'} to go`; }
    if (tb.phase === 'open') return all(tb).length < 2 ? 'Waiting for one more player' : me >= 0 && me === host ? 'Press START when everyone is in' : host >= 0 ? `Waiting for ${nm(host)} to press START` : 'Waiting for the host';
    if (tb.draw && tb.draw.open) { if (s && live(tb).includes(me) && !tb.draw.done.includes(me)) return 'Trade up to 3 cards, or keep all 5'; return 'Waiting for ' + names(live(tb).filter(i => !tb.draw.done.includes(i)).map(nm)) + ' to trade'; }
    if (tb.round && tb.round.open) { const c = can(tb, me); return c.canCall ? `Call ${fmt(c.toCall)} or fold` : c.canCheck ? `Check or bet ${fmt(tb.round.bet)}` : 'Waiting for ' + names(waitingOn(tb).map(nm)); }
    if (tb.game === 'squares') { const g = tb.games[tb.gkey], k = tb.part + 1, E = ENDS[g.lg]; return g.state === 'pre' ? `Waiting for ${g.away.abbr} @ ${g.home.abbr} to start` : k >= E.length ? 'Waiting for the final score' : 'Next two cards: ' + partName(g.lg, k).toLowerCase(); }
    const b = 5 - undecided(tb.board), left = pending(tb); if (tb.game === 'gameday' && tb.stage < 3) return `Waiting on the games. ${b} of 5 board cards are in`; return `Waiting on the games. ${left} ${left === 1 ? 'card' : 'cards'} to go`; }
  function view(tb, p) { const me = seatOf(tb, p.id), R = tb.round, n = now(), l21 = is21(tb), deck = l21 && tb.phase === 'open' ? tb.deck.filter(c => c.start > n) : [], left = x => x.open ? Math.max(0, x.deadline - n) : 0;
    const seats = tb.seats.map((s, i) => { if (!s) return null; const h = s.l21 && score(s.cards), b = !l21 && s.cards && (i === me || s.show) ? madeOf(tb, i) : null;
      return { name: s.name, me: i === me, folded: s.folded, out: s.out, put: s.put, won: s.won, acted: s.acted, allin: s.allin, cards: seen(tb, i, me).map(cv), best: b ? { name: b.name } : null, l21: h ? { wager: s.l21.wager, total: h.total, bust: h.bust, result: s.l21.result, locked: true } : null }; });
    const want = new Set([].concat(tb.game === 'squares' ? [] : tb.board, tb.dealer || [], deck, ...seats.map(s => s ? s.cards : [])).filter(c => c.gid).map(kOf)); if (tb.gkey) want.add(tb.gkey);
    const games = {}; for (const k of want) { const g = tb.games[k]; if (g) games[k] = { home: g.home.abbr, away: g.away.abbr, homeName: g.home.name, awayName: g.away.name, hs: g.home.score, as: g.away.score, state: g.state, period: g.period, clock: g.clock, start: g.start, done: g.done }; }
    const d = tb.dealer && score(tb.dealer);
    return { code: tb.code, ver: tb.ver, game: tb.game, name: NAMES[tb.game], stake: { key: tb.stake, ante: STAKES[tb.stake] }, demo: tb.demo, lgs: tb.lgs, day: tb.day, phase: tb.phase, host: tb.host === p.id, you: me, now: n, closes: l21 && tb.phase === 'open' ? Math.max(0, tb.closeAt - n) : 0, pot: potOf(tb),
      round: R ? Object.assign({ n: R.n, name: R.name, bet: R.bet, open: R.open, left: left(R) }, can(tb, me)) : null, draw: tb.draw ? { open: tb.draw.open, left: left(tb.draw), max: 3, done: me >= 0 && tb.draw.done.includes(me) } : null,
      board: tb.board.map(cv), dealer: d ? { cards: tb.dealer.map(cv), total: d.total, bust: d.bust } : null, deck: deck.map(cv), seats, result: tb.result, feed: tb.feed.slice(-8), games, next: nextText(tb, me) }; }

  async function slate(b) { const n = now(), days = [dayOf(n), dayOf(n + 864e5)], day = days.includes(b.day) ? b.day : days[0], lgs = X.LGS.concat('demo'), want = Array.isArray(b.lgs) && b.lgs.length ? b.lgs : lgs;
    const rows = await Promise.all(lgs.map(async lg => ({ lg, games: (await feed.slate(lg, day)).filter(D.model) }))), open = g => D.usable(g, n);
    return { leagues: rows.map(r => ({ lg: r.lg, name: r.lg === 'demo' ? DEMO : X.LG[r.lg].name, games: r.games.length, open: r.games.filter(open).length })), day, days, games: [].concat(...rows.filter(r => want.includes(r.lg)).map(r => r.games)).sort((a, c) => open(c) - open(a) || a.start - c.start) }; }
  async function mine(p) { const o = (await db.getGst(p.id, 'sx:mine')) || {}, out = []; for (const code of o.codes || []) { let tb = T.get(code) || await db.getGst(0, 'sxt:' + code); if (!tb) continue; if (tb.phase !== 'done') tb = await load(code) || tb; const i = seatOf(tb, p.id), s = tb.seats[i];
      out.push({ code, game: tb.game, name: NAMES[tb.game], phase: tb.phase, players: all(tb).length, pot: potOf(tb), you: { in: !!s && !s.out, folded: !!s && s.folded }, next: nextText(tb, i) }); } return { tables: out }; }

  // ---- once a second: clocks, then scores (read outside the lock so a slow feed never holds a player's move)
  async function run(tb) { if (busy.has(tb.code)) return; busy.add(tb.code); try {
      await lock(tb.code, async () => { if (tick(tb)) await commit(tb); else if (tb.payq.length || (tb.phase === 'done' && !tb.closed)) await flush(tb); });
      if (playing(tb) && now() - tb.readAt >= READ(tb)) { tb.readAt = now(); const fresh = await readGames(tb); await lock(tb.code, async () => { if (absorb(tb, fresh)) await commit(tb); }); }
    } finally { busy.delete(tb.code); } }
  async function resume() { const o = await db.getGst(0, 'sx:open'); for (const c of (o && o.codes) || []) await load(c); resumed = true; }
  const idle = tb => !playing(tb) && !tb.payq.length && now() - (tb.at || 0) > IDLE_MS && T.delete(tb.code); // still in the database, read again when someone opens it
  const _tick = () => Promise.all([...T.values()].map(tb => idle(tb) || run(tb).catch(e => console.error('sx tick', e.message))));
  // tables left running by the last server are picked up after a short wait, so the old one is gone before this one touches their money
  const timer = setInterval(() => { if (!resumed && now() - born > RESUME_MS) resume().catch(e => console.error('sx resume', e.message)); _tick(); }, 1000);
  if (timer.unref) timer.unref();

  async function handle(p, b) { const a = String(b.a || 'state'), t = String(b.t);
    if (a === 'slate') return { body: await slate(b) }; if (a === 'mine') return { body: await mine(p) };
    if (p.mode === 'cash' && a !== 'state') return { code: 403, body: { error: PLAY_ONLY } };
    if (a === 'create') { const r = await create(p, b, t); return r.error ? { code: 400, body: { error: r.error } } : { body: view(r.tb, p) }; }
    const tb = await load(b.code); if (!tb) return { code: 404, body: { error: 'No table with that code' } };
    if (a === 'start' && !tb.demo && tb.phase === 'open') await slateOf(tb); // warm the feed before taking the lock
    return lock(tb.code, async () => { if (tick(tb)) await commit(tb); const i = seatOf(tb, p.id); if (i >= 0) tb.seats[i].t = t;
      if (a === 'state') return { body: b.v && +b.v === tb.ver ? { same: true, ver: tb.ver } : view(tb, p) }; let r;
      if (a === 'sit') r = await sit(tb, p, t); else if (i < 0) r = { error: 'Sit down first', code: 409 };
      else if (a === 'start') r = tb.host === p.id ? await start(tb) : { error: 'Only the host can start' };
      else if (['check', 'bet', 'call', 'fold'].includes(a)) r = await move(tb, i, a); else if (a === 'draw') r = trade(tb, i, b); else if (a === 'pick') r = await pick(tb, i, b, t); else if (a === 'leave') r = await leave(tb, i); else r = { error: 'Unknown move' };
      if (!r.error) await commit(tb); return r.error ? { code: r.code || 400, body: Object.assign({ error: r.error }, view(tb, p)) } : { body: view(tb, p) }; }); }
  return { handle, tables: T, stop: () => clearInterval(timer), _tick, _resume: resume };
}
module.exports = { makeSx, NAMES, STAKES, PLAY_ONLY };
