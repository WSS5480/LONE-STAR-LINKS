// Lone Star Links — online lobby (its own file so it stays out of the swing/HUD code).
// ONLINE -> pick a name -> CREATE ROOM or JOIN WITH CODE -> lobby (players + share-the-code) -> host taps START.
// In play it shows the "Waiting for <name>" banner and a reconnecting pill. One instruction on screen at a time.
// The transport is Net.ws (net.js); the server address is the one constant in net.js (SERVER / window.LSL_SERVER).
const $ = (h) => { const d = document.createElement('div'); d.innerHTML = h.trim(); return d.firstChild; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'lsl-online', NAME = 'lsl-name';
const css = `
#lobby .tip1 { text-align:center; font-weight:800; color:#e8f0e0; margin:2px 0 10px; font-size:15px; }
#lobby .code { text-align:center; font-size:46px; font-weight:900; font-style:italic; letter-spacing:8px; color:var(--gold); margin:0 0 2px; }
#lobby .share { text-align:center; font-size:13px; font-weight:700; color:#b9c9b0; margin-bottom:6px; }
#lobby .codein { width:100%; height:64px; text-align:center; font-size:38px; letter-spacing:10px; text-transform:uppercase; font-weight:900; border-radius:12px; border:1px solid var(--line); background:rgba(255,255,255,0.08); color:#fff; }
#lobby .msg { min-height:18px; text-align:center; color:#ffb199; font-weight:800; font-size:13px; margin:6px 0; }
#lobby .btn { width:100%; }
#lobby .tag { font-size:11px; font-weight:900; color:var(--ink); background:var(--gold); border-radius:6px; padding:1px 6px; margin-left:6px; vertical-align:middle; font-style:normal; }
#lobby .off2 { color:#ff9c7a; }
#lobby .note { font-size:12.5px; color:#b9c9b0; font-weight:700; text-align:center; margin-top:8px; }
#waitBar { position:absolute; left:50%; transform:translateX(-50%); top:calc(12px + env(safe-area-inset-top)); width:min(340px,90vw); padding:10px 14px; text-align:center; z-index:6; pointer-events:none; }
#waitBar .wt .dot { margin-right:6px; } #waitBar .wt { display:block; font-size:18px; font-style:italic; font-weight:900; }
#waitBar .ws { display:block; font-size:12px; color:#b9c9b0; font-weight:700; }
#netPill { position:absolute; right:12px; top:calc(64px + env(safe-area-inset-top)); padding:6px 10px; font-size:12px; font-weight:900; z-index:7; color:#ffcf3f; }
`;

export function createLobby(o) {
  const { U, G, Net } = o;
  if (!document.getElementById('lobbyCss')) { const st = document.createElement('style'); st.id = 'lobbyCss'; st.textContent = css; document.head.appendChild(st); }
  const L = { net: null, room: null, stage: null, inMatch: false, waitSeat: null };
  const me = { name: '', color: G.COLORS[0] };
  try { me.name = localStorage.getItem(NAME) || ''; } catch (e) {}
  const saved = () => { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); return s && Date.now() - s.at < 6 * 3600e3 && s.url === Net.serverUrl() ? s : null; } catch (e) { return null; } };
  const save = () => { try { if (L.net && L.net.info.token) localStorage.setItem(KEY, JSON.stringify({ url: Net.serverUrl(), code: L.net.info.code, token: L.net.info.token, at: Date.now() })); } catch (e) {} };
  const forget = () => { try { localStorage.removeItem(KEY); } catch (e) {} };
  const sheet = (inner, back) => { const el = $(`<div id="lobby" class="screen dim">${back ? '<button class="back">&#8592; Back</button>' : ''}<div class="sheet panel">${inner}</div></div>`); if (back) el.querySelector('.back').onclick = back; U.show(el); return el; };
  const mySeat = () => L.net ? L.net.info.seat : null;

  // ---------------------------------------------------------------- screens
  function offScreen(why, retry) {
    L.stage = 'off';
    const el = sheet(`<h2>ONLINE</h2><div class="tip1">Online is not switched on yet</div><div class="note">${esc(why)}</div>${retry ? '<button class="btn alt" data-a="retry" style="margin-top:14px">TRY AGAIN</button>' : ''}<button class="btn" data-a="pass" style="margin-top:10px">PASS &amp; PLAY INSTEAD</button>`, () => o.title());
    if (retry) el.querySelector('[data-a=retry]').onclick = retry;
    el.querySelector('[data-a=pass]').onclick = () => o.go('setup');
  }
  function busy(t) { L.stage = 'busy'; sheet(`<h2>ONLINE</h2><div class="tip1">${esc(t)}</div>`, () => { leave(); o.title(); }); }
  function nameScreen(msg) {
    L.stage = 'name'; const s = saved();
    const el = sheet(`<h2>ONLINE</h2><div class="tip1">Pick your name</div>
      <div class="prow"><div class="swatch" style="background:${me.color}" aria-label="Ball colour"></div><input maxlength="14" value="${esc(me.name)}" placeholder="Your name" aria-label="Your name"></div>
      <div class="msg">${esc(msg || '')}</div>
      ${s ? `<button class="btn" data-a="rejoin">REJOIN ROOM ${esc(s.code)}</button>` : ''}
      <button class="btn${s ? ' alt' : ''}" data-a="create">CREATE ROOM</button><button class="btn alt" data-a="join">JOIN WITH CODE</button>`, () => o.title());
    const inp = el.querySelector('input'), sw = el.querySelector('.swatch');
    sw.onclick = () => { me.color = G.COLORS[(G.COLORS.indexOf(me.color) + 1) % G.COLORS.length]; sw.style.background = me.color; };
    const takeName = () => { me.name = inp.value.trim().slice(0, 14); if (!me.name) { el.querySelector('.msg').textContent = 'Type a name first'; inp.focus(); return false; } try { localStorage.setItem(NAME, me.name); } catch (e) {} return true; };
    el.querySelector('[data-a=create]').onclick = () => { if (!takeName()) return; connect(() => L.net.create(me).then(joined, e => nameScreen(e.message))); };
    el.querySelector('[data-a=join]').onclick = () => { if (takeName()) joinScreen(); };
    if (s) el.querySelector('[data-a=rejoin]').onclick = () => connect(() => L.net.resume(s.code, s.token).then(m => { if (!m.room || m.room.phase === 'lobby') joined(m); else busy('Rejoining your match…'); }, e => { forget(); nameScreen(e.message); }));
  }
  function joinScreen(msg) {
    L.stage = 'join';
    const el = sheet(`<h2>JOIN A ROOM</h2><div class="tip1">Type the 4-letter room code</div><input class="codein" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="Room code"><div class="msg">${esc(msg || '')}</div><button class="btn" data-a="go">JOIN</button>`, () => nameScreen());
    const inp = el.querySelector('input'); inp.oninput = () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };
    el.querySelector('[data-a=go]').onclick = () => { const c = inp.value; if (c.length !== 4) { el.querySelector('.msg').textContent = 'Room codes have 4 letters'; return; } connect(() => L.net.join(c, me).then(joined, e => joinScreen(e.message))); };
    setTimeout(() => inp.focus(), 50);
  }
  function lobbyScreen() {
    L.stage = 'lobby'; const r = L.room; if (!r) return;
    const seat = mySeat(), host = r.players[r.host], amHost = seat === r.host, n = r.players.length;
    const instr = amHost ? (n < 2 ? 'Share the code — waiting for players' : 'Tap START when everyone is in') : 'Waiting for ' + (host ? host.name : 'the host') + ' to start';
    const el = sheet(`<h2>ROOM</h2><div class="code">${esc(r.code)}</div><div class="share">Share this code · ${n} of ${r.max} players</div><button class="btn alt" data-a="share" style="height:44px;font-size:15px">SHARE THE CODE</button>
      <div class="tip1" style="margin-top:12px">${esc(instr)}</div><div class="plist"></div>
      ${amHost ? `<button class="btn" data-a="start" ${n < 2 ? 'disabled style="opacity:0.45"' : ''}>START</button>` : ''}
      <button class="btn alt" data-a="quit" style="height:40px;font-size:13px;margin-top:10px;opacity:0.8">LEAVE ROOM</button>`, () => o.title());
    const P = el.querySelector('.plist');
    r.players.forEach(p => P.appendChild($(`<div class="pcard"><span class="dot" style="background:${p.color};width:18px;height:18px"></span><div class="nm"><b>${esc(p.name)}${p.seat === r.host ? '<span class="tag">HOST</span>' : ''}</b><span class="${p.online ? '' : 'off2'}">${p.online ? (p.seat === seat ? 'You' : 'Ready') : 'Reconnecting…'}</span></div></div>`)));
    el.querySelector('[data-a=share]').onclick = () => { const t = 'Join my Lone Star Links golf game — room code ' + r.code, url = location.href.split('?')[0];
      if (navigator.share) navigator.share({ title: 'Lone Star Links', text: t, url }).catch(() => {}); else if (navigator.clipboard) navigator.clipboard.writeText(t + ' ' + url).then(() => { el.querySelector('.share').textContent = 'Copied — paste it to your friends'; }, () => {}); };
    el.querySelector('[data-a=quit]').onclick = () => { leave(); nameScreen(); };
    const sb = el.querySelector('[data-a=start]'); if (sb) sb.onclick = () => { if (n >= 2) { sb.disabled = true; L.net.start({ skins: true, ctp: true }).catch(() => {}); } };
  }
  // ---------------------------------------------------------------- transport glue
  function connect(then) {
    const url = Net.serverUrl();
    if (!url) return offScreen('The game server address has not been set yet. Pass & Play works now.');
    busy('Connecting…');
    if (!L.net) { L.net = Net.ws(url, { timeout: 8000 }); bind(L.net); }
    L.net.connect().then(then, () => offScreen("Couldn't reach the game server. It may be starting up — try again in a minute.", () => connect(then)));
  }
  function bind(net) {
    net.onRoom(r => { L.room = r; if (L.stage === 'lobby' && r.phase === 'lobby') lobbyScreen(); if (L.inMatch) banner(); });
    net.onStart(m => { save(); L.inMatch = true; L.stage = 'match'; o.start(m, net, false); });
    net.onSync(m => { save(); if (m.room.phase === 'lobby') return; const was = L.inMatch; L.inMatch = true; L.stage = 'match'; o.start(m, net, was); });
    net.onError(e => { if (e.code === 'gone' || e.code === 'replaced') { forget(); if (L.inMatch) { L.inMatch = false; status('Your seat moved to another screen'); } } });
    net.onStatus(s => status(s === 'reconnecting' ? 'Reconnecting…' : null));
    net.onShot(m => { if (m.state && m.state.over) forget(); });
  }
  function joined(m) { save(); L.room = m.room; lobbyScreen(); }
  function leave() { if (L.net) { L.net.leave(); L.net = null; } L.room = null; L.inMatch = false; L.stage = null; forget(); banner(); status(null); }
  // ---------------------------------------------------------------- in-match bits
  let bar = null, pill = null, barT = null;
  function banner() {
    const seat = L.waitSeat, r = L.room;
    if (seat == null || !L.inMatch || !r || !r.players[seat]) { if (bar) bar.remove(); bar = null; clearInterval(barT); barT = null; return; }
    const p = r.players[seat];
    if (!bar) { bar = $('<div id="waitBar" class="panel"><b class="wt"></b><span class="ws"></span></div>'); U.root.appendChild(bar); }
    bar.querySelector('.wt').innerHTML = `<span class="dot" style="background:${p.color}"></span>Waiting for ${esc(p.name)}`;
    const until = r.turn && r.turn.seat === seat ? Date.now() + r.turn.left : null;
    const sub = () => { const left = until ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : null; bar.querySelector('.ws').textContent = !p.online ? (p.name + ' dropped' + (left != null ? ' — auto-plays in ' + left + 's' : '')) : (left != null && left <= 30 ? 'Auto-plays in ' + left + 's' : 'Watch their shot'); };
    sub(); clearInterval(barT); barT = setInterval(() => { if (bar) sub(); }, 1000);
  }
  function status(t) { if (!t) { if (pill) pill.remove(); pill = null; return; } if (!pill) { pill = $('<div id="netPill" class="panel"></div>'); U.root.appendChild(pill); } pill.textContent = t; }
  return {
    open() {
      if (!Net.serverUrl()) return offScreen('The game server address has not been set yet. Pass & Play works now.');
      // already in a room (went Back, shared the code, or reopened the app): return to that same room, never a new code
      if (L.net && L.room && L.room.phase === 'lobby') return lobbyScreen();
      const s = saved();
      if (s) return connect(() => L.net.resume(s.code, s.token).then(m => { if (!m.room || m.room.phase === 'lobby') joined(m); else busy('Rejoining your match…'); }, e => { forget(); nameScreen('That room has closed. Start a new one.'); }));
      nameScreen();
    },
    wait(seat) { L.waitSeat = seat; banner(); },
    leave, get seat() { return mySeat(); }, get room() { return L.room; }, get net() { return L.net; }
  };
}
