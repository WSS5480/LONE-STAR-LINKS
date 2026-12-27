// node people.test.js — invite anyone who has signed up (Dec 25 2026)
'use strict';
process.chdir(__dirname);
const Net = require('../net.js'), WS = require('ws'), { startServer } = require('./server'), { memoryStore } = require('./store');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } }, w = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const sent = [], store = memoryStore(), s = await startServer({ port: 0, store, env: { ALLOWED_ORIGINS: '' }, pushSend: async (sub, p) => { if (/dead/.test(sub.endpoint)) { const e = new Error('gone'); e.statusCode = 410; throw e; } sent.push([sub.endpoint, p]); } }), H = 'http://127.0.0.1:' + s.port;
  const post = (u, b) => fetch(H + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async r => Object.assign(await r.json(), { status: r.status })), mk = () => Net.ws(H, { WebSocket: WS });
  const signup = async (name, prof) => { const j = await post('/casino/join', { name }); if (prof) await post('/casino/profile', { t: j.t, app: 'golf', profile: Object.assign({ v: 1, name, color: '#ff0000', games: [], history: [], at: Date.now() }, prof) }); return j.t; };
  const st = await signup('Steve', {}), rt = await signup('Rick', {}), ot = await signup('Offie', { noInv: true }), ct = await signup('CasinoOnly');
  ok((await post('/golf/people', { t: 'nope' })).status === 404, 'must be signed in'); const P = (await post('/golf/people', { t: st })).people;
  ok(P.length === 1 && P[0].name === 'Rick', 'golf profiles only, not me, not opted out: ' + JSON.stringify(P)); ok(Object.keys(P[0]).sort().join() === 'at,color,id,look,name', 'names only, nothing private'); const rid = P[0].id;
  const a = mk(), j = await a.create({ name: 'Steve' }, { mode: 'anytime', title: 'Night' });
  let m = await a.inviteTo(rid, st); ok(m.ok && m.n === 0, 'no alerts on: still waits for him'); ok((await post('/golf/invites', { t: rt })).inv.some(x => x.code === j.code && x.by === 'Steve'), 'waiting in his account'); ok(!(await post('/golf/invites', { t: st })).inv.length, 'and in nobody else\'s');
  const sub = e => ({ endpoint: 'https://p.example/' + e, keys: { p256dh: 'a', auth: 'b' } }); await post('/golf/alerts', { t: rt, sub: sub('phone') }); await post('/golf/alerts', { t: rt, sub: sub('dead') });
  m = await a.inviteTo(rid, st); ok(m.ok && m.n === 1 && sent[0][0].endsWith('/phone') && sent[0][1].url === './?join=' + j.code + '&yes=1', 'account alert'); ok((await store.listPush('golf-acct', String(rid), 0)).length === 1, 'a dead phone is dropped');
  // alerts turned on for one of his games before today also count, once per phone
  const g = mk(), old = mk(); const oj = await old.create({ name: 'X' }, {}); await g.join(oj.code, { name: 'Rick' }); g.pushSub(sub('phone')); g.pushSub(sub('tablet')); await w(100); await post('/casino/profile', { t: rt, app: 'golf', profile: { v: 1, name: 'Rick', games: [{ code: oj.code, token: g.info.token, at: 1 }], at: 5 } }); sent.length = 0;
  m = await a.inviteTo(rid, st); ok(m.n === 2 && sent.length === 2, 'his game alerts count too, each phone once: ' + m.n); ok(/3 times/.test((await a.inviteTo(rid, st)).msg), 'three asks per game');
  ok(!(await a.inviteTo(rid + 1, st)).ok, 'opted out: refused'); ok(!(await a.inviteTo(999, st)).ok, 'nobody: refused'); const b = mk(); await b.create({ name: 'Z' }, {}); ok(/Sign in/.test((await b.inviteTo(rid, 'bad')).msg), 'not signed in: refused');
  await post('/golf/alerts', { t: rt, off: sub('phone').endpoint }); ok((await store.listPush('golf-acct', String(rid), 0)).length === 0, 'signing out stops the alerts'); await a.cancel(); await w(60); ok(!(await post('/golf/invites', { t: rt })).inv.length, 'a cancelled game is no longer offered');
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
