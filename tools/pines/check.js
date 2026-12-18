// node tools/hard/check.js [i ...]: splice tools/pines/holes.js in as holes 72-89 and check each one: built OK, yardage, and whether the green
// can be reached in regulation (par - 2 shots) with straight shots and with shaped shots (beam search over clubs, aims, power, shapes).
const G = require('../../golf.js'), defs = require('./holes.js'); defs.forEach((d, i) => { G.COURSE.holes[72 + i] = d; });
const which = process.argv.slice(2).map(Number); const list = which.length ? which : defs.map((_, i) => i);
const CL = ['DR', '3W', '5W', '3H', '4I', '5I', '6I', '7I', '8I', '9I', 'PW', 'SW', 'LW'], SH = [[0, 0], [-1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]];
const good = s => s === 'fairway' || s === 'green' || s === 'fringe';
for (const i of list) { const hi = 72 + i, H = G.hole(hi), pin = H.def.pins[0]; H.pin = { x: pin[0], y: pin[1] };
  const step = (st, shapes) => { const out = [], base = Math.atan2(pin[0] - st.x, pin[1] - st.y);
    for (const c of CL) { if (st.lie !== 'tee' && c === 'DR') continue;
      for (const [b, f] of shapes) { const z = G.zoneShot(b, f);
        for (let da = -0.7; da <= 0.7001; da += 0.05) for (const pw of [1, 0.85]) {
          const r = G.simulate(H, st, { club: c, power: pw, path: z.path, aim: base + da + z.aimOff }, [0, 0], null, { coarse: true });
          if (r.out !== 'ok' && r.out !== 'cup') continue; const R = r.rest; if (!R || R.x == null) continue; const s = G.surfaceAt(H, R.x, R.y); if (!good(s)) continue;
          out.push({ x: R.x, y: R.y, lie: s, d: Math.hypot(R.x - pin[0], R.y - pin[1]), how: c + ' ' + z.name, onG: s === 'green' }); } } }
    return out; };
  const res = {};
  for (const [nm, shapes] of [['straight', [[0, 0]]], ['shaped', SH]]) {
    let beam = [{ x: H.tee.x, y: H.tee.y, lie: 'tee', path: [] }], n = 0, done = null;
    while (n < H.par && !done) { n++; const all = []; for (const st of beam) step(st, shapes).forEach(o => { o.path = st.path.concat(o.how); all.push(o); });
      const g = all.filter(o => o.onG).sort((a, b) => a.d - b.d); if (g.length) { done = g[0]; break; }
      all.sort((a, b) => a.d - b.d); beam = []; for (const o of all) { if (beam.every(q => Math.hypot(q.x - o.x, q.y - o.y) > 10)) beam.push(o); if (beam.length >= 5) break; } if (!beam.length) break; }
    res[nm] = done ? n : 99; res[nm + 'P'] = done ? done.path.join(' > ') : '-'; }
  const reg = Math.min(res.straight, res.shaped) <= H.par - 2;
  console.log((reg ? 'OK ' : 'BAD') + ' #' + (i + 1) + ' ' + H.name + ' par ' + H.par + ' ' + H.yards + 'yd  straight ' + res.straight + ' shaped ' + res.shaped + '  | ' + res.shapedP); }
