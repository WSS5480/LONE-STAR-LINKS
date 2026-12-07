// Lone Star Links — scripted player for the capture scripts. It only PLANS (club, aim, power, shape) by searching the real
// engine with the exact seed the next swing will use; cap.js then performs that plan as touch gestures on the real pad,
// club buttons and course drag, so every shot goes through the same handlers a thumb does.
// want: null (best shot) | 'water' | 'sand' | 'tree' | 'hole' ; target: {x,y} engine metres (default the pin)
export function createAuto(ctx) {
  const { G, A } = ctx;
  function seedNext() { return window.__golf && window.__golf.nextSeed() || 'auto'; }
  function score(r, want, tgt, s) {
    const sim = r.sim, rest = sim.rest, d = Math.hypot(rest.x - tgt.x, rest.y - tgt.y), ev = sim.events;
    if (want === 'water') return r.out === 'water' ? Math.hypot(sim.events.find(e => e.type === 'splash').x - tgt.x, sim.events.find(e => e.type === 'splash').y - tgt.y) * 0.1 : 1e4;
    if (want === 'tree') return ev.some(e => e.type === 'tree') && r.out === 'ok' ? d * 0.01 + (ev.some(e => e.type === 'tree' && e.leaf) ? 0 : 5) : 1e4;
    if (want === 'sand') return r.lie === 'sand' && !r.sim.plugged ? d * 0.05 : 1e4 + d;
    if (want === 'hole') return r.holed ? 0 : d * 10 + 50;
    let p = d; if (r.out !== 'ok' && r.out !== 'cup') p += 5000; if (r.holed) p += 4; // captures: don't let the seed-aware planner fish for hole-outs
    const lie = r.lie; p += lie === 'deep' ? 40 : lie === 'rough' ? 12 : lie === 'sand' ? 30 : lie === 'plugged' ? 60 : 0;
    if (ev.some(e => e.type === 'tree')) p += 25;
    return p;
  }
  function plan(o) {
    o = o || {}; const s = A.s, p = s.turn, b = s.balls[p], h = G.holeOf(s), seed = seedNext();
    if (s.cid === 'putt') { const pl = G.planPutt(s, seed); return { sc: pl.sc, club: 'PT', aim: pl.aim, shotAim: pl.aim, power: pl.power, path: 0, b: 0, f: 0, name: 'Putt', type: 'normal', out: pl.out, lie: pl.lie, holed: pl.holed }; }
    const tgt = o.target || { x: h.pin.x, y: h.pin.y }, want = o.want || null, base = Math.atan2(tgt.x - b.x, tgt.y - b.y);
    const d = Math.hypot(tgt.x - b.x, tgt.y - b.y);
    let best = null;
    // paths are trackball zone pairs [b, f]; the shot aim = base aim + the zone's start-line offset (exactly what the pad sends)
    const tryOne = (club, aim, power, zp, type) => { power = +power.toFixed(4); const z = G.zoneShot(zp[0], zp[1], club === 'PT'), shotAim = +(aim + z.aimOff).toFixed(6), path = +z.path.toFixed(4); const r = G.applyShot(s, { p, club, aim: shotAim, power, path, type, spin: 'none', seed }).result; const sc = score(r, want, tgt, s); if (!best || sc < best.sc) best = { sc, club, aim, shotAim, power, path, b: zp[0], f: zp[1], name: z.name, type, out: r.out, lie: r.lie, holed: r.holed, endD: r.endD }; };
    const putt = o.club === 'PT' || (!o.club && G.suggestClub(s) === 'PT');
    if (putt) {
      for (let da = -0.16; da <= 0.16; da += 0.008) for (let pw = 0.05; pw <= 1.0; pw += 0.02) tryOne('PT', base + da, pw, [0, 0], 'normal');
      const c = best; for (let da = -0.008; da <= 0.008; da += 0.001) for (let pw = -0.025; pw <= 0.025; pw += 0.0025) tryOne('PT', c.aim + da, Math.max(0.035, c.power + pw), [0, 0], 'normal');
      if (o.miss && best.holed) { const c2 = best; best = null; tryOne('PT', c2.aim + 0.05, c2.power * 0.9, [0, 0], 'normal'); }
      return best;
    }
    const clubs = o.club ? [o.club] : G.CLUBS.filter(c => !c.putter && (c.id !== 'DR' || b.lie === 'tee')).map(c => c.id);
    const types = o.type ? [o.type] : ['normal'];
    const paths = o.zones || [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]];
    const spread = o.spread || 0.1;
    clubs.forEach(club => { const C = G.CLUB[club]; if (C.carry / G.YD < d * 0.45 && !want) return; types.forEach(type => { for (let pw = 0.5; pw <= 1.0001; pw += 0.05) for (let da = -spread; da <= spread; da += 0.02) paths.forEach(pa => tryOne(club, base + da, pw, pa, type)); }); });
    if (best) { const c = best; for (let da = -0.02; da <= 0.02; da += 0.005) for (let pw = -0.05; pw <= 0.05; pw += 0.01) if (c.power + pw <= 1) tryOne(c.club, c.aim + da, c.power + pw, [c.b, c.f], c.type); }
    return best;
  }
  return { plan };
}
