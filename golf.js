// Lone Star Links — pure golf engine. No DOM, no clock, no network: the phone, tests and a future server all run this file.
// Units: metres, seconds, radians. Hole frame: x = right (looking from the tee), y = forward, z = up.
// Everything that changes the game goes through applyShot(state, input); a match is the seed + players + the ordered inputs.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Golf = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var YD = 1.0936133, FT = 3.2808399, G = 9.81, BALL_R = 0.02135, CUP_R = 0.054, MASS = 0.04593;
  var KAIR = 0.5 * 1.2 * Math.PI * BALL_R * BALL_R / MASS; // 0.5 rho A / m
  var DT = 1 / 240, SAMPLE = 4; // physics step, one sample per 4 steps = 60 Hz playback

  // ------------------------------------------------------------------ deterministic random + noise
  function hashStr(s) { s = String(s); var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  function rng(seed) { var a = (typeof seed === 'number' ? seed : hashStr(seed)) >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function gauss(r) { var u = Math.max(1e-9, r()), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v); }
  function h2(x, y, s) { var h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function vnoise(x, y, s) {
    var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    var u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    var a = h2(xi, yi, s), b = h2(xi + 1, yi, s), c = h2(xi, yi + 1, s), d = h2(xi + 1, yi + 1, s);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
  }
  function fbm(x, y, s, oct) { var t = 0, a = 1, f = 1, n = 0; for (var i = 0; i < (oct || 4); i++) { t += vnoise(x * f, y * f, s + i * 17) * a; n += a; a *= 0.5; f *= 2.03; } return t / n; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sstep(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // ------------------------------------------------------------------ clubs
  // carry: full-power carry in yards with no wind on flat ground (the calibration target), launch in degrees, spin in rpm.
  var CLUBS = [
    { id: 'DR', name: 'Driver', carry: 252, launch: 11.5, spin: 2600, len: 1.14 },
    { id: '3W', name: '3 Wood', carry: 232, launch: 12.5, spin: 3400, len: 1.08 },
    { id: '5W', name: '5 Wood', carry: 216, launch: 14, spin: 4100, len: 1.06 },
    { id: '3H', name: '3 Hybrid', carry: 202, launch: 15, spin: 4500, len: 1.02 },
    { id: '4I', name: '4 Iron', carry: 188, launch: 15.5, spin: 4800, len: 0.99 },
    { id: '5I', name: '5 Iron', carry: 177, launch: 16.5, spin: 5300, len: 0.98 },
    { id: '6I', name: '6 Iron', carry: 166, launch: 18, spin: 6100, len: 0.96 },
    { id: '7I', name: '7 Iron', carry: 154, launch: 20, spin: 6900, len: 0.95 },
    { id: '8I', name: '8 Iron', carry: 142, launch: 22.5, spin: 7700, len: 0.94 },
    { id: '9I', name: '9 Iron', carry: 130, launch: 25, spin: 8500, len: 0.92 },
    { id: 'PW', name: 'Pitching Wedge', carry: 117, launch: 28, spin: 9200, len: 0.90 },
    { id: 'SW', name: 'Sand Wedge', carry: 92, launch: 33, spin: 10000, len: 0.89 },
    { id: 'LW', name: 'Lob Wedge', carry: 72, launch: 38, spin: 10400, len: 0.88 },
    { id: 'PT', name: 'Putter', carry: 0, launch: 0, spin: 0, len: 0.86, putter: true }
  ];
  var CLUB = {}; CLUBS.forEach(function (c, i) { c.i = i; CLUB[c.id] = c; });
  // shot types: punch = low runner (under trees, into wind), flop = high and soft (wedges only)
  var TYPES = {
    normal: { spd: 1, launch: 1, add: 0, spin: 1 },
    punch: { spd: 0.86, launch: 0.55, add: 0, spin: 0.55 },
    flop: { spd: 0.8, launch: 1, add: 17, spin: 1.15 }
  };
  // spin set before the swing (optional input field `spin`; missing = none, so old inputs replay the same):
  // back = more spin, a little higher, a little shorter, checks / pulls back on landing; roll = topspin-ish: low spin, lower, runs
  var SPINS = { none: { spd: 1, launch: 0, spin: 1 }, back: { spd: 1.0, launch: 1.0, spin: 1.55 }, roll: { spd: 1.02, launch: -3, spin: 0.55 } };
  // lie: distance factor, spin factor, accuracy noise (stdev of power / path)
  var LIES = {
    tee: { spd: 1, spin: 1, acc: 0.006, name: 'Tee' }, fairway: { spd: 1, spin: 1, acc: 0.008, name: 'Fairway' },
    fringe: { spd: 0.99, spin: 0.95, acc: 0.01, name: 'Fringe' }, green: { spd: 1, spin: 1, acc: 0.008, name: 'Green' },
    rough: { spd: 0.9, spin: 0.62, acc: 0.03, name: 'Rough' }, deep: { spd: 0.74, spin: 0.45, acc: 0.07, name: 'Deep rough' },
    sand: { spd: 0.84, spin: 0.7, acc: 0.035, name: 'Bunker' }, plugged: { spd: 0.6, spin: 0.35, acc: 0.09, name: 'Plugged' },
    path: { spd: 0.97, spin: 0.9, acc: 0.015, name: 'Cart path' }, drop: { spd: 0.95, spin: 0.85, acc: 0.015, name: 'Drop' }
  };
  // surfaces: e = bounce restitution, fr = tangential loss on impact, roll = rolling resistance, grab = how much backspin bites
  var SURF = {
    tee: { e: 0.36, fr: 0.3, roll: 0.3, grab: 0.6 }, fairway: { e: 0.34, fr: 0.32, roll: 0.31, grab: 0.7 },
    fringe: { e: 0.32, fr: 0.32, roll: 0.13, grab: 0.8 }, green: { e: 0.28, fr: 0.36, roll: 0.06, grab: 1 },
    rough: { e: 0.2, fr: 0.58, roll: 0.7, grab: 0.3 }, deep: { e: 0.1, fr: 0.8, roll: 1.4, grab: 0.12 },
    sand: { e: 0.05, fr: 0.93, roll: 2.6, grab: 0.1 }, path: { e: 0.62, fr: 0.12, roll: 0.06, grab: 0.25 },
    ob: { e: 0.25, fr: 0.5, roll: 0.6, grab: 0.3 }, water: { e: 0, fr: 1, roll: 9, grab: 0 }
  };
  // main-course turf tables (round 12): a landing in sand still dies (e/fr unchanged) but a ball rolling in keeps trickling down the bowl;
  // links holes (Padre Dunes) play firm and fast: fairways bounce and run, fescue rough is thinner
  function surfWith(o) { var t = {}; for (var k in SURF) t[k] = o[k] || SURF[k]; return t; }
  var MSURF = surfWith({ sand: { e: 0.05, fr: 0.93, roll: 0.5, grab: 0.1 } });
  var LSURF = surfWith({ sand: MSURF.sand, fairway: { e: 0.42, fr: 0.25, roll: 0.19, grab: 0.55 }, fringe: { e: 0.38, fr: 0.28, roll: 0.11, grab: 0.7 }, green: { e: 0.31, fr: 0.34, roll: 0.06, grab: 0.9 },
    tee: { e: 0.4, fr: 0.27, roll: 0.22, grab: 0.55 }, rough: { e: 0.24, fr: 0.5, roll: 0.55, grab: 0.3 }, deep: { e: 0.14, fr: 0.74, roll: 1.2, grab: 0.15 } });

  // desert holes (Javelina Canyon, Dec 8 2026): firm fairways that run; off the grass it is hardpan, so a ball bounces, runs on and
  // comes back down off a canyon wall
  var DSURF = surfWith({ sand: MSURF.sand, fairway: { e: 0.4, fr: 0.27, roll: 0.22, grab: 0.6 }, tee: LSURF.tee, deep: { e: 0.3, fr: 0.5, roll: 0.5, grab: 0.15 } });

  // ------------------------------------------------------------------ the course (original South Texas design)
  // route = fairway centre line [x, y, half-width]; pads = extra fairway strips; ellipse shapes are [cx, cy, rx, ry, rot]
  var COURSE = {
    name: 'Resaca Ranch', place: 'Rio Grande Valley, Texas',
    holes: [
      { // 1 — par 4, the resaca (an old river bend) runs down the right and wraps the front-right of the green
        name: 'The Resaca', par: 4, blurb: 'An old river bend runs down the right and wraps the green. Favour the left.', seed: 101, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 18, 9], [1, 90, 15], [4, 175, 16], [14, 245, 15], [28, 300, 14], [40, 336, 12], [48, 352, 10]],
        green: { c: [50, 366], rx: 15, ry: 17, rot: -0.35, tilt: [0.009, 0.012], und: 0.11, elev: 1.2 }, pins: [[52, 369], [44, 360], [56, 376]],
        bunkers: [[-15, 236, 10, 5, 0.25, 1], [27.2, 366, 5.2, 9.6, -0.3, 1], [56.5, 388, 10, 4, -0.4, 1], [8, 288, 4, 6, 0.4, 1]], // round 12: greenside bunkers nudged off the green (their lips used to cut into it)
        water: { shapes: [[54, 175, 14, 34, -0.12], [62, 228, 18, 32, -0.2], [70, 284, 22, 30, -0.1], [69, 330, 16, 22, 0.2], [67, 349, 9, 8, 0]], depth: 1.4 },
        path: [[-14, 8], [-20, 80], [-28, 170], [-24, 250], [-6, 320], [18, 360]],
        trees: { n: 330, mix: { oak: 0.45, mesq: 0.35, palm: 0.2 }, keep: [[54, 352, 18]], rows: [[[-34, 30], [-38, 140], [-40, 250], [-20, 340]], [[44, 40], [42, 120]]] },
        palmsAt: [[36, 150], [82, 200], [92, 260], [96, 320], [86, 352], [60, 395], [70, 392]],
        ob: 62, elev: { a: 3.5, trend: -1.5 }
      },
      { // 2 — par 3 from a high tee over desert scrub to a green pinched by sand
        name: 'Mesquite Drop', par: 3, blurb: 'Downhill over the scrub to a green pinched by sand. Take one less club.', seed: 202, tee: [0, 0, 0], teeElev: 14,
        route: [[0, 8, 7], [-1, 30, 6], [-3, 88, 9], [-5, 118, 13], [-6, 134, 12]],
        fairStart: 82,
        green: { c: [-6, 150], rx: 13, ry: 11.5, rot: 0.2, tilt: [-0.011, 0.01], und: 0.1, elev: 0.6 }, pins: [[-3, 154], [-11, 146], [0, 148]],
        bunkers: [[-22, 135, 7.5, 5, 0.5, 1], [13, 151.5, 4.5, 9.5, 0.15, 1], [-16.8, 166.2, 7, 3.5, -0.2, 1], [3, 131, 4, 3, 0, 0.8]],
        waste: [[-2, 48, 16, 9, 0.3], [6, 66, 10, 6, -0.5]],
        water: null,
        path: [[14, 6], [20, 60], [22, 120], [16, 160]],
        trees: { n: 240, mix: { mesq: 0.65, oak: 0.25, palm: 0.1 }, keep: [], rows: [[[-26, 20], [-30, 90], [-30, 150]], [[22, 30], [28, 100]]] },
        palmsAt: [[-34, 172], [24, 176]],
        ob: 52, elev: { a: 2.5, trend: 0 }
      },
      { // 3 — par 5 dogleg left: go around the safe way, or carry the rattlesnake thicket to the cut and reach in two
        name: 'Rattlesnake Cut', par: 5, blurb: 'Go round the dogleg, or carry the thicket to the cut and get home in two.', seed: 303, tee: [0, 0, 0], teeElev: 2,
        route: [[0, 18, 9], [2, 100, 16], [3, 175, 17], [-2, 235, 16], [-34, 298, 15], [-86, 348, 14], [-124, 392, 12], [-138, 410, 10]],
        pads: [[[-60, 222, 9], [-74, 246, 11], [-88, 268, 10]]],
        green: { c: [-148, 424], rx: 15, ry: 12.5, rot: 0.6, tilt: [-0.01, 0.012], und: 0.12, elev: 1.0 }, pins: [[-146, 428], [-154, 420], [-142, 432]],
        bunkers: [[22, 214, 9, 5, -0.4, 1], [-20, 312, 6, 9, 0.6, 1], [-130.5, 439.5, 7, 4, 0.3, 1], [-162, 438, 4, 7, -0.4, 1], [-60, 252, 5, 3.5, 0.2, 1]],
        waste: [[-30, 150, 10, 30, 0.35], [-46, 200, 9, 22, 0.6]],
        water: { shapes: [[-166, 398, 17, 12, 0.4], [-146, 396, 12, 7, 0.1], [-178, 412, 8, 9, 0]], depth: 1.2 },
        path: [[14, 8], [20, 100], [22, 200], [6, 270], [-40, 330], [-100, 380], [-128, 404]],
        trees: { n: 400, mix: { mesq: 0.5, oak: 0.35, palm: 0.15 }, keep: [], rows: [], thicket: [[-40, 175, 22, 60, 0.45], [-62, 210, 14, 22, 0.5]] },
        palmsAt: [[-180, 384], [-186, 430], [-120, 448], [30, 170]],
        ob: 60, elev: { a: 4, trend: 3.5 }
      },
      // ---------------- RESACA RANCH 4-9 (round 13; original designs: resacas, mesquite, palms, caliche ranch roads)
      { // 4 — par 4 dogleg right round a windmill and a mesquite thicket; a pale caliche ranch road crosses short of the corner
        name: 'Windmill Bend', par: 4, blurb: 'Turn it round the windmill thicket. A caliche road crosses short of the corner.', seed: 404, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 18, 9], [0, 95, 15], [2, 170, 16], [14, 225, 15], [38, 270, 14], [66, 305, 13], [88, 330, 11]],
        green: { c: [100, 346], rx: 14, ry: 12.5, rot: 0.75, tilt: [0.008, 0.01], und: 0.1, elev: 0.8 }, pins: [[102, 349], [95, 342], [107, 352]],
        bunkers: [[30, 222, 8, 4.5, 0.6, 1], [-9, 262, 6, 4, -0.3, 1], [88, 322, 6.5, 3.5, 0.75, 1], [120, 350, 3.5, 6.5, 0.75, 1]],
        road: [[[-90, 178, 1.7], [-20, 190, 1.7], [40, 201, 1.7], [130, 214, 1.7]]],
        water: null, lm: [58, 150],
        path: [[-14, 8], [-20, 90], [-22, 170], [-4, 240], [30, 300], [72, 340]],
        trees: { n: 300, mix: { mesq: 0.45, oak: 0.4, palm: 0.15 }, keep: [[100, 346, 18]], rows: [], thicket: [[44, 158, 16, 34, -0.4]] },
        palmsAt: [[124, 368], [126, 334], [-34, 236]],
        ob: 58, elev: { a: 3, trend: 1.5 }
      },
      { // 5 — par 3 signature: an island-ish green out in a resaca; bail out short right
        name: 'Heron Island', par: 3, blurb: 'All carry to a green out in the resaca. Short right is the only bail-out.', seed: 505, tee: [0, 0, 0], teeElev: 5,
        route: [[0, 8, 7], [0, 40, 6], [2, 110, 7], [4, 140, 8]], pads: [[[26, 122, 6], [24, 138, 6]]],
        fairStart: 118,
        green: { c: [5, 157], rx: 13, ry: 11.5, rot: 0.1, tilt: [0.006, -0.009], und: 0.08, elev: 1.6 }, pins: [[6, 160], [0, 153], [10, 162]],
        bunkers: [[-9, 170, 5, 2.6, 0.5, 1], [21, 160, 2.6, 4.6, 0.2, 1]],
        water: { shapes: [[2, 98, 30, 26, 0.08], [-24, 150, 11, 22, 0], [33, 168, 9, 16, 0.25], [-4, 181, 24, 6, 0.05], [8, 131, 16, 7, 0]], depth: 1.3 },
        path: [[16, 6], [34, 60], [48, 120], [44, 160], [28, 178]],
        trees: { n: 200, mix: { oak: 0.4, palm: 0.35, mesq: 0.25 }, keep: [[5, 157, 30]], rows: [] },
        palmsAt: [[-36, 178], [-40, 140], [-32, 100], [46, 186], [52, 136], [-14, 196], [22, 196]],
        ob: 50, elev: { a: 1.5, trend: -1 }
      },
      { // 6 — short risk-reward par 4: drive the small green over the corner of the resaca, or lay up left and pitch
        name: 'Javelina', par: 4, blurb: 'Drivable if you take on the resaca. Lay up left and it is a wedge.', seed: 606, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 18, 9], [-6, 90, 15], [-14, 170, 16], [-10, 215, 14], [10, 262, 11]],
        green: { c: [20, 282], rx: 12, ry: 10.5, rot: -0.3, tilt: [-0.008, 0.011], und: 0.1, elev: 0.6 }, pins: [[22, 285], [16, 278], [25, 288]],
        bunkers: [[3, 270, 4.5, 3, -0.5, 1], [32, 300, 6, 2.8, 0.2, 1], [-30, 205, 6, 4, 0.3, 1]],
        water: { shapes: [[30, 150, 12, 30, 0.1], [32, 205, 13, 26, 0], [30, 246, 9, 13, -0.3]], depth: 1.3 },
        path: [[-16, 8], [-30, 90], [-38, 180], [-28, 250], [-2, 296]],
        trees: { n: 260, mix: { mesq: 0.5, oak: 0.35, palm: 0.15 }, keep: [[20, 282, 18]], rows: [[[-42, 40], [-48, 150], [-46, 240]]] },
        palmsAt: [[48, 160], [50, 205], [44, 252], [52, 280]],
        ob: 55, elev: { a: 2.5, trend: 0.5 }
      },
      { // 7 — the long par 5: a resaca crosses 80 yards short of the green. Lay up short of it, or carry it in two
        name: 'Longhorn', par: 5, blurb: 'Long par 5. Lay up short of the resaca, or carry it in two.', seed: 707, tee: [0, 0, 0], teeElev: 2,
        route: [[0, 18, 9], [4, 120, 16], [0, 215, 17], [-14, 300, 16], [-16, 385, 15], [-8, 465, 13], [2, 505, 11]],
        green: { c: [6, 522], rx: 15, ry: 13, rot: 0.15, tilt: [0.007, 0.011], und: 0.12, elev: 1.0 }, pins: [[8, 526], [2, 516], [12, 532]],
        bunkers: [[12, 250, 8, 4.5, 0.2, 1], [-28, 376, 6, 4, -0.2, 1], [-15, 517, 4.5, 7.5, 0.3, 1], [27, 530, 4.5, 6.5, -0.2, 1]],
        water: { shapes: [[-12, 432, 40, 8, 0.05], [22, 440, 14, 9, 0.3], [-48, 426, 12, 8, -0.2]], depth: 1.2 },
        path: [[16, 8], [30, 120], [36, 240], [30, 340], [50, 420], [42, 480], [30, 512]],
        trees: { n: 380, mix: { oak: 0.45, mesq: 0.35, palm: 0.2 }, keep: [], rows: [[[-48, 40], [-52, 200], [-62, 320]], [[42, 60], [48, 200]]] },
        palmsAt: [[44, 430], [-64, 440], [-42, 452], [34, 470]], lm: [-72, 300],
        ob: 62, elev: { a: 4, trend: 2 }
      },
      { // 8 — par 4 that bends gently left along a planted row of palms
        name: 'Sabal Row', par: 4, blurb: 'Bends left along a row of palms. The corner bunker guards the short cut.', seed: 808, tee: [0, -80, 0], teeElev: 3,
        route: [[0, -62, 9], [0, 18, 9], [2, 100, 15], [0, 180, 16], [-10, 250, 14], [-26, 300, 12], [-36, 328, 11]],
        green: { c: [-42, 346], rx: 13.5, ry: 13, rot: 0.4, tilt: [-0.009, 0.01], und: 0.1, elev: 0.8 }, pins: [[-40, 349], [-46, 340], [-37, 354]],
        bunkers: [[7, 232, 7, 4, 0.4, 1], [-22.5, 352.2, 3.5, 6, -0.4, 1], [-62, 348, 3.5, 6, 0.2, 1]],
        water: null,
        path: [[16, -72], [16, 8], [24, 100], [24, 190], [14, 270], [-10, 330]],
        trees: { n: 300, mix: { oak: 0.45, mesq: 0.3, palm: 0.25 }, keep: [[-42, 346, 16]], rows: [[[30, -50], [34, 60], [40, 160], [36, 240]]], palmRows: [[[-26, -50], [-30, 40], [-32, 160], [-42, 240], [-64, 300]]] },
        palmsAt: [[-66, 372], [-20, 378]],
        ob: 56, elev: { a: 3, trend: -1 }
      },
      { // 9 — finishing par 4, uphill to the green with a resaca down the left of the landing area
        name: 'Ranch Gate', par: 4, blurb: 'Uphill home. Water down the left of the landing area.', seed: 909, tee: [0, -42, 0], teeElev: 2,
        route: [[0, -24, 9], [0, 18, 9], [-4, 105, 15], [-2, 200, 16], [10, 285, 15], [24, 345, 13], [32, 382, 11]],
        green: { c: [36, 398], rx: 15, ry: 13.5, rot: 0.2, tilt: [0.008, 0.012], und: 0.11, elev: 1.4 }, pins: [[38, 401], [31, 393], [42, 407]],
        bunkers: [[22, 224, 8, 4.5, -0.3, 1], [16, 394, 4.5, 8, 0.1, 1], [58.2, 404.6, 4.5, 7.5, -0.2, 1]],
        water: { shapes: [[-40, 190, 12, 36, 0.05], [-44, 250, 10, 26, -0.1]], depth: 1.3 },
        path: [[16, -34], [16, 8], [26, 100], [30, 200], [44, 290], [56, 350], [56, 388]],
        trees: { n: 340, mix: { oak: 0.5, mesq: 0.3, palm: 0.2 }, keep: [[36, 398, 18]], rows: [[[44, -20], [46, 40], [50, 150], [58, 260]]] },
        palmsAt: [[-60, 170], [-64, 220], [-62, 270], [62, 424], [12, 426]], lm: [74, 250],
        ob: 58, elev: { a: 3.5, trend: 4.5 }
      },
      // ---------------- PADRE DUNES 1-9 (round 13; original coastal links: dunes, sea grass, firm turf, pot bunkers, wind off the Gulf)
      // links: true -> dune-framed terrain, firm fast turf, windier, pot bunkers; sea: +1 = the Gulf lies to the right of the hole, -1 to the left
      { // 1 — wide opening hole, the Gulf off to the right
        name: 'Sea Oats', par: 4, blurb: 'A wide links opener. The Gulf is off to the right; the wind is the hazard.', seed: 1101, tee: [0, 0, 0], teeElev: 3, links: true, sea: 1,
        route: [[0, 18, 10], [2, 100, 18], [6, 190, 19], [10, 270, 17], [12, 320, 14], [12, 340, 12]],
        green: { c: [12, 356], rx: 15, ry: 13, rot: 0, tilt: [0.009, 0.008], und: 0.13, elev: 0.5 }, pins: [[14, 359], [8, 352], [17, 363]],
        bunkers: [[-6, 232, 2.6, 2.3, 0, 1], [22, 250, 2.4, 2.4, 0, 1], [-5, 340, 2.5, 2.2, 0.3, 1], [30, 362, 2.3, 2.6, 0, 1]],
        water: null,
        path: [[-14, 8], [-26, 120], [-28, 250], [-16, 340]],
        trees: { n: 14, mix: { palm: 1 }, keep: [[12, 356, 30]], rows: [] },
        palmsAt: [[-44, 120], [-48, 300], [-38, 384]],
        ob: 55, elev: { a: 2.5, trend: 0.5 }
      },
      { // 2 — par 3 over a sandy blowout to a green ringed by pots
        name: 'Pelican Point', par: 3, blurb: 'Over the sandy blowout to a green ringed by pot bunkers.', seed: 1102, tee: [0, 0, 0], teeElev: 6, links: true, sea: 1,
        route: [[0, 8, 8], [0, 40, 7], [2, 110, 9], [4, 138, 11]],
        fairStart: 108,
        green: { c: [5, 155], rx: 13, ry: 12, rot: 0.2, tilt: [-0.008, 0.01], und: 0.12, elev: 0.6 }, pins: [[6, 158], [1, 151], [10, 160]],
        bunkers: [[-11, 146, 2.6, 2.4, 0, 1], [21, 147, 2.4, 2.6, 0, 1], [9, 173, 2.5, 2.2, 0, 1]],
        waste: [[2, 72, 14, 10, 0.2]], water: null,
        path: [[14, 6], [24, 60], [28, 120], [22, 162]],
        trees: { n: 10, mix: { palm: 1 }, keep: [[5, 155, 30]], rows: [] },
        palmsAt: [[-34, 168], [34, 128]],
        ob: 50, elev: { a: 2, trend: 0 }
      },
      { // 3 — par 5 bending right along the beach; a long sandy waste runs down the right
        name: 'Driftwood', par: 5, blurb: 'Bends right along the beach. The long waste on the right swallows a slice.', seed: 1103, tee: [0, 0, 0], teeElev: 2, links: true, sea: 1,
        route: [[0, 18, 10], [-4, 110, 18], [-2, 210, 19], [8, 300, 17], [24, 380, 15], [36, 440, 13], [42, 482, 11]],
        green: { c: [44, 498], rx: 15, ry: 13, rot: 0.3, tilt: [0.008, 0.01], und: 0.12, elev: 0.6 }, pins: [[46, 501], [40, 494], [49, 506]],
        bunkers: [[14, 255, 2.6, 2.4, 0, 1], [-14, 272, 2.4, 2.4, 0, 1], [14, 402, 2.5, 2.5, 0, 1], [26.2, 491.6, 2.4, 2.8, 0.3, 1], [61.6, 502.2, 2.4, 2.6, 0, 1]],
        waste: [[38, 250, 9, 60, 0.12]], water: null,
        path: [[-14, 8], [-26, 110], [-24, 220], [-12, 310], [6, 400], [22, 470]],
        trees: { n: 14, mix: { palm: 1 }, keep: [[44, 498, 30]], rows: [] },
        palmsAt: [[-40, 160], [-36, 330], [-8, 470]],
        ob: 58, elev: { a: 2.5, trend: 1 }
      },
      { // 4 — par 4 straight into the wind; a crushed-shell road crosses the fairway
        name: 'Sand Dollar', par: 4, blurb: 'A shell road crosses the fairway. Pot bunkers pinch the landing area.', seed: 1104, tee: [0, -85, 0], teeElev: 3, links: true, sea: -1,
        route: [[0, -67, 10], [0, 18, 10], [0, 110, 17], [4, 200, 18], [2, 270, 15], [-2, 310, 12]],
        green: { c: [-3, 326], rx: 14, ry: 12.5, rot: -0.2, tilt: [-0.007, 0.01], und: 0.12, elev: 0.4 }, pins: [[-1, 329], [-6, 322], [2, 333]],
        bunkers: [[-14, 212, 2.6, 2.5, 0, 1], [13, 234, 2.5, 2.5, 0, 1], [-19, 320, 2.4, 2.6, 0, 1], [13, 316, 2.4, 2.4, 0, 1], [-1, 345, 2.6, 2.2, 0, 1]],
        road: [[[-90, 166, 1.8], [-20, 170, 1.8], [40, 174, 1.8], [110, 180, 1.8]]], water: null,
        path: [[14, -77], [14, 8], [26, 110], [28, 200], [22, 300]],
        trees: { n: 12, mix: { palm: 1 }, keep: [[-3, 326, 30]], rows: [] },
        palmsAt: [[40, 150], [36, 280]],
        ob: 55, elev: { a: 2.5, trend: 0 }
      },
      { // 5 — short par 3 to a raised green ringed by pot bunkers; the wind does the rest
        name: 'Sandpiper', par: 3, blurb: 'Short, raised green, pots all round. Judge the wind.', seed: 1105, tee: [0, 0, 0], teeElev: 4, links: true, sea: -1,
        route: [[0, 8, 8], [0, 40, 8], [0, 100, 9], [0, 112, 10]],
        fairStart: 96,
        green: { c: [0, 128], rx: 11.5, ry: 10.5, rot: 0, tilt: [0.008, 0.01], und: 0.1, elev: 1.3 }, pins: [[1, 130], [-3, 125], [3, 132]],
        bunkers: [[-16, 124, 2.4, 2.4, 0, 1], [15, 122, 2.4, 2.4, 0, 1], [-10, 145, 2.3, 2.3, 0, 1], [10, 144, 2.3, 2.3, 0, 1], [0, 110, 2.6, 2.0, 0, 1]],
        water: null,
        path: [[14, 6], [22, 60], [22, 120], [14, 146]],
        trees: { n: 8, mix: { palm: 1 }, keep: [[0, 128, 30]], rows: [] },
        palmsAt: [[34, 100]],
        ob: 50, elev: { a: 2, trend: 0 }
      },
      { // 6 — par 4 over a big dune ridge from the tee, then left to the green
        name: 'Dune Ridge', par: 4, blurb: 'Blind over the big dune ridge, then left to the green.', seed: 1106, tee: [0, -66, 0], teeElev: 3, links: true, sea: -1,
        route: [[0, -48, 10], [0, 18, 10], [0, 110, 17], [-6, 200, 18], [-22, 280, 16], [-42, 340, 13], [-50, 365, 11]],
        green: { c: [-54, 381], rx: 15, ry: 13, rot: -0.3, tilt: [-0.008, 0.011], und: 0.12, elev: 0.8 }, pins: [[-52, 384], [-58, 377], [-49, 389]],
        bunkers: [[-14, 232, 2.6, 2.4, 0, 1], [10, 248, 2.4, 2.4, 0, 1], [-32, 292, 2.5, 2.5, 0, 1], [-37, 370, 2.4, 2.6, 0, 1], [-71.6, 380, 2.4, 2.6, 0, 1]],
        mounds: [[0, 82, 42, 7, 0.05, 3.6]], water: null,
        path: [[14, -58], [14, 8], [26, 110], [20, 220], [2, 300], [-28, 360]],
        trees: { n: 12, mix: { palm: 1 }, keep: [[-54, 381, 30]], rows: [] },
        palmsAt: [[36, 150], [-80, 300]],
        ob: 56, elev: { a: 2.5, trend: 1 }
      },
      { // 7 — short par 4 with a sandy blowout in front of the green: drive it close or lay up
        name: 'Blowout', par: 4, blurb: 'Short par 4. Carry the sandy blowout to the green, or lay up short of it.', seed: 1107, tee: [0, 0, 0], teeElev: 3, links: true, sea: -1,
        route: [[0, 18, 10], [4, 110, 17], [6, 200, 16], [4, 250, 13], [2, 284, 11]],
        green: { c: [2, 302], rx: 13, ry: 12, rot: 0.2, tilt: [0.008, -0.009], und: 0.11, elev: 0.8 }, pins: [[4, 305], [-2, 298], [7, 308]],
        bunkers: [[-10, 222, 2.5, 2.5, 0, 1], [18, 238, 2.4, 2.4, 0, 1], [-14, 298, 2.4, 2.6, 0, 1], [18, 308, 2.4, 2.4, 0, 1]],
        waste: [[4, 268, 12, 7, 0.1]], water: null,
        path: [[14, 8], [26, 110], [28, 200], [22, 290]],
        trees: { n: 10, mix: { palm: 1 }, keep: [[2, 302, 30]], rows: [] },
        palmsAt: [[-36, 180]],
        ob: 54, elev: { a: 2.5, trend: 0.5 }
      },
      { // 8 — long par 5; a tidal lagoon crosses at the lay-up. Short of it, or over it
        name: 'Tarpon', par: 5, blurb: 'Long par 5. A tidal lagoon crosses at the lay-up: short of it, or over it.', seed: 1108, tee: [0, 0, 0], teeElev: 2, links: true, sea: -1,
        route: [[0, 18, 10], [2, 120, 18], [-4, 220, 18], [-10, 320, 17], [-6, 410, 15], [0, 470, 13], [2, 498, 11]],
        green: { c: [4, 514], rx: 15, ry: 13, rot: 0.1, tilt: [0.008, 0.01], und: 0.12, elev: 0.6 }, pins: [[6, 517], [0, 510], [9, 521]],
        bunkers: [[14, 262, 2.6, 2.4, 0, 1], [-22, 292, 2.4, 2.4, 0, 1], [-16, 440, 2.5, 2.5, 0, 1], [-14.4, 511.8, 2.4, 2.6, 0, 1], [21, 520, 2.4, 2.6, 0, 1]],
        water: { shapes: [[-24, 372, 30, 8, 0.1], [12, 380, 16, 7, -0.2]], depth: 1.1 },
        path: [[14, 8], [28, 120], [22, 240], [18, 330], [34, 380], [24, 470]],
        trees: { n: 14, mix: { palm: 1 }, keep: [[4, 514, 30]], rows: [] },
        palmsAt: [[-52, 380], [40, 400], [-30, 480]],
        ob: 60, elev: { a: 2.5, trend: 0.5 }
      },
      { // 9 — the finish: a dogleg right toward the lighthouse behind the green
        name: 'Lighthouse', par: 4, blurb: 'The finish. Dogleg right toward the lighthouse behind the green.', seed: 1109, tee: [0, -42, 0], teeElev: 3, links: true, sea: -1,
        route: [[0, -24, 10], [0, 18, 10], [-2, 110, 18], [2, 210, 18], [14, 290, 16], [30, 345, 13], [40, 392, 11]],
        green: { c: [42, 408], rx: 15, ry: 13.5, rot: 0.25, tilt: [0.008, 0.011], und: 0.12, elev: 1.0 }, pins: [[44, 411], [38, 404], [47, 416]],
        bunkers: [[22, 252, 2.6, 2.5, 0, 1], [-8, 264, 2.5, 2.5, 0, 1], [36, 330, 2.4, 2.4, 0, 1], [24.3, 401.8, 2.4, 2.8, 0, 1], [59.8, 412.1, 2.4, 2.8, 0, 1], [44, 428, 2.6, 2.2, 0, 1]],
        water: null, lighthouse: [84, 470],
        path: [[-14, -34], [-14, 8], [-26, 110], [-22, 220], [-2, 300], [16, 380], [24, 420]],
        trees: { n: 12, mix: { palm: 1 }, keep: [[42, 408, 30]], rows: [] },
        palmsAt: [[60, 260], [70, 440]],
        ob: 58, elev: { a: 2.5, trend: 1 }
      }
      ,
      // ---------------- MESA ROJA 1-9 (Dec 8 2026; original desert canyon course: red rock walls, mesa-top tees, dry washes, firm fast fairways)
      // theme: 'desert' -> desert colours, hardpan off the grass, mesquite only. walls = canyon walls [left, right] (m, beyond the rough);
      // mesas = flat-topped rock with cliff sides [cx, cy, rx, ry, rot, height]; a mesa under the tee makes the drop (teeElev = its top)
      { // 1 — off the rim: the tee sits on a mesa, the fairway on the canyon floor
        name: 'Rimrock', par: 4, blurb: 'Off the rim and down into the canyon. A dry wash runs up the left.', seed: 2101, theme: 'desert', tee: [0, 0, 0], teeElev: 15,
        route: [[0, 34, 9], [2, 110, 17], [6, 200, 18], [10, 280, 16], [10, 330, 13], [8, 350, 11]], fairStart: 74,
        green: { c: [6, 366], rx: 15, ry: 13, rot: 0.1, tilt: [0.008, 0.01], und: 0.12, elev: 0.6 }, pins: [[8, 369], [1, 361], [12, 372]],
        bunkers: [[-16, 358, 4.5, 7.5, 0.2, 1], [28, 372, 4.5, 7, -0.2, 1], [26, 238, 7, 4.5, 0.3, 1]],
        waste: [[-27, 150, 8, 42, 0.08], [-24, 232, 7, 36, -0.12]],
        water: null,
        path: [[16, 62], [27, 120], [35, 200], [36, 270], [30, 330], [26, 356]],
        trees: { n: 46, mix: { mesq: 1 }, keep: [], rows: [] },
        walls: [15, 15], mesas: [[0, -16, 34, 38, 0, 8.6]],
        ob: 56, elev: { a: 2, trend: -2 }
      },
      { // 2 — par 3 over a spring-fed rock pool (the only palms on the course stand round it)
        name: 'Tinaja', par: 3, blurb: 'A rock pool guards the front and the left. Long and right is safe.', seed: 2202, theme: 'desert', tee: [0, 0, 0], teeElev: 7,
        route: [[0, 10, 7], [2, 60, 6], [8, 112, 9], [12, 132, 12]], fairStart: 100,
        green: { c: [13, 148], rx: 14, ry: 12, rot: -0.2, tilt: [0.012, 0.008], und: 0.1, elev: 0.8 }, pins: [[10, 146], [18, 152], [13, 142]],
        bunkers: [[33, 151, 4.5, 7, 0.1, 1], [16, 168, 7, 4, 0, 1]],
        water: { shapes: [[-14, 120, 16, 12, 0.3], [-17, 140, 9, 12, 0]], depth: 1.4 },
        path: [[12, 4], [26, 60], [38, 120], [40, 150]],
        trees: { n: 30, mix: { mesq: 1 }, keep: [], rows: [] }, palmsAt: [[-19, 95], [-9, 97], [-8, 161]],
        walls: [13, 11], mesas: [[0, -14, 26, 28, 0, 4.5]],
        ob: 50, elev: { a: 1.5, trend: -1 }
      },
      { // 3 — par 5 that snakes through the canyon; an island of fairway inside the bend is the short way home
        name: 'Sidewinder', par: 5, blurb: 'Left, then right. The island of fairway inside the bend is the short way home.', seed: 2303, theme: 'desert', tee: [0, 0, 0], teeElev: 4,
        route: [[0, 18, 9], [-2, 100, 16], [-14, 180, 17], [-36, 250, 16], [-40, 320, 15], [-20, 390, 15], [6, 440, 14], [16, 476, 12], [18, 492, 10]],
        pads: [[[16, 236, 9], [14, 262, 11], [8, 286, 9]]],
        green: { c: [20, 508], rx: 14, ry: 13, rot: 0.3, tilt: [-0.008, 0.012], und: 0.12, elev: 1.0 }, pins: [[22, 511], [15, 503], [26, 515]],
        bunkers: [[-58, 300, 5, 9, 0.1, 1], [0, 500, 4.5, 7.5, 0.2, 1], [40, 514, 4.5, 7, -0.3, 1], [0, 266, 4, 5, 0, 1]],
        waste: [[-6, 418, 26, 7, -0.48], [38, 190, 7, 22, 0.2]],
        water: null,
        path: [[14, 8], [16, 100], [6, 180], [-14, 250], [-19, 320], [-1, 380], [24, 430], [38, 480], [40, 500]],
        trees: { n: 60, mix: { mesq: 1 }, keep: [], rows: [] },
        walls: [14, 14],
        ob: 58, elev: { a: 2.5, trend: 1 }
      },
      { // 4 — short par 4: lay up short of the gulch on the left, or carry it and run one onto the green
        name: 'Dry Gulch', par: 4, blurb: 'Short. Lay up left of the gulch, or carry it and run one onto the green.', seed: 2404, theme: 'desert', tee: [0, 0, 0], teeElev: 6,
        route: [[0, 18, 9], [-8, 80, 15], [-20, 140, 15], [-14, 200, 12], [0, 246, 15], [8, 276, 13], [10, 288, 11]],
        green: { c: [12, 304], rx: 13, ry: 14, rot: 0, tilt: [0.01, 0.006], und: 0.14, elev: 1.0 }, pins: [[14, 307], [8, 299], [16, 312]],
        bunkers: [[-8, 302, 4.5, 7, 0.1, 1], [31, 310, 4.5, 6.5, -0.1, 1]],
        waste: [[10, 186, 36, 10, 0.5], [-36, 214, 14, 8, 0.5]],
        mounds: [[10, 186, 36, 9, 0.5, -1.6]],
        water: null,
        path: [[14, 8], [12, 80], [4, 140], [14, 200], [22, 250], [26, 282]],
        trees: { n: 40, mix: { mesq: 1 }, keep: [], rows: [] },
        walls: [12, 14], mesas: [[0, -14, 26, 28, 0, 3.9]],
        ob: 52, elev: { a: 2, trend: 0 }
      },
      { // 5 — long par 4 up a tight canyon
        name: 'The Narrows', par: 4, blurb: 'The walls close in. Long, uphill, and straight is the only way.', seed: 2505, theme: 'desert', tee: [0, 0, 0], teeElev: 2,
        route: [[0, 18, 9], [0, 100, 14], [-2, 190, 13], [2, 270, 13], [4, 340, 12], [4, 366, 10]],
        green: { c: [4, 382], rx: 13, ry: 14, rot: 0, tilt: [0.004, 0.013], und: 0.12, elev: 1.4 }, pins: [[6, 386], [0, 377], [7, 390]],
        bunkers: [[-15, 374, 4, 7, 0.1, 1], [22, 386, 4, 6.5, -0.1, 1]],
        waste: [[-20, 230, 5, 26, 0]],
        water: null,
        path: [[12, 8], [19, 100], [18, 190], [21, 300], [22, 372]],
        trees: { n: 30, mix: { mesq: 1 }, keep: [], rows: [] },
        walls: [20, 20], wallAt: 11, wallRun: 24,
        ob: 50, elev: { a: 1.5, trend: 5 }
      },
      { // 6 — par 3 from the top of the mesa: a 24 m drop to a green ringed by desert and rock spires
        name: 'Hoodoo', par: 3, blurb: 'Eighty feet down from the top of the mesa. It plays two clubs short.', seed: 2606, theme: 'desert', tee: [0, 0, 0], teeElev: 24,
        route: [[0, 12, 7], [0, 60, 5], [2, 140, 8], [4, 166, 12]], fairStart: 150,
        green: { c: [4, 184], rx: 15, ry: 14, rot: 0.2, tilt: [-0.01, 0.008], und: 0.12, elev: 0.5 }, pins: [[6, 187], [-2, 180], [10, 190]],
        bunkers: [[-17, 178, 4.5, 7.5, 0.1, 1], [26, 190, 4.5, 7, -0.1, 1]],
        waste: [[2, 152, 22, 7, 0.1], [4, 208, 20, 6, -0.1]],
        water: null,
        path: [[14, 6], [30, 70], [36, 150], [34, 196]],
        trees: { n: 24, mix: { mesq: 1 }, keep: [], rows: [] },
        walls: [10, 10], mesas: [[0, -18, 30, 44, 0, 14.2]], mounds: [[-36, 198, 5.5, 5.5, 0, 13], [44, 170, 5.5, 6, 0, 15], [-32, 150, 5, 5, 0, 10]], // the hoodoos are pointed (mounds), so a ball cannot sit on top of one
        ob: 52, elev: { a: 1.5, trend: -2 }
      },
      { // 7 — dogleg right round a butte: go round it, or over its shoulder
        name: 'Bandit Pass', par: 4, blurb: 'Dogleg right round the butte. Over its shoulder is the short way.', seed: 2707, theme: 'desert', tee: [0, 0, 0], teeElev: 5,
        route: [[0, 18, 9], [-6, 100, 16], [-8, 180, 17], [6, 240, 17], [38, 290, 15], [58, 320, 12], [64, 332, 10]],
        green: { c: [70, 346], rx: 14, ry: 13, rot: 0.5, tilt: [0.01, 0.008], und: 0.12, elev: 0.8 }, pins: [[72, 349], [65, 341], [76, 353]],
        bunkers: [[50, 348, 4.5, 7, 0.3, 1], [88, 340, 4.5, 7, 0.1, 1], [-20, 216, 5, 8, 0.1, 1]],
        waste: [[-30, 110, 6, 30, 0.05]],
        water: null,
        path: [[-14, 8], [-24, 100], [-31, 170], [-32, 222], [-18, 258], [18, 302], [44, 336]],
        trees: { n: 44, mix: { mesq: 1 }, keep: [], rows: [] },
        walls: [14, 5], mesas: [[52, 204, 20, 30, 0.25, 12], [0, -14, 26, 28, 0, 3.2]],
        ob: 58, elev: { a: 2, trend: 0.5 }
      },
      { // 8 — downhill par 5; the lake by the green is real
        name: 'Mirage', par: 5, blurb: 'Downhill and wide. The lake by the green is real: go for it, or lay up right.', seed: 2808, theme: 'desert', tee: [0, 0, 0], teeElev: 12,
        route: [[0, 30, 9], [4, 110, 18], [10, 210, 19], [12, 300, 18], [22, 380, 17], [40, 440, 15], [52, 482, 12], [54, 498, 10]], fairStart: 72,
        green: { c: [54, 514], rx: 15, ry: 13, rot: -0.2, tilt: [-0.012, 0.006], und: 0.12, elev: 0.5 }, pins: [[56, 517], [48, 510], [61, 520]],
        bunkers: [[75, 520, 4.5, 7, 0, 1], [58, 534, 7, 4, 0, 1], [32, 300, 7, 5, 0.2, 1], [-5.5, 322, 5, 8, 0, 1]],
        water: { shapes: [[16, 474, 19, 15, 0.4], [22, 500, 11, 14, 0.1]], depth: 1.4 },
        path: [[16, 60], [28, 120], [34, 210], [48, 300], [50, 380], [62, 440], [70, 480], [72, 500]],
        trees: { n: 60, mix: { mesq: 1 }, keep: [], rows: [] }, palmsAt: [[10, 446], [17, 451], [30, 525]],
        walls: [12, 12], mesas: [[0, -16, 32, 38, 0, 6.2]], jack: [80, 250, 2.4],
        ob: 58, elev: { a: 2.5, trend: -6 }
      },
      { // 9 — long par 4 home, uphill to a green under the big mesa
        name: 'Sundown', par: 4, blurb: 'Long and uphill to a green under the big mesa. Sand left of the landing area.', seed: 2909, theme: 'desert', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 18, 9], [2, 100, 16], [8, 190, 17], [10, 280, 16], [4, 350, 14], [0, 380, 11]],
        green: { c: [-2, 396], rx: 16, ry: 14, rot: -0.1, tilt: [0.006, 0.014], und: 0.13, elev: 1.6 }, pins: [[0, 399], [-9, 391], [5, 402]],
        bunkers: [[-10, 238, 5, 8, 0.1, 1], [-9.5, 264, 4.5, 6, -0.2, 1], [-24, 388, 4.5, 8, 0, 1], [20, 404, 4.5, 7, 0.2, 1]],
        waste: [[36, 150, 7, 40, 0.05]],
        water: null,
        path: [[14, 8], [22, 100], [29, 190], [30, 280], [24, 350], [24, 390]],
        trees: { n: 50, mix: { mesq: 1 }, keep: [], rows: [] },
        walls: [12, 12], mesas: [[-4, 456, 60, 26, 0, 16]], jack: [-64, 210, 0.5],
        ob: 56, elev: { a: 2.5, trend: 6 }
      },
      // ---------------- BLUEBONNET BLUFFS 1-9 (Dec 8 2026; original Hill Country course: a clear river, limestone bluffs, live oaks, bluebonnets in the long grass)
      // theme: 'hills' -> lush colours, limestone rock, bluebonnets in the deep rough; negative walls = the ground falls away (a ridge-top hole)
      { // 1 — the river all the way down the left
        name: 'River Road', par: 4, blurb: 'The river runs the whole way down the left. Play it up the right.', seed: 3101, theme: 'hills', tee: [0, 0, 0], teeElev: 4,
        route: [[0, 18, 9], [4, 100, 16], [8, 190, 17], [6, 270, 16], [0, 320, 13], [-2, 336, 11]],
        green: { c: [-4, 352], rx: 14, ry: 13, rot: 0.1, tilt: [-0.012, 0.008], und: 0.11, elev: 0.6 }, pins: [[-2, 355], [-10, 348], [3, 358]],
        bunkers: [[16, 358, 4.5, 7, -0.1, 1], [26, 232, 8, 4.5, 0.2, 1]],
        water: { shapes: [[-40, 50, 11, 75, 0.03], [-44, 150, 12, 75, -0.03], [-41, 250, 11, 75, 0.05], [-36, 340, 10, 60, 0.08]], depth: 1.3 },
        path: [[16, 8], [26, 100], [38, 190], [40, 250], [30, 300], [22, 346]],
        trees: { n: 150, lines: 1, mix: { oak: 0.8, mesq: 0.2 }, keep: [], rows: [[[40, 30], [46, 120], [50, 220], [44, 320]]] },
        walls: [0, 8], mesas: [[-80, 190, 15, 120, 0.02, 10]],
        ob: 56, elev: { a: 3, trend: -2 }
      },
      { // 2 — short par 4 straight up a ridge to a perched green
        name: 'Whitetail Hill', par: 4, blurb: 'Short, but straight up the ridge. The ground falls away on both sides.', seed: 3202, theme: 'hills', tee: [0, 0, 0], teeElev: 2,
        route: [[0, 18, 9], [-2, 90, 15], [-8, 170, 15], [-4, 240, 14], [2, 284, 12], [4, 298, 10]],
        green: { c: [6, 314], rx: 14, ry: 13, rot: 0.2, tilt: [0.006, 0.014], und: 0.13, elev: 1.6 }, pins: [[8, 317], [1, 309], [12, 321]],
        bunkers: [[-13, 302, 5, 6.5, 0.4, 1], [25, 302, 4.5, 6, -0.3, 1], [-23, 200, 7, 4.5, -0.2, 1]],
        water: null,
        path: [[14, 8], [17, 90], [11, 170], [15, 240], [26, 288]],
        trees: { n: 130, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [-12, -12],
        ob: 54, elev: { a: 2.5, trend: 11 }
      },
      { // 3 — par 3 to a green wrapped by a bend of the river
        name: 'Swimming Hole', par: 3, blurb: 'The river wraps the front and both sides. The only miss is long.', seed: 3303, theme: 'hills', tee: [0, 0, 0], teeElev: 9,
        route: [[0, 10, 6], [0, 60, 5], [0, 112, 6], [0, 124, 10]], fairStart: 122,
        green: { c: [0, 140], rx: 14, ry: 13, rot: 0, tilt: [0.004, 0.012], und: 0.1, elev: 0.7 }, pins: [[2, 143], [-6, 137], [6, 147]],
        bunkers: [[0, 162, 8, 4, 0, 1]],
        water: { shapes: [[0, 106, 36, 14, 0], [-32, 132, 12, 28, 0.15], [32, 132, 12, 28, -0.15]], depth: 1.5 },
        path: [[12, 4], [52, 40], [60, 110], [50, 160], [22, 174]],
        trees: { n: 130, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [[0, 140, 30]], rows: [] },
        walls: [9, 9], mesas: [[0, -16, 26, 30, 0, 5.8], [0, 198, 46, 14, 0, 9]],
        ob: 62, elev: { a: 1.5, trend: -2 }
      },
      { // 4 — cape hole: the river angles across the tee shot; the further right you aim, the longer the carry and the shorter the hole
        name: 'Cypress Cape', par: 5, blurb: 'The river cuts across the tee shot. Aim right: longer carry, shorter hole.', seed: 3404, theme: 'hills', tee: [0, 0, 0], teeElev: 6,
        route: [[0, 18, 9], [-22, 70, 9], [-40, 150, 15], [-8, 190, 17], [30, 236, 17], [54, 300, 16], [62, 370, 15], [62, 440, 13], [60, 466, 10]],
        green: { c: [58, 482], rx: 15, ry: 13, rot: 0.1, tilt: [0.01, 0.008], und: 0.12, elev: 0.8 }, pins: [[60, 485], [52, 478], [65, 488]],
        bunkers: [[38, 476, 4.5, 7.5, 0.1, 1], [38, 318, 5, 8, 0.2, 1]],
        water: { shapes: [[-44.4, 83.7, 46, 12, 0.86], [-2.7, 132.3, 46, 12, 0.86], [39, 180.8, 46, 12, 0.86], [88, 250, 13, 60, -0.3], [98, 340, 12, 66, 0.04], [93, 440, 12, 70, 0.1]], depth: 1.4 },
        path: [[-62, 124], [-54, 176], [-26, 226], [4, 264], [22, 318], [36, 380], [42, 440], [40, 458]],
        trees: { n: 170, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [7, 0], mesas: [[0, -14, 26, 28, 0, 3.9], [126, 340, 14, 120, 0.05, 10]],
        ob: 60, elev: { a: 2.5, trend: -1 }
      },
      { // 5 — the big drop: tee on top of the bluff, fairway far below beside the river
        name: 'The Bluff', par: 4, blurb: 'Seventy feet down off the bluff. The river waits on the right.', seed: 3505, theme: 'hills', tee: [0, 0, 0], teeElev: 22,
        route: [[0, 36, 9], [-4, 120, 17], [-8, 210, 18], [-6, 300, 16], [0, 350, 13], [2, 368, 11]], fairStart: 84,
        green: { c: [4, 384], rx: 15, ry: 13, rot: -0.1, tilt: [0.012, 0.006], und: 0.12, elev: 0.6 }, pins: [[6, 387], [-2, 380], [10, 390]],
        bunkers: [[-17, 378, 4.5, 7.5, 0.1, 1], [-27, 240, 5, 8, 0.1, 1]],
        water: { shapes: [[42, 120, 12, 80, 0.04], [46, 240, 12, 80, -0.04], [42, 350, 11, 70, -0.1]], depth: 1.4 },
        path: [[-16, 72], [-34, 130], [-42, 230], [-36, 320], [-30, 370]],
        trees: { n: 140, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [10, 0], mesas: [[0, -18, 34, 42, 0, 11.8], [80, 250, 14, 110, 0, 9]],
        ob: 58, elev: { a: 2.5, trend: -2 }
      },
      { // 6 — par 3 uphill across a meadow of bluebonnets
        name: 'Wildflower', par: 3, blurb: 'Uphill across the bluebonnets to a two-level green. Take an extra club.', seed: 3606, theme: 'hills', tee: [0, 0, 0], teeElev: 2,
        route: [[0, 10, 6], [0, 80, 5], [2, 140, 8], [4, 158, 11]], fairStart: 146,
        green: { c: [4, 174], rx: 15, ry: 14, rot: 0.15, tilt: [0.004, 0.018], und: 0.16, elev: 1.2 }, pins: [[6, 178], [-2, 168], [10, 182]],
        bunkers: [[-15, 160, 5, 6, 0.5, 1], [23, 164, 4.5, 6, -0.4, 1], [-8, 194, 6, 4, 0, 1]],
        water: null,
        path: [[12, 4], [24, 80], [32, 150], [32, 180]],
        trees: { n: 90, lines: 0, mix: { oak: 0.85, mesq: 0.15 }, keep: [[0, 90, 44]], rows: [] }, flowers: 1,
        walls: [5, 5],
        ob: 52, elev: { a: 2, trend: 6 }
      },
      { // 7 — the creek crosses in front of the green
        name: 'Low Water Crossing', par: 4, blurb: 'A wide fairway, then the creek crosses in front of the green.', seed: 3707, theme: 'hills', tee: [0, 0, 0], teeElev: 5,
        route: [[0, 18, 9], [2, 100, 17], [6, 190, 18], [4, 262, 16], [2, 288, 12], [0, 322, 8], [0, 336, 11]],
        green: { c: [0, 352], rx: 16, ry: 13, rot: 0, tilt: [0.006, 0.012], und: 0.12, elev: 0.9 }, pins: [[2, 355], [-8, 349], [9, 357]],
        bunkers: [[-23, 356, 4.5, 7, 0.1, 1], [23, 356, 4.5, 7, -0.1, 1], [24.5, 226, 7, 4.5, 0.2, 1], [-14.5, 250, 5, 8, 0.1, 1]],
        water: { shapes: [[-34, 306, 36, 8, 0.08], [34, 310, 36, 8, -0.06]], depth: 1.2 },
        path: [[14, 8], [26, 100], [36, 180], [38, 236], [30, 272], [26, 286]],
        trees: { n: 150, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [6, 6], mesas: [[0, 408, 50, 13, 0, 8]],
        ob: 56, elev: { a: 2.5, trend: 0 }
      },
      { // 8 — long par 5 through the river bottom: big trees both sides, the creek crosses twice
        name: 'Pecan Bottom', par: 5, blurb: 'Big trees both sides. The creek crosses at 300 yards, and again by the green.', seed: 3808, theme: 'hills', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 18, 9], [-4, 100, 16], [-12, 190, 17], [-8, 280, 16], [14, 360, 16], [30, 430, 15], [32, 484, 12], [30, 504, 10]],
        green: { c: [28, 520], rx: 15, ry: 13, rot: 0.2, tilt: [0.008, 0.01], und: 0.12, elev: 0.7 }, pins: [[30, 523], [22, 516], [35, 526]],
        bunkers: [[8, 514, 4.5, 7.5, 0.2, 1], [49, 524, 4.5, 7, -0.2, 1], [-30, 230, 5, 8, 0.1, 1]],
        water: { shapes: [[-8, 280, 40, 7, 0.1], [26, 462, 32, 7, -0.12]], depth: 1.2 },
        path: [[14, 8], [14, 100], [8, 190], [12, 260]],
        trees: { n: 300, mix: { oak: 0.9, mesq: 0.1 }, keep: [], rows: [[[-36, 30], [-40, 120], [-48, 220]], [[28, 40], [26, 130], [24, 230]], [[-36, 300], [-14, 380], [2, 440]], [[46, 340], [60, 400], [62, 450]]] },
        walls: [5, 5],
        ob: 56, elev: { a: 2.5, trend: 1 }
      },
      { // 9 — uphill home to the dance hall
        name: 'Dance Hall', par: 4, blurb: 'Uphill all the way home. The pond left of the green collects anything pulled.', seed: 3909, theme: 'hills', tee: [0, 0, 0], teeElev: 2,
        route: [[0, 18, 9], [2, 100, 16], [8, 190, 16], [6, 270, 15], [-2, 330, 13], [-6, 350, 11]],
        green: { c: [-8, 366], rx: 16, ry: 13.5, rot: -0.15, tilt: [0.01, 0.012], und: 0.13, elev: 1.5 }, pins: [[-6, 369], [-15, 362], [0, 372]],
        bunkers: [[15, 372, 4.5, 7, -0.1, 1], [-6, 389, 7, 4, 0, 1], [25, 230, 8, 4.5, 0.2, 1], [-11.5, 252, 5, 7.5, 0.1, 1]],
        water: { shapes: [[-50, 336, 15, 22, 0.2]], depth: 1.3 },
        path: [[14, 8], [24, 100], [34, 180], [40, 232], [32, 280], [22, 330], [22, 360]],
        trees: { n: 150, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] }, lm: [48, 300],
        walls: [0, 6], mesas: [[-8, 424, 52, 14, 0, 8]],
        ob: 56, elev: { a: 3, trend: 7 }
      }
      ,
      // ---------------- PIEDRA ALTA 1-9 (Dec 8 2026; original Hill Country quarry course, inspired by the feel of San Antonio's quarry
      // resort golf: an old limestone quarry, big drops from high tees, firm fairways, short risk-reward holes, a theme park on the skyline.
      // Not a copy of any real course: own routing, holes and names.) theme 'hills' + quarry: pale limestone, oaks, few bluebonnets
      { // 1 — off the quarry rim
        name: 'Quarry Gate', par: 4, blurb: 'Off the old quarry rim and down between the limestone walls.', seed: 4101, theme: 'hills', quarry: 1, tee: [0, 0, 0], teeElev: 14,
        route: [[0, 34, 9], [2, 110, 17], [6, 200, 18], [12, 280, 16], [14, 330, 13], [12, 350, 11]], fairStart: 70,
        green: { c: [10, 366], rx: 15, ry: 13, rot: 0.1, tilt: [0.008, 0.01], und: 0.12, elev: 0.6 }, pins: [[12, 369], [5, 361], [15, 372]],
        bunkers: [[-10, 360, 4.5, 7.5, 0.2, 1], [30, 372, 4.5, 7, -0.2, 1], [-12, 236, 5, 8, 0.1, 1]],
        water: null,
        path: [[16, 62], [27, 120], [34, 200], [34, 280], [32, 330], [30, 356]],
        trees: { n: 140, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [16, 16], mesas: [[0, -16, 34, 38, 0, 7]],
        ob: 56, elev: { a: 2, trend: -2 }
      },
      { // 2 — risk-reward par 5: a creek crosses short of the green
        name: 'Caliche Creek', par: 5, blurb: 'Reachable in two if you carry the creek. Lay up short and it is an easy five.', seed: 4202, theme: 'hills', quarry: 1, tee: [0, 0, 0], teeElev: 4,
        route: [[0, 18, 9], [-4, 110, 17], [-14, 210, 18], [-10, 300, 17], [4, 380, 16], [14, 446, 13], [16, 466, 10]],
        green: { c: [18, 482], rx: 15, ry: 13, rot: 0.15, tilt: [0.008, 0.01], und: 0.12, elev: 0.8 }, pins: [[20, 485], [13, 478], [24, 489]],
        bunkers: [[-2, 476, 4.5, 7.5, 0.2, 1], [38, 486, 4.5, 7, -0.2, 1], [-30, 250, 5, 8, 0.1, 1]],
        water: { shapes: [[-2, 420, 44, 7, 0.12], [40, 426, 30, 7, -0.1]], depth: 1.2 },
        path: [[14, 8], [14, 110], [6, 210], [10, 300], [26, 370]],
        trees: { n: 160, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [6, 6],
        ob: 56, elev: { a: 2.5, trend: 0 }
      },
      { // 3 — the signature: a short par 4 from a high tee, roller coasters on the skyline behind the green
        name: 'Midway', par: 4, blurb: 'Short and straight downhill toward the roller coasters. Big hitters can drive the green.', seed: 4303, theme: 'hills', quarry: 1, tee: [0, 0, 0], teeElev: 20,
        route: [[0, 32, 9], [0, 110, 16], [4, 190, 16], [8, 248, 13], [8, 266, 11]], fairStart: 84,
        green: { c: [8, 282], rx: 14, ry: 14, rot: 0, tilt: [0.006, 0.01], und: 0.12, elev: 0.6 }, pins: [[10, 285], [3, 278], [13, 290]],
        bunkers: [[-10, 270, 4.5, 7, 0.1, 1], [30, 278, 4.5, 6.5, -0.1, 1], [8, 302, 7, 4, 0, 1], [22, 196, 6, 4.5, 0.2, 1]],
        water: { shapes: [[-34, 262, 12, 18, 0.1]], depth: 1.3 },
        path: [[16, 62], [30, 120], [36, 200], [34, 262]],
        trees: { n: 120, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [8, 8], mesas: [[0, -18, 34, 42, 0, 12]], coaster: [20, 470, 0.2],
        ob: 54, elev: { a: 1.5, trend: -2 }
      },
      { // 4 — par 3 over a quarry pit
        name: 'The Pit', par: 3, blurb: 'All carry over the old quarry pit. Short is gone.', seed: 4404, theme: 'hills', quarry: 1, tee: [0, 0, 0], teeElev: 6,
        route: [[0, 10, 7], [0, 60, 5], [0, 128, 8], [2, 138, 11]], fairStart: 128,
        green: { c: [2, 153], rx: 14, ry: 12, rot: 0.1, tilt: [0.006, 0.012], und: 0.1, elev: 0.8 }, pins: [[4, 156], [-3, 150], [7, 158]],
        bunkers: [[-20, 156, 4.5, 7, 0.1, 1], [24, 150, 4.5, 6.5, -0.1, 1]],
        waste: [[0, 84, 30, 24, 0]], mounds: [[0, 84, 30, 24, 0, -5]],
        water: { shapes: [[2, 82, 10, 8, 0.3]], depth: 1.0 },
        path: [[14, 4], [42, 60], [46, 120], [34, 170]],
        trees: { n: 110, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [10, 10], mesas: [[0, -14, 26, 28, 0, 4.6]],
        ob: 54, elev: { a: 1.5, trend: 0 }
      },
      { // 5 — long par 4 up the ridge
        name: 'Ridgeback', par: 4, blurb: 'Long and uphill along the ridge. The ground falls away on both sides.', seed: 4505, theme: 'hills', quarry: 1, tee: [0, 0, 0], teeElev: 2,
        route: [[0, 18, 9], [2, 100, 16], [6, 190, 16], [4, 280, 15], [0, 340, 13], [-2, 360, 11]],
        green: { c: [-4, 376], rx: 15, ry: 13, rot: -0.1, tilt: [0.006, 0.014], und: 0.13, elev: 1.6 }, pins: [[-2, 379], [-10, 372], [1, 381]],
        bunkers: [[-24, 370, 4.5, 7.5, 0.1, 1], [16, 382, 4.5, 7, -0.1, 1], [-14, 240, 5, 8, 0.1, 1]],
        water: null,
        path: [[14, 8], [22, 100], [28, 190], [26, 280], [20, 340], [18, 370]],
        trees: { n: 130, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [-12, -12],
        ob: 56, elev: { a: 2.5, trend: 9 }
      },
      { // 6 — downhill par 3 to a green held up by a rock wall over a pond
        name: 'Spillway', par: 3, blurb: 'Downhill to a green on a rock wall above the pond. Right is wet.', seed: 4606, theme: 'hills', quarry: 1, tee: [0, 0, 0], teeElev: 11,
        route: [[0, 10, 7], [0, 60, 5], [0, 118, 8], [0, 128, 11]], fairStart: 118,
        green: { c: [0, 143], rx: 15, ry: 12, rot: -0.15, tilt: [-0.008, 0.008], und: 0.1, elev: 0.6 }, pins: [[-2, 146], [-8, 140], [4, 148]],
        bunkers: [[-20, 146, 4.5, 7, 0.1, 1], [-2, 162, 7, 4, 0, 1]],
        water: { shapes: [[32, 130, 11, 15, 0.2], [18, 106, 14, 10, 0.4]], depth: 1.4 },
        path: [[-12, 4], [-34, 60], [-38, 120], [-26, 158]],
        trees: { n: 110, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [8, 8], mesas: [[0, -16, 26, 30, 0, 8.8]],
        ob: 54, elev: { a: 1.5, trend: -2 }
      },
      { // 7 — dogleg left along the quarry wall
        name: 'The Ledges', par: 4, blurb: 'Dogleg left along the quarry wall. Cut the corner over the ledges if you dare.', seed: 4707, theme: 'hills', quarry: 1, tee: [0, 0, 0], teeElev: 4,
        route: [[0, 18, 9], [4, 100, 16], [0, 180, 17], [-24, 236, 16], [-56, 274, 13], [-68, 286, 10]],
        green: { c: [-80, 298], rx: 14, ry: 13, rot: -0.6, tilt: [-0.01, 0.008], und: 0.12, elev: 0.8 }, pins: [[-82, 301], [-75, 293], [-87, 304]],
        bunkers: [[-58, 312, 4.5, 7, -0.5, 1], [-96, 286, 4.5, 7, -0.6, 1], [-22, 200, 5, 8, 0.1, 1]],
        water: null,
        path: [[14, 8], [24, 100], [24, 180], [6, 250], [-30, 296], [-50, 330]],
        trees: { n: 130, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [18, 4],
        ob: 56, elev: { a: 2, trend: 0.5 }
      },
      { // 8 — wide downhill par 5 into the valley
        name: 'Hill Country', par: 5, blurb: 'A big downhill par 5 with the whole valley in view. Wide open: let it rip.', seed: 4808, theme: 'hills', quarry: 1, tee: [0, 0, 0], teeElev: 12,
        route: [[0, 30, 9], [4, 110, 19], [10, 210, 20], [12, 300, 19], [20, 380, 17], [30, 440, 15], [34, 474, 12], [34, 490, 10]], fairStart: 72,
        green: { c: [34, 506], rx: 16, ry: 13, rot: 0.1, tilt: [0.01, 0.008], und: 0.13, elev: 0.6 }, pins: [[36, 509], [29, 502], [41, 512]],
        bunkers: [[14, 500, 4.5, 7.5, 0.1, 1], [58, 512, 4.5, 7, -0.1, 1], [28, 300, 6, 4.5, 0.2, 1], [-7, 326, 5, 8, 0, 1], [18, 446, 6, 4, -0.2, 1]],
        water: null,
        path: [[16, 60], [30, 120], [36, 210], [40, 300], [46, 380], [54, 440], [56, 490]],
        trees: { n: 170, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [10, 10], mesas: [[0, -16, 32, 38, 0, 6.4]],
        ob: 60, elev: { a: 2.5, trend: -7 }
      },
      { // 9 — uphill home with a pond left of the green
        name: 'Homestead', par: 4, blurb: 'Uphill home. The pond left of the green catches anything pulled.', seed: 4909, theme: 'hills', quarry: 1, tee: [0, 0, 0], teeElev: 2,
        route: [[0, 18, 9], [2, 100, 16], [8, 190, 16], [6, 270, 15], [-2, 330, 13], [-6, 350, 11]],
        green: { c: [-8, 366], rx: 16, ry: 13.5, rot: -0.15, tilt: [0.01, 0.012], und: 0.13, elev: 1.5 }, pins: [[-6, 369], [-15, 362], [0, 372]],
        bunkers: [[15, 372, 4.5, 7, -0.1, 1], [-6, 389, 7, 4, 0, 1], [25, 230, 8, 4.5, 0.2, 1]],
        water: { shapes: [[-48, 340, 15, 22, 0.2]], depth: 1.3 },
        path: [[14, 8], [24, 100], [34, 180], [40, 232], [32, 280], [22, 330], [22, 360]],
        trees: { n: 140, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [] },
        walls: [0, 6],
        ob: 56, elev: { a: 3, trend: 7 }
      },
      // ---------------- ARROYO SECO 1-9 (Dec 8 2026; original desert TARGET course. Steve: "make more challenging courses where you need these type of
      // swings". Fairway islands, a creek (a wide pool at each elbow stops the drive short of the corner), and buttes 45 m tall on the corners,
      // placed by /tmp/arr tools so the straight line from the lay-up is blocked: the efficient route needs a hook or a slice.
      // palmRows: palms along the creek banks (off the fairway).
      { // 1 — lay up short of the creek, hook the approach round the butte
        name: 'Cholla Gate', par: 4, blurb: 'Lay up short of the creek, then hook the approach round the butte.', seed: 5101, theme: 'desert', arroyo: 1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 20, 9], [0, 130, 15], [0, 215, 16], [-4, 272, 13], [-50, 280, 12], [-100, 286, 11], [-115, 288, 9]],
        green: { c: [-130, 290], rx: 14, ry: 12, rot: 0.1, tilt: [0.01, 0.008], und: 0.1, elev: 0.6 },
        pins: [[-128, 291], [-136, 287], [-124, 295]],
        bunkers: [[-114, 305, 4.5, 7, 0.4, 1], [-150, 290, 4, 7, 0, 1], [20, 200, 7, 4.5, 0.2, 1]],
        waste: [[-28, 140, 8, 30, 0.1], [0, 95, 24, 6, 0]],
        water: { shapes: [[0, 244, 26, 17, 0]], depth: 1.2 }, palmsAt: [[-31,  234],  [-31,  244],  [-31,  254],  [31,  234],  [31,  244],  [31,  254]],
        path: [[20, 8], [28, 120], [34, 220], [30, 300], [-40, 306], [-100, 310]],
        trees: { n: 40, mix: { mesq: 1 }, keep: [], rows: [], palmRows: [[[-26, 220], [26, 220]], [[-26, 268], [26, 268]]] },
        walls: [16, 16],
        mesas: [[-64, 241.5, 20, 20, 0, 45], [0, -14, 22, 26, 0, 3]],
        ob: 58,
        elev: { a: 1.5, trend: 0 }
      },
      { // 2 — lay up short of the creek, cut the approach round the butte
        name: 'Hanging Wash', par: 4, blurb: 'Lay up short of the creek, then cut the approach round the butte.', seed: 5202, theme: 'desert', arroyo: 1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 20, 9], [2, 130, 15], [4, 205, 16], [8, 262, 13], [50, 270, 12], [90, 276, 11], [105, 278, 9]],
        green: { c: [118, 280], rx: 14, ry: 12, rot: -0.1, tilt: [-0.01, 0.008], und: 0.1, elev: 0.6 },
        pins: [[120, 282], [112, 276], [126, 285]],
        bunkers: [[104, 264, 4.5, 7, -0.3, 1], [136, 288, 4, 7, 0.2, 1], [-16, 190, 7, 4.5, -0.2, 1]],
        waste: [[100, 306, 34, 6, 0.05], [26, 110, 8, 26, -0.1]],
        water: { shapes: [[4, 234, 26, 17, 0]], depth: 1.2 }, palmsAt: [[35,  224],  [35,  234],  [35,  244]],
        path: [[-18, 8], [-26, 120], [-30, 220], [-24, 290], [50, 296], [100, 300]],
        trees: { n: 40, mix: { mesq: 1 }, keep: [], rows: [], palmRows: [[[-22, 210], [30, 210]], [[-22, 258], [30, 258]]] },
        walls: [16, 16],
        mesas: [[59.3, 234.5, 20, 20, 0, 45], [0, -14, 22, 26, 0, 3]],
        ob: 58,
        elev: { a: 1.5, trend: 1 }
      },
      { // 3 — par 3, the green hidden behind a butte: draw it round
        name: 'Hidden Tank', par: 3, blurb: 'The green hides behind the rock. Start it right and draw it home.', seed: 5303, theme: 'desert', arroyo: 1, tee: [0, 0, 0], teeElev: 2, fairStart: 112,
        route: [[0, 10, 7], [16, 60, 6], [6, 118, 9], [-20, 136, 11]],
        green: { c: [-32, 150], rx: 13, ry: 11, rot: 0.2, tilt: [0.008, 0.01], und: 0.08, elev: 0.6 },
        pins: [[-32, 151], [-38, 147], [-27, 155]],
        bunkers: [[-50, 155, 4, 7, 0.1, 1], [-20, 166, 4.5, 6, -0.2, 1]],
        waste: [[-24, 128, 20, 5, 0.3]],
        water: null,
        path: [[16, 6], [32, 60], [26, 120], [6, 170]],
        trees: { n: 30, mix: { mesq: 1 }, keep: [], rows: [] },
        walls: [12, 12],
        mesas: [[-22.5, 86.2, 12, 12, 0, 45]],
        ob: 50,
        elev: { a: 1, trend: 0 }
      },
      { // 4 — par 5 S-bend: slice round the first butte, draw round the second
        name: 'Twin Buttes', par: 5, blurb: 'Over the creek, slice round the first butte, draw round the second.', seed: 5404, theme: 'desert', arroyo: 1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 20, 9], [0, 130, 15], [0, 210, 16], [6, 262, 13], [50, 276, 13], [95, 300, 13], [110, 350, 12], [100, 410, 12], [82, 444, 11], [74, 458, 9]],
        green: { c: [64, 474], rx: 15, ry: 12, rot: 0.3, tilt: [0.008, 0.012], und: 0.12, elev: 0.8 },
        pins: [[66, 476], [58, 470], [72, 480]],
        bunkers: [[84, 484, 4.5, 7, -0.2, 1], [48, 488, 4, 6, 0.3, 1], [134, 330, 7, 4.5, 0.3, 1]],
        waste: [[-24, 150, 8, 30, 0]],
        water: { shapes: [[0, 238, 26, 17, 0], [30, 470, 8, 14, 0.2]], depth: 1.2 }, palmsAt: [[-31,  228],  [-31,  238],  [-31,  248],  [31,  228],  [31,  238],  [31,  248],  [17,  462],  [17,  470],  [17,  478],  [43,  462],  [43,  470],  [43,  478]],
        path: [[-18, 8], [-26, 120], [-34, 230], [-30, 300], [40, 302], [76, 330], [48, 380], [44, 440]],
        trees: { n: 50, mix: { mesq: 1 }, keep: [], rows: [], palmRows: [[[-26, 214], [26, 214]], [[22, 449], [38, 449]], [[-26, 262], [26, 262]], [[22, 491], [38, 491]]] },
        walls: [16, 16],
        mesas: [[49.9, 260, 18, 18, 0, 45], [75.5, 409.2, 16, 16, 0, 45], [0, -14, 22, 26, 0, 1.5]],
        ob: 60,
        elev: { a: 2, trend: -1.5 }
      },
      { // 5 — lay up short of the creek, fade round the butte; creek right of the green
        name: 'Creek Bend', par: 4, blurb: 'Lay up short of the creek, fade it round the butte. Too much and the creek again.', seed: 5505, theme: 'desert', arroyo: 1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 20, 9], [-2, 130, 15], [-2, 210, 16], [2, 264, 13], [46, 276, 12], [80, 290, 10]],
        green: { c: [94, 300], rx: 14, ry: 12, rot: -0.2, tilt: [-0.008, 0.01], und: 0.1, elev: 0.6 },
        pins: [[95, 302], [88, 296], [100, 306]],
        bunkers: [[78, 314, 4.5, 7, 0.3, 1], [14, 176, 7, 4.5, 0.2, 1]],
        waste: [[-30, 120, 8, 26, 0.05]],
        water: { shapes: [[-2, 240, 26, 17, 0], [122, 300, 6, 22, 0.15]], depth: 1.2 }, palmsAt: [[-33,  230],  [-33,  240],  [-33,  250],  [29,  230],  [29,  240],  [29,  250],  [111,  287],  [111,  300],  [111,  313],  [133,  287],  [133,  300],  [133,  313]],
        path: [[-18, 8], [-26, 120], [-36, 215], [-36, 275], [-20, 296], [40, 300], [60, 316]],
        trees: { n: 40, mix: { mesq: 1 }, keep: [], rows: [], palmRows: [[[-28, 216], [24, 216]], [[116, 271], [128, 271]], [[-28, 264], [24, 264]], [[116, 329], [128, 329]]] },
        walls: [16, 22],
        mesas: [[44.4, 251, 20, 20, 0, 45], [0, -14, 22, 26, 0, 3]],
        ob: 58,
        elev: { a: 1.5, trend: -1 }
      },
      { // 6 — par 3, the green right of a butte: fade it in
        name: 'Rattlesnake', par: 3, blurb: 'Rock on the line, green to the right of it. Fade it in.', seed: 5606, theme: 'desert', arroyo: 1, tee: [0, 0, 0], teeElev: 2, fairStart: 122,
        route: [[0, 10, 7], [-14, 60, 6], [-4, 128, 9], [22, 150, 11]],
        green: { c: [34, 166], rx: 13, ry: 11, rot: -0.2, tilt: [-0.008, 0.01], und: 0.08, elev: 0.6 },
        pins: [[34, 167], [28, 162], [40, 171]],
        bunkers: [[52, 172, 4, 7, -0.2, 1], [22, 182, 4.5, 6, 0.3, 1]],
        waste: [[26, 140, 20, 5, -0.3]],
        water: null,
        path: [[-16, 6], [-32, 60], [-26, 130], [0, 186]],
        trees: { n: 30, mix: { mesq: 1 }, keep: [], rows: [] },
        walls: [12, 12],
        mesas: [[23.6, 95.5, 12, 12, 0, 45]],
        ob: 50,
        elev: { a: 1, trend: 0 }
      },
      { // 7 — carry the wash, then bend one round the butte and over the creek
        name: 'Island Hop', par: 4, blurb: 'Carry the wash to the island, then bend one round the butte and over the creek.', seed: 5707, theme: 'desert', arroyo: 1, tee: [0, 0, 0], teeElev: 4,
        route: [[0, 20, 9], [2, 140, 14], [0, 220, 15], [-4, 300, 13], [-6, 340, 10]],
        green: { c: [-8, 356], rx: 14, ry: 12, rot: 0, tilt: [0.008, 0.01], und: 0.1, elev: 0.6 },
        pins: [[-8, 358], [-14, 352], [-2, 362]],
        bunkers: [[-26, 350, 4.5, 7, 0.1, 1], [10, 366, 4.5, 6, -0.2, 1]],
        waste: [[0, 112, 30, 9, 0]],
        water: { shapes: [[-4, 262, 28, 5, 0.05]], depth: 1.2 }, palmsAt: [[-37,  259],  [-37,  262],  [-37,  265],  [29,  259],  [29,  262],  [29,  265]],
        path: [[18, 8], [30, 120], [32, 220], [30, 300], [20, 360]],
        trees: { n: 40, mix: { mesq: 1 }, keep: [], rows: [], palmRows: [[[-32, 250], [24, 250]], [[-32, 274], [24, 274]]] },
        walls: [12, 12],
        mesas: [[-5.5, 288.9, 15, 15, 0, 45], [0, -14, 22, 26, 0, 2]],
        ob: 52,
        elev: { a: 1.5, trend: -1.5 }
      },
      { // 8 — par 5: hook round the first butte, fade round the second
        name: 'Long Arroyo', par: 5, blurb: 'Lay up short of the creek, hook round the first butte, fade round the second.', seed: 5808, theme: 'desert', arroyo: 1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 20, 9], [4, 140, 15], [2, 215, 16], [-4, 270, 13], [-50, 284, 13], [-90, 330, 12], [-100, 400, 12], [-102, 440, 10]],
        green: { c: [-104, 458], rx: 15, ry: 12, rot: 0.2, tilt: [0.01, 0.01], und: 0.12, elev: 0.8 },
        pins: [[-102, 460], [-110, 454], [-100, 465]],
        bunkers: [[-86, 470, 4.5, 7, 0.2, 1], [-124, 452, 4, 7, 0, 1], [-14, 188, 7, 4.5, 0.2, 1]],
        waste: [[30, 140, 8, 28, 0]],
        water: { shapes: [[2, 244, 26, 17, 0]], depth: 1.2 }, palmsAt: [[-29,  234],  [-29,  244],  [-29,  254],  [33,  234],  [33,  244],  [33,  254]],
        path: [[18, 8], [26, 140], [30, 230], [26, 300], [-30, 320], [-66, 400], [-76, 450]],
        trees: { n: 50, mix: { mesq: 1 }, keep: [], rows: [], palmRows: [[[-24, 220], [28, 220]], [[-24, 268], [28, 268]]] },
        walls: [16, 16],
        mesas: [[-36.4, 255.5, 18, 18, 0, 45], [-85.1, 385.1, 14, 14, 0, 45], [0, -14, 22, 26, 0, 1.5]],
        ob: 60,
        elev: { a: 2, trend: -1.5 }
      },
      { // 9 — lay up short of the creek, fade round the last butte; water short of the green
        name: 'Last Bend', par: 4, blurb: 'Lay up short of the creek, fade round the last butte. Water waits short of the green.', seed: 5909, theme: 'desert', arroyo: 1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 20, 9], [0, 130, 15], [0, 212, 16], [6, 266, 13], [50, 278, 12], [88, 288, 10]],
        green: { c: [104, 296], rx: 14, ry: 12, rot: -0.1, tilt: [-0.01, 0.01], und: 0.1, elev: 0.6 },
        pins: [[106, 298], [98, 292], [110, 300]],
        bunkers: [[120, 308, 4.5, 7, -0.2, 1], [88, 312, 4, 6, 0.2, 1]],
        waste: [[-26, 130, 8, 26, 0]],
        water: { shapes: [[0, 240, 26, 17, 0], [108, 270, 12, 5, 0.1]], depth: 1.2 }, palmsAt: [[-31,  230],  [-31,  240],  [-31,  250],  [31,  230],  [31,  240],  [31,  250],  [91,  267],  [91,  270],  [91,  273],  [125,  267],  [125,  270],  [125,  273]],
        path: [[-18, 8], [-26, 120], [-28, 225], [-24, 296], [50, 302], [80, 318]],
        trees: { n: 40, mix: { mesq: 1 }, keep: [], rows: [], palmRows: [[[-26, 216], [26, 216]], [[96, 258], [120, 258]], [[-26, 264], [26, 264]], [[96, 282], [120, 282]]] },
        walls: [16, 16],
        mesas: [[51.3, 247.1, 20, 20, 0, 45], [0, -14, 22, 26, 0, 3]],
        ob: 58,
        elev: { a: 1.5, trend: 0 }
      },
      // ---------------- LAGUNA MADRE 1-9 (Dec 16 2026; original bay-marsh links — Steve: "Build me a few more courses more difficult".
      // Forced carries over tidal water, an island green, small pot-bunkered greens, narrow fairways, tight out of bounds, wind off the bay.
      // Source and checker: tools/hard (node tools/hard/check.js finds a regulation route on every hole.)
      {
        name: 'Tidal Flat', par: 4, blurb: 'Carry the tidal flat off the tee. Pot bunkers guard a small green.', seed: 6101, links: true, sea: 1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 14, 8], [0, 40, 8], [2, 175, 13], [4, 260, 12], [2, 330, 10], [0, 350, 9]],
        green: { c: [0, 366], rx: 12, ry: 11, rot: 0.1, tilt: [0.01, 0.012], und: 0.14, elev: 0.8 },
        pins: [[2, 369], [-5, 362], [5, 372]],
        bunkers: [[-15, 362, 2.5, 2.3, 0, 1], [14, 360, 2.5, 2.3, 0, 1], [-6, 351, 2.5, 2.3, 0, 1], [10, 379, 2.5, 2.3, 0, 1], [-16, 240, 2.6, 2.4, 0, 1], [14, 205, 2.5, 2.4, 0, 1]],
        water: { shapes: [[0, 105, 46, 40, 0], [34, 250, 10, 40, 0.05]], depth: 1.3 },
        path: [[-22, 8], [-30, 120], [-26, 250], [-18, 350]],
        trees: { n: 10, mix: { palm: 1 }, keep: [], rows: [] },
        palmsAt: [[-40, 60], [-44, 300]],
        ob: 46,
        elev: { a: 2, trend: 0 }
      },
      {
        name: 'Egret Island', par: 3, blurb: 'An island green in the bay. Nothing but water short, left, right and long.', seed: 6102, links: true, sea: -1, tee: [0, 0, 0], teeElev: 5, fairStart: 136,
        route: [[0, 8, 7], [0, 26, 7], [0, 128, 5], [0, 140, 6]],
        green: { c: [0, 160], rx: 13, ry: 12, rot: 0, tilt: [0.008, 0.01], und: 0.12, elev: 0.6 },
        pins: [[0, 162], [-5, 156], [5, 166]],
        bunkers: [[-8, 175, 2.4, 2.2, 0, 1]],
        water: { shapes: [[0, 90, 34, 42, 0], [-30, 160, 12, 34, 0], [30, 160, 12, 34, 0], [0, 191, 34, 10, 0]], depth: 1.4 },
        path: [[-14, 6], [-40, 60], [-46, 120]],
        trees: { n: 10, mix: { palm: 1 }, keep: [], rows: [] },
        palmsAt: [[-50, 40]],
        ob: 46,
        elev: { a: 2, trend: 0 }
      },
      {
        name: 'Long Reach', par: 5, blurb: 'The bay all down the right. A lagoon crosses at the lay-up: carry it or stop short.', seed: 6103, links: true, sea: 1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 8], [0, 120, 13], [-4, 230, 13], [-6, 300, 11], [-4, 360, 12], [0, 440, 11], [2, 480, 9]],
        green: { c: [2, 496], rx: 12, ry: 11, rot: -0.1, tilt: [-0.012, 0.01], und: 0.15, elev: 0.9 },
        pins: [[4, 499], [-4, 492], [7, 503]],
        bunkers: [[-13, 494, 2.5, 2.3, 0, 1], [15, 486, 2.5, 2.3, 0, 1], [-2, 511, 2.5, 2.3, 0, 1], [-20, 180, 2.6, 2.4, 0, 1], [10, 260, 2.5, 2.5, 0, 1], [-18, 420, 2.5, 2.4, 0, 1]],
        water: { shapes: [[30, 120, 10, 60, 0], [32, 230, 10, 60, 0], [-4, 326, 40, 13, 0], [30, 440, 9, 40, 0]], depth: 1.3 },
        path: [[-22, 8], [-34, 150], [-40, 300], [-30, 470]],
        trees: { n: 10, mix: { palm: 1 }, keep: [], rows: [] },
        palmsAt: [[-46, 90], [-50, 380]],
        ob: 46,
        elev: { a: 2, trend: 0 }
      },
      {
        name: 'Oyster Bar', par: 4, blurb: 'Dogleg left round the oyster bar. Cut the corner over the water if you dare.', seed: 6104, links: true, sea: -1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 8], [2, 120, 13], [0, 210, 13], [-24, 262, 12], [-70, 290, 11], [-104, 300, 9]],
        green: { c: [-120, 306], rx: 12, ry: 11, rot: 0.3, tilt: [0.012, -0.008], und: 0.14, elev: 0.8 },
        pins: [[-122, 308], [-114, 302], [-128, 311]],
        bunkers: [[-117, 321, 2.5, 2.3, 0, 1], [-105, 302, 2.5, 2.3, 0, 1], [-134, 312, 2.5, 2.3, 0, 1], [18, 230, 2.6, 2.5, 0, 1], [14, 250, 2.4, 2.4, 0, 1]],
        water: { shapes: [[-60, 200, 34, 40, 0.4], [-118, 270, 14, 9, 0.2]], depth: 1.3 },
        path: [[20, 8], [26, 140], [10, 290], [-60, 320]],
        trees: { n: 10, mix: { palm: 1 }, keep: [[0, 0, 36]], rows: [] },
        palmsAt: [[40, 120]],
        ob: 46,
        elev: { a: 2, trend: 0 }
      },
      {
        name: 'Mud Flats', par: 4, blurb: 'Fairway islands across the mud flats. Hit the islands or chip out of the marsh.', seed: 6105, links: true, sea: 1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 8], [0, 150, 11], [0, 205, 11], [6, 270, 10], [4, 330, 9], [2, 344, 8]],
        green: { c: [2, 360], rx: 11, ry: 11, rot: 0, tilt: [0.012, 0.014], und: 0.15, elev: 1.1 },
        pins: [[3, 363], [-4, 356], [7, 366]],
        bunkers: [[-12, 354, 2.5, 2.3, 0, 1], [18, 356, 2.5, 2.3, 0, 1], [2, 375, 2.5, 2.3, 0, 1]],
        waste: [[0, 100, 22, 34, 0], [2, 236, 24, 12, 0], [8, 300, 20, 10, 0.1]],
        water: { shapes: [[34, 170, 10, 50, 0], [30, 310, 10, 30, 0]], depth: 1.2 },
        path: [[-20, 8], [-30, 160], [-24, 340]],
        trees: { n: 10, mix: { palm: 1 }, keep: [], rows: [] },
        palmsAt: [[-42, 220]],
        ob: 46,
        elev: { a: 2, trend: 0 }
      },
      {
        name: 'Pelican Roost', par: 3, blurb: 'A long carry over the bay to a peninsula green. Bail out right.', seed: 6106, links: true, sea: -1, tee: [0, 0, 0], teeElev: 6, fairStart: 140,
        route: [[0, 8, 7], [0, 26, 7], [16, 148, 7], [10, 168, 8]],
        green: { c: [0, 182], rx: 12, ry: 11, rot: -0.2, tilt: [-0.01, 0.01], und: 0.12, elev: 0.6 },
        pins: [[-2, 184], [5, 178], [-6, 188]],
        bunkers: [[15, 186, 2.5, 2.3, 0, 1], [11, 169, 2.5, 2.3, 0, 1]],
        water: { shapes: [[-6, 92, 40, 48, 0], [-26, 180, 14, 30, 0.1], [0, 208, 30, 9, 0]], depth: 1.4 },
        path: [[16, 6], [42, 90], [40, 170]],
        trees: { n: 10, mix: { palm: 1 }, keep: [], rows: [] },
        palmsAt: [[46, 140]],
        ob: 46,
        elev: { a: 2, trend: 0 }
      },
      {
        name: 'Saltgrass', par: 4, blurb: 'Long and narrow, the bay right and pots in the landing area. Into the wind.', seed: 6107, links: true, sea: 1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 8], [0, 120, 11], [-2, 220, 10], [-2, 300, 10], [0, 380, 9], [0, 396, 8]],
        green: { c: [0, 412], rx: 12, ry: 12, rot: 0, tilt: [0.01, 0.012], und: 0.14, elev: 0.9 },
        pins: [[0, 415], [-6, 408], [5, 418]],
        bunkers: [[-14, 406, 2.5, 2.3, 0, 1], [14, 406, 2.5, 2.3, 0, 1], [-9, 230, 2.5, 2.3, 0, 1], [8, 245, 2.5, 2.3, 0, 1], [-7, 262, 2.5, 2.3, 0, 1], [10, 205, 2.5, 2.3, 0, 1]],
        water: { shapes: [[28, 150, 9, 70, 0], [28, 290, 9, 70, 0]], depth: 1.3 },
        path: [[-22, 8], [-30, 200], [-24, 400]],
        trees: { n: 10, mix: { palm: 1 }, keep: [], rows: [] },
        palmsAt: [[-44, 150], [-46, 330]],
        ob: 46,
        elev: { a: 2, trend: 0 }
      },
      {
        name: 'Redfish Run', par: 5, blurb: 'Double dogleg along the flats. A small green with water both sides.', seed: 6108, links: true, sea: -1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 8], [0, 140, 12], [18, 230, 12], [50, 300, 11], [56, 380, 11], [36, 450, 10], [28, 476, 8]],
        green: { c: [28, 492], rx: 11, ry: 12, rot: 0, tilt: [0.01, 0.012], und: 0.15, elev: 0.9 },
        pins: [[28, 495], [26, 486], [31, 500]],
        bunkers: [[28, 510, 2.5, 2.3, 0, 1], [34, 260, 2.5, 2.3, 0, 1], [62, 350, 2.5, 2.3, 0, 1], [24, 420, 2.5, 2.3, 0, 1]],
        water: { shapes: [[-30, 210, 14, 50, 0.2], [90, 330, 12, 50, 0], [6, 486, 9, 16, 0], [50, 494, 9, 16, 0]], depth: 1.3 },
        path: [[-20, 8], [-24, 150], [10, 300], [20, 400], [0, 470]],
        trees: { n: 10, mix: { palm: 1 }, keep: [], rows: [] },
        palmsAt: [[-50, 120], [100, 420]],
        ob: 46,
        elev: { a: 2, trend: 0 }
      },
      {
        name: 'The Causeway', par: 4, blurb: 'The bay down the left all the way, and a pool short of the green. Finish strong.', seed: 6109, links: true, sea: -1, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 8], [2, 120, 12], [6, 220, 12], [8, 300, 10], [6, 350, 9]],
        green: { c: [6, 372], rx: 12, ry: 11, rot: 0.1, tilt: [-0.012, 0.012], und: 0.15, elev: 1 },
        pins: [[8, 375], [0, 368], [11, 380]],
        bunkers: [[21, 372, 2.5, 2.3, 0, 1], [10, 386, 2.5, 2.3, 0, 1], [26, 230, 2.6, 2.5, 0, 1]],
        water: { shapes: [[-32, 110, 10, 80, 0], [-30, 270, 11, 90, 0.05], [4, 345, 18, 8, 0]], depth: 1.4 },
        path: [[22, 8], [34, 200], [30, 360]],
        trees: { n: 10, mix: { palm: 1 }, keep: [], rows: [] },
        palmsAt: [[44, 120], [40, 300]],
        ob: 46,
        elev: { a: 2, trend: 0 }
      },
      // ---------------- DIABLO RIDGE 1-9 (Dec 16 2026; original Hill Country ridge course: tight live-oak corridors, the river crossing twice,
      // limestone bluffs on the corners, small raised greens and big drops)
      {
        name: 'Narrow Gate', par: 4, blurb: 'A tight live-oak corridor. Miss the fairway and you are punching out.', seed: 7101, theme: 'hills', tee: [0, 0, 0], teeElev: 4,
        route: [[0, 16, 8], [0, 120, 10], [-4, 230, 10], [-2, 320, 9], [0, 352, 8]],
        green: { c: [0, 368], rx: 12, ry: 11, rot: 0, tilt: [0.012, 0.012], und: 0.13, elev: 1.6 },
        pins: [[1, 371], [-5, 364], [5, 374]],
        bunkers: [[-19, 362, 4, 6.5, 0.1, 1.2], [19, 372, 4, 6.5, -0.1, 1.2], [11, 250, 5, 3.5, 0.2, 1.2]],
        water: null,
        path: [[18, 8], [26, 160], [22, 340]],
        trees: { n: 300, lines: 1, mix: { oak: 0.85, mesq: 0.15 }, keep: [], rows: [[[-22, 30], [-24, 160], [-26, 300]], [[22, 30], [20, 170], [22, 300]]] },
        walls: [6, 6],
        ob: 46,
        elev: { a: 3, trend: 0 }
      },
      {
        name: 'Devil\'s Drop', par: 3, blurb: 'Off the bluff, over the river, to a green the size of a postage stamp.', seed: 7102, theme: 'hills', tee: [0, 0, 0], teeElev: 20, fairStart: 156,
        route: [[0, 8, 7], [0, 24, 7], [0, 150, 6], [0, 160, 7]],
        green: { c: [0, 172], rx: 11, ry: 10, rot: 0.1, tilt: [0.014, 0.01], und: 0.12, elev: 0.8 },
        pins: [[0, 174], [-4, 169], [4, 177]],
        bunkers: [[-17, 172, 3.5, 6, 0, 1.2], [17, 178, 3.5, 6, 0, 1.2], [0, 188, 6, 3, 0, 1]],
        water: { shapes: [[0, 120, 44, 13, 0.05]], depth: 1.4 },
        path: [[22, 10], [34, 120], [24, 180]],
        trees: { n: 160, lines: 1, mix: { oak: 0.9, mesq: 0.1 }, keep: [[0, 172, 24]], rows: [] },
        walls: [2, 2],
        mesas: [[0, -6, 20, 24, 0, 18]],
        ob: 46,
        elev: { a: 3, trend: 0 }
      },
      {
        name: 'Diamondback', par: 5, blurb: 'An S-bend through the oaks. The river crosses at the lay-up.', seed: 7103, theme: 'hills', tee: [0, 0, 0], teeElev: 4,
        route: [[0, 16, 8], [2, 120, 11], [22, 210, 11], [36, 280, 10], [24, 360, 11], [0, 440, 10], [-6, 480, 8]],
        green: { c: [-8, 496], rx: 12, ry: 11, rot: -0.2, tilt: [-0.012, 0.012], und: 0.14, elev: 1.6 },
        pins: [[-7, 499], [-14, 492], [-2, 502]],
        bunkers: [[-25, 490, 4, 6.5, 0.2, 1.2], [9, 504, 4, 6, -0.2, 1.2], [38, 226, 6, 4, 0.4, 1.8]],
        water: { shapes: [[34, 320, 44, 11, 0.15]], depth: 1.4 },
        path: [[-20, 8], [-12, 160], [6, 280], [-6, 400], [-30, 480]],
        trees: { n: 240, lines: 1, mix: { oak: 0.8, mesq: 0.2 }, keep: [], rows: [] },
        walls: [2, 2],
        mesas: [[62, 150, 14, 40, 0.3, 10], [-26, 300, 12, 40, -0.2, 10]],
        ob: 46,
        elev: { a: 3, trend: 0 }
      },
      {
        name: 'The Backbone', par: 4, blurb: 'Along the top of the ridge. The ground falls away both sides.', seed: 7104, theme: 'hills', tee: [0, 0, 0], teeElev: 6,
        route: [[0, 16, 8], [0, 140, 11], [4, 250, 10], [6, 340, 9], [4, 366, 8]],
        green: { c: [4, 382], rx: 12, ry: 11, rot: 0, tilt: [0.012, 0.014], und: 0.14, elev: 1.2 },
        pins: [[5, 385], [-1, 378], [9, 388]],
        bunkers: [[-10, 372, 4, 6, 0, 1.2], [22, 392, 4, 6, 0, 1.2]],
        water: null,
        path: [[16, 8], [20, 200], [20, 370]],
        trees: { n: 120, lines: 1, mix: { oak: 0.7, mesq: 0.3 }, keep: [], rows: [] },
        walls: [-12, -12],
        ob: 46,
        elev: { a: 2, trend: 3 }
      },
      {
        name: 'Limestone Ledge', par: 4, blurb: 'Dogleg right round a limestone bluff. Fade the second or go over the trees.', seed: 7105, theme: 'hills', tee: [0, 0, 0], teeElev: 4,
        route: [[0, 16, 8], [0, 130, 11], [0, 220, 11], [30, 268, 10], [78, 290, 9], [100, 296, 8]],
        green: { c: [116, 300], rx: 12, ry: 11, rot: -0.2, tilt: [-0.012, 0.01], und: 0.13, elev: 1.4 },
        pins: [[118, 302], [110, 296], [124, 305]],
        bunkers: [[104, 314, 4, 6.5, 0.5, 1.2], [130, 290, 4, 6, 0, 1.2], [-15, 232, 6, 4, 0, 1.8]],
        water: null,
        path: [[-18, 8], [-24, 160], [-10, 260], [60, 320]],
        trees: { n: 240, lines: 1, mix: { oak: 0.8, mesq: 0.2 }, keep: [], rows: [] },
        walls: [6, 6],
        mesas: [[52, 200, 22, 30, 0.2, 16]],
        ob: 46,
        elev: { a: 3, trend: 0 }
      },
      {
        name: 'Hangman\'s Oak', par: 3, blurb: 'The old oak hangs over the left of the green. Start it right, hold the slope.', seed: 7106, theme: 'hills', tee: [0, 0, 0], teeElev: 8, fairStart: 146,
        route: [[0, 8, 7], [0, 24, 7], [4, 140, 6], [6, 150, 7]],
        green: { c: [6, 162], rx: 12, ry: 10, rot: 0.3, tilt: [0.016, 0.008], und: 0.12, elev: 1 },
        pins: [[8, 164], [2, 159], [12, 167]],
        bunkers: [[22, 158, 3.5, 6, 0, 1.2], [-6, 176, 5, 3, 0, 1]],
        water: { shapes: [[2, 112, 30, 10, 0]], depth: 1.3 },
        path: [[22, 8], [32, 150]],
        trees: { n: 180, lines: 1, mix: { oak: 1 }, keep: [[6, 162, 16]], rows: [[[-12, 130], [-10, 150]]] },
        walls: [6, 6],
        ob: 46,
        elev: { a: 3, trend: 0 }
      },
      {
        name: 'Cedar Brake', par: 4, blurb: 'Long and uphill through the cedars to a raised green. Take more club.', seed: 7107, theme: 'hills', tee: [0, 0, 0], teeElev: 4,
        route: [[0, 16, 8], [0, 140, 11], [-2, 260, 10], [0, 370, 9], [0, 396, 8]],
        green: { c: [0, 412], rx: 12, ry: 11, rot: 0, tilt: [0.01, 0.016], und: 0.14, elev: 2.4 },
        pins: [[0, 415], [-6, 408], [5, 418]],
        bunkers: [[-15, 402, 4, 6, 0.1, 1.3], [18, 404, 4, 6, -0.1, 1.3], [15, 250, 6, 4, 0, 1.8]],
        water: null,
        path: [[-18, 8], [-24, 200], [-20, 400]],
        trees: { n: 280, lines: 1, mix: { oak: 0.5, mesq: 0.5 }, keep: [], rows: [] },
        walls: [6, 6],
        ob: 46,
        elev: { a: 3, trend: 9 }
      },
      {
        name: 'Twin Falls', par: 5, blurb: 'The river crosses twice. Carry the first, lay up short of the second.', seed: 7108, theme: 'hills', tee: [0, 0, 0], teeElev: 4,
        route: [[0, 16, 8], [0, 110, 9], [0, 200, 11], [10, 290, 11], [20, 380, 10], [16, 460, 10], [10, 490, 8]],
        green: { c: [8, 506], rx: 12, ry: 11, rot: 0.1, tilt: [0.012, 0.012], und: 0.14, elev: 1.5 },
        pins: [[9, 509], [3, 502], [13, 512]],
        bunkers: [[-9, 500, 4, 6.5, 0.1, 1.2], [25, 512, 4, 6, -0.1, 1.2], [30, 330, 6, 4, 0.2, 1]],
        water: { shapes: [[0, 150, 40, 12, 0], [16, 420, 42, 11, -0.05]], depth: 1.4 },
        path: [[-20, 8], [-26, 200], [-12, 380], [-14, 500]],
        trees: { n: 240, lines: 1, mix: { oak: 0.8, mesq: 0.2 }, keep: [], rows: [] },
        walls: [2, 2],
        ob: 46,
        elev: { a: 3, trend: 0 }
      },
      {
        name: 'The Pulpit', par: 4, blurb: 'The finish: a green up on a limestone pulpit, the river short of it.', seed: 7109, theme: 'hills', tee: [0, 0, 0], teeElev: 4,
        route: [[0, 16, 8], [0, 130, 11], [-6, 240, 10], [-8, 320, 9], [-6, 340, 8]],
        green: { c: [-6, 366], rx: 12, ry: 11, rot: 0, tilt: [0.012, 0.012], und: 0.13, elev: 2.6 },
        pins: [[-5, 369], [-11, 362], [-1, 372]],
        bunkers: [[-24, 360, 4, 6, 0, 1.2], [12, 372, 4, 6, 0, 1.2]],
        water: { shapes: [[-8, 340, 32, 9, 0.05]], depth: 1.4 },
        path: [[18, 8], [22, 200], [20, 330]],
        trees: { n: 220, lines: 1, mix: { oak: 0.8, mesq: 0.2 }, keep: [[-6, 366, 26]], rows: [] },
        walls: [6, 6],
        ob: 46,
        elev: { a: 3, trend: 0 }
      },
      // ---------------- PINEY WOODS 1-9 and BIG THICKET 10-18 (Dec 18 2026; an original East Texas pine-forest parkland eighteen — Steve sent a
      // clip of a tall-pine championship course and asked for that look. Our own routing, holes and names. Source: tools/pines; check.js finds a
      // regulation route on every hole.)
      {
        name: 'Loblolly', par: 4, blurb: 'Uphill through the tall pines to a green that slopes hard from back to front.', seed: 8101, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [0, 120, 16], [-4, 240, 15], [-2, 320, 13], [0, 340, 12]],
        green: { c: [0, 356], rx: 15, ry: 13, rot: 0.1, tilt: [0.006, 0.016], und: 0.15, elev: 1.2 },
        pins: [[0, 352], [-6, 360], [6, 364]],
        bunkers: [[-20, 350, 4, 6, 0, 1.2], [22, 360, 4, 6, 0, 1.2], [18, 230, 7, 4.5, 0.2, 1.1]],
        path: [[22, 8], [30, 180], [26, 350]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 3, trend: 6 }
      },
      {
        name: 'Longleaf', par: 5, blurb: 'A long downhill dogleg left. Draw the drive round the corner and the green is in reach.', seed: 8102, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [2, 130, 16], [0, 230, 16], [-30, 320, 15], [-76, 400, 14], [-96, 452, 12], [-100, 470, 11]],
        green: { c: [-102, 488], rx: 15, ry: 13, rot: -0.3, tilt: [-0.01, 0.012], und: 0.15, elev: 0.8 },
        pins: [[-100, 491], [-108, 484], [-95, 496]],
        bunkers: [[-83, 484, 4, 6, 0, 1.2], [-104, 470, 6, 3, 0, 1.2], [-28, 250, 7, 5, 0.4, 1.1]],
        water: { shapes: [[-122, 440, 10, 30, 0.3]], depth: 1.2 },
        path: [[24, 8], [30, 200], [-10, 380], [-70, 470]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 4, trend: -8 }
      },
      {
        name: 'Pine Straw', par: 4, blurb: 'Short and sharp: a wedge in to a tiny, two-tier green on a shelf.', seed: 8103, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [0, 110, 15], [6, 220, 13], [8, 270, 13], [8, 290, 12]],
        green: { c: [8, 302], rx: 12, ry: 12, rot: 0, tilt: [0.014, 0.016], und: 0.2, elev: 2.2 },
        pins: [[8, 306], [3, 298], [13, 308]],
        bunkers: [[-9, 304, 4, 6, 0, 1.2], [24, 296, 4, 6, 0, 1.2], [10, 320, 6, 3, 0, 1.2], [-12, 220, 6, 4, 0, 1.1], [24, 200, 6, 4, 0, 1.8]],
        path: [[-20, 8], [-24, 160], [-16, 290]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 4, trend: 0 }
      },
      {
        name: 'Mockingbird', par: 3, blurb: 'Long par 3 from an elevated tee. Bunkers left and right, the green runs away from you.', seed: 8104, theme: 'pines', tee: [0, 0, 0], teeElev: 9, fairStart: 156,
        route: [[0, 8, 8], [0, 24, 8], [0, 158, 8], [0, 170, 9]],
        green: { c: [0, 184], rx: 15, ry: 13, rot: 0.2, tilt: [0.008, -0.014], und: 0.16, elev: 0.6 },
        pins: [[0, 186], [-7, 180], [6, 191]],
        bunkers: [[-20, 182, 4, 6, 0, 1.2], [20, 186, 4, 6, 0, 1.2], [0, 166, 7, 3, 0, 1.2]],
        path: [[18, 8], [26, 180]],
        trees: { n: 200, lines: 2, mix: { pine: 0.9, oak: 0.1 }, keep: [[0, 184, 26]], rows: [] },
        ob: 48,
        elev: { a: 4, trend: 0 }
      },
      {
        name: 'Red Clay', par: 4, blurb: 'Dogleg right over a ridge. The green slopes left to right, toward the bunker.', seed: 8105, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [0, 130, 16], [2, 230, 15], [34, 300, 13], [70, 336, 12], [84, 346, 11]],
        green: { c: [98, 356], rx: 14, ry: 13, rot: 0.6, tilt: [0.016, 0.008], und: 0.18, elev: 1 },
        pins: [[100, 358], [92, 352], [106, 362]],
        bunkers: [[117, 350, 4, 6, 0, 1.2], [102, 374, 6, 3, 0, 1.2], [24, 238, 8, 5, -0.3, 1.1], [30, 260, 6, 4, -0.3, 1.1]],
        path: [[-22, 8], [-26, 200], [20, 330], [80, 380]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 5, trend: 3 }
      },
      {
        name: 'Honeysuckle', par: 3, blurb: 'Over the pond to a wide, shallow green. Short is wet.', seed: 8106, theme: 'pines', tee: [0, 0, 0], teeElev: 6, fairStart: 134,
        route: [[0, 8, 8], [0, 24, 8], [0, 128, 8], [0, 140, 9]],
        green: { c: [0, 152], rx: 17, ry: 11, rot: 0, tilt: [0.01, 0.012], und: 0.16, elev: 0.6 },
        pins: [[2, 154], [-9, 149], [10, 156]],
        bunkers: [[0, 168, 8, 3, 0, 1.2], [22, 152, 4, 6, 0, 1.2]],
        water: { shapes: [[0, 96, 30, 26, 0], [-26, 136, 12, 14, 0.3]], depth: 1.4 },
        path: [[22, 8], [36, 150]],
        trees: { n: 180, lines: 2, mix: { pine: 0.9, oak: 0.1 }, keep: [[0, 152, 26]], rows: [] },
        ob: 48,
        elev: { a: 4, trend: 0 }
      },
      {
        name: 'Sweetgum', par: 4, blurb: 'A narrow chute of pines off the tee, then uphill to a green ringed with sand.', seed: 8107, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 9], [0, 110, 12], [-2, 230, 13], [0, 320, 12], [0, 338, 11]],
        green: { c: [0, 354], rx: 13, ry: 12, rot: 0, tilt: [0.01, 0.013], und: 0.15, elev: 2 },
        pins: [[0, 357], [-5, 350], [5, 361]],
        bunkers: [[-18, 350, 4, 6, 0, 1.2], [18, 350, 4, 6, 0, 1.2], [-10, 370, 5, 3, 0.4, 1.2], [10, 370, 5, 3, -0.4, 1.2], [0, 336, 6, 3, 0, 1.2]],
        path: [[20, 8], [24, 200], [22, 350]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 3, trend: 7 }
      },
      {
        name: 'Tall Timber', par: 5, blurb: 'Uphill all the way. Two good ones leave a blind pitch to a green in a bowl.', seed: 8108, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [0, 140, 16], [6, 260, 15], [4, 380, 14], [-8, 460, 12], [-10, 488, 11]],
        green: { c: [-10, 504], rx: 15, ry: 14, rot: 0, tilt: [-0.01, 0.014], und: 0.2, elev: 0.4 },
        pins: [[-10, 507], [-17, 500], [-3, 510]],
        bunkers: [[-30, 496, 4, 6, 0, 1.2], [8, 494, 4, 6, 0, 1.2], [-20, 280, 9, 5, 0.1, 1.8]],
        path: [[22, 8], [30, 260], [16, 490]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 4, trend: 10 }
      },
      {
        name: 'Clubhouse Hill', par: 4, blurb: 'Downhill, then back up to a green on the hill below the clubhouse. Do not leave it short.', seed: 8109, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [0, 140, 16], [-8, 250, 15], [-10, 330, 13], [-8, 350, 12]],
        green: { c: [-8, 366], rx: 15, ry: 13, rot: 0.1, tilt: [0.008, 0.022], und: 0.18, elev: 2.4 },
        pins: [[-8, 362], [-14, 368], [-2, 372]],
        bunkers: [[-28, 360, 4, 6, 0, 1.2], [-8, 348, 7, 3, 0, 1.2], [12, 240, 7, 4.5, 0, 1.1]],
        path: [[22, 8], [26, 200], [14, 360]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 5, trend: -2 }
      },
      {
        name: 'Sycamore', par: 4, blurb: 'A downhill drive into a valley, then uphill to a big green that breaks left.', seed: 8201, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [0, 140, 17], [4, 260, 16], [2, 350, 13], [0, 370, 12]],
        green: { c: [0, 386], rx: 16, ry: 13, rot: -0.1, tilt: [-0.016, 0.012], und: 0.18, elev: 1.4 },
        pins: [[2, 389], [-8, 383], [8, 393]],
        bunkers: [[21, 386, 4, 6, 0, 1.2], [-6, 369, 6, 3, 0, 1.2], [-22, 250, 8, 5, 0, 1.8]],
        path: [[22, 8], [28, 220], [22, 380]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 5, trend: 2 }
      },
      {
        name: 'Possum Trot', par: 4, blurb: 'Straight away, but the green tilts hard right to left toward the slope.', seed: 8202, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [0, 130, 15], [4, 240, 15], [4, 320, 13], [4, 336, 12]],
        green: { c: [4, 352], rx: 14, ry: 13, rot: 0, tilt: [-0.02, 0.008], und: 0.16, elev: 1.1 },
        pins: [[6, 354], [-2, 349], [10, 357]],
        bunkers: [[23, 348, 4, 6, 0, 1.2], [22, 236, 7, 4.5, 0, 1.1]],
        path: [[-22, 8], [-26, 200], [-18, 340]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 4, trend: 0 }
      },
      {
        name: 'Spring Branch', par: 3, blurb: 'Over the creek to a shallow green. Bunker behind, creek in front. Take dead aim.', seed: 8203, theme: 'pines', tee: [0, 0, 0], teeElev: 5, fairStart: 132,
        route: [[0, 8, 8], [0, 24, 8], [-6, 128, 8], [-6, 136, 9]],
        green: { c: [-6, 146], rx: 18, ry: 9, rot: 0.08, tilt: [0.008, 0.01], und: 0.12, elev: 0.7 },
        pins: [[-4, 147], [-15, 145], [6, 148]],
        bunkers: [[-10, 160, 8, 3, 0, 1.2], [6, 159, 5, 3, 0, 1.2]],
        water: { shapes: [[-4, 124, 40, 7, 0.08]], depth: 1.3 },
        path: [[22, 8], [38, 150]],
        trees: { n: 180, lines: 2, mix: { pine: 0.9, oak: 0.1 }, keep: [[-6, 146, 28]], rows: [] },
        ob: 48,
        elev: { a: 4, trend: 0 }
      },
      {
        name: 'Whippoorwill', par: 5, blurb: 'Dogleg left along a creek. Cut the corner, then go for it over the water — or lay up.', seed: 8204, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [0, 140, 15], [-14, 240, 15], [-60, 300, 14], [-110, 330, 13], [-150, 352, 11]],
        green: { c: [-166, 372], rx: 15, ry: 12, rot: -0.4, tilt: [-0.014, 0.012], und: 0.18, elev: 0.8 },
        pins: [[-166, 375], [-174, 368], [-158, 378]],
        bunkers: [[-172, 388, 8, 3, 0, 1.2], [-148, 376, 4, 6, 0, 1.2]],
        water: { shapes: [[-40, 220, 9, 55, 0.6], [-150, 338, 9, 18, 1.3], [-190, 350, 8, 12, 0.2]], depth: 1.3 },
        path: [[22, 8], [24, 220], [-60, 330], [-140, 400]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 3, trend: -3 }
      },
      {
        name: 'Cardinal', par: 4, blurb: 'A blind drive over the crest, then a short iron to a green framed by pines.', seed: 8205, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [0, 130, 15], [10, 230, 15], [14, 310, 13], [14, 326, 12]],
        green: { c: [14, 342], rx: 14, ry: 12, rot: 0.2, tilt: [0.012, 0.014], und: 0.18, elev: 1.2 },
        pins: [[15, 345], [8, 339], [20, 348]],
        bunkers: [[-7, 342, 4, 6, 0, 1.2], [34, 350, 4, 6, 0, 1.2], [-8, 230, 7, 4.5, 0, 1.1]],
        path: [[-22, 8], [-20, 200], [-4, 330]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 6, trend: 1 }
      },
      {
        name: 'Mill Pond', par: 5, blurb: 'A reachable par 5 — if you carry the mill pond in front of the green.', seed: 8206, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 10], [2, 140, 16], [8, 260, 16], [6, 360, 14], [2, 420, 12], [0, 440, 11]],
        green: { c: [0, 470], rx: 15, ry: 12, rot: 0, tilt: [0.012, 0.012], und: 0.18, elev: 0.8 },
        pins: [[0, 473], [-7, 466], [6, 476]],
        bunkers: [[-19, 474, 4, 6, 0, 1.2], [0, 486, 8, 3, 0, 1.2], [-22, 270, 8, 5, 0, 1.1]],
        water: { shapes: [[2, 436, 30, 14, 0], [30, 470, 9, 20, 0.2]], depth: 1.4 },
        path: [[-22, 8], [-28, 260], [-34, 460]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 4, trend: 0 }
      },
      {
        name: 'Fern Glen', par: 3, blurb: 'Over the pond to a green that slopes toward the water. Above the hole is trouble.', seed: 8207, theme: 'pines', tee: [0, 0, 0], teeElev: 4, fairStart: 156,
        route: [[0, 8, 8], [0, 24, 8], [4, 150, 8], [4, 160, 9]],
        green: { c: [6, 172], rx: 15, ry: 12, rot: -0.2, tilt: [-0.016, -0.008], und: 0.16, elev: 0.6 },
        pins: [[8, 174], [-2, 169], [14, 178]],
        bunkers: [[26, 174, 4, 6, 0, 1.2], [16, 188, 6, 3, 0, 1.2]],
        water: { shapes: [[-4, 112, 26, 36, 0.15], [-22, 168, 9, 18, 0.1]], depth: 1.4 },
        path: [[22, 8], [36, 170]],
        trees: { n: 180, lines: 2, mix: { pine: 0.9, oak: 0.1 }, keep: [[6, 172, 26]], rows: [] },
        ob: 48,
        elev: { a: 4, trend: 0 }
      },
      {
        name: 'Hickory Ridge', par: 4, blurb: 'A tight drive down the ridge, then a short iron to a green that falls away.', seed: 8208, theme: 'pines', tee: [0, 0, 0], teeElev: 3,
        route: [[0, 16, 9], [0, 120, 12], [6, 220, 13], [10, 300, 12], [10, 318, 11]],
        green: { c: [10, 334], rx: 13, ry: 12, rot: 0, tilt: [0.008, -0.014], und: 0.16, elev: 0.8 },
        pins: [[11, 336], [5, 331], [15, 340]],
        bunkers: [[-10, 332, 4, 6, 0, 1.2], [30, 338, 4, 6, 0, 1.2]],
        path: [[-20, 8], [-18, 200], [-6, 320]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 4, trend: -4 }
      },
      {
        name: 'Homeward', par: 4, blurb: 'The finish: a tight chute of pines, a slight dogleg right, and uphill to the last green.', seed: 8209, theme: 'pines', tee: [0, 0, 0], teeElev: 6,
        route: [[0, 16, 9], [0, 120, 13], [2, 230, 14], [16, 320, 13], [24, 356, 12], [26, 370, 11]],
        green: { c: [26, 386], rx: 15, ry: 13, rot: 0.1, tilt: [0.006, 0.02], und: 0.18, elev: 1.6 },
        pins: [[26, 383], [20, 390], [32, 392]],
        bunkers: [[6, 380, 4, 6, 0, 1.2], [42, 370, 5, 3, 0.4, 1.2], [-16, 236, 8, 5, 0.2, 1.8]],
        path: [[-20, 8], [-22, 220], [4, 380]],
        trees: { n: 380, lines: 3, mix: { pine: 0.9, oak: 0.1 }, keep: [], rows: [] },
        ob: 48,
        elev: { a: 4, trend: 8 }
      }
    ]
  };
  // full-swing courses (round 13). 'main' = the original 3-hole slice: rooms and saved matches from rounds 1-12 keep playing it exactly.
  var MCOURSES = {
    main: { key: 'main', name: 'Resaca Ranch', short: 'RESACA RANCH', holes: [0, 1, 2], legacy: true },
    resaca: { key: 'resaca', name: 'Resaca Ranch', short: 'RESACA RANCH', holes: [0, 1, 2, 3, 4, 5, 6, 7, 8], level: 'Ranch', blurb: 'Old river bends, mesquite and palms in the Rio Grande Valley. Water in play, trees close by.' },
    padre: { key: 'padre', name: 'Padre Dunes', short: 'PADRE DUNES', holes: [9, 10, 11, 12, 13, 14, 15, 16, 17], level: 'Links', blurb: 'Coastal links by the Gulf: dunes, sea grass, firm fast turf, pot bunkers and the wind.' },
    ranch18: { key: 'ranch18', name: 'Ranch & Dunes 18', short: 'FULL 18', holes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], level: 'Both', blurb: 'Resaca Ranch out, Padre Dunes home: all eighteen.' },
    // Dec 8 2026: two more nines (holes 18-26 and 27-35)
    mesa: { key: 'mesa', name: 'Mesa Roja', short: 'MESA ROJA', holes: [18, 19, 20, 21, 22, 23, 24, 25, 26], level: 'Canyon', blurb: 'Red rock canyon country: tees on top of the mesas, dry washes, and firm fairways that run forever.' },
    bluffs: { key: 'bluffs', name: 'Bluebonnet Bluffs', short: 'BLUEBONNET BLUFFS', holes: [27, 28, 29, 30, 31, 32, 33, 34, 35], level: 'Hills', blurb: 'Hill Country: a clear river, limestone bluffs, big live oaks and bluebonnets in the long grass.' },
    west18: { key: 'west18', name: 'Mesa & Bluffs 18', short: 'MESA & BLUFFS 18', holes: [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35], level: 'Both', blurb: 'Mesa Roja out, Bluebonnet Bluffs home: all eighteen.' },
    // Dec 8 2026: Piedra Alta (holes 36-44), an original quarry course inspired by Hill Country resort golf
    piedra: { key: 'piedra', name: 'Piedra Alta', short: 'PIEDRA ALTA', holes: [36, 37, 38, 39, 40, 41, 42, 43, 44], level: 'Quarry', blurb: 'An old limestone quarry in the Hill Country: big drops from high tees, short risk-reward holes, roller coasters on the skyline.' },
    // Dec 8 2026: Arroyo Seco (holes 45-53), an original desert target course where the buttes on the corners make you shape shots
    arroyo: { key: 'arroyo', name: 'Arroyo Seco', short: 'ARROYO SECO', holes: [45, 46, 47, 48, 49, 50, 51, 52, 53], level: 'Target', blurb: 'Desert target golf: fairway islands, dry washes and a creek, and buttes on the corners. Hooks and slices required.' },
    // Dec 16 2026 (Steve: "Build me a few more courses more difficult"): two harder nines and the two as a championship 18
    laguna: { key: 'laguna', name: 'Laguna Madre', short: 'LAGUNA MADRE', holes: [54, 55, 56, 57, 58, 59, 60, 61, 62], level: 'Hard', blurb: 'Bay-marsh links: carries over tidal water, an island green, small pot-bunkered greens and the wind off the bay.' },
    diablo: { key: 'diablo', name: 'Diablo Ridge', short: 'DIABLO RIDGE', holes: [63, 64, 65, 66, 67, 68, 69, 70, 71], level: 'Hard', blurb: 'Hill Country ridge golf: tight live-oak corridors, the river twice, limestone bluffs on the corners and small raised greens.' },
    champ18: { key: 'champ18', name: 'Championship 18', short: 'CHAMPIONSHIP 18', holes: [54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71], level: 'Hardest', blurb: 'Laguna Madre out, Diablo Ridge home: the toughest eighteen in the game.' },
    // Dec 18 2026 (Steve: a tall-pine championship look): an original East Texas pine-forest parkland eighteen
    piney: { key: 'piney', name: 'Piney Woods', short: 'PINEY WOODS', holes: [72, 73, 74, 75, 76, 77, 78, 79, 80], level: 'Medium', blurb: 'Tall pine corridors, pine straw, azaleas and big tilted greens on rolling East Texas ground.' },
    thicket: { key: 'thicket', name: 'Big Thicket', short: 'BIG THICKET', holes: [81, 82, 83, 84, 85, 86, 87, 88, 89], level: 'Medium', blurb: 'Creeks and ponds through the pines: a par 3 over the creek, a par 5 round it, a mill pond to carry.' },
    pines18: { key: 'pines18', name: 'Piney Woods 18', short: 'PINEY WOODS 18', holes: [72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89], level: 'Medium', blurb: 'Piney Woods out, Big Thicket home: championship golf in the pines.' }
  };
  function mcourseKey(c) { return Object.prototype.hasOwnProperty.call(MCOURSES, c) ? c : null; }
  // what to call a lie on this hole: off the grass on a desert hole it is desert, not deep rough (it plays the same)
  function lieName(H, lie) { return H && H.def && H.def.theme === 'desert' && lie === 'deep' ? 'Desert' : H && H.def && H.def.theme === 'pines' && lie === 'deep' ? 'Pine straw' : LIES[lie] ? LIES[lie].name : lie; }

  // ------------------------------------------------------------------ the PUTTING COURSES (round 11): two nine-hole venue-style courses side by side, together an 18.
  // FAMOUS NINE (holes 0-8): famous holes' signatures turned into putting puzzles — the GENTLER course (soft wrinkles, most slopes help).
  // CLASSIC GREENS (holes 9-17): one golf-architecture template green per hole — the HARDER course (strong contouring, tricky cups).
  // A hole = a fairway ribbon (lanes: route + pads, polylines [x, y, half-width]) onto a contoured green (areas: ellipses [cx, cy, rx, ry, rot]),
  // edged all round by a low turf "wrinkle" (a soft hill bankH high over bankW, like a bowling bumper) topped by low stone edging that turns
  // a hard putt back. zones [cx, cy, rx, ry, rot, f] scale the wrinkle by f (f < 0.5 = a low lip, the only way a ball can leave a hole: into
  // hazard water; f > 1 = a real bank to ride). green (+ greens) = the checker-mown putting surface; the rest of the play surface is fairway
  // (a touch slower). water: hazard shapes, or deco: true = scenery beyond the edging. bunkers: sand bowls. rough: slow patches. road: a fast
  // hard strip (polylines, also listed in pads). posts: solid round obstacles [x, y, r]. marker: a sighting pole [x, y] (scenery only).
  // teeAt: point the tee mat faces (default route[1]). hf: contours, summed:
  //   ['bump', x, y, r, h] | ['ramp', y0, y1, h0, h1] | ['tilt', ax, ay] | ['ridge', x0, y0, x1, y1, w, h] (h < 0 = a swale) |
  //   ['volcano', x, y, r, h, top] | ['step', x0, y0, x1, y1, h] (rises 0 -> h from p0 to p1) | ['plat', x, y, rx, ry, rot, h, edge] (a raised tier)
  // Metres; tee mat at (route[0].x, 0), +y toward the hole.
  var PUTT = {
    name: 'Putting Course', place: 'Two nine-hole putting courses side by side',
    holes: [
      // ---------------- FAMOUS NINE (gentler)
      { name: 'The Island', par: 3, seed: 901, modelledOn: { course: 'TPC Sawgrass', hole: 17 }, blurb: 'An island green. Hold the causeway: the water all round costs a stroke.',
        route: [[0, 0.2, 1.5], [0, 6, 1.7], [0, 8.6, 1.1]], pads: [[[0, 8.2, 0.62], [0, 12.6, 0.62]]], areas: [[0, 15.4, 3.0, 2.6, 0]],
        zones: [[0, 13.8, 4.6, 6.0, 0, 0.1]], water: { shapes: [[0, 13.4, 6.8, 7.4, 0]] },
        green: { c: [0, 15.4], rx: 3.0, ry: 2.6, rot: 0 }, pins: [[0.7, 16.1], [-1.2, 15.0], [1.1, 14.5]],
        bunkers: [[2.0, 13.8, 0.42, 0.36, 0.4]], hf: [['ramp', 0, 8.5, 0.18, 0], ['bump', 0.2, 15.6, 2.0, 0.07]] },
      { name: 'Golden Bell', par: 2, seed: 902, modelledOn: { course: 'Augusta National', hole: 12 }, bankH: 0.2, bankW: 1.0, blurb: 'Over the hump-backed bridge to a wide, shallow green. Pace, not line.',
        route: [[0, 0.2, 1.3], [0, 4.2, 1.2], [0, 5.8, 0.7]], pads: [[[0, 5.4, 0.6], [0, 8.1, 0.6]]], areas: [[0.2, 9.7, 3.2, 1.45, -0.18]],
        zones: [[0.6, 11.5, 4.4, 1.0, -0.18, 1.5]], water: { shapes: [[0, 6.8, 7, 0.6, -0.06]], deco: true },
        green: { c: [0.2, 9.7], rx: 3.1, ry: 1.35, rot: -0.18 }, pins: [[1.8, 9.25], [-1.9, 10.3], [0.3, 9.8]],
        bunkers: [[1.2, 8.55, 0.55, 0.26, -0.18], [-1.2, 10.85, 0.6, 0.24, -0.18], [2.3, 10.35, 0.4, 0.22, -0.18]],
        hf: [['ridge', -1, 6.8, 1, 6.8, 0.6, 0.1], ['step', 0, 8.4, 0, 11, 0.12]] },
      { name: 'The Cliff', par: 2, seed: 903, modelledOn: { course: 'Pebble Beach', hole: 7 }, blurb: 'Straight downhill to a green out on the point. Barely touch it.',
        route: [[0, 0.2, 1.2], [0, 3.5, 1.1], [0.4, 7.5, 1.3], [0.6, 9.6, 1.0]], areas: [[0.7, 12.2, 2.3, 2.1, 0]],
        zones: [[0.7, 14.9, 3.2, 1.2, 0, 1.6]], water: { shapes: [[6.6, 11.5, 3.2, 7, 0.1], [0.8, 18.8, 7, 2.4, 0]], deco: true },
        green: { c: [0.7, 12.2], rx: 2.2, ry: 2.0, rot: 0 }, pins: [[0.7, 12.5], [-0.4, 11.8], [1.5, 12.9]],
        bunkers: [[-1.3, 13.1, 0.42, 0.38, 0], [2.3, 11.1, 0.36, 0.32, 0], [0.9, 14.1, 0.5, 0.25, 0]],
        hf: [['ramp', 2.5, 8.6, 0.6, 0], ['bump', 0.7, 12.3, 1.6, -0.08]] },
      { name: 'The Road', par: 3, seed: 904, modelledOn: { course: 'St Andrews Old Course', hole: 17 }, blurb: 'Ride the big bank round the corner to a shallow green. Too firm and you are on the road.',
        route: [[0, 0.2, 1.2], [0, 8.5, 1.25], [2.6, 12.6, 1.15], [7.0, 14.6, 1.0], [9.4, 15.2, 0.95]], pads: [[[12.5, 12.9, 0.45], [13.3, 18.6, 0.45]]], areas: [[10.7, 15.6, 2.7, 1.5, 1.35]],
        road: [[[12.5, 12.9, 0.45], [13.3, 18.6, 0.45]]], zones: [[-1.0, 11.8, 2.0, 2.6, 0.6, 2.1], [14.0, 15.7, 0.9, 4.2, 0.1, 1.7]],
        green: { c: [10.6, 15.6], rx: 2.5, ry: 1.0, rot: 1.35 }, pins: [[10.6, 15.6], [10.5, 14.5], [10.55, 16.55]],
        bunkers: [[9.45, 16.85, 0.42, 0.4, 0]], hf: [['bump', 1.0, 4.5, 1.5, 0.08], ['step', 9.6, 16.6, 11.8, 15.0, 0.1]] },
      { name: 'The Stamp', par: 2, seed: 905, modelledOn: { course: 'Royal Troon', hole: 8 }, blurb: 'A tiny green cut into a sidehill. Start it high on the right and let it fall.',
        route: [[0, 0.2, 1.1], [0, 5, 1.05], [0.2, 8.5, 0.9]], areas: [[0.2, 10.9, 1.25, 1.7, 0]],
        green: { c: [0.2, 10.9], rx: 1.15, ry: 1.6, rot: 0 }, pins: [[0.2, 11.3], [0.1, 10.5], [0.35, 11.8]],
        bunkers: [[-0.7, 8.3, 0.4, 0.6, 0], [0.75, 8.8, 0.36, 0.3, 0], [-1.15, 10.6, 0.35, 0.7, 0], [1.45, 11.3, 0.32, 0.6, 0]],
        hf: [['ridge', 1.3, 1, 1.3, 8, 1.0, 0.18], ['plat', 0.2, 10.9, 1.1, 1.5, 0, 0.1, 0.5]] },
      { name: 'The Inlet', par: 3, seed: 906, modelledOn: { course: 'Cypress Point', hole: 16 }, blurb: 'Go bold along the narrow neck by the water, or take the long way round on the left.',
        route: [[0, 0.2, 1.2], [-2.6, 4, 1.25], [-4.4, 9, 1.2], [-3.4, 13.2, 1.1], [-0.6, 15.8, 1.05]], pads: [[[0.4, 0.8, 0.55], [1.6, 7, 0.45], [2.4, 13.6, 0.42]]], areas: [[2.6, 16.6, 2.4, 2.0, 0.15]],
        teeAt: [0.1, 6], zones: [[2.85, 7.6, 1.25, 5.6, -0.155, 0.1]], water: { shapes: [[4.7, 7.4, 2.9, 6.9, -0.12]] },
        green: { c: [2.6, 16.6], rx: 2.3, ry: 1.9, rot: 0.15 }, pins: [[2.9, 16.9], [2.0, 16.3], [3.4, 16.0]],
        bunkers: [[4.5, 17.5, 0.4, 0.36, 0.2]], hf: [['bump', 2.2, 17.2, 1.5, 0.06]] },
      { name: 'Azalea Bend', par: 3, seed: 907, modelledOn: { course: 'Augusta National', hole: 13 }, azalea: true, blurb: 'A long sweep left round the creek. The slope helps you round: trust it.',
        route: [[0, 0.2, 1.2], [0.4, 6, 1.3], [-1.2, 11.5, 1.3], [-5, 15.4, 1.2], [-9, 17, 1.1]], areas: [[-11.6, 17.6, 2.5, 2.0, 0.25]],
        zones: [[2.4, 12.6, 1.8, 3.6, -0.6, 1.6]], water: { shapes: [[-6.4, 8.6, 2.0, 4.4, 0.5]], deco: true },
        green: { c: [-11.6, 17.6], rx: 2.4, ry: 1.9, rot: 0.25 }, pins: [[-12.3, 18.3], [-10.8, 17.2], [-11.6, 17.3]],
        bunkers: [[-12.6, 19.75, 0.9, 0.28, 0.25]], hf: [['tilt', 0.012, 0], ['ridge', -1.5, 4, -6, 14.5, 1.6, -0.12], ['bump', -12.4, 18.4, 1.1, 0.1]] },
      { name: 'The Stadium', par: 2, seed: 908, modelledOn: { course: 'TPC Scottsdale', hole: 16 }, stadium: true, blurb: 'Into the arena. The wall under the stands is a bank: use it.',
        route: [[0, 0.2, 1.2], [0, 5.6, 1.1]], areas: [[0, 10.4, 3.6, 3.4, 0]], zones: [[0, 10.8, 4.9, 4.7, 0, 1.9]],
        green: { c: [0, 10.4], rx: 3.4, ry: 3.2, rot: 0 }, pins: [[0.2, 10.2], [-1.3, 11.2], [1.0, 12.1]],
        bunkers: [[-2.3, 8.6, 0.45, 0.36, 0.5], [2.4, 8.5, 0.42, 0.34, -0.5]], hf: [['bump', 0, 10.4, 3.0, -0.14], ['plat', 1.0, 12.1, 1.2, 0.9, 0, 0.1, 0.5]] },
      { name: 'The Shoreline', par: 3, seed: 909, modelledOn: { course: 'Pebble Beach', hole: 18 }, blurb: 'The long finish round the bay. Mind the tree; the wrinkle on the shore side saves you.',
        route: [[0, 0.2, 1.2], [-0.4, 6, 1.3], [-2.4, 12, 1.35], [-5.6, 17, 1.25], [-9.6, 20.2, 1.15]], areas: [[-12.4, 21.4, 2.4, 1.9, 0.4]],
        water: { shapes: [[-8.4, 9.5, 2.6, 7.5, -0.45], [-16.2, 17.4, 2.6, 2.2, 0.4]], deco: true },
        green: { c: [-12.4, 21.4], rx: 2.3, ry: 1.8, rot: 0.4 }, pins: [[-12.6, 21.6], [-11.6, 21.0], [-13.4, 21.9]],
        posts: [[-0.6, 9.4, 0.22]], bunkers: [[-13.0, 19.9, 0.9, 0.28, 0.4], [-11.2, 22.9, 0.45, 0.35, 0.4]], hf: [['tilt', 0.008, 0], ['bump', -12.9, 22.0, 1.0, 0.06]] },
      // ---------------- CLASSIC GREENS (harder)
      { name: 'Redan', par: 2, seed: 911, template: 'Redan', blurb: 'The green falls away from front right to back left. Aim right and let the slope bring it round.',
        route: [[0, 0.2, 1.2], [0.3, 5.5, 1.15], [1.0, 9.5, 1.1]], areas: [[0.5, 13.5, 3.4, 2.2, -0.6]],
        green: { c: [0.5, 13.5], rx: 3.3, ry: 2.1, rot: -0.6 }, pins: [[-1.4, 14.7], [0.6, 13.5], [2.1, 12.4]],
        bunkers: [[-1.5, 13.0, 0.7, 0.35, -0.6]], hf: [['step', -2.3, 15.5, 3.1, 11.7, 0.5]] },
      { name: 'Biarritz', par: 2, seed: 912, template: 'Biarritz', blurb: 'A long green with a deep swale across the middle. Too soft and it stays down there.',
        route: [[0, 0.2, 1.15], [0, 6.5, 1.1]], areas: [[0, 12.6, 2.6, 6.2, 0]],
        green: { c: [0, 12.6], rx: 2.5, ry: 6.0, rot: 0 }, pins: [[0.4, 9.6], [-0.5, 15.8], [0.6, 17.2]],
        bunkers: [[-2.3, 10.2, 0.35, 0.9, 0], [2.3, 15.4, 0.35, 0.9, 0]], hf: [['ridge', -3, 12.6, 3, 12.6, 0.75, -0.32]] },
      { name: 'Punchbowl', par: 2, seed: 913, template: 'Punchbowl', blurb: 'The cup sits in a hollow and everything feeds in. Just get it over the rim.',
        route: [[0, 0.2, 1.15], [0, 8, 1.2]], areas: [[0, 13.8, 3.5, 3.3, 0]],
        green: { c: [0, 13.8], rx: 3.4, ry: 3.2, rot: 0 }, pins: [[0, 14.0], [1.0, 14.6], [-0.9, 13.3]],
        bunkers: [[-2.5, 12.2, 0.42, 0.38, 0.4], [2.2, 15.6, 0.4, 0.36, -0.4]], hf: [['ridge', -2.6, 9.8, 2.6, 9.8, 0.7, 0.14], ['bump', 0, 14.0, 2.7, -0.42]] },
      { name: 'Volcano', par: 3, seed: 914, template: 'Volcano', blurb: 'The cup sits on top of a mound and everything sheds away. Firm enough to climb, soft enough to stay.',
        route: [[0, 0.2, 1.15], [0, 7, 1.2]], areas: [[0, 12.6, 3.2, 3.1, 0]],
        green: { c: [0, 12.6], rx: 3.1, ry: 3.0, rot: 0 }, pins: [[0, 12.8], [0.2, 13.0], [-0.2, 12.6]],
        bunkers: [[-2.3, 14.2, 0.45, 0.4, 0], [2.2, 11.3, 0.42, 0.38, 0]], hf: [['volcano', 0, 12.8, 2.4, 0.34, 0.75]] },
      { name: 'Double Plateau', par: 3, seed: 915, template: 'Double Plateau', blurb: 'Two raised tiers in an L with a valley between. Find the right tier.',
        route: [[0, 0.2, 1.15], [0, 5, 1.2], [0.4, 8, 1.2]], areas: [[-0.4, 12.6, 3.0, 2.2, 0], [2.2, 15.8, 2.0, 2.2, 0]],
        green: { c: [-0.4, 12.6], rx: 2.9, ry: 2.1, rot: 0 }, greens: [[2.2, 15.8, 1.9, 2.1, 0]], pins: [[-1.7, 12.4], [2.7, 16.5], [-1.2, 12.9]],
        bunkers: [[0.9, 15.8, 0.38, 0.5, 0]], hf: [['plat', -1.6, 12.4, 1.3, 1.2, 0, 0.26, 0.6], ['plat', 2.6, 16.4, 1.3, 1.2, 0, 0.26, 0.6]] },
      { name: 'Alps', par: 3, seed: 916, template: 'Alps', blurb: 'The cup hides behind the hill. Follow the marker pole and get it over the top.',
        route: [[0, 0.2, 1.2], [0, 6, 1.3], [0, 12, 1.3], [0.3, 14.8, 1.2]], areas: [[0.4, 17.2, 2.8, 2.4, 0]], marker: [3.4, 10.4],
        zones: [[0.4, 19.6, 3.4, 1.2, 0, 1.5]],
        green: { c: [0.4, 17.2], rx: 2.7, ry: 2.3, rot: 0 }, pins: [[0.3, 17.6], [-1.0, 16.8], [1.5, 17.9]],
        bunkers: [[-2.0, 18.6, 0.5, 0.4, 0.3], [2.4, 15.6, 0.4, 0.35, 0]], hf: [['ridge', -4, 10.4, 4, 10.4, 1.2, 0.55], ['bump', 0.4, 17.4, 2.4, -0.12]] },
      { name: 'Hogs Back', par: 3, seed: 917, template: 'Hogs Back', blurb: 'A spine runs down the middle and sheds both ways. Pick a side and feed it in.',
        route: [[0, 0.2, 1.2], [0, 6.5, 1.3]], areas: [[0, 13.4, 3.0, 4.8, 0]],
        green: { c: [0, 13.4], rx: 2.9, ry: 4.6, rot: 0 }, pins: [[1.4, 15.2], [-1.5, 12.4], [1.3, 11.0]],
        bunkers: [[-2.4, 16.4, 0.4, 0.6, 0]], hf: [['ridge', 0, 6.5, 0, 17.8, 0.9, 0.26]] },
      { name: 'Valley', par: 2, seed: 918, template: 'Valley', blurb: 'A deep hollow guards an upper tier. Too soft and it rolls back down.',
        route: [[0, 0.2, 1.15], [0, 5.5, 1.2]], areas: [[0, 10.4, 2.5, 3.4, 0], [0, 16.4, 3.0, 2.4, 0]],
        green: { c: [0, 16.4], rx: 2.9, ry: 2.2, rot: 0 }, pins: [[0.6, 16.8], [-1.2, 16.2], [0.9, 17.8]],
        bunkers: [[2.3, 17.4, 0.4, 0.4, 0]], hf: [['bump', 0, 10.6, 2.0, -0.34], ['plat', 0, 16.6, 3.2, 2.4, 0, 0.22, 1.2]] },
      { name: 'The Himalayas', par: 3, seed: 919, template: 'Himalayas', blurb: 'The finale: ninety feet over a rolling field of humps and hollows.',
        route: [[0, 0.2, 1.3], [0.6, 6, 1.5], [-1.0, 13, 1.6], [0.8, 20, 1.5], [0.4, 23.5, 1.4]], areas: [[0.2, 26.4, 3.2, 2.7, 0]],
        green: { c: [0.2, 26.4], rx: 3.1, ry: 2.6, rot: 0 }, pins: [[0.4, 26.6], [0.0, 26.3], [0.7, 27.0]],
        bunkers: [[-2.2, 24.6, 0.45, 0.4, 0.3]],
        hf: [['bump', 1.2, 4.2, 1.1, 0.386], ['bump', -0.8, 7.4, 1.2, 0.456], ['bump', 1.6, 9.8, 1.0, -0.316], ['bump', -1.6, 11.8, 1.3, 0.527], ['bump', 0.6, 13.8, 1.1, -0.351], ['bump', -0.2, 16.4, 1.4, 0.562],
          ['bump', 1.9, 18.2, 1.0, 0.351], ['bump', -1.4, 19.6, 1.1, -0.316], ['bump', 0.9, 21.6, 1.2, 0.421], ['bump', -1.7, 27.4, 1.0, 0.281], ['bump', 2.0, 25.4, 0.9, -0.12], ['volcano', 0.3, 26.6, 2.4, 0.2, 0.9]] },
      // ---------------- TEXAS NINE (round 13; original designs themed on South Texas and the Rio Grande Valley — no real course, brand or landmark names)
      { name: 'Resaca', par: 3, seed: 921, site: 'texas', flavour: 'An old river bend, cut off into a lake', blurb: 'Hug the outside of the bend; cut the corner and the resaca takes it.',
        route: [[0, 0.2, 1.2], [0.3, 6, 1.3], [2.6, 10.8, 1.25], [6.6, 13.2, 1.15]], areas: [[9.6, 13.2, 2.4, 2.0, 0.15]],
        zones: [[4.3, 7.3, 2.5, 3.9, -0.6, 0.1], [-0.9, 10.6, 1.8, 2.6, 0.5, 1.8]], water: { shapes: [[5.0, 6.6, 3.0, 4.6, -0.6]] },
        green: { c: [9.6, 13.2], rx: 2.4, ry: 2.0, rot: 0.15 }, pins: [[9.9, 13.4], [9.0, 12.8], [10.6, 13.7]],
        bunkers: [[11.2, 14.7, 0.45, 0.35, 0.2]], hf: [['bump', 9.8, 13.3, 1.6, 0.06], ['step', 8.0, 14.6, 11.4, 12.0, 0.16]] },
      { name: 'Mesquite Draw', par: 2, seed: 922, site: 'texas', flavour: 'A dry wash through the brush', blurb: 'Carry enough pace through the dry draw; a soft putt stays down in it.',
        route: [[0, 0.2, 1.2], [0, 8, 1.3]], areas: [[0.2, 11.6, 2.5, 2.1, 0]],
        green: { c: [0.2, 11.6], rx: 2.5, ry: 2.1, rot: 0 }, pins: [[0.4, 11.9], [-0.8, 11.2], [1.2, 12.3]], posts: [[-0.6, 3.0, 0.16]],
        hf: [['ridge', -3, 5.0, 3, 6.6, 0.7, -0.22], ['step', 0, 8.5, 0, 13.5, 0.14]] },
      { name: 'Caliche Road', par: 3, seed: 923, site: 'texas', flavour: 'A pale caliche ranch road', blurb: 'Stay on the pale crowned road and it runs and runs; the turf either side is slower.',
        route: [[0, 0.2, 1.3], [0.4, 7, 1.4], [-0.6, 13, 1.4], [-0.2, 15.5, 1.2]], pads: [[[0, 0.9, 0.35], [0.4, 7, 0.38], [-0.6, 13, 0.38], [-0.2, 15.6, 0.35]]], areas: [[0, 18.2, 2.4, 2.0, 0]],
        road: [[[0, 0.9, 0.35], [0.4, 7, 0.38], [-0.6, 13, 0.38], [-0.2, 15.6, 0.35]]],
        green: { c: [0, 18.2], rx: 2.4, ry: 2.0, rot: 0 }, pins: [[0.3, 18.4], [-0.9, 17.9], [0.8, 18.9]],
        bunkers: [[-1.9, 16.7, 0.42, 0.33, 0.3]], hf: [['ridge', 0, 0.6, 0.4, 7, 0.9, 0.06], ['ridge', 0.4, 7, -0.6, 13, 0.9, 0.06], ['ridge', -0.6, 13, -0.2, 15.6, 0.9, 0.06], ['volcano', 0.1, 18.3, 2.2, 0.16, 0.6]] },
      { name: 'Palm Grove', par: 2, seed: 924, site: 'texas', flavour: 'Royal palms planted in rows', blurb: 'Thread the palm trunks or play off them; the green is a gentle dish.',
        route: [[0, 0.2, 1.4], [0, 9, 1.6]], areas: [[0, 12.4, 2.6, 2.2, 0]], posts: [[-0.5, 3.6, 0.2], [0.7, 5.6, 0.2], [-0.3, 7.6, 0.2]],
        water: { shapes: [[5.4, 7, 1.6, 3.0, 0]], deco: true },
        green: { c: [0, 12.4], rx: 2.6, ry: 2.2, rot: 0 }, pins: [[0.3, 12.6], [-1.0, 12.0], [1.1, 13.1]], hf: [['volcano', 0.1, 12.5, 2.1, 0.15, 0.55]] },
      { name: 'The Rio', par: 3, seed: 925, site: 'texas', flavour: 'A river bank with a footbridge to the green', blurb: 'Run up the bank and over the footbridge; off the edge is the river.',
        route: [[0, 0.2, 1.2], [0.3, 6, 1.3], [0.6, 13.4, 1.2]], pads: [[[0.6, 13.2, 0.5], [-0.4, 19.4, 0.5]]], areas: [[-1.0, 21.8, 2.4, 2.0, 0.2]],
        road: [[[0.5, 14.6, 0.5], [-0.2, 18.4, 0.5]]],
        zones: [[-2.2, 7.4, 1.1, 7.2, 0.06, 0.1], [0.2, 16.5, 3.0, 1.7, 0.1, 0.1]], water: { shapes: [[-3.4, 7.6, 2.2, 8.2, 0.06], [0.5, 16.5, 5.4, 1.6, 0.1]] },
        green: { c: [-1.0, 21.8], rx: 2.4, ry: 2.0, rot: 0.2 }, pins: [[-1.2, 22.0], [-0.2, 21.4], [-2.0, 22.4]],
        bunkers: [[0.9, 22.9, 0.42, 0.34, 0.2]], hf: [['bump', -1.0, 22.0, 1.6, 0.06]] },
      { name: 'Citrus Row', par: 3, seed: 926, site: 'texas', flavour: 'Rows of citrus beds', blurb: 'Every row kicks the ball a little: start it left of the cup and let the rows bring it back.',
        route: [[0, 0.2, 1.3], [0, 14, 1.6]], areas: [[0, 17.4, 2.6, 2.1, 0]],
        green: { c: [0, 17.4], rx: 2.6, ry: 2.1, rot: 0 }, pins: [[0.4, 17.6], [-1.1, 17.0], [1.0, 18.2]],
        hf: [['ridge', -2.2, 3, 2.2, 4.6, 0.5, 0.18], ['ridge', -2.2, 6, 2.2, 7.6, 0.5, 0.18], ['ridge', -2.2, 9, 2.2, 10.6, 0.5, 0.18], ['ridge', -2.2, 12, 2.2, 13.6, 0.5, 0.18], ['volcano', 0.1, 17.5, 2.1, 0.14, 0.6]] },
      { name: 'Mission Steps', par: 3, seed: 927, site: 'texas', flavour: 'Stone-walled terraces below an old mission', blurb: 'Three terraces up to the green: too soft and it rolls back down a step.',
        route: [[0, 0.2, 1.3], [0, 10.5, 1.4]], areas: [[0, 14, 2.6, 2.2, 0]],
        green: { c: [0, 14], rx: 2.6, ry: 2.2, rot: 0 }, pins: [[0.3, 14.4], [-1.0, 13.8], [1.1, 14.9]],
        bunkers: [[2.0, 12.6, 0.4, 0.34, 0.4]], hf: [['step', 0, 3.4, 0, 4.4, 0.2], ['step', 0, 7.4, 0, 8.4, 0.2], ['step', 0, 10.8, 0, 11.8, 0.18], ['volcano', 0.1, 14.3, 2.0, 0.12, 0.6]] },
      { name: 'Gulf Breeze', par: 3, seed: 928, site: 'texas', flavour: 'Wind-blown dunes by the bay', blurb: 'Weave between the dunes or ride over them; the sand slows you down.',
        route: [[0, 0.2, 1.4], [0, 15, 1.8]], areas: [[0, 18.4, 2.6, 2.2, 0]],
        green: { c: [0, 18.4], rx: 2.6, ry: 2.2, rot: 0 }, pins: [[0.3, 18.6], [-1.0, 18.0], [1.1, 19.2]],
        bunkers: [[1.5, 4.6, 0.5, 0.34, 0.6], [-1.5, 8.2, 0.5, 0.34, 0.6], [1.3, 11.6, 0.45, 0.32, 0.6]],
        hf: [['ridge', -2.6, 3.4, -0.4, 4.8, 0.8, 0.22], ['ridge', 0.6, 6.4, 2.6, 7.8, 0.8, 0.2], ['ridge', -2.4, 9.4, -0.2, 10.8, 0.8, 0.24], ['ridge', 0.4, 12.6, 2.4, 14.0, 0.8, 0.2]] },
      { name: 'Big Sky', par: 3, seed: 929, site: 'texas', flavour: 'Open ranch land under a big sky', blurb: 'The long finale: big gentle rolls all the way to a broad shelf green.',
        route: [[0, 0.2, 1.4], [1.2, 7, 1.8], [-1.6, 13.5, 2.0], [1.0, 19.8, 1.9], [0.4, 22.6, 1.6]], areas: [[0.2, 25.6, 3.4, 2.8, 0]],
        green: { c: [0.2, 25.6], rx: 3.4, ry: 2.8, rot: 0 }, pins: [[0.5, 26.0], [-1.0, 25.2], [1.4, 26.6]],
        bunkers: [[-2.4, 23.6, 0.5, 0.4, 0.4]], hf: [['ramp', 1, 6, 0.5, 0], ['bump', -1.4, 10, 2.4, 0.22], ['bump', 1.8, 15.5, 2.4, 0.2], ['bump', -1.0, 20.3, 2.0, -0.16], ['plat', 0.2, 25.8, 3.2, 2.6, 0, 0.12, 1.0]] },
      // ---------------- PUTT PARK NINE (round 13; gentle, family, short: wide bowls, ramps and banked turns — still turf and slope only)
      { name: 'The Bowl', par: 2, seed: 931, site: 'park', bankW: 1.0, flavour: 'Putt Park: a wide bowl', blurb: 'A wide bowl: just get it rolling and it finds the bottom.',
        route: [[0, 0.2, 1.3], [0, 3.5, 1.4]], areas: [[0, 7.2, 3.0, 2.8, 0]],
        green: { c: [0, 7.2], rx: 3.0, ry: 2.8, rot: 0 }, pins: [[0, 7.4], [0.6, 7.9], [-0.5, 7.0]], hf: [['bump', 0, 7.4, 2.6, -0.32]] },
      { name: 'Ramp Up', par: 2, seed: 932, site: 'park', bankW: 1.0, flavour: 'Putt Park: up onto the top deck', blurb: 'Up the ramp onto the top deck; the back wall stops a firm one.',
        route: [[0, 0.2, 1.3], [0, 6, 1.3]], areas: [[0, 9.6, 2.6, 2.0, 0]], zones: [[0, 11.9, 3.4, 1.0, 0, 2.0]],
        green: { c: [0, 9.6], rx: 2.6, ry: 2.0, rot: 0 }, pins: [[0.3, 9.8], [-0.8, 9.4], [0.9, 10.3]], hf: [['step', 0, 4.0, 0, 6.6, 0.3]] },
      { name: 'Banked Turn', par: 2, seed: 933, site: 'park', bankW: 1.0, flavour: 'Putt Park: a big banked turn', blurb: 'Ride the banked turn: aim at the wall and let it bring the ball round.',
        route: [[0, 0.2, 1.4], [0, 5, 1.5], [1.4, 8, 1.4], [4.2, 9.0, 1.3]], areas: [[6.2, 9.0, 1.9, 1.7, 0]], zones: [[-0.7, 8.8, 2.0, 2.4, 0.5, 1.9]],
        green: { c: [6.2, 9.0], rx: 1.9, ry: 1.7, rot: 0 }, pins: [[6.4, 9.2], [5.6, 8.7], [6.9, 9.4]], hf: [['bump', 6.2, 9.1, 1.5, -0.06]] },
      { name: 'Figure Eight', par: 2, seed: 934, site: 'park', bankW: 1.0, flavour: 'Putt Park: two loops and a crossing', blurb: 'Two round loops with a mound in each: go either side of them and through the waist to the cup.',
        route: [[0, 0.2, 0.9], [0, 0.6, 0.9]], areas: [[0, 3.0, 2.9, 2.5, 0], [0, 5.6, 0.95, 0.9, 0], [0, 8.2, 2.9, 2.5, 0]], teeAt: [0, 3],
        green: { c: [0, 9.3], rx: 1.8, ry: 1.2, rot: 0 }, pins: [[0, 9.6], [0.6, 9.4], [-0.6, 9.5]], hf: [['bump', 0, 3.0, 1.05, 0.4], ['bump', 0, 7.9, 1.05, 0.4]] },
      { name: 'Spiral', par: 2, seed: 935, site: 'park', bankW: 1.0, flavour: 'Putt Park: round and round and down', blurb: 'Send it in along the rim and it spirals down the funnel to the cup.',
        route: [[0, 0.2, 1.2], [-0.8, 4, 1.2], [-2.4, 7.4, 1.0]], areas: [[0, 9.4, 3.0, 3.0, 0]], zones: [[0, 9.6, 4.3, 4.3, 0, 1.8]],
        green: { c: [0, 9.4], rx: 3.0, ry: 3.0, rot: 0 }, pins: [[0, 9.4], [0.3, 9.6], [-0.3, 9.3]], hf: [['bump', 0, 9.4, 2.6, -0.4]] },
      { name: 'Wedding Cake', par: 2, seed: 936, site: 'park', bankW: 1.0, flavour: 'Putt Park: three tiers', blurb: 'Three tiers stacked like a cake; the cup is on the top layer.',
        route: [[0, 0.2, 1.3], [0, 4.5, 1.4]], areas: [[0, 9.0, 3.2, 3.0, 0]],
        green: { c: [0, 9.0], rx: 3.2, ry: 3.0, rot: 0 }, pins: [[0, 9.2], [0.2, 9.4], [-0.2, 9.0]],
        hf: [['plat', 0, 9.2, 2.3, 2.1, 0, 0.08, 0.7], ['plat', 0, 9.2, 1.4, 1.3, 0, 0.08, 0.6], ['plat', 0, 9.2, 0.7, 0.7, 0, 0.07, 0.5]] }, // softened after the difficulty check (it was the hardest Putt Park hole)
      { name: 'Long Loop', par: 3, seed: 937, site: 'park', bankW: 1.0, flavour: 'Putt Park: all the way round', blurb: 'Up, round the big banked loop and back down to the green beside the tee.',
        route: [[0, 0.2, 1.15], [0, 3.4, 1.2], [1.1, 5.4, 1.2], [2.8, 6.0, 1.2], [4.5, 5.4, 1.2], [5.6, 3.4, 1.2], [5.6, 2.6, 1.15]], areas: [[5.6, 1.0, 1.7, 1.5, 0]], zones: [[2.8, 6.9, 3.6, 1.4, 0, 1.8]], frameAt: [2.8, 4.2],
        green: { c: [5.6, 1.0], rx: 1.7, ry: 1.5, rot: 0 }, pins: [[5.7, 0.8], [5.1, 1.2], [6.2, 1.1]] },
      { name: 'Half Pipe', par: 2, seed: 938, site: 'park', bankW: 1.0, flavour: 'Putt Park: a long half pipe', blurb: 'A long half pipe: let the walls swing the ball back to the middle.',
        route: [[0, 0.2, 1.6], [0, 10, 1.6]], areas: [[0, 12.6, 2.2, 1.8, 0]], zones: [[-2.5, 5, 1.0, 5.6, 0, 2.0], [2.5, 5, 1.0, 5.6, 0, 2.0]],
        green: { c: [0, 12.6], rx: 2.2, ry: 1.8, rot: 0 }, pins: [[0.2, 12.8], [-0.7, 12.4], [0.8, 13.1]], hf: [['ridge', 0, 0.5, 0, 10.4, 1.6, -0.2]] },
      { name: 'The Fork', par: 3, seed: 939, site: 'park', bankW: 1.0, flavour: 'Putt Park: two ways to the green', blurb: 'Two ways round: the long easy left or the humpy shortcut on the right.',
        route: [[0, 0.2, 1.3], [0, 3.0, 1.3], [-2.1, 6.2, 1.0], [-2.1, 9.2, 1.0], [-0.6, 11.2, 1.0]], pads: [[[0, 3.0, 1.1], [2.0, 5.8, 0.9], [1.6, 9.4, 0.9], [0.6, 11.0, 0.9]]], areas: [[0, 12.6, 2.3, 1.8, 0]],
        green: { c: [0, 12.6], rx: 2.3, ry: 1.8, rot: 0 }, pins: [[0.2, 12.8], [-0.8, 12.4], [1.0, 13.1]], hf: [['ridge', 0.6, 7.4, 3.4, 7.4, 0.6, 0.25]] }
    ]
  };
  var PCOURSES = {
    famous: { key: 'famous', name: 'Famous Nine', short: 'FAMOUS NINE', holes: [0, 1, 2, 3, 4, 5, 6, 7, 8], level: 'Gentle', rank: 2, blurb: 'Nine famous holes turned into putting puzzles. Soft wrinkles and helpful slopes: the gentler course.' },
    classic: { key: 'classic', name: 'Classic Greens', short: 'CLASSIC GREENS', holes: [9, 10, 11, 12, 13, 14, 15, 16, 17], level: 'Hardest', rank: 4, blurb: 'Nine classic green designs. Strong slopes and tricky cups: the harder course.' },
    texas: { key: 'texas', name: 'Texas Nine', short: 'TEXAS NINE', holes: [18, 19, 20, 21, 22, 23, 24, 25, 26], level: 'Tougher', rank: 3, blurb: 'Nine South Texas holes: a resaca, a dry draw, caliche roads, dunes and big sky.' },
    park: { key: 'park', name: 'Putt Park Nine', short: 'PUTT PARK', holes: [27, 28, 29, 30, 31, 32, 33, 34, 35], level: 'Gentlest', rank: 1, blurb: 'Short, wide and forgiving: bowls, ramps, banked turns and loops for all the family.' },
    putt18: { key: 'putt18', name: 'Putting 18', short: 'PUTTING 18', holes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], level: 'Both', blurb: 'The Famous Nine, then the Classic Greens: all eighteen.' },
    back18: { key: 'back18', name: 'Back Nine 18', short: 'BACK NINE 18', holes: [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35], level: 'Both', blurb: 'The Texas Nine, then Putt Park: all eighteen.' }
  };
  var PKEYS = { putt: 'famous', famous: 'famous', classic: 'classic', texas: 'texas', park: 'park', putt18: 'putt18', back18: 'back18' }; // 'putt' = rooms and saves from rounds 9-10
  function pcourseKey(c) { return PKEYS[c] || null; }
  var PSURF = { green: { e: 0.3, fr: 0.3, roll: 0.065, grab: 1 }, tee: { e: 0.3, fr: 0.3, roll: 0.065, grab: 1 }, bank: { e: 0.3, fr: 0.3, roll: 0.075, grab: 1 },
    rail: { e: 0.3, fr: 0.3, roll: 0.075, grab: 1 }, fringe: { e: 0.3, fr: 0.3, roll: 0.09, grab: 1 }, fairway: { e: 0.3, fr: 0.32, roll: 0.08, grab: 0.8 },
    rough: { e: 0.2, fr: 0.6, roll: 0.28, grab: 0.3 }, path: { e: 0.5, fr: 0.2, roll: 0.05, grab: 0.3 }, sand: { e: 0.05, fr: 0.95, roll: 2.4, grab: 0.1 }, ob: { e: 0.2, fr: 0.6, roll: 0.6, grab: 0.3 }, water: { e: 0, fr: 1, roll: 9, grab: 0 } };
  var RAILW = 0.28; // low stone edging on top of the wrinkle (the ball is turned back before it gets over)
  var WRINKLE = 1.7; // wrinkle profile exponent: soft at the toe, firm toward the edging
  var PHOLES = [];
  function puttHole(i) {
    if (PHOLES[i]) return PHOLES[i];
    var D = PUTT.holes[i], H = { i: 100 + i, n: i, kind: 'putt', cid: 'putt', def: D, par: D.par, name: D.name, seed: D.seed, maxStrokes: 6, surfT: PSURF };
    D.ob = 999; D.elev = { a: 0, trend: 0 }; D.trees = D.trees || { n: 0, mix: {}, keep: [], rows: [] }; D.teeElev = 0;
    H.bankH = D.bankH || 0.24; H.bankW = D.bankW || 1.3;
    H.lines = [D.route].concat(D.pads || []); H.areas = D.areas || [];
    H.greens = [[D.green.c[0], D.green.c[1], D.green.rx, D.green.ry, D.green.rot || 0]].concat(D.greens || []);
    // a green drawn just inside its own play area is the whole area: no hairline of fairway between the green and the wrinkle
    H.greens = H.greens.map(function (g) { var a = H.areas.filter(function (q) { return Math.hypot(q[0] - g[0], q[1] - g[1]) < 0.05 && Math.abs((q[4] || 0) - (g[4] || 0)) < 0.01 && q[2] - g[2] < 0.3 && q[3] - g[3] < 0.3 && q[2] >= g[2] && q[3] >= g[3]; })[0]; return a ? [g[0], g[1], a[2], a[3], g[4] || 0] : g; });
    var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, grow = function (x, y, m) { x0 = Math.min(x0, x - m); x1 = Math.max(x1, x + m); y0 = Math.min(y0, y - m); y1 = Math.max(y1, y + m); };
    H.lines.forEach(function (l) { l.forEach(function (p) { grow(p[0], p[1], p[2]); }); }); H.areas.forEach(function (a) { var c = Math.cos(a[4] || 0), sn = Math.sin(a[4] || 0); x0 = Math.min(x0, a[0] - Math.hypot(a[2] * c, a[3] * sn)); x1 = Math.max(x1, a[0] + Math.hypot(a[2] * c, a[3] * sn)); y0 = Math.min(y0, a[1] - Math.hypot(a[2] * sn, a[3] * c)); y1 = Math.max(y1, a[1] + Math.hypot(a[2] * sn, a[3] * c)); });
    var m = H.bankW + RAILW + 2.4; (D.water ? D.water.shapes : []).forEach(function (s) { grow(s[0], s[1], Math.max(s[2], s[3]) - m + 1.2); }); // the whole pond inside the hole's ground
    H.bounds = { x0: Math.floor(x0 - m), x1: Math.ceil(x1 + m), y0: Math.floor(y0 - m), y1: Math.ceil(y1 + m) };
    var ta = D.teeAt || D.route[1];
    H.tee = { x: D.route[0][0], y: 0 }; H.teeHead = Math.atan2(ta[0] - H.tee.x, ta[1] - H.tee.y);
    H.green = D.green; H.gMin = Math.min(D.green.rx, D.green.ry); H.pin = { x: D.pins[0][0], y: D.pins[0][1] };
    // card length: along the route to its end, then on to the cups (average of the hole locations)
    var r = D.route, end = r[r.length - 1], endA = segInfo(r, end[0], end[1]).along, pd = 0; D.pins.forEach(function (p) { pd += Math.hypot(p[0] - end[0], p[1] - end[1]); });
    H.routeLen = endA + pd / D.pins.length;
    H.len = H.routeLen; H.yards = Math.round(H.routeLen * YD); H.metres = Math.round(H.routeLen); H.feet = Math.round(H.routeLen * FT);
    H.waterLevel = D.water ? -0.14 : -999;
    H.trees = (D.posts || []).map(function (p) { var t = mkTree('palm', p[0], p[1], 0.35); t.trunkR = p[2]; return t; }); H.grid = {};
    PHOLES[i] = H; H.teeH = puttHeight0(H, H.tee.x, H.tee.y); H.gElev = puttHeight0(H, D.green.c[0], D.green.c[1]);
    return H;
  }
  // the physics grid: playE and the height sampled every 0.1 m over the hole's bounds, read back bilinearly (a ~20x cheaper roll step).
  // Built on the first putt (simulate) and by the renderer before it draws the hole, so the drawn turf and the physics share it.
  var PG = 0.1;
  function pgrid(H) {
    if (H.G) return H.G;
    var b = H.bounds, nx = Math.round((b.x1 - b.x0) / PG) + 1, ny = Math.round((b.y1 - b.y0) / PG) + 1, E = new Float64Array(nx * ny), Hh = new Float64Array(nx * ny);
    for (var j = 0; j < ny; j++) for (var i = 0; i < nx; i++) { var x = b.x0 + i * PG, y = b.y0 + j * PG, k = j * nx + i, e = playE0(H, x, y); E[k] = e; Hh[k] = puttHeight0(H, x, y, false, e); }
    H.G = { nx: nx, ny: ny, x0: b.x0, y0: b.y0, E: E, H: Hh }; return H.G;
  }
  function bil(Gd, A, x, y) {
    var fx = (x - Gd.x0) / PG, fy = (y - Gd.y0) / PG; if (!(fx >= 0 && fy >= 0 && fx < Gd.nx - 1 && fy < Gd.ny - 1)) return NaN;
    var i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * Gd.nx + i, n = Gd.nx;
    return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + n] * (1 - u) + A[k + n + 1] * u) * v;
  }
  // signed distance outside the play surface (<= 0 inside), with rounded inner corners where lanes and areas meet
  function playE(H, x, y) { if (H.G) { var v = bil(H.G, H.G.E, x, y); if (v === v) return v; } return playE0(H, x, y); }
  function playE0(H, x, y) {
    var k = 0.35, acc = 0, mn = 1e9, i, L = H.lines, A = H.areas, es = [];
    for (i = 0; i < L.length; i++) { var q = segInfo(L[i], x, y); es.push(q.d - q.w); }
    for (i = 0; i < A.length; i++) { var a = A[i], dx = x - a[0], dy = y - a[1], c = Math.cos(a[4] || 0), s = Math.sin(a[4] || 0), u = (dx * c + dy * s) / a[2], v = (-dx * s + dy * c) / a[3], qq = Math.sqrt(u * u + v * v); es.push((qq - 1) * Math.min(a[2], a[3])); }
    for (i = 0; i < es.length; i++) mn = Math.min(mn, es[i]);
    for (i = 0; i < es.length; i++) acc += Math.exp(-(es[i] - mn) / k);
    return mn - k * Math.log(acc); // smooth minimum
  }
  function zoneF(H, x, y) { var Z = H.def.zones || [], f = 1; for (var i = 0; i < Z.length; i++) { var q = ell(Z[i], x, y); if (q < 1.3) f *= lerp(Z[i][5], 1, sstep(0.75, 1.3, q)); } return f; }
  // hole locations are cut in calmer spots: round each cup the ground eases toward a plane at 30% of the local slope (r ~0.55 m)
  function contours(H, x, y) {
    var h = contours0(H, x, y), P = H.pads || (H.pads = H.def.pins.map(function (p) { var e = 0.05, z = contours0(H, p[0], p[1]); return [p[0], p[1], z, (contours0(H, p[0] + e, p[1]) - contours0(H, p[0] - e, p[1])) / (2 * e), (contours0(H, p[0], p[1] + e) - contours0(H, p[0], p[1] - e)) / (2 * e)]; }));
    for (var i = 0; i < P.length; i++) { var dx = x - P[i][0], dy = y - P[i][1], d2 = dx * dx + dy * dy; if (d2 < 2.6) h = lerp(h, P[i][2] + 0.3 * (P[i][3] * dx + P[i][4] * dy), 0.8 * Math.exp(-d2 / 0.3)); }
    return h;
  }
  function contours0(H, x, y) {
    var D = H.def, h = 0, F = D.hf || [];
    for (var i = 0; i < F.length; i++) { var f = F[i], dx, dy;
      if (f[0] === 'ramp') h += lerp(f[3], f[4], sstep(f[1], f[2], y));
      else if (f[0] === 'bump') { dx = x - f[1]; dy = y - f[2]; h += f[4] * Math.exp(-(dx * dx + dy * dy) / (f[3] * f[3])); }
      else if (f[0] === 'tilt') h += f[1] * x + f[2] * y;
      else if (f[0] === 'ridge') { var q = segInfo([[f[1], f[2], 0], [f[3], f[4], 0]], x, y); h += f[6] * Math.exp(-(q.d * q.d) / (f[5] * f[5])); }
      else if (f[0] === 'volcano') { dx = x - f[1]; dy = y - f[2]; var rr = Math.sqrt(dx * dx + dy * dy); h += f[4] * (1 - sstep(f[5], f[3], rr)); }
      else if (f[0] === 'step') { var sx = f[3] - f[1], sy = f[4] - f[2]; h += f[5] * sstep(0, 1, ((x - f[1]) * sx + (y - f[2]) * sy) / (sx * sx + sy * sy)); }
      else if (f[0] === 'plat') { var pq = ell([f[1], f[2], f[3], f[4], f[5]], x, y); h += f[6] * (1 - sstep(1, 1 + f[7] / Math.min(f[3], f[4]), pq)); } }
    var B = D.bunkers || []; for (var k = 0; k < B.length; k++) { var bq = ell(B[k], x, y); if (bq < 1) h -= 0.09 * Math.min(1, Math.pow(Math.min(B[k][2], B[k][3]) / 0.5, 2)) * (1 - sstep(0, 1.0, bq)); } // shallow smooth bowl (a small one shallower, so the drawn turf can follow it)
    return h;
  }
  function puttHeight(H, x, y, dry) { // dry: the height without the drop into water (renderer's shoreline only)
    if (!dry && H.G) { var v = bil(H.G, H.G.H, x, y); if (v === v) return v; }
    return puttHeight0(H, x, y, dry);
  }
  function puttHeight0(H, x, y, dry, e) {
    if (e == null) e = playE0(H, x, y);
    var bw = H.bankW, base = contours(H, x, y);
    if (e <= 0) return base;
    var f = zoneF(H, x, y), bh = H.bankH * f, lw = f >= 0.5 ? bw : bw * Math.max(0.2, f * 2); // a low lip is narrow too: the water comes right up to the play surface
    // the full wrinkle (rolls on up under the edging, then down to the paths) and the low lip (narrow, back down to the ground beyond),
    // blended where a lip zone ends (f 0.42-0.58) so the ground has no step there (round 11b: a step showed as a stair on the mesh)
    var k = sstep(0.42, 0.58, f), h = 0;
    if (k > 0) { var h1; if (e <= bw) h1 = base + bh * Math.pow(e / bw, WRINKLE); else { var u = e - bw, rr = bh * WRINKLE / bw * 0.15 * (1 - Math.exp(-u / 0.15)); h1 = base + bh + rr - (base + bh + rr + 0.04) * sstep(0.1, RAILW + 0.42, u); } h += h1 * k; } // round 11c: a rounded crest under the edging (a sharp crest drew a sawtooth silhouette on the mesh)
    if (k < 1) { var lw2 = bw * Math.max(0.2, Math.min(1, f * 2)), pr2 = Math.pow(Math.min(1, e / lw2), WRINKLE), h2 = base + bh * pr2; if (e > lw2) h2 -= (bh + 0.03) * sstep(lw2, lw2 + 0.3, e); h += h2 * (1 - k); }
    if (!dry && H.def.water && e > 0) { var wq = waterQ(H, x, y); if (wq < 1 && ((f < 0.5 && e > lw * 0.98) || e > bw + RAILW + 0.2)) h = Math.min(h, H.waterLevel - 0.05 - 0.25 * sstep(1, 0.6, wq)); }
    return h;
  }
  // renderer's shoreline: signed distance (m, > 0 = in the water) to where the engine's water starts on a putting hole
  function puttWaterField(H, x, y) {
    var D = H.def; if (!D.water) return -9; var e = playE(H, x, y), f = zoneF(H, x, y), thr = lerp(H.bankW * Math.max(0.2, Math.min(1, f * 2)), H.bankW + RAILW + 0.2, sstep(0.42, 0.58, f)), w = -9; // blended across the lip's end, so the drawn shore has no kink there
    D.water.shapes.forEach(function (sh) { w = Math.max(w, (1 - ell(sh, x, y)) * Math.min(sh[2], sh[3])); });
    return Math.min(e - thr, w);
  }
  function inAny(L, x, y) { for (var i = 0; i < L.length; i++) if (ell(L[i], x, y) < 1) return true; return false; }
  function puttSurf(H, x, y) {
    var D = H.def, b = H.bounds;
    if (x < b.x0 + 0.5 || x > b.x1 - 0.5 || y < b.y0 + 0.5 || y > b.y1 - 0.5) return 'ob';
    var e = playE(H, x, y), i;
    if (e <= 0) {
      var dx = x - H.tee.x, dy = y - H.tee.y, c = Math.cos(H.teeHead), s = Math.sin(H.teeHead), u = dx * c - dy * s, v = dx * s + dy * c;
      if (Math.abs(u) < 0.42 && Math.abs(v) < 0.3) return 'tee';
      if (inAny(D.bunkers || [], x, y)) return 'sand';
      if (inAny(D.rough || [], x, y)) return 'rough';
      var R = D.road || []; for (i = 0; i < R.length; i++) { var q = segInfo(R[i], x, y); if (q.d < q.w) return 'path'; }
      return inAny(H.greens, x, y) ? 'green' : 'fairway';
    }
    var f = zoneF(H, x, y), wet = D.water && waterQ(H, x, y) < 1;
    if (f < 0.5) return e < H.bankW * Math.max(0.2, f * 2) ? 'bank' : wet ? 'water' : e < H.bankW + 0.6 ? 'rough' : 'ob';
    if (e < H.bankW) return 'bank';
    if (f >= 0.5) return e < H.bankW + RAILW ? 'rail' : (wet && e > H.bankW + RAILW + 0.2 ? 'water' : 'ob');
    if (wet) return 'water';
    return e < H.bankW + 0.6 ? 'rough' : 'ob';
  }
  // outward normal of the play edge (for the kerb rebound)
  function edgeN(H, x, y) { var k = 0.05, gx = playE(H, x + k, y) - playE(H, x - k, y), gy = playE(H, x, y + k) - playE(H, x, y - k), l = Math.hypot(gx, gy) || 1; return [gx / l, gy / l]; }
  // remaining distance along the hole: straight at the cup when the line stays on the putting surface, else along the route
  function lineClear(H, ax, ay, bx, by) { var L = Math.hypot(bx - ax, by - ay), n = Math.ceil(L / 0.25); for (var i = 1; i < n; i++) { if (playE(H, lerp(ax, bx, i / n), lerp(ay, by, i / n)) > 0.05) return false; } return true; }
  function puttRemain(H, x, y) {
    var dp = Math.hypot(H.pin.x - x, H.pin.y - y);
    if (dp < 2.5 || lineClear(H, x, y, H.pin.x, H.pin.y)) return dp;
    var r = H.def.route, end = r[r.length - 1], routeAlong = segInfo(r, x, y).along, endAlong = segInfo(r, end[0], end[1]).along;
    return Math.max(dp, endAlong - routeAlong + Math.hypot(H.pin.x - end[0], H.pin.y - end[1]));
  }

  // ------------------------------------------------------------------ hole geometry (built once, cached)
  function ell(sh, x, y) { var dx = x - sh[0], dy = y - sh[1], c = Math.cos(sh[4] || 0), s = Math.sin(sh[4] || 0), u = (dx * c + dy * s) / sh[2], v = (-dx * s + dy * c) / sh[3]; return Math.sqrt(u * u + v * v); }
  function segInfo(pl, x, y) { // nearest point on a polyline of [x, y, w?]: distance, interpolated width, distance along
    var best = 1e9, bw = 0, along = 0, acc = 0, ba = 0, bx = 0, by = 0, btx = 0, bty = 1;
    for (var i = 0; i < pl.length - 1; i++) {
      var a = pl[i], b = pl[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
      var t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (L2 || 1), 0, 1), px = a[0] + dx * t - x, py = a[1] + dy * t - y, d = Math.sqrt(px * px + py * py);
      if (d < best) { best = d; bw = lerp(a[2] || 0, b[2] || 0, t); ba = acc + L * t; bx = a[0] + dx * t; by = a[1] + dy * t; if (L > 0) { btx = dx / L; bty = dy / L; } }
      acc += L;
    }
    return { d: best, w: bw, along: ba, px: bx, py: by, tx: btx, ty: bty };
  }
  var HOLES = [];
  function hole(i, cid) {
    if (cid === 'putt') return puttHole(i);
    if (HOLES[i]) return HOLES[i];
    var D = COURSE.holes[i], H = { i: i, def: D, par: D.par, name: D.name, seed: D.seed };
    var lines = [D.route].concat(D.pads || []);
    H.lines = lines;
    var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    lines.forEach(function (l) { l.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); });
    x0 = Math.min(x0, D.green.c[0] - 20); x1 = Math.max(x1, D.green.c[0] + 20); y1 = Math.max(y1, D.green.c[1] + 20);
    var m = D.ob + 40; H.bounds = { x0: Math.floor(x0 - m), x1: Math.ceil(x1 + m), y0: Math.floor(Math.min(y0, 0) - 60), y1: Math.ceil(y1 + m * 0.8) };
    H.tee = { x: D.tee[0], y: D.tee[1] };
    var g = D.green; H.green = g; H.gMin = Math.min(g.rx, g.ry);
    H.pinIdx = 0; H.pin = { x: D.pins[0][0], y: D.pins[0][1] };
    H.teeHead = Math.atan2(D.route[1][0] - D.tee[0], D.route[1][1] - D.tee[1]);
    var gl = Math.hypot(g.c[0] - D.tee[0], g.c[1] - D.tee[1]); H.len = gl;
    // routing length (what the card shows): along the route to the green centre
    // Dec 8 2026: the true playing length, tee to the middle of the green along the route (it used to leave out the first and last few yards,
    // so the card read about 20 yards under the distance shown at the tee)
    var gq0 = segInfo(D.route, g.c[0], g.c[1]); H.yards = Math.round((Math.hypot(D.route[0][0] - D.tee[0], D.route[0][1] - D.tee[1]) + gq0.along + gq0.d) * YD);
    H.waterLevel = -999;
    H.gElev = 0; // filled below (needs heightBase)
    HOLES[i] = H;
    H.gElev = baseH(H, g.c[0], g.c[1], true) + (g.elev || 0);
    H.teeH = D.teeElev;
    if (D.water) { var lv = 1e9; D.water.shapes.forEach(function (s) { lv = Math.min(lv, baseH(H, s[0], s[1], true)); }); H.waterLevel = lv - 0.9; }
    H.surfT = D.links ? LSURF : D.theme === 'desert' ? DSURF : MSURF; // round 12: sand you can roll down into; links holes play firm
    H.trees = plantTrees(H);
    H.grid = treeGrid(H.trees);
    return H;
  }
  // elevation before features: a gentle tee->green trend, rolling South Texas ground, mounds framing the corridor
  function baseH(H, x, y, raw) {
    var D = H.def, s = H.seed, e = D.elev;
    var prog = clamp(y / Math.max(60, H.len), -0.3, 1.3);
    var h = lerp(D.teeElev * 0.35, e.trend, prog) + fbm(x / 110, y / 110, s, 3) * e.a + fbm(x / 34, y / 34, s + 5, 3) * 0.8;
    if (raw) return h;
    var c = corr(H, x, y);
    var fw = sstep(c.w + 6, c.w - 2, c.d); // 1 inside fairway: smoother there
    h -= fbm(x / 34, y / 34, s + 5, 3) * 0.3 * fw;
    h += fbm(x / 58, y / 58, s + 11, 2) * 1.1; // rolling fairways
    if (D.links) { // round 13, links (Padre Dunes): hummocky fairways, dune ridges along the edges, a beach falling away to the Gulf on the sea side
      h += fbm(x / 21, y / 21, s + 23, 2) * 0.55 * (0.4 + 0.6 * fw);
      var dn = Math.max(0, Math.sin(clamp((c.d - c.w - 3) / 22, 0, 1) * Math.PI)) * (2.2 + 1.8 * (0.5 + 0.5 * fbm(c.along / 26, x / 40, s + 29, 2)));
      var rq = segInfo(D.route, x, y), seaSide = D.sea && (x - rq.px) * D.sea > 0 ? sstep(c.w + 26, c.w + 70, c.d) : 0;
      h += dn + sstep(c.w + 20, c.w + 60, c.d) * 2.5 * (1 - seaSide) - seaSide * 4.5;
    } else {
      h += Math.max(0, Math.sin(clamp((c.d - c.w - 2) / 14, 0, 1) * Math.PI)) * 1.3 * (0.55 + 0.45 * vnoise(c.along / 30, 3.3, s + 13)); // mounds along the rough
      h += sstep(c.w + 14, c.w + 60, c.d) * 5 + sstep(D.ob - 5, D.ob + 40, c.d) * 9 * (0.6 + 0.4 * vnoise(x / 40, y / 40, s + 9));
    }
    if (D.walls) { // Dec 8 2026: canyon walls / hillsides along the hole: [left, right] rise (m) of the ground beyond the rough; negative = it falls away
      var wq = segInfo(D.route, x, y), wsd = (x - wq.px) * wq.ty - (y - wq.py) * wq.tx, wh = lerp(D.walls[0], D.walls[1], sstep(-8, 8, wsd)), wst = c.w + (D.wallAt || 15);
      var wk = sstep(16, 40, Math.hypot(x - H.tee.x, y - H.tee.y)) * sstep(H.gMin + 16, H.gMin + 40, Math.hypot(x - D.green.c[0], y - D.green.c[1])); // the tee and the green stand clear of them
      h += sstep(wst, wst + (D.wallRun || 26), c.d) * wh * wk * (0.82 + 0.18 * vnoise(c.along / 37, 7.7, s + 31));
    }
    var MS = D.mesas || []; for (var si = 0; si < MS.length; si++) { var sq = ell(MS[si], x, y); if (sq < 1.6) h += MS[si][5] * sstep(1.25, 0.8, sq * (1 + 0.1 * vnoise(x / 13, y / 13, s + 41 + si))); } // flat-topped mesas / bluffs with cliff sides
    var M = D.mounds || []; for (var mi = 0; mi < M.length; mi++) { var mq = ell(M[mi], x, y); if (mq < 2.2) h += M[mi][5] * Math.exp(-mq * mq * 1.6); } // round 13: big mounds / dune ridges a hole asks for
    return h;
  }
  function corr(H, x, y) { var best = null; for (var i = 0; i < H.lines.length; i++) { var q = segInfo(H.lines[i], x, y); if (!best || q.d - q.w < best.d - best.w) best = q; } return best; }
  function greenPlane(H, x, y) { var g = H.green, dx = x - g.c[0], dy = y - g.c[1]; return H.gElev + g.tilt[0] * dx + g.tilt[1] * dy + g.und * (Math.sin(dx * 0.16 + 1.3) * Math.cos(dy * 0.13) + 0.5 * vnoise(dx / 16, dy / 16, H.seed + 77)); }
  function waterQ(H, x, y) { var D = H.def; if (!D.water) return 9; var q = 9; D.water.shapes.forEach(function (s) { q = Math.min(q, ell(s, x, y)); }); return q; }
  // ------------------------------------------------------------------ main-course bunkers (round 12): real sunken bowls
  // A bunker [cx, cy, rx, ry, rot, f] is a bowl carved into the finished turf: a gently curved sand floor D below the turf, the sand
  // running up to a clean irregular edge, then a rolled grass face/lip back up to the turf. The face side looks at the green: high and
  // steep there (greenside), low on the entry side. Kinds: 'green' (near a green: deep, steep face), 'fair' (fairway: shallow, low lip),
  // 'pot' (links holes or f >= 1.4: small, deep, steep all round). f scales the depth. Everything is analytic, so the ball, the
  // golfer's feet and the camera all sit on the exact bowl.
  var BKK = { green: { D: 0.95, eIn: 0.12, eFace: 0.6, lipIn: 0.05, lipFace: 0.13, fwIn: 0.9, fwFace: 0.75 },
    fair: { D: 0.5, eIn: 0.16, eFace: 0.5, lipIn: 0.03, lipFace: 0.08, fwIn: 1.0, fwFace: 0.7 },
    pot: { D: 1.1, eIn: 0.5, eFace: 0.66, lipIn: 0.06, lipFace: 0.1, fwIn: 0.6, fwFace: 0.5 } };
  function bunkersOf(H) {
    if (H.bk) return H.bk;
    var D = H.def, g = H.green;
    H.bk = (D.bunkers || []).map(function (b, i) {
      var gq = ell([g.c[0], g.c[1], g.rx, g.ry, g.rot], b[0], b[1]), f = b[5] || 1;
      var kind = (D.links || f >= 1.4) ? 'pot' : gq < 1 + (Math.max(b[2], b[3]) + 9) / Math.min(g.rx, g.ry) ? 'green' : 'fair', K = BKK[kind];
      var fx = g.c[0] - b[0], fy = g.c[1] - b[1], fl = Math.hypot(fx, fy) || 1, r = rng(H.seed * 7 + i * 131 + 5);
      return { i: i, x: b[0], y: b[1], rx: b[2], ry: b[3], c: Math.cos(b[4] || 0), s: Math.sin(b[4] || 0), kind: kind, K: K, D: K.D * (kind === 'pot' ? Math.min(f, 1.25) : f), fx: fx / fl, fy: fy / fl,
        ph: [r() * 6.283, r() * 6.283, r() * 6.283], amp: 0.05 + r() * 0.04, R: Math.max(b[2], b[3]) * 1.12 + 3.4 + 4 };
    });
    H.bk.forEach(function (B) { B.fwt = bkFaceTable(H, B); });
    return H.bk;
  }
  // where (x, y) sits relative to bunker B: q (1 at the sand edge), w (0 entry side .. 1 face side), sd (metres inside the sand, < 0
  // outside), t (0 at the sand edge .. 1 at the top of the lip; < 0 in the sand), fw (face width, m). null when out of reach.
  function bkEval(B, x, y) {
    var dx = x - B.x, dy = y - B.y; if (dx > B.R || dx < -B.R || dy > B.R || dy < -B.R) return null;
    var u = (dx * B.c + dy * B.s) / B.rx, v = (-dx * B.s + dy * B.c) / B.ry, q0 = Math.sqrt(u * u + v * v), a = Math.atan2(v, u), ca = Math.cos(a), sa = Math.sin(a);
    var wob = 1 + B.amp * (0.55 * Math.sin(2 * a + B.ph[0]) + 0.3 * Math.sin(3 * a + B.ph[1]) + 0.15 * Math.sin(5 * a + B.ph[2])); // a clean irregular outline
    var rr = Math.sqrt(ca * ca * B.rx * B.rx + sa * sa * B.ry * B.ry), Re = wob * rr, d = q0 * rr, q = q0 / wob;
    var cf = d > 1e-6 ? (dx * B.fx + dy * B.fy) / d : 0, w = B.kind === 'pot' ? 0.35 + 0.65 * sstep(-0.4, 0.75, cf) : sstep(-0.35, 0.7, cf);
    var T = B.fwt, ft = ((a / 6.283185307) * 32 + 32) % 32, fi = Math.floor(ft), fw = T ? lerp(T[fi], T[(fi + 1) % 32], ft - fi) : lerp(B.K.fwIn, B.K.fwFace, w);
    return { b: B, q: q, w: w, sd: Re - d, t: (d - Re) / fw, fw: fw, Re: Re };
  }
  // face width round a bunker (32 directions): the base width, widened where the wall is tall (the turf beyond stands well above the bowl's
  // plane, e.g. under an elevated green) so the face stays steep but never a cliff (at most ~52 degrees at its steepest)
  function bkFaceTable(H, B) {
    var P = B.pl || (B.pl = bkPlane(H, B)), out = [];
    for (var k = 0; k < 32; k++) { var a = k / 32 * 6.283185307, ca = Math.cos(a), sa = Math.sin(a), ux = ca * B.rx * B.c - sa * B.ry * B.s, uy = ca * B.rx * B.s + sa * B.ry * B.c, rr = Math.hypot(ux, uy); ux /= rr; uy /= rr;
      var wob = 1 + B.amp * (0.55 * Math.sin(2 * a + B.ph[0]) + 0.3 * Math.sin(3 * a + B.ph[1]) + 0.15 * Math.sin(5 * a + B.ph[2])), Re = wob * rr, cf = ux * B.fx + uy * B.fy;
      var w = B.kind === 'pot' ? 0.35 + 0.65 * sstep(-0.4, 0.75, cf) : sstep(-0.35, 0.7, cf), fw0 = lerp(B.K.fwIn, B.K.fwFace, w), lx = B.x + ux * (Re + fw0), ly = B.y + uy * (Re + fw0);
      var wall = turfAt(H, lx, ly, 1) - (P[0] + P[1] * (lx - B.x) + P[2] * (ly - B.y)) + B.D * lerp(B.K.eIn, B.K.eFace, w);
      var fw = Math.min(3.4, Math.max(fw0, 1.65 * wall)), g = H.green, room = 0; // never let the lip run onto the green: stop 3% outside it
      while (room < fw && ell([g.c[0], g.c[1], g.rx * 1.03, g.ry * 1.03, g.rot], B.x + ux * (Re + room + 0.1), B.y + uy * (Re + room + 0.1)) > 1) room += 0.1;
      out.push(Math.max(0.35, Math.min(fw, room))); }
    return out;
  }
  // height offset (m) the bunker adds to the turf at e (< 0 in the bowl and on the face, a small rolled lip just above 0)
  function bkCarve(e) {
    var B = e.b, K = B.K, D = B.D, eE = D * lerp(K.eIn, K.eFace, e.w), lip = lerp(K.lipIn, K.lipFace, e.w);
    if (e.q <= 1) return -D + (D - eE) * Math.pow(e.q, 2.2);
    if (e.t >= 1) return 0;
    return -eE * (1 - sstep(0, 0.85, e.t)) + lip * Math.sin(Math.PI * clamp((e.t - 0.5) / 0.5, 0, 1));
  }
  // the bunker a point belongs to (deepest-inside first): null if none within reach of its lip
  function bunkerAt(H, x, y) {
    if (H.kind === 'putt') return null;
    var B = bunkersOf(H), best = null;
    for (var i = 0; i < B.length; i++) { var e = bkEval(B[i], x, y); if (e && (e.t - 1) * e.fw < 3 && (!best || e.t < best.t)) best = e; }
    return best;
  }
  function heightAt(H, x, y, dry) {
    if (H.kind === 'putt') return puttHeight(H, x, y, dry);
    // bunkers near this point (round 12): carved into the finished turf; inside the lip the bowl is referenced to a plane fitted to the
    // turf round the bunker (a clean, level-ish floor even where the ground falls toward the green), blending back to the turf over the lip
    var BB = bunkersOf(H), ev = null, inf = 0, best = null;
    for (var i = 0; i < BB.length; i++) { var e = bkEval(BB[i], x, y); if (!e) continue; var mb = (e.t - 1) * e.fw; if (mb >= 3) continue; (ev = ev || []).push(e); inf = Math.max(inf, 1 - sstep(0, 3, mb)); if (!best || e.t < best.t) best = e; } // the collar mound comes back over 3 m beyond the lip
    var h = turfAt(H, x, y, inf);
    if (ev) {
      var B = best.b, P = B.pl || (B.pl = bkPlane(H, B)), hp = P[0] + P[1] * (x - B.x) + P[2] * (y - B.y);
      h = lerp(hp, h, sstep(0, 1, best.t));
      var neg = 0, pos = 0; for (var j = 0; j < ev.length; j++) { var o = bkCarve(ev[j]); if (o < 0) neg += o; else pos = Math.max(pos, o); if (ev[j].q < 1) neg += 0.022 * vnoise(x / 2.3, y / 2.3, H.seed + 40 + ev[j].b.i) * (1 - sstep(0.6, 0.95, ev[j].q)); } // gentle undulation in the sand
      h += neg + pos;
      if (H.def.water && waterQ(H, x, y) < 1) h = Math.min(h, H.waterLevel - 0.12);
    }
    return h;
  }
  // the turf a bunker plane is fitted to: level at the bunker centre, tilted with the ground across it (a little gentler, at most ~11%)
  function bkPlane(H, B) { var R = Math.max(B.rx, B.ry) + 1.5, t0 = turfAt(H, B.x, B.y, 1), gx = (turfAt(H, B.x + R, B.y, 1) - turfAt(H, B.x - R, B.y, 1)) / (2 * R), gy = (turfAt(H, B.x, B.y + R, 1) - turfAt(H, B.x, B.y - R, 1)) / (2 * R), gl = Math.hypot(gx, gy), k = gl > 0.12 ? 0.12 / gl : 1; return [t0, gx * k * 0.9, gy * k * 0.9]; }
  function turfAt(H, x, y, inf) { // the finished ground before any bunker is cut; inf (0-1) fades the green's collar mound out round a bunker
    var D = H.def, h = baseH(H, x, y);
    // tee box
    var tdx = x - H.tee.x, tdy = y - H.tee.y, ch = Math.cos(H.teeHead), sh = Math.sin(H.teeHead), tu = Math.abs(tdx * ch - tdy * sh), tv = Math.abs(tdx * sh + tdy * ch) - 2;
    var td = Math.max(tu - 6, tv - 6, 0), k1 = 1 - sstep(0, 2.2, td); h = lerp(h, H.teeH - 0.9, (1 - sstep(2.2, 8, td)) * (1 - k1)); h = lerp(h, H.teeH, k1);
    // waste / dry arroyo: shallow sandy wash
    var W = D.waste || [];
    for (var k = 0; k < W.length; k++) { var wq = ell(W[k], x, y); if (wq < 1.4) h -= 0.6 * (1 - sstep(0.4, 1.3, wq)); }
    // water: bed below the waterline, banks sloping into it
    if (D.water) { var q = waterQ(H, x, y); if (q < 1.9) { var tgt = H.waterLevel + 0.55 * (q - 1) - (q < 1 ? D.water.depth * sstep(1, 0.55, q) + 0.25 : 0); h = lerp(h, Math.min(h, tgt), 1 - sstep(1.0, 1.9, q)); if (q < 1) h = Math.min(h, H.waterLevel - 0.12); } }
    // green + its collar
    var gq = ell([H.green.c[0], H.green.c[1], H.green.rx, H.green.ry, H.green.rot], x, y);
    if (gq < 2.2) h = lerp(h, greenPlane(H, x, y), 1 - sstep(1.0, 1.0 + 9 / H.gMin, gq));
    if (gq > 1.12 && gq < 2.3) h += 1.0 * Math.max(0, 1 - Math.abs(gq - 1.55) / 0.4) * (0.5 + 0.5 * vnoise(Math.atan2(y - H.green.c[1], x - H.green.c[0]) * 2, 1.7, H.seed + 21)) * (1 - (inf || 0));
    if (D.water && waterQ(H, x, y) < 1) h = Math.min(h, H.waterLevel - 0.12);
    return h;
  }
  function normalAt(H, x, y) { var e = 0.3, hx = (heightAt(H, x + e, y) - heightAt(H, x - e, y)) / (2 * e), hy = (heightAt(H, x, y + e) - heightAt(H, x, y - e)) / (2 * e), l = Math.sqrt(hx * hx + hy * hy + 1); return [-hx / l, -hy / l, 1 / l]; }
  function gradAt(H, x, y) { var e = 0.2; return [(heightAt(H, x + e, y) - heightAt(H, x - e, y)) / (2 * e), (heightAt(H, x, y + e) - heightAt(H, x, y - e)) / (2 * e)]; }
  function surfaceAt(H, x, y, o) { // o === 'nobunker': the turf a bunker is cut into (renderer)
    if (H.kind === 'putt') return puttSurf(H, x, y);
    var D = H.def, b = H.bounds;
    if (x < b.x0 + 2 || x > b.x1 - 2 || y < b.y0 + 2 || y > b.y1 - 2) return 'ob';
    var c = corr(H, x, y);
    if (c.d > D.ob) return 'ob';
    if (waterQ(H, x, y) < 1) return 'water';
    var g = H.green, gq = ell([g.c[0], g.c[1], g.rx, g.ry, g.rot], x, y);
    if (gq < 1) return 'green';
    var bk = o === 'nobunker' ? null : bunkerAt(H, x, y);
    if (bk && bk.q < 1) return 'sand';
    if (D.arroyo && D.mesas) for (var mi = 0; mi < D.mesas.length; mi++) { var M = D.mesas[mi]; if (M[5] >= 10 && ell([M[0], M[1], M[2] + 3, M[3] + 3, M[4]], x, y) < 1) return 'deep'; } // Arroyo Seco: the fairway wraps round a butte (none on its sides or top)
    if (gq < 1 + 1.6 / H.gMin) return 'fringe';
    var tdx = x - H.tee.x, tdy = y - H.tee.y, ch = Math.cos(H.teeHead), sh = Math.sin(H.teeHead);
    if (Math.abs(tdx * ch - tdy * sh) < 5 && Math.abs(tdx * sh + tdy * ch - 2) < 6) return 'tee';
    if (D.path && segInfo(D.path, x, y).d < 1.15) return 'path';
    var RD = D.road || []; for (var ri = 0; ri < RD.length; ri++) { var rq = segInfo(RD[ri], x, y); if (rq.d < rq.w) return 'path'; } // ranch road (caliche / shell)
    var W = D.waste || [];
    for (var k = 0; k < W.length; k++) if (ell(W[k], x, y) * (1 + 0.12 * vnoise(x / 6, y / 6, k + 50)) < 1) return 'sand';
    if (bk && bk.t < 0.95) return 'rough'; // the bunker's grass face and lip are rough-cut
    var wob = 1 + 0.07 * vnoise(c.along / 26, 0.5, H.seed + 3);
    if (D.fairStart && y < D.fairStart && c.d > 3.5) return c.d < c.w + 3 ? 'rough' : 'deep';
    if (c.d < c.w * wob) return 'fairway';
    if (c.d < c.w * wob + 11) return 'rough';
    return 'deep';
  }
  // ------------------------------------------------------------------ trees (deterministic per hole; physics and the renderer share them)
  var TREE = {
    oak: { trunkR: 0.4, base: 2.2, cz: 5.4, R: 5.6, Rz: 3.2 },
    mesq: { trunkR: 0.22, base: 1.6, cz: 4.4, R: 3.6, Rz: 2.4 },
    palm: { trunkR: 0.22, base: 10.8, cz: 11.8, R: 2.4, Rz: 1.4 },
    pine: { trunkR: 0.3, base: 13.5, cz: 19.5, R: 4.3, Rz: 6 } // Dec 18 2026: tall Southern pine — a long bare trunk, the crown up high
  };
  function mkTree(type, x, y, s) { var t = TREE[type]; return { type: type, x: x, y: y, s: s, trunkR: t.trunkR * s, base: t.base * s, cz: t.cz * s, R: t.R * s, Rz: t.Rz * s, rot: h2(x * 7, y * 7, 5) * 6.283 }; }
  function plantTrees(H) {
    var D = H.def, T = D.trees, r = rng(H.seed * 31 + 7), out = [], b = H.bounds;
    function ok(x, y, sp) {
      var s = surfaceAt(H, x, y); if (s === 'water' || s === 'green' || s === 'sand' || s === 'fringe' || s === 'tee' || s === 'fairway' || s === 'path') return false;
      var c = corr(H, x, y); if (c.d < c.w + (sp ? 3 : 7)) return false;
      if (D.theme) { var tg = gradAt(H, x, y); if (tg[0] * tg[0] + tg[1] * tg[1] > 0.2) return false; if (segInfo([[H.tee.x, H.tee.y], D.route[0]], x, y).d < 16) return false; } // themed holes: none on the cliff faces, none in front of the tee (the fairway can start well down the hole)
      if (Math.hypot(x - H.green.c[0], y - H.green.c[1]) < H.gMin + 9) return false;
      if (Math.hypot(x - H.tee.x, y - H.tee.y) < 12) return false;
      for (var i = 0; i < T.keep.length; i++) if (Math.hypot(x - T.keep[i][0], y - T.keep[i][1]) < T.keep[i][2]) return false;
      for (var j = 0; j < out.length; j++) { var o = out[j]; if (Math.abs(o.x - x) < 7 && Math.abs(o.y - y) < 7 && Math.hypot(o.x - x, o.y - y) < (sp || 6.5)) return false; }
      return true;
    }
    function pick() { var u = r(), a = 0; for (var k in T.mix) { a += T.mix[k]; if (u < a) return k; } return 'mesq'; }
    (D.palmsAt || []).forEach(function (p) { var sc = 0.9 + r() * 0.3; if (D.arroyo) { var pg = gradAt(H, p[0], p[1]), ps = surfaceAt(H, p[0], p[1]); if (pg[0] * pg[0] + pg[1] * pg[1] > 0.2 || ps === 'water' || ps === 'path' || ps === 'fairway') return; } out.push(mkTree('palm', p[0], p[1], sc)); }); // Arroyo Seco: no palm on a steep bank or in play
    (T.palmRows || []).forEach(function (row) { for (var i = 0; i < row.length - 1; i++) { var a = row[i], c = row[i + 1], L = Math.hypot(c[0] - a[0], c[1] - a[1]); for (var d = 0; d < L; d += 13) { var t = d / L, x = lerp(a[0], c[0], t) + gauss(r) * 0.8, y = lerp(a[1], c[1], t) + gauss(r) * 0.8; if (ok(x, y, 6)) out.push(mkTree('palm', x, y, 0.95 + r() * 0.25)); } } }); // round 13: a planted row of palms
    (T.rows || []).forEach(function (row) { for (var i = 0; i < row.length - 1; i++) { var a = row[i], c = row[i + 1], L = Math.hypot(c[0] - a[0], c[1] - a[1]); for (var d = 0; d < L; d += 8) { var t = d / L, x = lerp(a[0], c[0], t) + gauss(r) * 2.5, y = lerp(a[1], c[1], t) + gauss(r) * 3; if (ok(x, y)) out.push(mkTree(r() < 0.6 ? 'oak' : 'mesq', x, y, 0.85 + r() * 0.35)); } } });
    // tree lines framing the hole: both sides of the route, beyond the rough (links holes have none: dunes frame them)
    for (var fi = 0; fi < (D.links || D.theme === 'desert' ? 0 : D.route.length - 1); fi++) { var A0 = D.route[fi], A1 = D.route[fi + 1], FL = Math.hypot(A1[0] - A0[0], A1[1] - A0[1]), nx = (A1[1] - A0[1]) / FL, ny = -(A1[0] - A0[0]) / FL;
      for (var fd = 0; fd < FL; fd += 7) { var ft = fd / FL, cx0 = lerp(A0[0], A1[0], ft), cy0 = lerp(A0[1], A1[1], ft), fw = lerp(A0[2], A1[2], ft);
        [-1, 1].forEach(function (sd) { for (var layer = 0; layer < (T.lines == null ? 2 : T.lines); layer++) { var off = fw + 24 + layer * 11 + r() * 8, x = cx0 + nx * off * sd + gauss(r) * 2, y = cy0 + ny * off * sd + gauss(r) * 2; if (ok(x, y, 5.5)) out.push(mkTree(D.theme === 'pines' ? (r() < 0.88 ? 'pine' : 'oak') : r() < 0.5 ? 'oak' : 'mesq', x, y, 0.85 + r() * 0.4)); } }); } }
    (T.thicket || []).forEach(function (e) { for (var n = 0; n < 160; n++) { var a = r() * 6.283, q = Math.sqrt(r()), u = Math.cos(a) * q * e[2], v = Math.sin(a) * q * e[3], c = Math.cos(e[4]), s = Math.sin(e[4]); var x = e[0] + u * c - v * s, y = e[1] + u * s + v * c; if (ok(x, y, 4.2)) out.push(mkTree('mesq', x, y, 0.75 + r() * 0.45)); } });
    var tries = 0, n0 = out.length;
    while (out.length - n0 < T.n && tries++ < T.n * 40) {
      var x = lerp(b.x0 + 4, b.x1 - 4, r()), y = lerp(b.y0 + 4, b.y1 - 4, r());
      var c = corr(H, x, y); if (c.d > D.ob + 30) continue; // beyond the mounds nobody sees them
      if (c.d < c.w + 22 && r() < 0.5) continue; // thinner near play
      if (ok(x, y)) { var tp = pick(); out.push(mkTree(tp, x, y, (tp === 'oak' ? 0.8 : 0.75) + r() * 0.45)); }
    }
    return out;
  }
  function treeGrid(trees) { var g = {}; trees.forEach(function (t, i) { var r = t.R + 1; for (var gx = Math.floor((t.x - r) / 10); gx <= Math.floor((t.x + r) / 10); gx++) for (var gy = Math.floor((t.y - r) / 10); gy <= Math.floor((t.y + r) / 10); gy++) { var k = gx + ',' + gy; (g[k] = g[k] || []).push(i); } }); return g; }

  // ------------------------------------------------------------------ ball flight
  function aero(v, w, out) { // v = air-relative velocity, w = spin vector (rad/s) -> acceleration
    var sp = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]); if (sp < 0.01) { out[0] = out[1] = 0; out[2] = -G; return; }
    var wm = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]), S = BALL_R * wm / sp;
    var Cd = 0.235 + 0.16 * S, Cl = wm > 0.01 ? Math.min(0.34, 0.56 * Math.pow(S, 0.42)) : 0;
    var cx = w[1] * v[2] - w[2] * v[1], cy = w[2] * v[0] - w[0] * v[2], cz = w[0] * v[1] - w[1] * v[0], cm = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
    var kd = KAIR * Cd * sp, kl = KAIR * Cl * sp * sp / cm;
    out[0] = -kd * v[0] + kl * cx; out[1] = -kd * v[1] + kl * cy; out[2] = -kd * v[2] + kl * cz - G;
  }
  function spinVec(dx, dy, rpm, tilt) { // backspin about (d x z), tilted: positive tilt curves right
    var w = rpm * 0.10472, bx = dy, by = -dx; // d x z for d=(dx,dy,0)
    return [w * Math.cos(tilt) * bx, w * Math.cos(tilt) * by, -w * Math.sin(tilt)];
  }
  // pure flight over flat ground, used to calibrate club speeds and by tests
  function flatCarry(speed, launchDeg, rpm, tilt, wind) {
    var la = launchDeg * Math.PI / 180, p = [0, 0, 0], v = [0, speed * Math.cos(la), speed * Math.sin(la)], w = spinVec(0, 1, rpm, tilt || 0), a = [0, 0, 0], vr = [0, 0, 0], t = 0, apex = 0;
    wind = wind || [0, 0];
    while (t < 20) {
      var ws = clamp(0.35 + 0.065 * p[2], 0.35, 1.25); vr[0] = v[0] - wind[0] * ws; vr[1] = v[1] - wind[1] * ws; vr[2] = v[2];
      aero(vr, w, a); v[0] += a[0] * DT; v[1] += a[1] * DT; v[2] += a[2] * DT; p[0] += v[0] * DT; p[1] += v[1] * DT; p[2] += v[2] * DT;
      var dec = Math.exp(-DT / 22); w[0] *= dec; w[1] *= dec; w[2] *= dec; t += DT; apex = Math.max(apex, p[2]);
      if (p[2] < 0 && v[2] < 0) break;
    }
    return { carry: Math.hypot(p[0], p[1]), x: p[0], y: p[1], apex: apex, t: t, vland: Math.hypot(v[0], v[1], v[2]), angle: Math.atan2(-v[2], Math.hypot(v[0], v[1])) * 180 / Math.PI };
  }
  var SPEED = null;
  function clubSpeeds() { // ball speed per club so full power carries the table distance (bisection, cached)
    if (SPEED) return SPEED; SPEED = {};
    CLUBS.forEach(function (c) { if (c.putter) return; var lo = 10, hi = 110, tgt = c.carry / YD; for (var k = 0; k < 28; k++) { var mid = (lo + hi) / 2; if (flatCarry(mid, c.launch, c.spin).carry < tgt) lo = mid; else hi = mid; } SPEED[c.id] = (lo + hi) / 2; });
    return SPEED;
  }
  // trackball zones -> shot. b = back zone, f = forward zone, each -1 (left) / 0 (straight) / +1 (right).
  // The stroke line from the back point to the forward point sets the start line (straight through = push/pull, no curve);
  // the bend between the back roll and the forward roll sets the curve (forward right of the back line = fade/slice).
  // Returns the deterministic input fields: path (curve) and aimOff (start line, added to the aim).
  var ZNAMES = { '-1,-1': 'Hook', '-1,0': 'Push draw', '-1,1': 'Push', '0,-1': 'Pull draw', '0,0': 'Straight', '0,1': 'Push fade', '1,-1': 'Pull', '1,0': 'Pull fade', '1,1': 'Slice' };
  // trackball zones from the thumb's movement (round 12b; screen px, +x right, +y down = back). A side zone starts ~13 deg off
  // straight (it was 22 deg and judged from the end point only, so a phone thumb rarely got a curve); putts keep a 22 deg dead zone so
  // a putt isn't shaped by accident. Pure, so the tests and the page share it.
  var ZONE_DEG = 13, ZONE_DEG_PUTT = 22;
  function zoneOf(dx, dy, putt, minLen) { if (Math.hypot(dx, dy) < (minLen == null ? 8 : minLen)) return 0; var a = Math.atan2(dx, Math.abs(dy) + 1e-6) * 180 / Math.PI, lim = putt ? ZONE_DEG_PUTT : ZONE_DEG; return a < -lim ? -1 : a > lim ? 1 : 0; }
  // the back roll's zone from its dominant direction: the first ~60% of the roll counts 70%, the whole roll 30% (a thumb that drifts back
  // toward straight at the end still reads as the side it set off on). pts = the back-roll samples from touch-down.
  function backZone(pts, putt) {
    if (!pts || pts.length < 2) return 0; var p0 = pts[0], D = 0, lo = p0, i; for (i = 1; i < pts.length; i++) if (pts[i].y - p0.y > D) { D = pts[i].y - p0.y; lo = pts[i]; }
    if (D < 8) return 0; var p6 = lo; for (i = 1; i < pts.length; i++) if (pts[i].y - p0.y >= 0.6 * D) { p6 = pts[i]; break; }
    var ax = p6.x - p0.x, ay = p6.y - p0.y, al = Math.hypot(ax, ay) || 1, bx = lo.x - p0.x, by = lo.y - p0.y, bl = Math.hypot(bx, by) || 1;
    return zoneOf(0.7 * ax / al + 0.3 * bx / bl, 0.7 * ay / al + 0.3 * by / bl, putt, 0);
  }
  // the forward zone over the short fire window: from where the thumb turned forward to the fire point, blended with the direction of
  // the last ~50 ms (vx, vy); a short flick only needs 5 px to count
  function fwdZone(dx, dy, vx, vy, putt) { var l = Math.hypot(dx, dy); if (l < 5) return 0; var ux = dx / l, uy = dy / l, vl = Math.hypot(vx || 0, vy || 0); if (vl > 1e-6) { ux = 0.5 * ux + 0.5 * vx / vl; uy = 0.5 * uy + 0.5 * vy / vl; } return zoneOf(ux, uy, putt, 0); }
  // Dec 16 2026 (Steve, trackball: "Down right then swing right. Not moving right" · "move around these blocks with skill" · "Top golf
  // movement"): full swings shape by HOW FAR the strokes angle, not just which of three zones. Back roll angle ba and forward roll angle fa
  // (degrees, + = right): past a 4 deg dead zone each counts up to 1 at 26 deg. Curve = (F + B) x 0.75 (a full hook or slice now bends
  // ~1.6x the old one, enough to wrap a ball round a butte); start line = (F - B) x 0.035. Putts keep the zones.
  function angleOf(dx, dy) { return Math.hypot(dx, dy) < 5 ? 0 : Math.atan2(dx, Math.abs(dy) + 1e-6) * 180 / Math.PI; }
  function backAngle(pts) {
    if (!pts || pts.length < 2) return 0; var p0 = pts[0], D = 0, lo = p0, i; for (i = 1; i < pts.length; i++) if (pts[i].y - p0.y > D) { D = pts[i].y - p0.y; lo = pts[i]; }
    if (D < 8) return 0; var p6 = lo; for (i = 1; i < pts.length; i++) if (pts[i].y - p0.y >= 0.6 * D) { p6 = pts[i]; break; }
    var ax = p6.x - p0.x, ay = p6.y - p0.y, al = Math.hypot(ax, ay) || 1, bx = lo.x - p0.x, by = lo.y - p0.y, bl = Math.hypot(bx, by) || 1;
    return angleOf(10 * (0.7 * ax / al + 0.3 * bx / bl), 10 * (0.7 * ay / al + 0.3 * by / bl)); // unit vector x10: angleOf ignores moves under 5 px
  }
  function fwdAngle(dx, dy, vx, vy) { var l = Math.hypot(dx, dy); if (l < 5) return 0; var ux = dx / l, uy = dy / l, vl = Math.hypot(vx || 0, vy || 0); if (vl > 1e-6) { ux = 0.5 * ux + 0.5 * vx / vl; uy = 0.5 * uy + 0.5 * vy / vl; } return angleOf(ux * 10, uy * 10); }
  // Dec 25 2026 (Steve: "It went left, and I didn't think I hit it left"): the first 8 degrees of tilt are straight (was 4) and the curve starts gently; full hook / slice at 28 (was 26)
  function angleShot(ba, fa) {
    var k = function (a) { var m = Math.abs(a || 0); var t = Math.min(1, Math.max(0, (m - 8) / 20)); return t && Math.sign(a) * t * (0.6 + 0.4 * t); }, B = k(ba), F = k(fa), curve = (F + B) * 0.75, start = (F - B) * 0.035;
    var nm = Math.abs(curve) < 0.08 ? (Math.abs(start) < 0.012 ? 'Straight' : start > 0 ? 'Push' : 'Pull') : (Math.abs(start) >= 0.02 ? (start > 0 ? 'Push ' : 'Pull ') : '') + (curve > 0 ? (curve > 0.6 ? 'slice' : 'fade') : (curve < -0.6 ? 'hook' : 'draw'));
    nm = nm.charAt(0).toUpperCase() + nm.slice(1);
    return { path: curve, aimOff: start, name: nm, B: B, F: F };
  }
  function zoneShot(b, f, putt) {
    b = b < 0 ? -1 : b > 0 ? 1 : 0; f = f < 0 ? -1 : f > 0 ? 1 : 0;
    var curve = f + b, start = f - b;
    return { path: putt ? curve * 0.25 : curve * 0.45, aimOff: putt ? start * 0.01 : start * 0.03, name: putt ? (curve || start ? (start + curve > 0 ? 'Putt right' : 'Putt left') : 'Putt') : ZNAMES[b + ',' + f], b: b, f: f };
  }
  function pathShape(p) { var a = Math.abs(p); if (a < 0.14) return 'Straight'; if (a < 0.5) return p < 0 ? 'Draw' : 'Fade'; return p < 0 ? 'Hook' : 'Slice'; }

  // max roll-out distance of a full putt for this lie/distance (the putting scale)
  function puttScale(dist) { return clamp(dist * 1.45 + 1.4, 2.2, 32); }
  function puttScaleP(dist) { return clamp(dist * 1.5 + 1.8, 2.4, 60); }
  function puttSpeed(dist, surf) { var mu = SURF[surf] ? SURF[surf].roll : SURF.green.roll; return Math.sqrt(2 * mu * G * (5 / 7) * dist) + 0.02; }

  // simulate one shot on hole H from start {x,y,lie}. input {club, aim, power, path, type}. wind [wx, wy] m/s. r = rng or null (no noise)
  function simulate(H, start, input, wind, r, opt) {
    opt = opt || {}; var dt = opt.coarse ? DT * 4 : DT, sampleN = opt.coarse ? 1 : SAMPLE; // coarse: 4x step for cheap previews
    if (H.kind === 'putt') pgrid(H); // putting holes roll on the sampled grid (built once per hole)
    var club = CLUB[input.club] || CLUB['7I'], lie = LIES[start.lie] || LIES.fairway, type = TYPES[input.type] || TYPES.normal;
    var power = clamp(+input.power || 0, 0, 1.12), path = clamp(+input.path || 0, -1.5, 1.5), aim = +input.aim || 0;
    var ev = [], samples = [], res = { events: ev, samples: samples, club: club.id };
    var p = [start.x, start.y, heightAt(H, start.x, start.y)], v = [0, 0, 0], w = [0, 0, 0], t = 0, a = [0, 0, 0], vr = [0, 0, 0];
    var noiseP = 0, noiseA = 0;
    if (r) { var acc = lie.acc + Math.max(0, power - 1) * 0.6; noiseP = gauss(r) * acc; noiseA = gauss(r) * acc * 0.6; }
    var mode = 'fly';
    if (club.putter) {
      var dPin = H.kind === 'putt' ? puttRemain(H, start.x, start.y) : Math.hypot(H.pin.x - start.x, H.pin.y - start.y), sc = H.kind === 'putt' ? puttScaleP(dPin) : puttScale(dPin);
      var target = sc * Math.min(power, 1.08) * (1 + noiseP * 0.15), sp0;
      if (H.kind === 'putt') { var sl = surfaceAt(H, start.x, start.y); sp0 = target > 0.02 ? Math.sqrt(2 * G * (5 / 7) * (PSURF.green.roll * target + (sl === 'sand' ? PSURF.sand.roll * Math.min(target * 0.1, 0.22) : 0))) + 0.02 : 0; } // the stroke rolls `target` on the putting surface; from sand it has to plough out first (a firm stroke escapes, a soft one stays)
      else { var ps0 = surfaceAt(H, start.x, start.y), muOf = function (k) { return ((H.surfT && H.surfT[k]) || SURF[k] || SURF.green).roll; }, mu0 = muOf(ps0);
        // Dec 31 2026 (Steve's picture, "How is this put made?"): from the fringe or longer grass the pace used to be set as if the whole putt ran on that slower
        // turf, so the ball came onto the green about twice as hot. Now it is the pace that rolls `target` over the turf that is really on the way.
        if (ps0 !== 'green' && target > 0.02) { var pdir = aim + path * 0.025, mSum = 0, mN = Math.max(1, Math.ceil(target / 0.1)), onG = false; for (var mi = 0; mi < mN; mi++) { var mq = (mi + 0.5) / mN * target, mk = onG ? 'green' : surfaceAt(H, start.x + Math.sin(pdir) * mq, start.y + Math.cos(pdir) * mq); if (mk === 'green') onG = true; mSum += mk === 'fringe' || mk === 'green' || mk === ps0 ? muOf(mk) : mu0; } mu0 = mSum / mN; }
        sp0 = target > 0.02 ? Math.sqrt(2 * mu0 * G * (5 / 7) * target) + 0.02 : 0; } // = puttSpeed on this hole's turf
      var dir = aim + path * 0.025 + noiseA * 0.03;
      v = [Math.sin(dir) * sp0, Math.cos(dir) * sp0, 0]; mode = 'roll';
      ev.push({ t: 0, type: 'launch', x: p[0], y: p[1], z: p[2], putt: true, speed: sp0 });
      res.puttTarget = target;
    } else {
      var S = clubSpeeds()[club.id], spd = S * Math.pow(power, 0.92) * (1 + noiseP) * type.spd * (club.id === 'DR' && start.lie !== 'tee' ? 0.9 : 1);
      if (start.lie === 'sand' && club.i >= CLUB.PW.i) spd *= 1.04; // wedges splash out cleanly
      spd *= lie.spd;
      var SP = SPINS[input.spin] || SPINS.none; spd *= SP.spd;
      var la = (club.launch * type.launch + (club.i >= CLUB.PW.i ? type.add : type.add * 0.35)) * (0.86 + 0.14 * Math.min(1, power)) + (start.lie === 'rough' || start.lie === 'deep' ? 2 : 0) + SP.launch;
      if (start.lie === 'plugged') la += 6;
      if ((start.lie === 'sand' || start.lie === 'plugged') && club.i >= CLUB.PW.i) la += 4 + 6 * (1 - Math.min(1, power)); // round 12: a splash with a wedge pops up softly (the shorter the swing, the higher)
      var rpm = club.spin * type.spin * lie.spin * (0.55 + 0.45 * Math.min(1, power)) * SP.spin;
      var p2 = path + noiseA;
      var tilt = p2 * 0.42; // spin axis tilt: up to ~24 degrees at a full hook/slice
      var dir2 = aim - p2 * 0.045; // a draw starts right of the aim line and curves back
      var lr = la * Math.PI / 180, dx = Math.sin(dir2), dy = Math.cos(dir2);
      v = [dx * spd * Math.cos(lr), dy * spd * Math.cos(lr), spd * Math.sin(lr)]; w = spinVec(dx, dy, rpm, tilt);
      ev.push({ t: 0, type: 'launch', x: p[0], y: p[1], z: p[2], speed: spd, launch: la, rpm: rpm });
      res.launch = { speed: spd, angle: la, rpm: rpm };
    }
    var sampleK = 0, lastTree = -1, apexDone = false, bounces = 0, landed = null, out = null, pinHit = false;
    var maxT = opt.maxT || 45, ground, surf, last = [p[0], p[1]], inWater = null;
    var sb0 = !club.putter && (start.lie === 'sand' || start.lie === 'plugged') ? bunkerAt(H, start.x, start.y) : null, startBk = sb0 && sb0.q < 1 ? sb0.b : null; // playing out of this bunker (its face can catch a low shot)
    samples.push(p[0], p[1], p[2]);
    while (t < maxT) {
      t += dt;
      if (mode === 'fly') {
        var hag = p[2] - heightAt(H, p[0], p[1]), ws = clamp(0.35 + 0.065 * Math.max(0, hag), 0.35, 1.25);
        vr[0] = v[0] - wind[0] * ws; vr[1] = v[1] - wind[1] * ws; vr[2] = v[2];
        aero(vr, w, a);
        v[0] += a[0] * dt; v[1] += a[1] * dt; v[2] += a[2] * dt;
        last[0] = p[0]; last[1] = p[1];
        p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
        var dec = Math.exp(-dt / 22); w[0] *= dec; w[1] *= dec; w[2] *= dec;
        if (!apexDone && v[2] < 0) { apexDone = true; ev.push({ t: t, type: 'apex', x: p[0], y: p[1], z: p[2] }); res.apex = p[2] - heightAt(H, start.x, start.y); }
        // trees
        var gk = Math.floor(p[0] / 10) + ',' + Math.floor(p[1] / 10), cell = H.grid[gk];
        if (cell) for (var ti = 0; ti < cell.length; ti++) {
          var tr = H.trees[cell[ti]]; if (cell[ti] === lastTree) continue;
          var tdx = p[0] - tr.x, tdy = p[1] - tr.y, hd = Math.sqrt(tdx * tdx + tdy * tdy); if (hd > tr.R + 0.5) continue;
          var gz = heightAt(H, tr.x, tr.y), rz = p[2] - gz;
          if (hd < tr.trunkR + BALL_R && rz < tr.base + 0.6 && rz > 0) { // trunk: hard rebound
            var nx = tdx / (hd || 1), ny = tdy / (hd || 1), vn = v[0] * nx + v[1] * ny;
            if (vn < 0) { v[0] -= 1.5 * vn * nx; v[1] -= 1.5 * vn * ny; v[0] *= 0.6; v[1] *= 0.6; v[2] *= 0.7; }
            lastTree = cell[ti]; ev.push({ t: t, type: 'tree', trunk: true, tree: cell[ti], x: p[0], y: p[1], z: p[2] }); w[0] *= 0.3; w[1] *= 0.3; w[2] *= 0.3; break;
          }
          var eu = hd / tr.R, ez = (rz - tr.cz) / tr.Rz;
          if (eu * eu + ez * ez < 1) { // canopy: leaves and branches knock it down
            var keep = r ? 0.25 + r() * 0.35 : 0.42, sw = r ? (r() - 0.5) * 0.9 : 0.2;
            var hv0 = v[0], hv1 = v[1]; v[0] = (hv0 * Math.cos(sw) - hv1 * Math.sin(sw)) * keep; v[1] = (hv0 * Math.sin(sw) + hv1 * Math.cos(sw)) * keep; v[2] = Math.min(v[2] * keep, 1.5) - (r ? r() * 2 : 1);
            w[0] *= 0.2; w[1] *= 0.2; w[2] *= 0.2; lastTree = cell[ti];
            ev.push({ t: t, type: 'tree', leaf: true, tree: cell[ti], x: p[0], y: p[1], z: p[2] }); break;
          }
        }
        // flagstick
        if (!pinHit) { var pdx = p[0] - H.pin.x, pdy = p[1] - H.pin.y; if (pdx * pdx + pdy * pdy < 0.0009 && p[2] - heightAt(H, H.pin.x, H.pin.y) < 2.3) { pinHit = true; v[0] *= -0.22; v[1] *= -0.22; v[2] = Math.min(v[2], 0) * 0.5; ev.push({ t: t, type: 'pin', x: p[0], y: p[1], z: p[2] }); } }
        ground = heightAt(H, p[0], p[1]);
        surf = surfaceAt(H, p[0], p[1]);
        if (surf === 'water' && p[2] <= H.waterLevel) { out = 'water'; inWater = [p[0], p[1]]; p[2] = H.waterLevel; ev.push({ t: t, type: 'splash', x: p[0], y: p[1], z: H.waterLevel, speed: Math.hypot(v[0], v[1], v[2]) }); if (!landed) landed = [p[0], p[1]]; break; }
        var lipE = p[2] <= ground && startBk && !landed && !res.lip ? bkEval(startBk, p[0], p[1]) : null;
        if (lipE && lipE.q > 0.9 && lipE.t < 0.8 && lipE.w > 0.2 && v[0] * (p[0] - startBk.x) + v[1] * (p[1] - startBk.y) > 0) { // round 12: a low shot out of the bunker hits its own face and drops back in
          res.lip = true; ev.push({ t: t, type: 'lip', x: p[0], y: p[1], z: ground, speed: Math.hypot(v[0], v[1], v[2]) });
          v[0] *= -0.1; v[1] *= -0.1; v[2] = Math.max(0.4, Math.abs(v[2]) * 0.12); w[0] *= 0.1; w[1] *= 0.1; w[2] *= 0.1; p[2] = ground + 0.01;
        }
        else if (p[2] <= ground && t < 0.07 && !landed && v[2] > 0) { p[2] = ground + 0.002; } // clear a bunker lip / tee box edge right after impact
        else if (p[2] <= ground) {
          p[2] = ground;
          var first = !landed; if (first) { landed = [p[0], p[1]]; res.carryPt = [p[0], p[1]]; }
          if (surf === 'ob') { out = 'ob'; ev.push({ t: t, type: first ? 'land' : 'bounce', surf: surf, x: p[0], y: p[1], z: p[2] }); ev.push({ t: t, type: 'ob', x: p[0], y: p[1], z: p[2] }); break; }
          var hs = Math.hypot(v[0], v[1]);
          // dunk: straight into the cup
          var cdx = p[0] - H.pin.x, cdy = p[1] - H.pin.y;
          if (cdx * cdx + cdy * cdy < (CUP_R + 0.006) * (CUP_R + 0.006) && hs < 7) { ev.push({ t: t, type: 'land', surf: surf, x: p[0], y: p[1], z: p[2] }); ev.push({ t: t, type: 'cup', dunk: true, x: H.pin.x, y: H.pin.y, z: p[2] }); out = 'cup'; p[0] = H.pin.x; p[1] = H.pin.y; p[2] -= 0.08; break; }
          var n = normalAt(H, p[0], p[1]), sp = (H.surfT && H.surfT[surf]) || SURF[surf], vn2 = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
          var spd2 = Math.hypot(v[0], v[1], v[2]), inAng = Math.asin(clamp(-vn2 / (spd2 || 1), -1, 1));
          // fried egg (round 12): a steep, fast landing in a bunker can plug; the chance grows with steepness and speed, and is decided by a
          // hash of the landing spot (deterministic, and it leaves the swing's random stream alone)
          var plugP = surf === 'sand' && first ? (inAng > 1.0 && spd2 > 24 ? 1 : clamp((inAng - 0.68) / 0.45, 0, 1) * clamp((spd2 - 12) / 16, 0, 1) * 0.32) : 0;
          if (plugP > 0) { var pb = bunkerAt(H, p[0], p[1]); if (!pb || pb.q >= 1) plugP = 0; }
          if (plugP > 0 && h2(Math.round(p[0] * 997), Math.round(p[1] * 991), H.seed + 17) < plugP) { // fried egg
            ev.push({ t: t, type: 'land', surf: surf, x: p[0], y: p[1], z: p[2] }); ev.push({ t: t, type: 'sand', plugged: true, x: p[0], y: p[1], z: p[2] }); res.plugged = true; mode = 'rest'; break;
          }
          ev.push({ t: t, type: first ? 'land' : 'bounce', surf: surf, x: p[0], y: p[1], z: p[2], speed: spd2 });
          if (surf === 'sand' && first) ev.push({ t: t, type: 'sand', x: p[0], y: p[1], z: p[2] });
          bounces++;
          var tx = v[0] - vn2 * n[0], ty = v[1] - vn2 * n[1], tz = v[2] - vn2 * n[2];
          var e = sp.e * clamp(1.15 - spd2 / 90, 0.45, 1.1), keepT = 1 - Math.min(0.92, sp.fr * (first ? 1 : 0.6) * (1 + (surf === 'green' || surf === 'fringe' ? 0.9 : 0.3) * Math.sin(inAng)));
          // backspin bites: with a wedge on the green the ball checks and can even suck back
          var tm = Math.hypot(tx, ty, tz) || 1, back = Math.hypot(w[0], w[1], w[2]) * BALL_R * sp.grab * (first ? 0.3 : 0.1);
          var sideSign = (w[0] * ty - w[1] * tx) >= 0 ? 1 : -1; // spin axis vs travel: positive = backspin for this direction
          var newT = tm * keepT - back * sideSign;
          newT = Math.max(newT, -Math.min(tm * 0.3, 0.9));
          var k = newT / tm;
          v[0] = tx * k - vn2 * e * n[0]; v[1] = ty * k - vn2 * e * n[1]; v[2] = tz * k - vn2 * e * n[2];
          w[0] *= 0.45; w[1] *= 0.45; w[2] *= 0.45;
          p[2] = ground + 0.001;
          if (-vn2 * e < 1.1 || bounces > 12) { mode = 'roll'; ev.push({ t: t, type: 'roll', surf: surf, x: p[0], y: p[1], z: p[2] }); v[2] = 0; }
        }
      } else if (mode === 'roll') {
        surf = surfaceAt(H, p[0], p[1]);
        var sp3 = (H.surfT && H.surfT[surf]) || SURF[surf] || SURF.rough, gr = gradAt(H, p[0], p[1]);
        var spd3 = Math.hypot(v[0], v[1]);
        var gk = H.kind === 'putt' ? (surf === 'bank' || surf === 'rail' || surf === 'rough' ? 1 : 0.7) : (surf === 'green' || surf === 'fringe') ? 0.55 : 1; // arcade greens: break is real but gentler than a tour green
        var ax = -G * (5 / 7) * gr[0] * gk, ay = -G * (5 / 7) * gr[1] * gk, slope = Math.hypot(ax, ay), fric = sp3.roll * G * (5 / 7);
        if (spd3 < 0.025 && slope < fric * 1.35) { mode = 'rest'; break; }
        if (spd3 > 1e-6) { ax -= fric * v[0] / spd3; ay -= fric * v[1] / spd3; }
        if (surf === 'green' || surf === 'fringe') { var fdx = H.pin.x - p[0], fdy = H.pin.y - p[1], fd = Math.hypot(fdx, fdy); if (club.putter && fd < 0.3 && fd > 1e-4 && spd3 < 1.3 && !res.lipped) { var fk = 5 * (1 - fd / 0.3) * (1.3 - spd3); ax += fdx / fd * fk; ay += fdy / fd * fk; } }
        var nvx = v[0] + ax * dt, nvy = v[1] + ay * dt;
        if (spd3 > 1e-6 && nvx * v[0] + nvy * v[1] < 0 && slope < fric) { v[0] = v[1] = 0; mode = 'rest'; break; }
        v[0] = nvx; v[1] = nvy;
        last[0] = p[0]; last[1] = p[1];
        p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] = heightAt(H, p[0], p[1]);
        if (H.kind === 'putt') { var sfk = surfaceAt(H, p[0], p[1]); if (sfk === 'rail' || (sfk === 'ob' && zoneF(H, p[0], p[1]) >= 0.5)) { // the kerb on top of the bank: it bounces back in
          var en = edgeN(H, p[0], p[1]), evn = v[0] * en[0] + v[1] * en[1]; p[0] = last[0]; p[1] = last[1]; p[2] = heightAt(H, p[0], p[1]);
          if (evn > 0) { v[0] -= 1.5 * evn * en[0]; v[1] -= 1.5 * evn * en[1]; v[0] *= 0.85; v[1] *= 0.85; ev.push({ t: t, type: 'rail', x: p[0], y: p[1], z: p[2], speed: evn }); } } }
        if (H.def.posts) H.def.posts.forEach(function (q) { var dx = p[0] - q[0], dy = p[1] - q[1], dd = Math.hypot(dx, dy), rr = q[2] + BALL_R; if (dd < rr && dd > 1e-6) { var nx = dx / dd, ny = dy / dd, vn = v[0] * nx + v[1] * ny; p[0] = q[0] + nx * rr; p[1] = q[1] + ny * rr; if (vn < 0) { v[0] -= 1.6 * vn * nx; v[1] -= 1.6 * vn * ny; v[0] *= 0.7; v[1] *= 0.7; ev.push({ t: t, type: 'tree', trunk: true, x: p[0], y: p[1], z: p[2] }); } } });
        // the cup: drop if slow enough, lip out if a bit too fast
        var qx = H.pin.x - last[0], qy = H.pin.y - last[1], sx = p[0] - last[0], sy = p[1] - last[1], sl = sx * sx + sy * sy;
        var tt = sl > 0 ? clamp((qx * sx + qy * sy) / sl, 0, 1) : 0, mx = last[0] + sx * tt - H.pin.x, my = last[1] + sy * tt - H.pin.y, md = Math.sqrt(mx * mx + my * my);
        var capR = CUP_R + (club.putter && Math.hypot(v[0], v[1]) < 0.5 ? 0.016 : 0.006); // slow putts: the cup plays a touch wider
        if (md >= capR) res.inCup = false;
        else if (!res.inCup) {
          // how centrally the ball's line crosses the cup (perpendicular distance of the travel line from the centre), not where it first touches the rim
          var spdC = Math.hypot(v[0], v[1]), perp = spdC > 1e-6 ? Math.abs((H.pin.x - p[0]) * v[1] - (H.pin.y - p[1]) * v[0]) / spdC : md;
          var off = Math.min(1, perp / capR), cap = Math.max(1.0, 1.1 * Math.sqrt(Math.max(0, 1 - off * off)) + 0.32); // dead centre takes ~1.4 m/s (a putt that would finish ~2.5 m past)
          if (spdC < cap) { ev.push({ t: t, type: 'cup', x: H.pin.x, y: H.pin.y, z: p[2], speed: spdC }); out = 'cup'; p[0] = H.pin.x; p[1] = H.pin.y; p[2] -= 0.08; break; }
          if (!res.lipped && spdC < cap + 1.1) { res.lipped = true; var cr = (mx * v[1] - my * v[0]) >= 0 ? 1 : -1, ang = cr * (0.6 + 0.6 * (1 - off)), c2 = Math.cos(ang), s2 = Math.sin(ang); var lx = v[0] * c2 - v[1] * s2, ly = v[0] * s2 + v[1] * c2; v[0] = lx * 0.55; v[1] = ly * 0.55; ev.push({ t: t, type: 'lipout', x: H.pin.x, y: H.pin.y, z: p[2] }); }
          res.inCup = true;
        }
        var s2f = surfaceAt(H, p[0], p[1]);
        if (s2f === 'water') { out = 'water'; inWater = [p[0], p[1]]; p[2] = H.waterLevel; ev.push({ t: t, type: 'splash', x: p[0], y: p[1], z: H.waterLevel, speed: Math.hypot(v[0], v[1]), roll: true }); if (!landed) landed = [p[0], p[1]]; break; }
        if (s2f === 'ob') { out = 'ob'; ev.push({ t: t, type: 'ob', x: p[0], y: p[1], z: p[2] }); break; }
        if (surf !== s2f && s2f === 'sand') ev.push({ t: t, type: 'sand', rolled: true, x: p[0], y: p[1], z: p[2] });
      }
      if (++sampleK % sampleN === 0) samples.push(p[0], p[1], p[2]);
    }
    samples.push(p[0], p[1], p[2]);
    var restSurf = surfaceAt(H, p[0], p[1]);
    res.out = out || 'ok';
    res.rest = { x: p[0], y: p[1], z: p[2], surf: out === 'water' ? 'water' : restSurf, lie: res.plugged ? 'plugged' : restSurf };
    res.time = t;
    res.total = Math.hypot(p[0] - start.x, p[1] - start.y);
    res.carry = landed ? Math.hypot(landed[0] - start.x, landed[1] - start.y) : res.total;
    res.waterEntry = inWater ? waterEntry(H, start, samples, inWater) : null;
    ev.push({ t: t, type: out === 'cup' ? 'holed' : 'rest', x: p[0], y: p[1], z: p[2], surf: res.rest.surf });
    res.dur = t;
    return res;
  }
  // where the ball last crossed into the hazard (walk the samples back from the splash)
  function waterEntry(H, start, samples, at) {
    for (var i = samples.length / 3 - 1; i > 0; i--) {
      var x = samples[i * 3], y = samples[i * 3 + 1], z = samples[i * 3 + 2];
      if (surfaceAt(H, x, y) !== 'water' && z < heightAt(H, x, y) + 30) return [x, y];
    }
    return [start.x, start.y];
  }
  // proper relief: on the line from the pin through the entry point, behind it, on dry land
  function dropPoint(H, entry, prev) {
    var dx = entry[0] - H.pin.x, dy = entry[1] - H.pin.y, L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    if (H.def && H.def.theme) { // Dec 8 2026, themed holes (long rivers, pools under canyon walls): the drop must be on ground you can stand on
      var flat = function (x, y) { var s = surfaceAt(H, x, y); if (s === 'water' || s === 'ob' || s === 'green' || waterQ(H, x, y) <= 1.15) return null; var g = gradAt(H, x, y); return g[0] * g[0] + g[1] * g[1] < 0.1225 ? s : null; };
      var lieOf = function (s) { return s === 'tee' ? 'fairway' : s; };
      for (var d0 = 0; d0 <= 25; d0 += 0.5) { var s0 = flat(entry[0] + dx * (d0 + 2), entry[1] + dy * (d0 + 2)); if (s0 && surfaceAt(H, entry[0] + dx * d0, entry[1] + dy * d0) !== 'water') return { x: entry[0] + dx * (d0 + 2), y: entry[1] + dy * (d0 + 2), lie: lieOf(s0) }; } // behind where it went in, on the line from the pin
      for (var r1 = 2; r1 <= 32; r1 += 1) { var bestS = null, bestX = 0, bestY = 0, bestD = -1; // else beside where it went in: the nearest good ground that is no nearer the hole
        for (var a1 = 0; a1 < 24; a1++) { var x1 = entry[0] + Math.cos(a1 / 24 * 6.283185307) * r1, y1 = entry[1] + Math.sin(a1 / 24 * 6.283185307) * r1, dp = Math.hypot(x1 - H.pin.x, y1 - H.pin.y); if (dp < L - 0.5) continue; var s1 = flat(x1, y1); if (s1 && dp > bestD) { bestS = s1; bestX = x1; bestY = y1; bestD = dp; } }
        if (bestS) return { x: bestX, y: bestY, lie: lieOf(bestS) }; }
      return { x: prev.x, y: prev.y, lie: prev.lie };
    }
    for (var d = 0; d < 120; d += 0.5) {
      var x = entry[0] + dx * d, y = entry[1] + dy * d, s = surfaceAt(H, x, y);
      if (s !== 'water' && s !== 'ob' && waterQ(H, x, y) > 1.12) { var x2 = x + dx * 2, y2 = y + dy * 2, s2 = surfaceAt(H, x2, y2); if (s2 !== 'water' && s2 !== 'ob') return { x: x2, y: y2, lie: s2 === 'sand' ? 'sand' : s2 === 'tee' ? 'fairway' : s2 }; return { x: x, y: y, lie: s }; }
    }
    return { x: prev.x, y: prev.y, lie: prev.lie };
  }

  // ------------------------------------------------------------------ wind
  function windFor(state, shotNo) { // base wind per hole, small gusts per shot (deterministic)
    var D0 = state.cid !== 'putt' && state.holes ? COURSE.holes[state.holes[state.h]] : null; // links holes (Padre Dunes) blow harder: 7-23 mph
    var r = rng(hashStr(state.seed + ':w:' + state.h)), sp = D0 && D0.links ? 3.2 + r() * 7 : D0 && D0.theme === 'desert' ? 2 + r() * 7 : 1 + r() * 6.5, dir = r() * 6.283;
    var g = rng(hashStr(state.seed + ':g:' + state.h + ':' + shotNo)), gs = 1 + (g() - 0.5) * 0.35, gd = (g() - 0.5) * 0.3;
    var s = sp * gs, d = dir + gd;
    return { x: Math.sin(d) * s, y: Math.cos(d) * s, speed: s, mph: s * 2.23694, dir: d };
  }

  // ------------------------------------------------------------------ rules + match state
  function scoreName(strokes, par) {
    if (strokes === 1) return 'Ace';
    var d = strokes - par;
    return d <= -3 ? 'Albatross' : d === -2 ? 'Eagle' : d === -1 ? 'Birdie' : d === 0 ? 'Par' : d === 1 ? 'Bogey' : d === 2 ? 'Double bogey' : d === 3 ? 'Triple bogey' : '+' + d;
  }
  function strokeLimit(par) { return par * 2 + 1; }
  var COLORS = ['#ffffff', '#ffd23f', '#ff6b3d', '#3fc1ff', '#b6ff3f', '#ff4fa3', '#a970ff', '#2ee6c8']; // up to 8 players
  function newMatch(o) {
    o = o || {};
    var players = (o.players && o.players.length ? o.players : [{ name: 'Player 1' }]).slice(0, 8).map(function (p, i) { return { name: String(p.name || 'Player ' + (i + 1)).slice(0, 14), color: p.color || COLORS[i] }; });
    var pk = pcourseKey(o.course || (o.opts && o.opts.course)), cid = pk ? 'putt' : 'main'; // putting: 'famous' | 'classic' | 'putt18' ('putt' = Famous Nine)
    var mk = pk ? null : mcourseKey(o.course || (o.opts && o.opts.course)) || 'main'; // full swings (round 13): 'resaca' | 'padre' | 'ranch18'; 'main' = the old 3-hole slice
    var holes = o.holes || (pk ? PCOURSES[pk].holes.slice() : MCOURSES[mk].holes.slice());
    var s = { v: 1, seed: String(o.seed == null ? 'lsl' : o.seed), course: pk ? PCOURSES[pk].name : MCOURSES[mk].name, cid: cid, pk: pk, holes: holes, players: players, opts: { skins: !!(o.opts && o.opts.skins), ctp: !(o.opts && o.opts.ctp === false), practice: !!(o.opts && o.opts.practice), course: pk || mk },
      h: 0, order: players.map(function (_, i) { return i; }), balls: [], scores: players.map(function () { return []; }), style: players.map(function () { return []; }), styleLog: [], ctp: {}, skins: { won: players.map(function () { return 0; }), carry: 0, log: [] },
      turn: 0, shotNo: 0, log: [], over: false };
    startHole(s);
    return s;
  }
  function pinFor(s, hi) { var H = hole(s.holes[hi], s.cid), r = rng(hashStr(s.seed + ':pin:' + hi)); var k = Math.floor(r() * H.def.pins.length); return { x: H.def.pins[k][0], y: H.def.pins[k][1], k: k }; }
  function startHole(s) {
    var H = hole(s.holes[s.h], s.cid); var pn = pinFor(s, s.h); s.pin = { x: pn.x, y: pn.y };
    s.balls = s.players.map(function () { return { x: H.tee.x, y: H.tee.y, lie: 'tee', strokes: 0, done: false, picked: false, prev: null, style: 0 }; });
    s.turn = nextTurn(s);
  }
  function holeOf(s) { var H = hole(s.holes[s.h], s.cid); H.pin = s.pin || H.pin; return H; }
  function distToPin(s, p) { var b = s.balls[p], H = holeOf(s); return Math.hypot(H.pin.x - b.x, H.pin.y - b.y); }
  function nextTurn(s) { // everybody tees off in honour order, then farthest from the hole plays
    var best = -1, bd = -1;
    for (var k = 0; k < s.order.length; k++) { var i = s.order[k], b = s.balls[i]; if (!b || b.done || b.picked) continue; var d = b.strokes === 0 ? 1e6 - k : distToPin(s, i); if (d > bd + 1e-9) { bd = d; best = i; } }
    return best;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function suggestClub(s, p) {
    p = p == null ? s.turn : p; var b = s.balls[p], H = holeOf(s), d = distToPin(s, p), surf = b.lie;
    if (s.cid === 'putt') return 'PT';
    if (surf === 'green' || (surf === 'fringe' && d < 14) || (d < 9 && surf === 'fairway')) return 'PT';
    var dz = heightAt(H, H.pin.x, H.pin.y) - heightAt(H, b.x, b.y), eff = (d + dz * 0.9) * YD / ((LIES[b.lie] || LIES.fairway).spd);
    var cands = CLUBS.filter(function (c) { return !c.putter && (c.id !== 'DR' || b.lie === 'tee'); });
    var pick = cands[0];
    for (var i = cands.length - 1; i >= 0; i--) { if (cands[i].carry * 1.0 >= eff - (cands[i].i > CLUB.PW.i ? 2 : 6)) { pick = cands[i]; break; } }
    if (H.par > 3 && b.lie === 'tee') pick = d > 230 ? CLUB.DR : pick;
    return pick.id;
  }
  function aimAtPin(s, p) { var b = s.balls[p == null ? s.turn : p], H = holeOf(s); return Math.atan2(H.pin.x - b.x, H.pin.y - b.y); }
  // the full shot: validates, simulates, applies penalties / scoring / turn order. Returns { state, result }
  function applyShot(state, input) {
    if (state.over) throw new Error('match over');
    var s = clone(state), p = s.turn;
    if (input.p != null && input.p !== p) throw new Error('not your turn');
    var b = s.balls[p], H = holeOf(s);
    if (H.kind === 'putt' && input.club !== 'PT') input = Object.assign({}, input, { club: 'PT' });
    var wind = H.kind === 'putt' ? { x: 0, y: 0, speed: 0, mph: 0, dir: 0 } : windFor(s, s.shotNo), r = rng(hashStr(String(input.seed) + ':' + s.shotNo));
    var startD = Math.hypot(H.pin.x - b.x, H.pin.y - b.y), startLie = b.lie;
    var sim = simulate(H, { x: b.x, y: b.y, lie: b.lie }, input, [wind.x, wind.y], r);
    var prev = { x: b.x, y: b.y, lie: b.lie };
    b.strokes++;
    var penalty = 0, holed = false, drop = null;
    if (sim.out === 'water' && H.kind === 'putt') { penalty = 1; drop = { x: prev.x, y: prev.y, lie: prev.lie }; } // putting course: replay from the last spot
    else if (sim.out === 'water') { penalty = 1; drop = dropPoint(H, sim.waterEntry || [b.x, b.y], prev); b.x = drop.x; b.y = drop.y; b.lie = drop.lie; }
    else if (sim.out === 'ob') { penalty = 1; drop = { x: prev.x, y: prev.y, lie: prev.lie === 'tee' ? 'tee' : prev.lie }; }
    else if (sim.out === 'cup') { holed = true; b.x = H.pin.x; b.y = H.pin.y; b.lie = 'cup'; }
    else { b.x = sim.rest.x; b.y = sim.rest.y; b.lie = sim.rest.lie; }
    b.strokes += penalty; b.prev = prev;
    var endD = holed ? 0 : Math.hypot(H.pin.x - b.x, H.pin.y - b.y);
    // style points (our own bonus): long drives, stuck approaches, long putts, chip-ins
    var style = 0, why = [];
    var club = CLUB[input.club] || CLUB['7I'];
    if (!penalty) {
      if (startLie === 'tee' && H.par > 3 && sim.rest.surf === 'fairway' && sim.total * YD >= 255) { var dp = Math.round(10 + (sim.total * YD - 255) / 2); style += dp; why.push('Long drive +' + dp); }
      if (!club.putter && startD > 40 && !holed && (b.lie === 'green' || b.lie === 'fringe')) { var ft = endD * FT; if (ft <= 3) { style += 50; why.push('Stuck it +50'); } else if (ft <= 10) { style += 25; why.push('Close +25'); } }
      if (holed && club.putter && startD * FT >= 20) { var lp = Math.round(20 + startD * FT / 2); style += lp; why.push('Long putt +' + lp); }
      if (holed && !club.putter) { if (b.strokes === 1) { style += 200; why.push('Ace +200'); } else { style += 60; why.push('Holed out +60'); } }
    }
    b.style += style; if (style) s.styleLog.push({ p: p, h: s.h, pts: style, why: why });
    // closest to the pin on par 3s (tee shot on the green)
    if (s.opts.ctp && H.par === 3 && startLie === 'tee' && !penalty && (b.lie === 'green' || holed)) { var cur = s.ctp[s.h]; if (!cur || endD < cur.d) s.ctp[s.h] = { p: p, d: endD }; }
    // tap-in: a putt that finishes inside 2 ft on the green is knocked in (one more stroke), no extra stroke to play
    var tapIn = false; if (!holed && !penalty && club.putter && endD < 0.61 && (b.lie === 'green' || b.lie === 'fringe') && b.strokes + 1 <= (H.maxStrokes || strokeLimit(H.par))) { b.strokes++; holed = true; tapIn = true; b.x = H.pin.x; b.y = H.pin.y; b.lie = 'cup'; }
    if (holed) b.done = true;
    else if (b.strokes >= (H.maxStrokes || strokeLimit(H.par))) { b.picked = true; b.strokes = H.maxStrokes || strokeLimit(H.par); }
    var log = { p: p, club: input.club, aim: input.aim, power: input.power, path: input.path, type: input.type || 'normal', seed: input.seed }; if (SPINS[input.spin] && input.spin !== 'none') log.spin = input.spin;
    s.log.push(log); s.shotNo++;
    var result = { player: p, hole: s.h, sim: sim, wind: wind, penalty: penalty, out: sim.out, drop: drop, holed: holed, picked: b.picked, strokes: b.strokes, style: style, why: why,
      startD: startD, endD: endD, tapIn: tapIn, startLie: startLie, lie: b.lie, shape: club.putter ? 'Putt' : pathShape(input.path || 0), club: club.id };
    if (holed || b.picked) { result.scoreName = b.picked ? 'Picked up' : scoreName(b.strokes, H.par); result.toPar = b.strokes - H.par; }
    result.announce = announce(result, H);
    // hole finished for everyone?
    if (s.balls.every(function (q) { return q.done || q.picked; })) {
      s.balls.forEach(function (q, i) { s.scores[i][s.h] = q.strokes; s.style[i][s.h] = q.style; });
      result.holeDone = true;
      if (s.opts.skins) skinsFor(s);
      // honours for the next tee: best score first, ties keep the old order
      var ord = s.order.slice(); var hh = s.h; ord.sort(function (a, c) { return (s.scores[a][hh] - s.scores[c][hh]) || (s.order.indexOf(a) - s.order.indexOf(c)); }); s.order = ord;
      if (s.h >= s.holes.length - 1) { s.over = true; s.turn = -1; result.matchOver = true; }
      else { s.h++; startHole(s); }
    } else s.turn = nextTurn(s);
    result.nextTurn = s.turn;
    return { state: s, result: result };
  }
  function skinsFor(s) {
    var sc = s.scores.map(function (r) { return r[s.h]; }), lo = Math.min.apply(null, sc), w = sc.filter(function (v) { return v === lo; }).length;
    s.skins.carry++;
    if (w === 1 && s.players.length > 1) { var i = sc.indexOf(lo); s.skins.won[i] += s.skins.carry; s.skins.log.push({ h: s.h, p: i, n: s.skins.carry }); s.skins.carry = 0; }
    else s.skins.log.push({ h: s.h, p: -1, n: 0 });
  }
  function announce(r, H) {
    if (r.tapIn) return 'Tap-in · ' + r.scoreName;
    var sim = r.sim, ev = sim.events, has = function (k) { return ev.some(function (e) { return e.type === k; }); };
    if (r.holed) { if (r.strokes === 1) return 'HOLE IN ONE!'; if (r.club !== 'PT') return 'IT\'S IN! Holed out!'; if (r.startD * FT > 25) return 'Drained it from ' + Math.round(r.startD * FT) + ' feet!'; return r.scoreName + '!'; }
    if (r.out === 'water') return 'In the drink!';
    if (r.out === 'ob') return 'Out of bounds';
    if (has('lipout')) return 'Lipped out!';
    if (sim.plugged) return 'Plugged! Fried egg in the sand';
    if (sim.lip) return 'Caught the lip!';
    var tr = ev.filter(function (e) { return e.type === 'tree'; })[0];
    if (tr) return tr.trunk ? 'Off the timber!' : 'Into the branches';
    if (has('pin')) return 'Off the flagstick!';
    if (r.club === 'PT') { if (r.endD * FT < 1.5) return 'Tap-in left'; return r.endD * FT < 4 ? 'Just missed' : ''; }
    if (r.lie === 'sand') return 'Sandy lie';
    if (r.startLie === 'tee' && H.par > 3 && r.lie === 'fairway') return sim.total * YD > 275 ? 'MONSTER DRIVE!' : 'Down the middle!';
    if (r.lie === 'green') { var ft = r.endD * FT; return ft < 3 ? 'Stuck it!' : ft < 10 ? 'Great shot!' : 'On the green'; }
    if (r.lie === 'fringe') return 'On the fringe';
    if (r.lie === 'deep') return 'Deep in the junk';
    if (r.lie === 'rough') return 'In the rough';
    if (r.lie === 'path') return 'Off the cart path';
    return '';
  }
  // forecast for the aim marker: no swing noise
  // aim helper for the putting course: along the route ~10 m ahead (around a dogleg), straight at the pin once close
  function puttTarget(H, x, y) {
    if (lineClear(H, x, y, H.pin.x, H.pin.y)) return { x: H.pin.x, y: H.pin.y };
    var r = H.def.route, base = segInfo(r, x, y).along;
    for (var ahead = 9; ahead >= 1; ahead -= 0.5) { var at = base + ahead, acc = 0;
      for (var i = 0; i < r.length - 1; i++) { var L = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]); if (acc + L >= at) { var t = (at - acc) / L, px = lerp(r[i][0], r[i + 1][0], t), py = lerp(r[i][1], r[i + 1][1], t); if (lineClear(H, x, y, px, py)) return { x: px, y: py }; break; } acc += L; } }
    return { x: H.pin.x, y: H.pin.y };
  }
  // scripted putter (tests, captures, the difficulty check): searches aim x pace with the exact seed the shot will use (the same rng
  // applyShot builds), scores by distance left along the hole. A coarse sweep (4x time step) ranks the field, then the best few are
  // refined with the exact simulation, so the returned plan's result is exactly what applyShot will do.
  function planPutt(s, seed, o) {
    o = o || {}; var p = s.turn, b = s.balls[p], H = holeOf(s); pgrid(H);
    var tg = puttTarget(H, b.x, b.y), base = Math.atan2(tg.x - b.x, tg.y - b.y), st = { x: b.x, y: b.y, lie: b.lie }, key = hashStr(String(seed) + ':' + s.shotNo);
    var score = function (sim) {
      if (sim.out === 'cup') return -1;
      var r = sim.rest; if (sim.out === 'water' || sim.out === 'ob') return 1000 + Math.hypot(H.pin.x - b.x, H.pin.y - b.y);
      var dp = Math.hypot(H.pin.x - r.x, H.pin.y - r.y); if (dp < 0.61 && (r.surf === 'green' || r.surf === 'fringe')) return -0.5 + dp * 0.1; // tap-in
      var d = puttRemain(H, r.x, r.y); if (r.surf === 'sand') d += 3; else if (r.surf === 'rough') d += 0.8; else if (r.surf === 'bank') d += 0.3; return d;
    };
    var run = function (aim, pw, coarse) { return simulate(H, st, { club: 'PT', aim: aim, power: pw, path: 0 }, [0, 0], rng(key), coarse ? { coarse: true } : null); };
    var cand = [], span = o.span || 0.6, step = o.step || 0.03, pst = o.pstep || 0.035;
    var sweep = function (sp) { for (var da = -sp; da <= sp + 1e-9; da += step) for (var pw = 0.04; pw <= 1.0001; pw += pst) { var a = +(base + da).toFixed(5), w = +pw.toFixed(4); cand.push({ aim: a, power: w, sc: score(run(a, w, true)) }); } cand.sort(function (u, v) { return u.sc - v.sc; }); };
    sweep(span); if (cand[0].sc >= 1000) { cand = []; sweep(1.5); } // blocked: look for the way round
    var best = null, tryE = function (a, w) { a = +a.toFixed(5); w = +Math.max(0.03, Math.min(1, w)).toFixed(4); var sim = run(a, w, false), sc = score(sim); if (!best || sc < best.sc) best = { sc: sc, aim: a, power: w, holed: sim.out === 'cup', out: sim.out, lie: sim.rest.surf }; };
    cand.slice(0, o.top || 4).forEach(function (c) { for (var d2 = -step / 2; d2 <= step / 2 + 1e-9; d2 += step / 4) for (var p2 = -pst / 2; p2 <= pst / 2 + 1e-9; p2 += pst / 4) tryE(c.aim + d2, c.power + p2); });
    return best;
  }
  // how far a putt from (x, y) must be hit, in flat metres, to finish about `past` beyond the cup: the distance plus what the slope takes or gives (full swings' greens)
  function puttNeed(H, x, y, past) { var d = Math.hypot(H.pin.x - x, H.pin.y - y); if (H.kind === 'putt') return d + past; var mu = ((H.surfT && H.surfT.green) || SURF.green).roll, dz = heightAt(H, H.pin.x, H.pin.y) - heightAt(H, x, y); return Math.max(d * 0.35, d + past + clamp(0.55 * dz / mu, -0.6 * d, d)); }
  // aim assist for putts: the start line that holes the putt at a good pace (rolling ~0.45 m past on the flat), break included
  function puttLine(s, p) {
    p = p == null ? s.turn : p; var b = s.balls[p], H = holeOf(s), d = Math.hypot(H.pin.x - b.x, H.pin.y - b.y);
    var sc = H.kind === 'putt' ? puttScaleP(puttRemain(H, b.x, b.y)) : puttScale(d), pw = Math.min(1, puttNeed(H, b.x, b.y, 0.45) / sc), base = Math.atan2(H.pin.x - b.x, H.pin.y - b.y), best = null;
    for (var da = -0.3; da <= 0.3001; da += 0.004) { var r = simulate(H, { x: b.x, y: b.y, lie: b.lie }, { club: 'PT', aim: base + da, power: pw }, [0, 0], null, { coarse: true }), q;
      if (r.out === 'cup') q = Math.abs(da) * 0.001; else { var S = r.samples, m = 9; for (var i = 0; i < S.length; i += 3) m = Math.min(m, Math.hypot(S[i] - H.pin.x, S[i + 1] - H.pin.y)); q = 1 + m; }
      if (!best || q < best.q) best = { q: q, aim: base + da, power: pw }; }
    // centre of the holing window
    if (best.q < 1) { var lo = best.aim, hi = best.aim; for (var k = 1; k < 40; k++) { if (simulate(H, { x: b.x, y: b.y, lie: b.lie }, { club: 'PT', aim: best.aim - k * 0.002, power: pw }, [0, 0], null, { coarse: true }).out !== 'cup') break; lo = best.aim - k * 0.002; }
      for (k = 1; k < 40; k++) { if (simulate(H, { x: b.x, y: b.y, lie: b.lie }, { club: 'PT', aim: best.aim + k * 0.002, power: pw }, [0, 0], null, { coarse: true }).out !== 'cup') break; hi = best.aim + k * 0.002; } best.aim = (lo + hi) / 2; }
    return { aim: best.aim, power: pw, holes: best.q < 1 };
  }
  function predict(s, input) { var b = s.balls[s.turn], H = holeOf(s), w = windFor(s, s.shotNo); return simulate(H, { x: b.x, y: b.y, lie: b.lie }, input, [w.x, w.y], null, { maxT: input.flightOnly ? 12 : 45, coarse: !!input.coarse }); }
  // wagers the players add and track (bookkeeping only, no money moves): each wager is settled between every pair of players
  //   match  — the lower total over the holes both have finished wins amt from the other (tie: nothing)
  //   hole   — every hole (from the hole it was added on) the lower score wins amt from the other (tie: push)
  //   stroke — amt per stroke of difference in total over the holes both have finished
  // returns { net: [per player], rows: [{ w, by: [per player] }] }; positive = up
  function wagerTally(s, wagers) {
    var n = s.players.length, net = s.players.map(function () { return 0; }), rows = [];
    (wagers || []).forEach(function (w) {
      var amt = +w.amt || 0, from = w.type === 'hole' ? (w.from || 0) : 0, by = s.players.map(function () { return 0; });
      for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) {
        var ti = 0, tj = 0, d = 0, cnt = 0;
        for (var h = from; h < s.holes.length; h++) { var a = s.scores[i][h], b = s.scores[j][h]; if (a == null || b == null) continue; cnt++; if (w.type === 'hole') d += a < b ? amt : b < a ? -amt : 0; else { ti += a; tj += b; } }
        if (w.type === 'match' && cnt) d = ti < tj ? amt : tj < ti ? -amt : 0;
        if (w.type === 'stroke') d = (tj - ti) * amt;
        by[i] += d; by[j] -= d;
      }
      by = by.map(function (v) { return Math.round(v * 100) / 100; }); by.forEach(function (v, k) { net[k] += v; }); rows.push({ w: w, by: by });
    });
    return { net: net.map(function (v) { return Math.round(v * 100) / 100; }), rows: rows };
  }
  function replay(o, inputs) { var s = newMatch(o), out = []; inputs.forEach(function (inp) { var r = applyShot(s, inp); s = r.state; out.push(r.result); }); return { state: s, results: out }; }
  function totals(s) { return s.players.map(function (pl, i) { var st = 0, par = 0, n = 0; s.scores[i].forEach(function (v, h) { if (v != null) { st += v; par += hole(s.holes[h], s.cid).par; n++; } }); var sty = s.style[i].reduce(function (a, v) { return a + (v || 0); }, 0); return { p: i, name: pl.name, strokes: st, toPar: st - par, holes: n, style: sty }; }); }
  function standings(s) { return totals(s).sort(function (a, b) { return (a.toPar - b.toPar) || (b.style - a.style) || (a.p - b.p); }); }

  return {
    YD: YD, FT: FT, SPINS: SPINS, PUTT: PUTT, PCOURSES: PCOURSES, pcourseKey: pcourseKey, prep: pgrid, puttWaterField: puttWaterField, puttRemain: puttRemain, puttScaleP: puttScaleP, puttTarget: puttTarget, puttNeed: puttNeed, planPutt: planPutt, puttLine: puttLine, CUP_R: CUP_R, BALL_R: BALL_R, DT: DT, SAMPLE: SAMPLE, CLUBS: CLUBS, CLUB: CLUB, TYPES: TYPES, LIES: LIES, SURF: SURF, COURSE: COURSE, TREE: TREE, COLORS: COLORS,
    hole: hole, holeOf: holeOf, playE: playE, heightAt: heightAt, normalAt: normalAt, gradAt: gradAt, surfaceAt: surfaceAt, waterQ: waterQ, corr: corr,
    MCOURSES: MCOURSES, mcourseKey: mcourseKey, lieName: lieName, bunkersOf: bunkersOf, bunkerAt: bunkerAt, MSURF: MSURF, LSURF: LSURF, DSURF: DSURF, segInfo: segInfo,
    simulate: simulate, flatCarry: flatCarry, zoneShot: zoneShot, angleShot: angleShot, backAngle: backAngle, fwdAngle: fwdAngle, zoneOf: zoneOf, backZone: backZone, fwdZone: fwdZone, ZONE_DEG: ZONE_DEG, ZONE_DEG_PUTT: ZONE_DEG_PUTT, clubSpeeds: clubSpeeds, puttScale: puttScale, puttSpeed: puttSpeed, pathShape: pathShape, windFor: windFor,
    newMatch: newMatch, wagerTally: wagerTally, applyShot: applyShot, nextTurn: nextTurn, suggestClub: suggestClub, aimAtPin: aimAtPin, distToPin: distToPin, predict: predict, replay: replay,
    scoreName: scoreName, strokeLimit: strokeLimit, totals: totals, standings: standings, dropPoint: dropPoint, rng: rng, hashStr: hashStr, fbm: fbm, vnoise: vnoise, clone: clone
  };
});
