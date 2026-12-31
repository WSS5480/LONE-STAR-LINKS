// REAL TREES (Dec 31 2026, Steve's picture of another game's pine: "Look at these trees. So real. Ours are not."). Every tree near the camera is a solid one:
// a tapered trunk with bark, forked branches and a few hundred leaf sprays set round them, lit by the hole's sun (bright side, shaded side, light coming
// through the leaves, dark inside). Farther out the photo cut-outs carry on; each tree fades from one to the other in a third of a second, so there is no pop.
// Looks only: the ball still meets the same trunk and crown shapes in golf.js. Leaf art: tools/bake-leaves.js. Shapes, art and code are ours.
import * as THREE from './three.module.min.js';
const rnd = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const V = (x, y, z) => new THREE.Vector3(x, y, z), UPY = V(0, 1, 0);
const TILE = { oak: [0, 0.5], fan: [0.5, 0.5], mesq: [0, 0], pine: [0.5, 0] };

function builder(seed) {
  const r = rnd(seed), P = [], N = [], U = [], C = [], K = [], I = []; let n = 0; const rr = (a, b) => a + (b - a) * r();
  const v = (p, nn, u, w, col, k) => { P.push(p.x, p.y, p.z); N.push(nn.x, nn.y, nn.z); U.push(u, w); C.push(col[0], col[1], col[2]); K.push(k); return n++; };
  // a tapered, slightly bent tube through points [{p, r}]
  const tube = (pts, sides, vRep, col = [1, 1, 1]) => { let len = 0; const base = n; pts.forEach((q, i) => { const a = pts[Math.max(0, i - 1)].p, b = pts[Math.min(pts.length - 1, i + 1)].p, t = b.clone().sub(a).normalize(), s = Math.abs(t.y) > 0.9 ? V(1, 0, 0) : UPY, x = s.clone().cross(t).normalize(), y = t.clone().cross(x); if (i) len += q.p.distanceTo(pts[i - 1].p);
      for (let k = 0; k <= sides; k++) { const a2 = k / sides * Math.PI * 2, d = x.clone().multiplyScalar(Math.cos(a2)).addScaledVector(y, Math.sin(a2)); v(q.p.clone().addScaledVector(d, q.r * (q.flare ? 1 + q.flare * (0.5 + 0.5 * Math.sin(a2 * 5 + 1)) : 1)), d, k / sides * Math.max(1, Math.round(q0(pts) * 5)), len * vRep, col, 0); } });
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < sides; k++) { const a = base + i * (sides + 1) + k, b = a + sides + 1; I.push(a, b, a + 1, a + 1, b, b + 1); } };
  const q0 = pts => Math.max(0.2, pts[0].r);
  // a leaf spray: a square card. cen = crown centre (the light treats the crown as one round mass), ao = how deep inside it sits
  const card = (p, size, tile, cen, ao, tint = [1, 1, 1], dirBias = 0.5) => { const out = p.clone().sub(cen); if (out.lengthSq() < 1e-4) out.set(0, 1, 0); out.normalize(); const f = V(rr(-1, 1), rr(-1, 1), rr(-1, 1)).normalize().lerp(out, dirBias).normalize(), a = rr(0, 6.283), s = Math.abs(f.y) > 0.9 ? V(1, 0, 0) : UPY, x0 = s.clone().cross(f).normalize(), y0 = f.clone().cross(x0), x = x0.clone().multiplyScalar(Math.cos(a)).addScaledVector(y0, Math.sin(a)), y = f.clone().cross(x), T = TILE[tile], h = size / 2, col = tint.map(t => t * ao), fl = r() < 0.5;
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const pp = p.clone().addScaledVector(x, i * h).addScaledVector(y, j * h).addScaledVector(f, -0.13 * size * (i * j > 0 ? 1 : 0)), nn = pp.clone().sub(cen).normalize().lerp(f, 0.22).normalize(); return v(pp, nn, T[0] + ((fl ? -i : i) * 0.492 + 0.5) * 0.5, T[1] + (j * 0.492 + 0.5) * 0.5, col, 1); }); I.push(q[0], q[1], q[2], q[0], q[2], q[3]); };
  // a bent sheet `cols` wide from rows of [point, across -1..1, along 0..1] (palm leaves)
  const strip = (pos, cols, T, col, cen, d) => { const b = n; pos.forEach(([p, i, u]) => { const nn = p.clone().sub(cen).normalize().lerp(UPY, 0.45).normalize(); v(p, nn, T[0] + (i * 0.492 + 0.5) * 0.5, T[1] + (0.008 + u * 0.984) * 0.5, col, 1); }); for (let j = 0; j < pos.length / cols - 1; j++) for (let i = 0; i < cols - 1; i++) { const a = b + j * cols + i; I.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols); } };
  const limb = (a, b, r0, r1, sag, sides, k = 4, pw = 1.5) => { const pts = [], side = V(rr(-1, 1), 0, rr(-1, 1)).multiplyScalar(a.distanceTo(b) * 0.09); for (let i = 0; i <= k; i++) { const u = i / k; pts.push({ p: a.clone().lerp(b, u).addScaledVector(UPY, sag * Math.sin(u * Math.PI)).addScaledVector(side, Math.sin(u * 5)), r: r1 + (r0 - r1) * Math.pow(1 - u, pw) }); } tube(pts, sides, 0.45); return pts; };
  const geo = () => { let w = 0, h = 0; for (let i = 0; i < P.length; i += 3) { h = Math.max(h, P[i + 1]); w = Math.max(w, Math.hypot(P[i], P[i + 2])); } w *= 1.9; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I); return { g, w, h, tris: I.length / 3 }; };
  return { r, rr, tube, card, strip, limb, geo };
}
// a broadleaf tree: h tall, w wide, crown from y0 up. lumps = the big masses of foliage at the ends of the main limbs
function broad(seed, { h, w, y0, trunk, lumps, per, size, tile, stems = 1, top = 1, open = 0 }) {
  const B = builder(seed), { rr, r } = B, R = w / 2, cy = (h + y0) / 2, cen = V(0, y0 + (h - y0) * 0.38, 0), fork = V(rr(-0.2, 0.2), y0 * rr(0.82, 1.0), rr(-0.2, 0.2)), L = [];
  for (let i = 0; i < lumps; i++) { const u = (i + 0.5) / lumps, el = Math.asin(-0.32 + 1.3 * u), a = i * 2.39996 + rr(-0.3, 0.3), k = rr(0.6, 0.74); L.push(V(Math.cos(a) * Math.cos(el) * R * k, cy + Math.sin(el) * (h - y0) / 2 * k * top, Math.sin(a) * Math.cos(el) * R * k)); }
  const roots = []; for (let s = 0; s < stems; s++) { const f = stems === 1 ? fork : V(Math.cos(s * 6.283 / stems + 0.6) * R * 0.3, y0 * 1.02, Math.sin(s * 6.283 / stems + 0.6) * R * 0.3), t0 = V(stems > 1 ? f.x * 0.22 : 0, -0.4, stems > 1 ? f.z * 0.22 : 0), tr = trunk / (stems > 1 ? 1.45 : 1); const pts = [0, 0.09, 0.3, 0.65, 1].map((u, i) => ({ p: t0.clone().lerp(f, u).add(V(Math.sin(u * 4 + s) * trunk * 0.5, 0, Math.cos(u * 5 + s) * trunk * 0.4).multiplyScalar(u)), r: tr * [1.5, 1.14, 1, 0.9, 0.78][i], flare: [0.32, 0.14, 0.04, 0, 0][i] })); B.tube(pts, 9, 0.42); roots.push(pts[4].p); }
  roots.forEach(q => { const tr = trunk / (stems > 1 ? 1.45 : 1) * 0.78; B.limb(q.clone().addScaledVector(UPY, -0.12), stems === 1 ? V(rr(-0.3, 0.3), h * 0.8, rr(-0.3, 0.3)) : V(q.x * 2, h * 0.72, q.z * 2), tr, trunk * 0.09, 0, 9, 7, 0.95); }); // the trunk runs on into the crown
  // 4-5 main limbs leave the trunk at different heights; the rest fork off those, thinner each time
  const tr0 = trunk / (stems > 1 ? 1.45 : 1), nMain = stems > 1 ? 5 : 5, wood = [], order = L.map((c, i) => [c, i]).sort((a, b) => Math.abs(a[0].y - (y0 + (h - y0) * 0.45)) - Math.abs(b[0].y - (y0 + (h - y0) * 0.45)));
  roots.forEach(q => wood.push({ p: q, r: tr0 * 0.7 }, { p: q.clone().lerp(V(q.x * 1.3, h * 0.7, q.z * 1.3), 0.3), r: tr0 * 0.5 }, { p: q.clone().lerp(V(q.x * 1.6, h * 0.75, q.z * 1.6), 0.6), r: tr0 * 0.34 }));
  order.forEach(([c, i], oi) => { let from, r1; if (oi < nMain) { const q = roots[oi % roots.length], dn = stems > 1 ? 0.05 : (oi / nMain) * 0.34; from = q.clone().lerp(V(0, 0, 0), dn).addScaledVector(UPY, 0.1); r1 = tr0 * 0.52; } else { const b = wood.slice().sort((a, b) => (a.p.distanceTo(c) + (a.p.y > c.y ? 1.5 : 0) + a.p.distanceTo(roots[0]) * 0.25) - (b.p.distanceTo(c) + (b.p.y > c.y ? 1.5 : 0) + b.p.distanceTo(roots[0]) * 0.25))[0]; from = b.p.clone(); r1 = b.r * 0.72; }
    const pts = B.limb(from, c, r1, Math.max(0.03, r1 * 0.24), R * 0.06, 7); wood.push({ p: pts[2].p, r: r1 * 0.62 }, { p: pts[3].p, r: r1 * 0.43 });
    const lr = R * rr(0.36, 0.47) * (1 - open * 0.2);
    for (let k = 0; k < 4; k++) { const d = V(rr(-1, 1), rr(-0.4, 1), rr(-1, 1)).normalize(); B.limb(pts[2 + (k & 1)].p, c.clone().addScaledVector(d, lr * 0.75), trunk * 0.12, trunk * 0.035, 0, 4, 2); }
    for (let k = 0; k < per; k++) { const u = (k + 0.5) / per, yy = 1 - 1.75 * u, a = k * 2.39996 + i, q = Math.sqrt(Math.max(0, 1 - yy * yy)), rad = lr * (r() < 0.16 ? rr(0.35, 0.7) : rr(0.82, 1.06)), p = c.clone().add(V(Math.cos(a) * q * rad * 1.08, yy * rad * 0.82, Math.sin(a) * q * rad * 1.08)); if (p.y < y0 * 0.72) p.y = y0 * 0.72 + r() * 0.4;
      const dC = Math.hypot(p.x / R, (p.y - cy) / ((h - y0) / 2), p.z / R), under = Math.min(1, Math.max(0, (yy + 1) * 0.62)); let ao = 0.2 + 0.5 * Math.min(1, Math.pow(dC, 2.2)) + 0.36 * under; const g = rr(0.88, 1.12); B.card(p, size * rr(0.8, 1.22), tile, c.clone().lerp(cen, 0.4), ao, [g * rr(0.95, 1.08), g, g * rr(0.85, 1)], 0.55); } });
  return B.geo(w, h);
}
function fanPalm(seed) { // slim ringed trunk, a round head of fan leaves, a short skirt of dry ones underneath
  const B = builder(seed), { rr, r } = B, h = 12, tr = 0.21, top = V(rr(-0.35, 0.35), 10.4, rr(-0.35, 0.35)), pts = []; for (let i = 0; i <= 14; i++) { const u = i / 14; pts.push({ p: V(top.x * u * u, -0.4 + 10.8 * u, top.z * u * u), r: tr * (1.5 - 0.62 * Math.min(1, u * 5) + (i % 2 ? 0.05 : 0)) }); } B.tube(pts, 9, 0.9, [2.1, 1.95, 1.75]);
  const P2 = (a, el, len, tint, ao, sz) => { const d = V(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)), side = V(-Math.sin(a), 0, Math.cos(a)), b = top.clone().addScaledVector(d, 0.12), T = TILE.fan, rows = 4, W2 = sz / 2; B.fan(b, d, side, len, W2, T, rows, tint.map(t => t * ao), top); };
  B.fan = (b, d, side, len, W2, T, rows, col, cen) => { const g = B; const pos = []; for (let j = 0; j <= rows; j++) { const u = j / rows, c = b.clone().addScaledVector(d, len * u).addScaledVector(UPY, -len * 0.34 * u * u); for (const i of [-1, 0, 1]) pos.push([c.clone().addScaledVector(side, i * W2).addScaledVector(UPY, i ? -W2 * (0.2 + 0.32 * u) : 0), i, u]); } g.strip(pos, 3, T, col, cen, d); };
  for (let i = 0; i < 52; i++) { const u = i / 52, el = 1.5 - 2.15 * Math.pow(u, 0.72) + rr(-0.12, 0.12), a = i * 2.39996 + rr(-0.2, 0.2), g = rr(0.88, 1.12); P2(a, el, rr(1.85, 2.3), [g * 0.86, g * 0.92, g * 0.86], 0.62 + 0.42 * Math.min(1, (el + 0.65) / 1.6), rr(1.8, 2.2)); }
  for (let i = 0; i < 22; i++) { const g = rr(0.7, 1); P2(rr(0, 6.283), rr(-0.3, 1.5), rr(1.05, 1.5), [g * 0.8, g * 0.88, g * 0.7], 0.6, rr(1.2, 1.6)); } // young leaves close to the heart
  for (let i = 0; i < 16; i++) { const g = rr(0.8, 1.1); P2(i * 2.39996, rr(-1.42, -0.85), rr(1.3, 1.75), [1.75 * g, 0.98 * g, 0.72 * g], 0.72, rr(1.2, 1.5)); }
  return B.geo(4.9, h);
}
function pineTree(seed) { // tall southern pine: a long bare trunk, uneven shelves of needles
  const B = builder(seed), { rr, r } = B, h = 25, y0 = 11.5, tr = 0.34, top = V(rr(-0.4, 0.4), h - 0.6, rr(-0.4, 0.4)), at = y => V(top.x * Math.pow(y / h, 2), y, top.z * Math.pow(y / h, 2)), pts = []; for (let i = 0; i <= 10; i++) { const u = i / 10; pts.push({ p: at(-0.4 + (h - 0.2) * u), r: tr * (1.35 - Math.min(1, u * 8) * 0.35) * (1 - 0.86 * u * u), flare: i ? 0 : 0.2 }); } B.tube(pts, 9, 0.42, [1.15, 0.98, 0.88]);
  for (let i = 0; i < 5; i++) { const a = rr(0, 6.283), y = rr(7, y0); B.limb(at(y), at(y).add(V(Math.cos(a) * rr(0.6, 1.4), rr(-0.1, 0.3), Math.sin(a) * rr(0.6, 1.4))), 0.05, 0.012, 0, 4, 2); } // dead stubs
  const n = 36; for (let i = 0; i < n; i++) { const u = i / (n - 1), y = y0 + (h - 1.2 - y0) * u, a = i * 2.39996 + rr(-0.4, 0.4), len = (4.4 * Math.pow(Math.sin(Math.PI * (0.16 + 0.8 * u)), 0.75)) * rr(0.72, 1.12) * (1 - 0.3 * u), b0 = at(y), b1 = b0.clone().add(V(Math.cos(a) * len, len * rr(0.05, 0.4), Math.sin(a) * len)), l = B.limb(b0, b1, 0.1 * (1.25 - u), 0.02, -len * 0.05, 5, 3), cen = at(y - 1.2);
    for (let k = 0; k < 12; k++) { const v = 0.3 + 0.7 * (k + r()) / 12, p = b0.clone().lerp(b1, v).add(V(rr(-0.62, 0.62), rr(-0.12, 0.6), rr(-0.62, 0.62))), g = rr(0.86, 1.14); B.card(p, rr(1.3, 2.0), 'pine', cen, 0.5 + 0.34 * v + 0.2 * r(), [g, g, g], 0.3); } }
  for (let k = 0; k < 10; k++) B.card(at(h - 1.5 + rr(-0.7, 1.1)).add(V(rr(-0.5, 0.5), 0, rr(-0.5, 0.5))), rr(1.2, 1.6), 'pine', at(h - 3), 0.95, [1, 1, 1], 0.3);
  return B.geo(8.8, h);
}
const MODELS = () => ({
  oak: [1, 2].map(s => broad(s * 17, { h: 9.2, w: 11, y0: 2.5, trunk: 0.36, lumps: 14, per: 34, size: 1.62, tile: 'oak' })),
  tall: [4, 5].map(s => broad(s * 23, { h: 14, w: 9.6, y0: 3.6, trunk: 0.27, lumps: 15, per: 34, size: 1.62, tile: 'oak', top: 1.04 })),
  mesq: [6].map(s => broad(s * 29, { h: 6.8, w: 7.8, y0: 1.9, trunk: 0.24, lumps: 12, per: 24, size: 1.35, tile: 'mesq', stems: 3, open: 0.7 })),
  palm: [8].map(s => fanPalm(s * 31)), pine: [10].map(s => pineTree(s * 37)) });
