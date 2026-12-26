// node golf.test.js — engine checks. Run before every commit.
const G = require('./golf.js'), N = require('./net.js');
let pass = 0, fail = 0;
function ok(c, msg) { if (c) pass++; else { fail++; console.log('FAIL', msg); } }
function near(a, b, tol, msg) { ok(Math.abs(a - b) <= tol, msg + ' (' + (+a).toFixed(2) + ' vs ' + b + ' ±' + tol + ')'); }
const YD = G.YD, S = G.clubSpeeds();

// ---- carry table: every club within 2 yd of its target at full power, no wind
G.CLUBS.forEach(c => { if (c.putter) return; near(G.flatCarry(S[c.id], c.launch, c.spin).carry * YD, c.carry, 2, 'carry ' + c.id); });
// realistic launch: driver ball speed 60-75 m/s, apex 25-45 yd, irons land steeper than woods
ok(S.DR > 60 && S.DR < 75, 'driver ball speed realistic');
{ const d = G.flatCarry(S.DR, 11.5, 2600), w = G.flatCarry(S.PW, 28, 9200); ok(d.apex * YD > 25 && d.apex * YD < 45, 'driver apex'); ok(w.angle > d.angle + 4, 'wedge lands steeper'); }

// ---- wind: 10 mph head wind costs a driver 8-25 yd, tail wind adds; cross wind pushes the right way
{ const m = 4.47, base = G.flatCarry(S.DR, 11.5, 2600).carry * YD, head = G.flatCarry(S.DR, 11.5, 2600, 0, [0, -m]).carry * YD, tail = G.flatCarry(S.DR, 11.5, 2600, 0, [0, m]).carry * YD;
  ok(base - head > 8 && base - head < 30, 'head wind loss ' + (base - head).toFixed(1)); ok(tail - base > 4 && tail - base < 25, 'tail wind gain ' + (tail - base).toFixed(1));
  const cross = G.flatCarry(S['7I'], 20, 6900, 0, [m, 0]); ok(cross.x > 3 && cross.x < 20, 'cross wind drift right ' + cross.x.toFixed(1)); }
// ---- spin axis: positive tilt (fade/slice) curves right, negative left; bigger tilt curves more
{ const f = G.flatCarry(S['7I'], 20, 6900, 0.2), d = G.flatCarry(S['7I'], 20, 6900, -0.2), sl = G.flatCarry(S['7I'], 20, 6900, 0.42);
  ok(f.x > 3, 'fade curves right'); ok(d.x < -3, 'draw curves left'); ok(sl.x > f.x * 1.5, 'slice curves more than fade'); }
// ---- more backspin = higher apex
{ const lo = G.flatCarry(S['7I'], 20, 3000), hi = G.flatCarry(S['7I'], 20, 9000); ok(hi.apex > lo.apex, 'spin lifts'); }

// ---- course geometry
for (let i = 0; i < 3; i++) {
  const H = G.hole(i), D = H.def;
  ok(G.surfaceAt(H, H.tee.x, H.tee.y) === 'tee', 'hole ' + (i + 1) + ' tee surface');
  ok(G.surfaceAt(H, D.green.c[0], D.green.c[1]) === 'green', 'hole ' + (i + 1) + ' green surface');
  D.pins.forEach(p => ok(G.surfaceAt(H, p[0], p[1]) === 'green', 'hole ' + (i + 1) + ' pin on green'));
  ok(H.trees.length > 80, 'hole ' + (i + 1) + ' has trees');
  ok(H.trees.every(t => G.surfaceAt(H, t.x, t.y) !== 'fairway' && G.surfaceAt(H, t.x, t.y) !== 'green'), 'no trees on fairways or greens ' + (i + 1));
  if (D.water) D.water.shapes.forEach(s => ok(G.surfaceAt(H, s[0], s[1]) === 'water' && G.heightAt(H, s[0], s[1]) < H.waterLevel, 'water below level ' + (i + 1)));
  // greens are puttable: slope under 5% everywhere on the green
  let maxS = 0; for (let a = 0; a < 6.28; a += 0.4) for (let q = 0; q < 0.95; q += 0.15) { const x = D.green.c[0] + Math.cos(a) * D.green.rx * q, y = D.green.c[1] + Math.sin(a) * D.green.ry * q; if (G.surfaceAt(H, x, y) !== 'green') continue; const g = G.gradAt(H, x, y); maxS = Math.max(maxS, Math.hypot(g[0], g[1])); }
  ok(maxS < 0.05, 'green ' + (i + 1) + ' max slope ' + (maxS * 100).toFixed(1) + '%');
}
ok(G.hole(0).par === 4 && G.hole(1).par === 3 && G.hole(2).par === 5, 'pars 4,3,5');
ok(G.hole(0).def.water && G.hole(2).def.pads, 'par 4 has water, par 5 has the shortcut');
ok(G.hole(1).teeH - G.hole(1).gElev > 8, 'par 3 plays downhill');

// ---- a real drive: fairway lands and rolls 8-45 yd
{ let s = G.newMatch({ seed: 't1' }); const H = G.holeOf(s); const r = G.simulate(H, { x: 0, y: 0, lie: 'tee' }, { club: 'DR', aim: 0, power: 1, path: 0 }, [0, 0], null);
  const roll = (r.total - r.carry) * YD; ok(roll > 5 && roll < 50, 'drive roll ' + roll.toFixed(1) + ' yd'); ok(r.total * YD > 240, 'drive total'); }
// ---- lie: rough and deep rough shorten the same swing
{ const H = G.hole(0), a = { club: '7I', aim: 0, power: 1, path: 0 };
  const f = G.simulate(H, { x: 0, y: 60, lie: 'fairway' }, a, [0, 0], null).carry, r = G.simulate(H, { x: 0, y: 60, lie: 'rough' }, a, [0, 0], null).carry, d = G.simulate(H, { x: 0, y: 60, lie: 'deep' }, a, [0, 0], null).carry;
  ok(f > r && r > d, 'lie order fairway>rough>deep'); }
// punch flies lower, flop higher
{ const H = G.hole(0), n = G.simulate(H, { x: 0, y: 60, lie: 'fairway' }, { club: 'PW', aim: 0, power: 1 }, [0, 0], null), pu = G.simulate(H, { x: 0, y: 60, lie: 'fairway' }, { club: 'PW', aim: 0, power: 1, type: 'punch' }, [0, 0], null), fl = G.simulate(H, { x: 0, y: 60, lie: 'fairway' }, { club: 'PW', aim: 0, power: 1, type: 'flop' }, [0, 0], null);
  ok(pu.apex < n.apex && fl.apex > n.apex, 'punch low, flop high'); }

// ---- putting: flat-ish putt stops near the scaled distance; slopes break the right way
{ const H = G.hole(0); H.pin = { x: 52, y: 369 };
  // find a spot on the green and putt straight across the fall line: ball must drift downhill
  const st = { x: 44, y: 360, lie: 'green' }, g = G.gradAt(H, st.x, st.y), down = Math.atan2(-g[0], -g[1]), across = down + Math.PI / 2;
  const r = G.simulate(H, st, { club: 'PT', aim: across, power: 0.5 }, [0, 0], null);
  const dx = r.rest.x - st.x, dy = r.rest.y - st.y, along = dx * Math.sin(across) + dy * Math.cos(across), fall = dx * Math.sin(down) + dy * Math.cos(down);
  ok(along > 1 && fall > 0.05, 'putt breaks downhill (fall ' + fall.toFixed(2) + ')');
  // uphill putt rolls shorter than downhill with the same stroke
  const up = G.simulate(H, st, { club: 'PT', aim: down + Math.PI, power: 0.4 }, [0, 0], null), dn = G.simulate(H, st, { club: 'PT', aim: down, power: 0.4 }, [0, 0], null);
  ok(up.total < dn.total, 'uphill shorter than downhill');
  // a dead-weight straight putt from 2 m drops
  const pin = H.pin, sx = pin.x - 2, sy = pin.y, a = Math.atan2(pin.x - sx, pin.y - sy);
  let holed = 0; for (let da = -0.12; da <= 0.12; da += 0.01) for (let pw = 0.2; pw <= 0.6; pw += 0.03) { const q = G.simulate(H, { x: sx, y: sy, lie: 'green' }, { club: 'PT', aim: a + da, power: pw }, [0, 0], null); if (q.out === 'cup') holed++; }
  ok(holed > 0, 'short putts can drop');
  const blast = G.simulate(H, { x: pin.x - 4, y: pin.y, lie: 'green' }, { club: 'PT', aim: Math.PI / 2, power: 1 }, [0, 0], null); ok(blast.out !== 'cup', 'too fast (full power from 13 ft) does not drop (' + blast.events.map(e => e.type).join(',') + ')');
}
// ---- hazards
{ // water: hit hard right on the resaca hole
  let s = G.newMatch({ seed: 'w' }); s.balls[0] = { x: 10, y: 200, lie: 'fairway', strokes: 1, done: false, picked: false, style: 0 };
  const H = G.holeOf(s); const aim = Math.atan2(70 - 10, 284 - 200);
  const r = G.applyShot(s, { club: 'PW', aim: aim, power: 0.85, path: 0, seed: 1 }).result;
  ok(r.out === 'water' && r.penalty === 1, 'into the resaca = penalty');
  ok(r.drop && G.surfaceAt(H, r.drop.x, r.drop.y) !== 'water' && G.waterQ(H, r.drop.x, r.drop.y) > 1, 'drop on dry land');
  ok(r.strokes === 3, 'stroke + penalty counted (' + r.strokes + ')');
}
{ // OB: stroke and distance
  let s = G.newMatch({ seed: 'ob' }); const r = G.applyShot(s, { club: 'DR', aim: -1.2, power: 1, path: 0, seed: 2 });
  ok(r.result.out === 'ob', 'way left is OB (' + r.result.out + ')');
  ok(r.state.balls[0].x === 0 && r.state.balls[0].y === 0 && r.state.balls[0].strokes === 2 && r.state.balls[0].lie === 'tee', 'OB replays from the tee lying 2');
}
{ // trees: fire a low punch straight into a tree
  const H = G.hole(0), t = H.trees.find(q => q.type === 'oak' && G.surfaceAt(H, q.x - 0, q.y - 25) !== 'water');
  const st = { x: t.x, y: t.y - 25, lie: 'rough' }, r = G.simulate(H, st, { club: '9I', aim: 0, power: 0.6, type: 'punch' }, [0, 0], null);
  ok(r.events.some(e => e.type === 'tree'), 'tree hit event');
}
{ // plugged lie when a steep fast ball lands in sand; plugged shot comes out short
  const r = G.simulate(G.hole(0), { x: 0, y: 60, lie: 'plugged' }, { club: 'SW', aim: 0, power: 1 }, [0, 0], null), n = G.simulate(G.hole(0), { x: 0, y: 60, lie: 'sand' }, { club: 'SW', aim: 0, power: 1 }, [0, 0], null);
  ok(r.carry < n.carry, 'plugged comes out shorter');
}

