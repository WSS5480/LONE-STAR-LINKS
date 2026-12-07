// node server/rooms.test.js — room logic with the in-memory store and a fake clock, then a real WebSocket round trip.
// No ball positions are hard-coded: the engine (golf.js) is loaded from the repo and checked against Golf.replay.
'use strict';
const path = require('path');
const G = require(path.join(__dirname, '..', 'golf.js')), N = require(path.join(__dirname, '..', 'net.js'));
const { createRooms } = require('./rooms'), { memoryStore } = require('./store'), { startServer } = require('./server');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
function conn() { const c = { box: [], send(m) { c.box.push(JSON.parse(JSON.stringify(m))); } }; c.last = t => c.box.filter(m => !t || m.t === t).slice(-1)[0]; c.all = t => c.box.filter(m => m.t === t); return c; }
function mk() { let t = 1e6; const store = memoryStore(); const R = createRooms({ Golf: G, Net: N, store, now: () => t, turnMs: 60e3, awayMs: 10e3, lobbyGraceMs: 30e3, idleMs: 5 * 60e3 }); return { R, store, adv: ms => { t += ms; }, now: () => t }; }
const inp = (s, x) => Object.assign({ club: G.suggestClub(s), aim: G.aimAtPin(s), power: 0.85, path: 0, type: 'normal', seed: 'k' + s.shotNo }, x || {});

