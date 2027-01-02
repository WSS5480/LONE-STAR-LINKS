// Lone Star Links — online: My Games, new game, join (code or invite link), lobby, turn alerts (Web Push), the in-play
// "Waiting for <name>" banner. Its own file so it stays out of the swing/HUD code. One instruction on screen at a time.
// A phone can be in several games: each is stored locally as {code, token, title, seen} (14 days) and checked with the
// server by id. The transport is Net.ws (net.js); the server address is the one constant in net.js (SERVER).
import { Looks, ava, addCss, createMyGolfer } from './myface.js';
const $ = (h) => { const d = document.createElement('div'); d.innerHTML = h.trim(); return d.firstChild; };
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const GAMES = 'lsl-games', OLD = 'lsl-online', NAME = 'lsl-name', COLOR = 'lsl-color', ASKED = 'lsl-push-asked', KEEP = 14 * 24 * 3600e3;
const css = `
#lobby .tip1 { text-align:center; font-weight:800; color:#e8f0e0; margin:2px 0 10px; font-size:15px; }
#lobby .code { text-align:center; font-size:14px; font-weight:800; color:#b9c9b0; margin:-6px 0 8px; }
#lobby .code b { color:var(--gold); font-size:19px; letter-spacing:3px; font-style:italic; }
#lobby .share { text-align:center; font-size:13px; font-weight:700; color:#b9c9b0; margin-bottom:6px; overflow-wrap:anywhere; }
#lobby .codein { width:100%; height:64px; text-align:center; font-size:38px; letter-spacing:10px; text-transform:uppercase; font-weight:900; border-radius:12px; border:1px solid var(--line); background:rgba(255,255,255,0.08); color:#fff; box-sizing:border-box; }
#lobby .tin { width:100%; box-sizing:border-box; height:46px; border-radius:10px; border:1px solid var(--line); background:rgba(255,255,255,0.08); color:#fff; font-size:17px; font-weight:800; padding:0 12px; }
#lobby .lbl { font-size:12px; font-weight:800; color:#b9c9b0; margin:10px 2px 4px; }
#lobby .msg { min-height:18px; text-align:center; color:#ffb199; font-weight:800; font-size:13px; margin:6px 0; }
#lobby .btn { width:100%; }
#lobby .rj .btn { margin-top:8px; }
#lobby .wadd { display:flex; flex-direction:column; gap:8px; margin-top:12px; }
#lobby .wadd select, #lobby .wadd input { height:44px; border-radius:10px; border:1px solid rgba(255,255,255,0.25); background:rgba(0,0,0,0.35); color:#fff; font:600 15px system-ui,sans-serif; padding:0 12px; }
#lobby .pcard .btn.sm { height:34px; }
#lobby .btn.sm { height:40px; font-size:13px; margin-top:10px; opacity:0.85; }
#lobby .tag { font-size:11px; font-weight:900; color:var(--ink); background:var(--gold); border-radius:6px; padding:1px 6px; margin-left:6px; vertical-align:middle; font-style:normal; }
#lobby .note { font-size:12.5px; color:#b9c9b0; font-weight:700; text-align:center; margin-top:8px; }
#lobby .modes { display:flex; flex-direction:column; gap:8px; margin:4px 0 6px; }
#lobby .mode { text-align:left; padding:10px 12px; border-radius:12px; border:2px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.05); color:#fff; font-weight:900; font-size:15px; }
#lobby .pgrid { display:grid; grid-template-columns:1fr 1fr; gap:6px; margin:4px 0 6px; } #lobby .pgrid .mode { padding:8px 10px; font-size:13px; }
#lobby .mode small { display:block; font-weight:700; font-size:11.5px; color:#b9c9b0; margin-top:2px; }
#lobby .mode.on { border-color:var(--gold); background:rgba(255,207,63,0.12); }
#lobby .gcard { display:block; width:100%; text-align:left; padding:12px; margin:8px 0; border-radius:12px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:#fff; position:relative; font-family:inherit; }
#lobby .gcard.turn { border-color:var(--gold); background:rgba(255,207,63,0.1); }
#lobby .gcard .gt { font-size:17px; font-weight:900; font-style:italic; padding-right:78px; overflow-wrap:anywhere; }
#lobby .gcard .gp { font-size:12.5px; color:#cfdcc6; font-weight:700; margin-top:3px; overflow-wrap:anywhere; }
#lobby .gcard .gs { font-size:13px; font-weight:900; margin-top:5px; color:#e8f0e0; }
#lobby .gcard.turn .gs { color:var(--gold); }
#lobby .gcard .gx { position:absolute; right:8px; bottom:8px; width:34px; height:34px; border-radius:17px; display:flex; align-items:center; justify-content:center; background:rgba(255,255,255,0.12); border:1px solid rgba(255,255,255,0.25); font-size:16px; font-weight:900; color:#fff; }
#lobby .gcard .gs { padding-right:42px; }
#lobby .gcard .badge { position:absolute; right:10px; top:10px; font-size:10.5px; font-weight:900; color:var(--ink); background:var(--gold); border-radius:8px; padding:2px 7px; }
#lobby .gcard.dead { opacity:0.55; }
#waitBar { position:absolute; left:50%; transform:translateX(-50%); top:calc(12px + env(safe-area-inset-top)); width:min(340px,90vw); padding:9px 14px; text-align:center; z-index:6; pointer-events:none; box-sizing:border-box; }
#waitBar .wn { display:block; font-size:11px; color:var(--gold); font-weight:900; letter-spacing:0.5px; text-transform:uppercase; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
#waitBar .wt .dot { margin-right:6px; } #waitBar .wt { display:block; font-size:18px; font-style:italic; font-weight:900; }
#waitBar .ws { display:block; font-size:12px; color:#b9c9b0; font-weight:700; }
#gamesBtn { top:auto; bottom:calc(24px + env(safe-area-inset-bottom)); z-index:7; }
#gameTypeBtn { left:auto; right:12px; top:auto; bottom:calc(24px + env(safe-area-inset-bottom)); z-index:7; }
#typeNote { position:absolute; left:50%; transform:translateX(-50%); top:calc(234px + env(safe-area-inset-top)); width:max-content; max-width:min(330px,84vw); padding:10px 16px; text-align:center; font-size:15px; font-weight:900; color:#ffcf3f; z-index:30; pointer-events:none; box-sizing:border-box; }
#shotClock { position:absolute; left:10px; top:calc(218px + env(safe-area-inset-top)); padding:5px 12px; font-size:14px; font-weight:900; z-index:7; pointer-events:none; white-space:nowrap; } #shotClock.low { color:#ffb199; }
#ui #shotClock.onCard { left:50%; transform:translateX(-50%); top:calc(8px + env(safe-area-inset-top)); z-index:60; visibility:visible !important; background:#10261a; } /* the clock runs while you read the hole card: show it there */
#ui:has(.screen.dim) #waitBar, #ui:has(.screen.dim) #gamesBtn, #ui:has(.screen.dim) #gameTypeBtn, #ui:has(.screen.dim) #shotClock, body:has(#ui .screen.dim) #flyBtn, body:has(#ui .screen.dim) #lookBtn, body:has(#ui .screen.dim) #rkBtn, body:has(#ui .screen.dim) #liveScore, body:has(#ui .screen.dim) #miniCard { visibility:hidden; } /* a menu sheet (scorecard, game log, wagers) is up: the in-match strips stay out of its way */
#netPill { position:absolute; right:12px; top:calc(84px + env(safe-area-inset-top)); padding:6px 10px; font-size:12px; font-weight:900; z-index:7; color:#ffcf3f; }
`;

