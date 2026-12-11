// Rio Blaze Fireball roulette: bet coverage, payouts, bonus, skill move, route checks
'use strict';
const assert = require('assert'), RL = require('./casino-roulette'), E = require('./casino-engine'), http = require('http');
let pass = 0, fail = 0; const T = (n, f) => Promise.resolve().then(f).then(() => pass++, e => { fail++; console.log('FAIL', n, e.message); });
(async () => {
  await T('covers', () => { assert.deepStrictEqual(RL.cover('n-17'), [17]); assert.deepStrictEqual(RL.cover('sp-1-2'), [1, 2]); assert.strictEqual(RL.cover('sp-3-4'), null); assert.deepStrictEqual(RL.cover('sp-2-5'), [2, 5]); assert.deepStrictEqual(RL.cover('sp-0-3'), [0, 3]);
    assert.deepStrictEqual(RL.cover('st-2'), [4, 5, 6]); assert.deepStrictEqual(RL.cover('co-1'), [1, 2, 4, 5]); assert.strictEqual(RL.cover('co-3'), null); assert.strictEqual(RL.cover('ln-1').length, 6);
    assert.strictEqual(RL.cover('dz-3').length, 12); assert.deepStrictEqual(RL.cover('cl-1').slice(0, 3), [1, 4, 7]); assert.strictEqual(RL.cover('red').length, 18); assert.strictEqual(RL.cover('n-37'), null); assert.strictEqual(RL.cover('zz'), null); });
  await T('wheel', () => { assert.strictEqual(RL.WHEEL.length, 37); assert.strictEqual(new Set(RL.WHEEL).size, 37); });
  await T('pays', () => { const r = E.rng(3); for (let i = 0; i < 3000; i++) { const x = RL.spin(r, { 'n-7': 100, red: 100, 'dz-1': 100 }, 1);
      let exp = 0; if (x.n === 7) exp += 2600; if (RL.RED.has(x.n)) exp += 200; if (x.n >= 1 && x.n <= 12) exp += 300; assert.strictEqual(x.base, exp);
      if (x.fire) { assert.strictEqual(x.n, 7); assert(x.bonus.some(b => b.n === 7)); } } });
  await T('bonus numbers 3-7', () => { const r = E.rng(9); for (let i = 0; i < 2000; i++) { const b = RL.bonusNumbers(r); assert(b.length >= 3 && b.length <= 7); assert.strictEqual(new Set(b.map(x => x.n)).size, b.length); } });
  await T('hold rules', () => { const r = E.rng(5); for (let i = 0; i < 3000; i++) { const H = RL.fireHold(r, 1); const s = H.steps; assert.strictEqual(s[0].left, 3); assert(H.rows >= 3 && H.rows <= 7);
      for (let j = 1; j < s.length; j++) assert.strictEqual(s[j].left, s[j].add.length ? 3 : s[j - 1].left - 1);
      H.steps[s.length - 1].cells.forEach((c, idx) => { if (c) assert(idx >= (7 - H.rows) * 5); }); } });
  await T('payback near table', () => { const p = RL.payback(1, 40000, E.rng(77)); assert(Math.abs(p.perfect - 0.9473) < 0.03, p.perfect); });
  // route
  const { startServer } = require('./server.js'); const srv = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'k' } }); const port = srv.port;
  const post = (u, b) => new Promise((ok, no) => { const d = JSON.stringify(b); const q = http.request({ port, path: u, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } }, s => { let x = ''; s.on('data', c => x += c); s.on('end', () => ok({ code: s.statusCode, j: JSON.parse(x || '{}') })); }); q.on('error', no); q.end(d); });
  const j = (await post('/casino/join', { name: 'RT' })).j; await post('/casino/buyin', { t: j.t, amount: 100000 });
  await T('bad bet', async () => { assert.strictEqual((await post('/casino/roulette', { t: j.t, bets: { 'sp-3-4': 100 } })).code, 400); assert.strictEqual((await post('/casino/roulette', { t: j.t, bets: { red: 30 } })).code, 400); assert.strictEqual((await post('/casino/roulette', { t: j.t, bets: { red: 2600 } })).code, 400); });
  await T('spin + move', async () => { let done = 0; for (let i = 0; i < 400 && done < 3; i++) { await new Promise(r => setTimeout(r, 260)); const x = await post('/casino/roulette', { t: j.t, bets: { red: 100, 'n-17': 25 } });
      assert.strictEqual(x.code, 200, JSON.stringify(x.j)); const bal0 = x.j.player.balance;
      if (x.j.skill) { assert.strictEqual(RL.WHEEL[(x.j.idx + (x.j.skill.dir === 'up' ? -1 : 1) + 37) % 37], x.j.skill.at);
        const wrong = await post('/casino/skill', { t: j.t, reel: 0, dir: x.j.skill.dir === 'up' ? 'down' : 'up' }); assert.strictEqual(wrong.j.hit, false);
        const right = await post('/casino/skill', { t: j.t, reel: 0, dir: x.j.skill.dir }); assert.strictEqual(right.j.hit, true); assert.strictEqual(right.j.player.balance, bal0 + x.j.base); done++; } } assert(done >= 3); });
  await srv.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
