// Rio Blaze Roulette (Dec 11 2026, Steve: "use these instructions to build the fireball game. 2 videos shows the bonus").
// Own name and art; rules follow the live-roulette page he sent, with the bonus from his two machine videos:
//  - single-zero European wheel, 0-36
//  - pays (to one): straight 25, split 17, street 11, corner 8, line 5, dozen/column 2, red/black/odd/even/low/high 1
//  - after bets close, 3 to 7 BONUS NUMBERS light up; some carry a BLAZE booster 2x..20x
//  - a STRAIGHT-UP chip on a winning bonus number starts the FIREBALL HOLD & SPIN (the videos): 5 wide, 3 rows open,
//    4 more rows unlock as fireballs pile up, 3 spins that reset on every new fireball, MINI/MINOR/MAJOR fireballs pay the
//    shared Rio Link pools, fill every spot for the GRAND. The booster multiplies the fireball cash (cap 2,500x the chip).
//  - skill rule (same as the slots): a regular win stops one pocket short; the player moves the ball the shown way to collect.
//    The fireball bonus pays without a move.
'use strict';
const { LINK_SEEDX } = require('./casino-engine');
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
  // fireball hold & spin
  COLS: 5, START_ROWS: 3, MAX_ROWS: 7, UNLOCK: [10, 14, 18, 22], START: 6, SPINS: 3, P: 0.07,
  VAL: { 1: 30, 2: 25, 3: 16, 5: 12, 8: 7, 10: 5, 15: 3, 25: 2 }, JACK: { mini: 0.03, minor: 0.01, major: 0.0025 } };
function bonusNumbers(r) { const n = +pick(r, R.COUNT), pool = range(0, 36), out = [];
  for (let i = 0; i < n; i++) { const j = Math.floor(r() * pool.length), num = pool.splice(j, 1)[0]; out.push({ n: num, x: r() < R.BOOST_P ? +pick(r, R.BOOST) : 1 }); } return out; }
function ball(r, k) { const u = r(); let jt = 0; for (const t of ['major', 'minor', 'mini']) { jt += R.JACK[t]; if (u < jt) return { kind: 'jack', tag: t, v: LINK_SEEDX[t] }; }
  const v = +pick(r, R.VAL); return { kind: 'cash', v: Math.round(v * k * 100) / 100 }; }
// the videos' bonus: values are in units of the straight-up chip
function fireHold(r, k) { const C = R.COLS, N = C * R.MAX_ROWS, cells = Array(N).fill(null), steps = []; let rows = R.START_ROWS;
  const open = () => { const o = []; for (let i = (R.MAX_ROWS - rows) * C; i < N; i++) if (!cells[i]) o.push(i); return o; }; // rows unlock upward; index 0 = top-left
  const count = () => cells.filter(Boolean).length, unlock = () => { let u = []; while (rows < R.MAX_ROWS && count() >= R.UNLOCK[rows - R.START_ROWS]) { rows++; u.push(rows); } return u; };
  { const o = open(); for (let i = 0; i < R.START; i++) { const j = o.splice(Math.floor(r() * o.length), 1)[0]; cells[j] = ball(r, k); } }
  steps.push({ cells: cells.slice(), rows, unlocked: unlock(), left: R.SPINS, add: [] });
  let left = R.SPINS;
  while (left > 0 && open().length) { const add = []; for (const i of open()) if (r() < R.P) { cells[i] = ball(r, k); add.push(i); }
    left = add.length ? R.SPINS : left - 1; const u = unlock(); steps.push({ cells: cells.slice(), rows, unlocked: u, left, add }); }
  const full = cells.every(Boolean); let cash = 0, jack = []; cells.forEach((c, i) => { if (!c) return; if (c.kind === 'cash') cash += c.v; else jack.push({ i, tag: c.tag, v: c.v }); });
  return { steps, rows, full, cash, jack, count: count(), need: R.UNLOCK }; }
// one round. bets {key: cents}. Returns pays per bet, the base (skill) gain, the bonus and the wheel stop.
function spin(r, bets, k) { const bonus = bonusNumbers(r), n = WHEEL[Math.floor(r() * 37)], hits = [], bmap = new Map(bonus.map(b => [b.n, b]));
  let base = 0, fire = null;
  for (const key in bets) { const c = cover(key), amt = bets[key]; if (!c || !c.includes(n)) continue; const pay = amt * (PAYS[c.length] + 1); base += pay; hits.push({ key, amt, pay }); }
  const sKey = 'n-' + n; if (bets[sKey] && bmap.has(n)) { const b = bmap.get(n), H = fireHold(r, k), s = bets[sKey];
    const cash = Math.min(R.CAP, H.cash * b.x); fire = Object.assign(H, { stake: s, boost: b.x, cashX: cash, cashAmt: Math.round(cash * s), jackSeed: H.jack.reduce((a, j) => a + j.v * s, 0) }); }
  return { n, idx: WHEEL.indexOf(n), bonus, hits, base, fire }; }
// skill: the ball stops one pocket short of n; 'up' = move it one pocket clockwise (next in WHEEL order), 'down' = back
function skillize(r, res) { if (!(res.base > 0)) return null; const dir = r() < 0.5 ? 'up' : 'down', short = (res.idx + (dir === 'up' ? -1 : 1) + 37) % 37; return { dir, short, n: WHEEL[short] }; }
// expected straight-up payback (per unit on one number) at scale k: base 26/37 + bonus; LINK pools counted at their seeds
function payback(k, sims, seedR) { const r = seedR; let tot = 0, cnt = 0, bon = 0;
  for (let i = 0; i < sims; i++) { const H = fireHold(r, k), b = r() < R.BOOST_P ? +pick(r, R.BOOST) : 1; tot += Math.min(R.CAP, H.cash * b) + H.jack.reduce((a, j) => a + j.v, 0) + (H.full ? LINK_SEEDX.grand : 0); cnt++; }
  let ec = 0, wt = 0; for (const c in R.COUNT) { ec += c * R.COUNT[c]; wt += R.COUNT[c]; } ec /= wt; bon = tot / cnt;
  const bonusRtp = (1 / 37) * (ec / 37) * bon; return { perfect: 26 / 37 + bonusRtp, never: bonusRtp, bonusAvg: bon }; }
module.exports = { WHEEL, RED, PAYS, R, cover, spin, skillize, fireHold, bonusNumbers, payback };
