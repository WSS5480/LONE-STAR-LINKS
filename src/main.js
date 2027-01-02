// Lone Star Links — the app: renderer + loop, screens, turn flow, trackball swing input, shot playback, cameras,
// sound/particle cues, auto quality, practice tee, and the debug hook (window.__golf) the capture scripts drive.
import * as THREE from './three.module.min.js';
import { makeTextures, loadArt } from './tex.js';
import { createWorld, V3 } from './world.js';
import { Golfer } from './golfer.js';
import { Looks, ava } from './myface.js';
import { createUI, yd, ft, toPar } from './ui.js';
import { createAuto } from './auto.js';
import { showHowTo, showControls } from './howto.js';
import { createLobby } from './lobby.js';

var post = null;
const G = window.Golf, SFX = window.SFX, QS = new URLSearchParams(location.search);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t), sstep = (a, b, v) => ease(clamp((v - a) / (b - a), 0, 1));
const UP = new THREE.Vector3(0, 1, 0);
// ------------------------------------------------------------------ renderer
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let DPR = Math.min(window.devicePixelRatio || 1, 2); renderer.setPixelRatio(DPR);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1; renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const camera = new THREE.PerspectiveCamera(58, 1, 0.05, 9000);
// Dec 8 2026: a pixel budget. A computer window drew 2-6x the pixels of a phone and ran choppy (Steve: 'on the computer ... the mouse drags'),
// so the drawing resolution is capped at about a phone's pixel count; the browser scales it up to the window.
let PIX_BUDGET = 2.0e6;
// SHARP (Dec 31 2026, Steve's video: "this clean and clear"): a 3x phone drew at 2x. A phone that keeps up easily at 2x moves to its full sharpness (up to 3.4
// million pixels); one that then slows goes straight back and stays there (kept in 'lsl-hi').
const HI = { can: (window.devicePixelRatio || 1) > 2.2 && matchMedia('(pointer: coarse)').matches, on: false, good: 0 }; try { if (localStorage.getItem('lsl-hi') === '0' || /[?&]nohi/.test(location.search)) HI.can = false; } catch (e) {}
function sharp(on) { HI.on = on; HI.good = 0; PIX_BUDGET = on ? 3.4e6 : 2.0e6; DPR = Math.min(window.devicePixelRatio || 1, on ? 3 : 2); resize(); if (!on) { HI.can = false; try { localStorage.setItem('lsl-hi', '0'); } catch (e) {} } console.log('sharp', on, renderer.getPixelRatio()); }

function resize() { const w = window.innerWidth, h = window.innerHeight; renderer.setPixelRatio(Math.max(0.5, Math.min(DPR, Math.sqrt(PIX_BUDGET / Math.max(1, w * h))))); renderer.setSize(w, h, false); if (typeof post !== 'undefined' && post) { post.rt.dispose(); post = null; } camera.aspect = w / h; camera.fov = w / h < 0.7 ? 60 : 48; camera.updateProjectionMatrix(); }
window.addEventListener('resize', resize); resize();
// post: scene -> HDR target (MSAA) -> bloom from its mips + vignette + ACES on the way to the screen

function makePost() {
  if (post) post.rt.dispose();
  const s = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, samples: 4 }); rt.texture.generateMipmaps = true; rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
  const mat = new THREE.ShaderMaterial({ uniforms: { tex: { value: rt.texture }, px: { value: new THREE.Vector2(1 / s.x, 1 / s.y) } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D tex; uniform vec2 px; varying vec2 vUv;
      void main(){ vec3 c = texture2D(tex, vUv).rgb; { vec3 n = texture2D(tex, vUv + vec2(px.x, 0.)).rgb + texture2D(tex, vUv - vec2(px.x, 0.)).rgb + texture2D(tex, vUv + vec2(0., px.y)).rgb + texture2D(tex, vUv - vec2(0., px.y)).rgb; vec3 d = c - n * 0.25; c = max(c + clamp(d * 0.55, -0.12, 0.12), 0.0); } /* a touch of edge sharpening */ vec3 b = textureLod(tex, vUv, 3.0).rgb * 0.45 + textureLod(tex, vUv, 5.0).rgb * 0.55;
        c += max(b - vec3(0.9), vec3(0.0)) * 0.6; float v = length((vUv - 0.5) * vec2(1.0, 1.15)); c *= mix(1.0, 0.93, smoothstep(0.45, 0.95, v));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const sc = new THREE.Scene(); sc.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  post = { rt, scene: sc, cam: new THREE.Camera() };
}
function renderFrame() {
  renderer.info.autoReset = false; renderer.info.reset();
  if (A.q < 2 && !QS.has('nopost')) { if (!post) makePost(); renderer.setRenderTarget(post.rt); renderer.render(world.scene, camera); renderer.setRenderTarget(null); renderer.render(post.scene, post.cam); }
  else renderer.render(world.scene, camera);
}
const T = makeTextures();
const world = createWorld(renderer, T);
loadArt(T, (got) => { if (got.length) { world.applyArt(); console.log('painted textures:', got.join(', ')); } });
const golfer = new Golfer(T); world.scene.add(golfer.group); golfer.onSwap = () => { _gMeshes = null; }; // the realistic golfer arrives after art/golfer.bin loads
if (window.ART && window.ART.golfer && window.ART.golfer.src) { const gi = new Image(); gi.onload = () => { golfer.useSheet(gi, window.ART.golfer.sheet || {}); console.log('painted golfer sheet in use'); }; gi.src = window.ART.golfer.src; }

// ------------------------------------------------------------------ app state
const A = { mode: 'boot', s: null, cfg: null, t: 0, manual: false, gameMs: 0, freeze: 0, shake: 0, slow: 1, evc: {}, lastP: -1, seedN: 0, q: 0 };
window.__A = A;
const U = createUI({
  go: (k, cfg) => go(k, cfg), skipFlyover: () => { if (A.mode === 'flyover') endFlyover(); }, nextHole: () => nextHole(), resume: () => resume(), isOnline: () => !!A.online, waiting: () => A.mode === 'wait',
  histDelete: id => { try { localStorage.setItem(HIST, JSON.stringify(histLoad().filter(x => x.id !== id))); } catch (e) {} try { window.dispatchEvent(new CustomEvent('lsl-histdel', { detail: id })); } catch (e) {} },
  gameLog: () => gameLog(), wagers: () => (A.online && lobby.room ? lobby.room.wagers || [] : null), openWagers: back => lobby.wagers(back), gameType: back => lobby.type(back), gameTypeName: () => lobby.room && lobby.room.mode === 'live' ? 'LIVE' : 'ANYTIME', canCancel: () => !!(A.online && lobby.isHost()), cancelGame: () => lobby.cancel(),
  tbs: () => TBS, cycleTbs: () => cycleTBS(), ctl: () => CTL, cycleCtl: () => cycleCtl(),
  busy: () => ['swing', 'downswing', 'flight'].includes(A.mode), board: k => BOARD.get(k), records: () => BOARD.records(), postMine: (name, done) => BOARD.postMine(name, done), myName: () => BOARD.myName(), lookOf: p => lookOf(p), myLook: () => Looks.mine && Looks.mine.id
});
const auto = createAuto({ G, A, get world() { return world; } });
const cam = { pos: new THREE.Vector3(0, 30, 50), look: new THREE.Vector3(), tPos: new THREE.Vector3(0, 30, 50), tLook: new THREE.Vector3(), k: 3, kl: 6, fov: 0 };
function snap() { cam.pos.copy(cam.tPos); cam.look.copy(cam.tLook); }
const nowMs = () => A.manual ? A.gameMs : performance.now();
const ev = k => { A.evc[k] = (A.evc[k] || 0) + 1; };
const haptic = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };
const nextSeed = () => QS.has('seed') ? 'cap' + QS.get('seed') + '-' + (A.seedN++) : Math.random().toString(36).slice(2, 10);
function H() { return G.holeOf(A.s); }
function ballPos(p) { const b = A.s.balls[p == null ? A.s.turn : p], h = H(); return { x: b.x, y: b.y, z: G.heightAt(h, b.x, b.y) }; }
const scrK = () => clamp(Math.min(innerWidth, innerHeight) / 390, 1, 1.5), rollK = d => 1 + 0.25 * clamp((d - 0.6) / 1.5, 0, 1); // Jan 2 2027 (Steve, unfolded phone: "My last hit. Didn't see anything"): the ball is sized to the screen, and a rolling putt is drawn a little bigger until it is near the cup
const groundPx = () => ((A.s && H().kind === 'putt') ? 4.2 : 3.6) * scrK(); // on-the-ground minimum ball radius in px (phone readable; main course 3.0 -> 3.6 in round 12b so it reads as a white dot by the club)
function aimDir(a) { return new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)); }

// ------------------------------------------------------------------ flow
function go(k, cfg) {
  SFX.unlock(); SFX.click();
  if (k === 'title') { if (A.online) { lobby.exit(); A.online = null; } return title(); }
  if (k === 'setup') { A.mode = 'setup'; A.cfg = { players: [{ name: 'Player 1', color: G.COLORS[0] }, { name: 'Player 2', color: G.COLORS[1] }], opts: { skins: true, ctp: true }, course: A.mk || 'resaca' }; U.setup(A.cfg); return; }
  if (k === 'play') { if (A.mode !== 'title') title(); A.mode = 'title'; return U.courseMenu(); } // round 13: Resaca Ranch / Padre Dunes / both
  if (k === 'solo') { A.mk = G.mcourseKey(cfg) || A.mk || 'resaca'; A.cfg = { players: [{ name: 'You', color: G.COLORS[0] }], opts: { ctp: false }, course: A.mk }; let done = false; try { done = localStorage.getItem('lsl-practiced') === '1'; } catch (e) {} if (!done && !QS.has('nopractice')) return practice(); return startMatch(A.cfg); }
  if (k === 'start') return startMatch(cfg || A.cfg);
  if (k === 'exitGame') { U.show(null); if (A.online) { lobby.exit(); A.online = null; title(); return lobby.open(); } const pk = A.cfg && G.pcourseKey(A.cfg.course); return pk ? go('puttCourse', pk) : title(); }
  if (k === 'again') { if (A.online) { lobby.course = A.online.course || (A.s && A.s.course) || null; A.online = null; title(); return lobby.rematch(); } return startMatch(A.cfg); } // Dec 19 2026: online PLAY AGAIN makes the same game again
  if (k === 'boards') { if (A.online) { lobby.exit(); A.online = null; } if (A.mode !== 'title') title(); A.mode = 'title'; return U.boards(() => title()); } // Dec 20 2026: course records + top 10
  if (k === 'history') { if (A.online) { lobby.exit(); A.online = null; } if (A.mode !== 'title') title(); A.mode = 'title'; return U.history(histLoad(), () => title()); }
  if (k === 'online') { window.LSL_COURSE = A.mk || 'resaca'; return lobby.open(); }
  if (k === 'puttMenu') { if (A.online) { lobby.exit(); A.online = null; } if (A.mode !== 'title') title(); A.mode = 'title'; return U.puttMenu(); }
  if (k === 'puttCourse') { A.pk = G.pcourseKey(cfg) || 'famous'; if (A.mode !== 'title') title(); A.mode = 'title'; return U.puttCourse(A.pk); } // Famous Nine / Classic Greens / Putting 18
  if (k === 'puttSolo') { A.cfg = { players: [{ name: 'You', color: G.COLORS[0] }], opts: { ctp: false }, course: A.pk || 'famous' }; return startMatch(A.cfg); }
  if (k === 'puttSetup') { A.mode = 'setup'; A.cfg = { players: [{ name: 'Player 1', color: G.COLORS[0] }, { name: 'Player 2', color: G.COLORS[1] }], opts: { skins: true, ctp: false }, course: A.pk || 'famous' }; U.setup(A.cfg); return; }
  if (k === 'puttOnline') { window.LSL_COURSE = A.pk || 'famous'; return lobby.open(); }
}
function title() { skipHint(false); A.skipShot = false;
  A.mode = 'title'; U.hud.classList.add('hide'); U.announce(null); U.tip(null);
  A.s = G.newMatch({ seed: 'title' }); loadHole(); golfer.group.visible = true;
  const b = ballPos(0); golfer.place(V3(b.x, b.y, b.z), G.hole(0).teeHead); golfer.setClub('DR'); golfer.set(0); dress(-1); world.setBall(b.x, b.y, b.z, camera);
  U.title(); addHowToButton(); try { BOARD.flush(); } catch (e) {} buildTag(document.getElementById('title')); lobby.badge();
}
// build label (bottom corner): tap = check for a newer build now
function buildTag(parent, style) {
  if (!parent) return; const t = document.createElement('button'); t.className = 'buildTag'; t.textContent = window.LSL_BUILD && window.LSL_BUILD.indexOf('__') !== 0 ? window.LSL_BUILD : 'Build (dev)';
  t.style.cssText = 'position:absolute;right:10px;bottom:calc(6px + env(safe-area-inset-bottom));border:0;background:rgba(0,0,0,0.35);color:rgba(255,255,255,0.8);font:700 11px system-ui,sans-serif;padding:5px 9px;border-radius:10px;z-index:2;' + (style || '');
  t.onclick = e => { e.stopPropagation(); SFX.click(); const old = t.textContent; t.textContent = 'Checking…'; const done = newer => { t.textContent = newer ? 'Update ready ↑' : "You're on the latest version"; setTimeout(() => { t.textContent = old; }, 2200); };
    if (window.__checkUpdate) window.__checkUpdate(done); else done(false); };
  parent.appendChild(t); return t;
}
function addHowToButton() {
  const box = document.getElementById('titleBtns'); if (!box) return;
  let seen = false; try { seen = localStorage.getItem('lsl-howto') === '1'; } catch (e) {}
  const b = document.createElement('button'); b.className = 'btn alt'; b.id = 'howBtn'; b.innerHTML = seen ? 'HOW TO PLAY' : 'HOW TO PLAY<small>New here? Start with this</small>';
  if (!seen) { b.style.boxShadow = '0 5px 0 #4b5a44, 0 0 0 3px #ffcf3f, 0 10px 20px rgba(0,0,0,0.45)'; }
  b.onclick = () => { SFX.unlock(); SFX.click(); A.howto = showHowTo(U.root, () => { A.howto = null; const o = document.getElementById('howBtn'); if (o) o.innerHTML = 'HOW TO PLAY'; if (o) o.style.boxShadow = ''; }); };
  box.appendChild(b);

}
const holeKey = () => A.s.seed + ':' + A.s.h;
function drawnHole() { if (A.worldH !== holeKey()) { loadHole(); } } // the server moved the match to another hole while a shot was on screen: draw that hole (Dec 25 2026, Steve: "Look where my ball is. Something broke")
function loadHole() { A.worldH = holeKey(); world.ballPx = groundPx(); world.loadHole(H(), A.s.h + 1); world.setPin(A.s.pin); world.showGrid(false); world.trailPush(false); }
function startMatch(cfg) {
  lobby.exit(); // still sitting in an online lobby? leave the line (the seat stays), or its START would wipe this round
  A.cfg = cfg; A.practice = false; A.lastP = -1;
  A.matchO = { players: cfg.players, seed: nextSeed(), opts: cfg.opts, course: cfg.course || 'main', holes: cfg.holes }; A.s = G.newMatch(A.matchO); A.histId = 'L-' + Date.now();
  A.solo = cfg.players.length === 1;
  loadHole(); flyover();
}
function nextHole() { loadHole(); flyover(); }
function flyover() {
  A.mode = 'flyover'; U.hud.classList.add('hide'); U.announce(null); U.plate(A.s); world.marker.visible = false; world.arc.visible = false; world.showShape(null); AP.hide();
  const h = H(), r = h.def.route, pts = [];
  const tz = h.teeH;
  if (h.kind === 'putt') { // the whole hole from a little higher than the tee camera, easing down to it
    const tp = V3(h.tee.x, h.tee.y, h.teeH), fr = puttFrame(tp, aimDir(h.teeHead)), p0 = fr.pos.clone().add(new THREE.Vector3(0, 2.5, 0)).lerp(fr.look, -0.15);
    A.fly = { t: 0, dur: 3.2, putt: true, p0, mid: fr.look.clone(), end: fr.pos.clone() };
    cam.tPos.copy(p0); cam.tLook.copy(fr.look); snap(); SFX.stinger(false); return;
  }
  pts.push(V3(h.tee.x - Math.sin(h.teeHead) * 40, h.tee.y - Math.cos(h.teeHead) * 40, tz + 30));
  r.forEach((p, i) => { if (i % 2 === 0 || i === r.length - 1) pts.push(V3(p[0] + 10, p[1] - 8, G.heightAt(h, p[0], p[1]) + 34 - i * 2)); });
  const gc = h.green.c; pts.push(V3(gc[0] + 26, gc[1] + 10, G.heightAt(h, gc[0], gc[1]) + 16)); pts.push(V3(gc[0] + 8, gc[1] + 34, G.heightAt(h, gc[0], gc[1]) + 12));
  A.fly = { curve: new THREE.CatmullRomCurve3(pts), t: 0, dur: 6.5 };
  cam.tPos.copy(pts[0]); cam.tLook.copy(V3(h.tee.x, h.tee.y + 80, tz)); snap();
  SFX.stinger(false);
}
function endFlyover() { if (A.mode !== 'flyover') return; U.show(null); beginTurn(); }
function beginTurn() {
  const s = A.s;
  if (s.over) return final();
  drawnHole();
  if (A.online) return onlineTurn();
  if (!A.solo && s.turn !== A.lastP && !A.practice) {
    A.mode = 'handoff'; U.hud.classList.add('hide'); placeForTurn(); setAimCam(true);
    U.handoff(s, () => { SFX.click(); aimStart(); }); return;
  }
  aimStart();
}
function defaultAim() {
  const s = A.s, h = H(), b = s.balls[s.turn];
  // putts: aim assist: the start line that holes it at a good pace (break already read); on the putting course, along the route until near the green
  if (G.suggestClub(s) === 'PT') {
    if (h.kind === 'putt') { const tg = G.puttTarget(h, b.x, b.y); if (tg.x !== h.pin.x || tg.y !== h.pin.y) return Math.atan2(tg.x - b.x, tg.y - b.y); }
    const L = G.puttLine(s); A.puttHint = L; return L.aim;
  }
  if (b.lie === 'tee' && h.par > 3) { // aim down the fairway at driving distance along the route
    const r = h.def.route; let acc = 0; for (let i = 0; i < r.length - 1; i++) { const L = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]); if (acc + L > 225) { const t = (225 - acc) / L, x = lerp(r[i][0], r[i + 1][0], t), y = lerp(r[i][1], r[i + 1][1], t); return Math.atan2(x - b.x, y - b.y); } acc += L; }
  }
  return G.aimAtPin(s);
}
// round 12 (main course): the golfer stands on the drawn ground with his feet on whatever is under them (bowl floor, slope), feet worked
// into the sand in a bunker; a plugged ball sits half buried. Putting course: exactly the old placement.
function placeGolfer(aim) {
  const b = ballPos(), h = H(); let z = b.z;
  if (h.kind !== 'putt' && world.drawnH) { const lie = A.s.balls[A.s.turn].lie, ca = Math.cos(aim), sa = Math.sin(aim), fx = b.x - 0.8 * ca, fy = b.y + 0.8 * sa; z = world.drawnH(b.x, b.y);
    const fz = (world.drawnH(fx + 0.24 * sa, fy + 0.24 * ca) + world.drawnH(fx - 0.24 * sa, fy - 0.24 * ca)) / 2; golfer.setStance({ sand: lie === 'sand' || lie === 'plugged', dz: fz - z }); world.ballSink = lie === 'plugged' ? 0.026 : 0; }
  else golfer.setStance(null);
  golfer.place(V3(b.x, b.y, z), aim);
}
// Dec 25 2026 (audit; Steve's screenshot: 191 yds out, 5 wood, "38 YDS"): when a bank, a bunker lip or a tree stops the suggested club well short,
// start on the club that really gets closest on this line. He can still change it.
function clearClub(id, aim) {
  const s = A.s, b = s.balls[s.turn], H1 = H(), d = G.distToPin(s, s.turn); if (id === 'PT' || H1.kind === 'putt' || b.lie === 'tee' || d < 60) return id;
  try {
    const look = c => { const x = G.predict(s, { club: c, aim, power: 1, path: 0, type: 'normal', coarse: true }); return { carry: x.carry, left: Math.hypot(H1.pin.x - x.rest.x, H1.pin.y - x.rest.y) + (x.out === 'water' || x.out === 'ob' ? 100 : 0) }; };
    const q = look(id); if (q.carry >= d * 0.5) return id;
    let best = { id, left: q.left - 15 }; const at = G.CLUBS.findIndex(c => c.id === id); // must be clearly better
    for (let k = at + 1; k < G.CLUBS.length && !G.CLUBS[k].putter; k++) { const r = look(G.CLUBS[k].id); if (r.carry >= d * 0.35 && r.left < best.left) best /* a real flight, not a lucky skip off the lip */ = { id: G.CLUBS[k].id, left: r.left }; }
    return best.id;
  } catch (e) { return id; }
}
// PLAYERS' OWN GOLFERS (Dec 27 2026, Steve: "Upload photo and play resembles player"). Online: by seat from the room view (can change mid-game);
// one phone: the signed-in player's own seat (the seat with his name, else the first). Loading never holds the game up: the default golfer
// stands in, then the player's own appears.
function lookOf(p) {
  if (A.online) return (lobby.lookIds()[p]) || null; const m = Looks.mine, s = A.s; if (!m || !s) return null; if (s.players.length === 1) return m.id;
  const nm = BOARD.myName().toLowerCase(), k = nm ? s.players.findIndex(q => String(q.name).trim().toLowerCase() === nm) : -1; return p === (k < 0 ? 0 : k) ? m.id : null;
}
let _lk = null;
function dress(p) { const id = p < 0 ? (Looks.mine && Looks.mine.id) || null : lookOf(p); if (id === _lk) return; _lk = id; if (!id) { golfer.setLook(null); return; }
  if (!golfer.hasLook(id)) golfer.setLook(null); Looks.get(id).then(l => { if (_lk !== id) return; if (!l) { _lk = null; golfer.setLook(null); return; } golfer.setLook(l); }); }
function warmLooks() { if (A.online) lobby.lookIds().forEach(id => { if (id) Looks.get(id).then(l => l && golfer.preload(l)); }); }
function placeForTurn() {
  lookReset();
  const s = A.s, b = ballPos(), p = s.players[s.turn];
  A.club = G.suggestClub(s); A.type = 'normal'; A.spin = 'none'; A.aim = defaultAim(); if (!A.online || s.turn === A.online.seat) A.club = clearClub(A.club, A.aim);
  dress(s.turn); golfer.setColor(p.color); golfer.setClub(A.club); placeGolfer(A.aim); golfer.set(0); golfer.group.visible = true;
  world.setBall(b.x, b.y, b.z, camera, '#ffffff'); world.trailPush(false); world.updTrail(camera, 0);
}
const mapBtn = document.createElement('button'); mapBtn.id = 'mapBtn'; mapBtn.className = 'panel tap'; mapBtn.innerHTML = '<span style="font-size:18px">&#9638;</span><br>MAP';
mapBtn.style.cssText = 'position:absolute;right:10px;top:10px;width:64px;height:58px;border-radius:12px;color:#fff;font-weight:900;font-style:italic;font-size:11px;display:none;line-height:1.1;';
mapBtn.onclick = () => { if (A.mode !== 'aim' && A.mode !== 'swing') return; SFX.click(); U.mapOverlay(A.s); }; U.hud.appendChild(mapBtn);
/* LOOK AROUND (Dec 25 2026, Steve: "We are having to shoot blind. These situations should allow to move and see"): the camera orbits the
   ball. On your shot: tap LOOK (or pinch) and drag; the swing, the turn buttons and the club all still work in the view you picked, tap BACK
   for the normal one. While waiting: just drag. Pinch or mouse wheel = closer / further. The view goes back by itself when the ball is hit.
   cam (the game's own camera) is never touched: the turn of the view is added on top in lookCam(). */
