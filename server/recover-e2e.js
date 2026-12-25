// node server/recover-e2e.js - the golf game looks after itself (Dec 25 2026, Rick: glitching): a real-time page, broken on purpose. Run node build.js first.
'use strict';
const path = require('path'), fs = require('fs');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const webpush = require('web-push');
const { startServer } = require('./server'), { memoryStore } = require('./store');
const ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots'); fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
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
    p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) p.errs.push(m.text()); });
    await go(p, url); return p;
  }
  async function go(p, url) { await p.goto(url); await p.waitForFunction(() => window.__golf && window.__golf.mode() !== 'boot', null, { timeout: 90000 }); }

  const Net = require('../net.js'), WSn = class extends require('ws') { constructor(u) { super(u, { origin: SITE }); } }, mk = () => Net.ws('http://127.0.0.1:' + srv.port, { WebSocket: WSn }), w = ms => new Promise(r => setTimeout(r, ms));
  const a = mk(), g = mk(), j = await a.create({ name: 'Steve' }, { mode: 'anytime', title: 'Night game' }); await g.join(j.code, { name: 'Rick' }); await a.start({ course: 'ranch18' }); await w(100);
  const token = a.info.token, code = j.code; a.close(); await w(100); const room = () => srv.rooms.live.get(code), seat = () => room().seats[0];
  const wait = async (f, ms) => { for (let t = 0; t < ms; t += 200) { if (await f().catch(() => false)) return true; await w(200); } return false; };
  const p = await phone(200, 360, SITE + '/golf/?nopractice' + Q, () => { }); p.on('framenavigated', f => { if (f === p.mainFrame()) p.nav = (p.nav || 0) + 1; });
  await p.evaluate(([code, token]) => localStorage.setItem('lsl-games', JSON.stringify([{ code, token, title: 'Night game', at: Date.now(), seen: 0 }])), [code, token]);
  const md = () => p.evaluate(() => window.__golf.mode()), said = r => LOG.some(x => r.test(x));
  // the alert and the wake-up both open it
  await p.evaluate(c => { const m = () => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'lsl-open', code: c } })); m(); setTimeout(m, 5); setTimeout(m, 60); }, code);
  ok(await wait(async () => ['aim', 'flyover'].includes(await md()), 60000), 'alert tapped three times: the game opens'); await w(9500);
  ok(LOG.filter(x => /Steve OPEN/.test(x)).length === 1 && seat().conn && ['aim', 'flyover'].includes(await md()), 'one connection, still in the game 9 s later (' + LOG.filter(x => /OPEN|CLOSED/.test(x)).slice(-4).join(' | ') + ')');
  ok(await wait(async () => (await md()) === 'aim', 60000), 'his shot comes up'); ok(said(/Steve ~ ready to hit \[/), 'the server is told he is ready to hit');
  // one bad frame: the picture goes on
  await p.evaluate(() => { const g = window.__golf, u = g.world.update; let n = 0; g.world.update = function () { if (n++ < 3) throw new Error('one bad frame'); return u.apply(this, arguments); }; const t = g.A.t; window.__t = t; }); await w(4000);
  ok(await p.evaluate(() => window.__golf.A.t > window.__t + 0.2), 'one bad frame no longer stops the picture'); ok(said(/ERROR in aim: Error: one bad frame/), 'and it is reported');
  // left the app and came back
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => window.__hid, configurable: true }); window.__hid = true; document.dispatchEvent(new Event('visibilitychange')); window.__hid = false; document.dispatchEvent(new Event('visibilitychange')); }); await w(300); ok(said(/left the app, aim/) && said(/back in the app, aim/), 'leaving and coming back is in the log');
  // graphics lost: reopens the same game by itself
  p.nav = 0; await p.evaluate(() => { const g = document.getElementById('gl').getContext('webgl2'); g.getExtension('WEBGL_lose_context').loseContext(); }); ok(await wait(async () => p.nav > 0 && (await md()) === 'aim', 90000), 'graphics lost: the game reopens itself on his shot'); ok(said(/REOPENING: graphics lost/) && room().state.shotNo === 0 && !!seat().conn, 'nothing lost, same seat');
  // every frame fails after the shot
  await p.evaluate(() => sessionStorage.removeItem('lsl-reopen')); p.nav = 0; await p.evaluate(() => { window.__golf.shoot({ club: 'DR', aim: window.__golf.A.aim, power: 0.8, path: 0 }); setTimeout(() => { window.__golf.world.update = () => { throw new Error('broken for good'); }; }, 1500); });
  ok(await wait(async () => p.nav > 0 && (await md()) === 'wait', 120000), 'frozen after a shot: the game reopens itself'); ok(room().state.shotNo === 1 && !!seat().conn, 'and the shot counted once');
  console.log(LOG.join('\n')); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
