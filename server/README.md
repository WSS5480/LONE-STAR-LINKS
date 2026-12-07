# Games server (Lone Star Links online; later Rio Showdown and Hold the Fort)

One always-on Node web service plus one Render Postgres. Everything is namespaced by game (`golf` now), so the other
two games can share the same service and database later.

- `server.js`: HTTP `GET /healthz` and WebSocket `/golf/ws`
- `rooms.js`: rooms, seats, turn timer, reconnect. The server runs `../golf.js` (`applyShot`) as the authority.
- `store.js`: Postgres when `DATABASE_URL` is set, in-memory otherwise. Tables are created on boot:
  `games_rooms (game, code, state jsonb, updated_at)` (one row per room) and `games_results` (finished matches).
  Reads are always by `(game, code)`. Stale rooms (24 h untouched) are deleted hourly.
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

   `PORT` is set by Render automatically, so don't add it. `ALLOWED_ORIGINS` is a comma list of site origins
   (scheme + host, no path). If it is empty, any site can connect, which is only OK for local testing.
   Optional: `GOLF_ENGINE` is the path to golf.js (default `../golf.js`).
4. Check: `https://<service>.onrender.com/healthz` should return `{"ok":true,"store":"postgres",...}`.
5. **Switch the game on**: in `net.js`, set `var SERVER = 'https://<service>.onrender.com';`, rebuild
   (`node build.js`) and ship `dist/` as usual. While `SERVER` is empty, the ONLINE button shows "Online is not switched on yet".

## Timers (rooms.js defaults)

- An online player who doesn't swing within 90 s gets an automatic shot (suggested club, at the pin, 80% power, or a
  distance-matched putt).
- A player who drops: their turn auto-plays after 20 s. They can rejoin their seat at any time while the room exists,
  using the token stored on their phone (`REJOIN ROOM XXXX`).
- In the lobby, a player who drops keeps their seat for 60 s.
- When everybody has gone, or the match is over, the room leaves memory after 15 min. An unfinished room stays in
  Postgres for 24 h, so players can still resume it, even after a server restart.