const LK = { watch: false, vw: 0, on: false, yaw: 0, pit: 0, zoom: 1, w: 0, pts: new Map(), pinch: 0 };
const lookBtn = document.createElement('button'); lookBtn.id = 'lookBtn'; lookBtn.className = 'panel tap'; lookBtn.style.cssText = 'position:absolute;left:10px;top:calc(164px + env(safe-area-inset-top));width:64px;height:46px;border-radius:12px;color:#fff;font-weight:900;font-style:italic;font-size:11px;display:none;line-height:1;z-index:5;padding:0;';
const LK_EYE = '<svg width="22" height="14" viewBox="0 0 22 14" style="display:block;margin:0 auto 2px"><path d="M1 7 Q11 -4 21 7 Q11 18 1 7z" fill="#fff"/><circle cx="11" cy="7" r="3.6" fill="#16351a"/></svg>';
function lookLabel() { lookBtn.innerHTML = LK.on ? '<span style="display:block;font-size:16px;margin-bottom:1px">&#8634;</span>BACK' : LK_EYE + 'LOOK'; lookBtn.style.borderColor = LK.on ? '#ffcf3f' : ''; lookBtn.style.color = LK.on ? '#ffcf3f' : '#fff'; }
// Dec 29 2026 (Steve: "When I am swinging I need to be able to look around also"): the view moves during the swing too. Backswing set: tap LOOK and drag. Thumb on the ball: a second finger on the course drags the view. The swing itself is never touched by it.
const lookable = () => !!A.s && (A.mode === 'aim' || A.mode === 'swing' || (A.mode === 'wait' && !!A.online));
function lookOn(tip) { if (LK.on) return; LK.on = true; LK.watch = false; LK.vw = 0; LK.yaw = 0; LK.pit = 0; LK.zoom = 1; LK.w = 1; lookLabel(); if (tip) U.tip('Drag to look around · pinch to zoom'); }
function lookReset() { LK.on = false; LK.watch = false; LK.pts.clear(); LK.pinch = 0; lookLabel(); }
lookBtn.onclick = lookBtn.onpointerup = e => { e.stopPropagation(); if (e.type === 'pointerup') lookUp(e); const n = performance.now(); if (e.type === 'click' && n - (LK.pressed || -1e9) < 400) return; /* the lift and the click are one press (a click can go missing right after a drag) */ LK.pressed = n; if (!lookable()) return; SFX.click(); if (LK.on) { lookReset(); U.tip(null); } else lookOn(true); }; U.root.appendChild(lookBtn); lookLabel();
function lookGap() { const p = Array.from(LK.pts.values()); return p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0; }
function lookDown(e) { // true = this finger moves the view (not the aim)
  if (!lookable()) return false; LK.pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); const two = LK.pts.size > 1; if (two) { lookOn(false); LK.pinch = lookGap(); } return two || LK.on || A.mode === 'wait' || !!sw; }
function lookMove(e) { const p = LK.pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; if (!lookable()) return;
  if (LK.pts.size > 1) { const g = lookGap(); if (LK.pinch > 10 && g > 10) LK.zoom = clamp(LK.zoom * LK.pinch / g, 0.3, 12); LK.pinch = g; return; }
  if (!LK.on) { if (A.mode !== 'wait' && !sw) return; lookOn(false); }
  const k = 3.4 / Math.min(window.innerWidth, window.innerHeight); LK.watch = false; LK.yaw -= dx * k; LK.pit = clamp(LK.pit + dy * k * 0.7, -1.5, 1.5); }
function lookUp(e) { LK.pts.delete(e.pointerId); LK.pinch = 0; }
/* LAUNCH / LANDING (Dec 29 2026, Steve: "Add landing on different hole", "Both"): while the rocket on Laguna Madre goes up or comes down (bay.js) a button
   shows under LOOK; one touch turns the view to it and follows it, then the view comes back by itself. A drag takes over (plain LOOK), BACK or the swing ends it. */
const rkBtn = document.createElement('div'), rkIn = document.createElement('input'), rkFace = document.createElement('div'); // rkIn: iPhones have no vibrate(); since iOS 26.5 the only tick a web page gets is a finger on a real switch, so a see-through one lies over the button
rkIn.type = 'checkbox'; rkIn.setAttribute('switch', ''); rkIn.setAttribute('aria-label', 'Watch the rocket'); rkIn.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0.01;cursor:pointer;'; rkFace.style.cssText = 'pointer-events:none;text-align:center;padding-top:5px;'; rkBtn.append(rkFace, rkIn); LK.tap = -1e9; LK.buzz = 0; LK.clk = -99; LK.jolt = 0;
 rkBtn.id = 'rkBtn'; rkBtn.className = 'panel tap'; rkBtn.style.cssText = 'position:absolute;left:10px;top:calc(216px + env(safe-area-inset-top));width:64px;height:46px;border-radius:12px;color:#ffcf3f;border-color:#ffcf3f;font-weight:900;font-style:italic;font-size:10.5px;display:none;line-height:1;z-index:5;padding:0;';
rkIn.onclick = e => { e.stopPropagation(); LK.tap = performance.now(); if (!lookable() || !world.bay || !world.bay.show()) return; SFX.click(); lookReset(); lookOn(false); LK.watch = true; LK.wm = A.mode; U.tip(null); haptic(40); }; U.root.appendChild(rkBtn);
function rkShow(dt) { const b = world.bay, on = !!b && lookable() && ((!LK.on && b.offer()) || performance.now() - LK.tap < 180); /* stays a moment so the tick is not cut off */ if ((rkBtn.style.display !== 'none') !== on) { if (on) rkFace.innerHTML = '<svg width="16" height="18" viewBox="0 0 16 18" style="display:block;margin:0 auto 1px"><path d="M8 0 Q12 4 12 9 L12 12 L15 15 L11 14 L5 14 L1 15 L4 12 L4 9 Q4 4 8 0z" fill="#ffcf3f"/><path d="M6 15 L8 18 L10 15z" fill="#ff8a3a"/></svg>' + (b.land ? 'LANDING' : 'LAUNCH'); rkBtn.style.display = on ? 'block' : 'none'; }
  if (LK.watch && (!b || !b.show() || !lookable() || sw || A.mode !== LK.wm)) lookReset(); // over, or it became your turn: back to the shot
  if (LK.body !== LK.watch) { LK.body = LK.watch; document.body.classList.toggle('rkwatch', LK.watch); } // Dec 29 2026 (Steve: "I push launch or landing remove controls"): only BACK stays (index.html)
  if (LK.vw > 0.02 !== !!LK.bare) { LK.bare = LK.vw > 0.02; AP.group.layers.mask = LK.bare ? 0 : 1; AP.group.traverse(o => { o.layers.mask = LK.bare ? 0 : 1; }); } // and no flight line across the sky
  const c = b && A.s ? b.clock() : -99; if (b && b.boom > 0 && LK.clk < b.boom && c >= b.boom && c - LK.clk < 1 && !document.hidden) { SFX.boom(0.4 + 0.6 * LK.vw); LK.jolt = 1; if (LK.watch) try { if (navigator.vibrate) navigator.vibrate([90, 150, 90]); LK.buzz = performance.now() + 700; } catch (e) {} } LK.clk = c; LK.jolt = Math.max(0, LK.jolt - dt * 1.6);
  const roar = b && A.s ? b.roar() : 0; SFX.rocket(roar * (0.22 + 0.78 * LK.vw)); // far off until you watch
  if (LK.watch && roar > 0.35 && !document.hidden) { const n = performance.now(); if (n > LK.buzz) { LK.buzz = n + 480; try { if (navigator.vibrate) navigator.vibrate([Math.round(90 + 200 * roar), 40, Math.round(60 + 80 * roar), 30]); } catch (e) {} } } // phones that can: a rumble for as long as it is loud
  LK.vw = clamp(LK.vw + (LK.watch ? dt * 1.2 : -dt * 3), 0, 1); const k = LK.vw * LK.vw * (3 - 2 * LK.vw), z = 1 + 1.3 * k; if (camera.zoom !== z) { camera.zoom = z; camera.updateProjectionMatrix(); } } // closer while you watch
const _lf = new THREE.Vector3();
function lookWatch(dt) { // called with the camera already placed: LK.yaw eases round to the rocket, and the look point follows it
  if (!(LK.vw > 0) || !world.bay) return; world.bay.focus(_lf).sub(camera.position); const flat = Math.hypot(_lf.x, _lf.z);
  if (LK.watch) { const x = cam.look.x - _lp.x, z = cam.look.z - _lp.z; let want = Math.atan2(-_lf.z, _lf.x) - Math.atan2(-z, x); want = Math.atan2(Math.sin(want), Math.cos(want)); LK.yaw += (want - LK.yaw) * Math.min(1, dt * 5); LK.pit += (0.12 - LK.pit) * Math.min(1, dt * 4); }
  const el = Math.atan2(_lf.y, flat) - (world.bay.land ? 0.045 : 0.0), k = LK.vw * LK.vw * (3 - 2 * LK.vw), d = _ll.distanceTo(camera.position), a = Math.atan2(_lf.z, _lf.x) + 0.006; _lf.set(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)).multiplyScalar(d).add(camera.position); _ll.lerp(_lf, k);
  const sh = calm ? 0 : (world.bay.roar() + 2.2 * LK.jolt * LK.jolt) * k * 0.0045 * d, t = world.t; if (sh > 0) { _ll.x += sh * (Math.sin(t * 61) + Math.sin(t * 97 + 1)) * 0.5; _ll.y += sh * (Math.sin(t * 73 + 2) + Math.sin(t * 113)) * 0.5; } } // the ground shakes a little
const calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const _lp = new THREE.Vector3(), _lv = new THREE.Vector3(), _ll = new THREE.Vector3();
function lookCam(dt) { // the view to draw: cam, turned round the ball
  const live = LK.on && (A.mode === 'aim' || A.mode === 'swing' || A.mode === 'wait'); LK.w = live ? 1 : Math.max(0, LK.w - dt * 3.5); if (!live && LK.on && ['downswing', 'flight'].includes(A.mode)) lookReset();
  _ll.copy(cam.look); if (!(LK.w > 0) || !A.s || !['aim', 'swing', 'wait', 'downswing', 'flight'].includes(A.mode)) { camera.position.copy(cam.pos); return _ll; }
  const w = LK.w * LK.w * (3 - 2 * LK.w), putt = H().kind === 'putt' || A.club === 'PT'; _lp.copy(world.ball.position); _lp.y += putt ? 0 : 0.6; _lv.copy(cam.pos).sub(_lp);
  const d0 = Math.max(0.5, _lv.length()), e0 = Math.asin(clamp(_lv.y / d0, -1, 1)), a = Math.atan2(_lv.z, _lv.x) - LK.yaw * w, el = clamp(e0 + LK.pit * w, 0.04, 1.5), d = clamp(d0 * Math.pow(LK.zoom, w), putt ? 0.7 : 2, putt ? 45 : 130);
  LK.pit = clamp(LK.pit, 0.04 - e0, 1.5 - e0);
  camera.position.set(_lp.x + Math.cos(a) * Math.cos(el) * d, _lp.y + Math.sin(el) * d, _lp.z + Math.sin(a) * Math.cos(el) * d);
  if (world.hAt) { const g = world.hAt(camera.position.x, -camera.position.z) + 0.6; if (camera.position.y < g) camera.position.y = g; }
  _lv.copy(cam.look).sub(_lp).applyAxisAngle(UP, LK.yaw * w); const pull = clamp(Math.abs(el - e0) / 0.6 + Math.max(0, d / d0 - 1) * 0.15, 0, 1); _ll.copy(_lp).addScaledVector(_lv, 1 - pull); lookWatch(dt); return _ll;
}
// trees on the line to the ball, or just in front of it, are drawn see-through (world.js bbMat)
function seeTrees(dt) { const u = world.bbMat && world.bbMat.uniforms; if (!u || !u.seeK) return; if (!seeTrees.ms) seeTrees.ms = 1 + (renderer.getContext().getParameter(renderer.getContext().SAMPLES) >= 4 ? 1 : 0); u.seeMS.value = seeTrees.ms - 1; const on = !!A.s && ['aim', 'swing', 'wait', 'downswing', 'flight', 'settle', 'handoff'].includes(A.mode); u.seeK.value = clamp(u.seeK.value + (on ? 1 : -1) * dt * 4, 0, 1); if (!on) return;
  u.seeA.value.copy(camera.position); const ah = ['aim', 'swing', 'wait', 'handoff'].includes(A.mode) ? Math.min(28, G.distToPin(A.s, A.s.turn)) : 0, d = aimDir(A.aim || 0); u.seeB.value.copy(world.ball.position).addScaledVector(d, ah); }
// ------------------------------------------------------------------ FLY-BY (round 11c): a local camera tour of the hole, any time it's your turn
// before the backswing (and while watching online). Rises behind the ball, sweeps along the line of play to the cup, makes a slow low
// pass round the green, then returns to exactly the view it left. Any tap skips straight back. Never below 0.8 m over the ground.
const flyBtn = document.createElement('button'); flyBtn.id = 'flyBtn'; flyBtn.className = 'panel tap';
flyBtn.innerHTML = '<svg width="20" height="14" viewBox="0 0 20 14" style="display:block;margin:0 auto 2px"><rect x="1" y="2" width="12" height="10" rx="2" fill="#fff"/><path d="M13 6 L19 2.5 L19 11.5 L13 8z" fill="#fff"/><circle cx="7" cy="7" r="2.6" fill="#16351a"/></svg>FLY-BY';
flyBtn.style.cssText = 'position:absolute;left:10px;top:calc(112px + env(safe-area-inset-top));width:64px;height:46px;border-radius:12px;color:#fff;font-weight:900;font-style:italic;font-size:11px;display:none;line-height:1;z-index:5;padding:0;';
flyBtn.onclick = e => { e.stopPropagation(); startFlyby(); }; U.root.appendChild(flyBtn);
function flyBtnShow() { const on = !!A.s && (A.mode === 'aim' || (A.mode === 'wait' && !!A.online)); if ((flyBtn.style.display !== 'none') !== on) flyBtn.style.display = on ? 'block' : 'none'; const lk = on || (A.mode === 'swing' && !!A.s); if ((lookBtn.style.display !== 'none') !== lk) lookBtn.style.display = lk ? 'block' : 'none'; }
function routeAhead(h, b) { // the line of play from the ball to the cup: along the route where the straight line is blocked (putting doglegs, main course)
  const pts = [V3(b.x, b.y, G.heightAt(h, b.x, b.y))], r = h.def.route; let along = 0, acc = 0, best = 1e9;
  for (let i = 0; i < r.length - 1; i++) { const dx = r[i + 1][0] - r[i][0], dy = r[i + 1][1] - r[i][1], L = Math.hypot(dx, dy), t = Math.max(0, Math.min(1, ((b.x - r[i][0]) * dx + (b.y - r[i][1]) * dy) / (L * L))), d = Math.hypot(r[i][0] + dx * t - b.x, r[i][1] + dy * t - b.y); if (d < best) { best = d; along = acc + L * t; } acc += L; }
  acc = 0; for (let i = 0; i < r.length - 1; i++) { const L = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]); acc += L; if (acc > along + (h.kind === 'putt' ? 1.5 : 25)) pts.push(V3(r[i + 1][0], r[i + 1][1], G.heightAt(h, r[i + 1][0], r[i + 1][1]))); }
  pts.push(V3(h.pin.x, h.pin.y, G.heightAt(h, h.pin.x, h.pin.y))); return pts;
}
function startFlyby() {
  if (!A.s || !(A.mode === 'aim' || A.mode === 'wait')) return; SFX.click();
  const h = H(), b = ballPos(), putt = h.kind === 'putt', S = putt ? 1 : 9, pin = V3(h.pin.x, h.pin.y, G.heightAt(h, h.pin.x, h.pin.y));
  const line = routeAhead(h, b), d0 = line[1].clone().sub(line[0]); d0.y = 0; if (d0.lengthSq() < 1e-4) d0.set(0, 0, -1); d0.normalize();
  const P = [cam.pos.clone()], L = [cam.look.clone()];
  P.push(line[0].clone().addScaledVector(d0, -2.5 * S).add(new THREE.Vector3(0, 4.2 * S, 0))); L.push(line[Math.min(1, line.length - 1)].clone());
  for (let i = 1; i < line.length - 1; i++) { P.push(line[i].clone().add(new THREE.Vector3(0, 3.2 * S, 0))); L.push(line[i + 1].clone()); }
  const back = line[line.length - 2].clone().sub(pin); back.y = 0; if (back.lengthSq() < 1e-4) back.copy(d0).negate(); back.normalize(); const a0 = Math.atan2(back.z, back.x), R = putt ? 3.6 : 22, up = putt ? 1.7 : 9;
  for (let k = 0; k <= 4; k++) { const a = a0 + k / 4 * Math.PI * 1.15; P.push(pin.clone().add(new THREE.Vector3(Math.cos(a) * R, up, Math.sin(a) * R))); L.push(pin.clone()); } // the low pass round the green, looking at the cup
  P.push(cam.pos.clone().lerp(P[P.length - 1], 0.4).add(new THREE.Vector3(0, 2.5 * S, 0))); L.push(cam.look.clone().lerp(pin, 0.5));
  P.push(cam.pos.clone()); L.push(cam.look.clone());
  A.fb = { t: 0, dur: putt ? 5.2 : 7.2, pc: new THREE.CatmullRomCurve3(P, false, 'centripetal'), lc: new THREE.CatmullRomCurve3(L, false, 'centripetal'), from: A.mode, pos: cam.pos.clone(), look: cam.look.clone(), tPos: cam.tPos.clone(), tLook: cam.tLook.clone(), k: cam.k, kl: cam.kl };
  A.mode = 'flyby'; U.tip(null); flyBtnShow();
}
function flybyTick(dt) {
  const f = A.fb; f.t += dt; const u = Math.min(1, f.t / f.dur), e = u * u * (3 - 2 * u);
  const p = f.pc.getPoint(e), l = f.lc.getPoint(e), g = world.hAt ? world.hAt(p.x, -p.z) : -9; if (p.y < g + 1.0) p.y = g + 1.0; // >= 1 m over the ground under it (round 10b rule is 0.8 m)
  cam.pos.copy(p); cam.tPos.copy(p); cam.look.copy(l); cam.tLook.copy(l); world.focus = l.clone();
  if (u >= 1) endFlyby();
}
function endFlyby() { const f = A.fb; if (!f) return; cam.pos.copy(f.pos); cam.tPos.copy(f.tPos); cam.look.copy(f.look); cam.tLook.copy(f.tLook); cam.k = f.k; cam.kl = f.kl; A.mode = f.from; A.fb = null; flyBtnShow(); if (A.online) { if (A.online.sync) beginTurn(); else pumpNet(); } }
window.addEventListener('pointerdown', e => { if (A.mode === 'flyby' && e.target !== flyBtn) { e.stopPropagation(); e.preventDefault(); endFlyby(); } }, true); // any tap skips straight back
function puttHud() { const pc = A.s && A.s.cid === 'putt'; ['clubBox', 'wind', 'typeBtn'].forEach(id => { const e = document.getElementById(id); if (e) e.style.visibility = pc ? 'hidden' : ''; }); mapBtn.style.display = pc ? 'block' : 'none'; }
function aimStart() {
  A.mode = 'aim'; A.lastP = A.s.turn; U.show(null); U.hud.classList.remove('hide'); U.announce(null); world.resetFlag();
  placeForTurn(); A.read = false; world.showGrid(false); if (typeof wheelZones === 'function') wheelZones(null, null); puttHud();
  refreshAim(true); setAimCam(!(H().kind === 'putt' && A.s.shotNo > 0 && A.solo)); if (H().kind === 'putt' && A.s.shotNo > 0 && A.solo) { cam.k = 2.5; cam.kl = 2.5; } // putting course: glide back to the aim view after the roll, no cut
  const putt = A.club === 'PT', first = A.s.shotNo === 0 || A.practice;
  U.tip(A.practice ? null : CTL === 'pull' ? (putt ? '◀ ▶ aim · pull back for pace, let go on the green' : first ? '◀ ▶ aim · pull back for power (pull to the side to curve it), let go on the green' : null) : putt ? '◀ ▶ aim · roll back for pace, then forward' : first ? '◀ ▶ aim · roll back, then forward to swing' : null);
  let seenWheel = false; try { seenWheel = localStorage.getItem('lsl-wheel') === '1'; } catch (er) {} if (!seenWheel && !A.practice && CTL !== 'pull') U.tip('Roll back to set your backswing');
  // players who already know the game are told once that the trackball feel changed (2x by default since Dec 8) and where to change it
  { let told = true; try { told = localStorage.getItem('lsl-tbs-told') === '1'; localStorage.setItem('lsl-tbs-told', '1'); } catch (er) {} if (!told && seenWheel && !A.practice && TBS !== 1) U.tip('Trackball now ' + TBS + '× sensitive · change on scorecard'); }
  if (!putt && !first && !A.practice) U.shotInfo(`<b>${G.lieName(G.holeOf(A.s), A.s.balls[A.s.turn].lie) || ''}</b> · ◀ ▶ to turn`);
  SFX.wind(G.windFor(A.s, A.s.shotNo).mph);
}
/* SCORES (Dec 25 2026, Steve, playing Rick: "I don't see our score"): everyone's score is always on screen in a game with 2 or more players, on
   your shot, while waiting and while a shot plays. Big = to par over the finished holes, small = strokes on this hole. More than two players:
   you and the best of the others, then how many more. Tap = the full scorecard (also while waiting). */
