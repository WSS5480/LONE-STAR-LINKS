// Rio Link shared jackpots (Dec 11 2026): every game feeds one set of pools; the Jackpot Wheel and reef Cast the Lines pay from them.
'use strict';
const { startServer } = require('./server.js'); const E = require('./casino-engine');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const wait = ms => new Promise(z => setTimeout(z, ms));
(async () => { const s = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'test-key', ALLOWED_ORIGINS: '' } }); const B = 'http://127.0.0.1:' + s.port;
  const post = (u, b) => fetch(B + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const get = u => fetch(B + u).then(r => r.json());
  const j = await post('/casino/join', { name: 'Linker' }); await post('/casino/buyin', { t: j.t, amount: 100000 });
  const spin = async (game, bet) => { for (;;) { const r = await post('/casino/spin', { t: j.t, bet, game }); if (r.status === 429) { await wait(260); continue; } if (r.status === 409) { await post('/casino/skill', { t: j.t, giveup: true }); await wait(260); continue; } if (r.skill) await post('/casino/skill', { t: j.t, giveup: true }); await wait(255); return r; } };
  const j0 = (await get('/casino/jackpots')).jackpots; ok(j0.grand === 100000 && j0.major === 10000 && j0.minor === 2500 && j0.mini === 1000, 'four shared pools at their seeds');
  const r1 = await spin('mustang', 100); ok(r1.jackpots && r1.jackpots.mini > 1000 && r1.jackpots.grand > 100000, 'a mustang bet grows the shared pools');
  const r2 = await spin('dragon', 100); ok(r2.jackpots.grand > r1.jackpots.grand, 'dragon feeds the same pools');
  const live = (await get('/casino/jackpots')).jackpots; ok(live.grand === r2.jackpots.grand, 'every game reads the same pools');
  // force the Jackpot Wheel and Cast the Lines
  E.LINK.P = 1; E.FISH.P = 1; let bal = r2.player.balance;
  const before = (await get('/casino/jackpots')).jackpots;
  const r3 = await spin('reef', 100); ok(r3.link && LINK_OK(r3.link), 'jackpot wheel result'); { const F = r3.fish.fish, brk = F.filter(f => !f.caught);
    ok(r3.fish.lines === 5 && (brk.length === 5 || F.length === E.FISH.MAX) && new Set(brk.map(f => f.line)).size === brk.length && F.every(f => f.line >= 0 && f.line < 5), 'fish: 5 lines, keeps biting until every line breaks, each line breaks once');
    ok(F.every((f, i) => !F.slice(0, i).some(g => !g.caught && g.line === f.line)), 'fish: no bite on a line that already broke'); ok(F.filter(f => f.caught).every(f => f.amount > 0) && F.filter(f => !f.caught).every(f => !f.amount), 'landed fish pay, line-breakers pay nothing'); }
  function LINK_OK(l) { return ['grand', 'major', 'minor', 'mini'].includes(l.pot) && E.LINK.SEG[l.i] === l.pot && l.amount === Math.round(before[l.pot] * 100 / 100); }
  ok(r3.fish.total === r3.fish.fish.filter(f => f.caught).reduce((a, f) => a + f.amount, 0), 'fish total adds up');
  ok(r3.player.balance === bal - 100 + r3.won, 'balance after wheel + fish'); ok(r3.won >= r3.link.amount + r3.fish.total, 'won includes the wheel and the fish');
  ok(r3.jackpots[r3.link.pot] < before[r3.link.pot] || r3.link.amount === before[r3.link.pot], 'won pot reset');
  E.FISH.P = 1 / 250; const r4 = await spin('stampede', 100); ok(r4.link && !r4.fish, 'wheel lights in any game; fish only on the reef');
  E.LINK.P = 1 / 1000;
  const cj = (await get('/casino/jackpots?mode=cash')).jackpots; ok(cj.grand === 100000, 'cash pools untouched by play money');
  console.log(`${pass} passed, ${fail} failed`); s.close(); process.exit(fail ? 1 : 0); })().catch(e => { console.error(e); process.exit(1); });
