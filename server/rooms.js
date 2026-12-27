// Room logic for the games server, kept free of sockets so it can be tested with fake connections and a fake clock.
// A connection is any object with send(msg). The server is the authority: it runs golf.js applyShot on every shot
// and broadcasts the resulting state, so every phone snaps to the same resting spots (no float drift between engines).
//
// Two modes, chosen at create and switchable by any player at any time ({t:'mode'}, Dec 25 2026): 'anytime' (default; no timers, each player plays when they open the game; turn alerts by
// Web Push) and 'live' (everyone on at once; 90 s turn timer, 20 s after a drop, then an auto shot).
// A connection sits in one room at a time; a phone can hold seats in many rooms (tokens) and switch between them.
//
// client -> server  {t:'create', name, color, title, mode} | {t:'join', code, name, color} | {t:'resume', code, token}
//                   {t:'start', opts} (host) | {t:'shot', n, input} | {t:'leave'} (LEAVE GAME) | {t:'ping'}
//                   {t:'status', id, games:[{code, token}]} | {t:'peek', id, code} | {t:'push', sub} | {t:'unpush', endpoint}
//                   {t:'mode', mode} (game type, any player, any time)
//                   {t:'reclaim', code, seat}  (back into a started game from a phone that lost its token: only a seat nobody has open)
// server -> client  {t:'joined', code, seat, token, room} | {t:'room', room} | {t:'start', o, state, room}
//                   {t:'shot', seat, n, input, auto, state, room} | {t:'sync', o, state, room} | {t:'error', code, msg}
//                   {t:'status', id, games:[...]} | {t:'peek', id, ...} | {t:'left'} | {t:'pong'}
'use strict';
const crypto = require('crypto');

const GAME = 'golf';
const MAX_PLAYERS = 8;
const TYPES = ['normal', 'punch', 'flop'];
const DAY = 24 * 3600e3, ASK_MS = 3600e3;

// The same rooms run other turn games (Dec 19 2026: Gulf Siege, "two player exactly like the golf game"): pass cfg.engine
// with {game, COLORS, newMatch, matchOpts, cleanInput, applyShot, standings, autoInput, card, result}. Without it, golf.
function golfEngine(G) {
  return { game: GAME, COLORS: G.COLORS,
    matchOpts: opts => ({ skins: opts.skins !== false, ctp: opts.ctp !== false, course: G.pcourseKey(opts.course) || (G.mcourseKey && G.mcourseKey(opts.course)) || 'main' }), // course: putting famous | classic | ... ('putt' from older phones = famous), or full swings resaca | padre | ranch18 (round 13); 'main' = the old 3-hole slice
    newMatch: o => G.newMatch(o), applyShot: (s, i) => G.applyShot(s, i), standings: s => G.standings(s), cleanInput: (s, i) => cleanGolf(G, s, i), autoInput: (s, code) => autoGolf(G, s, code),
    card: st => ({ shotNo: st ? st.shotNo : 0, hole: st ? st.h + 1 : 0 }), wagerFrom: st => st.h,
    result: (room, st) => ({ scores: room.state.scores, standings: st, skins: room.state.skins, ctp: room.state.ctp }) };
}
function cleanGolf(G, s, inp) {
  if (!inp || typeof inp !== 'object') return null;
  const club = String(inp.club || ''); if (!G.CLUB[club]) return null;
  if (club === 'DR' && s.balls[s.turn].lie !== 'tee') return null;
  const aim = +inp.aim, power = +inp.power, path = +(inp.path || 0); if (![aim, power, path].every(Number.isFinite)) return null;
  let type = TYPES.includes(inp.type) ? inp.type : 'normal'; if (G.CLUB[club].putter) type = 'normal';
  if (type === 'flop' && G.CLUB[club].i < G.CLUB.PW.i) type = 'normal';
  const seed = typeof inp.seed === 'string' && /^[\w:.-]{1,40}$/.test(inp.seed) ? inp.seed : crypto.randomBytes(6).toString('hex');
  const out = { p: s.turn, club, aim: Math.atan2(Math.sin(aim), Math.cos(aim)), power: Math.max(0, Math.min(1.06, power)), path: Math.max(-1.5, Math.min(1.5, path)), type, seed };
  if (typeof inp.spin === 'string' && G.SPINS && Object.prototype.hasOwnProperty.call(G.SPINS, inp.spin) && inp.spin !== 'none') out.spin = inp.spin; // round 7 spin (back/roll), same rule golf.js logs by
  return out;
}
// The clock's shot (and a player who left). Dec 25 2026: it used to hit 80% straight at the pin whatever was there (water, out of bounds, a 17-yard
// chip); on some courses 1 in 5 cost a penalty. Now: down the fairway off the tee, softer when the pin is close, and a look first for water / OB.
// It is meant to be a safe, plain shot, not a good one: letting the clock run must never beat playing.
function autoGolf(G, s, code) {
  const club = G.suggestClub(s), d = G.distToPin(s, s.turn), H = G.holeOf(s), b = s.balls[s.turn], seed = 'auto-' + code + '-' + s.shotNo;
  const mk = (c, aim, power) => ({ p: s.turn, club: c, aim: +aim.toFixed(6), power: +power.toFixed(4), path: 0, type: 'normal', seed });
  if (club === 'PT') { let aim = G.aimAtPin(s), dd = d; if (H.kind === 'putt' && G.puttTarget) { const t = G.puttTarget(H, b.x, b.y); if (t.x !== H.pin.x || t.y !== H.pin.y) { aim = Math.atan2(t.x - b.x, t.y - b.y); dd = Math.max(d, Math.hypot(t.x - b.x, t.y - b.y)); } } return mk('PT', aim, Math.min(1, Math.max(0.05, dd / G.puttScale(dd)))); }
  const plain = mk(club, G.aimAtPin(s), 0.8);
  try {
    let aim = plain.aim; const r = H.def && H.def.route;
    if (b.lie === 'tee' && H.par > 3 && r) { let acc = 0; for (let i = 0; i < r.length - 1; i++) { const L = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]); if (acc + L > 225) { const t = (225 - acc) / L; aim = Math.atan2(r[i][0] + (r[i + 1][0] - r[i][0]) * t - b.x, r[i][1] + (r[i + 1][1] - r[i][1]) * t - b.y); break; } acc += L; } }
    const look = i => { const x = G.predict(s, Object.assign({ coarse: true }, i)); return { wet: x.out === 'water' || x.out === 'ob', left: Math.hypot(H.pin.x - x.rest.x, H.pin.y - x.rest.y) }; };
    if (d < 45) { let best = null; for (const p of [0.15, 0.22, 0.3, 0.4, 0.5, 0.65, 0.8]) { const i = mk(club, aim, p), q = look(i); const off = Math.abs(q.left - 8); if (!q.wet && (!best || off < best.off)) best = { i, off }; } if (best) return best.i; } // a chip: on, about 8 m away
    const need = d * G.YD / (G.CLUB[club].carry * (G.LIES[b.lie] || G.LIES.fairway).spd), base = mk(club, aim, Math.max(0.15, Math.min(0.8, Math.pow(need, 1 / 0.92) * 0.92)));
    const ci = G.CLUBS.findIndex(c => c.id === club), n = G.CLUBS.filter(c => !c.putter).length;
    for (const da of [0, -0.15, 0.15, -0.3, 0.3]) for (const k of [0, 2, 4, 7]) { if (ci + k >= n) continue; const i = mk(G.CLUBS[ci + k].id, base.aim + da, k ? 0.8 : base.power); if (!look(i).wet) return i; }
    return base;
  } catch (e) { return plain; }
}