const scoreEl = document.createElement('button'); scoreEl.id = 'liveScore'; scoreEl.className = 'panel tap'; scoreEl.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);height:50px;max-width:min(300px,calc(100vw - 172px));padding:4px 10px;border-radius:12px;color:#fff;display:none;z-index:5;gap:12px;align-items:center;justify-content:center;font-weight:800;line-height:1.15;box-sizing:border-box;'; U.root.appendChild(scoreEl);
scoreEl.onclick = e => { e.stopPropagation(); if (A.mode === 'aim') return U.el.scoreBtn.onclick(); if (A.mode === 'wait' && A.online) { SFX.click(); U.card(A.s); } };
let _scS = null, _scM = ''; const looksChanged = () => { _scS = null; if (A.s && A.s.players[A.s.turn]) { if (A.mode === 'title') dress(-1); else if (['aim', 'wait', 'handoff'].includes(A.mode)) dress(A.s.turn); if (A.mode === 'aim') refreshAim(true); } warmLooks(); };
function scoreShow() {
  const s = A.s, on = !!s && !A.practice && s.players.length > 1 && !s.over && ['aim', 'swing', 'downswing', 'flight', 'settle', 'drop', 'wait'].includes(A.mode), m = on ? (A.mode === 'wait' ? 'up' : 'on') + (A.online ? A.online.seat : 'p') : '';
  if (m !== _scM) { scoreEl.style.display = on ? 'flex' : 'none'; if (on) scoreEl.style.maxWidth = A.mode === 'wait' ? 'min(340px,calc(100vw - 20px))' : 'min(300px,calc(100vw - 172px))'; if (on) scoreEl.style.bottom = 'calc(' + (A.mode === 'wait' ? 76 : 24) + 'px + env(safe-area-inset-bottom))'; }
  if (!on || (s === _scS && m === _scM)) { _scM = m; return; } _scS = s; _scM = m;
  const st = G.standings(s), me = A.online ? A.online.seat : s.turn, two = s.players.length === 2 ? [0, 1] : [me, (st.find(x => x.p !== me) || st[0]).p], esc = t => String(t).replace(/[<>&"]/g, ''), tp = v => v === 0 ? 'E' : v > 0 ? '+' + v : '−' + -v;
  const first = p => { const w = String(s.players[p].name).trim().split(/\s+/), f = w[0] || ''; return w[1] && s.players.some((x, i) => i !== p && String(x.name).trim().split(/\s+/)[0].toLowerCase() === f.toLowerCase()) ? f + ' ' + w[1][0] : f; }; // first names: whole words, never cut off
  scoreEl.innerHTML = two.map(p => { const t = st.find(x => x.p === p), b = s.balls[p], n = b ? b.strokes : 0;
    return `<span data-p="${p}" style="flex:0 0 auto;text-align:center"><span style="display:flex;align-items:center;gap:5px;font-size:14px;justify-content:center">${ava(lookOf(p), s.players[p].color, 22, 9)}<span style="white-space:nowrap">${esc(first(p))}</span><b style="color:#ffcf3f;font-size:18px;flex:none">${tp(t.toPar)}</b></span><small style="display:block;font-size:10px;color:#cfe3c7;font-weight:700;white-space:nowrap">${b && b.done ? 'in with ' + n : n + ' this hole'}</small></span>`; }).join('') + (s.players.length > 2 ? `<small style="flex:none;font-size:11px;color:#cfe3c7">+${s.players.length - 2}</small>` : '');
}
// SCORECARD in the top right corner (Dec 28 2026, Steve: "Add score card to right top. Make it hidable"): hole by hole, everyone, as many holes as fit. The x hides it
// (kept on this phone), the small SCORES tab brings it back, a touch on the card opens the full one. Beside the wind on wide screens, above it on phones, under the wait bar while waiting.
const mini = document.createElement('div'); mini.id = 'miniCard'; mini.className = 'panel tap'; mini.style.display = 'none'; U.root.appendChild(mini);
let miniKey = '', miniS = null, miniOff = false; try { miniOff = localStorage.getItem('lsl-mini') === '0'; } catch (e) {}
mini.addEventListener('click', e => { e.stopPropagation(); SFX.click(); const hide = !!e.target.closest('#miniHide'); if (hide || miniOff) { miniOff = hide; try { localStorage.setItem('lsl-mini', hide ? '0' : '1'); } catch (er) {} miniKey = ''; miniShow(); return; }
  if (A.mode === 'swing' && !sw) resetSwing(); if (A.mode === 'aim') U.el.scoreBtn.onclick(); else if (A.mode === 'wait' && A.online) U.card(A.s); });
function miniShow() {
  const s = A.s, on = !!s && !A.practice && !s.over && ['aim', 'swing', 'downswing', 'flight', 'settle', 'drop', 'wait'].includes(A.mode), hud = on && !U.hud.classList.contains('hide'), W = innerWidth, key = on ? [A.mode === 'wait', hud, W, innerHeight, miniOff].join() : '';
  if (key === miniKey && (s === miniS || !on)) return; miniKey = key; miniS = s; const root = document.documentElement.style;
  if (!on) { mini.style.display = 'none'; root.setProperty('--sc', '0px'); return; }
  const box = id => { const e = document.getElementById(id), r = e && e.offsetParent !== null ? e.getBoundingClientRect() : null; return r && r.width ? r : null; }, hc = hud ? box('holeCard') : null, wind = hud && s.cid !== 'putt' ? 84 : 0, wide = W >= 700, wb = A.mode === 'wait' ? box('waitBar') : null;
  const tight = miniOff && hud && wind && W - 94 - (hc ? hc.right : 0) < 72, right = hud && wind && !tight && (wide || miniOff) ? 10 + wind + (miniOff ? 0 : 16) : 10, top = wb && wb.right > W - (miniOff ? 90 : 320) ? Math.round(wb.bottom + 8) : 10, room = W - right - (hc ? hc.right + 8 : 10);
  mini.style.right = right + 'px'; mini.style.top = top + 'px'; mini.style.display = 'block'; mini.classList.toggle('off', miniOff);
  if (miniOff) { mini.innerHTML = '<button id="miniOpen">SCORES</button>'; root.setProperty('--sc', tight ? '42px' : '0px'); return; }
  const n = s.holes.length, cols = Math.max(1, Math.min(9, n, Math.floor((room - 92) / 22))), h = s.h, a = cols === 9 ? Math.min(Math.floor(h / 9) * 9, n - 9) : Math.max(0, Math.min(n - cols, h - cols + 1)), hs = Array.from({ length: cols }, (_, k) => a + k), par = k => G.hole(s.holes[k], s.cid).par;
  const st = G.standings(s), me = A.online ? A.online.seat : s.turn, all = s.players.map((_, p) => p), max = hud && !wide && innerHeight < 640 ? 2 : 4, who = all.length <= max ? all : [me, ...st.map(t => t.p).filter(p => p !== me)].slice(0, max), esc = t => String(t).replace(/[<>&"]/g, ''), tp = v => v === 0 ? 'E' : v > 0 ? '+' + v : '\u2212' + -v;
  const cell = (p, k) => { const v = s.scores[p][k], c = k === h ? ' now' : ''; if (v == null) { const b = s.balls[p]; return `<td class="part${c}">${k === h && b && b.strokes ? b.strokes : '\u00b7'}</td>`; } const d = v - par(k); return `<td class="${c}"><i class="${d < -1 ? 'eag' : d < 0 ? 'bir' : d > 1 ? 'dbl' : d > 0 ? 'bog' : ''}">${v}</i></td>`; };
  mini.innerHTML = `<table><tr class="hd"><th class="nm">HOLE</th>${hs.map(k => `<th class="${k === h ? 'now' : ''}">${k + 1}</th>`).join('')}<th class="tot"><button id="miniHide" aria-label="Hide the scorecard">&#10005;</button></th></tr>` + (cols > 4 ? `<tr class="pr"><td class="nm">PAR</td>${hs.map(k => `<td class="${k === h ? 'now' : ''}">${par(k)}</td>`).join('')}<td></td></tr>` : '') +
    who.map(p => `<tr data-p="${p}"><td class="nm"><span class="dot" style="background:${s.players[p].color}"></span>${esc(String(s.players[p].name).trim().split(/\s+/)[0])}</td>${hs.map(k => cell(p, k)).join('')}<td class="tot">${tp(st.find(t => t.p === p).toPar)}</td></tr>`).join('') + '</table>' + (all.length > max ? `<small>+${all.length - max} more</small>` : ''); mini.classList.toggle('tiny', cols < 2);
  root.setProperty('--sc', hud && !wide && wind ? Math.ceil(mini.getBoundingClientRect().height) + 8 + 'px' : '0px');
}
function resume() { if (A.online && A.mode === 'wait') return; // the card was opened while waiting: just close it
  U.hud.classList.remove('hide'); A.mode = 'aim'; }
// prediction: aim marker + arc for the current club at full power (or the putt line)
function refreshAim(force) {
  const s = A.s, b = ballPos(), putt = A.club === 'PT';
  placeGolfer(A.aim); golfer.setClub(A.club);
  U.putting(putt);
  const d = G.distToPin(s, s.turn);
  if (putt) {
    const sc = puttSc(), dr = H().kind === 'putt' ? G.puttRemain(H(), b.x, b.y) : d; world.showShape(null);
    // the line with break: where this aim goes at a sensible pace (finishing ~0.4 m past the cup on the flat)
    // if that pace would spin off the edge of the cup, show a softer one that drops (the line used to jump sideways out of the hole)
    const at = past => G.predict(s, { club: 'PT', aim: A.aim, power: Math.min(1, (H().kind === 'putt' ? Math.min(dr, d + 6) + past : G.puttNeed(H(), b.x, b.y, past)) / sc), path: 0 }); let pp = at(0.4); if (pp.out !== 'cup' && (pp.events || []).some(e => e.type === 'lipout')) for (const past of [0.2, 0.05, 0.6]) { const q = at(past); if (q.out === 'cup') { pp = q; break; } } AP.putt(pp.samples);
    U.setClub('PT', Math.round(sc * G.FT), 'normal');
    const h = H(); let lat = 0; const ca = Math.cos(A.aim), sa = Math.sin(A.aim); for (let k = 1; k <= 6; k++) { const t = Math.min(d, 12) * k / 6, gr = G.gradAt(h, b.x + sa * t, b.y + ca * t); lat += gr[0] * ca - gr[1] * sa; }
    U.setHud(s, { putt: true, elev: G.heightAt(h, h.pin.x, h.pin.y) - b.z, brk: Math.abs(lat / 6) < 0.004 ? 'Straight' : lat > 0 ? 'Breaks left' : 'Breaks right' });
  } else {
    const pr = G.predict(s, { club: A.club, aim: A.aim, power: 1, path: 0, type: A.type, spin: A.spin, coarse: true }); setSpinBtn();
    AP.shot(pr.samples); A.pred = pr;
    U.setClub(A.club, Math.round((pr.carry || 0) * G.YD), A.type); U.setHud(s);
  }
  const w = G.windFor(s, s.shotNo); U.setWind(w, A.aim); windReadout(w, A.aim); setSpinBtn();
}
// wind: big number + arrow relative to the shot (up = helping), plus plain words
function windReadout(w, aim) {
  const along = w.x * Math.sin(aim) + w.y * Math.cos(aim), cross = w.x * Math.cos(aim) - w.y * Math.sin(aim), mph = Math.round(w.mph);
  const words = mph < 2 ? 'CALM' : (Math.abs(along) > Math.abs(cross) * 0.6 ? (along > 0 ? 'HELP ' : 'INTO ') : '') + (Math.abs(cross) > 1 ? (cross > 0 ? '→' : '←') : '');
  const t = document.getElementById('windTxt'), ar = document.getElementById('windArrow');
  if (t) t.innerHTML = '<span style="font-size:22px;line-height:1">' + mph + '</span><span style="font-size:10px"> MPH</span><small style="font-size:9px;letter-spacing:.5px">' + words + '</small>';
  if (ar) { ar.style.transform += ' scale(1.3)'; ar.style.filter = mph >= 10 ? 'hue-rotate(-35deg) saturate(1.6)' : ''; }
}
// putting course: a camera behind and above the ball that frames the whole hole (play surface + banks) in the part of the screen
// above the trackball, looking mostly toward the green (a quarter toward the aim so turning still turns the view a little)
const _fc = new THREE.PerspectiveCamera();
function holeExtent(h) { if (h._ext) return h._ext; const pts = [], bw = h.bankW || 0.8;
  [h.def.route].concat(h.def.pads || []).forEach(l => l.forEach(p => { const w = p[2] + bw; pts.push([p[0] - w, p[1]], [p[0] + w, p[1]], [p[0], p[1] - w], [p[0], p[1] + w]); }));
  (h.def.areas || []).forEach(a => { for (let k = 0; k < 12; k++) { const t = k / 12 * 6.283, u = Math.cos(t) * (a[2] + bw), v = Math.sin(t) * (a[3] + bw), c = Math.cos(a[4] || 0), sn = Math.sin(a[4] || 0); pts.push([a[0] + u * c - v * sn, a[1] + u * sn + v * c]); } });
  return (h._ext = pts.map(p => V3(p[0], p[1], G.heightAt(h, p[0], p[1]) + 0.2))); }
// o.short: frame just the ball, the cup and the line between them (a follow-up putt), looking along the aim, from higher up
const _tr = new THREE.Raycaster();
// round 13 (main course): line of sight over the drawn height field — sampled, no raycast against the big terrain mesh (cheap every frame)
/* round 12b: trees in the camera clearance rule. treeAt: the tree whose canopy ellipsoid (or the column round its trunk), padded by pad
   metres, holds the point (engine x, y, z), or null. canopyClear: moves a camera position out of every padded canopy, sideways or over the
   top, whichever is the shorter move (the billboard canopies would otherwise fill the screen). */
function treeAt(px, py, pz, pad) { const h = H(); if (!h || !h.trees || !h.grid) return null; const cell = h.grid[Math.floor(px / 10) + ',' + Math.floor(py / 10)]; if (!cell) return null;
  for (let i = 0; i < cell.length; i++) { const t = h.trees[cell[i]], dx = px - t.x, dy = py - t.y, hd = Math.hypot(dx, dy); if (hd > t.R + pad) continue; const gz = G.heightAt(h, t.x, t.y), rz = pz - gz, eu = hd / (t.R + pad), ez = (rz - t.cz) / (t.Rz + pad);
    if (eu * eu + ez * ez < 1 || (hd < t.trunkR + pad && rz < t.base + 0.5 && rz > -1)) return { t, dx, dy, hd, rz }; } return null; }
function canopyClear(p, pad) { pad = pad == null ? 1.0 : pad;
  for (let it = 0; it < 4; it++) { const c = treeAt(p.x, -p.z, p.y, pad); if (!c) return; const t = c.t, Rh = t.R + pad, Rv = t.Rz + pad, ez = (c.rz - t.cz) / Rv;
    const side = Math.max(Math.abs(ez) < 1 ? Rh * Math.sqrt(1 - ez * ez) : 0, c.rz < t.base + 0.5 ? t.trunkR + pad : 0) - c.hd + 0.05, up = t.cz + Rv * Math.sqrt(Math.max(0, 1 - (c.hd / Rh) * (c.hd / Rh))) + 0.05 - c.rz;
    if (side <= up) { const ux = c.hd > 1e-3 ? c.dx / c.hd : 1, uy = c.hd > 1e-3 ? c.dy / c.hd : 0; p.x += ux * side; p.z -= uy * side; } else p.y += up; } }
function losClear(from, to) { const L = from.distanceTo(to), n = Math.min(80, Math.ceil(L / 0.3)); for (let k = 1; k < n; k++) { const t = k / n; if (L * (1 - t) < 0.2) break; const x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t, y = from.y + (to.y - from.y) * t; if (y < world.drawnH(x, -z) + 0.05) return false; } return true; }
function terrainBlocks(from, to) { if (!world.terrain) return false; const dir = to.clone().sub(from), L = dir.length(); dir.normalize(); _tr.set(from, dir); _tr.near = 0.05; _tr.far = Math.max(0.01, L - 0.08); return _tr.intersectObject(world.terrain, false).length > 0; }
function puttFrame(bp, d, o) {
  o = o || {}; const h = H(), fa = h.def.frameAt || h.green.c, gc = V3(fa[0], fa[1], h.gElev) /* frameAt: where the whole-hole view faces (Long Loop's green sits beside the tee) */, dd = d.clone(); dd.y = 0; dd.normalize();
  let f, pts;
  if (o.short) { const pin = V3(h.pin.x, h.pin.y, G.heightAt(h, h.pin.x, h.pin.y)), r = new THREE.Vector3().crossVectors(dd, UP), far = pin.clone().addScaledVector(dd, 1.6);
    f = dd.clone(); pts = [bp, pin, far, bp.clone().addScaledVector(dd, -1.2), bp.clone().addScaledVector(r, 2), bp.clone().addScaledVector(r, -2), pin.clone().addScaledVector(r, 2), pin.clone().addScaledVector(r, -2)]; } // roomy, like the READ view: the ball, its line and the cup with the turf round them
  else { f = gc.clone().sub(bp); f.y = 0; if (f.lengthSq() < 0.01) f.copy(dd); f.normalize(); f.lerp(dd, 0.25).normalize(); pts = holeExtent(h).concat([bp]); }
  const c = new THREE.Vector3(); pts.forEach(p => c.add(p)); c.multiplyScalar(1 / pts.length);
  _fc.fov = camera.fov; _fc.aspect = camera.aspect; _fc.near = 0.05; _fc.far = 500; _fc.updateProjectionMatrix();
  const Y0 = -0.32, Y1 = 0.86, X = 0.9;
  // pitch steepens until neither the banks nor the ground stand between the camera and the ball (look from above, not from beside)
  for (let pitch = o.short ? 1.1 : 0.88; ; pitch += 0.08) {
    let shift = 0, best = null, done = false;
    for (let dist = 2.5; dist < 80 && !done; dist *= 1.06) {
      for (let it = 0; it < 4; it++) {
        const look = c.clone().addScaledVector(f, shift); _fc.position.copy(look).addScaledVector(f, -dist * Math.cos(pitch)).add(new THREE.Vector3(0, dist * Math.sin(pitch), 0)); _fc.lookAt(look); _fc.updateMatrixWorld();
        let x0 = 9, x1 = -9, y0 = 9, y1 = -9; pts.forEach(p => { const q = p.clone().project(_fc); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); });
        best = { pos: _fc.position.clone(), look };
        if (x1 - x0 <= 2 * X && y1 - y0 <= Y1 - Y0 && x0 >= -0.97 && x1 <= 0.97) { const mid = (y0 + y1) / 2, want = (Y0 + Y1) / 2; if (Math.abs(mid - want) < 0.03) { done = true; break; } shift += (mid - want) * dist * 0.35; }
        else break;
      }
    }
    const ground = world.hAt ? world.hAt(best.pos.x, -best.pos.z) : 0;
    if (pitch > 1.45 || (best.pos.y > ground + 0.8 && !terrainBlocks(best.pos, bp.clone().add(new THREE.Vector3(0, 0.03, 0))))) return best;
  }
}
// round 13 (main course): tilt the aim camera down just enough that the ball sits at least 64 px above the trackball pad (on short
// screens like 360x640 the pad and the one-line tip used to cover the ball and the golfer's feet). Pad top cached until a resize.
let _padTop = null; window.addEventListener('resize', () => { _padTop = null; });
function frameBall(bp) {
  if (_padTop == null) { const r = U.el.pad.getBoundingClientRect(); if (!r.height) return; _padTop = r.top; }
  const ndcT = 1 - 2 * (_padTop - 64) / window.innerHeight; _fc.fov = camera.fov; _fc.aspect = camera.aspect; _fc.near = 0.05; _fc.far = 500; _fc.updateProjectionMatrix(); _fc.position.copy(cam.tPos);
  const proj = off => { _fc.lookAt(cam.tLook.x, cam.tLook.y - off, cam.tLook.z); _fc.updateMatrixWorld(); return bp.clone().project(_fc).y; };
  if (proj(0) >= ndcT) return; let lo = 0, hi = 10; if (proj(hi) < ndcT) { cam.tLook.y -= hi; return; } for (let k = 0; k < 16; k++) { const m = (lo + hi) / 2; if (proj(m) < ndcT) lo = m; else hi = m; } cam.tLook.y -= hi;
}
/* WATCH CAMERA (Dec 13 2026, Steve's iPad screenshot "Fix. These are the views" while "Waiting for Vixs"): the waiting player got the
   shooter's own address camera, pushed down to clear a swing pad they don't have — golfer's head under the banner, half the screen grass.
   Watching now gets its own view: higher and further back, a little to the side, the whole golfer in the lower half of the screen and
   the target (fairway ahead, or the cup when on or near the green) in the upper half, clear of the banner. */
function watchCam() {
  const b = ballPos(), d = aimDir(A.aim), r = new THREE.Vector3().crossVectors(d, UP), bp = V3(b.x, b.y, b.z), h = H(),
    pin = V3(h.pin.x, h.pin.y, G.heightAt(h, h.pin.x, h.pin.y)), D = bp.distanceTo(pin), putt = A.club === 'PT' || h.kind === 'putt';
  if (putt) { const n = Math.min(D, 18); cam.tPos.copy(bp).addScaledVector(d, -(4.2 + n * 0.35)).addScaledVector(r, 1.1 * Math.min(1, camera.aspect)).add(new THREE.Vector3(0, 2.6 + n * 0.22, 0)); cam.tLook.copy(bp).lerp(pin, 0.55).add(new THREE.Vector3(0, -0.2, 0)); }
  else { const n = Math.min(D, 260); cam.tPos.copy(bp).addScaledVector(d, -(8.5 + n * 0.012)).addScaledVector(r, 1.6 * Math.min(1, camera.aspect * 0.8)).add(new THREE.Vector3(0, 3.4 + n * 0.006, 0)); /* side step shrinks on a tall phone so the golfer stays in frame */ cam.tLook.copy(bp).addScaledVector(d, Math.min(D * 0.55, 70) + 6).add(new THREE.Vector3(0, 0.4, 0)); }
  if (world.terrain) { const tg = bp.clone().add(new THREE.Vector3(0, 0.9, 0)); for (let k = 0; k < 30 && !losClear(cam.tPos, tg); k++) cam.tPos.y += 0.25; }
  if (world.hAt) { const gz = world.hAt(cam.tPos.x, -cam.tPos.z); if (cam.tPos.y < gz + 1.5) cam.tPos.y = gz + 1.5; }
  canopyClear(cam.tPos, 1.0); cam.k = cam.kl = 3; snap(); world.focus = bp;
  AP.hide(); world.marker.visible = false; world.arc.visible = false; world.showShape(null); // the watcher never sees the shooter's aim line
}
function setAimCam(cut) {
  const b = ballPos(), d = aimDir(A.aim), r = new THREE.Vector3().crossVectors(d, UP), bp = V3(b.x, b.y, b.z), putt = A.club === 'PT';
  if (putt && A.read) { // green read: high over the line
    const h = H(), pin = V3(h.pin.x, h.pin.y, G.heightAt(h, h.pin.x, h.pin.y)), mid = bp.clone().lerp(pin, 0.5), dist = bp.distanceTo(pin);
    cam.tPos.copy(mid).addScaledVector(d, -(dist * 0.35 + 3)).add(new THREE.Vector3(0, dist * 0.9 + 6, 0)); cam.tLook.copy(mid); cam.k = 3;
  } else if (putt && H().kind === 'putt') { const hh = H(), tg = G.puttTarget(hh, b.x, b.y), first = A.s.balls[A.s.turn].strokes === 0, fr = puttFrame(bp, d, { short: Math.hypot(hh.pin.x - b.x, hh.pin.y - b.y) <= 2.2 || (!first && tg.x === hh.pin.x && tg.y === hh.pin.y) }); cam.tPos.copy(fr.pos); cam.tLook.copy(fr.look); cam.k = 4; A.frame = fr; } // putting course: always from above — the whole hole from the tee (or round a corner), else the ball, its line and the cup (round 11)
  else if (putt) { const h = H(), dist = Math.hypot(h.pin.x - b.x, h.pin.y - b.y), kk = 1; cam.tPos.copy(bp).addScaledVector(d, -3.4 - Math.min(dist, 20) * 0.1 * kk).addScaledVector(r, -0.15).add(new THREE.Vector3(0, 1.15 + Math.min(dist, 20) * 0.05 * kk, 0)); cam.tLook.copy(bp).addScaledVector(d, Math.min(dist, 14) * 0.9 + 0.8).add(new THREE.Vector3(0, -0.35, 0)); cam.k = 5; } // low behind the ball, cup in view
  else { const carry = A.pred ? A.pred.carry : 150; cam.tPos.copy(bp).addScaledVector(d, -6.1).addScaledVector(r, 0.2).add(new THREE.Vector3(0, 2.1, 0)); /* round 12b: a touch higher (1.85 -> 2.1 m) */ cam.tLook.copy(bp).addScaledVector(d, 5).addScaledVector(r, 0.2).add(new THREE.Vector3(0, 0.15, 0)); cam.k = 6; }
  if (!putt && H().kind !== 'putt' && world.terrain) { // round 12: in a bunker look down into the bowl, and never let a lip or bank hide the ball at address
    const lie = A.s.balls[A.s.turn].lie; if (lie === 'sand' || lie === 'plugged') { cam.tPos.y += 0.5; cam.tPos.addScaledVector(d, 0.6); cam.tLook.y -= 1.05; } // higher, closer, tilted down: the ball sits well clear of the HUD
    const tg = bp.clone().add(new THREE.Vector3(0, 0.05, 0)); for (let k = 0; k < 25 && !losClear(cam.tPos, tg); k++) cam.tPos.y += 0.2; }
  if (H().kind !== 'putt' && !(putt && A.read)) frameBall(bp.clone().add(new THREE.Vector3(0, 0.04, 0))); // round 13: the ball clear of the pad and the tip line, on any screen
  cam.kl = cam.k; if (cut) snap();
  world.focus = bp;
}

// ------------------------------------------------------------------ input: trackball pad + course drag + turn buttons
// Trackball: roll the ball BACK (down) for the backswing, then roll it FORWARD (up) to hit. Every coalesced pointer sample is
// recorded with its time; the move handler does no layout or rendering work (the golfer, the ball graphic and the preview are
// updated in the frame loop). Power = peak forward speed over a 50 ms window x how far back you rolled. Shape = the angle of
// the forward roll against the back roll: forward to the right of the back line = fade/slice, to the left = draw/hook.
const pad = U.el.pad; let sw = null, drag = null, padR = 84;
const R = () => padR;
const TB = { ux: 0, uy: 0, vx: 0, vy: 0, bx: 0, by: 0 }; // ball-surface roll (px) with momentum after release
pad.style.touchAction = 'none';
function evTime(c) { return A.manual ? nowMs() : (c.timeStamp || performance.now()); }
// Two steps, like an arcade trackball: (1) roll BACK in one of three zones (back-left / straight / back-right); lifting the
// thumb LOCKS that backswing (zone + how far back) with the golfer holding at the top; (2) roll FORWARD in one of three zones;
// forward speed = power. Back zone x forward zone = nine shapes (Golf.zoneShot). One continuous back-then-forward drag works too.
// RESET (shown only while a backswing is locked) cancels it.
// Trackball sensitivity: how much the thumb's roll counts. 2 (the default since Dec 8, Steve: "double the trackball sensitivity") =
// half the roll back and half the flick speed for the same shot; 1 = the original feel. Kept on this device ('lsl-tbs'), changed
// from the scorecard. The few-px dead zones below stay the same size at any setting.
// Controls (Dec 15 2026, Steve: "Add the same golf game but option for these controls ... Pull ball for power"): 'ball' = the trackball
// (roll back, roll forward, nine zone shapes); 'pull' = PULL & RELEASE: pull the ball down for power, let go while the sweeping needle is in the
// green (see PULL & RELEASE below). Kept on this phone ('lsl-ctl').
let CTL = 'ball'; try { if (localStorage.getItem('lsl-ctl') === 'pull') CTL = 'pull'; } catch (er) {}
function cycleCtl() { CTL = CTL === 'ball' ? 'pull' : 'ball'; try { localStorage.setItem('lsl-ctl', CTL); } catch (er) {} applyCtl(); return CTL; }
const TB_STEPS = [1, 1.5, 2, 3]; let TBS = 2; try { const v = +localStorage.getItem('lsl-tbs'); if (TB_STEPS.indexOf(v) >= 0) TBS = v; } catch (er) {}
function cycleTBS() { TBS = TB_STEPS[(TB_STEPS.indexOf(TBS) + 1) % TB_STEPS.length]; try { localStorage.setItem('lsl-tbs', String(TBS)); } catch (er) {} return TBS; }
const minBack = () => Math.min(0.2, (A.club === 'PT' ? 0.02 : 0.05) * TBS);
const BACK_K = 0.85; // full backswing = 0.85 x pad radius / TBS (~71 px at 390 wide at 1x, ~36 px at 2x), saturating. Zones: Golf.zoneOf / backZone / fwdZone (round 12b: 13 deg side zones, 22 on putts)
let _safeB = null; function safeBottom() { if (_safeB == null) { const d = document.createElement('div'); d.style.cssText = 'position:fixed;bottom:0;height:env(safe-area-inset-bottom);visibility:hidden'; document.body.appendChild(d); _safeB = d.getBoundingClientRect().height || 0; d.remove(); } return _safeB; }
pad.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
pad.addEventListener('touchmove', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
pad.style.webkitTouchCallout = 'none'; pad.style.webkitUserSelect = 'none'; pad.style.userSelect = 'none';
function zoneOf(dx, dy, putt) { return G.zoneOf(dx, dy, putt == null ? A.club === 'PT' : putt); }
function zoneTick(old, now) { if (old !== now) haptic(6); } // round 12b: a light tick when the thumb crosses into another zone
function padDown(e) {
  SFX.unlock();
  const locked = CTL !== 'pull' && A.lockBS && A.mode === 'swing' && !sw;
  if (A.mode !== 'aim' && !locked) return; e.preventDefault();
  // edge guard: a stroke starting in the bottom system-gesture band or near the top edge is ignored (iOS home bar / notification shade)
  if (e.clientY > window.innerHeight - 110 - safeBottom() || e.clientY < 60) return;
  try { pad.setPointerCapture(e.pointerId); } catch (er) {}
  padR = pad.getBoundingClientRect().width / 2; // one layout read, on touch-down only
  const t = evTime(e), P0 = { x: e.clientX, y: e.clientY, t };
  if (locked) { const L = A.lockBS; sw = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, pts: [P0], phase: 'fwd', locked: true, maxBack: L.maxBack, back: L.maxBack, bz: L.bz, ba: L.ba, fz: null, low: P0, fwd: P0, peak: 0, moved: 0 }; U.tip(null); return; }
  sw = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, pts: [P0], bpts: [P0], phase: 'back', maxBack: 0, back: 0, bz: 0, fz: null, low: P0, fwd: null, peak: 0, moved: 0, pull: CTL === 'pull', left: (A.sweepN = (A.sweepN || 0) + (CTL === 'pull' ? 1 : 0)) % 2 === 0 };
  if (sw.pull) ARC.show(true, null);
  A.mode = 'swing'; A.gU = golfer.u || 0; U.tip(null); U.shotInfo(null); SFX.swingBack(); // (Dec 8 2026: start from where he stands; the last swing's value made him jump toward his previous backswing)
}
function winVel(t) { // px/ms over the last ~50 ms of samples (not just the last two)
  const P = sw.pts, cur = P[P.length - 1]; let j = P.length - 2; while (j > 0 && cur.t - P[j - 1].t <= 50) j--;
  if (j < 0) return { v: 0, x: 0, y: 0 }; const o = P[j], dt = Math.max(8, j === P.length - 2 ? Math.min(34, cur.t - o.t) : cur.t - o.t), /* after a pause the move began at most a frame before this sample */ dx = cur.x - o.x, dy = cur.y - o.y; return { v: Math.hypot(dx, dy) / dt, x: dx, y: dy };
}
// Dec 25 2026 (Steve: "look for issues. My swing also"): did the thumb really roll forward? A slip of a few px at the top of the backswing used to
// fire a 25% shot (after 320 ms, or on lifting). Now it takes a roll of a fifth of the ball's radius, or a quick flick.
const meant = up => up >= R() * 0.2 || sw.peak >= 0.35 * R() * 0.0115 / TBS;
function padSample(x, y, t) {
  TB.ux += x - sw.x; TB.uy += y - sw.y; sw.x = x; sw.y = y;
  sw.pts.push({ x, y, t }); while (sw.pts.length > 3 && t - sw.pts[0].t > 160) sw.pts.shift();
  const r = R();
  if (sw.pull) { pullSample(x, y, t, r); return; }
  if (sw.phase === 'back') { padBack(x, y, t, r); return; }
  padFwd(x, y, t, r);
}
function padBack(x, y, t, r) {
    sw.back = clamp((y - sw.y0) * TBS / (r * BACK_K), 0, 1); if (sw.back > sw.maxBack) sw.maxBack = sw.back;
    if (!A.shortTip && y > window.innerHeight - 150 - safeBottom()) { A.shortTip = true; let seen = false; try { seen = localStorage.getItem('lsl-short') === '1'; localStorage.setItem('lsl-short', '1'); } catch (er) {} if (!seen) U.tip('Short rolls work — keep your thumb on the ball'); }
    if (sw.bpts.length < 400) sw.bpts.push({ x, y }); if (y >= sw.low.y) sw.low = { x, y, t };
    { const nb = G.backZone(sw.bpts, A.club === 'PT'); zoneTick(sw.bz, nb); sw.bz = nb; sw.ba = G.backAngle(sw.bpts); } // round 12b: the dominant direction of the back roll, live
    if (sw.low.y - y > 8 && sw.maxBack > minBack()) { sw.phase = 'fwd'; sw.fwd = sw.low; }
}
function padFwd(x, y, t, r) {
  // forward: the start point follows the thumb down until it begins to roll up (a locked forward stroke may start anywhere)
  if (sw.locked && sw.moved < 6) { if (y >= sw.fwd.y) { sw.fwd = { x, y, t }; } sw.moved = Math.max(0, sw.fwd.y - y); if (sw.moved < 6) return; }
  { const pv = sw.pts[sw.pts.length - 2]; if (pv && t - pv.t > 120 && !meant(sw.fwd.y - pv.y)) { sw.fwd = { x: pv.x, y: pv.y, t: t - 16 }; sw.peak = 0; } } // slipped up, waited, now rolls: the roll starts here
  const w = winVel(t); if (w.v > sw.peak) sw.peak = w.v;
  { const nf = G.fwdZone(x - sw.fwd.x, y - sw.fwd.y, w.x, w.y, A.club === 'PT'); if (sw.fz != null) zoneTick(sw.fz, nf); sw.fz = nf; sw.wv = w; sw.fa = G.fwdAngle(x - sw.fwd.x, y - sw.fwd.y, w.x, w.y); } // round 12b: the forward zone, live
  const up = sw.fwd.y - y;
  if (!sw.locked && up < -2 && !meant(0)) { sw.phase = 'back'; sw.fz = null; sw.peak = 0; padBack(x, y, t, r); return; } // rolled back down past the top: still the backswing
  if (up >= r * 0.4 || (t - sw.fwd.t > 320 && meant(up))) fire();
  else if (t - sw.fwd.t > 320) { sw.fwd = { x, y, t }; sw.peak = 0; } // power is speed over a short roll; the rest of the flick is ignored
}
function padMove(e) {
  if (!sw || e.pointerId !== sw.id) return;
  const list = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
  if (list && list.length) { for (const c of list) { if (!sw) break; padSample(c.clientX, c.clientY, evTime(c)); } } else padSample(e.clientX, e.clientY, evTime(e));
}
function padUp(e) {
  if (!sw || e.pointerId !== sw.id) return;
  const cut = e.type === 'pointercancel'; // the phone took the touch away (a call, a swipe from the edge, an alert): never a shot
  if (cut && sw.pull) { sw = null; resetSwing(); return; }
  if (sw.pull) { const soft = LONG(A.club) && sw.back < 0.2; if (sw.armT && sw.back >= minBack() && !soft) { firePull(evTime(e)); return; } sw = null; resetSwing(); U.tip(soft ? 'Pull the ball down further to hit this club' : 'Pull the ball down, then let go when the needle is in the green'); return; }
  if (!cut && sw.phase === 'fwd' && (!sw.locked || sw.moved >= 6) && meant(sw.fwd.y - sw.y)) { fire(); return; }
  if (sw.locked) { sw = null; return; } // touched without rolling forward: the backswing stays set
  if (sw.maxBack > minBack()) { lockBackswing(sw.maxBack, sw.bz); A.lockBS.ba = sw.ba; sw = null; return; }
  sw = null; resetSwing(); U.tip('Roll back to set your backswing');
}
// ---- PULL & RELEASE (Dec 15 2026, Steve: "Pull ball for power" · "The meter goes back and forth and you let the ball go at the exact
// time for the direction"): pull the ball down for power; once pulled, the needle sweeps back and forth across the arc; let go of the ball
// to hit — where the needle is when you let go sets the line (green middle = straight, yellow = draw/fade, red = hook/slice).
const PULL_K = 1.25; // a full pull = 1.25 x pad radius straight down (~105 px on a phone); further adds nothing
const SWEEP_MS = 1500, SPAN_DEG = 40; // one sweep across and back; the needle reaches +/-40 deg (the ends of the arc)
function needleAt(t) { if (!sw || !sw.armT) return 0; const ph = ((t - sw.armT) / SWEEP_MS + (sw.left ? 0.75 : 0.25)) % 1; return SPAN_DEG * (ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph); } // starts in the middle, heading right, next time left (a quick release used to miss right every time)
function pullSample(x, y, t, r) {
  sw.back = clamp((y - sw.y0) / (r * PULL_K), 0, 1); sw.maxBack = sw.back; sw.last = { x, y, t }; // power is the pull you hold now (ease off to hit softer)
  // Dec 16 2026 (Steve: "Need to be able to move around these blocks with skill"): pull off to the side to curve it, like a slingshot —
  // pull down-RIGHT = it curves LEFT (draw/hook), down-LEFT = curves RIGHT (fade/slice). The flight line shows the bend while you hold.
  sw.side = putt() ? 0 : clamp((x - sw.x0) / (r * 0.85), -1, 1); const sd = Math.abs(sw.side) < 0.12 ? 0 : (sw.side - Math.sign(sw.side) * 0.12) / 0.88; sw.shp = -sd * 1.4;
  pullBall(Math.min(Math.max(0, y - sw.y0), r * PULL_K), clamp(x - sw.x0, -r * 0.85, r * 0.85));
  if (!sw.armT && sw.back > minBack()) { sw.armT = t; haptic(8); }
  if (sw.armT && sw.back < minBack() * 0.5) { sw.armT = 0; ARC.show(true); } // pushed back to the start: no swing (let go there to cancel)
}
function pullBall(px, sx) { U.el.ballTop.style.transform = px || sx ? 'translate(' + (sx || 0).toFixed(1) + 'px,' + (px || 0).toFixed(1) + 'px)' : ''; }
const putt = () => A.club === 'PT';
// the needle's angle at release (deg) -> the shot. Within 3 deg (4 on putts) is pure; past it the curve and start line grow to a full
// hook/slice by ~25 deg; the red ends are worse still (clamped at the engine's limit).
function pullShot(power, dev, putt, shp) {
  shp = shp || 0; const dead = putt ? 4 : 3, a = Math.abs(dev), z = a <= dead ? 0 : Math.sign(dev) * (a - dead), k = clamp(z / (putt ? 30 : 22), -1, 1);
  if (putt) return { power, path: 0, aimOff: k * 0.015, name: z ? (z > 0 ? 'Putt right' : 'Putt left') : 'Putt', grade: a <= dead ? 'PURE' : a < 12 ? 'GOOD' : 'MISSED' };
  const path = clamp(shp + k * 0.95, -1.5, 1.5); // the shape you pulled for, plus the miss from the timing
  return { power, path, aimOff: k * 0.025, name: Math.abs(path) < 0.05 ? 'Straight' : G.pathShape(path), grade: a <= dead ? 'PERFECT' : a < 9 ? 'GOOD' : a < 18 ? 'OFF LINE' : 'BAD MISS' };
}
function firePull(t) {
  const s0 = sw; if (!s0) return; const dev = needleAt(t); sw = null; const putt = A.club === 'PT', power = s0.back; // the pull you're holding when you let go
  const sh = pullShot(power, dev, putt, s0.shp); ARC.needle(dev); ARC.result(sh.grade); pullBall(0);
  U.power(0); world.showShape(null); A.shapeName = sh.name; A.lockBS = null; showLock(false); U.shotInfo('<b>' + sh.name.toUpperCase() + '</b>');
  A.pending = [{ club: A.club, aim: +(A.aim + sh.aimOff).toFixed(6), power: +sh.power.toFixed(4), path: +sh.path.toFixed(4), type: putt ? 'normal' : A.type, spin: putt ? 'none' : (A.spin || 'none') }, power];
}
// the accuracy arc above the ball: red / yellow / green / yellow / red, a marker at dead straight, a needle for the swipe
const ARC = (() => {
  const NS = 'http://www.w3.org/2000/svg', W = 300, cx = 150, cy = 150, R0 = 118, R1 = 92, SPAN = 40, D = Math.PI / 180;
  const box = document.createElement('div'); box.id = 'arcMeter';
  box.style.cssText = 'position:fixed;z-index:30;left:50%;width:330px;margin-left:-165px;height:187px;bottom:calc(var(--padB, 96px) + 150px + env(safe-area-inset-bottom));pointer-events:none;display:none;transition:opacity .25s';
  const pt = (a, r) => [cx + Math.sin(a * D) * r, cy - Math.cos(a * D) * r];
  const band = (a0, a1, r0, r1) => { const A0 = pt(a0, r0), A1 = pt(a1, r0), B1 = pt(a1, r1), B0 = pt(a0, r1); return `M${A0} A${r0} ${r0} 0 0 1 ${A1} L${B1} A${r1} ${r1} 0 0 0 ${B0}Z`; };
  let ticks = ''; for (let a = -SPAN; a <= SPAN; a += 5) { const p0 = pt(a, R1), p1 = pt(a, R1 + (a % 10 ? 9 : 14)); ticks += `<line x1="${p0[0]}" y1="${p0[1]}" x2="${p1[0]}" y2="${p1[1]}" stroke="rgba(255,255,255,.35)" stroke-width="${a ? 1.5 : 3}"/>`; }
  box.innerHTML = `<svg viewBox="0 0 ${W} 170" width="330" height="187"><defs><linearGradient id="arcG" x1="0" x2="1"><stop offset="0" stop-color="#d8321e"/><stop offset=".3" stop-color="#f2c21b"/><stop offset=".45" stop-color="#55d63a"/><stop offset=".55" stop-color="#55d63a"/><stop offset=".7" stop-color="#f2c21b"/><stop offset="1" stop-color="#d8321e"/></linearGradient></defs>
    <path d="${band(-SPAN - 4, SPAN + 4, R0 + 6, R1 - 4)}" fill="rgba(10,20,10,.55)"/><path d="${band(-SPAN, SPAN, R0, R0 - 9)}" fill="url(#arcG)"/><path d="${band(-SPAN, SPAN, R0 - 11, R1)}" fill="rgba(255,255,255,.12)"/>${ticks}
    <path d="M${cx} ${cy - R0 - 16} l-7 -10 h14z" fill="#fff" opacity=".9"/><g id="arcN" style="display:none"><line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - R0 - 2}" stroke="#fff" stroke-width="4" stroke-linecap="round"/><circle cx="${cx}" cy="${cy - R0 + 4}" r="5" fill="#fff"/></g>
    <text id="arcT" x="${cx}" y="${cy - 30}" text-anchor="middle" font-size="22" font-weight="900" font-style="italic" fill="#ffcf3f" stroke="rgba(0,0,0,.6)" stroke-width="3" paint-order="stroke"></text></svg>`;
  document.body.appendChild(box); // on the page, not the HUD, so the verdict stays up while the ball flies (the HUD hides at the swing)
  const N = box.querySelector('#arcN'), T = box.querySelector('#arcT'); let hideT = 0;
  return {
    show(on) { clearTimeout(hideT); box.style.display = on ? 'block' : 'none'; box.style.opacity = 1; N.style.display = 'none'; T.textContent = ''; },
    needle(dev) { N.style.display = ''; const a = clamp(dev, -SPAN, SPAN); N.setAttribute('transform', `rotate(${a.toFixed(1)} ${cx} ${cy})`); },
    result(g) { T.textContent = g; T.setAttribute('fill', g === 'PERFECT' || g === 'PURE' ? '#7dff5a' : g === 'GOOD' ? '#ffcf3f' : '#ff7a5a'); clearTimeout(hideT); hideT = setTimeout(() => { box.style.opacity = 0; hideT = setTimeout(() => { box.style.display = 'none'; }, 260); }, 1500); },
    hide() { clearTimeout(hideT); box.style.display = 'none'; }
  };
})();
function applyCtl() { const pull = CTL === 'pull'; if (U.el.ctlBtn) U.el.ctlBtn.textContent = pull ? '⇄ PULL & RELEASE' : '⇄ TRACKBALL'; Object.keys(WZ).forEach(k => { WZ[k].style.display = pull ? 'none' : ''; }); document.querySelectorAll('#padRing path[fill]').forEach(e => { if (e.getAttribute('fill') !== 'none') e.style.display = pull ? 'none' : ''; }); if (!pull) ARC.hide(); pullBall(0); }
function lockBackswing(maxBack, bz) {
  A.lockBS = { maxBack, bz }; prevKey = ''; showLock(true); SFX.click();
  let seen = false; try { seen = localStorage.getItem('lsl-wheel') === '1'; } catch (er) {}
  if (!seen || A.practice) U.tip('Now roll forward to hit');
  previewLocked();
}
function resetSwing() { A.pending = null; if (CTL === 'pull') { ARC.hide(); pullBall(0); } A.lockBS = null; sw = null; A.mode = 'aim'; A.gU = 0; golfer.set(0); U.power(0); world.showShape(null); showLock(false); wheelZones(null, null); U.shotInfo(null); refreshAim(); }
// stroke maths (pure; the scripted player and tests can call it)
function strokeFrom(maxBack, bz, fz, peak, putt, r, ba, fa) {
  const ref = r * 0.0115 / TBS, z = !putt && ba != null && G.angleShot ? G.angleShot(ba, fa || 0) : G.zoneShot(bz, fz, putt); // Dec 16 2026: full swings shape by the stroke angles
  let power;
  if (putt) power = maxBack * puttPace(peak / ref); // the backswing sets the pace; forward speed nudges it within about +/-25%
  else { const g = clamp(peak / ref, 0.25, 1), over = peak > ref * 2.3 && maxBack > 0.97 ? Math.min(0.06, (peak / ref - 2.3) * 0.04) : 0; power = maxBack * g + over; }
  return { power, path: z.path, aimOff: z.aimOff, name: z.name, speed: peak / ref };
}
// putting pace: a wide flat sweet spot over normal thumb speeds (0.6-1.5x the reference), easing to -25% (very soft) / +25% (very fast)
function puttSc() { const h = H(), b = A.s.balls[A.s.turn]; return h.kind === 'putt' ? G.puttScaleP(G.puttRemain(h, b.x, b.y)) : G.puttScale(G.distToPin(A.s, A.s.turn)); }
function puttPace(sv) { return sv < 0.6 ? 1 - 0.25 * Math.min(1, (0.6 - sv) / 0.45) : sv > 1.5 ? 1 + 0.25 * Math.min(1, (sv - 1.5) / 1.5) : 1; }
function swingFrom(maxBack, dx, dy, ms, putt, r) { return strokeFrom(maxBack, 0, zoneOf(dx, dy), Math.hypot(dx, dy) / Math.max(16, ms), putt, r); }
const LONG = c => c !== 'PT' && G.CLUB[c].i <= G.CLUB['5I'].i;
function fire() {
  // Dec 25 2026 (Alec's 35% driver: "it was an accident"): with a long club, a short roll back and straight into a flick doesn't fire; the backswing stays set, one more roll forward hits it
  if (sw && !sw.locked && !sw.pull && LONG(A.club) && sw.maxBack < 0.4) { const mb = sw.maxBack, ba = sw.ba; lockBackswing(mb, sw.bz); A.lockBS.ba = ba; sw = null; U.tip(Math.round(mb * 100) + '% BACKSWING SET: roll forward to hit it, or RESET'); return; }
  const s0 = sw; if (!s0) return; const wv = s0.wv || winVel(s0.pts[s0.pts.length - 1].t); sw = null;
  const P = s0.pts, cur = P[P.length - 1], low = s0.fwd || s0.low;
  if (!s0.peak) { const o = P.length > 1 ? P[P.length - 2] : low; s0.peak = Math.hypot(cur.x - o.x, cur.y - o.y) / Math.max(16, cur.t - o.t); }
  const fz = G.fwdZone(cur.x - low.x, cur.y - low.y, wv.x, wv.y, A.club === 'PT'), fa = G.fwdAngle(cur.x - low.x, cur.y - low.y, wv.x, wv.y), sh = strokeFrom(s0.maxBack, s0.bz, fz, s0.peak, A.club === 'PT', R(), s0.ba || 0, fa); // round 12b: over the short fire window
  wheelZones(s0.bz, fz);
  TB.vx = (cur.x - low.x) / Math.max(30, cur.t - low.t) * 1000; TB.vy = (cur.y - low.y) / Math.max(30, cur.t - low.t) * 1000; // the ball keeps spinning after the flick
  U.power(0); world.showShape(null); A.shapeName = sh.name; A.lockBS = null; showLock(false);
  // the shot is simulated on the next frame, not inside the pointer handler, so the touch event returns at once
  A.pending = [{ club: A.club, aim: +(A.aim + sh.aimOff).toFixed(6), power: +sh.power.toFixed(4), path: +sh.path.toFixed(4), type: A.club === 'PT' ? 'normal' : A.type, spin: A.club === 'PT' ? 'none' : (A.spin || 'none') }, s0.maxBack];
  if (!A.practice) { try { localStorage.setItem('lsl-wheel', '1'); } catch (er) {} }
}
// our wheel: three back zones under the ball, three forward zones above it, lit as they are chosen
const WZ = (() => {
  const svg = document.getElementById('padRing'), NS = 'http://www.w3.org/2000/svg', segs = {};
  const arc = (a0, a1, r) => { const p = a => [84 + Math.sin(a) * r, 84 - Math.cos(a) * r], A0 = p(a0), A1 = p(a1); return 'M' + A0[0].toFixed(1) + ' ' + A0[1].toFixed(1) + ' A' + r + ' ' + r + ' 0 0 1 ' + A1[0].toFixed(1) + ' ' + A1[1].toFixed(1); };
  const D = Math.PI / 180;
  [['f', -1, -62], ['f', 0, 0], ['f', 1, 62], ['b', -1, 180 + 62], ['b', 0, 180], ['b', 1, 180 - 62]].forEach(([k, z, c]) => {
    const pth = document.createElementNS(NS, 'path'); pth.setAttribute('d', arc((c - 27) * D, (c + 27) * D, 72)); pth.setAttribute('fill', 'none'); pth.setAttribute('stroke-width', '11'); pth.setAttribute('stroke-linecap', 'round');
    pth.setAttribute('stroke', 'rgba(255,255,255,0.24)'); svg.insertBefore(pth, svg.firstChild.nextSibling); segs[k + z] = pth;
    const tri = document.createElementNS(NS, 'path'), ca = c * D, px = 84 + Math.sin(ca) * 72, py = 84 - Math.cos(ca) * 72, dir = k === 'f' ? ca : ca, s2 = 4;
    tri.setAttribute('d', 'M' + (px + Math.sin(dir) * s2).toFixed(1) + ' ' + (py - Math.cos(dir) * s2).toFixed(1) + ' L' + (px + Math.sin(dir + 2.3) * s2).toFixed(1) + ' ' + (py - Math.cos(dir + 2.3) * s2).toFixed(1) + ' L' + (px + Math.sin(dir - 2.3) * s2).toFixed(1) + ' ' + (py - Math.cos(dir - 2.3) * s2).toFixed(1) + 'Z');
    tri.setAttribute('fill', 'rgba(255,255,255,0.55)'); svg.appendChild(tri);
  });
  const pa = document.getElementById('powArc'); if (pa) { pa.setAttribute('r', '82'); pa.setAttribute('stroke-width', '4'); }
  return segs;
})();
function wheelZones(bz, fz) { Object.keys(WZ).forEach(k => { const isB = k[0] === 'b', z = +k.slice(1), on = isB ? bz === z : fz === z; WZ[k].setAttribute('stroke', on ? (isB ? '#7fd4ff' : '#ffcf3f') : 'rgba(255,255,255,0.24)'); }); }
const resetBtn = document.createElement('button'); resetBtn.id = 'resetBtn'; resetBtn.className = 'panel tap'; resetBtn.textContent = 'RESET';
resetBtn.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);bottom:calc(var(--padB, 96px) + 222px + env(safe-area-inset-bottom));height:34px;padding:0 18px;border-radius:17px;color:#ffcf3f;font-weight:900;font-style:italic;font-size:13px;letter-spacing:1px;display:none;';
resetBtn.addEventListener('click', () => { if (!A.lockBS) return; SFX.click(); resetSwing(); U.tip('Roll back to set your backswing'); });
U.hud.appendChild(resetBtn);
function showLock(on) { resetBtn.style.display = on ? 'block' : 'none'; }
setTimeout(applyCtl, 0);
function previewLocked() { // the shape implied by the locked back zone with a straight-forward finish
  const L = A.lockBS; if (!L) return; const sh = strokeFrom(L.maxBack, L.bz, 0, 99, A.club === 'PT', R(), L.ba || 0, 0);
  wheelZones(L.bz, null);
  if (A.club === 'PT') { const b = ballPos(), d = G.distToPin(A.s, A.s.turn); world.puttLine(b.x, b.y, A.aim + sh.aimOff, puttSc() * L.maxBack); U.shotInfo('<b>PACE SET</b> · ' + Math.round(L.maxBack * 100) + '% · roll forward'); return; }
  const pr = G.predict(A.s, { club: A.club, aim: A.aim + sh.aimOff, power: L.maxBack, path: sh.path, type: A.type, spin: A.spin, flightOnly: true, coarse: true });
  world.showShape(pr.samples); if (resetBtn.style.display === 'block' && U.el.tip.classList.contains('hide')) U.shotInfo('<b>BACKSWING SET</b> · ' + sh.name.toUpperCase() + ' · ' + Math.round(L.maxBack * 100) + '%');
}
// per frame: ball graphic rolls 1:1 under the thumb then coasts; the golfer eases after the thumb; live shape preview (throttled)
let prevT = 0, prevKey = '';
function trackballFrame(dt) {
  if (A.pending) { const q = A.pending; A.pending = null; tell('swing ' + q[0].club + ' ' + (A.shapeName || '') + ' power ' + Math.round(q[0].power * 100) + ' back ' + Math.round((q[1] || 0) * 100) + ' curve ' + q[0].path + ' ' + CTL); /* what the thumb did, in the pace log (Dec 25 2026, Steve: "the stroke motions. Make sure they're all right") */ shoot(q[0], q[1]); }
  if (sw) { if (dt > 0) { TB.vx = TB.vx * 0.6 + (TB.ux / dt) * 0.4; TB.vy = TB.vy * 0.6 + (TB.uy / dt) * 0.4; } TB.bx += TB.ux; TB.by += TB.uy; }
  else { TB.bx += TB.vx * dt; TB.by += TB.vy * dt; const k = Math.exp(-3.2 * dt); TB.vx *= k; TB.vy *= k; }
  TB.ux = TB.uy = 0;
  const st = U.el.ballTop.style; st.setProperty('--bx', TB.bx.toFixed(1) + 'px'); st.setProperty('--by', TB.by.toFixed(1) + 'px');
  if (sw && sw.pull && sw.armT) ARC.needle(needleAt(nowMs()));
  if (A.mode !== 'swing') { if (A.lockBS) { A.lockBS = null; showLock(false); } return; }
  if (!sw) { if (A.lockBS) { const tg = 0.5 * Math.pow(A.lockBS.maxBack, 0.85); A.gU = (A.gU || 0) + (tg - (A.gU || 0)) * (1 - Math.exp(-28 * dt)); golfer.set(A.gU); } return; } // locked: the golfer finishes his backswing and holds at the top (Dec 8 2026: he used to freeze part way up, then jump on the next touch)
  const target = sw.phase === 'back' ? 0.5 * Math.pow(sw.back, 0.85) : 0.5 * Math.pow(sw.maxBack, 0.85);
  A.gU = (A.gU || 0) + (target - (A.gU || 0)) * (1 - Math.exp(-28 * dt)); golfer.set(A.gU);
  U.power(sw.maxBack);
  if (sw.phase !== 'back') { // round 12b: the forward zone lights as you roll, and the label names the shape you're making
    wheelZones(sw.bz, sw.fz); const nm = (A.club === 'PT' || !G.angleShot ? G.zoneShot(sw.bz, sw.fz || 0, A.club === 'PT') : G.angleShot(sw.ba || 0, sw.fa || 0)).name.toUpperCase(); if (sw.fz != null && A.liveName !== nm) { A.liveName = nm; U.shotInfo('<b>' + nm + '</b>'); } return; }
  wheelZones(sw.maxBack > 0.04 ? sw.bz : null, null); A.liveName = null;
  const t = nowMs(), key = (sw.maxBack * 30 | 0) + ':' + (sw.pull ? 's' + Math.round((sw.shp || 0) * 20) : sw.bz + 'a' + Math.round((sw.ba || 0) / 3)), zoneChanged = prevKey.split(':')[1] !== String(sw.bz);
  if (sw.maxBack < 0.04 || key === prevKey || (t - prevT < 150 && !zoneChanged)) return; prevT = t; prevKey = key; // a new back zone re-bends the preview at once
  const sh = sw.pull ? { path: sw.shp || 0, aimOff: 0, name: Math.abs(sw.shp || 0) < 0.05 ? 'Straight' : G.pathShape(sw.shp) } : strokeFrom(sw.maxBack, sw.bz, 0, 99, A.club === 'PT', R(), sw.ba || 0, 0);
  if (A.club === 'PT') { const b = ballPos(), d = G.distToPin(A.s, A.s.turn); world.puttLine(b.x, b.y, A.aim + sh.aimOff, puttSc() * sw.maxBack); return; }
  const pr = G.predict(A.s, { club: A.club, aim: A.aim + sh.aimOff, power: sw.maxBack, path: sh.path, type: A.type, spin: A.spin, flightOnly: true, coarse: true });
  world.showShape(pr.samples); U.shotInfo(sw.pull ? '<b>' + sh.name.toUpperCase() + '</b> · ' + Math.round(sw.maxBack * 100) + '%' : '<b>' + sh.name.toUpperCase() + '</b> · ' + Math.round(sw.maxBack * 100) + '%');
}
pad.addEventListener('pointerdown', padDown); pad.addEventListener('pointermove', padMove); window.addEventListener('pointermove', e => { if (!sw || !pad.hasPointerCapture || !pad.hasPointerCapture(e.pointerId)) padMove(e); dragMove(e); }); window.addEventListener('pointerup', e => { padUp(e); dragUp(e); }); window.addEventListener('pointercancel', e => { padUp(e); dragUp(e); });
pad.addEventListener('contextmenu', e => e.preventDefault());
// Dec 28 2026 (Steve, 1:36 AM: "Can't move anything", picture showed BACKSWING SET): a backswing that was set switched off the arrows, clubs, spin, card and dragging, until RESET.
// Now touching any of those puts the club back at the ball and does what it says, in the same touch. Runs before the button's own handler (window, capture).
// Also a roll whose lift never arrived (app put away mid-roll): the next first finger down clears it.
window.addEventListener('pointerdown', e => { if (A.mode !== 'swing') return; if (sw) { if (e.isPrimary && e.pointerId !== sw.id) resetSwing(); return; } if (!A.lockBS) return;
  const b = e.target && e.target.closest && e.target.closest('#hud button, #hud .tap'); if (b && b.id !== 'resetBtn' && b.id !== 'muteBtn' && b.id !== 'infoBtn' && b.id !== 'mapBtn' && b.id !== 'gearBtn' && !pad.contains(b)) resetSwing(); }, true);
// aim: drag left/right anywhere on the course
canvas.addEventListener('wheel', e => { if (!lookable()) return; e.preventDefault(); lookOn(false); LK.zoom = clamp(LK.zoom * Math.exp(e.deltaY * 0.0012), 0.3, 12); }, { passive: false });
window.addEventListener('pointermove', lookMove); window.addEventListener('pointerup', lookUp); window.addEventListener('pointercancel', lookUp);
canvas.addEventListener('pointerdown', e => { SFX.unlock(); if (lookDown(e)) { drag = null; return; } if (A.mode === 'aim' || (A.mode === 'swing' && !sw && A.lockBS)) drag = { id: e.pointerId, x: e.clientX, x0: e.clientX, moved: 0 }; });
function dragMove(e) { if (!drag || e.pointerId !== drag.id) return; if (A.mode === 'swing' && !sw && A.lockBS && Math.abs(e.clientX - drag.x0) > 14) { resetSwing(); drag.x = e.clientX; } if (A.mode !== 'aim') return; const dx = e.clientX - drag.x; drag.x = e.clientX; drag.moved += Math.abs(dx); const k = A.club === 'PT' ? 0.0011 : 0.0026; A.aim += dx * k; A.aimDirty = true; if (Math.abs(dx) > 0) SFX.tick(); }
function dragUp(e) { if (drag && e.pointerId === drag.id) { if (A.aimDirty) refreshAim(); drag = null; } } // aimDirty stays set for one more frame (cleared in step): a quick touch between two frames used to turn the aim but not the picture
// turn buttons either side of the trackball: tap = small step, hold = keep turning (speeds up)
const turnBtns = [-1, 1].map(dir => { const b = document.createElement('button'); b.className = 'panel tap turnBtn'; b.id = dir < 0 ? 'turnL' : 'turnR'; b.innerHTML = dir < 0 ? '&#9664;' : '&#9654;';
  b.style.cssText = 'position:absolute;bottom:calc(var(--padB, 96px) + 57px + env(safe-area-inset-bottom));' + (dir < 0 ? 'right:calc(50% + 92px)' : 'left:calc(50% + 92px)') + ';width:54px;height:54px;border-radius:50%;font-size:22px;color:#ffcf3f;touch-action:none;';
  b.addEventListener('pointerdown', e => { e.preventDefault(); if (A.mode !== 'aim') return; try { b.setPointerCapture(e.pointerId); } catch (er) {} A.turn = { dir, t: 0 }; A.aim += dir * (A.club === 'PT' ? 0.004 : 0.01); A.aimDirty = true; A.pAimed = (A.pAimed || 0) + 50; SFX.tick(); });
  const end = () => { if (A.turn && A.turn.dir === dir) { A.turn = null; if (A.mode === 'aim') refreshAim(); } };
  b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end); b.addEventListener('lostpointercapture', end);
  U.hud.appendChild(b); return b; });
