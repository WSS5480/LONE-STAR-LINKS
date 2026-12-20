'use strict';
// Casino slot math (play money). Every game: 5 reels x 4 rows, 1,024 ways (left to right, adjacent reels), WILD on reels 2-4,
// COIN = the game's scatter (3+ anywhere pays and starts free games). Our own paytables and strips.
//   stampede — Stampede Gold: free-game wilds carry 2x / 3x.
//   ridge    — Sunset Ridge Wilds: every wild carries 2x/3x (free games 3x/5x).
//   mustang  — Mustang Wilds: a WILD on reels 2-4 EXPANDS to fill its reel; in free games expanded reels stay wild to the end (sticky).
function rng(seed) { let s = (seed >>> 0) || 7; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function pick(r, w) { let t = 0; for (const k in w) t += w[k]; let x = r() * t; for (const k in w) { x -= w[k]; if (x < 0) return k; } return Object.keys(w)[0]; }
const NUDGE_MIN = 3; // a "Move the wheel" round only when the move is worth at least 3x the bet

// SKILL RULE (Dec 10 2026, Steve: "need to move a reel for a win except in bonus"): a winning regular spin is shown ONE MOVE AWAY from
// its result, and only the right move pays the line/way wins. Scatter pays, jackpot lines and bonuses never need a move.
// Dec 19 2026 (Steve: "Only wins can come from what is on the board. If you have two in a line and one movement from what's on the
// board makes it, that's the win, not off board. For all games."; then "Only up and down for the skill win"): the move is now ONE SYMBOL
// ON THE BOARD sliding one spot UP or DOWN in its reel and trading places with the symbol next to it. Nothing comes in from above or below the reels any more: every symbol
// of the win is already showing. The board is shown with the two symbols traded, so the line is one short ("two in a line").
// Coins, arrows and wilds never move; reels that turned all-wild are left alone. evalLines(grid, mult) -> {total, scat, wins, jack}.
const STAY = x => x === 'COIN' || x === 'ARROW' || x === 'WILD';
function makeSkill(def, W, evalLines) {
  return function skillize(r, res) { const sc = res.scat || 0, lw = res.total - sc; if (lw <= 0 || (res.jack && res.jack.length)) return null;
    const G = res.grid, NC = G.length, exp = res.expanded || [], win = new Set(); (res.wins || []).forEach(w => (w.cells || []).forEach(([c, row]) => win.add(c + ',' + row)));
    const pairs = []; for (let c = 0; c < NC; c++) for (let row = 0; row + 1 < G[c].length; row++) pairs.push([c, row, c, row + 1]); // up and down only, inside one reel (Dec 19 2026, Steve: "Only up and down for the skill win")
    for (let i = pairs.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pairs[i], pairs[j]] = [pairs[j], pairs[i]]; }
    let best = null;
    for (const [c1, r1, c2, r2] of pairs) { const a = G[c1][r1], b = G[c2][r2]; if (a === b || STAY(a) || STAY(b) || exp.includes(c1) || exp.includes(c2)) continue;
      const w1 = win.has(c1 + ',' + r1), w2 = win.has(c2 + ',' + r2); if (!w1 && !w2) continue; // the move has to put a winning symbol into place
      const D = G.map(col => col.slice()), mD = res.mult.map(col => col.slice()); D[c1][r1] = b; D[c2][r2] = a; const m1 = mD[c1][r1]; mD[c1][r1] = mD[c2][r2]; mD[c2][r2] = m1;
      const e = evalLines(D, mD); if (e.jack && e.jack.length) continue; const dl = e.total - (e.scat || 0); if (dl >= lw) continue;
      // the symbol the player moves: the one that slides into a winning spot (if both do, the first)
      const mv = w1 ? { c: c2, row: r2, to: [c1, r1] } : { c: c1, row: r1, to: [c2, r2] };
      if (!best || dl < best.dl) best = { D, mD, dl, mv }; if (best.dl === 0) break; }
    if (!best) return null;
    const fin = { grid: res.grid, mult: res.mult, wins: res.wins, total: res.total }, { c, row, to } = best.mv;
    const dir = to[0] > c ? 'right' : to[0] < c ? 'left' : to[1] > row ? 'down' : 'up';
    if (res.cv) { const cv = res.cv.map(col => col.slice()); const t2 = cv[c][row]; cv[c][row] = cv[to[0]][to[1]]; cv[to[0]][to[1]] = t2; res.cv = cv; }
    // nothing on the line pays until the move is made: the reels show the spin one move short, no wins marked
    res.grid = best.D; res.mult = best.mD; res.wins = []; res.total = sc;
    return { reel: c, row, dir, to, gain: lw, final: fin }; }; }

