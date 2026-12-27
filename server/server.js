// Games server (shared by Steve's games; Lone Star Links golf is the first). One Node process:
//   GET /healthz          -> {ok, store, rooms, players}
//   WS  /golf/ws          -> golf rooms (see rooms.js for the messages)
//   WS  /siege/ws         -> Gulf Siege rooms: same rooms code, engine siege-engine.js (Dec 19 2026)
// Env: PORT, DATABASE_URL (Postgres; in-memory when unset), ALLOWED_ORIGINS (comma list of site origins allowed to
// connect, e.g. https://rio-showdown.onrender.com ; unset = allow all, for local runs only), GOLF_ENGINE (path to golf.js),
// VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY + VAPID_SUBJECT (Web Push turn alerts; push is off when any is missing).
//   GET /golf/records, GET /golf/board?c=<course>, POST /golf/board -> course records + top 10 (see golf-board.js)
//   GET /push/key -> {key}  (the VAPID public key, or null when push is off)
//   /casino/*  -> Stampede Gold play-money slot (see casino.js); CASINO_KEY = admin key for My Apps
'use strict';
const http = require('http'), path = require('path');
const { WebSocketServer } = require('ws');
const { makeStore } = require('./store');
const { createRooms } = require('./rooms');
const { createCasino } = require('./casino');
const { createBoard } = require('./golf-board');

function loadEngine() {
  const p = process.env.GOLF_ENGINE || path.join(__dirname, '..', 'golf.js');
  return { Golf: require(p), Net: require(path.join(path.dirname(p), 'net.js')), enginePath: p };
}