function turnFrame(dt) { if (!A.turn || A.mode !== 'aim') return; A.turn.t += dt; if (A.turn.t < 0.25) return; const rate = (A.club === 'PT' ? 0.12 : 0.32) * Math.min(2.5, 1 + (A.turn.t - 0.25) * 1.2); A.aim += A.turn.dir * rate * dt; A.aimDirty = true; }
// aim preview: a clean coloured arc ending in a target ring on the ground, then a short bounce/roll trace; putts get the rolling line with break
const AP = (() => {
  const g = new THREE.Group(); g.renderOrder = 4; world.scene.add(g);
  const arcMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false });
  const rollMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
  const arc = new THREE.Mesh(new THREE.BufferGeometry(), arcMat), roll = new THREE.Mesh(new THREE.BufferGeometry(), rollMat); arc.frustumCulled = roll.frustumCulled = false; g.add(arc); g.add(roll);
  const ring = new THREE.Group(); [[0.78, 1, 0xffffff, 0.95], [0.5, 0.64, 0xffcf3f, 0.95], [0, 0.26, 0xff5a2a, 0.95]].forEach(([r0, r1, c, o]) => { const m = new THREE.Mesh(r0 ? new THREE.RingGeometry(r0, r1, 48) : new THREE.CircleGeometry(r1, 32), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.renderOrder = 4; ring.add(m); });
  g.add(ring);
  // tapered tube: thin at the ball, widening down the flight so it reads the same thickness near and far
  const tube = (pts, r, col, r0) => { if (pts.length < 2) return new THREE.BufferGeometry(); const c = new THREE.CatmullRomCurve3(pts), n = Math.min(140, pts.length * 3), S = 6, fr = c.computeFrenetFrames(n, false);
    const pos = [], cols = [], idx = [], a = new THREE.Color(1, 0.93, 0.55), b2 = new THREE.Color(1, 0.72, 0.12), e2 = new THREE.Color(1, 0.36, 0.1);
    for (let i = 0; i <= n; i++) { const u = i / n, P = c.getPointAt(u), rr = r0 == null ? r * (0.032 + 0.66 * Math.pow(u, 0.9)) : r0 + (r - r0) * Math.pow(u, 0.75), k = u < 0.5 ? a.clone().lerp(b2, u * 2) : b2.clone().lerp(e2, (u - 0.5) * 2);
      for (let j = 0; j < S; j++) { const q = j / S * Math.PI * 2, N = fr.normals[i], Bn = fr.binormals[i]; pos.push(P.x + (N.x * Math.cos(q) + Bn.x * Math.sin(q)) * rr, P.y + (N.y * Math.cos(q) + Bn.y * Math.sin(q)) * rr, P.z + (N.z * Math.cos(q) + Bn.z * Math.sin(q)) * rr); cols.push(k.r, k.g, k.b); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < S; j++) { const A0 = i * S + j, A1 = i * S + (j + 1) % S, B0 = A0 + S, B1 = A1 + S; idx.push(A0, B0, A1, A1, B0, B1); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (col) geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); geo.setIndex(idx); return geo; };
  arcMat.side = THREE.DoubleSide; rollMat.side = THREE.DoubleSide;
  const setG = (m, geo) => { m.geometry.dispose(); m.geometry = geo; };
  return {
    group: g, // round 12b: the address visibility check treats the preview as something that can cover the ball
    hide() { g.visible = false; },
    shot(samples) { // samples: full predicted path (flight + bounces + roll)
      const h = H(), n = samples.length / 3, pts = [], rl = []; let land = -1;
      for (let i = 0; i < n; i++) { const x = samples[i * 3], y = samples[i * 3 + 1], z = samples[i * 3 + 2]; if (land < 0 && i > 5 && z <= G.heightAt(h, x, y) + 0.05) land = i; if (land < 0) { if (i % 2 === 0 && Math.hypot(x - samples[0], y - samples[1], z - samples[2]) > 0.9) pts.push(V3(x, y, z)); } /* round 12b: the arc starts clear of the ball */ else if (i - land < 150 && (i - land) % 3 === 0) rl.push(V3(x, y, Math.max(z, G.heightAt(h, x, y)) + 0.06)); }
      if (land < 0) land = n - 1; const lx = samples[land * 3], ly = samples[land * 3 + 1]; pts.push(V3(lx, ly, G.heightAt(h, lx, ly) + 0.03));
      const carry = Math.hypot(lx - samples[0], ly - samples[1]), r = clamp(carry * 0.0016, 0.03, 0.4);
      setG(arc, tube(pts, r, true)); setG(roll, rl.length > 1 ? tube([pts[pts.length - 1]].concat(rl), r * 0.4, false, r * 0.4) : new THREE.BufferGeometry());
      const nn = G.normalAt(h, lx, ly); ring.position.copy(V3(lx, ly, G.heightAt(h, lx, ly) + 0.05)); ring.quaternion.setFromUnitVectors(UP, new THREE.Vector3(nn[0], nn[2], -nn[1])); ring.scale.setScalar(Math.max(1.1, carry * 0.017));
      ring.visible = true; g.visible = true; world.showAim(null);
    },
    putt(samples) { const h = H(), n = samples.length / 3, pts = []; for (let i = 0; i < n; i += 2) if (Math.hypot(samples[i * 3] - samples[0], samples[i * 3 + 1] - samples[1]) > 0.3 || i + 2 >= n) pts.push(V3(samples[i * 3], samples[i * 3 + 1], G.heightAt(h, samples[i * 3], samples[i * 3 + 1]) + 0.025));
      setG(arc, tube(pts, 0.02, true, 0.02)); setG(roll, new THREE.BufferGeometry()); ring.visible = false; g.visible = true; world.puttLine(null); }
  };
})();
const clubList = () => G.CLUBS.filter(c => c.id !== 'DR' || A.s.balls[A.s.turn].lie === 'tee').map(c => c.id);
U.el.clubUp.onclick = () => { if (A.mode !== 'aim') return; const L = clubList(), i = L.indexOf(A.club); if (i > 0) { A.club = L[i - 1]; if (A.type === 'flop' && G.CLUB[A.club].i < G.CLUB.PW.i) A.type = 'normal'; SFX.click(); refreshAim(); setAimCam(); } };
U.el.clubDn.onclick = () => { if (A.mode !== 'aim') return; const L = clubList(), i = L.indexOf(A.club); if (i < L.length - 1) { A.club = L[i + 1]; SFX.click(); refreshAim(); setAimCam(); } };
U.el.typeBtn.style.display = 'none';
const spinBtn = document.createElement('button'); spinBtn.id = 'spinBtn'; spinBtn.className = 'panel tap';
spinBtn.style.cssText = 'position:absolute;right:12px;bottom:calc(26px + env(safe-area-inset-bottom));width:72px;height:50px;border-radius:12px;color:#fff;font-weight:900;font-style:italic;font-size:11px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;line-height:1.05;';
U.hud.appendChild(spinBtn);
const SPIN_UI = { none: ['SPIN', 'NORMAL', '#cfe3c7'], back: ['&#8630; BACK', 'SPIN', '#7fd4ff'], roll: ['ROLL', '&#8631; RUN', '#ffcf3f'] };
function setSpinBtn() { const putt = A.club === 'PT'; spinBtn.style.display = putt ? 'none' : 'flex'; const u = SPIN_UI[A.spin || 'none']; spinBtn.innerHTML = '<span style="font-size:13px;color:' + u[2] + '">' + u[0] + '</span><span>' + u[1] + '</span>'; spinBtn.style.borderColor = A.spin && A.spin !== 'none' ? u[2] : ''; }
spinBtn.addEventListener('click', () => { if (A.mode !== 'aim' || A.club === 'PT') return; const o = ['none', 'back', 'roll']; A.spin = o[(o.indexOf(A.spin || 'none') + 1) % 3]; SFX.click(); refreshAim(); });
// first time only: a tiny diagram of the trackball directions (shown in place of the instruction line, never with it)
const wheelEl = document.createElement('div'); wheelEl.id = 'wheelHint'; wheelEl.className = 'panel';
wheelEl.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);bottom:calc(196px + env(safe-area-inset-bottom));padding:6px 10px;border-radius:14px;display:none;pointer-events:none;';
wheelEl.innerHTML = '<svg width="230" height="92" viewBox="0 0 230 92" font-family="system-ui,sans-serif" font-weight="800" font-size="10" fill="#fff"><circle cx="115" cy="50" r="22" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.4)"/><path d="M115 52 V84" stroke="#9fe8ff" stroke-width="4" marker-end="url(#ah2)"/><path d="M115 48 V14" stroke="#ffcf3f" stroke-width="4" marker-end="url(#ah)"/><path d="M111 48 L86 22" stroke="#ffcf3f" stroke-width="3" opacity="0.8" marker-end="url(#ah)"/><path d="M119 48 L144 22" stroke="#ffcf3f" stroke-width="3" opacity="0.8" marker-end="url(#ah)"/><defs><marker id="ah" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6z" fill="#ffcf3f"/></marker><marker id="ah2" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6z" fill="#9fe8ff"/></marker></defs><text x="128" y="80" fill="#9fe8ff">1 ROLL BACK</text><text x="124" y="11">2 FORWARD</text><text x="18" y="22">DRAW / HOOK</text><text x="150" y="30">FADE / SLICE</text><text x="6" y="60" font-size="9" fill="#cfe3c7">soft push = short shot</text></svg>';
U.hud.appendChild(wheelEl);
function wheelHint(on) { wheelEl.style.display = 'none'; }
U.el.typeBtn.onclick = () => { if (A.mode !== 'aim' || A.club === 'PT') return; const wedge = G.CLUB[A.club].i >= G.CLUB.PW.i, order = wedge ? ['normal', 'punch', 'flop'] : ['normal', 'punch']; A.type = order[(order.indexOf(A.type) + 1) % order.length]; SFX.click(); refreshAim(); };
U.el.readBtn.onclick = () => { if (A.mode !== 'aim') return; A.read = !A.read; world.showGrid(A.read, false); SFX.click(); setAimCam(); };
U.el.scoreBtn.onclick = () => { if (A.mode !== 'aim' || A.practice) return; SFX.click(); U.card(A.s); const bx = U.root.querySelector('.btns'); if (bx) { const h = document.createElement('button'); h.className = 'btn alt'; h.id = 'howCard'; h.textContent = 'HOW TO PLAY'; h.onclick = () => { SFX.click(); A.howto = showHowTo(U.root, () => { A.howto = null; }); }; bx.appendChild(h); const sh = U.root.querySelector('.sheet'); if (sh) { const w = document.createElement('div'); w.style.cssText = 'text-align:center;margin-top:8px'; sh.appendChild(w); buildTag(w, 'position:static;'); } } };
// Dec 8 2026 (Steve: 'Add i with control instructions'): the in-game i opens HOW TO PLAY at the controls (backswing page); the swing waits underneath
if (U.el.ctlBtn) U.el.ctlBtn.onclick = () => { if (sw || (A.mode !== 'aim' && A.mode !== 'swing')) return; SFX.click(); resetSwing(); cycleCtl(); U.tip(CTL === 'pull' ? 'PULL & RELEASE: pull the ball back (to the side to curve it), let go on the green' : 'TRACKBALL: roll back, then roll forward. Angle the strokes to curve it'); };
U.el.infoBtn.onclick = () => { if (A.howto || (A.mode !== 'aim' && A.mode !== 'swing')) return; SFX.click(); const done = () => { A.howto = null; }; A.howto = showControls(U.root, done, () => { A.howto = showHowTo(U.root, done, 2); }); }; // one simple card; ALL TIPS opens the full pages
// one gear instead of three buttons (Dec 31 2026, "this clean and clear"): controls, sound and help open from it
const gear = document.createElement('button'); gear.id = 'gearBtn'; gear.className = 'panel tap'; gear.setAttribute('aria-label', 'Settings'); gear.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path fill="#fff" fill-rule="evenodd" d="M10.2 1h3.6l.5 3 1.9.8 2.5-1.8 2.5 2.5-1.8 2.5.8 1.9 3 .5v3.6l-3 .5-.8 1.9 1.8 2.5-2.5 2.5-2.5-1.8-1.9.8-.5 3h-3.6l-.5-3-1.9-.8-2.5 1.8-2.5-2.5 1.8-2.5-.8-1.9-3-.5v-3.6l3-.5.8-1.9L2.8 5.5l2.5-2.5 2.5 1.8 1.9-.8zM12 8.200a3.800 3.800 0 100 7.600 3.800 3.800 0 000-7.600z"/></svg>';
gear.onclick = () => { SFX.click(); U.hud.classList.toggle('more'); }; U.hud.appendChild(gear);
canvas.addEventListener('pointerdown', () => U.hud.classList.remove('more')); pad.addEventListener('pointerdown', () => U.hud.classList.remove('more'));
U.el.muteBtn.onclick = () => { SFX.mute(!SFX.muted); U.el.muteBtn.innerHTML = SFX.muted ? '&#128263;' : '&#128264;'; };
U.el.holeCard.onclick = () => U.el.scoreBtn.onclick();

