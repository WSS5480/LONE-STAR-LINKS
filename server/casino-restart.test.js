// Dec 12 2026: an open skill round survives a server restart (Steve: "Says to select the green arrow to win and nothing worked" after a deploy).
// Needs a local Postgres: TEST_DATABASE_URL=postgres://...localhost... (skipped without it).
'use strict';
const assert = require('assert'), http = require('http'); const DB = process.env.TEST_DATABASE_URL || '';
if (!/localhost|127\.0\.0\.1/.test(DB)) { console.log('0 passed, 0 failed (restart test skipped: no local TEST_DATABASE_URL)'); process.exit(0); }
(async () => { const { startServer } = require('./server.js'); let pass = 0, fail = 0;
  const call = (port, u, b) => new Promise((ok, no) => { const d = b ? JSON.stringify(b) : null; const q = http.request({ port, path: u, method: b ? 'POST' : 'GET', headers: b ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } : {} }, s => { let x = ''; s.on('data', c => x += c); s.on('end', () => ok({ code: s.statusCode, j: JSON.parse(x || '{}') })); }); q.on('error', no); q.end(d || undefined); });
  try { let A = await startServer({ port: 0, env: { DATABASE_URL: DB, CASINO_KEY: 'k' } }); const j = (await call(A.port, '/casino/join', { name: 'RS' })).j; await call(A.port, '/casino/buyin', { t: j.t, amount: 50000 });
    let sk = null; for (let i = 0; i < 300 && !sk; i++) { await new Promise(r => setTimeout(r, 260)); const x = await call(A.port, '/casino/spin', { t: j.t, bet: 100, game: 'stampede' }); if (x.j.skill) sk = x.j.skill; }
    assert(sk, 'got a skill round'); await A.close();
    const B = await startServer({ port: 0, env: { DATABASE_URL: DB, CASINO_KEY: 'k' } });
    const w = await call(B.port, '/casino/skill', { t: j.t, reel: sk.reel, row: sk.row, dir: sk.dir }); assert.strictEqual(w.code, 200, JSON.stringify(w.j)); assert.strictEqual(w.j.hit, true, 'right move still pays after the restart');
    const again = await call(B.port, '/casino/skill', { t: j.t, reel: sk.reel, row: sk.row, dir: sk.dir }); assert.strictEqual(again.code, 410, 'paid once only');
    await new Promise(r => setTimeout(r, 260)); assert.strictEqual((await call(B.port, '/casino/spin', { t: j.t, bet: 100, game: 'stampede' })).code, 200, 'can spin on'); await B.close(); pass++;
  } catch (e) { fail++; console.log('FAIL restart', e.message); }
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
