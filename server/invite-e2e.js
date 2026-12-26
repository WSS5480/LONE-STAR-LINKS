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
    await go(p, url); await p.evaluate(() => window.__golf.advance(1, 33, true)); return p;
  }
  async function go(p, url) { await p.goto(url); await p.waitForFunction(() => window.__golf && window.__golf.mode() !== 'boot', null, { timeout: 90000 }); }


  const Net = require('../net.js'), WSn = class extends require('ws') { constructor(u) { super(u, { origin: SITE }); } }, w = ms => new Promise(r => setTimeout(r, ms));
  const a = Net.ws('http://127.0.0.1:' + srv.port, { WebSocket: WSn }), j = await a.create({ name: 'Steve' }, { mode: 'anytime', title: 'Night game' }), code = j.code, room = () => srv.rooms.live.get(code);
  const ios = v => `Object.defineProperty(navigator,'userAgent',{get:()=>'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${v} Mobile/15E148 Safari/604.1'});`;
  const url = SITE + '/golf/?join=' + code + '&nopractice' + Q, txt = p => p.evaluate(() => (document.querySelector('#lobby') || {}).textContent || '');
  const see = async (p, re) => { for (let i = 0; i < 100; i++) { if (re.test(await txt(p))) return true; await w(200); } return false; };
  const n = await phone(390, 844, url, ios('26.7')); ok(await see(n, /Open Lone Star Links from your Home Screen/) && (await txt(n)).includes(code), 'iPhone browser: how to play in the app, with the code'); ok(room().seats.length === 1, 'the browser does not take a seat'); await n.screenshot({ path: path.join(OUT, 'invite-app.png') });
  await n.click('[data-a=web]'); ok(await see(n, /JOIN NIGHT GAME/), 'NO APP: PLAY HERE still works'); await n.context().close();
  const s2 = await phone(390, 844, url, ios('26.7') + "Object.defineProperty(navigator,'standalone',{get:()=>true});localStorage.setItem('lsl-name','Rick');"); for (let i = 0; i < 100 && room().seats.length < 2; i++) await w(200);
  ok(room().seats.length === 2 && room().seats[1].name === 'Rick', 'in the app: the invite is accepted with no tap'); console.log((await txt(s2)).slice(0, 160)); ok(!s2.errs.length, 'no page errors ' + s2.errs.join('|')); await s2.context().close();
  const s3 = await phone(390, 844, url, ios('26.7') + "Object.defineProperty(navigator,'standalone',{get:()=>true});"); ok(await see(s3, /JOIN NIGHT GAME/) && room().seats.length === 2, 'in the app with no name yet: asks for the name first');

  // JOINED IN THE BROWSER, THEN OPENED THE APP (Dec 25 2026, Alec): the app takes the same spot, in the lobby and after START
  { const h = Net.ws('http://127.0.0.1:' + srv.port, { WebSocket: WSn }), k = await h.create({ name: 'Steve' }, { mode: 'live', title: 'Alec game' }), R = () => srv.rooms.live.get(k.code), web = () => Net.ws('http://127.0.0.1:' + srv.port, { WebSocket: WSn });
    const b1 = web(); await b1.join(k.code, { name: 'Alec' });
    const app = n => ios('26.7') + `Object.defineProperty(navigator,'standalone',{get:()=>true});localStorage.setItem('lsl-name','${n}');localStorage.setItem('lsl-push-asked','1');`;
    const type = async p => { await p.click('[data-a=online]'); await p.click('[data-a=join]'); await p.fill('.codein', k.code); await p.click('#lobby [data-a=go]'); };
    const p1 = await phone(390, 844, SITE + '/golf/?nopractice' + Q, app('alec ')); await type(p1); ok(await see(p1, /Alec is already in this game. Is that you/), 'app: Alec is already in, is that you?'); await p1.screenshot({ path: path.join(OUT, 'join-me.png') });
    await p1.click('[data-a=me]'); ok(await see(p1, /still open in the browser/), 'browser still open: says to close it'); b1.close(); await w(200); await p1.click('[data-a=me]'); ok(await see(p1, /ALEC GAME/) && R().seats.length === 2 && !!R().seats[1].conn, 'lobby: same spot, not a second Alec'); await p1.context().close(); await w(300);
    await h.start({ course: 'ranch18' }); await w(200); const p2 = await phone(390, 844, SITE + '/golf/?nopractice' + Q, app('Alec')); await type(p2); await see(p2, /Is that you/); await p2.click('[data-a=me]'); for (let i = 0; i < 50 && !R().seats[1].conn; i++) await w(200); ok(!!R().seats[1].conn && R().seats.length === 2, 'after START: he takes his spot in the app'); ok(!p2.errs.length, 'no page errors ' + p2.errs.join('|')); await p2.context().close();
    const p3 = await phone(390, 844, SITE + '/golf/?nopractice' + Q, app('Zed')); await type(p3); ok(await see(p3, /Nobody new can join after START/), 'a stranger after START is told why'); await p3.context().close(); h.close(); }
  // INVITE by name: two who have played before; an alert, the waiting invite, one tap and in
  const rk = Net.ws('http://127.0.0.1:' + srv.port, { WebSocket: WSn }), old = await a.create({ name: 'Steve' }, { mode: 'anytime', title: 'Old game' }), atok = a.info.token, rj = await rk.join(old.code, { name: 'Rick' }), rtok = rk.info.token;
  rk.pushSub({ endpoint: 'https://push.example/rick', keys: { p256dh: 'x', auth: 'y' } }); await w(200); rk.close(); a.close();
  const seedG = (tok, name) => `if(!localStorage.getItem('lsl-games')){localStorage.setItem('lsl-games',JSON.stringify([{code:'${old.code}',token:'${tok}',title:'Old game',at:Date.now(),seen:0}]));localStorage.setItem('lsl-name','${name}');localStorage.setItem('lsl-push-asked','1');}`;
  const st = await phone(390, 844, SITE + '/golf/?nopractice' + Q, seedG(atok, 'Steve')); await st.click('[data-a=online]'); await st.click('[data-a=new]'); await st.fill('#lobby .gname', 'Night two'); await st.click('[data-a=go]');
  for (let i = 0; i < 60 && !(await st.evaluate(() => !!document.querySelector('[data-inv="Rick"], #lobby [data-a=no]'))); i++) await w(200); if (await st.evaluate(() => !!document.querySelector('#lobby [data-a=no]'))) await st.click('[data-a=no]');
  await st.waitForSelector('[data-inv="Rick"]', { timeout: 15000 }); ok(true, 'the lobby offers Rick by name'); await st.click('[data-inv="Rick"]'); ok(await see(st, /Alert sent/), 'alert sent'); await st.screenshot({ path: path.join(OUT, 'invite-pals.png') });
  const pu = pushes[pushes.length - 1] || {}; ok(pu.kind === 'invite' && /\?join=\w{4}&yes=1/.test(pu.url) && /Steve wants to play/.test(pu.body), 'the alert opens that game: ' + pu.url); const nr = () => srv.rooms.live.get(pu.code);
  const wt = await phone(390, 844, SITE + '/golf/?nopractice' + Q, seedG(rtok, 'Rick')); await wt.waitForSelector('#invBtn', { timeout: 20000 }); ok(/JOIN STEVE/.test(await wt.textContent('#invBtn')), 'alerts off: JOIN STEVE is on his first screen'); await wt.screenshot({ path: path.join(OUT, 'invite-title.png') });
  await wt.click('[data-a=online]'); await wt.waitForSelector('[data-invite]', { timeout: 15000 }); ok(true, 'and in My Games'); ok(nr().seats.length === 1, 'not joined until he says so'); await wt.context().close();
  const tp = await phone(390, 844, SITE + '/golf/' + pu.url.slice(2) + '&nopractice' + Q, seedG(rtok, 'Rick')); for (let i = 0; i < 100 && nr().seats.length < 2; i++) await w(200); ok(nr().seats.length === 2 && nr().seats[1].name === 'Rick', 'alert tapped: in the game, nothing else to tap'); ok(await see(st, /Rick.*Joined/), 'Steve sees Rick in');
  ok(!st.errs.length && !tp.errs.length, 'no page errors ' + st.errs.concat(tp.errs).join('|'));

  // ANYONE SIGNED UP: strangers with golf profiles
  { const H = 'http://127.0.0.1:' + srv.port, post = (u, b) => fetch(H + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
    const up = async (name, color, days) => { const j = await post('/casino/join', { name }); await post('/casino/profile', { t: j.t, app: 'golf', profile: { v: 1, name, color, games: [], history: [], at: Date.now() - days * 864e5 } }); return j.t; };
    const T = await up('Steve', '#ffffff', 0), D = await up('Dolores', '#5ad1ff', 0); await up('Marcus', '#ff7a5a', 1); await up('Louis', '#7dff5a', 6); await post('/golf/alerts', { t: D, sub: { endpoint: 'https://push.example/dolores', keys: { p256dh: 'x', auth: 'y' } } });
    const base = (t, n) => `if(!localStorage.getItem('lsl-name')){${t ? `localStorage.setItem('lsl-pt','${t}');` : ''}localStorage.setItem('lsl-name','${n}');localStorage.setItem('lsl-push-asked','1');}`;
    const make = async (p, t) => { await p.click('[data-a=online]'); await p.click('[data-a=new]'); await p.fill('#lobby .gname', t); await p.click('[data-a=go]'); await p.waitForSelector('#lobby [data-a=ppl], #lobby [data-a=no]', { timeout: 15000 }); if (await p.evaluate(() => !!document.querySelector('#lobby [data-a=no]'))) await p.click('[data-a=no]'); await p.waitForSelector('[data-a=ppl]'); };
    const c = await phone(390, 844, SITE + '/golf/?nopractice' + Q, base(T, 'Steve')); await make(c, 'Open game'); await c.screenshot({ path: path.join(OUT, 'invite-lobby2.png') }); await c.click('[data-a=ppl]'); await c.waitForSelector('[data-to]', { timeout: 15000 });
    const names = await c.evaluate(() => [...document.querySelectorAll('.ppl b')].map(x => x.textContent)); ok(names.join() === 'Dolores,Marcus,Louis', 'everyone who signed up, newest first, not me: ' + names);
    await c.fill('[data-f=q]', 'dol'); ok(await c.evaluate(() => document.querySelectorAll('[data-to]').length) === 1, 'find a name'); await c.click('[data-to]'); ok(await see(c, /Alert sent/), 'alert sent to someone never played with'); await c.fill('[data-f=q]', ''); await c.screenshot({ path: path.join(OUT, 'invite-people.png') });
    const pu = pushes[pushes.length - 1], rm = () => srv.rooms.live.get(pu.code); ok(pu.kind === 'invite' && rm().title === 'Open game', 'right game');
    const d = await phone(360, 640, SITE + '/golf/?nopractice' + Q, base(D, 'Dolores')); await d.waitForSelector('#invBtn', { timeout: 15000 }); ok(/JOIN STEVE/.test(await d.textContent('#invBtn')), 'she has no games yet: JOIN STEVE on her first screen'); await d.click('#invBtn'); for (let i = 0; i < 60 && rm().seats.length < 2; i++) await w(200); ok(rm().seats.length === 2, 'one tap and she is in');
    await d.context().close(); const d2 = await phone(390, 844, SITE + '/golf/?nopractice' + Q, base(D, 'Dolores')); await d2.click('#profBtn'); await d2.waitForSelector('[data-a=inv]'); await d2.click('[data-a=inv]'); await w(600); await d2.screenshot({ path: path.join(OUT, 'invite-prof.png') }); ok(!(await post('/golf/people', { t: T })).people.some(x => x.name === 'Dolores'), 'invites OFF: she is off the list');
    const n2 = await phone(390, 844, SITE + '/golf/?nopractice' + Q, base('', 'Guest')); await make(n2, 'Guest game'); await n2.click('[data-a=ppl]'); ok(await see(n2, /Sign in to see everyone/), 'not signed in: asked to sign in'); await n2.click('[data-a=in]'); ok(await see(n2, /SIGN IN/), 'and taken there');
    const er = [].concat(c.errs, d2.errs, n2.errs); ok(!er.length, 'people: no page errors ' + er.join('|')); }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
