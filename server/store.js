// Storage for the games server. Postgres when DATABASE_URL is set, in-memory otherwise (local runs + tests).
// Rules (owner's lesson from another app): never read a whole table — every read is by (game, code) or a narrow
// indexed filter; finished matches go to their own table, not into the room rows.
'use strict';

const ROOM_TTL_H = 14 * 24; // a room row nobody has touched for 14 days is deleted by cleanup() (pending games wait for friends)

function memoryStore() {
  const rooms = new Map(), results = [], push = new Map(); // push: game:code:seat -> Map(endpoint -> sub)
  const k = (game, code) => game + ':' + code;
  return {
    kind: 'memory',
    async getConfig(key) { return (this._cfg || (this._cfg = new Map())).get(key) || null; },
    async setConfigOnce(key, value) { const m = this._cfg || (this._cfg = new Map()); if (!m.has(key)) m.set(key, value); return m.get(key); },
    async init() {},
    async getRoom(game, code) { const r = rooms.get(k(game, code)); return r ? JSON.parse(JSON.stringify(r.data)) : null; },
    async putRoom(game, code, data) { rooms.set(k(game, code), { data: JSON.parse(JSON.stringify(data)), at: Date.now() }); },
    async deleteRoom(game, code) { rooms.delete(k(game, code)); },
    async roomExists(game, code) { return rooms.has(k(game, code)); },
    async saveResult(game, code, r) { results.push({ game, code, at: Date.now(), ...JSON.parse(JSON.stringify(r)) }); },
    async cleanup(maxAgeMs) { const cut = Date.now() - (maxAgeMs || ROOM_TTL_H * 3600e3); let n = 0; for (const [key, v] of rooms) if (v.at < cut) { rooms.delete(key); for (const pk of push.keys()) if (pk.startsWith(key + ':')) push.delete(pk); n++; } return n; },
    async putPush(game, code, seat, sub) { const key = k(game, code) + ':' + seat; if (!push.has(key)) push.set(key, new Map()); push.get(key).set(sub.endpoint, JSON.parse(JSON.stringify(sub))); },
    async listPush(game, code, seat) { const m = push.get(k(game, code) + ':' + seat); return m ? Array.from(m.values()) : []; },
    async deletePush(game, code, seat, endpoint) { const m = push.get(k(game, code) + ':' + seat); if (m) m.delete(endpoint); },
    // course boards (Dec 20 2026): one row per player per finished full-course round; rkey makes a re-post of the same round a no-op
    async boardAdd(game, rows) { const B = this._board || (this._board = []); let n = 0; for (const r of rows) { if (B.some(x => x.game === game && x.rkey === r.rkey)) continue; B.push(Object.assign({ game, at: Date.now() }, r)); n++; } return n; },
    async boardTop(game, course, n) { const best = new Map(); (this._board || []).filter(x => x.game === game && x.course === course).sort((a, b) => a.strokes - b.strokes || a.at - b.at).forEach(x => { if (!best.has(x.name_key)) best.set(x.name_key, x); });
      return [...best.values()].slice(0, n || 10).map(x => ({ name: x.name, strokes: x.strokes, to_par: x.to_par, mode: x.mode, at: new Date(x.at).toISOString(), rkey: x.rkey, pid: x.pid == null ? null : Number(x.pid) })); },
    async boardClaim(game, pid, pre, seat) { (this._board || []).forEach(x => { if (x.game === game && x.pid == null && x.rkey.startsWith(pre) && x.rkey.endsWith(':' + seat)) x.pid = pid; }); },
    // golfer looks (Dec 27 2026, looks.js): one per account
    async lookPut(pid, r) { (this._looks || (this._looks = new Map())).set(Number(pid), r); },
    async lookDel(pid) { if (this._looks) this._looks.delete(Number(pid)); },
    async lookBy(pid) { const r = this._looks && this._looks.get(Number(pid)); return r ? { id: r.id, look: r.look } : null; },
    async lookOwner(id) { for (const [p, r] of this._looks || []) if (r.id === id) return p; return null; },
    async lookGet(id, k) { for (const r of (this._looks || new Map()).values()) if (r.id === id) return r[k]; return null; },
    async lookIds(pids) { const o = {}; pids.forEach(p => { const r = this._looks && this._looks.get(Number(p)); if (r) o[p] = r.id; }); return o; },
    async boardRecords(game) { const out = {}; (this._board || []).filter(x => x.game === game).sort((a, b) => a.strokes - b.strokes || a.at - b.at).forEach(x => { if (!out[x.course]) out[x.course] = { name: x.name, strokes: x.strokes, to_par: x.to_par, at: new Date(x.at).toISOString(), pid: x.pid == null ? null : Number(x.pid) }; }); return out; },
    async close() {},
    _results: results, _rooms: rooms, _push: push
  };
}

