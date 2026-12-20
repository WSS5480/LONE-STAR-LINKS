// Course records + top 10 (Dec 20 2026, Steve: "Add course record and top 10 to golf").
'use strict';
const { startServer } = require('./server.js');
const G = require('../golf.js'), { autoGolf } = require('./rooms');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
// play a whole round with the auto shot; `worse` = hit everything a bit short (higher scores)
function play(o, worse) { let s = G.newMatch(o), n = 0; while (!s.over && n < 2000) { const i = autoGolf(G, s, 'x' + n); if (worse) i.power = +(i.power * 0.8).toFixed(4); s = G.applyShot(s, i).state; n++; } return s; }
(async () => {
  const sv = await startServer({ port: 0, env: { DATABASE_URL: '', CASINO_KEY: 'k', ALLOWED_ORIGINS: '' } }); const B = 'http://127.0.0.1:' + sv.port;
  const post = (b) => fetch(B + '/golf/board', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status }));
  const get = u => fetch(B + u).then(r => r.json());
  const o1 = { players: [{ name: 'You', color: '#fff' }], seed: 'abc123', opts: { ctp: false }, course: 'park' };
  const s1 = play(o1), t1 = G.totals(s1)[0];
  let r = await post({ o: o1, log: s1.log, mode: 'solo' }); ok(r.ok && r.results.length === 0, 'a round by "You" with no name is checked but not posted');
  r = await post({ o: o1, log: s1.log, names: ['Steve'], mode: 'solo' });
  ok(r.ok && r.results.length === 1 && r.results[0].strokes === t1.strokes && r.results[0].rank === 1 && r.results[0].record, 'solo round replayed by the server: course record, server score = real score');
  r = await post({ o: o1, log: s1.log, names: ['Steve'], mode: 'solo' }); ok(r.top.length === 1, 'the same round posted twice counts once');
  let b = await get('/golf/board?c=park'); ok(b.top.length === 1 && b.top[0].name === 'Steve' && b.top[0].toPar === t1.toPar && b.par === t1.strokes - t1.toPar, 'board shows the record with to-par and course par');
  // tampering: a cut-off log, a bad shot seed, a part round, practice, the legacy course
  ok((await post({ o: o1, log: s1.log.slice(0, -1), names: ['Steve'] })).status === 422, 'unfinished round refused');
  const bad = s1.log.map(x => Object.assign({}, x)); bad[2].seed = 'bad seed!'; ok((await post({ o: o1, log: bad, names: ['Steve'] })).status === 422, 'a shot with a bad seed is refused');
  const bad2 = s1.log.map(x => Object.assign({}, x)); bad2[0].club = 'NOPE'; ok((await post({ o: o1, log: bad2, names: ['Steve'] })).status === 422, 'a bad club is refused');
  ok((await post({ o: Object.assign({}, o1, { holes: [27, 28] }), log: s1.log, names: ['Steve'] })).status === 400, 'part rounds refused');
  ok((await post({ o: Object.assign({}, o1, { opts: { practice: true } }), log: s1.log, names: ['Steve'] })).status === 400, 'practice refused');
  ok((await post({ o: Object.assign({}, o1, { course: 'main' }), log: s1.log, names: ['Steve'] })).status === 400, 'old 3-hole course has no board');
  // pass & play: 3 players, best per player; a worse round by the record holder doesn't push others off
  const o2 = { players: [{ name: 'Rick' }, { name: 'Player 2' }, { name: 'Ana' }], seed: 'pp-1', opts: { skins: true }, course: 'park' };
  const s2 = play(o2, true), t2 = G.totals(s2);
  r = await post({ o: o2, log: s2.log, mode: 'pass' }); ok(r.ok && r.results.length === 2 && r.results.every(x => x.rank != null), '"Player 2" is left off; Rick and Ana go on');
  const o3 = { players: [{ name: 'steve' }], seed: 'worse1', opts: {}, course: 'park' }, s3 = play(o3, true);
  r = await post({ o: o3, log: s3.log, mode: 'solo' });
  b = await get('/golf/board?c=park'); ok(b.top.filter(x => x.name.toLowerCase() === 'steve').length === 1 && b.top.length === 3, 'one line per player (their best), names match without caring about capitals');
  ok(b.top.every((x, i) => i === 0 || b.top[i - 1].strokes <= x.strokes), 'board in order, best first');
  // online: the room hands its finished state straight over; a seat that left is not posted
  const o4 = { players: [{ name: 'Online A' }, { name: 'Online B' }], seed: 'room1', opts: {}, course: 'resaca' }, s4 = play(o4);
  const n4 = await sv.board.addOnline({ code: 'ABCD', state: s4, seats: [{}, { left: true }] }); ok(n4 === 1, 'online round: only the player who stayed is posted');
  const rec = (await get('/golf/records')).records; ok(rec.park && rec.park.name === b.top[0].name && rec.resaca && rec.resaca.name === 'Online A', 'records for every course in one call');
  // 10 max, and the top 10 cut-off works
  for (let i = 0; i < 11; i++) { const o = { players: [{ name: 'Golfer ' + i }], seed: 'many' + i, opts: {}, course: 'park' }; await post({ o, log: play(o, i % 2).log }); }
  b = await get('/golf/board?c=park'); ok(b.top.length === 10 && b.top[0].rank === 1 && b.top[9].rank === 10, 'top 10 only');
  ok((await get('/golf/board?c=nope')).error, 'unknown course');
  // a full live online game ends -> its players land on the board (rooms hook)
  await sv.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
