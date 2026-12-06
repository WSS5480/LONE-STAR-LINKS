// Lone Star Links — online seam. NO network calls yet: the manager picks the real transport (Supabase Realtime is likely).
// Every transport has the same shape, so the game never knows which one it talks to:
//   join(code, me) -> Promise      leave()
//   sendShot(input) -> Promise      onShot(fn({from, input}))
//   onPresence(fn([members]))       id
// A match is the ordered list of shot inputs; every phone runs Golf.applyShot on the same list and reaches the same state.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Net = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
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
  function roomCode(r) { var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = ''; for (var i = 0; i < 5; i++) s += A[Math.floor((r ? r() : Math.random()) * A.length)]; return s; }
  return { loopHub: loopHub, loopback: loopback, ghost: ghost, matchSync: matchSync, roomCode: roomCode };
});