// ---- wind is real: 10 mph crosswind moves a driver 10-30 yd, a 7 iron 5-20 yd, toward the downwind side; simulate agrees
{ const d = G.flatCarry(S.DR, 11.5, 2600, 0, [4.47, 0]).x * YD, i7 = G.flatCarry(S['7I'], 20, 6900, 0, [4.47, 0]).x * YD, dl = G.flatCarry(S.DR, 11.5, 2600, 0, [-4.47, 0]).x * YD;
  ok(d > 10 && d < 30, 'driver 10 mph cross drift ' + d.toFixed(1) + ' yd'); ok(i7 > 5 && i7 < 20, '7i 10 mph cross drift ' + i7.toFixed(1) + ' yd'); ok(dl < -10, 'wind from the other side pushes the other way');
  const H = G.hole(0), still = G.simulate(H, { x: 0, y: 0, lie: 'tee' }, { club: 'DR', aim: 0.03, power: 1 }, [0, 0], null), windy = G.simulate(H, { x: 0, y: 0, lie: 'tee' }, { club: 'DR', aim: 0.03, power: 1 }, [4.47, 0], null);
  ok(windy.carryPt[0] - still.carryPt[0] > 8, 'simulate: crosswind moves the landing spot ' + ((windy.carryPt[0] - still.carryPt[0]) * YD).toFixed(1) + ' yd'); }
// ---- putts on the right line drop: inside 3 ft always, 6 ft aimed at the cup almost always, long putts when line + pace are right; blasts don't
{ const spots = (D, f) => { for (let hi = 0; hi < 3; hi++) { const H = G.hole(hi); for (const pin of H.def.pins) { H.pin = { x: pin[0], y: pin[1] }; for (let a = 0; a < 6.28; a += 0.52) { const sx = pin[0] + Math.sin(a) * D, sy = pin[1] + Math.cos(a) * D; if (G.surfaceAt(H, sx, sy) === 'green') f(H, sx, sy, Math.atan2(pin[0] - sx, pin[1] - sy), G.puttScale(D)); } } } };
  const putt = (H, x, y, aim, pw, seed) => G.simulate(H, { x, y, lie: 'green' }, { club: 'PT', aim, power: pw }, [0, 0], seed == null ? null : G.rng(seed));
  let n = 0, k = 0; spots(0.9, (H, x, y, aim, sc) => [0.15, 0.4, 0.75].forEach(o => { n++; if (putt(H, x, y, aim, (0.9 + o) / sc, 'a' + n).out === 'cup') k++; }));
  ok(k === n, '3 ft putts at the cup with sensible pace all drop (' + k + '/' + n + ')');
  n = 0; k = 0; spots(1.83, (H, x, y, aim, sc) => [0.2, 0.4, 0.7].forEach(o => { n++; if (putt(H, x, y, aim, (1.83 + o) / sc, 'b' + n).out === 'cup') k++; }));
  ok(k / n > 0.85, '6 ft putts aimed straight at the cup drop ' + (100 * k / n).toFixed(0) + '%');
  n = 0; k = 0; spots(1.83, (H, x, y, aim, sc) => { n++; let hit = false; for (let da = -0.06; da <= 0.06 && !hit; da += 0.01) if (putt(H, x, y, aim + da, 2.23 / sc).out === 'cup') hit = true; if (hit) k++; });
  ok(k === n, '6 ft putts read for break drop (' + k + '/' + n + ')');
  n = 0; k = 0; spots(6, (H, x, y, aim, sc) => { n++; let hit = false; for (let da = -0.12; da <= 0.12 && !hit; da += 0.006) for (let o = 0.2; o <= 0.9 && !hit; o += 0.1) if (putt(H, x, y, aim + da, (6 + o) / sc).out === 'cup') hit = true; if (hit) k++; });
  ok(k / n > 0.95, '20 ft putts drop with the right line and pace (' + k + '/' + n + ')');
  n = 0; k = 0; spots(1.83, (H, x, y, aim, sc) => [3, 4].forEach(o => { n++; if (putt(H, x, y, aim, (1.83 + o) / sc).out === 'cup') k++; }));
  ok(k / n < 0.05, 'blasted 6 ft putts (3-4 m past) do not drop (' + k + '/' + n + ')'); }
// ---- spin button: backspin checks up (shorter after landing, a little less carry, higher); roll runs farther and flies lower
{ for (const [hi, club, dist] of [[0, 'PW', 107], [0, '8I', 130], [2, 'PW', 107]]) {
    const H = G.hole(hi), gc = H.green.c, sx = gc[0] - dist * 0.25, sy = gc[1] - dist * 0.97, aim = Math.atan2(gc[0] - sx, gc[1] - sy), st = { x: sx, y: sy, lie: 'fairway' }, inp = sp => ({ club, aim, power: 0.92, spin: sp });
    const fit = sp => { let best = null; for (let pw = 0.6; pw <= 1.0001; pw += 0.01) { const q = G.simulate(H, st, Object.assign(inp(sp), { power: pw }), [0, 0], null), L = q.carryPt; if (!L) continue; const d = Math.hypot(L[0] - gc[0], L[1] - gc[1]); if (!best || d < best.d) best = { d, q, pw }; } return best; }; // land each on the green centre
    const fn = fit(), n = fn.q, b = fit('back').q, r = fit('roll').q, z = G.simulate(H, st, Object.assign(inp('none'), { power: fn.pw }), [0, 0], null), nb = G.simulate(H, st, Object.assign(inp('back'), { power: fn.pw }), [0, 0], null);
    const after = q => q.total - q.carry;
    ok(after(b) < after(n) - 1.5, club + ' backspin stops shorter after landing (' + (after(b) * YD).toFixed(1) + ' vs ' + (after(n) * YD).toFixed(1) + ' yd)');
    ok(after(r) > after(n) + 3, club + ' roll runs farther (' + (after(r) * YD).toFixed(1) + ' yd)');
    ok(nb.carry > n.carry * 0.9 && nb.carry < n.carry, club + ' backspin costs a little carry (same swing)'); ok(r.apex < n.apex, club + ' roll flies lower');
    ok(JSON.stringify(z.rest) === JSON.stringify(n.rest), 'spin none = old inputs');
  }
  let bad = 0; try { G.simulate(G.hole(0), { x: 0, y: 0, lie: 'tee' }, { club: 'DR', aim: 0, power: 1, spin: 'warp' }, [0, 0], null); } catch (e) { bad = 1; } ok(!bad, 'unknown spin is ignored, not an error');
}
// ---- trackball zones: nine shapes; straight-straight is dead straight; crossing combos start offline without curving; same-side combos curve
{ const Z = G.zoneShot, H = G.hole(0), fly = (b, f) => { const z = Z(b, f); return G.simulate(H, { x: 0, y: 0, lie: 'tee' }, { club: '7I', aim: z.aimOff, power: 1, path: z.path }, [0, 0], null).carryPt[0]; };
  const names = new Set(); for (const b of [-1, 0, 1]) for (const f of [-1, 0, 1]) names.add(Z(b, f).name); ok(names.size === 9, 'nine distinct shot shapes');
  ok(Z(0, 0).path === 0 && Z(0, 0).aimOff === 0 && Z(0, 0).name === 'Straight', 'straight back + straight forward = dead straight');
  ok(Z(-1, 1).path === 0 && Z(-1, 1).aimOff > 0 && Z(1, -1).aimOff < 0, 'back-left/forward-right = push, back-right/forward-left = pull (no curve)');
  ok(Z(-1, -1).name === 'Hook' && Z(1, 1).name === 'Slice', 'same-side combos: hook and slice');
  ok(fly(1, 1) > fly(0, 1) && fly(0, 1) > fly(0, 0) + 3 && fly(0, 0) > fly(0, -1) + 3 && fly(0, -1) > fly(-1, -1), 'landing spots order hook < pull draw < straight < push fade < slice');
  ok(Math.abs(fly(0, 0)) < 1, 'straight lands on the line'); ok(fly(-1, 1) > 3 && fly(1, -1) < -3, 'push lands right, pull lands left'); }
// ---- round 12b: trackball zones are easy to hit on a phone — 13 deg makes a side zone (22 on putts), judged from the stroke's dominant direction
{ const v = (deg, len) => [Math.sin(deg * Math.PI / 180) * (len || 40), Math.cos(deg * Math.PI / 180) * (len || 40)];
  ok(G.zoneOf(...v(15)) === 1 && G.zoneOf(...v(-15)) === -1, 'a 15 deg roll is a side zone'); ok(G.zoneOf(...v(8)) === 0 && G.zoneOf(...v(-8)) === 0 && G.zoneOf(...v(12)) === 0, '8-12 deg is still straight');
  ok(G.zoneOf(...v(15), true) === 0 && G.zoneOf(...v(25), true) === 1, 'putts keep a wider dead zone (15 deg straight, 25 deg side)'); ok(G.zoneOf(...v(40, 5)) === 0, 'a 5 px twitch is no zone');
  ok(G.ZONE_DEG === 13 && G.ZONE_DEG_PUTT === 22, 'zone thresholds 13 / 22 deg');
  const roll = (segs) => { const pts = [{ x: 0, y: 0 }]; let x = 0, y = 0; segs.forEach(([deg, len]) => { for (let k = 0; k < 10; k++) { x += Math.sin(deg * Math.PI / 180) * len / 10; y += Math.cos(deg * Math.PI / 180) * len / 10; pts.push({ x, y }); } }); return pts; };
  ok(G.backZone(roll([[-20, 45], [0, 25]])) === -1, 'a back roll that sets off 20 deg left and finishes straight is still back-left');
  ok(G.backZone(roll([[0, 50], [35, 14]])) === 0, 'a straight back roll with a small drift at the very end stays straight');
  ok(G.backZone(roll([[16, 60]])) === 1 && G.backZone(roll([[16, 60]]), true) === 0, 'a 16 deg back roll curves a swing but not a putt'); ok(G.backZone(roll([[30, 5]])) === 0, 'a tiny back roll is straight');
  ok(G.fwdZone(Math.sin(0.35) * 14, -Math.cos(0.35) * 14, Math.sin(0.35) * 3, -Math.cos(0.35) * 3) === 1 && G.fwdZone(-Math.sin(0.35) * 14, -Math.cos(0.35) * 14, 0, 0) === -1, 'a short 20 deg forward flick (14 px) is a side forward zone');
  ok(G.fwdZone(2, -36, 0.5, -12) === 0 && G.fwdZone(3, -3, 3, -3) === 0, 'a straight forward roll is straight; a 4 px flick is no zone'); }
