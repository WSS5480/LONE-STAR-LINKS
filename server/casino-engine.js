'use strict';
// Stampede Gold — slot math. 5 reels x 4 rows, 1024 ways (left to right, adjacent reels). Play credits only. Our own paytable and strips.
const SYM = ['BISON', 'EAGLE', 'COUGAR', 'WOLF', 'ELK', 'A', 'K', 'Q', 'J', 'T', 'N', 'WILD', 'COIN'];
// pays in multiples of the total bet, per way, for 2/3/4/5 of a kind
const PAY = { BISON: [0.2, 0.8, 2, 6], EAGLE: [0, 0.48, 1.2, 4], COUGAR: [0, 0.4, 1, 3], WOLF: [0, 0.32, 0.8, 2], ELK: [0, 0.24, 0.6, 1.6],
  A: [0, 0.16, 0.4, 1], K: [0, 0.16, 0.4, 1], Q: [0, 0.08, 0.24, 0.6], J: [0, 0.08, 0.24, 0.6], T: [0, 0.08, 0.2, 0.4], N: [0, 0.08, 0.2, 0.4] };
const SCAT = { 3: [2, 8], 4: [10, 15], 5: [50, 20] }; // coins: [pay x bet, free games]
const RETRIG = { 2: 5, 3: 8, 4: 15, 5: 20 };
// symbol weights per reel (WILD only on reels 2-4); `W` is set by tune()
let W = [
  { BISON: 6, EAGLE: 5, COUGAR: 6, WOLF: 7, ELK: 8, A: 10, K: 10, Q: 11, J: 11, T: 12, N: 12, COIN: 2.6 },
  { BISON: 6, EAGLE: 5, COUGAR: 6, WOLF: 7, ELK: 8, A: 10, K: 10, Q: 11, J: 11, T: 12, N: 12, WILD: 6, COIN: 2.6 },
  { BISON: 6, EAGLE: 5, COUGAR: 6, WOLF: 7, ELK: 8, A: 10, K: 10, Q: 11, J: 11, T: 12, N: 12, WILD: 6, COIN: 2.6 },
  { BISON: 6, EAGLE: 5, COUGAR: 6, WOLF: 7, ELK: 8, A: 10, K: 10, Q: 11, J: 11, T: 12, N: 12, WILD: 6, COIN: 2.6 },
  { BISON: 6, EAGLE: 5, COUGAR: 6, WOLF: 7, ELK: 8, A: 10, K: 10, Q: 11, J: 11, T: 12, N: 12, COIN: 2.6 }];
