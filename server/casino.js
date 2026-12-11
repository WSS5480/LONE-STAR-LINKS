// Stampede Gold casino (play money only: no real money is taken or paid). Server-side spins so the payout setting
// and the books can't be changed from a phone. Steve sets the payout and reads the books from My Apps (admin routes,
// signed with CASINO_KEY, which My Apps holds as APP_SECRET_CASINO).
//   POST /casino/join {name}            -> {t, name, balance}
//   GET  /casino/me?t=                  -> player
//   POST /casino/buyin {t, amount}      -> play-money buy-in in cents: whole dollars, $5 to $1,000
//   POST /casino/cashout {t}            -> cash out the whole balance (counted as paid out)
//   POST /casino/spin {t, bet, game}    -> game stampede|mustang: base spin + every free game it awards + maybe a skill round
//   POST /casino/skill {t, reel, dir}   -> nudge skill round: move the right reel up/down within 30 s (retries allowed); spins wait for it
//   GET  /casino/admin/summary          -> books, players, settings        (header x-casino-key)
//   POST /casino/admin/settings {rtp}   -> payout for a perfect-skill player, 0.80..0.99 (header x-casino-key)
'use strict';
const crypto = require('crypto');
const E = require('./casino-engine');
// Money is play money counted in CENTS (Dec 10 2026, Steve: bets $0.25 to $5 in quarters; buy-in $5 minimum and up).
const BETS = Array.from({ length: 20 }, (_, i) => 25 * (i + 1)), BUYINS = [500, 1000, 2000, 5000, 10000], BUYIN_MIN = 500, BUYIN_MAX = 100000;
// payback measured at pay scale k (400k spins each, 1-dollar bets): [k, perfect skill, never skill]. k for a setting is read off this table.
// (nudge round, moves worth >= 3x bet). One table per game.
const KTABS = {
  stampede: [[0.9,0.8349,0.2586],[1,0.9013,0.2605],[1.1,0.9678,0.2625],[1.2,1.0336,0.2644],[1.3,1.0993,0.2664]],
  mustang: [[1.05,0.8048,0.2068],[1.2,0.9198,0.2363],[1.35,1.035,0.2659],[1.5,1.1497,0.2954],[1.65,1.2645,0.325]],
  ridge: [[1.2,0.7899,0.1691],[1.35,0.8793,0.1807],[1.5,0.9683,0.1924],[1.65,1.0573,0.204],[1.8,1.1467,0.2157]],
  // reef: jackpots counted at their seeds (adds ~0.043); progressive growth (JP_RATE, 1.5% of bets) comes on top, so k is read at setting - 0.015
  reef: [[0.85,0.8065,0.0447],[0.95,0.8961,0.0447],[1.05,0.9858,0.0447],[1.15,1.0755,0.0448],[1.25,1.1652,0.0448]] };
// Padre Reef Reels progressive jackpots: pools hold the prize for a $1 bet (cents); a hit pays pool x bet / $1 and resets to the seed
const JP_SEED = { grand: 100000, major: 10000, minor: 1000 }, JP_RATE = { grand: 0.008, major: 0.004, minor: 0.003 };
const KTAB = KTABS.stampede;
function lerpTab(x, from, to, game) { const T = KTABS[game || 'stampede']; for (let i = 1; i < T.length; i++) { const a = T[i - 1], b = T[i]; if (x <= b[from] || i === T.length - 1) { const t = (x - a[from]) / (b[from] - a[from]); return a[to] + t * (b[to] - a[to]); } } }
const GAMES = Object.keys(KTABS);
const SKILLED_RTP = 1.095;
const SKILL_SECS = 30; // nudge round: 30 s to move the right reel the right way (Steve, Dec 10 2026)

