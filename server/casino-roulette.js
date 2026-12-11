// Rio Fireball roulette (Dec 11 2026; Steve sent the live-roulette rules page. First built as "Rio Blaze Fireball" with his videos'
// hold & spin mixed in; he split them the same day: "the videos are for fireball" -> Rio Blaze Fireball is the slot, this is Rio Fireball).
// Rules follow the page, our own name and art:
//  - single-zero European wheel, 0-36
//  - pays (to one): straight 25, split 17, street 11, corner 8, line 5, dozen/column 2, red/black/odd/even/low/high 1
//  - after bets close, 3 to 7 BONUS NUMBERS light up; some get a FIREBALL booster 2x..20x
//  - a STRAIGHT-UP chip on a winning bonus number goes to the BONUS GRID: 149 pockets, most hold 30x-500x the chip, a few say DOUBLE.
//    A ball drops in: DOUBLE doubles every value on the board and the ball goes again; any other pocket pays its value. The booster
//    multiplies the prize. Top prize 2,500x the chip.
//  - every round can also hit the shared Rio Link Jackpot Wheel (same as every casino game)
//  - skill rule (same as the slots): a regular win stops one pocket short; the player moves the ball the shown way to collect.
//    The bonus grid and jackpots pay without a move.
'use strict';
const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const PAYS = { 1: 25, 2: 17, 3: 11, 4: 8, 6: 5, 12: 2, 18: 1 };
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const row = n => Math.ceil(n / 3);
// a bet key -> the numbers it covers (null = not a valid bet)
function cover(key) { const m = /^([a-z]+)(?:-(\d+))?(?:-(\d+))?$/.exec(String(key)); if (!m) return null; const a = +m[2], b = +m[3];
  switch (m[1]) {
    case 'n': return a >= 0 && a <= 36 && m[2] != null && m[3] == null ? [a] : null;
    case 'sp': { if (m[3] == null || !(a >= 0 && b <= 36 && a < b)) return null; const ok = a === 0 ? b <= 3 : (b - a === 3) || (b - a === 1 && row(a) === row(b)); return ok ? [a, b] : null; }
    case 'st': return a >= 1 && a <= 12 && m[3] == null ? range(3 * a - 2, 3 * a) : null;
    case 'co': return a >= 1 && a <= 32 && a % 3 !== 0 && m[3] == null ? [a, a + 1, a + 3, a + 4] : null;
    case 'ln': return a >= 1 && a <= 11 && m[3] == null ? range(3 * a - 2, 3 * a + 3) : null;
    case 'dz': return a >= 1 && a <= 3 && m[3] == null ? range(12 * a - 11, 12 * a) : null;
    case 'cl': return a >= 1 && a <= 3 && m[3] == null ? range(1, 36).filter(n => (n - a) % 3 === 0) : null;
    case 'red': return m[2] == null ? [...RED] : null;
    case 'black': return m[2] == null ? range(1, 36).filter(n => !RED.has(n)) : null;
    case 'odd': return m[2] == null ? range(1, 36).filter(n => n % 2) : null;
    case 'even': return m[2] == null ? range(1, 36).filter(n => !(n % 2)) : null;
    case 'low': return m[2] == null ? range(1, 18) : null;
    case 'high': return m[2] == null ? range(19, 36) : null;
  } return null; }
const pick = (r, w) => { let t = 0; for (const k in w) t += w[k]; let u = r() * t; for (const k in w) { u -= w[k]; if (u < 0) return k; } return Object.keys(w).pop(); };
const R = {
  COUNT: { 3: 30, 4: 30, 5: 20, 6: 12, 7: 8 },              // bonus numbers per round (avg ~4.4, page: 3-7, avg 4.33)
  BOOST_P: 0.13, BOOST: { 2: 40, 3: 25, 4: 12, 5: 8, 7: 6, 10: 4, 15: 3, 20: 2 }, CAP: 2500,
  // bonus grid (the page: 149 pockets, 30x-500x, DOUBLE pockets, 2,500x cap)
  POCKETS: 149, DOUBLES: 8, VAL: { 30: 30, 40: 22, 50: 16, 60: 10, 75: 8, 100: 6, 150: 3, 200: 2, 300: 1.2, 500: 0.8 } };
