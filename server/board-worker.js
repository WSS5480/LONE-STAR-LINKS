// Replays a finished golf round off the main thread (Dec 20 2026, course records + top 10): the server only trusts a solo or
// Pass & Play score it can rebuild itself from the match options and the shot list, with the same engine the online rooms use.
'use strict';
const { parentPort, workerData } = require('worker_threads');
const G = require(workerData.engine);
const { cleanGolf } = require('./rooms');
parentPort.on('message', ({ id, o, log }) => {
  try {
    let s = G.newMatch(o);
    for (let i = 0; i < log.length; i++) {
      if (s.over) return parentPort.postMessage({ id, ok: false, why: 'extra shots' });
      const inp = log[i], c = cleanGolf(G, s, inp);
      if (!c || c.seed !== inp.seed || (inp.p != null && +inp.p !== s.turn)) return parentPort.postMessage({ id, ok: false, why: 'bad shot ' + i });
      s = G.applyShot(s, c).state;
    }
    if (!s.over) return parentPort.postMessage({ id, ok: false, why: 'round not finished' });
    parentPort.postMessage({ id, ok: true, state: { seed: s.seed, holes: s.holes, cid: s.cid, opts: s.opts, players: s.players, scores: s.scores, over: s.over } });
  } catch (e) { parentPort.postMessage({ id, ok: false, why: 'replay failed' }); }
});
