// node server/away-e2e.js - a live game: shots played while he was out of the app are shown when he comes back, and the clock's shot says so (Jan 2 2027). Run node build.js first.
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
  const srv = await startServer({ port: 0, rooms: { awayMs: 4000, log: x => { LOG.push(x); } }, store: memoryStore(), pushSend: async (sub, p) => { pushes.push(p); },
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
  const wait = async (f, ms) => { for (let t = 0; t < ms; t += 200) { if (await f().catch(() => false)) return true; await w(200); } return false; };
  async function game(title) { const a = mk(), g = mk(), j = await a.create({ name: 'Steve' }, { mode: 'live', title }); await g.join(j.code, { name: 'Rick' }); await a.start({ course: 'ranch18' }); await w(100); const x = { code: j.code, token: a.info.token, g, a }; x.room = () => srv.rooms.live.get(j.code); return x; }
  async function open(x) { const p = await phone(200, 360, SITE + '/golf/?nopractice' + Q, () => { const W = window.WebSocket; window.WebSocket = class extends W { constructor(u, q) { if (window.__off) throw new Error('no signal'); super(u, q); } }; });
    await p.evaluate(([code, token]) => localStorage.setItem('lsl-games', JSON.stringify([{ code, token, title: 'Live', at: Date.now(), seen: 0 }])), [x.code, x.token]);
    await p.evaluate(c => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'lsl-open', code: c } })), x.code);
    await p.evaluate(() => { const g = window.__golf; window.__seen = []; setInterval(() => { const n = document.getElementById('lateNote'); window.__seen.push([g.mode(), g.s() && g.s().shotNo, n && !n.hidden ? n.textContent : ''].join('|')); }, 50); }); return p; }
  const md = p => p.evaluate(() => window.__golf.mode()), rec = p => p.evaluate(() => window.__seen);
  const hitFor = (x, seed) => x.g.sendShot({ n: x.room().state.shotNo, club: 'DR', aim: 0, power: 0.6, path: 0, seed });
  const INIT = () => { const g = window.__golf; window.__seen = []; setInterval(() => { const n = document.getElementById('lateNote'); window.__seen.push([g.mode(), g.s() && g.s().shotNo, n && !n.hidden ? n.textContent : ''].join('|')); }, 50); };

  // 1: the connection drops on his turn, the clock hits, the same page comes back
  { const x = await game('Drop'), p = await open(x); ok(await wait(async () => (await md(p)) === 'aim' && !!x.room().seats[0].conn, 60000), 'live: his turn'); 
    const back = x.room().seats[0].conn; await p.evaluate(() => { window.__off = true; }); back.ws.terminate();
    ok(await wait(async () => x.room().state.shotNo >= 1, 20000), 'away: the clock hit it'); await p.evaluate(() => { window.__seen = []; window.__off = false; });
    ok(await wait(async () => (await rec(p)).some(l => /^flight\|0\|YOU WERE AWAY/.test(l)), 60000), 'back in the same page: the shot is shown, with the reason'); if (fail) console.log([...new Set(await rec(p))].join('\n')); ok(await wait(async () => p.evaluate(() => window.__golf.s().shotNo >= 1 && ['aim', 'wait'].includes(window.__golf.mode())), 60000), 'then the game goes on from there');
    ok(await p.evaluate(n => JSON.stringify(window.__golf.s().balls) === n, JSON.stringify(x.room().state.balls)), 'same balls as the server'); ok(!p.errs.filter(e => !/no signal|WebSocket|ERR_/.test(e)).length, 'no errors ' + p.errs.slice(0, 2)); await p.context().close(); x.g.close(); }
  // 2: he closes the app after the other man is up, both shots are played, and he opens it again
  { const x = await game('Reopen'), p = await open(x); ok(await wait(async () => (await md(p)) === 'aim', 60000), 'second game: his turn'); await w(1600);
    await p.evaluate(() => window.__golf.shoot({ club: 'DR', aim: window.__golf.A.aim, power: 0.8, path: 0 })); ok(await wait(async () => (await md(p)) === 'wait', 60000), 'he hits and waits'); await w(1600);
    const u = p.url(); await p.goto('about:blank'); await w(300); await hitFor(x, 'rick1'); await wait(async () => x.room().state.shotNo >= 2, 5000); const t0 = x.room().state.turn; await wait(async () => x.room().state.turn !== t0 || t0 === 1, 8000); const n = x.room().state.shotNo;
    await go(p, SITE + '/golf/?nopractice' + Q + '&game=' + x.code); await p.evaluate(INIT); ok(await wait(async () => p.evaluate(() => window.__seen.some(l => /^(downswing|flight|settle)/.test(l))), 60000), 'opened again: the shots he missed are shown (' + n + ' played)');
    ok(await wait(async () => p.evaluate(n => window.__golf.s().shotNo >= n && ['aim', 'wait'].includes(window.__golf.mode()), n), 90000), 'and it catches up');
    await w(1500); const c = p.context(); await p.reload(); await p.waitForFunction(() => window.__golf && window.__golf.mode() !== 'boot', null, { timeout: 90000 }); await p.evaluate(INIT); await wait(async () => ['aim', 'wait'].includes(await md(p)), 60000); await w(1500);
    ok(!(await rec(p)).some(l => { const q = l.split('|'); return q[0] === 'flight' && +q[1] < n; }), 'opened once more: nothing is shown twice'); await c.close(); }
  console.log(pass + ' passed, ' + fail + ' failed'); if (fail) console.log(LOG.join('\n')); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
