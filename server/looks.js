// GOLFER LOOKS (Dec 27 2026, Steve: "Upload photo and play resembles player" / "Photos we can add to the app for each persons profile" / "They can be
// there on the leaders board and certainly while playing a game"). The phone turns the photo into a golfer; the photo itself never comes here, only
// the golfer's face texture (<= 60 KB), a small picture (<= 14 KB) and a few numbers. One per account. The id is random and changes on every save, so
// pictures can be cached forever and a removed one is gone. Phones never tell the server whose look they have: seats and board rows carry the account
// (private), and the server fills in that account's current id.
//   POST /golf/look {t, look, face, pic} -> {ok, id}     POST /golf/look/remove {t} -> {ok}   (owner: x-casino-key + {id})
//   GET  /golf/look/mine?t= -> {id, look}                GET  /golf/look/<id> -> {look}       GET /golf/look/<id>/face.jpg | pic.jpg
'use strict';
const crypto = require('crypto');
const FACE = 62e3, PIC = 15e3, STYLES = ['none', 'short', 'full', 'long', 'bald'];
function jpegSize(b) { // {w,h} of a real JPEG, else null
  if (!b || b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) return null; const m = b[i + 1]; if (m === 0xff) { i++; continue; } if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; if (m === 0xda || m === 0xd9) return null; const n = b.readUInt16BE(i + 2); if (n < 2) return null; i += 2 + n; }
  return null; }
// the outfit: colours for shirt, stripe, slacks, shoes and belt (each optional), pat 1 stripes / 2 chest band
function fitOf(f) { if (!f || typeof f !== 'object' || Array.isArray(f)) return null; const o = {}, ok = c => Array.isArray(c) && c.length === 3 && c.every(v => typeof v === 'number' && isFinite(v)); for (const k of ['shirt', 'shirt2', 'pants', 'shoes', 'belt']) if (ok(f[k])) o[k] = f[k].map(v => Math.round(Math.min(255, Math.max(0, v)))); if (f.pat === 1 || f.pat === 2) o.pat = f.pat; return Object.keys(o).length ? o : null; }
function cleanLook(l) { if (!l || typeof l !== 'object' || Array.isArray(l)) return null;
  const num = (v, a, b, d) => typeof v === 'number' && isFinite(v) ? Math.round(Math.min(b, Math.max(a, v)) * 1000) / 1000 : d, rgb = (c, d) => Array.isArray(c) && c.length === 3 ? c.map((v, i) => Math.round(num(v, 0, 255, d[i]))) : d;
  return { v: 1, skin: rgb(l.skin, [198, 146, 112]), hair: rgb(l.hair, [46, 32, 24]), hairStyle: STYLES.includes(l.hairStyle) ? l.hairStyle : 'short', cap: l.cap !== false, glasses: l.glasses === true, ...(Array.isArray(l.shades) ? { shades: rgb(l.shades, [30, 40, 60]) } : {}), ...(Array.isArray(l.capCol) ? { capCol: rgb(l.capCol, [30, 36, 48]) } : {}), beard: num(l.beard, 0, 1, 0), ...(l.beardLen != null ? { beardLen: num(l.beardLen, 0, 1, 0.25) } : {}), ...(l.beardAdd === true ? { beardAdd: true } : {}), build: num(l.build, -1, 1.3, 0), ...(fitOf(l.fit) ? { fit: fitOf(l.fit) } : {}), shape: (Array.isArray(l.shape) ? l.shape : []).slice(0, 48).map(v => num(v, -3, 3, 0)) }; }
