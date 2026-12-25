// node server/invite-e2e.js - an invite link opens the app and is accepted there (Dec 25 2026). Run node build.js first.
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


  const Net = require('../net.js'), WSn = class extends require('ws') { constructor(u) { super(u, { origin: SITE }); } }, w = ms => new Promise(r => setTimeout(r, ms));
  const a = Net.ws('http://127.0.0.1:' + srv.port, { WebSocket: WSn }), j = await a.create({ name: 'Steve' }, { mode: 'anytime', title: 'Night game' }), code = j.code, room = () => srv.rooms.live.get(code);
  const ios = v => `Object.defineProperty(navigator,'userAgent',{get:()=>'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${v} Mobile/15E148 Safari/604.1'});`;
  const url = SITE + '/golf/?join=' + code + '&nopractice' + Q, txt = p => p.evaluate(() => (document.querySelector('#lobby') || {}).textContent || '');
  const see = async (p, re) => { for (let i = 0; i < 100; i++) { if (re.test(await txt(p))) return true; await w(200); } return false; };
  const n = await phone(390, 844, url, ios('26.7')); ok(await see(n, /OPEN IN THE APP/), 'iPhone browser: OPEN IN THE APP'); ok(room().seats.length === 1, 'the browser does not take a seat'); await n.screenshot({ path: path.join(OUT, 'invite-app.png') });
  const went = await n.evaluate(() => new Promise(r => { const b = document.querySelector('[data-a=app]'); r(b.onclick.toString().includes('location.href = url')); })); ok(went, 'the button goes to the webapp address');
  await n.click('[data-a=web]'); ok(await see(n, /JOIN NIGHT GAME/), 'NO APP: PLAY HERE still works'); await n.context().close();
  const o1 = await phone(360, 640, url, ios('18.5')); ok(await see(o1, /JOIN WITH CODE/) && !/OPEN IN THE APP/.test(await txt(o1)), 'older iPhone: shows the code, no dead button'); await o1.context().close();
  const s2 = await phone(390, 844, url, ios('26.7') + "Object.defineProperty(navigator,'standalone',{get:()=>true});localStorage.setItem('lsl-name','Rick');"); for (let i = 0; i < 100 && room().seats.length < 2; i++) await w(200);
  ok(room().seats.length === 2 && room().seats[1].name === 'Rick', 'in the app: the invite is accepted with no tap'); console.log((await txt(s2)).slice(0, 160)); ok(!s2.errs.length, 'no page errors ' + s2.errs.join('|')); await s2.context().close();
  const s3 = await phone(390, 844, url, ios('26.7') + "Object.defineProperty(navigator,'standalone',{get:()=>true});"); ok(await see(s3, /JOIN NIGHT GAME/) && room().seats.length === 2, 'in the app with no name yet: asks for the name first');
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