// ---- forgiving putting: default aim (reads the break) + a middle-of-window stroke
{ const spots = (D, f) => { for (let hi = 0; hi < 3; hi++) { const H = G.hole(hi); for (const pin of H.def.pins) for (let a = 0.2; a < 6.28; a += 0.7) { const x = pin[0] + Math.sin(a) * D, y = pin[1] + Math.cos(a) * D; if (G.surfaceAt(H, x, y) === 'green') f(hi, pin, x, y); } } };
  const setup = (hi, pin, x, y) => { const s = G.newMatch({ seed: 'fp' + hi, holes: [hi] }); s.pin = { x: pin[0], y: pin[1] }; s.balls[0] = { x, y, lie: 'green', strokes: 2, done: false, picked: false, style: 0 }; return s; };
  const rate = (D, mult) => { let n = 0, k = 0; spots(D, (hi, pin, x, y) => { const s = setup(hi, pin, x, y), L = G.puttLine(s); n++; const r = G.applyShot(s, { club: 'PT', aim: L.aim, power: L.power * (mult || 1), seed: 'm' + n }).result; if (r.holed && !r.tapIn) k++; }); return k / n; };
  const r6 = rate(1.83), r12 = rate(3.66); console.log('  forgiving putting: 6 ft', (r6 * 100).toFixed(0) + '%, 12 ft', (r12 * 100).toFixed(0) + '%'); ok(r6 >= 0.95, '6 ft with the default line and a normal stroke: ' + (r6 * 100).toFixed(0) + '%'); ok(r12 >= 0.7, '12 ft: ' + (r12 * 100).toFixed(0) + '%');
  let n3 = 0, three = 0; spots(9.1, (hi, pin, x, y) => { let s = setup(hi, pin, x, y), k = 0; while (!s.over && k < 6) { const L = G.puttLine(s); s = G.applyShot(s, { club: 'PT', aim: L.aim, power: L.power, seed: 'x' + n3 + k }).state; k++; } n3++; if (k >= 3) three++; });
  ok(three / n3 < 0.1, 'three-putts from 30 ft ' + (100 * three / n3).toFixed(0) + '%');
  const fast = rate(1.83, 1.25 * 1.0 / 0.72); ok(fast < 0.5, 'a stroke at the extreme fast end misses (' + (fast * 100).toFixed(0) + '% drop)');
  // tap-in
  const s = setup(0, G.hole(0).def.pins[0], G.hole(0).def.pins[0][0] - 0.9, G.hole(0).def.pins[0][1]); const t = G.applyShot(s, { club: 'PT', aim: Math.PI / 2 + 0.2, power: 0.5 / G.puttScale(0.9), seed: 1 }).result;
  ok(t.tapIn === true && t.strokes === 4, 'a putt finishing inside 2 ft is tapped in (+1 stroke): ' + t.endD.toFixed(2) + ' m'); }