function makeGame(def) {
  const { PAY, SCAT, RETRIG, W } = def, NR = def.rows || 4; // rows: 4 (1,024 ways) or 3 (243 ways, Lord of the Gulf)
  // one spin. free: free game; sticky: reels already locked wild (mustang free games)
  function spin(r, bet, free, k, sticky, H) { k = k || 1; sticky = sticky || []; // H: rows per reel (Stampede Gold's growing reels), else NR each
    const grid = [], mult = [], expanded = [];
    const WW = free && def.WF ? def.WF : W; // a game can use richer reels in free games
    for (let c = 0; c < 5; c++) { const col = [], mc = [], NRc = H ? H[c] : NR; for (let row = 0; row < NRc; row++) { let s = pick(r, WW[c]); if (s === 'COIN' && col.includes('COIN')) s = pick(r, WW[c]); col.push(s); const mv = s === 'WILD' ? (free ? def.multFree : def.multBase) : null; mc.push(mv ? mv[r() < (def.multP || 0.6) ? 0 : 1] : 1); } grid.push(col); mult.push(mc); }
    if (def.expand) for (let c = 1; c <= 3; c++) if (sticky.includes(c) || grid[c].includes('WILD')) { grid[c] = Array(NR).fill('WILD'); mult[c] = Array(NR).fill(1); expanded.push(c); }
    // TRIDENT STRIKE (Lord of the Gulf free games): the sea god strikes 1-3 of reels 2-5 and they turn all WILD
    if (free && def.strike) { const n = +pick(r, def.strike), pool = [1, 2, 3, 4]; for (let i = 0; i < n; i++) { const c = pool.splice(Math.floor(r() * pool.length), 1)[0]; grid[c] = Array(NR).fill('WILD'); mult[c] = Array(NR).fill(1); expanded.push(c); } expanded.sort(); }
    const out = evaluate(grid, mult, bet, free, k); out.expanded = expanded;
    if (def.hold && !free) out.cv = grid.map(col => col.map(s => s === 'COIN' ? coinVal(r, true) : null));
    // the symbol just above and just below each reel's window (shown peeking in; the nudge skill round moves them in)
    out.above = W.map(w => pick(r, w)); out.below = W.map(w => pick(r, w)); return out;
  }
  // PAYLINES (Dec 19 2026, Steve: "Only up and down for the skill win" -> the 4 ways games become 50-line games, so sliding a symbol
  // up or down in its reel can make or break a win). def.lines: 50 lines on the bottom NR rows of each reel (taller growing reels:
  // the rows above don't count for lines); wins left to right from reel 1, WILD substitutes from reel 2 on and its multiplier
  // multiplies the line. Pay = PAY[s][n-2] x bet x k x def.lineScale (lineScale keeps each game's pay level). Scatter rules unchanged.
  function evalPaylines(grid, mult, bet, free, k) { const LN = NR === 3 ? LINES50 : LINES50_4, LS = def.lineScale || 1, wins = []; let total = 0;
    LN.forEach((ln, li) => { let s = null, n = 0, mw = 1; const cells = [];
      for (let c = 0; c < 5; c++) { const row = grid[c].length - NR + ln[c], g = grid[c][row]; if (g === 'COIN' || g === 'ARROW') break;
        if (g === 'WILD' && c > 0) { n++; mw *= mult[c][row] || 1; cells.push([c, row]); continue; } if (s === null) { if (g === 'WILD') break; s = g; n++; cells.push([c, row]); continue; } if (g === s) { n++; cells.push([c, row]); } else break; }
      if (!s || n < 2 || !PAY[s]) return; const p = PAY[s][n - 2]; if (!(p > 0)) return; const win = Math.round(p * bet * mw * k * LS); if (win > 0) { wins.push({ s, n, ways: 1, mult: mw, win, line: li, cells }); total += win; } });
    const coins = grid.reduce((a, col) => a + col.filter(x => x === 'COIN').length, 0); let fg = 0, scat = 0;
    if (free) fg = RETRIG[Math.min(5, coins)] || 0; else if (coins >= 3) { const sc = SCAT[Math.min(5, coins)]; scat = Math.round(sc[0] * bet * k); fg = sc[1]; }
    if (free && coins >= 3) scat = Math.round(SCAT[Math.min(5, coins)][0] * bet * k);
    total += scat; return { grid, mult, wins, scat, coins, fg, total }; }
  function evaluate(grid, mult, bet, free, k) { k = k || 1; if (def.lines && !evaluate.ways) return evalPaylines(grid, mult, bet, free, k);
    const wins = []; let total = 0;
    for (const s of Object.keys(PAY)) { let ways = 1, mw = 1, n = 0; const cells = [];
      for (let c = 0; c < 5; c++) { let cnt = 0, mm = 0; for (let row = 0; row < grid[c].length; row++) { const g = grid[c][row]; if (g === s || (g === 'WILD' && c > 0)) { cnt++; mm += mult[c][row]; cells.push([c, row]); } }
        if (!cnt) break; ways *= cnt; mw *= mm / cnt; n++; }
      // ways x average multiplier is exact: the sum over combinations of the product of multipliers = product over reels of the per-reel sums
      const p = n >= 2 ? PAY[s][n - 2] : 0; if (p > 0 && grid[0].includes(s)) { const waysM = ways * mw, win = Math.round(p * bet * waysM * k); if (win > 0) { wins.push({ s, n, ways, mult: Math.round(mw * 100) / 100, win, cells: cells.filter(([c]) => c < n) }); total += win; } } }
    const coins = grid.reduce((a, col) => a + col.filter(x => x === 'COIN').length, 0); let fg = 0, scat = 0;
    if (free) fg = RETRIG[Math.min(5, coins)] || 0; else if (coins >= 3) { const sc = SCAT[Math.min(5, coins)]; scat = Math.round(sc[0] * bet * k); fg = sc[1]; }
    if (free && coins >= 3) scat = Math.round(SCAT[Math.min(5, coins)][0] * bet * k);
    total += scat;
    return { grid, mult, wins, scat, coins, fg, total };
  }
  // SKILL ROUND "Move the wheel" (Steve, Dec 10 2026): moving ONE reel one step up or down makes a bigger win; the player must make
  // that move (30 s, retries allowed). Moves that change the coin count, and spins with an expanded wild, don't count.
  function shifted(grid, above, below, c, dir) { const g2 = grid.map(col => col.slice()); g2[c] = dir === 'up' ? grid[c].slice(1).concat([below[c]]) : [above[c]].concat(grid[c].slice(0, -1)); return g2; }
  function nudge(res, bet, k) { if (res.expanded && res.expanded.length) return null; const coins = g => g.reduce((a, col) => a + col.filter(x => x === 'COIN').length, 0), c0 = coins(res.grid);
    const lines = g => { const e = evaluate(g, res.mult, bet, false, k); return e.total - e.scat; }, before = lines(res.grid); let best = 0, moves = [];
    for (let c = 0; c < 5; c++) for (const dir of ['up', 'down']) { if (def.expand && c >= 1 && c <= 3 && (dir === 'up' ? res.below[c] : res.above[c]) === 'WILD') continue; // a wild moving in would expand: not offered
      const g2 = shifted(res.grid, res.above, res.below, c, dir); if (coins(g2) !== c0) continue; const gain = lines(g2) - before;
      if (gain > best) { best = gain; moves = [[c, dir]]; } else if (gain === best && gain > 0) moves.push([c, dir]); }
    return best >= bet * NUDGE_MIN ? { gain: best, moves } : null; }
  // COIN ROUNDUP (Dec 10 2026, from Steve's photo + video of Vegas hold & spin bonuses): 3+ COINs start a hold & spin ON the reels.
  // Every COIN carries a cash value (shown on the reels in the base game too). Coins lock; 3 respins, any new coin resets to 3.
  // 2x/3x marks sit on open spots — a coin landing on a mark is multiplied. A gold EXTRA SPIN tile adds a respin.
  // SPLIT coins drop copies of their value into up to 2 open neighbours. MINI/MINOR/MAJOR coins; all 20 spots filled = GRAND.
  const coinVal = (r, start) => { const H = def.hold, t = pick(r, start ? H.START : H.COIN); if (t[0] === 'v') return { kind: 'cash', v: +t.slice(1) };
    if (t === 'split') return { kind: 'split', v: +pick(r, H.SPLITV) }; return { kind: 'jack', tag: t, v: H.JP[t] }; };
  function hold(r, bet, k, base) { const H = def.hold, NR = 4, N = 5 * NR, cells = Array(N).fill(null), mark = Array(N).fill(1), steps = [];
    const open = () => cells.map((c, i) => c ? -1 : i).filter(i => i >= 0);
    const snap = () => cells.map((c, i) => c ? { kind: c.kind, v: c.v, tag: c.tag, m: c.m } : null);
    const mk = () => r() < 0.65 ? 2 : 3;
    function land(i, c, add) { c.m = c.kind === 'jack' ? 1 : mark[i]; mark[i] = 1; cells[i] = c; add.push(i);
      if (c.kind === 'split') { const c0 = Math.floor(i / NR), r0 = i % NR, nb = [[c0 - 1, r0], [c0 + 1, r0], [c0, r0 - 1], [c0, r0 + 1]].filter(([a, b]) => a >= 0 && a < 5 && b >= 0 && b < NR).map(([a, b]) => a * NR + b).filter(j => !cells[j]);
        for (let n = 0; n < 2 && nb.length; n++) { const j = nb.splice(Math.floor(r() * nb.length), 1)[0]; cells[j] = { kind: 'cash', v: c.v, m: mark[j] }; mark[j] = 1; add.push(j); } } }
    const add0 = []; base.grid.forEach((col, c) => col.forEach((s, row) => { if (s !== 'COIN') return; let i = c * NR + row; if (row >= NR) { const o = []; for (let y = 0; y < NR; y++) if (!cells[c * NR + y]) o.push(c * NR + y); if (!o.length) return; i = o[Math.floor(r() * o.length)]; } // a coin on a grown reel row lands in an open spot of its reel
      land(i, Object.assign({}, (base.cv && base.cv[c][row]) || coinVal(r, true)), add0); }));
    const m0 = open(); for (let n = 0; n < H.MARK0; n++) { const i = m0.splice(Math.floor(r() * m0.length), 1)[0]; mark[i] = mk(); }
    steps.push({ add: add0, marks: mark.slice(), left: 3, cells: snap() });
    let left = 3, guard = 0; while (left > 0 && open().length && guard++ < 200) { left--; const add = []; let extra = -1;
      for (const i of open()) if (r() < H.P) land(i, coinVal(r, false), add);
      for (const i of open()) if (mark[i] === 1 && r() < H.PM) mark[i] = mk();
      if (add.length) left = 3;
      const o = open(); if (o.length && r() < H.PX) { extra = o[Math.floor(r() * o.length)]; left++; }
      steps.push({ add, extra, marks: mark.slice(), left, cells: snap() }); }
    const full = !open().length; let sum = full ? H.GRAND : 0; cells.forEach(c => { if (c) sum += c.v * c.m; });
    return { steps, full, coins: cells.filter(Boolean).length, total: Math.round(sum * bet) }; } // coin values are plain multiples of the bet (no k), like a real cabinet
  // a bought spin with every free game it awards; mustang free games keep expanded reels wild to the end
  function feature(r, bet, k, base) {
    if (def.wheel && base.fg) { const tot = def.wheel.reduce((a, s) => a + s.w, 0); let x = r() * tot, i = 0; for (; i < def.wheel.length - 1; i++) { x -= def.wheel[i].w; if (x < 0) break; }
      const seg = def.wheel[i]; if (seg.t !== 'fg') { const amt = Math.round(seg.x * bet); return { free: [], wheel: { i, seg: { t: seg.t, x: seg.x } }, total: amt }; }
      const f = freeGames(r, bet, k, seg.n, []); return { free: f.free, wheel: { i, seg: { t: seg.t, n: seg.n } }, total: f.total }; }
    if (def.hold) { if (!base.fg) return { free: [], total: 0 }; const h = hold(r, bet, k, base); return { free: [], hold: h, total: h.total }; } const free = []; let left = base.fg, total = 0, n = 0; const sticky = def.expand ? base.expanded.slice() : [];
    return freeGames(r, bet, k, left, sticky); }
  function freeGames(r, bet, k, left, sticky, H, noRetrig) { const free = []; let total = 0, n = 0;
    while (left > 0 && n < 300) { left--; n++; const f = spin(r, bet, true, k, sticky, H); if (noRetrig) { f.fg = 0; } free.push(f); total += f.total; left += f.fg; if (def.expand) f.expanded.forEach(c => { if (!sticky.includes(c)) sticky.push(c); }); }
    return { free, total }; }
  // skilled player lands every move: pays the whole spin; unskilled: only scatter pays and bonuses
  function play(r, bet, k, skilled) { const base = spin(r, bet, false, k); const f = feature(r, bet, k, base), lw = base.total - base.scat;
    return { won: (skilled ? base.total : base.scat) + f.total, base: base.total, free: f.total, skill: lw, hit: base.total > 0, fg: base.fg > 0 }; }
  function rtp(n, seed, k, skilled) { const r = rng(seed || 99); let paid = 0, won = 0, base = 0, free = 0, sk = 0, offers = 0, hits = 0, fgs = 0, big = 0;
    for (let i = 0; i < n; i++) { const p = play(r, 100, k, skilled); paid += 100; won += p.won; base += p.base; free += p.free; sk += p.skill; if (p.skill) offers++; if (p.hit) hits++; if (p.fg) fgs++; if (p.won >= 1500) big++; }
    return { rtp: won / paid, base: base / paid, free: free / paid, skill: sk / paid, skillEvery: n / Math.max(1, offers), hit: hits / n, fgEvery: n / Math.max(1, fgs), bigEvery: n / Math.max(1, big) }; }
  const skillize = makeSkill(def, W, (g, m) => evaluate(g, m, 100, false, 1));
  // GROWING REELS (Stampede Gold). Dec 13 2026 first version grew all 5 reels; Dec 13 2026 3:10 PM Steve: "This just expanded. Look at the
  // real game. Make it right." Now built the way the arrow-growing buffalo games work: only the MIDDLE THREE reels grow. Each ARROW that lands
  // grows its reel one row (4 up to MAX) and the height stays with the player between spins (st.h). Above each middle reel is its own prize
  // at the top line; when a reel grows to the top it wins that prize and only that reel drops back to 4 (the others keep their height):
  //   reel 2 -> STAMPEDE (cash), reel 3 -> FREE GAMES (played on the reels as they stand, reel 3 at the top), reel 4 -> BIG STAMPEDE (cash).
  // Reels 1 and 5 are always 4 rows. Ways = 4 x h2 x h3 x h4 x 4 (1,024 up to 4 x 7 x 7 x 7 x 4 = 5,488).
  const RS = def.rise;
  function riseH(st) { return [0, 1, 2, 3, 4].map(c => RS.REELS.includes(c) && st && Array.isArray(st.h) ? Math.max(RS.MIN, Math.min(RS.MAX, st.h[c] | 0)) : RS.MIN); }
  function spinRise(r, bet, k, st) { const h = riseH(st);
    const base = spin(r, bet, false, k, [], h), arrows = base.grid.map((col, c) => RS.REELS.includes(c) ? col.filter(x => x === 'ARROW').length : 0), grown = h.map((v, c) => Math.min(RS.MAX, v + arrows[c]));
    const hit = grown.map((v, c) => v >= RS.MAX && h[c] < RS.MAX ? c : -1).filter(c => c >= 0) /* reels that reached the top this spin */;
    base.rise = { h, arrows, grown, hit, max: RS.MAX }; base._st = { h: grown }; return base; }
  function featureRise(r, bet, k, base) { const F = feature(r, bet, k, base), R0 = base.rise;
    if (!R0 || !R0.hit.length) return Object.assign(F, { st: base._st });
    const after = R0.grown.slice(); F.tops = []; F.runTotal = 0;
    for (const c of R0.hit) { const T = RS.TOP[c];
      if (T.t === 'run') { const H = R0.grown.slice(), f = freeGames(r, bet, k * RS.KRUN, T.n, [], H, true); // played on the reels as they stand; no retriggers
        F.run = { n: T.n, reels: [c], h: H }; F.free = (F.free || []).concat(f.free); F.total += f.total; F.runTotal += f.total; F.tops.push({ reel: c, t: 'run', name: T.name, n: T.n, total: f.total }); }
      else { const amount = Math.round(bet * +pick(r, T.x) * k); F.total += amount; F.runTotal += amount; F.tops.push({ reel: c, t: T.t, name: T.name, amount }); }
      after[c] = RS.MIN; }
    F.st = { h: after }; return F; }
  function playRise(r, bet, k, skilled, st) { const base = spinRise(r, bet, k, st), F = featureRise(r, bet, k, base), lw = base.total - base.scat;
    return { won: (skilled ? base.total : base.scat) + F.total, base: base.total, free: F.total, run: F.tops ? F.runTotal : 0, runs: F.tops ? F.tops.length : 0, tops: F.tops || [], st: F.st, skill: lw, fg: !!F.hold }; }
  function rtpRise(n, seed, k, skilled) { const r = rng(seed || 99); let paid = 0, won = 0, base = 0, free = 0, run = 0, runs = 0, holds = 0, st = null; const tc = {};
    for (let i = 0; i < n; i++) { const p = playRise(r, 100, k, skilled, st); st = p.st; paid += 100; won += p.won; base += p.base; free += p.free; run += p.run; runs += p.runs; if (p.fg) holds++; p.tops.forEach(t => { tc[t.t] = (tc[t.t] || 0) + 1; }); }
    return { rtp: won / paid, base: base / paid, free: free / paid, run: run / paid, runEvery: n / Math.max(1, runs), holdEvery: n / Math.max(1, holds), every: Object.fromEntries(Object.entries(tc).map(([t, v]) => [t, Math.round(n / v)])) }; }
  return Object.assign({ id: def.id, name: def.name, def, PAY, SCAT, RETRIG, W, spin, evaluate, nudge, shifted, feature, hold, play, rtp, skillize }, RS ? { rise: RS, spinRise, featureRise, playRise, rtpRise } : {});
}

