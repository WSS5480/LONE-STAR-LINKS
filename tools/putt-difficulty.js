// node tools/putt-difficulty.js [famous|classic] [rounds=200] -> human-like difficulty check for a putting course.
// Each putt: the scripted planner (Golf.planPutt, a lighter search) picks aim + pace, then a "human" error is added:
// pace x (1 +/- up to 10%), aim +/- up to 1.5 degrees (uniform). Reports the average score per hole, how often each hole is
// holed in par or better, water/penalty rate and three-putt-or-worse rate. Deterministic (seeded).
const G = require('../golf.js');
const key = process.argv[2] || 'famous', N = +process.argv[3] || 200, C = G.PCOURSES[key];
const rnd = G.rng('difficulty-' + key), U = () => rnd() * 2 - 1, DEG = Math.PI / 180;
const holes = C.holes, sum = holes.map(() => 0), atPar = holes.map(() => 0), pen = holes.map(() => 0), big = holes.map(() => 0), aces = holes.map(() => 0);
const t0 = Date.now();
for (let r = 0; r < N; r++) {
  let s = G.newMatch({ seed: key + '-d' + r, course: key }), k = 0;
  while (!s.over && k < 200) {
    const sd = 'h' + r + '-' + k, pl = G.planPutt(s, sd, { step: 0.04, pstep: 0.05, top: 2 });
    const res = G.applyShot(s, { p: s.turn, club: 'PT', aim: pl.aim + U() * 1.5 * DEG, power: Math.min(1, Math.max(0.03, pl.power * (1 + U() * 0.1))), seed: sd });
    if (res.result.penalty) pen[s.h]++; s = res.state; k++;
  }
  s.scores[0].forEach((v, i) => { sum[i] += v; if (v <= G.hole(holes[i], 'putt').par) atPar[i]++; if (v >= 4) big[i]++; if (v === 1) aces[i]++; });
  if ((r + 1) % 20 === 0) console.log('  ' + key + ' rounds ' + (r + 1) + '/' + N + ' (' + ((Date.now() - t0) / 1000).toFixed(0) + ' s)');
}
let tot = 0, par = 0;
console.log(C.name + ' (' + C.level + '), ' + N + ' rounds, planner + noise (pace +/-10%, aim +/-1.5 deg)');
holes.forEach((hi, i) => { const H = G.hole(hi, 'putt'), avg = sum[i] / N; tot += avg; par += H.par;
  console.log(String(i + 1).padStart(2) + ' ' + H.name.padEnd(15) + ' par ' + H.par + '  ' + String(H.feet).padStart(2) + ' ft  avg ' + avg.toFixed(2) + '  par-or-better ' + Math.round(100 * atPar[i] / N) + '%  aces ' + Math.round(100 * aces[i] / N) + '%  4+ ' + Math.round(100 * big[i] / N) + '%  penalties ' + pen[i]); });
console.log('total avg ' + tot.toFixed(2) + ' vs par ' + par + ' (' + ((Date.now() - t0) / 1000).toFixed(0) + ' s)');