function pgStore(url) {
  const { Pool } = require('pg');
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new Pool({ connectionString: url, max: 5, ssl: local || /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false } });
  pool.on('error', e => console.error('db connection dropped:', e && e.message)); // an idle connection cut by the database must not stop the server
  return {
    kind: 'postgres',
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS games_rooms (
        game text NOT NULL, code text NOT NULL, state jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (game, code))`);
      await pool.query('CREATE INDEX IF NOT EXISTS games_rooms_updated ON games_rooms (updated_at)');
      await pool.query(`CREATE TABLE IF NOT EXISTS games_results (
        id bigserial PRIMARY KEY, game text NOT NULL, code text NOT NULL, finished_at timestamptz NOT NULL DEFAULT now(),
        players jsonb NOT NULL, scores jsonb NOT NULL, match jsonb NOT NULL)`);
      await pool.query('CREATE INDEX IF NOT EXISTS games_results_game_time ON games_results (game, finished_at DESC)');
      await pool.query(`CREATE TABLE IF NOT EXISTS games_push (
        game text NOT NULL, code text NOT NULL, seat int NOT NULL, endpoint text NOT NULL, keys jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (game, code, seat, endpoint))`);
      await pool.query('CREATE INDEX IF NOT EXISTS games_push_updated ON games_push (updated_at)');
      await pool.query('CREATE TABLE IF NOT EXISTS games_config (key text PRIMARY KEY, value jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())');
      await pool.query(`CREATE TABLE IF NOT EXISTS games_board (
        id bigserial PRIMARY KEY, game text NOT NULL, course text NOT NULL, name text NOT NULL, name_key text NOT NULL, strokes int NOT NULL, to_par int NOT NULL,
        mode text NOT NULL, rkey text NOT NULL, at timestamptz NOT NULL DEFAULT now(), UNIQUE (game, rkey))`);
      await pool.query('CREATE INDEX IF NOT EXISTS games_board_course ON games_board (game, course, strokes, at)');
      await pool.query('ALTER TABLE games_board ADD COLUMN IF NOT EXISTS pid bigint'); // the account behind the round, for its picture (Dec 27 2026)
      await pool.query('CREATE TABLE IF NOT EXISTS golf_looks (player_id bigint PRIMARY KEY, id text UNIQUE NOT NULL, look jsonb NOT NULL, face bytea NOT NULL, pic bytea NOT NULL, at timestamptz NOT NULL DEFAULT now())');
    },
    // small server-side settings read by key (e.g. the Web Push key pair the server made for itself on first boot)
    async getConfig(key) { const r = await pool.query('SELECT value FROM games_config WHERE key = $1', [key]); return r.rows[0] ? r.rows[0].value : null; },
    async setConfigOnce(key, value) { await pool.query('INSERT INTO games_config (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, JSON.stringify(value)]); return this.getConfig(key); },
    async getRoom(game, code) { const r = await pool.query('SELECT state FROM games_rooms WHERE game = $1 AND code = $2', [game, code]); return r.rows[0] ? r.rows[0].state : null; },
    async putRoom(game, code, data) {
      await pool.query(`INSERT INTO games_rooms (game, code, state, updated_at) VALUES ($1, $2, $3, now())
        ON CONFLICT (game, code) DO UPDATE SET state = EXCLUDED.state, updated_at = now()
        WHERE COALESCE((games_rooms.state->'state'->>'shotNo')::int, -1) <= COALESCE((EXCLUDED.state->'state'->>'shotNo')::int, -1)`, [game, code, JSON.stringify(data)]); // never save an older game over a newer one (two servers overlap during a deploy)
    },
    async deleteRoom(game, code) { await pool.query('DELETE FROM games_rooms WHERE game = $1 AND code = $2', [game, code]); },
    async roomExists(game, code) { const r = await pool.query('SELECT 1 FROM games_rooms WHERE game = $1 AND code = $2', [game, code]); return r.rowCount > 0; },
    async saveResult(game, code, r) {
      await pool.query('INSERT INTO games_results (game, code, players, scores, match) VALUES ($1, $2, $3, $4, $5)',
        [game, code, JSON.stringify(r.players), JSON.stringify(r.scores), JSON.stringify(r.match)]);
    },
    async cleanup(maxAgeMs) {
      const age = maxAgeMs || ROOM_TTL_H * 3600e3;
      const r = await pool.query("DELETE FROM games_rooms WHERE updated_at < now() - ($1::double precision * interval '1 millisecond')", [age]);
      await pool.query("DELETE FROM games_push WHERE updated_at < now() - ($1::double precision * interval '1 millisecond') AND (game <> 'golf-acct' OR updated_at < now() - interval '180 days')", [age]);
      return r.rowCount;
    },
    async putPush(game, code, seat, sub) {
      await pool.query(`INSERT INTO games_push (game, code, seat, endpoint, keys, updated_at) VALUES ($1, $2, $3, $4, $5, now())
        ON CONFLICT (game, code, seat, endpoint) DO UPDATE SET keys = EXCLUDED.keys, updated_at = now()`, [game, code, seat, sub.endpoint, JSON.stringify(sub.keys || {})]);
    },
    async listPush(game, code, seat) { const r = await pool.query('SELECT endpoint, keys FROM games_push WHERE game = $1 AND code = $2 AND seat = $3', [game, code, seat]); return r.rows.map(x => ({ endpoint: x.endpoint, keys: x.keys })); },
    async deletePush(game, code, seat, endpoint) { await pool.query('DELETE FROM games_push WHERE game = $1 AND code = $2 AND seat = $3 AND endpoint = $4', [game, code, seat, endpoint]); },
    async boardAdd(game, rows) { let n = 0; for (const r of rows) { const q = await pool.query('INSERT INTO games_board (game, course, name, name_key, strokes, to_par, mode, rkey, pid) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (game, rkey) DO NOTHING', [game, r.course, r.name, r.name_key, r.strokes, r.to_par, r.mode, r.rkey, r.pid == null ? null : r.pid]); n += q.rowCount; } return n; },
    // each player's best round on the course, best first (ties: whoever got there first); a narrow indexed read, never the whole table
    async boardTop(game, course, n) { const r = await pool.query(`SELECT name, strokes, to_par, mode, at, rkey, pid FROM (SELECT DISTINCT ON (name_key) name, strokes, to_par, mode, at, rkey, pid FROM games_board WHERE game = $1 AND course = $2 ORDER BY name_key, strokes, at) b ORDER BY strokes, at LIMIT $3`, [game, course, n || 10]);
      return r.rows.map(x => ({ name: x.name, strokes: x.strokes, to_par: x.to_par, mode: x.mode, at: new Date(x.at).toISOString(), rkey: x.rkey, pid: x.pid == null ? null : Number(x.pid) })); },
    async boardRecords(game) { const r = await pool.query('SELECT DISTINCT ON (course) course, name, strokes, to_par, at, pid FROM games_board WHERE game = $1 ORDER BY course, strokes, at', [game]); const out = {}; r.rows.forEach(x => { out[x.course] = { name: x.name, strokes: x.strokes, to_par: x.to_par, at: new Date(x.at).toISOString(), pid: x.pid == null ? null : Number(x.pid) }; }); return out; },
    async boardClaim(game, pid, pre, seat) { await pool.query('UPDATE games_board SET pid = $2 WHERE game = $1 AND pid IS NULL AND starts_with(rkey, $3) AND right(rkey, $5) = $4', [game, pid, pre, ':' + seat, (':' + seat).length]); },
    // golfer looks (Dec 27 2026, looks.js): one per account; pictures are read one at a time by id
    async lookPut(pid, r) { await pool.query('INSERT INTO golf_looks (player_id, id, look, face, pic) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (player_id) DO UPDATE SET id = EXCLUDED.id, look = EXCLUDED.look, face = EXCLUDED.face, pic = EXCLUDED.pic, at = now()', [pid, r.id, JSON.stringify(r.look), r.face, r.pic]); },
    async lookDel(pid) { await pool.query('DELETE FROM golf_looks WHERE player_id = $1', [pid]); },
    async lookBy(pid) { const r = await pool.query('SELECT id, look FROM golf_looks WHERE player_id = $1', [pid]); return r.rows[0] || null; },
    async lookOwner(id) { const r = await pool.query('SELECT player_id FROM golf_looks WHERE id = $1', [id]); return r.rows[0] ? Number(r.rows[0].player_id) : null; },
    async lookGet(id, k) { const c = { look: 'look', face: 'face', pic: 'pic' }[k]; const r = await pool.query('SELECT ' + c + ' AS v FROM golf_looks WHERE id = $1', [id]); return r.rows[0] ? r.rows[0].v : null; },
    async lookIds(pids) { const r = await pool.query('SELECT player_id, id FROM golf_looks WHERE player_id = ANY($1::bigint[])', [pids]), o = {}; r.rows.forEach(x => { o[x.player_id] = x.id; }); return o; },
    async close() { await pool.end(); }
  };
}

function makeStore(url) { return url ? pgStore(url) : memoryStore(); }
module.exports = { makeStore, memoryStore, pgStore, ROOM_TTL_H };