const HOLD = { P: 0.035, PM: 0.012, MARK0: 1, PX: 0.04, GRAND: 1000, JP: { mini: 10, minor: 25, major: 100 },
  START: { v1: 30, v2: 25, v3: 16, v5: 10, v8: 6, v10: 4, v15: 2, v25: 1, mini: 1.5, minor: 0.5 },
  COIN: { v1: 30, v2: 25, v3: 16, v5: 10, v8: 6, v10: 4, v15: 2, v25: 1, mini: 2, minor: 0.8, major: 0.15, split: 3 },
  SPLITV: { 1: 4, 2: 4, 3: 3, 5: 2, 10: 1 } };
// SUNSET WHEEL (Ridge only, Dec 10 2026 — Steve: the three games were too alike): 3+ medallions spin a 12-slice prize wheel:
// cash (x bet), MINOR 25x, MAJOR 100x, or 8/12/15 free games where every wild carries 3x or 5x.
const WHEEL = [{ t: 'cash', x: 5, w: 10 }, { t: 'fg', n: 8, w: 13 }, { t: 'cash', x: 10, w: 12 }, { t: 'minor', x: 25, w: 4 }, { t: 'cash', x: 15, w: 9 }, { t: 'fg', n: 12, w: 7 },
  { t: 'cash', x: 8, w: 12 }, { t: 'major', x: 100, w: 0.7 }, { t: 'cash', x: 20, w: 7 }, { t: 'fg', n: 15, w: 4 }, { t: 'cash', x: 12, w: 10 }, { t: 'cash', x: 50, w: 2.2 }];