function createLooks(cfg) {
  const { store, db } = cfg, now = cfg.now || Date.now, ids = new Map(), hits = new Map(); let changed = () => {}; // ids: account -> look id or null (null = known to have none)
  const of = pid => (pid != null && ids.get(Number(pid))) || null;
  async function load(pids) { const want = [...new Set(pids.filter(p => p != null).map(Number))].filter(p => !ids.has(p)); if (!want.length) return false; if (ids.size > 20000) ids.clear();
    const m = await store.lookIds(want); want.forEach(p => { if (!ids.has(p)) ids.set(p, m[p] || null); }); return want.some(p => m[p]); }
  const who = async t => { const p = typeof t === 'string' && t && t.length < 200 ? await db.get(t) : null; return p ? Number(p.id) : null; };
  async function me(t) { const pid = await who(t); if (pid == null) return null; const pr = await db.getGst(pid, 'app:golf'); return { pid, name: String((pr && pr.name) || '').trim().toLowerCase() }; }
  const set = (pid, id) => { ids.set(pid, id); try { changed(pid); } catch (e) { console.error('looks', e && e.message); } };
  // rounds already on the boards from online games this account can prove it sat in (its seat token), so old records get the picture too
  async function claim(pid) { const pr = await db.getGst(pid, 'app:golf'); for (const g of ((pr && Array.isArray(pr.games) && pr.games) || []).filter(g => g && g.code && g.token).slice(-40)) { const d = await store.getRoom('golf', String(g.code).toUpperCase()); const i = d && d.seats ? d.seats.findIndex(s => s.token && s.token === g.token) : -1; if (i >= 0) await store.boardClaim('golf', pid, 'room:' + d.code + ':', i); } }
  async function handle(req, res, u) {
    const out = (c, j) => { res.writeHead(c, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(j)); };
    try {
      if (req.method === 'GET') {
        if (u === '/golf/look/mine') { const pid = await who(new URL(req.url, 'http://x').searchParams.get('t')); if (pid == null) return out(404, { error: 'Sign in first' }); const r = await store.lookBy(pid); return out(200, r ? { id: r.id, look: r.look } : { id: null }); }
        const m = u.match(/^\/golf\/look\/([0-9a-f]{24})(?:\/(face|pic)\.jpg)?$/); if (!m) return out(404, { error: 'not found' });
        res.setHeader('Access-Control-Allow-Origin', '*'); const r = await store.lookGet(m[1], m[2] || 'look'); if (!r) return out(404, { error: 'gone' });
        const b = m[2] ? r : Buffer.from(JSON.stringify({ look: r })); res.writeHead(200, { 'content-type': m[2] ? 'image/jpeg' : 'application/json', 'content-length': b.length, 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'cross-origin', 'cache-control': 'public, max-age=604800, immutable' }); return res.end(b); }
      if (req.method !== 'POST') return out(405, { error: 'post' });
      let len = 0; const ch = []; for await (const c of req) { len += c.length; if (len > 180e3) return out(413, { error: 'That picture is too big' }); ch.push(c); }
      let b = {}; try { b = JSON.parse(Buffer.concat(ch).toString('utf8')) || {}; } catch (e) { return out(400, { error: 'Bad request' }); }
      const hk = String(req.headers['x-casino-key'] || ''); if (u === '/golf/look/remove' && cfg.key && hk) { const A = crypto.createHash('sha256').update(hk).digest(), B = crypto.createHash('sha256').update(cfg.key).digest(); if (!crypto.timingSafeEqual(A, B)) return out(403, { error: 'key' }); const pid = await store.lookOwner(String(b.id || '')); if (pid == null) return out(404, { error: 'gone' }); await store.lookDel(pid); set(Number(pid), null); return out(200, { ok: true }); }
      const pid = await who(b.t); if (pid == null) return out(404, { error: 'Sign in first' });
      if (u === '/golf/look/remove') { await store.lookDel(pid); set(pid, null); return out(200, { ok: true }); }
      if (u !== '/golf/look') return out(404, { error: 'not found' });
      const L = (hits.get(pid) || []).filter(x => now() - x < 3600e3); if (L.length >= 30) return out(429, { error: 'Lots of changes. Try again in an hour.' }); L.push(now()); hits.set(pid, L); if (hits.size > 5000) hits.clear();
      const look = cleanLook(b.look), img = (s, max, side) => { if (typeof s !== 'string') return null; const x = Buffer.from(s, 'base64'), z = x.length <= max ? jpegSize(x) : null; return z && z.w <= side && z.h <= side && z.w >= 16 && z.h >= 16 ? x : null; }, face = img(b.face, FACE, 1024), pic = img(b.pic, PIC, 256);
      if (!look || !face || !pic) return out(400, { error: "That picture didn't work. Try another one." });
      const id = crypto.randomBytes(12).toString('hex'); await store.lookPut(pid, { id, look, face, pic }); set(pid, id); claim(pid).catch(e => console.error('looks claim', e && e.message));
      return out(200, { ok: true, id });
    } catch (e) { console.error('looks', e && e.message); try { out(500, { error: "Couldn't save that right now. Try again." }); } catch (x) {} }
  }
  return { handle, of, load, who, me, claim, onChange: f => { changed = f; }, owns: u => u === '/golf/look' || u.startsWith('/golf/look/') };
}
module.exports = { createLooks, cleanLook, jpegSize };
