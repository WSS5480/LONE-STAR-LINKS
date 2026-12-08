// Lone Star Links — the simple golfer (fallback while art/golfer.bin loads, or if it cannot). One skinned mesh (one draw call): the body is built from smooth lofted parts (tapered
// limbs, torso narrowing to the waist, oval head with jaw/nose/ears/brows/eyes, hair, cap with crown + curved brim, polo
// with collar/placket/flared sleeves, belt + buckle, trousers with crease and cuff, real shoe shapes), each part rigidly
// bound to one bone, coloured by vertex colours, with a cloth-wrinkle normal map and a warm skin rim.
// The rig: arms + club swing about an axis through the shoulders (the swing plane); torso and hips turn about the spine;
// elbows and knees by two-bone IK; keys interpolated with Catmull-Rom so the motion flows through each pose.
// u = swing progress: 0 address, 0.5 top (driven live by the thumb), 0.62 impact, 1 finish. react(): pump / slump / watch.
import * as THREE from './three.module.min.js';

// u, arms angle, wrist hinge, shoulder turn, hip turn, weight shift, rise
const KEYS = [
  [0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.0],
  [0.12, -0.42, -0.10, 0.30, 0.10, -0.02, 0.0],   // takeaway: one piece
  [0.26, -1.05, -0.55, 0.75, 0.28, -0.04, 0.0],   // wrists set
  [0.40, -1.85, -1.30, 1.22, 0.48, -0.05, 0.0],
  [0.50, -2.30, -1.70, 1.48, 0.62, -0.06, 0.02],  // top
  [0.545, -1.95, -1.72, 1.25, 0.20, 0.0, 0.0],    // hips start down first, lag held
  [0.585, -1.10, -1.35, 0.55, -0.30, 0.05, 0.0],
  [0.62, 0.02, 0.00, -0.30, -0.62, 0.08, 0.0],    // impact: hips open, shoulders near square
  [0.70, 1.15, 0.25, -0.90, -0.98, 0.11, 0.12],   // extension
  [0.84, 2.25, 1.05, -1.45, -1.22, 0.13, 0.45],
  [1.00, 2.75, 1.55, -1.68, -1.32, 0.14, 0.8]     // balanced finish facing the target
];
const PUTT = [[0, 0, 0, 0, 0, 0, 0], [0.25, -0.16, 0, 0.06, 0, 0, 0], [0.5, -0.32, 0, 0.12, 0, 0, 0], [0.62, 0.02, 0, 0, 0, 0, 0], [0.8, 0.28, 0, -0.09, 0, 0, 0], [1, 0.4, 0, -0.13, 0, 0, 0]];
function sample(K, u) { // Catmull-Rom through the keys (non-uniform spacing) so the swing never stops dead at a key
  if (u <= K[0][0]) return K[0].slice(1); const n = K.length;
  for (let i = 0; i < n - 1; i++) { const a = K[i], b = K[i + 1]; if (u <= b[0]) {
    const p0 = K[Math.max(0, i - 1)], p3 = K[Math.min(n - 1, i + 2)], h = b[0] - a[0], t = (u - a[0]) / h, t2 = t * t, t3 = t2 * t;
    return a.slice(1).map((v, k) => { const m0 = i > 0 ? (b[k + 1] - p0[k + 1]) / (b[0] - p0[0]) * h * 0.85 : 0, m1 = i < n - 2 ? (p3[k + 1] - v) / (p3[0] - a[0]) * h * 0.85 : 0;
      return (2 * t3 - 3 * t2 + 1) * v + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[k + 1] + (t3 - t2) * m1; }); } }
  return K[n - 1].slice(1);
}
function ik(a, c, l1, l2, pole) {
  const d = c.clone().sub(a), L = Math.min(d.length(), l1 + l2 - 1e-4), dir = d.normalize();
  const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const side = pole.clone().sub(a); side.addScaledVector(dir, -side.dot(dir)).normalize();
  return a.clone().addScaledVector(dir, x).addScaledVector(side, h);
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ geometry builders (bone-local: +Y along the bone, +Z = front)
const COL = { skin: [0.73, 0.5, 0.36], shirt: [1, 1, 1], trim: [0.12, 0.15, 0.2], pants: [0.72, 0.65, 0.5], crease: [0.6, 0.54, 0.41], belt: [0.18, 0.12, 0.08], buckle: [0.75, 0.72, 0.6], shoe: [0.95, 0.94, 0.91], sole: [0.25, 0.22, 0.2], hair: [0.2, 0.13, 0.08], cap: [0.12, 0.15, 0.2], eye: [0.06, 0.05, 0.05], glove: [0.97, 0.97, 0.95], lace: [0.7, 0.7, 0.68], white: [0.98, 0.98, 0.98] };
class Builder {
  constructor() { this.pos = []; this.col = []; this.uv = []; this.bone = []; this.idx = []; this.tags = {}; this.wov = []; this.curW = null; }
  // rings: [y, rx, rz, cx, cz]; capped both ends unless open; color(y, angle, ring) -> key or [r,g,b]
  loft(bone, rings, seg, color, tag, opt) {
    opt = opt || {};
    if (opt.domes) { const r0 = rings[0], r1 = rings[rings.length - 1], pre = [], post = [];
      if (opt.domes !== 'end') for (let k = 3; k >= 1; k--) { const t = k / 4 * Math.PI / 2, rr = Math.min(r0[1], r0[2]) * 0.95; pre.push([r0[0] - Math.sin(t) * rr, r0[1] * Math.cos(t), r0[2] * Math.cos(t), r0[3] || 0, r0[4] || 0]); }
      if (opt.domes !== 'start') for (let k = 1; k <= 3; k++) { const t = k / 4 * Math.PI / 2, rr = Math.min(r1[1], r1[2]) * 0.95; post.push([r1[0] + Math.sin(t) * rr, r1[1] * Math.cos(t), r1[2] * Math.cos(t), r1[3] || 0, r1[4] || 0]); }
      rings = pre.concat(rings, post); }
    const base = this.pos.length / 3, n = rings.length;
    const P = (x, y, z) => opt.swapYZ ? [x, z, y] : [x, y, z];
    for (let i = 0; i < n; i++) { const [y, rx, rz, cx = 0, cz = 0] = rings[i]; this.curW = opt.w ? opt.w(y) : null; for (let j = 0; j <= seg; j++) { const a = j / seg * Math.PI * 2 + Math.PI; /* seam at the back */ this.push(bone, P(cx + Math.sin(a) * rx, y, cz + Math.cos(a) * rz), color(y, a, i), [j / seg, i / (n - 1)]); } }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) { const a = base + i * (seg + 1) + j, b = a + seg + 1; if (opt.swapYZ) this.idx.push(a, a + 1, b, a + 1, b + 1, b); else this.idx.push(a, b, a + 1, a + 1, b, b + 1); }
    if (!opt.open) { const c0 = this.pos.length / 3, r0 = rings[0], r1 = rings[n - 1];
      this.push(bone, P(r0[3] || 0, r0[0], r0[4] || 0), color(r0[0], 0, 0), [0.5, 0]); this.push(bone, P(r1[3] || 0, r1[0], r1[4] || 0), color(r1[0], 0, n - 1), [0.5, 1]);
      for (let j = 0; j < seg; j++) { const a = base + j, b = base + (n - 1) * (seg + 1) + j; if (opt.swapYZ) { this.idx.push(c0, a + 1, a, c0 + 1, b, b + 1); } else { this.idx.push(c0, a, a + 1, c0 + 1, b + 1, b); } } }
    this.curW = null; if (tag) (this.tags[tag] = this.tags[tag] || []).push([base, this.pos.length / 3]);
  }
  tri(a, b, c, out) { const P = this.pos, ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (nx * out[0] + ny * out[1] + nz * out[2] > 0) this.idx.push(a, c, b); else this.idx.push(a, b, c); }
  // tube bent round the local Z axis (a finger wrapped round the grip): centre (cx, cy), bend radius Rr, tube radius r, angles a0..a1, at height z
  arc(bone, cx, cy, Rr, r, a0, a1, z, color, tip) {
    const base = this.pos.length / 3, NA = 7, NS = 8;
    for (let i = 0; i <= NA; i++) { const t = a0 + (a1 - a0) * i / NA, rr = r * (tip && i === NA ? 0.75 : 1), ex = Math.cos(t), ey = Math.sin(t);
      for (let j = 0; j <= NS; j++) { const q = j / NS * Math.PI * 2; this.push(bone, [cx + ex * (Rr + Math.cos(q) * rr), cy + ey * (Rr + Math.cos(q) * rr), z + Math.sin(q) * rr], color, [j / NS, i / NA]); } }
    for (let i = 0; i < NA; i++) for (let j = 0; j < NS; j++) { const a = base + i * (NS + 1) + j, b2 = a + NS + 1, P = this.pos, m = (a + 0) * 3;
      const ox = P[m] - (cx + Math.cos(a0 + (a1 - a0) * i / NA) * Rr), oy = P[m + 1] - (cy + Math.sin(a0 + (a1 - a0) * i / NA) * Rr), oz = P[m + 2] - z; this.tri(a, b2, a + 1, [ox, oy, oz]); this.tri(a + 1, b2, b2 + 1, [ox, oy, oz]); }
    this.ell(bone, [cx + Math.cos(a1) * Rr, cy + Math.sin(a1) * Rr, z], [r * 0.9, r * 0.9, r * 0.9], typeof color === 'string' ? COL[color] : color);
  }
  ell(bone, c, r, color, tag) { const rings = [], seg = 8; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI; rings.push([c[1] - Math.cos(a) * r[1], Math.sin(a) * r[0] + 1e-4, Math.sin(a) * r[2] + 1e-4, c[0], c[2]]); } this.loft(bone, rings, 12, () => color, tag, { open: true }); }
  push(bone, p, c, uv) { this.pos.push(p[0], p[1], p[2]); let k = typeof c === 'string' ? COL[c] : c;
    if (c === 'skin') { const h = Math.sin(p[0] * 91 + p[1] * 57 + p[2] * 133) * 0.5 + 0.5, flush = bone === B.head ? Math.max(0, 1 - Math.hypot(Math.abs(p[0]) - 0.05, p[1] - 0.105, p[2] - 0.08) / 0.04) * 0.08 : 0; k = [k[0] * (0.95 + h * 0.07) + flush, k[1] * (0.95 + h * 0.06) - flush * 0.3, k[2] * (0.95 + h * 0.06) - flush * 0.3]; }
    this.wov.push(this.curW); this.col.push(Math.pow(k[0], 2.2), Math.pow(k[1], 2.2), Math.pow(k[2], 2.2)); this.uv.push(uv[0], uv[1]); this.bone.push(bone); }
  geometry() {
    const n = this.bone.length, P = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const b = this.bone[i], y = this.pos[i * 3 + 1];
      v.set(this.pos[i * 3], y, this.pos[i * 3 + 2]).applyMatrix4(BIND[b]); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z;
      // smooth joints: near the end of a bone, share weight with the next bone; near its start, with the previous one
      let o = 0, w = 0; const J = JOINT[b], Pr = PARENT[b], ov = this.wov[i];
      if (ov) { si[i * 4] = ov[0]; sw[i * 4] = 1 - ov[2]; si[i * 4 + 1] = ov[1]; sw[i * 4 + 1] = ov[2]; continue; }
      if (J && y > J[1] - 0.08) { o = J[0]; w = 0.5 * sstep(J[1] - 0.08, J[1] + 0.04, y); }
      else if (Pr && y < 0.08) { o = Pr[0]; w = 0.5 * (1 - sstep(Pr[1], 0.08, y)); }
      si[i * 4] = b; sw[i * 4] = 1 - w; si[i * 4 + 1] = o; sw[i * 4 + 1] = w;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); const ix = this.idx.slice(); for (let t = 0; t < ix.length; t += 3) { const q = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = q; } g.setIndex(ix); g.computeVertexNormals(); // lofts are wound clockwise: flip to face outward
    g.userData.local = this.pos; return g;
  }
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const B = { pelvis: 0, torso: 1, neck: 2, head: 3, uArmL: 4, fArmL: 5, handL: 6, uArmR: 7, fArmR: 8, handR: 9, thighL: 10, shinL: 11, footL: 12, thighR: 13, shinR: 14, footR: 15 };
// bind pose: standing straight, arms hanging, bone lengths equal to the rig's (so blended joints line up)
const BIND = [], up = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)], down = [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1)], fwd = [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)];
const bm = (basis, x, y, z) => new THREE.Matrix4().makeBasis(basis[0], basis[1], basis[2]).setPosition(x, y, z);
BIND[B.pelvis] = bm(up, 0, 0.93, 0); BIND[B.torso] = bm(up, 0, 1.03, 0); BIND[B.neck] = bm(up, 0, 1.42, 0); BIND[B.head] = bm(up, 0, 1.49, 0);
[[B.uArmL, B.fArmL, B.handL, 0.19], [B.uArmR, B.fArmR, B.handR, -0.19]].forEach(([u, f, h, x]) => { BIND[u] = bm(down, x, 1.4, 0); BIND[f] = bm(down, x, 1.11, 0); BIND[h] = bm(down, x, 0.91, 0); });
[[B.thighL, B.shinL, B.footL, 0.1], [B.thighR, B.shinR, B.footR, -0.1]].forEach(([t, sh, f, x]) => { BIND[t] = bm(down, x, 0.87, 0); BIND[sh] = bm(down, x, 0.42, 0); BIND[f] = bm(fwd, x, 0.02, 0); });
// joint blending: bone -> [next bone, its length]; bone -> [previous bone, start of the blend]
const JOINT = { [B.thighL]: [B.shinL, 0.45], [B.thighR]: [B.shinR, 0.45], [B.uArmL]: [B.fArmL, 0.29], [B.uArmR]: [B.fArmR, 0.29], [B.fArmL]: [B.handL, 0.2], [B.fArmR]: [B.handR, 0.2], [B.pelvis]: [B.torso, 0.1], [B.neck]: [B.head, 0.07] };
const PARENT = { [B.shinL]: [B.thighL, -0.04], [B.shinR]: [B.thighR, -0.04], [B.fArmL]: [B.uArmL, -0.03], [B.fArmR]: [B.uArmR, -0.03], [B.handL]: [B.fArmL, -0.02], [B.handR]: [B.fArmR, -0.02], [B.torso]: [B.pelvis, -0.08] };
function buildBody() {
  const b = new Builder(), C = k => () => k, crease = (y, a) => (Math.abs(Math.sin(a)) < 0.08 && Math.cos(a) > 0 ? 'crease' : 'pants');
  // pelvis: hips + glutes (origin at the pelvis centre, +Y up the spine), belt with buckle
  const trunkCol = y => (y < 0.044 ? 'pants' : y < 0.088 ? 'belt' : 'shirt');
  b.loft(B.pelvis, [[-0.13, 0.115, 0.082, 0, -0.004], [-0.1, 0.146, 0.097, 0, -0.008], [-0.05, 0.157, 0.103, 0, -0.01], [0.0, 0.153, 0.1, 0, -0.006], [0.04, 0.149, 0.099], [0.044, 0.15, 0.1], [0.046, 0.151, 0.101], [0.086, 0.15, 0.1], [0.088, 0.149, 0.1], [0.095, 0.149, 0.101],
    [0.14, 0.152, 0.104, 0, 0.002], [0.19, 0.149, 0.106, 0, 0.004], [0.28, 0.163, 0.115, 0, 0.012], [0.37, 0.176, 0.12, 0, 0.014], [0.44, 0.186, 0.114, 0, 0.006], [0.49, 0.178, 0.1, 0, -0.004], [0.53, 0.145, 0.085, 0, -0.01], [0.56, 0.085, 0.066, 0, -0.012], [0.575, 0.03, 0.03, 0, -0.012]],
    30, trunkCol, 'trunk', { domes: 'start', w: y => [B.pelvis, B.torso, sstep(0.03, 0.26, y)] });
  b.ell(B.pelvis, [0, 0.066, 0.1], [0.026, 0.02, 0.009], COL.buckle);
  b.loft(B.torso, [[0.3, 0.018, 0.006, 0, 0.134], [0.36, 0.018, 0.006, 0, 0.123], [0.42, 0.018, 0.006, 0, 0.098]], 6, C('shirt'), 'shirt');
  [0.32, 0.37, 0.41].forEach(y => b.ell(B.torso, [0, y, 0.138 - (y - 0.3) * 0.33 - (y > 0.36 ? (y - 0.36) * 0.4 : 0)], [0.006, 0.006, 0.004], COL.white));
  b.loft(B.torso, [[0.43, 0.088, 0.074, 0, -0.006], [0.46, 0.08, 0.068, 0, -0.01], [0.49, 0.068, 0.06, 0, -0.014], [0.505, 0.066, 0.058, 0, -0.016], [0.51, 0.064, 0.056, 0, -0.016]], 22, C('shirt'), 'shirt', { open: true });
  // neck
  b.loft(B.neck, [[-0.03, 0.066, 0.06, 0, -0.008], [0.0, 0.056, 0.056, 0, -0.004], [0.04, 0.05, 0.052], [0.08, 0.05, 0.054, 0, 0.004], [0.1, 0.05, 0.056, 0, 0.008]], 16, C('skin'), null, { domes: true });
  // head: oval with jaw, cheeks, crown; nose, ears, eyes, brows, hair; cap with crown + curved brim
  b.loft(B.head, [[0.0, 0.022, 0.025, 0, 0.035], [0.012, 0.04, 0.05, 0, 0.03], [0.035, 0.06, 0.075, 0, 0.018], [0.065, 0.075, 0.09, 0, 0.011], [0.09, 0.083, 0.099, 0, 0.006], [0.12, 0.087, 0.104], [0.16, 0.088, 0.104, 0, -0.004], [0.2, 0.078, 0.094, 0, -0.008], [0.23, 0.05, 0.065, 0, -0.01], [0.245, 0.01, 0.01]], 20, C('skin'));
  b.ell(B.head, [0, 0.151, 0.086], [0.072, 0.014, 0.022], COL.skin);
  b.ell(B.head, [0, 0.12, 0.097], [0.0085, 0.027, 0.013], COL.skin);
  b.ell(B.head, [0, 0.1, 0.104], [0.011, 0.0095, 0.01], COL.skin);
  [-1, 1].forEach(s => { b.ell(B.head, [s * 0.009, 0.097, 0.1], [0.007, 0.005, 0.006], COL.skin); });
  b.ell(B.head, [0, 0.073, 0.099], [0.021, 0.004, 0.006], [0.5, 0.26, 0.22]); b.ell(B.head, [0, 0.066, 0.096], [0.016, 0.004, 0.006], [0.62, 0.36, 0.3]);
  [-1, 1].forEach(s => { b.ell(B.head, [s * 0.086, 0.115, -0.005], [0.012, 0.026, 0.018], COL.skin); b.ell(B.head, [s * 0.034, 0.135, 0.09], [0.0145, 0.0082, 0.006], [0.92, 0.9, 0.86]); b.ell(B.head, [s * 0.034, 0.135, 0.0945], [0.0068, 0.0068, 0.004], [0.22, 0.13, 0.07]); b.ell(B.head, [s * 0.034, 0.135, 0.0975], [0.003, 0.003, 0.002], COL.eye); b.ell(B.head, [s * 0.034, 0.143, 0.093], [0.0145, 0.0028, 0.006], [0.5, 0.3, 0.22]); b.ell(B.head, [s * 0.035, 0.158, 0.1], [0.021, 0.0045, 0.007], COL.hair); });
  b.loft(B.head, [[0.085, 0.082, 0.096, 0, -0.014], [0.12, 0.091, 0.106, 0, -0.012], [0.16, 0.093, 0.108, 0, -0.01], [0.19, 0.088, 0.1, 0, -0.01]], 20, (y, a) => (Math.cos(a) > -0.15 ? 'skin' : 'hair'), null, { open: true });
  b.loft(B.head, [[0.15, 0.09, 0.105, 0, -0.004], [0.16, 0.094, 0.109, 0, -0.002], [0.2, 0.094, 0.108, 0, 0.0], [0.238, 0.083, 0.096, 0, -0.004], [0.262, 0.056, 0.066, 0, -0.008], [0.272, 0.012, 0.012, 0, -0.01]], 22, C('cap'), 'cap');
  b.ell(B.head, [0, 0.273, -0.01], [0.012, 0.006, 0.012], COL.cap, 'cap');
  { const s0 = b.pos.length / 3, nx = 10, nz = 5, T = 0.007, top = [], bot = [];
    const at = (u, v) => { const w = 0.088 * Math.sqrt(1 - 0.4 * v * v); return [u * w, 0.163 - u * u * 0.018 - v * 0.016, 0.098 + v * 0.105 * (1 - u * u * 0.35)]; };
    for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) { const u = i / nx * 2 - 1, v = k / nz, q = at(u, v); top.push(b.pos.length / 3); b.push(B.head, q, 'cap', [i / nx, v]); bot.push(b.pos.length / 3); b.push(B.head, [q[0], q[1] - T, q[2]], [0.2, 0.32, 0.22], [i / nx, v]); }
    const id = (k, i) => k * (nx + 1) + i;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const A = id(k, i), Bq = id(k + 1, i), Cq = id(k, i + 1), D = id(k + 1, i + 1); b.tri(top[A], top[Bq], top[Cq], [0, 1, 0]); b.tri(top[Cq], top[Bq], top[D], [0, 1, 0]); b.tri(bot[A], bot[Bq], bot[Cq], [0, -1, 0]); b.tri(bot[Cq], bot[Bq], bot[D], [0, -1, 0]); }
    const edge = []; for (let i = 0; i <= nx; i++) edge.push(id(nz, i)); for (let k = nz - 1; k >= 0; k--) edge.push(id(k, nx)); for (let k = 0; k <= nz; k++) edge.unshift(id(k, 0));
    for (let e2 = 0; e2 < edge.length - 1; e2++) { const A = edge[e2], Bq = edge[e2 + 1]; if (A === Bq) continue; const pa = b.pos.slice(top[A] * 3, top[A] * 3 + 3), out = [pa[0], 0, pa[2] - 0.05]; b.tri(top[A], bot[A], top[Bq], out); b.tri(top[Bq], bot[A], bot[Bq], out); }
    b.tags.cap.push([s0, b.pos.length / 3]); }
  // arms: upper arm (deltoid -> elbow), sleeve flaring with a trim band, forearm tapering to the wrist, mitten hands
  [['uArmL', 'fArmL', 'handL', 'glove'], ['uArmR', 'fArmR', 'handR', 'skin']].forEach(([u, f, h, hc]) => {
    b.loft(B[u], [[0.0, 0.054, 0.054], [0.06, 0.054, 0.052], [0.16, 0.047, 0.045], [0.26, 0.041, 0.039], [0.29, 0.04, 0.038]], 14, C('skin'), null, { domes: 'start', open: true });
    b.loft(B[u], [[-0.03, 0.066, 0.064], [0.02, 0.065, 0.062], [0.08, 0.061, 0.058], [0.13, 0.06, 0.057], [0.133, 0.06, 0.057], [0.15, 0.06, 0.057]], 18, (y) => (y > 0.131 ? 'trim' : 'shirt'), 'sleeve', { domes: 'start', open: true });
    b.loft(B[f], [[0.0, 0.045, 0.042], [0.08, 0.046, 0.041, 0, 0.003], [0.15, 0.037, 0.031], [0.2, 0.029, 0.025], [0.215, 0.026, 0.023]], 14, C('skin'), null, { open: true });
    const sx = h === 'handL' ? 1 : -1, GY = 0.075, FR = 0.0235;
    b.loft(B[h], [[0.0, 0.021, 0.026], [0.02, 0.022, 0.033], [0.045, 0.021, 0.04, sx * 0.004], [0.06, 0.019, 0.041, sx * 0.008]], 12, C(hc), null, { domes: true });
    [-0.028, -0.009, 0.01, 0.027].forEach((z, i) => b.arc(B[h], 0, GY, FR, i === 3 ? 0.0075 : 0.0088, -Math.PI / 2 - sx * 0.25, -Math.PI / 2 + sx * (Math.PI * 1.25), z, hc, true));
    b.ell(B[h], [-sx * 0.02, GY - 0.006, -0.012], [0.011, 0.014, 0.03], COL[hc]);
  });
  // legs: tapered trousers with a front crease and a cuff break; shoes with heel, toe, sole and laces
  [['thighL', 'shinL', 'footL'], ['thighR', 'shinR', 'footR']].forEach(([t, s, f]) => {
    b.loft(B[t], [[0.0, 0.083, 0.083, 0, 0.0], [0.1, 0.084, 0.084, 0, 0.002], [0.25, 0.077, 0.074], [0.4, 0.068, 0.066, 0, 0.003], [0.45, 0.066, 0.066, 0, 0.002]], 16, crease, null, { domes: 'start', open: true });
    b.loft(B[s], [[0.0, 0.066, 0.066, 0, 0.002], [0.12, 0.066, 0.068, 0, -0.004], [0.26, 0.06, 0.06], [0.33, 0.06, 0.062, 0, 0.004], [0.37, 0.065, 0.069, 0, 0.008]], 16, crease, null, { domes: 'end' });
    // shoe: bone-local +Y forward along the foot, +Z up (loft runs heel -> toe)
    b.loft(B[f], [[-0.085, 0.02, 0.02, 0, -0.035], [-0.075, 0.042, 0.04, 0, -0.03], [-0.03, 0.047, 0.05, 0, -0.025], [0.04, 0.049, 0.045, 0, -0.032], [0.1, 0.048, 0.034, 0, -0.04], [0.15, 0.04, 0.025, 0, -0.045], [0.175, 0.022, 0.015, 0, -0.05]], 16, (y, a) => (Math.cos(a) < -0.55 ? 'sole' : 'shoe'));
    [0.0, 0.03, 0.06].forEach(y => b.ell(B[f], [0, y, 0.014 - y * 0.15], [0.026, 0.004, 0.004], COL.lace));
  });
  return b;
}
export function clothNormal() { // soft wrinkles + weave, tangent-space normal map
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S), h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let i = 0; i < S; i++) h[y * S + i] = Math.sin(i / S * 6.283 * 3 + Math.sin(y / S * 6.283 * 2) * 1.5) * 0.6 + Math.sin(y / S * 6.283 * 5 + i / S * 6.283) * 0.3 + Math.sin(i * 0.9) * Math.sin(y * 0.9) * 0.08;
  for (let y = 0; y < S; y++) for (let i = 0; i < S; i++) { const dx = h[y * S + (i + 1) % S] - h[y * S + (i + S - 1) % S], dy = h[((y + 1) % S) * S + i] - h[((y + S - 1) % S) * S + i], l = Math.hypot(dx, dy, 1), k = (y * S + i) * 4; im.data[k] = (-dx / l * 0.5 + 0.5) * 255; im.data[k + 1] = (-dy / l * 0.5 + 0.5) * 255; im.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; im.data[k + 3] = 255; }
  x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); return t;
}