const STAMPEDE = { id: 'stampede', hold: HOLD, name: 'Stampede Gold', lines: 50, lineScale: 2.289, /* Dec 19 2026: 50 lines (was ways) */ multFree: [2, 3], rise: { MIN: 4, MAX: 7, REELS: [1, 2, 3], KRUN: 1.6,
    TOP: { 1: { t: 'stampede', name: 'STAMPEDE', x: { 25: 5, 40: 4, 55: 3, 80: 2, 120: 1 } }, 2: { t: 'run', name: 'FREE GAMES', n: 8 }, 3: { t: 'big', name: 'BIG STAMPEDE', x: { 60: 5, 90: 4, 140: 3, 240: 1.5, 500: 0.5 } } } },
  PAY: { BISON: [0.2, 0.8, 2, 6], EAGLE: [0, 0.48, 1.2, 4], COUGAR: [0, 0.4, 1, 3], WOLF: [0, 0.32, 0.8, 2], ELK: [0, 0.24, 0.6, 1.6],
    A: [0, 0.16, 0.4, 1], K: [0, 0.16, 0.4, 1], Q: [0, 0.08, 0.24, 0.6], J: [0, 0.08, 0.24, 0.6], T: [0, 0.08, 0.2, 0.4], N: [0, 0.08, 0.2, 0.4] },
  SCAT: { 3: [2, 8], 4: [10, 15], 5: [50, 20] }, RETRIG: { 2: 5, 3: 8, 4: 15, 5: 20 },
  W: [0, 1, 2, 3, 4].map(c => Object.assign({ BISON: 6, EAGLE: 5, COUGAR: 6, WOLF: 7, ELK: 8, A: 10, K: 10, Q: 11, J: 11, T: 12, N: 12 }, c >= 1 && c <= 3 ? { WILD: 6 } : {}, { COIN: 2.0 }, c >= 1 && c <= 3 ? { ARROW: 0.32 } : {})) }; // arrows land on the middle three reels only
STAMPEDE.WF = STAMPEDE.W.map(w => { const x = Object.assign({}, w); delete x.ARROW; return x; }); // no arrows in free games or the Stampede Run
const MUSTANG = { id: 'mustang', name: 'Mustang Wilds', lines: 50, lineScale: 2.486, /* Dec 19 2026: 50 lines (was ways) */ expand: true,
  PAY: { STALLION: [0.2, 1, 2.5, 8], PALOMINO: [0, 0.6, 1.5, 5], HAT: [0, 0.4, 1, 3], BOOTS: [0, 0.32, 0.8, 2.4], LASSO: [0, 0.24, 0.6, 1.6],
    A: [0, 0.16, 0.4, 1], K: [0, 0.16, 0.4, 1], Q: [0, 0.08, 0.24, 0.6], J: [0, 0.08, 0.24, 0.6], T: [0, 0.08, 0.2, 0.4] },
  SCAT: { 3: [2, 7], 4: [8, 10], 5: [40, 12] }, RETRIG: { 3: 4, 4: 6, 5: 8 },
  W: [0, 1, 2, 3, 4].map(c => Object.assign({ STALLION: 5, PALOMINO: 6, HAT: 7, BOOTS: 8, LASSO: 9, A: 11, K: 11, Q: 12, J: 12, T: 13 }, c >= 1 && c <= 3 ? { WILD: 0.75 } : {}, { COIN: 2.4 })) };

// Sunset Ridge Wilds: every WILD carries a multiplier, 2x or 3x in the base game and 3x or 5x in free games (they multiply together on a way)
const RIDGE = { id: 'ridge', wheel: WHEEL, name: 'RGV Sunset Ridge Wilds', lines: 50, lineScale: 2.25, /* Dec 19 2026: 50 lines (was ways) */ multBase: [2, 3], multFree: [3, 5], multP: 0.7,
  PAY: { BULL: [0.2, 0.8, 2, 6], BEAR: [0, 0.48, 1.2, 4], RAM: [0, 0.4, 1, 3], MOOSE: [0, 0.32, 0.8, 2], LYNX: [0, 0.24, 0.6, 1.6],
    A: [0, 0.16, 0.4, 1], K: [0, 0.16, 0.4, 1], Q: [0, 0.08, 0.24, 0.6], J: [0, 0.08, 0.24, 0.6], T: [0, 0.08, 0.2, 0.4] },
  SCAT: { 3: [2, 8], 4: [10, 12], 5: [50, 15] }, RETRIG: { 3: 5, 4: 8, 5: 10 },
  W: [0, 1, 2, 3, 4].map(c => Object.assign({ BULL: 6, BEAR: 6, RAM: 7, MOOSE: 8, LYNX: 9, A: 11, K: 11, Q: 12, J: 12, T: 13 }, c >= 1 && c <= 3 ? { WILD: 1.1 } : {}, { COIN: 2.4 })) };
RIDGE.WF = RIDGE.W.map(w => w.WILD ? Object.assign({}, w, { WILD: w.WILD * 3.5 }) : w); // free games: many more multiplier wilds
// LORD OF THE GULF (Dec 11 2026, Steve's video of an underwater sea-god slot: "can you make a game this good?"). Our own god, name and art.
// 5x3, 243 ways. 3+ sunken temples pay and start free games; in every free game the sea god's TRIDENT STRIKE turns 1-3 of reels 2-5 fully WILD.
const GULF = { id: 'gulf', name: 'Lord of the Gulf', lines: 50, lineScale: 0.921, /* Dec 19 2026: 50 lines (was ways) */ rows: 3, strike: { 1: 72, 2: 24, 3: 4 },
  PAY: { SEAHORSE: [0.32, 1.6, 4, 12.8], GALLEON: [0, 0.96, 2.4, 8], AMPHORA: [0, 0.64, 1.6, 4.8], HELMET: [0, 0.512, 1.28, 3.84],
    SCALLOP: [0, 0.256, 0.64, 1.6], CONCH: [0, 0.256, 0.64, 1.6], NAUTILUS: [0, 0.128, 0.384, 0.96], STARFISH: [0, 0.128, 0.384, 0.96] },
  SCAT: { 3: [2, 8], 4: [8, 10], 5: [40, 12] }, RETRIG: { 3: 5, 4: 8, 5: 10 },
  W: [0, 1, 2, 3, 4].map(c => Object.assign({ SEAHORSE: 4, GALLEON: 5, AMPHORA: 6, HELMET: 7, SCALLOP: 9, CONCH: 9, NAUTILUS: 10, STARFISH: 10 }, c >= 1 && c <= 3 ? { WILD: 2 } : {}, { COIN: 1.8 })) };
