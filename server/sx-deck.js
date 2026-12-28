'use strict';
// GAMEDAY CARDS: the deck (Dec 27 2026). 52 cards made of real game lines. The suit is the kind of line, the rank is how hard it is to hit: a deuce
// lands about 85 times in 100, an ace about 13. Lines and prices are OURS, worked from the Oddable line with a simple bell curve. Pure: no clock, no network.
const X = require('./sx-espn');
const P = { 2: .85, 3: .79, 4: .73, 5: .67, 6: .61, 7: .55, 8: .49, 9: .43, 10: .37, 11: .31, 12: .25, 13: .19, 14: .13 };
const SIG = { nfl: [13.5, 13.5], ncaaf: [16, 17], nba: [12, 18], ncaab: [11, 17], nhl: [2.4, 2.3], mlb: [4.2, 4.4], demo: [12, 14] }; // spread of the final margin and of the total
const FIRST = { nfl: 2, ncaaf: 2, nba: 2, ncaab: 1, nhl: 2, mlb: 5, demo: 2 }, FRAC = { mlb: 5 / 9, nhl: 2 / 3 }; // how many periods make the first part, and its share of the game
const FIRST_SAY = { nhl: 'after two periods', mlb: 'after five innings' }, UNIT = { nhl: 'goals', mlb: 'runs' }, MK = { S: 'sp', H: 'ou', D: 'tt', C: 'h1' };
const VOID_MS = 36 * 3600e3, LEAD = lg => lg === 'demo' ? 20e3 : 300e3;
const cdf = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), q = 0.3989422804 * Math.exp(-z * z / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return z > 0 ? 1 - q : q; };
const inv = p => { let a = -8, b = 8; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (cdf(m) < p) a = m; else b = m; } return (a + b) / 2; };
const shuffle = (a, rand) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const imp = v => v < 0 ? -v / (100 - v) : 100 / (v + 100);
// the game's expected home margin and total, or null when it has no usable lines
function model(g) { const o = g && g.odds, S = g && SIG[g.lg]; if (!o || !S || !o.ou || !(o.ou.line > 0)) return null;
  let mu = null; const ml = () => { if (o.ml && o.ml.home && o.ml.away) { const h = imp(o.ml.home), a = imp(o.ml.away); mu = S[0] * inv(h / (h + a)); } }; if (g.lg === 'nhl' || g.lg === 'mlb') ml(); /* puck line and run line are nearly always 1.5, so the moneyline says more there */ if (mu == null && o.sp && Number.isFinite(o.sp.home)) mu = -o.sp.home; if (mu == null) ml();
  return mu == null ? null : { mu, ou: o.ou.line, SM: S[0], ST: S[1] }; }
const usable = (g, now) => !!g && g.state === 'pre' && !g.off && g.start > now + LEAD(g.lg) && !!model(g);
const price = p => { const v = p > 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p; return Math.round(v / 5) * 5 || 100; };
const signed = l => (l > 0 ? '+' : '') + l;

// one possible card: the line on this game and side whose chance is nearest to `want`, never a whole number (so nothing ties)
function offer(g, M, mk, ha, ov, want) { const F = FRAC[g.lg] || 0.5, sign = ha === 'away' ? -1 : 1; let m, s;
  if (mk === 'sp') { m = sign * M.mu; s = M.SM; } else if (mk === 'h1') { m = sign * M.mu * F; s = M.SM * Math.sqrt(F); } else if (mk === 'ou') { m = M.ou; s = M.ST; } else { m = (M.ou + sign * M.mu) / 2; s = M.ST * 0.72; }
  const pts = mk === 'ou' || mk === 'tt', under = pts && ov === 'under'; let cut = Math.floor(m + s * inv(under ? want : 1 - want)) + 0.5; const okLine = !pts || cut > 0; if (!okLine) cut = 0.5;
  const above = 1 - cdf((cut - m) / s), p = under ? 1 - above : above; return { g, mk, ha, side: pts ? ov : ha, line: pts ? cut : -cut, p, err: Math.abs(p - want), okLine, key: [g.lg, g.id, mk, pts && mk === 'ou' ? '' : ha, pts ? ov : '', cut].join('|') }; }