// ------------------------------------------------------------------ the shot
function shoot(inp, back) {
  const s = A.s; inp.seed = nextSeed(); inp.p = s.turn;
  if (A.online && !A.practice) A.online.net.sendShot(Object.assign({ n: s.shotNo }, inp)).catch(() => {});
  let r;
  if (A.practice) { const h = H(), b = s.balls[0], w = G.windFor(s, 0); const sim = G.simulate(h, { x: b.x, y: b.y, lie: b.lie }, inp, [w.x, w.y], G.rng(inp.seed)); r = { state: s, result: { sim, player: 0, out: sim.out, club: inp.club, shape: inp.club === 'PT' ? 'Putt' : G.pathShape(inp.path), startD: G.distToPin(s, 0), endD: 0, lie: sim.rest.lie, startLie: b.lie, announce: '', holed: sim.out === 'cup', why: [] } }; r.result.announce = sim.out === 'water' ? 'In the drink!' : sim.rest.lie === 'fairway' ? 'Down the middle!' : ''; }
  else r = G.applyShot(s, inp);
  A.inp = inp; A.res = r.result; A.nextS = r.state; A.back = back; A.watch = false; A.skipShot = false; HL.w0 = 0;
  A.mode = 'downswing'; A.dsT = 0; A.dsFrom = golfer.u; golfer.startDown(); SFX.whoosh(inp.power);
  ev('shots');
}
function impact() {
  const res = A.res, inp = A.inp, sim = res.sim, h = H(), b = ballPos(res.player), lie = res.startLie;
  A.freeze = inp.club === 'PT' ? 0.02 : 0.075; A.shake = inp.club === 'PT' ? 0 : 0.22 * Math.min(1, inp.power);
  SFX.impact(inp.club, Math.min(1, inp.power + 0.2)); haptic(inp.club === 'PT' ? 8 : 26);
  if (inp.club !== 'PT') {
    const d = { x: Math.sin(inp.aim), y: Math.cos(inp.aim) };
    if (lie === 'sand' || lie === 'plugged') { // round 12: the splash: grains thrown out along the shot, a spray straight up, a small cloud, and the scar it leaves
      const bz = world.drawnH ? world.drawnH(b.x, b.y) : b.z, k = 0.55 + 0.65 * Math.min(1, inp.power); // round 12b: grains thrown up and forward in an arc (more and further for a bigger swing), a few straight up, a short light cloud
      world.emit('grain', b.x + d.x * 0.06, b.y + d.y * 0.06, bz + 0.03, { n: Math.round(120 + 140 * k), sp: 3.4 * k, up: 4.4 * k, dir: d }); world.emit('grain', b.x, b.y, bz + 0.03, { n: Math.round(30 + 30 * k), sp: 1.0, up: 3.0 * k });
      world.emit('sand', b.x + d.x * 0.1, b.y + d.y * 0.1, bz + 0.04, { n: 14, sp: 2.4 * k, up: 3 * k, dir: d }); world.emit('puff', b.x + d.x * 0.25, b.y + d.y * 0.25, bz + 0.2, { n: 3, col: [0.66, 0.52, 0.3], sp: 1.2, up: 0.8, size: 0.6 + 0.3 * k, life: 0.5 }); world.decal('scar', b.x + d.x * 0.1, b.y + d.y * 0.1, inp.aim); world.ballSink = 0; SFX.land('sand', 20); }
    else if (lie !== 'tee' || G.CLUB[inp.club].i > 3) { world.emit('dirt', b.x + d.x * 0.15, b.y + d.y * 0.15, b.z + 0.03, { n: lie === 'deep' ? 40 : 26, sp: 3.5, up: 3.5, dir: d }); if (lie === 'fairway' || lie === 'tee') world.decal('divot', b.x + d.x * 0.25, b.y + d.y * 0.25, inp.aim); SFX.turf(); }
    else world.emit('puff', b.x, b.y, b.z + 0.03, { n: 4, col: [0.95, 0.95, 0.9] });
  }
  A.mode = 'flight'; A.pb = { t: 0, ei: 0, n: sim.samples.length / 3, dur: (sim.samples.length / 3 - 1) / 60, cut: false, landT: null, apexT: null };
  const evs = sim.events; evs.forEach(e => { if (e.type === 'apex') A.pb.apexT = e.t; if (e.type === 'land' && A.pb.landT == null) A.pb.landT = e.t; if (e.type === 'splash' && A.pb.landT == null) A.pb.landT = e.t; });
  A.pb.long = sim.carry > 70 && inp.club !== 'PT'; A.pb.pullT = flagPullTime(sim, h);
  world.marker.visible = false; world.arc.visible = false; world.trailPush(false); world.showGrid(false); AP.hide();
  U.hud.classList.add('hide'); U.tip(null);
  U.shotInfo(null);
}
// the flag comes out before the ball gets to the hole (Steve, Dec 7): when the ball, low over the turf, first comes within 0.7 m of the cup, pulled 0.5 s
// (sim time) ahead of it. Not when the engine plays the ball off the flagstick (a 'pin' event): then it was in, and it stays in.
function flagPullTime(sim, h) {
  if (sim.events.some(e => e.type === 'pin')) return null;
  const S = sim.samples, n = S.length / 3;
  for (let i = 0; i < n; i++) { const x = S[i * 3], y = S[i * 3 + 1], dx = x - h.pin.x, dy = y - h.pin.y; if (dx * dx + dy * dy < 0.49 && S[i * 3 + 2] - G.heightAt(h, x, y) < 0.4) return Math.max(0, i / 60 - 0.5); }
  return null;
}
function flagTick(pb) { if (pb.pullT != null && !pb.pulled && pb.t >= pb.pullT) { pb.pulled = true; world.pullFlag(); SFX.flagPull(); } }
// Dec 26 2026 (Steve: "Lagging between players"): ~20 s passed between a drive and the next man's turn, nearly all of it watching the ball. Someone
// else's shot now plays faster (the roll most of all), the pause after it is shorter, and a tap skips to where it stopped. My own roll-out: a bit faster.
function playRate(pb) { const putt = A.inp.club === 'PT', down = !putt && pb.landT != null && pb.t > pb.landT + 0.4; if (A.skipShot) return 14; return A.watch ? (putt ? 1.5 : down ? 2.6 : 1.5) : down ? 1.5 : 1; }
function restTime() { return A.skipShot ? 0.45 : A.watch ? (A.great ? 2 : A.res.holed ? 1.7 : 1.1) : A.great ? 3.4 : A.res.holed ? 2.4 : 1.6; }
function skipHint(on) { let e = document.getElementById('skipHint'); if (!on) { if (e) e.remove(); return; } if (e) return; e = document.createElement('div'); e.id = 'skipHint'; e.textContent = 'Tap to skip'; e.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);bottom:calc(22px + env(safe-area-inset-bottom));z-index:9;background:rgba(10,30,18,.72);color:#fff;font:700 14px/1 system-ui,sans-serif;padding:9px 16px;border-radius:99px;pointer-events:none'; U.root.appendChild(e); }
window.addEventListener('pointerdown', e => { // watching his shot: any time; my own: once it has landed
  if (!A.online || A.practice || !['flight', 'settle'].includes(A.mode) || (e.target.closest && e.target.closest('button,.panel,.screen,a'))) return;
  if (A.watch || A.mode === 'settle' || (A.pb && A.pb.landT != null && A.pb.t > A.pb.landT)) { A.skipShot = true; skipHint(false); }
}, true);
function playback(dt) {
  const pb = A.pb, res = A.res, sim = res.sim, S = sim.samples;
  pb.t += dt * (A.skipShot ? 1 : A.slow) * playRate(pb);
  const f = Math.min(pb.t * 60, pb.n - 1), i = Math.floor(f), k = f - i, j = Math.min(i + 1, pb.n - 1);
  const x = lerp(S[i * 3], S[j * 3], k), y = lerp(S[i * 3 + 1], S[j * 3 + 1], k), z = lerp(S[i * 3 + 2], S[j * 3 + 2], k);
  world.setBall(x, y, z, camera, A.s.players[res.player].color === '#ffffff' ? '#ffffff' : A.s.players[res.player].color);
  const flying = pb.landT == null || pb.t < pb.landT; world.ballPx = flying && A.inp.club !== 'PT' ? 3.4 * scrK() : groundPx() * (A.inp.club === 'PT' ? 1 + (rollK(Math.hypot(H().pin.x - x, H().pin.y - y)) - 1) * Math.min(1, pb.t * 3) : 1); world.setGlow(flying && A.inp.club !== 'PT' ? 0.55 * sstep(9, 30, camera.position.distanceTo(world.ball.position)) : 0); /* round 12: the flight glow only once the ball is away from the camera (no white blob on a splash) */ world.trailPush(A.inp.club !== 'PT' && flying && pb.t > 0.02); if (!flying && world.trailPts.length) world.trailPts.shift();
  // events
  while (pb.ei < sim.events.length && sim.events[pb.ei].t <= pb.t) onEvent(sim.events[pb.ei++]);
  flagTick(pb);
  // slow motion for a putt about to drop / near-miss
  if (A.inp.club === 'PT' || res.holed) { const h = H(), dc = Math.hypot(h.pin.x - x, h.pin.y - y); const want = dc < 1.2 && pb.t < pb.dur - 0.05 ? 0.55 : 1; A.slow += (want - A.slow) * (1 - Math.exp(-dt * 8)); } else A.slow = 1; // eased, no speed snap
  flightCam(x, y, z, dt);
  if (pb.t >= pb.dur) settle();
}
function onEvent(e) {
  ev(e.type);
  const h = H();
  switch (e.type) {
    case 'land': case 'bounce': {
      if (e.surf === 'sand') { world.emit('grain', e.x, e.y, e.z + 0.02, { n: e.type === 'land' ? 70 : 16, sp: 1.6, up: 2.2 }); world.emit('sand', e.x, e.y, e.z, { n: e.type === 'land' ? 10 : 3, sp: 1.8, up: 2.2 }); world.emit('puff', e.x, e.y, e.z + 0.15, { n: e.type === 'land' ? 7 : 2, col: [0.94, 0.87, 0.72], size: 1.7 }); if (e.type === 'land' && H().kind !== 'putt') world.decal('pit', e.x, e.y); }
      else if (e.type === 'land' && (e.surf === 'fairway' || e.surf === 'rough' || e.surf === 'deep')) world.emit('dirt', e.x, e.y, e.z, { n: 6, sp: 1.5, up: 2 });
      if (e.type === 'land' && e.surf === 'green') world.decal('mark', e.x, e.y);
      SFX.land(e.surf, e.speed || 8); break; }
    case 'splash': world.emit('splash', e.x, e.y, h.waterLevel, { n: 110 }); A.ripples = [[e.x, e.y, 0], [e.x, e.y, 0.28], [e.x, e.y, 0.6]]; SFX.splash(); setTimeout(() => SFX.groan(), 250); A.shake = 0.12; break;
    case 'tree': if (e.leaf) { world.emit('leaf', e.x, e.y, e.z, { n: 40, sp: 3, up: 1.5 }); SFX.leaves(); } else { SFX.trunk(); world.emit('dirt', e.x, e.y, e.z, { n: 8, sp: 2 }); } setTimeout(() => SFX.ooh(), 150); break;
    case 'pin': SFX.pin(); break;
    case 'rail': SFX.trunk(); break; // the kerb on top of a bank
    case 'lip': world.emit('grain', e.x, e.y, e.z + 0.08, { n: 60, sp: 1.8, up: 2.4 }); world.emit('puff', e.x, e.y, e.z + 0.2, { n: 6, col: [0.9, 0.84, 0.7], size: 1.5 }); SFX.land('rough', 7); setTimeout(() => SFX.ooh(), 140); break; // round 12: caught the bunker face
    case 'sand': if (e.plugged) { world.decal('pit', e.x, e.y); world.emit('puff', e.x, e.y, e.z + 0.1, { n: 5, col: [0.94, 0.87, 0.72], size: 1.6 }); } break; // plugged: a fried egg
    case 'cup': SFX.cup(); world.emit('confetti', e.x, e.y, e.z + 0.2, { n: 50, sp: 2, up: 5 }); setTimeout(() => SFX.applause(res().strokes <= G.holeOf(A.s).par - 1 ? 2 : 1.2), 250); break;
    case 'lipout': SFX.lipout(); setTimeout(() => SFX.ooh(), 120); break;
    case 'ob': SFX.groan(); break;
  }
}
const res = () => A.res;
// putting-course follow cam (round 11c): from the raised aim view it eases in behind and above the ball and rides with it, a little
// ahead along its (smoothed) direction of travel, round bends and off the wrinkles; over the last ~1.5 s it closes in on the ball and the
// cup for the finish. Smoothed position + heading (no jitter on bank bounces); every frame >= 1 m above the ground with a clear line
// to the ball (it rises until nothing is in the way, the lift itself eased).
function puttFollow(pb, bp, dt) {
  const S = A.res.sim.samples, n = pb.n, h = H(), i = Math.min(Math.floor(pb.t * 60), n - 1), j = Math.min(i + 8, n - 1);
  if (!pb.fp) { pb.fp = bp.clone(); pb.fd = aimDir(A.inp.aim); pb.lift = 0; pb.from = A.frame ? { pos: A.frame.pos.clone(), look: A.frame.look.clone() } : { pos: cam.pos.clone(), look: cam.look.clone() }; }
  const dx = S[j * 3] - S[i * 3], dy = S[j * 3 + 1] - S[i * 3 + 1], dl = Math.hypot(dx, dy);
  if (dl > 0.02) pb.fd.lerp(new THREE.Vector3(dx / dl, 0, -dy / dl), 1 - Math.exp(-dt * 2.2 * Math.min(1, dl / 0.15))).normalize();
  pb.fp.lerp(bp, 1 - Math.exp(-dt * 7));
  const fin = sstep(1.6, 0.35, pb.dur - pb.t), back = lerp(3.4, 2.1, fin), up = lerp(2.7, 1.7, fin), lead = lerp(1.7, 0.5, fin);
  const pos = pb.fp.clone().addScaledVector(pb.fd, -back).add(new THREE.Vector3(0, up, 0)), look = pb.fp.clone().addScaledVector(pb.fd, lead);
  const cup = V3(h.pin.x, h.pin.y, G.heightAt(h, h.pin.x, h.pin.y)); if (cup.distanceTo(pb.fp) < 3) look.lerp(cup, 0.35 * fin);
  const w = ease(Math.min(1, pb.t / 0.9)); pos.lerpVectors(pb.from.pos, pos, w); look.lerpVectors(pb.from.look, look, w);
  if (world.hAt) { pos.y = Math.max(pos.y, world.hAt(pos.x, -pos.z) + 1.0); let need = 0; const tgt = bp.clone().add(new THREE.Vector3(0, 0.03, 0)), q = pos.clone(); for (let k = 0; k < 30 && terrainBlocks(q, tgt); k++) { q.y += 0.2; need += 0.2; }
    pb.lift = need > pb.lift ? need : pb.lift + (need - pb.lift) * (1 - Math.exp(-dt * 1.5)); pos.y += pb.lift; }
  // keep the ball well inside the frame: the look point leans toward the ball, more if the (lagging) camera sees it near an edge
  camera.updateMatrixWorld(); const nd = bp.clone().project(camera), out = Math.max(Math.abs(nd.x), Math.abs(nd.y)) > 0.5 ? 1 : 0;
  pb.pull = pb.pull == null ? 0 : pb.pull + (out - pb.pull) * (1 - Math.exp(-dt * (out ? 8 : 1.5)));
  look.lerp(bp, 0.35 + 0.6 * pb.pull);
  cam.tPos.copy(pos); cam.tLook.copy(look); cam.k = 7; cam.kl = 7;
}
function flightCam(x, y, z, dt) {
  const pb = A.pb, bp = V3(x, y, z), h = H(), inp = A.inp, d = aimDir(inp.aim), r = new THREE.Vector3().crossVectors(d, UP);
  world.focus = bp;
  if (inp.club === 'PT' && h.kind === 'putt') { puttFollow(pb, bp, dt); return; } // round 11c: ride with the putt like the full-swing chase
  if (inp.club === 'PT') { // putts: one gentle follow that keeps the address camera's offset (closing in a little), no swoop or cut
    if (!pb.off) { pb.off = cam.pos.clone().sub(bp); pb.lk = cam.look.clone().sub(bp); }
    const u = ease(Math.min(1, pb.t / 1.6)), off = pb.off.clone().multiplyScalar(lerp(1, 0.78, u));
    cam.tPos.copy(bp).add(off).addScaledVector(r, 1.2 * ease(Math.min(1, pb.t / 0.7))); cam.tLook.copy(bp).add(pb.lk.clone().multiplyScalar(lerp(1, 0.45, u))); cam.k = 2.2; cam.kl = 2.6; return;
  }
  if (!pb.long) { // short game: ride behind and above the ball
    const back = 7, up = 3.2;
    if (pb.t < 0.2) return;
    cam.tPos.copy(bp).addScaledVector(d, -back).add(new THREE.Vector3(0, up, 0)); cam.tLook.copy(bp).addScaledVector(d, 3); cam.k = 2.6; cam.kl = 8; return;
  }
  // long shots: hold on the golfer a beat, chase, then cut to a camera waiting near the landing
  if (pb.t < 0.32) { cam.tLook.lerp(bp, 0.15); cam.k = 1; return; }
  const cutT = pb.apexT != null && pb.landT != null ? pb.apexT + (pb.landT - pb.apexT) * 0.38 : 1e9;
  if (!pb.cut && pb.t > cutT && A.res.sim.carry > 110) {
    pb.cut = true; const L = A.res.sim.carryPt || [A.res.sim.rest.x, A.res.sim.rest.y];
    const lp = V3(L[0], L[1], G.heightAt(h, L[0], L[1]));
    let cp = null, best = 1e9;
    const cands = [];
    [[0, -34], [6, -30], [-6, -30], [10, -42]].forEach(q => cands.push([q[0], q[1], 0]));             // ahead of the landing, looking back at the ball coming in
    for (const side of [1, -1]) for (const dist of [24, 18, 32]) for (const bk of [14, 6, 22]) cands.push([side * dist, bk, 3]); // beside it
    for (const q of cands) {
      const c = lp.clone().addScaledVector(r, q[0]).addScaledVector(d, -q[1]); const ex = c.x, ey = -c.z;
      const surf = G.surfaceAt(h, ex, ey), pen = world.treeNear(ex, ey, 5) * 50 + (surf === 'ob' ? 30 : 0) + (surf === 'deep' ? 4 : 0) + (surf === 'water' ? 2 : 0) + q[2] + Math.abs(q[0]) * 0.05;
      if (pen < best) { best = pen; cp = c; }
    }
    const gz = world.hAt ? world.hAt(cp.x, -cp.z) : 0; cp.y = Math.max(cp.y, gz) + 1.4;
    cam.pos.copy(cp); cam.tPos.copy(cp); cam.look.copy(bp); cam.tLook.copy(bp); cam.k = 0.4; cam.kl = 10; A.cutFlash = 1;
  }
  if (!pb.cut) { const v = new THREE.Vector3(); const S = A.res.sim.samples, i = Math.min(Math.floor(pb.t * 60) + 6, pb.n - 1); v.copy(V3(S[i * 3], S[i * 3 + 1], S[i * 3 + 2])).sub(bp); v.y = 0; if (v.lengthSq() < 1e-4) v.copy(d); v.normalize();
    cam.tPos.copy(bp).addScaledVector(v, -11).add(new THREE.Vector3(0, 2.6, 0)); cam.tLook.copy(bp).addScaledVector(v, 14); cam.k = 2.4; cam.kl = 7; }
  else { cam.tLook.copy(bp); cam.kl = 9; const dd = cam.pos.distanceTo(bp); if (dd > 30 && pb.landT != null && pb.t > pb.landT) { cam.tPos.lerp(bp.clone().add(new THREE.Vector3(0, 5, 0)), 0.01); } }
}
function settle() {
  const r = A.res, sim = r.sim; A.mode = 'settle'; world.setGlow(0); world.ballPx = groundPx() * (r.club === 'PT' ? rollK(r.endD) : 1); A.settleT = 0; A.slow = 1; world.ballSink = H().kind !== 'putt' && sim.rest.lie === 'plugged' && r.out === 'ok' ? 0.026 : 0;
  ev('rest');
  // announcer + the numbers
  const sub = [];
  if (r.club !== 'PT' && !r.holed) sub.push(`<b>${yd(sim.carry)}</b> carry · <b>${yd(sim.total)}</b> total · ${r.shape}`);
  if (r.club === 'PT' && !r.holed) sub.push(ft(r.endD) < 30 ? `${ft(r.endD)} ft left` : `${yd(r.endD)} yds left`);
  if (r.penalty) sub.push('+1 penalty stroke · ' + (r.out === 'water' ? 'drop by the hazard' : 'replay from the last spot'));
  if (r.style) sub.push('<b>+' + r.style + ' style</b> · ' + r.why.map(w => w.replace(/ \+\d+$/, '')).join(', '));
  let big = r.announce;
  if (r.holed && r.scoreName) { big = r.scoreName === 'Par' ? 'PAR' : r.scoreName + '!'; sub.unshift(r.announce.replace(/!$/, '') !== r.scoreName ? r.announce : ''); }
  if (r.picked) big = 'PICKED UP';
  U.announce(big || null, sub.filter(Boolean).join('<br>'), 0);
  if (r.tapIn) SFX.cup();
  if (big) SFX.stinger(r.holed && r.toPar < 0);
  if (!r.holed && r.out === 'ok' && r.lie === 'green' && r.club !== 'PT' && ft(r.endD) < 10) SFX.applause(1.1);
  else if (!r.holed && r.out === 'ok' && r.lie === 'fairway' && r.startLie === 'tee') SFX.applause(0.5);
  A.great = !A.practice && (r.style >= 25 || (r.holed && r.club !== 'PT') || (r.holed && r.startD * G.FT > 15));
  A.reactKind = A.great || (r.holed && r.toPar < 0) ? 'pump' : (r.out === 'water' || r.out === 'ob' || r.picked) ? 'slump' : 'watch';
  if (A.great) U.replayBtn(() => startReplay());
  if (r.holed && r.toPar <= -1) { const h = H(); world.emit('confetti', h.pin.x, h.pin.y, G.heightAt(h, h.pin.x, h.pin.y) + 1, { n: 120, sp: 4, up: 7 }); }
}
function afterShot() {
  A.skipShot = false; skipHint(false);
  const r = A.res; U.announce(null); U.replayBtn(null);
  if (A.practice) { practiceNext(); return; }
  const h0 = A.s.h; A.s = A.nextS;
  if (takeSync()) { if (A.s.over) return final(); if (A.s.h > h0) { A.mode = 'holecard'; U.hud.classList.add('hide'); U.card(A.s, { hole: h0 }); return; } return beginTurn(); }
  if (r.holeDone) { A.mode = 'holecard'; U.hud.classList.add('hide'); if (A.s.over) return final(); U.card(A.s, { hole: A.s.h - 1 }); return; }
  if (r.penalty && r.drop) { // show the ball dropped, then carry on
    const b = r.drop; A.mode = 'drop'; A.dropT = 0; const z = G.heightAt(H(), b.x, b.y); world.setBall(b.x, b.y, z, camera); U.announce('DROP', r.out === 'water' ? 'Lies ' + (A.s.balls[r.player].strokes) + ' — taking relief by the water' : 'Stroke and distance', 0);
    cam.tPos.copy(V3(b.x, b.y, z)).add(new THREE.Vector3(6, 4, 6)); cam.tLook.copy(V3(b.x, b.y, z)); cam.k = 2; return;
  }
  beginTurn();
}
// replay of a great shot: same flight, TV side camera, slow at the end
function startReplay() {
  U.replayBtn(null); U.announce('REPLAY', '', 0); SFX.click();
  const sim = A.res.sim; A.mode = 'replay';
  A.pb = Object.assign({}, A.pb, { t: 0, ei: sim.events.length, rp: true, pulled: false }); world.resetFlag();
  const h = H(), S = sim.samples, n = S.length / 3, a = V3(S[0], S[1], S[2]), e = V3(S[(n - 1) * 3], S[(n - 1) * 3 + 1], S[(n - 1) * 3 + 2]);
  const mid = a.clone().lerp(e, 0.55), d = e.clone().sub(a); d.y = 0; const L = Math.max(4, d.length()); d.normalize(); const side = new THREE.Vector3().crossVectors(d, UP);
  const cp = a.clone().addScaledVector(d, -Math.min(14, 4 + L * 0.05)).addScaledVector(side, 2.5).add(new THREE.Vector3(0, Math.min(9, 2 + L * 0.03), 0)); // tower cam down the line
  if (A.res.club === 'PT') cp.copy(e).addScaledVector(d, 1.6).addScaledVector(side, 0.6).add(new THREE.Vector3(0, 0.45, 0));
  cam.pos.copy(cp); cam.tPos.copy(cp); cam.look.copy(a); cam.tLook.copy(a); cam.k = 0.6; cam.kl = 6;
  world.trailPush(false);
}
function replayTick(dt) {
  const pb = A.pb, sim = A.res.sim, S = sim.samples; pb.t += dt * (pb.t > pb.dur - 1.2 ? 0.5 : 0.8);
  const f = Math.min(pb.t * 60, pb.n - 1), i = Math.floor(f), k = f - i, j = Math.min(i + 1, pb.n - 1);
  const x = lerp(S[i * 3], S[j * 3], k), y = lerp(S[i * 3 + 1], S[j * 3 + 1], k), z = lerp(S[i * 3 + 2], S[j * 3 + 2], k);
  world.setBall(x, y, z, camera); flagTick(pb); const fl = pb.landT == null || pb.t < pb.landT; world.trailPush(fl && A.res.club !== 'PT'); world.setGlow(fl && A.res.club !== 'PT' ? 0.55 : 0);
  cam.tLook.copy(V3(x, y, z)); world.focus = cam.tLook.clone();
  if (pb.t >= pb.dur + 0.8) { world.setGlow(0); U.announce(null); afterShot(); }
}
/* GAMES PLAYED HISTORY (Dec 13 2026, Steve: "Add games played history"): every finished game is kept on this phone for good (newest 150),
   with the final scores hole by hole, so My Games' 14-day cleanup never loses it. Online games are keyed by room code (one entry, even if
   the final card is opened again); 'you' = your seat online, player 1 solo, none for Pass & Play (no personal stats from a shared phone). */
