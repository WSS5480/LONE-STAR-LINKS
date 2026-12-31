// Lone Star Links — the 3D world for one hole: terrain (splat-mapped with crisp antialiased edges, mow stripes that follow
// the route, clean palette colours with a little photo grain, checker-mown greens, baked tree shadows / AO / bunker lips), calm water,
// photo sky dome, distant tree-covered ridges, photo cut-out trees (tidy clusters, no brush/reeds/tufts) as instanced camera-facing billboards
// (one atlas, one draw), landmarks, flag, cup, tee markers, ball + shadow + trail, aim marker, green-read grid, particles.
// Engine frame (x right, y forward, z up) maps to Three as (x, z, -y).
import * as THREE from './three.module.min.js';
import { venueLayout, buildVenue } from './venue.js';
import { bayFor } from './bay.js';
import { createTrees3D, is3D } from './trees3d.js';

const G = window.Golf;
export const V3 = (x, y, z) => new THREE.Vector3(x, z, -y);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// low warm afternoon sun, matched to the photo sky (its sun sits at 91% across, 16% up): azimuth 62° right of the line, 20° up
const SUN_AZ = 100 * Math.PI / 180, SUN_EL = 30 * Math.PI / 180;
const SUN = new THREE.Vector3(Math.sin(SUN_AZ) * Math.cos(SUN_EL), Math.cos(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL));
const SUN3 = new THREE.Vector3(SUN.x, SUN.z, -SUN.y);
const SKY = { u: 0.91, elTop: 55 * Math.PI / 180 }; SKY.az0 = SUN_AZ - SKY.u * Math.PI;
// shared GLSL: look up the photo sky (mirrored every 180° so the dome has no seam)
const SKY_GLSL = `uniform sampler2D skyTex; uniform float az0, elTop; uniform vec3 skyTop, skyLow, skyGnd;
  vec3 skyCol(vec3 d) { float az = atan(d.x, -d.z); float u = mod((az - az0) / 3.14159265, 2.0); if (u > 1.0) u = 2.0 - u;
    float el = asin(clamp(d.y, -1.0, 1.0)), v = el / elTop; vec3 c = texture2D(skyTex, vec2(u, clamp(v, 0.006, 0.994))).rgb;
    c = mix(c, skyTop, smoothstep(0.8, 1.3, v)); c = mix(c, skyLow, smoothstep(0.02, -0.03, v)); c = mix(c, skyGnd, smoothstep(-0.02, -0.25, v)); return c; }`;

function merge(geos) { // tiny BufferGeometryUtils.mergeGeometries: position / normal / uv (+ index)
  let pos = [], nor = [], uv = [], idx = [], off = 0;
  geos.forEach(g => { const p = g.attributes.position.array, n = g.attributes.normal ? g.attributes.normal.array : null, u = g.attributes.uv ? g.attributes.uv.array : null, cnt = g.attributes.position.count;
    for (let i = 0; i < cnt * 3; i++) pos.push(p[i]); for (let i = 0; i < cnt * 3; i++) nor.push(n ? n[i] : 0); for (let i = 0; i < cnt * 2; i++) uv.push(u ? u[i] : 0);
    if (g.index) { const ia = g.index.array; for (let i = 0; i < ia.length; i++) idx.push(ia[i] + off); } else for (let i = 0; i < cnt; i++) idx.push(i + off);
    off += cnt; });
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); m.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); m.setIndex(idx); return m;
}
// white/black banded flagstick (readable at distance)
let _pin = null; function pinTex() { if (_pin) return _pin; const c = document.createElement('canvas'); c.width = 4; c.height = 64; const x = c.getContext('2d'); for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#1c1c1c' : '#f6f4ee'; x.fillRect(0, i * 8, 4, 8); } _pin = new THREE.CanvasTexture(c); _pin.colorSpace = THREE.SRGBColorSpace; _pin.magFilter = THREE.NearestFilter; return _pin; }
function loadImg(src) { return new Promise(ok => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }); }
// fallback sky when no photo is present: a plain gradient strip in the same layout
function skyFallback() { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#2a63b8'); g.addColorStop(0.7, '#8fb6dc'); g.addColorStop(1, '#e9d6b8'); x.fillStyle = g; x.fillRect(0, 0, 4, 256); return c; }
function avgRows(img, y0, y1) { const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 64, 64); const d = x.getImageData(0, Math.floor(y0 * 64), 64, Math.max(1, Math.floor((y1 - y0) * 64))).data; let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } return new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace); }
// drawn stand-in (only used when a photo cut-out is missing)
function drawnTree(kind) { const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d'), R = rnd(kind.length * 7);
  x.fillStyle = '#4a3826'; x.fillRect(122, 150, 12, 106); for (let i = 0; i < 600; i++) { const a = R() * 6.283, d = Math.pow(R(), 0.6) * 100; x.fillStyle = ['#3d5a25', '#4f6e2e', '#5f7f38', '#33501f'][(R() * 4) | 0]; x.beginPath(); x.arc(128 + Math.cos(a) * d, 100 + Math.sin(a) * d * 0.7, 5 + R() * 5, 0, 6.283); x.fill(); } return c; }
// Dec 8 2026 (Mesa Roja): small desert plants as drawn cut-outs. Decoration only (the engine has no plant there), so they stay off the grass.
function drawnYucca() { const c = document.createElement('canvas'); c.width = 200; c.height = 340; const x = c.getContext('2d'), R = rnd(4711); x.lineCap = 'round';
  for (let i = 0; i < 70; i++) { const y = 176 + R() * 150, w = 8 + R() * 6; x.strokeStyle = ['#6b5a3e', '#7d6a48', '#58492f', '#8a7650'][(R() * 4) | 0]; x.lineWidth = 3.5; x.beginPath(); x.moveTo(100 + (R() - 0.5) * 8, y); x.lineTo(100 + (R() - 0.5) * 2 * w, y + 8 + R() * 12); x.stroke(); }
  for (let i = 0; i < 120; i++) { const a = -Math.PI * (1.12 - 1.24 * R()), len = 58 + R() * 40, x0 = 100 + (R() - 0.5) * 9, y0 = 172 + (R() - 0.5) * 12; x.strokeStyle = ['#56733f', '#6a8a4c', '#7f9d5c', '#48633a', '#8fab6a'][(R() * 5) | 0]; x.lineWidth = 2.4 + R() * 1.8; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len * 0.92); x.stroke(); }
  x.strokeStyle = '#8a9a6a'; x.lineWidth = 3.5; x.beginPath(); x.moveTo(100, 150); x.lineTo(103, 34); x.stroke();
  for (let i = 0; i < 90; i++) { const t = R(), y = 20 + t * 84, w = 3 + Math.sin(t * Math.PI) * 15; x.fillStyle = ['#f4efd6', '#e9e2c0', '#fbf8ea', '#ded6b0'][(R() * 4) | 0]; x.beginPath(); x.arc(103 + (R() - 0.5) * 2 * w, y, 3 + R() * 2.6, 0, 6.283); x.fill(); }
  return c; }
function drawnPear() { const c = document.createElement('canvas'); c.width = 280; c.height = 180; const x = c.getContext('2d'), R = rnd(9173);
  const pad = (px, py, rx, ry, rot) => { x.save(); x.translate(px, py); x.rotate(rot); const g = x.createLinearGradient(-rx, -ry, rx, ry); g.addColorStop(0, '#8fb06a'); g.addColorStop(0.6, '#6f9452'); g.addColorStop(1, '#52763f'); x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, rx, ry, 0, 0, 6.283); x.fill(); x.strokeStyle = 'rgba(40,66,34,0.75)'; x.lineWidth = 2; x.stroke();
    x.fillStyle = 'rgba(232,236,200,0.75)'; for (let i = 0; i < 9; i++) { x.beginPath(); x.arc((R() - 0.5) * rx * 1.4, (R() - 0.5) * ry * 1.4, 1.1, 0, 6.283); x.fill(); } x.restore(); };
  const P = []; for (let i = 0; i < 7; i++) P.push([40 + i * 33 + (R() - 0.5) * 12, 142 + (R() - 0.5) * 8, 17 + R() * 6, 26 + R() * 7, (R() - 0.5) * 0.7]);
  for (let i = 0; i < 6; i++) { const q = P[(R() * 7) | 0]; P.push([q[0] + (R() - 0.5) * 30, q[1] - 34 - R() * 12, 14 + R() * 5, 21 + R() * 6, (R() - 0.5) * 1.0]); }
  for (let i = 0; i < 3; i++) { const q = P[7 + ((R() * 6) | 0)]; P.push([q[0] + (R() - 0.5) * 22, q[1] - 28 - R() * 8, 11 + R() * 4, 17 + R() * 4, (R() - 0.5) * 1.0]); }
  P.sort((a, b2) => a[1] - b2[1]).forEach(q => pad(q[0], q[1], q[2], q[3], q[4]));
  P.slice(0, 7).forEach(q => { x.fillStyle = R() < 0.6 ? '#b3386a' : '#e8c23a'; x.beginPath(); x.arc(q[0] + (R() - 0.5) * 12, q[1] - q[3] * 0.92, 4.2, 0, 6.283); x.fill(); });
  return c; }
// Dec 8 2026 (realism stage 2): a clump of reeds / cattails for the water's edge
function drawnReeds() { const c = document.createElement('canvas'); c.width = 220; c.height = 260; const x = c.getContext('2d'), R = rnd(5821); x.lineCap = 'round';
  for (let i = 0; i < 150; i++) { const x0 = 110 + (R() - 0.5) * 150, len = 90 + R() * 160, bend = (R() - 0.5) * 60, y0 = 258; x.strokeStyle = ['#5b7a34', '#6f8f3e', '#4b6a2c', '#87a24c', '#7a8f45', '#a0ae5e'][(R() * 6) | 0]; x.lineWidth = 1.6 + R() * 2.4;
    x.beginPath(); x.moveTo(x0, y0); x.quadraticCurveTo(x0 + bend * 0.3, y0 - len * 0.6, x0 + bend, y0 - len); x.stroke();
    if (R() < 0.12) { x.strokeStyle = '#5a3d22'; x.lineWidth = 6; x.beginPath(); x.moveTo(x0 + bend * 0.92, y0 - len * 0.92); x.lineTo(x0 + bend * 0.97, y0 - len * 0.78); x.stroke(); } }
  return c; }
