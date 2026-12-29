// Lone Star Links — the screens and HUD (DOM over the canvas). One instruction on screen at a time (#tip).
// Every summary drills down: a player's score card -> hole-by-hole detail with Back. No sideways tables: wrapped cards.
const G = window.Golf;
import { ava } from './myface.js';
const $ = (h) => { const d = document.createElement('div'); d.innerHTML = h.trim(); return d.firstChild; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const yd = m => Math.round(m * G.YD), ft = m => Math.round(m * G.FT);
const toPar = v => v === 0 ? 'E' : v > 0 ? '+' + v : String(v);

// EVERY WORD FITS ITS BUTTON (Dec 27 2026, Steve: "Make sure all words fit boxes"): measured on the phone itself, because each phone's own font runs a
// little wider or narrower. A button whose words don't fit gets smaller letters, step by step, down to 60%. Checked by server/fit-check.js.
function fitButtons(root, busy) {
  const W = new WeakMap(); let due = 0;
  const parts = b => [b, ...b.querySelectorAll('*')].filter(e => !/^(svg|path|circle|IMG|CANVAS)$/i.test(e.tagName) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
  const fit = b => { if (!b.offsetParent || !b.clientWidth) return; const key = b.clientWidth + 'x' + b.clientHeight + b.textContent, was = W.get(b); if (was && was.key === key) return; if (was) was.set.forEach(([e, v]) => { e.style.fontSize = v; });
    const P = parts(b); if (!P.length) return; const base = P.map(e => parseFloat(getComputedStyle(e).fontSize)), old = P.map(e => [e, e.style.fontSize]), T = []; P.forEach(e => e.childNodes.forEach(n => { if (n.nodeType === 3 && n.textContent.trim()) { const q = document.createRange(); q.selectNodeContents(n); T.push(q); } })); let k = 1, set = [];
    const over = () => { const o = b.getBoundingClientRect(); return T.some(q => { const r = q.getBoundingClientRect(), x = r.width * 0.03; return r.width && (r.left - x < o.left + 2 || r.right + x > o.right - 2 || r.top < o.top - 1 || r.bottom > o.bottom + 1); }) || b.scrollWidth > b.clientWidth + 1; };
    while (over() && k > 0.6) { k -= 0.05; set = old; P.forEach((e, i) => { e.style.fontSize = Math.max(8.5, base[i] * k).toFixed(1) + 'px'; }); }
    W.set(b, { key: b.clientWidth + 'x' + b.clientHeight + b.textContent, set }); };
  const all = () => { due = 0; if (busy()) { due = setTimeout(all, 400); return; } root.querySelectorAll('button').forEach(b => { try { fit(b); } catch (e) {} }); };
  const soon = () => { if (!due) due = setTimeout(all, 30); };
  new MutationObserver(soon).observe(root, { childList: true, subtree: true, characterData: true }); addEventListener('resize', soon); if (document.fonts && document.fonts.ready) document.fonts.ready.then(soon); soon();
}

export function createUI(app) {
  const face = p => app.lookOf ? app.lookOf(p) : null; // the saved golfer picture of the player in seat p (src/myface.js), or null
  const root = document.getElementById('ui');
  const U = { root }; fitButtons(root, () => !!(app.busy && app.busy()));
  // ---------------------------------------------------------------- HUD
  const hud = $(`<div id="hud" class="hide">
    <div id="holeCard" class="panel tap"><div id="holeNum">1</div><div id="holeMeta"><div class="l1"></div><div class="l2"></div><div class="l3"></div></div></div>
    <div id="lieTag" class="panel"></div>
    <div id="wind" class="panel"><div id="windDial"><div id="windArrow"></div></div><div id="windTxt"></div></div>
    <div id="clubBox" class="panel tap"><button id="clubUp">&#9650;</button><div id="clubName"></div><div id="clubYds"></div><button id="clubDn">&#9660;</button></div>
    <button id="typeBtn" class="panel tap">NORMAL</button>
    <div id="tip" class="panel hide"></div>
    <div id="shotInfo" class="panel hide"></div>
    <button id="scoreBtn" class="panel tap"><big>&#9776;</big>CARD</button>
    <button id="readBtn" class="panel tap hide"><big>&#9673;</big>READ</button>
    <button id="muteBtn" class="panel tap">&#128264;</button>
    <button id="infoBtn" class="panel tap" aria-label="Controls">i</button>
    <button id="ctlBtn" class="panel tap" aria-label="Swing controls">TRACKBALL</button>
    <div id="pad" class="tap"><svg id="padRing" viewBox="0 0 168 168"><circle cx="84" cy="84" r="78" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="9"/><circle id="powArc" cx="84" cy="84" r="78" fill="none" stroke="url(#pg)" stroke-width="9" stroke-linecap="round" stroke-dasharray="0 999" transform="rotate(90 84 84)"/><defs><linearGradient id="pg" x1="0" x2="1"><stop offset="0" stop-color="#7cf27c"/><stop offset="0.7" stop-color="#ffcf3f"/><stop offset="1" stop-color="#ff5a2a"/></linearGradient></defs></svg><div id="ballTop"></div><div id="padHint">SWING</div></div>
  </div>`);
  root.appendChild(hud); U.hud = hud;
  const q = id => document.getElementById(id);
  U.el = { pad: q('pad'), ballTop: q('ballTop'), powArc: q('powArc'), tip: q('tip'), shotInfo: q('shotInfo'), clubUp: q('clubUp'), clubDn: q('clubDn'), typeBtn: q('typeBtn'), scoreBtn: q('scoreBtn'), readBtn: q('readBtn'), muteBtn: q('muteBtn'), ctlBtn: q('ctlBtn'), infoBtn: q('infoBtn'), holeCard: q('holeCard'), padHint: q('padHint') };
  U.tip = (t) => { const e = U.el.tip; if (!t) { e.classList.add('hide'); return; } e.textContent = t; e.classList.remove('hide'); U.el.shotInfo.classList.add('hide'); };
  U.shotInfo = (h) => { const e = U.el.shotInfo; if (!h) { e.classList.add('hide'); return; } e.innerHTML = h; e.classList.remove('hide'); U.el.tip.classList.add('hide'); };
  U.power = (back, col) => { const L = 2 * Math.PI * 78 * 0.92; U.el.powArc.setAttribute('stroke-dasharray', (Math.max(0, Math.min(1.1, back)) * L) + ' 999'); };
  U.rollBall = (dx, dy) => { const s = U.el.ballTop.style; const bx = (parseFloat(s.getPropertyValue('--bx')) || 0) + dx, by = (parseFloat(s.getPropertyValue('--by')) || 0) + dy; s.setProperty('--bx', bx + 'px'); s.setProperty('--by', by + 'px'); };
  U.setHud = (s, info) => {
    const H = G.holeOf(s), p = s.turn >= 0 ? s.turn : 0, pl = s.players[p], b = s.balls[p], tot = G.totals(s)[p];
    q('holeNum').textContent = s.h + 1;
    hud.querySelector('.l1').textContent = 'PAR ' + H.par + ' · ' + (H.kind === 'putt' ? H.feet + ' FT' : H.yards + ' YDS');
    hud.querySelector('.l2').innerHTML = ava(face(p), pl.color, 28, 12) + esc(pl.name);
    hud.querySelector('.l3').textContent = (s.opts.practice ? 'Practice tee' : 'Stroke ' + (b.strokes + 1) + ' · ' + (tot.holes ? toPar(tot.toPar) : 'E') + ' total');
    const d = G.distToPin(s, p), lie = G.lieName(G.holeOf(s), b.lie);
    q('lieTag').innerHTML = b.lie === 'green' || (info && info.putt) ? `<b>${ft(d)} FT</b><span>${info && info.elev != null ? (Math.abs(info.elev) < 0.02 ? 'Flat' : (info.elev >= 0 ? 'Uphill ' : 'Downhill ') + Math.abs(Math.round(info.elev * 39.37)) + ' in') + (info.brk ? ' · ' + info.brk : '') : 'Green'}</span>` : `<b>${yd(d)} YDS</b><span>to pin · ${esc(lie)}</span>`;
  };
  U.setWind = (w, camYaw) => { q('windArrow').style.transform = 'rotate(' + ((Math.atan2(w.x, w.y) - camYaw) * 180 / Math.PI) + 'deg)'; q('windTxt').innerHTML = Math.round(w.mph) + ' MPH<small>WIND</small>'; };
  U.setClub = (id, carryYd, type, canFlop) => { const C = G.CLUB[id]; q('clubName').textContent = C.id === 'PT' ? 'PUTTER' : C.id === 'DR' ? 'DRIVER' : C.name.replace('Pitching Wedge', 'P WEDGE').replace('Sand Wedge', 'S WEDGE').replace('Lob Wedge', 'L WEDGE').toUpperCase(); q('clubYds').textContent = C.putter ? (carryYd + ' FT MAX') : carryYd + ' YDS'; U.el.typeBtn.textContent = (type || 'normal').toUpperCase(); U.el.typeBtn.style.opacity = C.putter ? 0.35 : 1; };
  U.putting = on => { U.el.readBtn.classList.toggle('hide', !on); U.el.typeBtn.classList.toggle('hide', !!on); U.el.padHint.textContent = on ? 'PUTT' : 'SWING'; };
  // ---------------------------------------------------------------- announcer
  const ann = $(`<div id="announce" class="hide"><div class="t"></div><div class="s"></div></div>`); root.appendChild(ann);
  let annT = null;
  U.announce = (t, sub, ms) => { if (!t) { ann.classList.add('hide'); return; } ann.querySelector('.t').textContent = t; ann.querySelector('.s').innerHTML = sub || ''; ann.classList.remove('hide'); ann.classList.remove('pop'); void ann.offsetWidth; ann.classList.add('pop'); clearTimeout(annT); if (ms) annT = setTimeout(() => ann.classList.add('hide'), ms); };
  U.flash = (a) => { const f = q('flash'); f.style.transition = 'none'; f.style.opacity = a || 0.5; requestAnimationFrame(() => { f.style.transition = 'opacity 0.35s'; f.style.opacity = 0; }); };
  root.appendChild($('<div id="flash"></div>'));
  // ---------------------------------------------------------------- screens
  let screen = null;
  U.show = (el) => { if (screen) screen.remove(); screen = el; if (el) root.appendChild(el); };
  U.title = () => {
    const el = $(`<div id="title" class="screen"><div class="logo"><div class="star"></div><div class="w1">LONE STAR <br>LINKS</div><div class="w2">ARCADE GOLF · SOUTH TEXAS</div></div>
      <div id="titleBtns"><div class="trow"><button class="btn tbig" data-a="solo">PLAY<small>6 courses · 54 holes</small></button><button class="btn tbig putt" data-a="putt">PUTTING<br>COURSE<small>4 nines · 36 holes</small></button></div>
        <div class="trow"><button class="btn alt thalf" data-a="pass">PASS &amp; PLAY<small>1–8, one phone</small></button><button class="btn alt thalf" data-a="online">ONLINE<small>2–8, own phones</small></button></div>
        <div class="trow"><button class="btn alt" data-a="history" style="flex:1;height:44px;font-size:15px">GAMES PLAYED</button><button class="btn alt" data-a="boards" style="flex:1;height:44px;font-size:15px">TOP 10s</button></div></div></div>`);
    el.querySelector('[data-a=history]').onclick = () => app.go('history'); el.querySelector('[data-a=boards]').onclick = () => app.go('boards');
    el.querySelector('[data-a=solo]').onclick = () => app.go('play'); el.querySelector('[data-a=pass]').onclick = () => app.go('setup'); el.querySelector('[data-a=online]').onclick = () => app.go('online'); el.querySelector('[data-a=putt]').onclick = () => app.go('puttMenu');
    U.show(el); return el;
  };
  // overhead map of a hole drawn from the engine's own surfaces (tee at the bottom)
  const MAPC = { green: [126, 205, 70], fringe: [104, 182, 62], tee: [47, 122, 58], fairway: [96, 176, 56], rough: [62, 138, 40], sand: [240, 228, 190], water: [64, 140, 200], path: [200, 196, 186], ob: [226, 219, 203], bank: [92, 166, 54], rail: [155, 113, 73] };
  U.holeMap = (H, w, h, pin) => {
    const c = document.createElement('canvas'); let b = H.bounds; c.width = w; c.height = h;
    if (H.kind !== 'putt') { const D = H.def, m = 22; let x0 = Math.min(D.green.c[0] - D.green.rx, H.tee.x) - m, x1 = Math.max(D.green.c[0] + D.green.rx, H.tee.x) + m, y0 = H.tee.y - 12, y1 = D.green.c[1] + D.green.ry + 14; [D.route].concat(D.pads || []).forEach(l => l.forEach(q => { x0 = Math.min(x0, q[0] - q[2] - m); x1 = Math.max(x1, q[0] + q[2] + m); })); b = { x0, x1, y0, y1 }; } /* round 13: main-course maps crop to the corridor */ const DES = H.def && H.def.theme === 'desert', MAPD = { deep: [199, 154, 108], ob: [186, 142, 100], rough: [169, 162, 92] }; const x = c.getContext('2d'), im = x.createImageData(w, h), sc = Math.max((b.x1 - b.x0) / w, (b.y1 - b.y0) / h), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const wx = cx + (i - w / 2) * sc, wy = cy - (j - h / 2) * sc, sf = G.surfaceAt(H, wx, wy), col = (DES && MAPD[sf]) || MAPC[sf] || MAPC.ob, k = (j * w + i) * 4; im.data[k] = col[0]; im.data[k + 1] = col[1]; im.data[k + 2] = col[2]; im.data[k + 3] = 255; }
    x.putImageData(im, 0, 0); const P = (wx, wy) => [w / 2 + (wx - cx) / sc, h / 2 - (wy - cy) / sc];
    (H.def.posts || []).forEach(q => { const p = P(q[0], q[1]); x.fillStyle = '#1d3d14'; x.beginPath(); x.arc(p[0], p[1], Math.max(3, 1.6 / sc), 0, 6.283); x.fill(); });
    const t = P(H.tee.x, H.tee.y); x.fillStyle = '#fff'; x.beginPath(); x.arc(t[0], t[1], 4, 0, 6.283); x.fill();
    const pn = pin || H.pin, f = P(pn.x, pn.y); x.fillStyle = '#111'; x.beginPath(); x.arc(f[0], f[1], 2.5, 0, 6.283); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(f[0], f[1]); x.lineTo(f[0], f[1] - 14); x.stroke(); x.fillStyle = '#e8343f'; x.beginPath(); x.moveTo(f[0], f[1] - 14); x.lineTo(f[0] + 9, f[1] - 11); x.lineTo(f[0], f[1] - 8); x.fill();
    c.style.cssText = 'display:block;border-radius:10px;box-shadow:0 0 0 2px rgba(255,255,255,0.25);'; return c;
  };
  // a hole's credit line: the famous hole it is modeled on, or the classic green design it is built on (generic design terms only)
  const modelled = H => H.def.modelledOn ? 'Modeled on No. ' + H.def.modelledOn.hole + ', ' + esc(H.def.modelledOn.course) : H.def.template ? 'Classic green design' : H.def.flavour ? esc(H.def.flavour) : ''; // Texas Nine / Putt Park: a flavour line
  U.modelled = modelled;
  const isPutt = c => !!G.pcourseKey(c);
  // PUTTING COURSE: pick one of the two courses (or both); each card says which is the harder
  U.puttMenu = () => { // round 13: four nines in a 2x2 grid, rated gentlest (1) to hardest (4), then the two eighteens
    const C = G.PCOURSES, par = k => C[k].holes.reduce((a, i) => a + G.hole(i, 'putt').par, 0), TAG = { park: 'Family fun', famous: 'Famous holes as puzzles', texas: 'South Texas', classic: 'Classic green designs' };
    const nine = k => `<button class="ccard mini ${k}" data-c="${k}"><span class="cl">${C[k].rank} · ${C[k].level.toUpperCase()}</span><b>${C[k].short}</b><small>${TAG[k]}</small><span class="cp">9 holes · par ${par(k)}</span></button>`;
    const eight = (k, sub) => `<button class="ccard wide ${k}" data-c="${k}"><span class="cl">18 HOLES</span><b>${C[k].short}</b><small>${sub} · par ${par(k)}</small></button>`;
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>PUTTING COURSE</h2><div class="side" style="margin:-4px 0 8px;text-align:center">Four nines side by side, rated 1 (gentlest) to 4 (hardest). Putter only: the slopes are the game.</div>
      <div class="cgrid">${['park', 'famous', 'texas', 'classic'].map(nine).join('')}</div>${eight('putt18', 'Famous Nine + Classic Greens')}${eight('back18', 'Texas Nine + Putt Park')}</div></div>`);
    el.querySelectorAll('.ccard').forEach(b => b.onclick = () => app.go('puttCourse', b.dataset.c));
    recLines(el); el.querySelector('.back').onclick = () => app.go('title'); U.show(el); return el;
  };
  // one course: how to play it, plus its hole list
  U.puttCourse = (key) => {
    const c = G.PCOURSES[key] || G.PCOURSES.famous;
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>${c.short}</h2><div class="side" style="margin:-4px 0 10px;text-align:center"><b style="color:#ffcf3f">${c.level === 'Both' ? 'BOTH COURSES' : c.level.toUpperCase() + ' COURSE'}</b><br>${esc(c.blurb)}</div>
      <button class="btn" data-a="solo" style="width:100%">PLAY SOLO</button><button class="btn alt" data-a="pass" style="width:100%">PASS &amp; PLAY<small>1–8 players, one phone</small></button><button class="btn alt" data-a="online" style="width:100%">ONLINE<small>2–8 players, own phones</small></button><button class="btn alt" data-a="list" style="width:100%">THE ${c.holes.length === 18 ? '18' : 'NINE'} HOLES</button><button class="btn alt" data-a="top" style="width:100%">TOP 10<small class="rec">Course record</small></button></div></div>`);
    el.querySelector('[data-a=top]').onclick = () => U.board(key, () => U.puttCourse(key)); recLines(el, key);
    el.querySelector('[data-a=solo]').onclick = () => app.go('puttSolo'); el.querySelector('[data-a=pass]').onclick = () => app.go('puttSetup'); el.querySelector('[data-a=online]').onclick = () => app.go('puttOnline'); el.querySelector('[data-a=list]').onclick = () => U.holeList(() => U.puttCourse(key), key);
    el.querySelector('.back').onclick = () => app.go('puttMenu'); U.show(el); return el;
  };
  U.holeList = (back, key) => {
    const c = G.PCOURSES[key] || G.PCOURSES.famous;
    const el = $(`<div class="screen dim"><button class="back" style="z-index:2">&#8592; Back</button><div class="sheet panel" style="margin-top:44px;max-height:calc(100% - 70px)"><h2>${c.short}</h2><div class="side" style="text-align:center;margin:-6px 0 4px">${c.level === 'Both' ? 'Both courses' : c.level + ' course'}</div><div class="rows"></div></div></div>`), Rw = el.querySelector('.rows');
    c.holes.forEach((hi, n) => { const H = G.hole(hi, 'putt'); const r = $(`<div class="hrow" style="display:flex;gap:10px;align-items:center"><div class="mp"></div><div style="flex:1;min-width:0"><div class="top"><span>${n + 1} · ${esc(H.name)}</span><b style="font-size:14px">Par ${H.par}</b></div><div class="sub">${modelled(H)} · ${H.feet} ft</div><div class="sub" style="color:#e9f3df;font-weight:600">${esc(H.def.blurb || '')}</div></div></div>`);
      r.querySelector('.mp').appendChild(U.holeMap(H, 46, 64)); Rw.appendChild(r); });
    el.querySelector('.back').onclick = back; U.show(el); return el;
  };
  U.mapOverlay = (s) => { const H = G.holeOf(s); const el = $(`<div class="screen dim" id="mapOv" style="z-index:3"><div class="sheet panel" style="text-align:center;width:auto;max-width:330px"><h2 style="margin-bottom:4px">${esc(H.name.toUpperCase())}</h2><div class="side" style="margin:0 0 8px">${modelled(H)}</div><div class="mp" style="display:flex;justify-content:center"></div><div class="side" style="margin:8px 0 0;color:#e9f3df">${esc(H.def.blurb || '')}</div><button class="btn" style="margin-top:12px">CLOSE</button></div></div>`);
    el.querySelector('.mp').appendChild(U.holeMap(H, 180, 250, s.pin)); el.querySelector('.btn').onclick = () => el.remove(); root.appendChild(el); return el; };
  // PLAY (round 13): pick a full-swing course — Resaca Ranch, Padre Dunes, or both (18). Each card shows its nine as little maps.
  const mPar = k => G.MCOURSES[k].holes.reduce((a, i) => a + G.hole(i).par, 0), NEWC = { piney: 1, thicket: 1, pines18: 1 }; // Dec 18 2026: the pine-forest eighteen
  U.courseMenu = () => {
    const card = k => { const c = G.MCOURSES[k]; return `<button class="ccard ${k}" data-c="${k}" style="width:100%"><span class="cl">${c.holes.length > 9 ? '18 HOLES' : '9 HOLES'}</span>${NEWC[k] ? '<span class="cl" style="background:#ffcf3f;color:#3a2600">NEW</span>' : ''}<b>${c.holes.length > 9 ? esc(c.name.toUpperCase()) : c.short}</b><small>${esc(c.blurb)}</small><div class="mstrip" style="display:flex;gap:3px;margin:6px 0 2px;justify-content:center"></div><span class="cp">${c.holes.length} holes · par ${mPar(k)}</span></button>`; };
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>CHOOSE A COURSE</h2><div class="side" style="margin:-4px 0 10px;text-align:center">Full swings. Ten nines; play one, or pair two up for 18. Laguna Madre and Diablo Ridge are the hardest.</div>${card('pines18')}${card('piney')}${card('thicket')}${card('laguna')}${card('diablo')}${card('champ18')}${card('arroyo')}${card('resaca')}${card('padre')}${card('piedra')}${card('mesa')}${card('bluffs')}${card('ranch18')}${card('west18')}</div></div>`);
    el.querySelectorAll('.ccard').forEach(b => { const k = b.dataset.c, st = b.querySelector('.mstrip'); if (G.MCOURSES[k].holes.length <= 9) G.MCOURSES[k].holes.forEach(i => st.appendChild(U.holeMap(G.hole(i), 22, 50))); else st.remove(); b.onclick = () => app.go('solo', k); });
    recLines(el); el.querySelector('.back').onclick = () => app.go('title'); U.show(el); return el;
  };
  U.setup = (cfg) => {
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>${isPutt(cfg.course) ? esc(G.PCOURSES[G.pcourseKey(cfg.course)].short) + ' · PASS &amp; PLAY' : 'PASS &amp; PLAY'}</h2><div class="plist"></div><button class="btn alt add" style="height:44px;font-size:15px;width:100%">+ ADD PLAYER</button>
      <div class="toggle"><div>Skins<small>Lowest score wins the hole; ties carry over</small></div><div class="sw" data-k="skins"></div></div>
      ${isPutt(cfg.course) ? '' : '<div class="toggle"><div>Closest to the pin<small>On the par 3s, tee shots that hold the green</small></div><div class="sw" data-k="ctp"></div></div>'}
      ${isPutt(cfg.course) ? '' : '<div class="crow" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px">' + ['resaca', 'padre', 'arroyo', 'piedra', 'mesa', 'bluffs', 'laguna', 'diablo', 'piney', 'thicket', 'ranch18', 'west18', 'champ18', 'pines18'].map(k => `<button class="mode crs" data-c="${k}" style="flex:1 1 30%;padding:8px 4px;border-radius:12px;border:2px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.05);color:#fff;font-weight:900;font-size:12px;font-family:inherit">${k === 'ranch18' ? 'RANCH + DUNES' : k === 'west18' ? 'MESA + BLUFFS' : k === 'champ18' ? 'CHAMPIONSHIP 18' : k === 'pines18' ? 'PINEY WOODS 18' : G.MCOURSES[k].short}<small style="display:block;font-weight:700;font-size:10.5px;color:#b9c9b0">${G.MCOURSES[k].holes.length} holes</small></button>`).join('') + '</div>'}
      <button class="btn go" style="width:100%;margin-top:14px">TEE IT UP</button></div></div>`);
    const render = () => {
      const L = el.querySelector('.plist'); L.innerHTML = '';
      cfg.players.forEach((p, i) => { const r = $(`<div class="prow"><div class="swatch" style="background:${p.color}"></div><input maxlength="14" value="${esc(p.name)}" aria-label="Player ${i + 1} name"><button class="x" ${cfg.players.length < 2 ? 'disabled' : ''}>&#215;</button></div>`);
        r.querySelector('.swatch').onclick = () => { const used = cfg.players.map(q => q.color); let k = G.COLORS.indexOf(p.color); for (let n = 0; n < G.COLORS.length; n++) { k = (k + 1) % G.COLORS.length; if (!used.includes(G.COLORS[k])) break; } p.color = G.COLORS[k]; render(); };
        r.querySelector('input').oninput = e => { p.name = e.target.value; };
        r.querySelector('.x').onclick = () => { if (cfg.players.length > 1) { cfg.players.splice(i, 1); render(); } };
        L.appendChild(r); });
      el.querySelector('.add').style.display = cfg.players.length >= 8 ? 'none' : '';
      el.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', !!cfg.opts[s.dataset.k]));
      el.querySelectorAll('.crs').forEach(b => { const on = b.dataset.c === (cfg.course || 'resaca'); b.style.borderColor = on ? '#ffcf3f' : 'rgba(255,255,255,0.14)'; b.style.background = on ? 'rgba(255,207,63,0.14)' : 'rgba(255,255,255,0.05)'; });
    };
    el.querySelectorAll('.crs').forEach(b => b.onclick = () => { cfg.course = b.dataset.c; render(); }); // round 13: which full-swing course
    el.querySelector('.add').onclick = () => { const used = cfg.players.map(q => q.color); cfg.players.push({ name: 'Player ' + (cfg.players.length + 1), color: G.COLORS.find(c => !used.includes(c)) }); render(); };
    el.querySelectorAll('.sw').forEach(s => s.onclick = () => { cfg.opts[s.dataset.k] = !cfg.opts[s.dataset.k]; render(); });
    el.querySelector('.go').onclick = () => { cfg.players.forEach((p, i) => { p.name = (p.name || '').trim() || 'Player ' + (i + 1); }); app.go('start', cfg); };
    el.querySelector('.back').onclick = () => isPutt(cfg.course) ? app.go('puttCourse', G.pcourseKey(cfg.course)) : app.go('title');
    render(); U.show(el); return el;
  };
  U.plate = (s) => {
    const H = G.holeOf(s);
    if (H.kind === 'putt') {
      const el = $(`<div class="screen" style="justify-content:flex-end"><div id="plate" style="bottom:12%"><div class="in" style="display:flex;gap:14px;align-items:center;text-align:left;transform:none;border-radius:14px"><div class="mp"></div><div><div class="h">HOLE ${s.h + 1}</div><div class="n">${esc(H.name.toUpperCase())}</div><div class="d">PAR ${H.par} · ${H.feet} FEET</div><div class="d" style="color:#ffcf3f;margin-top:8px;letter-spacing:0.3px">${modelled(H)}</div><div class="d" style="margin-top:6px;font-size:12px;letter-spacing:0;text-transform:none;font-style:normal;max-width:190px;line-height:1.25">${esc(H.def.blurb || '')}</div></div></div></div><button id="skip">PLAY &#9654;</button></div>`);
      el.querySelector('.mp').appendChild(U.holeMap(H, 92, 130, s.pin)); el.onclick = () => app.skipFlyover(); U.show(el); return el;
    }
    const el = $(`<div class="screen" style="justify-content:flex-end"><div id="plate"><div class="in" style="display:flex;gap:12px;align-items:center;text-align:left"><div class="mp"></div><div><div class="h">HOLE ${s.h + 1}</div><div class="n">${esc(H.name.toUpperCase())}</div><div class="d">PAR ${H.par} · ${H.yards} YARDS</div>${H.def.blurb ? `<div class="d" style="margin-top:6px;font-size:12px;letter-spacing:0;text-transform:none;font-style:normal;max-width:200px;line-height:1.25">${esc(H.def.blurb)}</div>` : ''}</div></div></div><button id="skip">SKIP &#9654;</button></div>`);
    el.querySelector('.mp').appendChild(U.holeMap(H, 44, 96, s.pin)); el.onclick = () => app.skipFlyover(); U.show(el); return el; // round 13: a map + one line on every main-course hole card
  };
  U.handoff = (s, onGo) => {
    const p = s.players[s.turn], b = s.balls[s.turn], H = G.holeOf(s);
    const where = b.strokes === 0 ? 'On the tee' : (H.kind === 'putt' && (b.lie === 'bank' || b.lie === 'path') ? (b.lie === 'bank' ? 'On the wrinkle' : 'On the road') : G.lieName(H, b.lie)) + ' · ' + (b.lie === 'green' || H.kind === 'putt' ? ft(G.distToPin(s, s.turn)) + ' ft' : yd(G.distToPin(s, s.turn)) + ' yds') + ' to go';
    const el = $(`<div id="handoff" class="screen dim"><div class="big">HAND THE PHONE TO</div><div class="who">${ava(face(s.turn), p.color, 76, 22)}${esc(p.name)}</div><div class="sub">Hole ${s.h + 1} · ${where}</div><button class="btn">I'M ${esc(p.name.toUpperCase().slice(0, 10))} — GO</button></div>`);
    el.querySelector('.btn').onclick = () => { U.show(null); onGo(); }; U.show(el); return el;
  };
  // scorecard: wrapped player cards (tap -> hole-by-hole detail, Back returns)
  // GAMES PLAYED (Dec 13 2026): your record up top (tiles jump to the list), then every finished game, newest first; tap one for its
  // final standings, tap a player for the hole-by-hole card (U.detail), tap a hole for that hole (U.holeDetail). Back goes back a step.
  U.history = (list, back) => {
    const mine = list.filter(r => r.you != null && r.s.players[r.you]), sum = { n: mine.length, wins: 0, par: 0, holes: 0, best: null, birdie: 0, eagle: 0, ace: 0 };
    mine.forEach(r => { const s = r.s, t = G.totals(s)[r.you], st = G.standings(s); if (s.players.length > 1 && st[0].p === r.you) sum.wins++; sum.par += t.toPar; sum.holes += t.holes;
      if (t.holes === s.holes.length && (sum.best == null || t.toPar < sum.best.toPar)) sum.best = { toPar: t.toPar, course: s.course };
      s.scores[r.you].forEach((v, h) => { if (v == null) return; const d = v - G.hole(s.holes[h], s.cid).par; if (v === 1) sum.ace++; else if (d <= -2) sum.eagle++; else if (d === -1) sum.birdie++; }); });
    const when = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), modeName = { online: 'Online', pass: 'Pass & Play', solo: 'Solo' };
    const tile = (v, l) => `<div style="flex:1 1 30%;background:rgba(255,255,255,.08);border-radius:10px;padding:8px 4px;text-align:center"><div style="font-size:20px;font-weight:900">${v}</div><div style="font-size:11px;opacity:.8">${l}</div></div>`;
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>GAMES PLAYED</h2>
      ${sum.n ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">${tile(sum.n, 'Games')}${tile(sum.wins, 'Wins')}${tile(sum.holes ? toPar(Math.round(sum.par / sum.holes * 18)) : '–', 'Avg per 18')}${tile(sum.best ? toPar(sum.best.toPar) : '–', 'Best round')}${tile(sum.birdie, 'Birdies')}${tile(sum.eagle + ' / ' + sum.ace, 'Eagles / Aces')}</div>` : ''}
      <div class="rows"></div></div></div>`);
    el.querySelector('.back').onclick = back;
    const R = el.querySelector('.rows');
    if (!list.length) R.appendChild($('<div class="side" style="text-align:center;padding:16px 0">No finished games yet. Finish a round and it shows here.</div>'));
    list.forEach(r => { const s = r.s, st = G.standings(s), w = s.players[st[0].p];
      const who = st.map(t => `<span style="white-space:nowrap"><span class="dot" style="background:${s.players[t.p].color};margin-right:4px"></span>${esc(s.players[t.p].name)} <b>${toPar(t.toPar)}</b>${t.p === r.you ? ' (you)' : ''}</span>`).join(' &nbsp; ');
      const row = $(`<div class="hrow" style="cursor:pointer"><div class="top"><span>${esc(r.title || s.course)}${r.title && r.title !== s.course ? ' · ' + esc(s.course) : ''}</span><b>&#8250;</b></div>
        <div class="sub">${when(r.at)} · ${modeName[r.mode] || ''} · ${s.holes.length} holes${s.players.length > 1 ? ' · ' + esc(w.name) + (st[0].p === r.you ? ' (you)' : '') + ' won' : ''}</div><div class="sub" style="line-height:1.7">${who}</div></div>`);
      row.onclick = () => U.histGame(r, () => U.history(list, back)); R.appendChild(row); });
    U.show(el); return el;
  };
  U.histGame = (r, back) => { const s = r.s, st = G.standings(s);
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>${esc(String(r.title || s.course).toUpperCase())}</h2><div class="side" style="text-align:center;margin:-4px 0 10px">${new Date(r.at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${esc(s.course)} · ${s.holes.length} holes</div><div class="cards"></div><div class="side" style="text-align:center;margin-top:8px">Tap a player for their card</div></div></div>`);
    el.querySelector('.back').onclick = back;
    const C = el.querySelector('.cards');
    st.forEach((t, rank) => { const pl = s.players[t.p];
      const c = $(`<div class="pcard"><div class="rk">${s.players.length > 1 ? rank + 1 : ''}</div>${ava(t.p === r.you ? app.myLook && app.myLook() : null, pl.color, 42, 18)}<div class="nm"><b>${esc(pl.name)}${t.p === r.you ? ' (you)' : ''}</b><span>${t.holes} ${t.holes === 1 ? 'hole' : 'holes'}${t.style ? ' · ' + t.style + ' style' : ''}</span></div><div class="sc"><b>${t.holes ? toPar(t.toPar) : '–'}</b><span>${t.strokes} strokes &#8250;</span></div></div>`);
      c.onclick = () => U.detail(s, t.p, () => U.histGame(r, back)); C.appendChild(c); });
    { const B = el.querySelector('.sheet'), d = $('<button class="btn alt" style="height:42px;font-size:13px;margin-top:12px;width:100%">DELETE THIS GAME</button>'); // Dec 13 2026: delete from Games Played
      d.onclick = () => { if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'TAP AGAIN TO DELETE'; return; } app.histDelete(r.id); app.go('history'); }; B.appendChild(d); }
    U.show(el); return el; };
  U.card = (s, opt) => {
    opt = opt || {};
    const st = G.standings(s), last = opt.hole != null ? opt.hole : s.h;
    const el = $(`<div class="screen dim"><div class="sheet panel"><h2>${opt.final ? 'FINAL — ' + esc(String(s.course || G.COURSE.name).toUpperCase()) : opt.hole != null ? 'HOLE ' + (opt.hole + 1) + ' COMPLETE' : 'SCORECARD'}</h2><div class="cards"></div><div class="side"></div><div class="btns"></div></div></div>`);
    const C = el.querySelector('.cards');
    st.forEach((t, rank) => { const pl = s.players[t.p], v = s.scores[t.p][last], par = G.hole(s.holes[last], s.cid).par;
      const holeTxt = v != null && opt.hole != null ? `${v} <span class="sname">${G.scoreName(v, par)}</span>` : '';
      const c = $(`<div class="pcard"><div class="rk">${s.players.length > 1 ? rank + 1 : ''}</div>${ava(face(t.p), pl.color, 42, 18)}<div class="nm"><b>${esc(pl.name)}</b><span>${holeTxt || (t.holes + (t.holes === 1 ? ' hole' : ' holes') + ' played')}${t.style ? ' · ' + t.style + ' style' : ''}</span></div><div class="sc"><b>${t.holes ? toPar(t.toPar) : '–'}</b><span>${t.strokes} strokes &#8250;</span></div></div>`);
      c.onclick = () => U.detail(s, t.p, () => U.card(s, opt)); C.appendChild(c); });
    // side games
    const side = []; if (s.opts.skins && s.players.length > 1) { const w = s.skins.won.map((n, i) => s.players[i].name + ' ' + n).join(' · '); side.push('<b>Skins:</b> ' + esc(w) + (s.skins.carry ? ' · ' + s.skins.carry + ' carrying' : '')); }
    if (s.opts.ctp) Object.keys(s.ctp).forEach(h => { const c = s.ctp[h]; side.push('<b>Closest to pin (hole ' + (+h + 1) + '):</b> ' + esc(s.players[c.p].name) + ' · ' + ft(c.d) + ' ft'); });
    const wg = app.wagers ? app.wagers() : null; // online: wagers added by the players, settled pair by pair from the scores
    if (wg && wg.length) { const t = G.wagerTally(s, wg), m = v => (v < 0 ? '−$' : v > 0 ? '+$' : '$') + Math.abs(v).toFixed(Math.abs(v) % 1 ? 2 : 0); side.push('<b>Wagers' + (opt.final ? ' — settle up' : ' so far') + ':</b> ' + s.players.map((pl, i) => esc(pl.name) + ' ' + m(t.net[i] || 0)).join(' · ')); }
    el.querySelector('.side').innerHTML = side.join('<br>');
    // a Back button on the final card (to the title / My Games) and on the scorecard opened mid-hole (back to the shot)
    if (opt.final || opt.hole == null) { const bk = $('<button class="back">&#8592; Back</button>'); bk.onclick = () => { if (opt.final) app.go('title'); else { U.show(null); app.resume(); } }; el.insertBefore(bk, el.firstChild); }
    const B = el.querySelector('.btns');
    const extra = $('<div style="display:flex;gap:8px;margin-bottom:8px"></div>'), xb = (t, f) => { const b = $(`<button class="btn alt" style="height:42px;font-size:13px;flex:1">${t}</button>`); b.onclick = f; extra.appendChild(b); return b; };
    if (app.gameLog && !s.opts.practice) xb('GAME LOG', () => U.gameLog(s, () => U.card(s, opt)));
    if (app.isOnline && app.isOnline() && app.openWagers) xb('WAGERS', () => app.openWagers(() => U.card(s, opt)));
    if (app.isOnline && app.isOnline() && app.gameType && !opt.final) { const gt = $(`<button class="btn alt" style="height:42px;font-size:13px;width:100%;margin-bottom:8px">GAME TYPE: ${app.gameTypeName()} · TAP TO CHANGE</button>`); gt.onclick = () => app.gameType(() => U.card(s, opt)); B.appendChild(gt); } // Dec 25 2026: anytime <-> live, mid-round
    if (app.canCancel && app.canCancel() && !opt.final) { const cb = xb('CANCEL GAME', () => { if (!cb.dataset.sure) { cb.dataset.sure = 1; cb.textContent = 'TAP AGAIN — ENDS IT FOR ALL'; return; } app.cancelGame(); }); }
    if (extra.children.length) B.appendChild(extra);
    if (app.ctl && !opt.final) { // Dec 15 2026: pick the swing controls, kept on this phone
      const lab = v => 'CONTROLS: ' + (v === 'pull' ? 'PULL & RELEASE' : 'TRACKBALL') + ' · TAP TO CHANGE', cb = $(`<button class="btn alt" style="height:38px;font-size:12px;width:100%;margin-bottom:8px">${lab(app.ctl())}</button>`);
      cb.onclick = () => { cb.textContent = lab(app.cycleCtl()); }; B.appendChild(cb); }
    if (app.tbs && !opt.final) { // trackball sensitivity, kept on this phone: tap to step through 1x, 1.5x, 2x, 3x
      const lab = v => 'TRACKBALL ' + v + '× · TAP TO CHANGE', tb = $(`<button class="btn alt" style="height:38px;font-size:12px;width:100%;margin-bottom:8px">${lab(app.tbs())}</button>`);
      tb.onclick = () => { tb.textContent = lab(app.cycleTbs()); }; B.appendChild(tb); }
    if (opt.final && opt.board) B.appendChild(U.boardBox(opt.board, s, () => U.card(s, opt)));
    if (opt.final) { const a = $('<button class="btn">PLAY AGAIN</button>'); a.onclick = () => app.go('again'); const b = $('<button class="btn alt">TITLE</button>'); b.onclick = () => app.go('title'); B.appendChild(a); B.appendChild(b); }
    else if (opt.hole != null) { const a = $('<button class="btn next">NEXT HOLE &#9654;</button>'); a.onclick = () => { U.show(null); app.nextHole(); }; B.appendChild(a); }
    else {
      const a = $('<button class="btn alt">' + (app.waiting && app.waiting() ? 'BACK' : 'BACK TO THE SHOT') + '</button>'); a.onclick = () => { U.show(null); app.resume(); }; B.appendChild(a);
      // exit the game in progress: online keeps your seat (the game stays in My Games); solo / pass & play asks first
      const online = app.isOnline && app.isOnline();
      const q = $(`<button class="btn alt" style="height:44px;font-size:14px;margin-top:10px;opacity:0.9">${online ? '&#8592; MY GAMES' : 'EXIT GAME'}</button>`);
      q.onclick = () => {
        if (online) return app.go('exitGame');
        if (q.dataset.sure) return app.go('exitGame');
        q.dataset.sure = '1'; q.innerHTML = 'TAP AGAIN TO QUIT<small>this round will not be saved</small>';
        setTimeout(() => { if (q.isConnected) { delete q.dataset.sure; q.textContent = 'EXIT GAME'; } }, 4000);
      };
      B.appendChild(q);
    }
    U.show(el); return el;
  };
  // the game log: every shot of the round, hole by hole, the same on every phone (replayed from the shared shot list)
  U.gameLog = (s, back) => {
    const rows = []; let t = null;
    try { t = app.gameLog(); } catch (e) { t = null; }
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>GAME LOG</h2><div class="rows"></div></div></div>`), R = el.querySelector('.rows');
    if (!t || !t.length) R.innerHTML = '<div class="note">No shots yet</div>';
    else { let lastH = -1;
      t.forEach(x => { if (x.h !== lastH) { lastH = x.h; const H = G.hole(s.holes[x.h], s.cid); R.appendChild($(`<div class="tip1" style="margin:10px 0 4px">Hole ${x.h + 1} · ${esc(H.name)} · Par ${H.par}</div>`)); }
        const pl = s.players[x.p]; R.appendChild($(`<div class="hrow"><div class="top"><span>${ava(face(x.p), pl.color, 26, 12, 'margin-right:6px')}${esc(pl.name)} · ${esc(x.club)}</span><b>${esc(x.what)}</b></div>${x.sub ? `<div class="sub">${esc(x.sub)}</div>` : ''}</div>`)); }); }
    el.querySelector('.back').onclick = back; U.show(el); return el;
  };
  U.detail = (s, p, back) => {
    const pl = s.players[p];
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2><span class="dot" style="background:${pl.color};width:16px;height:16px;margin-right:8px"></span>${esc(pl.name.toUpperCase())}</h2><div class="rows"></div></div></div>`);
    const R = el.querySelector('.rows');
    s.holes.forEach((hi, h) => { const H = G.hole(hi, s.cid), v = s.scores[p][h], sty = s.style[p][h] || 0;
      const why = s.styleLog.filter(x => x.p === p && x.h === h).map(x => x.why.join(', ')).join(' · ');
      const row = $(`<div class="hrow" style="cursor:pointer"><div class="top"><span>Hole ${h + 1} · ${esc(H.name)}</span><b>${v != null ? v : (h === s.h && !s.over ? '…' : '–')} &#8250;</b></div><div class="sub">Par ${H.par} · ${H.kind === 'putt' ? H.feet + ' ft' : H.yards + ' yds'}${v != null ? ' · ' + G.scoreName(v, H.par) : ''}${sty ? ' · ' + sty + ' style' + (why ? ' (' + esc(why) + ')' : '') : ''}</div>${H.kind === 'putt' ? '<div class="sub">' + modelled(H) + '</div>' : ''}</div>`);
      row.onclick = () => U.holeDetail(s, h, () => U.detail(s, p, back)); R.appendChild(row); });
    const t = G.totals(s)[p]; R.appendChild($(`<div class="hrow"><div class="top"><span>Total</span><b>${t.strokes} (${t.holes ? toPar(t.toPar) : 'E'})</b></div><div class="sub">${t.style} style points</div></div>`));
    el.querySelector('.back').onclick = back; U.show(el); return el;
  };
  // one hole: the real hole it's modeled on, a map, and everyone's score
  U.holeDetail = (s, h, back) => {
    const H = G.hole(s.holes[h], s.cid);
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>HOLE ${h + 1} · ${esc(H.name.toUpperCase())}</h2><div class="side" style="text-align:center;margin:-4px 0 10px">Par ${H.par} · ${H.kind === 'putt' ? H.feet + ' feet' : H.yards + ' yards'}${H.kind === 'putt' ? '<br><b style="color:#ffcf3f">' + modelled(H) + '</b><br>' + esc(H.def.blurb || '') : H.def.blurb ? '<br>' + esc(H.def.blurb) : ''}</div><div class="mp" style="display:flex;justify-content:center;margin-bottom:8px"></div><div class="rows"></div></div></div>`);
    if (H.kind === 'putt') el.querySelector('.mp').appendChild(U.holeMap(H, 110, 150)); else el.querySelector('.mp').appendChild(U.holeMap(H, 80, 170)); // round 13: main-course holes get their map too
    const Rw = el.querySelector('.rows'); s.players.forEach((pl, i) => { const v = s.scores[i][h]; Rw.appendChild($(`<div class="hrow"><div class="top"><span>${ava(face(i), pl.color, 28, 12, 'margin-right:8px')}${esc(pl.name)}</span><b>${v != null ? v : '–'}</b></div><div class="sub">${v != null ? G.scoreName(v, H.par) : 'Not finished'}</div></div>`)); });
    el.querySelector('.back').onclick = back; U.show(el); return el;
  };
  /* ---------------- COURSE RECORDS + TOP 10 (Dec 20 2026, Steve: "Add course record and top 10 to golf") ----------------
     Every full-course round goes on that course's board (each player's best round; #1 is the course record). TOP 10s on the title
     lists every course with its record; tap one for its top 10. The course pickers show each course's record under its card. */
  const BCOURSES = { swing: ['pines18', 'piney', 'thicket', 'laguna', 'diablo', 'champ18', 'arroyo', 'resaca', 'padre', 'piedra', 'mesa', 'bluffs', 'ranch18', 'west18'], putt: ['park', 'famous', 'texas', 'classic', 'putt18', 'back18'] };
  const cName = k => { const c = G.PCOURSES[k] || G.MCOURSES[k]; return c ? c.name : k; };
  const isP = k => !!G.PCOURSES[k], cPar = k => (G.PCOURSES[k] || G.MCOURSES[k]).holes.reduce((a, i) => a + G.hole(i, isP(k) ? 'putt' : undefined).par, 0);
  const day = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), modeWord = { solo: 'Solo', pass: 'Pass & Play', online: 'Online' };
  const recText = r => r ? `Record ${toPar(r.toPar)} · ${esc(r.name)}` : 'No record yet';
  // fill in the "Record −4 · Steve" line on course cards (data-c) once the server answers; a card with no record says so
  function recLines(el, only) { app.records && app.records().then(rec => { if (!el.isConnected) return;
    if (only) { el.querySelectorAll('.rec').forEach(x => { x.textContent = rec[only] ? 'Record ' + toPar(rec[only].toPar) + ' · ' + rec[only].name : 'No record yet: set one'; }); return; }
    el.querySelectorAll('.ccard[data-c]').forEach(b => { const r = rec[b.dataset.c]; let x = b.querySelector('.crec'); if (!x) { x = $('<span class="crec"></span>'); b.appendChild(x); } x.innerHTML = r ? (r.look ? ava(r.look, '#fff8e0', 22, 10, 'margin-right:4px') : '') + '&#127942; ' + recText(r) : 'No record yet'; }); }, () => {}); }
  U.boards = (back) => {
    const row = k => `<div class="hrow brow" data-c="${k}" style="cursor:pointer"><div class="top"><span>${esc(cName(k))}</span><b class="bv">&ndash; &#8250;</b></div><div class="sub bs">${(G.PCOURSES[k] || G.MCOURSES[k]).holes.length} holes · par ${cPar(k)}</div></div>`;
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>COURSE RECORDS</h2><div class="side" style="text-align:center;margin:-4px 0 8px">Every full round you finish counts. Tap a course for its top 10.</div>
      <div class="tip1" style="margin:6px 0 4px">Full swing</div>${BCOURSES.swing.map(row).join('')}<div class="tip1" style="margin:12px 0 4px">Putting course</div>${BCOURSES.putt.map(row).join('')}<div class="side msg" style="text-align:center;margin-top:8px"></div></div></div>`);
    el.querySelector('.back').onclick = back;
    el.querySelectorAll('.brow').forEach(r => { r.onclick = () => U.board(r.dataset.c, () => U.boards(back)); });
    app.records().then(rec => { el.querySelectorAll('.brow').forEach(r => { const x = rec[r.dataset.c]; r.querySelector('.bv').innerHTML = (x ? toPar(x.toPar) : '&ndash;') + ' &#8250;';
      r.querySelector('.bs').innerHTML = x ? `${x.look ? ava(x.look, '#ffcf3f', 26, 12, 'margin-right:6px') : ''}&#127942; ${esc(x.name)} · ${x.strokes} strokes · ${day(x.at)}` : `${(G.PCOURSES[r.dataset.c] || G.MCOURSES[r.dataset.c]).holes.length} holes · par ${cPar(r.dataset.c)} · no record yet`; }); },
      () => { el.querySelector('.msg').textContent = "Couldn't reach the server. Check your connection."; });
    U.show(el); return el;
  };
  U.board = (k, back) => {
    const c = G.PCOURSES[k] || G.MCOURSES[k];
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>${esc(cName(k).toUpperCase())}</h2><div class="side" style="text-align:center;margin:-4px 0 10px">${c.holes.length} holes · par ${cPar(k)} · each player's best round</div><div class="rows"><div class="note">Loading…</div></div>
      <button class="btn" data-a="play" style="width:100%;margin-top:12px">PLAY THIS COURSE</button></div></div>`);
    el.querySelector('.back').onclick = back;
    el.querySelector('[data-a=play]').onclick = () => isP(k) ? app.go('puttCourse', k) : app.go('solo', k);
    const R = el.querySelector('.rows'), me = (app.myName && app.myName() || '').toLowerCase();
    app.board(k).then(b => { R.innerHTML = '';
      if (!b.top.length) { R.appendChild($('<div class="note" style="text-align:center;padding:14px 0">No rounds yet. Finish a round here and you hold the course record.</div>')); return; }
      b.top.forEach(x => { const you = me && x.name.toLowerCase() === me;
        if (x.rank === 1) R.appendChild($(`<div class="brec"><div class="bl">COURSE RECORD</div><div class="bn">${x.look ? ava(x.look, '#fff8e0', 54, 12, 'margin-right:8px') : ''}&#127942; ${esc(x.name)}${you ? ' (you)' : ''}</div><div class="bt">${toPar(x.toPar)}</div><div class="bsub">${x.strokes} strokes · ${day(x.at)} · ${modeWord[x.mode] || ''}</div></div>`));
        else R.appendChild($(`<div class="hrow${you ? ' bme' : ''}"><div class="top"><span><b class="brk">${x.rank}</b>${x.look ? ava(x.look, '#ffcf3f', 34, 12, 'margin-right:8px') : ''}${esc(x.name)}${you ? ' (you)' : ''}</span><b>${toPar(x.toPar)}</b></div><div class="sub">${x.strokes} strokes · ${day(x.at)} · ${modeWord[x.mode] || ''}</div></div>`)); }); },
      () => { R.innerHTML = '<div class="note" style="text-align:center">Couldn\'t reach the server. Check your connection.</div>'; });
    U.show(el); return el;
  };
  // the box on the final card: how this round did on the course board (or a name field for a solo round with no name yet)
  U.boardBox = (bd, s, redraw) => {
    const box = $('<div class="bbox"><div class="bl">COURSE BOARD · ' + esc(cName(bd.k).toUpperCase()) + '</div><div class="bb"></div></div>'), B = box.querySelector('.bb');
    const top = $('<button class="btn alt" style="height:38px;font-size:12px;width:100%;margin-top:8px">SEE THE TOP 10</button>'); top.onclick = () => U.board(bd.k, redraw);
    if (bd.needName) { const t = G.totals(s)[0];
      B.innerHTML = `<div class="bline">Put your ${toPar(t.toPar)} on the board. Type your name:</div><div style="display:flex;gap:6px;margin-top:6px"><input class="nm" maxlength="14" placeholder="Your name" style="flex:1;min-width:0"><button class="btn" style="height:44px;width:auto;padding:0 16px;font-size:14px;margin:0">POST</button></div>`;
      const inp = B.querySelector('input'), go = () => { if (!inp.value.trim()) return inp.focus(); app.postMine(inp.value, () => box.replaceWith(U.boardBox(bd, s, redraw))); }; B.querySelector('button').onclick = go; inp.onkeydown = e => { if (e.key === 'Enter') go(); };
      box.appendChild(top); return box; }
    B.innerHTML = '<div class="bline">Checking the board…</div>';
    const skipped = s.players.length < 2 ? 0 : s.players.filter(p => /^(you|player ?\d*|guest)$/i.test(String(p.name).trim())).length;
    bd.p.then(r => { const pic = x => { const id = x.look || (s.players[x.p] ? face(x.p) : null); return id ? ava(id, '#ffcf3f', 30, 12, 'margin-right:6px') : ''; }, lines = r.results.map(x => x.record ? `<div class="bline brecl">${pic(x)}&#127942; NEW COURSE RECORD! ${esc(x.name)} ${toPar(x.toPar)}</div>`
        : x.rank ? `<div class="bline">${pic(x)}<b>${esc(x.name)}</b> ${toPar(x.toPar)} is <b>#${x.rank}</b> on the top 10</div>`
        : `<div class="bline">${pic(x)}${esc(x.name)} ${toPar(x.toPar)}: not in the top 10${r.top.length >= 10 ? ' (10th is ' + toPar(r.top[9].toPar) + ')' : ''}</div>`);
      const rec = r.top[0]; if (rec && !r.results.some(x => x.record)) lines.push(`<div class="bline" style="opacity:.85">${rec.look ? ava(rec.look, '#ffcf3f', 26, 12, 'margin-right:6px') : ''}Course record: ${toPar(rec.toPar)} · ${esc(rec.name)}</div>`);
      if (!bd.online && skipped) lines.push('<div class="bline" style="opacity:.75">Players named "Player 2" and so on aren\'t posted. Give them names next time.</div>');
      B.innerHTML = lines.join('') || '<div class="bline">Not posted</div>'; if (r.results.some(x => x.record)) { try { SFX.applause(1.2); } catch (e) {} } },
      e => { B.innerHTML = `<div class="bline">Couldn't post right now. It will go on the board next time the game is online.</div>`; });
    box.appendChild(top); return box;
  };
  U.replayBtn = (fn) => { let e = q('replay'); if (!fn) { if (e) e.remove(); return; } if (!e) { e = $('<button id="replay" class="btn" style="position:absolute;left:50%;margin-left:-110px;width:220px;height:50px;font-size:18px;bottom:calc(120px + env(safe-area-inset-bottom))">&#9654; REPLAY</button>'); root.appendChild(e); } e.onclick = fn; };
  U.fps = (t) => { let e = q('fps'); if (!e) { e = $('<div id="fps"></div>'); root.appendChild(e); } e.textContent = t; };
  U.skipBtn = (label, fn) => { let e = q('skip2'); if (!label) { if (e) e.remove(); return; } if (!e) { e = $('<button id="skip2" class="back" style="left:auto;right:12px;top:auto;bottom:calc(30px + env(safe-area-inset-bottom))"></button>'); root.appendChild(e); } e.textContent = label; e.onclick = fn; };
  return U;
}
export { yd, ft, toPar, esc };