const HIST = 'lsl-history';
function histLoad() { try { const a = JSON.parse(localStorage.getItem(HIST) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function histSave(s) {
  if (!s || !s.over || (s.opts && s.opts.practice) || A.practice) return;
  const on = A.online && A.online.net && A.online.net.info, id = on && on.code ? 'O-' + on.code : (A.histId || 'L-' + Date.now()), list = histLoad().filter(x => x.id !== id);
  const keep = { v: s.v, seed: s.seed, course: s.course, cid: s.cid, pk: s.pk, holes: s.holes, players: s.players, opts: s.opts, scores: s.scores, style: s.style, styleLog: [], ctp: s.ctp || {}, skins: s.skins, h: s.holes.length - 1, over: true, turn: 0, shotNo: 0, log: [] };
  list.unshift({ id, at: Date.now(), mode: on ? 'online' : s.players.length > 1 ? 'pass' : 'solo', you: on ? (A.online.seat != null ? A.online.seat : null) : s.players.length === 1 ? 0 : null, title: on && lobby.room && lobby.room.title || '', s: keep });
  try { localStorage.setItem(HIST, JSON.stringify(list.slice(0, 150))); } catch (e) { try { localStorage.setItem(HIST, JSON.stringify(list.slice(0, 40))); } catch (x) {} }
  try { window.dispatchEvent(new Event('lsl-profile')); } catch (e) {} // signed in: save to the account
}
/* COURSE RECORDS + TOP 10 (Dec 20 2026, Steve: "Add course record and top 10 to golf"). A finished full-course round goes to the
   games server: solo and Pass & Play post the match options + shot list and the server replays every shot itself (its scores
   are the ones posted); online games are posted by the server. Each player's best round per course shows; #1 is the record.
   Solo plays as "You": the round posts under the name saved on this phone (online name / signed-in name), or the final card
   asks for one. A post that can't reach the server waits on this phone (lsl-boardq) and goes the next time the title shows. */
const BOARD = (() => {
  const base = () => String(Net.serverUrl()).replace(/^ws/, 'http').replace(/\/+$/, ''), Q = 'lsl-boardq';
  const j = r => r.json().then(x => { if (!r.ok) throw new Error(x && x.error || 'Server error'); return x; });
  let recs = null, recsAt = 0, last = null;
  const myName = () => { try { return (localStorage.getItem('lsl-pname') || localStorage.getItem('lsl-name') || '').trim(); } catch (e) { return ''; } };
  const qGet = () => { try { const a = JSON.parse(localStorage.getItem(Q) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  const qPut = a => { try { localStorage.setItem(Q, JSON.stringify(a.slice(-10))); } catch (e) {} };
  const send = body => fetch(base() + '/golf/board', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Looks.token() ? Object.assign({}, body, { pt: Looks.token() }) : body) }) /* signed in: the round carries the player's picture */.then(j);
  function post(body) { recs = null; return send(body).catch(e => { if (!/Couldn't check|no board|Only full|Bad/.test(e.message)) qPut(qGet().concat([body])); throw e; }); }
  function flush() { const a = qGet(); if (!a.length) return; qPut([]); a.reduce((p, b) => p.then(() => send(b).catch(e => { if (/Failed to fetch|NetworkError|Load failed|Server error/i.test(e.message)) qPut(qGet().concat([b])); })), Promise.resolve()); }
  // a full course, not practice, not a capture subset: same test the server makes
  const counts = s => !!(s && s.over && !(s.opts && s.opts.practice) && !A.practice && s.opts && s.opts.course && s.opts.course !== 'main' && A.matchO && !A.matchO.holes);
  function afterRound(s) {
    last = null; if (!counts(s)) return null;
    const k = s.opts.course;
    if (A.online) { // the server already posted it: look ourselves up a moment later
      last = { k, online: true, p: new Promise(r => setTimeout(r, 1500)).then(() => get(k)).then(b => ({ ok: true, course: k, top: b.top, results: s.players.map((pl, i) => { const t = G.totals(s)[i], x = b.top.find(e => e.name.toLowerCase() === String(pl.name).trim().toLowerCase() && e.strokes === t.strokes); return { p: i, name: pl.name, strokes: t.strokes, toPar: t.toPar, rank: x ? x.rank : null, record: !!x && x.rank === 1 }; }) })) };
      return last; }
    const solo = s.players.length === 1, nm = myName(), body = { o: { players: A.matchO.players, seed: A.matchO.seed, opts: A.matchO.opts || {}, course: A.matchO.course }, log: s.log, mode: solo ? 'solo' : 'pass' };
    if (solo && !nm) { last = { k, needName: true, body }; return last; }
    if (solo) body.names = [nm];
    last = { k, body, p: post(body) }; return last;
  }
  function postMine(name, done) { if (!last || !last.body) return; name = String(name || '').trim().slice(0, 14); if (!name) return;
    try { localStorage.setItem('lsl-name', name); } catch (e) {} last.body.names = [name]; last.needName = false; last.p = post(last.body); done && done(last); }
  const get = k => fetch(base() + '/golf/board?c=' + encodeURIComponent(k)).then(j);
  const records = () => { if (recs && Date.now() - recsAt < 30e3) return Promise.resolve(recs); return fetch(base() + '/golf/records').then(j).then(x => { recs = x.records || {}; recsAt = Date.now(); return recs; }); };
  return { afterRound, postMine, get, records, flush, myName, get last() { return last; } };
})();
function final() {
  histSave(A.s); const bd = BOARD.afterRound(A.s);
  A.mode = 'final'; U.hud.classList.add('hide'); U.announce(null);
  const st = G.standings(A.s); SFX.applause(1.6); SFX.stinger(true);
  U.card(A.s, { final: true, hole: A.s.holes.length - 1, board: bd }); U.root.querySelector('h2').textContent = A.s.players.length > 1 ? (st[0].toPar === st[1].toPar ? 'TIED AT ' + (st[0].toPar === 0 ? 'EVEN PAR' : toPar(st[0].toPar)) : A.s.players[st[0].p].name.toUpperCase() + ' WINS') : 'FINAL · ' + (st[0].toPar === 0 ? 'EVEN PAR' : toPar(st[0].toPar));
}
// ------------------------------------------------------------------ practice tee (first PLAY): one instruction at a time
const PSTEPS = [
  { tip: 'Tap ◀ or ▶ to turn your aim (or drag the course)', done: () => A.pAimed > 40 },
  { tip: 'Roll back to set your backswing', done: () => (sw && sw.maxBack > 0.55) || !!A.lockBS },
  { tip: 'Now roll forward to hit', done: () => A.pShots >= 1 },
  { tip: 'Back-left or back-right changes the curve', done: () => A.pShots >= 2 },
  { tip: 'That\'s it. Let\'s play!', done: () => A.pT > 1.6 }
];
function practice() {
  A.practice = true; A.solo = true; A.pStep = 0; A.pShots = 0; A.pAimed = 0; A.pT = 0;
  A.s = G.newMatch({ players: [{ name: 'You', color: G.COLORS[0] }], seed: 'practice', opts: { practice: true } });
  loadHole(); aimStart(); U.hud.classList.remove('hide'); U.tip(PSTEPS[0].tip);
  U.skipBtn('SKIP PRACTICE', () => endPractice());
}
function practiceTick(dt) {
  if (!A.practice) return; const st = PSTEPS[A.pStep]; if (!st) return;
  if (A.pStep === 4) A.pT += dt;
  if (st.done()) { A.pStep++; const n = PSTEPS[A.pStep]; if (n) { if (A.mode === 'aim' || A.mode === 'swing') U.tip(n.tip); SFX.click(); } else endPractice(); }
}
function practiceNext() { A.pShots++; aimStart(); U.hud.classList.remove('hide'); const n = PSTEPS[A.pStep]; U.tip(n ? n.tip : null); }
function endPractice() { try { localStorage.setItem('lsl-practiced', '1'); } catch (e) {} U.skipBtn(null); A.practice = false; U.tip(null); startMatch(A.cfg); }
const _dm = dragMove; // track practice aiming
window.addEventListener('pointermove', e => { if (drag && A.practice) A.pAimed += 0; });

// ------------------------------------------------------------------ online (lobby.js + Net.ws). The server runs golf.js and is the authority:
// every shot comes back with the server's state, which replaces ours after the animation (snap to its resting spots).
const lobby = createLobby({ U, G, Net: window.Net, state: () => A.s, mode: () => A.mode, home: () => { A.online = null; title(); }, go: (k) => go(k), card: () => U.card(A.s, { final: true, hole: A.s.holes.length - 1, board: BOARD.last }), start: (m, net, resync, cu) => onlineStart(m, net, resync, cu), looks: () => looksChanged(), fresh: why => freshen(why) });
// cu (anytime games): {start, msgs} = the state before the shots this phone hasn't seen, and those shots to replay first
// every shot so far, replayed from the match options + the shared shot list (identical on every phone): hole, player, club, what happened
function gameLog() {
  const o = A.matchO, s0 = A.s; if (!o || !s0 || !s0.log) return [];
  let s = G.newMatch(o); const out = [], YDS = m => Math.round(m / G.YD), FTS = m => Math.round(m * G.FT);
  for (const inp of s0.log) { const h = s.h, H = G.holeOf(s); let r; try { r = G.applyShot(s, inp); } catch (e) { break; } const x = r.result;
    const club = (G.CLUB[x.club] || {}).name || x.club, putt = x.club === 'PT' || H.kind === 'putt', d = v => putt || (x.lie === 'green' && v < 20) ? FTS(v) + ' ft' : YDS(v) + ' yds';
    const what = x.holed ? (x.scoreName || 'Holed') : x.out === 'water' ? 'Water' : x.out === 'ob' ? 'Out of bounds' : G.lieName(H, x.lie) + ' · ' + d(x.endD) + ' left';
    out.push({ h, p: x.player, club, what, sub: x.sim && x.sim.carry && !putt ? 'Carry ' + YDS(x.sim.carry) + ' yds' + (x.tapIn ? ' · tap-in' : '') : x.tapIn ? 'Tap-in' : '' }); s = r.state; }
  return out;
}
// a sync that came in mid-swing or mid-flight: take it only if it is not older than where this phone already is (Dec 25 2026: an older one
// used to undo the shot just played, and it had to be hit again)
function takeSync() { const O = A.online, s = O && O.sync; if (!s) return false; O.sync = null; if (A.s && s.seed === A.s.seed && s.shotNo < A.s.shotNo) return false; const cu = unseen(s); if (cu) { A.s = cu.start; O.q = cu.msgs.concat(O.q.filter(m => m.n >= s.shotNo)); } else A.s = s; return true; }
// Jan 2 2027 (Steve: "My last hit. Didn't see anything"): he left the app in a live game, the clock hit his drive, and he came back to a ball that had
// moved with no word of it. The shots this phone never showed (this hole, the last two) are played first, and his own says why.
function unseen(st) {
  try { let s = A.s; if (!s || s.seed !== st.seed || st.over || s.over || st.shotNo <= s.shotNo) return null; let msgs = [];
    for (let i = s.shotNo; i < st.shotNo; i++) { const r = G.applyShot(s, st.log[i]); if (s.h === st.h) msgs.push({ from: st.log[i].p, input: st.log[i], n: i, state: r.state, replay: true, was: s }); s = r.state; }
    msgs = msgs.slice(-2); if (!msgs.length) return null; msgs[msgs.length - 1].state = st; return { start: msgs[0].was, msgs };
  } catch (e) { return null; }
}
function onlineStart(m, net, resync, cu) {
  if (!A.online || A.online.net !== net) { A.online = { net, q: [], sync: null }; if (!net._golf) { net._golf = true; net.onShot(x => netShot(x)); } }
  A.online.seat = net.info.seat; A.practice = false; A.solo = false; A.lastP = -1;
  A.cfg = { players: m.state.players, opts: m.state.opts }; if (m.o) A.matchO = m.o; // the game log replays the shared shot list from these options
  if (resync && A.mode === 'swing' && A.s.seed === m.state.seed && m.state.shotNo > A.s.shotNo) resetSwing();
  const idle = ['wait', 'aim', 'title', 'boot'].includes(A.mode) || !A.s;
  if (resync && A.s && A.s.seed === m.state.seed) {
    if (m.pending && (A.s.shotNo > m.state.shotNo || (!idle && A.nextS && A.nextS.seed === m.state.seed && A.nextS.shotNo > m.state.shotNo))) { A.online.sync = null; return; } // my shot is on its way again (net.js): stay where we are
    if (idle && A.s.shotNo === m.state.shotNo && A.s.turn === m.state.turn && A.s.h === m.state.h && (A.mode === 'aim' || A.mode === 'wait')) { A.s = m.state; return; } // nothing new: don't reset the aim
  }
  if (resync && !idle) { A.online.sync = m.state; return; } // mid-animation: take it at the end of this shot
  if (resync && !cu) cu = unseen(m.state);
  const newHole = !A.s || A.s.seed !== m.state.seed || A.s.h !== m.state.h || !resync;
  A.s = cu ? cu.start : m.state; A.online.q = cu ? cu.msgs.slice() : [];
  if (A.s.over) { lobby.wait(null); return final(); }
  const begun = A.s.balls.some(b => b.strokes > 0); // reopening a hole already under way: no flyover
  if (newHole && !begun && !cu) { loadHole(); flyover(); } else if (newHole) { loadHole(); U.show(null); beginTurn(); } else beginTurn();
}
function onlineTurn() {
  const O = A.online; if (takeSync() && A.s.over) return final(); drawnHole();
  const s = A.s;
  if (s.turn === O.seat) { lobby.wait(null); aimStart(); pumpNet(); if (A.mode === 'aim') { const ms = HL.w0 ? performance.now() - HL.w0 : 0; HL.w0 = 0; tell('ready to hit' + (HL.said ? '' : ' [' + String(window.LSL_BUILD || '').replace(/^\D*?build\s*/i, '').slice(0, 24) + ' ' + (navigator.standalone ? 'app' : 'browser') + (HL.why ? ', fresh start: ' + HL.why : '') + ']') + (ms > 500 && ms < 120e3 ? ' after ' + (ms / 1000).toFixed(1) + 's, ' + Math.round(HL.wf * 1000 / ms) + ' fps q' + (A.q || 0) : '')); } HL.said = 1; return; }
  A.mode = 'wait'; U.hud.classList.add('hide'); U.tip(null); U.show(null); placeForTurn(); watchCam(); camera.position.copy(cam.pos); camera.lookAt(cam.look); { const b = ballPos(); world.setBall(b.x, b.y, b.z, camera); } lobby.wait(s.turn);
  pumpNet();
}
function lateNote(away) { let e = document.getElementById('lateNote'); if (!e) { e = document.createElement('div'); e.id = 'lateNote'; e.setAttribute('role', 'status'); e.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);top:24%;z-index:30;background:#10261acc;color:#ffd23f;font:700 17px/1.3 system-ui,sans-serif;padding:10px 16px;border-radius:12px;text-align:center;width:max-content;max-width:80%;pointer-events:none'; U.root.appendChild(e); } e.textContent = away ? 'YOU WERE AWAY: the clock hit this one for you' : 'TIME RAN OUT: the clock hit this one for you'; e.hidden = false; clearTimeout(lateNote.t); lateNote.t = setTimeout(() => { e.hidden = true; }, 4500); }
function netShot(m) {
  const O = A.online; if (!O) return;
  if (m.from === O.seat && !m.auto) { // echo of my own shot: the server's state is the truth
    if (!['downswing', 'flight', 'settle', 'replay'].includes(A.mode) && A.s.seed === m.state.seed && A.s.shotNo === m.n) { if (A.mode === 'swing') resetSwing(); O.q.push(m); return pumpNet(); } // a shot this phone hasn't shown (the app was closed right after it)
    if (A.nextS && A.nextS.shotNo === m.state.shotNo && A.s.shotNo === m.n) A.nextS = m.state;
    else if (A.s.shotNo === m.state.shotNo) A.s = m.state;
    return;
  }
  const late = m.auto && m.from === O.seat; if (late && A.mode === 'swing') resetSwing(); // the clock played my shot while my thumb was rolling: show that shot, don't let me hit one that can't count (Dec 25 2026)
  O.q.push(m); pumpNet(); if (late) lateNote();
}
function pumpNet() {
  const O = A.online; if (!O || !O.q.length || !(A.mode === 'wait' || A.mode === 'aim')) return;
  const m = O.q.shift();
  if (m.n < A.s.shotNo) return pumpNet();
  if (m.n > A.s.shotNo) { A.s = m.state; O.q = []; return beginTurn(); } // missed something: snap to the server
  lobby.wait(null); U.show(null); U.tip(null); U.shotInfo(null);
  placeForTurn(); A.club = m.input.club; A.aim = m.input.aim; golfer.setClub(A.club); const b = ballPos(); golfer.place(V3(b.x, b.y, b.z), A.aim); setAimCam(true);
  let r; try { r = G.applyShot(A.s, m.input); } catch (e) { A.s = m.state; return beginTurn(); } // engine mismatch: just take the server's state
  A.inp = m.input; A.res = r.result; A.nextS = m.state; A.back = 1; A.watch = m.from !== O.seat || !!m.replay; if (m.replay && m.from === O.seat && /^auto-/.test(m.input.seed || '')) { lateNote(true); tell('shown: the shot the clock hit while away'); } A.skipShot = false; skipHint(A.watch); HL.w0 = performance.now(); HL.wf = 0;
  U.hud.classList.add('hide'); golfer.set(0.5); A.mode = 'downswing'; A.dsT = 0; A.dsFrom = 0.5; SFX.whoosh(m.input.power); ev('shots'); ev('netShots');
}
// ------------------------------------------------------------------ frame
let lastT = performance.now(), qAcc = { n: 0, sum: 0, bad: 0, cool: 0 }, fpsAcc = { n: 0, t: 0, v: 0 };
function step(dt, noRender) {
  A.t += dt; A.gameMs += dt * 1000;
  let wdt = dt;
  if (A.freeze > 0) { A.freeze -= dt; wdt = dt * 0.02; }
  practiceTick(dt); trackballFrame(dt); turnFrame(dt);
  if (drag && A.practice && A.mode === 'aim') A.pAimed = Math.max(A.pAimed, drag.moved);
  switch (A.mode) {
    case 'title': { const h = H(), gc = h.green.c, a = A.t * 0.05, c = V3(gc[0] - 30, gc[1] - 90, G.heightAt(h, gc[0], gc[1])); cam.tPos.copy(c).add(new THREE.Vector3(Math.cos(a) * 140, 38, Math.sin(a) * 140)); cam.tLook.copy(c); cam.k = 2; cam.kl = 2; if (A.t < 0.1) snap(); world.focus = c; break; }
    case 'flyover': { const f = A.fly; f.t += dt; if (f.putt) { cam.tPos.copy(f.p0).lerp(f.end, ease(Math.min(1, f.t / f.dur))); cam.tLook.copy(f.mid); cam.k = 3; cam.kl = 3; world.focus = f.mid.clone(); if (f.t > f.dur + 1.2) endFlyover(); break; } const u = Math.min(1, f.t / f.dur), uu = ease(u); cam.tPos.copy(f.curve.getPoint(uu)); const ah = f.curve.getPoint(Math.min(1, uu + 0.12)); const h = H(); cam.tLook.copy(u > 0.75 ? V3(h.pin.x, h.pin.y, G.heightAt(h, h.pin.x, h.pin.y)) : V3(ah.x, -ah.z - 0 + 0, 0).setY(0)); if (u <= 0.75) { const gx = ah.x, gy = -ah.z; cam.tLook.set(gx, G.heightAt(h, gx, gy) - (f.putt ? 1 : 4), ah.z); } cam.k = 8; cam.kl = 3; world.focus = cam.tLook.clone(); if (f.t > f.dur + 1.2) endFlyover(); break; }
    case 'aim': if (A.aimDirty) { if (H().kind === 'putt') golfer.place(golfer.group.position, A.aim); else placeGolfer(A.aim); setAimCam(); const now = nowMs(); if (!A.lastAimRef || now - A.lastAimRef > 120) { A.lastAimRef = now; refreshAim(); } if (!A.turn && !drag) A.aimDirty = false; } break;
    case 'swing': break;
    case 'downswing': { A.dsT += wdt; const dur = A.inp.club === 'PT' ? 0.22 : 0.16, u = lerp(A.dsFrom, 0.62, Math.min(1, Math.pow(A.dsT / dur, 1.6))); golfer.set(u); if (A.dsT >= dur) { golfer.set(0.62); impact(); } break; }
    case 'flight': playback(wdt); if (golfer.u < 1) golfer.set(Math.min(1, golfer.u + wdt * (A.inp.club === 'PT' ? 0.9 : 0.75))); break;
    case 'settle': A.settleT += dt; if (golfer.u < 1) golfer.set(Math.min(1, golfer.u + dt * 0.8)); else if (!golfer.reactKind && A.reactKind) golfer.react(A.reactKind); { const b = A.res.sim.rest; const bp = V3(b.x, b.y, b.z);
      if (A.settleT > 0.7 && A.res.out === 'ok' && !A.res.holed && A.res.club !== 'PT') { const h = H(), dp = new THREE.Vector3(h.pin.x - b.x, 0, -(h.pin.y - b.y)).normalize(); cam.tPos.copy(bp).addScaledVector(dp, -11).add(new THREE.Vector3(0, 4.6, 0)); cam.tLook.copy(bp).addScaledVector(dp, 12 * clamp(1 - cam.pos.distanceTo(cam.tPos) / 14, 0, 1)); cam.k = 1.3; cam.kl = 1.5; } // round 13: look at the ball while the camera swings round, then ahead to the pin
      else if (A.res.club === 'PT') { const h = H(), cp = V3(h.pin.x, h.pin.y, G.heightAt(h, h.pin.x, h.pin.y)); if (A.settleT < dt * 1.5) A.panW = 0.3; const nd = world.ball.position.clone().project(camera); if (Math.abs(nd.x) > 0.7 || Math.abs(nd.y) > 0.7) A.panW = Math.max(0, A.panW - dt * 2); // never pan the ball out of frame
        cam.tLook.lerp(A.settleT > 0.35 ? bp.clone().lerp(cp, A.panW) : bp, 1 - Math.exp(-dt * 2.2)); cam.kl = 2.6; } // putts: a small pan toward the cup, ball kept in frame // putts: a small pan to the cup
      else cam.tLook.lerp(bp, 0.05);
      if (A.res.out === 'cup') { const h = H(), g = G.heightAt(h, h.pin.x, h.pin.y), u = Math.min(1, A.settleT / 0.32); world.setBall(h.pin.x, h.pin.y, g - 0.075 * (1 - Math.pow(1 - u, 3)) + (u < 1 ? 0.008 * Math.sin(A.settleT * 46) * (1 - u) : 0), camera); } // drops with a little settle
    } if (A.settleT > restTime()) afterShot(); break;
    case 'flyby': flybyTick(dt); break;
    case 'replay': replayTick(dt); break;
    case 'drop': A.dropT += dt; if (A.dropT > 1.6) { U.announce(null); beginTurn(); } break;
  }
  // camera
  const kp = 1 - Math.exp(-cam.k * dt), kl = 1 - Math.exp(-cam.kl * dt);
  cam.pos.lerp(cam.tPos, kp); cam.look.lerp(cam.tLook, kl);
  // keep the camera above ground
  if (world.hAt) { const gz = world.hAt(cam.pos.x, -cam.pos.z) + 0.6; if (cam.pos.y < gz) cam.pos.y = gz; }
  if (A.s && A.mode !== 'title' && A.mode !== 'pose') canopyClear(cam.pos); // round 12b: never inside a tree (settle, flight, flyover, FLY-BY, replay, address)
  if (A.s && H().kind !== 'putt' && world.drawnH && A.res && (A.mode === 'settle' || (A.mode === 'flight' && A.pb && A.pb.landT != null && A.pb.t > A.pb.landT)) && A.res.club !== 'PT') { // round 13 (main course): after the landing the ball stays in the frame and in sight
    { const dv = cam.pos.clone().sub(world.ball.position); dv.y = 0; const dl = dv.length(); if (dl < 6) { if (dl < 1e-3) dv.set(1, 0, 0); dv.normalize(); cam.pos.addScaledVector(dv, 6 - dl); cam.pos.y += (6 - dl) * 0.3; cam.tPos.copy(cam.pos); } } // a ball running up to a waiting camera: the camera backs off (never closer than 6 m)
    const bpos = world.ball.position.clone().add(new THREE.Vector3(0, -0.6 * G.BALL_R * world.ball.scale.x, 0)); for (let k = 0; k < 30 && !losClear(cam.pos, bpos); k++) { cam.pos.y += 0.25; cam.tPos.y = Math.max(cam.tPos.y, cam.pos.y); }
    camera.updateMatrixWorld(); const nd = world.ball.position.clone().project(camera), edge = Math.max(Math.abs(nd.x), Math.abs(nd.y));
    if (nd.z > 1 || edge > 0.6) { const w = nd.z > 1 ? 1 : clamp((edge - 0.6) / 0.3, 0.12, 1); cam.tLook.lerp(world.ball.position, w); cam.look.lerp(world.ball.position, 1 - Math.exp(-dt * 7 * w)); } }
  if (A.s && H().kind === 'putt' && world.hAt && ['aim', 'swing', 'downswing', 'flight', 'settle', 'handoff'].includes(A.mode)) { // never inside or behind a bank: lift until the ball is in clear view
    const bpos = world.ball.position.clone().add(new THREE.Vector3(0, 0.03, 0)); for (let k = 0; k < 30 && terrainBlocks(cam.pos, bpos); k++) cam.pos.y += 0.2; }
  if (A.s && A.mode !== 'title' && A.mode !== 'pose') canopyClear(cam.pos); // again after the line-of-sight lifts above
  const lookAt = lookCam(dt);
  if ((A.mode === 'flight' || A.mode === 'replay') && !(A.res && A.res.club === 'PT')) camera.position.add(new THREE.Vector3(Math.sin(A.t * 1.3) * 0.07 + Math.sin(A.t * 3.1) * 0.025, Math.sin(A.t * 1.7 + 1) * 0.05, Math.cos(A.t * 1.1) * 0.06));
  if (A.shake > 0) { A.shake -= dt; const s = A.shake * 0.35; camera.position.add(new THREE.Vector3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s)); }
  camera.lookAt(lookAt); seeTrees(dt);
  golfer.group.visible = !['flyover'].includes(A.mode);
  world.ball.visible = world.blob.visible = A.mode !== 'flyover'; // the hole intro shows the hole, not a ball left over from the last screen
  if (A.ripples) { A.ripples = A.ripples.filter(rp => { rp[2] -= wdt; if (rp[2] <= 0) { world.decal('ripple', rp[0], rp[1]); return false; } return true; }); if (!A.ripples.length) A.ripples = null; }
  golfer.update(wdt, A.mode === 'aim' || A.mode === 'handoff' || A.mode === 'title');
  const wind = A.s ? G.windFor(A.s, A.s.shotNo) : null;
  world.update(wdt, camera, wind);
  if (A.mode === 'flight' || A.mode === 'settle' || A.mode === 'replay') world.updTrail(camera, A.mode === 'settle' ? Math.max(0, 1 - A.settleT) : 1); else world.updTrail(camera, 0);
  if (['aim', 'swing', 'handoff', 'title', 'downswing'].includes(A.mode) && A.s) { const b = ballPos(A.mode === 'title' ? 0 : null); world.setBall(b.x, b.y, b.z, camera); }
  { const onTop = !!A.s && H().kind !== 'putt' && ['aim', 'swing', 'downswing', 'handoff', 'wait'].includes(A.mode); world.ball.material.depthTest = !onTop; world.ball.renderOrder = onTop ? 3 : 0; } // round 12b: at address the ball is drawn over the soled club (from behind, a club head covers a 3 px ball); in play it hides normally
  golferFade(dt); flagFade(dt); flyBtnShow(); rkShow(dt); scoreShow(); miniShow();
  if (A.checkOn) { ballCheck(); canopyCheck(); }
  if (!noRender && !Looks.stage) renderFrame(); // (the MY GOLFER screen draws its own golfer over a still picture of the course)
}
function quality(raw) { // judged on real elapsed time, never in frame-stepped captures
  if (A.manual || A.q >= 3) return; const q = qAcc; q.cool -= raw; if (raw > 250) return; q.n++; q.sum += raw; if (q.n < 90 && q.sum < 1500) return;
  const avg = q.sum / q.n; q.n = 0; q.sum = 0;
  if (HI.can && !HI.on && !A.q) { HI.good = avg < 17.6 ? HI.good + 1 : 0; if (HI.good >= 3 && A.mode === 'aim' && !sw) { sharp(true); q.cool = 1500; return; } }
  if (HI.on && avg > 19.5 && q.cool <= 0) { q.cool = 2500; q.bad = 0; sharp(false); return; }
  if (avg > 22 && q.cool <= 0) { q.bad++; if (q.bad >= (A.q ? 2 : 1)) { q.bad = 0; q.cool = 2500; stepDown(); } } else if (avg <= 22) q.bad = 0;
}
function stepDown() { A.q++; DPR = A.q === 1 ? Math.min(DPR, 1.5) : A.q === 2 ? Math.min(DPR, 1.25) : 1; renderer.setPixelRatio(DPR); resize(); world.setQuality(A.q); console.log('quality step', A.q, 'dpr', DPR); }
// THE GAME LOOKS AFTER ITSELF (Dec 25 2026, Rick: "glitching"; his game went quiet ~30 s after a shot three times). Before, one error in a frame stopped
// the picture for good. Now: the loop always goes on; an online game that keeps failing, sticks on a shot for 45 s or loses the graphics reopens
// itself on the same game (net.js holds the last shot); the phone stays awake while you play; and it all goes to the server's pace log.
const HL = { err: 0, stuck: 0, md: '', touch: Date.now(), wl: null, why: '' }; try { HL.why = sessionStorage.getItem('lsl-why') || ''; sessionStorage.removeItem('lsl-why'); } catch (e) {}
function tell(k) { try { if (A.online && A.online.net.note) A.online.net.note(k); } catch (e) {} }
function reopen(why) { tell('REOPENING: ' + why); const r = lobby.room; if (!A.online || !r || r.phase !== 'play') return; let at = 0; try { at = +sessionStorage.getItem('lsl-reopen') || 0; sessionStorage.setItem('lsl-reopen', String(Date.now())); } catch (e) { return; }
  if (Date.now() - at < 60e3) return; const q = new URLSearchParams(location.search); q.set('game', r.code); setTimeout(() => location.replace(location.pathname + '?' + q), 300); }
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); tell('graphics lost'); if (!document.hidden) reopen('graphics lost'); else HL.gl = true; });
// Dec 27 2026 (Steve, 11:35 PM: "When I select the notification. Nothing works", "I ask for flyby and it takes me to the menus"): the installed app came back from
// sleep with every button dead until he closed and reopened it (server log: 5 times from 11:09 PM, same build as the hours before). So a wake-up from an alert,
// or after 40 s away, does that for him: a fresh start straight into the same game. Never while a shot is moving or still on its way to the server.
function freshen(why) { const r = lobby.room, n = A.online && A.online.net; if (!n || !r || r.phase !== 'play' || !['wait', 'aim', 'holecard', 'flyover', 'flyby', 'title'].includes(A.mode) || (n.unsent && n.unsent())) return false;
  let at = 0; try { at = +sessionStorage.getItem('lsl-fresh') || 0; if (Date.now() - at < 12e3) return false; sessionStorage.setItem('lsl-fresh', String(Date.now())); sessionStorage.setItem('lsl-why', why); } catch (e) { return false; }
  const q = new URLSearchParams(location.search); q.set('game', r.code); location.replace(location.pathname + '?' + q); return true; }
// where the first touches after a start or a wake-up land, and the screen sizes: goes to the server log, to prove (or not) that iOS puts them in the wrong place
// Dec 29 2026: his log showed the cause of the dead buttons: iOS can bring the app back with the page pushed 82 px down (scrollY -82), so every touch misses by 82 px
// (asking for the full screen again, tried Dec 28, did just that: removed). When the page is off its place: put it back; if it will not go, start fresh into the same shot.
const shifted = () => { const v = window.visualViewport; return Math.abs(window.scrollY) > 2 || (!!v && Math.abs(v.scale - 1) < 0.02 && Math.abs(v.offsetTop) > 2); }; let shiftN = 0;
setInterval(() => { const f = document.activeElement; if (document.hidden || A.manual === 'hold' || (f && /INPUT|TEXTAREA/.test(f.tagName)) || !shifted()) { shiftN = 0; return; }
  shiftN++; if (shiftN === 1) tell('page shifted: ' + vp()); try { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; } catch (e) {} if (shiftN === 1) resize(); if (shiftN < 3 || sw) return;
  let at = 0; try { at = +sessionStorage.getItem('lsl-shift') || 0; if (Date.now() - at < 60e3) return; } catch (e) { return; } if (freshen('page shifted')) try { sessionStorage.setItem('lsl-shift', String(Date.now())); } catch (e) {} }, 500);
const vp = () => { const v = window.visualViewport; return 'in ' + innerWidth + 'x' + innerHeight + ' scr ' + screen.height + (v ? ' vv ' + Math.round(v.height) + '@' + Math.round(v.offsetTop) : '') + ' sy ' + Math.round(scrollY) + ' ' + units(); };
// the empty strip (867x587 on a 669-high screen): what the phone says the full height is, and its safe edges, so it can be fixed on proof and not on a guess
function units() { try { const d = document.createElement('div'); d.style.cssText = 'position:absolute;visibility:hidden;width:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'; document.body.appendChild(d); const s = getComputedStyle(d), safe = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(v => Math.round(parseFloat(v))).join('/'); d.style.padding = 0; const h = ['100vh', '100lvh', '100dvh', '100svh'].map(u => { d.style.height = u; return Math.round(d.getBoundingClientRect().height); }).join('/'); d.remove(); return 'vh ' + h + ' safe ' + safe + ' out ' + outerHeight + ' html ' + document.documentElement.clientHeight; } catch (e) { return ''; } }
window.addEventListener('pointerdown', e => { if (!A.online || (HL.taps = (HL.taps || 0) + 1) > 8) return; const t = e.target, n = t && t.closest && t.closest('button,[id]'); tell('tap ' + Math.round(e.clientX) + ',' + Math.round(e.clientY) + ' on ' + ((n && (n.id || String(n.textContent).trim().slice(0, 14))) || (t && t.tagName)) + ' in ' + A.mode + ' | ' + vp() + ' late ' + Math.round(performance.now() - e.timeStamp)); }, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) { HL.away = Date.now(); tell('left the app, ' + A.mode); return; } const gone = HL.away ? Date.now() - HL.away : 0; HL.away = 0; HL.taps = 0; if (A.mode === 'swing') resetSwing(); /* never come back to a half-made swing */ if (gone > 40e3 && freshen('away ' + Math.round(gone / 1000) + 's')) return; try { window.scrollTo(0, 0); resize(); } catch (e) {} HL.touch = Date.now(); HL.stuck = 0; tell('back in the app, ' + A.mode); if (HL.gl) { HL.gl = false; reopen('graphics lost while away'); } });
window.addEventListener('pointerdown', () => { HL.touch = Date.now(); awake(); }, true);
function awake() { // keep the screen on in an online game, until 4 minutes without a touch
  const want = !!A.online && !!A.s && !A.s.over && !document.hidden && Date.now() - HL.touch < 240e3; if (!('wakeLock' in navigator)) return;
  if (want && !HL.wl) { HL.wl = 'asking'; navigator.wakeLock.request('screen').then(w => { HL.wl = w; w.addEventListener('release', () => { if (HL.wl === w) HL.wl = null; }); }, () => { HL.wl = null; }); }
  else if (!want && HL.wl && HL.wl.release) { const w = HL.wl; HL.wl = null; w.release().catch(() => {}); } }
setInterval(() => { awake(); if (A.manual || document.hidden || !A.online) { HL.stuck = 0; return; } if (!['downswing', 'flight', 'settle', 'drop', 'handoff'].includes(A.mode) || A.mode + A.s.shotNo !== HL.md) { HL.md = A.mode + (A.s ? A.s.shotNo : ''); HL.stuck = 0; return; }
  if ((HL.stuck += 5) >= 45) { HL.stuck = 0; reopen('stuck on ' + A.mode); } }, 5000);
function frameFailed(e) { HL.err++; if (HL.err === 1 && (HL.rep = (HL.rep || 0) + 1) <= 8) { tell('ERROR in ' + A.mode + ': ' + String(e && (e.stack || e.message) || e).replace(/https?:\S+\//g, '').slice(0, 150)); console.error(e); } if (HL.err === 90) reopen('errors in ' + A.mode); }
window.addEventListener('error', e => { if (e.message && !HL.seen) { HL.seen = true; tell('ERROR ' + e.message + ' ' + String(e.filename || '').split('/').pop() + ':' + e.lineno); } });
function loop() {
  if (A.manual) return;
  requestAnimationFrame(loop);
  const n = performance.now(), raw = n - lastT; lastT = n; let dt = Math.min(raw / 1000, 0.25); if (HL.w0) HL.wf++;
  if (['aim', 'flight', 'settle', 'swing', 'flyover', 'title', 'downswing'].includes(A.mode)) quality(raw);
  try { for (; dt > 0.05; dt -= 0.05) step(0.05, true); step(dt); HL.err = 0; } // a slow phone drops frames; it used to play in slow motion
  catch (e) { frameFailed(e); }
  if (QS.has('fps')) { fpsAcc.n++; fpsAcc.t += raw; if (fpsAcc.t > 500) { fpsAcc.v = Math.round(fpsAcc.n * 1000 / fpsAcc.t); fpsAcc.n = 0; fpsAcc.t = 0; U.fps(fpsAcc.v + ' fps · q' + A.q + ' · dpr ' + DPR); } }
}
if (QS.has('q')) { const q = +QS.get('q'); for (let i = 0; i < q; i++) stepDown(); }
world.load().then(() => { title(); lobby.boot(); document.getElementById('boot').classList.add('off'); requestAnimationFrame(loop); });

// ------------------------------------------------------------------ debug hook (capture scripts)
function at(x, y) { return document.elementFromPoint(x, y) || canvas; }
function pe(type, x, y, el) { (el || at(x, y)).dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true })); }
let downEl = null;
// the golfer never hides the ball: when it stands between the camera and the ball it fades to a ghost
const _gr = new THREE.Raycaster(); var _gMeshes = null, _gFade = 1;
function golferFade(dt) {
  if (!_gMeshes) { _gMeshes = []; golfer.group.traverse(o => { if (o.isMesh && o.material && ![].concat(o.material)[0].transparent) _gMeshes.push(o); }); _gMeshes.forEach(o => { o.userData.baseOpacity = o.material.opacity; }); }
  let want = 1;
  if (golfer.group.visible && A.s && ['aim', 'swing', 'downswing', 'flight', 'settle'].includes(A.mode)) { camera.updateMatrixWorld(); const bp = world.ball.position, dir = bp.clone().sub(camera.position), dist = dir.length(); dir.normalize(); _gr.set(camera.position, dir); _gr.near = 0; _gr.far = dist; _gr.camera = camera;
    if (golfer.occludes ? golfer.occludes(camera.position, dir, dist) : _gr.intersectObjects(_gMeshes.filter(o => !o.userData.thin), false).length) want = 0.3;
    if (H().kind === 'putt' && (A.mode === 'flight' || A.mode === 'settle') && camera.position.distanceTo(golfer.group.position.clone().add(new THREE.Vector3(0, 1, 0))) < 3.2) want = 0.3; } // the follow cam passes close to the golfer: ghost him rather than fill the screen with a sleeve
  _gFade += (want - _gFade) * (1 - Math.exp(-dt * (want < _gFade ? 60 : 10))); if (Math.abs(_gFade - want) < 0.01) _gFade = want; // ghost at once when he'd cover the ball, come back gently
  const tr = _gFade < 0.99; _gMeshes.forEach(o => [].concat(o.material).forEach(m => { if (m.transparent !== tr) { m.transparent = tr; m.depthWrite = !tr; m.needsUpdate = true; } m.opacity = tr ? _gFade : 1; }));
}
// the flag never hides the ball either: when the cloth is between the camera and the ball it turns see-through (round 11)
let _fFade = 1;
function flagFade(dt) {
  const f = world.flag; if (!f || world.flagPull != null) return; let want = 1;
  if (A.s && ['aim', 'swing', 'downswing', 'flight', 'settle'].includes(A.mode)) { camera.updateMatrixWorld(); f.updateMatrixWorld(); const bp = world.ball.position, dir = bp.clone().sub(camera.position), dist = dir.length(); dir.normalize(); _gr.set(camera.position, dir); _gr.near = 0; _gr.far = dist; if (_gr.intersectObject(f, false).length) want = 0.3; }
  _fFade = want < _fFade ? want : _fFade + (want - _fFade) * (1 - Math.exp(-dt * 6)); if (Math.abs(_fFade - want) < 0.01) _fFade = want;
  const m = f.material, tr = _fFade < 0.99; if (m.transparent !== tr) { m.transparent = tr; m.depthWrite = !tr; m.needsUpdate = true; } m.opacity = tr ? _fFade : 1;
}
// capture/debug (round 12b): the camera that renders this frame is not inside a tree's canopy or hugging its trunk (unpadded)
function canopyCheck() { if (!A.s || A.mode === 'title' || A.mode === 'pose') return; const p = camera.position, c = treeAt(p.x, -p.z, p.y, 0); A.canN = (A.canN || 0) + 1;
  if (c) A.checkLog.push({ hole: A.s.h + 1, mode: A.mode, club: A.club, k: 'canopy', v: c.t.type + '@' + c.hd.toFixed(2) + '/' + c.rz.toFixed(2), x: +p.x.toFixed(1), y: +(-p.z).toFixed(1), surf: '' }); }
// capture/debug: is the drawn ball sitting on the drawn turf, in view and unoccluded, on the surface the engine reports?
// Enabled by the capture harness (A.checkOn); failures pile up in A.checkLog. Runs once per frame.
const _rc = new THREE.Raycaster(), _dn = new THREE.Vector3(0, -1, 0);
function ballCheck() {
  const m = A.mode, s = A.s; if (!s || !world.terrain) return;
  const atAddr = m === 'aim' || m === 'swing' || m === 'downswing', rolling = m === 'flight' && A.res && (A.res.club === 'PT' || (A.pb.landT != null && A.pb.t > A.pb.landT));
  const resting = m === 'settle' && A.res && A.res.out !== 'cup';
  if (!atAddr && !rolling && !resting) return;
  const h = H(), B = world.ball, sc = B.scale.x, x = B.position.x, y = -B.position.z, ez = B.position.y - G.BALL_R * sc;
  const surf = G.surfaceAt(h, x, y); if (surf === 'water') return;
  if (A.res && A.res.out === 'cup' && m !== 'aim' && Math.hypot(x - h.pin.x, y - h.pin.y) < G.CUP_R) return; // dropping into the cup: below the turf by design
  const eh = G.heightAt(h, x, y), dh = h.kind !== 'putt' && world.drawnH ? world.drawnH(x, y) : eh, sunk = h.kind !== 'putt' ? (world.ballSink || 0) : 0, onGround = Math.abs(ez - eh) < 0.006 || (h.kind !== 'putt' && Math.abs(ez + Math.max(sunk, G.surfaceAt(h, x, y) === 'sand' ? 0.006 : 0) - dh) < 0.004); // rolling / at rest on the ground (main course: drawn on the mesh, round 12)
  const tag = (A.s.h + 1) + ':' + m + ':' + (A.res && m !== 'aim' ? A.res.club : A.club), fail = (k, v) => { A.checkLog.push({ hole: s.h + 1, mode: m, club: tag.split(':')[2], k, v, x: +x.toFixed(2), y: +y.toFixed(2), surf }); };
  A.checkN = (A.checkN || 0) + 1;
  if (!B.visible) fail('hidden', 1);
  // 1) on the drawn turf: ray straight down onto the terrain mesh
  if (onGround && sunk < 0.02) { _rc.set(new THREE.Vector3(B.position.x, B.position.y + 20, B.position.z), _dn); _rc.near = 0; _rc.far = 60; const hit = _rc.intersectObject(world.terrain, false)[0];
    if (!hit) fail('noTurf', 1); else { const err = ez - hit.point.y; A.checkMax = Math.max(A.checkMax || 0, Math.abs(err)); if (Math.abs(err) > 0.02) fail('turf', +err.toFixed(3)); } }
  // 2) in the frustum and past the near plane
  camera.updateMatrixWorld(); const ndc = B.position.clone().project(camera), dist = camera.position.distanceTo(B.position);
  if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1 || ndc.z > 1 || dist < camera.near + 0.05) fail('offscreen', [+ndc.x.toFixed(2), +ndc.y.toFixed(2), +dist.toFixed(2)]);
  if (h.kind === 'putt' && world.hAt) { const gz = world.hAt(camera.position.x, -camera.position.z); if (camera.position.y < gz + 0.5) fail('camLow', +(camera.position.y - gz).toFixed(2)); if (terrainBlocks(camera.position, B.position.clone().add(new THREE.Vector3(0, 0.03, 0)))) fail('terrainBlocks', 1); }
  // 3) not occluded (at address and on putts): the first opaque thing on the camera->ball ray is the ball
  if (atAddr || (rolling && A.res.club === 'PT' && A.pb.t > 0.3) || resting) { world.scene.updateMatrixWorld(); world.scene.traverse(o => { if (o.isSkinnedMesh) o.skeleton.update(); }); const dir = B.position.clone().sub(camera.position).normalize(); /* (frame-stepped captures skip renders: bring every matrix, skin bones included, up to date first, as a render would) */ _rc.set(camera.position, dir); _rc.near = camera.near; _rc.far = dist + 1;
    const gBox = !!golfer.occludes; // the realistic golfer is tested against his posed bone boxes (the CPU skinned-mesh raycast can disagree with what the GPU draws)
    const cands = []; world.scene.traverseVisible(ob => { const mt = ob.material && [].concat(ob.material)[0]; if (!ob.isMesh || ob === B || ob === world.blob || ob.userData.thin || (ob.geometry && ob.geometry.isInstancedBufferGeometry) || (gBox && ob.isSkinnedMesh)) return; if (mt && (mt.transparent || mt.depthWrite === false)) return; cands.push(ob); }); _rc.camera = camera;
    const hits = _rc.intersectObjects(cands, false);
    if (gBox && golfer.group.visible && _gFade > 0.5 && golfer.occludes(camera.position, dir, dist - G.BALL_R * sc * 1.2, 0)) fail('occluded', 'golfer-boxes');
    if (hits.length && hits[0].distance < dist - G.BALL_R * sc * 1.2) fail('occluded', (hits[0].object.name || ((() => { let p = hits[0].object; while (p) { if (p === golfer.group) return 'golfer-' + hits[0].object.geometry.type; p = p.parent; } return ''; })()) || hits[0].object.type + ':' + hits[0].object.geometry.type + ':' + hits[0].object.material.type + ':' + (hits[0].object.material.color ? hits[0].object.material.color.getHexString() : '')) + '/' + ((hits[0].object.parent && hits[0].object.parent.name) || '') + '@' + hits[0].distance.toFixed(2) + '/' + dist.toFixed(2) + ' at ' + hits[0].point.toArray().map(v => v.toFixed(2)).join(',')); }
  // 3b) round 12b (main course): at address the ball reads by the clubface — sample 7 points across its on-screen disk; at least 4 must
  // not be covered by the golfer, his club or the aim preview (a ghosted golfer doesn't count)
  if (atAddr && m === 'aim' && h.kind !== 'putt') { world.scene.updateMatrixWorld(); const rad = G.BALL_R * sc, cR = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), cU = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), cov = [];
    if (B.material.depthTest !== false) golfer.group.traverseVisible(o => { const mt = o.material; if (o.isMesh && mt && mt.depthWrite !== false && !(mt.transparent && mt.opacity < 0.5)) cov.push(o); }); AP.group.traverseVisible(o => { if (o.isMesh) cov.push(o); }); // a ball drawn over the club (address) can only be covered by what renders after it: the aim preview
    let vis = 0, by = ''; const SP = [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6], [0.42, 0.42], [-0.42, 0.42]];
    SP.forEach(([a, c]) => { const t = B.position.clone().addScaledVector(cR, a * rad).addScaledVector(cU, c * rad), dir = t.clone().sub(camera.position), dl = dir.length(); dir.normalize(); _rc.set(camera.position, dir); _rc.near = camera.near; _rc.far = dl; const hit = _rc.intersectObjects(cov, false)[0]; if (hit && hit.distance < dl - rad * 0.9) { if (!by) by = hit.object.geometry.type; } else vis++; });
    A.addrN = (A.addrN || 0) + 1; A.addrMin = Math.min(A.addrMin == null ? 1 : A.addrMin, vis / SP.length); if (vis < 4) fail('covered', vis + '/7 by ' + by); }
  // 4) the painted surface under the ball is the one the engine reports (within one texel)
  if ((atAddr || resting) && world.splatAt) { const pc = h.kind === 'putt', cls = k => k === 'tee' ? (pc ? 'green' : 'fringe') : k === 'ob' ? (pc ? 'path' : 'deep') : k === 'bank' ? 'fringe' : k === 'rail' ? 'deep' : k; const want = cls(surf); let ok = false;
    for (let dx = -0.3; dx <= 0.3 && !ok; dx += 0.3) for (let dy = -0.3; dy <= 0.3 && !ok; dy += 0.3) ok = world.splatAt(x + dx, y + dy) === want; if (!ok) fail('surface', world.splatAt(x, y) + '!=' + want); }
}
window.__golf = { sharp,
  A, G, U, world, golfer, camera, swingFrom, strokeFrom, auto, zoneOf, howto: () => A.howto, tbs: () => TBS,
  mode: () => A.mode, s: () => A.s, res: () => A.res, evc: () => Object.assign({}, A.evc), nextSeed: () => QS.has('seed') ? 'cap' + QS.get('seed') + '-' + A.seedN : null,
  advance(n, ms, norender) { if (!A.manual) { A.manual = true; } ms = ms || 1000 / 30; for (let i = 0; i < n; i++) step(ms / 1000, norender || i < n - 1); },
  render: () => renderFrame(),
  info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures }),
  down(x, y) { downEl = at(x, y); pe('pointerdown', x, y, downEl); }, move(x, y) { pe('pointermove', x, y, window); }, up(x, y) { pe('pointerup', x, y, window); },
  tap(x, y) { const el = at(x, y); pe('pointerdown', x, y, el); pe('pointerup', x, y, window); el.click && el.click(); },
  rect(sel) { const e = typeof sel === 'string' ? document.querySelector(sel) : sel; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; },
  histSave: st => histSave(st), // captures: save a finished match to Games Played
  watch: () => { A.mode = 'wait'; U.hud.classList.add('hide'); placeForTurn(); watchCam(); camera.position.copy(cam.pos); camera.lookAt(cam.look); camera.updateMatrixWorld(); const b = ballPos(); world.setBall(b.x, b.y, b.z, camera); }, // captures: the online waiting view
  flyby: () => startFlyby(), camPose: () => ({ pos: cam.pos.toArray(), look: cam.look.toArray(), cp: camera.position.toArray() }),
  treeAt: (x, y, z, pad) => treeAt(x, y, z, pad || 0), // captures (round 12b): is this point inside a (padded) tree canopy?
  place(x, y, lie) { const b = A.s.balls[A.s.turn]; b.x = x; b.y = y; b.lie = lie || G.surfaceAt(H(), x, y); b.strokes = Math.max(1, b.strokes); aimStart(); }, // captures (round 12): put the ball anywhere and address it
  q: () => A.q, fps: () => fpsAcc.v, start: cfg => startMatch(cfg), // captures: start a match directly (cfg.holes = a subset)
  q: () => A.q, fps: () => fpsAcc.v,
  final: () => final(), // tests: show the final card for the current (finished) round
  onlineStart: (...a) => onlineStart(...a), // tests: a match with a stand-in connection
  shoot: inp => shoot(Object.assign({}, inp)), // captures: fire a planned shot straight into the real impact/playback path
  check(on) { A.checkOn = on; A.checkLog = A.checkLog || []; }, checkLog: () => ({ n: A.checkN || 0, max: A.checkMax || 0, fails: A.checkLog || [], addrN: A.addrN || 0, addrMin: A.addrMin == null ? null : A.addrMin, canN: A.canN || 0 })
};