(async () => {
  // ---- create / join / full / colours / names
  { const { R, store } = mk(); const a = conn(), b = conn(), c = conn(), d = conn(), e = conn();
    await R.create(a, { name: 'Steve', color: '#ffd23f' }); const j = a.last('joined');
    ok(j && /^[A-Z2-9]{4}$/.test(j.code), 'create gives a 4-letter code (' + (j && j.code) + ')');
    ok(j.seat === 0 && j.room.host === 0 && j.token.length > 16, 'creator is seat 0, host, with a token');
    ok(await store.roomExists('golf', j.code), 'room saved to the store');
    await R.join(b, { code: j.code.toLowerCase(), name: 'Louie', color: '#ffd23f' });
    const jb = b.last('joined'); ok(jb && jb.seat === 1, 'join by code (case-insensitive)');
    ok(jb.room.players[1].color !== '#ffd23f', 'duplicate colour is swapped for a free one');
    ok(a.last('room').room.players.length === 2, 'host sees the new player (presence)');
    await R.join(c, { code: j.code, name: '<b>x</b>' }); await R.join(d, { code: j.code, name: '' });
    ok(d.last('joined').room.players[3].name === 'Player 4', 'blank name -> Player N');
    ok(!/[<>]/.test(c.last('joined').room.players[2].name), 'names are cleaned');
    await R.join(e, { code: j.code, name: 'Five' }); ok(e.last('error').code === 'full', '5th player gets "full"');
    await R.join(e, { code: 'ZZZZ', name: 'X' }); ok(e.last('error').code === 'nope', 'unknown code -> nope');
    ok(!j.room.players.some(p => 'token' in p) && !JSON.stringify(a.box).includes(jb.token), 'tokens are never broadcast to others');
  }
  // ---- start rules + turn order
  { const { R } = mk(); const a = conn(), b = conn(), c = conn();
    await R.create(a, { name: 'A' }); const code = a.last('joined').code;
    await R.start(a, {}); ok(a.last('error').code === 'few', 'cannot start alone');
    await R.join(b, { code, name: 'B' }); await R.join(c, { code, name: 'C' });
    await R.start(b, {}); ok(b.last('error').code === 'host', 'only the host starts');
    await R.start(a, { opts: { skins: true } }); const st = c.last('start');
    ok(st && st.state.players.length === 3 && st.state.turn === 0, 'start broadcasts the match to all, seat 0 tees off');
    const e2 = conn(); await R.join(e2, { code, name: 'Late' }); ok(e2.last('error').code === 'started', 'no joining after start');
    const s0 = st.state;
    await R.shot(b, { n: 0, input: inp(s0) }); ok(b.last('error').code === 'turn', 'out-of-turn shot rejected');
    await R.shot(a, { n: 5, input: inp(s0) }); ok(a.last('error').code === 'stale' && a.last('sync'), 'wrong shot number -> resync');
    await R.shot(a, { n: 0, input: Object.assign(inp(s0), { club: 'XX' }) }); ok(a.last('error').code === 'bad', 'bad club rejected');
    // three tee shots, each relayed to all; turn order matches golf.js
    let local = G.newMatch(st.o); const players = [a, b, c];
    for (let k = 0; k < 3; k++) { const who = players[local.turn]; await R.shot(who, { n: local.shotNo, input: inp(local, { power: 0.7 + k * 0.1 }) }); const m = c.last('shot'); local = G.applyShot(local, m.input).state;
      ok(m.seat === k && JSON.stringify(local.balls) === JSON.stringify(m.state.balls), 'tee shot ' + (k + 1) + ' relayed; local replay = server state');
      ok(a.last('shot').n === k && b.last('shot').n === k, 'every phone got shot ' + k); }
    ok(c.last('shot').state.turn === G.nextTurn(local), 'after the tee shots the farthest ball plays (golf.js order)');
    const room = R.live.get(code); ok(JSON.stringify(G.replay(room.o, room.state.log).state) === JSON.stringify(room.state), 'server state == Golf.replay(opts, log)');
    // server is the authority: a client's claimed power is clamped, the resting spot is the server's
    const who = players[room.state.turn]; await R.shot(who, { n: room.state.shotNo, input: inp(room.state, { power: 9 }) });
    ok(c.last('shot').input.power === 1.06, 'power is clamped by the server');
  }
  // ---- reconnect + timeout auto-play
  { const { R, adv } = mk(); const a = conn(), b = conn();
    await R.create(a, { name: 'A' }); const code = a.last('joined').code, tokA = a.last('joined').token;
    await R.join(b, { code, name: 'B' }); const tokB = b.last('joined').token; await R.start(a, {});
    await R.shot(a, { n: 0, input: inp(R.live.get(code).state) });
    R.disconnect(b); ok(a.last('room').room.players[1].online === false, 'drop shows B offline');
    const b2 = conn(); await R.resume(b2, { code, token: 'wrong' }); ok(b2.last('error').code === 'gone', 'bad token refused');
    await R.resume(b2, { code, token: tokB }); const sy = b2.last('sync');
    ok(b2.last('joined').seat === 1 && sy && sy.state.shotNo === 1, 'resume returns the same seat + full state');
    ok(JSON.stringify(G.replay(sy.o, sy.state.log).state) === JSON.stringify(sy.state), 'resumed state rebuilds with Golf.replay(o, log)');
    ok(a.last('room').room.players[1].online === true, 'B back online');
    // B goes away on its turn: auto shot after awayMs
    R.disconnect(b2); adv(9e3); await R.tick(); ok(R.live.get(code).state.shotNo === 1, 'no auto-play before the away timeout');
    adv(2e3); await R.tick(); const au = a.last('shot'); ok(au && au.auto && au.seat === 1 && au.n === 1, 'dropped player auto-plays after the timeout');
    // online but idle: auto after turnMs
    const s = R.live.get(code).state; const idleSeat = s.turn; const before = s.shotNo;
    if (idleSeat === 0) { adv(59e3); await R.tick(); ok(R.live.get(code).state.shotNo === before, 'online player gets the full turn time'); adv(2e3); await R.tick(); ok(R.live.get(code).state.shotNo === before + 1, 'idle online player auto-plays after turnMs'); }
    else { adv(11e3); await R.tick(); ok(R.live.get(code).state.shotNo === before + 1, 'away player auto-plays again'); }
    // a whole match finishes with nobody touching it (timeouts never freeze it)
    R.disconnect(a); for (let i = 0; i < 400 && R.live.get(code) && R.live.get(code).phase === 'play'; i++) { adv(11e3); await R.tick(); }
    const room = R.live.get(code); ok(room && room.phase === 'over' && room.state.over, 'all-away match still runs to the end');
    await R.flush();
  }
  // ---- restore after server restart (store survives, memory does not)
  { const store = memoryStore(); let t = 5e6; const R1 = createRooms({ Golf: G, Net: N, store, now: () => t });
    const a = conn(), b = conn(); await R1.create(a, { name: 'A' }); const code = a.last('joined').code; await R1.join(b, { code, name: 'B' }); const tokB = b.last('joined').token;
    await R1.start(a, {}); await R1.shot(a, { n: 0, input: inp(R1.live.get(code).state) }); await R1.flush();
    const R2 = createRooms({ Golf: G, Net: N, store, now: () => t }); const b2 = conn(); await R2.resume(b2, { code, token: tokB });
    ok(b2.last('sync') && b2.last('sync').state.shotNo === 1, 'after a server restart a player resumes from the store');
    // lobby grace: a lobby player who never comes back loses the seat
    const c = conn(), d = conn(); await R2.create(c, { name: 'C' }); const code2 = c.last('joined').code; await R2.join(d, { code: code2, name: 'D' });
    R2.disconnect(d); t += 61e3; await R2.tick(); ok(R2.live.get(code2).seats.length === 1, 'lobby seat freed after the grace period');
    R2.leave(c); ok(!R2.live.get(code2), 'empty lobby closes');
  }
  // ---- results table + cleanup
  { const { R, store, adv } = mk(); const a = conn(), b = conn(); await R.create(a, { name: 'A' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' }); await R.start(a, {});
    R.disconnect(a); R.disconnect(b); for (let i = 0; i < 400 && R.live.get(code).phase === 'play'; i++) { adv(11e3); await R.tick(); }
    await R.flush(); ok(store._results.length === 1 && store._results[0].match.log.length > 0, 'finished match saved to games_results');
    adv(6 * 60e3); await R.tick(); await R.flush(); ok(!R.live.get(code) && !(await store.roomExists('golf', code)), 'finished room cleared after idle');
    await store.putRoom('golf', 'OLDX', { x: 1 }); store._rooms.get('golf:OLDX').at -= 25 * 3600e3; ok(await store.cleanup() === 1, 'stale rooms cleaned up');
  }
  // ---- real WebSocket round trip through server.js + net.js ws transport (Node 22 global WebSocket)
  { const srv = await startServer({ port: 0, store: memoryStore(), env: { ALLOWED_ORIGINS: '' } });
    const base = 'http://127.0.0.1:' + srv.port;
    const h = await (await fetch(base + '/healthz')).json(); ok(h.ok && h.store === 'memory', '/healthz answers');
    const A = N.ws(base), B = N.ws(base); const shotsB = [];
    B.onShot(m => shotsB.push(m)); let started = null; B.onStart(m => { started = m; });
    const ja = await A.create({ name: 'Steve' }); const jb = await B.join(ja.code, { name: 'Louie' });
    ok(jb.seat === 1, 'ws: join by code');
    await A.start({}); await new Promise(r => setTimeout(r, 150)); ok(started && started.state.players.length === 2, 'ws: both see the start');
    await A.sendShot(Object.assign(inp(started.state), { n: 0 })); await new Promise(r => setTimeout(r, 300));
    ok(shotsB.length === 1 && shotsB[0].from === 0 && shotsB[0].state.shotNo === 1, 'ws: shot relayed with the server state');
    // drop B's socket; it reconnects by itself and gets a sync
    let synced = null; B.onSync(m => { synced = m; }); srv.rooms.live.get(ja.code).seats[1].conn.ws.terminate();
    for (let i = 0; i < 40 && !synced; i++) await new Promise(r => setTimeout(r, 100));
    ok(synced && synced.state.shotNo === 1, 'ws: dropped client reconnects and resyncs');
    // origin allow-list
    const srv2 = await startServer({ port: 0, store: memoryStore(), env: { ALLOWED_ORIGINS: 'https://rio-showdown.onrender.com' } });
    const bad = await new Promise(r => { const w = new WebSocket('ws://127.0.0.1:' + srv2.port + '/golf/ws'); w.onopen = () => { w.close(); r('open'); }; w.onerror = () => r('refused'); });
    ok(bad === 'refused', 'ws: origin not on ALLOWED_ORIGINS is refused');
    A.leave(); B.leave(); await srv.close(); await srv2.close();
  }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
