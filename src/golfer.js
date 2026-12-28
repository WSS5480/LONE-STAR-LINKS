// Lone Star Links — the golfer. A realistic adult male body (MakeHuman CC0 mesh: real proportions, face, hands curled into a golf grip,
// polo / slacks / shoes / glove / cap) on a 26-bone skeleton, swinging real motion capture (CMU Graphics Lab subject 64: a full swing and a
// putt, 120 Hz, free for commercial use), retargeted offline by tools/golfer (art/golfer.bin). At run time:
//  - u = swing progress (0 address, 0.5 top driven live by the thumb, 0.62 impact, 1 finish) maps onto the clip's own address / top /
//    impact / finish times; a partial backswing joins the downswing part-way down, blended so nothing jumps;
//  - the club is modelled, not captured: it lies in the swing plane through the ball and the shoulders, angled off the grip by a wrist
//    hinge that sets on the way back, holds its lag and releases into impact, so the head sits on the ball at address and meets it at impact
//    for every club length (the ball spot is solved per club);
//  - both hands are placed on the grip by two-bone arm IK with the fists wrapped round the shaft; feet stay planted on slopes / in sand by leg IK.
// Until art/golfer.bin arrives (or if it can't) the simple golfer in oldgolfer.js stands in, with the same API.
import * as THREE from './three.module.min.js';
import { Golfer as SimpleGolfer } from './oldgolfer.js';
import { Head, loadHead } from './head.js'; // the head: face texture, hair, cap, players' own faces

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TY = { float32: Float32Array, uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array, int16: Int16Array, int8: Int8Array };
const HAND_GAP = 0.095, GAP_MIN = 0.066, BUTT = 0.052, EASE = 1.2; // trail hand's grip centre below the lead hand's (m); grip end above the lead hand's centre (m); a wrist bend that still looks easy (rad)
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

function parse(buf) {
  const dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x464c4f47) throw new Error('not a golfer.bin');
  const hl = dv.getUint32(8, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, hl))), base = 12 + hl, A = {};
  H.arrays.forEach(a => { A[a.name] = new TY[a.type](buf, base + a.offset, a.bytes / TY[a.type].BYTES_PER_ELEMENT); });
  return { H, A };
}
// orthonormal basis as a quaternion: first axis x, second axis close to y
const _m = new THREE.Matrix4();
function basisQ(x, y, out) { const X = x.clone().normalize(), Y = y.clone().addScaledVector(X, -y.dot(X)).normalize(), Z = new THREE.Vector3().crossVectors(X, Y); _m.makeBasis(X, Y, Z); return (out || new THREE.Quaternion()).setFromRotationMatrix(_m); }
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _va = new THREE.Vector3(), _vb = new THREE.Vector3();
function rotBetween(a, b, out) { return (out || new THREE.Quaternion()).setFromUnitVectors(_va.copy(a).normalize(), _vb.copy(b).normalize()); }

