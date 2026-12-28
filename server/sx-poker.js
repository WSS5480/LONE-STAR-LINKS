'use strict';
// GAMEDAY CARDS: poker value of the cards that HIT (Dec 27 2026). casino-holdem.js needs at least 5 cards and one deck; here a hand can have 0 to 10
// cards, and Scoreboard Poker can hold the same card twice, so this file ranks any number of cards. A card is { r: 2..14, s: 'S'|'H'|'D'|'C' }.
// rank = [category, ...tiebreak]: -1 nothing, 0 high card, 1 pair, 2 two pair, 3 trips, 4 straight, 5 flush, 6 full house, 7 quads, 8 straight flush.
const NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];
const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; }; // a missing kicker is the lowest
function rankOf(cs) { if (!cs.length) return [-1]; const v = cs.map(c => c.r).sort((a, b) => b - a), cnt = {}; v.forEach(x => { cnt[x] = (cnt[x] || 0) + 1; });
  const g = Object.entries(cnt).map(([r, n]) => [n, +r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]), kick = g.map(x => x[1]), n0 = g[0][0], n1 = g[1] ? g[1][0] : 0;
  const five = cs.length === 5, flush = five && cs.every(c => c.s === cs[0].s); let st = 0; if (five && g.length === 5) { if (v[0] - v[4] === 4) st = v[0]; else if (v[0] === 14 && v[1] === 5) st = 5; }
  if (st && flush) return [8, st]; if (n0 === 5) return [7, kick[0], kick[0]]; if (n0 === 4) return [7, ...kick]; if (n0 === 3 && n1 === 2) return [6, ...kick];
  if (flush) return [5, ...v]; if (st) return [4, st]; if (n0 === 3) return [3, ...kick]; if (n0 === 2 && n1 === 2) return [2, ...kick]; if (n0 === 2) return [1, ...kick]; return [0, ...v]; }
function bestOf(cards) { let top = null; const n = cards.length;
  if (n <= 5) top = rankOf(cards);
  else for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) { const r = rankOf([cards[a], cards[b], cards[c], cards[d], cards[e]]); if (!top || cmp(r, top) > 0) top = r; }
  return { rank: top, name: top[0] < 0 ? 'Nothing' : top[0] === 8 && top[1] === 14 ? 'Royal flush' : NAMES[top[0]] }; }
module.exports = { bestOf, cmp };
