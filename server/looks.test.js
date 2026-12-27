// node server/looks.test.js - golfer looks: save, share in games (live, resumed, rematch), boards, removal, bad input. DATABASE_URL set = also Postgres.
'use strict';
const { startServer } = require('./server'), { makeStore } = require('./store'), Net = require('../net.js'), WebSocket = require('ws');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok  ', m); } else { fail++; console.log('FAIL', m); } }, w = ms => new Promise(r => setTimeout(r, ms));
// a minimal JPEG header (SOI, SOF0 with the size, padding)
const jpg = (W, H, n) => { const b = Buffer.alloc(n || 400, 0x20); Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, H >> 8, H & 255, W >> 8, W & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda]).copy(b); return b.toString('base64'); };
(async () => {
  const store = makeStore(process.env.TEST_DB || ''), O = 'https://rio-showdown.onrender.com', srv = await startServer({ port: 0, env: { ALLOWED_ORIGINS: O, CASINO_KEY: 'k1' }, store }), B = 'http://127.0.0.1:' + srv.port;
  const post = async (p, b, h) => { const r = await fetch(B + p, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h), body: JSON.stringify(b) }); return Object.assign({ status: r.status }, await r.json()); }, get = async p => { const r = await fetch(B + p); return Object.assign({ status: r.status }, await r.json()); };
  const up = async name => { const j = await post('/casino/join', { name }); await post('/casino/profile', { t: j.t, app: 'golf', profile: { v: 1, name, color: '#ffffff', at: Date.now() } }); return j.t; };
  const LOOK = { v: 1, skin: [120, 80, 60], hair: [10, 10, 10], hairStyle: 'short', cap: false, glasses: true, beard: .5, beardLen: 7, beardAdd: 'x', build: .7, shape: [.1, -.2, 99, 'x'], evil: '<b>' }, face = jpg(512, 512, 40e3), pic = jpg(128, 128, 9e3);
  const S = await up('Steve'), R = await up('Rick');
  ok((await get('/golf/look/mine?t=' + S)).id === null, 'nothing yet'); ok((await post('/golf/look', { t: 'nope', look: LOOK, face, pic })).status === 404, 'must be signed in');
  for (const [n, b] of [['not a picture', { face: Buffer.from('<svg onload=1>'.repeat(20)).toString('base64') }], ['too big', { face: jpg(512, 512, 70e3) }], ['too many pixels', { face: jpg(4000, 4000) }], ['no picture', { pic: null }], ['no look', { look: null }]]) ok((await post('/golf/look', Object.assign({ t: S, look: LOOK, face, pic }, b))).status === 400, 'refused: ' + n);
  const a1 = await post('/golf/look', { t: S, look: LOOK, face, pic }); ok(a1.ok && /^[0-9a-f]{24}$/.test(a1.id), 'saved');
  const g1 = await get('/golf/look/' + a1.id); ok(g1.look.build === .7 && g1.look.cap === false && g1.look.shape.join() === '0.1,-0.2,3,0' && !('evil' in g1.look) && g1.look.beardLen === 1 && !('beardAdd' in g1.look), 'the numbers are cleaned: ' + JSON.stringify(g1.look));
  const im = await fetch(B + '/golf/look/' + a1.id + '/face.jpg', { headers: { origin: O } }); ok(im.headers.get('content-type') === 'image/jpeg' && im.headers.get('access-control-allow-origin') === '*' && (await im.arrayBuffer()).byteLength === 40e3, 'the face picture comes back whole, readable by the game'); ok((await fetch(B + '/golf/look/' + a1.id + '/pic.jpg')).status === 200, 'small picture');
  ok((await fetch(B + '/golf/look', { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' })).status === 403, 'other sites cannot post');
  const ppl = await post('/golf/people', { t: R }); ok(ppl.people.length >= 1 && ppl.people.find(p => p.name === 'Steve').look === a1.id, 'invite list has the picture');
  // games: seats tied to the account by the sign-in, private
  class C extends WebSocket { constructor(u) { super(u, { origin: O }); } } const conn = () => new Promise((res, rej) => { const c = new C('ws://127.0.0.1:' + srv.port + '/golf/ws'); c.got = []; c.on('message', d => c.got.push(JSON.parse(d))); c.on('open', () => res(c)); c.on('error', rej); c.tx = m => c.send(JSON.stringify(m)); c.last = t => c.got.filter(m => m.t === t).pop(); });
  const c1 = await conn(), c2 = await conn(); c1.tx({ t: 'create', name: 'Steve', pt: S, mode: 'anytime' }); await w(150); const J = c1.last('joined'); c2.tx({ t: 'join', code: J.code, name: 'Rick' }); await w(150); const J2 = c2.last('joined');
  const seen = c => c.last('room').room.players.map(p => p.look); ok(seen(c2)[0] === a1.id && seen(c2)[1] === null, "Rick sees Steve's golfer; Rick has none"); ok(!JSON.stringify(c1.got.concat(c2.got)).includes('"pid"') && !JSON.stringify(c2.got).includes(S), 'accounts and sign-ins are never sent out');
  c1.tx({ t: 'start', opts: { course: 'ranch18' } }); await w(200); ok(c2.last('start').room.players[0].look === a1.id && !JSON.stringify(c2.last('start').o).includes('look'), 'in the running game, outside the match itself');
  const r1 = await post('/golf/look', { t: R, look: LOOK, face, pic }); await w(50); ok(seen(c1)[1] === null, 'Rick saved a photo; this seat never signed in');
  c2.close(); await w(50); const c3 = await conn(); c3.tx({ t: 'resume', code: J.code, token: J2.token, pt: R }); await w(200); ok(seen(c1)[1] === r1.id, 'Rick comes back signed in: his golfer appears mid-game');
  const a2 = await post('/golf/look', { t: S, look: LOOK, face, pic }); await w(80); ok(a2.id !== a1.id && seen(c3)[0] === a2.id, 'a new photo shows up in the running game'); ok((await fetch(B + '/golf/look/' + a1.id + '/pic.jpg')).status === 404, 'the old one is gone');
  c1.tx({ t: 'status', id: 1, games: [{ code: J.code, token: J.token }] }); await w(100); ok(c1.last('status').games[0].players[1].look === r1.id, 'My Games has the pictures');
  await srv.rooms.flush(); ok((await store.getRoom('golf', J.code)).seats[1].pid != null, 'kept with the saved game'); srv.rooms.live.delete(J.code); const c4 = await conn(); c4.tx({ t: 'resume', code: J.code, token: J.token }); await w(200); ok((c4.last('room') || c4.last('sync')).room.players[0].look === a2.id, 'after a server restart too, without signing in again');
  // boards
  const mk = (i, n, pid) => ({ course: 'ranch18', name: n, name_key: n.toLowerCase(), strokes: 80 + i, to_par: 8 + i, mode: 'online', rkey: 'room:' + J.code + ':' + J.code + '-aa:' + i, pid });
  await store.boardAdd('golf', [mk(0, 'Steve', null), mk(1, 'Rick', null)]); let bd = await get('/golf/board?c=ranch18'); ok(bd.top.length === 2 && bd.top[0].look === null, 'an old round has no picture yet');
  await post('/casino/profile', { t: S, app: 'golf', profile: { v: 1, name: 'Steve', games: [{ code: J.code, token: J.token }] } }); const a3 = await post('/golf/look', { t: S, look: LOOK, face, pic }); await w(100); bd = await get('/golf/board?c=ranch18'); ok(bd.top[0].look === a3.id && bd.top[1].look === null, 'saving a photo puts it on his own old rounds only'); ok(!JSON.stringify(bd).includes('pid'), 'no account numbers on the board');
  ok((await get('/golf/records')).records.ranch18.look === a3.id, 'course record picture');
  // removal
  ok((await post('/golf/look/remove', { id: r1.id }, { 'x-casino-key': 'bad' })).status === 403, 'owner key checked'); await post('/golf/look/remove', { id: r1.id }, { 'x-casino-key': 'k1' }); await w(50); ok(seen(c4)[1] === null, 'the owner can take a picture down');
  await post('/golf/look/remove', { t: S }); await w(50); ok(seen(c4)[0] === null && (await get('/golf/records')).records.ranch18.look === null && (await fetch(B + '/golf/look/' + a3.id + '/face.jpg')).status === 404, 'REMOVE PHOTO: gone from the game, the board and the server');
  [c1, c3, c4].forEach(c => c.close()); await srv.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