// one small tile, two weaves: x,y = pique knit (rows of little dimples, offset), z,w = twill (fine diagonal ribs); slopes stored as colour
function weaveTexture() {
  const S = 128, d = new Uint8Array(S * S * 4), H = (x, y) => { x = (x + S) % S; y = (y + S) % S; const cx = x / 16, row = Math.floor(cx), cy = y / 16 + (row % 2) * 0.5, fx = cx - row - 0.5, fy = cy - Math.floor(cy) - 0.5; return [-Math.exp(-(fx * fx * 9 + fy * fy * 14)), Math.pow(0.5 + 0.5 * Math.sin((x + y) / S * Math.PI * 2 * 11), 0.7) * 0.6]; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const a = H(x + 1, y), b = H(x - 1, y), c = H(x, y + 1), e = H(x, y - 1), k = (y * S + x) * 4, q = (u, v) => Math.max(0, Math.min(255, 127.5 + (v - u) * 230)); d[k] = q(a[0], b[0]); d[k + 1] = q(c[0], e[0]); d[k + 2] = q(a[1], b[1]); d[k + 3] = q(c[1], e[1]); }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

class RealGolfer {
  constructor(D, T) {
    const { H, A } = D; this.H = H; this.A = A;
    this.group = new THREE.Group(); this.body = new THREE.Group(); this.group.add(this.body);
    this.u = 0; this.putt = false; this.club = '7I'; this.len = 0.95; this.t = 0; this.idle = 0; this.waggle = 0; this.reactK = 0; this.reactKind = null; this.reactT = 0; this.down = null; this.st = { sand: false, dz: 0 };
    // ---- skeleton
    const NB = H.bones.length; this.NB = NB; this.par = H.bones.map(b => b.parent); this.ix = {}; H.bones.forEach((b, i) => { this.ix[b.name] = i; });
    this.rest = H.bones.map(b => V(...b.pos)); this.off = H.bones.map((b, i) => b.parent < 0 ? V(...b.pos) : V(...b.pos).sub(this.rest[b.parent]));
    this.bones = H.bones.map(b => { const o = new THREE.Bone(); o.name = b.name; return o; });
    this.bones.forEach((o, i) => { o.position.copy(this.off[i]); if (this.par[i] >= 0) this.bones[this.par[i]].add(o); });
    // ---- body mesh (head, neck, arms, hands; material groups by H.mats) and the clothes: a second skinned mesh on the same bones, one draw call
    const g = new THREE.BufferGeometry(), nv = A.pos.length / 3;
    g.setAttribute('position', new THREE.BufferAttribute(A.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(A.col, 3, true));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(A.sidx, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(A.swt, 4, true));
    if (A.uv) g.setAttribute('uv', new THREE.BufferAttribute(A.uv, 2)); g.setIndex(new THREE.BufferAttribute(A.idx, 1)); g.computeVertexNormals();
    const tone = new Uint8Array(nv); if (A.tone) tone.set(A.tone.subarray(0, nv)); g.setAttribute('tone', new THREE.BufferAttribute(tone, 1, true)); // 1 where the player's skin tone applies
    if (A.heavy && A.slim) { const k = H.cloth ? H.cloth.skinScale : 0, mk = a => { const o = new Float32Array(nv * 3); for (let i = 0; i < Math.min(o.length, a.length); i++) o[i] = a[i] * k; return new THREE.BufferAttribute(o, 3); }; g.morphAttributes.position = [mk(A.heavy), mk(A.slim)]; g.morphTargetsRelative = true; }
    this.skinTone = { value: new THREE.Color(1, 1, 1) };
    const mats = (H.mats || [{ name: 'skin', rough: 0.62 }]).map(m => { const mt = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: m.rough ?? 0.8, metalness: 0, color: m.color || 0xffffff, side: m.side === 2 ? THREE.DoubleSide : THREE.FrontSide }); mt.name = m.name; return mt; });
    (H.groups || [[0, A.idx.length, 0]]).forEach(([s, c, mi]) => g.addGroup(s, c, mi));
    this.mats = mats; const skinMat = mats[0];
    skinMat.onBeforeCompile = sh => { sh.uniforms.uTone = this.skinTone;
      sh.vertexShader = 'attribute float tone; varying float vTone; varying vec3 vRP;\n' + sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n vTone = tone; vRP = position;');
      sh.fragmentShader = `uniform vec3 uTone; varying float vTone; varying vec3 vRP; float skMot = 0.0;
        float skH(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float skN(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(skH(i), skH(i + vec3(1,0,0)), f.x), mix(skH(i + vec3(0,1,0)), skH(i + vec3(1,1,0)), f.x), f.y), mix(mix(skH(i + vec3(0,0,1)), skH(i + vec3(1,0,1)), f.x), mix(skH(i + vec3(0,1,1)), skH(i + vec3(1,1,1)), f.x), f.y), f.z); }
        ` + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(vec3(1.0), uTone, vTone); skMot = (skN(vRP * 70.0 + 9.0) * 0.6 + skN(vRP * 260.0 + 9.0) * 0.4 - 0.5) * vTone; diffuseColor.rgb *= vec3(1.0) + vec3(0.10, 0.24, 0.26) * skMot;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor - vTone * 0.04 + skMot * 0.35, 0.3, 1.0);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0); totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.5, 0.36) * rimF * 0.22 * vTone;'); }; // light through the edges of skin, in the skin's own colour
    const mesh = new THREE.SkinnedMesh(g, mats.length > 1 ? mats : mats[0]); mesh.add(this.bones[0]); const skel = new THREE.Skeleton(this.bones); mesh.bind(skel); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; this.mesh = mesh; this.body.add(mesh);
    if (H.cloth) this.buildCloth(H.cloth, A, skel);
    // ---- club: shaft + grip + one of three heads (head frame: +X toward the golfer = heel side, so the head body sits at -X, out toward the toe; +Y up the shaft, +Z the face normal)
    const add = (geo, mt, parent) => { const o = new THREE.Mesh(geo, mt); o.castShadow = true; o.userData.thin = true; (parent || this.body).add(o); return o; };
    // shaft + grip in one mesh, rebuilt per club length (clubStick): y runs 0 at the head (thin tip) to the butt; the grip is the top 27 cm
    const stick = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.28 });
    stick.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n if (vColor.r < 0.2) { metalnessFactor = 0.0; roughnessFactor = 0.7; }'); };
    this.shaft = add(new THREE.BufferGeometry(), stick); this.grip = new THREE.Object3D(); this.body.add(this.grip); // grip: a marker at the butt
    this.clubHead = new THREE.Group(); this.body.add(this.clubHead); this.headTilt = new THREE.Group(); this.clubHead.add(this.headTilt); // headTilt turns the head by the club's lie so the sole sits flat at address
    const wood = new THREE.Mesh(new THREE.SphereGeometry(0.062, 20, 12), new THREE.MeshStandardMaterial({ color: 0x1b1d22, metalness: 0.5, roughness: 0.3 })); wood.scale.set(0.95, 0.5, 0.82); wood.position.set(-0.055, 0.012, -0.025);
    const iron = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.05, 0.016), new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 0.9, roughness: 0.22 })); iron.position.set(-0.045, 0.006, 0);
    const putter = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.024, 0.03), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.3 })); putter.position.set(-0.05, -0.006, 0);
    this.heads = { wood, iron, putter }; Object.values(this.heads).forEach(h => { h.castShadow = true; h.userData.thin = true; this.headTilt.add(h); });
    // soft contact shadow under the feet
    const cs = document.createElement('canvas'); cs.width = cs.height = 64; const cx = cs.getContext('2d'), gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
    this.contact = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.8), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cs), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); this.contact.rotation.x = -Math.PI / 2; this.contact.renderOrder = 2; this.body.add(this.contact);
    // ---- clips
    this.clips = {}; H.clips.forEach(c => { this.clips[c.name] = { q: A[c.name + '_q'], root: A[c.name + '_root'], n: c.frames, fps: c.fps, ev: c.ev }; });
    // grip axis through each fist: a golf grip runs the shaft diagonally (heel pad -> base of the index finger), not straight across the fist,
    // so the axis is the knuckle line (index -> pinky) tipped back toward the wrist: 40 deg in the lead hand, 25 deg in the trail hand (more in the fingers)
    const mk = (d, th) => { const a = V(...d.a), h = V(...(d.h || [0, 0, 0])), g = d.axis ? a : a.clone().multiplyScalar(Math.cos(th)).addScaledVector(h, -Math.sin(th)).normalize(); return { c: V(...d.c), a: g, n: V(...d.n) }; }; // d.axis: the fingers were wrapped round this exact axis at build time
    this.hand = { L: mk(H.hands.L, 0.7), R: mk(H.hands.R, 0.44) };
    // scratch pose state
    this.Q = Array.from({ length: NB }, () => new THREE.Quaternion()); this.Gq = Array.from({ length: NB }, () => new THREE.Quaternion()); this.P = Array.from({ length: NB }, () => new THREE.Vector3()); this.root = new THREE.Vector3();
    this.Qf = Array.from({ length: NB }, () => new THREE.Quaternion()); this.rootF = new THREE.Vector3(); this.Qr = Array.from({ length: NB }, () => new THREE.Quaternion()); this.rootR = new THREE.Vector3(); // Qr: the captured pose of the current frame, before the arms and legs are re-solved
    this.fits = {}; this.swPrev = {}; this.ikN = {}; this.swNow = {}; this.turn = { L: -0.2, R: 0.6 }; // each hand's turn on the grip from square (rad; + = toward the trail side, a 'stronger' grip)
    this.setClub('7I'); this.pose();
  }
  // ------------------------------------------------------------------ clothes (Dec 27 2026)
  // Draped offline on the game's own poses (tools/golfer/garment.py): the mesh holds the folds of the address, and one morph target per captured
  // swing point holds the change from it (position, normal and shade), so the folds are blended on the GPU; two more widen or slim the build.
  buildCloth(C, A, skel) {
    const n = A.c_pos.length / 3, nm = C.nmorph, K = C.keys.length - 1, g = new THREE.BufferGeometry(), lin = i => { const c = i / 255; return c < 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), Cl = new Float32Array(n * 3), M = new Uint8Array(n * 4), Pt = new Uint8Array(n * 3), si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4), b = new Float32Array(n * 3);
    const oct = (a, o, out, i) => { let x = a[o] / 127, y = a[o + 1] / 127, z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { const t = x; x = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(t)) * (y >= 0 ? 1 : -1); } const l = Math.hypot(x, y, z) || 1; out[i] = x / l; out[i + 1] = y / l; out[i + 2] = z / l; };
    const shade = a => { const t = Math.min(1, Math.max(0, (a / 255 - 0.12) / 0.66)); return 0.36 + 0.64 * t; };
    for (let i = 0; i < n; i++) { const s = shade(A.c_ao0[i]), m = C.pal[A.c_mask[i]]; oct(A.c_nrm0, i * 2, N, i * 3); for (let k = 0; k < 3; k++) { P[i * 3 + k] = C.lo[k] + (C.hi[k] - C.lo[k]) * A.c_pos[i * 3 + k] / 65535; b[i * 3 + k] = lin(C.cpal[A.c_col[i]][k]); Cl[i * 3 + k] = b[i * 3 + k] * s; } for (let k = 0; k < 4; k++) M[i * 4 + k] = m[k]; { const c = C.cpal[A.c_col[i]], y = P[i * 3 + 1]; if (m[2] === 255) Pt[i * 3] = 255; else if (m[1] === 105 && y > 0) Pt[i * 3 + 1] = 255; else if (y < -0.6 && c[0] > 185 && c[1] > 185 && !(c[0] === 214 && c[2] === 212)) Pt[i * 3 + 2] = 255; } /* outfit parts: slacks / belt / shoe uppers */ const w0 = A.c_swt[i * 2], w1 = A.c_swt[i * 2 + 1]; for (let k = 0; k < 3; k++) si[i * 4 + k] = A.c_sidx[i * 3 + k]; sw[i * 4] = w0; sw[i * 4 + 1] = w1; sw[i * 4 + 2] = 255 - w0 - w1; }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(Cl, 3)); g.setAttribute('mask', new THREE.BufferAttribute(M, 4, true)); g.setAttribute('part', new THREE.BufferAttribute(Pt, 3, true));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true)); g.setIndex(new THREE.BufferAttribute(A.c_idx, 1));
    const mp = [], mn = [], mc = [], t = [0, 0, 0];
    for (let k = 0; k < K; k++) { const p = new Float32Array(n * 3), q = new Float32Array(n * 3), c = new Float32Array(n * 3);
      for (let i = 0; i < nm; i++) { oct(A.c_nrm, (k * nm + i) * 2, t, 0); const ds = shade(A.c_ao[k * nm + i]) - shade(A.c_ao0[i]); for (let j = 0; j < 3; j++) { const e = A.c_d[(k * nm + i) * 3 + j] / 127; p[i * 3 + j] = e * Math.abs(e) * C.dscale[k]; q[i * 3 + j] = t[j] - N[i * 3 + j]; c[i * 3 + j] = b[i * 3 + j] * ds; } }
      mp.push(new THREE.BufferAttribute(p, 3)); mn.push(new THREE.BufferAttribute(q, 3)); mc.push(new THREE.BufferAttribute(c, 3)); }
    const zero = new THREE.BufferAttribute(new Float32Array(n * 3), 3); for (const a of [A.c_heavy, A.c_slim]) { const p = new Float32Array(n * 3); for (let i = 0; i < a.length; i++) p[i] = a[i] * C.bscale; mp.push(new THREE.BufferAttribute(p, 3)); mn.push(zero); mc.push(zero); }
    g.morphAttributes = { position: mp, normal: mn, color: mc }; g.morphTargetsRelative = true;
    this.dye = { value: new THREE.Color(1, 1, 1) }; this.fitU = { uDye2: { value: new THREE.Color(1, 1, 1) }, uPat: { value: 0 }, uT1: { value: new THREE.Color(1, 1, 1) }, uT2: { value: new THREE.Color(1, 1, 1) }, uT3: { value: new THREE.Color(1, 1, 1) } }; const weave = weaveTexture(), mt = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, side: THREE.DoubleSide }); mt.name = 'cloth';
    // mask: x = takes the player's colour, y = roughness, z = weave (0 none, 0.5 pique knit, 1 twill), w = metal. The weave is laid on in the rest pose along
    // the axis the cloth faces, so it needs no texture coordinates; far away its mip levels are flat and it vanishes
    mt.onBeforeCompile = sh => { Object.assign(sh.uniforms, this.fitU); sh.uniforms.uDye = this.dye; sh.uniforms.uWeave = { value: weave };
      sh.vertexShader = 'attribute vec4 mask; attribute vec3 part; varying vec4 vMask; varying vec3 vPart; varying vec3 vRP; varying vec3 vRN;\n' + sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n vMask = mask; vPart = part; vRP = position; vRN = normal;');
      sh.fragmentShader = 'uniform vec3 uDye; uniform vec3 uDye2; uniform float uPat; uniform vec3 uT1; uniform vec3 uT2; uniform vec3 uT3; uniform sampler2D uWeave; varying vec4 vMask; varying vec3 vPart; varying vec3 vRP; varying vec3 vRN;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n { vec3 dy = uDye; if (uPat > 0.5) { float aa = max(fwidth(vRP.y), 1e-5), k = uPat < 1.5 ? smoothstep(0.5 - aa * 9.0, 0.5 + aa * 9.0, abs(fract(vRP.y * 18.0) - 0.5) * 2.0) : smoothstep(BAND0 - aa, BAND0 + aa, vRP.y) * (1.0 - smoothstep(BAND1 - aa, BAND1 + aa, vRP.y)); dy = mix(uDye, uDye2, k); }\n diffuseColor.rgb *= mix(vec3(1.0), dy, vMask.x) * mix(vec3(1.0), uT1, vPart.x) * mix(vec3(1.0), uT2, vPart.y) * mix(vec3(1.0), uT3, vPart.z); }'.replace(/BAND0/g, '0.455').replace(/BAND1/g, '0.535'))
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vMask.y;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMask.w;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec3 an = abs(vRN); vec2 wuv = (an.x > an.z ? vRP.zy : vRP.xy) * 64.0; vec4 wv = texture2D(uWeave, wuv) * 2.0 - 1.0; vec2 wn = (vMask.z < 0.75 ? wv.xy : wv.zw) * step(0.25, vMask.z) * 0.26;
            vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); vec2 dux = dFdx(wuv), duy = dFdy(wuv); float dt = dux.x * duy.y - duy.x * dux.y;
            if (abs(dt) > 1e-9) { vec3 Tg = normalize((dpx * duy.y - dpy * dux.y) * sign(dt)), Bg = normalize((dpy * dux.x - dpx * duy.x) * sign(dt)); normal = normalize(normal + Tg * wn.x + Bg * wn.y); } }`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n { float fz = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 4.0); totalEmissiveRadiance += diffuseColor.rgb * fz * 0.10 * step(0.25, vMask.z); }'); }; // the faint fuzz of cloth seen edge-on
    const m = new THREE.SkinnedMesh(g, mt); m.bind(skel, this.mesh.bindMatrix); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; this.cloth = m; this.keys = C.keys; this.body.add(m);
  }
  // how much of each captured swing point's folds shows at swing progress u
  folds(u) {
    if (!this.cloth) return; const w = this.cloth.morphTargetInfluences, K = this.keys, part = this.putt ? 'putt' : 'swing'; for (let i = 0; i < K.length - 1; i++) w[i] = 0;
    const put = (u, s) => { let a = -1, b = -1; K.forEach((k, i) => { if (k[0] !== part) return; if (k[1] <= u + 1e-9) a = i; else if (b < 0) b = i; }); if (b < 0) b = a; const f = a === b ? 0 : sstep(K[a][1], K[b][1], u); if (a > 0) w[a - 1] += s * (1 - f); if (b > 0) w[b - 1] += s * f; };
    const d = this.down; if (d && d.from < 0.45 && u > d.from && u < 0.62) { const s = sstep(d.from, 0.62, u); put(d.from, 1 - s); put(0.62, s); } else put(u, 1); // a short swing turns round before the top: straight from its own folds to impact's
  }
  // skin tone of the player: r, g, b in sRGB 0-1 (as read from a photo). Multiplies the default tone, so elbows, knuckles and tan lines stay
  setSkinTone(r, g, b) { this.skinTone.value.setRGB(r, g, b, THREE.SRGBColorSpace); const d = new THREE.Color().setRGB(198 / 255, 146 / 255, 112 / 255, THREE.SRGBColorSpace), c = this.skinTone.value; c.set(c.r / d.r, c.g / d.g, c.b / d.b); }
  // build: -1 slim, 0 as made, 1 heavy, up to 1.3. Widens torso, belly, seat and limbs with their clothes; hands, feet, head and grip stay
  setBuild(k) { k = Math.max(-1, Math.min(1.3, +k || 0)); this.build = k; const h = Math.max(0, k), s = Math.max(0, -k); if (this.mesh.morphTargetInfluences) { this.mesh.morphTargetInfluences[0] = h; this.mesh.morphTargetInfluences[1] = s; } if (this.cloth) { const w = this.cloth.morphTargetInfluences, n = w.length; w[n - 2] = h; w[n - 1] = s; } }
  clubStick(L) {
    if (Math.abs((this.stickL || 0) - L) < 1e-4) return; this.stickL = L; const S = 10, rings = [[0, 0.0058, 1], [L - 0.27, 0.0078, 1], [L - 0.27, 0.0108, 0], [L - 0.004, 0.0138, 0], [L, 0.0118, 0]], p = [], n = [], c = [], ix = [];
    rings.forEach(([y, r, m]) => { for (let k = 0; k < S; k++) { const a = k / S * Math.PI * 2; p.push(Math.cos(a) * r, y, Math.sin(a) * r); n.push(Math.cos(a), 0, Math.sin(a)); if (m) c.push(0.58, 0.61, 0.65); else c.push(0.0075, 0.0075, 0.0075); } });
    for (let r = 0; r < 4; r++) for (let k = 0; k < S; k++) { if (r === 1) continue; const a = r * S + k, b = r * S + (k + 1) % S; ix.push(a, a + S, b, b, a + S, b + S); } const t = p.length / 3; p.push(0, L, 0); n.push(0, 1, 0); c.push(0.0075, 0.0075, 0.0075); for (let k = 0; k < S; k++) ix.push(4 * S + k, t, 4 * S + (k + 1) % S);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); this.shaft.geometry.dispose(); this.shaft.geometry = g;
  }
  // ------------------------------------------------------------------ API (same as the simple golfer)
  // the player's own outfit (Dec 27 2026, Steve: "Need clothing for each golfer to build their outfits"): {shirt, shirt2, pat 0 plain / 1 stripes / 2 chest band, pants, shoes, belt}, colours r,g,b 0-255; a part left out keeps the standard one (shirt = ball colour)
  setOutfit(f) { this.wear = f && typeof f === 'object' ? f : null; if (!this.fitU) return; const F = this.wear || {}, U = this.fitU, col = (a, ref, out) => { if (!Array.isArray(a)) { out.setRGB(1, 1, 1); return; } const r = new THREE.Color().setRGB(ref[0] / 255, ref[1] / 255, ref[2] / 255, THREE.SRGBColorSpace); out.setRGB(a[0] / 255, a[1] / 255, a[2] / 255, THREE.SRGBColorSpace); out.r /= r.r; out.g /= r.g; out.b /= r.b; };
    col(F.pants, [197, 184, 156], U.uT1.value); col(F.belt, [70, 52, 40], U.uT2.value); col(F.shoes, [240, 240, 236], U.uT3.value); U.uPat.value = F.pat === 1 || F.pat === 2 ? F.pat : 0; if (Array.isArray(F.shirt2)) U.uDye2.value.setRGB(F.shirt2[0] / 255, F.shirt2[1] / 255, F.shirt2[2] / 255, THREE.SRGBColorSpace); else U.uDye2.value.setRGB(1, 1, 1); if (this.ballCol) this.setColor(this.ballCol); }
  setColor(c) {
    this.ballCol = c; const k = new THREE.Color(c), lum = k.r * 0.3 + k.g * 0.59 + k.b * 0.11, own = this.wear && Array.isArray(this.wear.shirt) ? new THREE.Color().setRGB(this.wear.shirt[0] / 255, this.wear.shirt[1] / 255, this.wear.shirt[2] / 255, THREE.SRGBColorSpace) : null;
    if (this.dye) this.dye.value.copy(own || k); this.mats.forEach(m => { if (m.name === 'shirt') m.color.copy(own || k); if (m.name === 'cap') { m.userData.ball = lum > 0.75 ? new THREE.Color(0x1d2733) : k.clone().multiplyScalar(0.85); m.color.copy(m.userData.own || m.userData.ball); } });
  }
  setClub(id) {
    this.club = id; const C = window.Golf && window.Golf.CLUB[id]; this.len = C ? C.len : 0.95; this.putt = id === 'PT';
    this.heads.wood.visible = /DR|3W|5W/.test(id); this.heads.iron.visible = !this.heads.wood.visible && !this.putt; this.heads.putter.visible = this.putt;
    this.cl = this.clips[this.putt ? 'putt' : 'swing']; if (!this.putt) this.fixTop(); this.fit(); this.pose();
  }
  place(pos, aim) { this.group.position.copy(pos); this.group.rotation.y = Math.PI - aim; }
  setStance(o) { o = o || {}; const n = { sand: !!o.sand, dz: Math.max(-0.25, Math.min(0.25, o.dz || 0)) }; if (this.st.sand === n.sand && Math.abs(this.st.dz - n.dz) < 1e-4) return; this.st = n; this.pose(); }
  react(kind) { this.reactKind = kind; this.reactK = 0; this.reactT = 0; }
  useSheet() {}
  startDown() { this.down = { from: Math.min(0.5, this.u) }; this.down.t0 = this.downT0(this.down.from); this.freeze(); }
  // where in the captured downswing to start from a backswing of length fr (0.5 = full). Full swing: the top. Shorter: the point of the downswing
  // where the lead hand is back down at the height it reached going back (Dec 8 2026; a fixed fraction started short swings too high, so the
  // hands rose before they came down)
  downT0(fr) {
    const c = this.cl, e = c.ev; if (this.putt || !c.topFit || fr >= 0.5) return e.top + (1 - fr / 0.5) * 0.55 * (e.imp - e.top);
    const Q0 = this.Q.map(q => q.clone()), r0 = this.root.clone(), hl = this.ix['hand.L'];
    this.sample(this.timeOf(fr), this.Q, this.root); this.fk(); const yb = this.P[hl].y; let bt = e.imp - 0.04;
    for (let t = e.top; t < e.imp - 0.04; t += 0.5 / c.fps) { this.sample(t, this.Q, this.root); this.fk(); if (this.P[hl].y <= yb) { bt = t; break; } }
    this.Q.forEach((q, i) => q.copy(Q0[i])); this.root.copy(r0); this.fk(); return bt;
  }
  set(u) { if (u <= 0 || (this.down && u < this.down.from - 1e-6)) { this.down = null; if (u <= 0) { this.reactKind = null; this.reactK = 0; this.swPrev = {}; } } this.u = u; this.pose(); } // (address: elbow side picked afresh, so every address looks the same)
  update(dt, atAddress) {
    this.t += dt;
    if (atAddress && this.u === 0) { this.idle = Math.sin(this.t * 1.6); this.wagT = (this.wagT || 0) + dt; const w = this.wagT % 5.5; this.waggle = w > 4.4 ? Math.sin((w - 4.4) / 1.1 * Math.PI * 2) : 0; this.pose(); }
    else if (this.idle || this.waggle) { this.idle = 0; this.waggle = 0; this.pose(); }
    if (this.reactKind) { this.reactT += dt; const tgt = this.reactT > 0.45 ? 1 : 0; this.reactK += (tgt - this.reactK) * Math.min(1, dt * 5); this.pose(); }
  }
  // ------------------------------------------------------------------ clip sampling + FK
  timeOf(u) { const e = this.cl.ev; if (u <= 0.5) return lerp(e.addr, e.top, u / 0.5); if (u <= 0.62) return lerp(e.top, e.imp, (u - 0.5) / 0.12); return lerp(e.imp, e.fin, Math.min(1, (u - 0.62) / 0.38)); }
  // Dec 8 2026: a smooth (cubic B-spline) curve through the captured frames instead of straight lines between them. With straight lines the
  // speed changed at every frame and the capture's small noise showed as uneven jerks of the hands and club (Steve: 'glitchy during swing').
  sample(t, Q, root) {
    const c = this.cl, f = Math.max(0, Math.min(c.n - 1.001, t * c.fps)), i = Math.floor(f), k = f - i, NB = this.NB, q = c.q, s = 1 / 32767, r = c.root;
    const k2 = k * k, k3 = k2 * k, W = [(1 - 3 * k + 3 * k2 - k3) / 6, (4 - 6 * k2 + 3 * k3) / 6, (1 + 3 * k + 3 * k2 - 3 * k3) / 6, k3 / 6];
    const fr = [Math.max(0, i - 1), i, Math.min(c.n - 1, i + 1), Math.min(c.n - 1, i + 2)];
    for (let b = 0; b < NB; b++) { const a0 = (i * NB + b) * 4; let x = 0, y = 0, z = 0, w = 0;
      for (let j = 0; j < 4; j++) { const a = (fr[j] * NB + b) * 4, sg = q[a] * q[a0] + q[a + 1] * q[a0 + 1] + q[a + 2] * q[a0 + 2] + q[a + 3] * q[a0 + 3] < 0 ? -W[j] : W[j]; x += q[a] * sg; y += q[a + 1] * sg; z += q[a + 2] * sg; w += q[a + 3] * sg; }
      Q[b].set(x * s, y * s, z * s, w * s).normalize(); }
    let rx = 0, ry = 0, rz = 0; for (let j = 0; j < 4; j++) { rx += r[fr[j] * 3] * W[j]; ry += r[fr[j] * 3 + 1] * W[j]; rz += r[fr[j] * 3 + 2] * W[j]; } root.set(rx, ry, rz);
  }
  fk() { const { Q, Gq, P, par, off } = this; for (let b = 0; b < this.NB; b++) { const p = par[b]; if (p < 0) { Gq[b].copy(Q[b]); P[b].copy(this.root); } else { Gq[b].multiplyQuaternions(Gq[p], Q[b]); P[b].copy(off[b]).applyQuaternion(Gq[p]).add(P[p]); } } }
  setWorldRot(b, q) { const p = this.par[b]; this.Q[b].copy(p < 0 ? q : _qa.copy(this.Gq[p]).invert().multiply(q)); }
  // grip point of the left fist from the clip: the wrist pushed on along the forearm (the captured hand orientations are too noisy to trust)
  gripFromClip(out) { const ix = this.ix, w = this.P[ix['hand.L']], e = this.P[ix['lowerarm.L']]; return out.copy(w).sub(e).normalize().multiplyScalar(0.075).add(w); }
  // ------------------------------------------------------------------ per-club fit: ball spot, swing plane, hinge anchors
  fit() {
    const e = this.cl.ev, ix = this.ix, Lc = (this.len || 0.95) - 0.05, p = this.putt;
    this.sample(e.addr, this.Q, this.root); this.fk(); const Ga = this.gripFromClip(V()), Sa = this.P[ix['upperarm.L']].clone().add(this.P[ix['upperarm.R']]).multiplyScalar(0.5);
    const hy = 0.02, dz = p ? 0.0 : lerp(0.0, 0.07, Math.min(1, Math.max(0, (Lc - 0.82) / 0.3))); // ball a touch ahead of the hands with the longer clubs
    const h = Ga.y - hy, reach = Math.sqrt(Math.max(0.0625, Lc * Lc - h * h - dz * dz));
    const b = V(Ga.x - reach, hy, Ga.z + dz); this.ball = b; this.Lc = Lc;
    const e1 = V(0, 0, 1), e2 = Sa.clone().sub(b); e2.z = 0; e2.normalize(); this.e1 = e1; this.e2 = e2; this.pn = V().crossVectors(e1, e2); this.hub = b.clone().addScaledVector(e2, Sa.clone().sub(b).dot(e2));
    const ang = (G) => { const r = G.clone().sub(this.hub); return Math.atan2(r.dot(e1), -r.dot(e2)); }, dang = d => Math.atan2(d.dot(e1), -d.dot(e2));
    this.ang = ang; this.dang = dang;
    this.aA = ang(Ga); const amp = (G) => p ? (ang(G) - this.aA) * 1.4 : 0; this.amp = amp;
    const da = b.clone().addScaledVector(e1, p ? -0.035 : -0.045).sub(Ga).normalize(); this.oA = da.dot(this.pn); { const sp = b.clone().addScaledVector(e1, p ? -0.035 : -0.045); this.addrShift = da.clone().multiplyScalar(Math.max(0, sp.distanceTo(Ga) - Lc)); const Ga2 = Ga.clone().add(this.addrShift); this.aA = ang(Ga2); this.hA = dang(da) - ang(Ga2); } this.headTilt.rotation.z = Math.PI / 2 - Math.asin(Math.min(1, Math.max(-1, -da.y))); // soled just behind the ball at address; short clubs: the hands slide down the shaft line so the sole reaches the turf; headTilt: the club's lie, so the sole sits flat
    this.sample(e.imp, this.Q, this.root); this.fk(); const Gi = this.radial(this.gripFromClip(V()), 1); const di = b.clone().sub(Gi).normalize(); this.hI = dang(di) - ang(Gi) - amp(Gi); this.oI = di.dot(this.pn);
    { const f = V().addScaledVector(e2, Math.sin(dang(di))).addScaledVector(e1, Math.cos(dang(di))); f.addScaledVector(di, -f.dot(di)).normalize(); const toe = V().crossVectors(di.clone().negate(), f).normalize(); const hm = p ? this.heads.putter : this.heads.wood.visible ? this.heads.wood : this.heads.iron, so = V(hm.position.x, hm.position.y, 0).applyAxisAngle(V(0, 0, 1), this.headTilt.rotation.z); this.sweet = b.clone().addScaledVector(toe, so.x).addScaledVector(di, -so.y).addScaledVector(f, 0.022); }
    this.body.position.set(-this.sweet.x, 0, -this.sweet.z); // the group sits on the ball: the club's sweet spot meets it at impact
    this.sample(e.top, this.Q, this.root); this.fk(); const Gt = this.gripFromClip(V()); this.hT = p ? this.hA : (-1.5 * Math.PI + 0.3) - ang(Gt);
    this.sample(e.fin, this.Q, this.root); this.fk(); const Gf = this.gripFromClip(V()); this.hF = p ? this.hI : (1.5 * Math.PI - 0.35) - ang(Gf);
    // unwrap so the hinge travels the short way between anchors
    const wrap = (a, ref) => { while (a - ref > Math.PI) a -= 2 * Math.PI; while (a - ref < -Math.PI) a += 2 * Math.PI; return a; };
    this.hT = wrap(this.hT, this.hA); this.hI = wrap(this.hI, this.hT); this.hF = wrap(this.hF, this.hI);
    this.rT = 0; this.rF = 0;
    if (!p) { const k = this.club + '|' + this.len, c = this.fits[k]; if (c) { this.rT = c.rT; this.rF = c.rF; this.hT = c.hT; this.hF = c.hF; } else { this.fitRoll(); this.fits[k] = { rT: this.rT, rF: this.rF, hT: this.hT, hF: this.hF }; } } // fitted once per club
  }
  // keep the grip on the sphere of club-length round the ball near impact, so the head meets the ball (weight w)
  radial(G, w) { if (!w) return G; const r = G.clone().sub(this.ball), L = r.length(); return r.multiplyScalar(lerp(1, this.Lc / L, w)).add(this.ball); }
  hinge(t) {
    const e = this.cl.ev, p = this.putt;
    if (p) { if (t <= e.imp) return lerp(this.hA, this.hI, sstep(e.top, e.imp, t)); return this.hI; }
    if (t <= e.addr) return this.hA;
    if (t <= e.top) return lerp(this.hA, this.hT, sstep(0.12, 0.9, (t - e.addr) / (e.top - e.addr)));
    if (t <= e.imp) { const s = (t - e.top) / (e.imp - e.top); return lerp(this.hT, this.hI, Math.pow(s, 3)); } // lag held, then released into the ball
    return lerp(this.hI, this.hF, sstep(0, 1, (t - e.imp) / (e.fin - e.imp)));
  }
  // turn of the club about its shaft: 0 at address and impact; rT at the top and rF at the finish are fitted per club (fitRoll)
  // Dec 8 2026: the capture's 'top' mark sat a third of a second into the downswing: the hands peaked well before it, then sank about
  // 25 cm while the game still called it backswing, so a full backswing rose, sank and hitched before the downswing. The top is moved to
  // where the lead hand is highest (once, the first time the swing clip is used).
  fixTop() {
    const c = this.cl, e = c.ev; if (c.topFit) return; c.topFit = true;
    const Q0 = this.Q.map(q => q.clone()), r0 = this.root.clone(), hl = this.ix['hand.L']; let best = -1e9, bt = e.top;
    for (let t = e.addr + 0.3; t <= e.imp; t += 0.5 / c.fps) { this.sample(t, this.Q, this.root); this.fk(); const y = this.P[hl].y; if (y > best) { best = y; bt = t; } }
    e.top = Math.min(e.top, bt); this.Q.forEach((q, i) => q.copy(Q0[i])); this.root.copy(r0); this.fk();
  }
  rollAt(t) {
    const e = this.cl.ev; if (this.putt || t <= e.addr) return 0;
    if (t <= e.top) return this.rT * sstep(0.12, 0.9, (t - e.addr) / (e.top - e.addr));
    if (t <= e.imp) return this.rT * (1 - sstep(0.15, 1, (t - e.top) / (e.imp - e.top)));
    return this.rF * sstep(0, 1, (t - e.imp) / (e.fin - e.imp));
  }
  // top of the backswing and finish: the club's turn about its shaft (and, at the top, a little less wrist set) is put where both wrists are
  // most at ease, so the hands stay wrapped on the grip instead of straining against it
  fitRoll() {
    const u0 = this.u, dn = this.down, rk = this.reactKind, hT0 = this.hT, hF0 = this.hF, sp0 = Object.assign({}, this.swPrev); this.down = null; this.reactKind = null; this.noFollow = true;
    const cost = () => { this.pose(); return Math.max(this.wr.L, this.wr.R); };
    // full wrist set if the wrists can take it (within EASE); otherwise the least reduction that gets there
    const fit = (u, setR, setH, h0, dir) => { this.u = u; let out = null;
      for (let k = 0; k <= 4; k++) { setH(h0 + dir * 0.15 * k); let best = 1e9, br = 0;
        for (let i = -9; i <= 9; i++) { setR(i * 0.2); const c = cost(); if (c < best) { best = c; br = i * 0.2; } }
        for (const r of [br - 0.1, br + 0.1]) { setR(r); const c = cost(); if (c < best) { best = c; br = r; } }
        if (!out || best < out.c - 1e-6) out = { c: best, r: br, k };
        if (best <= EASE) break; }
      setH(h0 + dir * 0.15 * out.k); setR(out.r); return out; };
    this.fitT = fit(0.5, v => { this.rT = v; }, v => { this.hT = v; }, hT0, 1); this.fitF = fit(1, v => { this.rF = v; }, v => { this.hF = v; }, hF0, -1);
    this.u = u0; this.down = dn; this.reactKind = rk; this.noFollow = false; this.swPrev = sp0;
  }
  lean(t) { const e = this.cl.ev; return t <= e.addr ? this.oA : t >= e.imp ? this.oI : lerp(this.oA, this.oI, sstep(e.addr, e.imp, t)); }
  freeze() { this.Qf.forEach((q, b) => q.copy(this.Qr[b])); this.rootF.copy(this.rootR); this.down.h = this.curH; this.down.r = this.curR; this.down.G = this.curG ? this.curG.clone() : null; this.down.o = this.curO; }
  // ------------------------------------------------------------------ the pose for the current u
  pose() {
    this.ikN = {}; this.swNow = {};
    if (!this.cl) return; const e = this.cl.ev, ix = this.ix, u = this.u, p = this.putt;
    let t, w = 1;
    if (this.down && u > this.down.from) {
      const fr = this.down.from;
      if (u <= 0.62) { const s = (u - fr) / Math.max(1e-3, 0.62 - fr), t0 = this.down.t0 != null ? this.down.t0 : e.top + (1 - fr / 0.5) * 0.55 * (e.imp - e.top); t = lerp(t0, e.imp, s); w = sstep(0, 0.35, s); }
      else t = this.timeOf(u);
    } else t = this.timeOf(u);
    this.sample(t, this.Q, this.root);
    if (w < 1) { for (let b = 0; b < this.NB; b++) { _qa.copy(this.Qf[b]).slerp(this.Q[b], w); this.Q[b].copy(_qa); } this.root.lerpVectors(this.rootF, this.root, w); } // (slerpQuaternions(a, this, w) would overwrite its own second input: the body stayed frozen, then snapped)
    for (let b = 0; b < this.NB; b++) this.Qr[b].copy(this.Q[b]); this.rootR.copy(this.root); // what a downswing started now blends from: the captured pose, not the re-solved arms (the grip point is read off the captured hands)
    // breathing at address
    if (this.idle) { this.Q[ix['spine02']].multiply(_qa.setFromAxisAngle(V(1, 0, 0), this.idle * 0.012)); }
    // stance: knees for sand, the ground under the feet above/below the ball
    const st = this.st, sk = !p && st.sand ? 0.035 : 0, gz = p ? 0 : st.dz;
    this.fk();
    const ank = { L: this.P[ix['foot.L']].clone(), R: this.P[ix['foot.R']].clone() };
    if (sk || gz) { this.root.y += gz * 0.92 - sk; this.fk(); ank.L.y += gz - sk; ank.R.y += gz - sk; this.legIK('L', ank.L); this.legIK('R', ank.R); this.fk(); }
    // reactions: slump (head and chest drop) on top of the finish
    const R = this.reactKind ? this.reactK : 0;
    if (R && this.reactKind === 'slump') { this.Q[ix['spine01']].multiply(_qa.setFromAxisAngle(V(0, 0, 1), 0.22 * R)); this.Q[ix['head']].multiply(_qa.setFromAxisAngle(V(0, 0, 1), 0.3 * R)); this.fk(); }
    // ---- the club
    let G = this.gripFromClip(V()); if (this.addrShift) G.addScaledVector(this.addrShift, p ? 1 : 1 - sstep(0, 0.25, u));
    const wImp = p ? Math.max(0, 1 - Math.abs(t - e.imp) / 0.35) : Math.max(0, 1 - Math.abs(t - e.imp) / 0.14); G = this.radial(G, sstep(0, 1, wImp) * w); // (w: blended in from the frozen pose at the start of a downswing, or a short swing's first frame jumped)
    let h = this.hinge(t) + (this.waggle ? this.waggle * 0.16 : 0); if (w < 1 && this.down && this.down.h != null) h = lerp(this.down.h, h, w);
    this.curH = h; this.curG = G; // (the frozen hinge is kept without the putting extra below, or a putt's downswing would start by adding it twice)
    h += this.amp(G); // putting: the stroke a little longer than the hands alone give
    let phi = this.ang(G) + h; if (R && this.reactKind !== 'watch') phi = lerp(phi, Math.PI * 0.15, R);
    let o = this.lean(t); if (w < 1 && this.down && this.down.o != null) o = lerp(this.down.o, o, w); this.curO = o; const ip = V().addScaledVector(this.e2, -Math.cos(phi)).addScaledVector(this.e1, Math.sin(phi)); const d = ip.multiplyScalar(Math.sqrt(1 - o * o)).addScaledVector(this.pn, o).normalize();
    const tg = V().addScaledVector(this.e2, Math.sin(phi)).addScaledVector(this.e1, Math.cos(phi)); const f = tg.addScaledVector(d, -tg.dot(d)).normalize();
    // the club turns about its own shaft through the swing (the forearms rotate): none at address or impact, where the face is square to the ball
    let rl = this.rollAt(t); if (w < 1 && this.down && this.down.r != null) rl = lerp(this.down.r, rl, w);
    this.curR = rl; if (rl) f.applyAxisAngle(d, rl);
    // ---- hands on the grip. Each fist was closed round its own grip line at build time (fingers wrapped, thumb down the shaft); here that
    // line is laid up the shaft, the lead (left, gloved) hand at the butt and the trail hand below it. A normal golf grip: the back of the lead
    // hand and the trail palm face the target, both hands turned a little to the trail side ("two knuckles showing").
    const hL = this.hand.L, hR = this.hand.R, mD = d.clone().negate(), GR = G.clone().addScaledVector(d, HAND_GAP);
    const palm = (side) => { const r = this.turn[side], t = f.clone().multiplyScalar(-Math.cos(r)).addScaledVector(V().crossVectors(mD, f), Math.sin(r)).normalize(); return side === 'L' ? t : t.negate(); };
    // the lead hand on the club line; the club is in that hand, so it then goes where the hand really is (a wrist at its limit turns it, an
    // arm at full stretch holds it back)
    const lead = () => {
      let qL = basisQ(mD, palm('L')).multiply(basisQ(hL.a, hL.n).invert());
      const qLa = this.armIK('L', G.clone().sub(hL.c.clone().applyQuaternion(qL)), qL); if (this.noFollow) return;
      if (qLa !== qL) { const dq = qLa.clone().multiply(qL.clone().invert()); d.applyQuaternion(dq).normalize(); f.applyQuaternion(dq); f.addScaledVector(d, -f.dot(d)).normalize(); mD.copy(d).negate(); qL = qLa; }
      this.fk(); G.copy(this.P[ix['hand.L']]).add(_va.copy(hL.c).applyQuaternion(qL));
    };
    // the trail hand just below it; if that arm cannot stretch that far the hand slides up to overlap the lead hand's fingers (an overlapping grip)
    const trail = (tight) => {
      const qR = basisQ(mD, palm('R')).multiply(basisQ(hR.a, hR.n).invert()), cR = hR.c.clone().applyQuaternion(qR); this.fk();
      const S = this.P[ix['upperarm.R']].clone(), rho = (this.off[ix['lowerarm.R']].length() + this.P[ix['hand.R']].distanceTo(this.P[ix['lowerarm.R']])) * 0.997;
      const p0 = G.clone().sub(cR).sub(S), bq = p0.dot(d), disc = bq * bq - p0.lengthSq() + rho * rho, far = disc > 0 ? -bq + Math.sqrt(disc) : -bq;
      this.gap = tight ? GAP_MIN : Math.max(GAP_MIN, Math.min(HAND_GAP, far)); GR.copy(G).addScaledVector(d, this.gap); return { qR, tR: GR.clone().sub(cR), S, rho };
    };
    const pump = R && this.reactKind === 'pump', kT = u > 0.62 && !this.noFollow && !pump ? sstep(0.62, 0.7, u) : 0;
    lead(); let T = trail();
    if (kT > 0 && T.tR.distanceTo(T.S) > T.rho) { // after the ball has gone: where the trail arm still cannot reach, the club swings round the lead hand to where both hands can hold it
      const v = T.tR.clone().sub(G), sv = T.S.clone().sub(G), rt = v.length(), Ds = sv.length();
      const cx = (rt * rt + Ds * Ds - T.rho * T.rho) / (2 * rt * Ds), cs = cx > 0.95 ? 0.95 + 0.05 * Math.tanh((cx - 0.95) / 0.05) : Math.max(-1, cx); // a soft limit: with a hard one the club whipped round in the last 2% of the finish
      const ang = (v.angleTo(sv) - Math.acos(cs)) * kT;
      if (ang > 1e-4) { const dq = new THREE.Quaternion().setFromAxisAngle(V().crossVectors(v, sv).normalize(), ang); d.applyQuaternion(dq).normalize(); f.applyQuaternion(dq); f.addScaledVector(d, -f.dot(d)).normalize(); mD.copy(d).negate(); lead(); T = trail(true); }
    }
    if (!pump) { this.reach('R', T.tR); this.armIK('R', T.tR, T.qR); this.missR = this.P[ix['hand.R']].distanceTo(T.tR); }
    else { this.fk(); const sh = this.P[ix['upperarm.R']]; this.armIK('R', sh.clone().add(V(-0.08, 0.3 + Math.sin(this.reactT * 9) * 0.035 * R, -0.04)).lerp(GR, 1 - R), basisQ(V(0, 1, 0), V(-1, 0, 0)).multiply(basisQ(hR.a, hR.n).invert())); }
    // ---- write the bones, place the club
    this.Q.forEach((q, b) => this.bones[b].quaternion.copy(q)); this.bones[0].position.copy(this.root);
    const butt = G.clone().addScaledVector(d, -BUTT), head = G.clone().addScaledVector(d, this.Lc);
    this.shaft.position.copy(head); this.shaft.quaternion.setFromUnitVectors(V(0, 1, 0), mD); this.clubStick(head.distanceTo(butt));
    this.grip.position.copy(butt); this.grip.quaternion.setFromUnitVectors(V(0, -1, 0), d);
    const toe = V().crossVectors(mD, f).normalize(); _m.makeBasis(toe, mD, f); this.clubHead.position.copy(head); this.clubHead.quaternion.setFromRotationMatrix(_m);
    this.folds(u);
    this.fk(); const mid = this.P[ix['foot.L']].clone().add(this.P[ix['foot.R']]).multiplyScalar(0.5); this.contact.position.set(mid.x, 0.006 + gz - sk, mid.z);
    this.headPos = head; if (this.noFollow) return; // (fitting: only the wrist angles are read)
    this.mesh.updateMatrixWorld(true); this.mesh.skeleton.update(); // bone matrices current even on frames that aren't rendered (raycasts, captures)
  }
  // does the ray (world space) pass through the golfer's body? one box per bone, fitted at load to the vertices that bone carries,
  // posed with the bone (26 slab tests: cheap enough for every frame); padded so the ghost fades in just before he covers the ball
  occludes(o, dir, far, margin = 0.1) {
    if (!this.boxes) { const A = this.A, n = A.pos.length / 3; this.boxes = this.rest.map(() => [V(1e9, 1e9, 1e9), V(-1e9, -1e9, -1e9)]);
      for (let i = 0; i < n; i++) { const b = A.sidx[i * 4], r = this.rest[b], bx = this.boxes[b]; _va.set(A.pos[i * 3] - r.x, A.pos[i * 3 + 1] - r.y, A.pos[i * 3 + 2] - r.z); bx[0].min(_va); bx[1].max(_va); }
      if (this.cloth) { const p = this.cloth.geometry.attributes.position.array; for (let i = 0; i < p.length / 3; i++) { const b = A.c_sidx[i * 3], r = this.rest[b], bx = this.boxes[b]; _va.set(p[i * 3] - r.x, p[i * 3 + 1] - r.y, p[i * 3 + 2] - r.z); bx[0].min(_va); bx[1].max(_va); } }
      this.boxes.forEach(bx => { if (bx[0].x < 1e8) { bx[0].subScalar(0.01); bx[1].addScalar(0.01); } }); }
    this.mesh.updateMatrixWorld(); const inv = _m.copy(this.mesh.matrixWorld).invert(), O = o.clone().applyMatrix4(inv), D = dir.clone().transformDirection(inv), qi = new THREE.Quaternion();
    for (let b = 0; b < this.NB; b++) { const bx = this.boxes[b]; if (bx[0].x > 1e8) continue;
      qi.copy(this.Gq[b]).invert(); const lo = O.clone().sub(this.P[b]).applyQuaternion(qi), ld = D.clone().applyQuaternion(qi); let t0 = 0.05, t1 = far - 0.05, ok = true;
      for (const k of ['x', 'y', 'z']) { if (Math.abs(ld[k]) < 1e-9) { if (lo[k] < bx[0][k] - margin || lo[k] > bx[1][k] + margin) { ok = false; break; } continue; }
        let a = (bx[0][k] - margin - lo[k]) / ld[k], c = (bx[1][k] + margin - lo[k]) / ld[k]; if (a > c) { const x = a; a = c; c = x; } t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) { ok = false; break; } }
      if (ok) return true; }
    return false;
  }
  gripAt(t) { const Q = this.Q.map(q => q.clone()), r = this.root.clone(); this.sample(t, this.Q, this.root); this.fk(); const G = this.gripFromClip(V()); this.Q.forEach((q, b) => q.copy(Q[b])); this.root.copy(r); this.fk(); return G; }
  // ------------------------------------------------------------------ two-bone IK (arms carry the hand's world rotation; twist bone takes half the forearm roll)
  twoBone(u, l, end, tgt, elbowHint, k, key) {
    this.fk(); const P = this.P, S = P[u], E = P[l], Hn = P[end], l1 = this.off[l].length(), l2 = Hn.distanceTo(E);
    const d = tgt.clone().sub(S), dl = Math.min(Math.max(d.length(), 1e-4), (l1 + l2) * 0.999), dn = d.clone().normalize();
    const a = Math.min(1, Math.max(-1, (l1 * l1 + dl * dl - l2 * l2) / (2 * l1 * dl))); const pole = E.clone().sub(S); pole.addScaledVector(dn, -pole.dot(dn)); if (pole.lengthSq() < 1e-8) pole.set(0, 0, 1); pole.normalize();
    if (elbowHint && k > 0) { const ph = elbowHint.clone().sub(S); ph.addScaledVector(dn, -ph.dot(dn)); if (ph.lengthSq() > 1e-8) { ph.normalize(); let sw = Math.atan2(dn.dot(V().crossVectors(pole, ph)), pole.dot(ph));
        // Dec 8 2026: the hint is often nearly opposite the elbow's natural side, where this angle wraps from -180 to +180 deg and the elbow
        // flipped across in one frame (Steve: 'glitchy during swing at times'). Keep it on the branch it was on last frame instead.
        if (key) { const pv = this.swPrev[key] != null ? this.swPrev[key] : this.swNow[key[0]]; if (pv != null) { while (sw - pv > Math.PI) sw -= 2 * Math.PI; while (sw - pv < -Math.PI) sw += 2 * Math.PI; } this.swPrev[key] = sw; this.swNow[key[0]] = sw; }
        pole.applyAxisAngle(dn, Math.max(-1.1, Math.min(1.1, sw * k))); } } // swivel the elbow toward the hint (at most ~63 deg)
    const E2 = S.clone().addScaledVector(dn, l1 * a).addScaledVector(pole, l1 * Math.sqrt(1 - a * a)), H2 = S.clone().addScaledVector(dn, dl);
    const Gu = this.Gq[u].clone(), Gu2 = rotBetween(E.clone().sub(S), E2.clone().sub(S)).multiply(Gu); this.setWorldRot(u, Gu2); this.fk();
    const Ec = this.P[l], Hc = this.P[end]; const Gl2 = rotBetween(Hc.clone().sub(Ec), H2.clone().sub(Ec)).multiply(this.Gq[l].clone()); this.setWorldRot(l, Gl2); this.fk();
  }
  // Dec 8 2026: with a short club the trail arm could not stretch to the grip and the hand hung 2-3 cm off it (Steve: 'hand is still off').
  // A golfer drops the trail shoulder down and in at address: the collarbone turns the shoulder toward the grip by what the arm lacks (up to ~0.35 rad).
  reach(s, tgt) {
    const ix = this.ix, c = ix['clavicle.' + s], u = ix['upperarm.' + s], l = ix['lowerarm.' + s], h = ix['hand.' + s]; this.fk();
    const S = this.P[u], C = this.P[c], rho = (this.off[l].length() + this.P[h].distanceTo(this.P[l])) * 0.997, lack = tgt.distanceTo(S) - rho;
    if (lack <= 0) return;
    const v = S.clone().sub(C), v2 = S.clone().addScaledVector(tgt.clone().sub(S).normalize(), lack).sub(C).setLength(v.length());
    const q = rotBetween(v, v2), a = 2 * Math.acos(Math.min(1, Math.abs(q.w))); if (a > 0.35) q.identity().slerp(rotBetween(v, v2), 0.35 / a);
    this.setWorldRot(c, q.multiply(this.Gq[c].clone())); this.fk();
  }
  armIK(s, wrist, qHand) {
    const ix = this.ix, u = ix['upperarm.' + s], l = ix['lowerarm.' + s], tw = ix['twist.' + s], h = ix['hand.' + s], key = s + (this.ikN[s] = (this.ikN[s] || 0) + 1); // each solve of this arm in a pose keeps its own elbow side
    this.Q[tw].identity(); // solved with the forearm untwisted, so the wrist lands exactly on its spot (the twist set below turns about the wrist's own axis)
    this.twoBone(u, l, h, wrist);
    // hand: world rotation qHand; the twist bone takes half the roll about the forearm axis
    let Gl = this.Gq[l], rel = Gl.clone().invert().multiply(qHand); const ax = this.off[h].clone().normalize();
    { // a wrist that would have to bend hard: swivel the elbow so the forearm lines up with the hand instead (the arms follow the club)
      const pr0 = V(rel.x, rel.y, rel.z), pj0 = ax.clone().multiplyScalar(pr0.dot(ax)), tw0 = new THREE.Quaternion(pj0.x, pj0.y, pj0.z, rel.w).normalize(), sw0 = rel.clone().multiply(tw0.invert()), sa0 = 2 * Math.acos(Math.min(1, Math.abs(sw0.w)));
      if (sa0 <= 0.9) this.swPrev[key] = null; // no swivel now, so the side is picked afresh next time (where the swivel starts from zero)
      if (sa0 > 0.9) { const D = ax.clone().applyQuaternion(qHand), l2 = this.P[h].distanceTo(this.P[l]); this.twoBone(u, l, h, wrist, wrist.clone().addScaledVector(D, -l2), Math.min(1, (sa0 - 0.9) / 0.6), key); Gl = this.Gq[l]; rel = Gl.clone().invert().multiply(qHand); }
    }
    const pr = V(rel.x, rel.y, rel.z), pj = ax.clone().multiplyScalar(pr.dot(ax)), twist = new THREE.Quaternion(pj.x, pj.y, pj.z, rel.w).normalize();
    // a wrist bends ~70 deg at most: beyond that the hand stays at the limit (the fist sits a touch off the shaft rather than snapping the wrist)
    const sw = rel.clone().multiply(twist.clone().invert()), sa = 2 * Math.acos(Math.min(1, Math.abs(sw.w))), lim = 1.45;
    (this.wr || (this.wr = {}))[s] = sa; const l0 = 1.2; // a soft limit from 1.2 rad up toward 1.45 (a hard one made the club flick as a wrist came off it)
    if (sa > l0) { const sl = l0 + (lim - l0) * Math.tanh((sa - l0) / (lim - l0)); sw.slerp(new THREE.Quaternion(), 1 - sl / sa); qHand = Gl.clone().multiply(sw).multiply(twist); }
    const half = new THREE.Quaternion().slerp(twist, 0.65); this.Q[tw].copy(half); this.fk(); this.setWorldRot(h, qHand); return qHand; // most of the roll in the forearm, less at the wrist
  }
  legIK(s, ankle) { const ix = this.ix, f = ix['foot.' + s], keep = this.Gq[f].clone(); this.twoBone(ix['upperleg.' + s], ix['lowerleg.' + s], f, ankle); this.setWorldRot(f, keep); }
}

// ------------------------------------------------------------------ public wrapper: simple golfer until the real one has loaded
export class Golfer {
  constructor(T) {
    this.group = new THREE.Group(); this.T = T; this.impl = new SimpleGolfer(T); this.group.add(this.impl.group); this.state = { color: '#ffffff', club: '7I', pos: null, aim: 0, u: 0, stance: null };
    const head = loadHead().catch(e => { console.warn('head.bin unavailable, plain head stays', e); return null; });
    this.ready = fetch('art/golfer.bin').then(r => { if (!r.ok) throw new Error('golfer.bin ' + r.status); return r.arrayBuffer(); }).then(buf => head.then(hd => {
      const real = new RealGolfer(parse(buf), T), s = this.state; real.setColor(s.color); if (s.tone) real.setSkinTone(...s.tone); if (s.build) real.setBuild(s.build); if (s.fit) real.setOutfit(s.fit); real.setClub(s.club); if (s.stance) real.setStance(s.stance); real.set(s.u);
      if (hd) try { this.head = new Head(real, hd.D, hd.tex); if (s.look) this.setLook(s.look); } catch (e) { console.warn('new head failed', e); }
      this.group.remove(this.impl.group); this.impl = real; this.group.add(real.group); real.group.position.set(0, 0, 0); this.real = true;
      if (s.pos) this.place(s.pos, s.aim); if (this.onSwap) this.onSwap(); console.log('realistic golfer in use');
    })).catch(e => console.warn('golfer.bin unavailable, simple golfer stays', e));
  }
  get u() { return this.impl.u; } get reactKind() { return this.impl.reactKind; } get putt() { return this.impl.putt; } get club() { return this.impl.club; }
  setColor(c) { this.state.color = c; this.impl.setColor(c); }
  setOutfit(f) { this.state.fit = f || null; if (this.impl.setOutfit) this.impl.setOutfit(f || null); }
  setLook(l) { this.state.look = l || null; if (!l || !(this.head && l.id && this.head.cache.has(l.id))) this.setOutfit(null); /* never the last player's clothes on the next player */ try { return this.head ? this.head.setLook(l).then(ok => { if (this.state.look === l && l) this.setOutfit(l.look && l.look.fit); return ok; }) : Promise.resolve(false); } catch (e) { console.warn('look', e); return Promise.resolve(false); } } // {id, look, face url} or null = the default golfer (src/head.js)
  hasLook(id) { return !!(this.head && this.head.cache.has(id)); }
  preload(l) { if (this.head && l && l.look) this.head.load(l).catch(() => {}); }
  setClub(id) { this.state.club = id; this.impl.setClub(id); }
  place(pos, aim) { this.state.pos = pos.clone(); this.state.aim = aim; this.group.position.copy(pos); this.group.rotation.y = Math.PI - aim; if (this.real) { this.group.updateMatrixWorld(true); this.impl.mesh.skeleton.update(); } } // world-space bone matrices follow the move (raycasts on unrendered frames)
  setStance(o) { this.state.stance = o; this.impl.setStance(o); }
  set(u) { this.state.u = u; this.impl.set(u); }
  startDown() { if (this.impl.startDown) this.impl.startDown(); }
  react(k) { this.impl.react(k); }
  update(dt, a) { this.impl.update(dt, a); }
  setSkinTone(r, g, b) { this.state.tone = [r, g, b]; if (this.impl.setSkinTone) this.impl.setSkinTone(r, g, b); }
  setBuild(k) { this.state.build = k; if (this.impl.setBuild) this.impl.setBuild(k); }
  useSheet(img, sheet) { if (this.impl.useSheet) this.impl.useSheet(img, sheet); }
  get occludes() { return this.impl.occludes ? (o, d, f, m) => this.impl.occludes(o, d, f, m) : null; }
}
