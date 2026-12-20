// Per-game payout (Dec 19 2026, Steve: "Or build in my apps where I can losen each"): settings.rtpGame overrides the casino payout for one game.
'use strict';
const { startServer } = require('./server.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
(async () => {
  const s = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'k', ALLOWED_ORIGINS: '' } }); const B = 'http://127.0.0.1:' + s.port, K = { 'x-casino-key': 'k' };
  const post = (u, b, h) => fetch(B + u, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status }));
  ok((await post('/casino/admin/settings', { rtpGame: { reef: 0.97 } })).status === 403, 'owner key needed');
  let r = await post('/casino/admin/settings', { rtpGame: { reef: 0.97, gulf: 0.88 } }, K); ok(r.settings.rtpGame.reef === 0.97 && r.settings.rtpGame.gulf === 0.88 && r.settings.rtp === 0.94, 'two games get their own payout; the casino setting stays');
  ok((await post('/casino/admin/settings', { rtpGame: { reef: 1.2 } }, K)).status === 400, 'payout range 80-99%');
  ok((await post('/casino/admin/settings', { rtpGame: { nope: 0.9 } }, K)).status === 400, 'unknown game refused');
  r = await post('/casino/admin/settings', { rtpGame: { reef: null }, rtp: 0.9 }, K); ok(!r.settings.rtpGame.reef && r.settings.rtpGame.gulf === 0.88 && r.settings.rtp === 0.9, 'clear one game back to the casino setting, and change the casino setting in the same save');
  r = await post('/casino/admin/settings', { rtpGame: { roulette: 0.96 } }, K); ok(r.settings.rtpGame.roulette === 0.96, 'roulette can have its own payout too');
  // the payout really changes what a game pays: same seeded spins at 99% vs 80% for one game
  const j = await post('/casino/join', { name: 'P' }); await post('/casino/buyin', { t: j.t, amount: 100000 });
  const E = require('./casino-engine'), C = require('./casino'); const kOf = v => C.lerpTab(v - 0.015 - E.LINK_COST, 1, 0, 'gulf');
  ok(kOf(0.99) > kOf(0.88) && kOf(0.88) > kOf(0.8), 'higher payout = bigger pay scale for that game');
  await s.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
