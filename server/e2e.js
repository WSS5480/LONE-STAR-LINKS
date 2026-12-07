// node server/e2e.js — end-to-end online test: starts the games server locally (in-memory store), serves dist/ as
// http://golf.local/golf/ through Playwright, and drives two headless phones (390x844 and 360x640):
// create -> join -> start -> each player hits a shot -> both phones agree with each other and with the server.
// Also checks the "Online is not switched on yet" screen. Stills go to shots/online-*.png. Run `node build.js` first.
'use strict';
const path = require('path'), fs = require('fs');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { startServer } = require('./server'), { memoryStore } = require('./store');
const ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots'); fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok  ', m); } else { fail++; console.log('FAIL', m); } };

(async () => {
  if (!fs.existsSync(path.join(ROOT, 'lobby.js'))) throw new Error('run node build.js first');
  const srv = await startServer({ port: 0, store: memoryStore(), env: { ALLOWED_ORIGINS: 'http://golf.local' } });
  const WS = 'ws://127.0.0.1:' + srv.port;
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests'] }); // the page (golf.local) talks to a server on 127.0.0.1
  async function phone(w, h, name, server) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true });
    await ctx.route('http://golf.local/**', r => { let u = new URL(r.request().url()).pathname.replace(/^\/golf/, ''); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, decodeURIComponent(u)); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } }); });
    const p = await ctx.newPage(); p.errs = [];
    p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') p.errs.push(m.text()); });
    await p.goto('http://golf.local/golf/?nopractice' + (server ? '&server=' + encodeURIComponent(server) : ''));
    await p.waitForFunction(() => window.__golf && window.__golf.mode() === 'title', null, { timeout: 90000 });
    await p.evaluate(() => window.__golf.advance(1, 33, true)); // frame-step from here on (no rAF loop)
    p.tag = name; p.W = w; p.H = h; return p;
  }
  const snap = async (p, name) => { await p.evaluate(() => window.__golf.render()); await p.screenshot({ path: path.join(OUT, 'online-' + p.W + '-' + name + '.png'), timeout: 120000 }); console.log('     still', 'online-' + p.W + '-' + name + '.png'); };
  const mode = p => p.evaluate(() => window.__golf.mode());
  const adv = (p, n) => p.evaluate(n => window.__golf.advance(n, 33, true), n || 3);
  const until = async (p, fn, max) => { for (let i = 0; i < (max || 900); i++) { if (await fn()) return true; await adv(p, 3); await p.waitForTimeout(5); } return false; };
  const text = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent : null; }, sel);

  // ---- server off: a phone with no server address
  const off = await phone(390, 844, 'off', '');
  await off.click('[data-a=online]'); ok(/Online is not switched on yet/.test(await text(off, '#lobby')), 'no server address -> "Online is not switched on yet"');
  await snap(off, '00-not-on'); await off.context().close();
  // ---- unreachable server
  const dead = await phone(360, 640, 'dead', 'ws://127.0.0.1:1');
  await dead.fill('#lobby input', 'x').catch(() => {}); await dead.click('[data-a=online]'); await dead.fill('#lobby input', 'Nobody'); await dead.click('[data-a=create]');
  await dead.waitForFunction(() => /not switched on/.test((document.querySelector('#lobby') || {}).textContent || ''), null, { timeout: 15000 }).then(() => ok(true, 'unreachable server -> clear message + TRY AGAIN'), () => ok(false, 'unreachable server message'));
  await dead.context().close();

  // ---- two phones
  const A = await phone(390, 844, 'A', WS), B = await phone(360, 640, 'B', WS);
  await A.click('[data-a=online]'); await A.fill('#lobby input', 'Steve'); await snap(A, '01-name');
  await A.click('[data-a=create]'); await A.waitForSelector('#lobby .code', { timeout: 10000 }).catch(async e => { console.log('lobby:', await text(A, '#lobby'), A.errs); throw e; });
  const code = (await text(A, '#lobby .code')).trim(); ok(/^[A-Z2-9]{4}$/.test(code), 'host gets room code ' + code);
  await snap(A, '02-lobby-alone');
  await B.click('[data-a=online]'); await B.fill('#lobby input', 'Louie'); await B.click('[data-a=join]');
  await B.fill('#lobby .codein', code.toLowerCase()); await snap(B, '03-join-code');
  await B.click('[data-a=go]'); await B.waitForSelector('#lobby .code', { timeout: 10000 });
  await A.waitForFunction(() => document.querySelectorAll('#lobby .pcard').length === 2, null, { timeout: 10000 });
  ok((await text(B, '#lobby')).includes('Waiting for Steve to start'), 'guest sees "Waiting for Steve to start"');
  await snap(B, '04-lobby-guest'); await snap(A, '05-lobby-host-ready');
  await A.click('[data-a=start]');
  ok(await until(A, async () => ['flyover', 'aim', 'wait'].includes(await mode(A)), 200), 'host match starts');
  ok(await until(B, async () => ['flyover', 'aim', 'wait'].includes(await mode(B)), 200), 'guest match starts');
  ok(await until(A, async () => (await mode(A)) === 'aim'), 'Steve (seat 0) is on the tee');
  ok(await until(B, async () => (await mode(B)) === 'wait'), 'Louie waits');
  ok(/Waiting for Steve/.test(await text(B, '#waitBar') || ''), 'guest banner: "Waiting for Steve"');
  await snap(B, '06-waiting'); await snap(A, '07-your-turn');

  // a swing through the real pad handlers: thumb down, pull back, flick up
  async function swing(p, power) {
    const r = await p.evaluate(() => window.__golf.rect('#pad')), R = r.w / 2, x0 = r.x, y0 = r.y - R * 0.45, back = power * R * 0.95;
    await p.evaluate(([x, y]) => window.__golf.down(x, y), [x0, y0]); await adv(p, 1);
    for (let i = 1; i <= 8; i++) { await p.evaluate(([x, y]) => window.__golf.move(x, y), [x0, y0 + back * i / 8]); await adv(p, 1); }
    await adv(p, 2); let py = y0 + back;
    for (let i = 0; i < 12; i++) { py -= i === 0 ? 12 : 40; await p.evaluate(([x, y]) => window.__golf.move(x, y), [x0, py]); if (await mode(p) !== 'swing') break; await adv(p, 1); }
    await p.evaluate(([x, y]) => window.__golf.up(x, y), [x0, py]);
    return p.evaluate(() => window.__golf.A.inp);
  }
  const st = p => p.evaluate(() => { const s = window.__golf.s(); return { shotNo: s.shotNo, turn: s.turn, h: s.h, balls: s.balls.map(b => ({ x: b.x, y: b.y, lie: b.lie, strokes: b.strokes })), scores: s.scores, log: s.log.length }; });
  const inA = await swing(A, 0.8); ok(inA && inA.p === 0, 'Steve swings (' + (inA && inA.club) + ', power ' + (inA && inA.power) + ')');
  // B watches Steve's shot play out, then it is Louie's turn
  ok(await until(B, async () => (await B.evaluate(() => window.__golf.evc().netShots || 0)) >= 1, 300), "Louie's phone plays Steve's shot (ghost)");
  ok(await until(B, async () => (await mode(B)) === 'aim', 900), 'then Louie is up');
  ok(await until(A, async () => (await mode(A)) === 'wait', 900), 'Steve now waits for Louie');
  ok(/Waiting for Louie/.test(await text(A, '#waitBar') || ''), 'host banner: "Waiting for Louie"');
  await snap(A, '08-waiting-for-louie');
  const inB = await swing(B, 0.7); ok(inB && inB.p === 1, 'Louie swings');
  ok(await until(A, async () => (await A.evaluate(() => window.__golf.evc().netShots || 0)) >= 1, 300), "Steve's phone plays Louie's shot");
  // let both settle into the next turn
  const idle = async p => ['aim', 'wait'].includes(await mode(p));
  await until(A, async () => (await idle(A)) && (await A.evaluate(() => window.__golf.s().shotNo)) === 2, 900);
  await until(B, async () => (await idle(B)) && (await B.evaluate(() => window.__golf.s().shotNo)) === 2, 900);
  const sa = await st(A), sb = await st(B), room = srv.rooms.live.get(code), sv = room.state;
  const svs = { shotNo: sv.shotNo, turn: sv.turn, h: sv.h, balls: sv.balls.map(b => ({ x: b.x, y: b.y, lie: b.lie, strokes: b.strokes })), scores: sv.scores, log: sv.log.length };
  ok(sa.shotNo === 2 && JSON.stringify(sa) === JSON.stringify(sb), 'both phones agree on ball positions, strokes and turn');
  ok(JSON.stringify(sa) === JSON.stringify(svs), 'phones match the server (authoritative resting spots)');
  console.log('     balls', JSON.stringify(sa.balls));
  ok(!A.errs.length && !B.errs.length, 'no page errors' + (A.errs.concat(B.errs).length ? ': ' + A.errs.concat(B.errs).join(' | ') : ''));
  await b.close(); await srv.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
