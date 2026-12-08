// node run.js <idx 0-8> [json params]: splice the generated holes into a fresh golf.js and run the shape check on one hole
const idx = +process.argv[2], prm = JSON.parse(process.argv[3] || '{}');
delete require.cache[require.resolve('/home/claude/lone-star-links/golf.js')];
const G = require('/home/claude/lone-star-links/golf.js'); const defs = require('./holes.js').make(prm);
if (!process.env.FILE) defs.forEach((d, i) => { G.COURSE.holes[45 + i] = d; });
const hi = 45 + idx, H = G.hole(hi), pin = H.def.pins[0]; H.pin = { x: pin[0], y: pin[1] };
const CL = ['DR','3W','5W','3H','4I','5I','6I','7I','8I','9I','PW','SW','LW'], SH = [[0,0],[-1,-1],[-1,0],[0,-1],[1,1],[1,0],[0,1],[-1,1],[1,-1]];
const good = s => s === 'fairway' || s === 'green' || s === 'fringe';
function step(st, shapes) { const out = [], base = Math.atan2(pin[0] - st.x, pin[1] - st.y);
  for (const c of CL) { if (st.lie !== 'tee' && c === 'DR') continue;
    for (const [b, f] of shapes) { const z = G.zoneShot(b, f);
      for (let da = -0.8; da <= 0.8001; da += 0.04) for (const pw of [1, 0.8]) {
        const r = G.simulate(H, st, { club: c, power: pw, path: z.path, aim: base + da + z.aimOff }, [0, 0], null, { coarse: true });
        if (r.out !== 'ok' && r.out !== 'cup') continue; const R = r.rest; if (!R || R.x == null) continue; const s = G.surfaceAt(H, R.x, R.y); if (!good(s)) continue;
        out.push({ x: R.x, y: R.y, lie: s, d: Math.hypot(R.x - pin[0], R.y - pin[1]), how: c + ' ' + z.name + '@' + R.x.toFixed(0) + ',' + R.y.toFixed(0), onG: s === 'green' }); } } }
  return out; }
const res = {};
for (const [nm, shapes] of [['straight', [[0, 0]]], ['shaped', SH]]) {
  let beam = [{ x: H.tee.x, y: H.tee.y, lie: 'tee', path: [] }], n = 0, done = null;
  while (n < H.par && !done) { n++; const all = []; for (const st of beam) step(st, shapes).forEach(o => { o.path = st.path.concat(o.how); all.push(o); });
    const g = all.filter(o => o.onG).sort((a, b) => a.d - b.d); if (g.length) { done = g[0]; break; }
    all.sort((a, b) => a.d - b.d); beam = []; for (const o of all) { if (beam.every(q => Math.hypot(q.x - o.x, q.y - o.y) > 10)) beam.push(o); if (beam.length >= 6) break; } if (!beam.length) break; }
  res[nm] = done ? n : 99; res[nm + 'P'] = done ? done.path.join(' > ') : '-'; }
const need = H.par - 2; // regulation: green in par-2
console.log(JSON.stringify({ hole: hi, name: H.name, par: H.par, yd: H.yards, straight: res.straight, shaped: res.shaped, ok: res.shaped <= need && res.straight > res.shaped, sp: res.shapedP, st: res.straightP }));
