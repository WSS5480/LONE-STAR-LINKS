# HANDOFF — Lone Star Links (working title) — original 3D arcade golf for phones

Keep this file in the repo root and update it in the same commit as every change.

## 1. Start here: how Steve works

- Steve (owner) is terse, often dictates by voice on his phone. Answer first, phone-length.
- He judges look, motion and touch feel. He has rejected builds as "too basic" / "not realistic". Check every screen at phone width (390x844 and 360x640) before showing him.
- Nothing goes live without Steve saying "ship it" in that turn. No remote exists yet; the manager commits locally.
- One written instruction on screen at a time (he complained about doubled instructions).
- Summary numbers drill down to their detail with a Back button. No sideways-scrolling tables: wrapped cards. Table headers line up with their columns.
- To-do lists are numbered with tappable links and steps. Render settings: exact env var names, each value in its own copy box.
- The session holder is the manager; it hires coders/reviewers. All agents run on Opus 5.5.
- Never use the Golden Tee name, logo, course names, hole layouts, sounds or UI. This is an original game in that style.

## 2. What it is (Dec 6 2026 vertical slice)

Three original holes at "Resaca Ranch" (Rio Grande Valley, Texas), fully playable on a phone, 1–4 players pass-and-play:
1. **The Resaca** — par 4, 388 yd. An old river bend (resaca) runs down the right and wraps the front-right of the green.
2. **Mesquite Drop** — par 3, 153 yd from a tee 13 m above the green, over desert scrub, green pinched by sand.
3. **Rattlesnake Cut** — par 5, 498 yd dogleg left. Safe route around, or carry the mesquite thicket (~245 yd) to the cut and reach in two; pond front-left of the green.

## 3. Files

- `golf.js` — pure engine (UMD: `require` in node, `window.Golf` in the page). Course data + procedural heightmap/surfaces, trees as colliders, ball flight (drag, Magnus, wind gradient, spin decay), bounce/roll/cup/lip-out/flagstick/trees/water/OB/plugged lies, clubs (calibrated carry table), lies, shot types, rules (stroke play, stroke limit = 2×par+1, no gimmes, score names, style points), closest-to-pin, skins, turn order, `applyShot`, `replay`, `predict`. Fixed timestep 1/240 s, deterministic from the shot seed, emits events.
- `golf.test.js` — `node golf.test.js` (97 checks incl. net). Run before every commit.
- `net.js` — online seam: transport interface (`join/leave/sendShot/onShot/onPresence`), in-memory loopback hub, `ghost` replayer, `matchSync` glue, `roomCode(r, n)`, and `Net.ws` = the real WebSocket transport (auto-reconnect with the seat token). **`var SERVER = ''` in net.js is the one config constant for the games server address** (empty = online off).
- `src/lobby.js` — online lobby screens (name → CREATE ROOM / JOIN WITH CODE → lobby with share-the-code → host START), the in-play "Waiting for <name>" banner and the reconnecting pill. Its CSS is injected by the file itself.
- `server/` — the games server (Node ≥18, deps `ws` + `pg` only, own package.json; the static build still needs no npm). `server.js` (HTTP `/healthz`, WS `/golf/ws`, `ALLOWED_ORIGINS`), `rooms.js` (rooms/seats/turns/timeouts/reconnect, runs `../golf.js` as the authority), `store.js` (Postgres via `DATABASE_URL` or in-memory), `rooms.test.js` (48 checks), `e2e.js` (two headless phones, 19 checks), `README.md` (exact Render setup).
- `src/index.html` — shell + all CSS. `src/main.js` — app: loop, screens/flow, trackball input, shot playback, cameras, cues, auto quality, practice tee, debug hook `window.__golf`.
- `src/world.js` — Three.js world per hole: terrain mesh + splat shader (crisp antialiased surface edges, first-cut band, mow stripes that follow the route, two-scale photo grass + macro colour, baked long tree shadows/AO/bunker lips), photo sky dome (fog/ambient colours sampled from it), water reflecting the same sky with reeds and a wet edge, far ridges with tree lines, photo cut-out trees/brush/reeds/tufts as camera-facing instanced billboards from one atlas (one draw call, wind sway), landmarks (windmill, water tower, ranch fence on the OB line, yardage posts, gallery rope, cart), flag/cup/tee markers, ball/shadow/trail, aim marker/arc, green-read grid + slope flow dots, particles, decals.
- `src/golfer.js` — the golfer: ONE skinned mesh (body = smooth lofted parts on 16 bones, vertex colours, cloth normal map, warm rim; joints at knees/elbows/wrists/waist blended from a straight bind pose) + shaft, grip, head and a soft contact shadow (5 draw calls). Rig: swing-plane arms/club, spine/hip turn, IK elbows/knees; keys (address, takeaway, set, top, hips-first transition, impact, extension, finish) are Catmull-Rom interpolated; putting stance and stroke are separate. `update()` adds breathing and a waggle at address; `react('pump'|'slump'|'watch')` after the shot (great shot / water-OB-pickup / otherwise).
- `src/tex.js` — procedural textures + painted-art data swap. `src/sfx.js` — WebAudio synth (no audio files). `src/ui.js` — HUD and screens. `src/auto.js` — shot planner for the capture scripts.
- `src/vendor/three.module.min.js` — Three.js r170, vendored (MIT). No npm at build time.
- `build.js` — `node build.js` → `dist/` (relative URLs only; serves from `/golf/`). `pwa/` — manifest, icons, service worker (precache list + version stamped by build).
- `cap.js` — `node cap.js shots [w h]` (DPR 2 stills to `shots/`), `node cap.js video [w h]` (~60 s highlight webm). `tools/look.js` — quick stills for visual iteration.

