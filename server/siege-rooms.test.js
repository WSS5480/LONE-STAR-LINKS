// node server/siege-rooms.test.js — Gulf Siege online: the golf rooms with the siege engine, then a real WebSocket round trip on /siege/ws.
'use strict';
const path = require('path');
const N = require(path.join(__dirname, '..', 'net.js')), E = require('./siege-engine');
const { createRooms } = require('./rooms'), { memoryStore } = require('./store'), { startServer } = require('./server');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
function conn() { const c = { box: [], send(m) { c.box.push(JSON.parse(JSON.stringify(m))); } }; c.last = t => c.box.filter(m => !t || m.t === t).slice(-1)[0]; return c; }
function mk() { let t = 1e6; const store = memoryStore(), sent = []; const R = createRooms({ engine: E, Net: N, store, now: () => t, turnMs: 60e3, awayMs: 10e3, pushSend: async (s, p) => { sent.push(p); } }); return { R, store, sent, adv: ms => { t += ms; } }; }
const snap = (h, d) => ({ h, d });
const shot = (st, res) => ({ n: st.shotNo, input: { yaw: 0.1, pitch: 0.02, res } });

(async () => {
  { const { R, store, sent, adv } = mk(); const a = conn(), b = conn();
    await R.create(a, { name: 'Steve', title: 'Siege night' }); const code = a.last('joined').code;
    ok(await store.roomExists('siege', code) && !(await store.roomExists('golf', code)), 'siege rooms are stored apart from golf');
    await R.join(b, { code, name: 'Pat' });
    const sub = ep => ({ endpoint: 'https://push.example/' + ep, keys: { p256dh: 'BPk' + ep, auth: 'a' + ep } });
    await R.handle(a, { t: 'push', sub: sub('a') }); await R.handle(b, { t: 'push', sub: sub('b') }); R.disconnect(b); await R.resume(b, { code, token: b.last('joined').token }); b.box.length = 0;
    await R.start(a, { opts: { lvl: 3 } }); const st = b.last('start').state;
    ok(st.lvl === 3 && st.turn === 0 && st.p.length === 2 && st.maxShots === 10, 'start: level 3, seat 0 first, 10 shots each');
    ok(st.wind && st.wind.s >= 0 && st.wind.s <= 14, 'wind comes from the server');
    await R.shot(b, shot(st, { castle: 80, kills: 1, hp: 100, won: false, snap: snap([100, 50], [1, 0]) })); ok(b.last('error').code === 'turn', 'not your turn');
    await R.shot(a, shot(st, { castle: 80, kills: 1, hp: 92, won: false, snap: snap([100, 50], [1, 0]) }));
    const s1 = b.last('shot'); ok(s1 && s1.seat === 0 && s1.input.res.castle === 80 && s1.input.wind && s1.state.turn === 1, 'shot passes to the other phone with its result and wind; Pat is up');
    ok(sent.some(p => p.kind === 'turn'), 'turn alert sent');
    ok(s1.state.wind.s !== st.wind.s || s1.state.wind.a !== st.wind.a, 'new wind for the next shot');
    // results only go one way
    await R.shot(b, shot(s1.state, { castle: 100, kills: 0, hp: 100, won: true, snap: snap([200, 200], [1, 1]) }));
    const s2 = a.last('shot'); ok(s2.state.p[1].castle === 100 && !s2.state.p[1].won, 'a fake win with the castle standing is not a win');
    await R.shot(a, shot(s2.state, { castle: 90, kills: 0, hp: 100, won: false, snap: snap([1, 1], [1, 1]) }));
    const s3 = b.last('shot'); ok(s3.state.p[0].castle === 80 && s3.state.p[0].kills === 1 && s3.state.p[0].hp === 92, 'castle cannot grow back, kills and damage stay');
    // Pat takes the castle on shot 2; Steve keeps going until he does or runs out
    await R.shot(b, shot(s3.state, { castle: 10, kills: 2, hp: 100, won: true, snap: snap([0, 0], [0, 0]) }));
    const s4 = a.last('shot'); ok(s4.state.p[1].won && s4.state.p[1].done && s4.state.turn === 0, 'Pat wins her castle in 2; Steve keeps shooting');
    let s = s4.state; for (let k = 0; k < 20 && !s.over; k++) { await R.shot(a, shot(s, { castle: 80, kills: 1, hp: 92, won: false, snap: snap([1], [1]) })); s = a.last('shot').state; }
    ok(s.over && s.p[0].shots === 10 && a.last('shot').room.phase === 'over', 'Steve runs out at 10 shots; game over');
    const stn = E.standings(s); ok(stn[0].p === 1 && stn[1].p === 0, 'Pat wins (took the castle)');
    ok(sent.some(p => p.kind === 'over' && /Pat wins/.test(p.body)), 'game-over alert names the winner');
    // My Games card
    const c = conn(); await R.status(c, { id: 1, games: [{ code, token: a.last('joined').token }] }); const g = c.last('status').games[0];
    ok(g.ok && g.phase === 'over' && g.winner === 1 && g.lvl === 3, 'My Games card: over, winner, level');
    // live mode: a turn timeout spends the shot, nothing changes
    const x = conn(), y = conn(); await R.create(x, { name: 'X', mode: 'live' }); const c2 = x.last('joined').code; await R.join(y, { code: c2, name: 'Y' }); await R.start(x, { opts: { lvl: 1 } });
    adv(61e3); await R.tick(); const ls = y.last('shot'); ok(ls && ls.auto && ls.state.p[0].shots === 1 && ls.state.p[0].castle === 100 && ls.state.turn === 1, 'live: a timed-out turn is spent, castle untouched');
    // leave: their turns play themselves out
    await R.leave(y); const after = x.last('shot'); ok(after && after.auto && after.state.p[1].shots === 1 && after.state.turn === 0, 'a player who leaves: their turn plays itself straight away; back to X');
  }
  // ---- real server: /siege/ws and /golf/ws side by side
  { const srv = await startServer({ port: 0, env: { DATABASE_URL: '' } }); const base = 'http://localhost:' + srv.port;
    const WS = require('ws'); const A = N.ws(base, { game: 'siege', WebSocket: WS }), B = N.ws(base, { game: 'siege', WebSocket: WS });
    const j = await A.create({ name: 'Steve' }, { title: 'T' }); await B.join(j.code, { name: 'Pat' });
    const started = new Promise(r => B.onStart(r)); await A.start({ lvl: 2 }); const m = await started; ok(m.state.lvl === 2, 'over the wire: start on /siege/ws');
    const got = new Promise(r => B.onShot(r)); await A.sendShot({ n: 0, yaw: 0, pitch: 0, res: { castle: 70, kills: 0, hp: 100, won: false, snap: { h: [1], d: [1] } } }); const sh = await got;
    ok(sh.from === 0 && sh.input.res.castle === 70 && sh.state.turn === 1, 'over the wire: shot relayed');
    const G = N.ws(base, { game: 'golf', WebSocket: WS }); const jg = await G.create({ name: 'Golfer' }, {}); ok(/^[A-Z2-9]{4}$/.test(jg.code), 'golf still answers on /golf/ws');
    const h = await (await fetch(base + '/healthz')).json(); ok(h.ok && h.siege && h.siege.rooms >= 1, 'healthz counts siege rooms');
    A.close(); B.close(); G.close(); await srv.close();
  }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
