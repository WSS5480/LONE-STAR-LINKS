// node server/photo-e2e.js - a photo becomes the player's golfer through the real screens and the real server (Dec 27 2026). Run node build.js first.
// The people in tools/golfer/testfaces are made up (rendered), not real.
'use strict';
const path = require('path'), fs = require('fs');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const webpush = require('web-push');
const { startServer } = require('./server'), { memoryStore } = require('./store');
const ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots'); fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.wasm': 'application/wasm', '.data': 'application/octet-stream', '.binarypb': 'application/octet-stream', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const SITE = 'http://localhost:8765';
const LOG = []; let pass = 0, fail = 0; const T0 = Date.now(), ok = (c, m) => { if (c) { pass++; console.log('ok  ', m); } else { fail++; console.log('FAIL', m); } };

(async () => {
  if (!fs.existsSync(path.join(ROOT, 'lobby.js'))) throw new Error('run node build.js first');
  const vk = webpush.generateVAPIDKeys(), pushes = [];
  const srv = await startServer({ port: 0, rooms: { log: x => { LOG.push(x); } }, store: memoryStore(), pushSend: async (sub, p) => { pushes.push(p); },
    env: { ALLOWED_ORIGINS: SITE, VAPID_PUBLIC_KEY: vk.publicKey, VAPID_PRIVATE_KEY: vk.privateKey, VAPID_SUBJECT: 'mailto:test@example.com' } });
  const WS = 'ws://127.0.0.1:' + srv.port, Q = '&server=' + encodeURIComponent(WS);
  // headless Chromium reports notifications as 'denied'; a real phone starts at 'default' (never asked). Shim that for the test phones.
  const fresh = () => { try { Object.defineProperty(Notification, 'permission', { get: () => 'default' }); Notification.requestPermission = () => Promise.resolve('denied'); } catch (e) {} };
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests'] });
  async function phone(w, h, url, init) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true });
    await ctx.route(SITE + '/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u === '' || u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, decodeURIComponent(u)); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: 'nf' }); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } }); });
    if (init) await ctx.addInitScript(init);
    const p = await ctx.newPage(); p.errs = []; p.W = w;
    p.on('pageerror', e => { if (!/localStorage. property/.test(e.message)) p.errs.push(e.message); }); p.on('console', m => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) p.errs.push(m.text()); });
    await go(p, url); await p.evaluate(() => window.__golf.advance(1, 33, true)); return p;
  }
  async function go(p, url) { await p.goto('about:blank'); await p.goto(url, { timeout: 120000, waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__golf && window.__golf.mode() !== 'boot', null, { timeout: 90000 }); }


  const w = ms => new Promise(r => setTimeout(r, ms)), HB = 'http://127.0.0.1:' + srv.port, FACE = n => path.join(__dirname, '..', 'tools', 'golfer', 'testfaces', n + '.jpg');
  const post = async (u, x) => (await fetch(HB + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(x) })).json();
  const signup = async name => { const j = await post('/casino/join', { name }); await post('/casino/profile', { t: j.t, app: 'golf', profile: { v: 1, name, color: '#ffffff', at: Date.now() } }); return j.t; };
  const tS = await signup('Steve'), tR = await signup('Rick'); const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'lobby.js'), 'utf8'), KEY = (src.match(/PT = '([^']+)'/) || [])[1]; if (!KEY) throw new Error('profile key?');
  const init = (n, t) => `if(!localStorage.getItem('seeded')){localStorage.setItem('seeded','1');localStorage.setItem('lsl-name','${n}');localStorage.setItem('${KEY}','${t}');}`;
  const url = SITE + '/golf/?nopractice' + Q, a = await phone(390, 844, url, init('Steve', tS));
  const click = (p, t) => p.evaluate(t => { const x = [...document.querySelectorAll('button')].find(b => b.textContent.trim().toUpperCase().startsWith(t) && b.offsetParent); if (!x) throw new Error('no button ' + t); x.click(); }, t), text = (p, q) => p.evaluate(q => (document.querySelector(q) || {}).textContent || '', q);
  const till = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 60000)) { if (await f().catch(() => 0)) return true; await w(250); } return false; }, saved = () => fetch(HB + '/golf/look/mine?t=' + tS).then(r => r.json());
  const open = async p => { await p.evaluate(() => document.getElementById('profBtn').click()); await w(300); await click(p, 'MY GOLFER'); await w(300); };
  await open(a); await click(a, 'ADD PHOTO'); ok(/Tick the box/.test(await text(a, '#lobby .msg')), 'the 18+ box has to be ticked first'); await a.evaluate(() => { document.querySelector('[data-a=ok]').checked = true; });
  const pick = async f => { await a.setInputFiles('[data-f=pick]', FACE(f)); await till(() => a.evaluate(() => !!(document.querySelector('#lobby [data-a=save]') || document.querySelector('#lobby [data-mg=home]')) && !document.querySelector('#lobby .spin')), 120000); };
  for (const f of ['dark', 'blur']) { await pick(f); const m = await text(a, '#lobby .msg'); console.log('   ' + f + ': ' + m); ok(m.length > 10 && (await saved()).id === null, f + ' photo: told what to do, nothing saved'); }
  await pick('ann'); ok(await a.evaluate(() => !!document.querySelector('#lobby [data-a=save]')), 'a good photo opens the golfer'); await till(() => a.evaluate(() => !document.querySelector('#lobby .mg .load'))); await click(a, 'SAVE'); await till(() => text(a, '#lobby .msg').then(t => /Saved/.test(t))); const L = await saved(); ok(/^[0-9a-f]{24}$/.test(L.id || ''), 'saved to the real server');
  await a.screenshot({ path: path.join(OUT, 'photo-saved.png') });
  // the round picture is the golfer, never the photo (Steve, Dec 27: "Make our avatar photo the one people see"): on saving, and golfers saved with a photo picture change over by themselves
  const picOf = async id => Buffer.from(await (await fetch(HB + '/golf/look/' + id + '/pic.jpg')).arrayBuffer()), faceOf = async id => Buffer.from(await (await fetch(HB + '/golf/look/' + id + '/face.jpg')).arrayBuffer());
  const green = b => a.evaluate(async u => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 128, 128); const d = x.getImageData(2, 6, 1, 1).data; return [i.width, d[0], d[1], d[2]]; }, 'data:image/jpeg;base64,' + b.toString('base64'));
  const pic1 = await picOf(L.id); fs.writeFileSync(path.join(OUT, 'pic-saved.jpg'), pic1); const sky = await green(pic1); ok(sky[0] === 256 && sky[3] > sky[1] + 15, "the picture is the golfer on the game's own background: " + sky);
  { const real = await a.evaluate(async b => { const F = await import('./face.js'); const r = await F.makeLook(await (await fetch(b)).blob()); return new Promise(k => { const q = new FileReader(); q.onload = () => k(q.result.split(',')[1]); q.readAsDataURL(r.pic); }); }, 'data:image/jpeg;base64,' + fs.readFileSync(FACE('ann')).toString('base64'));
    const old = await post('/golf/look', { t: tS, look: L.look, face: (await faceOf(L.id)).toString('base64'), pic: real }); await a.evaluate(() => localStorage.removeItem('lsl-shot')); await go(a, url); ok(await till(() => saved().then(x => x.id && x.id !== old.id), 60000), 'an older saved golfer changes over by itself'); const n = await saved(), p2 = await picOf(n.id); fs.writeFileSync(path.join(OUT, 'pic-swapped.jpg'), p2); const s2 = await green(p2); ok(s2[3] > s2[1] + 15 && JSON.stringify(n.look) === JSON.stringify(L.look), 'to the golfer, with nothing else changed'); await w(6000); ok((await saved()).id === n.id, 'and only once'); L.id = n.id; await a.screenshot({ path: path.join(OUT, 'photo-title.png') }); }
  // beards (Steve, Dec 27: "Whole beard did not come over"): gray full beard and a goatee are seen, a clean face has none
  ok(!(L.look.beard > 0.3), 'a clean face has no beard: ' + L.look.beard); for (const [f, lo] of [['gus', 0.8], ['goat', 0.4]]) { const r = await a.evaluate(async b => { const F = await import('./face.js'); const x = await F.makeLook(await (await fetch(b)).blob()); return x.look; }, 'data:image/jpeg;base64,' + fs.readFileSync(FACE(f)).toString('base64')); ok(r.beard >= lo && r.beardLen > 0.1 && r.beardLen < 0.6, f + ': beard ' + r.beard + ', length ' + r.beardLen); }
  { const x = await a.evaluate(async b => { const F = await import('./face.js'); return (await F.makeLook(await (await fetch(b)).blob())).look; }, 'data:image/jpeg;base64,' + fs.readFileSync(FACE('capshades')).toString('base64')); ok(x.cap === true && Array.isArray(x.capCol) && x.capCol[2] > x.capCol[0] && Array.isArray(x.shades) && !x.glasses && x.hairStyle !== 'bald', 'cap and sunglasses are seen as a cap and sunglasses: ' + JSON.stringify([x.capCol, x.shades, x.hairStyle])); ok(!L.look.capCol && !L.look.shades && L.look.cap === false, 'and nobody else gets them'); }
  // a game: both phones go in signed in; Rick has no photo
  const Net = require('../net.js'), WSn = class extends require('ws') { constructor(u) { super(u, { origin: SITE }); } }, host = Net.ws(HB, { WebSocket: WSn }), j = await host.create({ name: 'Rick' }, { mode: 'anytime', title: 'Photo game' });
  await go(a, SITE + '/golf/?join=' + j.code + '&nopractice' + Q); await till(() => text(a, '#lobby').then(t => /JOIN|PLAY HERE/i.test(t)), 15000); await a.evaluate(() => { const x = [...document.querySelectorAll('#lobby button')].find(b => /^JOIN/i.test(b.textContent.trim())); if (x) x.click(); });
  const room = () => srv.rooms.live.get(j.code); ok(await till(async () => room().seats.length === 2, 20000), 'Steve joined'); ok(await till(async () => srv.rooms.view(room()).players[1].look === L.id, 5000), "his seat carries his golfer from the sign-in");
  await host.start({ course: 'ranch18', skins: false, ctp: false }); await w(3000); ok(await till(() => a.evaluate(() => !document.querySelector('#lobby h2') && ['aim', 'wait', 'flyover', 'netwait', 'handoff', 'watch'].includes(window.__golf.mode())), 30000), 'the game is on: ' + await a.evaluate(() => window.__golf.mode()) + ' / ' + (await text(a, '#lobby')).slice(0, 80)); console.log('   room ' + room().phase + ' seats on ' + room().seats.map(x => !!x.conn));
  // host is up first; his ball goes, then it is Steve's turn and his golfer has his face
  await till(async () => room().phase === 'play', 5000); host.sendShot({ club: 'DR', power: .8, path: 0, aim: require('../golf.js').hole(room().state.holes[0]).teeHead, n: room().state.shotNo });
  await till(async () => room().state.turn === 1, 10000); ok(room().state.turn === 1, "Steve's turn"); ok(await till(() => a.evaluate(() => { for (let i = 0; i < 40; i++) window.__golf.advance(1, 33, true); const h = window.__golf.golfer.head; return window.__golf.mode() === 'aim' && h && h.now !== h.def; }), 120000), "Steve's golfer has his own face in the game"); await a.screenshot({ path: path.join(OUT, 'photo-play.png') });
  { const zoomed = () => a.evaluate(() => { const i = document.querySelector('#bigPic img'); return i ? [Math.round(i.getBoundingClientRect().width), i.naturalWidth] : null; }); await a.evaluate(() => document.querySelector('#holeMeta .ava, .hrow .ava').click()); await w(500); const z = await zoomed(); await a.screenshot({ path: path.join(OUT, 'photo-zoom.png') }); ok(z && z[0] > 200 && z[1] === 256, 'touching a round picture during the game shows it big: ' + z); const m = await a.evaluate(() => window.__golf.mode()); await a.evaluate(() => document.querySelector('#bigPic').click()); ok(!(await zoomed()) && await a.evaluate(() => window.__golf.mode()) === m, 'another touch closes it and the game is where it was'); }
  // removed: two taps, then gone everywhere
  await go(a, url); await open(a); await click(a, 'REMOVE PHOTO'); ok((await saved()).id === L.id, 'one tap only asks'); await w(200); await click(a, 'TAP AGAIN'); ok(await till(() => saved().then(x => x.id === null), 10000), 'REMOVE PHOTO: gone from the server'); ok(srv.rooms.view(room()).players[1].look === null, 'and from the running game');
  await a.screenshot({ path: path.join(OUT, 'photo-removed.png') }); ok(await till(() => a.evaluate(() => !document.querySelector('#lobby .bigava img') && !localStorage.getItem('lsl-look')), 8000), 'and from this phone'); ok(!a.errs.length, 'no page errors ' + a.errs.join('|').slice(0, 300));
  await b.close(); await srv.close(); console.log(pass + ' passed, ' + fail + ' failed in ' + Math.round((Date.now() - T0) / 1000) + ' s'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