## 4. How it works

- **State**: a plain JSON object. Only `Golf.applyShot(state, input)` changes it. Input = `{ p, club, aim, power, path, type, seed }`. A match = `newMatch({players, seed, opts})` + the ordered inputs (`state.log`). `Golf.replay(o, inputs)` rebuilds any match. Online: every phone applies the same inputs (see net.js). Caveat: floating point across different JS engines could in theory drift on a lip-out; for online, have the host also send the resting spot and snap to it.
- **Swing** (`main.js` `swingFrom`): thumb down on the trackball, pull down = backswing (sets the power cap, golfer takes the club back live, faint shape preview shows where that power + the sideways pull would go), flick up = downswing. Flick speed (measured over the forward stroke only) sets how much of the cap you get: full at ≥ 1.15% of pad radius per ms (~1 px/ms on a 168 px pad); a very fast flick at full pull overswings up to +6% with extra scatter. Flick angle: ±26° = full hook/slice (up-left draws, up-right fades). Putts: pull = distance on the putt scale (`Golf.puttScale`, adapts to the putt length), flick only needs to be a flick.
- **Aim**: drag left/right anywhere on the course (0.0026 rad/px, putts 0.0011). Club ▲▼, shot type NORMAL / PUNCH / FLOP (flop only with wedges). Putting shows distance, uphill/downhill in inches and which way it breaks, with slope flow dots on the green; READ adds the height-coloured grid and an overhead camera.
- **Cameras**: flyover (Catmull-Rom over the route, skippable), aim (behind the golfer), chase (ball gets a soft glow + min 3.4 px size in flight), landing cut for shots over ~110 m (camera waits ahead of / beside the landing spot, chosen to avoid trees), short-game ride-along, putt cam, green read (READ), settle view behind the ball looking at the pin. Great shots (style ≥ 25, hole-outs, long putts) offer ▶ REPLAY: same flight from a tower cam down the line (putts: low cam behind the cup). Hit-stop 75 ms + camera kick + haptics on impact; slow motion near the cup.
- **Auto quality**: real elapsed frame time averaged ~1.5 s; over 22 ms steps down: L1 DPR ≤1.5 + 512 shadow map, L2 DPR ≤1.25, 70% trees, no tufts, simple water, L3 DPR 1, no real-time shadows. `?q=N` forces a level, `?fps=1` shows fps. Frame-stepped captures never step down.
- **Art in the repo** (Dec 6 round 2): `art/tex/{grass_fairway,grass_rough,grass_deep,green,sand,cart_path}.jpg` (512 px seamless) and `art/tex/sky.jpg` (wide photo, sun low on the right; mapped as a dome mirrored every 180°, its sun placed at the light's azimuth — `SUN_AZ`/`SUN_EL` and `SKY` in world.js). `art/trees/{oak,mesquite,palm,bush}.webp` cut-outs are packed into the billboard atlas at boot (`W.load`); billboard sizes come from the engine tree colliders, so what you see is what the ball hits.
- **Post**: scene renders to a 4x MSAA half-float target, then bloom (from its mips), vignette and ACES on the way to the screen (quality levels 0–1; `?nopost` disables).
- **Data swaps** (no code change): drop `art/tex/<name>.jpg|png|webp` with names `grass_fairway, grass_rough, grass_deep, green, sand, bark, leaves, water_normal, sky, cart_path` and rebuild. Tiles should be seamless; `sky` is equirectangular; `leaves` is used as colour over the drawn leaf alpha. `art/golfer.webp` + `art/golfer.json` (`{cols, rows, frames, height, anchorX, offsetX}`, frames = the swing from address to finish seen from behind) replaces the procedural golfer with a billboard sheet (untested with real art).
- **URL flags**: `?seed=N` deterministic seeds (captures), `?nopractice`, `?fps=1`, `?q=N`.

- **Online** (Dec 6 2026, see `server/README.md`): host creates a room → 4-letter code; 2–4 players join by code with name + ball colour; host taps START. The server builds the match (`newMatch`) and runs every shot through `golf.js applyShot`; it broadcasts `{input, n, state}` to everyone. Each phone animates the shot from the input locally (same engine) and then takes the server's state (snap to the server's resting spots; fixes the float-drift caveat). Shooter animates instantly and sends its input with the shot number; a stale shot gets a resync. Non-active players see "Waiting for <name>" and watch the shot play out. Turn timer: 90 s online / 20 s after a drop → server plays an auto shot (suggested club at the pin, 80% or a distance-matched putt), so nobody freezes the match. Reconnect: seat token in localStorage (`lsl-online`); the transport resumes on its own after a drop, and after a reload the ONLINE screen offers REJOIN ROOM XXXX; the server sends `{o, state}` (state.log replays with `Golf.replay`). Rooms persist to Postgres (`games_rooms`, one row per room by (game, code)); finished matches go to `games_results`. Online skips the practice tee and pass-the-phone screens. `main.js` hooks: `onlineStart / onlineTurn / netShot / pumpNet`, mode `'wait'`.
- Local online test: `cd server && npm install && node rooms.test.js`, then `node build.js && node server/e2e.js` (stills `shots/online-*.png`). Page flag `?server=ws://localhost:PORT` (localhost only).