export function createLobby(o) {
  const { U, G, Net } = o;
  if (!document.getElementById('lobbyCss')) { const st = document.createElement('style'); st.id = 'lobbyCss'; st.textContent = css; document.head.appendChild(st); }
  const L = { net: null, room: null, stage: null, inMatch: false, waitSeat: null, pushKey: undefined };
  const me = { name: '', color: G.COLORS[0] };
  try { me.name = localStorage.getItem(NAME) || ''; me.color = localStorage.getItem(COLOR) || me.color; } catch (e) {}
  // ---------------------------------------------------------------- PROFILE: same phone + PIN sign-in as Frontier Casino
  // (Dec 13 2026, Steve: "Need same pin signin for golf to remember your profile"). Signed in, the golf profile — name, ball colour, online
  // games and games played — is kept on the games server with that player, so a new phone or a fresh install signs in and has it all back.
  const PT = 'lsl-pt', HIST = 'lsl-history'; let profTimer = null, profBusy = false;
  const ptok = () => { try { return localStorage.getItem(PT) || ''; } catch (e) { return ''; } };
  const histGet = () => { try { const a = JSON.parse(localStorage.getItem(HIST) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  const tombs = () => { try { const t = JSON.parse(localStorage.getItem('lsl-del') || '{}'); return { g: t.g || [], h: t.h || [] }; } catch (e) { return { g: [], h: [] }; } };
  function tomb(k, id) { const t = tombs(); if (!t[k].includes(id)) t[k].unshift(id); t[k] = t[k].slice(0, 300); try { localStorage.setItem('lsl-del', JSON.stringify(t)); } catch (e) {} profSoon(); }
  window.addEventListener('lsl-histdel', e => tomb('h', e.detail));
  const profNow = () => { let list = []; try { list = JSON.parse(localStorage.getItem(GAMES) || '[]'); } catch (e) {} return { v: 1, name: me.name, color: me.color, games: list, history: histGet().slice(0, 150), del: tombs(), noInv: noInv(), at: Date.now() }; };
  const noInv = () => { try { return localStorage.getItem('lsl-noinv') === '1'; } catch (e) { return false; } };
  const post = (u, b) => fetch(httpBase() + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
  function profSoon() { if (!ptok() || profBusy) return; clearTimeout(profTimer); profTimer = setTimeout(profUp, 1500); }
  function profUp() { const t = ptok(); if (!t || !Net.serverUrl()) return Promise.resolve();
    return fetch(httpBase() + '/casino/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t, app: 'golf', profile: profNow() }) }).catch(() => {}); }
  function profMerge(pr) { if (!pr) return; profBusy = true;
    try { if (pr.name) { me.name = pr.name; localStorage.setItem(NAME, me.name); } if (pr.color) { me.color = pr.color; localStorage.setItem(COLOR, me.color); } localStorage.setItem('lsl-noinv', pr.noInv ? '1' : '0');
      const T = tombs(); if (pr.del) { (pr.del.g || []).forEach(x => { if (!T.g.includes(x)) T.g.push(x); }); (pr.del.h || []).forEach(x => { if (!T.h.includes(x)) T.h.push(x); }); localStorage.setItem('lsl-del', JSON.stringify(T)); }
      let mine = []; try { mine = JSON.parse(localStorage.getItem(GAMES) || '[]'); } catch (e) {} const byG = new Map(); (pr.games || []).concat(mine).forEach(g => { if (g && g.code && !T.g.includes(g.code)) { const x = byG.get(g.code); if (!x || (g.at || 0) > (x.at || 0)) byG.set(g.code, g); } });
      localStorage.setItem(GAMES, JSON.stringify([...byG.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 30)));
      const byH = new Map(); (pr.history || []).concat(histGet()).forEach(h => { if (h && h.id && !byH.has(h.id) && !T.h.includes(h.id)) byH.set(h.id, h); });
      localStorage.setItem(HIST, JSON.stringify([...byH.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 150)));
    } catch (e) {} profBusy = false; }
  function profPull() { const t = ptok(); if (!t || !Net.serverUrl()) return Promise.resolve(null);
    return fetch(httpBase() + '/casino/profile?app=golf&t=' + encodeURIComponent(t)).then(r => r.status === 404 ? (localStorage.removeItem(PT), null) : r.json()).then(j => { if (j && j.player) { try { localStorage.setItem('lsl-pname', j.player.name || ''); } catch (e) {} profMerge(j.profile); profUp(); } return j; }, () => null); }
  window.addEventListener('lsl-profile', profSoon);
  function profScreen(msg) { const t = ptok(), back = () => o.home();
    if (t) { let nm = ''; try { nm = localStorage.getItem('lsl-pname') || me.name; } catch (e) {}
      const el = sheet(`<h2>YOUR PROFILE</h2><div class="tip1">Signed in as <b>${esc(nm)}</b></div><button class="mebtn" data-a="golfer">${Looks.mine ? ava(Looks.mine.id, me.color, 58) : '<span class="noface" style="width:58px;height:58px;margin:0;flex:none"></span>'}<span>MY GOLFER<small>${Looks.mine ? 'Change your photo, hair or outfit' : 'Add a photo so he looks like you'}</small></span></button><div class="note">Your name, ball colour, online games and games played are saved to your account. Sign in on any phone with the same phone number and PIN you use in Frontier Casino.</div><div class="msg">${esc(msg || '')}</div><div class="msg2"></div><button class="btn alt" data-a="inv" style="height:44px;font-size:14px"></button>${pushable() && !iosBrowser() && Notification.permission !== 'granted' ? '<button class="btn alt" data-a="al" style="height:44px;font-size:14px">TURN ON ALERTS</button>' : ''}<button class="btn" data-a="sync">SAVE NOW</button><button class="btn alt" data-a="out">SIGN OUT ON THIS PHONE</button>`, back);
      el.querySelector('[data-a=golfer]').onclick = () => myGolfer.open(); const iv = el.querySelector('[data-a=inv]'), lab = () => { iv.textContent = 'LET PLAYERS INVITE ME: ' + (noInv() ? 'OFF' : 'ON'); }; lab(); iv.onclick = () => { try { localStorage.setItem('lsl-noinv', noInv() ? '0' : '1'); } catch (e) {} lab(); profUp(); };
      const al = el.querySelector('[data-a=al]'); if (al) al.onclick = () => Promise.resolve(Notification.requestPermission()).then(p => { if (p === 'granted') { al.remove(); subscribe(); el.querySelector('.msg').textContent = 'Alerts are on.'; } else el.querySelector('.msg').textContent = 'Alerts are blocked for this app in the phone settings.'; });
      el.querySelector('[data-a=sync]').onclick = () => profUp().then(() => { el.querySelector('.msg').textContent = 'Saved.'; });
      el.querySelector('[data-a=out]').onclick = () => { profUp().then(() => acctAlerts(false)).then(() => { try { localStorage.removeItem(PT); localStorage.removeItem('lsl-pname'); } catch (e) {} Looks.setMine(null); back(); }); }; return; }
    const el = sheet(`<h2>SIGN IN</h2><div class="tip1">Same phone number and PIN as Frontier Casino</div><div class="note">Saves your golf profile — name, ball colour, online games and games played — so it follows you to any phone.</div>
      <input class="nm" data-f="ph" inputmode="tel" maxlength="14" placeholder="Phone number" aria-label="Phone number"><input class="nm" data-f="pin" inputmode="numeric" type="password" maxlength="6" placeholder="PIN (4–6 digits)" aria-label="PIN">
      <div class="msg">${esc(msg || '')}</div><button class="btn" data-a="in">SIGN IN</button><button class="btn alt" data-a="new">NEW? MAKE A PROFILE</button>`, back);
    const f = k => el.querySelector(`[data-f=${k}]`).value.trim(), say = m => { el.querySelector('.msg').textContent = m; };
    el.querySelector('[data-a=in]').onclick = () => { if (!Net.serverUrl()) return say('The game server is not set up yet.'); say('Signing in…');
      fetch(httpBase() + '/casino/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: f('ph'), pin: f('pin') }) }).then(r => r.json()).then(j => {
        if (!j || !j.t) return say((j && j.error) || "Couldn't sign in");
        try { localStorage.setItem(PT, j.t); } catch (e) {} profPull().then(() => { Looks.pull(); o.home(); }); }, () => say("Couldn't reach the server — try again")); };
    el.querySelector('[data-a=new]').onclick = () => newProfile(); }
  function newProfile() { const back = () => profScreen();
    const el = sheet(`<h2>MAKE A PROFILE</h2><div class="tip1">Pick a phone number and PIN to sign in with</div><div class="note">It's the same account as Frontier Casino — use it to sign in to either game on any phone.</div>${nameRow()}
      <input class="nm" data-f="ph" inputmode="tel" maxlength="14" placeholder="Phone number" aria-label="Phone number"><input class="nm" data-f="pin" inputmode="numeric" type="password" maxlength="6" placeholder="New PIN (4–6 digits)" aria-label="PIN">
      <div class="msg"></div><button class="btn" data-a="go">SAVE MY PROFILE</button>`, back);
    const take = bindName(el), f = k => el.querySelector(`[data-f=${k}]`).value.trim(), say = m => { el.querySelector('.msg').textContent = m; };
    el.querySelector('[data-a=go]').onclick = () => { if (!take()) return; if (!/^\d{4,6}$/.test(f('pin'))) return say('PIN is 4 to 6 digits'); say('Saving…');
      const post = (u, b) => fetch(httpBase() + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
      post('/casino/join', { name: me.name }).then(j => { if (!j || !j.t) throw new Error((j && j.error) || "Couldn't make the profile");
        return post('/casino/pin', { t: j.t, phone: f('ph'), pin: f('pin') }).then(k => { if (!k || !k.player) throw new Error((k && k.error) || "Couldn't save that phone and PIN"); try { localStorage.setItem(PT, j.t); localStorage.setItem('lsl-pname', me.name); } catch (e) {} return profUp(); }); })
        .then(() => o.home(), e => say(e.message === 'that phone is already used by another player' ? 'That phone already has an account — go back and SIGN IN with its PIN' : e.message)); }; }
  function profButton() { const tb = document.getElementById('titleBtns'); if (!tb || document.getElementById('profBtn')) return; let nm = ''; try { nm = localStorage.getItem('lsl-pname') || ''; } catch (e) {}
    const b = document.createElement('button'); b.id = 'profBtn'; b.className = 'btn alt'; b.style.cssText = 'flex:1.25 1 0;height:44px;font-size:15px';
    b.innerHTML = ptok() ? (Looks.mine ? ava(Looks.mine.id, me.color, 26, 12, 'margin:-4px 4px -4px 0') : '&#128100; ') + esc((nm || 'PROFILE').trim().split(/\s+/)[0]).toUpperCase() : '&#128100; SIGN IN'; b.style.whiteSpace = 'nowrap'; b.style.minWidth = 0; b.style.letterSpacing = 0; b.style.padding = '0 4px'; b.onclick = () => profScreen();
    const row = tb.querySelector('[data-a=history]'); if (row && row.parentNode) row.parentNode.appendChild(b); else tb.appendChild(b); }
  const sheet = (inner, back) => { const el = $(`<div id="lobby" class="screen dim">${back ? '<button class="back">&#8592; Back</button>' : ''}<div class="sheet panel">${inner}</div></div>`); if (back) el.querySelector('.back').onclick = back; U.show(el); return el; };
  const mySeat = () => L.net ? L.net.info.seat : null;
  const httpBase = () => String(Net.serverUrl()).replace(/^ws/, 'http').replace(/\/+$/, '');
  // MY GOLFER (Dec 27 2026, Steve: "Photos we can add to the app for each persons profile"): src/myface.js. Looks and pictures come by account.
  addCss(); Net.pt = ptok; Looks.init({ base: httpBase, token: ptok, onMine: () => { const b = document.getElementById('profBtn'); if (b) { b.remove(); profButton(); } o.looks && o.looks(); } });
  const lookOf = p => (p && p.look) || null; // the server says which seat has which golfer
  function newLooks(r) { const k = r.code + r.players.map(p => p.look || '-').join(); if (k !== L.lookKey) { L.lookKey = k; setTimeout(() => o.looks && o.looks()); } } // someone's golfer changed (also mid-game)
  const myGolfer = createMyGolfer({ sheet, color: () => me.color, back: () => profScreen() });

  // ---------------------------------------------------------------- this phone's games (localStorage, 14 days)
  function games() {
    let list = [];
    try { list = JSON.parse(localStorage.getItem(GAMES) || '[]'); } catch (e) {}
    try { const old = JSON.parse(localStorage.getItem(OLD) || 'null'); if (old && old.code && old.token && !list.some(g => g.code === old.code)) { list.push({ code: old.code, token: old.token, url: old.url, title: 'Game ' + old.code, at: old.at || Date.now() }); putGames(list); } localStorage.removeItem(OLD); } catch (e) {}
    const url = Net.serverUrl();
    return list.filter(g => g && g.code && g.token && (!g.url || g.url === url) && Date.now() - (g.at || 0) < KEEP);
  }
  function putGames(list) { try { localStorage.setItem(GAMES, JSON.stringify(list.slice(0, 30))); } catch (e) {} profSoon(); }
  function upsert(code, token, extra) { try { const t = JSON.parse(localStorage.getItem('lsl-del') || '{}'); if (t.g && t.g.includes(code)) { t.g = t.g.filter(x => x !== code); localStorage.setItem('lsl-del', JSON.stringify(t)); } } catch (e) {} const list = games(); let g = list.find(x => x.code === code); if (!g) { if (!token) return null; g = { code }; list.unshift(g); } Object.assign(g, extra || {}, { token: token || g.token, url: Net.serverUrl(), at: Date.now() }); putGames(list); return g; }
  function entry(code) { return games().find(g => g.code === code) || null; }
  function forgetGame(code) { putGames(games().filter(g => g.code !== code)); }
  function remember() { const i = L.net && L.net.info; if (i && i.code && i.token) upsert(i.code, i.token, L.room && L.room.code === i.code && L.room.title ? { title: L.room.title } : {}); }
  const setSeen = (code, n) => { const list = games(), g = list.find(x => x.code === code); if (g && (g.seen == null || n > g.seen)) { g.seen = n; putGames(list); } };

  // ---------------------------------------------------------------- screens
  function offScreen(why, retry) {
    L.stage = 'off';
    const el = sheet(`<h2>ONLINE</h2><div class="tip1">${retry ? "Can't reach the game server" : 'Online is not switched on yet'}</div><div class="note">${esc(why)}</div>${retry ? '<button class="btn alt" data-a="retry" style="margin-top:14px">TRY AGAIN</button>' : ''}<button class="btn" data-a="pass" style="margin-top:10px">PASS &amp; PLAY INSTEAD</button>`, () => o.home());
    if (retry) el.querySelector('[data-a=retry]').onclick = retry;
    el.querySelector('[data-a=pass]').onclick = () => o.go('setup');
  }
  function busy(t) { L.stage = 'busy'; sheet(`<h2>ONLINE</h2><div class="tip1">${esc(t)}</div>`, () => myGames()); }
  const nameRow = () => `<div class="prow"><div class="swatch" style="background:${me.color}" aria-label="Ball colour"></div><input class="nm" maxlength="14" value="${esc(me.name)}" placeholder="Your name" aria-label="Your name"></div>`;
  function bindName(el) {
    const sw = el.querySelector('.swatch'); if (sw) sw.onclick = () => { me.color = G.COLORS[(G.COLORS.indexOf(me.color) + 1) % G.COLORS.length]; sw.style.background = me.color; };
    return () => { const inp = el.querySelector('input.nm'); if (!inp) return true; me.name = inp.value.trim().slice(0, 14); if (!me.name) { el.querySelector('.msg').textContent = 'Type your name first'; inp.focus(); return false; } try { localStorage.setItem(NAME, me.name); localStorage.setItem(COLOR, me.color); } catch (e) {} profSoon(); return true; };
  }
  // MY GAMES: one wrapped card per game, your turn first
  function statusLine(g) {
    if (!g.ok) return 'This game has closed — tap to remove';
    if (g.phase === 'cancelled') return 'Cancelled — tap to clear';
    if (g.phase === 'lobby') return g.players.length >= 2 && g.you === g.host ? 'Ready — tap to START' : 'Waiting for players';
    if (g.phase === 'over') { const w = g.players[g.winner]; return 'Finished' + (w ? ' · ' + w.name + ' won' : ''); }
    const how = g.liveAsk ? ' · ' + g.liveAsk + ' wants to play live' : g.mode === 'live' ? ' · live' : '';
    if (g.turn === g.you) return 'Your turn · hole ' + g.hole + how;
    const p = g.players[g.turn]; return 'Waiting for ' + (p ? p.name : '…') + how;
  }
  const invites = rows => { const seen = {}; return (L.acctInv || []).concat(...(rows || []).map(r => (r.ok && r.inv) || [])).filter(v => !entry(v.code) && !seen[v.code] && (seen[v.code] = 1)); };
  const rank = g => !g.ok ? 5 : g.phase === 'play' && g.turn === g.you ? 0 : g.phase === 'lobby' ? 1 : g.phase === 'play' ? 2 : 3;
  function myGames(msg) {
    L.stage = 'games'; hideMatchBits();
    if (!Net.serverUrl()) return offScreen('The game server address has not been set yet. Pass & Play works now.');
    const list = games();
    const el = sheet(`<h2>MY GAMES</h2><div class="tip1">${list.length ? 'Tap a game to play' : 'Start a game or join one'}</div><div class="msg">${esc(msg || '')}</div><div class="glist"></div>
      <button class="btn" data-a="new">NEW GAME</button><button class="btn alt" data-a="join">JOIN WITH CODE</button>`, () => o.home());
    el.querySelector('[data-a=new]').onclick = () => newGame();
    el.querySelector('[data-a=join]').onclick = () => joinScreen();
    const GL = el.querySelector('.glist');
    const draw = (rows) => {
      GL.innerHTML = ''; invites(rows).forEach(v => { const c = $(`<button class="gcard turn" data-invite="${esc(v.code)}"><span class="badge">INVITE</span><div class="gt">${esc(v.title || 'New game')}</div><div class="gp">${esc(v.by)} wants to play</div><div class="gs">Tap to join</div></button>`); c.onclick = () => inviteScreen(v.code, true); GL.appendChild(c); });
      rows.slice().sort((a, b) => rank(a) - rank(b)).forEach(g => {
        const turn = g.ok && g.phase === 'play' && g.turn === g.you;
        const names = g.ok && g.players.length ? g.players.map(p => (p.look ? ava(p.look, p.color, 24, 10, 'margin-right:4px') : '') + esc(p.name) + (p.seat === g.you ? ' (you)' : '')).join(' · ') : 'Code ' + esc(g.code);
        const c = $(`<button class="gcard${turn ? ' turn' : ''}${g.ok ? '' : ' dead'}" data-code="${esc(g.code)}">${turn ? '<span class="badge">YOUR TURN</span>' : ''}<div class="gt">${esc(g.title || 'Game ' + g.code)}</div><div class="gp">${names}</div><div class="gs">${g.checking ? 'Checking…' : esc(statusLine(g))}</div>${g.checking ? '' : '<span class="gx" role="button" aria-label="Cancel or delete this game">&#10005;</span>'}</button>`);
        const gx = c.querySelector('.gx'); if (gx) gx.onclick = e => { e.stopPropagation(); removeScreen(g); };
        c.onclick = () => { if (g.checking) return; if (g.retry) return enterGame(g.code); if (!g.ok) { forgetGame(g.code); myGames('Removed a closed game'); return; } if (g.phase === 'cancelled') { forgetGame(g.code); myGames('Cleared a cancelled game'); return; } enterGame(g.code); };
        GL.appendChild(c);
      });
    };
    if (!list.length) { pullInv().then(() => { if (L.stage === 'games') draw([]); }); return; }
    const pending = list.map(g => ({ code: g.code, title: g.title, ok: true, checking: true, players: [] }));
    draw(pending);
    ensureNet().connect().then(() => L.net.status(list.map(g => ({ code: g.code, token: g.token })))).then(rows => {
      if (L.stage !== 'games') return;
      let fresh = 0; rows.forEach(r => { if (r.ok) upsert(r.code, null, { title: r.title }); if (r.ok && r.next && !list.some(g => g.code === r.next.code)) { upsert(r.next.code, r.next.token, { title: r.title }); fresh++; } }); // a rematch someone started shows up here too
      if (fresh && !L.rematchListed) { L.rematchListed = true; return myGames('A new game with the same players is waiting'); } L.rematchListed = false;
      draw(rows); setBadge(rows);
    }, () => { if (L.stage === 'games') el.querySelector('.msg').textContent = "Can't reach the game server — try again in a minute"; });
  }
  // CANCEL / DELETE a game from My Games (Dec 13 2026, Steve: "Need to be able to cancel and delete games"). The host can cancel it for
  // everyone; a player can leave it; either way it comes off this phone (and off your signed-in profile). Done on a side connection so
  // nothing opens the game.
  function removeScreen(g) {
    const host = g.ok && g.host === g.you, live = g.ok && (g.phase === 'lobby' || g.phase === 'play'), back = () => myGames();
    const el = sheet(`<h2>${esc(String(g.title || 'Game ' + g.code).toUpperCase())}</h2><div class="tip1">${!live ? 'This game is over — delete it from your list?' : host ? 'You started this game.' : 'Leave this game?'}</div>
      <div class="note">${!live ? '' : host ? 'CANCEL GAME ends it for every player and tells them. DELETE just takes it off this phone — the game keeps going and you can rejoin with code ' + esc(g.code) + '.' : g.phase === 'play' ? 'You drop out and the others keep playing. It comes off your list.' : 'You give up your seat and it comes off your list.'}</div>
      <div class="msg"></div>${live && host ? '<button class="btn" data-a="cancel" style="background:linear-gradient(#ff8a7a,#d8432f);color:#fff">CANCEL GAME FOR EVERYONE</button>' : ''}
      ${live && !host ? '<button class="btn" data-a="leave">LEAVE GAME</button>' : ''}<button class="btn alt" data-a="del">${live ? 'JUST DELETE FROM MY LIST' : 'DELETE'}</button>`, back);
    const say = m => { el.querySelector('.msg').textContent = m; }, ent = entry(g.code);
    const side = act => { if (!ent || !ent.token) return Promise.resolve(); const n = Net.ws(Net.serverUrl(), { timeout: 8000 });
      return n.connect().then(() => n.resume(g.code, ent.token)).then(() => act(n)).then(() => new Promise(r => setTimeout(r, 500))).then(() => { try { n.close(); } catch (e) {} }, e => { try { n.close(); } catch (x) {} throw e; }); };
    const done = m => { forgetGame(g.code); tomb('g', g.code); myGames(m); };
    const b = k => el.querySelector(`[data-a=${k}]`);
    if (b('cancel')) b('cancel').onclick = () => { if (!b('cancel').dataset.sure) { b('cancel').dataset.sure = 1; b('cancel').textContent = 'TAP AGAIN — ENDS IT FOR ALL'; return; } say('Cancelling…');
      side(n => n.cancel()).then(() => done('Cancelled ' + (g.title || 'the game') + ' for everyone'), e => say((e && e.message) || "Couldn't reach the server — try again")); };
    if (b('leave')) b('leave').onclick = () => { say('Leaving…'); side(n => n.leaveGame()).then(() => done('You left ' + (g.title || 'the game')), e => say((e && e.message) || "Couldn't reach the server — try again")); };
    b('del').onclick = () => done('Deleted ' + (g.title || 'the game') + ' from your list');
  }
  function newGame(msg) {
    L.stage = 'new'; let mode = 'anytime', course = ({ putt: 'famous', famous: 'famous', classic: 'classic', texas: 'texas', park: 'park', putt18: 'putt18', back18: 'back18', resaca: 'resaca', padre: 'padre', ranch18: 'ranch18', mesa: 'mesa', bluffs: 'bluffs', west18: 'west18', piedra: 'piedra', arroyo: 'arroyo', laguna: 'laguna', diablo: 'diablo', champ18: 'champ18', piney: 'piney', thicket: 'thicket', pines18: 'pines18' })[window.LSL_COURSE] || 'resaca';
    const el = sheet(`<h2>NEW GAME</h2><div class="tip1">Name your game</div>${nameRow()}
      <div class="lbl">GAME NAME</div><input class="tin gname" maxlength="24" placeholder="${esc((me.name || 'My') + "'s game")}" aria-label="Game name">
      <div class="lbl">HOW YOU PLAY</div><div class="modes"><button class="mode on" data-m="anytime">TAKE TURNS ANYTIME<small>Play your shot whenever you open the game. Turn alerts tell you when you're up.</small></button><button class="mode" data-m="live">PLAY LIVE<small>Everyone on at the same time. 90 seconds a shot.</small></button></div>
      <div class="lbl">COURSE · FULL SWINGS</div><div class="modes"><div class="pgrid">${[['piney', 'PINEY WOODS', '9 holes · tall pines'], ['thicket', 'BIG THICKET', '9 holes · pines & creeks'], ['laguna', 'LAGUNA MADRE', '9 holes · hard · bay links'], ['diablo', 'DIABLO RIDGE', '9 holes · hard · ridge'], ['arroyo', 'ARROYO SECO', '9 holes · target · shape it'], ['resaca', 'RESACA RANCH', '9 holes · ranch'], ['padre', 'PADRE DUNES', '9 holes · links'], ['piedra', 'PIEDRA ALTA', '9 holes · quarry'], ['mesa', 'MESA ROJA', '9 holes · canyon'], ['bluffs', 'BLUEBONNET BLUFFS', '9 holes · hills']].map(([k, n, t]) => `<button class="mode crs ${course === k ? 'on' : ''}" data-c="${k}">${n}<small>${t}</small></button>`).join('')}</div><button class="mode crs ${course === 'ranch18' ? 'on' : ''}" data-c="ranch18">FULL 18<small>Resaca Ranch out, Padre Dunes home</small></button><button class="mode crs ${course === 'west18' ? 'on' : ''}" data-c="west18">MESA &amp; BLUFFS 18<small>Mesa Roja out, Bluebonnet Bluffs home</small></button><button class="mode crs ${course === 'champ18' ? 'on' : ''}" data-c="champ18">CHAMPIONSHIP 18<small>Laguna Madre out, Diablo Ridge home · hardest</small></button><button class="mode crs ${course === 'pines18' ? 'on' : ''}" data-c="pines18">PINEY WOODS 18<small>Piney Woods out, Big Thicket home · the pines</small></button><div class="lbl" style="margin-top:6px">PUTTING · PUTTER ONLY</div><div class="pgrid">${[['park', 'PUTT PARK', '1 · gentlest'], ['famous', 'FAMOUS NINE', '2 · gentle'], ['texas', 'TEXAS NINE', '3 · tougher'], ['classic', 'CLASSIC GREENS', '4 · hardest'], ['putt18', 'PUTTING 18', 'Famous + Classic'], ['back18', 'BACK NINE 18', 'Texas + Putt Park']].map(([k, n, t]) => `<button class="mode crs ${course === k ? 'on' : ''}" data-c="${k}">${n}<small>${t}</small></button>`).join('')}</div></div>
      <div class="msg">${esc(msg || '')}</div><button class="btn" data-a="go">CREATE GAME</button>`, () => myGames());
    const take = bindName(el), gn = el.querySelector('.gname');
    el.querySelector('input.nm').oninput = e => { gn.placeholder = (e.target.value.trim() || 'My') + "'s game"; };
    el.querySelectorAll('.mode:not(.crs)').forEach(b => b.onclick = () => { mode = b.dataset.m; el.querySelectorAll('.mode:not(.crs)').forEach(x => x.classList.toggle('on', x === b)); });
    el.querySelectorAll('.mode.crs').forEach(b => b.onclick = () => { course = b.dataset.c; el.querySelectorAll('.mode.crs').forEach(x => x.classList.toggle('on', x === b)); });
    el.querySelector('[data-a=go]').onclick = () => { if (!take()) return; const title = gn.value.trim() || (me.name + "'s game"); connect(() => L.net.create(me, { title, mode }).then(m => { try { const c = JSON.parse(localStorage.getItem('lsl-courses') || '{}'); c[m.room.code] = course; localStorage.setItem('lsl-courses', JSON.stringify(c)); } catch (e2) {} joined(m, true); }, e => newGame(e.message))); };
  }
  function joinScreen(msg) {
    L.stage = 'join';
    const el = sheet(`<h2>JOIN A GAME</h2><div class="tip1">Type the 4-letter game code</div><div class="note">Already joined in the browser? Use the same code here and your spot moves into the app.</div><input class="codein" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="Game code">${me.name ? '' : '<div class="lbl">YOUR NAME</div>' + nameRow()}<div class="msg">${esc(msg || '')}</div><button class="btn" data-a="go">JOIN</button>`, () => myGames());
    const take = bindName(el), inp = el.querySelector('.codein'); inp.oninput = () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };
    el.querySelector('[data-a=go]').onclick = () => { const c = inp.value; if (c.length !== 4) { el.querySelector('.msg').textContent = 'Game codes have 4 letters'; return; } if (!take()) return; joinCode(c, m => joinScreen(m)); };
    setTimeout(() => inp.focus(), 50);
  }
  function joinCode(code, onErr) {
    if (entry(code)) return enterGame(code); // already in it on this phone
    // Dec 25 2026 (Alec joined in the browser, then the app asked for a code again): a player by your name is already in there -> is that you?
    connect(() => L.net.peek(code).then(p => { const m = p.ok && sameName(p); if (m) return meScreen(code, p, m, onErr); joinNew(code, onErr); }, () => joinNew(code, onErr)));
  }
  const sameName = p => { const k = String(me.name || '').trim().toLowerCase(); return k ? (p.seats || []).find(s => !s.left && String(s.name).trim().toLowerCase() === k) : null; };
  function meScreen(code, p, m, onErr) {
    L.stage = 'me'; const lobby = p.phase === 'lobby';
    const el = sheet(`<h2>${esc(p.title.toUpperCase())}</h2><div class="tip1"><b>${esc(m.name)}</b> is already in this game. Is that you?</div><div class="note">You may have joined in the browser. This moves your spot into the app.</div><div class="msg"></div>
      <button class="btn" data-a="me">YES, THAT'S ME</button>${lobby ? '<button class="btn alt" data-a="new" style="height:44px;font-size:14px">NO, ADD ME AS A NEW PLAYER</button>' : '<button class="btn alt" data-a="other" style="height:44px;font-size:14px">NO, SHOW THE PLAYERS</button>'}`, () => myGames());
    const say = t => { el.querySelector('.msg').textContent = t; }, b = el.querySelector('[data-a=me]');
    b.onclick = () => { b.disabled = true; say('Moving your spot here…'); L.net.reclaim(code, m.seat).then(r => afterResume(r), e => { b.disabled = false; say(e.code === 'taken' ? 'Your game is still open in the browser or on another phone. Close that page, then tap again.' : e.message); }); };
    const n = el.querySelector('[data-a=new]'); if (n) n.onclick = () => joinNew(code, onErr);
    const x = el.querySelector('[data-a=other]'); if (x) x.onclick = () => rejoinScreen(code, p);
  }
  function joinNew(code, onErr) {
    connect(() => L.net.join(code, me).then(m => joined(m, true), e => { if (e.code === 'started') return L.net.peek(code).then(p => p.ok ? rejoinScreen(code, p) : onErr(e.message), () => onErr(e.message)); onErr(e.message); }));
  }
  // Dec 25 2026, Steve: "I have the app downloaded and when I select a link to play it opens on the browser. Needs to only open on the app. And accept
  // the game". iPhones send every tapped link to Safari, which is a separate copy of the game (own name, own games). No link can open
  // a home-screen app (webapp:// was tried Dec 25: Safari refuses it). An ALERT can: see palsBox / server invite. Here: the code for the app.
  const inApp = () => !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches));
  function appScreen(code) {
    L.stage = 'app';
    const el = sheet(`<h2>YOU'RE INVITED</h2><div class="tip1">Have the app? Play there, not here.</div>${entry(code) ? '<div class="note"><b>You joined on this page.</b> To move to the app: follow these steps, type your name the same way, and close this page.</div>' : ''}
      <div class="note" style="font-size:15px;line-height:1.6;text-align:left;margin:6px 0 10px">1. Open <b>Lone Star Links</b> from your Home Screen<br>2. Tap <b>ONLINE</b>, then <b>JOIN WITH CODE</b><br>3. Type the code</div>
      <div class="code" style="font-size:20px">Code <b style="font-size:34px">${esc(code)}</b></div><div class="note">Next time your friend can tap INVITE by your name: the alert opens the app and puts you in the game.</div>
      <button class="btn alt" data-a="web" style="margin-top:14px;height:44px;font-size:14px">NO APP: PLAY HERE</button>`, () => myGames());
    el.querySelector('[data-a=web]').onclick = () => { L.stayWeb = true; inviteScreen(code); };
  }
  // invite link (?join=CODE): straight to "Join <game name>"
  // people you've played with, newest first: name -> the games you share (from the status rows)
  function palsFrom(rows) { const m = new Map(); (rows || []).forEach(r => { const e = r.ok && entry(r.code); if (!e || !r.players || r.you == null) return; const mine = (r.players[r.you] || {}).name || '';
      r.players.forEach(p => { const k = String(p.name || '').trim().toLowerCase(); if (p.seat === r.you || p.left || !k || k === mine.trim().toLowerCase()) return; if (!m.has(k)) m.set(k, { name: p.name, color: p.color, look: p.look, refs: [] }); const q = m.get(k); if (q.refs.length < 6) q.refs.push({ code: r.code, token: e.token, seat: p.seat }); }); }); return Array.from(m.values()).slice(0, 8); }
  function palsBox(el) {
    const box = el.querySelector('.pals'), r = L.room; if (!box) return; const here = r.players.map(p => p.name.trim().toLowerCase());
    const draw = () => { if (!box.isConnected) return; const ps = (L.pals || []).filter(p => !here.includes(p.name.trim().toLowerCase())); box.innerHTML = ps.length ? '<div class="tip1" style="margin:10px 0 4px">Played with you before — the alert opens their app</div>' : '';
      ps.forEach(p => { const st = (L.asked || {})[r.code + p.name], c = $(`<div class="pcard">${ava(lookOf(p), p.color, 40, 18)}<div class="nm"><b>${esc(p.name)}</b><span>${esc(st || '')}</span></div><button class="btn sm" data-inv="${esc(p.name)}" style="width:auto;margin:0;padding:0 16px">${st ? 'AGAIN' : 'INVITE'}</button></div>`), b = c.querySelector('button');
        const say = t => { (L.asked = L.asked || {})[r.code + p.name] = t; c.querySelector('.nm span').textContent = t; };
        b.onclick = () => { b.disabled = true; L.net.invite(p.refs).then(m => { b.disabled = false; b.textContent = 'AGAIN'; say(!m.ok ? m.msg : m.n ? 'Alert sent · one tap and they are in' : 'Alerts are off on their phone. It is waiting in their app under ONLINE'); }, () => { b.disabled = false; say("Couldn't send it — try again"); }); };
        box.appendChild(c); }); };
    draw(); if (L.palsAt && Date.now() - L.palsAt < 60e3) return; L.palsAt = Date.now(); const list = games().filter(g => g.code !== r.code); if (!list.length || !L.net) return;
    L.net.status(list.map(g => ({ code: g.code, token: g.token }))).then(rows => { L.pals = palsFrom(rows); const b2 = document.querySelector('#lobby .pals'); if (b2 && b2 !== box) palsBox(b2.closest('.sheet') || document); else draw(); }, () => { L.palsAt = 0; });
  }
  // ANYONE WHO HAS SIGNED UP (Dec 25 2026, Steve): names from the golf profiles, newest players first; the same alert opens their app
  const ago = at => { const d = Math.floor((Date.now() - (at || 0)) / 864e5); return !at ? '' : d < 1 ? 'Played today' : d === 1 ? 'Played yesterday' : 'Last here ' + new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
  function peopleScreen() {
    const r = L.room, back = () => lobbyScreen(); if (!r) return myGames(); L.stage = 'people';
    if (!ptok()) { const el = sheet('<h2>INVITE PLAYERS</h2><div class="tip1">Sign in to see everyone who has signed up</div><div class="note">Your game stays in My Games while you sign in.</div><button class="btn" data-a="in" style="margin-top:12px">SIGN IN</button>', back); el.querySelector('[data-a=in]').onclick = () => { exit(); o.home(); profScreen(); }; return; }
    const el = sheet('<h2>INVITE PLAYERS</h2><div class="tip1">The alert opens their app and puts them in the game</div><input class="nm" data-f="q" maxlength="14" placeholder="Find a name" style="width:100%;box-sizing:border-box;height:46px;font-size:17px;font-weight:700;padding:0 14px;border-radius:12px;border:0;margin:10px 0 4px" aria-label="Find a name"><div class="msg">Loading…</div><div class="ppl" style="max-height:46vh;overflow-y:auto;-webkit-overflow-scrolling:touch"></div>', back);
    const box = el.querySelector('.ppl'), q = el.querySelector('[data-f=q]'), msg = el.querySelector('.msg'); let all = [];
    const draw = () => { const w = q.value.trim().toLowerCase(), hit = all.filter(p => !w || p.name.toLowerCase().includes(w)); box.innerHTML = ''; msg.textContent = !all.length ? 'Nobody else has signed up yet' : !hit.length ? 'No one by that name' : '';
      hit.slice(0, 60).forEach(p => { const k = r.code + '#' + p.id, st = (L.asked || {})[k], c = $(`<div class="pcard">${ava(lookOf(p), p.color, 40, 18)}<div class="nm"><b>${esc(p.name)}</b><span>${esc(st || ago(p.at))}</span></div><button class="btn sm" data-to="${p.id}" style="width:auto;margin:0;padding:0 16px">${st ? 'AGAIN' : 'INVITE'}</button></div>`), b = c.querySelector('button');
        const say = t => { (L.asked = L.asked || {})[k] = t; c.querySelector('.nm span').textContent = t; };
        b.onclick = () => { b.disabled = true; L.net.inviteTo(p.id, ptok()).then(m => { b.disabled = false; b.textContent = 'AGAIN'; say(!m.ok ? m.msg : m.n ? 'Alert sent · one tap and they are in' : 'Alerts are off on their phone. It is waiting when they open the app'); }, () => { b.disabled = false; say("Couldn't send it — try again"); }); };
        box.appendChild(c); }); if (hit.length > 60) box.appendChild($('<div class="note">Type a name to see more</div>')); };
    q.oninput = draw; post('/golf/people', { t: ptok() }).then(j => { all = (j && j.people) || []; draw(); }, () => { msg.textContent = "Couldn't reach the server — try again"; });
  }
  function pullInv() { if (!ptok() || !Net.serverUrl()) return Promise.resolve(); return post('/golf/invites', { t: ptok() }).then(j => { L.acctInv = (j && j.inv) || []; }, () => {}); }
  function inviteScreen(code, yes) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (entry(code) && !(iosBrowser() && !L.stayWeb)) return enterGame(code);
    if (iosBrowser() && !L.stayWeb) return appScreen(code);
    connect(() => L.net.peek(code).then(p => {
      if (!p.ok) return myGames('That invite link has expired or the game has closed');
      { const m = sameName(p); if (m) return meScreen(code, p, m, t => myGames(t)); }
      if (p.phase !== 'lobby') return rejoinScreen(code, p);
      if ((yes || inApp()) && me.name && p.players.length < p.max) return joinCode(code, m => myGames(m)); // in the app, tapping the invite IS the yes (Dec 25 2026, Steve: "and accept the game")
      L.stage = 'invite';
      const el = sheet(`<h2>JOIN ${esc(p.title.toUpperCase())}</h2><div class="tip1">${me.name ? 'Tap JOIN to play' : 'Pick your name'}</div><div class="note" style="margin:-4px 0 8px">${esc(p.players.join(' · '))} · ${p.players.length} of ${p.max} players</div>${nameRow()}<div class="msg"></div><button class="btn" data-a="go">JOIN</button>`, () => myGames());
      const take = bindName(el);
      el.querySelector('[data-a=go]').onclick = () => { if (take()) joinCode(code, m => myGames(m)); };
    }, () => offScreen("Couldn't reach the game server. Try again in a minute.", () => inviteScreen(code))));
  }
  // ---------------------------------------------------------------- wagers (added and tracked by the players; bookkeeping only)
  const money = v => (v < 0 ? '−$' : v > 0 ? '+$' : '$') + Math.abs(v).toFixed(Math.abs(v) % 1 ? 2 : 0);
  const WT = { match: 'Match (low total wins)', hole: 'Per hole (low score wins each hole)', stroke: 'Per stroke (each stroke of difference)' };
  function wagerScreen(back) {
    const r = L.room; if (!r) return back(); if (!L.inMatch) L.stage = 'wagers'; L.wagerBack = back; const seat = mySeat(), amHost = seat === r.host, ws = r.wagers || [];
    const s = o.state && o.state(), tally = s && ws.length ? G.wagerTally(s, ws) : null;
    const rows = ws.map(w => { const p = r.players[w.by]; return `<div class="pcard"><div class="nm"><b>$${w.amt} · ${esc(WT[w.type].split(' (')[0])}</b><span>${esc(WT[w.type].replace(/^[^(]*\(|\)$/g, ''))}${w.type === 'hole' && w.from ? ' · from hole ' + (w.from + 1) : ''} · added by ${esc(p ? p.name : '?')}</span></div>${(w.by === seat || amHost) && r.phase !== 'over' && r.phase !== 'cancelled' ? `<button class="btn alt sm" data-x="${w.id}" style="width:auto;margin:0;padding:0 12px">✕</button>` : ''}</div>`; }).join('');
    const stand = tally ? r.players.map((p, i) => `<div class="pcard">${ava(lookOf(p), p.color, 34, 16)}<div class="nm"><b>${esc(p.name)}</b></div><div class="sc"><b>${money(tally.net[i] || 0)}</b></div></div>`).join('') : '';
    const open = r.phase === 'lobby' || r.phase === 'play';
    const el = sheet(`<h2>WAGERS</h2><div class="tip1">Added and tracked by the players — the app keeps score, no money moves.</div>${rows || '<div class="note">No wagers yet</div>'}
      ${stand ? '<div class="tip1" style="margin-top:10px">Standing so far</div>' + stand : ''}
      ${open ? `<div class="wadd"><select class="wt">${Object.keys(WT).map(k => `<option value="${k}">${WT[k]}</option>`).join('')}</select><input class="wa" type="number" inputmode="decimal" min="1" step="1" placeholder="$ amount"><button class="btn" data-a="add">ADD WAGER</button></div>` : ''}<div class="msg"></div>`, () => { L.wagerEl = null; back(); }); L.wagerEl = el;
    el.querySelectorAll('[data-x]').forEach(b => { b.onclick = () => { L.net.wager({ op: 'remove', id: +b.dataset.x }).catch(() => {}); }; });
    const ab = el.querySelector('[data-a=add]'); if (ab) ab.onclick = () => { const amt = parseFloat(el.querySelector('.wa').value); if (!(amt > 0)) { el.querySelector('.msg').textContent = 'Type an amount'; return; } L.net.wager({ op: 'add', type: el.querySelector('.wt').value, amt }).then(() => { el.querySelector('.msg').textContent = 'Added'; }, () => { el.querySelector('.msg').textContent = 'Offline — try again'; }); };
  }
  // GAME TYPE (Dec 25 2026): switch between take-turns-anytime and live, in the lobby or mid-round. Any player. The server holds a switch
  // to live until everyone has the game open, so nobody away gets their shots auto-played.
  const TYPE = { anytime: 'TAKE TURNS ANYTIME', live: 'PLAY LIVE' };
  function modeScreen(back) { if (note) { note.remove(); note = null; }
    const r = L.room; if (!r) return back(); if (!L.inMatch) L.stage = 'mode'; L.modeBack = back; const live = r.mode === 'live', away = r.players.filter(p => !p.left && !p.online);
    const names = away.map(p => esc(p.name)).join(' and '), play = r.phase === 'play';
    const el = sheet(`<h2>GAME TYPE</h2><div class="tip1">Now: ${live ? 'playing live' : 'taking turns anytime'}</div>
      <div class="modes"><button class="mode ${live ? '' : 'on'}" data-m="anytime">${TYPE.anytime}<small>No clock. Play your shot whenever you open the game.</small></button><button class="mode ${live ? 'on' : ''}" data-m="live">${TYPE.live}<small>Everyone on at the same time. 90 seconds a shot.</small></button></div>
      <div class="note">${r.liveAsk && play ? `<b style="color:var(--gold)">${esc(r.liveAsk)} asked to play live.</b> It goes live as soon as ${names || 'everyone'} open${away.length === 1 ? 's' : ''} the game.` : !live && play && away.length ? names + (away.length === 1 ? " isn't" : " aren't") + ' in the game right now. Pick PLAY LIVE and they get an alert (if theirs are on); it goes live when everyone is in.' : 'Scores and wagers carry on. Any player can switch it.'}</div><div class="msg"></div>
      ${r.liveAsk && play ? '<button class="btn alt sm" data-a="unask">NEVER MIND — KEEP TAKING TURNS</button>' : ''}`, () => { L.modeEl = null; back(); }); L.modeEl = el;
    const pick = m => L.net.mode(m).catch(() => { el.querySelector('.msg').textContent = 'Offline — try again'; });
    el.querySelectorAll('.mode').forEach(b => { b.onclick = () => { if (b.dataset.m !== r.mode) pick(b.dataset.m); else { L.modeEl = null; back(); } }; });
    const u = el.querySelector('[data-a=unask]'); if (u) u.onclick = () => pick('anytime');
  }
  // everyone sees the switch: a short notice at the top, whatever they're looking at
  let note = null, noteT = null;
  function notice(t) { if (note) note.remove(); clearTimeout(noteT); note = $(`<div id="typeNote" class="panel">${esc(t)}</div>`); U.root.appendChild(note); noteT = setTimeout(() => { if (note) note.remove(); note = null; }, 4500); }
  function roomNews(was, r) { if (!was || was.code !== r.code || (r.phase !== 'play' && r.phase !== 'lobby')) return;
    if (was.mode !== r.mode) { notice((r.modeBy ? r.modeBy + ': ' : '') + (r.mode === 'live' ? 'the game is LIVE now — 90 seconds a shot' : 'take turns anytime now — no clock')); if (L.modeEl && L.modeEl.isConnected) { L.modeEl = null; L.modeBack(); return; } }
    else if (r.liveAsk && !was.liveAsk && !(L.modeEl && L.modeEl.isConnected)) notice(r.liveAsk + ' wants to play live — waiting for everyone');
    if (L.modeEl && L.modeEl.isConnected) modeScreen(L.modeBack); }
  function cancelledMsg(r) { return (r.cancelledBy || 'The host') + ' cancelled ' + (r.title || 'the game'); }
  // a started game this phone has no seat token for (the invite was opened in another app / browser, or storage was cleared):
  // pick who you are from the players who aren't in the game right now and take that seat back
  function rejoinScreen(code, p, msg) {
    L.stage = 'rejoin'; const seats = (p.seats || []).filter(s => !s.left);
    const rows = seats.map(s => `<button class="btn ${s.online ? 'alt' : ''}" data-seat="${s.seat}">${esc(s.name)}${s.online ? ' · open on a phone' : ''}</button>`).join('');
    const el = sheet(`<h2>REJOIN ${esc(p.title.toUpperCase())}</h2><div class="tip1">This game has started. Which player are you?</div><div class="note">Not on the list? Nobody new can join after START. Ask for a new game.</div><div class="rj">${rows || '<div class="note">No seats to take back</div>'}</div><div class="msg">${esc(msg || '')}</div>`, () => myGames());
    el.querySelectorAll('[data-seat]').forEach(b => { b.onclick = () => { if (b.disabled) return; el.querySelectorAll('[data-seat]').forEach(x => { x.disabled = true; }); el.querySelector('.msg').textContent = 'Rejoining…';
      connect(() => L.net.reclaim(code, +b.dataset.seat).then(m => afterResume(m), e => rejoinScreen(code, p, e.message))); }; });
  }
  function afterResume(m) { if (m.room && m.room.phase === 'cancelled') { const msg = cancelledMsg(m.room); forgetGame(m.room.code); if (L.net) L.net.close(); return myGames(msg); } remember(); autoPush(); if (!m.room || m.room.phase === 'lobby') { L.room = m.room; lobbyScreen(); } else busy('Opening ' + (m.room.title || 'your game') + '…'); }
  function enterGame(code) {
    const g = entry(code); if (!g) return myGames();
    L.entering = { code, at: Date.now() }; let n = null; const old = () => n !== L.net; // a newer opening took over: this one's failure must not touch it (Dec 25 2026: it used to close the good game 8 s later)
    connect(() => (n = L.net).resume(g.code, g.token).then(m => { if (!old()) afterResume(m); },
      e => { if (old()) return; L.entering = null; // only a game the server says is gone comes off this phone; a slow or restarting server never loses your game
        if (e.code === 'gone' || e.code === 'left') { forgetGame(g.code); return myGames(e.message); }
        if (L.net) L.net.close(); myGames("Couldn't open that game just now — tap it again");
      }));
  }
  function lobbyScreen() {
    if (L.inMatch && L.stage === 'match') return; // the host started while this phone was still checking its alerts: never draw the lobby over the game (Dec 27 2026)
    L.stage = 'lobby'; const r = L.room; if (!r) return;
    const seat = mySeat(), host = r.players[r.host], amHost = seat === r.host, n = r.players.length;
    const instr = amHost ? (n < 2 ? 'Send the invite — waiting for players' : 'Tap START when everyone is in') : 'Waiting for ' + (host ? host.name : 'the host') + ' to start';
    const el = sheet(`<h2>${esc(String(r.title || 'Game').toUpperCase())}</h2><div class="code">Code <b>${esc(r.code)}</b> · ${n} of ${r.max} · ${r.mode === 'live' ? 'Play live' : 'Take turns anytime'}</div>
      <button class="btn alt" data-a="share" style="height:44px;font-size:15px">SEND INVITE LINK</button><div class="share"></div>${r.phase === 'lobby' && n < r.max ? '<button class="btn alt" data-a="ppl" style="height:44px;font-size:15px;margin-top:8px">INVITE PLAYERS WHO SIGNED UP</button><div class="pals"></div>' : ''}
      <div class="tip1" style="margin-top:8px">${esc(instr)}</div><div class="plist"></div>
      ${amHost ? `<button class="btn" data-a="start" ${n < 2 ? 'disabled style="opacity:0.45"' : ''}>START</button>` : ''}
      <button class="btn alt sm" data-a="type">GAME TYPE · ${r.mode === 'live' ? 'LIVE' : 'ANYTIME'}</button>
      <button class="btn alt sm" data-a="wagers">WAGERS${(r.wagers || []).length ? ' · ' + r.wagers.length : ''}</button>
      ${amHost ? '<button class="btn alt sm" data-a="cancel">CANCEL GAME</button>' : '<button class="btn alt sm" data-a="quit">LEAVE GAME</button>'}`, () => myGames());
    const P = el.querySelector('.plist');
    r.players.forEach(p => P.appendChild($(`<div class="pcard">${ava(lookOf(p), p.color, 40, 18)}<div class="nm"><b>${esc(p.name)}${p.seat === r.host ? '<span class="tag">HOST</span>' : ''}</b><span>${p.seat === seat ? 'You' : 'Joined'}${p.online && p.seat !== seat ? ' · here now' : ''}</span></div></div>`)));
    palsBox(el); { const b = el.querySelector('[data-a=ppl]'); if (b) b.onclick = () => peopleScreen(); }
    el.querySelector('[data-a=share]').onclick = () => share(r, el.querySelector('.share'));
    const qb = el.querySelector('[data-a=quit]'); if (qb) qb.onclick = () => { const code = r.code, t = r.title; L.net.leaveGame().then(() => { forgetGame(code); L.room = null; myGames('You left ' + (t || 'the game')); }); };
    el.querySelector('[data-a=type]').onclick = () => modeScreen(() => lobbyScreen());
    el.querySelector('[data-a=wagers]').onclick = () => wagerScreen(() => lobbyScreen());
    const cb = el.querySelector('[data-a=cancel]'); if (cb) cb.onclick = () => { if (!cb.dataset.sure) { cb.dataset.sure = 1; cb.textContent = 'TAP AGAIN TO CANCEL FOR EVERYONE'; return; } L.net.cancel().catch(() => {}); };
    const sb = el.querySelector('[data-a=start]'); if (sb) sb.onclick = () => { if (n >= 2) { const gone = r.players.filter(p => !p.online && p.seat !== seat).map(p => p.name); if (r.mode === 'live' && gone.length && !sb.dataset.sure) { sb.dataset.sure = 1; sb.innerHTML = 'START ANYWAY<small>' + esc(gone.join(', ')) + (gone.length > 1 ? " aren't" : " isn't") + ' here: live mode plays their shots</small>'; return; } sb.disabled = true; let course = 'resaca'; try { course = JSON.parse(localStorage.getItem('lsl-courses') || '{}')[L.room.code] || 'resaca'; } catch (e2) {} L.net.start({ skins: true, ctp: true, course }).catch(() => {}); } };
  }
  function inviteUrl(code) { return location.origin + location.pathname.replace(/[^/]*$/, '') + '?join=' + code; } // ".../golf/?join=CODE" (trailing slash kept)
  function share(r, out) {
    const url = inviteUrl(r.code), text = 'Join "' + r.title + '" on Lone Star Links golf. Tap the link (or use code ' + r.code + ').';
    out.textContent = url;
    if (navigator.share) navigator.share({ title: r.title, text, url }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(text + ' ' + url).then(() => { out.textContent = 'Invite link copied — paste it to your friends'; }, () => {});
  }
  // ---------------------------------------------------------------- turn alerts (Web Push)
  const iosBrowser = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches));
  const pushable = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
  function pushKey() {
    if (L.pushKey !== undefined) return Promise.resolve(L.pushKey);
    return fetch(httpBase() + '/push/key').then(r => r.json()).then(j => (L.pushKey = j.key || null), () => null);
  }
  const asked = k => { try { return localStorage.getItem(k) === '1'; } catch (e) { return true; } };
  const markAsked = k => { try { localStorage.setItem(k, '1'); } catch (e) {} };
  // after creating/joining: maybe one prompt screen, then the lobby. Never on page load.
  function afterJoin() {
    return pushKey().then(key => {
      if (!key) return null;
      if (iosBrowser()) return asked(ASKED + '-ios') ? null : 'ios';
      if (!pushable()) return null;
      if (Notification.permission === 'granted') { autoPush(); return null; }
      if (Notification.permission === 'default' && !asked(ASKED)) return 'ask';
      return null;
    }).then(kind => { if (!kind || (L.inMatch && L.stage === 'match')) return lobbyScreen(); promptScreen(kind); }, () => lobbyScreen());
  }
  function promptScreen(kind) {
    L.stage = 'prompt';
    if (kind === 'ios') {
      const el = sheet(`<h2>TURN ALERTS</h2><div class="tip1">Add to Home Screen to get turn alerts</div><div class="note">Tap Share, then "Add to Home Screen", and open the game from there.</div><button class="btn" data-a="ok" style="margin-top:14px">OK</button>`, () => lobbyScreen());
      el.querySelector('[data-a=ok]').onclick = () => { markAsked(ASKED + '-ios'); lobbyScreen(); }; return;
    }
    const el = sheet(`<h2>TURN ALERTS</h2><div class="tip1">Turn on notifications so you know when it's your turn</div><div class="msg"></div><button class="btn" data-a="on">TURN ON</button><button class="btn alt" data-a="no">NOT NOW</button>`, () => lobbyScreen());
    el.querySelector('[data-a=no]').onclick = () => { markAsked(ASKED); lobbyScreen(); };
    el.querySelector('[data-a=on]').onclick = () => { markAsked(ASKED); Promise.resolve(Notification.requestPermission()).then(p => { if (p === 'granted') return subscribe(); }).catch(() => {}).then(() => lobbyScreen()); };
  }
  function b64(s) { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); }
  function subscribe() {
    return pushKey().then(key => {
      if (!key || !pushable()) return;
      return navigator.serviceWorker.getRegistration().then(r => r || navigator.serviceWorker.register('sw.js')).then(() => navigator.serviceWorker.ready)
        .then(reg => reg.pushManager.getSubscription().then(s => s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) })))
        .then(sub => { if (!sub) return; if (L.net && L.net.info.code) L.net.pushSub(sub.toJSON()); if (ptok()) post('/golf/alerts', { t: ptok(), sub: sub.toJSON() }).catch(() => {}); });
    }).catch(e => console.log('push subscribe failed', e && e.message));
  }
  function acctAlerts(on) { if (on || !pushable()) return Promise.resolve(); const t = ptok(); return navigator.serviceWorker.getRegistration().then(r => r && r.pushManager.getSubscription()).then(s => s && post('/golf/alerts', { t, off: s.endpoint })).catch(() => {}); } // signed out: this phone stops getting that account's invites
  // permission already granted: store this phone's subscription for the seat it just opened (each game is its own seat)
  function autoPush() { if (pushable() && Notification.permission === 'granted') subscribe(); }
  // ---------------------------------------------------------------- transport glue
  function ensureNet() { if (!L.net) { L.net = Net.ws(Net.serverUrl(), { timeout: 8000 }); bind(L.net); } return L.net; }
  function connect(then) {
    if (!Net.serverUrl()) return offScreen('The game server address has not been set yet. Pass & Play works now.');
    busy('Connecting…');
    const n = ensureNet(); n.connect().then(() => { if (n === L.net) then(); }, () => { if (n === L.net) offScreen("Couldn't reach the game server. It may be starting up — try again in a minute.", () => connect(then)); });
  }
  // catch-up: the shots played on this hole since this phone last looked, as a replay (max 8; live, where the clock is running: 2, Jan 2 2027)
  // a shot counts as seen only once the screen has been drawing for a moment: one that came in while the app was in the background is shown later (Jan 2 2027)
  const shown = (code, n) => requestAnimationFrame(() => setTimeout(() => { if (!document.hidden) setSeen(code, n); }, 1200));
  function catchup(m) {
    try {
      const g = entry(m.room.code), st = m.state, n = st.shotNo;
      if (!g || g.seen == null || g.seen >= n || st.over) return null;
      let s = G.replay(m.o, st.log.slice(0, Math.max(g.seen, n - (m.room.mode === 'live' ? 2 : 8)))).state, start = null; const msgs = [];
      for (let i = s.shotNo; i < n; i++) { const r = G.applyShot(s, st.log[i]); if (s.h === st.h) { if (!start) start = s; msgs.push({ from: st.log[i].p, input: st.log[i], n: i, state: r.state, replay: true }); } s = r.state; }
      if (!msgs.length) return null; msgs[msgs.length - 1].state = st; return { start, msgs };
    } catch (e) { return null; }
  }
  function bind(net) {
    net.onRoom(r => { if (!r || r.code !== net.info.code) return; const was = L.last; L.room = L.last = r; r.rx = Date.now(); newLooks(r); if (!L.inMatch || r.phase === 'play') roomNews(was, r); if (r.title) upsert(r.code, null, { title: r.title }); if (L.stage === 'lobby' && r.phase === 'lobby') lobbyScreen(); if (L.wagerEl && L.wagerEl.isConnected && L.wagerBack) wagerScreen(L.wagerBack); if (L.inMatch) banner(); clock(); });
    net.onStart(m => { remember(); setSeen(m.room.code, 0); L.room = m.room; newLooks(m.room); L.inMatch = true; L.stage = 'match'; o.start(m, net, false, null); });
    net.onSync(m => { remember(); if (m.room.phase === 'lobby') return; const was = L.inMatch, cu = was ? null : catchup(m); shown(m.room.code, m.state.shotNo); L.room = m.room; newLooks(m.room); L.inMatch = true; L.stage = 'match'; o.start(m, net, was, cu); });
    net.onError(e => { if (e.code === 'replaced' && L.inMatch) { exit(); o.home(); myGames('This game was opened on another screen'); } });
    net.onStatus(s => { clearTimeout(L.offT); const off = s === 'reconnecting' && L.inMatch; status(off ? 'Reconnecting…' : null);
      if (off) L.offT = setTimeout(() => { if (L.inMatch && !net.online) { status('Weak signal · tap to retry'); if (pill) { pill.style.pointerEvents = 'auto'; pill.onclick = () => { pill.textContent = 'Trying…'; net.hurry(); setTimeout(() => { if (pill && !net.online) pill.textContent = 'Weak signal · tap to retry'; }, 3000); }; } } }, 9000); });
    net.onShot(m => { if (net.info.code) shown(net.info.code, m.n + 1); });
    // PLAY AGAIN (Dec 19 2026, Steve: "Play again is not recreating"): this lobby is a rematch (same course), or another player started one
    net.onRematch(m => { if (m.t === 'rematchInfo') { if (m.opts && m.opts.course) setCourse(net.info.code, m.opts.course); return; }
      upsert(m.code, m.token, { title: m.title }); if (L.stage === 'lobby' || L.stage === 'rematch') return; rematchOffer(m); });
    net.onCancelled(m => { const r = m.room, mine = net.info.code === r.code; if (!mine) return; const msg = cancelledMsg(r); if (L.inMatch) { exit(); o.home(); } L.room = null; myGames(msg); });
  }
  function joined(m, fresh) { L.room = m.room; remember(); if (fresh) return afterJoin(); lobbyScreen(); }
  function setCourse(code, course) { try { const c = JSON.parse(localStorage.getItem('lsl-courses') || '{}'); c[code] = course; localStorage.setItem('lsl-courses', JSON.stringify(c)); } catch (e) {} }
  // PLAY AGAIN from the final card: new game, same players, same name, mode and course. The first to tap hosts; the rest are seated already.
  function rematch() { const n = L.net, crs = L.lastCourse; if (!n || !n.info.token) return myGames();
    L.inMatch = false; L.stage = 'rematch'; hideMatchBits(); sheet('<h2>PLAY AGAIN</h2><div class="tip1">Setting up the new game with the same players…</div><div class="msg"></div>', () => myGames());
    n.rematch().then(m => { if (crs && !(JSON.parse(localStorage.getItem('lsl-courses') || '{}')[m.room.code])) setCourse(m.room.code, crs); joined(m, false); }, e => myGames(e.message || 'Could not start a new game')); }
  function rematchOffer(m) { if (L.inMatch && L.stage === 'match') { /* offer over the final card */ }
    const el = sheet(`<h2>PLAY AGAIN?</h2><div class="tip1">${esc(m.by || 'A player')} started a new game of <b>${esc(m.title || 'this game')}</b> with the same players.</div><div class="msg"></div>
      <button class="btn" data-a="go">JOIN</button><button class="btn alt" data-a="no">NOT NOW</button>`, () => exitToGames());
    el.querySelector('[data-a=no]').onclick = () => { if (o.mode() === 'final') o.card(); else el.remove(); L.stage = L.inMatch ? 'match' : L.stage; };
    el.querySelector('[data-a=go]').onclick = () => { L.inMatch = false; hideMatchBits(); o.home && o.home(); ensureNet().resume(m.code, m.token).then(r => joined(r, false), e => myGames(e.message)); }; }
  // ---------------------------------------------------------------- in-match bits
  let bar = null, pill = null, barT = null, gbtn = null, tbtn = null;
  function hideMatchBits() { L.waitSeat = null; banner(); clock(); status(null); if (note) note.remove(); note = null; L.modeEl = null; }
  // live: your own shot clock, shown for the last 45 seconds (before, only the players waiting saw it)
  let ck = null, ckT = null;
  function clock() {
    const r = L.room, on = L.inMatch && r && r.mode === 'live' && r.phase === 'play' && r.turn && r.turn.seat === mySeat() && r.turn.left != null;
    if (!on) { if (ck) ck.remove(); ck = null; clearInterval(ckT); ckT = null; return; }
    const until = (r.rx || Date.now()) + r.turn.left, sub = () => { const left = Math.max(0, Math.ceil((until - Date.now()) / 1000)), st = o.mode && o.mode();
      if (left > 45 || !['aim', 'swing', 'flyover', 'flyby', 'holecard', 'settle', 'replay', 'drop'].includes(st)) { if (ck) ck.remove(); ck = null; return; }
      if (!ck) { ck = $('<div id="shotClock" class="panel"></div>'); U.root.appendChild(ck); } ck.textContent = 'Your shot · ' + left + 's'; ck.classList.toggle('low', left <= 15); ck.classList.toggle('onCard', st === 'holecard'); };
    clearInterval(ckT); sub(); ckT = setInterval(sub, 500);
  }
  function banner() {
    const seat = L.waitSeat, r = L.room;
    if (seat == null || !L.inMatch || !r || !r.players[seat]) { if (bar) bar.remove(); bar = null; if (gbtn) gbtn.remove(); gbtn = null; if (tbtn) tbtn.remove(); tbtn = null; clearInterval(barT); barT = null; return; }
    const p = r.players[seat];
    if (!bar) { bar = $('<div id="waitBar" class="panel"><span class="wn"></span><b class="wt"></b><span class="ws"></span></div>'); U.root.appendChild(bar); }
    if (!gbtn) { gbtn = $('<button id="gamesBtn" class="back">&#8592; My Games</button>'); gbtn.onclick = () => exitToGames(); U.root.appendChild(gbtn); }
    if (!tbtn) { tbtn = $('<button id="gameTypeBtn" class="back"></button>'); tbtn.onclick = () => modeScreen(() => U.show(null)); U.root.appendChild(tbtn); }
    tbtn.textContent = r.mode === 'live' ? 'Type: Live' : 'Type: Anytime';
    bar.querySelector('.wn').textContent = r.title || '';
    bar.querySelector('.wt').innerHTML = `${ava(lookOf(p), p.color, 34, 12, 'margin:-6px 8px -4px 0')}Waiting for ${esc(p.name)}`;
    const until = r.turn && r.turn.seat === seat && r.turn.left != null ? (r.rx || Date.now()) + r.turn.left : null;
    const sub = () => { const left = until ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : null;
      bar.querySelector('.ws').textContent = r.mode !== 'live' ? (r.liveAsk ? r.liveAsk + ' wants to play live · waiting for everyone' : p.name + ' gets a turn alert · come back anytime') : !p.online ? (p.name + ' dropped' + (left != null ? ' — auto-plays in ' + left + 's' : '')) : (left != null && left <= 30 ? 'Auto-plays in ' + left + 's' : 'Watch their shot'); };
    sub(); clearInterval(barT); barT = setInterval(() => { if (bar) sub(); }, 1000);
  }
  function status(t) { if (!t) { if (pill) pill.remove(); pill = null; return; } if (!pill) { pill = $('<div id="netPill" class="panel"></div>'); U.root.appendChild(pill); } pill.textContent = t; }
  // leave the match view but keep the seat (the game stays in My Games)
  function exit() { clearTimeout(L.offT); L.entering = null; if (L.net) { L.net.close(); L.net = null; } L.room = L.last = null; L.inMatch = false; hideMatchBits(); }
  function exitToGames() { exit(); o.home(); myGames(); }
  // title-screen ONLINE button: how many games are waiting on you
  function setBadge(rows) {
    const b = document.querySelector('[data-a=online] small'); if (!b) return;
    { const v = invites(rows)[0], tb = document.getElementById('titleBtns'), old = document.getElementById('invBtn'); if (old) old.remove(); // someone invited you: one tap from the title
      if (v && tb) { const x = document.createElement('button'); x.id = 'invBtn'; x.className = 'btn tbig'; x.style.cssText = 'width:100%;margin:0 0 8px;background:linear-gradient(#ffe27a,#f2b51c);color:#3a2600;box-shadow:0 0 0 3px #fff3b0,0 5px 0 #8a5d00'; x.innerHTML = '&#9654; JOIN ' + esc(v.by).toUpperCase() + '<small>' + esc(v.title || 'new game') + '</small>'; x.onclick = () => { exit(); inviteScreen(v.code, true); }; setTimeout(() => tb.insertBefore(x, tb.firstChild)); } }
    const mine = rows.filter(r => r.ok), turn = mine.filter(r => r.phase === 'play' && r.turn === r.you).length;
    b.textContent = !mine.length ? '2–8 players, own phones' : turn ? (turn === 1 ? '1 game: your turn' : turn + ' games: your turn') : mine.length + (mine.length === 1 ? ' game' : ' games') + ' going';
    b.parentNode.style.boxShadow = turn ? '0 0 0 3px #ffcf3f, 0 5px 0 #4b5a44' : '';
    // ONE tap back into your game (Dec 13 2026, Steve: "Same to get back to the game"): your-turn games first, then the newest going game
    const tb = document.getElementById('titleBtns'); if (!tb) return; const old = document.getElementById('backGame'); if (old) old.remove();
    const going = mine.filter(r => r.phase === 'play' || r.phase === 'lobby'), at = c => (entry(c) || {}).at || 0;
    going.sort((x, y) => ((y.phase === 'play' && y.turn === y.you) - (x.phase === 'play' && x.turn === x.you)) || at(y.code) - at(x.code));
    const g = going[0]; if (!g) return; const myTurn = g.phase === 'play' && g.turn === g.you;
    const btn = document.createElement('button'); btn.id = 'backGame'; btn.className = 'btn tbig'; btn.style.cssText = 'width:100%;margin:0 0 8px;background:linear-gradient(#ffe27a,#f2b51c);color:#3a2600;box-shadow:0 0 0 3px #fff3b0,0 5px 0 #8a5d00;' + (myTurn ? 'animation:bgPulse 1s ease-in-out infinite alternate;' : '');
    btn.innerHTML = '&#9654; BACK TO ' + String(g.title || 'YOUR GAME').replace(/[<>&"]/g, '').toUpperCase() + '<small>' + (myTurn ? "it's your turn" : g.phase === 'lobby' ? 'waiting room' : (going.length > 1 ? going.length + ' games going · ' : '') + 'tap to watch') + '</small>';
    btn.onclick = () => { exit(); enterGame(g.code); }; tb.insertBefore(btn, tb.firstChild);
    if (!document.getElementById('bgPulseCss')) { const st = document.createElement('style'); st.id = 'bgPulseCss'; st.textContent = '@keyframes bgPulse{to{box-shadow:0 0 0 3px #fff3b0,0 0 22px #ffcf3f,0 5px 0 #8a5d00}}'; document.head.appendChild(st); }
  }
  let pulled = false;
  function badge() { profButton(); if (!pulled && ptok()) { pulled = true; Looks.pull().then(() => setTimeout(() => myGolfer.upgrade(() => !L.inMatch && !document.querySelector('#lobby') && !!document.getElementById('profBtn')), 2500)); profPull().then(j => { if (j) { const b = document.getElementById('profBtn'); if (b) { b.remove(); profButton(); } badge(); } }); }
    if (!Net.serverUrl()) return; if (ptok() && !L.acctSub) { L.acctSub = true; autoPush(); }
    const list = games(), inv = pullInv(); if (!list.length) return void inv.then(() => { if ((L.acctInv || []).length) setBadge([]); });
    inv.then(() => ensureNet().connect()).then(() => L.net.status(list.map(g => ({ code: g.code, token: g.token })))).then(setBadge, () => {});
  }
  // deep links: ?join=CODE (invite) and ?game=CODE (notification tap); one go, then the URL is cleaned
  let booted = false;
  function boot() {
    if (booted) return false; booted = true;
    let q; try { q = new URLSearchParams(location.search); } catch (e) { return false; }
    const join = q.get('join'), game = q.get('game'), yes = q.get('yes') === '1';
    if (!join && !game) { checkPending(); return false; } if (game) takePending(); // this start already opens it
    try { q.delete('join'); q.delete('game'); q.delete('yes'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch (e) {}
    if (!Net.serverUrl()) { offScreen('The game server address has not been set yet. Pass & Play works now.'); return true; }
    if (game && entry(game.toUpperCase())) enterGame(game.toUpperCase()); else inviteScreen(join || game, yes);
    return true;
  }
  // one tap from an alert straight into that game (also when the app was asleep: the service worker leaves the code in 'lsl-pending')
  function openCode(code) { if (!code) return; code = String(code).toUpperCase(); if (L.room && L.room.code === code && L.inMatch) { if (o.fresh) o.fresh('alert'); return; } if (L.entering && L.entering.code === code && Date.now() - L.entering.at < 9000 && L.net) return; /* the alert and the wake-up both ask for it */ exit(); o.home(); if (entry(code)) enterGame(code); else inviteScreen(code, true); }
  function takePending() { if (!('caches' in window)) return Promise.resolve(null);
    return caches.open('lsl-pending').then(c => c.match('/__lsl_open').then(r => r ? r.json().then(j => c.delete('/__lsl_open').then(() => Date.now() - (j.at || 0) < 10 * 60e3 ? j.code : null)) : null)).catch(() => null); }
  function checkPending() { return takePending().then(code => { if (code) { openCode(code); return true; } return false; }); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { const d = e.data || {}; if (d.type === 'lsl-open' && d.code) { takePending(); openCode(d.code); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkPending(); });
  return {
    open() { return myGames(); }, rematch() { return rematch(); }, set course(c) { L.lastCourse = c; },
    isHost: () => !!(L.room && L.net && L.net.info.seat === L.room.host), wagers: back => wagerScreen(back), type: back => modeScreen(back), cancel: () => L.net && L.net.cancel().catch(() => {}),
    exit, boot, badge,
    wait(seat) { L.waitSeat = seat; banner(); },
    lookIds: () => L.room ? L.room.players.map(lookOf) : [], get seat() { return mySeat(); }, get room() { return L.room; }, get net() { return L.net; }
  };
}
