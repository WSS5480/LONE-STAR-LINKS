// Scripted full-swing player (round 13) for the tests and design checks: plans club, aim and power for the player to move with the
// exact seed applyShot will use (searches applyShot itself, so the plan's result is the result). Putts use Golf.puttLine.
// planShot(G, s, seed) -> input; playHole(G, s, seedPrefix) -> { state, shots, strokes }.
function routeAhead(G, H, x, y, d) { // the point on the route d metres further along from where (x, y) projects
  const r = H.def.route; let best = 1e9, along = 0, acc = 0;
  for (let i = 0; i < r.length - 1; i++) { const dx = r[i + 1][0] - r[i][0], dy = r[i + 1][1] - r[i][1], L = Math.hypot(dx, dy), t = Math.max(0, Math.min(1, ((x - r[i][0]) * dx + (y - r[i][1]) * dy) / (L * L))), q = Math.hypot(r[i][0] + dx * t - x, r[i][1] + dy * t - y); if (q < best) { best = q; along = acc + L * t; } acc += L; }
  const want = along + d; acc = 0;
  for (let i = 0; i < r.length - 1; i++) { const L = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]); if (acc + L >= want) { const t = (want - acc) / L; return { x: r[i][0] + (r[i + 1][0] - r[i][0]) * t, y: r[i][1] + (r[i + 1][1] - r[i][1]) * t }; } acc += L; }
  return { x: H.pin.x, y: H.pin.y };
}
function planShot(G, s, seed) {
  const p = s.turn, b = s.balls[p], H = G.holeOf(s), dPin = Math.hypot(H.pin.x - b.x, H.pin.y - b.y);
  if (G.suggestClub(s) === 'PT') { const L = G.puttLine(s); return { p, club: 'PT', aim: L.aim, power: L.power, path: 0, type: 'normal', seed }; }
  const lieK = (G.LIES[b.lie] || G.LIES.fairway).spd, YD = G.YD;
  const score = r => { const q = r.sim.rest; if (r.holed) return -10; if (r.out === 'water' || r.out === 'ob') return 2000 + dPin;
    let sc = G.puttRemain ? Math.hypot(H.pin.x - q.x, H.pin.y - q.y) : 0; const lie = r.lie; sc += lie === 'deep' ? 25 : lie === 'rough' ? 6 : lie === 'sand' ? 18 : lie === 'plugged' ? 35 : lie === 'path' ? 3 : 0; if (r.sim.events.some(e => e.type === 'tree')) sc += 15; return sc; };
  let best = null;
  const clubs = G.CLUBS.filter(c => !c.putter && (c.id !== 'DR' || b.lie === 'tee'));
  for (const c of clubs) {
    const carry = c.carry / YD * lieK; if (carry > dPin * 1.25 + 25 && c.i < G.CLUB.SW.i) continue; if (carry < Math.min(dPin, 200) * 0.55) continue;
    const tgt = carry >= dPin * 0.92 ? { x: H.pin.x, y: H.pin.y } : routeAhead(G, H, b.x, b.y, carry * 0.95), base = Math.atan2(tgt.x - b.x, tgt.y - b.y);
    for (const pw of [1, 0.9, 0.8, 0.7, 0.6, 0.5]) { if (pw < 1 && carry * pw < dPin * 0.5 && c.i < G.CLUB.PW.i) continue;
      for (let da = -0.09; da <= 0.0901; da += 0.03) { const inp = { p, club: c.id, aim: +(base + da).toFixed(5), power: pw, path: 0, type: 'normal', seed }; const r = G.applyShot(s, inp).result, sc = score(r); if (!best || sc < best.sc) best = { sc, inp }; } }
  }
  return best ? best.inp : { p, club: G.suggestClub(s), aim: G.aimAtPin(s), power: 0.8, path: 0, type: 'normal', seed };
}
function playHole(G, s, pre) { const h0 = s.h; let n = 0, log = []; while (!s.over && s.h === h0 && n < 30) { const inp = planShot(G, s, pre + n), r = G.applyShot(s, inp); log.push(inp.club + (r.result.out !== 'ok' ? ':' + r.result.out : '') + '>' + r.result.lie); s = r.state; n++; } return { state: s, shots: n, log }; }
module.exports = { planShot, playHole, routeAhead };