function memoryDb() { const P = new Map(), L = [], cfg = {}, GS = new Map();
  return { kind: 'memory', async init() {},
    async cfg() { return cfg.casino || null; }, async setCfg(v) { cfg.casino = v; },
    async create(name, t) { const p = { id: P.size + 1, name, t, balance: 0, bought: 0, cashed: 0, bet: 0, won: 0, skill_won: 0, spins: 0, created_at: new Date(), last_at: new Date() }; P.set(t, p); return { ...p }; },
    async get(t) { const p = P.get(t); return p ? { ...p } : null; },
    async add(t, d) { const p = P.get(t); if (!p) return null; if (d.balance < 0 && p.balance + d.balance < 0) return null; for (const k in d) p[k] += d[k]; p.last_at = new Date(); return { ...p }; },
    async log(pid, kind, amount, after, detail) { L.push({ player_id: pid, kind, amount, balance_after: after, detail, at: new Date() }); },
    async totals() { let o = { players: 0, bought: 0, cashed: 0, bet: 0, won: 0, skill_won: 0, spins: 0, balances: 0 }; for (const p of P.values()) { o.players++; o.bought += p.bought; o.cashed += p.cashed; o.bet += p.bet; o.won += p.won; o.skill_won += p.skill_won; o.spins += p.spins; o.balances += p.balance; } return o; },
    async players(n) { return [...P.values()].map(p => ({ ...p, t: undefined })).sort((a, b) => (b.won - b.bet) - (a.won - a.bet)).slice(0, n); },
    async recent(n) { return L.slice(-n).reverse(); },
    async gameAdd(g, d) { const x = GS.get(g) || { game: g, bet: 0, won: 0, skill_won: 0, spins: 0 }; for (const k in d) x[k] += d[k]; GS.set(g, x); },
    async gameStats() { return [...GS.values()].map(x => ({ ...x })); } };
}
function pgDb(url) { const { Pool } = require('pg'); const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new Pool({ connectionString: url, max: 3, ssl: local || /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false } });
  const COLS = 'id, name, balance, bought, cashed, bet, won, skill_won, spins, created_at, last_at', num = r => r && Object.assign(r, { balance: +r.balance, bought: +r.bought, cashed: +r.cashed, bet: +r.bet, won: +r.won, skill_won: +r.skill_won });
  return { kind: 'postgres',
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS casino_players (id bigserial PRIMARY KEY, name text NOT NULL, t text UNIQUE NOT NULL, balance bigint NOT NULL DEFAULT 0,
        bought bigint NOT NULL DEFAULT 0, cashed bigint NOT NULL DEFAULT 0, bet bigint NOT NULL DEFAULT 0, won bigint NOT NULL DEFAULT 0, skill_won bigint NOT NULL DEFAULT 0,
        spins int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), last_at timestamptz NOT NULL DEFAULT now())`);
      await pool.query(`CREATE TABLE IF NOT EXISTS casino_ledger (id bigserial PRIMARY KEY, player_id bigint NOT NULL, kind text NOT NULL, amount bigint NOT NULL, balance_after bigint NOT NULL, detail jsonb, at timestamptz NOT NULL DEFAULT now())`);
      await pool.query('CREATE INDEX IF NOT EXISTS casino_ledger_at ON casino_ledger (at DESC)');
      await pool.query('CREATE TABLE IF NOT EXISTS casino_games (game text PRIMARY KEY, bet bigint NOT NULL DEFAULT 0, won bigint NOT NULL DEFAULT 0, skill_won bigint NOT NULL DEFAULT 0, spins int NOT NULL DEFAULT 0)');
      await pool.query('CREATE TABLE IF NOT EXISTS games_config (key text PRIMARY KEY, value jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())'); },
    async cfg() { const r = await pool.query("SELECT value FROM games_config WHERE key = 'casino'"); return r.rows[0] ? r.rows[0].value : null; },
    async setCfg(v) { await pool.query("INSERT INTO games_config (key, value) VALUES ('casino', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(v)]); },
    async create(name, t) { const r = await pool.query(`INSERT INTO casino_players (name, t) VALUES ($1, $2) RETURNING ${COLS}`, [name, t]); return num(r.rows[0]); },
    async get(t) { const r = await pool.query(`SELECT ${COLS} FROM casino_players WHERE t = $1`, [t]); return num(r.rows[0]) || null; },
    async add(t, d) { const keys = Object.keys(d), sets = keys.map((k, i) => `${k} = ${k} + $${i + 2}`).join(', ');
      const r = await pool.query(`UPDATE casino_players SET ${sets}, last_at = now() WHERE t = $1 AND balance + $${keys.indexOf('balance') + 2} >= 0 RETURNING ${COLS}`, [t, ...keys.map(k => d[k])]); return num(r.rows[0]) || null; },
    async log(pid, kind, amount, after, detail) { await pool.query('INSERT INTO casino_ledger (player_id, kind, amount, balance_after, detail) VALUES ($1, $2, $3, $4, $5)', [pid, kind, amount, after, detail ? JSON.stringify(detail) : null]); },
    async totals() { const r = await pool.query('SELECT count(*)::int AS players, coalesce(sum(bought),0) AS bought, coalesce(sum(cashed),0) AS cashed, coalesce(sum(bet),0) AS bet, coalesce(sum(won),0) AS won, coalesce(sum(skill_won),0) AS skill_won, coalesce(sum(spins),0) AS spins, coalesce(sum(balance),0) AS balances FROM casino_players');
      const o = r.rows[0]; for (const k in o) o[k] = +o[k]; return o; },
    async players(n) { const r = await pool.query(`SELECT ${COLS} FROM casino_players ORDER BY (won - bet) DESC LIMIT $1`, [n]); return r.rows.map(num); },
    async gameAdd(g, d) { await pool.query('INSERT INTO casino_games (game, bet, won, skill_won, spins) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (game) DO UPDATE SET bet = casino_games.bet + EXCLUDED.bet, won = casino_games.won + EXCLUDED.won, skill_won = casino_games.skill_won + EXCLUDED.skill_won, spins = casino_games.spins + EXCLUDED.spins', [g, d.bet || 0, d.won || 0, d.skill_won || 0, d.spins || 0]); },
    async gameStats() { const r = await pool.query('SELECT game, bet, won, skill_won, spins FROM casino_games ORDER BY game'); return r.rows.map(x => ({ game: x.game, bet: +x.bet, won: +x.won, skill_won: +x.skill_won, spins: +x.spins })); },
    async recent(n) { const r = await pool.query('SELECT l.kind, l.amount, l.balance_after, l.detail, l.at, p.name FROM casino_ledger l JOIN casino_players p ON p.id = l.player_id ORDER BY l.at DESC LIMIT $1', [n]); return r.rows.map(x => Object.assign(x, { amount: +x.amount, balance_after: +x.balance_after })); } };
}

function createCasino(o) {
  const db = o.db || (o.url ? pgDb(o.url) : memoryDb()), key = o.key || '', rand = o.rng || (() => crypto.randomInt(0, 2 ** 32) / 2 ** 32);
  const pending = new Map(), last = new Map(); let settings = { rtp: 0.94 };
  const k = g => lerpTab(settings.rtp - (g === 'reef' ? 0.015 : 0), 1, 0, g); let jp = Object.assign({}, JP_SEED);
  const pub = p => p && ({ name: p.name, balance: p.balance, bought: p.bought, cashed: p.cashed, bet: p.bet, won: p.won, spins: p.spins });
  const ok = (res, body) => { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const bad = (res, code, msg) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: msg })); };
  const body = req => new Promise(r => { let s = ''; req.on('data', d => { s += d; if (s.length > 4096) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch (e) { r({}); } }); });
  const admin = req => key && crypto.timingSafeEqual(Buffer.from(String(req.headers['x-casino-key'] || '').padEnd(64).slice(0, 64)), Buffer.from(key.padEnd(64).slice(0, 64)));
  return {
    async init() { await db.init(); const c = await db.cfg(); if (c && c.rtp) settings = c; if (c && c.jp) jp = Object.assign({}, JP_SEED, c.jp); },
    // returns true when it handled the request
    async handle(req, res, u) {
      if (!u.startsWith('/casino/')) return false;
      try {
        if (u === '/casino/admin/summary') { if (!admin(req)) return bad(res, 403, 'key'), true;
          const t = await db.totals(); ok(res, { settings, skilledRtp: settings.rtp, unskilledRtp: +lerpTab(k('stampede'), 0, 2).toFixed(3), cents: true, games: (await db.gameStats()).map(x => Object.assign(x, { name: (E.games[x.game] || {}).name || x.game, house: x.bet - x.won, rtpActual: x.bet ? +(x.won / x.bet).toFixed(4) : null })), bets: BETS, buyins: BUYINS,
            jackpots: jp, totals: Object.assign(t, { house: t.bet - t.won, rtpActual: t.bet ? +(t.won / t.bet).toFixed(4) : null }), players: await db.players(50), recent: await db.recent(40) }); return true; }
        if (u === '/casino/admin/settings' && req.method === 'POST') { if (!admin(req)) return bad(res, 403, 'key'), true; const b = await body(req), r = +b.rtp;
          if (!(r >= 0.8 && r <= 0.99)) return bad(res, 400, 'rtp must be 0.80 to 0.99'), true; settings = { rtp: Math.round(r * 1000) / 1000, at: new Date().toISOString() }; await db.setCfg(Object.assign({}, settings, { jp })); ok(res, { settings }); return true; }
        if (u === '/casino/jackpots') { ok(res, { jackpots: jp }); return true; }
        if (u === '/casino/me') { const t = new URL(req.url, 'http://x').searchParams.get('t'); const p = t && await db.get(t); if (!p) return bad(res, 404, 'player'), true; ok(res, { player: pub(p), bets: BETS, buyins: BUYINS, buyinMin: BUYIN_MIN, buyinMax: BUYIN_MAX, cents: true, skillSecs: SKILL_SECS, games: GAMES.map(g => ({ id: g, name: E.games[g].name })) }); return true; }
        if (req.method !== 'POST') return bad(res, 405, 'post'), true;
        const b = await body(req);
        if (u === '/casino/join') { const name = String(b.name || '').replace(/[^\w .'-]/g, '').trim().slice(0, 20); if (!name) return bad(res, 400, 'name'), true;
          const tok = crypto.randomBytes(18).toString('base64url'), p = await db.create(name, tok); ok(res, { t: tok, player: pub(p) }); return true; }
        const p0 = b.t && await db.get(String(b.t)); if (!p0) return bad(res, 404, 'player'), true; const t = String(b.t);
        if (u === '/casino/buyin') { const a = +b.amount; if (!(Number.isInteger(a) && a % 100 === 0 && a >= BUYIN_MIN && a <= BUYIN_MAX)) return bad(res, 400, 'buy-in is whole dollars, $5 to $1,000'), true; const p = await db.add(t, { balance: a, bought: a }); await db.log(p.id, 'buyin', a, p.balance); ok(res, { player: pub(p) }); return true; }
        if (u === '/casino/cashout') { const a = p0.balance; if (a <= 0) return bad(res, 400, 'nothing to cash out'), true; const p = await db.add(t, { balance: -a, cashed: a }); if (!p) return bad(res, 409, 'busy'), true; await db.log(p.id, 'cashout', a, p.balance); ok(res, { player: pub(p), cashed: a }); return true; }
        if (u === '/casino/spin') { const bet = +b.bet, gid = GAMES.includes(b.game) ? b.game : 'stampede', G = E.games[gid]; if (!BETS.includes(bet)) return bad(res, 400, 'bet'), true;
          const now = Date.now(); if (now - (last.get(t) || 0) < 250) return bad(res, 429, 'slow down'), true; last.set(t, now); { const q = pending.get(t); if (q && now <= q.exp) return bad(res, 409, 'move a reel to finish the skill round first'), true; pending.delete(t); }
          const p1 = await db.add(t, { balance: -bet, bet, spins: 1 }); if (!p1) return bad(res, 402, 'not enough credits'), true;
          const kk = k(gid), base = G.spin(rand, bet, false, kk), F = G.feature(rand, bet, kk, base), free = F.free, freeTotal = F.total;
          // skill rule: the spin's line/way wins wait for the right reel move (bonuses, scatter and jackpot lines pay without one)
          const SK = G.skillize(rand, base);
          // progressive jackpots (reef): every bet feeds the pools; a jackpot line pays the pool scaled to the bet, then the pool resets
          const jackWins = []; if (G.lines) { for (const x in JP_RATE) jp[x] += bet * JP_RATE[x];
            for (const h of base.jack) { const amt = Math.round(jp[h.pot] * bet / 100); jackWins.push({ pot: h.pot, amount: amt, cells: h.cells }); jp[h.pot] = JP_SEED[h.pot]; base.total += amt; }
            await db.setCfg(Object.assign({}, settings, { jp })); }
          const won = base.total + freeTotal; let p = p1; if (won > 0) p = await db.add(t, { balance: won, won });
          for (const j of jackWins) await db.log(p.id, 'jackpot-' + j.pot, j.amount, p.balance, { bet, game: gid });
          await db.gameAdd(gid, { bet, won, spins: 1 });
          let sk = null; if (SK) { pending.set(t, { game: gid, reel: SK.reel, moves: [[SK.reel, SK.dir]], gain: SK.gain, wins: SK.final.wins, exp: now + (SKILL_SECS + 2) * 1000 }); sk = { secs: SKILL_SECS, reel: SK.reel }; }
          if (won >= bet * 20) await db.log(p.id, 'bigwin', won, p.balance, { bet, game: gid, free: free.length });
          ok(res, { game: gid, base, free, hold: F.hold || null, wheel: F.wheel || null, freeTotal, won, skill: sk, jackWins, jackpots: G.lines ? jp : undefined, player: pub(p) }); return true; }
        // nudge answer {reel, dir:'up'|'down'}: right = paid and done; wrong = try again until the 30 s run out; {giveup} or time up = forfeit
        if (u === '/casino/skill') { const q = pending.get(t); if (!q) return bad(res, 410, 'no skill round'), true;
          if (Date.now() > q.exp || b.giveup) { pending.delete(t); ok(res, { hit: false, over: true, moves: q.moves, gain: q.gain, player: pub(p0) }); return true; }
          const hit = q.moves.some(([c, d]) => c === +b.reel && d === b.dir); if (!hit) { ok(res, { hit: false, retry: true, left: Math.max(0, Math.round((q.exp - 2000 - Date.now()) / 1000)) }); return true; }
          pending.delete(t); const p = await db.add(t, { balance: q.gain, won: q.gain, skill_won: q.gain }); await db.gameAdd(q.game || 'stampede', { won: q.gain, skill_won: q.gain });
          ok(res, { hit: true, win: q.gain, moves: q.moves, wins: q.wins, player: pub(p) }); return true; }
        bad(res, 404, 'not found'); return true;
      } catch (e) { console.error('casino', u, e.message); bad(res, 500, 'server'); return true; }
    }
  };
}
module.exports = { JP_SEED, JP_RATE, createCasino, BETS, BUYINS, SKILLED_RTP, KTAB, KTABS, GAMES, lerpTab };
