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
const BJ = require('./casino-blackjack'); const CR = require('./casino-craps'); const CRT = require('./casino-crapstable'); // Frontier 21 blackjack (Dec 14 2026)
const HDT = require('./casino-holdem-tables'); // Frontier Hold'em, up to 6 players (Dec 14 2026)
const SXT = require('./sx-tables'), SXF = require('./sx-feed'); // Gameday Cards: five card games on real game lines (Dec 27 2026)
const BJT = require('./casino-bjtable'); // Frontier 21 multiplayer tables, up to 6 players (Dec 14 2026)
const UI_VER = 3; // Dec 19 2026: bump when the slot page must reload to match the server (an old open page reloads itself after the round)
const RL = require('./casino-roulette'); // Rio Fireball roulette; Rio Blaze Fireball is the slot (games.blaze) (Dec 11 2026)
// Money is play money counted in CENTS (Dec 10 2026, Steve: bets $0.25 to $5 in quarters; buy-in $5 minimum and up).
const BETS = Array.from({ length: 20 }, (_, i) => 25 * (i + 1)), BUYINS = [500, 1000, 2000, 5000, 10000], BUYIN_MIN = 500, BUYIN_MAX = 100000;
// payback measured at pay scale k (400k spins each, 1-dollar bets): [k, perfect skill, never skill]. k for a setting is read off this table.
// (nudge round, moves worth >= 3x bet). One table per game.
const KTABS = {
  stampede: [[0.3,0.6336,0.441],[0.4,0.7962,0.5382],[0.5,0.9595,0.6355],[0.6,1.1213,0.7328]], // Dec 19 2026: 50 lines on the bottom 4 rows (was 1,024+ ways), 250k-spin sims with growing reels
  mustang: [[1.05,0.7252,0.1258],[1.35,0.9322,0.1616],[1.65,1.1387,0.1974]], // Dec 19 2026: 50 lines (was 1,024 ways), 250k-spin sims
  ridge: [[1.2,0.771,0.1534],[1.5,0.9444,0.1724],[1.8,1.1157,0.1913]], // Dec 19 2026: 50 lines (was 1,024 ways), 250k-spin sims
  // reef: jackpots counted at their seeds; pool growth (1.5%), the Rio Link wheel and Cast the Lines come on top (see k() below). Rows 24/27 added Dec 11 2026
  // fire (Rio Firecrackers, Dec 11 2026): base pays scale with k (~0.41 x k); the firecracker hold & spin adds ~0.33 (800k-spin sims, two seeds), firecracker state carried spin to spin
  fire: [[1.0, 0.741, 0.333], [1.1, 0.782, 0.333], [1.2, 0.823, 0.333], [1.3, 0.863, 0.333], [1.4, 0.904, 0.333], [1.5, 0.945, 0.333], [1.6, 0.986, 0.333], [1.7, 1.027, 0.333]], // Dec 11 2026 7 PM: a fully burnt string (120 crackers) also starts the bonus (1.6M-spin sims)
  // blaze (Rio Blaze Fireball slot): 5x4 + 50 lines since Dec 11 2026 night (Steve's video); base 0.568 x k, growing 8-row fireball hold & spin ~0.305, bonus ~1 in 190 (150k-spin sims)
  blaze: [[0.6, 0.6458, 0.305], [0.8, 0.7594, 0.305], [1.0, 0.8730, 0.305], [1.2, 0.9866, 0.305], [1.4, 1.1002, 0.305]],
  // gulf (Lord of the Gulf, Dec 11 2026): 243 ways, trident-strike free games ~45% of the return (400k-spin sims at k 0.8/1/1.2)
  gulf: [[0.8,0.6236,0.181],[1.0,0.7802,0.2263],[1.2,0.933,0.2712],[1.4,1.0951,0.3175],[1.6,1.2486,0.3622]], // Dec 19 2026: 50 lines (was 243 ways), 250k-spin sims
  dragon: [[0.95, 0.8182, 0.1808], [1.05, 0.8853, 0.1808], [1.15, 0.9524, 0.1808], [1.25, 1.0195, 0.1808], [1.35, 1.0866, 0.1808]],
  // roulette (Rio Fireball): [k, straight-up payback with the move, without]; k scales the fireball cash values. Outside bets pay fixed odds (97.3%).
  roulette: [[0.4,0.8167,0.1140],[0.6,0.8736,0.1709],[0.8,0.9306,0.2279],[1.0,0.9876,0.2849],[1.2,1.0446,0.3419],[1.4,1.1016,0.3989]], // grid bonus ~89x the chip at k=1 incl. boosters (40k-grid sims x3 k, linear in k)
  reef: [[24, 0.6292, 0.0042], [27, 0.682, 0.0031], [30, 0.7501, 0.0041], [33, 0.8247, 0.0037], [36, 0.9065, 0.0033], [39, 0.994, 0.003], [42, 1.086, 0.0027]] };
// Rio Link progressive jackpots, SHARED by every slot game (Dec 11 2026; before this only Padre Reef had pools): pools hold the prize for
// a $1 bet (cents); a hit pays pool x bet / $1 and resets to the seed. Every bet in every game feeds them (1.5% of bets in all).
// Paid from: reef jackpot lines, hold & spin MINI/MINOR/MAJOR coins + full-screen GRAND, Sunset Wheel MINOR/MAJOR, the Rio Link
// Jackpot Wheel (any game), and gold fish in the reef Cast the Lines bonus.
const JP_SEED = { grand: 100000, major: 10000, minor: 2500, mini: 1000 }, JP_RATE = { grand: 0.006, major: 0.004, minor: 0.003, mini: 0.002 };
const seedPools = saved => { const o = {}; for (const x in JP_SEED) o[x] = Math.max(JP_SEED[x], (saved && +saved[x]) || 0); return o; };
const KTAB = KTABS.stampede;
function lerpTab(x, from, to, game) { const T = KTABS[game || 'stampede']; for (let i = 1; i < T.length; i++) { const a = T[i - 1], b = T[i]; if (x <= b[from] || i === T.length - 1) { const t = (x - a[from]) / (b[from] - a[from]); return a[to] + t * (b[to] - a[to]); } } }
const GAMES = Object.keys(KTABS).filter(g => g !== 'roulette'); // roulette has its own route (/casino/roulette)
const SKILLED_RTP = 1.095;
const RL_MAX = 2500; // roulette table max per spin: $25 (chips $0.25 up)
const SKILL_SECS = 30; // nudge round: 30 s to move the right reel the right way (Steve, Dec 10 2026)

