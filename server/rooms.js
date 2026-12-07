// Room logic for the games server, kept free of sockets so it can be tested with fake connections and a fake clock.
// A connection is any object with send(msg). The server is the authority: it runs golf.js applyShot on every shot
// and broadcasts the resulting state, so every phone snaps to the same resting spots (no float drift between engines).
//
// client -> server  {t:'create', name, color} | {t:'join', code, name, color} | {t:'resume', code, token}
//                   {t:'start', opts} (host) | {t:'shot', n, input} | {t:'leave'} | {t:'ping'}
// server -> client  {t:'joined', code, seat, token, room} | {t:'room', room} | {t:'start', o, state, room}
//                   {t:'shot', seat, n, input, auto, state, room} | {t:'sync', o, state, room} | {t:'error', code, msg} | {t:'pong'}
'use strict';
const crypto = require('crypto');

const GAME = 'golf';
const MAX_PLAYERS = 4;
const TYPES = ['normal', 'punch', 'flop'];

function createRooms(cfg) {
  const G = cfg.Golf, store = cfg.store, Net = cfg.Net;
  const now = cfg.now || Date.now;
  const T = {
    turnMs: cfg.turnMs || 90e3,         // an online player who does nothing for this long gets an auto shot
    awayMs: cfg.awayMs || 20e3,         // a dropped player's turn auto-plays after this long
    lobbyGraceMs: cfg.lobbyGraceMs || 60e3, // a dropped player keeps a lobby seat this long (page reload)
    idleMs: cfg.idleMs || 15 * 60e3     // everyone gone (or match over) this long -> room leaves memory (stays in the DB for resume until cleanup)
  };
  const rand = cfg.rand || Math.random;
  const live = new Map();   // code -> room (in memory)
  const loading = new Map();
  let chain = Promise.resolve();

  // ------------------------------------------------------------ helpers
  const err = (conn, code, msg) => { try { conn.send({ t: 'error', code, msg }); } catch (e) {} };
  const send = (conn, m) => { if (conn) try { conn.send(m); } catch (e) {} };
  const cleanName = (n, i) => String(n == null ? '' : n).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || 'Player ' + (i + 1);
  const newToken = () => crypto.randomBytes(18).toString('base64url');
  function pickColor(room, want) {
    const used = room.seats.map(s => s.color);
    if (want && G.COLORS.includes(want) && !used.includes(want)) return want;
    return G.COLORS.find(c => !used.includes(c)) || G.COLORS[0];
  }
  function view(room) {
    const t = room.phase === 'play' && room.state && room.state.turn >= 0 ? { seat: room.state.turn, left: Math.max(0, (room.deadline || 0) - now()) } : null;
    return { code: room.code, phase: room.phase, host: room.host, max: MAX_PLAYERS, players: room.seats.map((s, i) => ({ seat: i, name: s.name, color: s.color, online: !!s.conn })), turn: t };
  }
  function broadcast(room, m) { room.seats.forEach(s => send(s.conn, m)); }
  function presence(room) { broadcast(room, { t: 'room', room: view(room) }); }
  function persistable(room) {
    return { game: room.game, code: room.code, phase: room.phase, host: room.host, o: room.o, state: room.state, deadline: room.deadline, createdAt: room.createdAt,
      seats: room.seats.map(s => ({ name: s.name, color: s.color, token: s.token, lastSeen: s.lastSeen })) };
  }
  function persist(room) { room.updatedAt = now(); const data = persistable(room); chain = chain.then(() => store.putRoom(GAME, room.code, data)).catch(e => console.error('store put', e.message)); return chain; }
  async function newCode() {
    for (let i = 0; i < 40; i++) {
      const c = Net.roomCode(rand, 4);
      if (!live.has(c) && !(await store.roomExists(GAME, c))) return c;
    }
    throw new Error('no free room code');
  }
  async function getRoom(code) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (!code) return null;
    if (live.has(code)) return live.get(code);
    if (loading.has(code)) return loading.get(code);
    const p = store.getRoom(GAME, code).then(d => {
      loading.delete(code); if (!d) return null; if (live.has(code)) return live.get(code);
      const room = Object.assign({}, d, { seats: d.seats.map(s => Object.assign({}, s, { conn: null })), updatedAt: now() });
      if (room.phase === 'play') room.deadline = Math.min(room.deadline || Infinity, now() + T.awayMs);
      live.set(code, room); return room;
    }, e => { loading.delete(code); throw e; });
    loading.set(code, p); return p;
  }
  function seatOf(conn) { const room = conn.code && live.get(conn.code); if (!room || conn.seat == null || !room.seats[conn.seat] || room.seats[conn.seat].conn !== conn) return null; return { room, seat: conn.seat }; }
  function attach(room, seat, conn) {
    const s = room.seats[seat];
    if (s.conn && s.conn !== conn) { send(s.conn, { t: 'error', code: 'replaced', msg: 'This seat was opened on another screen.' }); s.conn.code = null; s.conn.seat = null; }
    s.conn = conn; s.lastSeen = now(); conn.code = room.code; conn.seat = seat;
  }
  function setDeadline(room) {
    if (room.phase !== 'play' || room.state.turn < 0) { room.deadline = null; return; }
    const s = room.seats[room.state.turn]; room.deadline = now() + (s && s.conn ? T.turnMs : T.awayMs);
  }

  // ------------------------------------------------------------ actions
  async function create(conn, m) {
    if (seatOf(conn)) leave(conn);
    const code = await newCode();
    const room = { game: GAME, code, phase: 'lobby', host: 0, seats: [], o: null, state: null, deadline: null, createdAt: now(), updatedAt: now() };
    room.seats.push({ name: cleanName(m.name, 0), color: pickColor(room, m.color), token: newToken(), conn: null, lastSeen: now() });
    live.set(code, room); attach(room, 0, conn);
    send(conn, { t: 'joined', code, seat: 0, token: room.seats[0].token, room: view(room) });
    await persist(room); return room;
  }
  async function join(conn, m) {
    const room = await getRoom(m.code);
    if (!room) return err(conn, 'nope', 'No room with that code.');
    if (room.phase !== 'lobby') return err(conn, 'started', 'That match has already started.');
    if (room.seats.length >= MAX_PLAYERS) return err(conn, 'full', 'That room is full (4 players).');
    if (seatOf(conn)) leave(conn);
    const i = room.seats.length;
    room.seats.push({ name: cleanName(m.name, i), color: pickColor(room, m.color), token: newToken(), conn: null, lastSeen: now() });
    attach(room, i, conn);
    send(conn, { t: 'joined', code: room.code, seat: i, token: room.seats[i].token, room: view(room) });
    presence(room); await persist(room); return room;
  }
  async function resume(conn, m) {
    const room = await getRoom(m.code);
    if (!room) return err(conn, 'gone', 'That room has closed.');
    const seat = room.seats.findIndex(s => s.token && s.token === m.token);
    if (seat < 0) return err(conn, 'gone', 'Your seat in that room is gone.');
    attach(room, seat, conn);
    if (room.phase === 'play' && room.state.turn === seat) room.deadline = Math.max(room.deadline || 0, now() + Math.min(T.turnMs, 30e3));
    send(conn, { t: 'joined', code: room.code, seat, token: room.seats[seat].token, room: view(room), resumed: true });
    if (room.phase !== 'lobby') send(conn, { t: 'sync', o: room.o, state: room.state, room: view(room) });
    presence(room); return room;
  }
  async function start(conn, m) {
    const at = seatOf(conn); if (!at) return err(conn, 'nope', 'You are not in a room.');
    const { room, seat } = at;
    if (seat !== room.host) return err(conn, 'host', 'Only the host can start.');
    if (room.phase !== 'lobby') return err(conn, 'started', 'Already started.');
    if (room.seats.length < 2) return err(conn, 'few', 'Need at least 2 players.');
    const opts = (m && m.opts) || {};
    room.o = { players: room.seats.map(s => ({ name: s.name, color: s.color })), seed: room.code + '-' + crypto.randomBytes(4).toString('hex'), opts: { skins: opts.skins !== false, ctp: opts.ctp !== false } };
    room.state = G.newMatch(room.o); room.phase = 'play'; setDeadline(room);
    broadcast(room, { t: 'start', o: room.o, state: room.state, room: view(room) });
    await persist(room); return room;
  }
  function cleanInput(s, inp) {
    if (!inp || typeof inp !== 'object') return null;
    const club = String(inp.club || ''); if (!G.CLUB[club]) return null;
    if (club === 'DR' && s.balls[s.turn].lie !== 'tee') return null;
    const aim = +inp.aim, power = +inp.power, path = +(inp.path || 0); if (![aim, power, path].every(Number.isFinite)) return null;
    let type = TYPES.includes(inp.type) ? inp.type : 'normal'; if (G.CLUB[club].putter) type = 'normal';
    if (type === 'flop' && G.CLUB[club].i < G.CLUB.PW.i) type = 'normal';
    const seed = typeof inp.seed === 'string' && /^[\w:.-]{1,40}$/.test(inp.seed) ? inp.seed : crypto.randomBytes(6).toString('hex');
    return { p: s.turn, club, aim: Math.atan2(Math.sin(aim), Math.cos(aim)), power: Math.max(0, Math.min(1.06, power)), path: Math.max(-1, Math.min(1, path)), type, seed };
  }
  async function applyAndBroadcast(room, input, auto) {
    const n = room.state.shotNo, seat = room.state.turn;
    const r = G.applyShot(room.state, input);
    room.state = r.state;
    if (r.state.over) room.phase = 'over';
    setDeadline(room);
    broadcast(room, { t: 'shot', seat, n, input: r.state.log[n], auto: !!auto, state: room.state, room: view(room) });
    if (room.phase === 'over') {
      const st = G.standings(room.state);
      chain = chain.then(() => store.saveResult(GAME, room.code, { players: room.o.players, scores: { scores: room.state.scores, standings: st, skins: room.state.skins, ctp: room.state.ctp }, match: { o: room.o, log: room.state.log } })).catch(e => console.error('store result', e.message));
    }
    await persist(room); return r;
  }
  async function shot(conn, m) {
    const at = seatOf(conn); if (!at) return err(conn, 'nope', 'You are not in a room.');
    const { room, seat } = at;
    if (room.phase !== 'play') return err(conn, 'phase', 'No match in play.');
    if (room.state.turn !== seat) return err(conn, 'turn', 'Not your turn.');
    if (m.n !== room.state.shotNo) { send(conn, { t: 'sync', o: room.o, state: room.state, room: view(room) }); return err(conn, 'stale', 'Out of step; resynced.'); }
    const input = cleanInput(room.state, m.input);
    if (!input) return err(conn, 'bad', 'Bad shot.');
    room.seats[seat].lastSeen = now();
    return applyAndBroadcast(room, input, false);
  }
  function autoInput(s, code) {
    const club = G.suggestClub(s), d = G.distToPin(s, s.turn);
    const power = club === 'PT' ? Math.min(1, Math.max(0.05, d / G.puttScale(d))) : 0.8;
    return { p: s.turn, club, aim: G.aimAtPin(s), power: +power.toFixed(4), path: 0, type: 'normal', seed: 'auto-' + code + '-' + s.shotNo };
  }
  function leave(conn) {
    const at = seatOf(conn); conn.code = null; conn.seat = null; if (!at) return;
    const { room, seat } = at;
    if (room.phase === 'lobby') { removeSeat(room, seat); return; }
    room.seats[seat].conn = null; // in a match the seat stays (auto-played when its turn comes)
    if (room.phase === 'play' && room.state.turn === seat) room.deadline = Math.min(room.deadline, now() + T.awayMs);
    presence(room); persist(room);
  }
  function removeSeat(room, seat) {
    const gone = room.seats.splice(seat, 1)[0]; if (gone && gone.conn) { gone.conn.code = null; gone.conn.seat = null; }
    if (!room.seats.length) { live.delete(room.code); chain = chain.then(() => store.deleteRoom(GAME, room.code)).catch(() => {}); return; }
    room.seats.forEach((s, i) => { if (s.conn) s.conn.seat = i; });
    if (room.host === seat) room.host = 0; else if (room.host > seat) room.host--;
    room.seats.forEach(s => send(s.conn, { t: 'room', room: view(room), you: s.conn ? s.conn.seat : null }));
    persist(room);
  }
  function disconnect(conn) {
    const at = seatOf(conn); if (!at) return;
    const { room, seat } = at; const s = room.seats[seat];
    s.conn = null; s.lastSeen = now();
    if (room.phase === 'play' && room.state.turn === seat) room.deadline = Math.min(room.deadline, now() + T.awayMs);
    presence(room); persist(room);
  }
  // timers: call every second or so
  async function tick() {
    const t = now();
    for (const room of Array.from(live.values())) {
      if (room.phase === 'lobby') {
        for (let i = room.seats.length - 1; i >= 0; i--) { const s = room.seats[i]; if (!s.conn && t - s.lastSeen > T.lobbyGraceMs) removeSeat(room, i); }
        continue;
      }
      if (room.phase === 'play' && room.deadline && t >= room.deadline) await applyAndBroadcast(room, autoInput(room.state, room.code), true);
      const anyone = room.seats.some(s => s.conn), last = Math.max.apply(null, room.seats.map(s => s.lastSeen || 0).concat(room.updatedAt || 0));
      if ((!anyone || room.phase === 'over') && t - last > T.idleMs) {
        live.delete(room.code);
        if (room.phase === 'over') chain = chain.then(() => store.deleteRoom(GAME, room.code)).catch(() => {});
      }
    }
  }
  async function handle(conn, m) {
    if (!m || typeof m !== 'object') return;
    try {
      switch (m.t) {
        case 'create': return await create(conn, m);
        case 'join': return await join(conn, m);
        case 'resume': return await resume(conn, m);
        case 'start': return await start(conn, m);
        case 'shot': return await shot(conn, m);
        case 'leave': return leave(conn);
        case 'ping': return send(conn, { t: 'pong' });
        default: return err(conn, 'bad', 'Unknown message.');
      }
    } catch (e) { console.error('room error', e); err(conn, 'server', 'Server error.'); }
  }
  return { handle, create, join, resume, start, shot, leave, disconnect, tick, flush: () => chain, live, T, view, getRoom, stats: () => ({ rooms: live.size, players: Array.from(live.values()).reduce((a, r) => a + r.seats.filter(s => s.conn).length, 0) }) };
}
module.exports = { createRooms, GAME, MAX_PLAYERS };