function createRooms(cfg) {
  const store = cfg.store, Net = cfg.Net, E = cfg.engine || golfEngine(cfg.Golf), GAME = E.game, G = { COLORS: E.COLORS };
  const now = cfg.now || Date.now;
  const T = {
    turnMs: cfg.turnMs || 90e3,         // live mode: an online player who does nothing for this long gets an auto shot
    awayMs: cfg.awayMs || 20e3,         // live mode: a dropped player's turn auto-plays after this long
    idleMs: cfg.idleMs || 15 * 60e3,    // nobody connected this long -> room leaves memory (stays in the DB)
    keepMs: cfg.keepMs || 14 * DAY      // a game nobody touches for 14 days is gone (store.cleanup deletes the row)
  };
  const rand = cfg.rand || Math.random;
  const pushSend = cfg.pushSend || null; // (sub, payload) -> Promise; rejects with {statusCode} on failure
  const live = new Map();   // code -> room (in memory)
  const loading = new Map();
  let chain = Promise.resolve();
  const later = (fn) => { chain = chain.then(fn).catch(e => console.error('store', e && e.message)); return chain; };
  let pushes = Promise.resolve(); const laterPush = (fn) => { pushes = pushes.then(fn).catch(e => console.error('push', e && e.message)); return pushes; }; // alerts have their own line: a slow one must never hold up saving

  // ------------------------------------------------------------ helpers
  const err = (conn, code, msg) => { try { conn.send({ t: 'error', code, msg }); } catch (e) {} };
  const send = (conn, m) => { if (conn) try { conn.send(m); } catch (e) {} };
  const clean = (n, max) => String(n == null ? '' : n).replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  const cleanName = (n, i) => clean(n, 14) || 'Player ' + (i + 1);
  const newToken = () => crypto.randomBytes(18).toString('base64url');
  const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  // PACE LOG (Dec 25 2026, Steve: time between shots, glitch or not?): one line per shot and per connect/drop in play, to the server log (Render > Logs, search "pace").
  // up = since the turn came to this player; open = how much of that the game was open on their phone; drops = times it closed or lost the line. Times only, nothing about the phone.
  const pace = cfg.log || null, sec = ms => Math.max(0, Math.round(ms / 1000)) + 's';
  const say = (room, t) => { if (pace) pace('pace ' + room.code + ' ' + t); };
  function paceTurn(room) { room.turnAt = now(); room.pOpen = 0; room.pDrops = 0; const s = room.state && room.seats[room.state.turn]; room.pFrom = s && s.conn ? now() : null; }
  function paceOn(room, seat) { if (room.phase !== 'play') return; say(room, room.seats[seat].name + ' OPEN' + (room.state.turn === seat ? ' (his turn)' : '')); if (room.state.turn === seat && room.pFrom == null) room.pFrom = now(); }
  function paceOff(room, seat) { if (room.phase !== 'play') return; const mine = room.state.turn === seat; say(room, room.seats[seat].name + ' CLOSED or dropped' + (mine ? ' (his turn)' : '')); if (mine) { room.pDrops = (room.pDrops || 0) + 1; if (room.pFrom != null) { room.pOpen = (room.pOpen || 0) + now() - room.pFrom; room.pFrom = null; } } }
  function note(conn, m) { const at = seatOf(conn); if (!at || !pace || (conn.notes = (conn.notes || 0) + 1) > 300) return; say(at.room, at.room.seats[at.seat].name + ' ~ ' + clean(m.k, 200) + (at.room.phase === 'play' && at.room.state.turn === at.seat ? ' (his turn)' : '')); } // from his phone: left the app, came back, ready to hit, froze
  function paceShot(room, seat, n, input, auto) { const b = room.state.balls && room.state.balls[seat]; say(room, 'SHOT ' + n + ' ' + room.seats[seat].name + (room.state.h != null ? ' hole ' + (room.state.h + 1) : '') + (b ? ' stroke ' + (b.strokes + 1) : '') + ' ' + (input.club || '') + (auto ? ' AUTO' : '') + (room.turnAt ? ' up ' + sec(now() - room.turnAt) + ' open ' + sec((room.pOpen || 0) + (room.pFrom != null ? now() - room.pFrom : 0)) + ' drops ' + (room.pDrops || 0) : ' up ?')); }
  function pickColor(room, want) {
    const used = room.seats.map(s => s.color);
    if (want && G.COLORS.includes(want) && !used.includes(want)) return want;
    return G.COLORS.find(c => !used.includes(c)) || G.COLORS[0];
  }
  // GAME TYPE mid-game: someone asked to go live while others were away; it holds for an hour or until everyone has the game open
  const asking = r => !!(r.liveAsk && r.mode !== 'live' && now() - r.liveAsk.at < ASK_MS);
  const missing = r => r.seats.filter(s => !s.left && !s.conn);
  // GOLFER LOOKS (Dec 27 2026, looks.js): a signed-in phone's seat remembers its account (never sent to anyone); everyone in the game gets that
  // account's current look id, so a new or removed photo shows in running games too. Never holds up joining: it arrives in a 'room' message.
  let looks = null; const lookOf = s => (looks && s.pid != null ? looks.of(s.pid) : null);
  function setLooks(l) { looks = l; l.onChange(pid => { live.forEach(r => { if (r.seats.some(s => s.pid === pid)) presence(r); }); }); }
  async function bind(room, token, pt) { if (!looks || typeof pt !== 'string' || !pt) return; const pid = await looks.who(pt), s = pid != null && room.seats.find(x => x.token === token); if (!s || s.pid === pid) return; s.pid = pid; await looks.load([pid]); if (looks.of(pid)) presence(room); await persist(room); }
  const bindMe = (conn, pt) => { const at = pt && seatOf(conn); if (at) bind(at.room, at.room.seats[at.seat].token, pt).catch(e => console.error('looks', e && e.message)); };
  function view(room) {
    const t = room.phase === 'play' && room.state && room.state.turn >= 0 ? { seat: room.state.turn, left: room.deadline ? Math.max(0, room.deadline - now()) : null } : null;
    return { code: room.code, title: room.title, mode: room.mode, phase: room.phase, host: room.host, max: MAX_PLAYERS,
      players: room.seats.map((s, i) => ({ seat: i, name: s.name, color: s.color, online: !!s.conn, left: !!s.left, look: lookOf(s) })), turn: t, wagers: room.wagers || [], cancelledBy: room.cancelledBy || null, modeBy: room.modeBy || null, liveAsk: asking(room) ? room.liveAsk.by : null };
  }
  function broadcast(room, m) { room.seats.forEach(s => send(s.conn, m)); }
  function presence(room) { broadcast(room, { t: 'room', room: view(room) }); }
  function persistable(room) {
    return { game: room.game, code: room.code, title: room.title, mode: room.mode, phase: room.phase, host: room.host, o: room.o, state: room.state, deadline: room.deadline, createdAt: room.createdAt, touchedAt: room.touchedAt, wagers: room.wagers || [], wid: room.wid || 0, cancelledBy: room.cancelledBy || null, modeBy: room.modeBy || null, liveAsk: room.liveAsk || null, inv: room.inv || [], turnAt: room.turnAt || null, pOpen: room.pOpen || 0, pDrops: room.pDrops || 0, next: room.next || null, nextTok: room.nextTok || null, nextBy: room.nextBy || null, prevOpts: room.prevOpts || null, prev: room.prev || null,
      seats: room.seats.map(s => ({ name: s.name, color: s.color, token: s.token, lastSeen: s.lastSeen, left: !!s.left, ...(s.pid != null ? { pid: s.pid } : {}) })) };
  }
  function persist(room) { room.updatedAt = now(); room.touchedAt = now(); const data = persistable(room); return later(() => store.putRoom(GAME, room.code, data)); }
  async function newCode() {
    for (let i = 0; i < 40; i++) {
      const c = Net.roomCode(rand, 4);
      if (!live.has(c) && !(await store.roomExists(GAME, c))) return c;
    }
    throw new Error('no free room code');
  }
  const expired = d => d && d.touchedAt && now() - d.touchedAt > T.keepMs;
  async function getRoom(code) {
    code = normCode(code);
    if (!code) return null;
    if (live.has(code)) return live.get(code);
    if (loading.has(code)) return loading.get(code);
    const p = store.getRoom(GAME, code).then(d => {
      loading.delete(code); if (!d || expired(d)) return null; if (live.has(code)) return live.get(code);
      const room = Object.assign({ mode: 'live', title: 'Game ' + code }, d, { seats: d.seats.map(s => Object.assign({}, s, { conn: null })), updatedAt: now() });
      if (room.phase === 'play') { room.deadline = null; } // the clock starts when somebody comes in (wake)
      live.set(code, room); if (looks) looks.load(room.seats.map(x => x.pid)).then(got => { if (got) presence(room); }, () => {}); return room;
    }, e => { loading.delete(code); throw e; });
    loading.set(code, p); return p;
  }
  // read-only look by id (My Games list): memory first, else one row from the store; never cached, never a scan
  async function peekRoom(code) { code = normCode(code); if (!code) return null; if (live.has(code)) return live.get(code); if (loading.has(code)) return loading.get(code); const d = await store.getRoom(GAME, code); return d && !expired(d) ? d : null; }
  function seatOf(conn) { const room = conn.code && live.get(conn.code); if (!room || conn.seat == null || !room.seats[conn.seat] || room.seats[conn.seat].conn !== conn) return null; return { room, seat: conn.seat }; }
  // take a connection out of whatever room it is showing, keeping the seat (a phone can be in several games)
  function detach(conn) {
    const at = seatOf(conn); conn.code = null; conn.seat = null; if (!at) return;
    const { room, seat } = at; room.seats[seat].conn = null; room.seats[seat].lastSeen = now(); paceOff(room, seat);
    if (room.phase === 'play' && room.mode === 'live' && room.state.turn === seat) room.deadline = Math.min(room.deadline || Infinity, now() + T.awayMs);
    if (empty(room)) room.deadline = null; // nobody is in: a live game waits, it never plays itself (Dec 25 2026: a rematch played on with all three gone)
    presence(room);
  }
  const empty = room => !room.seats.some(s => s.conn);
  function wake(room) { if (room.phase === 'play' && room.mode === 'live' && room.deadline == null && room.state.turn >= 0) { const s = room.seats[room.state.turn], n = room.state.shotNo; if (s && s.conn) room.seenTurn = n; room.ext = 0; room.deadline = room.turnEnd = now() + (s && s.conn ? T.turnMs : Math.max(T.awayMs, Math.min(T.turnMs, 60e3))); if (s && !s.conn && now() - (s.lastSeen || 0) > 60e3) turnAlert(room, null); } } // first one back in: a minute for whoever is up to come back too
  function attach(room, seat, conn) {
    if (conn.code && conn.code !== room.code) detach(conn);
    const s = room.seats[seat];
    if (s.conn && s.conn !== conn) { send(s.conn, { t: 'error', code: 'replaced', msg: 'This seat was opened on another screen.' }); s.conn.code = null; s.conn.seat = null; }
    const was = s.conn; s.conn = conn; s.lastSeen = now(); conn.code = room.code; conn.seat = seat; if (was !== conn) paceOn(room, seat); wake(room);
  }
  function setDeadline(room) {
    if (room.phase !== 'play' || room.state.turn < 0 || room.mode !== 'live' || empty(room)) { room.deadline = null; return; }
    const s = room.seats[room.state.turn]; if (s && s.conn) room.seenTurn = room.state.shotNo; room.ext = 0; room.deadline = room.turnEnd = now() + (s && s.conn ? T.turnMs : T.awayMs);
  }
  // ------------------------------------------------------------ push (turn alerts)
  function notify(room, seats, payload) {
    if (!pushSend) return;
    const data = Object.assign({ code: room.code, url: './?game=' + room.code, tag: (GAME === 'golf' ? 'lsl-' : GAME + '-') + room.code }, payload);
    seats.forEach(seat => laterPush(async () => {
      const subs = await store.listPush(GAME, room.code, seat);
      for (const sub of subs) {
        try { await pushSend(sub, data); }
        catch (e) { const sc = e && e.statusCode; if (sc === 404 || sc === 410) await store.deletePush(GAME, room.code, seat, sub.endpoint); else console.error('push', sc || (e && e.message)); }
      }
    }));
  }
  const others = (room, seat) => room.seats.map((_, i) => i).filter(i => i !== seat && !room.seats[i].left);

  // ------------------------------------------------------------ actions
  async function create(conn, m) {
    detach(conn);
    const code = await newCode(); if (conn.dead) return;
    const name = cleanName(m.name, 0);
    const room = { game: GAME, code, title: clean(m.title, 24) || (name + "'s game").slice(0, 24), mode: m.mode === 'live' ? 'live' : 'anytime',
      phase: 'lobby', host: 0, seats: [], o: null, state: null, deadline: null, createdAt: now(), updatedAt: now(), touchedAt: now() };
    room.seats.push({ name, color: pickColor(room, m.color), token: newToken(), conn: null, lastSeen: now() });
    live.set(code, room); attach(room, 0, conn);
    send(conn, { t: 'joined', code, seat: 0, token: room.seats[0].token, room: view(room) });
    await persist(room); return room;
  }
  async function join(conn, m) {
    const room = await getRoom(m.code); if (conn.dead) return;
    if (!room) return err(conn, 'nope', 'No game with that code.');
    { const at = seatOf(conn); if (at && at.room === room && room.phase === 'lobby') { send(conn, { t: 'joined', code: room.code, seat: at.seat, token: room.seats[at.seat].token, room: view(room) }); return room; } } // a double tap: same seat, not a second player
    if (room.phase !== 'lobby') return err(conn, 'started', 'That game has already started.');
    if (room.seats.length >= MAX_PLAYERS) return err(conn, 'full', 'That game is full (' + MAX_PLAYERS + ' players).');
    detach(conn);
    const i = room.seats.length;
    room.seats.push({ name: cleanName(m.name, i), color: pickColor(room, m.color), token: newToken(), conn: null, lastSeen: now() });
    attach(room, i, conn);
    send(conn, { t: 'joined', code: room.code, seat: i, token: room.seats[i].token, room: view(room) });
    presence(room);
    notify(room, others(room, i), { kind: 'join', title: room.title, body: room.seats[i].name + ' joined your game' });
    await persist(room); return room;
  }
  async function resume(conn, m) {
    const room = await getRoom(m.code);
    if (!room) return err(conn, 'gone', 'That game has closed.');
    const seat = room.seats.findIndex(s => s.token && s.token === m.token);
    if (seat < 0) return err(conn, 'gone', 'Your seat in that game is gone.');
    if (conn.dead) return; // hung up while the game was loading
    attach(room, seat, conn); await autoLeft(room);
    if (room.phase === 'play' && asking(room) && !missing(room).length) { setMode(room, 'live', room.liveAsk.by); await persist(room); } // the last one asked for just came in
    if (room.phase === 'play' && room.mode === 'live' && room.state.turn === seat) { const n = room.state.shotNo, first = room.seenTurn !== n; room.seenTurn = n; if (first) room.turnEnd = now() + T.turnMs; room.ext = (room.ext || 0) + 1; room.deadline = Math.max(room.deadline || 0, room.turnEnd || 0, room.ext <= 4 ? now() + Math.min(T.turnMs, 30e3) : 0); } // away when the turn came (playing another game): the full clock once; a drop never takes away what was left of it, and at least 30 s (four times)
    send(conn, { t: 'joined', code: room.code, seat, token: room.seats[seat].token, room: view(room), resumed: true });
    if (room.phase !== 'lobby') send(conn, { t: 'sync', o: room.o, state: room.state, room: view(room) });
    if (room.phase === 'lobby' && room.prevOpts) send(conn, { t: 'rematchInfo', opts: room.prevOpts, prev: room.prev });
    else rematchOffer(room, seat, conn);
    presence(room); return room;
  }
  // PLAY AGAIN (Dec 19 2026, Steve: "Play again is not recreating"): the finished game makes a new game with the same players, name,
  // mode and course. The first player to tap PLAY AGAIN hosts it; every other player is already seated (new seat tokens) and is told
  // (live message if they're on, a phone alert if not, and My Games picks it up). Tapping PLAY AGAIN after someone else did joins that one.
  function rematchOffer(room, seat, conn) { if (room.phase === 'over' && room.next && room.nextTok && room.nextTok[seat]) send(conn, { t: 'rematch', code: room.next, token: room.nextTok[seat], by: room.nextBy || null, title: room.title }); }
  async function rematch(conn) {
    const at = seatOf(conn); if (!at) return err(conn, 'nope', 'You are not in a game.');
    const { room, seat } = at; if (room.phase !== 'over') return err(conn, 'nope', 'That game is not finished yet.');
    if (room.making) await room.making.catch(() => {}); // two taps at the same moment: one new game
    if (room.next && room.nextTok && room.nextTok[seat]) { const nr = await getRoom(room.next);
      if (nr && nr.phase !== 'cancelled') return nr.phase === 'lobby' && !nr.seats.some(s => s.token === room.nextTok[seat]) ? rejoin(conn, room, seat, nr) : resume(conn, { code: nr.code, token: room.nextTok[seat] }); }
    let made; room.making = new Promise(r => { made = r; });
    try { return await makeRematch(conn, room, seat); } finally { room.making = null; made(); }
  }
  // tapped PLAY AGAIN, left that lobby, tapped again: a fresh seat
  async function rejoin(conn, room, seat, nr) { const r = await join(conn, { code: nr.code, name: room.seats[seat].name, color: room.seats[seat].color }), at = seatOf(conn); if (at && at.room === nr) { room.nextTok[seat] = nr.seats[at.seat].token; persist(room); } return r; }
  async function makeRematch(conn, room, seat) {
    const code = await newCode(), keep = room.seats.map((s0, i) => i).filter(i => !room.seats[i].left), tok = {};
    const nr = { game: GAME, code, title: room.title, mode: room.mode, phase: 'lobby', host: 0, seats: [], o: null, state: null, deadline: null, createdAt: now(), updatedAt: now(), touchedAt: now(),
      prev: room.code, prevOpts: room.o && room.o.opts ? room.o.opts : null };
    keep.forEach(i => { const s0 = room.seats[i]; const t = newToken(); tok[i] = t; nr.seats.push({ name: s0.name, color: s0.color, token: t, conn: null, lastSeen: 0, ...(s0.pid != null ? { pid: s0.pid } : {}) }); });
    nr.host = keep.indexOf(seat); room.next = code; room.nextTok = tok; room.nextBy = room.seats[seat].name;
    live.set(code, nr); await persist(nr); await persist(room);
    room.seats.forEach((s0, i) => { if (i !== seat && s0.conn && tok[i]) send(s0.conn, { t: 'rematch', code, token: tok[i], by: room.seats[seat].name, title: room.title }); });
    notify(room, keep.filter(i => i !== seat), { kind: 'rematch', title: room.title, body: room.seats[seat].name + ' wants to play again — tap to join' });
    return resume(conn, { code, token: tok[seat] });
  }
  // INVITE someone you've played with (Dec 25 2026, Steve: a link opens the browser, "needs to only open on the app. And accept the game"): an alert is
  // the one thing that opens a home-screen app on an iPhone. refs = games you both sit in (your token proves it). The invite also waits in
  // that player's My Games (from.inv), so it is there with alerts off too.
  let people = null; // people.js: signed-in golf profiles
  async function invite(conn, m) {
    const no = msg => send(conn, { t: 'invited', id: m.id, ok: false, msg }), at = seatOf(conn); if (!at) return no('Open the game first.');
    const { room, seat } = at; if (room.phase !== 'lobby') return no('That game has already started.');
    room.invN = (room.invN || 0) + 1; if (room.invN > 24) return no('That is a lot of invites — send the link instead.');
    const by = room.seats[seat].name, seen = new Set(); let n = 0, found = 0;
    const alert = async (list, drop) => { for (const sub of list) { if (seen.has(sub.endpoint) || !pushSend) continue; seen.add(sub.endpoint);
      try { await pushSend(sub, { code: room.code, url: './?join=' + room.code + '&yes=1', tag: (GAME === 'golf' ? 'lsl-' : GAME + '-') + room.code, kind: 'invite', title: room.title, body: by + ' wants to play — tap to join' }); n++; }
      catch (e) { const sc = e && e.statusCode; if (sc === 404 || sc === 410) await drop(sub.endpoint); else console.error('push', sc || (e && e.message)); } } };
    if (m.to != null) { // a signed-up player by account: every phone of theirs that has alerts on, for the account or for any of their games
      if (!people) return no('Not here.'); const k = 'x' + m.to; room.invTo = room.invTo || {}; if ((room.invTo[k] = (room.invTo[k] || 0) + 1) > 3) return no('Already asked 3 times');
      const T = await people.target(m.pt, m.to); if (!T.ok) return no(T.msg); await people.leave(T.id, { code: room.code, title: room.title, by });
      await alert(await people.subs(T.id), ep => people.dropSub(T.id, ep));
      for (const g of T.games) { const d = await peekRoom(g.code).catch(() => null), t = d ? d.seats.findIndex(s => s.token && s.token === g.token) : -1; if (t >= 0) await alert(await store.listPush(GAME, d.code, t), ep => store.deletePush(GAME, d.code, t, ep)); }
      return send(conn, { t: 'invited', id: m.id, ok: true, n });
    }
    for (const r of (Array.isArray(m.refs) ? m.refs : []).slice(0, 6)) {
      const from = await getRoom(r && r.code), t = Number(r && r.seat); if (!from || from.code === room.code || !from.seats.some(s => s.token && s.token === r.token)) continue;
      const who = from.seats[t]; if (!Number.isInteger(t) || !who || who.token === r.token) continue; found++;
      from.inv = (from.inv || []).filter(x => !(x.seat === t && x.code === room.code)).slice(-11); from.inv.push({ seat: t, code: room.code, title: room.title, by, at: now() }); await persist(from);
      await alert(await store.listPush(GAME, from.code, t), ep => store.deletePush(GAME, from.code, t, ep));
    }
    send(conn, { t: 'invited', id: m.id, ok: !!found, n, msg: found ? '' : 'That game is gone — send the link instead.' });
  }
  // a player who lost their token (another browser, cleared storage, the invite opened in a different app) takes their seat back by name;
  // only when that seat isn't open on any screen right now, and never a seat that left the game
  async function reclaim(conn, m) {
    const room = await getRoom(m.code);
    if (!room) return err(conn, 'gone', 'That game has closed.');
    const seat = Number(m.seat), s = room.seats[seat];
    if (!Number.isInteger(seat) || !s) return err(conn, 'nope', 'No such player in that game.');
    if (s.left) return err(conn, 'left', s.name + ' left that game.');
    if (s.conn && s.conn !== conn) { // open on another screen: only blocks if that screen really answers (a slept phone's dead socket doesn't)
      const other = s.conn, up = other.alive ? await other.alive(2500) : true;
      if (up && s.conn === other) return err(conn, 'taken', s.name + ' is in the game on another phone right now.');
    }
    return resume(conn, { code: room.code, token: s.token });
  }
  // wagers: any player adds one (lobby or during play); the one who added it (or the host) can take it off. Bookkeeping only.
  async function wager(conn, m) {
    const at = seatOf(conn); if (!at) return err(conn, 'nope', 'You are not in a game.');
    const { room, seat } = at; if (room.phase !== 'lobby' && room.phase !== 'play') return err(conn, 'over', 'That game is over.');
    room.wagers = room.wagers || [];
    if (m.op === 'remove') { const i = room.wagers.findIndex(w => w.id === m.id); if (i < 0) return; if (room.wagers[i].by !== seat && seat !== room.host) return err(conn, 'nope', 'Only whoever added a wager (or the host) can take it off.'); room.wagers.splice(i, 1); }
    else {
      const type = ['match', 'hole', 'stroke'].includes(m.type) ? m.type : null, amt = Math.round(Number(m.amt) * 100) / 100;
      if (!type || !(amt > 0 && amt <= 100000)) return err(conn, 'bad', 'Pick a wager type and an amount.');
      if (room.wagers.length >= 20) return err(conn, 'bad', 'That game has 20 wagers already.');
      room.wid = (room.wid || 0) + 1; room.wagers.push({ id: room.wid, by: seat, type, amt, from: room.phase === 'play' && room.state ? (E.wagerFrom ? E.wagerFrom(room.state) : 0) : 0, at: now() });
      notify(room, others(room, seat), { kind: 'wager', title: room.title, body: room.seats[seat].name + ' added a ' + (type === 'hole' ? 'per-hole' : type === 'stroke' ? 'per-stroke' : 'match') + ' wager: $' + amt });
    }
    presence(room); await persist(room); return room;
  }
  // GAME TYPE (Dec 25 2026, Steve: "Need the ability to change game type mid-game"): any player switches between take-turns-anytime and live,
  // in the lobby or mid-round; scores, wagers and whose turn it is carry on. Going live mid-round waits until every player still in the
  // game has it open (the shot timer would auto-play for anyone away): the others get an alert and it flips when the last one comes in.
  function setMode(room, mode, by) { room.mode = mode; room.modeBy = by; room.liveAsk = null; setDeadline(room); }
  async function mode(conn, m) {
    const at = seatOf(conn); if (!at) return err(conn, 'nope', 'You are not in a game.');
    const { room, seat } = at, want = m.mode, by = room.seats[seat].name;
    if (room.phase !== 'lobby' && room.phase !== 'play') return err(conn, 'over', 'That game is over.');
    if (want !== 'live' && want !== 'anytime') return err(conn, 'bad', 'Pick a game type.');
    if (want === 'live' && room.mode !== 'live' && room.phase === 'play' && missing(room).length) {
      const again = asking(room); room.liveAsk = { by, at: now() };
      if (!again) notify(room, room.seats.map((_, i) => i).filter(i => !room.seats[i].left && !room.seats[i].conn), { kind: 'live', title: room.title, body: by + ' wants to play live now — tap to come in' });
    } else if (want !== room.mode) {
      setMode(room, want, by);
      const t = room.phase === 'play' ? room.state.turn : -1; if (want === 'anytime' && t >= 0 && !room.seats[t].conn) turnAlert(room, null); // whoever is up and away hears it's their turn, with no clock
    } else if (room.liveAsk) room.liveAsk = null; // already anytime: takes back the ask
    else return room;
    presence(room); await persist(room); return room;
  }
  // the host calls the game off: it ends for everyone (kept as "Cancelled" in My Games until each player clears it)
  async function cancel(conn) {
    const at = seatOf(conn); if (!at) return err(conn, 'nope', 'You are not in a game.');
    const { room, seat } = at; if (seat !== room.host) return err(conn, 'host', 'Only the host can cancel the game.');
    if (room.phase !== 'lobby' && room.phase !== 'play') return err(conn, 'over', 'That game is already over.');
    room.phase = 'cancelled'; room.deadline = null; room.cancelledBy = room.seats[seat].name;
    broadcast(room, { t: 'cancelled', room: view(room) });
    notify(room, others(room, seat), { kind: 'cancel', title: room.title, body: room.seats[seat].name + ' cancelled ' + (room.title || 'the game') });
    await persist(room); return room;
  }
  async function start(conn, m) {
    const at = seatOf(conn); if (!at) return err(conn, 'nope', 'You are not in a game.');
    const { room, seat } = at;
    if (seat !== room.host) return err(conn, 'host', 'Only the host can start.');
    if (room.phase !== 'lobby') return err(conn, 'started', 'Already started.');
    if (room.seats.length < 2) return err(conn, 'few', 'Need at least 2 players.');
    const opts = (m && m.opts) || {};
    room.o = { players: room.seats.map(s => ({ name: s.name, color: s.color })), seed: room.code + '-' + crypto.randomBytes(4).toString('hex'), opts: E.matchOpts(opts) };
    room.state = E.newMatch(room.o); room.phase = 'play'; setDeadline(room); paceTurn(room);
    broadcast(room, { t: 'start', o: room.o, state: room.state, room: view(room) });
    notify(room, others(room, seat).filter(i => !(room.mode === 'live' && room.seats[i].conn)), { kind: 'start', title: room.title, body: room.seats[seat].name + ' started the game' + (room.state.turn !== seat ? ' — ' + room.seats[room.state.turn].name + ' is up' : '') });
    turnAlert(room, seat);
    await persist(room); await autoLeft(room); return room;
  }
  function turnAlert(room, prevSeat) {
    const t = room.state && room.state.turn; if (room.phase !== 'play' || t == null || t < 0 || room.seats[t].left) return;
    if (room.mode === 'live' && room.seats[t].conn) return; // live: only when you're not connected
    if (room.mode === 'anytime' && t === prevSeat && room.seats[t].conn) return; // you just played and are still looking
    notify(room, [t], { kind: 'turn', title: room.title, body: "It's your turn" });
  }
  const cleanInput = (st, inp) => E.cleanInput(st, inp);
  async function applyAndBroadcast(room, input, auto) {
    const n = room.state.shotNo, seat = room.state.turn;
    paceShot(room, seat, n, input, auto);
    const r = E.applyShot(room.state, input);
    room.state = r.state; paceTurn(room);
    if (r.state.over) room.phase = 'over';
    setDeadline(room);
    broadcast(room, { t: 'shot', seat, n, input: r.state.log[n], auto: !!auto, state: room.state, room: view(room) });
    if (room.phase === 'over') {
      const st = E.standings(room.state), win = room.seats[st[0].p], tied = st.length > 1 && st[0].toPar != null && st[0].toPar === st[1].toPar;
      later(() => store.saveResult(GAME, room.code, { players: room.o.players, scores: E.result(room, st), match: { o: room.o, log: room.state.log } }));
      if (cfg.onOver) later(() => cfg.onOver(room)); // golf: course records + top 10
      notify(room, room.seats.map((_, i) => i).filter(i => !room.seats[i].left && !(room.mode === 'live' && room.seats[i].conn)), { kind: 'over', title: room.title, body: 'Game over — ' + (tied ? 'tied' : (win ? win.name : '') + ' wins') });
    } else turnAlert(room, seat);
    await persist(room); return r;
  }
  // a player who left a started game: their turns play themselves straight away (any mode), so nobody waits on them
  async function autoLeft(room) {
    for (let k = 0; k < 400 && room.phase === 'play' && room.state.turn >= 0 && room.seats[room.state.turn].left; k++) await applyAndBroadcast(room, autoInput(room.state, room.code), true);
  }
  async function shot(conn, m) {
    const at = seatOf(conn); if (!at) return err(conn, 'nope', 'You are not in a game.');
    const { room, seat } = at;
    if (room.phase !== 'play') return err(conn, 'phase', 'No match in play.');
    if (m.n !== room.state.shotNo) { // the same swing sent twice is harmless; a DIFFERENT swing for a shot already played = this phone was behind and hit again (it does not count)
      const L = room.state.log && room.state.log[m.n], i = m.input || {}; if (L) say(room, room.seats[seat].name + ' sent shot ' + m.n + ' again: ' + (L.p !== seat ? 'not his shot' : L.seed === i.seed ? 'same swing, resend' : 'DIFFERENT swing, not counted'));
      send(conn, { t: 'sync', o: room.o, state: room.state, room: view(room) }); return err(conn, 'stale', 'Out of step; resynced.'); } // before the turn check: a phone that is behind must always be brought up to date
    if (room.state.turn !== seat) return err(conn, 'turn', 'Not your turn.');
    const input = cleanInput(room.state, m.input);
    if (!input) return err(conn, 'bad', 'Bad shot.');
    room.seats[seat].lastSeen = now();
    const r = await applyAndBroadcast(room, input, false); await autoLeft(room); return r;
  }
  const autoInput = (st, code) => E.autoInput(st, code);
  // LEAVE GAME: lobby -> seat removed; started -> seat marked left and auto-played; finished -> just detach
  async function leave(conn) {
    const at = seatOf(conn); if (!at) { send(conn, { t: 'left' }); return; }
    const { room, seat } = at; conn.code = null; conn.seat = null;
    if (room.phase === 'lobby') { removeSeat(room, seat); send(conn, { t: 'left' }); return; }
    room.seats[seat].conn = null; if (empty(room)) room.deadline = null;
    if (room.phase === 'play') { room.seats[seat].left = true; if (asking(room) && !missing(room).length && room.seats.filter(x => !x.left).length > 1) setMode(room, 'live', room.liveAsk.by); presence(room); await persist(room); await autoLeft(room); }
    else { presence(room); persist(room); }
    send(conn, { t: 'left' });
  }
  function removeSeat(room, seat) {
    const gone = room.seats.splice(seat, 1)[0]; if (gone && gone.conn) { gone.conn.code = null; gone.conn.seat = null; }
    later(async () => { // push rows follow the seat numbers down
      for (const sub of await store.listPush(GAME, room.code, seat)) await store.deletePush(GAME, room.code, seat, sub.endpoint);
      for (let i = seat; i < room.seats.length; i++) for (const sub of await store.listPush(GAME, room.code, i + 1)) { await store.putPush(GAME, room.code, i, sub); await store.deletePush(GAME, room.code, i + 1, sub.endpoint); }
    });
    if (!room.seats.length) { live.delete(room.code); later(() => store.deleteRoom(GAME, room.code)); return; }
    room.seats.forEach((s, i) => { if (s.conn) s.conn.seat = i; });
    if (room.host === seat) room.host = 0; else if (room.host > seat) room.host--;
    (room.wagers || []).forEach(w => { if (w.by === seat) w.by = room.host; else if (w.by > seat) w.by--; }); // wagers follow the seat numbers; the leaver's go to the host
    room.seats.forEach(s => send(s.conn, { t: 'room', room: view(room), you: s.conn ? s.conn.seat : null }));
    persist(room);
  }
  function disconnect(conn) { if (conn.busy) conn.dead = true; /* hung up while a message of theirs is still being worked on */ const at = seatOf(conn); detach(conn); if (at) persist(at.room); }
  // My Games: verify each stored {code, token} by id; returns what a card needs
  async function status(conn, m) {
    const list = Array.isArray(m.games) ? m.games.slice(0, 30) : [];
    const out = [];
    for (const g of list) {
      let d = null, bad = false; try { d = await peekRoom(g.code); } catch (e) { bad = true; }
      if (bad) { out.push({ code: normCode(g.code), ok: true, retry: true, players: [] }); continue; } // couldn't look it up just now: never report a game closed on a hiccup
      const seat = d ? d.seats.findIndex(s => s.token && s.token === g.token) : -1;
      if (!d || seat < 0) { out.push({ code: normCode(g.code), ok: false }); continue; }
      const inv = []; for (const x of (d.inv || []).filter(x => x.seat === seat).slice(-3)) { const t = await peekRoom(x.code).catch(() => null); if (t && t.phase === 'lobby' && t.seats.length < MAX_PLAYERS) inv.push({ code: x.code, title: t.title, by: x.by }); }
      if (looks) await looks.load(d.seats.map(s => s.pid)).catch(() => {});
      const st = d.state, standings = d.phase === 'over' && st ? E.standings(st) : null;
      out.push({ code: d.code, ok: true, title: d.title || 'Game ' + d.code, mode: d.mode || 'live', liveAsk: d.phase === 'play' && asking(d) ? d.liveAsk.by : null, phase: d.phase, host: d.host, you: seat,
        players: d.seats.map((s, i) => ({ seat: i, name: s.name, color: s.color, left: !!s.left, look: lookOf(s) })), turn: d.phase === 'play' && st ? st.turn : null,
        next: d.next && d.nextTok && d.nextTok[seat] ? { code: d.next, token: d.nextTok[seat] } : null,
        inv, ...E.card(st), winner: standings ? standings[0].p : null });
    }
    send(conn, { t: 'status', id: m.id, games: out });
  }
  async function peek(conn, m) {
    let d = null; try { d = await peekRoom(m.code); } catch (e) {}
    if (!d) return send(conn, { t: 'peek', id: m.id, ok: false, code: normCode(m.code) });
    send(conn, { t: 'peek', id: m.id, ok: true, code: d.code, title: d.title || 'Game ' + d.code, phase: d.phase, players: d.seats.map(s => s.name), max: MAX_PLAYERS,
      seats: d.seats.map((s, i) => ({ seat: i, name: s.name, online: !!s.conn, left: !!s.left })) });
  }
  async function pushSub(conn, m) {
    const at = seatOf(conn); if (!at) return err(conn, 'nope', 'You are not in a game.');
    const sub = m.sub || {};
    if (typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000 || !sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') return err(conn, 'bad', 'Bad subscription.');
    await store.putPush(GAME, at.room.code, at.seat, { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh.slice(0, 200), auth: sub.keys.auth.slice(0, 100) } });
    send(conn, { t: 'pushed', ok: true });
  }
  async function unpush(conn, m) { const at = seatOf(conn); if (!at || typeof m.endpoint !== 'string') return; await store.deletePush(GAME, at.room.code, at.seat, m.endpoint); }
  // timers: call every second or so
  async function tick() {
    const t = now();
    for (const room of Array.from(live.values())) {
      if (room.phase === 'play' && room.mode === 'live' && room.deadline && t >= room.deadline) { await applyAndBroadcast(room, autoInput(room.state, room.code), true); await autoLeft(room); }
      const anyone = room.seats.some(s => s.conn), last = Math.max.apply(null, room.seats.map(s => s.lastSeen || 0).concat(room.updatedAt || 0));
      if (!anyone && t - last > T.idleMs && !(room.phase === 'play' && room.mode === 'live')) live.delete(room.code); // stays in the store
      else if (!anyone && room.phase === 'play' && room.mode === 'live' && t - last > T.idleMs * 8) live.delete(room.code);
    }
  }
  async function handle(conn, m) {
    if (!m || typeof m !== 'object') return;
    conn.busy = (conn.busy || 0) + 1;
    try {
      switch (m.t) {
        case 'create': { const r = await create(conn, m); bindMe(conn, m.pt); return r; }
        case 'join': { const r = await join(conn, m); bindMe(conn, m.pt); return r; }
        case 'resume': { const r = await resume(conn, m); bindMe(conn, m.pt); return r; }
        case 'reclaim': { const r = await reclaim(conn, m); bindMe(conn, m.pt); return r; }
        case 'wager': return await wager(conn, m);
        case 'mode': return await mode(conn, m);
        case 'cancel': return await cancel(conn);
        case 'start': return await start(conn, m);
        case 'shot': return await shot(conn, m);
        case 'leave': return await leave(conn);
        case 'rematch': { const r = await rematch(conn); bindMe(conn, m.pt); return r; }
        case 'invite': return await invite(conn, m);
        case 'status': return await status(conn, m);
        case 'peek': return await peek(conn, m);
        case 'push': return await pushSub(conn, m);
        case 'unpush': return await unpush(conn, m);
        case 'note': return note(conn, m);
        case 'ping': return send(conn, { t: 'pong' });
        default: return err(conn, 'bad', 'Unknown message.');
      }
    } catch (e) { console.error('room error', e); err(conn, 'server', 'Server error.'); }
    finally { conn.busy--; }
  }
  return { game: GAME, setPeople: p => { people = p; }, setLooks, peekRoom, handle, create, join, resume, reclaim, wager, mode, cancel, start, shot, leave, disconnect, status, peek, tick, flush: () => Promise.all([chain, pushes]), live, T, view, getRoom, stats: () => ({ rooms: live.size, players: Array.from(live.values()).reduce((a, r) => a + r.seats.filter(s => s.conn).length, 0) }) };
}
module.exports = { createRooms, GAME, MAX_PLAYERS, cleanGolf, autoGolf };