function setWeights(w) { W = w; }
function rng(seed) { let s = (seed >>> 0) || 7; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function pick(r, w) { let t = 0; for (const k in w) t += w[k]; let x = r() * t; for (const k in w) { x -= w[k]; if (x < 0) return k; } return 'N'; }
// one spin. free: wilds carry a 2x or 3x multiplier (multipliers on a way multiply together)
function spin(r, bet, free, k) { k = k || 1;
  const grid = [], mult = [];
  for (let c = 0; c < 5; c++) { const col = [], mc = []; for (let row = 0; row < 4; row++) { let s = pick(r, W[c]); if (s === 'COIN' && col.includes('COIN')) s = pick(r, W[c]); col.push(s); mc.push(s === 'WILD' && free ? (r() < 0.6 ? 2 : 3) : 1); } grid.push(col); mult.push(mc); }
  const out = evaluate(grid, mult, bet, free, k);
  // the symbol just above and just below each reel's window (shown peeking in; the nudge skill round moves them in)
  out.above = W.map(w => pick(r, w)); out.below = W.map(w => pick(r, w)); return out;
}
// line wins + scatter for a given screen
function evaluate(grid, mult, bet, free, k) { k = k || 1;
  const wins = []; let total = 0;
  for (const s of Object.keys(PAY)) { let ways = 1, mw = 1, n = 0; const cells = [];
    for (let c = 0; c < 5; c++) { let cnt = 0, mm = 0; for (let row = 0; row < 4; row++) { const g = grid[c][row]; if (g === s || (g === 'WILD' && c > 0)) { cnt++; mm += mult[c][row]; cells.push([c, row]); } }
      if (!cnt) break; ways *= cnt; mw *= mm / cnt; n++; }
    // ways x average multiplier is exact: sum over combinations of the product of multipliers = product over reels of the per-reel sums
    const p = n >= 2 ? PAY[s][n - 2] : 0; if (p > 0 && grid[0].includes(s)) { const waysM = ways * mw, win = Math.round(p * bet * waysM * k); if (win > 0) { wins.push({ s, n, ways, mult: Math.round(mw * 100) / 100, win, cells: cells.filter(([c]) => c < n) }); total += win; } } }
  const coins = grid.reduce((a, col) => a + col.filter(x => x === 'COIN').length, 0); let fg = 0, scat = 0;
  if (free) fg = RETRIG[Math.min(5, coins)] || 0; else if (coins >= 3) { const sc = SCAT[Math.min(5, coins)]; scat = Math.round(sc[0] * bet * k); fg = sc[1]; }
  if (free && coins >= 3) scat = Math.round(SCAT[Math.min(5, coins)][0] * bet * k);
  total += scat;
  return { grid, mult, wins, scat, coins, fg, total };
}
// SKILL ROUND ("Nudge to win", Dec 10 2026, Steve: "Must move the wheel to win ... 30 seconds"): after a base spin, moving ONE reel
// one step up or down can make a bigger win. When the best move adds at least the bet, the player must find and make it
// (30 s; wrong moves can be retried) before playing on. Moves that change the number of coins are not counted.
function shifted(grid, above, below, c, dir) { const g2 = grid.map(col => col.slice()); g2[c] = dir === 'up' ? [grid[c][1], grid[c][2], grid[c][3], below[c]] : [above[c], grid[c][0], grid[c][1], grid[c][2]]; return g2; }
function nudge(res, bet, k) { const coins = g => g.reduce((a, col) => a + col.filter(x => x === 'COIN').length, 0), c0 = coins(res.grid);
  const lines = g => { const e = evaluate(g, res.mult, bet, false, k); return e.total - e.scat; }, before = lines(res.grid); let best = 0, moves = [];
  for (let c = 0; c < 5; c++) for (const dir of ['up', 'down']) { const g2 = shifted(res.grid, res.above, res.below, c, dir); if (coins(g2) !== c0) continue; const gain = lines(g2) - before;
    if (gain > best) { best = gain; moves = [[c, dir]]; } else if (gain === best && gain > 0) moves.push([c, dir]); }
  return best >= bet * NUDGE_MIN ? { gain: best, moves } : null; }
const NUDGE_MIN = 3; // a nudge round only when the move is worth at least 3x the bet
// a full bought spin including the free games it awards (for RTP checks); skilled = finds the wild every time
function play(r, bet, k, skilled) { const base = spin(r, bet, false, k); let sk = 0; if (skilled && !base.fg) { const q = nudge(base, bet, k); if (q) sk = q.gain; } let won = base.total + sk, left = base.fg, freeWon = 0, spins = 0;
  while (left > 0 && spins < 400) { left--; spins++; const f = spin(r, bet, true, k); freeWon += f.total; left += f.fg; }
  return { won: won + freeWon, base: base.total, free: freeWon, skill: sk, hit: base.total + sk > 0, fg: base.fg > 0 }; }
const BASE_RTP = 0.917; // measured over 1.5M paid spins at k = 1 (free games included)
function rtp(n, seed, k, skilled) { const r = rng(seed || 99); let paid = 0, won = 0, base = 0, free = 0, sk = 0, offers = 0, hits = 0, fgs = 0, big = 0;
  for (let i = 0; i < n; i++) { const p = play(r, 100, k, skilled); paid += 100; won += p.won; base += p.base; free += p.free; sk += p.skill; if (p.skill) offers++; if (p.hit) hits++; if (p.fg) fgs++; if (p.won >= 1500) big++; }
  return { rtp: won / paid, base: base / paid, free: free / paid, skill: sk / paid, skillEvery: n / Math.max(1, offers), hit: hits / n, fgEvery: n / Math.max(1, fgs), bigEvery: n / Math.max(1, big) }; }

module.exports = { SYM, PAY, SCAT, RETRIG, BASE_RTP, rng, spin, evaluate, nudge, shifted, play, rtp, setWeights, get W() { return W; } };