// ---- putting courses (round 11): FAMOUS NINE (gentler) + CLASSIC GREENS (harder), wrinkle borders, contours, two water holes per course at most
{ const PH = i => G.hole(i, 'putt'), C = G.PCOURSES, AH = []; for (let i = 0; i < G.PUTT.holes.length; i++) AH.push(PH(i));
  ok(G.PUTT.holes.length === 36 && C.texas.holes.join() === '18,19,20,21,22,23,24,25,26' && C.park.holes.join() === '27,28,29,30,31,32,33,34,35' && C.back18.holes.length === 18 && C.famous.holes.join() === '0,1,2,3,4,5,6,7,8' && C.classic.holes.join() === '9,10,11,12,13,14,15,16,17' && C.putt18.holes.length === 18, 'two nine-hole putting courses + the 18');
  ok(C.famous.holes.every(i => G.PUTT.holes[i].modelledOn && G.PUTT.holes[i].modelledOn.course && G.PUTT.holes[i].modelledOn.hole > 0), 'every Famous Nine hole lists the real hole it is modeled on');
  ok(C.classic.holes.map(i => G.PUTT.holes[i].name).join() === 'Redan,Biarritz,Punchbowl,Volcano,Double Plateau,Alps,Hogs Back,Valley,The Himalayas' && C.classic.holes.every(i => !G.PUTT.holes[i].modelledOn && G.PUTT.holes[i].template), 'Classic Greens = the nine templates, generic names only');
  ok(new Set(G.PUTT.holes.map(h => h.name)).size === 36 && G.PUTT.holes.every(h => h.blurb), 'thirty-six names, each with a one-line puzzle');
  ok(C.texas.holes.concat(C.park.holes).every(i => G.PUTT.holes[i].flavour && !G.PUTT.holes[i].modelledOn), 'Texas Nine and Putt Park holes carry a flavour line, no real course names');
  ok(['park', 'famous', 'texas', 'classic'].map(k => C[k].rank).join() === '1,2,3,4', 'the four nines are rated gentlest (Putt Park) to hardest (Classic Greens)');
  AH.forEach((H, i) => { const n = i + 1;
    ok(G.surfaceAt(H, H.tee.x, H.tee.y) === 'tee' && H.def.pins.every(p => [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]].every(d => G.surfaceAt(H, p[0] + d[0], p[1] + d[1]) === 'green')), 'putt hole ' + n + ' tee mat; every cup has green 18 in round it');
    ok((i >= 27 ? H.feet >= 20 && H.feet <= 56 : H.feet >= 30 && H.feet <= 90) && (H.par === 2 || H.par === 3), 'putt hole ' + n + ' ' + H.name + ': ' + H.feet + ' ft, par ' + H.par);
    const sl = H.def.pins.map(p => { G.prep(H); const g = G.gradAt(H, p[0], p[1]); return Math.hypot(g[0], g[1]); }); ok(Math.max(...sl) < 0.08, 'putt hole ' + n + ' cups on fair ground (max ' + (Math.max(...sl) * 100).toFixed(1) + '%)');
    let nb = 0, low = 0; const b = H.bounds; for (let x = b.x0; x <= b.x1; x += 0.25) for (let y = b.y0; y <= b.y1; y += 0.25) { if (G.surfaceAt(H, x, y) !== 'bank') continue; nb++; }
    ok(nb > 60, 'putt hole ' + n + ' edged by wrinkles (' + nb + ' samples)');
    const fw = []; for (let x = b.x0; x <= b.x1; x += 0.3) for (let y = b.y0; y <= b.y1; y += 0.3) { const s = G.surfaceAt(H, x, y); if (s === 'fairway') fw.push(1); } ok(fw.length > 20, 'putt hole ' + n + ' has its own fairway ribbon'); });
  ok(Math.max(...AH.slice(9, 18).map(H => H.feet)) === PH(17).feet && PH(17).feet >= 85, 'The Himalayas is the longest classic hole (' + PH(17).feet + ' ft)');
  // the wrinkle is low and soft (not a wall): under 0.3 m on an ordinary edge; a real bank only where a hole asks for one
  { const H = PH(9); G.prep(H); let top = 0; for (let y = 1; y < 6; y += 0.5) { const x = 1.2 + H.bankW * 0.999; top = Math.max(top, G.heightAt(H, x, y) - G.heightAt(H, 0.3, y)); } ok(top > 0.15 && top < 0.3, 'wrinkle height ' + top.toFixed(2) + ' m');
    const R = PH(3); G.prep(R); let bank = 0; for (let a = 0; a < 6.28; a += 0.05) { const x = -1.0 + Math.cos(a) * 1.4, y = 11.8 + Math.sin(a) * 1.4; if (G.surfaceAt(R, x, y) === 'bank' || G.surfaceAt(R, x, y) === 'rail') bank = Math.max(bank, G.heightAt(R, x, y)); } ok(bank > 0.4, 'The Road keeps a real bank on the outside of the bend (' + bank.toFixed(2) + ' m)'); }
  // course choice: Famous Nine / Classic Greens / Putting 18; the old 'putt' key is the Famous Nine
  { const a = G.newMatch({ seed: 'c1', course: 'famous' }), b = G.newMatch({ seed: 'c2', opts: { course: 'classic' } }), c = G.newMatch({ seed: 'c3', course: 'putt18' }), d = G.newMatch({ seed: 'c4', opts: { course: 'putt' } }), m = G.newMatch({ seed: 'c5', opts: { course: 'main' } });
    ok(a.cid === 'putt' && a.pk === 'famous' && a.holes.join() === C.famous.holes.join() && a.course === 'Famous Nine', 'Famous Nine chosen');
    ok(b.cid === 'putt' && b.pk === 'classic' && b.holes[0] === 9 && b.course === 'Classic Greens' && b.opts.course === 'classic', 'Classic Greens chosen through opts (server path)');
    ok(c.holes.length === 18 && c.course === 'Putting 18', 'Putting 18 = both nines'); ok(d.pk === 'famous' && d.holes.length === 9, "old 'putt' rooms play the Famous Nine"); ok(m.cid === 'main' && m.holes.length === 3, 'main course unchanged');
    { const t = G.newMatch({ seed: 'c6', course: 'texas' }), k = G.newMatch({ seed: 'c7', opts: { course: 'park' } }), bn = G.newMatch({ seed: 'c8', course: 'back18' }); ok(t.course === 'Texas Nine' && t.holes[0] === 18 && k.course === 'Putt Park Nine' && k.holes[0] === 27 && k.opts.course === 'park' && bn.holes.length === 18 && bn.course === 'Back Nine 18', 'Texas Nine, Putt Park and Back Nine 18 chosen'); }
    ok(G.suggestClub(b) === 'PT', 'putter is the only club'); ok(G.applyShot(b, { club: 'DR', aim: 0, power: 0.3, seed: 1 }).result.club === 'PT', 'a driver input is played as a putt'); }
  ok(PH(1).surfT.green.roll < PH(1).surfT.bank.roll && PH(1).surfT.bank.roll < PH(1).surfT.rough.roll && PH(1).surfT.rough.roll < PH(1).surfT.sand.roll && PH(1).surfT.green.roll < PH(1).surfT.fairway.roll, 'green fastest, then wrinkle, fairway, rough, sand');
  // the physics grid matches the exact ground (the renderer draws the same numbers)
  { let worst = 0; const r = G.rng(3); AH.forEach(H => { G.prep(H); const b = H.bounds; for (let k = 0; k < 300; k++) { const x = b.x0 + 1 + r() * (b.x1 - b.x0 - 2), y = b.y0 + 1 + r() * (b.y1 - b.y0 - 2), e = G.playE(H, x, y); if (e > H.bankW * 0.95 || [[0, 0], [0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15]].some(d => G.surfaceAt(H, x + d[0], y + d[1]) === 'water')) continue; const c = H.G; H.G = null; const ex = G.heightAt(H, x, y); H.G = c; worst = Math.max(worst, Math.abs(ex - G.heightAt(H, x, y))); } }); ok(worst < 0.006, 'physics grid on the play surface and wrinkles within ' + (worst * 1000).toFixed(1) + ' mm of the exact ground'); }
  // wrinkles give the ball back: every hole, every pin, the tee putt swept round at every pace; only water on The Island / The Inlet loses a ball
  const wet = new Set([0, 5, 18, 22]); let shots = 0, lost = 0, rides = 0, back = 0, up = 0, rest = 0; const waterOn = new Set();
  AH.forEach((H, i) => H.def.pins.forEach((pin, pi) => { if (pi > 1) return; H.pin = { x: pin[0], y: pin[1] };
    for (let a = -1.4; a <= 1.4; a += 0.1) for (let pw = 0.15; pw <= 1.0001; pw += 0.17) { const r = G.simulate(H, { x: H.tee.x, y: H.tee.y, lie: 'tee' }, { club: 'PT', aim: H.teeHead + a, power: pw }, [0, 0], null); shots++;
      if (r.out === 'ob') lost++; if (r.out === 'water') waterOn.add(i);
      const S = r.samples; let rode = false; for (let k = 0; k < S.length; k += 3) if (G.surfaceAt(H, S[k], S[k + 1]) === 'bank' && G.playE(H, S[k], S[k + 1]) > H.bankW * 0.5) { rode = true; break; }
      if (rode && r.out !== 'water') { rides++; if (r.out === 'cup' || ['green', 'fairway', 'sand', 'rough', 'tee', 'bank', 'path'].includes(r.rest.surf)) back++; }
      if (r.out === 'ok') { rest++; if (r.rest.surf === 'bank' && G.playE(H, r.rest.x, r.rest.y) > H.bankW * 0.6) up++; } } H.pin = { x: H.def.pins[0][0], y: H.def.pins[0][1] }; }));
  ok(lost === 0, 'no putt on any hole goes out over a wrinkle (' + lost + '/' + shots + ')');
  ok([...waterOn].every(i => wet.has(i)) && waterOn.size === 4, 'water only on The Island, The Inlet, Resaca and The Rio (' + [...waterOn].join(',') + '); none on the Classic Greens or in Putt Park');
  ok(rides > 2000 && back === rides, 'wrinkle rides come back into play (' + back + '/' + rides + ')');
  ok(up / rest < 0.01, 'balls do not stop high on a wrinkle (' + up + '/' + rest + ')');
  // signature puzzles
  const at = (H, pin) => { H.pin = { x: pin[0], y: pin[1] }; G.prep(H); return H; };
  const roll = (H, x, y, aim, pw, lie) => G.simulate(H, { x, y, lie: lie || 'green' }, { club: 'PT', aim, power: pw }, [0, 0], null);
  const holeIt = (H, x, y, lie) => { let best = null; for (let a = -0.5; a <= 0.5; a += 0.01) for (let pw = 0.05; pw <= 1; pw += 0.02) { const r = roll(H, x, y, Math.atan2(H.pin.x - x, H.pin.y - y) + a, pw, lie); const d = r.out === 'cup' ? 0 : r.out === 'ok' ? Math.hypot(r.rest.x - H.pin.x, r.rest.y - H.pin.y) : 99; if (!best || d < best.d) best = { d, a, pw, r }; } return best; };
  { const H = at(PH(3), PH(3).def.pins[0]); ok(G.puttRemain(H, 0, 0) > Math.hypot(H.pin.x, H.pin.y) + 1, 'The Road: distance is measured round the bend');
    let best = 99; for (let a = -0.5; a <= 0.6; a += 0.01) for (let pw = 0.3; pw <= 1; pw += 0.02) { const r = roll(H, 0, 0, a, pw, 'tee'); if (r.events.some(e => e.type === 'rail') || r.samples.some((v, k) => k % 3 === 0 && G.surfaceAt(H, v, r.samples[k + 1]) === 'bank' && G.heightAt(H, v, r.samples[k + 1]) > 0.25)) best = Math.min(best, r.out === 'cup' ? 0 : r.out === 'ok' ? Math.hypot(r.rest.x - H.pin.x, r.rest.y - H.pin.y) : 99); }
    ok(best < 1.0, 'The Road: a shot ridden round the bank finishes near the cup (' + best.toFixed(2) + ' m)');
    let road = 0; const rb = Math.atan2(H.pin.x - 5, H.pin.y - 14); for (let pw = 0.6; pw <= 1; pw += 0.05) for (let a = -0.1; a <= 0.1; a += 0.025) { const r = roll(H, 5, 14, rb + a, pw, 'fairway'); if (r.out === 'ok' && r.rest.surf === 'path') road++; } ok(road > 0, 'The Road: too firm and you finish on the road (' + road + ')'); }
  { const H = at(PH(5), PH(5).def.pins[0]), direct = Math.hypot(H.pin.x - H.tee.x, H.pin.y - H.tee.y), safe = H.routeLen; ok(safe > direct + 2, 'The Inlet: the safe way round (' + safe.toFixed(1) + ' m) is longer than the bold line (' + direct.toFixed(1) + ' m)');
    const bold = holeIt(H, H.tee.x, H.tee.y, 'tee'); ok(bold.d < 1.2 && bold.r.samples.every((v, k) => k % 3 || v > -0.6), 'The Inlet: the bold line along the neck reaches the green (' + bold.d.toFixed(2) + ' m)');
    let wetBold = 0; const ba = Math.atan2(H.pin.x - H.tee.x, H.pin.y - H.tee.y); for (let da = 0.1; da <= 0.22; da += 0.02) if (roll(H, H.tee.x, H.tee.y, ba + da, bold.pw, 'tee').out === 'water') wetBold++; ok(wetBold > 0, 'The Inlet: push the bold line and it finds the water (' + wetBold + '/7)');
    let safeOk = 0; for (let a = -0.75; a <= -0.4; a += 0.02) for (let pw = 0.4; pw <= 1; pw += 0.04) { const r = roll(H, H.tee.x, H.tee.y, a, pw, 'tee'); if (r.out === 'ok' && G.puttRemain(H, r.rest.x, r.rest.y) < 3 && r.samples.some((v, k) => k % 3 === 0 && v < -2.5)) safeOk++; } ok(safeOk > 0, 'The Inlet: the safe route round the left also gets there (' + safeOk + ')'); }
  { const H = at(PH(11), PH(11).def.pins[0]); let n = 0, fed = 0; for (const da of [-0.12, -0.09, -0.06, 0.06, 0.09, 0.12]) { const sx = 0, sy = 6, D = Math.hypot(H.pin.x - sx, H.pin.y - sy), base = Math.atan2(H.pin.x - sx, H.pin.y - sy); let bestD = 99; for (let pw = 0.15; pw <= 0.6; pw += 0.01) { const r = roll(H, sx, sy, base + da, pw, 'fairway'); if (r.out !== 'ok' && r.out !== 'cup') continue; bestD = Math.min(bestD, r.out === 'cup' ? 0 : Math.hypot(r.rest.x - H.pin.x, r.rest.y - H.pin.y)); } n++; if (bestD < D * Math.abs(Math.sin(da)) * 0.6) fed++; }
    ok(fed === n, 'Punchbowl: off-line putts are fed in toward the cup (' + fed + '/' + n + ')'); }
  { const H = at(PH(12), PH(12).def.pins[0]), sx = 0, sy = 5, base = Math.atan2(H.pin.x - sx, H.pin.y - sy), b = holeIt(H, sx, sy, 'fairway'); const soft = roll(H, sx, sy, base + b.a, b.pw * 0.8, 'fairway'); let zmax = -9; for (let k = 2; k < soft.samples.length; k += 3) zmax = Math.max(zmax, soft.samples[k]);
    ok(b.d < 0.6 && Math.hypot(soft.rest.x - H.pin.x, soft.rest.y - H.pin.y) > 1.2 && zmax > soft.rest.z + 0.1, 'Volcano: a short-of-pace putt climbs and sheds back off the mound (rests ' + Math.hypot(soft.rest.x - H.pin.x, soft.rest.y - H.pin.y).toFixed(2) + ' m away)'); }
  { const H = at(PH(10), PH(10).def.pins[1]), sx = 0, sy = 5, base = Math.atan2(H.pin.x - sx, H.pin.y - sy), zs = G.heightAt(H, 0, 12.6); let held = 0, n = 0; for (let pw = 0.15; pw <= 0.6; pw += 0.01) { const r = roll(H, sx, sy, base, pw, 'fairway'); let ymax = 0; for (let k = 1; k < r.samples.length; k += 3) ymax = Math.max(ymax, r.samples[k]); if (ymax > 12.3 && r.rest.y < 13.6 && r.out === 'ok') { n++; if (r.rest.z < zs + 0.12) held++; } }
    const b = holeIt(H, sx, sy, 'fairway'); ok(n > 2 && held === n && b.d < 0.6, 'Biarritz: a putt too soft to climb out stays down in the swale (' + held + '/' + n + '); the right pace gets over'); }
  { const H = at(PH(14), PH(14).def.pins[0]); const crest = G.heightAt(H, 0, 10.4), tee = G.heightAt(H, 0, 0), pin = G.heightAt(H, H.pin.x, H.pin.y); ok(crest > Math.max(tee, pin) + 0.4 && H.def.marker, 'Alps: a hill ' + (crest - Math.max(tee, pin)).toFixed(2) + ' m high hides the cup; a marker pole shows the line');
    const r = roll(H, 0, 0, 0, 0.3, 'tee'); ok(r.rest.y < 10, 'Alps: too soft and it rolls back down toward you'); }
  { const H = at(PH(9), PH(9).def.pins[0]), direct = Math.atan2(H.pin.x - 1.0, H.pin.y - 9.5), win = []; for (let a = -0.2; a <= 0.3; a += 0.01) { let hit = false; for (let pw = 0.5; pw <= 0.9 && !hit; pw += 0.01) if (roll(H, 1.0, 9.5, direct + a, pw, 'fairway').out === 'cup') hit = true; if (hit) win.push(a); }
    const mid = win.length ? (win[0] + win[win.length - 1]) / 2 : -1; ok(win.length > 3 && mid > 0.03, 'Redan: the holing window is right of the cup; the slope feeds it back left (centre ' + (mid * 57.3).toFixed(1) + ' deg right)'); }
  { const H = at(PH(15), PH(15).def.pins[0]); let n = 0, spine = 0; for (let a = -0.2; a <= 0.2; a += 0.02) for (let pw = 0.2; pw <= 0.8; pw += 0.05) { const r = roll(H, 0, 6, a, pw, 'fairway'); if (r.out !== 'ok' || r.rest.y < 8) continue; n++; if (Math.abs(r.rest.x) < 0.3) spine++; } ok(n > 20 && spine / n < 0.1, 'Hogs Back: the spine sheds the ball off both ways (' + spine + '/' + n + ' stop on top)'); }
  { const H = at(PH(16), PH(16).def.pins[0]), v = G.heightAt(H, 0, 10.6), t = G.heightAt(H, H.pin.x, H.pin.y); let back = 0, n = 0; for (let pw = 0.25; pw <= 0.45; pw += 0.02) { const r = roll(H, 0, 4, 0, pw, 'fairway'); if (r.out === 'ok' && r.rest.y > 8) { n++; if (r.rest.y < 13) back++; } } ok(t - v > 0.45 && back > 0, 'Valley: the upper tier sits ' + (t - v).toFixed(2) + ' m above the hollow; too soft rolls back down (' + back + '/' + n + ')'); }
  { const H = at(PH(13), PH(13).def.pins[0]), v = G.heightAt(H, 0.8, 13.6); ok(H.def.pins.every(p => G.heightAt(H, p[0], p[1]) > v + 0.2), 'Double Plateau: every cup is up on a tier above the valley'); }
  ok(PH(17).def.hf.filter(f => f[0] === 'bump').length >= 10, 'The Himalayas: a field of humps and hollows');
  { const n = { bump: 5, ramp: 5, tilt: 3, ridge: 7, volcano: 6, step: 6, plat: 8 }, bad = []; G.PUTT.holes.forEach(h => (h.hf || []).forEach(f => { if (n[f[0]] !== f.length || f.slice(1).some(v => typeof v !== 'number')) bad.push(h.name); })); ok(!bad.length, 'every contour is well formed (' + bad.join(',') + ')'); }
  // sand slows: the same stroke from a bunker goes much less far
  { const H = at(PH(12), PH(12).def.pins[0]), bk = H.def.bunkers[1]; const fromSand = roll(H, bk[0], bk[1], -1.2, 0.25, 'sand'), fromGreen = roll(H, -2.2, 11.3, -1.2, 0.25, 'green'); ok(fromSand.total < fromGreen.total * 0.7, 'putts from sand come out slower (' + fromSand.total.toFixed(1) + ' vs ' + fromGreen.total.toFixed(1) + ' m)'); }
  // water: +1 and replay from the previous spot (The Island)
  { let s1 = G.newMatch({ seed: 'w1', course: 'famous' }), w = null; for (let a = -0.6; a <= 0.6 && !w; a += 0.02) for (let pw = 0.3; pw <= 1 && !w; pw += 0.1) { const r = G.applyShot(s1, { club: 'PT', aim: a, power: pw, seed: 1 }).result; if (r.out === 'water') w = r; }
    ok(w && w.penalty === 1 && w.strokes === 2 && w.drop.x === 0 && w.drop.y === 0, 'water = +1, replay from the tee'); }
  let s6 = G.newMatch({ seed: 'm6', course: 'classic', holes: [9] }); for (let k = 0; k < 10 && !s6.over; k++) s6 = G.applyShot(s6, { club: 'PT', aim: 0, power: 0.03, seed: k }).state; ok(s6.scores[0][0] === 6, 'pick up at 6 strokes');
  // every hole of both courses holes out with the scripted putter, within par + 2; the plan is exactly what applyShot does
  let sp = G.newMatch({ seed: 'solve', course: 'putt18' }), k = 0, same = true; while (!sp.over && k < 120) { const pl = G.planPutt(sp, 'sv' + k), r = G.applyShot(sp, { p: sp.turn, club: 'PT', aim: pl.aim, power: pl.power, seed: 'sv' + k }); if (pl.holed && !r.result.holed) same = false; sp = r.state; k++; }
  ok(sp.over, 'scripted putter finishes all eighteen (' + k + ' strokes)'); ok(sp.scores[0].every((v, i) => v <= PH(i).par + 2), 'each hole within par + 2: ' + sp.scores[0].join(',')); ok(same, 'planned results match applyShot');
  { let sb = G.newMatch({ seed: 'solveb', course: 'back18' }), kb = 0; while (!sb.over && kb < 120) { const pl = G.planPutt(sb, 'sb' + kb); sb = G.applyShot(sb, { p: sb.turn, club: 'PT', aim: pl.aim, power: pl.power, seed: 'sb' + kb }).state; kb++; }
    ok(sb.over && sb.scores[0].every((v, i) => v <= PH(sb.holes[i]).par + 2), 'scripted putter finishes the Texas Nine and Putt Park within par + 2: ' + sb.scores[0].join(','));
    ok(JSON.stringify(G.replay({ seed: 'solveb', course: 'back18' }, sb.log).state.scores) === JSON.stringify(sb.scores), 'back-nine match replays exactly'); }
  ok(JSON.stringify(G.replay({ seed: 'solve', course: 'putt18' }, sp.log).state.scores) === JSON.stringify(sp.scores), 'putting match replays exactly');
  const pA = G.planPutt(G.newMatch({ seed: 'pp', course: 'classic' }), 'z'), pB = G.planPutt(G.newMatch({ seed: 'pp', course: 'classic' }), 'z'); ok(pA.aim === pB.aim && pA.power === pB.power, 'planner is deterministic'); }
