// GOLF PEOPLE (Dec 25 2026, Steve: "Can you allow to invite anyone that has signed up the same way"): everyone with a signed-in golf profile can be
// invited by name; the alert opens their app and joins (rooms.js invite). Names, ball colour and last-played day only: never a phone number, a
// balance or whether they play the casino. You must be signed in to see the list. Anyone can switch invites off (profile.noInv).
//   POST /golf/people  {t}                     -> {people:[{id, name, color, at}]}
//   POST /golf/invites {t}                     -> {inv:[{code, title, by}]}   invites still open, waiting for me
//   POST /golf/alerts  {t, sub} | {t, off:endpoint}   this phone's alerts for my account (not one game)
'use strict';
const ACCT = 'golf-acct', INBOX = 'app:golf-inv', HOUR = 3600e3;
function createPeople(cfg) {
  const { db, store, looks } = cfg, now = cfg.now || Date.now, sent = new Map(); // sent: inviter id -> times in the last hour
  const goodSub = s => s && typeof s.endpoint === 'string' && /^https:\/\//.test(s.endpoint) && s.endpoint.length <= 1000 && s.keys && typeof s.keys.p256dh === 'string' && typeof s.keys.auth === 'string';
  const me = t => typeof t === 'string' && t && t.length < 200 ? db.get(t) : null;
  // may this account invite that person? -> {ok, id, games} or {ok:false, msg}
  async function target(pt, id) {
    const p = await me(pt); if (!p) return { ok: false, msg: 'Sign in first.' }; id = Number(id); if (!Number.isSafeInteger(id) || id === Number(p.id)) return { ok: false, msg: 'That is you.' };
    const L = (sent.get(p.id) || []).filter(x => now() - x < HOUR); if (L.length >= 40) return { ok: false, msg: 'That is a lot of invites. Try again in an hour.' };
    const pr = await db.getGst(id, 'app:golf'); if (!pr) return { ok: false, msg: 'That player is gone.' }; if (pr.noInv) return { ok: false, msg: 'Not taking invites right now' };
    L.push(now()); sent.set(p.id, L); return { ok: true, id, games: (Array.isArray(pr.games) ? pr.games : []).filter(g => g && g.code && g.token).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 12) };
  }
  async function leave(id, inv) { const L = ((await db.getGst(id, INBOX)) || []).filter(x => x.code !== inv.code && now() - x.at < 14 * 24 * HOUR).slice(-9); L.push(Object.assign({ at: now() }, inv)); await db.setGst(id, INBOX, L); }
  const subs = id => store.listPush(ACCT, String(id), 0), dropSub = (id, ep) => store.deletePush(ACCT, String(id), 0, ep);
  async function handle(req, res, u) {
    const out = (c, j) => { res.writeHead(c, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(j)); };
    try {
      if (req.method !== 'POST') return out(405, { error: 'post' });
      const raw = await new Promise(r => { let s = ''; req.on('data', d => { s += d; if (s.length > 8000) req.destroy(); }); req.on('end', () => r(s)); req.on('error', () => r('')); }); let b = {}; try { b = JSON.parse(raw || '{}') || {}; } catch (e) {}
      const p = await me(b.t); if (!p) return out(404, { error: 'Sign in first' });
      if (u === '/golf/people') { const L = (await db.golfPeople(300)).filter(x => Number(x.id) !== Number(p.id) && !x.noInv && x.name); if (looks) await looks.load(L.map(x => x.id)).catch(() => {}); return out(200, { people: L.map(x => ({ id: Number(x.id), name: String(x.name).slice(0, 14), color: /^#[0-9a-f]{3,8}$/i.test(x.color || '') ? x.color : '#ffffff', at: x.at || 0, ...(looks ? { look: looks.of(x.id) } : {}) })) }); }
      if (u === '/golf/invites') { const inv = []; for (const x of ((await db.getGst(p.id, INBOX)) || []).slice(-5)) { const r = await cfg.peek(x.code).catch(() => null); if (r && r.phase === 'lobby' && r.seats.length < 8) inv.push({ code: x.code, title: r.title, by: x.by }); } return out(200, { inv: inv.reverse() }); }
      if (u === '/golf/alerts') { if (typeof b.off === 'string') { await dropSub(p.id, b.off); return out(200, { ok: true }); } if (!goodSub(b.sub)) return out(400, { error: 'sub' });
        await store.putPush(ACCT, String(p.id), 0, { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.keys.p256dh.slice(0, 200), auth: b.sub.keys.auth.slice(0, 100) } }); return out(200, { ok: true }); }
      out(404, { error: 'not found' });
    } catch (e) { console.error('people', e && e.message); try { out(500, { error: 'server' }); } catch (x) {} }
  }
  return { handle, target, leave, subs, dropSub, PATHS: ['/golf/people', '/golf/invites', '/golf/alerts'] };
}
module.exports = { createPeople, ACCT };
