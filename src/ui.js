// Lone Star Links — the screens and HUD (DOM over the canvas). One instruction on screen at a time (#tip).
// Every summary drills down: a player's score card -> hole-by-hole detail with Back. No sideways tables: wrapped cards.
const G = window.Golf;
const $ = (h) => { const d = document.createElement('div'); d.innerHTML = h.trim(); return d.firstChild; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const yd = m => Math.round(m * G.YD), ft = m => Math.round(m * G.FT);
const toPar = v => v === 0 ? 'E' : v > 0 ? '+' + v : String(v);

export function createUI(app) {
  const root = document.getElementById('ui');
  const U = { root };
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
    <div id="pad" class="tap"><svg id="padRing" viewBox="0 0 168 168"><circle cx="84" cy="84" r="78" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="9"/><circle id="powArc" cx="84" cy="84" r="78" fill="none" stroke="url(#pg)" stroke-width="9" stroke-linecap="round" stroke-dasharray="0 999" transform="rotate(90 84 84)"/><defs><linearGradient id="pg" x1="0" x2="1"><stop offset="0" stop-color="#7cf27c"/><stop offset="0.7" stop-color="#ffcf3f"/><stop offset="1" stop-color="#ff5a2a"/></linearGradient></defs></svg><div id="ballTop"></div><div id="padHint">SWING</div></div>
  </div>`);
  root.appendChild(hud); U.hud = hud;
  const q = id => document.getElementById(id);
  U.el = { pad: q('pad'), ballTop: q('ballTop'), powArc: q('powArc'), tip: q('tip'), shotInfo: q('shotInfo'), clubUp: q('clubUp'), clubDn: q('clubDn'), typeBtn: q('typeBtn'), scoreBtn: q('scoreBtn'), readBtn: q('readBtn'), muteBtn: q('muteBtn'), holeCard: q('holeCard'), padHint: q('padHint') };
  U.tip = (t) => { const e = U.el.tip; if (!t) { e.classList.add('hide'); return; } e.textContent = t; e.classList.remove('hide'); U.el.shotInfo.classList.add('hide'); };
  U.shotInfo = (h) => { const e = U.el.shotInfo; if (!h) { e.classList.add('hide'); return; } e.innerHTML = h; e.classList.remove('hide'); U.el.tip.classList.add('hide'); };
  U.power = (back, col) => { const L = 2 * Math.PI * 78 * 0.92; U.el.powArc.setAttribute('stroke-dasharray', (Math.max(0, Math.min(1.1, back)) * L) + ' 999'); };
  U.rollBall = (dx, dy) => { const s = U.el.ballTop.style; const bx = (parseFloat(s.getPropertyValue('--bx')) || 0) + dx, by = (parseFloat(s.getPropertyValue('--by')) || 0) + dy; s.setProperty('--bx', bx + 'px'); s.setProperty('--by', by + 'px'); };
  U.setHud = (s, info) => {
    const H = G.holeOf(s), p = s.turn >= 0 ? s.turn : 0, pl = s.players[p], b = s.balls[p], tot = G.totals(s)[p];
    q('holeNum').textContent = s.h + 1;
    hud.querySelector('.l1').textContent = 'PAR ' + H.par + ' · ' + H.yards + ' YDS';
    hud.querySelector('.l2').innerHTML = `<span class="dot" style="background:${pl.color}"></span>${esc(pl.name)}`;
    hud.querySelector('.l3').textContent = (s.opts.practice ? 'Practice tee' : 'Stroke ' + (b.strokes + 1) + ' · ' + (tot.holes ? toPar(tot.toPar) : 'E') + ' total');
    const d = G.distToPin(s, p), lie = G.LIES[b.lie] ? G.LIES[b.lie].name : b.lie;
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
    const el = $(`<div id="title" class="screen"><div class="logo"><div class="star"></div><div class="w1">LONE STAR<br>LINKS</div><div class="w2">ARCADE GOLF · RESACA RANCH</div></div>
      <div id="titleBtns"><button class="btn" data-a="solo">PLAY</button><button class="btn alt" data-a="pass">PASS &amp; PLAY<small>1–4 players, one phone</small></button><button class="btn alt" data-a="online">ONLINE<small>2–4 players, own phones</small></button></div></div>`);
    el.querySelector('[data-a=solo]').onclick = () => app.go('solo'); el.querySelector('[data-a=pass]').onclick = () => app.go('setup'); el.querySelector('[data-a=online]').onclick = () => app.go('online');
    U.show(el); return el;
  };
  U.setup = (cfg) => {
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2>PASS &amp; PLAY</h2><div class="plist"></div><button class="btn alt add" style="height:44px;font-size:15px;width:100%">+ ADD PLAYER</button>
      <div class="toggle"><div>Skins<small>Lowest score wins the hole; ties carry over</small></div><div class="sw" data-k="skins"></div></div>
      <div class="toggle"><div>Closest to the pin<small>On the par 3, tee shots that hold the green</small></div><div class="sw" data-k="ctp"></div></div>
      <button class="btn go" style="width:100%;margin-top:14px">TEE IT UP</button></div></div>`);
    const render = () => {
      const L = el.querySelector('.plist'); L.innerHTML = '';
      cfg.players.forEach((p, i) => { const r = $(`<div class="prow"><div class="swatch" style="background:${p.color}"></div><input maxlength="14" value="${esc(p.name)}" aria-label="Player ${i + 1} name"><button class="x" ${cfg.players.length < 2 ? 'disabled' : ''}>&#215;</button></div>`);
        r.querySelector('.swatch').onclick = () => { const used = cfg.players.map(q => q.color); let k = G.COLORS.indexOf(p.color); for (let n = 0; n < G.COLORS.length; n++) { k = (k + 1) % G.COLORS.length; if (!used.includes(G.COLORS[k])) break; } p.color = G.COLORS[k]; render(); };
        r.querySelector('input').oninput = e => { p.name = e.target.value; };
        r.querySelector('.x').onclick = () => { if (cfg.players.length > 1) { cfg.players.splice(i, 1); render(); } };
        L.appendChild(r); });
      el.querySelector('.add').style.display = cfg.players.length >= 4 ? 'none' : '';
      el.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', !!cfg.opts[s.dataset.k]));
    };
    el.querySelector('.add').onclick = () => { const used = cfg.players.map(q => q.color); cfg.players.push({ name: 'Player ' + (cfg.players.length + 1), color: G.COLORS.find(c => !used.includes(c)) }); render(); };
    el.querySelectorAll('.sw').forEach(s => s.onclick = () => { cfg.opts[s.dataset.k] = !cfg.opts[s.dataset.k]; render(); });
    el.querySelector('.go').onclick = () => { cfg.players.forEach((p, i) => { p.name = (p.name || '').trim() || 'Player ' + (i + 1); }); app.go('start', cfg); };
    el.querySelector('.back').onclick = () => app.go('title');
    render(); U.show(el); return el;
  };
  U.plate = (s) => {
    const H = G.holeOf(s);
    const el = $(`<div class="screen" style="justify-content:flex-end"><div id="plate"><div class="in"><div class="h">HOLE ${s.h + 1}</div><div class="n">${esc(H.name.toUpperCase())}</div><div class="d">PAR ${H.par} · ${H.yards} YARDS</div></div></div><button id="skip">SKIP &#9654;</button></div>`);
    el.onclick = () => app.skipFlyover(); U.show(el); return el;
  };
  U.handoff = (s, onGo) => {
    const p = s.players[s.turn], b = s.balls[s.turn], H = G.holeOf(s);
    const where = b.strokes === 0 ? 'On the tee' : (G.LIES[b.lie] ? G.LIES[b.lie].name : b.lie) + ' · ' + (b.lie === 'green' ? ft(G.distToPin(s, s.turn)) + ' ft' : yd(G.distToPin(s, s.turn)) + ' yds') + ' to go';
    const el = $(`<div id="handoff" class="screen dim"><div class="big">HAND THE PHONE TO</div><div class="who"><span class="dot" style="background:${p.color}"></span>${esc(p.name)}</div><div class="sub">Hole ${s.h + 1} · ${where}</div><button class="btn">I'M ${esc(p.name.toUpperCase().slice(0, 10))} — GO</button></div>`);
    el.querySelector('.btn').onclick = () => { U.show(null); onGo(); }; U.show(el); return el;
  };
  // scorecard: wrapped player cards (tap -> hole-by-hole detail, Back returns)
  U.card = (s, opt) => {
    opt = opt || {};
    const st = G.standings(s), last = opt.hole != null ? opt.hole : s.h;
    const el = $(`<div class="screen dim"><div class="sheet panel"><h2>${opt.final ? 'FINAL — ' + esc(G.COURSE.name.toUpperCase()) : opt.hole != null ? 'HOLE ' + (opt.hole + 1) + ' COMPLETE' : 'SCORECARD'}</h2><div class="cards"></div><div class="side"></div><div class="btns"></div></div></div>`);
    const C = el.querySelector('.cards');
    st.forEach((t, rank) => { const pl = s.players[t.p], v = s.scores[t.p][last], par = G.hole(s.holes[last]).par;
      const holeTxt = v != null && opt.hole != null ? `${v} <span class="sname">${G.scoreName(v, par)}</span>` : '';
      const c = $(`<div class="pcard"><div class="rk">${s.players.length > 1 ? rank + 1 : ''}</div><span class="dot" style="background:${pl.color};width:18px;height:18px"></span><div class="nm"><b>${esc(pl.name)}</b><span>${holeTxt || (t.holes + (t.holes === 1 ? ' hole' : ' holes') + ' played')}${t.style ? ' · ' + t.style + ' style' : ''}</span></div><div class="sc"><b>${t.holes ? toPar(t.toPar) : '–'}</b><span>${t.strokes} strokes &#8250;</span></div></div>`);
      c.onclick = () => U.detail(s, t.p, () => U.card(s, opt)); C.appendChild(c); });
    // side games
    const side = []; if (s.opts.skins && s.players.length > 1) { const w = s.skins.won.map((n, i) => s.players[i].name + ' ' + n).join(' · '); side.push('<b>Skins:</b> ' + esc(w) + (s.skins.carry ? ' · ' + s.skins.carry + ' carrying' : '')); }
    if (s.opts.ctp) Object.keys(s.ctp).forEach(h => { const c = s.ctp[h]; side.push('<b>Closest to pin (hole ' + (+h + 1) + '):</b> ' + esc(s.players[c.p].name) + ' · ' + ft(c.d) + ' ft'); });
    el.querySelector('.side').innerHTML = side.join('<br>');
    const B = el.querySelector('.btns');
    if (opt.final) { const a = $('<button class="btn">PLAY AGAIN</button>'); a.onclick = () => app.go('again'); const b = $('<button class="btn alt">TITLE</button>'); b.onclick = () => app.go('title'); B.appendChild(a); B.appendChild(b); }
    else if (opt.hole != null) { const a = $('<button class="btn">NEXT HOLE &#9654;</button>'); a.onclick = () => { U.show(null); app.nextHole(); }; B.appendChild(a); }
    else { const a = $('<button class="btn alt">BACK TO THE SHOT</button>'); a.onclick = () => { U.show(null); app.resume(); }; B.appendChild(a); }
    U.show(el); return el;
  };
  U.detail = (s, p, back) => {
    const pl = s.players[p];
    const el = $(`<div class="screen dim"><button class="back">&#8592; Back</button><div class="sheet panel"><h2><span class="dot" style="background:${pl.color};width:16px;height:16px;margin-right:8px"></span>${esc(pl.name.toUpperCase())}</h2><div class="rows"></div></div></div>`);
    const R = el.querySelector('.rows');
    s.holes.forEach((hi, h) => { const H = G.hole(hi), v = s.scores[p][h], sty = s.style[p][h] || 0;
      const why = s.styleLog.filter(x => x.p === p && x.h === h).map(x => x.why.join(', ')).join(' · ');
      R.appendChild($(`<div class="hrow"><div class="top"><span>Hole ${h + 1} · ${esc(H.name)}</span><b>${v != null ? v : (h === s.h && !s.over ? '…' : '–')}</b></div><div class="sub">Par ${H.par} · ${H.yards} yds${v != null ? ' · ' + G.scoreName(v, H.par) : ''}${sty ? ' · ' + sty + ' style' + (why ? ' (' + esc(why) + ')' : '') : ''}</div></div>`)); });
    const t = G.totals(s)[p]; R.appendChild($(`<div class="hrow"><div class="top"><span>Total</span><b>${t.strokes} (${t.holes ? toPar(t.toPar) : 'E'})</b></div><div class="sub">${t.style} style points</div></div>`));
    el.querySelector('.back').onclick = back; U.show(el); return el;
  };
  U.replayBtn = (fn) => { let e = q('replay'); if (!fn) { if (e) e.remove(); return; } if (!e) { e = $('<button id="replay" class="btn" style="position:absolute;left:50%;margin-left:-110px;width:220px;height:50px;font-size:18px;bottom:calc(120px + env(safe-area-inset-bottom))">&#9654; REPLAY</button>'); root.appendChild(e); } e.onclick = fn; };
  U.fps = (t) => { let e = q('fps'); if (!e) { e = $('<div id="fps"></div>'); root.appendChild(e); } e.textContent = t; };
  U.skipBtn = (label, fn) => { let e = q('skip2'); if (!label) { if (e) e.remove(); return; } if (!e) { e = $('<button id="skip2" class="back" style="left:auto;right:12px;top:auto;bottom:calc(30px + env(safe-area-inset-bottom))"></button>'); root.appendChild(e); } e.textContent = label; e.onclick = fn; };
  return U;
}
export { yd, ft, toPar, esc };
