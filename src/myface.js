// Lone Star Links — players' own golfers: the looks other players have saved (Looks), the round picture beside a name (ava), and the MY GOLFER
// screen in the profile (add / take a photo, see the golfer live, cap / hair / build / skin, save, remove). Dec 27 2026, Steve: "Photos we can
// add to the app for each persons profile." The photo work itself is src/face.js, loaded only when a photo is picked.
// Server: POST /golf/look {t, look, face, pic} -> {ok, id} · POST /golf/look/remove {t} · GET /golf/look/mine?t= · GET /golf/look/<id> · <id>/face.jpg · <id>/pic.jpg
import * as THREE from './three.module.min.js';
import { Golfer } from './golfer.js';

const MINE = 'lsl-look', OKD = 'lsl-photo-ok', isId = id => typeof id === 'string' && /^[0-9a-f]{24}$/.test(id);
export const Looks = {
  stage: false, base: () => '', token: () => '', got: new Map(), local: new Map(), onMine: null,
  init(o) { Object.assign(this, o); try { const m = JSON.parse(localStorage.getItem(MINE) || 'null'); this._mine = m && isId(m.id) && m.look ? m : null; } catch (e) { this._mine = null; } },
  get mine() { return this.token() ? this._mine || null : null; },
  setMine(m) { const was = (this.mine || {}).id; this._mine = m && isId(m.id) ? m : null; try { if (this._mine) localStorage.setItem(MINE, JSON.stringify(this._mine)); else localStorage.removeItem(MINE); } catch (e) {} if (this._mine) this.got.set(this._mine.id, Promise.resolve(this.full(this._mine))); if (was !== (this.mine || {}).id && this.onMine) this.onMine(); },
  full(m) { return { id: m.id, look: m.look, face: (this.local.get(m.id) || {}).face || this.url(m.id, 'face') }; },
  url(id, k) { return this.base() + '/golf/look/' + id + '/' + k + '.jpg'; },
  pic(id) { return (this.local.get(id) || {}).pic || this.url(id, 'pic'); },
  pull() { const t = this.token(); if (!t || !this.base()) return Promise.resolve(null); return fetch(this.base() + '/golf/look/mine?t=' + encodeURIComponent(t)).then(r => r.ok ? r.json() : null).then(j => { if (!j || t !== this.token()) return this.mine; this.setMine(j.id ? j : null); return this.mine; }, () => this.mine); },
  get(id) { if (!isId(id)) return Promise.resolve(null); if (this.got.has(id)) return this.got.get(id);
    const p = fetch(this.base() + '/golf/look/' + id).then(r => { if (!r.ok) throw new Error('look ' + r.status); return r.json(); }).then(j => j && j.look ? this.full({ id, look: j.look }) : null).catch(e => { setTimeout(() => this.got.delete(id), 15000); return null; });
    this.got.set(id, p); if (this.got.size > 60) this.got.delete(this.got.keys().next().value); return p; }
};
// the round picture (ringed in the player's ball colour), or the plain coloured ball when there is none / it can't load
export function ava(id, color, px, dot, style) {
  const c = /^(#[0-9a-f]{3,8}|rgba?\([\d., ]+\))$/i.test(color || '') ? color : '#ffffff', ball = `<span class="dot" style="background:${c};width:${dot || 12}px;height:${dot || 12}px;${style || ''}"></span>`; if (!isId(id)) return ball;
  return `<span class="ava" style="width:${px}px;height:${px}px;border-color:${c};background:${c};${style || ''}"><img alt="" src="${Looks.pic(id)}" onerror="this.parentNode.className='dot';this.parentNode.style.width=this.parentNode.style.height='${dot || 12}px';this.remove()"></span>`;
}
const b64 = b => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = bad; r.readAsDataURL(b); });
const css = `
.ava { display:inline-block; flex:none; border-radius:50%; border:2px solid #fff; overflow:hidden; box-sizing:border-box; vertical-align:middle; box-shadow:0 1px 3px rgba(0,0,0,.5); } .ava img { display:block; width:100%; height:100%; object-fit:cover; }
#lobby .mg { position:relative; width:100%; height:min(300px,38vh); border-radius:14px; overflow:hidden; background:linear-gradient(#a9cdea,#dcebf0 58%,#6f9a4a 59%,#4f7d33); margin:0 0 10px; touch-action:none; } #lobby .mg canvas { display:block; width:100%; height:100%; }
#lobby .mg .zoom { position:absolute; right:8px; bottom:8px; height:36px; padding:0 14px; border-radius:18px; border:0; background:rgba(8,16,10,.72); color:#fff; font:900 13px system-ui,sans-serif; } #lobby .mg .load { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-weight:900; font-size:16px; color:#10261a; text-align:center; padding:0 20px; }
#lobby .opt { display:flex; align-items:center; gap:8px; margin:8px 0; } #lobby .opt > b { width:62px; flex:none; font-size:13px; font-weight:900; color:#cfdcc6; } #lobby .opt .seg { flex:1; display:flex; gap:6px; }
#lobby .seg button { flex:1; min-width:0; height:44px; border-radius:11px; border:2px solid rgba(255,255,255,.14); background:rgba(255,255,255,.06); color:#fff; font:900 13px system-ui,sans-serif; padding:0 2px; } #lobby .seg button:nth-child(n):nth-last-child(n+5), #lobby .seg button:nth-child(5), #lobby .seg button:nth-child(4):nth-last-child(2), #lobby .seg button:nth-child(3):nth-last-child(3), #lobby .seg button:nth-child(2):nth-last-child(4) { font-size:11.5px; } #lobby .seg button.on { border-color:var(--gold); background:rgba(255,207,63,.16); color:var(--gold); }
#lobby .seg.hues button { min-width:0; border-radius:50%; flex:0 1 34px; width:auto; height:auto; aspect-ratio:1; padding:0; } #lobby .seg.hues { justify-content:space-between; gap:2px; } #lobby .seg.hues button.on { border-color:#ffcf3f; box-shadow:0 0 0 2px #ffcf3f; }
#lobby .savebar { position:sticky; bottom:-16px; margin:10px -14px -16px; padding:8px 14px 14px; background:linear-gradient(rgba(14,28,20,0),rgba(14,28,20,.97) 22%); z-index:3; } #lobby .savebar .msg { margin:0 0 4px; } #lobby .savebar .btn { margin:0; }
#lobby .opt input[type=range] { flex:1; height:44px; accent-color:#ffcf3f; margin:0; min-width:0; touch-action:pan-x; } #lobby .opt small { font-size:11px; font-weight:800; color:#b9c9b0; }
#lobby .tick { display:flex; gap:12px; align-items:center; min-height:52px; padding:8px 12px; margin:10px 0; border-radius:12px; background:rgba(255,255,255,.07); border:1px solid var(--line); font-weight:800; font-size:15px; text-align:left; } #lobby .tick input { width:28px; height:28px; flex:none; accent-color:#ffcf3f; margin:0; }
#lobby .bigava { text-align:center; margin:4px 0 10px; } #lobby .mebtn { display:flex; align-items:center; gap:14px; width:100%; padding:10px 12px; border-radius:14px; border:2px solid var(--gold); background:rgba(255,207,63,.12); color:#fff; font:900 18px system-ui,sans-serif; font-style:italic; text-align:left; margin:8px 0 12px; } #lobby .mebtn small { display:block; font:700 12px system-ui,sans-serif; color:#b9c9b0; margin-top:2px; }
#lobby .spin { width:44px; height:44px; margin:22px auto 8px; border-radius:50%; border:5px solid rgba(255,255,255,.2); border-top-color:var(--gold); animation:mgspin .9s linear infinite; } @keyframes mgspin { to { transform:rotate(360deg); } }
#lobby .noface { width:104px; height:104px; margin:0 auto; border-radius:50%; background:radial-gradient(circle at 50% 38%,#cfdcc6 0 20%,transparent 21%),radial-gradient(ellipse at 50% 100%,#cfdcc6 0 42%,transparent 43%),rgba(255,255,255,.12); border:3px solid var(--line); box-sizing:border-box; }`;
export function addCss() { if (!document.getElementById('myfaceCss')) { const s = document.createElement('style'); s.id = 'myfaceCss'; s.textContent = css; document.head.appendChild(s); } }

