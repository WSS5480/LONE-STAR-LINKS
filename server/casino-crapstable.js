'use strict';
// FRONTIER CRAPS TABLES — live craps, up to 8 players at one table (Dec 21 2026, Steve: "Build me a craps game with the thrower grabs and
// throws", then "Live craps" = real-looking table + friends at one table + the dealer calling the rolls). Play money only until David
// Solis clears craps for cash. One shooter at a time holds the dice; every player's own bets ride on the shooter's roll; the dice pass to
// the next seat after a seven-out. The rules are casino-craps.js (the same engine the solo route uses). Tables live in memory and are saved
// to casino_gstate (player 0, game 'crt:CODE') after every change, so a restart never loses anybody's chips on the felt.
const CR = require('./casino-craps');
const SEATS = 8, AWAY_MS = 45000, GONE_MS = 120000, IDLE_MS = 2 * 3600e3;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const WTYPES = { match: 'Most won (whole table)', point: 'Every point made (shooter collects from each player)', sevenout: 'Every seven-out (shooter pays each player)' };
// who owes whom on the friends' wagers: { pid: +amount } (positive = collects)
function tally(tb) { const T = {}, add = (pid, v) => { T[pid] = Math.round(((T[pid] || 0) + v) * 100) / 100; }, lines = [];
  for (const w of tb.wagers || []) { let line = '';
    if (w.type === 'match') { const here = tb.seats.filter(Boolean).filter(x => x.pid in w.base); if (here.length < 2) { lines.push({ id: w.id, s: 'waiting for 2 players' }); continue; }
      const gain = here.map(x => ({ x, g: x.net - (w.base[x.pid] || 0) })), top = Math.max(...gain.map(q => q.g)), lead = gain.filter(q => q.g === top);
      if (lead.length === 1 && top !== Math.min(...gain.map(q => q.g))) { for (const q of gain) if (q !== lead[0]) { add(q.x.pid, -w.amt); add(lead[0].x.pid, w.amt); } line = lead[0].x.name + ' leads'; } else line = 'all square'; }
    else { let c = 0; for (const e of tb.events || []) if (e.n > w.n && e.kind === w.type) { c++; const others = e.who.filter(p => p !== e.by); const sign = w.type === 'point' ? 1 : -1; for (const o of others) { add(e.by, sign * w.amt); add(o, -sign * w.amt); } } line = c + (w.type === 'point' ? ' points made' : ' seven-outs'); }
    lines.push({ id: w.id, s: line }); }
  return { by: T, lines }; }
const onFelt = b => Object.values(b || {}).reduce((a, v) => a + v, 0);