const KIND = { oak: ['oak', 0], oakb: ['oak', 1], maple: ['tall', 0], young: ['tall', 1], poplar: ['tall', 1], mesq: ['mesq', 0], palm: ['palm', 0], pine: ['pine', 0] }; // cut-out name -> solid model (the cut-outs are pictures of these same models: tools/bake-trees.js)
export const is3D = slot => !!KIND[slot];

export function createTrees3D(bbU, SUN3) {
  let M = null, list = [], group = null, mat = null, last = null, q = 0, live = new Set(), lodA = null, busy = false; const MAXN = [70, 36, 0, 0], RAD = [72, 46, 0, 0], T3 = { lod: bbU.lodR };
  const L = new THREE.TextureLoader(), load = (u, rep) => { const t = L.load(u, () => { T3.ready = (T3.ready || 0) + 1; last = null; }); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  function init() { M = MODELS(); const leaves = load('art/trees/leaves.webp'), bark = load('art/trees/treebark.webp', true);
    mat = new THREE.ShaderMaterial({ uniforms: Object.assign({}, bbU, { leaves: { value: leaves }, bark: { value: bark }, sunDir: { value: SUN3 } }), fog: true, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aCol; attribute float aLeaf; attribute vec4 iAt, iSc, iTint;
        uniform float time, seeK, lodR; uniform vec3 wind, seeA, seeB; varying vec2 vUv; varying vec3 vC, vN, vW; varying float vLeaf, vFade, vSee;
        #include <fog_pars_vertex>
        void main(){ float c = cos(iAt.w), s = sin(iAt.w); vec3 p = position * iSc.xyx; p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); vec3 nn = normal / iSc.xyx; vN = normalize(vec3(nn.x * c + nn.z * s, nn.y, -nn.x * s + nn.z * c));
          // the same wind as the cut-outs (whole tree leans and rocks), plus the outer sprays nodding on their own
          float H = iSc.z, h = clamp(p.y / H, 0.0, 1.2), ph = iSc.w, ws = wind.z, gust = 0.55 + 0.45 * sin(time * 0.37 + ph * 0.7) * sin(time * 0.23 + ph * 1.3), hh = h * h * H; vec3 dw = vec3(wind.x, 0.0, wind.y);
          p += dw * hh * (0.0025 * ws + 0.0022 * ws * gust * (0.6 + 0.4 * sin(time * (1.3 + ws * 0.04) + ph))); p.xz += vec2(-dw.z, dw.x) * hh * (0.003 + 0.0008 * ws) * sin(time * (1.7 + ws * 0.05) + ph * 2.1);
          p += aLeaf * h * (0.008 + 0.0028 * ws) * vec3(sin(time * 2.3 + position.x * 2.1 + position.y * 1.7 + ph), sin(time * 2.9 + position.z * 2.3 + ph) * 0.8, cos(time * 2.1 + position.z * 1.9 + position.y + ph));
          vec3 w = iAt.xyz + p; vW = w; vUv = uv; vLeaf = aLeaf; vC = aCol * mix(vec3(1.0), iTint.xyz, aLeaf);
          vFade = iTint.w; vFade = min(vFade, mix(1.0, smoothstep(0.9, 2.4, distance(cameraPosition, w)), aLeaf));
          vSee = 1.0; if (seeK > 0.0) { vec2 sa = seeA.xz, sb = seeB.xz - sa; float su = clamp(dot(iAt.xz - sa, sb) / max(dot(sb, sb), 1e-3), 0.0, 1.0), sd = distance(iAt.xz, sa + sb * su), sr = iSc.x * MODW; vSee = mix(1.0, mix(0.24, 1.0, smoothstep(sr * 0.9, sr * 1.15 + 0.5, sd)), seeK); }
          vec4 mvPosition = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform sampler2D leaves, bark; uniform vec3 sunDir, lit; uniform float seeMS; varying vec2 vUv; varying vec3 vC, vN, vW; varying float vLeaf, vFade, vSee;
        #include <fog_pars_fragment>
        void main(){ float dz = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (dz >= vFade) discard; if (seeMS < 0.5 && vSee < 0.999 && dz >= vSee) discard;
          vec3 V = normalize(cameraPosition - vW), N = normalize(vN), c; float a = 1.0;
          if (vLeaf > 0.5) { vec4 t = texture2D(leaves, vUv); vec3 fn = normalize(cross(dFdx(vW), dFdy(vW))); float edge = smoothstep(0.06, 0.3, abs(dot(fn, V))); // a spray seen edge-on would be a thin line: gone
            a = clamp((t.a * edge - 0.42) / max(fwidth(t.a), 0.02) + 0.5, 0.0, 1.0); if (a < 0.04) discard;
            float nl = dot(N, sunDir), wrap = clamp(nl * 0.68 + 0.32, 0.0, 1.0), thru = pow(clamp(dot(-V, sunDir), 0.0, 1.0), 3.0) * 0.8 * (1.0 - 0.5 * clamp(nl, 0.0, 1.0)), sky = 0.5 + 0.5 * N.y;
            vec3 al = t.rgb * vC; c = al * (vec3(0.3, 0.4, 0.42) * (0.3 + 0.8 * sky) + vec3(1.62, 1.46, 1.05) * wrap * wrap) + al * vec3(0.9, 0.95, 0.25) * thru; }
          else { float nl = dot(N, sunDir); vec3 b = texture2D(bark, vUv).rgb * vC; c = b * (vec3(0.42, 0.46, 0.5) * (0.6 + 0.4 * N.y) + vec3(1.35, 1.22, 1.0) * clamp(nl * 0.8 + 0.2, 0.0, 1.0)); }
          #ifdef BAKE
          { vec3 q = c / 1.12; float lu = dot(q, vec3(0.3, 0.59, 0.11)); q = max(vec3(lu) + (q - lu) / 1.25, 0.0); if (a < 0.5) discard; gl_FragColor = vec4(q, 1.0); }
          #else
          if (seeMS > 0.5) a *= vSee; gl_FragColor = vec4(c * lit, a);
          #include <fog_fragment>
          #include <tonemapping_fragment>
          #endif
          #include <colorspace_fragment>
        }`.replace(/\n {8}/g, '\n') });
    mat.vertexShader = mat.vertexShader.replace('MODW', '5.0'); mat.alphaToCoverage = true; }
  T3.setHole = (trees, holeGroup, lodAttr) => { list = trees; lodA = lodAttr; live = new Set(); busy = false; last = null; if (group && group.parent) group.parent.remove(group); group = null; if (!trees.length) return; if (!M) init();
    group = new THREE.Group(); T3.meshes = {}; const cap = MAXN[0] * 2; Object.keys(M).forEach(k => { if (!trees.some(t => KIND[t.k][0] === k)) return; T3.meshes[k] = M[k].map(m => { const g = new THREE.InstancedBufferGeometry(); g.index = m.g.index; Object.keys(m.g.attributes).forEach(a => g.setAttribute(a, m.g.attributes[a])); [['iAt', 4], ['iSc', 4], ['iTint', 4]].forEach(([n, z]) => { const at = new THREE.InstancedBufferAttribute(new Float32Array(cap * z), z); at.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, at); }); g.instanceCount = 0; const me = new THREE.Mesh(g, mat); me.frustumCulled = false; me.userData = m; group.add(me); return me; }); }); holeGroup.add(group); };
  T3.quality = v => { q = v; last = null; };
  // Dec 31 2026 (Steve: "The trees flicker."): a tree is all solid or all picture. Before, the switch was a band of distance, and in dense woods 15-20 trees
  // stood in that band for good, half and half in dots that crawled when they swayed. Now t.f (0 picture .. 1 solid) runs in time, about a third of a second, and only when a tree changes sides.
  T3.update = (cam, dt) => { if (!group || (T3.ready || 0) < 2) return; const p = cam.position, moved = last ? last.distanceTo(p) : 1e9;
    if (moved > 3) { const N = MAXN[Math.min(3, q)], R = RAD[Math.min(3, q)], near = []; last = p.clone();
      if (N) for (const t of list) { const dx = t.x - p.x, dy = t.y + t.h * 0.5 - p.y, dz = t.z - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) - (t.want ? 5 : 0); /* one that is solid stays solid a little longer */ if (d < R) near.push([d, t]); }
      if (near.length > N) { near.sort((a, b) => a[0] - b[0]); near.length = N; } for (const t of live) t.want = 0; near.forEach(([, t]) => { t.want = 1; live.add(t); }); if (moved > 12) for (const t of live) t.f = t.want; /* a cut to another view: no fade */ busy = true; T3.count = near.length; }
    if (!busy) return; busy = false; const cnt = new Map(), st = Math.min(0.1, dt || 0) * 3.2; Object.values(T3.meshes).forEach(a => a.forEach(m => cnt.set(m, 0))); T3.tris = 0;
    for (const t of live) { const f0 = t.f || 0; t.f = t.want ? Math.min(1, f0 + st) : Math.max(0, f0 - st); if (t.f !== t.want) busy = true; lodA.array[t.i] = t.f; if (t.f <= 0) { if (!t.want) live.delete(t); continue; }
      const m = T3.meshes[KIND[t.k][0]][KIND[t.k][1]], i = cnt.get(m), g = m.geometry.attributes, md = m.userData; if (i >= g.iAt.count) { lodA.array[t.i] = 0; continue; } cnt.set(m, i + 1); T3.tris += md.tris; g.iAt.setXYZW(i, t.x, t.y, t.z, (t.x * 1.7 + t.z * 2.9) % 6.283); g.iSc.setXYZW(i, t.w / md.w, t.h / md.h, t.h, t.ph); g.iTint.setXYZW(i, t.c[0], t.c[1], t.c[2], t.f); }
    lodA.needsUpdate = true; T3.fading = busy; cnt.forEach((n, m) => { m.geometry.instanceCount = n; m.visible = n > 0; ['iAt', 'iSc', 'iTint'].forEach(a => { m.geometry.attributes[a].needsUpdate = true; }); }); };
  return T3;
}

// for tools/bake-trees.js only: a picture of one model, seen from the side or from above, as a PNG data URL (twice the size it will be used at)
export async function bakeCutout(slot, top) { const [k, i] = KIND[slot], m = MODELS()[k][i], uni = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, wind: { value: new THREE.Vector3(1, 0, 0) }, seeA: { value: new THREE.Vector3() }, seeB: { value: new THREE.Vector3() }, seeK: { value: 0 }, seeMS: { value: 0 }, lodR: { value: 1e6 }, lit: { value: new THREE.Color(1, 1, 1) } }]);
  const sun = new THREE.Vector3(-0.55, 0.62, 0.62).normalize(), T = createTrees3D(uni, sun), sc = new THREE.Group(); T.setHole([{ i: 0, k: slot, x: 0, y: 0, z: 0, w: m.w, h: m.h, c: [1, 1, 1], ph: 0 }], sc, { array: [0] }); while ((T.ready || 0) < 2) await new Promise(r => setTimeout(r, 50));
  const W = m.w, Hh = top ? m.w : m.h, sx = Math.round(1536 * W / Math.max(W, Hh)), sy = Math.round(1536 * Hh / Math.max(W, Hh)), R = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true }); R.setSize(sx, sy, false); R.setClearColor(0, 0); R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.NoToneMapping;
  const cam = new THREE.OrthographicCamera(-W / 2, W / 2, top ? W / 2 : m.h, top ? -W / 2 : 0, 1, 400); if (top) { cam.position.set(0, 100, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); } else { cam.position.set(0, 0, 60); } cam.updateMatrixWorld(); uni.lodR.value = 1e6;
  const me = T.meshes[k][i]; me.material.defines = { BAKE: 1 }; me.material.alphaToCoverage = false; me.material.needsUpdate = true; T.update(cam); const a = me.geometry.attributes; a.iAt.setXYZW(0, 0, 0, 0, 0); a.iSc.setXYZW(0, 1, 1, m.h, 0); a.iTint.setXYZW(0, 1, 1, 1, 1); me.geometry.instanceCount = 1; me.visible = true; ['iAt', 'iSc', 'iTint'].forEach(n => { a[n].needsUpdate = true; }); uni.lodR.value = 1e6; const S = new THREE.Scene(); S.add(sc); sc.visible = true; sc.children.forEach(g => { g.visible = true; }); me.material.uniforms.lodR.value = 1e6; R.render(S, cam); return R.domElement.toDataURL('image/png'); }