// standing easy, facing the camera, arms down, no club
const AX = { L: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.62), R: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.62) };
function stand(I) { I.bones.forEach((b, i) => { b.quaternion.identity(); if (!i) b.position.copy(I.rest[0]); }); for (const s of ['L', 'R']) { const b = I.bones[I.ix['upperarm.' + s]]; if (b) b.quaternion.copy(AX[s]); } I.body.position.set(0, 0, 0); ['shaft', 'grip', 'clubHead', 'stick', 'contact'].forEach(k => { if (I[k]) I[k].visible = false; }); }
// ---------------------------------------------------------------- a small stage with its own golfer, for the MY GOLFER screen
function stage(box, color) {
  const cvs = document.createElement('canvas'); box.appendChild(cvs); const rn = new THREE.WebGLRenderer({ canvas: cvs, antialias: true, alpha: false }), sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(24, 1, 0.05, 30); let dead = false, yaw = 0.35, body = false, drag = null, at = 0, k = 0;
  rn.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); rn.toneMapping = THREE.ACESFilmicToneMapping; rn.toneMappingExposure = 1.05; rn.outputColorSpace = THREE.SRGBColorSpace; { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256); [[0, '#a9cdea'], [0.58, '#dcebf0'], [0.59, '#6f9a4a'], [1, '#4f7d33']].forEach(([a, q]) => g.addColorStop(a, q)); x.fillStyle = g; x.fillRect(0, 0, 4, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; sc.background = t; } // (painted, not see-through: soft hair edges would let the page show)
  sc.add(new THREE.HemisphereLight(0xe4e8ee, 0x8c8278, 1.9)); const sun = new THREE.DirectionalLight(0xfff0dc, 2.5); sun.position.set(-2.2, 3, 4); sc.add(sun);
  const g = new Golfer(null); g.setColor(color); g.setClub('7I'); sc.add(g.group); g.ready.then(() => { const h = g.head && g.head.hairMat; if (h) { h.blending = THREE.CustomBlending; h.blendSrc = THREE.OneFactor; h.blendDst = THREE.ZeroFactor; h.blendSrcAlpha = THREE.ZeroFactor; h.blendDstAlpha = THREE.OneFactor; h.needsUpdate = true; } }).catch(() => {}); /* soft hair edges must not make holes in this picture (the page behind showed through a gray beard as green) */ const stop = () => { if (dead) return; dead = true; Looks.stage = false; sc.traverse(o => { if (o.geometry) o.geometry.dispose(); [].concat(o.material || []).forEach(m => { ['map', 'normalMap', 'bumpMap'].forEach(t => m[t] && m[t].dispose()); m.dispose(); }); if (o.skeleton) o.skeleton.dispose(); }); rn.dispose(); try { rn.forceContextLoss(); } catch (e) {} cvs.remove(); };
  cvs.addEventListener('pointerdown', e => { drag = e.clientX; try { cvs.setPointerCapture(e.pointerId); } catch (x) {} }); cvs.addEventListener('pointermove', e => { if (drag == null) return; yaw += (e.clientX - drag) * 0.012; drag = e.clientX; at = performance.now(); }); ['pointerup', 'pointercancel'].forEach(n => cvs.addEventListener(n, () => { drag = null; }));
  const P = new THREE.Vector3(), Q = new THREE.Vector3(), t0 = performance.now();
  const draw = () => { if (dead) return; if (!cvs.isConnected) return stop(); requestAnimationFrame(draw); const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; if (cvs.width !== Math.round(w * rn.getPixelRatio()) || cvs.height !== Math.round(h * rn.getPixelRatio())) { rn.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    if (!g.real) return; const I = g.impl; stand(I); g.group.updateMatrixWorld(true); const hb = I.bones[I.ix.head]; P.setFromMatrixPosition(hb.matrixWorld); k += ((body ? 1 : 0) - k) * 0.14; const y = yaw + (drag == null && performance.now() - at > 2500 ? Math.sin((performance.now() - t0) / 2600) * 0.45 : 0);
    Q.set(0, 0, 0).setFromMatrixPosition(I.bones[I.ix.spine05].matrixWorld); const ty = (P.y + 0.055) * (1 - k) + (P.y * 0.5 + 0.06) * k, d = 1.02 * (1 - k) + 4.6 * k; cam.position.set(P.x * (1 - k) + Q.x * k + Math.sin(y) * d, ty + 0.03 + 0.12 * k, P.z * (1 - k) + Q.z * k + Math.cos(y) * d); cam.lookAt(P.x * (1 - k) + Q.x * k, ty, P.z * (1 - k) + Q.z * k); rn.render(sc, cam); };
  Looks.stage = true; requestAnimationFrame(draw); return { golfer: g, stop, zoom() { body = !body; return body; }, get dead() { return dead; } };
}