function buildDeck(games, rand, now) { const L = games.filter(g => usable(g, now)).map(g => ({ g, M: model(g) })); if (L.length < 2) return { error: 'Not enough games with lines on that day' };
  const used = new Map(), taken = new Set(), deck = [];
  for (const s of 'SHDC') for (const r of shuffle(Object.keys(P).map(Number), rand)) { const mk = MK[s], all = [];
    for (const { g, M } of L) for (const ha of mk === 'ou' ? [''] : ['home', 'away']) for (const ov of mk === 'ou' || mk === 'tt' ? ['over', 'under'] : ['']) all.push(offer(g, M, mk, ha, ov, P[r]));
    // a fair line not dealt yet comes first, then the game used least so far; low scoring sports cannot always land near the chance, so then the nearest one
    const tier = o => !o.okLine ? 3 : taken.has(o.key) ? 2 : o.err > 0.06 ? 1 : 0, uses = o => used.get(o.g.lg + '|' + o.g.id) || 0;
    const o = shuffle(all, rand).map(x => ({ x, t: tier(x), u: uses(x) })).sort((a, b) => a.t - b.t || (a.t ? a.x.err - b.x.err : a.u - b.u))[0].x, g = o.g, T = o.ha ? g[o.ha] : null, team = T ? T.short || T.name || T.abbr : '';
    taken.add(o.key); used.set(g.lg + '|' + g.id, uses(o) + 1);
    const label = mk === 'ou' ? (o.side === 'over' ? 'Over ' : 'Under ') + o.line : mk === 'tt' ? `${team} ${o.side} ${o.line} ${UNIT[g.lg] || 'points'}` : team + ' ' + signed(o.line) + (mk === 'h1' ? ' ' + (FIRST_SAY[g.lg] || 'at the half') : '');
    deck.push({ id: r + s, r, s, lg: g.lg, gid: g.id, day: g.day || '', mk, side: o.side, team: T ? T.abbr : '', ha: o.ha, line: o.line, p: Math.round(o.p * 1000) / 1000, am: price(o.p), label,
      sub: `${g.lg === 'demo' ? 'PRACTICE' : g.lg === 'ncaaf' ? 'NCAAF' : g.lg === 'ncaab' ? 'NCAAB' : X.LG[g.lg].name} · ${g.away.abbr} @ ${g.home.abbr}`, start: g.start }); }
  return deck; }

// 'hit' | 'miss' | null while the game has not decided it. A game that is called off, or still not over 36 hours after its start, is a miss marked void.
// A delay (state 'pre' or 'in') is not called off: the card waits, and the 36 hours look after it.
const sum = (a, n) => a.slice(0, n).reduce((x, y) => x + y, 0);
function settle(c, g, now) { const dead = () => { c.void = true; return 'miss'; };
  if (g && g.off && g.state === 'post') return dead();
  if (g && c.mk === 'h1') { const F = FIRST[c.lg], h = g.home.ls || [], a = g.away.ls || []; if (g.done ? h.length && a.length : g.period > F && h.length >= F && a.length >= F) return ((sum(h, F) - sum(a, F)) * (c.ha === 'away' ? -1 : 1) + c.line > 0) ? 'hit' : 'miss'; }
  else if (g && g.done && g.home.score != null && g.away.score != null) { const h = g.home.score, a = g.away.score; if (c.mk === 'sp') return ((h - a) * (c.ha === 'away' ? -1 : 1) + c.line > 0) ? 'hit' : 'miss';
    const v = c.mk === 'ou' ? h + a : c.ha === 'away' ? a : h; return (c.side === 'over' ? v > c.line : v < c.line) ? 'hit' : 'miss'; }
  return now != null && now > c.start + VOID_MS ? dead() : null; }
const bjValue = r => r === 14 ? 11 : Math.min(r, 10);
const bjTotal = cards => { let t = 0, a = 0; for (const c of cards) { t += bjValue(c.r); if (c.r === 14) a++; } while (t > 21 && a) { t -= 10; a--; } return t; };
module.exports = { P, SIG, FIRST, VOID_MS, LEAD, buildDeck, settle, usable, model, shuffle, bjValue, bjTotal, price };