function makeCrapsTables({ db, rand, pub }) {
  const T = new Map(), locks = new Map(), now = () => Date.now();
  const lock = (code, fn) => { const prev = locks.get(code) || Promise.resolve(); const next = prev.then(fn, fn); locks.set(code, next.catch(() => {})); return next; };
  async function load(code) { code = String(code || '').toUpperCase().replace(/[^A-Z]/g, ''); if (!code) return null; if (T.has(code)) return T.get(code);
    const st = await db.getGst(0, 'crt:' + code); if (st && st.code) { T.set(code, st); return st; } return null; }
  async function save(tb) { tb.ver = (tb.ver || 0) + 1; tb.at = now(); await db.setGst(0, 'crt:' + tb.code, tb); }
  const seatOf = (tb, pid) => tb.seats.findIndex(s => s && s.pid === pid);
  const FREE_CHIPS = 100000; // free tables: $1,000 practice chips per seat, never the casino balance
  const isFree = tb => tb.mode === 'free';
  const seatNew = (p, t, tb) => ({ pid: p.id, name: String(p.name || 'Player').slice(0, 18), t: String(t), bets: {}, seen: now(), net: 0, rolls: 0, bal: tb && isFree(tb) ? FREE_CHIPS : p.balance });
  function note(tb, s) { tb.feed.push({ at: now(), s }); if (tb.feed.length > 12) tb.feed.shift(); }
  const here = (tb, i) => tb.seats[i] && now() - tb.seats[i].seen < AWAY_MS;
  function nextShooter(tb, from) { for (let k = 1; k <= SEATS; k++) { const i = (from + k) % SEATS; if (here(tb, i)) return i; } for (let k = 1; k <= SEATS; k++) { const i = (from + k) % SEATS; if (tb.seats[i]) return i; } return -1; }

  async function create(p, t, free) { let code; for (let i = 0; i < 50; i++) { code = Array.from({ length: 5 }, () => LETTERS[Math.floor(rand() * LETTERS.length)]).join(''); if (!(await load(code))) break; }
    const tb = { code, mode: free ? 'free' : 'live', host: p.id, created: now(), seats: Array(SEATS).fill(null), point: null, shooter: 0, n: 0, last: null, hist: [], feed: [], ver: 0, wagers: [], wid: 0, events: [] };
    tb.seats[0] = seatNew(p, t, tb); T.set(code, tb); note(tb, tb.seats[0].name + ' opened the table and has the dice'); await save(tb); return tb; }

  // put money up / take it down so the seat's layout matches `want` (whole layout each time, like the solo route)
  async function setBets(tb, i, want) { const s = tb.seats[i], c = CR.check({ point: tb.point, bets: s.bets }, want || {}); if (c.error) return { error: c.error };
    let put = 0, back = 0; for (const k of new Set([...Object.keys(c.want), ...Object.keys(s.bets)])) { const d = (c.want[k] || 0) - (s.bets[k] || 0); if (d > 0) put += d; else back -= d; }
    const net = put - back; let p = null;
    if (isFree(tb)) { if (net > s.bal) return { error: 'not enough practice chips — refill from the menu' }; s.bal -= net; s.bets = c.want; return { put: Math.max(0, net) }; }
    if (net > 0) { p = await db.add(s.t, { balance: -net, bet: net }); if (!p) return { error: 'not enough credits' }; }
    else if (net < 0) p = await db.add(s.t, { balance: -net, bet: net });
    if (p) s.bal = p.balance; if (net) await db.gameAdd('craps', { bet: net, won: 0, spins: 0 }); s.bets = c.want; return { put: Math.max(0, net) }; }

  async function roll(tb, i, auto) { const d1 = 1 + Math.floor(rand() * 6), d2 = 1 + Math.floor(rand() * 6), P = tb.point, per = {}; let R0 = null;
    for (let j = 0; j < SEATS; j++) { const s = tb.seats[j]; if (!s) continue; const R = CR.resolve({ point: P, bets: s.bets }, d1, d2); R0 = R0 || R;
      const had = onFelt(s.bets); s.bets = R.bets;
      if (R.paid > 0) { if (isFree(tb)) s.bal += R.paid; else { const p = await db.add(s.t, { balance: R.paid, won: R.paid }); if (p) s.bal = p.balance; } }
      s.net += R.paid - Math.max(0, had - onFelt(R.bets)); s.rolls++;
      if (R.res.length) { per[j] = { res: R.res, paid: R.paid }; if (isFree(tb)) continue;
        await db.gameAdd('craps', { bet: 0, won: R.paid, spins: 1 });
        try { await db.spinAdd({ player_id: s.pid, game: 'craps', mode: 'play', bet: 0, won: R.paid, gain: 0, bonus: (d1 + d2) + (R.hard ? ' hard' : '') + ' table ' + tb.code, balance_after: s.bal }); } catch (e) { console.error('crt log', e.message); } }
    }
    if (!R0) R0 = CR.resolve({ point: P, bets: {} }, d1, d2);
    tb.point = R0.point; tb.n++; tb.hist = [[d1, d2]].concat(tb.hist).slice(0, 12);
    const sevenOut = P && R0.sum === 7, shooter = i;
    tb.last = { n: tb.n, dice: [d1, d2], sum: R0.sum, hard: R0.hard, call: R0.call, shooter, auto: !!auto, per, at: now(), sevenOut: !!sevenOut, madePoint: !!(P && R0.sum === P), comeOut: !P };
    if (P && (sevenOut || R0.sum === P)) { tb.events = tb.events || []; tb.events.push({ n: tb.n, kind: sevenOut ? 'sevenout' : 'point', by: tb.seats[i] ? tb.seats[i].pid : 0, who: tb.seats.filter(Boolean).map(x => x.pid) }); if (tb.events.length > 400) tb.events.shift(); }
    if (sevenOut) { const nx = nextShooter(tb, i); if (nx >= 0 && nx !== i) { tb.shooter = nx; note(tb, 'Seven out. The dice go to ' + tb.seats[nx].name); } else note(tb, 'Seven out. New shooter coming out'); } }

  async function act(tb, p, a, b) { const i = seatOf(tb, p.id); if (i < 0) return { error: 'sit down first', code: 409 }; const s = tb.seats[i]; s.seen = now(); s.t = String(b.t);
    if (a === 'bets') { const r = await setBets(tb, i, b.bets); return r; }
    if (a === 'roll') { if (tb.shooter !== i) return { error: (tb.seats[tb.shooter] ? tb.seats[tb.shooter].name : 'The shooter') + ' has the dice' };
      if (b.bets) { const r = await setBets(tb, i, b.bets); if (r.error) return r; }
      if (!tb.point && !s.bets.pass && !s.bets.dp) return { error: "the shooter needs a Pass Line or Don't Pass bet to come out" };
      await roll(tb, i); return {}; }
    if (a === 'pass') { if (tb.shooter !== i) return { error: 'only the shooter can pass the dice' }; if (tb.point) return { error: 'finish the point first' };
      const nx = nextShooter(tb, i); if (nx < 0 || nx === i) return { error: 'nobody else is at the table' }; tb.shooter = nx; note(tb, s.name + ' passed the dice to ' + tb.seats[nx].name); return {}; }
    if (a === 'refill') { if (!isFree(tb)) return { error: 'refills are for free tables' }; s.bal = FREE_CHIPS; s.net = 0; note(tb, s.name + ' refilled to $1,000'); return {}; }
    // WAGERS between friends, tracked only (like golf, Dec 21 2026: "play with friends with wager. Like golf."): nothing moves on anybody's balance
    if (a === 'wager_add') { const type = String(b.type || ''), amt = Math.round(+b.amt * 100) / 100; if (!WTYPES[type]) return { error: 'pick a wager type' };
      if (!(amt >= .01 && amt <= 100000)) return { error: 'wager amount from $0.01' }; tb.wagers = tb.wagers || []; if (tb.wagers.length >= 20) return { error: '20 wagers is the most' };
      const w = { id: ++tb.wid || (tb.wid = 1), type, amt, by: s.pid, byName: s.name, n: tb.n, base: Object.fromEntries(tb.seats.filter(Boolean).map(x => [x.pid, x.net])) };
      tb.wagers.push(w); note(tb, `${s.name} added a wager: ${WTYPES[type]} $${amt}`); return {}; }
    if (a === 'wager_del') { const k = (tb.wagers || []).findIndex(w => w.id === +b.id); if (k < 0) return { error: 'no such wager' }; const w = tb.wagers[k];
      if (w.by !== s.pid && tb.host !== s.pid) return { error: 'only who added it or the host can remove it' }; tb.wagers.splice(k, 1); note(tb, `${s.name} removed a wager`); return {}; }
    if (a === 'leave') { if (onFelt(s.bets) && tb.point && (s.bets.pass || s.bets.dp || Object.keys(s.bets).some(k => /^[cd]\d+$/.test(k)))) return { error: 'your line and come bets are working until the point is decided' };
      // everything that can come down comes back to the player
      const back = onFelt(s.bets); if (back && !isFree(tb)) { const pp = await db.add(s.t, { balance: back, bet: -back }); if (pp) s.bal = pp.balance; }
      note(tb, s.name + ' left the table'); tb.seats[i] = null; if (tb.shooter === i) { const nx = nextShooter(tb, i); tb.shooter = nx >= 0 ? nx : 0; } return {}; }
    return { error: 'unknown action' }; }

  // housekeeping when anybody looks at the table: an away shooter hands the dice on; long-gone players with nothing working are stood up
  function tidy(tb) { let ch = false;
    if (!here(tb, tb.shooter)) { const nx = nextShooter(tb, tb.shooter); if (nx >= 0 && nx !== tb.shooter && here(tb, nx) && (!tb.point || !tb.seats[tb.shooter])) { tb.shooter = nx; note(tb, 'The dice go to ' + tb.seats[nx].name); ch = true; } }
    tb.seats.forEach((s, i) => { if (s && now() - s.seen > GONE_MS && !onFelt(s.bets) && i !== tb.shooter) { note(tb, s.name + ' left the table'); tb.seats[i] = null; ch = true; } });
    return ch; }

  function view(tb, p) { const me = seatOf(tb, p.id);
    return { code: tb.code, ver: tb.ver, you: me, host: tb.host === p.id, point: tb.point, shooter: tb.shooter, n: tb.n, hist: tb.hist, last: tb.last,
      seats: tb.seats.map((s, i) => s && { name: s.name, bets: s.bets, net: s.net, away: !here(tb, i), me: i === me }),
      feed: tb.feed.slice(-6), limits: CR.LIMITS, oddsMax: CR.ODDS_MAX, balance: me >= 0 ? tb.seats[me].bal : null, mode: tb.mode || 'live', free: isFree(tb),
      wagers: (tb.wagers || []).map(w => ({ id: w.id, type: w.type, label: WTYPES[w.type], amt: w.amt, by: w.byName, mine: w.by === p.id })), tally: (() => { const t = tally(tb); return { lines: t.lines, seats: tb.seats.map(x => x ? t.by[x.pid] || 0 : null) }; })(), wtypes: WTYPES }; }

  const timer = setInterval(() => { for (const tb of T.values()) if (now() - (tb.at || 0) > IDLE_MS && !tb.seats.some(s => s && onFelt(s.bets))) T.delete(tb.code); }, 60000);
  if (timer.unref) timer.unref();

  async function handle(p, b) { const a = String(b.a || 'state');
    if (a === 'create') { const tb = await create(p, b.t, !!b.free); return { body: Object.assign(view(tb, p), { player: pub(p) }) }; }
    const tb = await load(b.code); if (!tb) return { code: 404, body: { error: 'no table with that code' } };
    return lock(tb.code, async () => { const i0 = seatOf(tb, p.id); if (i0 >= 0) { tb.seats[i0].seen = now(); tb.seats[i0].t = String(b.t); }
      if (tidy(tb)) await save(tb);
      if (a === 'state') { if (b.v && +b.v === tb.ver) return { body: { same: true, ver: tb.ver } }; return { body: view(tb, p) }; }
      if (a === 'join') { let i = seatOf(tb, p.id); if (i < 0) { i = tb.seats.findIndex(s => !s); if (i < 0) return { code: 409, body: { error: 'the table is full (8 players)' } };
          tb.seats[i] = seatNew(p, b.t, tb); note(tb, tb.seats[i].name + ' sat down'); if (!here(tb, tb.shooter)) tb.shooter = i; }
        await save(tb); return { body: view(tb, p) }; }
      const r = await act(tb, p, a, b); await save(tb); if (r.error) return { code: r.code || 400, body: Object.assign({ error: r.error }, view(tb, p)) };
      return { body: view(tb, p) }; }); }
  return { handle, tables: T, stop: () => clearInterval(timer) };
}
module.exports = { makeCrapsTables, SEATS };
