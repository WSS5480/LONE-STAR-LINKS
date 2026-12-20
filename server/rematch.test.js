// PLAY AGAIN (Dec 19 2026, Steve: "Play again is not recreating"): a finished game makes a new one with the same players, name, mode and course.
'use strict';
const path = require('path'); const N = require(path.join(__dirname, '..', 'net.js')), E = require('./siege-engine');
const { createRooms } = require('./rooms'), { memoryStore } = require('./store');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
function conn() { const c = { box: [], send(m) { c.box.push(JSON.parse(JSON.stringify(m))); } }; c.last = t => c.box.filter(m => !t || m.t === t).slice(-1)[0]; return c; }
(async () => {
  let t = 1e6; const store = memoryStore(), sent = []; const R = createRooms({ engine: E, Net: N, store, now: () => t, pushSend: async (s, p) => { sent.push(p); } });
  const a = conn(), b = conn(), c = conn();
  await R.create(a, { name: 'Steve', title: 'Double or nothing', mode: 'anytime' }); const code = a.last('joined').code;
  await R.join(b, { code, name: 'Rick' }); await R.join(c, { code, name: 'Sav' });
  const sub = ep => ({ endpoint: 'https://push.example/' + ep, keys: { p256dh: 'x' + ep, auth: 'y' + ep } }); await R.handle(c, { t: 'push', sub: sub('c') });
  const ctok = c.last('joined').token; R.disconnect(c); // Sav's phone is closed
  await R.handle(a, { t: 'rematch' }); ok(a.last('error') && a.last('error').code === 'nope', 'no play again before the game ends');
  await R.start(a, { opts: { lvl: 4 } }); let st = a.last('start').state;
  for (let k = 0; k < 40 && !st.over; k++) { const who = [a, b, null][st.turn]; if (!who) { await R.resume(c, { code, token: ctok }); }
    const cc = who || c; await R.shot(cc, { n: st.shotNo, input: { yaw: 0, pitch: 0, res: { castle: 5, kills: 3, hp: 100, won: true, snap: { h: [0], d: [0] } } } }); st = cc.last('shot').state; if (!who) R.disconnect(c); }
  ok(st.over, 'game over');
  await R.handle(b, { t: 'rematch' }); const jb = b.last('joined'); ok(jb && jb.code !== code && jb.room.phase === 'lobby' && jb.room.title === 'Double or nothing' && jb.room.mode === 'anytime', 'Rick taps PLAY AGAIN: new game, same name and mode');
  ok(jb.room.players.map(p => p.name).join(',') === 'Steve,Rick,Sav' && jb.room.host === 1, 'same players seated already; Rick hosts');
  const info = b.box.find(m => m.t === 'rematchInfo'); ok(info && info.opts && info.opts.lvl === 4 && info.prev === code, 'the new lobby carries the old settings (course / level)');
  const offer = a.last('rematch'); ok(offer && offer.code === jb.code && offer.token && offer.by === 'Rick', 'Steve (on the final card) is offered the new game');
  await R.flush(); ok(sent.some(p => p.kind === 'rematch' && /Rick wants to play again/.test(p.body)), 'Sav (phone closed) gets a phone alert');
  // Steve taps PLAY AGAIN too: joins the same new game, no second game
  await R.handle(a, { t: 'rematch' }); ok(a.last('joined').code === jb.code && a.last('joined').seat === 0, 'second PLAY AGAIN joins the same new game');
  // Sav opens the old game from My Games: told about the new one, and My Games lists it
  const c2 = conn(); await R.resume(c2, { code, token: ctok }); const o2 = c2.last('rematch'); ok(o2 && o2.code === jb.code && o2.token, 'opening the old game offers the new one');
  const s2 = conn(); await R.status(s2, { id: 1, games: [{ code, token: ctok }] }); ok(s2.last('status').games[0].next && s2.last('status').games[0].next.code === jb.code, 'My Games points to the new game');
  await R.resume(c2, { code: jb.code, token: o2.token }); ok(c2.last('joined').code === jb.code && c2.last('joined').seat === 2, 'Sav takes her seat in the new game');
  await R.start(b, { opts: { lvl: 4 } }); ok(b.last('start') && b.last('start').state.p.length === 3, 'the host starts the rematch');
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