// ---- determinism: same inputs -> identical match, different seed -> different swing noise
{ const o = { players: [{ name: 'A' }, { name: 'B' }], seed: 'det' }, inp = [];
  let s = G.newMatch(o); const r0 = G.rng(5);
  for (let k = 0; k < 40 && !s.over; k++) { const club = G.suggestClub(s), d = G.distToPin(s, s.turn); const inpk = { p: s.turn, club, aim: G.aimAtPin(s), power: club === 'PT' ? Math.min(1, d / G.puttScale(d) * 1.02) : 0.95, path: (r0() - 0.5) * 0.3, seed: 'x' + k }; inp.push(inpk); s = G.applyShot(s, inpk).state; }
  const a = G.replay(o, inp).state, b = G.replay(o, inp).state; ok(JSON.stringify(a) === JSON.stringify(b), 'replay deterministic');
  ok(JSON.stringify(a.balls) === JSON.stringify(s.balls) && a.h === s.h, 'replay matches live');
  const r1 = G.simulate(G.hole(0), { x: 0, y: 0, lie: 'tee' }, { club: 'DR', power: 1 }, [0, 0], G.rng(1)), r2 = G.simulate(G.hole(0), { x: 0, y: 0, lie: 'tee' }, { club: 'DR', power: 1 }, [0, 0], G.rng(2));
  ok(r1.rest.x !== r2.rest.x, 'swing noise differs by seed');
}
// ---- scoring names
ok(G.scoreName(1, 3) === 'Ace' && G.scoreName(2, 5) === 'Albatross' && G.scoreName(3, 5) === 'Eagle' && G.scoreName(3, 4) === 'Birdie' && G.scoreName(4, 4) === 'Par' && G.scoreName(5, 4) === 'Bogey' && G.scoreName(6, 4) === 'Double bogey', 'score names');
// ---- turn order: honours on the tee, then farthest from the hole; stroke limit picks up
{ let s = G.newMatch({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 'turn' });
  ok(s.turn === 0, 'first tee in entry order');
  s = G.applyShot(s, { p: 0, club: 'DR', aim: 0.03, power: 1, seed: 'a' }).state; ok(s.turn === 1, 'everyone tees off: B next');
  s = G.applyShot(s, { p: 1, club: 'DR', aim: 0.03, power: 0.5, seed: 'b' }).state; ok(s.turn === 2, 'C tees off');
  s = G.applyShot(s, { p: 2, club: 'DR', aim: 0.03, power: 0.8, seed: 'c' }).state;
  const far = [0, 1, 2].sort((a, b) => G.distToPin(s, b) - G.distToPin(s, a))[0]; ok(s.turn === far, 'farthest plays first');
  let threw = false; try { G.applyShot(s, { p: (s.turn + 1) % 3, club: '7I', aim: 0, power: 1, seed: 'z' }); } catch (e) { threw = true; } ok(threw, 'out-of-turn input rejected');
  // stroke limit
  let s2 = G.newMatch({ seed: 'lim' }); for (let k = 0; k < 20 && s2.h === 0; k++) s2 = G.applyShot(s2, { club: 'LW', aim: 0, power: 0.05, seed: k }).state;
  ok(s2.scores[0][0] === G.strokeLimit(4), 'stroke limit picks up at ' + G.strokeLimit(4));
}
// ---- full match plays to the end; honours on the next tee go to the best score; totals add up
{ let s = G.newMatch({ players: [{ name: 'A' }, { name: 'B' }], seed: 'full', opts: { skins: true } }); let n = 0;
  while (!s.over && n++ < 120) { const p = s.turn, club = G.suggestClub(s), d = G.distToPin(s, p); s = G.applyShot(s, { p, club, aim: G.aimAtPin(s), power: club === 'PT' ? Math.min(1, d / G.puttScale(d) * 1.03) : (p ? 0.8 : 0.97), path: 0, seed: 'f' + n }).state; }
  ok(s.over, 'match finishes (' + n + ' shots)');
  const t = G.totals(s); ok(t.every(x => x.holes === 3), 'three holes scored');
  ok(t[0].strokes === s.scores[0].reduce((a, b) => a + b, 0), 'total = sum');
  ok(s.skins.log.length === 3, 'skins tracked per hole');
  ok(JSON.parse(JSON.stringify(s)).h === s.h, 'state is plain JSON');
}
// ---- style points
{ let s = G.newMatch({ seed: 'sty' }); s.balls[0] = { x: 50, y: 362, lie: 'green', strokes: 2, done: false, picked: false, style: 0 }; s.pin = { x: 52, y: 369 };
  const H = G.holeOf(s); const d = Math.hypot(2, 7), a = Math.atan2(2, 7);
  let got = null; for (let da = -0.1; da <= 0.1 && !got; da += 0.005) for (let pw = 0.3; pw <= 0.9 && !got; pw += 0.01) { const r = G.applyShot(s, { club: 'PT', aim: a + da, power: pw, seed: 1 }).result; if (r.holed && !r.tapIn) got = r; }
  ok(got && got.style > 0 && got.scoreName === 'Birdie', 'long putt holed = style points + birdie');
}
// ---- auto club suggestion is sensible
{ let s = G.newMatch({ seed: 'c' }); ok(G.suggestClub(s) === 'DR', 'driver off a par 4 tee');
  s.balls[0] = { x: 40, y: 230, lie: 'fairway', strokes: 1 }; const c = G.suggestClub(s); ok(['8I', '9I', 'PW', '7I'].includes(c), '~150 yd -> short iron (' + c + ')');
  s.balls[0] = { x: 48, y: 362, lie: 'green', strokes: 2 }; ok(G.suggestClub(s) === 'PT', 'putter on the green'); }

