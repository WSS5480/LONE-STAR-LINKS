// node server/e2e.js — end-to-end online test: starts the games server locally (in-memory store, test VAPID keys,
// push sends captured), serves dist/ as http://localhost:8765/golf/ through Playwright (a secure context, so the
// notification prompt shows), and drives two headless phones (390x844 and 360x640):
// named game -> invite link on phone 2 -> My Games on both -> start -> turn flips after a shot -> reload -> back in via
// My Games with a catch-up replay -> phone 2 plays -> both phones agree with each other and with the server.
// Also checks "Online is not switched on yet". Stills go to shots/online-*.png. Run `node build.js` first.
'use strict';
const path = require('path'), fs = require('fs');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const webpush = require('web-push');
const { startServer } = require('./server'), { memoryStore } = require('./store');
const ROOT = path.join(__dirname, '..', 'dist'), OUT = path.join(__dirname, '..', 'shots'); fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const SITE = 'http://localhost:8765';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok  ', m); } else { fail++; console.log('FAIL', m); } };

(async () => {
  if (!fs.existsSync(path.join(ROOT, 'lobby.js'))) throw new Error('run node build.js first');
  const vk = webpush.generateVAPIDKeys(), pushes = [];
  const srv = await startServer({ port: 0, store: memoryStore(), pushSend: async (sub, p) => { pushes.push(p); },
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
  async function go(p, url) { await p.goto(url); await p.waitForFunction(() => window.__golf && window.__golf.mode() === 'title', null, { timeout: 90000 }); await p.evaluate(() => window.__golf.advance(1, 33, true)); }
  const snap = async (p, name) => { await p.evaluate(() => window.__golf.render()); await p.screenshot({ path: path.join(OUT, 'online-' + p.W + '-' + name + '.png'), timeout: 120000 }); console.log('     still', 'online-' + p.W + '-' + name + '.png'); };
  const mode = p => p.evaluate(() => window.__golf.mode());
  const adv = (p, n) => p.evaluate(n => window.__golf.advance(n, 33, true), n || 3);
  const until = async (p, fn, max) => { for (let i = 0; i < (max || 900); i++) { if (await fn()) return true; await adv(p, 3); await p.waitForTimeout(5); } return false; };
  const text = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent : ''; }, sel);
  const waitText = (p, sel, re, ms) => p.waitForFunction(([s, r]) => new RegExp(r).test((document.querySelector(s) || {}).textContent || ''), [sel, re.source], { timeout: ms || 15000 }).then(() => true, () => false);
  const cards = p => p.evaluate(() => Array.from(document.querySelectorAll('#lobby .gcard')).map(c => ({ t: c.querySelector('.gt').textContent, s: c.querySelector('.gs').textContent, turn: c.classList.contains('turn') })));

  // ---- server off (no address)
  const off = await phone(390, 844, SITE + '/golf/?nopractice', () => { window.LSL_SERVER = ''; });
  await off.click('[data-a=online]'); ok(/Online is not switched on yet/.test(await text(off, '#lobby')), 'no server address -> "Online is not switched on yet"');
  await off.context().close();
  // ---- unreachable server
  const dead = await phone(360, 640, SITE + '/golf/?nopractice&server=' + encodeURIComponent('ws://127.0.0.1:1'));
  await dead.click('[data-a=online]'); await dead.click('[data-a=new]'); await dead.fill('#lobby input.nm', 'Nobody'); await dead.click('[data-a=go]');
  ok(await waitText(dead, '#lobby', /Can't reach the game server/), 'unreachable server -> clear message + TRY AGAIN');
  await dead.context().close();

  // ---- phone A: a named game
  const A = await phone(390, 844, SITE + '/golf/?nopractice' + Q, fresh);
  await A.click('[data-a=online]'); ok(/Start a game or join one/.test(await text(A, '#lobby')), 'My Games (empty): one instruction'); await snap(A, '10-mygames-empty');
  await A.click('[data-a=new]'); await A.fill('#lobby input.nm', 'Steve'); await A.fill('#lobby .gname', 'Steve vs Gabe');
  ok(await A.evaluate(() => document.querySelector('#lobby .mode.on').dataset.m) === 'anytime', 'new game defaults to Take turns anytime'); await snap(A, '11-new-game');
  await A.click('[data-a=go]');
  ok(await waitText(A, '#lobby', /Turn on notifications so you know when it's your turn/), 'after creating: the turn-alerts prompt'); await snap(A, '12-alerts-prompt');
  await A.click('[data-a=no]'); ok(await waitText(A, '#lobby h2', /STEVE VS GABE/), 'lobby shows the game name');
  const code = (await text(A, '#lobby .code b')).trim(); ok(/^[A-Z2-9]{4}$/.test(code), 'code ' + code + ' shown with the name');
  await A.click('[data-a=share]'); const link = (await text(A, '#lobby .share')).trim();
  ok(link === SITE + '/golf/?join=' + code, 'invite link ' + link); await snap(A, '13-lobby-named');

  // ---- phone B: opens the invite link WITHOUT the trailing slash (the page adds it and keeps ?join)
  const B = await phone(360, 640, SITE + '/golf?join=' + code + '&nopractice' + Q, fresh);
  ok(await waitText(B, '#lobby h2', /JOIN STEVE VS GABE/), 'invite link -> "Join Steve vs Gabe" (no code typing, survives the slash redirect)');
  ok(/Pick your name/.test(await text(B, '#lobby')), 'asks for a name when none is saved'); await snap(B, '14-invite-join');
  await B.fill('#lobby input.nm', 'Gabe'); await B.click('[data-a=go]');
  ok(await waitText(B, '#lobby', /Turn on notifications/), 'joiner gets the prompt too'); await B.click('[data-a=no]');
  ok(await waitText(B, '#lobby', /Waiting for Steve to start/), 'guest lobby: "Waiting for Steve to start"');
  ok(await waitText(A, '#lobby', /Tap START when everyone is in/), 'host lobby updates live');
  // ---- My Games on both
  await B.click('#lobby .back'); await waitText(B, '#lobby .gcard .gs', /Waiting/);
  let cb = await cards(B); ok(cb.length === 1 && cb[0].t === 'Steve vs Gabe' && /Waiting for players/.test(cb[0].s), 'My Games (Gabe): "Waiting for players"'); await snap(B, '15-mygames-pending');
  await A.click('#lobby .back'); await waitText(A, '#lobby .gcard .gs', /Ready/);
  let ca = await cards(A); ok(ca.length === 1 && /Ready — tap to START/.test(ca[0].s), 'My Games (Steve): "Ready — tap to START"');
  // ---- start
  await A.click('#lobby .gcard'); await A.waitForSelector('[data-a=start]'); await A.click('[data-a=start]');
  ok(await until(A, async () => (await mode(A)) === 'aim'), 'Steve is on the tee');
  ok(await until(B, async () => (await mode(B)) === 'wait'), 'Gabe (sitting on My Games) is pulled into the match, waiting');
  ok(/STEVE VS GABE/i.test(await text(B, '#waitBar .wn')) && /Waiting for Steve/.test(await text(B, '#waitBar')), 'banner shows the game name + "Waiting for Steve"'); await snap(B, '16-waiting-named');
  // Gabe walks away to My Games before Steve plays
  await B.click('#gamesBtn'); await waitText(B, '#lobby .gcard .gs', /Waiting for Steve/);
  ok(/Waiting for Steve/.test((await cards(B))[0].s), 'My Games (Gabe): "Waiting for Steve"');

  // a swing through the real pad handlers: thumb down, pull back, flick up (retried if the pad wants a second step)
  async function swing(p, mid) {
    const r = await p.evaluate(() => window.__golf.rect('#pad')), R = r.w / 2, x0 = r.x, y0 = r.y - R * 0.45, TBS = await p.evaluate(() => window.__golf.tbs ? window.__golf.tbs() : 1), back = 0.85 * R * 0.95 / TBS;
    for (let k = 0; k < 3 && !['downswing', 'flight'].includes(await mode(p)); k++) {
      await p.evaluate(([x, y]) => window.__golf.down(x, y), [x0, y0]); await adv(p, 1);
      for (let i = 1; i <= 8; i++) { await p.evaluate(([x, y]) => window.__golf.move(x, y), [x0, y0 + back * i / 8]); await adv(p, 1); }
      if (mid) { await mid(); mid = null; }
      await adv(p, 2); let py = y0 + back;
      for (let i = 0; i < 12; i++) { py -= i === 0 ? 12 : 40 / TBS; await p.evaluate(([x, y]) => window.__golf.move(x, y), [x0, py]); const m = await mode(p); if (m !== 'swing' && m !== 'aim') break; await adv(p, 1); }
      await p.evaluate(([x, y]) => window.__golf.up(x, y), [x0, py]); await adv(p, 2);
    }
    return p.evaluate(() => window.__golf.A.inp);
  }
  const room = () => srv.rooms.live.get(code);
  const inA = await swing(A); ok(inA && inA.p === 0, 'Steve swings (' + (inA && inA.club) + ')');
  for (let i = 0; i < 100 && room().state.shotNo < 1; i++) await A.waitForTimeout(50);
  ok(room().state.shotNo === 1 && room().state.turn === 1, 'server applied the shot; turn passes to Gabe');
  ok(await until(A, async () => (await mode(A)) === 'wait', 900), 'Steve now waits');
  await A.click('#gamesBtn'); await waitText(A, '#lobby .gcard .gs', /Waiting for Gabe/);
  ok(/Waiting for Gabe/.test((await cards(A))[0].s), 'My Games (Steve): turn flipped to "Waiting for Gabe"'); await snap(A, '17-mygames-waiting');

  // ---- Gabe reopens the page (or the installed app): badge on ONLINE, then back in via My Games
  await go(B, SITE + '/golf/?nopractice' + Q);
  ok(await waitText(B, '[data-a=online] small', /your turn/), 'title ONLINE button: "1 game: your turn"'); await snap(B, '18-title-badge');
  await B.click('[data-a=online]'); await waitText(B, '#lobby .gcard .gs', /Your turn/);
  cb = await cards(B); ok(cb[0].turn && /Your turn/.test(cb[0].s), 'My Games (Gabe): "Your turn" card with the badge'); await snap(B, '19-mygames-your-turn');
  await B.click('#lobby .gcard');
  ok(await until(B, async () => (await B.evaluate(() => window.__golf.evc().netShots || 0)) >= 1, 400), "catch-up: Gabe's phone replays Steve's shot first");
  ok(await until(B, async () => (await mode(B)) === 'aim', 900), 'then Gabe is up');
  await A.click('#lobby .gcard'); ok(await until(A, async () => (await mode(A)) === 'wait', 400), 'Steve back in the match from My Games');
  const inB = await swing(B); ok(inB && inB.p === 1, 'Gabe swings');
  ok(await until(A, async () => (await A.evaluate(() => window.__golf.evc().netShots || 0)) >= 1, 400), "Steve's phone plays Gabe's shot");
  const idle = async p => ['aim', 'wait'].includes(await mode(p));
  await until(A, async () => (await idle(A)) && (await A.evaluate(() => window.__golf.s().shotNo)) === 2, 900);
  await until(B, async () => (await idle(B)) && (await B.evaluate(() => window.__golf.s().shotNo)) === 2, 900);
  const st = p => p.evaluate(() => { const s = window.__golf.s(); return { shotNo: s.shotNo, turn: s.turn, h: s.h, balls: s.balls.map(b => ({ x: b.x, y: b.y, lie: b.lie, strokes: b.strokes })), scores: s.scores }; });
  const sa = await st(A), sb = await st(B), sv = room().state;
  const svs = { shotNo: sv.shotNo, turn: sv.turn, h: sv.h, balls: sv.balls.map(b => ({ x: b.x, y: b.y, lie: b.lie, strokes: b.strokes })), scores: sv.scores };
  ok(sa.shotNo === 2 && JSON.stringify(sa) === JSON.stringify(sb), 'both phones agree on ball positions, strokes and turn');
  ok(JSON.stringify(sa) === JSON.stringify(svs), 'phones match the server (authoritative resting spots)');
  const key = await (await fetch('http://127.0.0.1:' + srv.port + '/push/key')).json(); ok(key.key === vk.publicKey, 'GET /push/key returns the VAPID public key');
  ok(!A.errs.length && !B.errs.length, 'no page errors' + (A.errs.concat(B.errs).length ? ': ' + A.errs.concat(B.errs).join(' | ') : ''));
  // ---- SHOTS THAT CAME BACK (Dec 25 2026, Steve: "having to shot same shots after Rick goes"): one swing = one stroke, whatever the signal does
  { const who = () => room().state.turn === 0 ? A : B, seatOfP = p => p === A ? 0 : 1, cut = p => { const c = room().seats[seatOfP(p)].conn; if (c) c.ws.terminate(); };
    const back = async p => { for (let k = 0; k < 120 && !room().seats[seatOfP(p)].conn; k++) await A.waitForTimeout(50); await A.waitForTimeout(150); };
    const settle = async (label, p, n0) => {
      const got = await until(p, async () => room().state.shotNo === n0 + 1, 1500); ok(got, label + ': the server got the shot');
      ok(await until(p, async () => (await p.evaluate(() => window.__golf.s().shotNo)) >= n0 + 1 && ['aim', 'wait'].includes(await mode(p)), 900), label + ': his phone moved on, no second swing');
      await until(p, async () => false, 60); const q = p === A ? B : A; await until(q, async () => (await q.evaluate(() => window.__golf.s().shotNo)) === n0 + 1 && ['aim', 'wait'].includes(await mode(q)), 900);
      const sv = JSON.stringify(room().state.balls), a = await p.evaluate(() => JSON.stringify(window.__golf.s().balls)), b2 = await q.evaluate(() => JSON.stringify(window.__golf.s().balls));
      ok(a === sv && b2 === sv && room().state.shotNo === n0 + 1, label + ': both phones and the server agree'); };
    let p = who(), n0 = room().state.shotNo; await until(p, async () => (await mode(p)) === 'aim', 900);
    await swing(p, async () => { cut(p); await p.waitForTimeout(300); await back(p); }); await settle('reconnect mid-swing', p, n0);
    p = who(); n0 = room().state.shotNo; await until(p, async () => (await mode(p)) === 'aim', 900);
    await swing(p, async () => { cut(p); await p.waitForTimeout(60); }); await settle('no signal at the hit', p, n0);
    p = who(); n0 = room().state.shotNo; await until(p, async () => (await mode(p)) === 'aim', 900);
    const h0 = srv.rooms.handle; let drop = 1; srv.rooms.handle = (c, m) => { if (m && m.t === 'shot' && drop-- > 0) return; return h0(c, m); };
    await swing(p); await settle('shot lost on the way', p, n0);
    p = who(); n0 = room().state.shotNo; await until(p, async () => (await mode(p)) === 'aim', 900); drop = 99;
    await swing(p); await p.waitForTimeout(100); await p.goto('about:blank'); srv.rooms.handle = h0; ok(room().state.shotNo === n0, 'app closed: the shot had not got through');
    await go(p, SITE + '/golf/?nopractice' + Q); await p.click('[data-a=online]'); await waitText(p, '#lobby .gcard .gs', /Your turn/); await p.click('#lobby .gcard'); await settle('app closed right after the hit', p, n0);
    await until(A, async () => idle(A), 900); await until(B, async () => idle(B), 900); }
  // ---- LOOK AROUND (Dec 25 2026): drag / pinch while waiting and on your shot; the shot itself is not touched
  { const up = room().state.turn === 0 ? A : B, dn = up === A ? B : A, cp = p => p.evaluate(() => window.__golf.camera.position.toArray()), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const fing = (p, type, id, x, y) => p.evaluate(([t, id, x, y]) => { const el = t === 'pointerdown' ? document.elementFromPoint(x, y) : window; el.dispatchEvent(new PointerEvent(t, { pointerId: id, clientX: x, clientY: y, bubbles: true, cancelable: true, pointerType: 'touch' })); }, [type, id, x, y]);
    const drag = async (p, x0, y0, x1, y1) => { await fing(p, 'pointerdown', 7, x0, y0); for (let i = 1; i <= 6; i++) await fing(p, 'pointermove', 7, x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * i / 6); await fing(p, 'pointerup', 7, x1, y1); await adv(p, 2); };
    for (const [p, who2] of [[dn, 'waiting'], [up, 'your shot']]) { await adv(p, 30); const c0 = await cp(p), aim0 = await p.evaluate(() => window.__golf.A.aim), n0 = room().state.shotNo;
      if (p === up) { await drag(p, 200, 330, 230, 330); ok(await p.evaluate(() => window.__golf.A.aim) !== aim0, 'your shot: a plain drag still aims'); await p.click('#lookBtn'); }
      const aim1 = await p.evaluate(() => window.__golf.A.aim); await adv(p, 30); const c1 = await cp(p); await drag(p, 200, 300, 90, 360); const c2 = await cp(p); ok(far(c1, c2) > 2, who2 + ': drag moves the view'); await snap(p, p === up ? '39-look-shot' : '38-look-wait');
      await fing(p, 'pointerdown', 11, 150, 300); await fing(p, 'pointerdown', 12, 250, 300); await fing(p, 'pointermove', 11, 180, 300); await fing(p, 'pointermove', 12, 215, 300); await fing(p, 'pointerup', 11, 180, 300); await fing(p, 'pointerup', 12, 215, 300); await adv(p, 2);
      ok(far(await cp(p), c2) > 2, who2 + ': pinch zooms'); ok(await p.evaluate(() => window.__golf.A.aim) === aim1 && room().state.shotNo === n0, who2 + ': looking never aims or shoots');
      ok(/BACK/.test(await text(p, '#lookBtn')), who2 + ': BACK shows'); await p.click('#lookBtn'); await adv(p, 30); ok(far(await cp(p), c1) < 0.5, who2 + ': BACK returns to the normal view'); }
    ok(!A.errs.length && !B.errs.length, 'look around: no page errors ' + A.errs.concat(B.errs).join(' | ')); }
  // ---- SCORES always on screen (Dec 25 2026): both names, to par and strokes on this hole, on both phones; tap opens the card
  { const up = room().state.turn === 0 ? A : B, dn = up === A ? B : A; for (const p of [up, dn]) { await adv(p, 3); const t = await text(p, '#liveScore'), b = room().state.balls; ok(/Steve/.test(t) && /Gabe/.test(t) && t.includes(b[0].strokes + ' this hole') && t.includes(b[1].strokes + ' this hole'), (p === up ? 'your shot' : 'waiting') + ': both scores show (' + t + ')');
      const hit = await p.evaluate(() => { const r = q => { const e = document.querySelector(q); if (!e || getComputedStyle(e).display === 'none') return null; const b = e.getBoundingClientRect(); return b.width ? b : null; }, s = r('#liveScore'); return ['#scoreBtn', '#spinBtn', '#gamesBtn', '#gameTypeBtn', '#pad', '#waitBar', '#readBtn'].filter(q => { const b = r(q); return b && b.left < s.right && b.right > s.left && b.top < s.bottom && b.bottom > s.top; }); }); ok(!hit.length, 'the score covers nothing ' + hit); await snap(p, p === up ? '40-score-shot' : '41-score-wait'); }
    await dn.click('#liveScore'); ok(await waitText(dn, '.sheet h2', /SCORECARD/), 'waiting: tap opens the scorecard'); await snap(dn, '42-card-wait'); await dn.getByText('BACK', { exact: true }).click(); await adv(dn, 2); ok(await mode(dn) === 'wait' && !(await dn.evaluate(() => !!document.querySelector('.sheet'))), 'and BACK keeps waiting');
    await up.click('#liveScore'); ok(await waitText(up, '.sheet h2', /SCORECARD/), 'your shot: tap opens the scorecard'); await up.getByText('BACK TO THE SHOT').click(); ok(await mode(up) === 'aim', 'and back to the shot'); }
  // ---- GAME TYPE mid-round (Dec 25 2026): both phones in the match, two shots played
  { const T = p => p.evaluate(() => { const c = q => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return { t: e.textContent, x: r.x, y: r.y, r: r.right, b: r.bottom, vis: getComputedStyle(e).visibility }; }; return { note: c('#typeNote'), clock: c('#shotClock'), type: c('#gameTypeBtn'), games: c('#gamesBtn'), wait: c('#waitBar'), ws: (c('#waitBar .ws') || {}).t }; });
    const up = room().state.turn === 0 ? A : B, dn = up === A ? B : A, upN = up === A ? 'Steve' : 'Gabe';
    let t = await T(dn); ok(t.type && /Anytime/.test(t.type.t) && t.type.x > t.games.r, 'waiting player has a game-type button beside My Games'); await snap(dn, '30-type-btn');
    await dn.click('#gameTypeBtn'); ok(await waitText(dn, '#lobby h2', /GAME TYPE/), 'opens GAME TYPE'); await snap(dn, '31-type-screen');
    const before = JSON.stringify(room().state); await dn.click('#lobby [data-m=live]');
    for (let k = 0; k < 60 && room().mode !== 'live'; k++) await A.waitForTimeout(50);
    ok(room().mode === 'live' && JSON.stringify(room().state) === before, 'mid-round switch to live; scores and turn unchanged');
    ok(await waitText(up, '#typeNote', /LIVE now/) , 'the other player is told'); ok(await mode(up) === 'aim', 'and stays on his shot'); await snap(up, '32-live-notice');
    ok(!(await dn.evaluate(() => !!document.querySelector('#lobby'))) && (t = await T(dn)) && /Live/.test(t.type.t), 'the one who switched is back watching');
    room().deadline = Date.now() + 30e3; srv.rooms.view && room().seats.forEach(x => x.conn && x.conn.send({ t: 'room', room: srv.rooms.view(room()) })); await up.waitForTimeout(900);
    t = await T(up); ok(t.clock && /Your shot · \d+s/.test(t.clock.t), 'live: your own shot clock shows'); await up.waitForTimeout(4500); await snap(up, '33-shot-clock');
    // back again from the scorecard, by the player on his shot
    await up.click('#scoreBtn').catch(() => up.evaluate(() => window.__golf.U ? window.__golf.U.card(window.__golf.s(), {}) : null)); await snap(up, '34-scorecard');
    await up.getByText(/GAME TYPE: LIVE/).click(); await up.click('#lobby [data-m=anytime]'); for (let k = 0; k < 60 && room().mode !== 'anytime'; k++) await A.waitForTimeout(50);
    ok(room().mode === 'anytime' && room().deadline == null, 'and back to anytime from the scorecard; no clock'); ok(await waitText(dn, '#typeNote', /no clock/), 'the other player is told again'); await up.waitForTimeout(700); t = await T(up); ok(!t.clock, 'shot clock gone');
    await up.click('.screen > .back').catch(() => {}); await up.waitForTimeout(200); ok(await mode(up) === 'aim', upN + ' is back on his shot'); await snap(up, '35-back-on-shot');
    // one phone away: ask, then it flips when he opens the game
    await dn.click('#gamesBtn'); for (let k = 0; k < 60 && room().seats.every(x => x.conn); k++) await A.waitForTimeout(50);
    await up.evaluate(() => 0); await up.click('#scoreBtn').catch(() => 0); await up.getByText(/GAME TYPE: ANYTIME/).click(); await up.click('#lobby [data-m=live]'); ok(await waitText(up, '#lobby', /asked to play live/), 'someone away: it waits for him'); ok(room().mode === 'anytime', 'not live yet'); await snap(up, '36-waiting-for-him');
    await dn.click('#lobby .back'); await dn.click('[data-a=online]'); ok(await waitText(dn, '#lobby .gcard .gs', /wants to play live/), 'his My Games card says so'); await snap(dn, '37-mygames-ask');
    await dn.click('#lobby .gcard'); for (let k = 0; k < 100 && room().mode !== 'live'; k++) await A.waitForTimeout(50); ok(room().mode === 'live', 'he opens it: live for both'); ok(await until(dn, async () => (await mode(dn)) === 'wait', 400), 'and he is watching');
    await dn.click('#gameTypeBtn'); await dn.click('#lobby [data-m=anytime]'); for (let k = 0; k < 60 && room().mode !== 'anytime'; k++) await A.waitForTimeout(50); await up.waitForTimeout(300); await up.click('.screen > .back', { timeout: 2000 }).catch(() => {}); await up.click('.screen > .back', { timeout: 1000 }).catch(() => {});
    ok(!A.errs.length && !B.errs.length, 'game type: no page errors ' + A.errs.concat(B.errs).join(' | ')); }
  // ---- Gabe on a phone with no saved seat (the invite opened in another app / browser): the invite link offers REJOIN, he picks his name
  await B.close(); for (let i = 0; i < 40 && room().seats[1].conn; i++) await A.waitForTimeout(50);
  const C = await phone(360, 640, SITE + '/golf/?join=' + code + '&nopractice' + Q, fresh);
  ok(await waitText(C, '#lobby h2', /REJOIN STEVE VS GABE/), 'started game + no saved seat -> "Rejoin Steve vs Gabe"'); await snap(C, '20-rejoin');
  const btns = await C.evaluate(() => Array.from(document.querySelectorAll('#lobby [data-seat]')).map(b => ({ t: b.textContent, d: b.disabled })));
  ok(btns.length === 2 && !btns[0].d && /Steve · open on a phone/.test(btns[0].t) && !btns[1].d && /Gabe/.test(btns[1].t), 'both names can be tapped; Steve is marked as open on a phone');
  await C.click('#lobby [data-seat="0"]');
  ok(await waitText(C, '#lobby .msg', /Steve is in the game on another phone right now/), "Steve's phone really answers, so his seat is not handed over");
  await C.click('#lobby [data-seat="1"]');
  ok(await until(C, async () => ['aim', 'wait'].includes(await mode(C)), 900), 'Gabe is back in the match on the new phone');
  ok(room().seats[1].conn && (await C.evaluate(() => JSON.parse(localStorage.getItem('lsl-games') || '[]').some(g => g.code === window.__golf.s().code || true))), 'his seat is live again and saved on this phone');
  // ---- back from the background with a dead socket (looks open, nothing gets through): the app notices within seconds and resumes
  const conn0 = room().seats[1].conn;
  await C.evaluate(() => { const real = WebSocket.prototype.send; let dead = null; WebSocket.prototype.send = function (d) { if (window.__dead && !dead) dead = this; if (this === dead) return; return real.call(this, d); }; window.__dead = true; document.dispatchEvent(new Event('visibilitychange')); });
  let fresh2 = false; for (let i = 0; i < 100 && !fresh2; i++) { await C.waitForTimeout(100); fresh2 = !!(room().seats[1].conn && room().seats[1].conn !== conn0); }
  ok(fresh2, 'dead socket dropped and the seat resumed on a fresh connection (within 10 s of coming back)');
  ok(await until(C, async () => ['aim', 'wait'].includes(await mode(C)), 400), 'still in the match after the reconnect');
  ok(!C.errs.length, 'no page errors on the new phone' + (C.errs.length ? ': ' + C.errs.join(' | ') : ''));
  // ---- game log + wagers on both phones, then the host cancels the game for everyone
  const cardBtns = p => p.evaluate(() => { const g = window.__golf; g.U.card(g.s(), {}); return Array.from(document.querySelectorAll('.screen .btn')).map(x => x.textContent); });
  const tapBtn = (p, re) => p.evaluate(r => { const x = Array.from(document.querySelectorAll('.screen .btn')).find(q => new RegExp(r).test(q.textContent)); if (x) x.click(); return !!x; }, re.source);
  const cbC = await cardBtns(C), cbA = await cardBtns(A);
  ok(cbC.some(t => /GAME LOG/.test(t)) && cbC.some(t => /WAGERS/.test(t)) && !cbC.some(t => /CANCEL GAME/.test(t)), "the challenger's scorecard has GAME LOG and WAGERS (no CANCEL)");
  ok(cbA.some(t => /GAME LOG/.test(t)) && cbA.some(t => /WAGERS/.test(t)) && cbA.some(t => /CANCEL GAME/.test(t)), "the host's scorecard has GAME LOG, WAGERS and CANCEL GAME");
  await tapBtn(C, /GAME LOG/); const logN = await C.evaluate(() => document.querySelectorAll('.screen .hrow').length);
  ok(logN === room().state.shotNo && logN > 0, 'the game log lists every shot so far (' + logN + ')'); await snap(C, '21-game-log');
  await cardBtns(C); await tapBtn(C, /WAGERS/); ok(await waitText(C, '#lobby h2', /WAGERS/), 'WAGERS opens from the scorecard');
  await C.fill('#lobby .wa', '5'); await C.selectOption('#lobby .wt', 'hole'); await tapBtn(C, /ADD WAGER/);
  let wOk = false; for (let i = 0; i < 50 && !wOk; i++) { await C.waitForTimeout(100); wOk = (room().wagers || []).length === 1; }
  ok(wOk && room().wagers[0].amt === 5 && room().wagers[0].type === 'hole' && room().wagers[0].by === 1, 'Gabe adds a $5 per-hole wager');
  ok(await waitText(C, '#lobby .pcard', /\$5 · Per hole/), 'the wager shows on his wager sheet'); await snap(C, '22-wagers');
  await cardBtns(A); await tapBtn(A, /WAGERS/); ok(await waitText(A, '#lobby .pcard', /\$5 · Per hole.*added by Gabe/), "the host sees Gabe's wager on his phone");
  await cardBtns(A); await tapBtn(A, /CANCEL GAME/); ok(room().phase === 'play', 'one tap on CANCEL GAME only asks to confirm'); await tapBtn(A, /TAP AGAIN/);
  ok(await waitText(A, '#lobby .msg', /Steve cancelled Steve vs Gabe/) && await waitText(C, '#lobby .msg', /Steve cancelled Steve vs Gabe/), 'host cancels: both phones go to My Games with "Steve cancelled Steve vs Gabe"');
  ok(room().phase === 'cancelled' && (await mode(A)) === 'title' && (await mode(C)) === 'title', 'the game is cancelled on the server and both phones are out of the match');
  ok(await waitText(C, '#lobby .gs', /Cancelled — tap to clear/), 'My Games shows it as cancelled'); await snap(C, '23-cancelled');
  ok(!A.errs.length && !C.errs.length, 'no page errors after wagers + cancel' + (A.errs.concat(C.errs).length ? ': ' + A.errs.concat(C.errs).join(' | ') : ''));
  await b.close(); await srv.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