// round 12 (main course): a fine 0.25 m mesh round every bunker. Coarse cells that touch a bunker (sand, face or lip) are split into
// S x S sub-cells on the exact engine height; where a split cell meets a plain one, the edge points lie on the plain cell's straight
// edge, so the meshes meet with no crack. Shared corner/edge vertices are reused (smooth normals). Every vertex also carries the bunker
// field (bk: metres inside the sand, face side 0-1, place on the face 0-1; rk: rake coordinates) for the sand shader. Returns the merged
// geometry arrays and drawnH(x, y), the exact height the mesh draws at any point (the ball and the golfer stand on it).
function fineTerrain(H, xs, ys, pos, uv, step, hAt) {
  const nx = xs.length, ny = ys.length, S = Math.max(2, Math.round(step / 0.25)), fine = new Map(), key = (i, j) => j * nx + i;
  const find = (A, v) => { let lo = 0, hi = A.length - 2; if (v < A[0] || v >= A[A.length - 1]) return -1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (A[m] <= v) lo = m; else hi = m - 1; } return lo; };
  const BK = G.bunkersOf(H);
  BK.forEach(B => { const r = Math.max(B.rx, B.ry) * 1.15 + Math.max.apply(null, B.fwt) + 0.8, i0 = find(xs, B.x - r), i1 = find(xs, B.x + r), j0 = find(ys, B.y - r), j1 = find(ys, B.y + r);
    for (let j = Math.max(0, j0); j <= j1; j++) for (let i = Math.max(0, i0); i <= i1; i++) { if (fine.has(key(i, j))) continue; let hit = false;
      for (let a = 0; a <= 4 && !hit; a++) for (let c = 0; c <= 4 && !hit; c++) { const e = G.bunkerAt(H, xs[i] + (xs[i + 1] - xs[i]) * a / 4, ys[j] + (ys[j + 1] - ys[j]) * c / 4); if (e && e.t < 1.25) hit = true; }
      if (hit) fine.set(key(i, j), null); } });
  const P = Array.from(pos), U = Array.from(uv), vmap = new Map(), b = H.bounds, Wd = b.x1 - b.x0, Ld = b.y1 - b.y0, idx = [];
  const ph = k => P[k * 3 + 1];
  fine.forEach((_, kk) => { const i = kk % nx, j = (kk - i) / nx, x0 = xs[i], x1 = xs[i + 1], y0 = ys[j], y1 = ys[j + 1], c00 = key(i, j), c10 = key(i + 1, j), c01 = key(i, j + 1), c11 = key(i + 1, j + 1);
    const hs = new Float32Array((S + 1) * (S + 1)), ids = new Int32Array((S + 1) * (S + 1));
    for (let bb = 0; bb <= S; bb++) for (let a = 0; a <= S; a++) { let id;
      if ((a === 0 || a === S) && (bb === 0 || bb === S)) id = a === 0 ? (bb === 0 ? c00 : c01) : (bb === 0 ? c10 : c11);
      else { const gk = (j * S + bb) * 1e6 + (i * S + a); id = vmap.get(gk);
        if (id === undefined) { const x = x0 + (x1 - x0) * a / S, y = y0 + (y1 - y0) * bb / S; let h;
          if (a === 0 && !fine.has(key(i - 1, j))) h = ph(c00) + (ph(c01) - ph(c00)) * bb / S; // on a plain neighbour's edge: its straight line
          else if (a === S && !fine.has(key(i + 1, j))) h = ph(c10) + (ph(c11) - ph(c10)) * bb / S;
          else if (bb === 0 && !fine.has(key(i, j - 1))) h = ph(c00) + (ph(c10) - ph(c00)) * a / S;
          else if (bb === S && !fine.has(key(i, j + 1))) h = ph(c01) + (ph(c11) - ph(c01)) * a / S;
          else h = hAt(x, y);
          id = P.length / 3; P.push(x, h, -y); U.push((x - b.x0) / Wd, (y - b.y0) / Ld); vmap.set(gk, id); } }
      ids[bb * (S + 1) + a] = id; hs[bb * (S + 1) + a] = ph(id); }
    for (let bb = 0; bb < S; bb++) for (let a = 0; a < S; a++) { const A0 = ids[bb * (S + 1) + a], A1 = ids[bb * (S + 1) + a + 1], C0 = ids[(bb + 1) * (S + 1) + a], C1 = ids[(bb + 1) * (S + 1) + a + 1]; idx.push(A0, A1, C0, A1, C1, C0); }
    fine.set(kk, hs); });
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { if (fine.has(key(i, j))) continue; const a = key(i, j), c = a + nx; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  // the bunker field per vertex
  const nv = P.length / 3, bk = new Float32Array(nv * 4), rk = new Float32Array(nv * 2);
  for (let k = 0; k < nv; k++) { const x = P[k * 3], y = -P[k * 3 + 2], e = BK.length ? G.bunkerAt(H, x, y) : null;
    if (!e) { bk[k * 4] = -9; bk[k * 4 + 2] = 9; continue; }
    const B = e.b, ang = Math.atan2(B.s, B.c) + (B.rx >= B.ry ? 0 : Math.PI / 2), dx = x - B.x, dy = y - B.y;
    bk[k * 4] = clamp(e.sd, -9, 9); bk[k * 4 + 1] = e.w; bk[k * 4 + 2] = e.q < 1 ? -1 : Math.min(9, e.t); bk[k * 4 + 3] = B.kind === 'pot' ? 1 : 0;
    rk[k * 2] = -dx * Math.sin(ang) + dy * Math.cos(ang); rk[k * 2 + 1] = dx * Math.cos(ang) + dy * Math.sin(ang); }
  // the height the mesh draws at (x, y): the same triangles as the index buffer
  const tri = (h00, h10, h01, h11, u, v) => u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  const drawnH = (x, y) => { const i = find(xs, x), j = find(ys, y); if (i < 0 || j < 0) return hAt(x, y); const u = (x - xs[i]) / (xs[i + 1] - xs[i]), v = (y - ys[j]) / (ys[j + 1] - ys[j]), hs = fine.get(key(i, j));
    if (!hs) return tri(ph(key(i, j)), ph(key(i + 1, j)), ph(key(i, j + 1)), ph(key(i + 1, j + 1)), u, v);
    const fu = u * S, fv = v * S, a = Math.min(S - 1, Math.floor(fu)), bb = Math.min(S - 1, Math.floor(fv)), n = S + 1;
    return tri(hs[bb * n + a], hs[bb * n + a + 1], hs[(bb + 1) * n + a], hs[(bb + 1) * n + a + 1], fu - a, fv - bb); };
  return { pos: new Float32Array(P), uv: new Float32Array(U), idx: new Uint32Array(idx), bk, rk, drawnH, fineCells: fine.size, S };
}
export function createWorld(renderer, T) {
  const scene = new THREE.Scene();
  const W = { scene, hole: null, q: 0, t: 0, T };
  // ---------------------------------------------------------------- sky dome (photo) + fog tinted from it
  scene.fog = new THREE.FogExp2(new THREE.Color('#b9d2e6'), 0.00042);
  const skyU = { skyTex: { value: null }, az0: { value: SKY.az0 }, elTop: { value: SKY.elTop }, skyTop: { value: new THREE.Color('#2f5f9f') }, skyLow: { value: new THREE.Color('#d8c7a8') }, skyGnd: { value: new THREE.Color('#a59a78') }, sunDir: { value: SUN3 } };
  const skyMat = new THREE.ShaderMaterial({ uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }',
    fragmentShader: SKY_GLSL + `
      uniform vec3 sunDir; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); vec3 ph = skyCol(d);
        // clear saturated blue sky: a clean gradient carries the photo's brightest clouds only, softly (photo kept below the horizon)
        float el = clamp(d.y, 0., 1.), cl = smoothstep(0.42, 0.85, dot(ph, vec3(.3, .59, .11)));
        vec3 blue = mix(vec3(.13, .42, .96), vec3(.012, .1, .62), smoothstep(-0.02, 0.42, el)); // Dec 31 2026 (Steve's video: "this clean and clear"): deeper, cleaner blue
        vec3 col = mix(mix(blue, ph, 0.05), ph * vec3(1.12, 1.13, 1.16), cl * 0.72); col = mix(ph, col, smoothstep(-0.01, 0.03, d.y)); float s = max(dot(d, sunDir), 0.); col += vec3(1., .82, .6) * pow(s, 24.) * .25;
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), skyMat); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky); W.sky = sky; W.skyU = skyU;
  // ---------------------------------------------------------------- light: warm low sun, cool sky fill
  const hemi = new THREE.HemisphereLight(0xc4d6ea, 0x9aa66c, 2.3); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffdfb8, 2.95); sun.position.copy(SUN3).multiplyScalar(150); scene.add(sun); scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0xc6d8ea, 0.85); fill.position.set(-SUN3.x * 100, 60, -SUN3.z * 100); scene.add(fill); // soft light from the far side, so banks that face away from the sun are shaded, not black
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); const sc = sun.shadow.camera; sc.left = -18; sc.right = 18; sc.top = 18; sc.bottom = -18; sc.near = 1; sc.far = 400; sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04; sun.shadow.radius = 4; if ('intensity' in sun.shadow) sun.shadow.intensity = 0.72;
  W.sun = sun; W.hemi = hemi; W.SUN = SUN; W.SUN3 = SUN3;
  // ---------------------------------------------------------------- billboard atlas: photo tree cut-outs (oak, tidy mesquite, palm)
  const atlasC = document.createElement('canvas'); atlasC.width = 2048; const ATH = 3072; atlasC.height = ATH;
  const atlas = new THREE.CanvasTexture(atlasC); atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 4; atlas.minFilter = THREE.LinearMipmapLinearFilter;
  const SLOT = {};
  function pack(imgs) {
    const x = atlasC.getContext('2d', { willReadFrequently: true }); x.clearRect(0, 0, 2048, ATH);
    let cx = 4, cy = 4, rowH = 0;
    const lim = k => /^top|young/.test(k) ? 320 : 512; // crowns from above and the young tree need less
    Object.keys(imgs).sort((p, q) => Math.min(lim(q), imgs[q].height) - Math.min(lim(p), imgs[p].height)).forEach(k => { const im = imgs[k]; let w = im.width, h = im.height; const sc2 = Math.min(1, lim(k) / h); w = Math.round(w * sc2); h = Math.round(h * sc2);
      if (cx + w > 2044) { cx = 4; cy += rowH + 8; rowH = 0; }
      x.drawImage(im, cx, cy, w, h);
      // trim to the drawn alpha so trunks sit on the ground: find the lowest opaque row
      const d = x.getImageData(cx, cy, w, h).data; let bot = h - 1; outer: for (let yy = h - 1; yy >= 0; yy--) for (let xx = 0; xx < w; xx += 2) if (d[(yy * w + xx) * 4 + 3] > 128) { bot = yy; break outer; }
      let base = 0.5, cnt = 0, sum = 0; for (let xx = 0; xx < w; xx++) if (d[(bot * w + xx) * 4 + 3] > 128) { sum += xx; cnt++; } if (cnt) base = sum / cnt / w;
      SLOT[k] = { u: cx / 2048, v: 1 - (cy + bot + 1) / ATH, w: w / 2048, h: (bot + 1) / ATH, aspect: w / (bot + 1), base };
      if (cy + h > ATH) console.error('tree atlas is full:', k); cx += w + 8; rowH = Math.max(rowH, h); });
    W.atlasUsed = cy + rowH; atlas.needsUpdate = true;
  }
  const bbU = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { atlas: { value: atlas }, time: { value: 0 }, wind: { value: new THREE.Vector3(1, 0, 3) }, seeA: { value: new THREE.Vector3() }, seeB: { value: new THREE.Vector3() }, seeK: { value: 0 }, seeMS: { value: 0 }, lodR: { value: 0 }, lit: { value: new THREE.Color(1.05, 1.0, 0.94) } }]); bbU.atlas.value = atlas;
  const bbMat = new THREE.ShaderMaterial({ uniforms: bbU, fog: true, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 iPos; attribute vec2 iSize; attribute vec4 iUv; attribute vec3 iTint; attribute float iPhase; attribute vec4 iTop;
      attribute float iLod; uniform float time, seeK, lodR; uniform vec3 wind, seeA, seeB; varying vec2 vUv, vUvT; varying vec3 vTint; varying float vH, vNear, vS, vSee, vLod;
      #include <fog_pars_vertex>
      void main(){
        vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); vec3 right = normalize(vec3(camR.x, 0.0, camR.z) + vec3(1e-5, 0., 0.));
        float h = position.y; vec3 wp = iPos + right * position.x * iSize.x + vec3(0.0, h * iSize.y, 0.0);
        // Dec 18 2026 (Steve: "sway in the wind"): trees lean downwind with the hole's wind and rock in gusts — the top moves, the trunk base
        // stays put (h^2). wind.xy = downwind direction on the ground, wind.z = speed (mph). Each tree has its own phase so they don't move in step.
        float ws = wind.z, gust = 0.55 + 0.45 * sin(time * 0.37 + iPhase * 0.7) * sin(time * 0.23 + iPhase * 1.3), hh = h * h * iSize.y;
        vec3 dw = vec3(wind.x, 0.0, wind.y);
        wp += dw * hh * (0.0025 * ws + 0.0022 * ws * gust * (0.6 + 0.4 * sin(time * (1.3 + ws * 0.04) + iPhase)));
        wp += right * hh * (0.006 + 0.0011 * ws) * sin(time * (1.7 + ws * 0.05) + iPhase * 2.1) * (0.5 + 0.5 * gust);
        // Dec 8 2026: looking down on a tree (the high aiming view, fly-bys) it turns into its crown seen from above, laid toward the camera
        vec3 cen = iPos + vec3(0.0, iSize.y * 0.66, 0.0), toT = normalize(cen - cameraPosition); float s = iTop.z != 0.0 ? smoothstep(0.42, 0.72, -toT.y) : 0.0;
        vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), camRn = normalize(camR); float Dm = abs(iSize.x) * 0.92;
        wp = mix(wp, cen + camRn * position.x * Dm + camU * (h - 0.5) * Dm, s); vS = s; vUvT = vec2(iTop.x + (position.x + 0.5) * iTop.z, iTop.y + h * iTop.w);
        vUv = vec2(iUv.x + (position.x + 0.5) * iUv.z, iUv.y + h * iUv.w); vTint = iTint; vH = h;
        // round 12b: a tree the camera is up against (its canopy centre within about a third of its width) dissolves instead of filling the screen
        float dc = length((viewMatrix * vec4(iPos + vec3(0.0, iSize.y * 0.62, 0.0), 1.0)).xyz); vNear = smoothstep(0.3 * iSize.x, 0.52 * iSize.x, dc);
        // Dec 25 2026 (Steve: "We are having to shoot blind"): a tree standing on the line from the camera to the ball, or right in front of the
        // ball on the way it is aimed, goes see-through (about a fifth stays, so you still know it is there and can hit it). seeA = camera, seeB = past the ball
        vSee = 1.0; if (seeK > 0.0) { vec2 sa = seeA.xz, sb = seeB.xz - sa; float su = clamp(dot(iPos.xz - sa, sb) / max(dot(sb, sb), 1e-3), 0.0, 1.0), sd = distance(iPos.xz, sa + sb * su), sr = abs(iSize.x) * 0.5;
          vSee = mix(1.0, mix(0.26, 1.0, smoothstep(sr * 0.9, sr * 1.15 + 0.5, sd)), seeK); }
        vLod = iLod > 0.5 && lodR > 0.0 ? smoothstep(lodR - 6.0, lodR, distance(cameraPosition, iPos + vec3(0.0, iSize.y * 0.5, 0.0))) : 1.0; // near ones are solid trees (trees3d.js)
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mvPosition; if (vLod <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        #include <fog_vertex>
      }`,
    fragmentShader: `varying float vLod; uniform sampler2D atlas; uniform float seeMS; uniform vec3 lit; varying vec2 vUv, vUvT; varying vec3 vTint; varying float vH, vNear, vS, vSee;
      #include <fog_pars_fragment>
      void main(){ if (vLod < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < 1.0 - vLod) discard; float nr = seeMS > 0.5 ? vNear : min(vNear, vSee); if (nr < 0.999 && nr < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard; vec4 t = vS > 0.001 ? mix(texture2D(atlas, vUv), texture2D(atlas, vUvT), vS) : texture2D(atlas, vUv);
        // clean silhouettes: alpha sharpened to ~1 px around 0.5 so alpha-to-coverage antialiases the cut-out edge (no ragged fringe)
        float a = clamp((t.a - 0.5) / max(fwidth(t.a), 1e-3) + 0.5, 0.0, 1.0); if (a < 0.02) discard; if (seeMS > 0.5) a *= vSee; // 4x antialiasing: one sample in four = a smooth ghost; without it the dither above
        vec3 c = t.rgb * vTint * lit * mix(mix(0.62, 1.0, smoothstep(0.0, 0.3, vH)), 0.8, vS); c = max(mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.25), 0.0) * 1.12; // brighter, leafier canopies
        gl_FragColor = vec4(c, a);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  bbMat.alphaToCoverage = true; W.bbMat = bbMat; const T3 = W.trees3d = createTrees3D(bbU, SUN3);
  // ---------------------------------------------------------------- assets: sky photo + tree cut-outs (await before the first hole)
  W.load = async () => {
    const A = window.ART || {}, tex = A.tex || {}, trees = A.trees || {};
    // mesquite uses the tidy canopy cut-out (art/trees/mesq_tidy.webp) when present: the photo mesquite read as noisy twigs
    const [skyImg, oak, mesq, palm] = await Promise.all([loadImg(tex.sky), loadImg(trees.oak), loadImg(trees.mesq_tidy || trees.mesquite), loadImg(trees.palm)]);
    // Dec 8 2026 realism: AI-made cut-outs (Scenario, Steve's account): hardwoods for the woods, a forest edge, two houses, pond reeds
    const XN = ['pine', 'oakb', 'maple', 'poplar', 'young', 'forest', 'housea', 'houseb', 'reedsp', 'topa', 'topb', 'toppalm', 'topmesq', 'shrubbox', 'shrubazalea', 'shrubflower', 'shrubtexas', 'skyline'], XI = await Promise.all(XN.map(k => loadImg(trees[k]))), EX = {}; XN.forEach((k, i) => { if (XI[i]) EX[k] = XI[i]; });
    const st = new THREE.Texture(skyImg || skyFallback()); st.colorSpace = THREE.SRGBColorSpace; st.minFilter = THREE.LinearFilter; st.generateMipmaps = false; st.needsUpdate = true; skyU.skyTex.value = st;
    if (skyImg) { // fog, horizon and ambient colours taken from the photo itself
      const low = avgRows(skyImg, 0.9, 1.0), top = avgRows(skyImg, 0.0, 0.08), mid = avgRows(skyImg, 0.55, 0.75);
      skyU.skyLow.value.copy(low); skyU.skyTop.value.copy(top); skyU.skyGnd.value.copy(low.clone().lerp(new THREE.Color('#7d7a58'), 0.5));
      scene.fog.color.copy(low.clone().lerp(mid, 0.55).lerp(new THREE.Color('#9fc4e8'), 0.6)); skyU.skyLow.value.lerp(new THREE.Color('#9fc4e8'), 0.5); hemi.color.copy(mid.clone().lerp(top, 0.3));
    }
    pack(Object.assign({ oak: oak || drawnTree('oak'), mesq: mesq || drawnTree('mesq'), palm: palm || drawnTree('palm'), yucca: drawnYucca(), pear: drawnPear(), reeds: drawnReeds() }, EX));
    W.photoTrees = !!(oak && mesq && palm);
  };
  W.applyArt = () => { if (W.terrainMat) W.terrainMat.needsUpdate = true; };
  // ---------------------------------------------------------------- ball, shadow, trail, markers (persist between holes)
  // ball texture: a faint seam band + logo dot, so the roll is visible
  const btc = document.createElement('canvas'); btc.width = 128; btc.height = 64; { const x = btc.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, 128, 64); x.fillStyle = 'rgba(40,60,90,0.55)'; x.fillRect(0, 30, 128, 4); x.fillStyle = 'rgba(200,40,40,0.8)'; x.beginPath(); x.arc(32, 18, 6, 0, 6.283); x.fill(); x.beginPath(); x.arc(96, 46, 6, 0, 6.283); x.fill(); }
  const btex = new THREE.CanvasTexture(btc); btex.colorSpace = THREE.SRGBColorSpace;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(G.BALL_R, 20, 14), new THREE.MeshStandardMaterial({ color: 0xffffff, map: btex, roughness: 0.35, emissive: 0x444444, emissiveMap: btex }));
  ball.castShadow = true; scene.add(ball); W.ball = ball;
  const blob = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ map: T.soft, color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.renderOrder = 2; scene.add(blob); W.blob = blob;
  // trail: camera-facing ribbon over the last positions
  const TN = 45, trailPos = new Float32Array(TN * 2 * 3), trailA = new Float32Array(TN * 2), trailG = new THREE.BufferGeometry();
  trailG.setAttribute('position', new THREE.BufferAttribute(trailPos, 3)); trailG.setAttribute('a', new THREE.BufferAttribute(trailA, 1));
  const ti = []; for (let i = 0; i < TN - 1; i++) { const a = i * 2; ti.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } trailG.setIndex(ti);
  const trail = new THREE.Mesh(trailG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { col: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: 'attribute float a; varying float va; void main(){ va = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 col; varying float va; void main(){ gl_FragColor = vec4(col * va, va); }' }));
  trail.frustumCulled = false; scene.add(trail); W.trail = trail; W.trailPts = []; W.trailG = trailG;
  // aim: landing ring + arc dots + putt line
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
  const ringIn = new THREE.Mesh(new THREE.CircleGeometry(0.82, 48), new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
  const marker = new THREE.Group(); marker.add(ring); marker.add(ringIn); ring.rotation.x = ringIn.rotation.x = -Math.PI / 2; marker.renderOrder = 3; ring.renderOrder = ringIn.renderOrder = 3; scene.add(marker); marker.visible = false; W.marker = marker;
  const dotMat = new THREE.PointsMaterial({ size: 4.5, sizeAttenuation: false, map: T.soft, transparent: true, depthWrite: false, color: 0xfff6c0, opacity: 0.5 });
  const arc = new THREE.Points(new THREE.BufferGeometry(), dotMat); arc.frustumCulled = false; scene.add(arc); arc.visible = false; W.arc = arc;
  const shapeMat = new THREE.PointsMaterial({ size: 6, sizeAttenuation: false, map: T.soft, transparent: true, depthWrite: false, color: 0x9fe8ff, opacity: 0.6 });
  const shapeArc = new THREE.Points(new THREE.BufferGeometry(), shapeMat); shapeArc.frustumCulled = false; scene.add(shapeArc); shapeArc.visible = false; W.shapeArc = shapeArc;
  // ---------------------------------------------------------------- particles (one Points system, atlas: puff / leaf / drop / clump)
  const PN = 700, pp = new Float32Array(PN * 3), pc = new Float32Array(PN * 3), ps = new Float32Array(PN), pa = new Float32Array(PN), pf = new Float32Array(PN), pr = new Float32Array(PN);
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('color', new THREE.BufferAttribute(pc, 3)); pg.setAttribute('size', new THREE.BufferAttribute(ps, 1)); pg.setAttribute('alpha', new THREE.BufferAttribute(pa, 1)); pg.setAttribute('frame', new THREE.BufferAttribute(pf, 1)); pg.setAttribute('rot', new THREE.BufferAttribute(pr, 1));
  const pm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { atlas: { value: T.atlas }, scale: { value: 400 } },
    vertexShader: 'attribute vec3 color; attribute float size, alpha, frame, rot; varying vec3 vc; varying float va, vf, vr; uniform float scale; void main(){ vc = color; va = alpha; vf = frame; vr = rot; vec4 mv = modelViewMatrix * vec4(position,1.); gl_PointSize = clamp(size * scale / -mv.z, 0., 160.); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform sampler2D atlas; varying vec3 vc; varying float va, vf, vr; void main(){ vec2 c = gl_PointCoord - .5; float s = sin(vr), co = cos(vr); c = vec2(c.x*co - c.y*s, c.x*s + c.y*co) + .5; vec2 uv = (vec2(mod(vf,2.), floor(vf/2.)) + clamp(c,0.,1.)) * .5; vec4 t = texture2D(atlas, vec2(uv.x, 1.-uv.y)); if (t.a * va < .02) discard; gl_FragColor = vec4(vc, t.a * va); }' });
  const parts = new THREE.Points(pg, pm); parts.frustumCulled = false; parts.renderOrder = 5; scene.add(parts);
  const P = []; for (let i = 0; i < PN; i++) P.push({ life: 0 }); W.P = P; W.pm = pm;
  W.emit = (kind, x, y, z, o) => { // engine coords
    o = o || {}; const n = Math.round((o.n || 20) * (W.q >= 2 ? 0.5 : 1)), base = V3(x, y, z), R = Math.random;
    for (let k = 0; k < n; k++) {
      const p = P.find(q => q.life <= 0); if (!p) break;
      p.kind = kind; p.x = base.x; p.y = base.y; p.z = base.z; p.rot = R() * 6.28; p.vr = (R() - 0.5) * 8; p.frame = 0; p.drag = 1.2; p.g = 9.8;
      const a = R() * 6.283, sp = (o.sp || 4) * (0.4 + R() * 0.8), dir = o.dir || null;
      p.vx = Math.cos(a) * sp * 0.5; p.vz = Math.sin(a) * sp * 0.5; p.vy = (o.up || 4) * (0.5 + R() * 0.8);
      if (dir) { p.vx += dir.x * sp; p.vz += -dir.y * sp; }
      if (kind === 'sand') { p.col = [0.36 + R() * 0.07, 0.22 + R() * 0.04, 0.09 + R() * 0.02]; /* round 12b: linear (the post pass tone-maps particles too): reads as the sand, not white */ /* round 12: warm sand grains that read against the bright sand: mostly clumps (a spray), a little dust */ p.size = 0.1 + R() * 0.13; p.life = p.max = 0.9 + R() * 0.7; p.frame = R() < 0.15 ? 0 : 3; if (p.frame === 0) p.size *= 1.8; if (R() < 0.08) { p.frame = 0; p.size = 0.2 + R() * 0.22; p.g = 0.6; p.drag = 3; p.col = [0.62, 0.5, 0.3]; } }
      else if (kind === 'grain') { const v = R(), li = R() < 0.25; p.col = li ? [0.85, 0.6, 0.27] : [0.17 + v * 0.14, 0.115 + v * 0.09, 0.05 + v * 0.04]; /* linear, before the post pass's ACES: dark = the grain's shaded side */ p.size = 0.032 + R() * 0.045; p.life = p.max = 1.0 + R() * 0.7; p.frame = R() < 0.6 ? 3 : 2; p.g = 9.8; p.drag = 0.5; } /* round 12b: one sand grain (a splash is a few hundred, thrown in an arc, falling back): mostly the shaded side of the grain, so the spray reads against bright sand, a few catching the sun */
      else if (kind === 'dirt') { p.col = R() < 0.5 ? [0.32, 0.22, 0.13] : [0.3 + R() * 0.1, 0.48, 0.18]; p.size = 0.08 + R() * 0.12; p.life = p.max = 0.8 + R() * 0.5; p.frame = 3; }
      else if (kind === 'splash') { // a column up the middle, a crown of drops thrown outward, a little mist
        const q = R(), ang = R() * 6.283; p.frame = 2; p.col = [0.86 + R() * 0.1, 0.92 + R() * 0.06, 1]; p.g = 9.8; p.drag = 0.6;
        if (q < 0.45) { const sp2 = R() * 0.7; p.vx = Math.cos(ang) * sp2; p.vz = Math.sin(ang) * sp2; p.vy = 4.5 + R() * 4.5; p.size = 0.045 + R() * 0.06; p.life = p.max = 1.0 + R() * 0.5; }
        else if (q < 0.85) { const sp2 = 1.6 + R() * 1.6; p.vx = Math.cos(ang) * sp2; p.vz = Math.sin(ang) * sp2; p.vy = 1.8 + R() * 2; p.size = 0.035 + R() * 0.04; p.life = p.max = 0.7 + R() * 0.4; }
        else { p.frame = 0; p.vx = Math.cos(ang) * 0.6; p.vz = Math.sin(ang) * 0.6; p.vy = 1 + R(); p.g = 0.5; p.drag = 2.5; p.size = 0.12 + R() * 0.12; p.life = p.max = 1.1; p.col = [0.95, 0.97, 1]; } }
      else if (kind === 'leaf') { p.col = R() < 0.6 ? [0.3, 0.45, 0.16] : [0.55, 0.6, 0.25]; p.size = 0.12 + R() * 0.12; p.life = p.max = 2 + R() * 1.5; p.frame = 1; p.g = 1.6; p.drag = 2.5; }
      else if (kind === 'puff') { p.col = o.col || [0.9, 0.86, 0.75]; p.size = 0.12 + R() * 0.15; p.life = p.max = 0.8 + R() * 0.4; p.frame = 0; p.g = -0.3; p.drag = 3; }
      else if (kind === 'spark') { p.col = [1, 0.95, 0.7]; p.size = 0.07; p.life = p.max = 0.35; p.frame = 2; p.g = 3; }
      else if (kind === 'confetti') { p.col = [[1, .85, .2], [1, .3, .3], [.3, .8, 1], [1, 1, 1]][(R() * 4) | 0]; p.size = 0.035 + R() * 0.03; p.life = p.max = 2.5; p.frame = 1; p.g = 2; p.drag = 1.8; }
      if (o.size) p.size *= o.size; if (o.life) { p.life *= o.life; p.max = p.life; } // round 12: bigger / longer-lived puffs (sand cloud)
    }
  };
  // ---------------------------------------------------------------- decals: ball marks, divots, splash rings
  const decals = []; const decalG = new THREE.CircleGeometry(1, 16);
  W.decal = (kind, x, y, dir) => {
    const H = W.hole; if (!H) return; const z = G.heightAt(H, x, y), n = G.normalAt(H, x, y);
    let d = decals.find(q => !q.m.visible && q.kind === kind);
    if (!d) { d = { kind, m: new THREE.Mesh(decalG, new THREE.MeshBasicMaterial({ color: kind === 'mark' ? 0x2a3f1a : kind === 'divot' ? 0x4a3420 : kind === 'scar' || kind === 'pit' ? 0x8a6a3e : 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide, map: kind === 'ripple' ? null : T.soft })) }; d.m.renderOrder = 2; decals.push(d); scene.add(d.m); }
    if (kind === 'ripple') { d.m.geometry = new THREE.RingGeometry(0.86, 1, 40); d.m.material.opacity = 0.8; }
    d.m.visible = true; d.age = 0; d.m.position.copy(V3(x, y, (kind === 'ripple' ? H.waterLevel : z) + 0.02));
    d.m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), kind === 'ripple' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(n[0], n[2], -n[1]));
    if (kind === 'divot') { d.m.scale.set(0.16, 0.36, 1); if (dir != null) d.m.rotateZ(-dir); } else if (kind === 'mark') d.m.scale.set(0.05, 0.05, 1);
    else if (kind === 'scar') { d.m.scale.set(0.3, 0.72, 1); if (dir != null) d.m.rotateZ(-dir); d.m.material.opacity = 0.5; } // round 12: where the club splashed the sand out
    else if (kind === 'pit') { d.m.scale.set(0.17, 0.17, 1); d.m.material.opacity = 0.55; } // a landing / plug mark in the sand
    else d.m.scale.set(0.3, 0.3, 1);
  };
  // ---------------------------------------------------------------- per-hole build
  let holeGroup = null;
  W.loadHole = (H, num) => {
    if (holeGroup) { scene.remove(holeGroup); holeGroup.traverse(o => { if (o.geometry && !o.userData.keepGeo) o.geometry.dispose(); }); (W.holeTex || []).forEach(t => t.dispose()); W.holeTex = []; } // splat maps + flag texture are per hole: free them (they leaked 4 textures a hole)
    decals.forEach(d => { d.m.visible = false; });
    W.hole = H; holeGroup = new THREE.Group(); scene.add(holeGroup);
    if (H.kind === 'putt') G.prep(H); // draw from the same 0.1 m grid the ball rolls on
    const lay = H.kind === 'putt' ? venueLayout(H) : null;
    const b = H.bounds, Wd = b.x1 - b.x0, Ld = b.y1 - b.y0, r = rnd(H.seed), D = H.def;
    // far ground height beyond the course edge (shared by the terrain skirt)
    // links holes (round 13, Padre Dunes): low dunes inland; on the sea side a beach that runs down into the Gulf (seaX = the shoreline)
    const links = H.kind !== 'putt' && !!D.links, seaX = links && D.sea ? (D.sea > 0 ? b.x1 - 25 : b.x0 + 25) : 0; W.links = links;
    // Dec 8 2026: themed courses. 'desert' (Mesa Roja): tan desert floor, red rock on steep ground, mesas on the horizon, mesquite only.
    // 'hills' (Bluebonnet Bluffs): lush greens, limestone on steep ground, bluebonnets in the long grass, bigger hills behind.
    // Dec 18 2026: 'pines' (Piney Woods, Steve's ask for a big tall-pine parkland look): emerald fairways, pine straw under tall pines,
    // azalea beds round the tees and greens, white sand, dark pine forest to the horizon.
    const TH = H.kind !== 'putt' && !links && (D.theme === 'desert' || D.theme === 'hills' || D.theme === 'pines') ? D.theme : null; W.theme = TH;
    const farH = H.kind === 'putt' ? (x, y) => -0.04 : links ? (x, y) => { const land = 2.2 + G.fbm(x / 70, y / 70, 9, 3) * 3.2 + G.fbm(x / 23, y / 23, 4, 2) * 0.8; if (!D.sea) return land; const sd = (x - seaX) * D.sea; return sd > 0 ? -2.6 - Math.min(sd, 300) * 0.01 : land + (-1.9 - land) * sstep(-70, 0, sd); }
      : D.walls ? (x, y) => { const q = G.segInfo(D.route, x, y), sd = (x - q.px) * q.ty - (y - q.py) * q.tx; return H.teeH * 0.3 + 7 + G.fbm(x / 260, y / 260, 9, 3) * 9 + (D.walls[0] + (D.walls[1] - D.walls[0]) * sstep(-40, 40, sd)) * 0.85; }
      : (x, y) => H.teeH * 0.3 + 7 + G.fbm(x / 260, y / 260, 9, 3) * 9;
    // putting holes are only 20-46 m wide, so the old 30 m inward blend to the far ground covered the whole hole and the mesh
    // sat up to 0.7 m off the engine's height (ball buried at address, floating on the roll): on putt holes the playable area is
    // the engine's height exactly and the blend to the far ground happens outside the bounds
    const hAt = H.kind === 'putt'
      ? (x, y) => { const e = Math.min(x - b.x0, b.x1 - x, y - b.y0, b.y1 - y), h = G.heightAt(H, x, y); return e >= 0 ? h : h + (farH(x, y) - h) * sstep(0, 14, -e); }
      : (x, y) => { const e = Math.min(x - b.x0, b.x1 - x, y - b.y0, b.y1 - y); if (e < 0) return farH(x, y); const h = G.heightAt(H, x, y); return e < 30 ? farH(x, y) + (h - farH(x, y)) * sstep(0, 30, e) : h; };
    W.hAt = hAt;
    // -- terrain: rectilinear grid, 2 m inside the course, stretching out to the horizon
    const step = H.kind === 'putt' ? 0.16 : (W.q >= 2 ? 3 : 2); // putt holes: bunker lips / mounds are a few dm wide
    const axis = (a0, a1) => { const out = []; const far = [1400, 900, 600, 400, 260, 170, 110, 70, 45, 28, 16, 8]; far.forEach(d => out.push(a0 - d)); for (let v = a0; v < a1; v += step) out.push(v); out.push(a1); far.slice().reverse().forEach(d => out.push(a1 + d)); return out; };
    const xs = axis(b.x0, b.x1), ys = axis(b.y0, b.y1), nx = xs.length, ny = ys.length;
    const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2);
    // putting holes: the engine's ground drops straight into the water at a pad / green edge (a cliff a grid can't hold), so a
    // water vertex next to land keeps the land's height — the land never sags under the ball and the bank falls within one cell
    const wet = H.kind === 'putt' && D.water ? (x, y) => G.surfaceAt(H, x, y) === 'water' : null;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, x = xs[i], y = ys[j];
      let h = hAt(x, y);
      if (wet) { const F = G.puttWaterField(H, x, y); if (F > -0.3) { const dry = G.heightAt(H, x, y, true); h = Math.max(Math.min(dry, H.waterLevel - 2 * F), H.waterLevel - 0.4); } } /* round 11b: near the shore the drawn ground is a straight ramp in the smooth water field that crosses the water line exactly at the shore (land vertices up, water vertices down), so the waterline is a smooth curve at any grid size */ pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = -y; uv[k * 2] = (x - b.x0) / Wd; uv[k * 2 + 1] = (y - b.y0) / Ld; }
    const idx = new Uint32Array((nx - 1) * (ny - 1) * 6); let q = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, c = a + nx; idx[q++] = a; idx[q++] = a + 1; idx[q++] = c; idx[q++] = a + 1; idx[q++] = c + 1; idx[q++] = c; }
    const FT = H.kind === 'putt' ? null : fineTerrain(H, xs, ys, pos, uv, step, hAt); // round 12: fine mesh round the bunkers (main course)
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(FT ? FT.pos : pos, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(FT ? FT.uv : uv, 2)); tg.setIndex(new THREE.BufferAttribute(FT ? FT.idx : idx, 1)); tg.computeVertexNormals();
    if (FT) { tg.setAttribute('bk', new THREE.BufferAttribute(FT.bk, 4)); tg.setAttribute('rk', new THREE.BufferAttribute(FT.rk, 2)); }
    W.drawnH = FT ? FT.drawnH : hAt; W.fineCells = FT ? FT.fineCells : 0; // what the mesh draws at (x, y): the ball and the golfer's feet sit on it
    // -- splat maps from the engine's own surface function (what you see is the lie you get) + stripes / shade / lips
    const res = H.kind === 'putt' ? 0.125 : 0.7, sw = Math.ceil(Wd / res), sh = Math.ceil(Ld / res); // putt holes: 12.5 cm texels (round 11c: the follow cam gets close; 25 cm texels showed teeth along the edging)
    const A = new Uint8Array(sw * sh * 4), B = new Uint8Array(sw * sh * 4), C = new Uint8Array(sw * sh * 4);
    const CH = { fairway: [A, 0], rough: [A, 1], deep: [A, 2], ob: [A, 2], sand: [A, 3], green: [B, 0], fringe: [B, 1], tee: [B, 1], path: [B, 2], water: [B, 3], bank: [B, 1], rail: [A, 2] };
    if (H.kind === 'putt') { CH.ob = [B, 2]; CH.tee = [B, 0]; } // putting venue: outside the kerb = paved paths; the tee mat is its own mesh
    const shade = new Float32Array(sw * sh).fill(1);
    for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) {
      const x = b.x0 + (i + 0.5) * res, y = b.y0 + (j + 0.5) * res, s = G.surfaceAt(H, x, y, 'nobunker'), k = (j * sw + i) * 4, cc = G.corr(H, x, y); // round 12: bunker sand is drawn from the mesh's bunker field (crisp edge), the splat paints the turf under it
      let c = CH[s] || CH.deep;
      if (H.kind === 'putt' && s === 'ob' && G.playE(H, x, y) > H.bankW + 1.6) c = CH.rough; // venue: a paved path round the kerb, then lawn
      if (links && D.sea && s === 'ob' && (x - seaX) * D.sea > -40) c = CH.sand; // links: the beach down to the Gulf
      // first cut (visual only; it plays as rough): a continuous distance-past-the-fairway-edge field, so the shader cuts a
      // 1.9 m band with smooth edges (a 0/1 texel band came out wavy). 255 = no cut.
      { const wob = 1 + 0.07 * G.vnoise(cc.along / 26, 0.5, H.seed + 3); C[k + 3] = (H.kind === 'putt' || (D.fairStart && y < D.fairStart)) ? 255 : Math.round(255 * clamp((cc.d - cc.w * wob) / 6, 0, 1)); }
      c[0][k + c[1]] = 255;
      if (s === 'deep' || s === 'rough') { const wq = G.waterQ(H, x, y); if (wq < 1.25) { const m = Math.round(255 * sstep(1.25, 1.0, wq)); B[k + 3] = m; c[0][k + c[1]] = 255 - m; } }
      // mow stripes: bands across the line of play that bend with the route, stored as a smooth wave so the shader can cut a
      // crisp, straight-edged stripe from it (a 0/1 texel pattern gave stair-stepped stripe edges)
      C[k] = Math.round(127.5 + 127.5 * Math.cos(cc.along / 9.5 * Math.PI));
      // bunkers: soft inner shading under the face + a light raised lip just outside the sand (visual only)
      let bq = 9; if (H.kind === 'putt') (D.bunkers || []).forEach(bk => { /* main course: round 12 draws its bunkers from the mesh */ const dx = x - bk[0], dy = y - bk[1]; if (Math.abs(dx) > bk[2] * 1.4 + bk[3] && Math.abs(dy) > bk[2] * 1.4 + bk[3]) return; const co = Math.cos(bk[4] || 0), si = Math.sin(bk[4] || 0), u2 = (dx * co + dy * si) / bk[2], v2 = (-dx * si + dy * co) / bk[3]; bq = Math.min(bq, Math.sqrt(u2 * u2 + v2 * v2)); });
      if (s === 'sand' && bq < 2) shade[j * sw + i] *= 1 - 0.22 * sstep(0.55, 1.0, bq);
      else if (s !== 'sand' && s !== 'green' && bq < 1.1) C[k + 2] = 255;
    }
    // smooth the surface masks (tent blur, ~1 m) so the shader's 0.5 threshold traces round, clean edges instead of texel steps
    const blur = (arr, chans) => { const tmp = new Float32Array(sw * sh), Kw = [1, 2, 3, 2, 1], KS = 9; // putt holes: finer texels, so a tighter blur keeps the same ~0.5 m softness
      chans.forEach(ch => { for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) { let a = 0; for (let t = -2; t <= 2; t++) a += arr[(j * sw + clamp(i + t, 0, sw - 1)) * 4 + ch] * Kw[t + 2]; tmp[j * sw + i] = a / KS; }
        for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) { let a = 0; for (let t = -2; t <= 2; t++) a += tmp[clamp(j + t, 0, sh - 1) * sw + i] * Kw[t + 2]; arr[(j * sw + i) * 4 + ch] = Math.round(a / KS); } }); };
    blur(A, [0, 1, 2, 3]); blur(B, [0, 1, 2, 3]); blur(C, [2]);
    // long soft tree shadows away from the low sun + ambient occlusion under the crowns
    const off = [-SUN.x / Math.hypot(SUN.x, SUN.y), -SUN.y / Math.hypot(SUN.x, SUN.y)], tanE = Math.tan(SUN_EL);
    const stamp = (t, ht) => {
      const L = ht * 0.55 / tanE, cx = t.x + off[0] * L * 0.55, cy = t.y + off[1] * L * 0.55, ra = L * 0.5 + t.R * 0.7, rb = t.R * 0.85;
      const x0 = Math.floor((cx - ra - b.x0) / res), x1 = Math.ceil((cx + ra - b.x0) / res), y0 = Math.floor((cy - ra - b.y0) / res), y1 = Math.ceil((cy + ra - b.y0) / res);
      for (let j = Math.max(0, y0); j <= Math.min(sh - 1, y1); j++) for (let i = Math.max(0, x0); i <= Math.min(sw - 1, x1); i++) {
        const x = b.x0 + (i + 0.5) * res - cx, y = b.y0 + (j + 0.5) * res - cy, u2 = (x * off[0] + y * off[1]) / ra, v2 = (-x * off[1] + y * off[0]) / rb, e = u2 * u2 + v2 * v2;
        let dk = e < 1 ? 0.5 * (1 - sstep(0.35, 1, e)) : 0;
        const ax = b.x0 + (i + 0.5) * res - t.x, ay = b.y0 + (j + 0.5) * res - t.y, ad = Math.hypot(ax, ay) / (t.R * 0.9); if (ad < 1) dk = Math.max(dk, 0.3 * (1 - ad));
        if (dk > 0) shade[j * sw + i] *= 1 - dk;
      }
    };
    H.trees.forEach(t => stamp(t, t.cz + t.Rz));
    // putting holes: a soft baked hill-shade (slopes turned away from the sun a little darker), so the contours that are the whole game read from the high camera
    if (H.kind === 'putt') { const lx = 0.75, ly = -0.66; /* round 13: lit from the right and from the camera side, so steps and rows that face the tee read too */ for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) { const x = b.x0 + (i + 0.5) * res, y = b.y0 + (j + 0.5) * res; if (G.playE(H, x, y) > H.bankW) continue; const g = G.gradAt(H, x, y), sl = -(g[0] * lx + g[1] * ly); shade[j * sw + i] *= clamp(0.92 + 3.6 * sl, 0.55, 1.0); } }
    for (let k = 0; k < sw * sh; k++) C[k * 4 + 1] = Math.round(clamp(shade[k], 0, 1) * 255);
    const mkData = d => { const t = new THREE.DataTexture(d, sw, sh, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
    const sA = mkData(A), sB = mkData(B), sC = mkData(C); W.holeTex = (W.holeTex || []).concat([sA, sB, sC]);
    // debug/test: which surface the splat maps paint at x,y (dominant channel), for the capture harness's ball-on-surface check
    W.splatAt = (x, y) => { if (H.kind !== 'putt') { const e = G.bunkerAt(H, x, y); if (e && e.sd > 0) return 'sand'; } // main-course bunker sand: drawn from the mesh's bunker field
      const i = clamp(Math.floor((x - b.x0) / res), 0, sw - 1), j = clamp(Math.floor((y - b.y0) / res), 0, sh - 1), k = (j * sw + i) * 4;
      const names = ['fairway', 'rough', 'deep', 'sand', 'green', 'fringe', 'path', 'water']; let best = 0, bi = 0;
      for (let c = 0; c < 8; c++) { const v = c < 4 ? A[k + c] : B[k + c - 4]; if (v > best) { best = v; bi = c; } } return names[bi]; };
    // -- terrain material: Lambert with the splat blend injected in place of the map lookup
    const gang = H.green.rot || 0;
    const tu = { splatB: { value: sB }, splatC: { value: sC }, tFair: { value: T.fair }, tRough: { value: T.rough }, tDeep: { value: T.deep }, tSand: { value: T.sand }, tGreen: { value: T.green }, tPath: { value: T.path }, tMacro: { value: T.macro },
      tSize: { value: new THREE.Vector2(Wd, Ld) }, tOrig: { value: new THREE.Vector2(b.x0, b.y0) }, gDir: { value: new THREE.Vector2(Math.cos(gang), Math.sin(gang)) } };
    // surface palette (sRGB): bright, saturated, one clear tonal step per cut — fairway stripes > first cut > rough > deep
    tu.pMud = { value: H.kind === 'putt' ? new THREE.Color('#2f5c5a') : new THREE.Color('#4c9a2e').multiplyScalar(0.86) }; // putting holes: the one-cell bank under the water edge is painted water, so the edge is the smooth painted line, not the mesh grid
    tu.bladeK = { value: W.q >= 2 ? 0 : 1 }; W.bladeU = tu.bladeK; tu.farRough = { value: H.kind === 'putt' ? 1 : 0 }; // venue lawn carries on past the hole's own texture with the same grain, no seam
    tu.bkOn = { value: H.kind === 'putt' ? 0 : 1 }; tu.pSandB = { value: new THREE.Color('#f3dcac') }; // round 12: main-course bunkers drawn from the mesh's bunker field (bright warm sand)
    tu.farCol = { value: new THREE.Color(H.kind === 'putt' ? '#5e9640' : links ? '#a7a765' : TH === 'desert' ? '#c2966a' : TH === 'hills' ? '#4c9438' : TH === 'pines' ? '#3f7c32' : '#529a40') }; // putting holes: the ground round them is light mown grass, not dark deep rough; links: dune grass
    tu.rockOn = { value: TH && TH !== 'pines' ? 1 : 0 }; tu.rockA = { value: new THREE.Color(TH === 'hills' ? '#e0dac8' : '#b0603c') }; tu.rockB = { value: new THREE.Color(TH === 'hills' ? '#cbc4ae' : '#d38a5c') }; // steep ground is bare rock: red sandstone / pale limestone, in level bands
    tu.ovMode = { value: TH === 'hills' && !D.quarry ? 1 : TH === 'desert' ? 2 : 0 }; tu.ovCol = { value: new THREE.Color(TH === 'hills' ? '#4353c9' : '#75804a') }; tu.ovCol2 = { value: new THREE.Color('#857fe8') }; tu.ovBias = { value: D.flowers ? 0.09 : 0.03 }; // long grass: drifts of bluebonnets / desert floor: clumps of scrub
    if (TH) tu.pSandB.value.set(TH === 'hills' ? '#f4efe0' : TH === 'pines' ? '#fbfbf6' : '#f6e7c6');
    tu.seaOn = { value: links && D.sea ? D.sea : 0 }; tu.seaX = { value: seaX }; tu.pBeach = { value: new THREE.Color('#eadcb4') }; // links: the beach toward the Gulf
    Object.entries(Object.assign({ pFairL: '#86c944', pFairD: '#6cb638', pCut: '#4f9a30', pRough: '#489232', pDeep: '#46873a', pGreenL: '#a9dc58', pGreenD: '#93cf4c', pCollar: '#68b33c', pSand: '#f6ebcc', pPath: '#cdc8bb' }, links ? { pFairL: '#9fd257', pFairD: '#8dc24b', pCut: '#86b84c', pRough: '#84b04b', pDeep: '#9aaa5c', pCollar: '#7cbf48', pSand: '#efe0b8', pPath: '#e8e2d2' } : {},
      TH === 'desert' ? { pFairL: '#86cf4a', pFairD: '#72bf3e', pCut: '#7fae45', pRough: '#a9a25c', pDeep: '#c79a6c', pCollar: '#74bd45', pSand: '#f4e6c4', pPath: '#dccdb2' } : TH === 'hills' ? { pFairL: '#8fc24c', pFairD: '#79ad40', pCut: '#629637', pRough: '#528530', pDeep: '#44742a', pSand: '#f5f2e8', pPath: '#e6e2d6' } : TH === 'pines' ? { pFairL: '#6fc23e', pFairD: '#59b032', pCut: '#4e9d2e', pRough: '#468e2a', pDeep: '#8c5f36', pGreenL: '#86cc4e', pGreenD: '#77c045', pCollar: '#5fb435', pSand: '#fbfbf6', pPath: '#d8cfbc' } : {}, H.kind === 'putt' ? { pDeep: '#cdc5b1', pPath: '#e6dfcf', pCollar: '#6fa848', pRough: '#5e9640', pFairL: '#8cbd50', pFairD: '#7aac44' } : {}, H.kind === 'putt' && D.site === 'texas' ? { pPath: '#f2ead7', pDeep: '#d8cdb3' } : {})).forEach(([k, v]) => { tu[k] = { value: new THREE.Color(v) }; });
    const tm = new THREE.MeshLambertMaterial({ map: sA });
    tm.onBeforeCompile = shd => {
      Object.assign(shd.uniforms, tu);
      shd.vertexShader = shd.vertexShader.replace('#include <uv_pars_vertex>', '#include <uv_pars_vertex>\n attribute vec4 bk; attribute vec2 rk; varying vec4 vBk; varying vec2 vRk; varying float vWy;').replace('#include <uv_vertex>', '#include <uv_vertex>\n vBk = bk; vRk = rk; vWy = position.y;');
      shd.fragmentShader = shd.fragmentShader.replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
        uniform sampler2D splatB, splatC, tFair, tRough, tDeep, tSand, tGreen, tPath, tMacro; uniform vec2 tSize, tOrig, gDir;
        vec3 t2(sampler2D t, vec2 p, float a, float b) { return mix(texture2D(t, p / a).rgb, texture2D(t, p / b + 0.37).rgb, 0.4); }
        vec4 crisp(vec4 w) { vec4 f = max(fwidth(w) * 1.2, vec4(0.03)); return clamp((w - 0.5) / f * 0.5 + 0.5, 0.0, 1.0); }
        uniform vec3 pFairL, pFairD, pCut, pRough, pDeep, pGreenL, pGreenD, pCollar, pSand, pPath, farCol, pMud; uniform float farRough;
        uniform float seaOn, seaX; uniform vec3 pBeach; uniform float bladeK;
        uniform float rockOn, ovMode, ovBias; uniform vec3 rockA, rockB, ovCol, ovCol2; varying float vWy;
        varying vec4 vBk; varying vec2 vRk; uniform float bkOn; uniform vec3 pSandB;
        // luminance grain of a photo tile around its own average (smallest mip), scaled by k: 1 = full photo contrast, 0 = flat
        float dl(sampler2D t, vec2 p, float a, float b, float k) { const vec3 L = vec3(0.3, 0.59, 0.11); k *= 1.0 - smoothstep(0.04, 0.3, length(fwidth(p))); float m = dot(texture2D(t, vec2(0.5), 16.).rgb, L); return 1.0 + (dot(t2(t, p, a, b), L) / max(m, 1e-3) - 1.0) * k; }
        // antialiased square wave (+-1) for the green's checker mowing
        float sqw(float u) { return clamp(sin(u * 3.14159) / (fwidth(u) * 3.14159 * 1.2 + 1e-4), -1.0, 1.0); }
        // round 12b: small value noise (sine-free hash) for the grass grain on bunker faces
        float hs2(vec2 q) { vec3 p3 = fract(vec3(q.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float vn2(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(hs2(i), hs2(i + vec2(1.0, 0.0)), f.x), mix(hs2(i + vec2(0.0, 1.0)), hs2(i + vec2(1.0, 1.0)), f.x), f.y); }`)
        .replace('#include <map_fragment>', `
        vec2 wp = tOrig + vMapUv * tSize; vec2 cuv = clamp(vMapUv, vec2(0.001), vec2(0.999));
        vec4 ra = texture2D(map, cuv), rb = texture2D(splatB, cuv), sc = texture2D(splatC, cuv);
        vec4 sa = crisp(ra), sb = crisp(rb); float ws = dot(sa, vec4(1.)) + dot(sb, vec4(1.));
        if (ws < 0.2) { sa = ra; sb = rb; ws = dot(sa, vec4(1.)) + dot(sb, vec4(1.)) + 1e-4; }
        vec3 mac = texture2D(tMacro, wp / 230.).rgb, mac2 = texture2D(tMacro, wp / 53.).rgb;
        // manicured look: each surface is a clean target colour; the photo tiles only add a little luminance grain
        float soft = mix(0.96, 1.04, mac.r) * mix(0.98, 1.02, mac2.g);
        float fs = fwidth(sc.r) * 0.75 + 1e-4, stripe = smoothstep(-fs, fs, sc.r - 0.5);
        vec3 cF = mix(pFairD, pFairL, stripe) * dl(tFair, wp, 3.4, 12.0, 0.55) * soft;
        vec3 cR = pRough * dl(tRough, wp, 4.0, 14.0, 0.2) * mix(0.86, 1.1, mac.g) * mix(0.92, 1.07, texture2D(tMacro, wp / 11.).r); // (Dec 8 2026: more mottling, so rough is not one flat colour from the air)
        float cut = clamp((0.3167 - sc.a) / max(fwidth(sc.a) * 1.2, 0.004) * 0.5 + 0.5, 0.0, 1.0) * step(sc.a, 0.99);
        cR = mix(cR, pCut * dl(tFair, wp, 3.4, 12.0, 0.4) * soft, cut);
        vec3 cD = pDeep * dl(tDeep, wp, 5.0, 17.0, 0.25) * mix(0.84, 1.12, mac.r) * mix(0.88, 1.1, mac2.b) * mix(0.9, 1.08, texture2D(tMacro, wp / 13.).g) * vec3(1.04, 1.0, 0.92);
        float ovK = 0.0;
        vec3 ovC = ovCol * mix(0.85, 1.12, mac2.g);
        if (ovMode > 0.5 && ovMode < 1.5) { // drifts of bluebonnets (blue to violet, mottled through the grass) with a little red paintbrush among them
          float drift = smoothstep(0.52 - ovBias, 0.6 - ovBias, mac2.r) * smoothstep(0.4 - ovBias, 0.52 - ovBias, mac.g), clump = texture2D(tMacro, wp / 9.7).r, spk = mac2.b;
          ovK = drift * mix(0.3, 0.8, smoothstep(0.38, 0.62, clump)) * mix(0.75, 1.0, spk);
          ovC = mix(ovCol, ovCol2, smoothstep(0.5, 1.0, spk) * 0.7) * mix(0.9, 1.1, mac2.g);
          float pb = smoothstep(0.7, 0.74, mac2.g) * drift * step(0.62, texture2D(tMacro, wp / 2.1).g) * 0.7; ovC = mix(ovC, vec3(0.66, 0.16, 0.06), pb);
        } else if (ovMode > 1.5) ovK = smoothstep(0.58, 0.64, texture2D(tMacro, wp / 19.).r) * 0.8;
        cD = mix(cD, ovC, ovK);
        vec3 cS = pSand * dl(tSand, wp, 3.0, 9.0, 0.3);
        vec2 gl = vec2(dot(wp, gDir), dot(wp, vec2(-gDir.y, gDir.x))) / 1.9;
        float chk = sqw(gl.x) * sqw(gl.y) * 0.5 + 0.5;
        vec3 cG = mix(pGreenD, pGreenL, chk) * dl(tGreen, wp, 2.6, 9.0, 0.4);
        vec3 cFr = pCollar * dl(tGreen, wp, 2.6, 9.0, 0.25) * soft;
        vec3 cP = pPath * dl(tPath, wp, 3.0, 11.0, 0.5);
        vec3 cMud = pMud;
        vec3 col = (cF * sa.r + cR * sa.g + cD * sa.b + cS * sa.a + cG * sb.r + cFr * sb.g + cP * sb.b + cMud * sb.a) / ws;
        float lip = clamp((sc.b - 0.5) / max(fwidth(sc.b) * 1.2, 0.03) * 0.5 + 0.5, 0.0, 1.0); col = mix(col, col * 1.13 + vec3(0.01, 0.012, 0.0), lip * (1.0 - sa.a));
        float far = smoothstep(0., .04, max(max(-vMapUv.x, vMapUv.x - 1.), max(-vMapUv.y, vMapUv.y - 1.)));
        vec3 farC = farCol * mix(0.9, 1.08, mac.r); if (seaOn != 0.0) farC = mix(farC, pBeach * dl(tSand, wp, 3.0, 9.0, 0.3), smoothstep(-48.0, -30.0, (wp.x - seaX) * seaOn)); // links: dune grass, then the beach
        farC = mix(farC, ovC, ovK);
        col = mix(col, farRough > 0.5 ? cR : farC, far);
        if (rockOn > 0.5) {
          float upN = dot(normalize(vNormal), normalize(viewMatrix[1].xyz)), steep = 1.0 - smoothstep(0.7, 0.9, upN);
          // rock textured from the side (projected along the face, not from above, so it does not smear down a cliff): fractured, thin strata
          vec3 nWd = (vec4(normalize(vNormal), 0.) * viewMatrix).xyz; float axw = abs(nWd.x), azw = abs(nWd.z), bw2 = axw / (axw + azw + 1e-3);
          vec2 uA = vec2(wp.y, vWy), uB = vec2(wp.x, vWy);
          float tx1 = mix(texture2D(tMacro, uB / 23.).r, texture2D(tMacro, uA / 23.).r, bw2), tx2 = mix(texture2D(tMacro, uB / 6.1).g, texture2D(tMacro, uA / 6.1).g, bw2), tx3 = mix(texture2D(tMacro, uB / 1.7).b, texture2D(tMacro, uA / 1.7).b, bw2);
          float band = sin(vWy * 1.15 + tx1 * 7.0 + tx2 * 2.0) * 0.5 + 0.5, crack = smoothstep(0.4, 0.33, tx2) * (ovMode > 0.5 && ovMode < 1.5 ? 0.35 : 0.8);
          vec3 rk3 = mix(rockA, rockB, smoothstep(0.25, 0.85, band) * 0.45) * (0.72 + 0.5 * tx1) * mix(1.0, 0.6, crack) * mix(0.9, 1.08, tx3);
          #if NUM_DIR_LIGHTS > 0
          rk3 *= mix(1.9, 1.0, clamp(dot(normalize(vNormal), directionalLights[0].direction) * 2.0, 0.0, 1.0));
          #endif
          col = mix(col, rk3, steep * mix(sa.b / ws, 1.0, far));
        }
        if (bkOn > 0.5 && vBk.x > -3.0 && vBk.z < 1.5) { // round 12: the bunker, drawn from the mesh's field: crisp curved sand edge, raked sand, damp toward the face, shadow under the lip, darker grass face
          float sdv = vBk.x, wf = vBk.y, ft = vBk.z, aa = max(fwidth(sdv) * 1.1, 0.006);
          // round 12b: grass grain in bunker-local face coordinates (across = arc length round the bowl, down = metres into the sand), so the
          // blades run down the slope everywhere; faded out where a pixel covers more than a blade (and on the atan seam)
          float ru = atan(vRk.y, vRk.x + 1e-5) * max(length(vRk) + min(sdv, 0.0), 1.0), bAA = (1.0 - smoothstep(0.012, 0.035, fwidth(ru))) * (1.0 - smoothstep(0.06, 0.25, fwidth(sdv)));
          float bld = 0.62 * vn2(vec2(ru / 0.026, sdv / 0.2)) + 0.38 * vn2(vec2(ru / 0.0105, sdv / 0.085 + 17.0)), clump = vn2(vec2(ru / 0.4, sdv / 0.4 + 5.0));
          float inS = clamp((sdv - max(bld - 0.5, 0.0) * 0.06 * bAA) / aa + 0.5, 0.0, 1.0); // a ragged edge: grass tufts hang a little over the sand
          float rf = fwidth(vRk.x) * 9.0, rkw = sin((vRk.x + 0.06 * sin(vRk.y * 0.85) + 0.03 * sin(vRk.y * 2.3)) * 54.0);
          float rake = rkw * (1.0 - smoothstep(0.2, 0.65, rf)) * smoothstep(0.25, 0.9, sdv) * (1.0 - vBk.w * 0.6);
          vec3 sd3 = pSandB * dl(tSand, wp, 2.2, 7.0, 0.35) * (1.0 + 0.05 * rake) * mix(0.97, 1.03, mac2.r);
          float damp = wf * (1.0 - smoothstep(0.0, 2.6, sdv)); sd3 *= mix(vec3(1.0), vec3(0.8, 0.73, 0.64), damp); // damp, darker sand toward the face
          sd3 *= 1.0 - (0.2 + 0.24 * wf) * (1.0 - smoothstep(0.0, 0.45 + 0.4 * wf, sdv)); // soft shadow tucked under the lip
          sd3 *= 0.93 + 0.07 * smoothstep(0.0, 2.5, sdv); // the floor curves up toward the edge
          // round 12b: the edge of the sand — a fine crease where it meets the grass, a smooth raked band, one groove along the edge
          sd3 *= (1.0 - 0.24 * (1.0 - smoothstep(0.0, 0.05, sdv))) * (1.0 + 0.09 * smoothstep(0.04, 0.08, sdv) * (1.0 - smoothstep(0.17, 0.21, sdv))) * (1.0 - 0.16 * exp(-pow((sdv - 0.25) / 0.025, 2.0)));
          // round 12b: the grass face as a rounded, textured lip: the turf colour, deeper and darker toward the sand, a lighter crown where the
          // turf rolls over, blade streaks running down the slope with lighter tips, and a little sand thrown onto its foot
          float faceK = ft > 0.0 ? (1.0 - smoothstep(0.88, 1.2, ft)) : 0.0;
          if (faceK > 0.0) {
            vec3 fb = col * mix(vec3(0.8, 0.87, 0.82), vec3(1.0), smoothstep(0.0, 0.8, ft));
            float tone = mix(0.64, 1.0, smoothstep(0.0, 0.75, ft)) + 0.17 * smoothstep(0.6, 0.85, ft) * (1.0 - smoothstep(0.9, 1.12, ft));
            vec3 fcol = fb * tone * (1.0 + ((bld - 0.5) * 0.55 + (clump - 0.5) * 0.16) * bAA);
            fcol *= mix(vec3(1.0), vec3(1.07, 1.06, 0.84), smoothstep(0.62, 0.9, bld) * bAA * 0.7);
            fcol = mix(fcol, sd3 * 0.86, (1.0 - smoothstep(0.0, 0.14, ft)) * 0.4 * smoothstep(0.4, 0.8, clump));
            col = mix(col, fcol, faceK);
          }
          col = mix(col, sd3, inS);
        }
        col *= mix(0.55, 1.0, sc.g);
        col = max(mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, 1.16), 0.0); // saturated, sunny turf (ACES would otherwise grey it)
        float lu = dot(col, vec3(0.299, 0.587, 0.114)); if (farRough > 0.5) col = mix(vec3(lu), col, 0.9) * vec3(0.96, 1.0, 0.9) * 0.95;
        else { // Dec 31 2026: clean, clear greens (was a slightly warm, greyed grass: it read olive)
          float grn = clamp((col.g - max(col.r, col.b)) * 6.0, 0.0, 1.0); col = max(mix(vec3(lu), col, mix(0.96, 0.84, grn)), 0.0) * mix(vec3(1.02, 1.0, 0.96), vec3(0.95, 1.0, 0.86), grn);
          // blades of grass near the camera: fine streaks leaning the way they grow, gone where a pixel covers more than a blade
          float bf = (1.0 - smoothstep(0.006, 0.032, length(fwidth(wp)))) * grn * bladeK * mix(1.0, 0.22, clamp((sb.r + sb.g) / ws, 0.0, 1.0)); // greens stay mown short
          if (bf > 0.01) { vec2 q1 = vec2(wp.x * 78.0 + sin(wp.y * 5.0) * 1.3, wp.y * 15.0), q2 = vec2(wp.x * 47.0 - wp.y * 9.0, wp.y * 12.0 + wp.x * 6.0); float b1 = vn2(q1), b2 = vn2(q2 + 31.0), tip2 = smoothstep(0.58, 0.95, max(b1, b2)); col *= 1.0 + bf * ((b1 * b2 - 0.27) * 1.25 + tip2 * 0.16); col += vec3(0.05, 0.06, 0.0) * tip2 * bf * col.g; } }
        diffuseColor.rgb = col;`);
    };
    W.terrainMat = tm;
    const terrain = new THREE.Mesh(tg, tm); terrain.receiveShadow = true; terrain.name = 'terrain'; holeGroup.add(terrain); W.terrain = terrain;
    // -- billboards (trees, brush, reeds, tufts, far ridges): one instanced draw from the atlas
    const SOLID = []; const BB = { lod: [], pos: [], size: [], uv: [], tint: [], ph: [], top: [], n: 0, groups: {} };
    const addBB = (slot, x, y, z, h, tint, flip) => { const S = SLOT[slot]; if (!S) return; if (BB.clear && HOUSES.some(q => Math.hypot(x - q.x, y - q.y) < BB.clear)) return; const w = h * S.aspect, so = is3D(slot) && !BB.far; BB.lod.push(so ? 1 : 0); if (so) SOLID.push({ k: slot, x, y: z, z: -y, w, h, c: tint, ph: x * 0.37 + y * 0.21 }); BB.pos.push(x, z, -y); BB.size.push(w, h); if (flip) BB.uv.push(S.u + S.w, S.v, -S.w, S.h); else BB.uv.push(S.u, S.v, S.w, S.h); BB.tint.push(tint[0], tint[1], tint[2]); BB.ph.push(x * 0.37 + y * 0.21); const tk = { oak: 'topa', oakb: flip ? 'topb' : 'topa', maple: 'topb', young: 'topb', poplar: 'topb', palm: 'toppalm', mesq: 'topmesq', shrubbox: 'shrubbox', shrubazalea: 'shrubazalea', shrubflower: 'shrubflower', shrubtexas: 'shrubtexas' }[slot], T2 = tk && SLOT[tk]; if (T2) BB.top.push(T2.u, T2.v, T2.w, T2.h); else BB.top.push(0, 0, 0, 0); BB.n++; };
    const group = (k, fn) => { const n0 = BB.n; fn(); BB.groups[k] = [n0, BB.n]; };
    const tintOf = (k) => { const v = 0.96 + r() * 0.18; return k === 'mesq' ? [v * 1.0, v * 1.04, v * 0.82] : k === 'palm' ? [v, v * 1.02, v * 0.9] : [v * 0.94, v * 1.06, v * 0.86]; };
    group('trees', () => H.trees.forEach(t => { const k = t.type === 'mesq' ? 'mesq' : t.type === 'oak' && SLOT.oakb && !links && TH !== 'desert' && ((t.x * 7.3 + t.y * 3.1) % 2 + 2) % 2 < 0.8 ? 'oakb' : t.type, ht = (t.cz + t.Rz) * (k === 'palm' ? 1.0 : 1.04); addBB(k, t.x, t.y, hAt(t.x, t.y) - 0.15, ht, tintOf(k), r() < 0.5); }));
    // Dec 8 2026 realism stage 2: house spots in the woods beyond out of bounds (parkland and hills), and points along the water's edge
    const HOUSES = [], WEDGE = []; W.houses = HOUSES;
    if (!links && TH !== 'desert' && H.kind !== 'putt') { const rh = rnd(H.seed + 717), R = D.route; let acc = 0, sd = rh() < 0.5 ? -1 : 1;
      for (let i = 0; i < R.length - 1 && HOUSES.length < 3; i++) { const a = R[i], c2 = R[i + 1], Lr = Math.hypot(c2[0] - a[0], c2[1] - a[1]), tx = (c2[0] - a[0]) / Lr, ty = (c2[1] - a[1]) / Lr;
        for (let st = 0; st < Lr && HOUSES.length < 3; st += 10) { acc += 10; if (acc < 90) continue; const px = a[0] + tx * st, py = a[1] + ty * st;
          for (const sgn of [sd, -sd]) { const off = D.ob + 15 + rh() * 6, x = px - ty * off * sgn, y = py + tx * off * sgn; if (Math.hypot(x - H.tee.x, y - H.tee.y) < 60 || Math.hypot(x - D.green.c[0], y - D.green.c[1]) < 55) continue;
            const sf = G.surfaceAt(H, x, y), gr = G.gradAt(H, x, y); if (sf === 'water' || sf === 'path' || gr[0] * gr[0] + gr[1] * gr[1] > 0.02 || (D.water && G.waterQ(H, x, y) < 2) || G.corr(H, x, y).d < D.ob + 8) continue;
            if (H.trees.filter(t => { const vx = x - px, vy = y - py, L2 = vx * vx + vy * vy, u = Math.max(0, Math.min(1, ((t.x - px) * vx + (t.y - py) * vy) / L2)); return Math.hypot(px + vx * u - t.x, py + vy * u - t.y) < (t.R || 3) * 0.7; }).length > 1) continue;
            HOUSES.push({ x, y, face: Math.atan2(px - x, -(py - y)), w: 11 + rh() * 4, d: 9 + rh() * 3, c: rh() }); acc = 0; sd = -sgn; break; } } } }
    if (D.water && H.kind !== 'putt' && TH !== 'desert') D.water.shapes.forEach(sh => { const n = Math.round((sh[2] + sh[3]) * 2.2); for (let k = 0; k < n; k++) { const a = k / n * 6.283; let r0 = 0; for (; r0 < 120; r0 += 0.4) { const x = sh[0] + Math.cos(a) * r0, y = sh[1] + Math.sin(a) * r0; if (G.waterQ(H, x, y) >= 1.0) { WEDGE.push([x, y, Math.cos(a), Math.sin(a)]); break; } } } });
    // reeds round the water and a dark wet edge (in the splat)
    // tidy pass (Dec 6 2026): no reeds, brush or grass tufts near play (the reference look is clean turf); groups stay as empty ranges
    group('houses', () => { if (!SLOT.housea) return; HOUSES.forEach((q, i) => addBB(q.c < 0.5 ? 'housea' : 'houseb', q.x, q.y, hAt(q.x, q.y) - 0.3, 10.5, [1, 1, 1], false)); });
    group('reeds', () => { if (links) return; const rr = rnd(H.seed + 53); WEDGE.forEach(([x, y, ux, uy]) => { if (rr() > 0.35) return; const cc = G.corr(H, x, y); if (cc.d < cc.w + 5 || Math.hypot(x - D.green.c[0], y - D.green.c[1]) < H.gMin + 14 || Math.hypot(x - H.tee.x, y - H.tee.y) < 20) return;
      const n = 1 + Math.floor(rr() * 3); for (let k = 0; k < n; k++) { const xx = x - ux * (0.4 + rr() * 1.2) + (rr() - 0.5) * 2, yy = y - uy * (0.4 + rr() * 1.2) + (rr() - 0.5) * 2; addBB(SLOT.reedsp ? 'reedsp' : 'reeds', xx, yy, Math.max(H.waterLevel - 0.1, hAt(xx, yy) - 0.1), 1.3 + rr() * 0.9, [0.95 + rr() * 0.1, 1, 0.9], rr() < 0.5); } }); });
    group('bush', () => { if (TH !== 'desert') return; const rd = rnd(H.seed + 77); let n = 0; // desert: yucca and prickly pear out in the scrub
      for (let k = 0; k < 3000 && n < 170; k++) { const x = b.x0 + 6 + rd() * (Wd - 12), y = b.y0 + 6 + rd() * (Ld - 12), sf = G.surfaceAt(H, x, y); if (sf !== 'deep' && sf !== 'ob') continue;
        const cc = G.corr(H, x, y); if (cc.d < cc.w + 13 || cc.d > D.ob + 30 || G.segInfo([[H.tee.x, H.tee.y], D.route[0]], x, y).d < 16) continue; const gr = G.gradAt(H, x, y); if (gr[0] * gr[0] + gr[1] * gr[1] > 0.16) continue;
        const yu = rd() < 0.4; addBB(yu ? 'yucca' : 'pear', x, y, hAt(x, y) - 0.05, yu ? 2.3 + rd() * 1.5 : 0.9 + rd() * 0.6, [0.94 + rd() * 0.1, 0.96 + rd() * 0.08, 0.9 + rd() * 0.08], rd() < 0.5); n++; } });
    // dense tree lines just outside the course, layered out to ~260 m
    BB.clear = 24;
    group('frame', () => { const rb2 = rnd(H.seed + 99);
      if (H.kind === 'putt') { // venue planting (round 11): palms along the paths between the holes and across the back, big trees well beyond the site
        lay.palms.forEach((p, k) => D.site === 'texas' && k % 2 ? addBB('mesq', p[0], p[1], hAt(p[0], p[1]) - 0.1, p[2] * 0.75, tintOf('mesq'), rb2() < 0.5) : addBB('palm', p[0], p[1], hAt(p[0], p[1]) - 0.1, p[2], tintOf('palm'), rb2() < 0.5)); // Texas Nine: palms and mesquite
        if (SLOT.shrubbox && lay.shrubs) { lay.shrubs.forEach(q => addBB(SLOT[q[2]] ? q[2] : 'shrubbox', q[0], q[1], hAt(q[0], q[1]) - 0.06, q[3] * (q[2] === 'shrubflower' ? 0.8 : 1), [0.96, 1, 0.96], (q[0] * 3.7 + q[1]) % 2 > 1)); lay.shrubsDone = true; } // Dec 8 2026: photo shrubs
        lay.oaks.forEach(p => addBB(rb2() < 0.75 ? 'oak' : 'palm', p[0], p[1], hAt(p[0], p[1]) - 0.2, p[2], tintOf('oak').map(v => v * 0.97), rb2() < 0.5));
        return; }
      if (links) { for (let c = 0; c < 46; c++) { const band = 20 + Math.pow(rb2(), 1.3) * 260; let cx, cy; const sd0 = rb2(); if (sd0 < 0.6) { cx = D.sea > 0 ? b.x0 - band : D.sea < 0 ? b.x1 + band : (rb2() < 0.5 ? b.x0 - band : b.x1 + band); cy = b.y0 - 80 + rb2() * (Ld + 160); } else { cy = rb2() < 0.5 ? b.y0 - band : b.y1 + band; cx = b.x0 - 60 + rb2() * (Wd + 120); if (D.sea && (cx - seaX) * D.sea > -90) continue; }
          const n = 2 + Math.floor(rb2() * 4); for (let k = 0; k < n; k++) { const a = rb2() * 6.283, d = Math.sqrt(rb2()) * 7, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d; addBB('palm', x, y, hAt(x, y) - 0.2, 11 * (0.85 + rb2() * 0.35), tintOf('palm'), rb2() < 0.5); } } return; } // round 13 links: a few palm stands inland, open dunes and sea
      for (let c = 0; c < 150; c++) { const band = (H.kind === 'putt' ? 32 : 14) + Math.pow(rb2(), 1.4) * 240, side = rb2(); let cx, cy; if (side < 0.5) { cx = rb2() < 0.5 ? b.x0 - band : b.x1 + band; cy = b.y0 - 120 + rb2() * (Ld + 240); } else { cy = rb2() < 0.5 ? b.y0 - band : b.y1 + band; cx = b.x0 - 120 + rb2() * (Wd + 240); }
      // tidy clusters: one species per clump (oaks, a stand of palms, or mesquite), 5-11 trees in a 7-15 m blob
      const tp = TH === 'pines' && SLOT.pine ? 'pine' : TH === 'desert' ? 'mesq' : TH === 'hills' ? (rb2() < 0.92 ? 'oak' : 'mesq') : rb2() < 0.8 ? 'oak' : rb2() < 0.5 ? 'palm' : 'mesq', n = TH === 'desert' ? 1 + Math.floor(rb2() * 3) : 5 + Math.floor(rb2() * 7), rad = 7 + rb2() * 8; for (let k = 0; k < n; k++) { const a = rb2() * 6.283, d = Math.sqrt(rb2()) * rad, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d; addBB(tp, x, y, hAt(x, y) - 0.2, (tp === 'palm' ? 12 : tp === 'pine' ? 24 : tp === 'oak' ? 8.5 : 7) * (0.85 + rb2() * 0.4), tintOf(tp).map(v => v * 0.95), rb2() < 0.5); } } });
    // Dec 18 2026 (pines): azalea beds — pink, white and red flowering shrubs banked under the pines behind the greens and round the tees
    group('azalea', () => { if (TH !== 'pines' || !(SLOT.shrubazalea || SLOT.shrubflower)) return; const ra = rnd(H.seed + 909), gC = D.green.c, R = D.route, e = R[R.length - 1], e0 = R[R.length - 2];
      const bed = (cx, cy, n, sp) => { for (let k = 0; k < n; k++) { const x = cx + (ra() - 0.5) * sp, y = cy + (ra() - 0.5) * sp * 0.6; const sf = G.surfaceAt(H, x, y); if (sf !== 'rough' && sf !== 'deep') continue; if (D.water && G.waterQ(H, x, y) < 1.2) continue;
        const kind = ra() < 0.62 && SLOT.shrubazalea ? 'shrubazalea' : (SLOT.shrubflower ? 'shrubflower' : 'shrubazalea'), tint = ra() < 0.3 ? [1.08, 0.86, 0.95] : ra() < 0.5 ? [1.06, 1.0, 1.0] : [1.0, 0.95, 0.98]; addBB(kind, x, y, hAt(x, y) - 0.1, 1.5 + ra() * 1.1, tint, ra() < 0.5); } };
      const ga = Math.atan2(e[0] - e0[0], e[1] - e0[1]); for (let k = 0; k < 7; k++) { const a = ga + (k - 3) * 0.42, d = Math.max(D.green.rx, D.green.ry) + 16 + ra() * 10; bed(gC[0] + Math.sin(a) * d, gC[1] + Math.cos(a) * d, 9, 12); }
      const ta = Math.atan2(R[1][0] - H.tee.x, R[1][1] - H.tee.y); [-1, 1].forEach(sd => { for (let k = 0; k < 3; k++) { const along = -6 + k * 10, off = 13 + ra() * 5; bed(H.tee.x + Math.sin(ta) * along + Math.cos(ta) * off * sd, H.tee.y + Math.cos(ta) * along - Math.sin(ta) * off * sd, 7, 9); } }); });
    // Dec 8 2026 realism pass: tree walls. Three staggered rows of big trees just beyond out of bounds, both sides of the hole and behind the
    // green, so every hole is framed by woods like a real parkland course (decoration only: the ball is out of bounds there anyway)
    group('woods', () => { if (links || TH === 'desert' || H.kind === 'putt') return; const rw = rnd(H.seed + 313), R = D.route, gC = D.green.c;
      const pts = []; for (let i = 0; i < R.length - 1; i++) { const a = R[i], c2 = R[i + 1], L = Math.hypot(c2[0] - a[0], c2[1] - a[1]); for (let s = 0; s < L; s += 5.5) pts.push([a[0] + (c2[0] - a[0]) * s / L, a[1] + (c2[1] - a[1]) * s / L, (c2[0] - a[0]) / L, (c2[1] - a[1]) / L]); }
      const e = R[R.length - 1], e0 = R[R.length - 2], eL = Math.hypot(e[0] - e0[0], e[1] - e0[1]); for (let s = 0; s < 70; s += 5.5) pts.push([gC[0] + (e[0] - e0[0]) / eL * s, gC[1] + (e[1] - e0[1]) / eL * s, (e[0] - e0[0]) / eL, (e[1] - e0[1]) / eL]);
      const put = (x, y, hgt) => { const sf = G.surfaceAt(H, x, y); if (sf === 'water' || sf === 'green' || sf === 'sand' || sf === 'path' || sf === 'tee' || sf === 'fairway') return; const cc = G.corr(H, x, y); if (cc.d < D.ob + 2) return; if (Math.hypot(x - H.tee.x, y - H.tee.y) < 22 || Math.hypot(x - gC[0], y - gC[1]) < 48 || false) return; const gr = G.gradAt(H, x, y); if (gr[0] * gr[0] + gr[1] * gr[1] > 0.3) return; const hw = rw(), tp = TH === 'pines' && SLOT.pine ? (hw < 0.84 ? 'pine' : hw < 0.94 ? 'oakb' : 'maple') : !SLOT.oakb ? (TH === 'hills' ? 'oak' : rw() < 0.86 ? 'oak' : 'mesq') : hw < 0.3 ? 'oakb' : hw < 0.52 ? 'maple' : hw < 0.68 ? 'poplar' : hw < 0.73 ? 'young' : TH === 'hills' ? 'oak' : hw < 0.93 ? 'oak' : 'palm'; const dk = { young: 0.76, maple: 0.84, poplar: 0.88, oakb: 0.93 }[tp] || 1; addBB(tp, x, y, hAt(x, y) - 0.3, hgt * (tp === 'palm' ? 1.1 : tp === 'young' ? 0.8 : tp === 'pine' ? 1.7 : 1), tintOf(tp).map((v, j) => v * dk * (j === 1 ? 0.97 : 1) * (0.86 + rw() * 0.12)), rw() < 0.5); };
      pts.forEach(([x, y, tx, ty]) => [-1, 1].forEach(sd => { for (let row = 0; row < (TH === 'pines' ? 5 : 3); row++) { if (rw() < 0.12) continue; const off = D.ob + 6 + row * 9 + rw() * 6, jx = (rw() - 0.5) * 4; put(x - ty * off * sd + tx * jx, y + tx * off * sd + ty * jx, 12 + rw() * 7 + row * 1.5); } }));
      for (let k = 0; k < 40; k++) { const a = Math.atan2(e[0] - e0[0], e[1] - e0[1]) + (rw() - 0.5) * 2.4, d = 60 + rw() * 40; put(gC[0] + Math.sin(a) * d, gC[1] + Math.cos(a) * d, 13 + rw() * 7); }
      if (SLOT.forest) pts.forEach(([x, y, tx, ty], i) => { if (i % 4) return; [-1, 1].forEach(sd => { const off = D.ob + 36 + rw() * 10, fx = x - ty * off * sd, fy = y + tx * off * sd; if (G.corr(H, fx, fy).d < D.ob + 25 || (D.water && G.waterQ(H, fx, fy) < 1.3)) return; addBB('forest', fx, fy, hAt(fx, fy) - 0.5, 17 + rw() * 6, [0.86 + rw() * 0.1, 0.92 + rw() * 0.08, 0.84], rw() < 0.5); }); }); });
    BB.clear = 0;
    // Dec 8 2026 (Piedra Alta): the San Antonio skyline far off beyond the hills, off to one side of the line of play (AI-made art, no signs)
    group('skyline', () => { if (!D.quarry || !SLOT.skyline) return; const R = D.route, e = R[R.length - 1], az = Math.atan2(e[0] - H.tee.x, e[1] - H.tee.y) + (D.skyAz != null ? D.skyAz : ((H.seed % 5) - 2) * 0.09), cx0 = (b.x0 + b.x1) / 2, cy0 = (b.y0 + b.y1) / 2, d = Math.max(Wd, Ld) * 0.5 + 470;
      addBB('skyline', cx0 + Math.sin(az) * d, cy0 + Math.cos(az) * d, 34, 175, [0.86, 0.91, 1.0], false); });
    // far ridges: rings of hills with trees along the crests, hazier with distance
    const cxh = (b.x0 + b.x1) / 2, cyh = (b.y0 + b.y1) / 2, R0 = Math.max(Wd, Ld) * 0.5 + 330, rings = [R0, R0 + 420, R0 + 1100], hn = 160;
    const crest = TH === 'desert' ? (j, a) => (j === 0 ? 20 : j === 1 ? 50 : 100) * (0.2 + 0.8 * sstep(0.47, 0.53, 0.5 + 0.5 * G.fbm(Math.cos(a) * 2.6 + j * 9, Math.sin(a) * 2.6, 5, 3))) + 6 // flat-topped mesas
      : (j, a) => (j === 0 ? 14 : j === 1 ? 34 : 70) * (TH === 'hills' ? 1.8 : 1) * (0.45 + 0.55 * (0.5 + 0.5 * G.fbm(Math.cos(a) * 3 + j * 9, Math.sin(a) * 3, 5, 4))) + 6;
    BB.far = true; group('ridge', () => { if (links || TH === 'desert') return; for (let j = 0; j < 2; j++) for (let i = 0; i < (j ? 700 : 900); i++) { const a = r() * 6.283, rr2 = rings[j] - r() * 60, x = cxh + Math.cos(a) * rr2, y = cyh + Math.sin(a) * rr2, base = crest(j, a) * (0.4 + 0.6 * (1 - (rings[j] - rr2) / 60)) - 2; const tp = r() < 0.6 ? 'oak' : 'mesq'; addBB(tp, x, y, base, (j ? 16 : 11) * (0.8 + r() * 0.5), [0.8, 0.92, 0.76], r() < 0.5); } });
    group('tuft', () => {});
    const ig = new THREE.InstancedBufferGeometry(); const pq = new THREE.PlaneGeometry(1, 1); pq.translate(0, 0.5, 0); ig.index = pq.index; ig.setAttribute('position', pq.attributes.position);
    ig.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(BB.pos), 3)); ig.setAttribute('iSize', new THREE.InstancedBufferAttribute(new Float32Array(BB.size), 2)); ig.setAttribute('iUv', new THREE.InstancedBufferAttribute(new Float32Array(BB.uv), 4)); ig.setAttribute('iTop', new THREE.InstancedBufferAttribute(new Float32Array(BB.top), 4)); ig.setAttribute('iTint', new THREE.InstancedBufferAttribute(new Float32Array(BB.tint), 3)); ig.setAttribute('iPhase', new THREE.InstancedBufferAttribute(new Float32Array(BB.ph), 1));
    ig.setAttribute('iLod', new THREE.InstancedBufferAttribute(new Float32Array(BB.lod), 1)); T3.setHole(SOLID, holeGroup); ig.instanceCount = BB.n; const bbm = new THREE.Mesh(ig, bbMat); bbm.frustumCulled = false; holeGroup.add(bbm); W.bb = { mesh: bbm, groups: BB.groups, n: BB.n };
    // ridge hills (behind their trees)
    const hr = [], hc = [], hcol = (TH === 'desert' ? ['#a85e3c', '#b98263', '#c5a99c'] : TH === 'pines' ? ['#1f4a1a', '#2c5a2a', '#6c90a4'] : ['#2f5f22', '#3f7040', '#78a0b4']).map(c => new THREE.Color(c));
    for (let j = 0; j < rings.length; j++) for (let i = 0; i <= hn; i++) { const a = i / hn * 6.283, hgt = crest(j, a), rr2 = rings[j]; hr.push(cxh + Math.cos(a) * rr2, hgt, -(cyh + Math.sin(a) * rr2), cxh + Math.cos(a) * (rr2 - 120), -10, -(cyh + Math.sin(a) * (rr2 - 120))); hc.push(hcol[j].r, hcol[j].g, hcol[j].b, hcol[j].r * 0.8, hcol[j].g * 0.8, hcol[j].b * 0.8); }
    const hi = []; for (let j = 0; j < rings.length; j++) for (let i = 0; i < hn; i++) { const a = (j * (hn + 1) + i) * 2; hi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hr, 3)); hg.setAttribute('color', new THREE.Float32BufferAttribute(hc, 3)); hg.setIndex(hi);
    if (!links) holeGroup.add(new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    // links (round 13): the Gulf — one big calm sea plane past the beach, the same sky reflection as the ponds
    if (links && D.sea) { const sx0 = D.sea > 0 ? b.x1 - 40 : b.x0 + 40 /* the inner edge never reaches in-bounds ground */, sx1 = seaX + D.sea * 5000, sg = new THREE.PlaneGeometry(Math.abs(sx1 - sx0), Ld + 9000, 1, 1); sg.rotateX(-Math.PI / 2); sg.translate((sx0 + sx1) / 2, -1.25, -(b.y0 + b.y1) / 2);
      const su = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, nTex: { value: null }, sunDir: { value: SUN3 } }]); su.nTex.value = T.waterN; Object.assign(su, { skyTex: skyU.skyTex, az0: skyU.az0, elTop: skyU.elTop, skyTop: skyU.skyTop, skyLow: skyU.skyLow, skyGnd: skyU.skyGnd });
      const sm = new THREE.ShaderMaterial({ uniforms: su, fog: true,
        vertexShader: `varying vec3 vW;
          #include <fog_pars_vertex>
          void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
          }`,
        fragmentShader: SKY_GLSL + `
          uniform float time; uniform sampler2D nTex; uniform vec3 sunDir; varying vec3 vW;
          #include <fog_pars_fragment>
          void main(){ vec2 p = vW.xz; vec3 a = texture2D(nTex, p / 60. + time * vec2(.004, .006)).xyz * 2. - 1., c = texture2D(nTex, p / 23. - time * vec2(.006, -.004)).xyz * 2. - 1.;
            vec3 n = normalize(vec3((a.x + c.x * 0.5) * 0.28, 4.5, (a.y + c.y * 0.5) * 0.28)); vec3 V = normalize(cameraPosition - vW); float fr = .02 + .98 * pow(1. - max(dot(n, V), 0.), 5.);
            vec3 R = reflect(-V, n); R.y = abs(R.y); vec3 sk = skyCol(R); float sp = pow(max(dot(R, sunDir), 0.), 140.) * 1.3;
            vec3 col = mix(vec3(.05, .27, .38), sk * 0.85, clamp(fr * 1.1 + 0.08, 0., .75)) + vec3(1., .9, .75) * sp; gl_FragColor = vec4(col, 1.);
            #include <fog_fragment>
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }` });
      const sea = new THREE.Mesh(sg, sm); sea.renderOrder = 0; holeGroup.add(sea); W.sea = sea; } else W.sea = null;
    W.bay = bayFor(H, D, seaX); if (W.bay) holeGroup.add(W.bay.group); // Laguna Madre: the island skyline, the causeway and the launch site (src/bay.js)
    // -- water: sky reflection from the same photo, murky resaca colour, dark wet edge
    W.water = null;
    if (D.water) {
      const wb = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }; D.water.shapes.forEach(s2 => { const m = Math.max(s2[2], s2[3]) * 1.3; wb.x0 = Math.min(wb.x0, s2[0] - m); wb.x1 = Math.max(wb.x1, s2[0] + m); wb.y0 = Math.min(wb.y0, s2[1] - m); wb.y1 = Math.max(wb.y1, s2[1] + m); });
      const st = H.kind === 'putt' ? 0.2 : 1.5, wx = Math.ceil((wb.x1 - wb.x0) / st) + 1, wy = Math.ceil((wb.y1 - wb.y0) / st) + 1, wpos = new Float32Array(wx * wy * 3), wd = new Float32Array(wx * wy), wq = new Float32Array(wx * wy), keep = new Uint8Array(wx * wy);
      for (let j = 0; j < wy; j++) for (let i = 0; i < wx; i++) { const x = wb.x0 + i * st, y = wb.y0 + j * st, k = j * wx + i; wpos[k * 3] = x; wpos[k * 3 + 1] = H.waterLevel; wpos[k * 3 + 2] = -y; wd[k] = H.waterLevel - G.heightAt(H, x, y); wq[k] = G.waterQ(H, x, y);
        if (H.kind === 'putt') { // putting holes: the water ends exactly where the engine's water ends (pads, bunkers and greens cut it), from a 3x3 coverage field so the edge is smooth, not stepped
          wq[k] = 1.02 - G.puttWaterField(H, x, y); wd[k] = Math.max(0.25, wd[k]); } // a smooth signed distance to the engine's shoreline, so the cut edge is a clean curve (a coverage count stair-stepped)
        keep[k] = wq[k] < 1.6 ? 1 : 0; /* generous mesh: the shoreline is cut smoothly in the shader from the interpolated waterQ, not by dropped triangles */ }
      const wi = []; for (let j = 0; j < wy - 1; j++) for (let i = 0; i < wx - 1; i++) { const a = j * wx + i, c = a + wx; if (keep[a] || keep[a + 1] || keep[c] || keep[c + 1]) wi.push(a, a + 1, c, a + 1, c + 1, c); }
      const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.BufferAttribute(wpos, 3)); wg.setAttribute('depth', new THREE.BufferAttribute(wd, 1)); wg.setAttribute('wq', new THREE.BufferAttribute(wq, 1)); wg.setIndex(wi);
      const wu = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, nTex: { value: null }, sunDir: { value: SUN3 }, hq: { value: 1 } }]);
      wu.nTex.value = T.waterN; Object.assign(wu, { skyTex: skyU.skyTex, az0: skyU.az0, elTop: skyU.elTop, skyTop: skyU.skyTop, skyLow: skyU.skyLow, skyGnd: skyU.skyGnd });
      const wm = new THREE.ShaderMaterial({ uniforms: wu, transparent: true, fog: true, depthWrite: false,
        vertexShader: `attribute float depth, wq; varying float vD, vQ; varying vec3 vW;
          #include <fog_pars_vertex>
          void main(){ vD = depth; vQ = wq; vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
          }`,
        fragmentShader: SKY_GLSL + `
          uniform float time, hq; uniform sampler2D nTex; uniform vec3 sunDir; varying float vD, vQ; varying vec3 vW;
          #include <fog_pars_fragment>
          void main(){ vec2 p = vW.xz;
            // calm resort-pond water: broad slow ripples, deep clean blue, soft sky reflection, gentle sun glint (no speckle)
            vec3 a = texture2D(nTex, p / 36. + time * vec2(.006, .004)).xyz * 2. - 1., c = texture2D(nTex, p / 15. - time * vec2(.005, -.007)).xyz * 2. - 1.;
            vec3 n = normalize(vec3((a.x + c.x * 0.45 * hq) * 0.32, 4.5, (a.y + c.y * 0.45 * hq) * 0.32));
            vec3 V = normalize(cameraPosition - vW); float ndv = max(dot(n, V), 0.);
            float fr = .02 + .98 * pow(1. - ndv, 5.);
            vec3 R = reflect(-V, n); R.y = abs(R.y); vec3 sk = skyCol(R);
            float sp = pow(max(dot(R, sunDir), 0.), 140.) * 1.4 + pow(max(dot(R, sunDir), 0.), 18.) * .06;
            float dd = smoothstep(0., 1.6, vD);
            vec3 base = mix(vec3(.06, .16, .16), vec3(.02, .07, .08), dd); // Dec 8 2026: dark green-teal pond water, like a real course
            sk = mix(vec3(.05, .11, .05), sk, smoothstep(.06, .34, R.y)); // the tree line round the pond shows in the low reflection
            vec3 col = mix(base, sk * 0.78, clamp(fr * 1.05 + 0.04, 0., .62)) + vec3(1., .9, .75) * sp;
            col = mix(col, vec3(.13, .24, .17), (1. - smoothstep(0., .22, vD)) * 0.5);
            float qw = fwidth(vQ) + 1e-3; gl_FragColor = vec4(col, smoothstep(-.02, .12, vD) * clamp((1.02 - vQ) / qw + 0.5, 0., 1.));
            #include <fog_fragment>
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }` });
      const water = new THREE.Mesh(wg, wm); water.renderOrder = 1; holeGroup.add(water); W.water = water;
    }
    // -- landmarks and course furniture
    const L = c => new THREE.MeshLambertMaterial({ color: c });
    const box = (w, h, d, m, x, y, z, ry) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); if (ry) o.rotation.y = ry; o.castShadow = true; return o; };
    const cyl = (r0, r1, h, m, seg) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, h, seg || 8), m); o.castShadow = true; return o; };
    // windmill (lattice tower + fan + tail), turning slowly
    const LM = D.lm || { hole0: [-82, 215], hole1: [44, 118], hole2: [46, 285] }[('hole' + H.i)]; // round 13: new holes carry their windmill spot (lm)
    W.fan = null;
    if (LM) { // round 13: the same windmill as before, merged into 3 meshes (legs + rings, tail, fan) instead of 27 draw calls
      const g = new THREE.Group(), steel = L(0x5d5f62), Ht = 13, M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1), at = (geo, x, y, z, rx, ry, rz) => geo.applyMatrix4(M4.compose(new THREE.Vector3(x, y, z), Q.setFromEuler(E.set(rx || 0, ry || 0, rz || 0)), ONE));
      const frame = []; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; frame.push(at(new THREE.CylinderGeometry(0.05, 0.09, Ht, 5), Math.cos(a) * 0.75, Ht / 2, Math.sin(a) * 0.75, -Math.sin(a) * 0.1, 0, Math.cos(a) * 0.1)); }
      for (let k = 1; k < 5; k++) frame.push(at(new THREE.TorusGeometry(1.1 - k * 0.17, 0.03, 4, 4), 0, k * Ht / 5, 0, Math.PI / 2, 0, Math.PI / 4));
      const blades = []; for (let i = 0; i < 18; i++) { const geo = at(new THREE.BoxGeometry(0.28, 1.5, 0.02), 0, 0, 0, 0, 0.5, 0); geo.translate(0, 1.0, 0); geo.rotateZ(i / 18 * Math.PI * 2); blades.push(geo); }
      const fm = new THREE.Mesh(merge(frame), steel); g.add(fm); const fan = new THREE.Group(); fan.add(new THREE.Mesh(merge(blades), L(0x8a8c8e)));
      fan.position.set(0, Ht + 0.3, 0.6); g.add(fan); const tail = box(0.05, 1.0, 2.4, L(0x8a8c8e), 0, Ht + 0.3, -1.6); g.add(tail);
      g.position.copy(V3(LM[0], LM[1], hAt(LM[0], LM[1]) - 0.2)); g.rotation.y = 0.8; g.traverse(o => { o.castShadow = true; }); holeGroup.add(g); W.fan = fan; }
    // pumpjack (Dec 8 2026, desert holes): a nodding oil well up on the rim
    W.jack = null;
    if (D.jack) { const g = new THREE.Group(), blk = L(0x2f3133), red = L(0xa8392b), stl = L(0x70757a);
      g.add(box(4.8, 0.25, 1.5, blk, 0, 0.12, 0));
      [-0.5, 0.5].forEach(z => { const a = box(0.18, 3.7, 0.18, stl, -0.5, 1.9, z); a.rotation.z = -0.27; g.add(a); const a2 = box(0.18, 3.7, 0.18, stl, 0.5, 1.9, z); a2.rotation.z = 0.27; g.add(a2); });
      const beam = new THREE.Group(); beam.position.set(0, 3.65, 0); beam.add(box(5.4, 0.34, 0.3, red, 0.2, 0, 0)); beam.add(box(0.55, 1.5, 0.36, red, 2.95, -0.45, 0)); beam.add(box(0.95, 0.95, 0.55, blk, -2.35, -0.5, 0));
      g.add(beam); g.add(box(0.07, 3.3, 0.07, stl, 3.3, 1.7, 0)); g.add(box(1.2, 1.0, 0.9, stl, -1.9, 0.75, 0));
      g.position.copy(V3(D.jack[0], D.jack[1], hAt(D.jack[0], D.jack[1]) - 0.1)); g.rotation.y = D.jack[2] || 0.6; g.scale.setScalar(1.3); holeGroup.add(g); W.jack = beam; }
    // Dec 8 2026 realism stage 2: houses in the woods along the hole, rock edging where water meets play and on some bunkers
    if (HOUSES.length && !SLOT.housea) { const mkTex = (wall, trim) => { const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'); x.fillStyle = wall; x.fillRect(0, 0, 512, 256);
        x.strokeStyle = 'rgba(0,0,0,0.08)'; x.lineWidth = 2; for (let yy = 6; yy < 256; yy += 9) { x.beginPath(); x.moveTo(0, yy); x.lineTo(512, yy); x.stroke(); }
        const win = (wx, wy, ww, wh) => { x.fillStyle = trim; x.fillRect(wx - 5, wy - 5, ww + 10, wh + 10); const g2 = x.createLinearGradient(wx, wy, wx + ww, wy + wh); g2.addColorStop(0, '#3a4a5c'); g2.addColorStop(0.6, '#5d7086'); g2.addColorStop(1, '#2b3745'); x.fillStyle = g2; x.fillRect(wx, wy, ww, wh); x.fillStyle = trim; x.fillRect(wx + ww / 2 - 2, wy, 4, wh); x.fillRect(wx, wy + wh / 2 - 2, ww, 4); };
        win(40, 60, 70, 80); win(150, 60, 70, 80); win(300, 60, 70, 80); win(410, 60, 70, 80); x.fillStyle = '#5b4632'; x.fillRect(232, 110, 48, 146); x.fillStyle = trim; x.fillRect(226, 104, 60, 6); x.fillRect(0, 238, 512, 18);
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
      const walls = [['#cdbfa6', '#f2eee6'], ['#a9a49a', '#ecebe6'], ['#d9d2c2', '#ffffff'], ['#b99f86', '#efe8dc']], roofM = L(0x4a4d52), roofM2 = L(0x5b4d43);
      HOUSES.forEach((q, i) => { const g = new THREE.Group(), wc = walls[Math.floor(q.c * walls.length)], hh = 5.6, w = q.w, d = q.d, rh = 3.4;
        const htx = mkTex(wc[0], wc[1]), bm = new THREE.MeshLambertMaterial({ map: htx, emissiveMap: htx, emissive: 0xffffff, emissiveIntensity: 0.3 }), body = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), bm); body.position.y = hh / 2; body.castShadow = body.receiveShadow = true; g.add(body);
        const W2 = w / 2 + 0.5, D2 = d / 2 + 0.7, P = [-W2, 0, -D2, W2, 0, -D2, W2, rh, 0, -W2, 0, -D2, W2, rh, 0, -W2, rh, 0, -W2, 0, D2, -W2, rh, 0, W2, rh, 0, -W2, 0, D2, W2, rh, 0, W2, 0, D2, -W2, 0, -D2, -W2, rh, 0, -W2, 0, D2, W2, 0, -D2, W2, 0, D2, W2, rh, 0];
        const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); rg.computeVertexNormals(); const roof = new THREE.Mesh(rg, q.c < 0.5 ? roofM : roofM2); roof.material.side = THREE.DoubleSide; roof.position.y = hh; roof.castShadow = true; g.add(roof);
        if (q.c > 0.3) { const ch = box(1.1, 3.2, 1.1, L(0x8a6a55), w * 0.28, hh + 2.2, -d * 0.15); g.add(ch); }
        if (q.c > 0.5) { const gw = w * 0.55, gar = new THREE.Mesh(new THREE.BoxGeometry(gw, hh * 0.75, d * 0.8), bm); gar.position.set(-(w / 2 + gw / 2) + 0.2, hh * 0.375, d * 0.1); gar.castShadow = true; g.add(gar); }
        let lo = 1e9; for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) lo = Math.min(lo, hAt(q.x + sx * w / 2, q.y + sy * d / 2));
        g.position.copy(V3(q.x, q.y, lo - 0.2)); g.rotation.y = q.face; holeGroup.add(g);
        const hed = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.9, 1), L(0x3f6a2c), 6), m4 = new THREE.Matrix4(); for (let k = 0; k < 6; k++) { const ax = -w / 2 + 1 + k * (w - 2) / 5, v = new THREE.Vector3(ax, 0.6, d / 2 + 1.1).applyAxisAngle(new THREE.Vector3(0, 1, 0), q.face).add(g.position); m4.compose(v, new THREE.Quaternion(), new THREE.Vector3(1.1, 0.85, 0.9)); hed.setMatrixAt(k, m4); } holeGroup.add(hed); }); }
    if (!links && TH !== 'desert' && H.kind !== 'putt') { const RK = [], rk = rnd(H.seed + 91);
      WEDGE.forEach(([x, y, ux, uy]) => { const cc = G.corr(H, x, y), nearG = Math.hypot(x - D.green.c[0], y - D.green.c[1]) < H.gMin + 22; if (!(nearG || cc.d < cc.w + 3)) return; for (let k = 0; k < 2; k++) { const xx = x + (rk() - 0.5) * 1.2 - ux * 0.3, yy = y + (rk() - 0.5) * 1.2 - uy * 0.3; RK.push([xx, yy, 0.28 + rk() * 0.3, H.waterLevel + 0.02]); } });
      G.bunkersOf(H).forEach((B, bi) => { if (bi % 3 !== 1) return; const a0 = Math.atan2(H.tee.y - B.y, H.tee.x - B.x); for (let a = a0 - 0.9; a < a0 + 0.9; a += 0.09) { let r0 = 0, x = B.x, y = B.y; for (; r0 < 30; r0 += 0.15) { x = B.x + Math.cos(a) * r0; y = B.y + Math.sin(a) * r0; const e = G.bunkerAt(H, x, y); if (!e || e.b !== B || !(e.sd > 0)) break; } RK.push([x + Math.cos(a) * 0.2, y + Math.sin(a) * 0.2, 0.22 + rk() * 0.2, null]); } });
      if (RK.length) { const im = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0xffffff }), RK.length), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(), col = new THREE.Color();
        const pal = ['#9a8a74', '#b39c7c', '#7f7466', '#a58c6a', '#8d8578', '#c0a37a'];
        RK.forEach(([x, y, r0, lv], i) => { const z = Math.max(hAt(x, y), lv == null ? -1e9 : lv) - r0 * 0.35; m4.compose(V3(x, y, z), q4.setFromEuler(e4.set(rk() * 3, rk() * 3, rk() * 3)), new THREE.Vector3(r0 * (1 + rk() * 0.6), r0 * 0.7, r0 * (1 + rk() * 0.4))); im.setMatrixAt(i, m4); im.setColorAt(i, col.set(pal[(rk() * pal.length) | 0])); });
        im.castShadow = true; im.receiveShadow = true; holeGroup.add(im); } }
    // Dec 8 2026 (Piedra Alta, Midway): a theme park on the skyline beyond the green. Generic steel coaster and a drop tower, no names or logos.
    if (D.coaster) { const g = new THREE.Group(), P = [], N = 64; for (let i = 0; i < N; i++) { const t = i / N * Math.PI * 2, x = Math.cos(t) * 70, z = Math.sin(t) * 24; let y = 8 + 10 * Math.sin(t * 3 + 0.6) + 6 * Math.sin(t * 5); if (t < 1.1) y = 8 + t / 1.1 * 46; else if (t < 1.5) y = 54 - (t - 1.1) / 0.4 * 46; P.push(new THREE.Vector3(x, Math.max(4, y), z)); }
      const curve = new THREE.CatmullRomCurve3(P, true), track = new THREE.Mesh(new THREE.TubeGeometry(curve, 400, 0.9, 6, true), L(0xc8332b)); g.add(track);
      const sup = [], M4s = new THREE.Matrix4(); for (let i = 0; i < 90; i++) { const q = curve.getPointAt(i / 90); sup.push(q); } const sm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.45, 1, 6), L(0xe8e4dc), sup.length); sup.forEach((q, i) => { M4s.compose(new THREE.Vector3(q.x, q.y / 2, q.z), new THREE.Quaternion(), new THREE.Vector3(1, q.y, 1)); sm.setMatrixAt(i, M4s); }); g.add(sm);
      const tw = cyl(2.2, 2.2, 75, L(0xd9d6cf), 10); tw.position.set(95, 37.5, -20); g.add(tw); const ring = cyl(4.5, 4.5, 3, L(0x2f6fd6), 14); ring.position.set(95, 58, -20); g.add(ring); const cap = new THREE.Mesh(new THREE.ConeGeometry(3, 5, 10), L(0xc8332b)); cap.position.set(95, 77.5, -20); g.add(cap);
      g.position.copy(V3(D.coaster[0], D.coaster[1], hAt(D.coaster[0], D.coaster[1]) - 1)); g.rotation.y = D.coaster[2] || 0; g.traverse(o => { o.castShadow = false; }); holeGroup.add(g); }
    // water tower silhouette far off down the line
    if (D.lighthouse) { const g = new THREE.Group(), wht = L(0xf4f2ec), red = L(0xc23a2e), dk = L(0x2b2f33); // round 13: white tower, red band, lantern room, gallery
      const tw = cyl(2.3, 1.5, 20, wht, 18); tw.position.y = 10; g.add(tw); const bd = cyl(1.92, 1.78, 3, red, 18); bd.position.y = 11; g.add(bd); const gal = cyl(2.1, 2.1, 0.3, dk, 18); gal.position.y = 20.2; g.add(gal);
      const lan = cyl(1.1, 1.1, 2.2, new THREE.MeshLambertMaterial({ color: 0xfff1b8, emissive: 0x6b5a20 }), 12); lan.position.y = 21.4; g.add(lan); const cap = new THREE.Mesh(new THREE.ConeGeometry(1.4, 1.6, 12), red); cap.position.y = 23.3; g.add(cap);
      const hut = box(5, 3, 4, wht, 3.5, 1.5, 0); g.add(hut); const roof = box(5.4, 0.4, 4.4, red, 3.5, 3.1, 0); g.add(roof);
      g.position.copy(V3(D.lighthouse[0], D.lighthouse[1], hAt(D.lighthouse[0], D.lighthouse[1]) - 0.3)); g.traverse(o => { o.castShadow = true; }); holeGroup.add(g); }
    if (H.kind !== 'putt' && !links && TH !== 'desert' && TH !== 'pines') { const g = new THREE.Group(), m = L(0x9aa1a6), dir = Math.atan2(H.green.c[0] - H.tee.x, H.green.c[1] - H.tee.y) + 0.35, dist = H.len + 820; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, leg = cyl(0.5, 0.35, 28, m); leg.position.set(Math.cos(a) * 4, 14, Math.sin(a) * 4); g.add(leg); }
      const tank = cyl(6, 6, 7, m, 16); tank.position.y = 31; g.add(tank); const roof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 2.5, 16), m); roof.position.y = 35.7; g.add(roof);
      const tx = H.tee.x + Math.sin(dir) * dist, ty = H.tee.y + Math.cos(dir) * dist; g.position.copy(V3(tx, ty, farH(tx, ty) - 1)); holeGroup.add(g); }
    // ranch fence along the out-of-bounds line (posts + two wires)
    { const posts = [], wires = []; const route = D.route;
      for (let i = 0; i < route.length - 1; i++) { const a0 = route[i], a1 = route[i + 1], Lr = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]), nx2 = (a1[1] - a0[1]) / Lr, ny2 = -(a1[0] - a0[0]) / Lr;
        [-1, 1].forEach(sd => { let prev = null; for (let d = 0; d < Lr; d += 3.5) { const t = d / Lr, x = a0[0] + (a1[0] - a0[0]) * t + nx2 * sd * (D.ob - 1), y = a0[1] + (a1[1] - a0[1]) * t + ny2 * sd * (D.ob - 1); if (x < b.x0 + 3 || x > b.x1 - 3 || y < b.y0 + 3 || y > b.y1 - 3 || G.corr(H, x, y).d < D.ob - 3) { prev = null; continue; } const z = hAt(x, y); posts.push([x, y, z]); if (prev) [0.55, 1.05].forEach(hh => wires.push(...V3(prev[0], prev[1], prev[2] + hh).toArray(), ...V3(x, y, z + hh).toArray())); prev = [x, y, z]; } }); }
      if (posts.length) { const pm2 = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.07, 1.25, 5), L(0x6b5a44), posts.length); const m4 = new THREE.Matrix4(); posts.forEach((p, i) => { m4.makeTranslation(p[0], p[2] + 0.6, -p[1]); pm2.setMatrixAt(i, m4); }); holeGroup.add(pm2);
        const wg2 = new THREE.BufferGeometry(); wg2.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)); holeGroup.add(new THREE.LineSegments(wg2, new THREE.LineBasicMaterial({ color: 0x777064, transparent: true, opacity: 0.7 }))); } }
    // yardage posts (red 100, white 150, blue 200 yd to the green centre) on the left edge of the fairway
    { const route = D.route, segL = []; let tot = 0; for (let i = 0; i < route.length - 1; i++) { const l = Math.hypot(route[i + 1][0] - route[i][0], route[i + 1][1] - route[i][1]); segL.push(l); tot += l; } tot += Math.hypot(H.green.c[0] - route[route.length - 1][0], H.green.c[1] - route[route.length - 1][1]);
      [[100, 0xc62828], [150, 0xf2f2f2], [200, 0x1f5fbf]].forEach(([yd, col]) => { const want = tot - yd / G.YD; if (want < 20) return; let acc = 0; for (let i = 0; i < segL.length; i++) { if (acc + segL[i] >= want) { const t = (want - acc) / segL[i], a0 = route[i], a1 = route[i + 1], w2 = a0[2] + (a1[2] - a0[2]) * t, nx2 = (a1[1] - a0[1]) / segL[i], ny2 = -(a1[0] - a0[0]) / segL[i], x = a0[0] + (a1[0] - a0[0]) * t - nx2 * (w2 + 2.5), y = a0[1] + (a1[1] - a0[1]) * t - ny2 * (w2 + 2.5); const p2 = cyl(0.07, 0.07, 0.9, L(col)); p2.position.copy(V3(x, y, hAt(x, y) + 0.45)); holeGroup.add(p2); const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), L(col)); cap.position.copy(p2.position).add(new THREE.Vector3(0, 0.47, 0)); holeGroup.add(cap); break; } acc += segL[i]; } }); }
    // gallery rope by the green and a cart parked on the path
    if (D.path && D.path.length > 2) { const P2 = D.path, n2 = P2.length, a0 = P2[n2 - 2], a1 = P2[n2 - 1], ropes = [], Lr = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]), nx2 = (a1[1] - a0[1]) / Lr, ny2 = -(a1[0] - a0[0]) / Lr; let prev = null;
      for (let d = 0; d <= Lr; d += 4) { const t = d / Lr, x = a0[0] + (a1[0] - a0[0]) * t + nx2 * 2, y = a0[1] + (a1[1] - a0[1]) * t + ny2 * 2, z = hAt(x, y); const st2 = cyl(0.03, 0.03, 0.9, L(0xd8c48a)); st2.position.copy(V3(x, y, z + 0.45)); holeGroup.add(st2); if (prev) for (let k = 0; k < 6; k++) { const u0 = k / 6, u1 = (k + 1) / 6, sag = s => 0.85 - Math.sin(s * Math.PI) * 0.12; ropes.push(...V3(prev[0] + (x - prev[0]) * u0, prev[1] + (y - prev[1]) * u0, prev[2] + (z - prev[2]) * u0 + sag(u0)).toArray(), ...V3(prev[0] + (x - prev[0]) * u1, prev[1] + (y - prev[1]) * u1, prev[2] + (z - prev[2]) * u1 + sag(u1)).toArray()); } prev = [x, y, z]; }
      const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(ropes, 3)); holeGroup.add(new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xf1e2a8 })));
      const c0 = P2[1], c1 = P2[2], ang = Math.atan2(c1[0] - c0[0], c1[1] - c0[1]), cx2 = c0[0] + (c1[0] - c0[0]) * 0.3, cy2 = c0[1] + (c1[1] - c0[1]) * 0.3, cart = new THREE.Group(), wht = L(0xf3f1ea);
      cart.add(box(1.2, 0.55, 2.3, wht, 0, 0.55, 0)); cart.add(box(1.1, 0.35, 0.6, L(0x2b4a2f), 0, 0.95, 0.15)); cart.add(box(1.1, 0.6, 0.12, L(0x2b4a2f), 0, 1.2, 0.48)); cart.add(box(1.3, 0.06, 1.9, L(0x2f5d39), 0, 2.0, 0.1));
      [[-0.55, -0.85], [0.55, -0.85], [-0.55, 0.75], [0.55, 0.75]].forEach(([x, z]) => { const pole = cyl(0.025, 0.025, 1.3, L(0xcfcfcf)); pole.position.set(x, 1.35, z + (z > 0 ? 0 : 0.3)); cart.add(pole); const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 12), L(0x1a1a1a)); wh.rotation.z = Math.PI / 2; wh.position.set(x * 1.05, 0.22, z); cart.add(wh); });
      cart.position.copy(V3(cx2, cy2, hAt(cx2, cy2))); cart.rotation.y = -ang + Math.PI; cart.traverse(o => { o.castShadow = true; }); holeGroup.add(cart); }
    // -- the stadium hole: three stands around the green with a crowd
    if (D.stadium && H.kind !== 'putt') { const gc = H.green.c, crowdP = [], crowdC = [], stand = new THREE.MeshLambertMaterial({ color: 0x8f9aa6 }), rail = new THREE.MeshLambertMaterial({ color: 0x2b4a2f });
      const pal = [[0.95, 0.95, 0.95], [0.9, 0.2, 0.2], [0.2, 0.45, 0.9], [1, 0.8, 0.2], [0.3, 0.75, 0.35], [0.95, 0.55, 0.15], [0.15, 0.15, 0.2]], rr = rnd(77);
      [[-6.6, 1.5, Math.PI / 2], [6.6, 1.5, -Math.PI / 2], [0, 6.4, Math.PI], [-5.6, -3.6, Math.PI / 2.5], [5.6, -3.6, -Math.PI / 2.5]].forEach(([ox, oy, ry]) => {
        const g = new THREE.Group(), W2 = 8, rows = 4, rowM = [new THREE.MeshLambertMaterial({ color: 0x2f6db5 }), new THREE.MeshLambertMaterial({ color: 0xece7dc })]; for (let k = 0; k < rows; k++) { const st = new THREE.Mesh(new THREE.BoxGeometry(W2, 0.45 + k * 0.45, 0.85), rowM[k % 2]); st.position.set(0, (0.45 + k * 0.45) / 2, -k * 0.85); st.castShadow = true; g.add(st);
          for (let c = 0; c < 16; c++) { if (rr() < 0.12) continue; const lx = -W2 / 2 + 0.3 + c * (W2 - 0.6) / 15, v = new THREE.Vector3(lx, 0.45 + k * 0.45 + 0.35, -k * 0.85 + 0.1); crowdP.push(v); crowdC.push(pal[(rr() * pal.length) | 0]); } }
        const fr = new THREE.Mesh(new THREE.BoxGeometry(W2, 0.9, 0.12), rail); fr.position.set(0, 0.45, 0.48); g.add(fr);
        const x = gc[0] + ox, y = gc[1] + oy; g.position.copy(V3(x, y, hAt(x, y) - 0.05)); g.rotation.y = ry; g.updateMatrixWorld(true); crowdP.forEach((v, i) => { if (!v.done) { v.applyMatrix4(g.matrixWorld); v.done = true; } }); holeGroup.add(g); });
      const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(crowdP.flatMap(v => [v.x, v.y, v.z]), 3)); cg.setAttribute('color', new THREE.Float32BufferAttribute(crowdC.flat(), 3));
      holeGroup.add(new THREE.Points(cg, new THREE.PointsMaterial({ size: 0.42, vertexColors: true, map: T.soft, transparent: true, alphaTest: 0.3 }))); }
    if (H.kind === 'putt') buildVenue({ H, num, group: holeGroup, holeTex: W.holeTex, hAt, layout: lay, soft: T.soft });
    // -- tee markers (painted longhorn-red), flag, cup
    const th = H.teeHead, tmG = new THREE.SphereGeometry(0.13, 12, 8);
    if (H.kind === 'putt') { const mat = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.6), new THREE.MeshLambertMaterial({ color: 0x2f7a3a, polygonOffset: true, polygonOffsetFactor: -2 })); mat.rotation.x = -Math.PI / 2; mat.rotation.z = -th; mat.position.copy(V3(H.tee.x, H.tee.y, G.heightAt(H, H.tee.x, H.tee.y) + 0.004)); mat.receiveShadow = true; mat.userData.thin = true; holeGroup.add(mat); }
    else [-1, 1].forEach(sd => { const x = H.tee.x + Math.cos(th) * 3.2 * sd + Math.sin(th) * 2.5, y = H.tee.y - Math.sin(th) * 3.2 * sd + Math.cos(th) * 2.5; const m = new THREE.Mesh(tmG, new THREE.MeshStandardMaterial({ color: 0xb3262b, roughness: 0.45 })); m.position.copy(V3(x, y, G.heightAt(H, x, y) + 0.1)); m.castShadow = true; holeGroup.add(m); });
    const flagG = new THREE.Group(); holeGroup.add(flagG); W.flagG = flagG; W.flagPull = null;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 2.3, 8), new THREE.MeshLambertMaterial({ map: pinTex() })); pole.position.y = 1.15; pole.castShadow = true; pole.userData.thin = true; flagG.add(pole);
    const fg = new THREE.PlaneGeometry(0.62, 0.4, 12, 4); fg.translate(0.31, 0, 0);
    const flagTex = T.flag(num); W.holeTex.push(flagTex); const flag = new THREE.Mesh(fg, new THREE.MeshLambertMaterial({ map: flagTex, side: THREE.DoubleSide })); flag.position.y = 2.08; flag.castShadow = true; flagG.add(flag); W.flag = flag; W.flagBase = fg.attributes.position.array.slice();
    const cup = new THREE.Mesh(new THREE.CircleGeometry(G.CUP_R * 1.05, 20), new THREE.MeshBasicMaterial({ color: 0x0c0f08, polygonOffset: true, polygonOffsetFactor: -3, depthWrite: false })); cup.renderOrder = 2;
    const liner = new THREE.Mesh(new THREE.RingGeometry(G.CUP_R * 1.05, G.CUP_R * 1.35, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -3, depthWrite: false, transparent: true, opacity: 0.85 })); liner.renderOrder = 2;
    const cupG = new THREE.Group(); cupG.add(cup); cupG.add(liner); holeGroup.add(cupG); W.cupG = cupG;
    W.buildGreenGrid();
    W.setQuality(W.q, true);
  };
  W.setPin = (pin) => {
    const H = W.hole, z = G.heightAt(H, pin.x, pin.y), n = G.normalAt(H, pin.x, pin.y);
    W.pin = pin; W.flagG.position.copy(V3(pin.x, pin.y, z)); W.flagY0 = W.flagG.position.y; W.flagG.scale.setScalar(H.kind === 'putt' ? 0.5 : 1); // putting course: a short flag that never hides the ball from the high camera
    W.cupG.position.copy(V3(pin.x, pin.y, z + 0.004)); W.cupG.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n[0], n[2], -n[1]));
    if (W.gridG) W.buildGreenGrid();
  };
  // the flag is pulled before the ball gets to the hole (Steve, Dec 7): it lifts out of the cup, tips over and fades, then stays out until the next turn
  W.pullFlag = () => { if (!W.flagG || W.flagPull != null) return; W.flagPull = 0; W.flagX0 = W.flagG.position.x; W.flagZ0 = W.flagG.position.z; W.flagG.traverse(o => { if (o.material) { o.material.transparent = true; o.material.depthWrite = false; o.material.needsUpdate = true; } }); };
  W.resetFlag = () => { if (!W.flagG || W.flagPull == null) return; W.flagPull = null; W.flagG.visible = true; W.flagG.position.y = W.flagY0; if (W.flagX0 != null) { W.flagG.position.x = W.flagX0; W.flagG.position.z = W.flagZ0; } W.flagG.rotation.z = 0;
    W.flagG.traverse(o => { if (o.material) { o.material.opacity = 1; o.material.transparent = false; o.material.depthWrite = true; o.material.needsUpdate = true; } }); };
  W.buildGreenGrid = () => {
    const H = W.hole; if (!H) return;
    if (W.gridG) { W.gridG.parent && W.gridG.parent.remove(W.gridG); }
    const g = H.green, R = Math.max(g.rx, g.ry) + 3, pts = [], cols = [];
    let hmin = 1e9, hmax = -1e9; for (let x = -R; x <= R; x += 1) for (let y = -R; y <= R; y += 1) { const s = G.surfaceAt(H, g.c[0] + x, g.c[1] + y); if (s === 'green' || s === 'fringe') { const h = G.heightAt(H, g.c[0] + x, g.c[1] + y); hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); } }
    const ok = (x, y) => { const s = G.surfaceAt(H, x, y); return s === 'green' || s === 'fringe'; };
    const colAt = (x, y) => { const t = (G.heightAt(H, x, y) - hmin) / Math.max(0.05, hmax - hmin); return [0.3 + t * 0.7, 0.75 - Math.abs(t - 0.5) * 0.4, 1 - t * 0.8]; };
    for (let x = -R; x <= R; x += 1) for (let y = -R; y < R; y += 0.5) { const ax = g.c[0] + x, ay = g.c[1] + y; if (!ok(ax, ay) || !ok(ax, ay + 0.5)) continue; pts.push(...V3(ax, ay, G.heightAt(H, ax, ay) + 0.02).toArray(), ...V3(ax, ay + 0.5, G.heightAt(H, ax, ay + 0.5) + 0.02).toArray()); cols.push(...colAt(ax, ay), ...colAt(ax, ay + 0.5)); }
    for (let y = -R; y <= R; y += 1) for (let x = -R; x < R; x += 0.5) { const ax = g.c[0] + x, ay = g.c[1] + y; if (!ok(ax, ay) || !ok(ax + 0.5, ay)) continue; pts.push(...V3(ax, ay, G.heightAt(H, ax, ay) + 0.02).toArray(), ...V3(ax + 0.5, ay, G.heightAt(H, ax + 0.5, ay) + 0.02).toArray()); cols.push(...colAt(ax, ay), ...colAt(ax + 0.5, ay)); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); gg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const grid = new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false }));
    const FN = 70, fp = new Float32Array(FN * 3), fd = []; for (let i = 0; i < FN; i++) fd.push({ x: 0, y: 0, life: 0 });
    const fgeo = new THREE.BufferGeometry(); fgeo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    const flow = new THREE.Points(fgeo, new THREE.PointsMaterial({ size: 3.5, sizeAttenuation: false, color: 0xffffff, map: T.soft, transparent: true, depthWrite: false, opacity: 0.6 }));
    flow.frustumCulled = false; grid.frustumCulled = false;
    const grp = new THREE.Group(); grp.add(grid); grp.add(flow); grp.visible = !!W.gridOn; holeGroup.add(grp); W.gridG = grp; W.flow = { pts: fd, geo: fgeo, R: R };
  };
  W.treeNear = (x, y, r) => { const H = W.hole; if (!H) return 0; let n = 0; for (const t of H.trees) { const d = Math.hypot(t.x - x, t.y - y); if (d < r + t.R) n += 1 + (r + t.R - d); } return n; };
  W.showGrid = (on, dotsOnly) => { W.gridOn = on; if (W.gridG) { W.gridG.visible = on; W.gridG.children[0].visible = !dotsOnly; } };
  // ---------------------------------------------------------------- aim helpers
  W.showAim = (samples, color) => {
    if (!samples) { W.marker.visible = false; W.arc.visible = false; return; }
    const H = W.hole, n = samples.length / 3, pts = [];
    let land = n - 1; for (let i = 1; i < n; i++) { const z = samples[i * 3 + 2], g = G.heightAt(H, samples[i * 3], samples[i * 3 + 1]); if (z <= g + 0.05 && i > 5) { land = i; break; } }
    for (let i = 3; i <= land; i += 4) pts.push(...V3(samples[i * 3], samples[i * 3 + 1], samples[i * 3 + 2]).toArray());
    W.arc.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); W.arc.visible = true;
    const lx = samples[land * 3], ly = samples[land * 3 + 1], dd = Math.hypot(lx - samples[0], ly - samples[1]); W.placeMarker(lx, ly, Math.max(1.4, dd * 0.022), color);
    return { x: lx, y: ly };
  };
  W.placeMarker = (x, y, size, color) => { const H = W.hole, z = G.heightAt(H, x, y), n = G.normalAt(H, x, y); W.marker.visible = true; W.marker.position.copy(V3(x, y, z + 0.05)); W.marker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(n[0], n[2], -n[1])); W.marker.scale.setScalar(size); W.marker.children.forEach(c => c.material.color.set(color || 0xffe14d)); };
  W.showShape = (samples) => { if (!samples) { W.shapeArc.visible = false; return; } const n = samples.length / 3, pts = []; for (let i = 2; i < n; i += 2) { pts.push(...V3(samples[i * 3], samples[i * 3 + 1], samples[i * 3 + 2]).toArray()); if (samples[i * 3 + 2] <= G.heightAt(W.hole, samples[i * 3], samples[i * 3 + 1]) + 0.05 && i > 6) break; } W.shapeArc.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); W.shapeArc.visible = true; };
  W.puttLine = (x, y, aim, len) => { // dotted line along the aim with a ring at the flat-roll distance
    if (x == null) { W.arc.visible = false; W.marker.visible = false; return; }
    const H = W.hole, pts = []; for (let d = 0.3; d <= len; d += 0.35) { const px = x + Math.sin(aim) * d, py = y + Math.cos(aim) * d; pts.push(...V3(px, py, G.heightAt(H, px, py) + 0.03).toArray()); }
    W.arc.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); W.arc.visible = true; W.placeMarker(x + Math.sin(aim) * len, y + Math.cos(aim) * len, 0.35, 0xffffff);
  };
  // ---------------------------------------------------------------- ball
  const lastB = new THREE.Vector3(); let haveB = false;
  W.setBall = (x, y, z, cam, color) => {
    // keep the ball readable at distance: at least ballPx radius on screen. The enlarged ball still rests ON the turf (centre
    // raised by its drawn radius) — centring it at the real radius sank a scaled-up ball half into the green.
    const d0 = cam ? cam.position.distanceTo(V3(x, y, z)) : 10, px = cam ? (window.innerHeight / 2) / Math.tan(cam.fov * Math.PI / 360) : 800;
    const s = Math.max(1, (W.ballPx || 3) * d0 / px / G.BALL_R); W.ball.scale.setScalar(s);
    // main course (round 12): a ball on the ground sits on the drawn mesh (the 2 m grid can be a couple of cm off the engine's ground),
    // a little down in sand, half buried when plugged (W.ballSink, set by the app from the lie)
    const Hm = W.hole; let sink = 0, dz = 0, sandy = false;
    if (Hm && Hm.kind !== 'putt' && W.drawnH) { const eh = G.heightAt(Hm, x, y); if (Math.abs(z - eh) < 0.03) { dz = W.drawnH(x, y) - eh; sandy = G.surfaceAt(Hm, x, y) === 'sand'; sink = Math.max(W.ballSink || 0, sandy ? 0.006 : 0); } }
    z += dz - sink;
    const np = V3(x, y, z + G.BALL_R * s);
    if (haveB) { const dv = np.clone().sub(lastB); dv.y = 0; const L = dv.length(); if (L > 1e-5 && L < 3) { const ax = new THREE.Vector3(dv.z, 0, -dv.x).normalize(); W.ball.rotateOnWorldAxis(ax, L / (G.BALL_R * s)); } } // roll without slipping
    lastB.copy(np); haveB = true;
    W.ball.position.copy(np);
    const H = W.hole, g = H ? (G.surfaceAt(H, x, y) === 'water' ? H.waterLevel : H.kind !== 'putt' && W.drawnH ? W.drawnH(x, y) : G.heightAt(H, x, y)) : 0, hag = Math.max(0, z + sink - g);
    W.blob.position.copy(V3(x, y, g + 0.03)); const bs = Math.max(G.BALL_R * 1.4 * s, 0.06 + hag * 0.03) * (sandy && hag < 0.01 ? 1.35 : 1); W.blob.scale.setScalar(bs); W.blob.material.opacity = sandy && hag < 0.01 ? 0.72 : clamp(0.55 - hag * 0.012, 0.12, 0.55); // in sand: a small darker depression round the ball
    if (color) W.ball.material.color.set(color);
  };
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.soft, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); scene.add(glow); W.glow = glow;
  W.setGlow = (a) => { glow.material.opacity = a; glow.position.copy(W.ball.position); glow.scale.setScalar(W.ball.scale.x * G.BALL_R * 9); };
  W.trailPush = (on) => { if (!on) { W.trailPts.length = 0; return; } W.trailPts.push(W.ball.position.clone()); if (W.trailPts.length > TN) W.trailPts.shift(); };
  W.updTrail = (cam, fade) => {
    const pts = W.trailPts, n = pts.length, up = new THREE.Vector3();
    for (let i = 0; i < TN; i++) {
      const p = pts[Math.min(i, n - 1)] || W.ball.position, pn = pts[Math.min(i + 1, n - 1)] || p; const d = pn.clone().sub(p); if (d.lengthSq() < 1e-8) d.set(0, 0, 1);
      const toC = cam.position.clone().sub(p).normalize(); up.crossVectors(d, toC).normalize(); const w = 0.012 + cam.position.distanceTo(p) * 0.0016;
      trailPos[i * 6] = p.x + up.x * w; trailPos[i * 6 + 1] = p.y + up.y * w; trailPos[i * 6 + 2] = p.z + up.z * w; trailPos[i * 6 + 3] = p.x - up.x * w; trailPos[i * 6 + 4] = p.y - up.y * w; trailPos[i * 6 + 5] = p.z - up.z * w;
      const a = i < n ? Math.pow(i / Math.max(1, n - 1), 1.4) * 0.6 * (fade == null ? 1 : fade) : 0; trailA[i * 2] = trailA[i * 2 + 1] = a;
    }
    trailG.attributes.position.needsUpdate = true; trailG.attributes.a.needsUpdate = true;
  };
  // ---------------------------------------------------------------- per frame
  W.update = (dt, cam, wind) => {
    if (W.bay) W.bay.update(W.t);
    W.t += dt; bbU.time.value = W.t; if (wind) { const wl = Math.hypot(wind.x, wind.y) || 1; bbU.wind.value.set(wind.x / wl, -wind.y / wl, wind.mph != null ? wind.mph : (wind.speed || 0) * 2.237); } // trees sway with the hole's wind if (W.fan) W.fan.rotation.z -= dt * 2.2; if (W.jack) W.jack.rotation.z = Math.sin(W.t * 1.3) * 0.26; if (W.water) W.water.material.uniforms.time.value = W.t; if (W.sea) W.sea.material.uniforms.time.value = W.t;
    sky.position.copy(cam.position); T3.update(cam);
    // shadow box follows the camera's focus
    if (W.focus) { sun.target.position.copy(W.focus); sun.position.copy(W.focus).addScaledVector(SUN3, 150); }
    if (W.flagPull != null && W.flagG && W.flagG.visible) { W.flagPull += dt; const u = Math.min(1, W.flagPull / 0.55), e = 1 - Math.pow(1 - u, 3), a = u < 0.45 ? 1 : 1 - (u - 0.45) / 0.55;
      const sc = W.flagG.scale.x, ry = W.flagG.rotation.y; // lifted clear of the cup, then carried off to the side as it tips
      W.flagG.position.y = W.flagY0 + 1.0 * sc * e; W.flagG.position.x = W.flagX0 - Math.cos(ry) * 0.7 * sc * e * e; W.flagG.position.z = W.flagZ0 + Math.sin(ry) * 0.7 * sc * e * e; W.flagG.rotation.z = -0.5 * e; W.flagG.traverse(o => { if (o.material) o.material.opacity = a; }); if (u >= 1) W.flagG.visible = false; }
    // flag waves downwind
    if (W.flag) { const ws = wind ? wind.speed : 3; if (wind) W.flagG.rotation.y = Math.atan2(wind.y, wind.x);
      const pa = W.flag.geometry.attributes.position, b0 = W.flagBase, amp = 0.03 + ws * 0.012, fr = 6 + ws * 0.9;
      for (let i = 0; i < pa.count; i++) { const x = b0[i * 3], k = x / 0.62; pa.setZ(i, Math.sin(W.t * fr - x * 9) * amp * k + Math.sin(W.t * fr * 0.6 - x * 5 + b0[i * 3 + 1] * 4) * amp * 0.5 * k); pa.setY(i, b0[i * 3 + 1] - k * k * Math.max(0, 0.12 - ws * 0.02)); }
      pa.needsUpdate = true; W.flag.geometry.computeVertexNormals(); }
    // particles
    let alive = 0;
    for (let i = 0; i < PN; i++) { const p = P[i]; if (p.life > 0) { p.life -= dt; const dr = Math.exp(-p.drag * dt); p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr - p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt;
        if (W.hole && p.kind !== 'puff') { const gz = W.hAt ? W.hAt(p.x, -p.z) : 0; if (p.y < gz) { p.y = gz; p.vy *= -0.2; p.vx *= 0.5; p.vz *= 0.5; } }
        pp[i * 3] = p.x; pp[i * 3 + 1] = p.y; pp[i * 3 + 2] = p.z; pc[i * 3] = p.col[0]; pc[i * 3 + 1] = p.col[1]; pc[i * 3 + 2] = p.col[2]; ps[i] = p.size * (p.frame === 0 ? 1 + (1 - p.life / p.max) * 1.8 : 1); pa[i] = Math.min(1, p.life / p.max * 2.5) * (p.frame === 0 ? 0.35 : 1); pf[i] = p.frame; pr[i] = p.rot; alive++; }
      else { pa[i] = 0; ps[i] = 0; } }
    pg.attributes.position.needsUpdate = pg.attributes.color.needsUpdate = pg.attributes.size.needsUpdate = pg.attributes.alpha.needsUpdate = pg.attributes.frame.needsUpdate = pg.attributes.rot.needsUpdate = true;
    pm.uniforms.scale.value = (window.innerHeight * Math.min(2, renderer.getPixelRatio())) / (2 * Math.tan(cam.fov * Math.PI / 360));
    decals.forEach(d => { if (!d.m.visible) return; d.age += dt; if (d.kind === 'ripple') { const s = 0.3 + d.age * 3.2; d.m.scale.set(s, s, 1); d.m.material.opacity = Math.max(0, 0.8 - d.age * 0.55); if (d.age > 1.6) d.m.visible = false; } });
    // green slope flow
    if (W.gridOn && W.flow) { const H = W.hole, f = W.flow, g = H.green, arr = f.geo.attributes.position.array;
      f.pts.forEach((p, i) => { if (p.life <= 0) { let tries = 0; do { p.x = g.c[0] + (Math.random() * 2 - 1) * f.R; p.y = g.c[1] + (Math.random() * 2 - 1) * f.R; } while (G.surfaceAt(H, p.x, p.y) !== 'green' && ++tries < 20); p.life = 1.5 + Math.random() * 2; }
        const gr = G.gradAt(H, p.x, p.y); p.x -= gr[0] * 60 * dt; p.y -= gr[1] * 60 * dt; p.life -= dt; if (G.surfaceAt(H, p.x, p.y) !== 'green') p.life = 0;
        const v = V3(p.x, p.y, G.heightAt(H, p.x, p.y) + 0.04); arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z; });
      f.geo.attributes.position.needsUpdate = true; }
  };
  // ---------------------------------------------------------------- auto quality hooks
  W.setQuality = (q, quiet) => {
    W.q = q; T3.quality(q); if (W.bladeU) W.bladeU.value = q >= 2 ? 0 : 1;
    renderer.shadowMap.enabled = q < 3; sun.castShadow = q < 3;
    if (q >= 1 && sun.shadow.mapSize.x > 512) { sun.shadow.mapSize.set(512, 512); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    if (W.bb) { const g = W.bb.groups; W.bb.mesh.geometry.instanceCount = q >= 3 ? g.frame[0] + Math.round((g.frame[1] - g.frame[0]) * 0.4) : q >= 2 ? g.tuft[0] : W.bb.n; }
    if (W.water) W.water.material.uniforms.hq.value = q >= 2 ? 0 : 1;
  };
  return W;
}