function memoryDb() { const P = new Map(), L = [], cfg = {}, GS = new Map(), C = [], FS = new Map(), SP = [];
  return { kind: 'memory', async init() {},
    async cfg() { return cfg.casino || null; }, async setCfg(v) { cfg.casino = v; },
    async create(name, t, x) { const p = { id: P.size + 1, name, t, mode: (x && x.mode) || 'play', phone: (x && x.phone) || null, cashtag: (x && x.cashtag) || null, pin_hash: (x && x.pin_hash) || null, ref_code: null, referred_by: (x && x.referred_by) || null, balance: 0, bought: 0, cashed: 0, credited: 0, bet: 0, won: 0, skill_won: 0, spins: 0, created_at: new Date(), last_at: new Date() }; P.set(t, p); return { ...p }; },
    async get(t) { const p = P.get(t); return p ? { ...p } : null; },
    async add(t, d) { const p = P.get(t); if (!p) return null; if (d.balance < 0 && p.balance + d.balance < 0) return null; for (const k in d) p[k] += d[k]; p.last_at = new Date(); return { ...p }; },
    async log(pid, kind, amount, after, detail) { L.push({ player_id: pid, kind, amount, balance_after: after, detail, at: new Date() }); },
    async totals(mode) { mode = mode || 'play'; let o = { players: 0, bought: 0, cashed: 0, credited: 0, bet: 0, won: 0, skill_won: 0, spins: 0, balances: 0 }; for (const p of P.values()) { if ((p.mode || 'play') !== mode) continue; o.players++; o.bought += p.bought; o.credited += p.credited || 0; o.cashed += p.cashed; o.bet += p.bet; o.won += p.won; o.skill_won += p.skill_won; o.spins += p.spins; o.balances += p.balance; } return o; },
    async players(n, mode) { mode = mode || 'play'; return [...P.values()].filter(p => (p.mode || 'play') === mode).map(p => ({ ...p, t: undefined, pin_hash: undefined })).sort((a, b) => (b.won - b.bet) - (a.won - a.bet)).slice(0, n); },
    async recent(n) { return L.slice(-n).reverse(); },
    async gameAdd(g, d) { const x = GS.get(g) || { game: g, bet: 0, won: 0, skill_won: 0, spins: 0 }; for (const k in d) x[k] += d[k]; GS.set(g, x); },
    async gameStats() { return [...GS.values()].map(x => ({ ...x })); },
    async addById(id, d) { for (const [t, p] of P) if (p.id === id) return this.add(t, d); return null; },
    async getById(id) { for (const p of P.values()) if (p.id === +id) return { ...p }; return null; },
    async setRef(t, code) { const p = P.get(t); if (!p) return null; for (const q of P.values()) if (q.ref_code === code) return null; p.ref_code = code; return code; },
    async byRef(code) { for (const p of P.values()) if (p.ref_code === code) return { ...p }; return null; },
    async refStats(id) { let n = 0; for (const p of P.values()) if (p.referred_by === id) n++; const e = L.filter(x => x.player_id === id && x.kind === 'referral-bonus').reduce((a, x) => a + x.amount, 0); return { joined: n, earned: e }; },
    async getFire(id) { return FS.get(id) || null; }, async setFire(id, st) { FS.set(id, st); },
    async getGst(id, g) { return FS.get(g + ':' + id) || null; }, async setGst(id, g, st) { FS.set(g + ':' + id, st); },
    async golfPeople(n) { return [...P.values()].map(p => ({ p, s: FS.get('app:golf:' + p.id) })).filter(x => x.s).map(x => ({ id: x.p.id, name: x.s.name || x.p.name, color: x.s.color, at: x.s.at, noInv: !!x.s.noInv })).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, n); },
    async spinAdd(x) { const r = Object.assign({ id: SP.length + 1, skill_paid: 0, at: new Date() }, x); SP.push(r); return r.id; },
    async spinSkill(id, gain) { const r = SP.find(y => y.id === id); if (r) { r.skill_paid += gain; r.balance_after += gain; } },
    async playerSpins(pid, n) { return SP.filter(x => x.player_id === pid).slice(-n).reverse().map(x => ({ ...x })); },
    async playerGames(pid) { const m = new Map(); for (const x of SP) { if (x.player_id !== pid) continue; const g = m.get(x.game) || { game: x.game, spins: 0, bet: 0, won: 0, skill_paid: 0, skill_missed: 0, bonuses: 0, biggest: 0, last_at: null };
      g.spins++; g.bet += x.bet; g.won += x.won + x.skill_paid; g.skill_paid += x.skill_paid; g.skill_missed += Math.max(0, x.gain - x.skill_paid); if (x.bonus) g.bonuses++; g.biggest = Math.max(g.biggest, x.won + x.skill_paid); g.last_at = x.at; m.set(x.game, g); } return [...m.values()]; },
    async playerLedger(pid, n) { return L.filter(x => x.player_id === pid).slice(-n).reverse(); },
    async byPhone(ph, mode) { mode = mode || 'cash'; for (const p of P.values()) if ((p.mode || 'play') === mode && p.phone === ph) return { ...p }; return null; },
    async setPin(t, ph, h) { const p = P.get(t); if (!p) return null; for (const q of P.values()) if (q !== p && (q.mode || 'play') === (p.mode || 'play') && q.phone === ph) return null; p.phone = ph; p.pin_hash = h; return { ...p }; },
    async setCashtag(t, tag) { const p = P.get(t); if (p) p.cashtag = tag; },
    async cashNew(r) { const x = Object.assign({ id: C.length + 1, status: 'pending', created_at: new Date(), done_at: null, note: null }, r); C.push(x); return { ...x }; },
    async cashList(n) { return C.slice(-n).reverse().map(x => ({ ...x })); },
    async cashGet(id) { const x = C.find(y => y.id === +id); return x ? { ...x } : null; },
    async cashMine(pid) { return C.filter(x => x.player_id === pid).slice(-20).reverse().map(x => ({ ...x })); },
    async cashKind(id, kind, note) { const x = C.find(y => y.id === +id); if (!x || x.status !== 'credited') return null; x.kind = kind; x.note = note; return { ...x }; },
    async cashSet(id, from, d) { const x = C.find(y => y.id === +id); if (!x || x.status !== from) return null; Object.assign(x, d); return { ...x }; } };
}
const cnum = r => r && Object.assign(r, { id: +r.id, player_id: +r.player_id, amount: +r.amount });
function pgDb(url) { const { Pool } = require('pg'); const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new Pool({ connectionString: url, max: 3, ssl: local || /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false } });
  pool.on('error', e => console.error('db connection dropped:', e && e.message)); // an idle connection cut by the database must not stop the server
  const COLS = 'id, name, mode, phone, cashtag, ref_code, referred_by, balance, bought, cashed, credited, bet, won, skill_won, spins, created_at, last_at', num = r => r && Object.assign(r, { balance: +r.balance, bought: +r.bought, cashed: +r.cashed, credited: +r.credited || 0, bet: +r.bet, won: +r.won, skill_won: +r.skill_won });
  return { kind: 'postgres',
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS casino_players (id bigserial PRIMARY KEY, name text NOT NULL, t text UNIQUE NOT NULL, balance bigint NOT NULL DEFAULT 0,
        bought bigint NOT NULL DEFAULT 0, cashed bigint NOT NULL DEFAULT 0, bet bigint NOT NULL DEFAULT 0, won bigint NOT NULL DEFAULT 0, skill_won bigint NOT NULL DEFAULT 0,
        spins int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), last_at timestamptz NOT NULL DEFAULT now())`);
      await pool.query(`CREATE TABLE IF NOT EXISTS casino_ledger (id bigserial PRIMARY KEY, player_id bigint NOT NULL, kind text NOT NULL, amount bigint NOT NULL, balance_after bigint NOT NULL, detail jsonb, at timestamptz NOT NULL DEFAULT now())`);
      await pool.query('CREATE INDEX IF NOT EXISTS casino_ledger_at ON casino_ledger (at DESC)');
      await pool.query('CREATE TABLE IF NOT EXISTS casino_games (game text PRIMARY KEY, bet bigint NOT NULL DEFAULT 0, won bigint NOT NULL DEFAULT 0, skill_won bigint NOT NULL DEFAULT 0, spins int NOT NULL DEFAULT 0)');
      await pool.query("ALTER TABLE casino_players ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'play', ADD COLUMN IF NOT EXISTS phone text, ADD COLUMN IF NOT EXISTS cashtag text, ADD COLUMN IF NOT EXISTS pin_hash text, ADD COLUMN IF NOT EXISTS ref_code text, ADD COLUMN IF NOT EXISTS referred_by bigint");
      await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS casino_players_ref ON casino_players (ref_code) WHERE ref_code IS NOT NULL');
      // FREE CREDITS kept out of winnings (Dec 11 2026, Steve: "deduct the credit I give from the winnings so it is not counted as income"):
      // owner promo credits and share & earn bonuses go in `credited`, never in `won`. One-time move of the ones already booked as wins (runs once: the marker row).
      await pool.query('ALTER TABLE casino_players ADD COLUMN IF NOT EXISTS credited bigint NOT NULL DEFAULT 0');
      await pool.query('CREATE TABLE IF NOT EXISTS casino_fire (player_id bigint PRIMARY KEY, st jsonb NOT NULL)'); // Rio Firecrackers string fill per player
      await pool.query('CREATE TABLE IF NOT EXISTS casino_gstate (player_id bigint NOT NULL, game text NOT NULL, st jsonb NOT NULL, PRIMARY KEY (player_id, game))'); // per-player game state (Stampede Gold reel heights)
      // PLAYER PLAY DETAIL (Dec 12 2026, Steve: "Can you build me a detail of the players play?"): one row per spin / roulette spin, so My Apps
      // can show each player's play by game and spin by spin. gain = the skill-move win offered, skill_paid = what the right move collected.
      await pool.query(`CREATE TABLE IF NOT EXISTS casino_spins (id bigserial PRIMARY KEY, player_id bigint NOT NULL, game text NOT NULL, mode text NOT NULL DEFAULT 'play', bet bigint NOT NULL,
        won bigint NOT NULL DEFAULT 0, gain bigint NOT NULL DEFAULT 0, skill_paid bigint NOT NULL DEFAULT 0, bonus text, balance_after bigint NOT NULL DEFAULT 0, at timestamptz NOT NULL DEFAULT now())`);
      await pool.query('CREATE INDEX IF NOT EXISTS casino_spins_player ON casino_spins (player_id, id DESC)');
      await pool.query('CREATE TABLE IF NOT EXISTS casino_pending (t text PRIMARY KEY, q jsonb NOT NULL, at timestamptz NOT NULL DEFAULT now())'); // open skill rounds (survive a restart)
      await pool.query('CREATE TABLE IF NOT EXISTS games_config (key text PRIMARY KEY, value jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())');
      const mk = await pool.query("INSERT INTO games_config (key, value) VALUES ('casino_creditfix', 'true') ON CONFLICT (key) DO NOTHING RETURNING key");
      if (mk.rows.length) await pool.query("UPDATE casino_players p SET won = p.won - s.x, credited = p.credited + s.x FROM (SELECT player_id, sum(amount) AS x FROM casino_ledger WHERE kind IN ('owner-promo', 'referral-bonus') GROUP BY player_id) s WHERE p.id = s.player_id");
      await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS casino_players_cash_phone ON casino_players (phone) WHERE mode = 'cash'");
      await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS casino_players_play_phone ON casino_players (phone) WHERE mode = 'play' AND phone IS NOT NULL");
      // cash deposits and payouts: every row has a code (DP-/PO-) that goes in the Cash App note, for audit
      await pool.query(`CREATE TABLE IF NOT EXISTS casino_cash (id bigserial PRIMARY KEY, kind text NOT NULL, code text UNIQUE NOT NULL, player_id bigint NOT NULL, name text, phone text, cashtag text,
        amount bigint NOT NULL, status text NOT NULL DEFAULT 'pending', note text, created_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz)`);
      await pool.query('CREATE TABLE IF NOT EXISTS games_config (key text PRIMARY KEY, value jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())'); },
    async cfg() { const r = await pool.query("SELECT value FROM games_config WHERE key = 'casino'"); return r.rows[0] ? r.rows[0].value : null; },
    async setCfg(v) { await pool.query("INSERT INTO games_config (key, value) VALUES ('casino', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(v)]); },
    async create(name, t, x) { const r = await pool.query(`INSERT INTO casino_players (name, t, mode, phone, cashtag, pin_hash, referred_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLS}`, [name, t, (x && x.mode) || 'play', (x && x.phone) || null, (x && x.cashtag) || null, (x && x.pin_hash) || null, (x && x.referred_by) || null]); return num(r.rows[0]); },
    async addById(id, d) { const keys = Object.keys(d), sets = keys.map((k, i) => `${k} = ${k} + $${i + 2}`).join(', ');
      const r = await pool.query(`UPDATE casino_players SET ${sets}, last_at = now() WHERE id = $1 RETURNING ${COLS}`, [id, ...keys.map(k => d[k])]); return num(r.rows[0]) || null; },
    async getById(id) { const r = await pool.query(`SELECT ${COLS} FROM casino_players WHERE id = $1`, [id]); return num(r.rows[0]) || null; },
    async setRef(t, code) { try { const r = await pool.query('UPDATE casino_players SET ref_code = $2 WHERE t = $1 AND ref_code IS NULL RETURNING ref_code', [t, code]); return r.rows[0] ? r.rows[0].ref_code : null; } catch (e) { return null; } },
    async byRef(code) { const r = await pool.query(`SELECT ${COLS} FROM casino_players WHERE ref_code = $1`, [code]); return num(r.rows[0]) || null; },
    async refStats(id) { const a = await pool.query('SELECT count(*)::int AS n FROM casino_players WHERE referred_by = $1', [id]); const b2 = await pool.query("SELECT coalesce(sum(amount),0) AS e FROM casino_ledger WHERE player_id = $1 AND kind = 'referral-bonus'", [id]); return { joined: a.rows[0].n, earned: +b2.rows[0].e }; },
    async getFire(id) { const r = await pool.query('SELECT st FROM casino_fire WHERE player_id = $1', [id]); return r.rows[0] ? r.rows[0].st : null; },
    async getGst(id, g) { const r = await pool.query('SELECT st FROM casino_gstate WHERE player_id = $1 AND game = $2', [id, g]); return r.rows[0] ? r.rows[0].st : null; },
    async setGst(id, g, st) { await pool.query('INSERT INTO casino_gstate (player_id, game, st) VALUES ($1,$2,$3) ON CONFLICT (player_id, game) DO UPDATE SET st = EXCLUDED.st', [id, g, JSON.stringify(st)]); },
    async golfPeople(n) { const r = await pool.query(`SELECT p.id, COALESCE(NULLIF(g.st->>'name', ''), p.name) AS name, g.st->>'color' AS color, CASE WHEN g.st->>'at' ~ '^[0-9]{1,15}$' THEN (g.st->>'at')::bigint ELSE 0 END AS at, COALESCE(g.st->>'noInv', '') = 'true' AS noinv FROM casino_gstate g JOIN casino_players p ON p.id = g.player_id WHERE g.game = 'app:golf' ORDER BY 4 DESC LIMIT $1`, [n]); return r.rows.map(x => ({ id: Number(x.id), name: x.name, color: x.color, at: Number(x.at), noInv: x.noinv })); }, // golf invites (people.js): names only
    async pendGet(t) { const r = await pool.query('SELECT q FROM casino_pending WHERE t = $1', [t]); return r.rows[0] ? r.rows[0].q : null; },
    async pendSet(t, q) { await pool.query('INSERT INTO casino_pending (t, q) VALUES ($1, $2) ON CONFLICT (t) DO UPDATE SET q = EXCLUDED.q, at = now()', [t, JSON.stringify(q)]); },
    async pendDel(t) { await pool.query('DELETE FROM casino_pending WHERE t = $1', [t]); },
    async spinAdd(x) { const r = await pool.query('INSERT INTO casino_spins (player_id, game, mode, bet, won, gain, bonus, balance_after) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', [x.player_id, x.game, x.mode, x.bet, x.won, x.gain, x.bonus, x.balance_after]); return +r.rows[0].id; },
    async spinSkill(id, gain) { await pool.query('UPDATE casino_spins SET skill_paid = skill_paid + $2, balance_after = balance_after + $2 WHERE id = $1', [id, gain]); },
    async playerSpins(pid, n) { const r = await pool.query('SELECT * FROM casino_spins WHERE player_id = $1 ORDER BY id DESC LIMIT $2', [pid, n]); return r.rows.map(x => ({ ...x, id: +x.id, player_id: +x.player_id, bet: +x.bet, won: +x.won, gain: +x.gain, skill_paid: +x.skill_paid, balance_after: +x.balance_after })); },
    async playerGames(pid) { const r = await pool.query(`SELECT game, count(*)::int AS spins, sum(bet) AS bet, sum(won + skill_paid) AS won, sum(skill_paid) AS skill_paid, sum(greatest(gain - skill_paid, 0)) AS skill_missed,
        count(bonus)::int AS bonuses, max(won + skill_paid) AS biggest, max(at) AS last_at FROM casino_spins WHERE player_id = $1 GROUP BY game ORDER BY count(*) DESC`, [pid]);
      return r.rows.map(x => ({ game: x.game, spins: x.spins, bet: +x.bet, won: +x.won, skill_paid: +x.skill_paid, skill_missed: +x.skill_missed, bonuses: x.bonuses, biggest: +x.biggest, last_at: x.last_at })); },
    async playerLedger(pid, n) { const r = await pool.query('SELECT kind, amount, balance_after, detail, at FROM casino_ledger WHERE player_id = $1 ORDER BY id DESC LIMIT $2', [pid, n]); return r.rows.map(x => ({ ...x, amount: +x.amount, balance_after: +x.balance_after })); },
    async setFire(id, st) { await pool.query('INSERT INTO casino_fire (player_id, st) VALUES ($1, $2) ON CONFLICT (player_id) DO UPDATE SET st = EXCLUDED.st', [id, JSON.stringify(st)]); },
    async byPhone(ph, mode) { const r = await pool.query(`SELECT ${COLS}, t, pin_hash FROM casino_players WHERE mode = $2 AND phone = $1`, [ph, mode || 'cash']); return num(r.rows[0]) || null; },
    async setPin(t, ph, h) { try { const r = await pool.query(`UPDATE casino_players SET phone = $2, pin_hash = $3 WHERE t = $1 RETURNING ${COLS}`, [t, ph, h]); return num(r.rows[0]) || null; } catch (e) { return null; } },
    async setCashtag(t, tag) { await pool.query('UPDATE casino_players SET cashtag = $2 WHERE t = $1', [t, tag]); },
    async cashNew(x) { const r = await pool.query('INSERT INTO casino_cash (kind, code, player_id, name, phone, cashtag, amount) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', [x.kind, x.code, x.player_id, x.name, x.phone, x.cashtag, x.amount]); return cnum(r.rows[0]); },
    async cashList(n) { const r = await pool.query('SELECT * FROM casino_cash ORDER BY id DESC LIMIT $1', [n]); return r.rows.map(cnum); },
    async cashGet(id) { const r = await pool.query('SELECT * FROM casino_cash WHERE id = $1', [id]); return cnum(r.rows[0]) || null; },
    async cashMine(pid) { const r = await pool.query('SELECT * FROM casino_cash WHERE player_id = $1 ORDER BY id DESC LIMIT 20', [pid]); return r.rows.map(cnum); },
    async cashKind(id, kind, note) { const r = await pool.query("UPDATE casino_cash SET kind = $2, note = $3 WHERE id = $1 AND status = 'credited' RETURNING *", [id, kind, note]); return cnum(r.rows[0]) || null; },
    async cashSet(id, from, d) { const r = await pool.query('UPDATE casino_cash SET status = $3, note = coalesce($4, note), done_at = now() WHERE id = $1 AND status = $2 RETURNING *', [id, from, d.status, d.note || null]); return cnum(r.rows[0]) || null; },
    async get(t) { const r = await pool.query(`SELECT ${COLS} FROM casino_players WHERE t = $1`, [t]); return num(r.rows[0]) || null; },
    async add(t, d) { const keys = Object.keys(d), sets = keys.map((k, i) => `${k} = ${k} + $${i + 2}`).join(', ');
      const r = await pool.query(`UPDATE casino_players SET ${sets}, last_at = now() WHERE t = $1 AND balance + $${keys.indexOf('balance') + 2} >= 0 RETURNING ${COLS}`, [t, ...keys.map(k => d[k])]); return num(r.rows[0]) || null; },
    async log(pid, kind, amount, after, detail) { await pool.query('INSERT INTO casino_ledger (player_id, kind, amount, balance_after, detail) VALUES ($1, $2, $3, $4, $5)', [pid, kind, amount, after, detail ? JSON.stringify(detail) : null]); },
    async totals(mode) { const r = await pool.query('SELECT count(*)::int AS players, coalesce(sum(bought),0) AS bought, coalesce(sum(cashed),0) AS cashed, coalesce(sum(credited),0) AS credited, coalesce(sum(bet),0) AS bet, coalesce(sum(won),0) AS won, coalesce(sum(skill_won),0) AS skill_won, coalesce(sum(spins),0) AS spins, coalesce(sum(balance),0) AS balances FROM casino_players WHERE mode = $1', [mode || 'play']);
      const o = r.rows[0]; for (const k in o) o[k] = +o[k]; return o; },
    async players(n, mode) { const r = await pool.query(`SELECT ${COLS} FROM casino_players WHERE mode = $2 ORDER BY (won - bet) DESC LIMIT $1`, [n, mode || 'play']); return r.rows.map(num); },
    async gameAdd(g, d) { await pool.query('INSERT INTO casino_games (game, bet, won, skill_won, spins) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (game) DO UPDATE SET bet = casino_games.bet + EXCLUDED.bet, won = casino_games.won + EXCLUDED.won, skill_won = casino_games.skill_won + EXCLUDED.skill_won, spins = casino_games.spins + EXCLUDED.spins', [g, d.bet || 0, d.won || 0, d.skill_won || 0, d.spins || 0]); },
    async gameStats() { const r = await pool.query('SELECT game, bet, won, skill_won, spins FROM casino_games ORDER BY game'); return r.rows.map(x => ({ game: x.game, bet: +x.bet, won: +x.won, skill_won: +x.skill_won, spins: +x.spins })); },
    async recent(n) { const r = await pool.query('SELECT l.kind, l.amount, l.balance_after, l.detail, l.at, p.name FROM casino_ledger l JOIN casino_players p ON p.id = l.player_id ORDER BY l.at DESC LIMIT $1', [n]); return r.rows.map(x => Object.assign(x, { amount: +x.amount, balance_after: +x.balance_after })); } };
}


// ---------------- CASH MODE (Dec 10 2026) — Texas only, sign-up code (QR) + phone + $cashtag + PIN accounts, Cash App deposits/payouts recorded by code ----------------
// Off until the owner turns it on in My Apps (settings.cash). Steve said his daughter and attorney David Solis cleared it as a Texas skill game.
// Texas check: the phone's GPS position must be inside this outline of Texas (rough, about 10 km at the borders).
const TX = [[-106.64,32.00],[-103.06,32.00],[-103.04,36.50],[-100.00,36.50],[-100.00,34.56],[-99.20,34.37],[-98.10,34.13],[-96.90,33.95],[-95.60,33.88],[-94.48,33.64],[-94.04,33.55],[-94.04,31.99],[-93.53,31.18],[-93.84,29.69],
  [-94.70,29.33],[-95.60,28.70],[-96.80,28.10],[-97.15,27.10],[-97.15,25.95],[-97.53,25.84],[-98.20,26.06],[-99.10,26.43],[-99.50,27.50],[-100.30,28.27],[-101.40,29.77],[-102.40,29.77],[-103.10,28.97],[-104.50,29.64],[-104.90,30.62],[-106.00,31.39],[-106.64,31.95]];
function inTexas(lat, lng) { lat = +lat; lng = +lng; if (!isFinite(lat) || !isFinite(lng)) return false; let inside = false;
  for (let i = 0, j = TX.length - 1; i < TX.length; j = i++) { const [xi, yi] = TX[i], [xj, yj] = TX[j]; if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside; } return inside; }
const normPhone = x => { const d = String(x || '').replace(/\D/g, ''); const t = d.length === 11 && d[0] === '1' ? d.slice(1) : d; return /^[2-9]\d{9}$/.test(t) ? t : null; };
const normTag = x => { const t = String(x || '').trim().replace(/\s+/g, '').replace(/^\$+/, ''); return /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(t) && /[A-Za-z]/.test(t) ? t : null; }; // Cash App tags can start with a digit
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const cashCode = pre => { const d = new Date(), ymd = String(d.getUTCFullYear()).slice(2) + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0'); let r = ''; for (let i = 0; i < 6; i++) r += ABC[crypto.randomInt(0, ABC.length)]; return `${pre}-${ymd}-${r}`; };
const CASH_MIN = 500, CASH_MAX = 50000;
// deposit tie-back (Dec 10 2026, Steve: "the note should have a code to tie back"): Cash App links can fill the amount but not the note, so every
// open deposit gets a short code the player types in the note, e.g. FC7K3Q. Amounts stay whole dollars: a cents amount in the link made the Cash App
// pay sheet open blank and close (Dec 10 2026). Each player has one open deposit and is locked to one $cashtag, so sender + amount also match it.
const noteCode = () => { let r = ''; for (let i = 0; i < 4; i++) r += ABC[crypto.randomInt(0, ABC.length)]; return 'FC' + r; };

function createCasino(o) {
  const db = o.db || (o.url ? pgDb(o.url) : memoryDb()), key = o.key || '', rand = o.rng || (() => crypto.randomInt(0, 2 ** 32) / 2 ** 32);
  const last = new Map(), codes = new Map();
  // SKILL ROUNDS SURVIVE A RESTART (Dec 12 2026, Steve: "Stampede gold error. Says to select the green arrow to win and nothing worked" — a deploy
  // restarted the server mid-round and the in-memory round was gone, so the arrow answered 'no skill round'). Rounds are kept in Postgres too.
  // `known` = tokens whose saved state this process already knows, so a normal spin costs no extra database reads.
  const pendMap = new Map(), known = new Set(), pending = {
    async get(t) { if (pendMap.has(t)) return pendMap.get(t); if (known.has(t) || !db.pendGet) return undefined; const q = await db.pendGet(t); known.add(t); if (q) pendMap.set(t, q); return q || undefined; },
    async set(t, q) { pendMap.set(t, q); known.add(t); if (db.pendSet) await db.pendSet(t, q); },
    async delete(t) { const had = pendMap.delete(t); if (db.pendDel && (had || !known.has(t))) await db.pendDel(t); known.add(t); } }; let settings = { rtp: 0.94, cash: false };
  const env = o.env || {}, minAge = +(env.CASINO_MIN_AGE || 21);
  const holdem = HDT.makeHoldem({ db, rand });
  // Gameday Cards (Dec 27 2026), play money only. Tests hand in o.now (clock), o.fetch or a whole o.sxFeed
  const sxNow = o.now || Date.now, sx = SXT.makeSx({ db, rand, now: sxNow, feed: o.sxFeed || SXF.createFeed({ fetch: o.fetch, now: sxNow, oddsUrl: env.ODDABLE_URL }) });
  // multiplayer blackjack tables; each player's result goes to their own books, log and stats like the solo table
  // live craps tables (Dec 21 2026), play money only
  const crapsTables = CRT.makeCrapsTables({ db, rand, pub: p => pub(p) });
  const tables = BJT.makeTables({ db, rand, rulesOf: () => settings.bj, room: tb => houseRoom(tb.mode === 'cash'), capMsg: r => capMsg(r), worst: x => BJ_WORST(x), onSettle: async (s, r, p, tb) => { const gkey = (tb.mode === 'cash' ? 'cash:' : '') + 'bj';
      await db.gameAdd(gkey, { bet: r.wagered, won: r.paid, spins: r.hands.length });
      const pl = p || await db.get(s.t); await db.spinAdd({ player_id: s.pid, game: 'bj', mode: tb.mode, bet: r.wagered, won: r.paid, gain: 0, bonus: 'table ' + tb.code + ': ' + r.hands.join(', '), balance_after: pl ? pl.balance : 0 });
      const S = (await db.getGst(s.pid, gkey)) || {}; const st2 = S.stats = Object.assign({ hands: 0, wins: 0, losses: 0, pushes: 0, bj: 0, wagered: 0, paid: 0, best: 0, moves: 0, book: 0 }, S.stats || {});
      r.hands.forEach(h => { if (['blackjack', 'win'].includes(h)) { st2.wins++; st2.hands++; if (h === 'blackjack') st2.bj++; } else if (h === 'push') { st2.pushes++; st2.hands++; } else if (['lose', 'bust', 'surrender'].includes(h)) { st2.losses++; st2.hands++; } });
      st2.wagered += r.wagered; st2.paid += r.paid; st2.best = Math.max(st2.best, r.paid - r.wagered); await db.setGst(s.pid, gkey, S); } });
  // OWNER ALERTS (Dec 11 2026, Steve: "My apps I need notifications of any transactions there from downloads to cashapp payments"):
  // every money move and new player is reported to My Apps (/api/v1/casino-event, same shared key), which writes Activity and pushes his phone.
  // Fire-and-forget: a slow or down My Apps never slows a spin. Off when MYAPPS_URL is empty (tests) unless running on Render.
  const MYAPPS = env.MYAPPS_URL !== undefined ? String(env.MYAPPS_URL || '') : (process.env.RENDER ? 'https://my-apps-management.onrender.com' : '');
  const $d = c => '$' + (c / 100).toFixed(2), gameName = g => g === 'roulette' ? 'Frontier Roulette' : g === 'holdem' ? "Frontier Hold'em (house players)" : g === 'bj' || g === 'blackjack' ? 'Frontier 21 Blackjack' : g === 'craps' ? 'Frontier Craps' : (E.games[g] || {}).name || g;
  const tell = (type, title, detail, key) => { if (!MYAPPS || !env.CASINO_KEY || !o.fetch && typeof fetch === 'undefined') return;
    try { (o.fetch || fetch)(MYAPPS.replace(/\/$/, '') + '/api/v1/casino-event', { method: 'POST', headers: { 'content-type': 'application/json', 'x-casino-key': env.CASINO_KEY },
      body: JSON.stringify({ type, title: String(title).slice(0, 80), detail: String(detail || '').slice(0, 160), key: key || undefined }), signal: AbortSignal.timeout(6000) }).catch(() => {}); } catch (e) {} };
  // PLAYER ALERTS (Dec 19 2026, Steve: "Be sure that casino send update notification when a deposit hits"): a phone that turned on
  // notifications gets a push the moment money lands on the account (deposit credited, owner adds money, share bonus). Subscriptions
  // live in the games store under game 'casino', code 'p<player id>'. The casino page also checks /casino/cash/news so an open screen
  // shows it right away even without push.
  const pushStore = o.store || null, pushSend = o.pushSend || null;
  const pushPlayer = (pid, title, body, tag) => { if (!pushStore || !pushSend || !pid) return;
    pushStore.listPush('casino', 'p' + pid, 0).then(subs => Promise.all(subs.map(sub => pushSend(sub, { title, body, tag: tag || 'fc-money', url: SLOTS, kind: 'money' })
      .catch(e => { const sc = e && e.statusCode; if (sc === 404 || sc === 410) return pushStore.deletePush('casino', 'p' + pid, 0, sub.endpoint); })))).catch(() => {}); };
  const installs = new Map(); const ownerTagOf = () => normTag(settings.ownerTag) || normTag(env.CASINO_CASHTAG);
  const pinHash = (pin, salt) => { salt = salt || crypto.randomBytes(12).toString('hex'); return salt + ':' + crypto.scryptSync(String(pin), salt, 32).toString('hex'); };
  const pinOk = (pin, h) => { if (!h) return false; const [salt, x] = h.split(':'); const y = crypto.scryptSync(String(pin), salt, 32).toString('hex'); return crypto.timingSafeEqual(Buffer.from(x, 'hex'), Buffer.from(y, 'hex')); };
  const refBonus = () => settings.refOn === false ? 0 : (settings.refBonus == null ? 1000 : settings.refBonus), SLOTS = (env.PUBLIC_SLOTS_URL || 'https://rio-showdown.onrender.com/slots/').replace(/\/?$/, '/');
  async function uniqueCents(dollarsCents) { const used = new Set((await db.cashList(300)).filter(x => x.status === 'pending' && x.kind !== 'payout').map(x => x.amount));
    for (let i = 0; i < 200; i++) { const a = dollarsCents + crypto.randomInt(1, 100); if (!used.has(a)) return a; } return dollarsCents + crypto.randomInt(1, 100); }
  const newJoin = () => { let r = ''; for (let i = 0; i < 6; i++) r += ABC[crypto.randomInt(0, ABC.length)]; return r; };
  const cashPub = x => x && ({ id: x.id, kind: x.kind, code: x.code, amount: x.amount, status: x.status, cashtag: x.cashtag, created_at: x.created_at, done_at: x.done_at });
  // k is read below the setting by what the shared extras pay back: pool growth (1.5%), the Rio Link wheel, and (reef) Cast the Lines
  const rtpOf = g => (settings.rtpGame && settings.rtpGame[g]) || settings.rtp; // Dec 19 2026 (Steve: "build in my apps where I can loosen each"): a game can have its own payout; otherwise the casino's
  const k = g => lerpTab(rtpOf(g) - 0.015 - E.LINK_COST - (g === 'reef' ? E.FISH_COST : 0), 1, 0, g); let jp = seedPools(), jpc = seedPools(), lastSave = 0; // play-money and cash pools never mix
  const pub = p => p && ({ name: p.name, mode: p.mode || 'play', cashtag: p.cashtag || null, phone4: p.phone ? p.phone.slice(-4) : null, balance: p.balance, bought: p.bought, cashed: p.cashed, credited: p.credited || 0, bet: p.bet, won: p.won, spins: p.spins });
  const ok = (res, body) => { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  // blackjack and the "house never goes negative" cap (Dec 21 2026, Steve: "Make sure the blackjack and roulette are tied to the payout
  // max in My Apps"). Roulette redraws a spin the house can't cover. Blackjack's cards are never changed, so it keeps the cap with a
  // table limit instead: a cash bet is only taken when the house can cover its biggest possible win (8x the hand for splits and
  // doubles, 25x Perfect Pairs, 100x 21+3). Play money is never limited.
  const BJ_WORST = s => 8 * (s.bet || 0) + 25 * (s.pp || 0) + 100 * (s.t3 || 0);
  async function houseRoom(cash) { if (!cash || !settings.noNeg) return Infinity; const c = await db.totals('cash'); return c.bet - c.won - (c.credited || 0) + (settings.bank || 0); }
  const capMsg = room => room < 200 ? "The cash blackjack table is closed for now: the house can't cover a win at the moment. Try play money, or come back later."
    : `Table limit right now: $${(Math.floor(room / 8 / 25) * 25 / 100).toFixed(2)} a hand with no side bets (the house can cover $${(room / 100).toFixed(2)} in wins right now).`;
  const bad = (res, code, msg) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: msg })); };
  const body = req => new Promise(r => { let s = ''; req.on('data', d => { s += d; if (s.length > 4096) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch (e) { r({}); } }); });
  const admin = req => key && crypto.timingSafeEqual(Buffer.from(String(req.headers['x-casino-key'] || '').padEnd(64).slice(0, 64)), Buffer.from(key.padEnd(64).slice(0, 64)));
  return { sx, people: { get: t => db.get(t), getGst: (id, g) => db.getGst(id, g), setGst: (id, g, st) => db.setGst(id, g, st), golfPeople: n => db.golfPeople(n) },
    async init() { await db.init(); const c = await db.cfg(); if (c && c.rtp) settings = c; jp = seedPools(c && c.jp); jpc = seedPools(c && c.jpc); },
    // returns true when it handled the request
    async handle(req, res, u) {
      if (!u.startsWith('/casino/')) return false;
      try {
        if (u === '/casino/admin/summary') { if (!admin(req)) return bad(res, 403, 'key'), true;
          const t = await db.totals(); ok(res, { settings, skilledRtp: settings.rtp, unskilledRtp: +lerpTab(k('stampede'), 0, 2).toFixed(3), cents: true, games: (await db.gameStats()).filter(x => !x.game.startsWith('cash:')).map(x => Object.assign(x, { name: gameName(x.game.replace('cash:', '')), house: x.bet - x.won, rtpActual: x.bet ? +(x.won / x.bet).toFixed(4) : null })), bets: BETS, buyins: BUYINS,
            jackpots: jp, totals: Object.assign(t, { house: t.bet - t.won, rtpActual: t.bet ? +(t.won / t.bet).toFixed(4) : null }), players: await db.players(50, 'play'), recent: await db.recent(40),
            cashBooks: await (async () => { const c = await db.totals('cash'), gs = (await db.gameStats()).filter(x => x.game.startsWith('cash:')).map(x => { const g = x.game.slice(5); return Object.assign(x, { game: g, name: gameName(g), house: x.bet - x.won, rtpActual: x.bet ? +(x.won / x.bet).toFixed(4) : null }); });
              return { totals: Object.assign(c, { house: c.bet - c.won, rtpActual: c.bet ? +(c.won / c.bet).toFixed(4) : null }), games: gs, jackpots: jpc, players: await db.players(50, 'cash'), noNeg: !!settings.noNeg, bank: settings.bank || 0 }; })() }); return true; }
        if (u === '/casino/admin/settings' && req.method === 'POST') { if (!admin(req)) return bad(res, 403, 'key'), true; const b = await body(req), r = +b.rtp;
          if (b.refOn !== undefined || b.refBonus !== undefined) { settings = Object.assign({}, settings, b.refOn !== undefined ? { refOn: !!b.refOn } : {}, b.refBonus !== undefined ? { refBonus: Math.max(0, Math.min(10000, Math.round(+b.refBonus) || 0)) } : {});
            await db.setCfg(Object.assign({}, settings, { jp, jpc })); ok(res, { settings }); return true; }
          if (b.noNeg !== undefined || b.bank !== undefined) { const bank = b.bank !== undefined ? Math.max(0, Math.min(10000000, Math.round(+b.bank) || 0)) : (settings.bank || 0);
            settings = Object.assign({}, settings, { noNeg: b.noNeg !== undefined ? !!b.noNeg : !!settings.noNeg, bank, noNegAt: new Date().toISOString() }); await db.setCfg(Object.assign({}, settings, { jp, jpc })); ok(res, { settings }); return true; }
          if (b.ownerTag !== undefined || b.newJoinCode) { const tag = b.ownerTag !== undefined ? normTag(b.ownerTag) : settings.ownerTag; if (b.ownerTag !== undefined && b.ownerTag !== '' && !tag) return bad(res, 400, 'cashtag'), true;
            // check the $cashtag really exists on Cash App (Dec 11 2026: a typo, "dybya100" for Dubya100, made every Cash App pay sheet open blank)
            if (b.ownerTag !== undefined && tag && !o.skipTagCheck) { try { const r = await (o.fetch || fetch)('https://cash.app/$' + encodeURIComponent(tag), { redirect: 'follow', signal: AbortSignal.timeout(8000) });
              if (r.status === 404 || r.status === 410) return bad(res, 400, `$${tag} doesn't exist on Cash App — check the spelling`), true; } catch (e) { /* Cash App unreachable: save anyway */ } }
            settings = Object.assign({}, settings, { ownerTag: tag || null }, b.newJoinCode ? { joinCode: newJoin(), joinAt: new Date().toISOString() } : {}); await db.setCfg(Object.assign({}, settings, { jp, jpc })); ok(res, { settings }); return true; }
          if (b.bj !== undefined) { const x = b.bj || {}, cur = BJ.rules(settings.bj); // blackjack table rules, set in My Apps (Dec 14 2026: "allow for me to change number of decks")
            if (x.decks !== undefined && !BJ.DECKS.includes(+x.decks)) return bad(res, 400, 'decks must be ' + BJ.DECKS.join(', ')), true;
            const nb = { decks: x.decks !== undefined ? +x.decks : cur.decks, h17: x.h17 !== undefined ? !!x.h17 : cur.h17, bjPays: x.bjPays === '6:5' || x.bjPays === '3:2' ? x.bjPays : cur.bjPays,
              surrender: x.surrender !== undefined ? !!x.surrender : cur.surrender, das: x.das !== undefined ? !!x.das : cur.das, side: x.side !== undefined ? !!x.side : cur.side, at: new Date().toISOString() };
            settings = Object.assign({}, settings, { bj: nb }); await db.setCfg(Object.assign({}, settings, { jp, jpc })); ok(res, { settings }); return true; }
          if (b.rtpGame !== undefined) { const cur = Object.assign({}, settings.rtpGame || {}), x = b.rtpGame || {}; // per-game payout: {game: 0.80..0.99, or null = use the casino setting}
            for (const g in x) { if (!(GAMES.includes(g) || g === 'roulette')) return bad(res, 400, 'unknown game ' + g), true; const v = x[g];
              if (v === null || v === '' || v === 0) { delete cur[g]; continue; } if (!(+v >= 0.8 && +v <= 0.99)) return bad(res, 400, 'payout must be 0.80 to 0.99'), true; cur[g] = Math.round(+v * 1000) / 1000; }
            settings = Object.assign({}, settings, { rtpGame: cur, rtpGameAt: new Date().toISOString() }); if (b.rtp === undefined) { await db.setCfg(Object.assign({}, settings, { jp, jpc })); ok(res, { settings }); return true; } }
          if (b.cash !== undefined && b.rtp === undefined) { if (b.cash && !settings.joinCode) settings = Object.assign({}, settings, { joinCode: newJoin() }); settings = Object.assign({}, settings, { cash: !!b.cash, cashAt: new Date().toISOString() }); await db.setCfg(Object.assign({}, settings, { jp, jpc })); ok(res, { settings }); return true; }
          if (!(r >= 0.8 && r <= 0.99)) return bad(res, 400, 'rtp must be 0.80 to 0.99'), true; settings = Object.assign({}, settings, { rtp: Math.round(r * 1000) / 1000, at: new Date().toISOString() }); await db.setCfg(Object.assign({}, settings, { jp, jpc })); ok(res, { settings }); return true; }
        // one player's play (Dec 12 2026): account, totals, play by game, last 300 spins, money moves and Cash App rows
        if (u === '/casino/admin/player') { if (!admin(req)) return bad(res, 403, 'key'), true; const id = +new URL(req.url, 'http://x').searchParams.get('id'); const pl = id && await db.getById(id); if (!pl) return bad(res, 404, 'player'), true;
          const games = (await db.playerGames(pl.id)).map(g => Object.assign(g, { name: gameName(g.game), house: g.bet - g.won }));
          ok(res, { player: Object.assign({}, pl, { t: undefined, pin_hash: undefined }), games, spins: await db.playerSpins(pl.id, 300), ledger: await db.playerLedger(pl.id, 150), cash: pl.mode === 'cash' ? await db.cashMine(pl.id) : [] }); return true; }
        // cash admin: every deposit and payout with its code; one action each (credit a deposit, mark a payout paid, or cancel)
        if (u === '/casino/admin/cash') { if (!admin(req)) return bad(res, 403, 'key'), true;
          for (const x of await db.cashList(300)) if (x.status === 'pending' && x.kind !== 'payout' && Date.now() - new Date(x.created_at).getTime() > 24 * 3600e3) await db.cashSet(x.id, 'pending', { status: 'expired', note: 'not paid within 24 hours' }); ok(res, { cash: !!settings.cash, ownerTag: ownerTagOf(), joinCode: settings.joinCode || null, refOn: settings.refOn !== false, refBonus: settings.refBonus == null ? 1000 : settings.refBonus, rows: await db.cashList(300) }); return true; }
        // owner adds money to a player from My Apps (Dec 11 2026). kind 'deposit' = cash he received outside the app (counts as paid in);
        // kind 'promo' = a free credit: booked as `credited` (a cost to the house, NOT a win / player winnings). Cash accounts get an audit row (MD-...) with the note.
        if (u === '/casino/admin/credit' && req.method === 'POST') { if (!admin(req)) return bad(res, 403, 'key'), true; const b = await body(req), a = Math.round(+b.amount), kind = b.kind === 'promo' ? 'promo' : 'deposit';
          if (!(a > 0 && a <= 100000)) return bad(res, 400, 'amount is $0.01 to $1,000'), true; const pl = await db.getById(+b.id); if (!pl) return bad(res, 404, 'player'), true;
          const note = String(b.note || '').slice(0, 200) || (kind === 'promo' ? 'free credit from the owner' : 'cash received, added by the owner');
          const q = await db.addById(pl.id, kind === 'promo' ? { balance: a, credited: a } : { balance: a, bought: a }); await db.log(pl.id, 'owner-' + kind, a, q ? q.balance : 0, { note });
          tell('credit', `You added ${$d(a)} to ${pl.name} (${kind === 'promo' ? 'free credit' : 'cash received'})`, (pl.mode === 'cash' ? 'Real cash' : 'Play money') + (b.note ? ' · ' + String(b.note).slice(0, 80) : ''));
          pushPlayer(pl.id, (kind === 'promo' ? 'Free credit added: ' : 'Money added: ') + $d(a), (kind === 'promo' ? 'A free credit from Frontier Casino' : 'The cash you sent is on your account') + '. Balance ' + $d(q ? q.balance : a) + '.');
          if (pl.mode === 'cash') { const x = await db.cashNew({ kind: 'owner-' + kind, code: cashCode('MD'), player_id: pl.id, name: pl.name, phone: pl.phone, cashtag: pl.cashtag, amount: a }); await db.cashSet(x.id, 'pending', { status: 'credited', note }); }
          ok(res, { player: pub(q) }); return true; }
        if (u === '/casino/admin/cash/act' && req.method === 'POST') { if (!admin(req)) return bad(res, 403, 'key'), true; const b = await body(req), x = await db.cashGet(+b.id); if (!x) return bad(res, 404, 'row'), true;
          const note = String(b.note || '').slice(0, 300) || null;
          if ((x.kind === 'deposit' || x.kind === 'first-deposit') && b.action === 'credit') {
            // Dec 11 2026 (Steve: "diny cash apped me 3 times for 10 only got 2 to approve"): a player can pay the same note code more than once.
            // The owner enters the total that came in: it must be the deposit amount times 1 to 5 (each Cash App payment still exactly the amount).
            const rc = Math.round(+b.received), times = rc > 0 && rc % x.amount === 0 ? rc / x.amount : 0;
            if (b.received === undefined || !(times >= 1 && times <= 5)) return bad(res, 400, `amount received must be the deposit amount (${(x.amount / 100).toFixed(2)}), or that times 2 to 5 if they sent it more than once with this code — otherwise cancel and have the player send the exact amount`), true;
            const amt = x.amount * times, note2 = times > 1 ? `${times} payments of ${(x.amount / 100).toFixed(2)} with ${x.code}${note ? ' · ' + note : ''}` : note;
            const y = await db.cashSet(x.id, 'pending', { status: 'credited', note: note2 }); if (!y) return bad(res, 409, 'already done'), true;
            const p = await db.addById(x.player_id, { balance: amt, bought: amt }); await db.log(x.player_id, 'cash-deposit', amt, p ? p.balance : 0, { code: x.code, note: note2, times });
            tell('deposit_ok', `Deposit credited: ${x.name} ${$d(amt)}${times > 1 ? ' (' + times + ' payments)' : ''}`, `Cash App ${x.code}`, x.code + '-ok');
            pushPlayer(x.player_id, 'Deposit landed: ' + $d(amt), 'Your Cash App deposit ' + x.code + ' is on your account. Balance ' + $d(p ? p.balance : amt) + '. Tap to play.', 'fc-dep-' + x.code);
            // cash referral bonus: paid to the sharer only when the new player's first Cash App deposit is confirmed
            if (x.kind === 'first-deposit' && p && p.referred_by && refBonus()) { const rp = await db.getById(p.referred_by); if (rp && rp.mode === 'cash') { const bn = refBonus();
              const rx = await db.cashNew({ kind: 'referral', code: cashCode('RF'), player_id: rp.id, name: rp.name, phone: rp.phone, cashtag: rp.cashtag, amount: bn }); await db.cashSet(rx.id, 'pending', { status: 'credited', note: `referral bonus: ${p.name} joined (${x.code})` });
              const q = await db.addById(rp.id, { balance: bn, credited: bn }); await db.log(rp.id, 'referral-bonus', bn, q ? q.balance : 0, { from: p.id, name: p.name, code: rx.code }); pushPlayer(rp.id, 'Share bonus: ' + $d(bn), p.name + ' joined with your code. Balance ' + $d(q ? q.balance : bn) + '.', 'fc-ref-' + rx.code); tell('referral', `${rp.name} earned ${$d(bn)} for sharing (${p.name} joined)`, 'Real cash · free credit ' + rx.code, rx.code); } }
            ok(res, { row: y }); return true; }
          if (x.kind === 'payout' && b.action === 'paid') { const y = await db.cashSet(x.id, 'pending', { status: 'paid', note: note || ('Cash App payout ' + x.code) }); if (!y) return bad(res, 409, 'already done'), true;
            await db.log(x.player_id, 'cash-payout-paid', x.amount, 0, { code: x.code, cashtag: x.cashtag, note: y.note }); tell('payout_paid', `Payout paid: ${x.name} ${$d(x.amount)} to $${x.cashtag}`, `Cash App ${x.code}`, x.code + '-paid'); ok(res, { row: y }); return true; }
          // CHANGE cash <-> free credit on a credited row (Dec 11 2026, Steve: "i need to be able to edit the cash from cash to credit. i make mistakes"):
          // the player's balance stays the same; the books move the amount between deposits (bought) and free credits (credited)
          if (b.action === 'tocredit' || b.action === 'tocash') { if (x.status !== 'credited') return bad(res, 409, 'only a credited row can be changed'), true;
            const isCredit = x.kind === 'owner-promo' || x.kind === 'referral', isCash = ['deposit', 'first-deposit', 'owner-deposit'].includes(x.kind);
            if (b.action === 'tocredit' ? !isCash : !isCredit) return bad(res, 400, b.action === 'tocredit' ? 'that row is already a free credit' : 'that row is already cash'), true;
            const pm = /^(\d) payments of/.exec(x.note || ''), amt = pm ? x.amount * +pm[1] : x.amount, nk = b.action === 'tocredit' ? 'owner-promo' : 'owner-deposit';
            const y = await db.cashKind(x.id, nk, `${b.action === 'tocredit' ? 'changed to free credit' : 'changed to cash received'} by owner (was ${x.kind})${x.note ? ' · ' + x.note : ''}`); if (!y) return bad(res, 409, 'already changed'), true;
            const q = await db.addById(x.player_id, b.action === 'tocredit' ? { bought: -amt, credited: amt } : { bought: amt, credited: -amt }); await db.log(x.player_id, 'cash-retype', amt, q ? q.balance : 0, { code: x.code, from: x.kind, to: nk });
            tell('credit', `${x.code} for ${x.name} ${$d(amt)} is now ${b.action === 'tocredit' ? 'a free credit' : 'cash received'}`, 'Changed by you in My Apps'); ok(res, { row: y, amount: amt }); return true; }
          // UNDO a credited row (Dec 11 2026, Steve: "i need to correct cash taken it is only 40.00"): takes the money back off the player
          // (as much of it as is still on their balance) and out of the books (deposits out of bought, free credits out of credited). Row shows "voided".
          if (b.action === 'void') { if (x.status !== 'credited') return bad(res, 409, 'only a credited row can be undone'), true;
            const isCredit = x.kind === 'owner-promo' || x.kind === 'referral'; if (!isCredit && !['deposit', 'first-deposit', 'owner-deposit'].includes(x.kind)) return bad(res, 400, 'this row cannot be undone'), true;
            const y = await db.cashSet(x.id, 'credited', { status: 'voided', note: 'undone by owner' + (note ? ': ' + note : '') }); if (!y) return bad(res, 409, 'already changed'), true;
            const pl = await db.getById(x.player_id), pm = /^(\d) payments of/.exec(x.note || ''), amt = pm ? x.amount * +pm[1] : x.amount, take = Math.min(amt, Math.max(0, pl ? pl.balance : 0));
            const q = await db.addById(x.player_id, isCredit ? { balance: -take, credited: -amt } : { balance: -take, bought: -amt }); await db.log(x.player_id, 'cash-undo', -amt, q ? q.balance : 0, { code: x.code, kind: x.kind, took: take, note });
            tell('credit', `You undid ${x.code}: ${x.name} ${$d(amt)}`, take < amt ? `Only ${$d(take)} was left on the balance` : 'Taken back off the balance'); ok(res, { row: y, took: take, amount: amt }); return true; }
          if (b.action === 'cancel') { const y = await db.cashSet(x.id, 'pending', { status: 'canceled', note }); if (!y) return bad(res, 409, 'already done'), true;
            if (x.kind === 'payout') { const p = await db.addById(x.player_id, { balance: x.amount, cashed: -x.amount }); await db.log(x.player_id, 'cash-payout-canceled', x.amount, p ? p.balance : 0, { code: x.code, note }); }
            ok(res, { row: y }); return true; }
          return bad(res, 400, 'action'), true; }
        if (u === '/casino/jackpots') { ok(res, { jackpots: new URL(req.url, 'http://x').searchParams.get('mode') === 'cash' ? jpc : jp }); return true; }
        // home-screen install of the casino app (sent by the page's appinstalled event); one per address per day
        if (u === '/casino/installed' && req.method === 'POST') { const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), k = ip + '|' + new Date().toISOString().slice(0, 10);
          if (!installs.has(k)) { installs.set(k, 1); if (installs.size > 5000) installs.clear(); const bb = await body(req), pl = bb && bb.t ? await db.get(String(bb.t)) : null; const pg = String((bb && bb.page) || 'Frontier Casino').replace(/[^\w &'.-]/g, '').slice(0, 30) || 'A game'; tell('install', `${pg} installed${pl ? ' by ' + pl.name : ''}`, 'Added to a home screen', 'in' + k + pg); }
          ok(res, { ok: true }); return true; }
        if (u === '/casino/config') { ok(res, { cash: !!settings.cash, refBonus: refBonus(), minAge, ownerTag: ownerTagOf(), cashMin: CASH_MIN, cashMax: CASH_MAX }); return true; }
        if (u === '/casino/rise') { const q = new URL(req.url, 'http://x').searchParams, t = q.get('t'), g = q.get('game') || 'stampede'; const p = t && await db.get(t); const G = E.games[g];
          const st = p && G && G.rise ? await db.getGst(p.id, (p.mode === 'cash' ? 'cash:' : '') + g) : null; ok(res, { h: (st && st.h) || [4, 4, 4, 4, 4], max: G && G.rise ? G.rise.MAX : 8 }); return true; } // Stampede Gold reel heights on page load
        if (u === '/casino/fire') { const t = new URL(req.url, 'http://x').searchParams.get('t'); const p = t && await db.get(t); const f = p ? await db.getFire(p.id) : null; ok(res, { fill: (f && f.fill) || [0, 0, 0, 0], full: E.FIRE.hold.FULL }); return true; } // Rio Firecrackers strings on page load
        // money that landed (Dec 19 2026): what the casino pages check every few seconds while a deposit is waiting. Read-only, no location needed.
        if (u === '/casino/cash/news') { const t = new URL(req.url, 'http://x').searchParams.get('t'); const p = t && await db.get(t); if (!p) return bad(res, 404, 'player'), true;
          const rows = p.mode === 'cash' ? await db.cashMine(p.id) : [], IN = ['deposit', 'first-deposit', 'owner-deposit', 'owner-promo', 'referral'];
          ok(res, { player: pub(p), landed: rows.filter(x => x.status === 'credited' && IN.includes(x.kind)).map(cashPub), waiting: rows.filter(x => x.status === 'pending' && x.kind !== 'payout').length }); return true; }
        if (u === '/casino/me') { const t = new URL(req.url, 'http://x').searchParams.get('t'); const p = t && await db.get(t); if (!p) return bad(res, 404, 'player'), true; ok(res, { player: pub(p), bets: BETS, buyins: BUYINS, buyinMin: BUYIN_MIN, buyinMax: BUYIN_MAX, cents: true, skillSecs: SKILL_SECS, games: GAMES.map(g => ({ id: g, name: E.games[g].name })) }); return true; }
        // ONE PROFILE FOR EVERY GAME (Dec 13 2026, Steve: "Need same pin signin for golf to remember your profile"): golf signs in with the
        // casino's phone + PIN and keeps its profile (name, color, online games, games played) on the server with that player.
        if (u === '/casino/profile') { const APPS = ['golf'];
          if (req.method === 'GET') { const q = new URL(req.url, 'http://x').searchParams, t = q.get('t'), app = q.get('app'); const p = t && await db.get(t); if (!p) return bad(res, 404, 'player'), true; if (!APPS.includes(app)) return bad(res, 400, 'app'), true;
            ok(res, { player: pub(p), phone4: p.phone ? String(p.phone).slice(-4) : null, profile: (await db.getGst(p.id, 'app:' + app)) || null }); return true; }
          if (req.method !== 'POST') return bad(res, 405, 'post'), true;
          const raw = await new Promise(r => { let s = ''; req.on('data', d => { s += d; if (s.length > 300000) req.destroy(); }); req.on('end', () => r(s)); req.on('error', () => r('')); }); let pb = {}; try { pb = JSON.parse(raw || '{}'); } catch (e) {}
          const p = pb.t && await db.get(String(pb.t)); if (!p) return bad(res, 404, 'player'), true; if (!APPS.includes(pb.app)) return bad(res, 400, 'app'), true;
          if (!pb.profile || typeof pb.profile !== 'object' || Array.isArray(pb.profile)) return bad(res, 400, 'profile'), true;
          await db.setGst(p.id, 'app:' + pb.app, pb.profile); ok(res, { ok: true }); return true; }
        if (req.method !== 'POST') return bad(res, 405, 'post'), true;
        const b = await body(req);
        if (u === '/casino/join') { const name = String(b.name || '').replace(/[^\w .'-]/g, '').trim().slice(0, 20); if (!name) return bad(res, 400, 'name'), true;
          const rp = b.ref ? await db.byRef(String(b.ref).trim().toUpperCase()) : null, rf = rp && (rp.mode || 'play') === 'play' ? rp : null;
          const tok = crypto.randomBytes(18).toString('base64url'), p = await db.create(name, tok, rf ? { referred_by: rf.id } : null);
          // REFERRALS (Dec 10 2026): every player can share a code; each new player who joins with it gives the sharer a bonus (play credits here)
          if (rf && refBonus()) { const q = await db.addById(rf.id, { balance: refBonus(), credited: refBonus() }); await db.log(rf.id, 'referral-bonus', refBonus(), q ? q.balance : 0, { from: p.id, name }); tell('referral', `${rf.name} earned ${$d(refBonus())} for sharing (${name} joined)`, 'Play money · free credit', 'rf' + p.id); }
          tell('player_new', `New player: ${name}${rf ? ' (share code from ' + rf.name + ')' : ''}`, 'Play money', 'pl' + p.id);
          ok(res, { t: tok, player: pub(p) }); return true; }
        // PLAY-MONEY SIGN IN on another device (Dec 11 2026, Steve: "need pin login to use on different devices"): phone + PIN set from the account screen
        if (u === '/casino/login') { const ph = normPhone(b.phone), pin = String(b.pin || ''); if (!ph || !/^\d{4,6}$/.test(pin)) return bad(res, 400, 'enter your phone number and PIN'), true;
          const key = 'p' + ph, tr = codes.get(key) || { n: 0, at: Date.now() }; if (Date.now() - tr.at > 15 * 60000) { tr.n = 0; tr.at = Date.now(); } if (tr.n >= 6) return bad(res, 429, 'too many tries — wait 15 minutes'), true;
          const p = await db.byPhone(ph, 'play'); if (!p || !pinOk(pin, p.pin_hash)) { tr.n++; codes.set(key, tr); return bad(res, 400, 'phone or PIN is wrong'), true; } codes.delete(key);
          ok(res, { t: p.t, player: pub(p) }); return true; }
        // sign-up with the casino's sign-up code (QR from My Apps) + phone + Cash App $cashtag + a PIN; sign back in with phone + PIN
        if (u === '/casino/cash/signup' || u === '/casino/cash/login') { if (!settings.cash) return bad(res, 403, 'cash play is off'), true;
          if (!b.adult || !b.texan) return bad(res, 400, `you must be ${minAge}+ and a Texas resident`), true; if (!inTexas(b.lat, b.lng)) return bad(res, 451, 'cash play is only open inside Texas'), true;
          const ph = normPhone(b.phone); if (!ph) return bad(res, 400, 'enter a 10-digit phone number'), true; const pin = String(b.pin || ''); if (!/^\d{4,6}$/.test(pin)) return bad(res, 400, 'PIN is 4 to 6 digits'), true;
          const tr = codes.get(ph) || { n: 0, at: Date.now() }; if (Date.now() - tr.at > 15 * 60000) { tr.n = 0; tr.at = Date.now(); } if (tr.n >= 6) return bad(res, 429, 'too many tries — wait 15 minutes'), true;
          if (u === '/casino/cash/signup') { const jc = String(b.code || '').trim().toUpperCase(), rp = jc && jc !== settings.joinCode ? await db.byRef(jc) : null, rf = rp && rp.mode === 'cash' ? rp : null;
            if (!(settings.joinCode && jc === settings.joinCode) && !rf) { tr.n++; codes.set(ph, tr); return bad(res, 400, 'wrong sign-up code'), true; }
            const tag = normTag(b.cashtag); if (!tag) return bad(res, 400, 'enter your Cash App $cashtag'), true; if (ownerTagOf() && tag.toLowerCase() === ownerTagOf().toLowerCase()) return bad(res, 400, "that's the casino's own Cash App — use the player's Cash App"), true;
            if (!o.skipTagCheck) { try { const r = await (o.fetch || fetch)('https://cash.app/$' + encodeURIComponent(tag), { redirect: 'follow', signal: AbortSignal.timeout(8000) }); if (r.status === 404 || r.status === 410) return bad(res, 400, `$${tag} isn't a Cash App account — check the spelling`), true; } catch (e) {} } if (await db.byPhone(ph)) return bad(res, 409, 'that phone already has an account — sign in'), true;
            const name = String(b.name || '').replace(/[^\w .'-]/g, '').trim().slice(0, 20) || ('TX' + ph.slice(-4)); const tok = crypto.randomBytes(18).toString('base64url');
            // the account is made with its first Cash App deposit: that $cashtag is locked to the account and is the only place payouts go
            const a = +b.amount; if (!(Number.isInteger(a) && a % 100 === 0 && a >= CASH_MIN && a <= CASH_MAX)) return bad(res, 400, 'first deposit is whole dollars, $5 to $500'), true;
            const p = await db.create(name, tok, { mode: 'cash', phone: ph, cashtag: tag, pin_hash: pinHash(pin), referred_by: rf ? rf.id : null }); await db.log(p.id, 'cash-signup', 0, 0, { cashtag: tag });
            const amt = a; const x = await db.cashNew({ kind: 'first-deposit', code: noteCode(), player_id: p.id, name: p.name, phone: ph, cashtag: tag, amount: amt }); await db.log(p.id, 'cash-deposit-request', amt, 0, { code: x.code, first: true });
            tell('cash_signup', `New cash account: ${p.name} ($${tag}) · first deposit ${$d(amt)}`, `Cash App note ${x.code} · confirm in My Apps when it lands`, x.code);
            const ot = ownerTagOf(); ok(res, { t: tok, player: pub(p), row: cashPub(x), ownerTag: ot, link: ot ? `https://cash.app/$${ot}/${amt / 100}` : null }); return true; }
          const p = await db.byPhone(ph); if (!p || !pinOk(pin, p.pin_hash)) { tr.n++; codes.set(ph, tr); return bad(res, 400, 'phone or PIN is wrong'), true; } codes.delete(ph);
          ok(res, { t: p.t, player: pub(p) }); return true; }
        const p0 = b.t && await db.get(String(b.t)); if (!p0) return bad(res, 404, 'player'), true; const t = String(b.t);
        const isCash = p0.mode === 'cash';
        // set or change the phone + PIN used to sign in on other devices (cash accounts must give their current PIN to change it)
        if (u === '/casino/pin') { const ph = normPhone(b.phone), pin = String(b.pin || ''); if (!ph) return bad(res, 400, 'enter a 10-digit phone number'), true; if (!/^\d{4,6}$/.test(pin)) return bad(res, 400, 'PIN is 4 to 6 digits'), true;
          if (isCash) { const full = await db.byPhone(p0.phone, 'cash'); if (!full || !pinOk(String(b.old || ''), full.pin_hash)) return bad(res, 400, 'your current PIN is wrong'), true; if (ph !== p0.phone) return bad(res, 400, "a cash account's phone can't change"), true; }
          const q = await db.setPin(t, ph, pinHash(pin)); if (!q) return bad(res, 409, 'that phone is already used by another player'), true;
          await db.log(p0.id, 'pin-set', 0, q.balance, { phone4: ph.slice(-4) }); ok(res, { player: pub(q) }); return true; }
        if (isCash && (u === '/casino/spin' || u === '/casino/roulette' || (u === '/casino/bj' && b.a !== 'state') || (u === '/casino/bjt' && !['state', 'join', 'create', 'leave'].includes(b.a)) || u.startsWith('/casino/cash/'))) { if (!settings.cash) return bad(res, 403, 'cash play is off'), true; if (!inTexas(b.lat, b.lng)) return bad(res, 451, 'cash play is only open inside Texas'), true; }
        if (u === '/casino/push') { const sub = b.sub || {}; if (!pushStore || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000 || !sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') return bad(res, 400, 'bad subscription'), true;
          await pushStore.putPush('casino', 'p' + p0.id, 0, { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh.slice(0, 200), auth: sub.keys.auth.slice(0, 100) } }); ok(res, { ok: true }); return true; }
        if (u === '/casino/ref') { let code = p0.ref_code; for (let i = 0; !code && i < 8; i++) code = await db.setRef(t, newJoin()); if (!code) return bad(res, 500, 'try again'), true;
          const st2 = await db.refStats(p0.id), cash = p0.mode === 'cash'; ok(res, { code, link: SLOTS + '?' + (cash ? 'join=' : 'ref=') + code, bonus: refBonus(), joined: st2.joined, earned: st2.earned, cash }); return true; }
        if (u === '/casino/cash/mine') { ok(res, { rows: (await db.cashMine(p0.id)).map(cashPub), player: pub(p0) }); return true; }
        if (u === '/casino/cash/deposit') { if (!isCash) return bad(res, 400, 'not a cash account'), true; const a = +b.amount; if (!(Number.isInteger(a) && a % 100 === 0 && a >= CASH_MIN && a <= CASH_MAX)) return bad(res, 400, 'deposit is whole dollars, $5 to $500'), true;
          // one open deposit per player: tapping Add cash again shows the same code instead of piling up new ones (Steve, Dec 10 2026)
          const open = (await db.cashMine(p0.id)).find(y => y.status === 'pending' && y.kind !== 'payout' && Date.now() - new Date(y.created_at).getTime() < 24 * 3600e3);
          // picking a different amount replaces the waiting deposit (the old one is canceled, kept in the audit log)
          if (open && open.amount !== a) { await db.cashSet(open.id, 'pending', { status: 'canceled', note: `replaced by player with a ${(a / 100).toFixed(2)} deposit` }); }
          else if (open) { const ot = ownerTagOf(); ok(res, { row: cashPub(open), ownerTag: ot, link: ot ? `https://cash.app/$${ot}/${open.amount % 100 ? (open.amount / 100).toFixed(2) : open.amount / 100}` : null, again: true }); return true; }
          const amt = a; const x = await db.cashNew({ kind: 'deposit', code: noteCode(), player_id: p0.id, name: p0.name, phone: p0.phone, cashtag: p0.cashtag, amount: amt }); await db.log(p0.id, 'cash-deposit-request', amt, p0.balance, { code: x.code });
          tell('deposit_req', `${p0.name} is sending ${$d(amt)} by Cash App ($${p0.cashtag || '?'})`, `Note ${x.code} · confirm in My Apps when it lands`, x.code);
          const ot = ownerTagOf(); ok(res, { row: cashPub(x), ownerTag: ot, link: ot ? `https://cash.app/$${ot}/${amt / 100}` : null }); return true; }
        if (u === '/casino/cash/payout') { if (!isCash) return bad(res, 400, 'not a cash account'), true; const a = +b.amount, tag = p0.cashtag; if (!tag) return bad(res, 400, 'no Cash App on this account'), true;
          if (!(Number.isInteger(a) && a >= CASH_MIN && a <= p0.balance)) return bad(res, 400, 'payout is $5 up to your balance'), true; { const q = await pending.get(t); if (q && Date.now() <= q.exp) return bad(res, 409, 'finish the skill round first'), true; }
          const p = await db.add(t, { balance: -a, cashed: a }); if (!p) return bad(res, 409, 'balance changed'), true;
          const x = await db.cashNew({ kind: 'payout', code: cashCode('PO'), player_id: p0.id, name: p0.name, phone: p0.phone, cashtag: tag, amount: a }); await db.log(p0.id, 'cash-payout-request', a, p.balance, { code: x.code, cashtag: tag });
          tell('payout_req', `${p0.name} cashed out ${$d(a)} · pay $${tag}`, `Payout ${x.code} · pay it in Cash App from My Apps`, x.code);
          ok(res, { row: cashPub(x), player: pub(p) }); return true; }
        if (isCash && (u === '/casino/buyin' || u === '/casino/cashout')) return bad(res, 400, 'cash accounts add money with a Cash App deposit and cash out with a payout'), true;
        if (u === '/casino/buyin') { const a = +b.amount; if (!(Number.isInteger(a) && a % 100 === 0 && a >= BUYIN_MIN && a <= BUYIN_MAX)) return bad(res, 400, 'buy-in is whole dollars, $5 to $1,000'), true; const p = await db.add(t, { balance: a, bought: a }); await db.log(p.id, 'buyin', a, p.balance); tell('buyin', `${p.name} bought in ${$d(a)}`, 'Play money'); ok(res, { player: pub(p) }); return true; }
        if (u === '/casino/cashout') { const a = p0.balance; if (a <= 0) return bad(res, 400, 'nothing to cash out'), true; const p = await db.add(t, { balance: -a, cashed: a }); if (!p) return bad(res, 409, 'busy'), true; await db.log(p.id, 'cashout', a, p.balance); tell('cashout', `${p.name} cashed out ${$d(a)}`, 'Play money'); ok(res, { player: pub(p), cashed: a }); return true; }
        // FRONTIER 21 BLACKJACK (Dec 14 2026). One table per player (play and cash kept apart) saved in casino_gstate 'bj' / 'cash:bj':
        // {shoe, round, stats, prev}. Moves: state | deal {seats:[{bet,pp,t3}]} | hit | stand | double | split | surrender | insure {on:[bool]}.
        // The shoe is dealt in order and never touched by bets; the "never go negative" redraw for slots does NOT apply here (it would rig the deal).
        if (u === '/casino/hdt') { if (b.a !== 'state') { const n = Date.now(); if (n - (last.get('hdt' + t) || 0) < 100) return bad(res, 429, 'slow down'), true; last.set('hdt' + t, n); }
          const r = await holdem.handle(p0, b); if (r.code) { res.writeHead(r.code, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.body)); return true; } ok(res, r.body); return true; }
        if (u === '/casino/sx') { if (b.a && b.a !== 'state') { const n = Date.now(); if (n - (last.get('sx' + t) || 0) < 100) return bad(res, 429, 'slow down'), true; last.set('sx' + t, n); }
          const r = await sx.handle(p0, b); if (r.code) { res.writeHead(r.code, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.body)); return true; } ok(res, r.body); return true; }
        if (u === '/casino/crt') { if (isCash) return bad(res, 403, 'Frontier Craps is play money only for now.'), true;
          if (b.a && b.a !== 'state') { const n = Date.now(); if (n - (last.get('crt' + t) || 0) < 150) return bad(res, 429, 'slow down'), true; last.set('crt' + t, n); }
          const r = await crapsTables.handle(p0, b); if (r.code) { res.writeHead(r.code, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.body)); return true; } ok(res, r.body); return true; }
        if (u === '/casino/bjt') { if (b.a !== 'state') { const n = Date.now(); if (n - (last.get('bjt' + t) || 0) < 100) return bad(res, 429, 'slow down'), true; last.set('bjt' + t, n); }
          const r = await tables.handle(p0, b); if (r.code) { res.writeHead(r.code, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.body)); return true; } ok(res, r.body); return true; }
        if (u === '/casino/bj') { const R = BJ.rules(settings.bj), gkey = (isCash ? 'cash:' : '') + 'bj', now = Date.now(), a = String(b.a || 'state');
          if (a !== 'state') { if (now - (last.get(t) || 0) < 120) return bad(res, 429, 'slow down'), true; last.set(t, now); }
          const S = (await db.getGst(p0.id, gkey)) || {}; let p = p0, shuffled = false;
          S.stats = Object.assign({ hands: 0, wins: 0, losses: 0, pushes: 0, bj: 0, wagered: 0, paid: 0, best: 0, moves: 0, book: 0 }, S.stats || {});
          const fresh = () => { if (S.shoe && S.shoe.cards) S.prev = { id: S.shoe.id, hash: S.shoe.hash, salt: S.shoe.salt, cards: S.shoe.cards }; S.shoe = BJ.newShoe(R.decks, rand, R.pen); shuffled = true; };
          const open = S.round && S.round.phase !== 'done';
          if (!S.shoe || (!open && S.shoe.decks !== R.decks)) fresh(); // a new deck count from My Apps starts with the next shoe
          const book = () => { const rd = S.round; if (!rd || rd.phase !== 'play') return null; const h = rd.hands[rd.cur], ok2 = BJ.can(rd, R);
            const m = BJ.strategy(h.cards, rd.dealer[0], R, { canDouble: ok2.includes('double'), canSplit: ok2.includes('split'), canSurrender: ok2.includes('surrender') }), M = { H: 'hit', S: 'stand', D: 'double', P: 'split', R: 'surrender' }[m];
            return ok2.includes(M) ? M : m === 'D' ? 'hit' : m === 'R' ? 'hit' : 'stand'; };
          const out = () => ({ rules: { decks: R.decks, h17: R.h17, bjPays: R.bjPays, surrender: R.surrender, das: R.das, side: R.side, min: R.min, max: R.max, sideMax: R.sideMax },
            round: BJ.view(S.round), can: BJ.can(S.round, R), book: book(), shoe: BJ.shoePub(S.shoe, S.round), shuffled,
            prev: (a === 'state' || shuffled) && S.prev ? S.prev : null, stats: S.stats, player: pub(p), cash: isCash });
          if (a === 'state') { ok(res, out()); return true; }
          if (a === 'deal') { if (open) return bad(res, 409, 'finish this hand first'), true;
            const seats = (Array.isArray(b.seats) ? b.seats : []).slice(0, 3).map(x => ({ bet: Math.round(+x.bet || 0), pp: Math.round(+x.pp || 0), t3: Math.round(+x.t3 || 0) }));
            const tot = seats.reduce((q, x) => q + x.bet + x.pp + x.t3, 0); if (!tot) return bad(res, 400, 'place a bet'), true;
            if (isCash) { const room = await houseRoom(true); if (seats.reduce((q, x) => q + BJ_WORST(x), 0) > room) return bad(res, 409, capMsg(room)), true; }
            if (S.shoe.pos >= S.shoe.cut) fresh(); // the cut card came out last round: shuffle before this one
            let rd = BJ.deal(S.shoe, seats, R); if (rd.error === 'shuffle') { fresh(); rd = BJ.deal(S.shoe, seats, R); } if (rd.error) return bad(res, 400, rd.error), true;
            p = await db.add(t, { balance: -tot, bet: tot, spins: 1 }); if (!p) { S.shoe.pos = rd.start; return bad(res, 402, 'not enough credits'), true; }
            S.round = rd; }
          else { if (!open) return bad(res, 409, 'deal first'), true; const want = book(), c = BJ.cost(S.round, a, R, b.on); if (c === null) return bad(res, 400, "you can't " + a + ' now'), true;
            if (c > 0) { p = await db.add(t, { balance: -c, bet: c }); if (!p) return bad(res, 402, 'not enough credits to ' + a), true; }
            if (want) { S.stats.moves++; if (want === a) S.stats.book++; S.round.coach = { said: want, did: a }; }
            S.round = BJ.act(S.round, S.shoe, a, R, Array.isArray(b.on) ? b.on.map(Boolean) : []); }
          if (S.round.phase === 'done' && !S.round.settled) { const rd = S.round; rd.settled = true; if (rd.paid > 0) p = await db.add(t, { balance: rd.paid, won: rd.paid });
            const st2 = S.stats; rd.hands.forEach(h => { st2.hands++; if (h.result === 'blackjack') { st2.bj++; st2.wins++; } else if (h.result === 'win') st2.wins++; else if (h.result === 'push') st2.pushes++; else st2.losses++; });
            st2.wagered += rd.wagered; st2.paid += rd.paid; st2.best = Math.max(st2.best, rd.paid - rd.wagered);
            await db.gameAdd(gkey, { bet: rd.wagered, won: rd.paid, spins: rd.hands.length });
            const sum = rd.hands.map(h => h.result).concat(rd.side.filter(x => x.win).map(x => x.win)).join(', ');
            try { await db.spinAdd({ player_id: p.id, game: 'bj', mode: isCash ? 'cash' : 'play', bet: rd.wagered, won: rd.paid, gain: 0, bonus: sum, balance_after: p.balance }); } catch (e) { console.error('bj log', e.message); }
            if (rd.paid - rd.wagered >= 2000 && rd.paid >= rd.wagered * 5) await db.log(p.id, 'bigwin', rd.paid, p.balance, { bet: rd.wagered, game: 'bj' }); }
          await db.setGst(p0.id, gkey, S); ok(res, out()); return true; }
        // FRONTIER CRAPS (Dec 21 2026, Steve: "Build me a craps game with the thrower grabs and throws"): the server rolls; the phone's
        // grab-and-throw is the animation. Play money only until David Solis reviews craps for cash (it has no skill step).
        if (u === '/casino/craps') { if (isCash) return bad(res, 403, 'Frontier Craps is play money only for now.'), true;
          const a = String(b.a || 'state'), now = Date.now(); if (a !== 'state') { if (now - (last.get(t) || 0) < 400) return bad(res, 429, 'slow down'), true; last.set(t, now); }
          const S = (await db.getGst(p0.id, 'craps')) || CR.fresh(); let p = p0;
          const out = x => Object.assign({ point: S.point, bets: S.bets, hist: S.hist, stats: S.stats, limits: CR.LIMITS, oddsMax: CR.ODDS_MAX, player: pub(p) }, x || {});
          if (a === 'state') { ok(res, out()); return true; }
          if (a !== 'roll') return bad(res, 400, 'unknown action'), true;
          const c = CR.check(S, b.bets); if (c.error) return bad(res, 400, c.error), true;
          // money: put up what was added, give back what was taken down
          let put = 0, back = 0; for (const k of new Set([...Object.keys(c.want), ...Object.keys(S.bets)])) { const d = (c.want[k] || 0) - (S.bets[k] || 0); if (d > 0) put += d; else back -= d; }
          if (!Object.keys(c.want).length) return bad(res, 400, 'put a bet on the table'), true;
          if (put - back > 0) { p = await db.add(t, { balance: -(put - back), bet: put - back }); if (!p) return bad(res, 402, 'not enough credits'), true; }
          else if (back - put > 0) p = await db.add(t, { balance: back - put, bet: -(back - put) });
          S.bets = c.want;
          const d1 = 1 + Math.floor(rand() * 6), d2 = 1 + Math.floor(rand() * 6), R = CR.resolve(S, d1, d2);
          if (R.paid > 0) p = await db.add(t, { balance: R.paid, won: R.paid });
          const st0 = S.stats; st0.rolls++; st0.wagered += Math.max(0, put - back); st0.paid += R.paid; st0.best = Math.max(st0.best, R.paid);
          if (S.point && R.point === null) { if (R.sum === 7) st0.sevenOuts++; else st0.pointsMade++; }
          S.bets = R.bets; S.point = R.point; S.hist = [[d1, d2]].concat(S.hist || []).slice(0, 12);
          await db.gameAdd('craps', { bet: Math.max(0, put - back), won: R.paid, spins: 1 });
          try { await db.spinAdd({ player_id: p.id, game: 'craps', mode: 'play', bet: Math.max(0, put - back), won: R.paid, gain: 0, bonus: R.sum + (R.hard ? ' hard' : ''), balance_after: p.balance }); } catch (e) { console.error('craps log', e.message); }
          await db.setGst(p0.id, 'craps', S); ok(res, out({ roll: { dice: R.dice, sum: R.sum, hard: R.hard, call: R.call, res: R.res, paid: R.paid, put, back } })); return true; }
        if (u === '/casino/spin') { const bet = +b.bet, gid = GAMES.includes(b.game) ? b.game : 'stampede', G = E.games[gid]; if (!BETS.includes(bet)) return bad(res, 400, 'bet'), true;
          const now = Date.now(); if (now - (last.get(t) || 0) < 250) return bad(res, 429, 'slow down'), true; last.set(t, now); { const q = await pending.get(t); if (q && now <= q.exp) { // Dec 13 2026 (Steve: "Stuck saying finish move. Nothing to move"): send the open round back so the page can put it on screen again
              res.writeHead(409, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'move a reel to finish the skill round first', open: q.view ? { game: q.view.gid, base: { grid: q.view.grid, above: q.view.above, below: q.view.below }, reel: q.reel, row: q.row, to: q.to, dir: q.moves[0][1], secs: Math.max(1, Math.round((q.exp - 2000 - now) / 1000)) } : null })); return true; } await pending.delete(t); }
          const p1 = await db.add(t, { balance: -bet, bet, spins: 1 }); if (!p1) return bad(res, 402, 'not enough credits'), true;
          const kk = k(gid), pools = isCash ? jpc : jp, gkey = (isCash ? 'cash:' : '') + gid;
          const fst = G.fire ? await db.getFire(p1.id) : null; // Rio Firecrackers: the strings' fill going into this spin
          const gst = G.rise ? await db.getGst(p1.id, gkey) : null; // Stampede Gold: this player's reel heights going into this spin (play and cash kept apart)
          // jackpot prizes come out of the shared pools in order (a second hit on the same pot in one spin pays the fresh seed)
          const draw = () => { const base = G.fire ? G.spinFire(rand, bet, kk, fst) : G.rise ? G.spinRise(rand, bet, kk, gst) : G.spin(rand, bet, false, kk), F = G.rise ? G.featureRise(rand, bet, kk, base) : G.feature(rand, bet, kk, base), link = E.linkWheel(rand), fish = gid === 'reef' ? E.fishBonus(rand) : null;
            const P = Object.assign({}, pools), take = pot => { const a = Math.round(P[pot] * bet / 100); P[pot] = JP_SEED[pot]; return a; }, hits = [];
            const jackWins = G.lines ? base.jack.map(h => ({ pot: h.pot, amount: take(h.pot), cells: h.cells })) : [];
            let extra = 0; // feature jackpots: the engine paid the seed (x bet); the pool pays the rest
            if (F.hold) { const last = F.hold.steps[F.hold.steps.length - 1].cells; last.forEach(c => { if (c && c.kind === 'jack') { c.pv = take(c.tag); extra += c.pv - Math.round(c.v * bet); hits.push({ pot: c.tag, amount: c.pv }); } });
              if (F.hold.full) { F.hold.grandAmt = take('grand'); extra += F.hold.grandAmt - Math.round(E.LINK_SEEDX.grand * bet); hits.push({ pot: 'grand', amount: F.hold.grandAmt }); }
              F.hold.total += extra; }
            if (F.wheel && (F.wheel.seg.t === 'minor' || F.wheel.seg.t === 'major')) { const a = take(F.wheel.seg.t); extra += a - Math.round(F.wheel.seg.x * bet); F.wheel.seg.amount = a; hits.push({ pot: F.wheel.seg.t, amount: a }); }
            let lt = 0; if (link) { link.amount = take(link.pot); lt = link.amount; hits.push({ pot: link.pot, amount: link.amount }); }
            let ft = 0; if (fish) { fish.fish.forEach(f => { if (!f.caught) return; f.amount = f.pot ? take(f.pot) : Math.round(f.v * bet); ft += f.amount; if (f.pot) hits.push({ pot: f.pot, amount: f.amount }); }); fish.total = ft; }
            const jk = jackWins.reduce((a, j) => a + j.amount, 0);
            return { base, F: Object.assign(F, { total: F.total + extra }), link, fish, jackWins, hits: hits.concat(jackWins.map(j => ({ pot: j.pot, amount: j.amount }))), P, extraTot: lt + ft, all: base.total + F.total + extra + jk + lt + ft }; };
          let D = draw();
          // "house never goes negative" switch (cash only, set in My Apps): a spin that would pay more than the cash house has made (+ the bank cushion) is redrawn
          if (isCash && settings.noNeg) { const c = await db.totals('cash'), room = c.bet - c.won - (c.credited || 0) + (settings.bank || 0) + bet;
            for (let i = 0; i < 400 && D.all > room; i++) D = draw(); if (D.all > room) { let n = 0; while (D.all > 0 && n++ < 3000) D = draw(); } }
          const base = D.base, F = D.F, free = F.free, freeTotal = F.total;
          if (G.fire) { await db.setFire(p1.id, F.st || base._st); delete base._st; delete F.st; }
          if (G.rise) { await db.setGst(p1.id, gkey, F.st || base._st); delete base._st; delete F.st; }
          // skill rule: the spin's line/way wins wait for the right reel move (bonuses, scatter and jackpot lines pay without one)
          const SK = G.skillize(rand, base);
          // shared progressive: the pots won this spin reset (D.P), then this bet feeds every pool (play and cash pools never mix)
          const jackWins = D.jackWins; for (const j of jackWins) base.total += j.amount;
          Object.assign(pools, D.P); for (const x in JP_RATE) pools[x] += bet * JP_RATE[x];
          if (D.hits.length || now - lastSave > 5000) { lastSave = now; await db.setCfg(Object.assign({}, settings, { jp, jpc })); }
          const won = base.total + freeTotal + D.extraTot; let p = p1; if (won > 0) p = await db.add(t, { balance: won, won });
          for (const j of D.hits) { await db.log(p.id, 'jackpot-' + j.pot, j.amount, p.balance, { bet, game: gid }); tell('jackpot', `${p.name} won the ${j.pot.toUpperCase()} ${$d(j.amount)} in ${gameName(gid)}`, isCash ? 'Real cash' : 'Play money'); }
          await db.gameAdd(gkey, { bet, won, spins: 1 });
          const bonus = [F.hold ? (F.hold.by === 'string' ? 'hold-string' : 'hold') : null, free && free.length ? 'free ' + free.length : null, F.wheel ? 'wheel' : null, F.tops ? F.tops.map(t => 'top-' + t.t).join(', ') : null, D.link ? 'link-' + D.link.pot : null, D.fish ? 'fish' : null].concat(D.hits.map(h => 'jackpot-' + h.pot)).filter(Boolean).join(', ') || null;
          let sid = null; try { sid = await db.spinAdd({ player_id: p.id, game: gid, mode: isCash ? 'cash' : 'play', bet, won, gain: SK ? SK.gain : 0, bonus, balance_after: p.balance }); } catch (e) { console.error('spin log', e.message); }
          let sk = null; if (SK) { await pending.set(t, { game: gkey, sid, reel: SK.reel, row: SK.row, to: SK.to, moves: [[SK.reel, SK.dir, SK.row]], gain: SK.gain, wins: SK.final.wins, exp: now + (SKILL_SECS + 2) * 1000, view: { gid, grid: base.grid, above: base.above, below: base.below } }); sk = { secs: SKILL_SECS, reel: SK.reel, row: SK.row, dir: SK.dir, to: SK.to }; /* Dec 19 2026: the move is one symbol on the board sliding one spot */ } // dir shown to the player (Dec 11 2026, Steve: "Need to show direction on the win")
          if (won >= bet * 20) await db.log(p.id, 'bigwin', won, p.balance, { bet, game: gid, free: free.length });
          ok(res, { ui: UI_VER, game: gid, base, free, hold: F.hold || null, wheel: F.wheel || null, run: F.run || null, tops: F.tops || null, link: D.link, fish: D.fish, freeTotal, won, skill: sk, jackWins, jackpots: pools, player: pub(p) }); return true; }
        // Rio Blaze Fireball roulette: {t, bets:{key:cents}} -> wheel stop, bonus numbers, fireball hold & spin; regular wins wait for the ball move
        if (u === '/casino/roulette') { const bets = {}; let tot = 0;
          for (const kk0 in (b.bets || {})) { const a = +b.bets[kk0]; if (!RL.cover(kk0) || !Number.isInteger(a) || a < 25 || a % 25) return bad(res, 400, 'bad bet ' + kk0), true; bets[kk0] = a; tot += a; }
          if (!tot) return bad(res, 400, 'place a bet'), true; if (tot > RL_MAX) return bad(res, 400, 'table max is $' + RL_MAX / 100), true; if (Object.keys(bets).length > 60) return bad(res, 400, 'too many bets'), true;
          const now = Date.now(); if (now - (last.get(t) || 0) < 250) return bad(res, 429, 'slow down'), true; last.set(t, now); { const q = await pending.get(t); if (q && now <= q.exp) return bad(res, 409, 'move the ball to finish the last win first'), true; await pending.delete(t); }
          const p1 = await db.add(t, { balance: -tot, bet: tot, spins: 1 }); if (!p1) return bad(res, 402, 'not enough credits'), true;
          const kk = Math.max(0.1, k('roulette')), pools = isCash ? jpc : jp, gkey = (isCash ? 'cash:' : '') + 'roulette';
          const draw = () => { const R0 = RL.spin(rand, bets, kk), P = Object.assign({}, pools), hits = [], link = E.linkWheel(rand); let lt = 0;
            if (link) { link.amount = Math.round(P[link.pot] * tot / 100); P[link.pot] = JP_SEED[link.pot]; lt = link.amount; hits.push({ pot: link.pot, amount: lt }); } // Rio Link Jackpot Wheel, same as every game
            const fire = R0.fire ? R0.fire.total : 0; return { R0, P, hits, link, all: R0.base + fire + lt, fire: fire + lt }; };
          let D = draw();
          if (isCash && settings.noNeg) { const c = await db.totals('cash'), room = c.bet - c.won - (c.credited || 0) + (settings.bank || 0) + tot;
            for (let i = 0; i < 400 && D.all > room; i++) D = draw(); if (D.all > room) { let n = 0; while (D.all > 0 && n++ < 3000) D = draw(); } }
          const R0 = D.R0, SK = RL.skillize(rand, R0);
          Object.assign(pools, D.P); for (const x in JP_RATE) pools[x] += tot * JP_RATE[x];
          if (D.hits.length || now - lastSave > 5000) { lastSave = now; await db.setCfg(Object.assign({}, settings, { jp, jpc })); }
          const won = D.fire; let p = p1; if (won > 0) p = await db.add(t, { balance: won, won });
          for (const j of D.hits) { await db.log(p.id, 'jackpot-' + j.pot, j.amount, p.balance, { bet: tot, game: 'roulette' }); tell('jackpot', `${p.name} won the ${j.pot.toUpperCase()} ${$d(j.amount)} in Frontier Roulette`, isCash ? 'Real cash' : 'Play money'); }
          await db.gameAdd(gkey, { bet: tot, won, spins: 1 });
          const rbon = [R0.fire ? 'fireball' : null, D.link ? 'link-' + D.link.pot : null].filter(Boolean).join(', ') || null;
          let sid = null; try { sid = await db.spinAdd({ player_id: p.id, game: 'roulette', mode: isCash ? 'cash' : 'play', bet: tot, won, gain: SK ? R0.base : 0, bonus: rbon, balance_after: p.balance }); } catch (e) { console.error('spin log', e.message); }
          let sk = null; if (SK) { await pending.set(t, { game: gkey, sid, reel: 0, moves: [[0, SK.dir]], gain: R0.base, wins: R0.hits, exp: now + (SKILL_SECS + 2) * 1000 }); sk = { secs: SKILL_SECS, dir: SK.dir, short: SK.short, at: SK.n }; }
          if (won + R0.base >= tot * 20) await db.log(p.id, 'bigwin', won + R0.base, p.balance, { bet: tot, game: 'roulette' });
          ok(res, { game: 'roulette', n: R0.n, idx: R0.idx, bonus: R0.bonus, hits: R0.hits, base: R0.base, fire: R0.fire, link: D.link, won, skill: sk, jackpots: pools, player: pub(p) }); return true; }
        // nudge answer {reel, dir:'up'|'down'}: right = paid and done; wrong = try again until the 30 s run out; {giveup} or time up = forfeit
        if (u === '/casino/skill') { const q = await pending.get(t); if (!q) return bad(res, 410, 'no skill round'), true;
          if (Date.now() > q.exp || b.giveup) { await pending.delete(t); ok(res, { hit: false, over: true, moves: q.moves, gain: q.gain, player: pub(p0) }); return true; }
          const hit = q.moves.some(([c, d, rw]) => c === +b.reel && d === b.dir && (rw == null || b.row == null || rw === +b.row)); /* b.row missing = a page opened before the Dec 19 update (reel + way still have to be right) */ /* slots: the symbol at reel/row slides dir; roulette: no row */ if (!hit) { ok(res, { hit: false, retry: true, left: Math.max(0, Math.round((q.exp - 2000 - Date.now()) / 1000)) }); return true; }
          await pending.delete(t); const p = await db.add(t, { balance: q.gain, won: q.gain, skill_won: q.gain }); await db.gameAdd(q.game || 'stampede', { won: q.gain, skill_won: q.gain }); if (q.sid) try { await db.spinSkill(q.sid, q.gain); } catch (e) {}
          ok(res, { hit: true, win: q.gain, moves: q.moves, wins: q.wins, player: pub(p) }); return true; }
        bad(res, 404, 'not found'); return true;
      } catch (e) { console.error('casino', u, e.message); bad(res, 500, 'server'); return true; }
    }
  };
}
module.exports = { memoryDb, JP_SEED, JP_RATE, createCasino, BETS, BUYINS, SKILLED_RTP, KTAB, KTABS, GAMES, lerpTab };
