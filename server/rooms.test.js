// node server/rooms.test.js — room logic with the in-memory store and a fake clock, then a real WebSocket round trip.
// No ball positions are hard-coded: the engine (golf.js) is loaded from the repo and checked against Golf.replay.
'use strict';
const path = require('path');
const G = require(path.join(__dirname, '..', 'golf.js')), N = require(path.join(__dirname, '..', 'net.js'));
const { createRooms } = require('./rooms'), { memoryStore } = require('./store'), { startServer } = require('./server');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
function conn() { const c = { box: [], send(m) { c.box.push(JSON.parse(JSON.stringify(m))); } }; c.last = t => c.box.filter(m => !t || m.t === t).slice(-1)[0]; c.all = t => c.box.filter(m => m.t === t); return c; }
function mk() { let t = 1e6; const store = memoryStore(), sent = []; const pushSend = async (sub, p) => { sent.push({ ep: sub.endpoint, ...p }); if (/gone/.test(sub.endpoint)) { const e = new Error('gone'); e.statusCode = 410; throw e; } };
  const overs = []; const R = createRooms({ Golf: G, Net: N, store, now: () => t, turnMs: 60e3, awayMs: 10e3, idleMs: 5 * 60e3, pushSend, onOver: room => { overs.push(room.code); } }); return { R, store, sent, overs, adv: ms => { t += ms; }, now: () => t }; }
const sub = (ep) => ({ endpoint: 'https://push.example/' + ep, keys: { p256dh: 'BPk' + ep, auth: 'a' + ep } });
const inp = (s, x) => Object.assign({ club: G.suggestClub(s), aim: G.aimAtPin(s), power: 0.85, path: 0, type: 'normal', seed: 'k' + s.shotNo }, x || {});