const games = { stampede: makeGame(STAMPEDE), mustang: makeGame(MUSTANG), ridge: makeGame(RIDGE), gulf: makeGame(GULF) };

// ---------------------------------------------------------------- 3x3 line game (Padre Reef Reels) ----------------------------------------
// 3 reels x 3 rows, 5 lines (3 rows + 2 diagonals). 3 of a kind on a line pays PAY x bet x k. Three jackpot symbols:
// BOAT = GRAND, REEL = MAJOR, SONAR = MINI (shared Rio Link progressive pools on the server; the prize is the pool's "$1 value" x bet / $1).
// BAR pays when any 3 BARs line up. Same "Move the wheel" nudge round (jackpot lines are never made by a nudge).
const LINES = [[[0, 0], [1, 0], [2, 0]], [[0, 1], [1, 1], [2, 1]], [[0, 2], [1, 2], [2, 2]], [[0, 0], [1, 1], [2, 2]], [[0, 2], [1, 1], [2, 0]]];
const JACK = { BOAT: 'grand', REEL: 'major', SONAR: 'mini' }; // Dec 11 2026: SONAR is the shared MINI (same 10x seed as before)
function makeLines(def) { const { PAY, W } = def;
  function evaluate(grid, bet, k) { const wins = [], jack = []; let total = 0;
    LINES.forEach((ln, li) => { const s = grid[ln[0][0]][ln[0][1]]; if (!ln.every(([c, r]) => grid[c][r] === s)) return;
      if (JACK[s]) { jack.push({ pot: JACK[s], line: li, cells: ln }); return; }
      const win = Math.round(PAY[s] * bet * k); if (win > 0) { wins.push({ s, n: 3, ways: 1, mult: 1, win, line: li, cells: ln }); total += win; } });
    return { grid, mult: grid.map(col => col.map(() => 1)), wins, jack, scat: 0, coins: 0, fg: 0, total }; }
  function spin(r, bet, free, k) { const WW = def.knob ? W.map(w => Object.assign({}, w, { [def.knob]: k || w[def.knob] })) : W;
    const grid = WW.map(w => [pick(r, w), pick(r, w), pick(r, w)]); const out = evaluate(grid, bet, def.knob ? 1 : (k || 1)); out.expanded = [];
    out.above = WW.map(w => pick(r, w)); out.below = WW.map(w => pick(r, w)); return out; }
  function shifted(grid, above, below, c, dir) { const g2 = grid.map(col => col.slice()); g2[c] = dir === 'up' ? [grid[c][1], grid[c][2], below[c]] : [above[c], grid[c][0], grid[c][1]]; return g2; }
  function nudge(res, bet, k) { const before = res.total; let best = 0, moves = [];
    for (let c = 0; c < 3; c++) for (const dir of ['up', 'down']) { const e = evaluate(shifted(res.grid, res.above, res.below, c, dir), bet, k); if (e.jack.length > res.jack.length) continue; const gain = e.total - before;
      if (gain > best) { best = gain; moves = [[c, dir]]; } else if (gain === best && gain > 0) moves.push([c, dir]); }
    return best >= bet * NUDGE_MIN ? { gain: best, moves } : null; }
  function feature() { return { free: [], total: 0 }; }
  // RTP check with jackpots paid at their seed values (per $1: grand 1000, major 100, minor 10)
  const SEED = { grand: 1000, major: 100, mini: 10 };
  function play(r, bet, k, skilled) { const base = spin(r, bet, false, k); const jp = base.jack.reduce((a, j) => a + SEED[j.pot] * bet, 0), auto = base.jack.length ? base.total : 0;
    return { won: (skilled ? base.total : auto) + jp, base: base.total, jack: jp, free: 0, skill: base.jack.length ? 0 : base.total, hit: base.total + jp > 0, fg: false }; }
  function rtp(n, seed, k, skilled) { const r = rng(seed || 99); let paid = 0, won = 0, base = 0, jack = 0, sk = 0, offers = 0, hits = 0, jh = { grand: 0, major: 0, minor: 0 };
    for (let i = 0; i < n; i++) { const p = play(r, 100, k, skilled); paid += 100; won += p.won; base += p.base; jack += p.jack; sk += p.skill; if (p.skill) offers++; if (p.hit) hits++; }
    return { rtp: won / paid, base: base / paid, jack: jack / paid, skill: sk / paid, skillEvery: n / Math.max(1, offers), hit: hits / n }; }
  const skillize = makeSkill(def, W, (g) => evaluate(g, 100, 1));
  return { id: def.id, name: def.name, lines: true, PAY, W, spin, evaluate, nudge, shifted, feature, play, rtp, SEED, skillize };
}
const REEF = { id: 'reef', name: 'Padre Reef Reels', knob: 'BAR',
  // Dec 11 2026 (Steve: "reef pays look off"): pays are EXACTLY this table x bet (no odd cents) and wins come about 1 spin in 3.
  // The payout setting moves the BAR weight on the reels (k = BAR weight, about 30 to 42) instead of shrinking the pays.
  PAY: { CAP: 100, SQUID: 50, SHRIMP: 25, POPPER: 15, WORM: 10, STAR: 5, SHELL: 3, BAR: 2 },
  W: [0, 1, 2].map(() => ({ BOAT: 0.5, REEL: 1.1, SONAR: 2.6, CAP: 2.6, SQUID: 3.2, SHRIMP: 4.2, POPPER: 5.5, WORM: 7, STAR: 10, SHELL: 14, BAR: 36 })) };
games.reef = makeLines(REEF);

// ---------------------------------------------------------------- Dragon of the Rio (Dec 11 2026) ----------------------------------------
// From Steve's video of a 5x3, 50-line fireball game, with our own theme. 5 reels x 3 rows, 50 lines (bet split across the lines).
// DRAGON lands stacked (a whole reel of dragons). WILD (dragon pearl) on reels 2-4 stands in for any symbol but COIN.
// COIN = fireball carrying a cash value (x bet) or MINI/MINOR; 6+ fireballs start a hold & spin on all 15 spots: 3 respins, new
// fireball resets to 3, a MAJOR fireball can land in the bonus, all 15 = GRAND. Same skill rule as the other games.
const LINES50 = (() => { const all = []; const rec = (p) => { if (p.length === 5) { all.push(p.slice()); return; } const last = p[p.length - 1];
    for (const d of [0, -1, 1]) { const r = last + d; if (r >= 0 && r <= 2) { p.push(r); rec(p); p.pop(); } } }; for (const r0 of [1, 0, 2]) rec([r0]);
  const score = p => p.reduce((a, r, i) => a + (i ? Math.abs(r - p[i - 1]) : 0), 0); return all.sort((a, b) => score(a) - score(b)).slice(0, 50); })();
// 50 lines for a 5x4 window (Rio Blaze Fireball): the 4 straight rows first, then the smoothest zig-zags (each step moves at most one row), fixed order
const LINES50_4 = (() => { const paths = []; for (let r0 = 0; r0 < 4; r0++) (function go(p) { if (p.length === 5) { paths.push(p.slice()); return; } const last = p[p.length - 1]; for (const d of [0, -1, 1]) { const r = last + d; if (r >= 0 && r < 4) { p.push(r); go(p); p.pop(); } } })([r0]);
  const cost = p => { let c = 0; for (let i = 1; i < 5; i++) c += Math.abs(p[i] - p[i - 1]); return c; }, key = p => p.join('');
  return paths.sort((a, b) => cost(a) - cost(b) || key(a).localeCompare(key(b))).slice(0, 50); })();
