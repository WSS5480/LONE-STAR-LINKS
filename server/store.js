// Storage for the games server. Postgres when DATABASE_URL is set, in-memory otherwise (local runs + tests).
// Rules (owner's lesson from another app): never read a whole table — every read is by (game, code) or a narrow
// indexed filter; finished matches go to their own table, not into the room rows.
'use strict';

const ROOM_TTL_H = 24; // a room row nobody has touched for this long is deleted by cleanup()

function memoryStore() {
  const rooms = new Map(), results = [];
  const k = (game, code) => game + ':' + code;
  return {
    kind: 'memory',
    async init() {},
    async getRoom(game, code) { const r = rooms.get(k(game, code)); return r ? JSON.parse(JSON.stringify(r.data)) : null; },
    async putRoom(game, code, data) { rooms.set(k(game, code), { data: JSON.parse(JSON.stringify(data)), at: Date.now() }); },
    async deleteRoom(game, code) { rooms.delete(k(game, code)); },
    async roomExists(game, code) { return rooms.has(k(game, code)); },
    async saveResult(game, code, r) { results.push({ game, code, at: Date.now(), ...JSON.parse(JSON.stringify(r)) }); },
    async cleanup(maxAgeMs) { const cut = Date.now() - (maxAgeMs || ROOM_TTL_H * 3600e3); let n = 0; for (const [key, v] of rooms) if (v.at < cut) { rooms.delete(key); n++; } return n; },
    async close() {},
    _results: results, _rooms: rooms
  };
}

function pgStore(url) {
  const { Pool } = require('pg');
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new Pool({ connectionString: url, max: 5, ssl: local || /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false } });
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
    },
    async getRoom(game, code) { const r = await pool.query('SELECT state FROM games_rooms WHERE game = $1 AND code = $2', [game, code]); return r.rows[0] ? r.rows[0].state : null; },
    async putRoom(game, code, data) {
      await pool.query(`INSERT INTO games_rooms (game, code, state, updated_at) VALUES ($1, $2, $3, now())
        ON CONFLICT (game, code) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`, [game, code, JSON.stringify(data)]);
    },
    async deleteRoom(game, code) { await pool.query('DELETE FROM games_rooms WHERE game = $1 AND code = $2', [game, code]); },
    async roomExists(game, code) { const r = await pool.query('SELECT 1 FROM games_rooms WHERE game = $1 AND code = $2', [game, code]); return r.rowCount > 0; },
    async saveResult(game, code, r) {
      await pool.query('INSERT INTO games_results (game, code, players, scores, match) VALUES ($1, $2, $3, $4, $5)',
        [game, code, JSON.stringify(r.players), JSON.stringify(r.scores), JSON.stringify(r.match)]);
    },
    async cleanup(maxAgeMs) { const r = await pool.query("DELETE FROM games_rooms WHERE updated_at < now() - ($1::double precision * interval '1 millisecond')", [maxAgeMs || ROOM_TTL_H * 3600e3]); return r.rowCount; },
    async close() { await pool.end(); }
  };
}

function makeStore(url) { return url ? pgStore(url) : memoryStore(); }
module.exports = { makeStore, memoryStore, pgStore, ROOM_TTL_H };