(async () => {
  // live: away (another game) when the turn comes: the full clock on the first return, 30 s after that (Dec 25 2026)
  { const { R, adv } = mk(); const a = conn(), b = conn(); await R.create(a, { name: 'A', mode: 'live' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' }); await R.handle(a, { t: 'mode', mode: 'live' }); await R.start(a, {});
    const room = R.live.get(code), t = room.state.turn, me = [a, b][t], tok = me.last('joined').token, left = () => me2.last('joined').room.turn.left; R.disconnect(me); adv(3e3);
    let me2 = conn(); await R.resume(me2, { code, token: tok }); ok(left() === 57e3, 'here when the turn came: a reopen gives what was left (' + left() + ')');
    await R.shot(me2, { n: 0, input: inp(room.state) }); const t2 = room.state.turn; if (t2 !== t) { const o = [a, b][t2]; ok(room.deadline != null, 'clock running'); }
    // the other player walks away BEFORE a turn of theirs comes
    const { R: Q, adv: ad } = mk(); const c = conn(), d = conn(); await Q.create(c, { name: 'C' }); const k = c.last('joined').code; await Q.join(d, { code: k, name: 'D' }); await Q.handle(c, { t: 'mode', mode: 'live' }); const rm = Q.live.get(k), tk = [c.last('joined').token, d.last('joined').token];
    await Q.start(c, {}); const f = rm.state.turn, w = [c, d][1 - f]; Q.disconnect(w); await Q.shot([c, d][f], { n: 0, input: inp(rm.state) });
    if (rm.state.turn === 1 - f) { ad(5e3); const r1 = conn(); await Q.resume(r1, { code: k, token: tk[1 - f] }); ok(r1.last('joined').room.turn.left === 60e3, 'away when the turn came: the full clock on the first return (' + r1.last('joined').room.turn.left + ')');
      ad(50e3); Q.disconnect(r1); const r2 = conn(); await Q.resume(r2, { code: k, token: tk[1 - f] }); ok(r2.last('joined').room.turn.left === 30e3, 'the second return gives 30 s'); } else ok(false, 'turn did not pass'); }
  // ---- Dec 25 2026 audit: clock after a drop, alerts vs saving, ghost seats, double taps, PLAY AGAIN, wagers, leavers
  { const { R, adv, now } = mk(); const a = conn(), b = conn(); await R.create(a, { name: 'A', mode: 'live' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' }); await R.join(b, { code, name: 'B' }); const room = R.live.get(code);
    ok(room.seats.length === 2, 'joining twice on one phone is one seat'); await R.start(a, {}); const t = room.state.turn, tok = room.seats[t].token; adv(5e3); let me = [a, b][t]; R.disconnect(me); adv(1e3); me = conn(); await R.resume(me, { code, token: tok });
    ok(room.deadline - now() === 54e3, 'a one-second drop keeps the rest of the clock (' + (room.deadline - now()) + ')');
    for (let i = 0; i < 12 && room.state.shotNo === 0; i++) { adv(15e3); await R.tick(); if (room.state.shotNo) break; R.disconnect(me); me = conn(); await R.resume(me, { code, token: tok }); } ok(room.state.shotNo === 1, 'reopening over and over cannot hold a turn forever');
    const g = conn(), n0 = room.seats[t].conn; g.dead = true; await R.resume(g, { code, token: tok }); ok(room.seats[t].conn === n0, 'a phone that hung up while loading is not seated'); }
  { const store = memoryStore(); const R = createRooms({ Golf: G, Net: N, store, pushSend: () => new Promise(() => {}) }); const a = conn(), b = conn(); await R.create(a, { name: 'A' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' }); await store.putPush('golf', code, 1, sub('slow')); await R.start(a, {}); await R.shot(a, { n: 0, input: inp(R.live.get(code).state) });
    ok((await Promise.race([store.getRoom('golf', code).then(d => d.state.shotNo), new Promise(r => setTimeout(r, 500))])) === 1, 'an alert that never answers does not stop the game being saved'); }
  { const { R } = mk(); const a = conn(), b = conn(), c = conn(); await R.create(a, { name: 'A' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' }); await R.join(c, { code, name: 'C' }); await R.handle(c, { t: 'wager', type: 'match', amt: 5 }); const room = R.live.get(code);
    if ((room.wagers || []).length) { await R.leave(b); ok(room.wagers[0].by === 1 && room.seats[1].name === 'C', 'a wager stays with its player when someone leaves the lobby'); await R.join(b, { code, name: 'B' }); } else ok(false, 'wager not added');
    await R.start(a, {}); room.state.over = true; room.phase = 'over'; await Promise.all([R.handle(a, { t: 'rematch' }), R.handle(b, { t: 'rematch' })]); ok(a.last('joined').code === b.last('joined').code && a.last('joined').code !== code, 'two PLAY AGAIN taps at once make one game');
    const nc = a.last('joined').code, tokB = room.seats.find(s => s.name === 'B').token; await R.leave(b); await R.resume(b, { code, token: tokB }); await R.handle(b, { t: 'rematch' }); ok(b.last('joined').code === nc && R.live.get(nc).seats.filter(s => s.name === 'B').length === 1, 'left the new lobby, tapped PLAY AGAIN again: back in'); }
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
    await R.join(e, { code: j.code, name: 'Five' }); ok(e.last('joined') && e.last('joined').seat === 4, 'a 5th player joins (groups of up to 8)');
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
    // wagers: anyone adds; only the one who added it (or the host) takes it off; everyone sees them in the room
    await R.wager(b, { op: 'add', type: 'hole', amt: 5 }); let wv = a.last('room').room.wagers; ok(wv.length === 1 && wv[0].by === 1 && wv[0].amt === 5 && wv[0].type === 'hole' && wv[0].from === 0, 'a player adds a per-hole wager; all see it');
    await R.wager(c, { op: 'add', type: 'nope', amt: 5 }); ok(c.last('error').code === 'bad', 'unknown wager type refused');
    await R.wager(c, { op: 'add', type: 'match', amt: -3 }); ok(c.last('error').code === 'bad', 'non-positive amount refused');
    await R.wager(c, { op: 'remove', id: wv[0].id }); ok(c.last('error').code === 'nope' && R.live.get(code).wagers.length === 1, 'someone else cannot take a wager off');
    await R.wager(c, { op: 'add', type: 'match', amt: 12.345 }); wv = a.last('room').room.wagers; ok(wv.length === 2 && wv[1].amt === 12.35, 'amounts kept to the cent');
    await R.wager(a, { op: 'remove', id: wv[1].id }); ok(R.live.get(code).wagers.length === 1, 'the host can take any wager off');
    // rejoin from a phone that lost its token: peek lists the seats with who's online; a seat open elsewhere can't be taken; an offline one can
    const pk2 = conn(); await R.peek(pk2, { id: 9, code }); const sv = pk2.last('peek').seats; ok(sv && sv.length === 3 && sv[2].name === 'C' && sv[2].online === true, 'peek lists seats and who is online');
    const rc = conn(); await R.reclaim(rc, { code, seat: 2 }); ok(rc.last('error').code === 'taken', 'cannot take a seat that is open on another phone');
    await R.reclaim(rc, { code, seat: 7 }); ok(rc.last('error').code === 'nope', 'no such seat');
    R.disconnect(c); await R.reclaim(rc, { code, seat: 2 }); const rj = rc.last('joined');
    ok(rj && rj.seat === 2 && rj.resumed && rc.last('sync') && rc.last('sync').state.players.length === 3, 'an offline seat is taken back with a full sync');
    ok(rj.token === R.live.get(code).seats[2].token, 'the reclaimed seat keeps its token (My Games on the new phone works from now on)');
    await R.resume(c, { code, token: rj.token }); ok(c.last('joined') && c.last('joined').seat === 2, 'the old phone can still resume (and takes the seat back)');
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
  { const { R, adv, overs } = mk(); const a = conn(), b = conn();
    await R.create(a, { name: 'A', mode: 'live' }); const code = a.last('joined').code;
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
    // everybody gone: the game waits (it used to play itself); one player back in starts the clock again and the match can finish
    R.disconnect(a); { const n0 = R.live.get(code).state.shotNo; for (let i = 0; i < 6; i++) { adv(11e3); await R.tick(); } ok(R.live.get(code).state.shotNo === n0 && R.live.get(code).deadline == null, 'nobody in: a live game waits');
      const a9 = conn(); await R.resume(a9, { code, token: a.last('joined').token }); ok(a9.last('joined').room.turn.left >= 30e3, 'first one back: time for the others to come back too'); }
    for (let i = 0; i < 400 && R.live.get(code) && R.live.get(code).phase === 'play'; i++) { adv(61e3); await R.tick(); }
    const room = R.live.get(code); ok(room && room.phase === 'over' && room.state.over, 'with one player in, the match still runs to the end');
    await R.flush();
    ok(overs.length === 1 && overs[0] === code, 'a finished game is handed to the course board once (Dec 20 2026)');
  }
  // ---- restore after server restart (store survives, memory does not)
  { const store = memoryStore(); let t = 5e6; const R1 = createRooms({ Golf: G, Net: N, store, now: () => t });
    const a = conn(), b = conn(); await R1.create(a, { name: 'A' }); const code = a.last('joined').code; await R1.join(b, { code, name: 'B' }); const tokB = b.last('joined').token;
    await R1.start(a, {}); await R1.shot(a, { n: 0, input: inp(R1.live.get(code).state) }); await R1.flush();
    const R2 = createRooms({ Golf: G, Net: N, store, now: () => t }); const b2 = conn(); await R2.resume(b2, { code, token: tokB });
    ok(b2.last('sync') && b2.last('sync').state.shotNo === 1, 'after a server restart a player resumes from the store');
    // pending: a lobby player who closes the app keeps the seat (no grace timer); only LEAVE GAME frees it
    const c = conn(), d = conn(); await R2.create(c, { name: 'C' }); const code2 = c.last('joined').code; await R2.join(d, { code: code2, name: 'D' });
    R2.disconnect(d); R2.disconnect(c); t += 3 * 24 * 3600e3; await R2.tick(); await R2.flush();
    const back = conn(); await R2.resume(back, { code: code2, token: c.last('joined').token }); ok(back.last('joined') && back.last('joined').room.players.length === 2, 'pending game keeps both seats 3 days later');
    await R2.leave(back); ok(back.last('left') && R2.live.get(code2).seats.length === 1, 'LEAVE GAME in the lobby frees the seat');
  }
  // ---- course choice is passed through to golf.js (main, Famous Nine, Classic Greens, Putting 18; the old 'putt' = Famous Nine)
  for (const [ask, want, n] of [['texas', 'Texas Nine', 9], ['park', 'Putt Park Nine', 9], ['back18', 'Back Nine 18', 18], ['classic', 'Classic Greens', 9], ['putt18', 'Putting 18', 18], ['famous', 'Famous Nine', 9], ['putt', 'Famous Nine', 9], ['bogus', 'Resaca Ranch', 3]]) {
    const { R } = mk(); const a = conn(), b = conn(); await R.create(a, { name: 'A' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' });
    await R.start(a, { opts: { course: ask } }); const st = b.last('start'); ok(st && st.state.course === want && st.state.holes.length === n, 'room course ' + ask + ' -> ' + want);
    if (n !== 3) { await R.shot(a, { n: 0, input: { p: 0, club: 'PT', aim: 0.02, power: 0.4, path: 0, type: 'normal', seed: 'cs1' } }); ok(b.last('shot') && b.last('shot').state.balls[0].strokes >= 1, 'putting room plays a putt (' + ask + ')'); } }
  // ---- round 13: the full-swing courses (Resaca Ranch nine, Padre Dunes nine, both = 18); 'main' stays the old 3-hole slice
  for (const [ask, want, n] of [['resaca', 'Resaca Ranch', 9], ['padre', 'Padre Dunes', 9], ['ranch18', 'Ranch & Dunes 18', 18], ['main', 'Resaca Ranch', 3]]) {
    const { R } = mk(); const a = conn(), b = conn(); await R.create(a, { name: 'A' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' });
    await R.start(a, { opts: { course: ask } }); const st = b.last('start'); ok(st && st.state.course === want && st.state.holes.length === n && st.state.cid === 'main', 'room course ' + ask + ' -> ' + want + ' (' + n + ' holes)');
    if (ask === 'padre') { await R.shot(a, { n: 0, input: { p: 0, club: 'DR', aim: 0.02, power: 0.9, path: 0, type: 'normal', seed: 'pd1' } }); ok(b.last('shot') && b.last('shot').state.balls[0].strokes === 1 && b.last('shot').state.holes[0] === 9, 'Padre Dunes room plays its first tee shot'); } }
  // ---- results table + cleanup
  { const { R, store, adv } = mk(); const a = conn(), b = conn(); await R.create(a, { name: 'A', mode: 'live' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' }); await R.start(a, {});
    R.disconnect(b); for (let i = 0; i < 400 && R.live.get(code).phase === 'play'; i++) { adv(61e3); await R.tick(); } R.disconnect(a);
    await R.flush(); ok(store._results.length === 1 && store._results[0].match.log.length > 0, 'finished match saved to games_results');
    adv(6 * 60e3); await R.tick(); await R.flush(); ok(!R.live.get(code) && (await store.roomExists('golf', code)), 'finished room leaves memory but stays stored (My Games shows Finished)');
    await store.putRoom('golf', 'OLDX', { x: 1 }); store._rooms.get('golf:OLDX').at -= 15 * 24 * 3600e3;
    await store.putRoom('golf', 'NEWX', { x: 1 }); store._rooms.get('golf:NEWX').at -= 13 * 24 * 3600e3;
    ok(await store.cleanup() === 1 && await store.roomExists('golf', 'NEWX'), 'cleanup deletes rooms idle 15 days, keeps 13-day-old ones (14-day rule)');
  }
  // ---- named games, anytime mode, My Games status by id, peek, push
  { const { R, store, sent, adv, now } = mk(); const a = conn(), b = conn(), c = conn();
    await R.create(a, { name: 'Steve', title: '  Steve <vs> Gabe   and a very long tail here ' }); const ja = a.last('joined');
    ok(ja.room.title === 'Steve vs Gabe and a very' && ja.room.title.length <= 24, 'game name cleaned and capped at 24 (' + ja.room.title + ')');
    ok(ja.room.mode === 'anytime', 'default mode is take-turns-anytime');
    await R.create(c, { name: 'Gabe' }); ok(c.last('joined').room.title === "Gabe's game", 'default name "<Name>\'s game"');
    const code = ja.code, codeC = c.last('joined').code;
    // push: subscribe the host's seat, then a join notifies the host
    await R.handle(a, { t: 'push', sub: sub('steve') }); ok(a.last('pushed') && (await store.listPush('golf', code, 0)).length === 1, 'push subscription stored for the seat (games_push)');
    await R.handle(a, { t: 'push', sub: { endpoint: 'http://evil', keys: {} } }); ok(a.last('error').code === 'bad', 'bad subscription refused');
    await R.join(b, { code, name: 'Gabe' }); await R.flush();
    ok(sent.some(x => x.kind === 'join' && x.ep.endsWith('steve') && /Gabe joined/.test(x.body) && x.code === code), 'join sends a push to the host');
    await R.handle(b, { t: 'push', sub: sub('gabe') }); await R.handle(b, { t: 'push', sub: sub('gabe-gone') });
    // one phone in two games: b also joins c's game, then checks both by id
    const b2 = conn(); await R.join(b2, { code: codeC, name: 'Gabe' }); const tokB2 = b2.last('joined').token, tokB = b.last('joined').token;
    const ask = conn(); await R.status(ask, { id: 7, games: [{ code, token: tokB }, { code: codeC, token: tokB2 }, { code, token: 'nope' }, { code: 'QQQQ', token: 'x' }] });
    const st = ask.last('status'); ok(st.id === 7 && st.games.length === 4, 'status answers every game asked');
    ok(st.games[0].ok && st.games[0].title === ja.room.title && st.games[0].you === 1 && st.games[0].phase === 'lobby', 'status: game 1 by id (name, seat, pending)');
    ok(st.games[1].ok && st.games[1].you === 1 && st.games[1].players.length === 2, 'status: game 2 by id (same phone, another seat)');
    ok(!st.games[2].ok && !st.games[3].ok, 'status: wrong token / unknown code -> not ok (no leak)');
    const pk = conn(); await R.peek(pk, { id: 3, code: code.toLowerCase() }); ok(pk.last('peek').ok && pk.last('peek').title === ja.room.title && pk.last('peek').players.length === 2, 'peek shows the game name for an invite link');
    // switching games on one connection keeps the old seat (detach, not leave)
    await R.resume(b, { code: codeC, token: tokB2 }); ok(R.live.get(code).seats.length === 2 && !R.live.get(code).seats[1].conn, 'opening another game keeps your seat in the first');
    await R.resume(b, { code, token: tokB });
    // start: notifies the others; it's Steve's turn so Steve gets a turn alert only if not looking (he is connected -> none)
    sent.length = 0; await R.start(a, {}); await R.flush();
    ok(sent.some(x => x.kind === 'start' && x.ep.endsWith('gabe')), 'start sends a push to the other players');
    ok(!(await store.listPush('golf', code, 1)).some(x => /gone/.test(x.endpoint)), 'dead endpoint (410) deleted');
    // anytime: nobody is timed out, ever
    R.disconnect(a); R.disconnect(b); adv(10 * 24 * 3600e3); await R.tick(); const room = R.live.get(code) || await R.getRoom(code);
    ok(room.state.shotNo === 0 && room.deadline == null, 'anytime mode: no auto-shot after 10 days away');
    // a shot: the next player gets "your turn" every time in anytime mode
    const a2 = conn(); await R.resume(a2, { code, token: ja.token }); sent.length = 0;
    await R.shot(a2, { n: 0, input: inp(room.state) }); await R.flush();
    ok(sent.some(x => x.kind === 'turn' && x.ep.endsWith('gabe') && /your turn/i.test(x.body)), 'anytime: next player gets a turn alert');
    // spin survives the server (round 7 engine field)
    const b3 = conn(); await R.resume(b3, { code, token: tokB }); const s1 = R.live.get(code).state;
    if (s1.turn === 1) { await R.shot(b3, { n: s1.shotNo, input: inp(s1, { spin: 'back' }) }); ok(b3.last('shot').input.spin === 'back', 'spin is kept on the server'); }
    else ok(true, 'spin check skipped (turn order)');
    // LEAVE GAME mid-match: that seat auto-plays so the game never waits on them
    const s2 = R.live.get(code).state, leaver = s2.turn === 0 ? a2 : b3, other = leaver === a2 ? b3 : a2;
    await R.leave(leaver); const s3 = R.live.get(code).state;
    ok(leaver.last('left') && s3.turn !== (leaver === a2 ? 0 : 1) || s3.over, 'player who leaves mid-match is auto-played');
    ok(R.view(R.live.get(code)).players[leaver === a2 ? 0 : 1].left, 'room shows the leaver as left');
    // finish: everyone (not looking in live / anyone in anytime) gets "game over"
    sent.length = 0; for (let i = 0; i < 300 && R.live.get(code).phase === 'play'; i++) { const s = R.live.get(code).state; await R.shot(other, { n: s.shotNo, input: inp(s, { power: 0.9 }) }); }
    await R.flush(); ok(R.live.get(code).phase === 'over' && sent.some(x => x.kind === 'over'), 'finish sends game-over pushes');
    const fin = conn(); await R.status(fin, { games: [{ code, token: tokB }] }); ok(fin.last('status').games[0].phase === 'over' && fin.last('status').games[0].winner != null, 'status shows Finished + winner');
  }
  // ---- GAME TYPE mid-game (Dec 25 2026): anytime <-> live, any player
  { const { R, sent, adv, store } = mk(); const a = conn(), b = conn(), c = conn(); await R.create(a, { name: 'A' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' }); await R.join(c, { code, name: 'C' });
    const sub = k => ({ endpoint: 'https://p.example/' + k, keys: { p256dh: 'x', auth: 'y' } }); 
    await R.handle(b, { t: 'push', sub: sub('b') }); await R.handle(a, { t: 'push', sub: sub('a') });
    await R.handle(b, { t: 'mode', mode: 'live' }); ok(a.last('room').room.mode === 'live' && a.last('room').room.modeBy === 'B', 'lobby: a guest switches it to live');
    await R.handle(b, { t: 'mode', mode: 'anytime' }); await R.start(a, {}); const room = R.live.get(code); await R.shot(a, { n: 0, input: inp(room.state) });
    ok(room.state.shotNo === 1 && room.state.turn === 1 && room.deadline == null, 'round under way, no clock'); await R.wager(a, { op: 'add', type: 'match', amt: 5 });
    const before = JSON.stringify(room.state);
    await R.handle(c, { t: 'mode', mode: 'live' }); ok(room.mode === 'live' && room.deadline != null && a.last('room').room.mode === 'live' && a.last('room').room.turn.left === R.T.turnMs, 'everyone in: goes live at once with a full 90 s for whoever is up');
    ok(JSON.stringify(room.state) === before && room.wagers.length === 1, 'scores, turn and wagers carry on');
    adv(R.T.turnMs - 1000); await R.tick(); ok(room.state.shotNo === 1, 'not early'); adv(2000); await R.tick(); ok(room.state.shotNo === 2 && room.state.turn === 2, 'live clock runs after the switch');
    await R.handle(a, { t: 'mode', mode: 'anytime' }); ok(room.mode === 'anytime' && room.deadline == null, 'back to anytime: clock gone'); adv(3 * 3600e3); await R.tick(); ok(room.state.shotNo === 2, 'nobody is auto-played after going back');
    // away players: no switch until they come in
    R.disconnect(b); await R.flush(); sent.length = 0; await R.handle(a, { t: 'mode', mode: 'live' }); await R.flush();
    ok(room.mode === 'anytime' && a.last('room').room.liveAsk === 'A' && sent.length === 1 && /A wants to play live/.test(sent[0].payload ? sent[0].payload.body : JSON.stringify(sent[0])), 'someone away: stays anytime, they get the alert');
    await R.handle(a, { t: 'mode', mode: 'live' }); await R.flush(); ok(sent.length === 1, 'asking again does not alert twice');
    const st = conn(); await R.status(st, { id: 1, games: [{ code, token: room.seats[1].token }] }); ok(st.last('status').games[0].liveAsk === 'A' && st.last('status').games[0].mode === 'anytime', 'My Games shows who asked');
    await R.handle(c, { t: 'mode', mode: 'anytime' }); ok(a.last('room').room.liveAsk === null, 'the ask can be taken back'); await R.resume(b, { code, token: room.seats[1].token }); ok(room.mode === 'anytime', 'then coming in does not switch it');
    R.disconnect(b); await R.handle(a, { t: 'mode', mode: 'live' }); await R.resume(b, { code, token: room.seats[1].token }); ok(room.mode === 'live' && b.last('sync').room.mode === 'live' && a.last('room').room.mode === 'live' && room.deadline != null, 'the last one comes in: live for everyone');
    await R.handle(a, { t: 'mode', mode: 'anytime' }); R.disconnect(b); await R.handle(a, { t: 'mode', mode: 'live' }); adv(3601e3); await R.resume(b, { code, token: room.seats[1].token }); ok(room.mode === 'anytime', 'an ask older than an hour lapses');
    R.disconnect(c); sent.length = 0; await R.handle(a, { t: 'mode', mode: 'live' }); R.live.delete(code); await R.flush(); await R.resume(a, { code, token: room.seats[0].token }); ok(R.live.get(code).liveAsk && R.live.get(code).liveAsk.by === 'A', 'the ask survives a server restart');
    await R.handle(a, { t: 'mode', mode: 'blitz' }); ok(a.last('error').code === 'bad', 'unknown type refused'); await R.cancel(a); await R.handle(a, { t: 'mode', mode: 'live' }); ok(a.last('error').code === 'over' || a.last('error').code === 'nope', 'not after the game is over'); }
  // ---- live mode: turn alert only when you're not connected
  { const { R, sent } = mk(); const a = conn(), b = conn(); await R.create(a, { name: 'A', mode: 'live' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' });
    await R.handle(b, { t: 'push', sub: sub('b') }); await R.start(a, {}); sent.length = 0;
    await R.shot(a, { n: 0, input: inp(R.live.get(code).state) }); await R.flush(); ok(!sent.some(x => x.kind === 'turn'), 'live: no turn alert while the player is connected');
  }
  { const { R, sent } = mk(); const a = conn(), b = conn(); await R.create(a, { name: 'A', mode: 'live' }); const code = a.last('joined').code; await R.join(b, { code, name: 'B' });
    await R.handle(b, { t: 'push', sub: sub('b') }); await R.start(a, {}); R.disconnect(b); sent.length = 0;
    await R.shot(a, { n: 0, input: inp(R.live.get(code).state) }); await R.flush();
    ok(R.live.get(code).state.turn === 1 && sent.some(x => x.kind === 'turn' && x.ep.endsWith('/b')), 'live: turn alert when the player is away');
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
  // ---- reclaim past a dead socket: a seat "open" on a phone that no longer answers can be taken back; a phone that answers keeps it
  { const { R } = mk(); const a = conn(), b = conn(); await R.create(a, { name: 'Steve' }); const code = a.last('joined').code; await R.join(b, { code, name: 'Gabe' }); await R.start(a, {});
    b.alive = async () => true; const x = conn(); await R.reclaim(x, { code, seat: 1 }); ok(x.last('error') && x.last('error').code === 'taken', 'a seat whose phone answers is not handed over');
    b.alive = async () => false; const y = conn(); await R.reclaim(y, { code, seat: 1 }); ok(y.last('joined') && y.last('joined').seat === 1 && y.last('joined').token === b.last('joined').token && y.last('sync'), 'a seat on a phone that went quiet is taken back (same token, synced)');
    ok(b.last('error') && b.last('error').code === 'replaced', 'the old screen is told it was replaced');
    const h = conn(); await R.reclaim(h, { code, seat: 0 }); ok(h.last('error').code === 'taken', 'no probe available -> still treated as in use'); }
  // ---- groups of up to 8; the host cancels (lobby or mid-game): everyone is told, My Games shows it cancelled, no more shots
  { const { R, sent } = mk(); const h = conn(); await R.create(h, { name: 'Host', title: 'Big group' }); const code = h.last('joined').code; const cs = [h];
    for (let i = 1; i < 8; i++) { const c = conn(); await R.join(c, { code, name: 'P' + i }); cs.push(c); }
    ok(R.live.get(code).seats.length === 8 && new Set(R.live.get(code).seats.map(s => s.color)).size === 8, 'eight players join, each with a colour');
    const n9 = conn(); await R.join(n9, { code, name: 'Nine' }); ok(n9.last('error').code === 'full' && /8 players/.test(n9.last('error').msg), 'the ninth is told the game is full (8 players)');
    await R.start(h, {}); ok(cs[7].last('start') && cs[7].last('start').state.players.length === 8, 'an 8-player match starts');
    await R.cancel(cs[3]); ok(cs[3].last('error').code === 'host', 'only the host can cancel');
    await R.cancel(h); ok(cs.every(c => c.last('cancelled') && c.last('cancelled').room.phase === 'cancelled' && c.last('cancelled').room.cancelledBy === 'Host'), 'host cancels: everyone gets "cancelled"');
    const tok = cs[2].last('joined').token, sc = conn(); await R.status(sc, { id: 1, games: [{ code, token: tok }] }); ok(sc.last('status').games[0].phase === 'cancelled', 'My Games shows the game as cancelled');
    await R.shot(cs[1], { n: 0, input: {} }); ok(cs[1].last('error'), 'no shots in a cancelled game');
    await R.wager(cs[1], { op: 'add', type: 'match', amt: 5 }); ok(cs[1].last('error').code === 'over', 'no wagers in a cancelled game'); }
  // ---- a phone that is behind (or repeats a shot) is brought up to date, never told only "not your turn" (Dec 25 2026)
  { const { R } = mk(); const a = conn(), b = conn(); await R.create(a, { name: 'Steve' }); const code = a.last('joined').code; await R.join(b, { code, name: 'Rick' }); await R.start(a, {});
    const i0 = { club: 'DR', aim: 0, power: 0.9, path: 0, seed: 'x1' }; await R.shot(a, { n: 0, input: i0 });
    ok(R.live.get(code).state.shotNo === 1 && R.live.get(code).state.turn === 1, 'shot taken, turn passes'); await R.shot(a, { n: 0, input: i0 });
    ok(R.live.get(code).state.shotNo === 1 && a.last('sync') && a.last('sync').state.shotNo === 1 && a.last('error').code === 'stale', 'the same shot again is not played twice; the phone gets the current state'); }
  // ---- pace log (Dec 25 2026)
  { let t = 9e6; const L = [], R = createRooms({ Golf: G, Net: N, store: memoryStore(), now: () => t, log: x => L.push(x) }); const a = conn(), b = conn(); await R.create(a, { name: 'Steve', mode: 'anytime' }); const code = a.last('joined').code; await R.join(b, { code, name: 'Rick' }); const tok = b.last('joined').token; await R.start(a, {});
    const hit = (c, n, seed) => R.shot(c, { n, input: { club: 'DR', aim: 0, power: 0.9, path: 0, seed } }); t += 12e3; await hit(a, 0, 's1'); ok(L.some(x => /SHOT 0 Steve hole 1 stroke 1 DR up 12s open 12s drops 0/.test(x)), 'pace: time since the turn came up');
    t += 20e3; await R.disconnect(b); t += 60e3; const b2 = conn(); await R.resume(b2, { code, token: tok }); t += 10e3; await hit(b2, 1, 's2'); ok(L.some(x => /Rick CLOSED or dropped \(his turn\)/.test(x)) && L.some(x => /SHOT 1 Rick hole 1 stroke 1 DR up 90s open 30s drops 1/.test(x)), 'pace: away time and drops: ' + L[L.length - 1]);
    await hit(b2, 1, 's2'); ok(/same swing, resend/.test(L[L.length - 1]), 'pace: resend'); await hit(b2, 1, 's9'); ok(/DIFFERENT swing/.test(L[L.length - 1]), 'pace: a second try is seen and not counted'); }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