function makeDragon(def) { const { PAY, W } = def, NC = 5, NR = def.rows || 3, NL = 50, LINES = NR === 4 ? LINES50_4 : LINES50; // rows 4: Rio Blaze Fireball (5x4, like Steve's video)
  const coinVal = (r, start) => { const H = def.hold, t = pick(r, start ? H.START : H.COIN); if (t[0] === 'v') return { kind: 'cash', v: +t.slice(1) }; return { kind: 'jack', tag: t, v: H.JP[t] }; };
  function evaluate(grid, mult, bet, free, k) { k = k || 1; const wins = []; let total = 0; const lb = bet / NL;
    LINES.forEach((ln, li) => { let s = null, n = 0; for (let c = 0; c < NC; c++) { const g = grid[c][ln[c]]; if (g === 'COIN') break;
        if (g === 'WILD' && c > 0) { n++; continue; } if (s === null) { s = g; n++; continue; } if (g === s) n++; else break; }
      if (!s || s === 'WILD' || n < 3 || !PAY[s]) return; const win = Math.round(PAY[s][n - 3] * lb * k); if (win > 0) { wins.push({ s, n, ways: 1, mult: 1, win, line: li, cells: ln.slice(0, n).map((r, c) => [c, r]) }); total += win; } });
    const coins = grid.reduce((a, col) => a + col.filter(x => x === 'COIN').length, 0);
    return { grid, mult: grid.map(col => col.map(() => 1)), wins, scat: 0, coins, fg: coins >= def.hold.TRIGGER ? 1 : 0, total }; }
  function spin(r, bet, free, k) { const grid = [], expanded = [];
    for (let c = 0; c < NC; c++) { if (r() < def.STACK) { const SS = def.STACKSYM || 'DRAGON'; grid.push(Array(NR).fill(SS)); expanded.push(c); continue; }
      const col = []; for (let row = 0; row < NR; row++) col.push(pick(r, W[c])); grid.push(col); }
    const out = evaluate(grid, null, bet, false, k); out.expanded = expanded; out.stacks = expanded.slice();
    out.cv = grid.map(col => col.map(s => s === 'COIN' ? coinVal(r, true) : null));
    out.above = W.map(w => pick(r, w)); out.below = W.map(w => pick(r, w)); out.jack = []; return out; }
  // Rio Blaze Fireball (Dec 11 2026, from Steve's machine videos): the hold & spin board grows. 5 wide, the 3 reel rows open plus
  // up to 4 locked rows on top; each locked row opens once enough fireballs are on the board (H.GROW.UNLOCK). Cells are row-major on a
  // 7-row board (row 0 = top); the reels are rows 4-6. 3 spins, reset by every new fireball; fill all 35 for the GRAND.
  function growHold(r, bet, k, base) { const H = def.hold, G = H.GROW, R7 = G.ROWS, N = NC * R7, cells = Array(N).fill(null), steps = []; let rows = NR;
    const open = () => { const o = []; for (let i = (R7 - rows) * NC; i < N; i++) if (!cells[i]) o.push(i); return o; }, cnt = () => cells.filter(Boolean).length;
    const unlock = () => { let u = 0; while (rows < R7 && cnt() >= G.UNLOCK[rows - NR]) { rows++; u++; } return u; }, snap = () => cells.map(c => c ? { kind: c.kind, v: c.v, tag: c.tag, m: 1 } : null);
    const add0 = []; base.grid.forEach((col, c) => col.forEach((sy, row) => { if (sy === 'COIN') { const i = (R7 - NR + row) * NC + c; cells[i] = Object.assign({}, (base.cv && base.cv[c][row]) || coinVal(r, true)); add0.push(i); } }));
    steps.push({ add: add0, left: 3, rows, unlocked: unlock(), cells: snap() }); steps[0].rows = rows; let left = 3, guard = 0;
    while (left > 0 && open().length && guard++ < 300) { left--; const add = []; for (const i of open()) if (r() < H.P) { cells[i] = coinVal(r, false); add.push(i); } if (add.length) left = 3; const u = unlock(); steps.push({ add, left, rows, unlocked: u, cells: snap() }); }
    const full = cells.every(Boolean); let sum = full ? H.GRAND : 0; cells.forEach(c => { if (c) sum += c.v; });
    return { grow: true, steps, rows, need: G.UNLOCK, cols: NC, maxRows: R7, full, coins: cnt(), total: Math.round(sum * bet) }; }
  function hold(r, bet, k, base) { if (def.hold.GROW) return growHold(r, bet, k, base); const H = def.hold, N = NC * NR, cells = Array(N).fill(null), steps = [], mark = Array(N).fill(1);
    const open = () => cells.map((c, i) => c ? -1 : i).filter(i => i >= 0), snap = () => cells.map(c => c ? { kind: c.kind, v: c.v, tag: c.tag, m: 1 } : null);
    const add0 = []; base.grid.forEach((col, c) => col.forEach((s, row) => { if (s === 'COIN') { const i = c * NR + row; cells[i] = Object.assign({}, (base.cv && base.cv[c][row]) || coinVal(r, true)); add0.push(i); } }));
    steps.push({ add: add0, marks: mark.slice(), left: 3, cells: snap() }); let left = 3, guard = 0;
    while (left > 0 && open().length && guard++ < 200) { left--; const add = []; for (const i of open()) if (r() < H.P) { cells[i] = coinVal(r, false); add.push(i); } if (add.length) left = 3; steps.push({ add, extra: -1, marks: mark.slice(), left, cells: snap() }); }
    const full = !open().length; let sum = full ? H.GRAND : 0; cells.forEach(c => { if (c) sum += c.v; });
    return { steps, full, coins: cells.filter(Boolean).length, total: Math.round(sum * bet) }; }
  function feature(r, bet, k, base) { if (!base.fg) return { free: [], total: 0 }; const h = hold(r, bet, k, base); return { free: [], hold: h, total: h.total }; }
  function shifted(grid, above, below, c, dir) { const g2 = grid.map(col => col.slice()); g2[c] = dir === 'up' ? grid[c].slice(1).concat([below[c]]) : [above[c]].concat(grid[c].slice(0, -1)); return g2; }
  function play(r, bet, k, skilled) { const base = spin(r, bet, false, k), f = feature(r, bet, k, base); return { won: (skilled ? base.total : 0) + f.total, base: base.total, free: f.total, skill: base.total, hit: base.total > 0, fg: base.fg > 0 }; }
  function rtp(n, seed, k, skilled) { const r = rng(seed || 99); let paid = 0, won = 0, base = 0, free = 0, hits = 0, fgs = 0; for (let i = 0; i < n; i++) { const p = play(r, 5000, k, skilled); paid += 5000; won += p.won; base += p.base; free += p.free; if (p.hit) hits++; if (p.fg) fgs++; }
    return { rtp: won / paid, base: base / paid, free: free / paid, hit: hits / n, fgEvery: n / Math.max(1, fgs) }; }
  const skillize = makeSkill(def, W, (g, m) => evaluate(g, m, 5000, false, 1));
  return { id: def.id, name: def.name, dragon: true, PAY, W, spin, evaluate, shifted, feature, hold, play, rtp, skillize, nudge: () => null }; }
const DRAGON = { id: 'dragon', name: 'Dragon of the Rio', STACK: 0.1,
  // pays per line, in line bets (bet / 50), for 3 / 4 / 5 of a kind
  PAY: { DRAGON: [50, 200, 1000], KOI: [30, 100, 400], LANTERN: [25, 80, 300], INGOT: [20, 60, 200], TURTLE: [15, 50, 150], A: [10, 30, 100], K: [10, 30, 100], Q: [8, 25, 80], J: [8, 25, 80] },
  W: [0, 1, 2, 3, 4].map(c => Object.assign({ DRAGON: 2, KOI: 4, LANTERN: 5, INGOT: 6, TURTLE: 7, A: 10, K: 10, Q: 11, J: 11 }, c >= 1 && c <= 3 ? { WILD: 5 } : {}, { COIN: 10 })),
  hold: { TRIGGER: 6, P: 0.06, GRAND: 1000, JP: { mini: 10, minor: 25, major: 100 },
    START: { v1: 30, v2: 24, v3: 16, v5: 10, v8: 6, v10: 4, v15: 2, v25: 1, mini: 1.5, minor: 0.5 },
    COIN: { v1: 30, v2: 24, v3: 16, v5: 10, v8: 6, v10: 4, v15: 2, v25: 1, mini: 2, minor: 0.8, major: 0.15 } } };
