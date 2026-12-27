// Course records + top 10 for Lone Star Links (Dec 20 2026, Steve: "Add course record and top 10 to golf").
// Every finished FULL-course round (all of a course's holes, not practice) puts each named player on that course's board.
// Online rounds come straight from the rooms (the server played them). Solo and Pass & Play rounds are posted by the phone
// as {o, log} and the server replays every shot itself (board-worker.js) and uses ITS scores, so a made-up score can't get on.
// The board shows each player's best round on the course, best first; ties go to whoever shot it first. #1 is the course record.
//   GET  /golf/records          -> {records: {course: {name, strokes, toPar, at}}}
//   GET  /golf/board?c=<course> -> {course, name, par, holes, top: [{rank, name, strokes, toPar, mode, at}]}
//   POST /golf/board {o, log, names, mode} -> {ok, course, results: [{p, name, strokes, toPar, rank, record}], top}
'use strict';
const crypto = require('crypto'), path = require('path');
const { Worker } = require('worker_threads');
const GAME = 'golf', TOP = 10, GENERIC = /^(you|player ?\d*|guest)$/i;

function createBoard(cfg) {
  let looks = cfg.looks || null; const store = cfg.store, G = cfg.Golf, engine = cfg.enginePath, now = cfg.now || Date.now;
  const courseOf = s => s && s.opts && s.opts.course;
  const courseDef = k => (G.PCOURSES && Object.prototype.hasOwnProperty.call(G.PCOURSES, k) && G.PCOURSES[k]) || (Object.prototype.hasOwnProperty.call(G.MCOURSES, k) && G.MCOURSES[k]) || null;
  const isPutt = k => !!(G.PCOURSES && Object.prototype.hasOwnProperty.call(G.PCOURSES, k));
  const parOf = k => { const c = courseDef(k); return c.holes.reduce((a, i) => a + G.hole(i, isPutt(k) ? 'putt' : undefined).par, 0); };
  const boardable = k => { const c = courseDef(k); return !!c && !c.legacy; };
  const cleanName = n => String(n == null ? '' : n).replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  // the rows a finished round adds: one per named player who played every hole
  function rowsFrom(s, names, mode, rbase, skip) {
    const k = courseOf(s), c = courseDef(k); if (!c || c.legacy || !s.over || (s.opts && s.opts.practice)) return [];
    if (JSON.stringify(s.holes) !== JSON.stringify(c.holes)) return []; // a part-round (captures, custom hole lists) doesn't count
    const par = parOf(k), out = [];
    s.players.forEach((pl, i) => { if (skip && skip(i)) return; const name = cleanName((names && names[i]) || pl.name); if (!name || GENERIC.test(name)) return;
      const sc = s.scores[i]; if (!sc || sc.length !== c.holes.length || sc.some(v => v == null)) return;
      const strokes = sc.reduce((a, v) => a + v, 0);
      out.push({ p: i, course: k, name, name_key: name.toLowerCase(), strokes, to_par: strokes - par, mode, rkey: rbase + ':' + i }); });
    return out;
  }
  const shape = (top) => top.map((x, i) => ({ rank: i + 1, name: x.name, strokes: x.strokes, toPar: x.to_par, mode: x.mode, at: x.at, look: looks ? looks.of(x.pid) : null }));
  const pics = async L => { if (looks) await looks.load(L.map(x => x.pid)).catch(() => {}); };
  async function place(k, rows) { const top = await store.boardTop(GAME, k, TOP); await pics(top);
    return { top: shape(top), results: rows.map(r => { const i = top.findIndex(x => x.rkey === r.rkey); return { p: r.p, name: r.name, strokes: r.strokes, toPar: r.to_par, rank: i < 0 ? null : i + 1, record: i === 0 }; }) }; }
  // online: called by the golf rooms when a game ends (seats that left the game are not posted)
  async function addOnline(room) {
    const s = room.state; const rows = rowsFrom(s, null, 'online', 'room:' + room.code + ':' + s.seed, i => room.seats[i] && room.seats[i].left);
    rows.forEach(r => { const st = room.seats[r.p]; r.pid = st && st.pid != null ? st.pid : null; }); if (rows.length) await store.boardAdd(GAME, rows); return rows.length;
  }
  // ---- replays in a worker thread so a long round never stalls the live games
  let W = null, seq = 0; const wait = new Map();
  function worker() { if (W) return W; W = new Worker(path.join(__dirname, 'board-worker.js'), { workerData: { engine } });
    W.on('message', m => { const f = wait.get(m.id); if (f) { wait.delete(m.id); f(m); } });
    const dead = () => { W = null; for (const [id, f] of wait) { wait.delete(id); f({ ok: false, why: 'replay failed' }); } };
    W.on('error', dead); W.on('exit', dead); W.unref(); return W; }
  function replay(o, log) { return new Promise(res => { const id = ++seq, t = setTimeout(() => { if (wait.delete(id)) { res({ ok: false, why: 'too slow' }); try { W && W.terminate(); } catch (e) {} } }, cfg.replayMs || 30e3);
    wait.set(id, m => { clearTimeout(t); res(m); }); worker().postMessage({ id, o, log }); }); }
  const hits = new Map(); // ip -> [times]: 30 posts per 10 minutes
  function limited(ip) { const t = now(), a = (hits.get(ip) || []).filter(x => t - x < 600e3); if (a.length >= 30) return true; a.push(t); hits.set(ip, a); if (hits.size > 5000) hits.clear(); return false; }
  async function post(body, ip) {
    if (limited(ip)) return [429, { error: 'Too many scores at once — try again in a few minutes' }];
    const b = body || {}, o = b.o || {}, log = b.log;
    const k = String(o.course || ''); if (!boardable(k)) return [400, { error: 'That course has no board' }];
    if (o.holes != null || (o.opts && o.opts.practice)) return [400, { error: 'Only full rounds go on the board' }];
    if (!Array.isArray(o.players) || !o.players.length || o.players.length > 8) return [400, { error: 'Bad players' }];
    if (typeof o.seed !== 'string' || !/^[\w:.-]{1,40}$/.test(o.seed)) return [400, { error: 'Bad round' }];
    if (!Array.isArray(log) || !log.length || log.length > 8 * 18 * 12) return [400, { error: 'Bad round' }];
    const mo = { players: o.players.map(p => ({ name: cleanName(p && p.name) || 'Player', color: p && typeof p.color === 'string' ? p.color.slice(0, 16) : undefined })), seed: o.seed,
      opts: { skins: !!(o.opts && o.opts.skins), ctp: !(o.opts && o.opts.ctp === false) }, course: k };
    const r = await replay(mo, log); if (!r.ok) return [422, { error: "Couldn't check that round (" + r.why + ')' }];
    const names = Array.isArray(b.names) ? b.names.slice(0, 8) : null, mode = b.mode === 'pass' ? 'pass' : 'solo';
    const hash = crypto.createHash('sha1').update(o.seed + '|' + JSON.stringify(log)).digest('hex').slice(0, 24);
    const rows = rowsFrom(r.state, names, mode, 'r:' + hash);
    if (rows.length && looks && b.pt) { const me = await looks.me(b.pt).catch(() => null); if (me) { const mine = mode === 'solo' ? rows[0] : rows.find(r => r.name_key === me.name); if (mine) mine.pid = me.pid; } } // signed in: his own row carries his picture
    if (rows.length) await store.boardAdd(GAME, rows);
    const pl = await place(k, rows); return [200, Object.assign({ ok: true, course: k }, pl)];
  }
  async function handle(req, res, u, q) {
    const send = (code, j) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(j)); };
    try {
      if (u === '/golf/records' && req.method === 'GET') { const rec = await store.boardRecords(GAME), out = {}; await pics(Object.values(rec)); Object.keys(rec).forEach(k => { const x = rec[k]; out[k] = { name: x.name, strokes: x.strokes, toPar: x.to_par, at: x.at, look: looks ? looks.of(x.pid) : null }; }); return send(200, { records: out }); }
      if (u === '/golf/board' && req.method === 'GET') { const k = String(q.get('c') || ''); if (!boardable(k)) return send(404, { error: 'No such course' });
        const c = courseDef(k), top = await store.boardTop(GAME, k, TOP); await pics(top); return send(200, { course: k, name: c.name, par: parOf(k), holes: c.holes.length, top: shape(top) }); }
      if (u === '/golf/board' && req.method === 'POST') {
        let len = 0; const chunks = []; for await (const ch of req) { len += ch.length; if (len > 400e3) return send(413, { error: 'Too big' }); chunks.push(ch); }
        let body; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return send(400, { error: 'Bad request' }); }
        const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
        const [code, j] = await post(body, ip); return send(code, j); }
      send(404, { error: 'not found' });
    } catch (e) { console.error('golf board', e.message); send(500, { error: 'Server error' }); }
  }
  function close() { if (W) { try { W.terminate(); } catch (e) {} W = null; } }
  return { handle, setLooks: l => { looks = l; }, addOnline, rowsFrom, post, close };
}
module.exports = { createBoard };
