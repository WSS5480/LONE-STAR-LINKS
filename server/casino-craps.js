// Frontier Craps rules (Dec 21 2026, Steve: "Build me a craps game with the thrower grabs and throws").
// Pure rules: the server rolls the dice (casino.js /casino/craps); the throw on the phone is only the animation.
// Bets are in cents. Pays are "to 1"; a winning bet pays its winnings and stays up, unless it is a bet that comes down when it
// wins (odds, come bets on a number), which also returns its stake. Losing bets come off. Place bets and hardways are OFF on the
// come-out roll (standard). One-roll bets (field, props) win or lose every roll.
'use strict';
const NUMS = [4, 5, 6, 8, 9, 10];
const PLACE = { 4: [9, 5], 5: [7, 5], 6: [7, 6], 8: [7, 6], 9: [7, 5], 10: [9, 5] };   // pays a:b
const TRUE = { 4: [2, 1], 5: [3, 2], 6: [6, 5], 8: [6, 5], 9: [3, 2], 10: [2, 1] };     // pass odds pay a:b
const LAY = { 4: [1, 2], 5: [2, 3], 6: [5, 6], 8: [5, 6], 9: [2, 3], 10: [1, 2] };      // don't odds pay a:b
const ODDS_MAX = { 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3 };                               // 3-4-5x odds
const HARD = { 4: 7, 6: 9, 8: 9, 10: 7 };
const PROPS = { any7: 4, anyc: 7, yo: 15, two: 30, three: 15, twelve: 30 };
// the keys a player can set; c4..c10 (come bets on a number) are moved there by the dice, never set by hand
// Dec 21 2026 (Steve: "Not taking a come bet and can't odd against the line. Look this up"): full standard layout — Don't Come (dc -> d4..d10),
// odds on come bets (o4..o10, true odds, up to 3-4-5x, OFF on the come-out: returned if a 7 or the number rolls then) and lay odds on
// don't come bets (l4..l10, up to 6x, always working).
const KEYS = ['pass', 'dp', 'podds', 'dodds', 'come', 'dc', 'field', ...NUMS.map(n => 'p' + n), ...NUMS.map(n => 'o' + n), ...NUMS.map(n => 'l' + n), 'h4', 'h6', 'h8', 'h10', ...Object.keys(PROPS)];
const LIMITS = { min: 100, max: 50000, propMax: 10000, total: 200000 };
const pay = (amt, [a, b]) => Math.floor(amt * a / b);

function fresh() { return { point: null, bets: {}, hist: [], stats: { rolls: 0, wagered: 0, paid: 0, best: 0, sevenOuts: 0, pointsMade: 0 } }; }

// check a layout the player wants for the next roll against the table and the bets already up; returns {error} or {want}
function check(S, want) { const w = {}, cur = S.bets || {};
  // c4..c10 / d4..d10 sit where the dice moved them: whatever the phone sends for them is ignored (they come from the table), never refused
  // (Dec 21 2026 bug: sending the layout back with a come bet on a number refused every bet after it — "Not taking a come bet")
  for (const k of Object.keys(want || {})) { if (/^[cd]\d+$/.test(k)) continue; const v = Math.round(+want[k] || 0); if (!v) continue; if (!KEYS.includes(k)) return { error: 'unknown bet ' + k };
    if (v < LIMITS.min || v % 100) return { error: 'bets are whole dollars, $1 or more' };
    if (v > (PROPS[k] || k === 'field' ? LIMITS.propMax : LIMITS.max)) return { error: `table max is $${(PROPS[k] || k === 'field' ? LIMITS.propMax : LIMITS.max) / 100} on that bet` };
    w[k] = v; }
  for (const k of Object.keys(cur)) if (/^[cd]\d+$/.test(k)) w[k] = cur[k]; // come / don't come bets on numbers stay where the dice put them
  if (S.point) { // contract bets are locked once a point is on
    for (const k of ['pass', 'dp']) if ((w[k] || 0) !== (cur[k] || 0)) return { error: k === 'pass' ? "the Pass Line bet stays up until the point is made or a seven" : "the Don't Pass bet stays up until the point is decided" };
  } else { if (w.podds || w.dodds) return { error: 'odds go behind the line once a point is on' }; if (w.come) return { error: 'Come bets open once a point is on (use the Pass Line now)' }; if (w.dc) return { error: "Don't Come opens once a point is on (use Don't Pass now)" }; }
  for (const n of NUMS) { if (w['o' + n]) { if (!w['c' + n]) return { error: `odds on ${n} need a Come bet on ${n}` }; if (w['o' + n] > w['c' + n] * ODDS_MAX[n]) return { error: `come odds are up to ${ODDS_MAX[n]}x on ${n}` }; }
    if (w['l' + n]) { if (!w['d' + n]) return { error: `lay odds on ${n} need a Don't Come bet on ${n}` }; if (w['l' + n] > w['d' + n] * 6) return { error: `lay odds are up to 6x your Don't Come on ${n}` }; } }
  if (w.podds) { if (!w.pass) return { error: 'odds need a Pass Line bet' }; if (w.podds > w.pass * ODDS_MAX[S.point]) return { error: `odds are up to ${ODDS_MAX[S.point]}x your Pass Line on ${S.point}` }; }
  if (w.dodds) { if (!w.dp) return { error: "lay odds need a Don't Pass bet" }; if (w.dodds > w.dp * 6) return { error: "lay odds are up to 6x your Don't Pass" }; }
  if (Object.values(w).reduce((a, b) => a + b, 0) > LIMITS.total) return { error: `table max is $${LIMITS.total / 100} on the layout` };
  return { want: w }; }

