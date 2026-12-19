// Gulf Siege online (Dec 19 2026, Steve: "Make this two player exactly like the golf game").
// Same rooms as golf (rooms.js: codes, invite links, My Games, Anytime/Live, turn alerts). Every player gets the same castle
// (same level) and takes turns firing one shot each, like golfers playing the same hole. Fewest shots to take the castle wins;
// anyone still standing after the shot limit is ranked by how much castle is left.
// The castle physics runs on the shooter's phone (three.js); the shot carries its result (castle %, defenders down, tower hp
// and a small snapshot of every part's hp) and the server keeps it, checks it can only go one way, and passes it on so the
// other phones replay the shot. Wind is made here from the match seed, so nobody picks their own.
'use strict';
const COLORS = ['#e5472f', '#2f7de5', '#2fb34a', '#f2c230', '#9b4de0', '#ff8a2a', '#22c3c9', '#e84fa6'];
const MAX_SHOTS = 10, WIN_PCT = 12;

function hash(str) { let h = 2166136261 >>> 0; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
function rnd01(str) { let x = hash(str) || 1; x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return (x % 1000000) / 1000000; }
// wind for shot n: same rule as the solo game (stronger on later levels), fixed by the seed
function windFor(seed, n, lvl) { const max = Math.min(2 + lvl * 0.9, 14), s = +(rnd01(seed + ':ws:' + n) * max).toFixed(2), a = +(rnd01(seed + ':wa:' + n) * Math.PI * 2).toFixed(4); return { a, s }; }
const clampInt = (v, lo, hi, d) => { v = Math.round(+v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };

function matchOpts(opts) { opts = opts || {}; return { lvl: clampInt(opts.lvl, 1, 30, 1), shots: clampInt(opts.shots, 3, 20, MAX_SHOTS) }; }
function newMatch(o) {
  const lvl = o.opts.lvl, n = o.players.length;
  return { lvl, seed: o.seed, maxShots: o.opts.shots, turn: 0, shotNo: 0, round: 1, over: false, wind: windFor(o.seed, 0, lvl),
    p: Array.from({ length: n }, () => ({ shots: 0, castle: 100, kills: 0, hp: 100, done: false, won: false, snap: null })), log: [] };
}
function cleanSnap(sn) {
  if (!sn || typeof sn !== 'object' || !Array.isArray(sn.h) || !Array.isArray(sn.d) || sn.h.length > 80 || sn.d.length > 12) return null;
  const h = sn.h.map(v => clampInt(v, 0, 400, 0)), d = sn.d.map(v => (v ? 1 : 0)); return { h, d };
}
function cleanInput(s, inp) {
  if (!inp || typeof inp !== 'object') return null;
  const yaw = +inp.yaw, pitch = +inp.pitch; if (![yaw, pitch].every(Number.isFinite)) return null;
  const me = s.p[s.turn], r = inp.res; if (!r || typeof r !== 'object') return null;
  const snap = cleanSnap(r.snap); if (!snap) return null;
  // results only go one way: the castle can't grow back, defenders can't come back, your tower can't heal
  const castle = Math.min(me.castle, clampInt(r.castle, 0, 100, me.castle)), kills = Math.max(me.kills, clampInt(r.kills, 0, 12, me.kills)), hp = Math.min(me.hp, clampInt(r.hp, 0, 100, me.hp));
  const won = !!r.won && (castle <= WIN_PCT || (snap.d.length > 0 && snap.d.every(x => !x)));
  return { p: s.turn, yaw: +yaw.toFixed(5), pitch: +pitch.toFixed(5), res: { castle, kills, hp, won, snap } };
}
function autoInput(s, code) { return { p: s.turn, yaw: 0, pitch: 0, auto: true, res: null }; } // a turn that timed out or a player who left: the shot is spent, nothing changes
function applyShot(st, input) {
  const s = JSON.parse(JSON.stringify(st)), i = s.turn, me = s.p[i];
  s.log[s.shotNo] = Object.assign({}, input, { p: i, wind: s.wind, lvl: s.lvl });
  me.shots++;
  if (input.res) { me.castle = input.res.castle; me.kills = input.res.kills; me.hp = input.res.hp; me.snap = input.res.snap; me.won = input.res.won; }
  if (me.won || me.hp <= 0 || me.shots >= s.maxShots) me.done = true;
  s.shotNo++; s.wind = windFor(s.seed, s.shotNo, s.lvl);
  let next = -1; for (let k = 1; k <= s.p.length; k++) { const j = (i + k) % s.p.length; if (!s.p[j].done) { next = j; break; } }
  if (next < 0) { s.over = true; s.turn = -1; } else { if (next <= i) s.round++; s.turn = next; }
  return { state: s };
}
// fewest shots to take the castle wins (then more tower left); after them, whoever left the least castle standing
function standings(s) {
  return s.p.map((x, p) => ({ p, won: x.won, shots: x.shots, castle: x.castle, kills: x.kills, hp: x.hp }))
    .sort((a, b) => (b.won - a.won) || (a.won ? (a.shots - b.shots) || (b.hp - a.hp) : (a.castle - b.castle) || (b.kills - a.kills) || (b.hp - a.hp)));
}
const card = st => ({ shotNo: st ? st.shotNo : 0, hole: st ? st.round : 0, lvl: st ? st.lvl : 0 });
const result = (room, st) => ({ standings: st, players: room.state.p.map(x => ({ shots: x.shots, castle: x.castle, kills: x.kills, hp: x.hp, won: x.won })) });

module.exports = { game: 'siege', COLORS, MAX_SHOTS, WIN_PCT, windFor, matchOpts, newMatch, cleanInput, autoInput, applyShot, standings, card, result, wagerFrom: st => st.round - 1 };