## 5. Decisions (date, decision, reason)

- Dec 6 2026 — Original game "Lone Star Links" (not locked), course "Resaca Ranch". Reason: Golden Tee is someone else's trademark.
- Dec 6 2026 — Three.js r170 vendored as the ES module build; game code is ES modules + two classic scripts (engine, net). Reason: no npm at build time, relative URLs for `/golf/`.
- Dec 6 2026 — Stroke limit 2×par+1, gimmes off, OB = stroke and distance, water = drop on the pin–entry line behind the hazard. Reason: spec + real rules.
- Dec 6 2026 — Club carries calibrated by bisection to a table (driver 252 yd carry at full power, LW 72). Reason: realistic distances, tested.
- Dec 6 2026 — Flick speed measured over the forward stroke only, so pausing at the top does not cost power. Reason: touch feel.
- Dec 6 2026 — Online on Render (Steve's call, not Supabase): one always-on Node web service + Render Postgres shared later with Rio Showdown and Hold the Fort; everything namespaced by game (`golf`). Static client stays at https://rio-showdown.onrender.com/golf/ ; server is a separate origin set by the single constant `SERVER` in net.js; origin allow-list via env `ALLOWED_ORIGINS`.
- Dec 6 2026 — Server-authoritative: the server runs the repo's `golf.js` (not a copy) and its state wins. Reason: no drift between phone JS engines; one source of truth for scores; engine changes by other coders flow through.
- Dec 6 2026 — Timeouts auto-play a sensible shot rather than adding a "pick up" rule to golf.js. Reason: no rule change in the engine; the auto shot is just another input in the log, so replay still works.
- Dec 6 2026 — Shooter's seed is accepted by the server (validated format). Reason: the shooter animates with zero latency. Trade-off noted in open items.
- Dec 6 2026 — Storage: reads only by (game, code) or the indexed `updated_at` sweep; results in their own table. Reason: owner's lesson from another app (never read a whole table, no growing logs next to player rows).

## 6. Change log

- Dec 6 2026 — Online multiplayer (Coder G): `server/` (ws + pg, server-authoritative golf.js, rooms, reconnect, turn timeouts, /healthz), `Net.ws` transport, `src/lobby.js` lobby + waiting banner, ONLINE button live (shows "not switched on yet" while `SERVER` is empty). Tests: rooms 48, e2e 19 (two headless phones). Not deployed.
- Dec 6 2026 — Build 1 (vertical slice): engine + tests, net seam, renderer, golfer rig, HUD/screens, practice tee, pass & play, scorecard drill-down, great-shot replay, captures.
- Dec 6 2026 — Round 3 (manager: golfer read as a mannequin): golfer rebuilt as one skinned mesh with anatomy silhouettes, real cap/collar/placket/belt/creased trousers/shoes, blended joints, eased swing, idle waggle and post-shot reactions; water splash = column + crown drops + mist + three expanding rings; tee and putt cameras pulled back, softer shadow (shadow intensity 0.72).
- Dec 6 2026 — Round 2 realism pass (manager: "reads as a tech demo"): photo textures/sky/tree cut-outs wired, denser framing tree lines in the engine (~470/320/630 trees per hole, colliders match the billboards), rolling fairways, mounds along the rough and round the greens, raised tees, deeper bunkers with lips, landmarks, warm sun from the right at 30°, post bloom/vignette, rebuilt golfer details (polo with collar and sleeve bands, ears/nose/hair, soled shoes, glove, thicker shaft), lower tee camera, ground-level landing cam, handheld drift in flight, putt follow cam moved off the golfer, green roll tuned (hybrid ~13 yd, 5i ~9, 7i ~4, PW ~1, SW checks ~2).
- Dec 6 2026 — Tuning from the captures: backspin sign fixed (it was adding roll), fairway/rough friction raised (drives roll ~10–45 yd, PW ~2 yd, SW checks), greens flattened to ~1–1.5% tilt, slow balls always drop, putt scale min 2.2 m so tap-ins are possible, tiny putt pulls allowed (2% of the pad), bunker-lip grace right after impact.

## 7. Open items / known issues

1. Online: built and tested locally (Dec 6 2026) but NOT deployed — no Render service/DB exists; `SERVER` in net.js is empty so ONLINE shows "Online is not switched on yet". Steve still has to free a Render slot (25-service limit) and follow `server/README.md`. Weak/untested: real phones on real networks; Postgres path never run against a live DB (only the in-memory store is tested); only 2-player e2e and only the first shots of hole 1 driven through browsers (the full-match/timeout paths are covered at the room-logic level); shooter-chosen seed could in theory be farmed by a cheater; a shot sent while the socket is down is lost and the player re-hits after the resync; mid-match the turn timer keeps running while a player reads the hole card/flyover (90 s); no spectators, chat, rematch button or room browser; client and server must ship the same golf.js.
2. Golfer is still procedural geometry (no painted sheet); the generated sheet was unusable.
3. Golfer is stylised procedural geometry (simple face); a sculpted rigged model would raise realism further.
4. Real-device FPS not measured yet (captures run on a software GPU). Aim view (round 2) is ~137k triangles / ~132 draw calls including the shadow pass (round 3: the golfer is now 5 draw calls).
5. Name not locked; check trademarks/App Store before locking.

## 2026-12-06 — Round 4 (golfer only)
- Root cause of the mannequin look: every lofted body part was wound inside-out (inner walls showing, sleeves hidden). Winding flipped in `src/golfer.js`.
- Pelvis/belt/shirt are one surface; short-sleeve polo with collar and band; face has nose, brows, eyes, lips; thicker neck; longer hands.
- Round 3 (84a03b1) is live at https://rio-showdown.onrender.com/golf/ ; round 4 is NOT live until Steve says "Ship it" (copy `dist/` to `golf_site/` in RIO-SHOWDOWN `main`, `git add -f`).
- Still off: putting stance too crouched, face cartoon-simple up close, mitten hands, thin cap brim.
- Online multiplayer: Steve chose Render (not Supabase), one shared server + Postgres for all three games; blocked on the 25-service limit until he picks Retire / Upgrade / Share.