games.dragon = makeDragon(DRAGON);
// RIO BLAZE FIREBALL (Dec 11 2026, Steve's two machine videos; "call it rio blaze fireball"): 5x3, 50 lines, own RGV border-town
// symbols, stacked guitars; 6+ fireballs start the FIREBALL HOLD & SPIN whose board grows from 3 rows to 7 (rows unlock at 8/12/16/20 fireballs).
const BLAZE = { id: 'blaze', name: 'Rio Blaze Fireball', rows: 4, STACK: 0.08, STACKSYM: 'GUITAR',
  PAY: { GUITAR: [50, 200, 1000], BOOTS: [30, 100, 400], CHILI: [25, 80, 300], CACTUS: [20, 60, 200], A: [10, 30, 100], K: [10, 30, 100], Q: [8, 25, 80], J: [8, 25, 80], T: [6, 20, 60] },
  W: [0, 1, 2, 3, 4].map(c => Object.assign({ GUITAR: 2, BOOTS: 4, CHILI: 5, CACTUS: 6, A: 9, K: 9, Q: 10, J: 10, T: 11 }, c >= 1 && c <= 3 ? { WILD: 5 } : {}, { COIN: 6.8 })),
  hold: { TRIGGER: 6, P: 0.05, GRAND: 1000, JP: { mini: 10, minor: 25, major: 100 }, GROW: { ROWS: 8, UNLOCK: [10, 14, 18, 22] },
    START: { v1: 30, v2: 24, v3: 16, v5: 10, v8: 6, v10: 4, v15: 2, v25: 1, mini: 1.5, minor: 0.5 },
    COIN: { v1: 30, v2: 24, v3: 16, v5: 10, v8: 6, v10: 4, v15: 2, v25: 1, mini: 2, minor: 0.8, major: 0.15 } } };
games.blaze = makeDragon(BLAZE);

// ---------------------------------------------------------------- RIO FIRECRACKERS (Dec 11 2026, Steve: "Build this one exactly the same with the
// fireworks and bonuses" — from his video of a firecracker hold & spin game; our own names, art and numbers) ------------------------------
// 5x3, 50 lines (like Dragon). Above the reels hang 4 firecracker strings: TRIPLE (purple), BOOST (blue), DOUBLE (red), EXTRA (green).
// Every coin that lands is one of 4 colors and shoots a firework into that color's string; a string that fills (FULL launches) lights ACTIVE and stays lit until the next bonus.
// 6+ coins start the FIRECRACKER HOLD & SPIN on a board split into 4 colored zones; each lit string powers its zone:
//   TRIPLE: purple-zone coins x3 · DOUBLE: red-zone coins x2 · BOOST: coins land twice as often in the blue zone · EXTRA: 4 spins, not 3.
// Strings reset after the bonus. Their fill is kept on the server per player and bet mode (state passed in and returned).
const FIRE_ZONES = { green: [0, 1, 3, 4], blue: [6, 9, 12, 13], red: [7, 10, 11, 14], purple: [2, 5, 8] }; // cell = col * 3 + row
const FIRE_STR = ['triple', 'boost', 'double', 'extra']; // purple, blue, red, green
function makeFire(def) { const D = makeDragon(def), H = def.hold, NC = 5, NR = 3, N = 15;
  const zoneOf = i => Object.keys(FIRE_ZONES).find(z => FIRE_ZONES[z].includes(i));
  const coinVal = (r, start) => { const t = pick(r, start ? H.START : H.COIN); if (t[0] === 'v') return { kind: 'cash', v: +t.slice(1) }; return { kind: 'jack', tag: t, v: H.JP[t] }; };
  const fresh = () => ({ fill: [0, 0, 0, 0] });
  // fire state: { fill: [0..FULL x4] }; a full string is ACTIVE
  // Dec 11 2026 (Steve: "the fire crackers are on fire as they get sent coins of their color. every coin of their color even when it is not winning"):
  // every coin has a color (purple / blue / red / green, picked by SW) and every coin that lands shoots into its own color's string.
  function launch(r, base, st) { st = st && Array.isArray(st.fill) ? { fill: st.fill.slice(0, 4).map(x => Math.max(0, Math.min(H.FULL, x | 0))) } : fresh(); const shots = [];
    base.grid.forEach((col, c) => col.forEach((s, row) => { if (s !== 'COIN') return; const cv = base.cv && base.cv[c][row]; if (!cv) return;
      let u = r() * H.SW.reduce((a, b) => a + b, 0), i = 3; for (let j = 0; j < 4; j++) { u -= H.SW[j]; if (u < 0) { i = j; break; } } cv.col = i;
      const was = st.fill[i]; if (was < H.FULL) st.fill[i]++; shots.push({ c, row, to: i, full: was >= H.FULL }); })); return { st, shots }; }
  function hold(r, bet, k, base, act) { const cells = Array(N).fill(null), steps = [], on = { triple: act[0], boost: act[1], double: act[2], extra: act[3] }, SP = on.extra ? 4 : 3;
    const mult = i => { const z = zoneOf(i); return z === 'purple' && on.triple ? 3 : z === 'red' && on.double ? 2 : 1; };
    const open = () => cells.map((c, i) => c ? -1 : i).filter(i => i >= 0), snap = () => cells.map((c, i) => c ? { kind: c.kind, v: c.v, tag: c.tag, m: c.kind === 'cash' ? mult(i) : 1 } : null);
    const add0 = []; base.grid.forEach((col, c) => col.forEach((s, row) => { if (s === 'COIN') { const i = c * NR + row; cells[i] = Object.assign({}, (base.cv && base.cv[c][row]) || coinVal(r, true)); add0.push(i); } }));
    const marks = Array.from({ length: N }, (_, i) => mult(i)); // empty spots show their zone's multiplier
    steps.push({ add: add0, marks, left: SP, cells: snap() }); let left = SP, guard = 0;
    while (left > 0 && open().length && guard++ < 200) { left--; const add = []; for (const i of open()) { const p = H.P * (on.boost && zoneOf(i) === 'blue' ? 2 : 1); if (r() < p) { cells[i] = coinVal(r, false); add.push(i); } }
      if (add.length) left = SP; steps.push({ add, extra: -1, marks, left, cells: snap() }); }
    const full = !open().length; let sum = full ? H.GRAND : 0; cells.forEach((c, i) => { if (c) sum += c.v * (c.kind === 'cash' ? mult(i) : 1); });
    return { steps, full, zones: FIRE_ZONES, active: FIRE_STR.filter((s, i) => act[i]), spins: SP, coins: cells.filter(Boolean).length, total: Math.round(sum * bet) }; }
  // spin with state: returns base + fire info; feature uses the strings that were lit going into the bonus (including ones this spin filled)
  function spinFire(r, bet, k, st) { const base = D.spin(r, bet, false, k); const L = launch(r, base, st); base.fire = { fill: L.st.fill.slice(), full: H.FULL, shots: L.shots }; base._st = L.st; return base; }
  // Dec 11 2026 (Steve: "The firecracker start from the bottom to the top. Once all burnt to the top starts the bonus"): a string that burns all
  // the way up starts the FIRECRACKER HOLD & SPIN right away (with that string's power on), same as 6+ coins. h.by says which started it.
  function featureFire(r, bet, k, base) { const st = base._st || fresh(), act = st.fill.map(x => x >= H.FULL), burnt = act.some(Boolean);
    if (!base.fg && !burnt) return { free: [], total: 0, st: base._st };
    const h = hold(r, bet, k, base, act); h.by = base.fg ? 'coins' : 'string'; return { free: [], hold: h, total: h.total, st: fresh() }; }
  function play(r, bet, k, skilled, st) { const base = spinFire(r, bet, k, st), f = featureFire(r, bet, k, base); return { won: (skilled ? base.total : 0) + f.total, base: base.total, free: f.total, hit: base.total > 0, fg: base.fg > 0, st: f.st }; }
  function rtp(n, seed, k, skilled) { const r = rng(seed || 99); let st = fresh(), paid = 0, won = 0, base = 0, free = 0, hits = 0, fgs = 0, acts = 0;
    for (let i = 0; i < n; i++) { const p = play(r, 5000, k, skilled, st); st = p.st; paid += 5000; won += p.won; base += p.base; free += p.free; if (p.hit) hits++; if (p.fg) fgs++; }
    return { rtp: won / paid, base: base / paid, free: free / paid, hit: hits / n, fgEvery: n / Math.max(1, fgs) }; }
  return Object.assign({}, D, { id: def.id, name: def.name, fire: true, spinFire, featureFire, feature: featureFire, hold, play, rtp, fresh }); }