// ---------------------------------------------------------------- MY GOLFER
const HAIRS = [['black', '26,22,20'], ['dark brown', '58,40,28'], ['brown', '104,72,46'], ['blond', '190,150,92'], ['red', '134,62,32'], ['gray', '132,128,122'], ['white', '214,210,202']];
export function createMyGolfer(o) { // {sheet, base, token, color(), back(), signedOut()}
  addCss(); const $q = (el, s) => el.querySelector(s); let cur = null;
  const btns = has => `<button class="btn" data-a="take">TAKE PHOTO</button><button class="btn alt" data-a="add">${has ? 'PICK ANOTHER PHOTO' : 'ADD PHOTO'}</button>`;
  const okd = () => { try { return localStorage.getItem(OKD) === '1'; } catch (e) { return false; } };
  function home(msg) {
    cur = null; const m = Looks.mine; if (!m && Looks.token() && !home.asked) { home.asked = true; Looks.pull().then(x => { if (x && !cur && document.querySelector('#lobby [data-mg=home]')) home(); }); }
    const el = o.sheet(`<h2 data-mg="home">MY GOLFER</h2><div class="bigava">${m ? ava(m.id, o.color(), 104) : '<div class="noface"></div>'}</div><div class="tip1">${m ? 'This is you on the course' : 'Add a photo and your golfer looks like you'}</div><div class="msg">${msg || ''}</div>
      ${m || okd() ? '' : '<label class="tick"><input type="checkbox" data-a="ok"><span>This is a photo of me and I\'m 18 or older</span></label>'}
      ${m ? '<button class="btn" data-a="edit">CHANGE MY GOLFER</button><button class="btn alt" data-a="take">TAKE NEW PHOTO</button><button class="btn alt" data-a="add">PICK ANOTHER PHOTO</button><button class="btn alt sm" data-a="rm">REMOVE PHOTO</button>' : btns(false)}
      <div class="note">Your photo stays on your phone. Your golfer's face and a small picture are saved. People you play with, and anyone looking at the leaderboard, can see them.</div>
      <input type="file" accept="image/*" data-f="pick" hidden><input type="file" accept="image/*" capture="user" data-f="cam" hidden>`, o.back);
    const say = t => { $q(el, '.msg').textContent = t; }, tick = $q(el, '[data-a=ok]');
    const ask = f => () => { if (tick && !tick.checked) { say('Tick the box first'); $q(el, '.tick').style.borderColor = '#ffcf3f'; return; } if (tick) try { localStorage.setItem(OKD, '1'); } catch (e) {} $q(el, `[data-f=${f}]`).click(); };
    $q(el, '[data-a=take]').onclick = ask('cam'); $q(el, '[data-a=add]').onclick = ask('pick'); el.querySelectorAll('input[type=file]').forEach(i => { i.onchange = () => { const f = i.files && i.files[0]; if (f) work(f); }; });
    if (m) { $q(el, '[data-a=edit]').onclick = () => edit({ look: JSON.parse(JSON.stringify(m.look)), id: m.id }); const rm = $q(el, '[data-a=rm]'); rm.onclick = () => { if (!rm.dataset.sure) { rm.dataset.sure = 1; rm.textContent = 'TAP AGAIN TO REMOVE'; return; } say('Removing…'); send('/golf/look/remove', {}).then(() => { Looks.setMine(null); home('Photo removed'); }, e => say(e.message)); }; }
  }
  function send(u, body) {
    const t = Looks.token(); if (!t) return Promise.reject(new Error('Sign in first')); const c = new AbortController(), to = setTimeout(() => c.abort(), 30000);
    return fetch(Looks.base() + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ t }, body)), signal: c.signal }).then(async r => { clearTimeout(to); const j = await r.json().catch(() => null); if (r.status === 404) throw new Error((j && j.error) || 'You are signed out. Sign in again.'); if (!r.ok || !j || !j.ok) throw new Error((j && j.error) || "Couldn't save. Try again."); return j; }, () => { clearTimeout(to); throw new Error("Couldn't reach the server. Try again."); });
  }
  function work(file) {
    try { localStorage.setItem(OKD, '1'); } catch (e) {}
    const job = cur = {}; const el = o.sheet('<h2>MY GOLFER</h2><div class="spin"></div><div class="tip1 st">Opening your photo…</div><div class="note">The first time takes a little longer.</div>', () => { cur = null; home(); });
    import('./face.js').then(F => F.makeLook(file, t => { if (cur === job) $q(el, '.st').textContent = t; })).then(r => { if (cur === job) edit(r); }, e => { if (cur !== job) return; if (e.name !== 'FaceError' && !e.code) console.warn('makeLook', e); home(e.code ? e.message : "That didn't work. Try another photo."); });
  }
  // r: a fresh result {look, face, pic, ed, canvas} or a saved golfer {look, id}
  function edit(r) {
    const job = cur = {}, L = r.look, fresh = !r.id; let n = 0, ed = r.ed || null, face = r.face || null, canvas = r.canvas || null, busy = false, skinJob = null; if (fresh && Looks.mine) { L.cap = Looks.mine.look.cap !== false; L.build = Looks.mine.look.build || 0; }
    const seg = (k, a) => `<div class="seg" data-k="${k}">${a.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('')}</div>`;
    const el = o.sheet(`<h2>MY GOLFER</h2><div class="mg"><div class="load">Dressing your golfer…</div><button class="zoom" data-a="zoom">WHOLE BODY</button></div>
      <div class="opt"><b>CAP</b>${seg('cap', [['1', 'ON'], ['0', 'OFF']])}</div><div class="opt"><b>HAIR</b>${seg('hairStyle', [['short', 'SHORT'], ['full', 'FULL'], ['long', 'LONG'], ['none', 'BUZZ'], ['bald', 'BALD']])}</div>
      <div class="opt"><b>HAIR COLOR</b><div class="seg hues">${HAIRS.map(([n, c]) => `<button data-hc="${c}" aria-label="${n}" title="${n}" style="background:rgb(${c})"></button>`).join('')}</div></div>
      <div class="opt"><b>BEARD</b>${seg('beardLen', (+L.beard || 0) > 0.3 ? [['0.08', 'SHORT'], ['0.32', 'FULL'], ['0.85', 'LONG']] : [['none', 'NONE'], ['0.08', 'SHORT'], ['0.32', 'FULL'], ['0.85', 'LONG']])}</div>
      <div class="opt"><b>GLASSES</b>${seg('glasses', [['1', 'ON'], ['0', 'OFF']])}</div><div class="opt"><b>BUILD</b><small>SLIM</small><input type="range" min="-1" max="1.3" step="0.05" value="${+L.build || 0}" aria-label="Build, slim to big"><small>BIG</small></div>
      <div class="opt"><b>SKIN</b><div class="seg"><button data-s="1">LIGHTER</button><button data-s="-1">DARKER</button></div></div><button class="btn alt sm" data-a="other">USE ANOTHER PHOTO</button><div class="savebar"><div class="msg"></div><button class="btn" data-a="save">SAVE MY GOLFER</button></div>`, () => home());
    const say = t => { $q(el, '.msg').textContent = t; }, st = stage($q(el, '.mg'), o.color()), show = () => { el.querySelectorAll('.seg[data-k]').forEach(s => { const v = s.dataset.k === 'hairStyle' ? L.hairStyle : s.dataset.k === 'beardLen' ? beardNow() : L[s.dataset.k] === false || !L[s.dataset.k] ? '0' : '1'; s.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); }); el.querySelectorAll('[data-hc]').forEach(b => b.classList.toggle('on', b.dataset.hc === String(L.hair))); }, beardNow = () => { if (!((+L.beard || 0) > 0.3) && !L.beardAdd) return 'none'; const n = L.beardLen == null ? 0.25 : +L.beardLen; return n < 0.18 ? '0.08' : n < 0.6 ? '0.32' : '0.85'; };
    el.querySelectorAll('[data-hc]').forEach(b => { b.onclick = () => { L.hair = b.dataset.hc.split(',').map(Number); show(); redo(); }; }); show(); const img = canvas;
    const redo = pic => { if (st.dead || !st.golfer.head) return; try { st.golfer.head.tweak(Object.assign({}, L), pic || null); } catch (e) { console.warn('preview', e); } };
    st.golfer.ready.then(() => { if (st.dead) return; const h = st.golfer.head, src = img || (r.id && Looks.full({ id: r.id, look: L }).face); if (!h) return; return h.setLook({ id: null, look: L, face: src }).then(ok => { const ld = $q(el, '.load'); if (ld) ld.remove(); if (!ok) say("Couldn't load your picture. Check your signal."); }); });
    el.querySelectorAll('.seg[data-k] button').forEach(b => { b.onclick = () => { const k = b.parentNode.dataset.k; if (k === 'beardLen') { const v = b.dataset.v; if (v === 'none') { L.beardAdd = false; } else { L.beardLen = +v; if (!((+L.beard || 0) > 0.3)) L.beardAdd = true; } } else L[k] = k === 'hairStyle' ? b.dataset.v : b.dataset.v === '1'; if (k === 'hairStyle' && L.cap && (b.dataset.v === 'bald' || b.dataset.v === 'full')) say('Turn the cap off to see it best'); else say(''); show(); redo(); }; });
    const rg = $q(el, 'input[type=range]'); rg.oninput = () => { L.build = Math.round(rg.value * 100) / 100; const G2 = st.golfer.impl; if (st.golfer.real && G2.setBuild) G2.setBuild(L.build); };
    el.querySelectorAll('[data-s]').forEach(b => { b.onclick = () => { if (busy) return; skinJob = (async () => { const m = Math.max(-3, Math.min(3, n + +b.dataset.s)); if (m === n) return; busy = true; try { const F = await import('./face.js'); if (!ed) ed = await F.fromSaved(Looks.full({ id: r.id, look: L }).face, L); const q = await F.nudge(ed, m); n = m; face = q.face; canvas = q.canvas; L.skin = q.skin; redo(canvas); } catch (e) { console.warn('skin', e); say("Couldn't change that. Try again."); } busy = false; })(); }; });
    const zb = $q(el, '[data-a=zoom]'); zb.onclick = () => { zb.textContent = st.zoom() ? 'FACE' : 'WHOLE BODY'; }; $q(el, '[data-a=other]').onclick = () => home();
    const sv = $q(el, '[data-a=save]'); sv.onclick = async () => { if (sv.disabled) return; sv.disabled = true; say('Saving…'); if (skinJob) await skinJob; busy = true; sv.disabled = true; say('Saving…'); try {
      const grab = k => fetch(k === 'face' ? Looks.full({ id: r.id, look: L }).face : Looks.pic(r.id)).then(x => { if (!x.ok) throw new Error("Couldn't load your picture. Try again."); return x.blob(); }), f = face || await grab('face'), p = r.pic || await grab('pic');
      const j = await send('/golf/look', { look: L, face: await b64(f), pic: await b64(p) }); Looks.local.set(j.id, { face: URL.createObjectURL(f), pic: URL.createObjectURL(p) }); Looks.setMine({ id: j.id, look: JSON.parse(JSON.stringify(L)) }); if (cur === job) home('Saved. That is you out there.'); } catch (e) { say(e && e.message ? e.message : "Couldn't save. Try again."); } busy = false; sv.disabled = false; };
  }
  return { open: home };
}
