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

  // ------------------------------------------------------------------ the course (original South Texas design)
  // route = fairway centre line [x, y, half-width]; pads = extra fairway strips; ellipse shapes are [cx, cy, rx, ry, rot]
  var COURSE = {
    name: 'Resaca Ranch', place: 'Rio Grande Valley, Texas',
    holes: [
      { // 1 — par 4, the resaca (an old river bend) runs down the right and wraps the front-right of the green
        name: 'The Resaca', par: 4, seed: 101, tee: [0, 0, 0], teeElev: 3,
        route: [[0, 18, 9], [1, 90, 15], [4, 175, 16], [14, 245, 15], [28, 300, 14], [40, 336, 12], [48, 352, 10]],
        green: { c: [50, 366], rx: 15, ry: 17, rot: -0.35, tilt: [0.009, 0.012], und: 0.11, elev: 1.2 }, pins: [[52, 369], [44, 360], [56, 376]],
        bunkers: [[-15, 236, 10, 5, 0.25, 1], [33, 366, 5.5, 10, -0.3, 1], [56, 386, 10, 4, -0.4, 1], [8, 288, 4, 6, 0.4, 1]],
        water: { shapes: [[54, 175, 14, 34, -0.12], [62, 228, 18, 32, -0.2], [70, 284, 22, 30, -0.1], [69, 330, 16, 22, 0.2], [67, 349, 9, 8, 0]], depth: 1.4 },
        path: [[-14, 8], [-20, 80], [-28, 170], [-24, 250], [-6, 320], [18, 360]],
        trees: { n: 330, mix: { oak: 0.45, mesq: 0.35, palm: 0.2 }, keep: [[54, 352, 18]], rows: [[[-34, 30], [-38, 140], [-40, 250], [-20, 340]], [[44, 40], [42, 120]]] },
        palmsAt: [[46, 150], [82, 200], [92, 260], [96, 320], [86, 352], [60, 395], [70, 392]],
        ob: 62, elev: { a: 3.5, trend: -1.5 }
      },
      { // 2 — par 3 from a high tee over desert scrub to a green pinched by sand
        name: 'Mesquite Drop', par: 3, seed: 202, tee: [0, 0, 0], teeElev: 14,
        route: [[0, 8, 7], [-1, 30, 6], [-3, 88, 9], [-5, 118, 13], [-6, 134, 12]],
        fairStart: 82,
        green: { c: [-6, 150], rx: 13, ry: 11.5, rot: 0.2, tilt: [-0.011, 0.01], und: 0.1, elev: 0.6 }, pins: [[-3, 154], [-11, 146], [0, 148]],
        bunkers: [[-19, 138, 7.5, 5, 0.5, 1], [9, 151, 4.5, 9.5, 0.15, 1], [-16, 165, 7, 3.5, -0.2, 1], [3, 131, 4, 3, 0, 0.8]],
        waste: [[-2, 48, 16, 9, 0.3], [6, 66, 10, 6, -0.5]],
        water: null,
        path: [[14, 6], [20, 60], [22, 120], [16, 160]],
        trees: { n: 240, mix: { mesq: 0.65, oak: 0.25, palm: 0.1 }, keep: [], rows: [[[-26, 20], [-30, 90], [-30, 150]], [[22, 30], [28, 100]]] },
        palmsAt: [[-34, 172], [24, 176]],
        ob: 52, elev: { a: 2.5, trend: 0 }
      },
      { // 3 — par 5 dogleg left: go around the safe way, or carry the rattlesnake thicket to the cut and reach in two
        name: 'Rattlesnake Cut', par: 5, seed: 303, tee: [0, 0, 0], teeElev: 2,
        route: [[0, 18, 9], [2, 100, 16], [3, 175, 17], [-2, 235, 16], [-34, 298, 15], [-86, 348, 14], [-124, 392, 12], [-138, 410, 10]],
        pads: [[[-60, 222, 9], [-74, 246, 11], [-88, 268, 10]]],
        green: { c: [-148, 424], rx: 15, ry: 12.5, rot: 0.6, tilt: [-0.01, 0.012], und: 0.12, elev: 1.0 }, pins: [[-146, 428], [-154, 420], [-142, 432]],
        bunkers: [[22, 214, 9, 5, -0.4, 1], [-20, 312, 6, 9, 0.6, 1], [-132, 438, 7, 4, 0.3, 1], [-162, 438, 4, 7, -0.4, 1], [-60, 252, 5, 3.5, 0.2, 1]],
        waste: [[-30, 150, 10, 30, 0.35], [-46, 200, 9, 22, 0.6]],
        water: { shapes: [[-166, 398, 17, 12, 0.4], [-146, 396, 12, 7, 0.1], [-178, 412, 8, 9, 0]], depth: 1.2 },
        path: [[14, 8], [20, 100], [22, 200], [6, 270], [-40, 330], [-100, 380], [-128, 404]],
        trees: { n: 400, mix: { mesq: 0.5, oak: 0.35, palm: 0.15 }, keep: [], rows: [], thicket: [[-40, 175, 22, 60, 0.45], [-62, 210, 14, 22, 0.5]] },
        palmsAt: [[-180, 384], [-186, 430], [-120, 448], [30, 170]],
        ob: 60, elev: { a: 4, trend: 3.5 }
      }
    ]
  };

  // ------------------------------------------------------------------ the PUTTING COURSE (round 10): a venue-style course of nine compact holes.
  // Each hole is a self-contained putting surface edged all round by raised, turfed banks (a quarter-pipe lip) with a low timber kerb
  // on top, so a ball rides up the bank and rolls back into play. Each hole echoes a famous hole's signature in miniature.
  // Play surface = union of lanes (route + pads: polylines [x, y, half-width]) and areas (ellipses [cx, cy, rx, ry, rot]).
  // bankH / bankW: bank height and width (m). zones: [cx, cy, rx, ry, rot, f] scale the bank height by f inside (f < 0.5 = a low lip
  // with no kerb, the only place a ball can leave the hole, into water or rough; f > 1 = a high bank). water: shapes outside play.
  // bunkers: sand bowls inside play. rough: slow strips inside play. posts: solid round obstacles [x, y, r].
  // hf: contours inside play: ['bump', x, y, r, h] | ['ramp', y0, y1, h0, h1] | ['tilt', ax, ay] | ['ridge', x0, y0, x1, y1, w, h] |
  // ['volcano', x, y, r, h, top] (a raised cup plateau). Metres, tee mat centred at (route[0].x, 0), +y toward the hole.
  var PUTT = {
    name: 'Putting Course', place: 'Nine famous holes, putting-course size',
    holes: [
      { name: 'The Island', par: 2, seed: 901, modelledOn: { course: 'TPC Sawgrass', hole: 17 }, bankH: 0.4,
        route: [[0, 0.2, 1.1], [0, 2.6, 1.1]], pads: [[[0, 2.4, 0.5], [0, 7.6, 0.5]]], areas: [[0, 10.2, 2.5, 2.2, 0]],
        zones: [[0, 10.6, 3.6, 3.2, 0, 0.12]], water: { shapes: [[0, 8.5, 6.5, 6.2, 0]] },
        green: { c: [0, 10.2], rx: 2.5, ry: 2.2, rot: 0 }, pins: [[0.3, 10.9], [-0.9, 10], [1, 9.8]],
        bunkers: [[1.55, 11.6, 0.42, 0.36, 0.5]], hf: [['bump', 0, 10.4, 1.8, 0.06]] },
      { name: 'Golden Bell', par: 2, seed: 902, modelledOn: { course: 'Augusta National', hole: 12 }, bankH: 0.4,
        route: [[0, 0.2, 1.2], [0, 6, 1.0]], areas: [[0.3, 8.4, 3.9, 1.35, -0.22]], zones: [[0.8, 10.2, 5, 1.1, -0.22, 1.6]],
        water: { shapes: [[0, 6.2, 7, 0.55, -0.1]], deco: true },
        green: { c: [0.3, 8.4], rx: 3.9, ry: 1.35, rot: -0.22 }, pins: [[2.4, 8.1], [-2.2, 9.1], [0.4, 8.5]],
        bunkers: [[-0.9, 7.6, 0.5, 0.3, -0.22]], hf: [['tilt', 0, -0.025], ['bump', 3.2, 8.8, 0.9, 0.08]] },
      { name: 'The Cliff', par: 2, seed: 903, modelledOn: { course: 'Pebble Beach', hole: 7 }, bankH: 0.45,
        route: [[0, 0.2, 1.0], [0, 4.6, 0.9]], areas: [[0.2, 7.3, 2.1, 1.9, 0]],
        water: { shapes: [[3.9, 9, 1.4, 3, 0.2]], deco: true },
        green: { c: [0.2, 7.3], rx: 2.1, ry: 1.9, rot: 0 }, pins: [[0.2, 7.5], [-0.6, 7], [0.8, 7.9]],
        bunkers: [[-1.35, 8.1, 0.38, 0.34, 0], [1.45, 6.2, 0.34, 0.3, 0]], hf: [['ramp', 2.8, 5.2, 0.55, 0], ['bump', 0.2, 7.4, 1.5, -0.12]] },
      { name: 'The Road', par: 3, seed: 904, modelledOn: { course: 'St Andrews Old Course', hole: 17 }, bankH: 0.4,
        route: [[0, 0.2, 1.0], [0, 7.4, 1.1], [4.6, 11.4, 1.0]], areas: [[6.9, 12.1, 1.9, 1.25, 0.3]], zones: [[-1.4, 9.8, 1.8, 2.4, 0.6, 1.8]],
        green: { c: [6.9, 12.1], rx: 1.9, ry: 1.25, rot: 0.3 }, pins: [[7.4, 12.4], [6.4, 11.8], [8, 12.7]],
        bunkers: [[5.7, 12.75, 0.36, 0.36, 0]], rough: [[2.8, 12.2, 1.2, 0.35, 0.7]], hf: [['bump', 1.2, 4, 1.4, 0.08], ['tilt', 0.006, 0]] },
      { name: 'The Stamp', par: 2, seed: 905, modelledOn: { course: 'Royal Troon', hole: 8 }, bankH: 0.5, bankW: 0.55,
        route: [[0, 0.2, 0.85], [0, 4.6, 0.7]], areas: [[0, 6.6, 0.8, 1.7, 0]],
        green: { c: [0, 6.6], rx: 0.8, ry: 1.7, rot: 0 }, pins: [[0, 7], [0.1, 6.3], [-0.1, 7.6]],
        bunkers: [[0.25, 4.3, 0.3, 0.26, 0]], hf: [['volcano', 0, 7, 1.1, 0.16, 0.32]] },
      { name: 'The Inlet', par: 3, seed: 906, modelledOn: { course: 'Cypress Point', hole: 16 }, bankH: 0.4,
        route: [[0, 0.2, 1.0], [-2.6, 4.6, 0.95], [-2.2, 9.6, 0.95], [1.4, 12.3, 0.9]], pads: [[[0.4, 0.8, 0.6], [2.2, 10.2, 0.6]]],
        areas: [[2.6, 12.6, 1.8, 1.5, 0.2], [-0.5, 5.6, 1.5, 3.2, 0.12]], zones: [[2.4, 5.5, 0.9, 3.4, 0.2, 0.12]], water: { shapes: [[4.3, 5.6, 1.5, 3, 0.15]] },
        green: { c: [2.6, 12.6], rx: 1.8, ry: 1.5, rot: 0.2 }, pins: [[2.9, 12.9], [2.1, 12.4], [3.4, 12.3]],
        bunkers: [[3.9, 13.6, 0.34, 0.3, 0.2]], hf: [['ridge', 0.6, 6.4, 2.8, 6.2, 0.5, 0.2], ['bump', -0.7, 5.6, 1.3, 0.32]] },
      { name: 'Azalea Bend', par: 3, seed: 907, modelledOn: { course: 'Augusta National', hole: 13 }, bankH: 0.4,
        route: [[0, 0.2, 1.1], [0.3, 6.2, 1.15], [-2.2, 11, 1.15], [-6.6, 13.4, 1.05]], areas: [[-8.2, 13.9, 1.9, 1.5, 0.3]],
        zones: [[2.2, 9.6, 1.4, 3.6, -0.4, 1.7]], water: { shapes: [[-3.4, 5.6, 0.7, 4.2, 0.1]], deco: true },
        green: { c: [-8.2, 13.9], rx: 1.9, ry: 1.5, rot: 0.3 }, pins: [[-8.5, 14.2], [-7.6, 13.6], [-9.2, 14.4]],
        bunkers: [[-8.6, 15.55, 0.7, 0.28, 0.3]], hf: [['ridge', -1.4, 3, -2.4, 10, 0.55, -0.1], ['bump', -9.4, 14.8, 0.9, 0.08]] },
      { name: 'The Stadium', par: 2, seed: 908, modelledOn: { course: 'TPC Scottsdale', hole: 16 }, stadium: true, bankH: 0.5,
        route: [[0, 0.2, 1.1], [0, 3.6, 1.1]], areas: [[0, 7.2, 2.9, 2.6, 0]],
        green: { c: [0, 7.2], rx: 2.9, ry: 2.6, rot: 0 }, pins: [[0.2, 7.3], [-0.7, 7.6], [0.7, 6.9]],
        bunkers: [[-2.1, 8.6, 0.42, 0.34, 0.5], [2.2, 8.4, 0.4, 0.32, -0.5]], hf: [['bump', 0, 7.2, 2.4, -0.26]] },
      { name: 'The Shoreline', par: 3, seed: 909, modelledOn: { course: 'Pebble Beach', hole: 18 }, bankH: 0.4,
        route: [[0, 0.2, 1.05], [-0.3, 5, 1.05], [-2.2, 9.3, 1.0], [-5.3, 12.4, 1.0], [-8.8, 13.8, 0.95]], areas: [[-10.3, 14.2, 1.7, 1.45, 0.35]],
        water: { shapes: [[-6.2, 7.6, 1.4, 4.2, -0.6], [-12.6, 11.6, 1.7, 1.2, 0.4]], deco: true },
        green: { c: [-10.3, 14.2], rx: 1.7, ry: 1.45, rot: 0.35 }, pins: [[-10.6, 14.5], [-9.7, 14], [-11.2, 14.7]],
        posts: [[-0.95, 7.2, 0.2]], bunkers: [[-9.2, 15.35, 0.5, 0.25, 0.35]], hf: [['tilt', 0.012, 0], ['bump', -10.8, 14.8, 0.9, 0.07]] }
    ]
  };
  var PSURF = { green: { e: 0.3, fr: 0.3, roll: 0.065, grab: 1 }, tee: { e: 0.3, fr: 0.3, roll: 0.065, grab: 1 }, bank: { e: 0.3, fr: 0.3, roll: 0.075, grab: 1 },
    rail: { e: 0.3, fr: 0.3, roll: 0.075, grab: 1 }, fringe: { e: 0.3, fr: 0.3, roll: 0.09, grab: 1 }, fairway: { e: 0.3, fr: 0.32, roll: 0.09, grab: 0.8 },
    rough: { e: 0.2, fr: 0.6, roll: 0.28, grab: 0.3 }, path: { e: 0.5, fr: 0.2, roll: 0.11, grab: 0.3 }, sand: { e: 0.05, fr: 0.95, roll: 2.4, grab: 0.1 }, ob: { e: 0.2, fr: 0.6, roll: 0.6, grab: 0.3 }, water: { e: 0, fr: 1, roll: 9, grab: 0 } };
  var RAILW = 0.28; // timber-capped lip on top of the bank (the ball is bounced back before it gets there)
  var PHOLES = [];
  function puttHole(i) {
    if (PHOLES[i]) return PHOLES[i];
    var D = PUTT.holes[i], H = { i: 100 + i, n: i, kind: 'putt', cid: 'putt', def: D, par: D.par, name: D.name, seed: D.seed, maxStrokes: 6, surfT: PSURF };
    D.ob = 999; D.elev = { a: 0, trend: 0 }; D.trees = D.trees || { n: 0, mix: {}, keep: [], rows: [] }; D.teeElev = 0;
    H.bankH = D.bankH || 0.4; H.bankW = D.bankW || 0.8;
    H.lines = [D.route].concat(D.pads || []); H.areas = D.areas || [];
    var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, grow = function (x, y, m) { x0 = Math.min(x0, x - m); x1 = Math.max(x1, x + m); y0 = Math.min(y0, y - m); y1 = Math.max(y1, y + m); };
    H.lines.forEach(function (l) { l.forEach(function (p) { grow(p[0], p[1], p[2]); }); }); H.areas.forEach(function (a) { grow(a[0], a[1], Math.max(a[2], a[3])); });
    var m = H.bankW + RAILW + 2.4; (D.water ? D.water.shapes : []).forEach(function (s) { grow(s[0], s[1], Math.max(s[2], s[3]) - m + 0.6); });
    H.bounds = { x0: Math.floor(x0 - m), x1: Math.ceil(x1 + m), y0: Math.floor(y0 - m), y1: Math.ceil(y1 + m) };
    H.tee = { x: D.route[0][0], y: 0 }; H.teeHead = Math.atan2(D.route[1][0] - H.tee.x, D.route[1][1] - H.tee.y);
    H.green = D.green; H.gMin = Math.min(D.green.rx, D.green.ry); H.pin = { x: D.pins[0][0], y: D.pins[0][1] };
    var r = D.route, endA = segInfo(r, r[r.length - 1][0], r[r.length - 1][1]).along;
    H.routeLen = endA + Math.hypot(D.green.c[0] - r[r.length - 1][0], D.green.c[1] - r[r.length - 1][1]);
    H.len = H.routeLen; H.yards = Math.round(H.routeLen * YD); H.metres = Math.round(H.routeLen); H.feet = Math.round(H.routeLen * FT);
    H.waterLevel = D.water ? -0.14 : -999;
    H.trees = (D.posts || []).map(function (p) { var t = mkTree('palm', p[0], p[1], 0.35); t.trunkR = p[2]; return t; }); H.grid = {};
    PHOLES[i] = H; H.teeH = puttHeight(H, H.tee.x, H.tee.y); H.gElev = puttHeight(H, D.green.c[0], D.green.c[1]);
    return H;
  }
  // signed distance outside the play surface (<= 0 inside), with rounded inner corners where lanes and areas meet
  function playE(H, x, y) {
    var k = 0.35, acc = 0, mn = 1e9, i, L = H.lines, A = H.areas, es = [];
    for (i = 0; i < L.length; i++) { var q = segInfo(L[i], x, y); es.push(q.d - q.w); }
    for (i = 0; i < A.length; i++) { var a = A[i], dx = x - a[0], dy = y - a[1], c = Math.cos(a[4] || 0), s = Math.sin(a[4] || 0), u = (dx * c + dy * s) / a[2], v = (-dx * s + dy * c) / a[3], qq = Math.sqrt(u * u + v * v); es.push((qq - 1) * Math.min(a[2], a[3])); }
    for (i = 0; i < es.length; i++) mn = Math.min(mn, es[i]);
    for (i = 0; i < es.length; i++) acc += Math.exp(-(es[i] - mn) / k);
    return mn - k * Math.log(acc); // smooth minimum
  }
  function zoneF(H, x, y) { var Z = H.def.zones || [], f = 1; for (var i = 0; i < Z.length; i++) { var q = ell(Z[i], x, y); if (q < 1.3) f *= lerp(Z[i][5], 1, sstep(0.75, 1.3, q)); } return f; }
  function contours(H, x, y) {
    var D = H.def, h = 0, F = D.hf || [];
    for (var i = 0; i < F.length; i++) { var f = F[i], dx, dy;
      if (f[0] === 'ramp') h += lerp(f[3], f[4], sstep(f[1], f[2], y));
      else if (f[0] === 'bump') { dx = x - f[1]; dy = y - f[2]; h += f[4] * Math.exp(-(dx * dx + dy * dy) / (f[3] * f[3])); }
      else if (f[0] === 'tilt') h += f[1] * x + f[2] * y;
      else if (f[0] === 'ridge') { var q = segInfo([[f[1], f[2], 0], [f[3], f[4], 0]], x, y); h += f[6] * Math.exp(-(q.d * q.d) / (f[5] * f[5])); }
      else if (f[0] === 'volcano') { dx = x - f[1]; dy = y - f[2]; var rr = Math.sqrt(dx * dx + dy * dy); h += f[4] * (1 - sstep(f[5], f[3], rr)); } }
    var B = D.bunkers || []; for (var k = 0; k < B.length; k++) { var bq = ell(B[k], x, y); if (bq < 1) h -= 0.09 * (1 - sstep(0, 1.0, bq)); } // shallow smooth bowl (a deeper, tighter one bent more than the drawn turf could follow)
    return h;
  }
  function puttHeight(H, x, y, dry) { // dry: the height without the drop into water (renderer's shoreline only)
    var e = playE(H, x, y), bw = H.bankW, base = contours(H, x, y);
    if (e <= 0) return base;
    var f = zoneF(H, x, y), bh = H.bankH * f, t = f >= 0.5 ? Math.min(e, bw + RAILW) / bw : Math.min(1, e / bw), h = base + bh * t * t;
    if (e > bw) { if (f >= 0.5) h -= (bh * t * t + base + 0.04) * sstep(bw + RAILW + 0.02, bw + RAILW + 0.4, e); // the lip curls on up under the timber cap (smooth, so the drawn turf matches), then down to the paths
      else h -= (bh + 0.03) * sstep(bw, bw + 0.3, e); } // low lip: back down to the ground beyond
    if (!dry && H.def.water && !H.def.water.deco && e > 0) { var wq = waterQ(H, x, y); if (wq < 1 && f < 0.5 && e > bw * 0.98) h = Math.min(h, H.waterLevel - 0.05 - 0.25 * sstep(1, 0.6, wq)); }
    if (!dry && H.def.water && H.def.water.deco && e > bw + RAILW + 0.2) { var wq2 = waterQ(H, x, y); if (wq2 < 1) h = Math.min(h, H.waterLevel - 0.05 - 0.25 * sstep(1, 0.6, wq2)); }
    return h;
  }
  function puttSurf(H, x, y) {
    var D = H.def, b = H.bounds;
    if (x < b.x0 + 0.5 || x > b.x1 - 0.5 || y < b.y0 + 0.5 || y > b.y1 - 0.5) return 'ob';
    var e = playE(H, x, y), i;
    if (e <= 0) {
      var dx = x - H.tee.x, dy = y - H.tee.y, c = Math.cos(H.teeHead), s = Math.sin(H.teeHead), u = dx * c - dy * s, v = dx * s + dy * c;
      if (Math.abs(u) < 0.42 && Math.abs(v) < 0.3) return 'tee';
      var B = D.bunkers || []; for (i = 0; i < B.length; i++) if (ell(B[i], x, y) < 1) return 'sand';
      var R = D.rough || []; for (i = 0; i < R.length; i++) if (ell(R[i], x, y) < 1) return 'rough';
      return 'green';
    }
    var f = zoneF(H, x, y);
    if (e < H.bankW) return 'bank';
    if (f >= 0.5) return e < H.bankW + RAILW ? 'rail' : (D.water && D.water.deco && waterQ(H, x, y) < 1 && e > H.bankW + RAILW + 0.2 ? 'water' : 'ob');
    if (D.water && !D.water.deco && waterQ(H, x, y) < 1) return 'water';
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
    var best = 1e9, bw = 0, along = 0, acc = 0, ba = 0;
    for (var i = 0; i < pl.length - 1; i++) {
      var a = pl[i], b = pl[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
      var t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (L2 || 1), 0, 1), px = a[0] + dx * t - x, py = a[1] + dy * t - y, d = Math.sqrt(px * px + py * py);
      if (d < best) { best = d; bw = lerp(a[2] || 0, b[2] || 0, t); ba = acc + L * t; }
      acc += L;
    }
    return { d: best, w: bw, along: ba };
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
    H.yards = Math.round((segInfo(D.route, g.c[0], g.c[1]).along + Math.hypot(D.route[D.route.length - 1][0] - g.c[0], D.route[D.route.length - 1][1] - g.c[1]) * 0 + 14) * YD);
    H.waterLevel = -999;
    H.gElev = 0; // filled below (needs heightBase)
    HOLES[i] = H;
    H.gElev = baseH(H, g.c[0], g.c[1], true) + (g.elev || 0);
    H.teeH = D.teeElev;
    if (D.water) { var lv = 1e9; D.water.shapes.forEach(function (s) { lv = Math.min(lv, baseH(H, s[0], s[1], true)); }); H.waterLevel = lv - 0.9; }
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
    h += Math.max(0, Math.sin(clamp((c.d - c.w - 2) / 14, 0, 1) * Math.PI)) * 1.3 * (0.55 + 0.45 * vnoise(c.along / 30, 3.3, s + 13)); // mounds along the rough
    h += sstep(c.w + 14, c.w + 60, c.d) * 5 + sstep(D.ob - 5, D.ob + 40, c.d) * 9 * (0.6 + 0.4 * vnoise(x / 40, y / 40, s + 9));
    return h;
  }
  function corr(H, x, y) { var best = null; for (var i = 0; i < H.lines.length; i++) { var q = segInfo(H.lines[i], x, y); if (!best || q.d - q.w < best.d - best.w) best = q; } return best; }
  function greenPlane(H, x, y) { var g = H.green, dx = x - g.c[0], dy = y - g.c[1]; return H.gElev + g.tilt[0] * dx + g.tilt[1] * dy + g.und * (Math.sin(dx * 0.16 + 1.3) * Math.cos(dy * 0.13) + 0.5 * vnoise(dx / 16, dy / 16, H.seed + 77)); }
  function waterQ(H, x, y) { var D = H.def; if (!D.water) return 9; var q = 9; D.water.shapes.forEach(function (s) { q = Math.min(q, ell(s, x, y)); }); return q; }
  function heightAt(H, x, y, dry) {
    if (H.kind === 'putt') return puttHeight(H, x, y, dry);
    var D = H.def, h = baseH(H, x, y);
    // tee box
    var tdx = x - H.tee.x, tdy = y - H.tee.y, ch = Math.cos(H.teeHead), sh = Math.sin(H.teeHead), tu = Math.abs(tdx * ch - tdy * sh), tv = Math.abs(tdx * sh + tdy * ch) - 2;
    var td = Math.max(tu - 6, tv - 6, 0), k1 = 1 - sstep(0, 2.2, td); h = lerp(h, H.teeH - 0.9, (1 - sstep(2.2, 8, td)) * (1 - k1)); h = lerp(h, H.teeH, k1);
    // bunkers: scooped bowls with a raised lip on the green side
    var B = D.bunkers || [];
    for (var i = 0; i < B.length; i++) { var bq = ell(B[i], x, y) * (1 + 0.06 * vnoise(x / 3, y / 3, i + H.seed)); if (bq < 1.5) h += -1.15 * (B[i][5] || 1) * (1 - sstep(0.45, 1.0, bq)) + 0.55 * Math.max(0, 1 - Math.abs(bq - 1.1) / 0.2); }
    // waste / dry arroyo: shallow sandy wash
    var W = D.waste || [];
    for (var k = 0; k < W.length; k++) { var wq = ell(W[k], x, y); if (wq < 1.4) h -= 0.6 * (1 - sstep(0.4, 1.3, wq)); }
    // water: bed below the waterline, banks sloping into it
    if (D.water) { var q = waterQ(H, x, y); if (q < 1.9) { var tgt = H.waterLevel + 0.55 * (q - 1) - (q < 1 ? D.water.depth * sstep(1, 0.55, q) + 0.25 : 0); h = lerp(h, Math.min(h, tgt), 1 - sstep(1.0, 1.9, q)); if (q < 1) h = Math.min(h, H.waterLevel - 0.12); } }
    // green + its collar
    var gq = ell([H.green.c[0], H.green.c[1], H.green.rx, H.green.ry, H.green.rot], x, y);
    if (gq < 2.2) h = lerp(h, greenPlane(H, x, y), 1 - sstep(1.0, 1.0 + 9 / H.gMin, gq));
    if (gq > 1.12 && gq < 2.3) h += 1.0 * Math.max(0, 1 - Math.abs(gq - 1.55) / 0.4) * (0.5 + 0.5 * vnoise(Math.atan2(y - H.green.c[1], x - H.green.c[0]) * 2, 1.7, H.seed + 21));
    if (D.water && waterQ(H, x, y) < 1) h = Math.min(h, H.waterLevel - 0.12);
    return h;
  }
  function normalAt(H, x, y) { var e = 0.3, hx = (heightAt(H, x + e, y) - heightAt(H, x - e, y)) / (2 * e), hy = (heightAt(H, x, y + e) - heightAt(H, x, y - e)) / (2 * e), l = Math.sqrt(hx * hx + hy * hy + 1); return [-hx / l, -hy / l, 1 / l]; }
  function gradAt(H, x, y) { var e = 0.2; return [(heightAt(H, x + e, y) - heightAt(H, x - e, y)) / (2 * e), (heightAt(H, x, y + e) - heightAt(H, x, y - e)) / (2 * e)]; }
  function surfaceAt(H, x, y) {
    if (H.kind === 'putt') return puttSurf(H, x, y);
    var D = H.def, b = H.bounds;
    if (x < b.x0 + 2 || x > b.x1 - 2 || y < b.y0 + 2 || y > b.y1 - 2) return 'ob';
    var c = corr(H, x, y);
    if (c.d > D.ob) return 'ob';
    if (waterQ(H, x, y) < 1) return 'water';
    var g = H.green, gq = ell([g.c[0], g.c[1], g.rx, g.ry, g.rot], x, y);
    if (gq < 1) return 'green';
    var B = D.bunkers || [];
    for (var i = 0; i < B.length; i++) if (ell(B[i], x, y) * (1 + 0.06 * vnoise(x / 3, y / 3, i + H.seed)) < 1) return 'sand';
    if (gq < 1 + 1.6 / H.gMin) return 'fringe';
    var tdx = x - H.tee.x, tdy = y - H.tee.y, ch = Math.cos(H.teeHead), sh = Math.sin(H.teeHead);
    if (Math.abs(tdx * ch - tdy * sh) < 5 && Math.abs(tdx * sh + tdy * ch - 2) < 6) return 'tee';
    if (D.path && segInfo(D.path, x, y).d < 1.15) return 'path';
    var W = D.waste || [];
    for (var k = 0; k < W.length; k++) if (ell(W[k], x, y) * (1 + 0.12 * vnoise(x / 6, y / 6, k + 50)) < 1) return 'sand';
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
    palm: { trunkR: 0.22, base: 10.8, cz: 11.8, R: 2.4, Rz: 1.4 }
  };
  function mkTree(type, x, y, s) { var t = TREE[type]; return { type: type, x: x, y: y, s: s, trunkR: t.trunkR * s, base: t.base * s, cz: t.cz * s, R: t.R * s, Rz: t.Rz * s, rot: h2(x * 7, y * 7, 5) * 6.283 }; }
  function plantTrees(H) {
    var D = H.def, T = D.trees, r = rng(H.seed * 31 + 7), out = [], b = H.bounds;
    function ok(x, y, sp) {
      var s = surfaceAt(H, x, y); if (s === 'water' || s === 'green' || s === 'sand' || s === 'fringe' || s === 'tee' || s === 'fairway' || s === 'path') return false;
      var c = corr(H, x, y); if (c.d < c.w + (sp ? 3 : 7)) return false;
      if (Math.hypot(x - H.green.c[0], y - H.green.c[1]) < H.gMin + 9) return false;
      if (Math.hypot(x - H.tee.x, y - H.tee.y) < 12) return false;
      for (var i = 0; i < T.keep.length; i++) if (Math.hypot(x - T.keep[i][0], y - T.keep[i][1]) < T.keep[i][2]) return false;
      for (var j = 0; j < out.length; j++) { var o = out[j]; if (Math.abs(o.x - x) < 7 && Math.abs(o.y - y) < 7 && Math.hypot(o.x - x, o.y - y) < (sp || 6.5)) return false; }
      return true;
    }
    function pick() { var u = r(), a = 0; for (var k in T.mix) { a += T.mix[k]; if (u < a) return k; } return 'mesq'; }
    (D.palmsAt || []).forEach(function (p) { out.push(mkTree('palm', p[0], p[1], 0.9 + r() * 0.3)); });
    (T.rows || []).forEach(function (row) { for (var i = 0; i < row.length - 1; i++) { var a = row[i], c = row[i + 1], L = Math.hypot(c[0] - a[0], c[1] - a[1]); for (var d = 0; d < L; d += 8) { var t = d / L, x = lerp(a[0], c[0], t) + gauss(r) * 2.5, y = lerp(a[1], c[1], t) + gauss(r) * 3; if (ok(x, y)) out.push(mkTree(r() < 0.6 ? 'oak' : 'mesq', x, y, 0.85 + r() * 0.35)); } } });
    // tree lines framing the hole: both sides of the route, beyond the rough
    for (var fi = 0; fi < D.route.length - 1; fi++) { var A0 = D.route[fi], A1 = D.route[fi + 1], FL = Math.hypot(A1[0] - A0[0], A1[1] - A0[1]), nx = (A1[1] - A0[1]) / FL, ny = -(A1[0] - A0[0]) / FL;
      for (var fd = 0; fd < FL; fd += 7) { var ft = fd / FL, cx0 = lerp(A0[0], A1[0], ft), cy0 = lerp(A0[1], A1[1], ft), fw = lerp(A0[2], A1[2], ft);
        [-1, 1].forEach(function (sd) { for (var layer = 0; layer < 2; layer++) { var off = fw + 24 + layer * 11 + r() * 8, x = cx0 + nx * off * sd + gauss(r) * 2, y = cy0 + ny * off * sd + gauss(r) * 2; if (ok(x, y, 5.5)) out.push(mkTree(r() < 0.5 ? 'oak' : 'mesq', x, y, 0.85 + r() * 0.4)); } }); } }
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
    var club = CLUB[input.club] || CLUB['7I'], lie = LIES[start.lie] || LIES.fairway, type = TYPES[input.type] || TYPES.normal;
    var power = clamp(+input.power || 0, 0, 1.12), path = clamp(+input.path || 0, -1, 1), aim = +input.aim || 0;
    var ev = [], samples = [], res = { events: ev, samples: samples, club: club.id };
    var p = [start.x, start.y, heightAt(H, start.x, start.y)], v = [0, 0, 0], w = [0, 0, 0], t = 0, a = [0, 0, 0], vr = [0, 0, 0];
    var noiseP = 0, noiseA = 0;
    if (r) { var acc = lie.acc + Math.max(0, power - 1) * 0.6; noiseP = gauss(r) * acc; noiseA = gauss(r) * acc * 0.6; }
    var mode = 'fly';
    if (club.putter) {
      var dPin = H.kind === 'putt' ? puttRemain(H, start.x, start.y) : Math.hypot(H.pin.x - start.x, H.pin.y - start.y), sc = H.kind === 'putt' ? puttScaleP(dPin) : puttScale(dPin);
      var target = sc * Math.min(power, 1.08) * (1 + noiseP * 0.15), sp0;
      if (H.kind === 'putt') { var sl = surfaceAt(H, start.x, start.y); sp0 = target > 0.02 ? Math.sqrt(2 * G * (5 / 7) * (PSURF.green.roll * target + (sl === 'sand' ? PSURF.sand.roll * Math.min(target * 0.1, 0.22) : 0))) + 0.02 : 0; } // the stroke rolls `target` on the putting surface; from sand it has to plough out first (a firm stroke escapes, a soft one stays)
      else sp0 = target > 0.02 ? puttSpeed(target, surfaceAt(H, start.x, start.y)) : 0;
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
        if (p[2] <= ground && t < 0.07 && !landed && v[2] > 0) { p[2] = ground + 0.002; } // clear a bunker lip / tee box edge right after impact
        else if (p[2] <= ground) {
          p[2] = ground;
          var first = !landed; if (first) { landed = [p[0], p[1]]; res.carryPt = [p[0], p[1]]; }
          if (surf === 'ob') { out = 'ob'; ev.push({ t: t, type: first ? 'land' : 'bounce', surf: surf, x: p[0], y: p[1], z: p[2] }); ev.push({ t: t, type: 'ob', x: p[0], y: p[1], z: p[2] }); break; }
          var hs = Math.hypot(v[0], v[1]);
          // dunk: straight into the cup
          var cdx = p[0] - H.pin.x, cdy = p[1] - H.pin.y;
          if (cdx * cdx + cdy * cdy < (CUP_R + 0.006) * (CUP_R + 0.006) && hs < 7) { ev.push({ t: t, type: 'land', surf: surf, x: p[0], y: p[1], z: p[2] }); ev.push({ t: t, type: 'cup', dunk: true, x: H.pin.x, y: H.pin.y, z: p[2] }); out = 'cup'; p[0] = H.pin.x; p[1] = H.pin.y; p[2] -= 0.08; break; }
          var n = normalAt(H, p[0], p[1]), sp = SURF[surf], vn2 = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
          var spd2 = Math.hypot(v[0], v[1], v[2]), inAng = Math.asin(clamp(-vn2 / (spd2 || 1), -1, 1));
          if (surf === 'sand' && first && inAng > 0.85 && spd2 > 16) { // fried egg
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
    for (var d = 0; d < 120; d += 0.5) {
      var x = entry[0] + dx * d, y = entry[1] + dy * d, s = surfaceAt(H, x, y);
      if (s !== 'water' && s !== 'ob' && waterQ(H, x, y) > 1.12) { var x2 = x + dx * 2, y2 = y + dy * 2, s2 = surfaceAt(H, x2, y2); if (s2 !== 'water' && s2 !== 'ob') return { x: x2, y: y2, lie: s2 === 'sand' ? 'sand' : s2 === 'tee' ? 'fairway' : s2 }; return { x: x, y: y, lie: s }; }
    }
    return { x: prev.x, y: prev.y, lie: prev.lie };
  }

  // ------------------------------------------------------------------ wind
  function windFor(state, shotNo) { // base wind per hole, small gusts per shot (deterministic)
    var r = rng(hashStr(state.seed + ':w:' + state.h)), sp = 1 + r() * 6.5, dir = r() * 6.283;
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
  var COLORS = ['#ffffff', '#ffd23f', '#ff6b3d', '#3fc1ff', '#b6ff3f', '#ff4fa3'];
  function newMatch(o) {
    o = o || {};
    var players = (o.players && o.players.length ? o.players : [{ name: 'Player 1' }]).slice(0, 4).map(function (p, i) { return { name: String(p.name || 'Player ' + (i + 1)).slice(0, 14), color: p.color || COLORS[i] }; });
    var cid = (o.course || (o.opts && o.opts.course)) === 'putt' ? 'putt' : 'main';
    var holes = o.holes || (cid === 'putt' ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : [0, 1, 2]);
    var s = { v: 1, seed: String(o.seed == null ? 'lsl' : o.seed), course: cid === 'putt' ? PUTT.name : COURSE.name, cid: cid, holes: holes, players: players, opts: { skins: !!(o.opts && o.opts.skins), ctp: !(o.opts && o.opts.ctp === false), practice: !!(o.opts && o.opts.practice), course: cid },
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
    if (sim.plugged) return 'Fried egg in the sand';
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
  // scripted putter (tests, captures): searches aim x pace with the exact seed the shot will use; scores by distance left along the hole
  function planPutt(s, seed, o) {
    o = o || {}; var p = s.turn, b = s.balls[p], H = holeOf(s), tg = puttTarget(H, b.x, b.y), base = Math.atan2(tg.x - b.x, tg.y - b.y), best = null;
    var score = function (r) { if (r.holed) return -1; var q = r.lie, d = puttRemain(H, r.sim.rest.x, r.sim.rest.y); if (r.penalty) d += 1000; if (q === 'sand') d += 3; else if (q === 'rough') d += 0.8; return d; };
    var one = function (aim, pw) { pw = +Math.max(0.03, Math.min(1, pw)).toFixed(4); aim = +aim.toFixed(5); var r = applyShot(s, { p: p, club: 'PT', aim: aim, power: pw, path: 0, seed: seed }).result, sc = score(r); if (!best || sc < best.sc) best = { sc: sc, aim: aim, power: pw, holed: r.holed, lie: r.lie, out: r.out }; };
    var span = o.span || 0.6, step = o.step || 0.03;
    for (var da = -span; da <= span + 1e-9; da += step) for (var pw = 0.04; pw <= 1.0001; pw += 0.035) one(base + da, pw);
    if (best.sc >= 1000) for (var da2 = -1.5; da2 <= 1.5; da2 += 0.02) for (var pw2 = 0.04; pw2 <= 1.0001; pw2 += 0.035) one(base + da2, pw2); // blocked: look for the bridge / way around
    var c = best; for (var d2 = -step; d2 <= step + 1e-9; d2 += step / 5) for (var p2 = -0.035; p2 <= 0.035 + 1e-9; p2 += 0.007) one(c.aim + d2, c.power + p2);
    return best;
  }
  // aim assist for putts: the start line that holes the putt at a good pace (rolling ~0.45 m past on the flat), break included
  function puttLine(s, p) {
    p = p == null ? s.turn : p; var b = s.balls[p], H = holeOf(s), d = Math.hypot(H.pin.x - b.x, H.pin.y - b.y);
    var sc = H.kind === 'putt' ? puttScaleP(puttRemain(H, b.x, b.y)) : puttScale(d), pw = Math.min(1, (d + 0.45) / sc), base = Math.atan2(H.pin.x - b.x, H.pin.y - b.y), best = null;
    for (var da = -0.3; da <= 0.3001; da += 0.004) { var r = simulate(H, { x: b.x, y: b.y, lie: b.lie }, { club: 'PT', aim: base + da, power: pw }, [0, 0], null, { coarse: true }), q;
      if (r.out === 'cup') q = Math.abs(da) * 0.001; else { var S = r.samples, m = 9; for (var i = 0; i < S.length; i += 3) m = Math.min(m, Math.hypot(S[i] - H.pin.x, S[i + 1] - H.pin.y)); q = 1 + m; }
      if (!best || q < best.q) best = { q: q, aim: base + da, power: pw }; }
    // centre of the holing window
    if (best.q < 1) { var lo = best.aim, hi = best.aim; for (var k = 1; k < 40; k++) { if (simulate(H, { x: b.x, y: b.y, lie: b.lie }, { club: 'PT', aim: best.aim - k * 0.002, power: pw }, [0, 0], null, { coarse: true }).out !== 'cup') break; lo = best.aim - k * 0.002; }
      for (k = 1; k < 40; k++) { if (simulate(H, { x: b.x, y: b.y, lie: b.lie }, { club: 'PT', aim: best.aim + k * 0.002, power: pw }, [0, 0], null, { coarse: true }).out !== 'cup') break; hi = best.aim + k * 0.002; } best.aim = (lo + hi) / 2; }
    return { aim: best.aim, power: pw, holes: best.q < 1 };
  }
  function predict(s, input) { var b = s.balls[s.turn], H = holeOf(s), w = windFor(s, s.shotNo); return simulate(H, { x: b.x, y: b.y, lie: b.lie }, input, [w.x, w.y], null, { maxT: input.flightOnly ? 12 : 45, coarse: !!input.coarse }); }
  function replay(o, inputs) { var s = newMatch(o), out = []; inputs.forEach(function (inp) { var r = applyShot(s, inp); s = r.state; out.push(r.result); }); return { state: s, results: out }; }
  function totals(s) { return s.players.map(function (pl, i) { var st = 0, par = 0, n = 0; s.scores[i].forEach(function (v, h) { if (v != null) { st += v; par += hole(s.holes[h], s.cid).par; n++; } }); var sty = s.style[i].reduce(function (a, v) { return a + (v || 0); }, 0); return { p: i, name: pl.name, strokes: st, toPar: st - par, holes: n, style: sty }; }); }
  function standings(s) { return totals(s).sort(function (a, b) { return (a.toPar - b.toPar) || (b.style - a.style) || (a.p - b.p); }); }

  return {
    YD: YD, FT: FT, SPINS: SPINS, PUTT: PUTT, puttRemain: puttRemain, puttScaleP: puttScaleP, puttTarget: puttTarget, planPutt: planPutt, puttLine: puttLine, CUP_R: CUP_R, BALL_R: BALL_R, DT: DT, SAMPLE: SAMPLE, CLUBS: CLUBS, CLUB: CLUB, TYPES: TYPES, LIES: LIES, SURF: SURF, COURSE: COURSE, TREE: TREE, COLORS: COLORS,
    hole: hole, holeOf: holeOf, playE: playE, heightAt: heightAt, normalAt: normalAt, gradAt: gradAt, surfaceAt: surfaceAt, waterQ: waterQ, corr: corr,
    simulate: simulate, flatCarry: flatCarry, zoneShot: zoneShot, clubSpeeds: clubSpeeds, puttScale: puttScale, puttSpeed: puttSpeed, pathShape: pathShape, windFor: windFor,
    newMatch: newMatch, applyShot: applyShot, nextTurn: nextTurn, suggestClub: suggestClub, aimAtPin: aimAtPin, distToPin: distToPin, predict: predict, replay: replay,
    scoreName: scoreName, strokeLimit: strokeLimit, totals: totals, standings: standings, dropPoint: dropPoint, rng: rng, hashStr: hashStr, fbm: fbm, vnoise: vnoise, clone: clone
  };
});
