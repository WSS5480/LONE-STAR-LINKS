# Games server (Lone Star Links online; later Rio Showdown and Hold the Fort)

One always-on Node web service plus one Render Postgres. Everything is namespaced by game (`golf` now), so the other
two games can share the same service and database later.

- `server.js`: HTTP `GET /healthz`, `GET /push/key` (VAPID public key or null) and WebSocket `/golf/ws`
- `rooms.js`: rooms, seats, turn timer, reconnect. The server runs `../golf.js` (`applyShot`) as the authority.
- `store.js`: Postgres when `DATABASE_URL` is set, in-memory otherwise. Tables are created on boot:
  `games_rooms (game, code, state jsonb, updated_at)` (one row per room), `games_results` (finished matches) and
  `games_push (game, code, seat, endpoint, keys, updated_at)` (turn-alert subscriptions, one row per phone per seat;
  deleted when the push service answers 404/410). Reads are always by `(game, code)` / `(game, code, seat)`, never a
  table scan. Rooms and push rows untouched for 14 days are deleted hourly (pending games wait for friends to join).
- The server loads the engine from the repo (`../golf.js`, `../net.js`), not a copy. Deploy the server and the static
  site from the same commit so both run the same rules. If they differ, phones still snap to the server's state,
  but the ball flight a phone shows may not match where the ball ends up.

## Run locally

```
cd server && npm install && npm start        # ws://localhost:10000/golf/ws, in-memory store
node rooms.test.js                            # room logic + a real WebSocket round trip
cd .. && node build.js && node server/e2e.js  # two headless phones end to end (Playwright)
```

Open the game with `?server=ws://localhost:10000` to point it at a local server. That override only accepts localhost.

## Render setup (nothing has been created yet)

1. **Postgres**: New → Postgres. Name `games-db`, same region as the web service. When it is ready, copy its
   **Internal Database URL**.
2. **Web service**: New → Web Service, connect this repo, branch `main`.
   - Language / runtime: **Node** (the native runtime, not Docker. Docker can't see `../golf.js`)
   - Root Directory: `server`
   - Build Command: `npm install`
   - Start Command: `node server.js`
   - Health Check Path: `/healthz`
   - Instance type: a paid always-on instance. Free instances sleep, and a sleeping server drops every match.
   - Build Filters → Included Paths: `server/**`, `golf.js`, `net.js` (so engine changes redeploy the server)
3. **Environment variables** on the web service (exact names):

| Name | Value |
|---|---|
| `DATABASE_URL` | the Postgres **Internal Database URL** |
| `ALLOWED_ORIGINS` | `https://rio-showdown.onrender.com` |
| `NODE_VERSION` | `22` |
| `VAPID_PUBLIC_KEY` | public key from `npx web-push generate-vapid-keys` |
| `VAPID_PRIVATE_KEY` | private key from the same command (secret) |
| `VAPID_SUBJECT` | `mailto:` + an address you read, e.g. `mailto:you@example.com` |

   `PORT` is set by Render automatically, so don't add it. `ALLOWED_ORIGINS` is a comma list of site origins
   (scheme + host, no path). If it is empty, any site can connect, which is only OK for local testing.
   Optional: `GOLF_ENGINE` is the path to golf.js (default `../golf.js`).
   Turn alerts (Web Push) are on only when all three `VAPID_*` vars are set; without them the server runs normally,
   `/push/key` returns `{"key":null}` and the game never shows the notification prompt. Make the keys once
   (`cd server && npx web-push generate-vapid-keys`) and never change them: changing them breaks every saved subscription.
4. Check: `https://<service>.onrender.com/healthz` should return `{"ok":true,"store":"postgres",...}`.
5. **Switch the game on**: in `net.js`, set `var SERVER = 'https://<service>.onrender.com';`, rebuild
   (`node build.js`) and ship `dist/` as usual. While `SERVER` is empty, the ONLINE button shows "Online is not switched on yet".

## Game modes and timers (rooms.js defaults)

Chosen when the game is created:
- **Take turns anytime** (default): no timers and no auto-shots. Each player plays when they open the game; the server
  just holds the state. The next player gets a "your turn" push every time.
- **Play live**: everyone on at once, with the timers below. Turn pushes only go to players who aren't connected.

Pushes are sent when a player joins (to the others), when the host starts, on your turn, and when the game finishes.
Tapping one opens that game (`./?game=CODE`). A player who taps LEAVE GAME mid-match has their turns auto-played, so
nobody waits on them.

Live-mode timers:

- An online player who doesn't swing within 90 s gets an automatic shot (suggested club, at the pin, 80% power, or a
  distance-matched putt).
- A player who drops: their turn auto-plays after 20 s. They can rejoin their seat at any time while the room exists,
  using the token stored on their phone (`REJOIN ROOM XXXX`).
- Lobby seats are never dropped for being away (a game stays pending until everyone joins and the host starts); only
  LEAVE GAME frees a seat.
- When nobody is connected, a room leaves memory after 15 min (live games in play after 2 h) and reloads from Postgres
  by code when someone opens it. Rows are kept for 14 days of inactivity (finished games too, so My Games can show them).