function bonusNumbers(r) { const n = +pick(r, R.COUNT), pool = range(0, 36), out = [];
  for (let i = 0; i < n; i++) { const j = Math.floor(r() * pool.length), num = pool.splice(j, 1)[0]; out.push({ n: num, x: r() < R.BOOST_P ? +pick(r, R.BOOST) : 1 }); } return out; }
// the bonus grid, in units of the straight-up chip. k scales the values (the payout setting); shown rounded to whole x.
function bonusGrid(r, k) { const N = R.POCKETS, board = []; for (let i = 0; i < N; i++) board.push(Math.round(+pick(r, R.VAL) * k));
  const dbl = new Set(); while (dbl.size < R.DOUBLES) dbl.add(Math.floor(r() * N)); for (const i of dbl) board[i] = 'D';
  const drops = []; let m = 1, guard = 0;
  while (guard++ < 40) { const i = Math.floor(r() * N); if (board[i] === 'D') { m *= 2; drops.push({ i, double: true, m }); if (Math.max(...board.filter(v => v !== 'D')) * m >= R.CAP) break; continue; }
    drops.push({ i, double: false, m }); break; }
  const last = drops[drops.length - 1], x = last.double ? R.CAP : Math.min(R.CAP, board[last.i] * m);
  return { board, drops, m, x }; }
// one round. bets {key: cents}. Returns pays per bet, the base (skill) gain, the bonus and the wheel stop.
function spin(r, bets, k) { const bonus = bonusNumbers(r), n = WHEEL[Math.floor(r() * 37)], hits = [], bmap = new Map(bonus.map(b => [b.n, b]));
  let base = 0, fire = null;
  for (const key in bets) { const c = cover(key), amt = bets[key]; if (!c || !c.includes(n)) continue; const pay = amt * (PAYS[c.length] + 1); base += pay; hits.push({ key, amt, pay }); }
  const sKey = 'n-' + n; if (bets[sKey] && bmap.has(n)) { const b = bmap.get(n), G = bonusGrid(r, k), s = bets[sKey], x = Math.min(R.CAP, G.x * b.x);
    fire = Object.assign(G, { stake: s, boost: b.x, total: Math.round(x * s), xTotal: x }); }
  return { n, idx: WHEEL.indexOf(n), bonus, hits, base, fire }; }
// skill: the ball stops one pocket short of n; 'up' = move it one pocket clockwise (next in WHEEL order), 'down' = back
function skillize(r, res) { if (!(res.base > 0)) return null; const dir = r() < 0.5 ? 'up' : 'down', short = (res.idx + (dir === 'up' ? -1 : 1) + 37) % 37; return { dir, short, n: WHEEL[short] }; }
// expected straight-up payback (per unit on one number) at scale k: base 26/37 + bonus; LINK pools counted at their seeds
function payback(k, sims, seedR) { const r = seedR; let tot = 0;
  for (let i = 0; i < sims; i++) { const G = bonusGrid(r, k), b = r() < R.BOOST_P ? +pick(r, R.BOOST) : 1; tot += Math.min(R.CAP, G.x * b); }
  let ec = 0, wt = 0; for (const c in R.COUNT) { ec += c * R.COUNT[c]; wt += R.COUNT[c]; } ec /= wt; const bon = tot / sims, bonusRtp = (1 / 37) * (ec / 37) * bon;
  return { perfect: 26 / 37 + bonusRtp, never: bonusRtp, bonusAvg: bon }; }
module.exports = { WHEEL, RED, PAYS, R, cover, spin, skillize, bonusGrid, bonusNumbers, payback };