// ---- round 12: real bunkers (sunken bowls, grass faces, plugging, lip, roll-in) — and round 13: two full-swing nines
{ const P = require('./tools/main-plan.js'), MH = G.COURSE.holes.map((_, i) => G.hole(i));
  ok(G.COURSE.holes.length === 90 && MH.every(H => H.def.blurb), 'ninety full-swing holes, each with a hole-card line');
  // geometry: every bunker is a bowl below the turf with its lip off the green and out of the water
  let bad = [], kinds = {}, faces = [];
  MH.forEach((H, hi) => G.bunkersOf(H).forEach((B, bi) => { kinds[B.kind] = (kinds[B.kind] || 0) + 1;
    const floor = G.heightAt(H, B.x, B.y); let top = 0; for (let k = 0; k < 16; k++) { const ux = Math.cos(k / 16 * 6.283), uy = Math.sin(k / 16 * 6.283); let d = 0, e; do { d += 0.1; e = G.bunkerAt(H, B.x + ux * d, B.y + uy * d); } while (e && e.b === B && e.t < 1 && d < 30); top += G.heightAt(H, B.x + ux * d, B.y + uy * d) / 16; }
    const depth = top - floor; faces.push({ hi, bi, kind: B.kind, depth }); // floor below the lip top, averaged round the bunker
    if (!(depth > 0.4 && depth < 2.6)) bad.push(hi + '/' + bi + ' depth ' + depth.toFixed(2));
    if (G.surfaceAt(H, B.x, B.y) !== 'sand') bad.push(hi + '/' + bi + ' centre not sand');
    for (let a = 0; a < 6.28; a += 0.2) for (let r = 0; r < 18; r += 0.3) { const x = B.x + Math.cos(a) * r, y = B.y + Math.sin(a) * r, q = G.bunkerAt(H, x, y); if (!q || q.b !== B || q.t > 1) continue; const g = H.green, dx = x - g.c[0], dy = y - g.c[1], c = Math.cos(g.rot), sn = Math.sin(g.rot); if (Math.hypot((dx * c + dy * sn) / g.rx, (-dx * sn + dy * c) / g.ry) < 1.0) { bad.push(hi + '/' + bi + ' lip on the green'); a = 9; break; } if (G.waterQ(H, x, y) < 1) { bad.push(hi + '/' + bi + ' in water'); a = 9; break; } } }));
  ok(!bad.length, 'every bunker is a bowl 0.4-2.6 m below its lip, lip off the green, out of the water (' + bad.slice(0, 4).join('; ') + ')');
  ok(kinds.green > 10 && kinds.fair > 5 && kinds.pot > 20, 'greenside, fairway and links pot bunkers (' + JSON.stringify(kinds) + ')');
  const avg = k => { const f = faces.filter(q => q.kind === k); return f.reduce((a, q) => a + q.depth, 0) / f.length; };
  ok(avg('green') > avg('fair') + 0.3, 'greenside bunkers are deeper than fairway bunkers (' + avg('green').toFixed(2) + ' vs ' + avg('fair').toFixed(2) + ' m)');
  { const H = MH[0], B = G.bunkersOf(H)[1]; let mx = 0, inSand = 0; for (let a = 0; a < 6.28; a += 0.1) for (let r = 0; r < 16; r += 0.1) { const x = B.x + Math.cos(a) * r, y = B.y + Math.sin(a) * r, e = G.bunkerAt(H, x, y); if (!e || e.b !== B || e.t > 1) continue; const g = G.gradAt(H, x, y), sl = Math.hypot(g[0], g[1]); if (e.q > 1) mx = Math.max(mx, sl); else inSand = Math.max(inSand, sl); }
    ok(mx > 1.0 && mx < 2.0 && inSand < 0.7, 'greenside face is steep grass (max slope ' + mx.toFixed(2) + '), the sand floor gentle (' + inSand.toFixed(2) + ')');
    const fe = G.bunkerAt(H, B.x + B.fx * (B.rx + 0.8), B.y + B.fy * (B.rx + 0.8)); ok(fe && fe.q > 1 && G.surfaceAt(H, B.x + B.fx * (B.rx + 0.8), B.y + B.fy * (B.rx + 0.8)) !== 'sand', 'the face beyond the sand edge is grass'); }
  // the ball rests in the bowl: a ball rolled in from the entry side runs down toward the bottom and stops on the sand floor
  { const H = MH[0], B = G.bunkersOf(H)[1]; H.pin = { x: H.def.pins[0][0], y: H.def.pins[0][1] }; const sx = B.x - B.fx * (B.rx + 3), sy = B.y - B.fy * (B.rx + 3); let deep = 0, n = 0;
    for (const pw of [0.05, 0.07, 0.09, 0.11, 0.13]) { const r = G.simulate(H, { x: sx, y: sy, lie: 'rough' }, { club: 'PT', aim: Math.atan2(B.fx, B.fy), power: pw }, [0, 0], null), e = G.bunkerAt(H, r.rest.x, r.rest.y); if (r.rest.surf !== 'sand') continue; n++; if (e.q < 0.75) deep++; ok(Math.abs(r.rest.z - G.heightAt(H, r.rest.x, r.rest.y)) < 1e-6, 'ball at rest sits on the sand floor'); }
    ok(n >= 2 && deep >= 2, 'a ball rolling in runs down to the bottom of the bowl (' + deep + '/' + n + ')'); }
  // landings in sand stop quickly; steep fast ones occasionally plug (deterministic: same shot, same result)
  { let n = 0, pl = 0, roll = 0, det = true; for (const [hi, bi] of [[0, 1], [0, 2], [1, 1], [3, 3]]) { const H = MH[hi], B = G.bunkersOf(H)[bi]; H.pin = { x: H.def.pins[0][0], y: H.def.pins[0][1] }; const sx = B.x - B.fx * 130, sy = B.y - B.fy * 130;
      for (const club of ['8I', '9I', 'PW']) for (let a = -0.03; a <= 0.03; a += 0.006) for (let pw = 0.6; pw <= 1.0; pw += 0.04) { const inp = { club, aim: Math.atan2(B.x - sx, B.y - sy) + a, power: pw }, r = G.simulate(H, { x: sx, y: sy, lie: 'fairway' }, inp, [0, 0], null), ld = r.events.find(e => e.type === 'land');
        if (!ld || ld.surf !== 'sand') continue; n++; if (r.plugged) pl++; else roll = Math.max(roll, Math.hypot(r.rest.x - ld.x, r.rest.y - ld.y)); if (n % 7 === 0 && JSON.stringify(G.simulate(H, { x: sx, y: sy, lie: 'fairway' }, inp, [0, 0], null).rest) !== JSON.stringify(r.rest)) det = false; } }
    ok(n > 40 && pl / n > 0.02 && pl / n < 0.2, 'steep landings occasionally plug (' + pl + '/' + n + ')'); ok(roll < 2.5, 'a landing in sand stops quickly (max ' + roll.toFixed(2) + ' m)'); ok(det, 'plugging is deterministic'); }
  // lie penalties out of a real bunker: clean sand < fairway, plugged < clean; a wedge pops up higher from sand
  { const H = MH[0], B = G.bunkersOf(H)[0], st = lie => G.simulate(H, { x: B.x, y: B.y, lie }, { club: '9I', aim: Math.atan2(B.fx, B.fy), power: 0.9 }, [0, 0], null);
    const f = st('fairway'), sd = st('sand'), pg = st('plugged'); ok(f.carry > sd.carry * 1.1 && sd.carry > pg.carry * 1.2, 'distance by lie: fairway ' + f.carry.toFixed(0) + ' > sand ' + sd.carry.toFixed(0) + ' > plugged ' + pg.carry.toFixed(0) + ' m');
    const w = lie => G.simulate(H, { x: B.x, y: B.y, lie }, { club: 'SW', aim: 0, power: 0.4 }, [0, 0], null).launch.angle; ok(w('sand') > w('fairway') + 5, 'a greenside splash pops up (' + w('sand').toFixed(1) + ' vs ' + w('fairway').toFixed(1) + ' deg)'); }
  // a low shot out of a deep greenside bunker catches its face and drops back in; a wedge gets out
  { let lipped = 0, back = 0, out = 0; for (const [hi, bi] of [[0, 1], [1, 1], [0, 2], [2, 3]]) { const H = MH[hi], B = G.bunkersOf(H)[bi]; H.pin = { x: H.def.pins[0][0], y: H.def.pins[0][1] }; const aim = Math.atan2(B.fx, B.fy);
      const lo = G.simulate(H, { x: B.x, y: B.y, lie: 'sand' }, { club: '3W', aim, power: 1 }, [0, 0], null); if (lo.lip) { lipped++; if (lo.rest.surf === 'sand') back++; }
      const sw = G.simulate(H, { x: B.x, y: B.y, lie: 'sand' }, { club: 'SW', aim: Math.atan2(H.pin.x - B.x, H.pin.y - B.y), power: 0.6 }, [0, 0], null); if (!sw.lip && sw.rest.surf !== 'sand') out++; }
    ok(lipped === 4 && back === 4, 'low 3-wood from a greenside bunker hits the face and drops back (' + back + '/' + lipped + ')'); ok(out === 4, 'a sand wedge splashes out (' + out + '/4)');
    const s0 = G.newMatch({ seed: 'lip', holes: [0] }), B0 = G.bunkersOf(G.holeOf(s0))[1]; s0.balls[0] = { x: B0.x, y: B0.y, lie: 'sand', strokes: 1, done: false, picked: false, style: 0 }; const rr = G.applyShot(s0, { club: '3W', aim: Math.atan2(B0.fx, B0.fy), power: 1, seed: 'q' }).result; ok(rr.announce === 'Caught the lip!' && rr.lie === 'sand', 'the lip shot is announced and leaves the ball in the sand'); }
  // Dec 16 2026: trackball full swings shape by the stroke angles (down-right then up-right = a big slice; the more angle, the more bend)
  { const dr = [{ x: 0, y: 0 }]; for (let k = 1; k <= 10; k++) dr.push({ x: k * 4, y: k * 8 }); ok(Math.abs(G.backAngle(dr) - 26.6) < 0.5 && Math.abs(G.fwdAngle(20, -40, 20, -40) - 26.6) < 0.5, 'stroke angles read from the thumb (back ' + G.backAngle(dr).toFixed(1) + ' deg)');
    const sl = G.angleShot(28, 28), fd = G.angleShot(16, 16), st = G.angleShot(8, -7), hk = G.angleShot(-28, -28), H = G.hole(0); H.pin = { x: 50, y: 366 };
    ok(sl.path > 1.3 && sl.name === 'Slice' && fd.path > 0.2 && fd.path < sl.path && st.path === 0 && st.name === 'Straight' && hk.path < -1.3, 'angle shaping: slice ' + sl.path.toFixed(2) + ', fade ' + fd.path.toFixed(2) + ', straight, hook');
    const lx = p => { const r = G.simulate(H, { x: 0, y: 0, lie: 'tee' }, { club: '7I', aim: 0, power: 1, path: p }, [0, 0], null); return r.events.find(e => e.type === 'land').x; };
    ok(lx(1.4) > lx(0.9) + 5 && lx(0.9) > 15, 'a full slice now bends further than the old one (' + lx(0.9).toFixed(0) + ' -> ' + lx(1.4).toFixed(0) + ' m right on a 7-iron)'); }
  // courses: Resaca Ranch nine, Padre Dunes nine, both; 'main' (old rooms / replays) is still the original three holes
  { const r = G.newMatch({ seed: 'c', course: 'resaca' }), p = G.newMatch({ seed: 'c', opts: { course: 'padre' } }), b = G.newMatch({ seed: 'c', course: 'ranch18' }), m = G.newMatch({ seed: 'c' });
    ok(r.holes.join() === '0,1,2,3,4,5,6,7,8' && r.course === 'Resaca Ranch' && p.holes[0] === 9 && p.holes.length === 9 && p.course === 'Padre Dunes' && b.holes.length === 18 && m.holes.join() === '0,1,2' && m.opts.course === 'main', 'course keys: resaca, padre, ranch18; main = the old 3 holes');
    const par = k => G.MCOURSES[k].holes.reduce((a, i) => a + G.hole(i).par, 0); ok(['resaca', 'padre', 'mesa', 'bluffs', 'piedra', 'arroyo'].every(k => par(k) === 36), 'each nine is par 36');
    const pars = k => G.MCOURSES[k].holes.map(i => G.hole(i).par); ok(['resaca', 'padre', 'mesa', 'bluffs'].every(k => [3, 4, 5].every(v => pars(k).includes(v))), 'each nine mixes par 3s, 4s and 5s');
    // Dec 8 2026: Mesa Roja (holes 18-26), Bluebonnet Bluffs (27-35), and both as an 18
    const me = G.newMatch({ seed: 'c', course: 'mesa' }), bl = G.newMatch({ seed: 'c', opts: { course: 'bluffs' } }), w18 = G.newMatch({ seed: 'c', course: 'west18' });
    ok(me.holes.join() === '18,19,20,21,22,23,24,25,26' && me.course === 'Mesa Roja' && bl.holes.join() === '27,28,29,30,31,32,33,34,35' && bl.course === 'Bluebonnet Bluffs' && w18.holes.length === 18 && w18.holes[0] === 18 && w18.holes[17] === 35, 'course keys: mesa, bluffs, west18');
    ok(new Set(G.COURSE.holes.map(h => h.name)).size === 90 && new Set(G.COURSE.holes.map(h => h.seed)).size === 90, 'every hole has its own name and seed');
    // Dec 18 2026: the pine eighteen (Piney Woods 72-80, Big Thicket 81-89): theme pines, mostly tall pines, par 72
    const pw = G.newMatch({ seed: 'c', course: 'piney' }), p18 = G.newMatch({ seed: 'c', course: 'pines18' });
    ok(pw.holes[0] === 72 && pw.course === 'Piney Woods' && p18.holes.length === 18 && p18.holes[17] === 89 && par('piney') + par('thicket') === 72 && MH.slice(72, 90).every(H => H.def.theme === 'pines' && H.trees.filter(t => t.type === 'pine').length > H.trees.length * 0.7) && G.lieName(G.hole(72), 'deep') === 'Pine straw', 'Piney Woods 18: pine theme, tall pines, par 72, pine straw');
    // Dec 16 2026: the two hard nines (Laguna Madre 54-62, Diablo Ridge 63-71) and the Championship 18
    const lg = G.newMatch({ seed: 'c', course: 'laguna' }), dr = G.newMatch({ seed: 'c', opts: { course: 'diablo' } }), ch = G.newMatch({ seed: 'c', course: 'champ18' });
    ok(lg.holes.join() === '54,55,56,57,58,59,60,61,62' && lg.course === 'Laguna Madre' && dr.holes[0] === 63 && dr.course === 'Diablo Ridge' && ch.holes.length === 18 && ch.holes[17] === 71 && par('laguna') === 36 && par('diablo') === 36 && ['laguna', 'diablo'].every(k => [3, 4, 5].every(v => pars(k).includes(v))), 'course keys: laguna, diablo, champ18 (par 36 each nine)');
    const avg = (hs, f) => hs.reduce((a, i) => a + f(G.hole(i)), 0) / hs.length, fw = H => H.def.route.slice(1).reduce((a, r) => a + r[2], 0) / (H.def.route.length - 1), ga = H => H.green.rx * H.green.ry;
    ok(avg(G.MCOURSES.champ18.holes, fw) < avg(G.MCOURSES.ranch18.holes, fw) - 2 && avg(G.MCOURSES.champ18.holes, ga) < avg(G.MCOURSES.ranch18.holes, ga) * 0.8 && avg(G.MCOURSES.champ18.holes, H => H.def.ob) < avg(G.MCOURSES.ranch18.holes, H => H.def.ob), 'the hard nines: narrower fairways, smaller greens, tighter out of bounds than Ranch & Dunes'); }
  // themed ground: mesa-top tees drop to the fairway, canyon walls rise beyond the rough but stand clear of the tee and the green, and the old holes have none of it
  { const hd = MH[23], drop = hd.teeH - G.heightAt(hd, hd.green.c[0], hd.green.c[1]); ok(drop > 20 && Math.abs(G.heightAt(hd, 0, 0) - hd.teeH) < 0.05, 'Hoodoo: the tee is ' + drop.toFixed(0) + ' m above the green, and level');
    ok(MH[31].teeH - G.heightAt(MH[31], MH[31].green.c[0], MH[31].green.c[1]) > 20, 'The Bluff: a big drop too');
    const nr = MH[22], mid = nr.def.route[3], fl = G.heightAt(nr, mid[0], mid[1]), wl = G.heightAt(nr, mid[0] - 50, mid[1]), wr = G.heightAt(nr, mid[0] + 50, mid[1]); ok(wl - fl > 12 && wr - fl > 12, 'The Narrows: walls ' + (wl - fl).toFixed(0) + ' m and ' + (wr - fl).toFixed(0) + ' m above the fairway');
    const g = nr.green.c, ring = [0, 1, 2, 3, 4, 5, 6, 7].map(k => G.heightAt(nr, g[0] + Math.cos(k * 0.785) * 26, g[1] + Math.sin(k * 0.785) * 26) - G.heightAt(nr, g[0], g[1])); ok(Math.max.apply(null, ring) < 4, 'the walls stand clear of the green (' + Math.max.apply(null, ring).toFixed(1) + ' m at 26 m)');
    const wh = MH[28], m2 = wh.def.route[2]; ok(G.heightAt(wh, m2[0], m2[1]) - G.heightAt(wh, m2[0] - 48, m2[1]) > 5 && G.heightAt(wh, m2[0], m2[1]) - G.heightAt(wh, m2[0] + 48, m2[1]) > 5, 'Whitetail Hill: the ground falls away both sides of the ridge');
    ok(MH.slice(18, 27).every(H => H.def.theme === 'desert' && H.surfT === G.DSURF) && MH.slice(27, 45).every(H => H.def.theme === 'hills' && H.surfT === G.MSURF) && MH.slice(45, 54).every(H => H.def.theme === 'desert' && H.def.arroyo && H.surfT === G.DSURF) && G.newMatch({ seed: 'c', course: 'arroyo' }).holes.join() === '45,46,47,48,49,50,51,52,53' && G.newMatch({ seed: 'c', course: 'piedra' }).holes.join() === '36,37,38,39,40,41,42,43,44' && MH.slice(0, 18).every(H => !H.def.theme && !H.def.walls && !H.def.mesas), 'Mesa Roja is desert (firm), Bluebonnet Bluffs is hills, the first eighteen are untouched');
    ok(MH.slice(18).every(H => H.trees.every(t => { const q = G.gradAt(H, t.x, t.y); return q[0] * q[0] + q[1] * q[1] <= 0.2; })), 'no trees on the cliff faces');
    ok(MH.slice(18, 27).every(H => H.trees.every(t => t.type !== 'oak')), 'the desert grows mesquite (and palms at the water), no oaks');
    // a ball hit into a canyon wall comes back down toward the fairway
    { const H = MH[22], mid = H.def.route[2]; H.pin = { x: H.def.pins[0][0], y: H.def.pins[0][1] }; const r = G.simulate(H, { x: mid[0], y: mid[1] - 60, lie: 'fairway' }, { club: '7I', aim: 0.35, power: 1 }, [0, 0], null), ld = r.events.find(e => e.type === 'land'), c0 = G.corr(H, ld.x, ld.y), c1 = G.corr(H, r.rest.x, r.rest.y);
      ok(c0.d > c0.w + 14 && c1.d < c0.d - 6 && r.out === 'ok', 'a shot into the wall (landed ' + c0.d.toFixed(0) + ' m off line) rolls back to ' + c1.d.toFixed(0) + ' m, lie ' + r.rest.lie); } }
  // desert wind sits between the ranch and the links
  { let wm = 0, wr = 0, wl = 0; for (let k = 0; k < 40; k++) { wm += G.windFor(G.newMatch({ seed: 'w' + k, course: 'mesa' }), 0).mph; wr += G.windFor(G.newMatch({ seed: 'w' + k, course: 'resaca' }), 0).mph; wl += G.windFor(G.newMatch({ seed: 'w' + k, course: 'padre' }), 0).mph; } ok(wm > wr + 40 && wm < wl, 'Mesa Roja wind ' + (wm / 40).toFixed(1) + ' mph: more than the ranch (' + (wr / 40).toFixed(1) + '), less than the links (' + (wl / 40).toFixed(1) + ')'); }
  MH.forEach((H, i) => { const D = H.def, n = i + 1;
    ok(G.surfaceAt(H, H.tee.x, H.tee.y) === 'tee' && G.surfaceAt(H, D.green.c[0], D.green.c[1]) === 'green' && D.pins.every(p => G.surfaceAt(H, p[0], p[1]) === 'green'), 'hole ' + n + ' tee, green and every pin on their surfaces');
    ok(H.trees.every(t => !['fairway', 'green', 'sand', 'water', 'tee'].includes(G.surfaceAt(H, t.x, t.y))), 'hole ' + n + ' no trees in play surfaces or water (' + H.trees.filter(t => ['fairway', 'green', 'sand', 'water', 'tee'].includes(G.surfaceAt(H, t.x, t.y))).map(t => t.type + '@' + t.x.toFixed(0) + ',' + t.y.toFixed(0)).join(' ') + ')');
    let mx = 0; for (let a = 0; a < 6.28; a += 0.4) for (let q = 0; q < 0.95; q += 0.15) { const x = D.green.c[0] + Math.cos(a) * D.green.rx * q, y = D.green.c[1] + Math.sin(a) * D.green.ry * q; if (G.surfaceAt(H, x, y) !== 'green') continue; const g = G.gradAt(H, x, y); mx = Math.max(mx, Math.hypot(g[0], g[1])); } ok(mx < 0.05, 'hole ' + n + ' green puttable (max ' + (mx * 100).toFixed(1) + '%)');
    const y = H.yards; ok(H.par === 3 ? y > 120 && y < 210 : H.par === 4 ? y > 280 && y < 500 : y > 480 && y < 600, 'hole ' + n + ' ' + H.name + ' par ' + H.par + ' at ' + y + ' yd'); });
  // links: windier, firmer (the same drive runs further), and a Gulf on one side
  { let wl = 0, wr = 0; for (let k = 0; k < 40; k++) { wl += G.windFor(G.newMatch({ seed: 'w' + k, course: 'padre' }), 0).mph; wr += G.windFor(G.newMatch({ seed: 'w' + k, course: 'resaca' }), 0).mph; } ok(wl / 40 > wr / 40 + 4, 'Padre Dunes is windier (' + (wl / 40).toFixed(1) + ' vs ' + (wr / 40).toFixed(1) + ' mph)');
    const run = i => { const H = MH[i], r = G.simulate(H, { x: 0, y: 0, lie: 'tee' }, { club: 'DR', aim: Math.atan2(H.def.route[2][0], H.def.route[2][1]), power: 1 }, [0, 0], null); return r.total - r.carry; }; ok(run(9) > run(0) + 8, 'links fairways run (' + (run(9) * G.YD).toFixed(0) + ' vs ' + (run(0) * G.YD).toFixed(0) + ' yd of roll)');
    ok(MH.slice(9, 18).concat(MH.slice(54, 63)).every(H => H.def.links && H.def.sea) && MH.slice(0, 9).concat(MH.slice(18, 54), MH.slice(63)).every(H => !H.def.links), 'Padre Dunes and Laguna Madre holes are links by the water'); }
  // every hole is playable: the scripted player finishes each within par + 3, and the full 18 replays exactly
  { let s = G.newMatch({ seed: 'm18', course: 'ranch18', players: [{ name: 'A' }, { name: 'B' }] }), k = 0; while (!s.over && k < 300) { const inp = P.planShot(G, s, 'z' + k); s = G.applyShot(s, inp).state; k++; }
    ok(s.over && s.scores.every(row => row.length === 18 && row.every((v, i) => v <= MH[i].par + 3)), 'scripted 2-player round finishes all 18 within par + 3 (' + s.scores[0].join(',') + ')');
    ok(JSON.stringify(G.replay({ seed: 'm18', course: 'ranch18', players: [{ name: 'A' }, { name: 'B' }] }, s.log).state.scores) === JSON.stringify(s.scores), 'the 18-hole match replays exactly'); }
  { let s = G.newMatch({ seed: 'w18', course: 'west18', players: [{ name: 'A' }, { name: 'B' }] }), k = 0; while (!s.over && k < 300) { const inp = P.planShot(G, s, 'z' + k); s = G.applyShot(s, inp).state; k++; }
    ok(s.over && s.scores.every(row => row.length === 18 && row.every((v, i) => v <= MH[18 + i].par + 3)), 'scripted 2-player round finishes Mesa Roja and Bluebonnet Bluffs within par + 3 (' + s.scores[0].join(',') + ')');
    ok(JSON.stringify(G.replay({ seed: 'w18', course: 'west18', players: [{ name: 'A' }, { name: 'B' }] }, s.log).state.scores) === JSON.stringify(s.scores), 'the Mesa & Bluffs 18 replays exactly'); }
}
// ---- net: loopback transport + ghost replay
(async () => {
  const hub = N.loopHub();
  const a = N.loopback(hub), b = N.loopback(hub); const gotB = [], pres = [];
  b.onShot(m => gotB.push(m)); b.onPresence(p => pres.push(p));
  await a.join('ROOM1', { name: 'Steve' }); await b.join('ROOM1', { name: 'Louie' });
  await a.sendShot({ p: 0, club: 'DR', aim: 0, power: 1, seed: 's1' });
  ok(gotB.length === 1 && gotB[0].input.club === 'DR', 'loopback delivers shots to others');
  ok(pres.length && pres[pres.length - 1].length === 2, 'presence lists both players');
  // two phones reach the same state from the same inputs
  const o = { players: [{ name: 'A' }, { name: 'B' }], seed: 'net' }; let sA = G.newMatch(o), sB = G.newMatch(o);
  const mA = N.matchSync(a, () => sA, x => { sA = x; }), mB = N.matchSync(b, () => sB, x => { sB = x; });
  await mA.play({ club: 'DR', aim: 0.02, power: 0.95, path: 0, seed: 'q1' });
  ok(JSON.stringify(sA) === JSON.stringify(sB), 'both phones in sync after a shot');
  // ghost replays recorded inputs in order
  const rec = G.replay(o, [{ p: 0, club: 'DR', aim: 0, power: 1, seed: 1 }, { p: 1, club: 'DR', aim: 0, power: 0.9, seed: 2 }]);
  const seen = []; const gh = N.ghost(rec.state.log, { delay: 0 }); gh.onShot(m => seen.push(m.input.seed)); await gh.run();
  ok(seen.join() === '1,2', 'ghost replays shot inputs in order');
  a.leave(); ok(hub.rooms.ROOM1.size === 1, 'leave updates the room');
  // ---- 8 players + wagers (bookkeeping, settled pair by pair from the scores)
  { const ps = Array.from({ length: 9 }, (_, i) => ({ name: 'P' + (i + 1) })), s8 = G.newMatch({ players: ps, seed: 'eight' });
    ok(s8.players.length === 8 && new Set(s8.players.map(p => p.color)).size === 8, 'up to 8 players, 8 different colours');
    const s = G.newMatch({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 'w', holes: [0, 1, 2] });
    s.scores = [[4, 5, 3], [5, 5, 4], [4, 6, null]]; // C has not finished hole 3
    const t = G.wagerTally(s, [{ type: 'match', amt: 10 }, { type: 'hole', amt: 5, from: 0 }, { type: 'stroke', amt: 1 }, { type: 'hole', amt: 2, from: 2 }]);
    // match: A 12 v B 14 -> A +10; A 9 v C 10 (2 holes) -> A +10; B 10 v C 10 -> 0
    ok(JSON.stringify(t.rows[0].by) === '[20,-10,-10]', 'match wager pairwise: ' + JSON.stringify(t.rows[0].by));
    // per hole $5: A-B: h1 A, h3 A -> +10; A-C: h2 A -> +5; B-C: h1 C, h2 B -> 0
    ok(JSON.stringify(t.rows[1].by) === '[15,-10,-5]', 'per-hole wager, ties push: ' + JSON.stringify(t.rows[1].by));
    // per stroke $1: A-B +2, A-C +1 (2 holes: 9 v 10), B-C 0
    ok(JSON.stringify(t.rows[2].by) === '[3,-2,-1]', 'per-stroke wager: ' + JSON.stringify(t.rows[2].by));
    ok(JSON.stringify(t.rows[3].by) === '[2,-2,0]', 'per-hole wager added on hole 3 counts from hole 3 only: ' + JSON.stringify(t.rows[3].by));
    ok(t.net.reduce((a, b) => a + b, 0) === 0 && JSON.stringify(t.net) === '[40,-24,-16]', 'everyone nets to zero: ' + JSON.stringify(t.net)); }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
