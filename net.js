// Lone Star Links — online seam. Transports: loopback (tests, in-memory) and ws (the real one: WebSocket to the games server in server/).
// Every transport has the same shape, so the game never knows which one it talks to:
//   join(code, me) -> Promise      leave()
//   sendShot(input) -> Promise      onShot(fn({from, input}))
//   onPresence(fn([members]))       id
// A match is the ordered list of shot inputs; every phone runs Golf.applyShot on the same list and reaches the same state.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Net = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var root = typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : {};
  var nid = 0;
  // in-memory hub: lets tests (and a two-tab demo later) run two "phones" in one process
  function loopHub() { return { rooms: {} }; }
  function loopback(hub) {
    var me = { id: 'p' + (++nid), room: null, info: null, shotFns: [], presFns: [] };
    function members(code) { var r = hub.rooms[code]; return r ? Array.from(r).map(function (t) { return { id: t.id, info: t.info }; }) : []; }
    function presence(code) { var r = hub.rooms[code]; if (!r) return; var m = members(code); r.forEach(function (t) { t.presFns.forEach(function (f) { f(m); }); }); }
    var api = {
      get id() { return me.id; },
      join: function (code, info) { me.room = code; me.info = info || {}; (hub.rooms[code] = hub.rooms[code] || new Set()).add(api); presence(code); return Promise.resolve(members(code)); },
      leave: function () { var r = hub.rooms[me.room]; if (r) { r.delete(api); presence(me.room); } me.room = null; },
      sendShot: function (input) { var r = hub.rooms[me.room]; if (!r) return Promise.reject(new Error('not in a room')); var msg = { from: me.id, input: JSON.parse(JSON.stringify(input)) }; r.forEach(function (t) { if (t !== api) t.shotFns.forEach(function (f) { f(msg); }); }); return Promise.resolve(); },
      onShot: function (fn) { me.shotFns.push(fn); }, onPresence: function (fn) { me.presFns.push(fn); },
      shotFns: me.shotFns, presFns: me.presFns, get info() { return me.info; }
    };
    return api;
  }
  // ghost: replays another player's recorded inputs live (delay ms between shots) through the same onShot interface
  function ghost(inputs, o) {
    o = o || {}; var fns = [], stop = false;
    return {
      onShot: function (fn) { fns.push(fn); },
      stop: function () { stop = true; },
      run: function () {
        var i = 0;
        return new Promise(function (done) {
          (function next() { if (stop || i >= inputs.length) return done(); var msg = { from: 'ghost', input: inputs[i++] }; fns.forEach(function (f) { f(msg); }); if (o.delay) setTimeout(next, o.delay); else Promise.resolve().then(next); })();
        });
      }
    };
  }
  // glue: applies my shots locally then sends them; applies incoming shots in order. getS/setS hold the match state.
  function matchSync(transport, getS, setS, Golf) {
    Golf = Golf || (typeof require === 'function' ? require('./golf.js') : root.Golf);
    transport.onShot(function (m) { var r = Golf.applyShot(getS(), m.input); setS(r.state); });
    return { play: function (input) { var s = getS(); input = Object.assign({ p: s.turn }, input); var r = Golf.applyShot(s, input); setS(r.state); return transport.sendShot(input).then(function () { return r; }); } };
  }
  function roomCode(r, n) { var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = ''; for (var i = 0; i < (n || 5); i++) s += A[Math.floor((r ? r() : Math.random()) * A.length)]; return s; }

  // ------------------------------------------------------------ the real transport: WebSocket to the games server
  // THE ONE CONFIG CONSTANT: the games server's address (separate origin from the static site). Empty = online is off.
  // A page can override it with window.LSL_SERVER; ?server=ws://localhost:PORT works for local tests (localhost only).
  var SERVER = 'https://games-server-g12o.onrender.com';
  function serverUrl() {
    try { var q = new URLSearchParams(root.location.search).get('server'); if (q && /^(wss?|https?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(q)) return q; } catch (e) {}
    if (root && typeof root.LSL_SERVER === 'string') return root.LSL_SERVER;
    return SERVER;
  }
  function wsUrl(base, game) { return String(base).replace(/\/+$/, '').replace(/^http/, 'ws') + '/' + (game || 'golf') + '/ws'; }
  // ws(base, {game, timeout, WebSocket}) -> transport with the same join/leave/sendShot/onShot/onPresence shape, plus
  // create(me), resume(code, token), start(opts), onRoom/onStart/onSync/onError/onStatus, info {code, seat, token}.
  // Drops reconnect by themselves (resume with the seat token) and the server answers with a full sync.
  function ws(base, o) {
    o = o || {}; var WS = o.WebSocket || (root && root.WebSocket) || (typeof WebSocket !== 'undefined' ? WebSocket : null), url = wsUrl(base, o.game);
    var sock = null, closed = false, wait = null, tries = 0, pingT = null, calls = {}, callN = 0, leftFn = null, H = { shot: [], presence: [], room: [], start: [], sync: [], error: [], status: [], cancelled: [], rematch: [] };
    var info = { code: null, seat: null, token: null, room: null }, lastRx = Date.now(), probe = null;
    // a phone that was in the background (or lost signal) can hold a socket that looks open but is dead: nothing arrives and nothing it sends
    // gets through. Drop it ourselves and reconnect + resume (the server answers with a full sync) instead of waiting for TCP to give up.
    function stale() { var s = sock; if (!s) return; sock = null; clearInterval(pingT); try { s.close(); } catch (e) {} tries = 0; lost(); }
    function check(ms) { if (!sock || probe) return; var at = Date.now(), half = (ms || 4000); tx({ t: 'ping' }); probe = setTimeout(function () { if (lastRx >= at || !sock) { probe = null; return; } tx({ t: 'ping' }); probe = setTimeout(function () { probe = null; if (lastRx < at) stale(); }, half * 0.75); }, half); } // a slow answer isn't a dead line: ask twice
    if (root && root.document && root.document.addEventListener) root.document.addEventListener('visibilitychange', function () { if (!root.document.hidden) { check(3000); hurry(); } });
    if (root && root.addEventListener) root.addEventListener('online', function () { check(3000); hurry(); });
    // MY LAST SHOT (Dec 25 2026, Steve: "having to shot same shots after Rick goes"): kept until the next one, on the phone too, so it can go
    // again if it never reached the server (dead signal, app closed, server restart). The server takes shot n once, so a repeat is harmless.
    var OUT = 'lsl-out-' + (o.game || 'golf'), outs = [], outT = null, seed = null, seated = false; // unsent shots, every game, oldest first
    try { var o0 = JSON.parse(root.localStorage.getItem(OUT) || '[]'); outs = Array.isArray(o0) ? o0 : o0 ? [o0] : []; } catch (e) {}
    function saveOuts() { try { root.localStorage.setItem(OUT, JSON.stringify(outs.slice(-40))); } catch (e) {} }
    function mine() { return outs.filter(function (x) { return x.code === info.code && x.seed === seed; }).sort(function (a, b) { return a.n - b.n; }); }
    function sendOuts() { var r = false; mine().forEach(function (x) { r = tx({ t: 'shot', n: x.n, input: x.input }); }); return r; }
    // settled up to here; if the server played one of them differently (the clock hit it), what I hit after it was from the wrong spot: drop those too
    function settle(upTo, st) { var k = outs.length, L = st && st.log; if (L && mine().some(function (x) { return x.n < upTo && L[x.n] && x.input && L[x.n].seed !== x.input.seed; })) upTo = 1e9; outs = outs.filter(function (x) { return !(x.code === info.code && (x.seed !== seed || x.n < upTo)); }); if (outs.length !== k) saveOuts(); if (!mine().length) clearTimeout(outT); }
    function arm() { clearTimeout(outT); outT = setTimeout(function () { if (closed || !mine().length) return; if (sock) { sendOuts(); check(4000); } arm(); }, 5000); if (outT && outT.unref) outT.unref(); }
    function resend(m) { var st = m.state; if (!st) return; settle(st.shotNo, st); var q = mine(); if (!q.length || m.room.phase !== 'play' || q[0].n !== st.shotNo || st.turn !== info.seat) return; m.pending = true; sendOuts(); arm(); }
    function emit(k, v) { H[k].forEach(function (f) { try { f(v); } catch (e) { console.error(e); } }); }
    // Dec 25 2026 (Rick, "glitching": the turn alert opened his game twice in a second): one line at a time. gen = closed since; a line that opens
    // after close() is dropped (it used to come back to life and fight for the seat), two asks share one, and an old line's messages are ignored.
    var gen = 0, opening = null;
    // Dec 26 2026 (Steve: "Reconnecting a lot"): on a weak signal one try at a time, 8 s each with growing waits, turned a short drop into 44 s away.
    // Now several tries overlap (a new one every 2.5 s, the slow ones keep going), the first to get through wins and the rest are closed.
    var kick = null, offAt = 0, offN = 0;
    function open(ms) {
      if (opening) return opening; var g = gen;
      var p = opening = new Promise(function (ok, bad) {
        var done = false, set = [], every = null, to = null;
        function drop(x) { x.onopen = x.onclose = x.onerror = x.onmessage = null; try { if (x.on && x.readyState === 0) x.on('error', function () {}); x.close(); } catch (e) {} }
        function end(win, err) { if (done) return; done = true; clearTimeout(to); clearInterval(every); kick = null; set.forEach(function (x) { if (x !== win) drop(x); }); set = []; if (win) ok(); else bad(err); }
        function live(s) {
          sock = s; seated = false; tries = 0; lastRx = Date.now(); clearInterval(pingT); pingT = setInterval(function () { if (Date.now() - lastRx > 55000) return stale(); tx({ t: 'ping' }); }, 25000);
          s.onmessage = function (e) { if (sock !== s) return; lastRx = Date.now(); var m; try { m = JSON.parse(e.data); } catch (x) { return; } rx(m); };
          s.onclose = function () { if (sock === s) { sock = null; clearInterval(pingT); lost(); } };
        }
        function attempt() {
          if (done) return; if (g !== gen) return end(null, new Error('closed')); offN++; if (set.length >= 4) { var x0 = set.shift(); drop(x0); } // the oldest (10 s) makes room
          var s; try { s = new WS(url); } catch (e) { return end(null, e); } set.push(s);
          s.onopen = function () { if (done) return; if (g !== gen) return end(null, new Error('closed')); live(s); end(s); };
          s.onerror = s.onclose = function () { if (done) return; s.onerror = s.onclose = null; set = set.filter(function (x) { return x !== s; }); if (!ms && !set.length) end(null, new Error('unreachable')); };
        }
        to = setTimeout(function () { end(null, new Error('timeout')); }, ms || o.timeout || 8000);
        every = setInterval(attempt, 2500); kick = attempt; attempt();
      });
      var fin = function () { if (opening === p) opening = null; }; p.then(fin, fin); return p;
    }
    function lost() { if (closed || !info.token) return; if (!offAt) { offAt = Date.now(); offN = 0; } emit('status', 'reconnecting'); reconnect(); }
    function reconnect() {
      if (closed || sock || opening) return;
      open(25000).then(function () { var s = sock; tx(withPt({ t: 'resume', code: info.code, token: info.token })); setTimeout(function () { if (sock === s && s && !seated && !closed) stale(); }, 7000); }, // through, but no answer: try again
        function () { if (!closed) setTimeout(reconnect, Math.min(4000, 500 * Math.pow(2, tries++))); });
    }
    function hurry() { if (closed || sock || !info.token) return; tries = 0; if (kick) kick(); else reconnect(); } // signal back, app back, or a tap on "Reconnecting"
    // the signed-in profile's token (Net.pt, set by the lobby): the server ties this seat to the account, whose golfer then shows in the room (Dec 27 2026)
    function withPt(m, me) { var t = null; try { t = (me && me.pt) || (API.pt && API.pt()); } catch (e) {} if (t) m.pt = t; return m; }
    function tx(m) { if (sock && sock.readyState === 1) { sock.send(JSON.stringify(m)); return true; } return false; }
    function rx(m) {
      if (m.room) { info.room = m.room; }
      if (m.state) seed = m.state.seed || null;
      if (m.t === 'shot') settle(m.n + 1, m.state);
      if (m.t === 'joined') { seated = true; if (offAt) { var sec = Math.round((Date.now() - offAt) / 1000), k = offN; offAt = 0; offN = 0; if (sec >= 2) setTimeout(function () { tx({ t: 'note', k: 'back online after ' + sec + 's, ' + k + ' tries' }); }, 50); } }
      if (m.t === 'error' && m.code === 'bad' && m.msg === 'Bad shot.') settle(1e9);
      if (m.t === 'error' && !seated && !wait && !closed && info.token && info.code && (m.code === 'server' || m.code === 'nope')) { var sk = sock; setTimeout(function () { if (sock === sk && !seated && !closed) tx(withPt({ t: 'resume', code: info.code, token: info.token })); }, 1500); }
      if (m.t === 'joined') { info.code = m.code; info.seat = m.seat; info.token = m.token; emit('status', 'online'); if (wait) { var w = wait; wait = null; w.ok(m); } emit('room', m.room); emit('presence', m.room.players); return; }
      if (m.t === 'error') { if (wait && m.code !== 'stale') { var w2 = wait; wait = null; w2.bad(Object.assign(new Error(m.msg), { code: m.code })); } if (m.code === 'gone' || m.code === 'replaced') info.token = null; emit('error', m); return; }
      if (m.t === 'room') { if (m.you != null) info.seat = m.you; emit('room', m.room); emit('presence', m.room.players); return; }
      if (m.t === 'start') { emit('start', m); emit('room', m.room); return; }
      if (m.t === 'shot') { emit('shot', { from: m.seat, input: m.input, n: m.n, state: m.state, auto: m.auto, room: m.room }); emit('room', m.room); return; }
      if (m.t === 'sync') { /* that shot is settled (the clock played it): stop sending mine again (Dec 25 2026: it went out every 5 s for a minute) */ resend(m); emit('sync', m); emit('room', m.room); return; }
      if (m.t === 'cancelled') { emit('room', m.room); emit('cancelled', m); return; }
      if ((m.t === 'status' || m.t === 'peek' || m.t === 'invited') && calls[m.id]) { var c = calls[m.id]; delete calls[m.id]; c(m); return; }
      if (m.t === 'rematch' || m.t === 'rematchInfo') { emit('rematch', m); return; } // PLAY AGAIN (Dec 19 2026): a new game with the same players is waiting / this lobby is a rematch
      if (m.t === 'left') { if (leftFn) { var lf = leftFn; leftFn = null; lf(); } return; }
    }
    function ask(m) {
      return (sock ? Promise.resolve() : open()).then(function () {
        return new Promise(function (ok, bad) { wait = { ok: ok, bad: bad }; tx(m); setTimeout(function () { if (wait && wait.ok === ok) { wait = null; bad(new Error('timeout')); } }, o.timeout || 8000); });
      });
    }
    var api = {
      url: url, info: info,
      get id() { return info.seat; },
      connect: function () { closed = false; return sock ? Promise.resolve() : open(); },
      create: function (me, opts) { closed = false; opts = opts || {}; return ask(withPt({ t: 'create', name: me && me.name, color: me && me.color, title: opts.title, mode: opts.mode }, me)); },
      // request/reply by id: status(games=[{code, token}]) -> [{code, ok, title, phase, mode, players, turn, you, ...}], peek(code) -> {ok, title, phase, players}
      call: function (m) { return (sock ? Promise.resolve() : open()).then(function () { return new Promise(function (ok, bad) { var id = ++callN; m.id = id; calls[id] = ok; tx(m); setTimeout(function () { if (calls[id]) { delete calls[id]; bad(new Error('timeout')); } }, o.timeout || 8000); }); }); },
      status: function (games) { return api.call({ t: 'status', games: games }).then(function (m) { return m.games; }); },
      invite: function (refs) { return api.call({ t: 'invite', refs: refs }); }, // refs: [{code, token, seat}] of games we shared -> {ok, n: phones alerted}
      inviteTo: function (id, pt) { return api.call({ t: 'invite', to: id, pt: pt }); }, // a signed-up player, by account
      peek: function (code) { return api.call({ t: 'peek', code: code }); },
      pushSub: function (sub) { return tx({ t: 'push', sub: sub }); },
      // LEAVE GAME (gives up the seat) but keeps the socket for the other games
      leaveGame: function () { return new Promise(function (ok) { leftFn = ok; if (!tx({ t: 'leave' })) ok(); setTimeout(function () { if (leftFn === ok) { leftFn = null; ok(); } }, 3000); }).then(function () { info.code = null; info.seat = null; info.token = null; info.room = null; }); },
      join: function (code, me) { closed = false; if (!code) return api.create(me); return ask(withPt({ t: 'join', code: String(code).toUpperCase(), name: me && me.name, color: me && me.color }, me)); },
      resume: function (code, token) { closed = false; info.code = code; info.token = token; return ask(withPt({ t: 'resume', code: code, token: token })); },
      wager: function (w) { return tx(Object.assign({ t: 'wager' }, w)) ? Promise.resolve() : Promise.reject(new Error('offline')); },
      mode: function (m) { return tx({ t: 'mode', mode: m }) ? Promise.resolve() : Promise.reject(new Error('offline')); },
      cancel: function () { return tx({ t: 'cancel' }) ? Promise.resolve() : Promise.reject(new Error('offline')); },
      onCancelled: function (f) { H.cancelled.push(f); },
      rematch: function () { closed = false; return ask(withPt({ t: 'rematch' })); }, onRematch: function (f) { H.rematch.push(f); },
      reclaim: function (code, seat) { closed = false; return ask(withPt({ t: 'reclaim', code: String(code).toUpperCase(), seat: seat })); },
      start: function (opts) { return tx({ t: 'start', opts: opts || {} }) ? Promise.resolve() : Promise.reject(new Error('offline')); },
      sendShot: function (input) { var inp = Object.assign({}, input), n = inp.n; delete inp.n; outs.push({ code: info.code, seed: seed, n: n, input: inp }); saveOuts(); arm(); return tx({ t: 'shot', n: n, input: inp }) ? Promise.resolve() : Promise.reject(new Error('offline')); },
      // close the socket but KEEP the seat (the game stays in My Games; resume with the token later)
      unsent: function () { return mine().length > 0; }, // a shot of mine the server has not confirmed yet
      note: function (k) { return tx({ t: 'note', k: String(k).slice(0, 200) }); }, // to the pace log: left the app, came back, froze
      close: function () { closed = true; gen++; opening = null; clearTimeout(outT); clearInterval(pingT); var s = sock; sock = null; info.code = null; info.seat = null; if (s) try { s.close(); } catch (e) {} },
      leave: function () { closed = true; gen++; opening = null; clearTimeout(outT); tx({ t: 'leave' }); info.token = null; clearInterval(pingT); var s = sock; sock = null; if (s) try { s.close(); } catch (e) {} },
      onShot: function (f) { H.shot.push(f); }, onPresence: function (f) { H.presence.push(f); }, onRoom: function (f) { H.room.push(f); }, onStart: function (f) { H.start.push(f); },
      onSync: function (f) { H.sync.push(f); }, onError: function (f) { H.error.push(f); }, onStatus: function (f) { H.status.push(f); },
      hurry: hurry, get online() { return !!sock; }
    };
    return api;
  }
  var API = { pt: null, loopHub: loopHub, loopback: loopback, ghost: ghost, matchSync: matchSync, roomCode: roomCode, ws: ws, serverUrl: serverUrl, wsUrl: wsUrl, get SERVER() { return SERVER; } };
  return API;
});