export class Golfer {
  constructor(T) {
    this.group = new THREE.Group(); this.u = 0; this.putt = false; this.club = '7I'; this.len = 0.95; this.look = 0; this.t = 0; this.idle = 0; this.waggle = 0; this.reactK = 0; this.reactKind = null; this.reactT = 0;
    const bld = buildBody(); this.tags = bld.tags; const geo = bld.geometry(); this.geo = geo;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, normalMap: clothNormal(), normalScale: new THREE.Vector2(0.35, 0.35) });
    mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0); totalEmissiveRadiance += vec3(1.0, 0.62, 0.42) * rimF * 0.16;'); };
    this.bones = []; for (let i = 0; i < 16; i++) this.bones.push(new THREE.Bone());
    const mesh = new THREE.SkinnedMesh(geo, mat); this.bones.forEach((bn, i) => { mesh.add(bn); BIND[i].decompose(bn.position, bn.quaternion, bn.scale); }); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(this.bones)); mesh.castShadow = true; mesh.frustumCulled = false; this.mesh = mesh; this.group.add(mesh);
    // club: shaft + grip + one of three heads
    const add = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = true; this.group.add(o); return o; };
    this.shaft = add(new THREE.CylinderGeometry(0.0085, 0.006, 1, 8), new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.85, roughness: 0.28 })); this.shaft.userData.thin = true; // a 1.7 cm shaft can't hide the ball (capture ball check)
    this.grip = add(new THREE.CylinderGeometry(0.0145, 0.012, 0.27, 10), new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.7 })); this.grip.userData.thin = true;
    this.clubHead = new THREE.Group(); this.group.add(this.clubHead);
    const wood = new THREE.Mesh(new THREE.SphereGeometry(0.062, 18, 12), new THREE.MeshStandardMaterial({ color: 0x1b1d22, metalness: 0.5, roughness: 0.3 })); wood.scale.set(1.0, 0.5, 0.88); wood.position.set(0.02, 0, 0); /* round 12b: driver head at real size (~12 cm across; it was 16 cm and swallowed the ball) */
    const iron = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.052, 0.018), new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 0.9, roughness: 0.22 })); iron.position.set(0.03, 0, 0);
    const putter = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.026, 0.032), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.3 })); putter.position.set(0.04, 0, 0);
    this.heads = { wood, iron, putter }; Object.values(this.heads).forEach(h => { h.castShadow = true; h.userData.thin = true; this.clubHead.add(h); }); // round 12: the head sits at the ball by design; a few cm can't hide it (no ghosting / occlusion for it)
    // soft contact shadow under the feet (the sun's shadow map does the long shadow)
    const cs = document.createElement('canvas'); cs.width = cs.height = 64; const cx = cs.getContext('2d'), gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
    this.contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cs), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); this.contact.rotation.x = -Math.PI / 2; this.contact.renderOrder = 2; this.group.add(this.contact);
    this.pose();
  }
  setColor(c) { // polo in the player's ball colour; cap and trims in a contrasting colour
    const k = new THREE.Color(c), lum = k.r * 0.3 + k.g * 0.59 + k.b * 0.11, acc = new THREE.Color(lum > 0.75 ? 0x1d2733 : 0xf4f2ec), col = this.geo.attributes.color, loc = this.geo.userData.local;
    const paint = (tag, fn) => (this.tags[tag] || []).forEach(([a, b]) => { for (let i = a; i < b; i++) { const cc = fn(i); col.setXYZ(i, cc.r, cc.g, cc.b); } });
    paint('shirt', () => k); paint('cap', () => (lum > 0.75 ? new THREE.Color(0x1d2733).lerp(k, 0.0) : k.clone().multiplyScalar(0.85))); paint('sleeve', i => (loc[i * 3 + 1] > 0.131 ? acc : k)); paint('trunk', i => (loc[i * 3 + 1] >= 0.088 ? k : new THREE.Color().setRGB(...col.array.slice(i * 3, i * 3 + 3))));
    col.needsUpdate = true;
  }
  setClub(id) { this.club = id; const C = window.Golf.CLUB[id]; this.len = C ? C.len : 0.95; this.putt = id === 'PT'; this.heads.wood.visible = /DR|3W|5W/.test(id); this.heads.iron.visible = !this.heads.wood.visible && !this.putt; this.heads.putter.visible = this.putt; }
  place(pos, aim) { this.group.position.copy(pos); this.group.rotation.y = Math.PI - aim; }
  // round 12: stance for the lie. sand = feet worked down into the sand, a wider base, a little more knee flex; dz = how far the ground
  // under the feet sits above (+) or below (-) the ball, so the feet stand on the bowl floor or the slope rather than floating / buried
  setStance(o) { o = o || {}; const n = { sand: !!o.sand, dz: Math.max(-0.25, Math.min(0.25, o.dz || 0)) }; if (this.st && this.st.sand === n.sand && Math.abs(this.st.dz - n.dz) < 1e-4) return; this.st = n; this.pose(); }
  react(kind) { this.reactKind = kind; this.reactK = 0; this.reactT = 0; }
  // idle life at address (breathing, an occasional waggle) and the post-shot reaction, advanced by the app each frame
  update(dt, atAddress) {
    this.t += dt;
    if (atAddress && this.u === 0) { this.idle = Math.sin(this.t * 1.6); this.wagT = (this.wagT || 0) + dt; const w = this.wagT % 5.5; this.waggle = w > 4.4 ? Math.sin((w - 4.4) / 1.1 * Math.PI * 2) * 0.06 : 0; this.pose(); }
    else { this.idle = 0; this.waggle = 0; }
    if (this.reactKind) { this.reactT += dt; const tgt = this.reactT > 0.45 ? 1 : 0; this.reactK += (tgt - this.reactK) * Math.min(1, dt * 5); this.pose(); }
  }
  bone(i, a, yDir, zRef) { // place bone i at a, +Y along yDir, +Z toward zRef (made perpendicular)
    const y = yDir.clone().normalize(), z = zRef.clone().addScaledVector(y, -zRef.dot(y)); if (z.lengthSq() < 1e-6) z.set(0, 0, 1); z.normalize(); const x = new THREE.Vector3().crossVectors(y, z);
    const bn = this.bones[i]; bn.position.copy(a); bn.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  }
  pose() {
    const p = this.putt, k = sample(p ? PUTT : KEYS, this.u); let [th, hg, sh, hp, wz, rise] = k;
    if (this.u === 0) th += this.waggle;
    const reach = p ? 0 : (this.len - 0.95) * 0.55, R = this.reactKind ? this.reactK : 0;
    const F = V(-1, 0, 0); // facing the ball
    const breath = this.idle * 0.004;
    // lower body: athletic knee flex, weight shift, trail heel up in the finish
    const st = this.st || {}, sk = !p && st.sand ? 1 : 0, gz = p ? 0 : (st.dz || 0); // stance for the lie (setStance)
    const pel = p ? V(0.6, 0.95, wz) : V(0.92 + reach, 0.9 + rise * 0.05 - 0.035 * sk + gz * 0.85, wz);
    const ank = (z) => V(p ? 0.47 : 0.8 + reach, 0.075 - 0.04 * sk + gz, z), footL = ank(p ? 0.16 : 0.22 + 0.05 * sk), footR = ank(p ? -0.16 : -0.22 - 0.05 * sk);
    const hipF = F.clone().applyAxisAngle(V(0, 1, 0), hp), hipSide = V(0, 0, 1).applyAxisAngle(V(0, 1, 0), hp);
    const hipL = pel.clone().addScaledVector(hipSide, 0.1).add(V(0, -0.06, 0)), hipR = pel.clone().addScaledVector(hipSide, -0.1).add(V(0, -0.06, 0));
    // spine tilted from the hips toward the ball, straightening into the finish; after a bad shot it slumps
    const slump = this.reactKind === 'slump' ? R : 0;
    const tilt = (p ? 0.8 : 0.6) * (1 - rise * 0.62) + slump * 0.35, spineDir = V(-Math.sin(tilt), Math.cos(tilt), 0).applyAxisAngle(V(0, 1, 0), hp * 0.3).normalize();
    const waist = pel.clone().addScaledVector(spineDir, 0.1), chest = pel.clone().addScaledVector(spineDir, 0.5 + breath);
    const shF = F.clone().applyAxisAngle(spineDir, sh), shSide = V(0, 0, 1).applyAxisAngle(spineDir, sh);
    const shL = chest.clone().addScaledVector(shSide, 0.178).addScaledVector(spineDir, -0.03 - slump * 0.03), shR = chest.clone().addScaledVector(shSide, -0.178).addScaledVector(spineDir, -0.03 - slump * 0.03);
    // swing plane: arms + club rotate about n through the shoulder centre
    const Cc = p ? V(0.22, 1.3, 0) : V(0.6 + reach, 1.38, 0), ball = V(0, 0, 0), n = ball.clone().sub(Cc).cross(V(0, 0, 1)).normalize();
    const hands0 = p ? V(0.27, 0.76, 0.02) : V(0.42 + reach * 0.6, 0.77, 0.05);
    // round 12b: at address the club is soled just behind the ball (face a few mm off it, sole on the turf), so the ball reads as a white
    // dot by the clubface instead of disappearing under the head; it eases back onto the ball by the top / impact
    const wd = !p && this.heads && this.heads.wood.visible, ws = this.u < 0.62 ? 1 - Math.min(1, this.u / 0.45) : 0, aimPt = V(0, (p ? 0.013 : wd ? 0.03 : 0.022) * ws, -(p ? 0.05 : wd ? 0.075 : 0.05) * ws); // woods are soled a little further back, as players do
    let hands = hands0.clone().sub(Cc).applyAxisAngle(n, th).add(Cc), clubDir = aimPt.clone().sub(hands0).normalize().applyAxisAngle(n, th + hg);
    const clubLen = hands0.distanceTo(aimPt);
    let gripL = hands.clone().addScaledVector(clubDir, -0.03), gripR = hands.clone().addScaledVector(clubDir, 0.075);
    // reactions: fist pump (club drops to the lead hand, trail fist up) or slump (club hangs, head down)
    if (R > 0 && this.reactKind !== 'watch') {
      const rest = chest.clone().addScaledVector(shF, 0.22).add(V(0, -0.55, 0.12)), restDir = V(0.15, -1, 0.3).normalize();
      hands = hands.clone().lerp(rest, R); clubDir = clubDir.clone().lerp(restDir, R).normalize(); gripL = hands.clone().addScaledVector(clubDir, -0.03);
      const restR = hands.clone().addScaledVector(clubDir, 0.075);
      if (this.reactKind === 'pump') { const pump = shR.clone().add(V(0.05, 0.28 + Math.sin(this.reactT * 9) * 0.04 * R, -0.05)); gripR = gripR.clone().lerp(pump, R); }
      else gripR = gripR.clone().lerp(restR, R);
    }
    const pole = chest.clone().add(V(0.25, -0.8, 0));
    const elL = ik(shL, gripL, 0.29, 0.27, pole.clone().add(V(0, 0, 0.45))), elR = ik(shR, gripR, 0.29, 0.27, this.reactKind === 'pump' && R > 0.3 ? shR.clone().add(V(0.3, -0.3, -0.6)) : pole.clone().add(V(0, 0, -0.45)));
    const rh = Math.max(0, (this.u - 0.66) / 0.34) * (p ? 0 : 1) * (1 - R * 0.5);
    const fR = footR.clone().add(V(-0.03 * rh, 0.05 * rh, 0.05 * rh));
    const kneeF = hipF.clone().add(V(0, 0.3, 0));
    const knL = ik(hipL, footL, 0.45, 0.4, hipL.clone().addScaledVector(kneeF, 1).add(V(0, 0, 0.12))), knR = ik(hipR, fR, 0.45, 0.4, hipR.clone().addScaledVector(kneeF, 1).add(V(0, 0, -0.12)));
    const neckBase = chest.clone().addScaledVector(spineDir, -0.01), neckTop = neckBase.clone().add(spineDir.clone().multiplyScalar(0.07)).add(V(-0.02 - slump * 0.03, 0.015, 0));
    // bones
    this.bone(B.pelvis, pel, spineDir.clone().lerp(V(0, 1, 0), 0.4).normalize(), hipF);
    this.bone(B.torso, waist, chest.clone().sub(waist), shF);
    this.bone(B.neck, neckBase, neckTop.clone().sub(neckBase), shF);
    // head: eyes on the ball until after impact, then following it down the line
    const look = Math.max(0, Math.min(1, (this.u - 0.66) / 0.2)) * (p ? 0.35 : 1) * (1 - slump);
    const toBall = ball.clone().sub(neckTop).normalize(), toTarget = V(-0.25, 0.15, 1).normalize(), front = toBall.clone().lerp(toTarget, look).add(V(0, -slump * 0.5, 0)).normalize();
    const up = V(0, 1, 0).addScaledVector(front, -0.35).add(spineDir.clone().multiplyScalar(0.4)).normalize();
    this.bone(B.head, neckTop, up, front);
    const armZ = (a, b2, c) => { const z = b2.clone().sub(a.clone().lerp(c, 0.5)); return z.lengthSq() > 1e-5 ? z.negate() : shF.clone(); };
    this.bone(B.uArmL, shL, elL.clone().sub(shL), armZ(shL, elL, gripL)); this.bone(B.fArmL, elL, gripL.clone().sub(elL), armZ(shL, elL, gripL));
    this.bone(B.uArmR, shR, elR.clone().sub(shR), armZ(shR, elR, gripR)); this.bone(B.fArmR, elR, gripR.clone().sub(elR), armZ(shR, elR, gripR));
    // hands: local Y square to the shaft so the fingers (wrapped round local Z) lie round the grip
    const handBone = (i, el, grip, zRef) => { const fa = grip.clone().sub(el).normalize(), cd = clubDir.clone().normalize(); let y = fa.clone().addScaledVector(cd, -fa.dot(cd)); if (y.lengthSq() < 1e-4) y = fa; y.normalize(); this.bone(i, grip.clone().addScaledVector(y, -0.075), y, zRef); };
    handBone(B.handL, elL, gripL, clubDir.clone().negate());
    if (this.reactKind === 'pump' && R > 0.3) this.bone(B.handR, gripR.clone().addScaledVector(gripR.clone().sub(elR).normalize(), -0.075), gripR.clone().sub(elR), shF); else handBone(B.handR, elR, gripR, clubDir.clone().negate());
    this.bone(B.thighL, hipL, knL.clone().sub(hipL), knL.clone().sub(hipL.clone().lerp(footL, 0.5)));
    this.bone(B.shinL, knL, footL.clone().sub(knL), knL.clone().sub(hipL.clone().lerp(footL, 0.5)));
    this.bone(B.thighR, hipR, knR.clone().sub(hipR), knR.clone().sub(hipR.clone().lerp(fR, 0.5)));
    this.bone(B.shinR, knR, fR.clone().sub(knR), knR.clone().sub(hipR.clone().lerp(fR, 0.5)));
    const toeL = F.clone().applyAxisAngle(V(0, 1, 0), 0.25), toeR = F.clone().applyAxisAngle(V(0, 1, 0), -0.25 - rh * 0.6);
    this.bone(B.footL, footL, toeL, V(0, 1, 0));
    this.bone(B.footR, fR, toeR.clone().add(V(0, -rh * 0.9, 0)), V(0, 1, 0).add(toeR.clone().multiplyScalar(rh * 0.9)));
    // club
    const headPos = hands.clone().addScaledVector(clubDir, clubLen), sd = headPos.clone().sub(hands);
    this.shaft.position.copy(hands).addScaledVector(sd, 0.5); this.shaft.quaternion.setFromUnitVectors(V(0, 1, 0), sd.clone().normalize()); this.shaft.scale.set(1, sd.length(), 1);
    this.grip.position.copy(hands).addScaledVector(clubDir, 0.06); this.grip.quaternion.copy(this.shaft.quaternion);
    this.clubHead.position.copy(headPos); this.clubHead.quaternion.copy(this.shaft.quaternion);
    this.contact.position.set(p ? 0.5 : 0.82 + reach, 0.02 + gz - 0.02 * sk, 0); this.contact.scale.set(0.95, 0.75 + 0.15 * sk, 1);
  }
  set(u) { this.u = u; if (u < 0.99 && this.reactKind) { this.reactKind = null; this.reactK = 0; } this.pose(); }
  useSheet() { /* painted-sheet path retired in round 3 (the generated sheet was unusable); the 3D figure is always used */ }
}