// one roll: a, b are the two dice. Returns { bets, point, paid, res: [{k, r: 'win'|'lose'|'push'|'move', pay}], call }
function resolve(S, a, b, dry) { const s = a + b, hard = a === b && s !== 2 && s !== 12, P = S.point, bets = Object.assign({}, S.bets), res = []; let paid = 0, point = P;
  const win = (k, w, comeDown) => { paid += w + (comeDown ? bets[k] : 0); res.push({ k, r: 'win', pay: w, stake: bets[k], down: !!comeDown }); if (comeDown) delete bets[k]; };
  const lose = k => { res.push({ k, r: 'lose', pay: 0, stake: bets[k] }); delete bets[k]; };
  // one-roll bets
  if (bets.field) { if ([2, 3, 4, 9, 10, 11, 12].includes(s)) win('field', s === 2 ? bets.field * 2 : s === 12 ? bets.field * 3 : bets.field); else lose('field'); }
  const PW = { any7: s === 7, anyc: s === 2 || s === 3 || s === 12, yo: s === 11, two: s === 2, three: s === 3, twelve: s === 12 };
  for (const k of Object.keys(PROPS)) if (bets[k]) PW[k] ? win(k, bets[k] * PROPS[k]) : lose(k);
  // come bets already on a number, then a new come bet
  for (const n of NUMS) { const k = 'c' + n, o = 'o' + n; if (bets[k]) { if (s === n) win(k, bets[k], true); else if (s === 7) lose(k); }
    if (bets[o] && (s === n || s === 7)) { if (!P) { res.push({ k: o, r: 'push', pay: 0, stake: bets[o], down: true }); paid += bets[o]; delete bets[o]; } // come odds are off on the come-out
      else if (s === n) win(o, pay(bets[o], TRUE[n]), true); else lose(o); }
    const d = 'd' + n, l = 'l' + n; if (bets[d]) { if (s === 7) win(d, bets[d], true); else if (s === n) lose(d); }
    if (bets[l]) { if (s === 7) win(l, pay(bets[l], LAY[n]), true); else if (s === n) lose(l); } }
  if (bets.come) { if (s === 7 || s === 11) win('come', bets.come); else if (s === 2 || s === 3 || s === 12) lose('come'); else { bets['c' + s] = (bets['c' + s] || 0) + bets.come; res.push({ k: 'come', r: 'move', to: s, stake: bets.come }); delete bets.come; } }
  if (bets.dc) { if (s === 2 || s === 3) win('dc', bets.dc); else if (s === 7 || s === 11) lose('dc'); else if (s === 12) res.push({ k: 'dc', r: 'push', pay: 0, stake: bets.dc }); else { bets['d' + s] = (bets['d' + s] || 0) + bets.dc; res.push({ k: 'dc', r: 'move', to: s, stake: bets.dc }); delete bets.dc; } }
  // place bets and hardways: working only while a point is on
  if (P) { for (const n of NUMS) { const k = 'p' + n; if (!bets[k]) continue; if (s === n) win(k, pay(bets[k], PLACE[n])); else if (s === 7) lose(k); }
    for (const n of [4, 6, 8, 10]) { const k = 'h' + n; if (!bets[k]) continue; if (s === n && hard) win(k, bets[k] * HARD[n]); else if (s === n || s === 7) lose(k); } }
  // the line
  let call;
  if (!P) {
    if (s === 7 || s === 11) { if (bets.pass) win('pass', bets.pass); if (bets.dp) lose('dp'); call = s === 7 ? 'Seven, winner on the Pass Line!' : 'Yo-leven! Winner on the Pass Line!'; }
    else if (s === 2 || s === 3 || s === 12) { if (bets.pass) lose('pass'); if (bets.dp) { if (s === 12) res.push({ k: 'dp', r: 'push', pay: 0, stake: bets.dp }); else win('dp', bets.dp); } call = s === 12 ? 'Craps, twelve. Bar twelve, Don\'t Pass pushes.' : s === 2 ? 'Craps, snake eyes!' : 'Craps, three!'; }
    else { point = s; call = `The point is ${s}. Mark it!`; }
  } else if (s === P) { if (bets.pass) win('pass', bets.pass); if (bets.podds) win('podds', pay(bets.podds, TRUE[P]), true); if (bets.dp) lose('dp'); if (bets.dodds) lose('dodds'); point = null; call = `${s}! Winner! The point is made.`; }
  else if (s === 7) { if (bets.pass) lose('pass'); if (bets.podds) lose('podds'); if (bets.dp) win('dp', bets.dp); if (bets.dodds) win('dodds', pay(bets.dodds, LAY[P]), true); point = null; call = 'Seven out! Line away.'; }
  else call = hard ? `${s}, the hard way!` : s === 11 ? 'Yo-leven!' : `${s}.`;
  return { bets, point, paid, res, call, dice: [a, b], sum: s, hard };
}

module.exports = { KEYS, NUMS, PLACE, TRUE, LAY, ODDS_MAX, HARD, PROPS, LIMITS, fresh, check, resolve };