async function startServer(o) {
  o = o || {};
  const env = Object.assign({}, process.env, o.env || {});
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
  const okOrigin = (origin) => !allowed.length || (origin && allowed.includes(origin.replace(/\/+$/, '')));
  const store = o.store || makeStore(env.DATABASE_URL);
  await store.init();
  const { Golf, Net, enginePath } = loadEngine();
  const board = createBoard({ store, Golf, enginePath }); // course records + top 10 (Dec 20 2026)
  // Web Push: only when all three VAPID vars are set. o.pushSend (tests) overrides the real sender.
  let pushKey = null, pushSend = o.pushSend || null;
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT) {
    pushKey = env.VAPID_PUBLIC_KEY;
    if (!pushSend) { const webpush = require('web-push'); webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
      pushSend = (sub, payload) => webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 3 * 24 * 3600, urgency: 'normal', timeout: 8000 }); }
  } else if (!pushSend && store.kind === 'postgres') {
    // No VAPID settings: the server makes its own key pair once and keeps it in the database (games_config 'vapid'),
    // so no secret has to be typed into Render and the keys never change between deploys.
    try {
      const webpush = require('web-push');
      let k = await store.getConfig('vapid');
      if (!k || !k.publicKey || !k.privateKey) k = await store.setConfigOnce('vapid', webpush.generateVAPIDKeys());
      webpush.setVapidDetails(env.VAPID_SUBJECT || (allowed[0] || 'https://rio-showdown.onrender.com'), k.publicKey, k.privateKey);
      pushKey = k.publicKey;
      pushSend = (sub, payload) => webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 3 * 24 * 3600, urgency: 'normal', timeout: 8000 });
    } catch (e) { console.error('push off:', e.message); pushKey = null; pushSend = null; }
  } else pushSend = o.pushSend || null;
  const rooms = createRooms(Object.assign({ Golf, Net, store, pushSend, log: env.DATABASE_URL ? t => console.log(t) : null, onOver: room => board.addOnline(room) }, o.rooms || {}));
  const siege = createRooms(Object.assign({ engine: require('./siege-engine'), Net, store, pushSend }, o.rooms || {}));
  let looks = null;
  const byPath = { '/golf/ws': rooms, '/siege/ws': siege };
  // Stampede Gold (play-money slot): own tables; admin key CASINO_KEY (My Apps holds it as APP_SECRET_CASINO)
  const casino = createCasino({ url: env.DATABASE_URL, key: env.CASINO_KEY || '', rng: o.casinoRng, env, fetch: o.fetch, skipTagCheck: o.skipTagCheck, store, pushSend });
  await casino.init();
  looks = require('./looks').createLooks({ db: casino.people, store, key: env.CASINO_KEY || '' }); rooms.setLooks(looks); board.setLooks(looks); // each player's golfer (Dec 27 2026)
  const people = require('./people').createPeople({ db: casino.people, store, looks, peek: code => rooms.peekRoom(code) }); rooms.setPeople(people); // invite anyone with a golf profile (Dec 25 2026)

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && okOrigin(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'content-type, x-casino-key' }); return res.end(); }
    const u = req.url.split('?')[0];
    if (u.startsWith('/casino/')) { if (origin && !okOrigin(origin) && !req.headers['x-casino-key']) { res.writeHead(403); return res.end(); } return void await casino.handle(req, res, u); }
    if (u === '/healthz' || u === '/') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(Object.assign({ ok: true, store: store.kind, push: !!pushKey }, rooms.stats(), { siege: siege.stats() }))); }
    if (u === '/golf/board' || u === '/golf/records') { if (req.method === 'POST' && origin && !okOrigin(origin)) { res.writeHead(403); return res.end(); } return void await board.handle(req, res, u, new URL(req.url, 'http://x').searchParams); }
    if (looks.owns(u)) { if (req.method !== 'GET' && origin && !okOrigin(origin)) { res.writeHead(403); return res.end(); } return void await looks.handle(req, res, u); }
    if (people.PATHS.includes(u)) { if (origin && !okOrigin(origin)) { res.writeHead(403); return res.end(); } return void await people.handle(req, res, u); }
    if (u === '/push/key') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify({ key: pushKey })); }
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found');
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    const u = req.url.split('?')[0];
    const R = byPath[u];
    if (!R || !okOrigin(req.headers.origin)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, ws => { ws.rooms = R; wss.emit('connection', ws, req); });
  });
  wss.on('connection', (ws) => {
    const conn = { send: (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }, ws,
      // is this screen really there right now? (a phone that slept keeps a dead socket for up to a minute)
      alive: (ms) => new Promise(res => { if (ws.readyState !== 1) return res(false); let done = false; const fin = v => { if (done) return; done = true; ws.off('pong', on); clearTimeout(t); res(v); }; const on = () => fin(true); ws.on('pong', on); const t = setTimeout(() => fin(false), ms || 2500); try { ws.ping(); } catch (e) { fin(false); } }) };
    let n = 0, t0 = Date.now();
    ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (data) => {
      if (Date.now() - t0 > 10e3) { t0 = Date.now(); n = 0; } if (++n > 200) return; // crude flood guard
      let m; try { m = JSON.parse(data); } catch (e) { return; }
      ws.rooms.handle(conn, m);
    });
    ws.on('error', () => {}); // a bad or oversized frame closes that one phone; without a listener it took the whole server down
    ws.on('close', () => ws.rooms.disconnect(conn));
  });
  const beat = setInterval(() => wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; try { ws.ping(); } catch (e) {} }), 30e3);
  const timer = setInterval(() => { rooms.tick().catch(e => console.error('tick', e)); siege.tick().catch(e => console.error('tick siege', e)); }, o.tickMs || 1000);
  const sweep = setInterval(() => store.cleanup().catch(e => console.error('cleanup', e.message)), 60 * 60e3);
  store.cleanup().catch(() => {});
  await new Promise(r => server.listen(o.port != null ? o.port : (+env.PORT || 10000), r));
  const port = server.address().port;
  return {
    port, rooms, siege, store, server, pushKey, board,
    async close() { clearInterval(beat); clearInterval(timer); clearInterval(sweep); wss.clients.forEach(c => c.terminate()); await new Promise(r => server.close(r)); await rooms.flush(); await siege.flush(); board.close(); await store.close(); }
  };
}

if (require.main === module) {
  startServer().then(s => { process.once('SIGTERM', () => { console.log('stopping: saving games'); Promise.race([s.close().catch(e => console.error('close', e.message)), new Promise(r => setTimeout(r, 8000))]).then(() => process.exit(0)); }); /* a deploy: drop the phones (they reconnect to the new server) and finish every save */ console.log('games server on :' + s.port + ' store=' + s.store.kind + ' origins=' + (process.env.ALLOWED_ORIGINS || '(any)')); }, e => { console.error(e); process.exit(1); });
}
module.exports = { startServer };
