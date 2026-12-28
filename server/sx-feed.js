'use strict';
// GAMEDAY CARDS: where the real games come from (Dec 27 2026, Steve: "Use Oddable to pull lines and prop bets", "All game. Not just football").
// Oddable first (/cardfeed), ESPN straight when Oddable cannot be reached, and the last good copy when both fail. The practice league 'demo' is
// made up here with no network: six made-up games whose scores depend only on (seed, time), so a restart sees the very same games.
const X = require('./sx-espn');
const DEMO = 'Practice games, made up', HOT_MS = 45e3, COLD_MS = 300e3, RETRY_MS = 15e3, WAIT_MS = 6000;
const D_FIRST = 60e3, D_GAP = 15e3, D_PER = 30e3, D_STEPS = 6;
const TEAMS = [['LOB', 'Laredo Lobos'], ['CAC', 'Waco Cactus'], ['PEL', 'Padre Pelicans'], ['ARM', 'Austin Armadillos'], ['TUM', 'Tyler Tumbleweeds'], ['JAV', 'Mission Javelinas'],
  ['GRK', 'Galveston Grackles'], ['RAT', 'Rio Rattlers'], ['MES', 'Midland Mesquites'], ['ROD', 'Roma Roadrunners'], ['BUL', 'Brownsville Bullfrogs'], ['COY', 'Conroe Coyotes']];
const seeded = key => { let h = 2166136261; for (const c of String(key)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const bell = R => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(2 * Math.PI * R());
const dayOf = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); // the scoreboards go by the Eastern date

function createFeed({ fetch: f, now, oddsUrl }) {
  const get = f || ((...a) => fetch(...a)), base = String(oddsUrl || process.env.ODDABLE_URL || 'https://calcutta-odds.onrender.com').replace(/\/$/, ''), C = new Map(), busy = new Map();
  const json = async u => { const r = await get(u, { signal: AbortSignal.timeout(WAIT_MS) }); if (!r || !r.ok) throw new Error('feed answered ' + (r && r.status)); return r.json(); };
  async function read(lg, day) { try { const j = await json(`${base}/cardfeed?lg=${lg}&day=${day}`); if (j && Array.isArray(j.games) && (j.games.length || j.fresh !== false)) return j.games.filter(Boolean); } catch (e) {} // then ESPN
    const j = await json(X.url(lg, day)); if (!j || !Array.isArray(j.events)) throw new Error('no games in the answer'); return j.events.map(e => X.shape(e, lg)).filter(Boolean); }
  const hot = (games, n) => games.some(g => g.state === 'in' || (g.state === 'pre' && !g.off && g.start - n < 30 * 60e3)); // live, about to start, or late to start
  async function slate(lg, day) { if (lg === 'demo') return demoSlate('slate', now()); if (!X.LG[lg] || !/^\d{4}-\d\d-\d\d$/.test(String(day))) return [];
    const k = lg + '|' + day, n = now(), c = C.get(k); if (c && (n < c.retry || (c.at && n - c.at < (hot(c.games, n) ? HOT_MS : COLD_MS)))) return c.games;
    if (busy.has(k)) return busy.get(k);
    const job = read(lg, day).then(games => { C.delete(k); C.set(k, { at: now(), games, retry: 0 }); if (C.size > 40) C.delete(C.keys().next().value); return games; },
      () => { const o = c || { at: 0, games: [] }; C.set(k, { at: o.at, games: o.games, retry: now() + RETRY_MS }); return o.games; }).finally(() => busy.delete(k));
    busy.set(k, job); return job; }
  async function game(lg, id, day) { return (await slate(lg, day)).find(g => g.id === String(id)) || null; }

  // six games, kickoffs 15 s apart starting a minute after t0, four 30 s periods. Points per period follow the same model the cards are priced with.
  function demoSlate(seedKey, t0) { const n = now(); return Array.from({ length: 6 }, (_, i) => { const R = seeded(seedKey + '#' + i), sp = (R() < 0.5 ? -1 : 1) * (Math.floor(R() * 9) + 0.5), ou = 84.5 + Math.floor(R() * 20), start = t0 + D_FIRST + i * D_GAP;
      const pts = [[], []], cut = []; for (let q = 0; q < 4; q++) { const m = -sp / 4 + 6 * bell(R), t = ou / 4 + 7 * bell(R); pts[0].push(Math.max(0, Math.round((t + m) / 2))); pts[1].push(Math.max(0, Math.round((t - m) / 2)));
        let sum = 0; const w = Array.from({ length: D_STEPS }, () => (sum += R() + 0.1)); cut.push(w.map(x => x / sum)); }
      const el = n - start, done = el >= 4 * D_PER, live = el >= 0 && !done, q = live ? Math.floor(el / D_PER) : done ? 4 : -1, into = live ? el - q * D_PER : 0, step = Math.floor(into / (D_PER / D_STEPS));
      const side = (k, [abbr, name]) => { const ls = []; for (let j = 0; j < Math.min(4, q + 1); j++) ls.push(j < q ? pts[k][j] : step ? Math.floor(pts[k][j] * cut[j][step - 1]) : 0); return { abbr, name, short: name.split(' ').slice(1).join(' '), score: ls.reduce((a, b) => a + b, 0), ls }; };
      return { lg: 'demo', id: 'demo-' + i, start, state: done ? 'post' : live ? 'in' : 'pre', done, off: false, period: done ? 4 : live ? q + 1 : 0, clock: live ? '0:' + String(Math.ceil((D_PER - into) / 1000)).padStart(2, '0') : '0:00',
        home: side(0, TEAMS[i * 2]), away: side(1, TEAMS[i * 2 + 1]), odds: { sp: { home: sp }, ou: { line: ou }, ml: null } }; }); }
  return { slate, game, demoSlate };
}
module.exports = { createFeed, dayOf, DEMO };