// SW: how often a firework goes to TRIPLE / BOOST / DOUBLE / EXTRA (EXTRA fills fastest, TRIPLE slowest)
const FIRE = { id: 'fire', name: 'Rio Firecrackers', STACK: 0.06, STACKSYM: 'LION',
  PAY: { LION: [50, 200, 1000], DRUM: [30, 100, 400], FAN: [25, 80, 300], COINS: [20, 60, 200], A: [10, 30, 100], K: [10, 30, 100], Q: [8, 25, 80], J: [8, 25, 80], T: [6, 20, 60] },
  W: [0, 1, 2, 3, 4].map(c => Object.assign({ LION: 2, DRUM: 4, FAN: 5, COINS: 6, A: 10, K: 10, Q: 11, J: 11, T: 12 }, c >= 1 && c <= 3 ? { WILD: 5 } : {}, { COIN: 11 })),
  hold: { TRIGGER: 6, FULL: 120, SW: [1, 1.6, 2.2, 3], P: 0.05, GRAND: 1000, JP: { mini: 10, minor: 25, major: 100 },
    START: { v1: 30, v2: 24, v3: 16, v5: 10, v8: 6, v10: 4, v15: 2, v25: 1, mini: 1.5, minor: 0.5 },
    COIN: { v1: 30, v2: 24, v3: 16, v5: 10, v8: 6, v10: 4, v15: 2, v25: 1, mini: 2, minor: 0.8, major: 0.15 } } };
games.fire = makeFire(FIRE);

// ---------------------------------------------------------------- Rio Link (Dec 11 2026, Steve: "Need progressive that all games have matching
// and can win. Spin the wheels and other progressive ways to win") ------------------------------------------------------------------------
// One set of GRAND / MAJOR / MINOR / MINI pools shared by every slot game (play and cash pools stay apart on the server).
// Any paid spin in any game can light the Rio Link JACKPOT WHEEL (1 in LINK.P spins); it always lands on a jackpot.
// Seeds, in x bet: GRAND 1000, MAJOR 100, MINOR 25, MINI 10 (the same values the hold & spin and Sunset Wheel jackpots already used).
const LINK_SEEDX = { grand: 1000, major: 100, minor: 25, mini: 10 };
const LINK = { P: 1 / 1000, SEG: ['mini', 'minor', 'mini', 'major', 'mini', 'minor', 'mini', 'grand', 'mini', 'minor', 'mini', 'major', 'mini', 'minor', 'mini', 'minor'],
  W: { mini: 70, minor: 22, major: 7, grand: 1 } };
function linkWheel(r) { if (r() >= LINK.P) return null; const pot = pick(r, LINK.W), idx = LINK.SEG.map((s, i) => s === pot ? i : -1).filter(i => i >= 0);
  return { pot, i: idx[Math.floor(r() * idx.length)] }; }
const LINK_COST = (() => { const w = LINK.W, t = Object.values(w).reduce((a, b) => a + b, 0); let e = 0; for (const k in w) e += w[k] / t * LINK_SEEDX[k]; return LINK.P * e; })();
// PADRE REEF "CAST THE LINES" bonus (Dec 11 2026, Steve: "Reef bonus should be a boat with fishing lines catching fish as they swim by
// with $ amounts"). Dec 19 2026 (Steve: "Should be below the water and you catch until all lines break from a fish. 5 lines to start."):
// 1 in FISH.P reef spins the boat drops FISH.LINES lines under the water. Fish keep biting; each bite is landed (pays its cash value,
// x bet) or the fish breaks that line. The bonus ends when every line is broken (FISH.MAX bites at most). A landed fish can be a gold
// MINI or MINOR jackpot fish (paid from the shared pools). fish[] lists the bites in order: { line, kind, v, caught, pot? }.
const FISH = { P: 1 / 250, LINES: 5, LAND: 0.5, MAX: 40, V: { 1: 20, 2: 25, 3: 20, 5: 15, 8: 8, 10: 6, 15: 3, 25: 2, 50: 1 }, GOLD: { mini: 0.015, minor: 0.003 } };
function fishBonus(r) { if (r() >= FISH.P) return null; const fish = [], alive = Array.from({ length: FISH.LINES }, (_, i) => i);
  while (alive.length && fish.length < FISH.MAX) { const k = Math.floor(r() * alive.length), line = alive[k];
    const f = { line, lane: line, kind: ['red', 'trout', 'mahi'][Math.floor(r() * 3)], v: +pick(r, FISH.V), caught: r() < FISH.LAND };
    if (f.caught) { const g = r(); if (g < FISH.GOLD.minor) f.pot = 'minor'; else if (g < FISH.GOLD.minor + FISH.GOLD.mini) f.pot = 'mini'; }
    else alive.splice(k, 1); // that fish broke the line
    fish.push(f); }
  return { fish, lines: FISH.LINES }; }
// expected fish landed per bonus: landings before the last line breaks (negative binomial), cut off at FISH.MAX bites
const FISH_CATCH = (() => { let P = new Map([['0,0', 1]]), ev = 0; for (let n = 0; n < FISH.MAX; n++) { const N = new Map();
    for (const [key, pr] of P) { const [c, b] = key.split(',').map(Number); if (b >= FISH.LINES) continue;
      const up = (k, v) => N.set(k, (N.get(k) || 0) + v); up((c + 1) + ',' + b, pr * FISH.LAND); ev += pr * FISH.LAND; up(c + ',' + (b + 1), pr * (1 - FISH.LAND)); }
    P = N; } return ev; })();
const FISH_COST = (() => { const t = Object.values(FISH.V).reduce((a, b) => a + b, 0); let ev = 0; for (const v in FISH.V) ev += FISH.V[v] / t * v;
  const gold = FISH.GOLD.mini + FISH.GOLD.minor, per = (1 - gold) * ev + FISH.GOLD.mini * LINK_SEEDX.mini + FISH.GOLD.minor * LINK_SEEDX.minor; return FISH.P * FISH_CATCH * per; })();
module.exports = Object.assign({ FIRE, FIRE_ZONES, FIRE_STR, LINK, LINK_SEEDX, LINK_COST, linkWheel, FISH, FISH_COST, FISH_CATCH, fishBonus, HOLD, WHEEL, LINES50, rng, games, makeGame, makeLines, makeDragon, NUDGE_MIN, JACK }, games.stampede);
