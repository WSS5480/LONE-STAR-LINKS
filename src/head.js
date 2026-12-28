// Lone Star Links — the golfer's head (Dec 27 2026, Steve: "Upload photo and play resembles player"). art/head.bin (tools/golfer/face_build.py)
// replaces the head that came inside golfer.bin: a face with its own texture (art/face.jpg, or a player's own from src/face.js), hair that
// grows from the scalp in thin layers, a six-panel golf cap, glasses. Three skinned meshes (face / hair + glasses / cap) on the body's skeleton.
// A look = {id, look: {skin, hair, hairStyle, cap, glasses, beard, build, shape}, face: image url}. Shape, hair and texture work is done once
// per look and kept for the last 8, so changing player is a swap. Anything that fails leaves the default head: it never stops the game.
import * as THREE from './three.module.min.js';

const TY = { float32: Float32Array, uint8: Uint8Array, uint16: Uint16Array, int8: Int8Array }, KEEP = 8, R = 0.105, LIM = 2.3;
const cl = (x, a, b) => Math.min(b, Math.max(a, x)), sst = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lin = c => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
function parse(buf) {
  const dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x464c4f47) throw new Error('not a head.bin');
  const hl = dv.getUint32(8, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, hl))), A = {};
  H.arrays.forEach(a => { A[a.name] = new TY[a.type](buf, 12 + hl + a.offset, a.bytes / TY[a.type].BYTES_PER_ELEMENT); }); return { H, A };
}
// a little light into the shaded side of skin, so a face can be made out with the sun behind it (more on dark skin); the same on neck, arms and face
const FILL = 'totalEmissiveRadiance += diffuseColor.rgb * vec3(1.18, 0.97, 0.84) * (0.09 + 0.045 / (dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) + 0.09))';
// beard: how much a spot of the face picture is hair and not skin (darker, or another colour: gray and white beards), times where beards grow
const BEARD = `uniform vec2 uBd; uniform vec3 uSkin;
float beardAt(sampler2D f, sampler2D m, vec2 uv, float bias, out vec3 c) { c = textureLod(f, uv, bias).rgb; float l = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-4), s = max(dot(uSkin, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
 float h = max(smoothstep(0.28, 0.6, 1.0 - l / s), smoothstep(0.3, 0.7, abs(c.r / l - uSkin.r / s) + abs(c.b / l - uSkin.b / s))); return uBd.x * smoothstep(0.06, 0.5, texture2D(m, uv).g) * max(h, uBd.y); }
`;
const kern = r => { if (r >= R) return 0; const q = 1 - r / R, q2 = q * q; return q2 * q2 * (4 * r / R + 1); }; // smooth bump, 0 beyond R
const rnd = s => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
function canvasTex(w, h, fn, srgb) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); fn(x, w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; }
// hair: green = how high this strand reaches (even spread 0..1), red = its shade
function strands() {
  const n = 256, r = rnd(7), blur = (a, k, dx) => { const o = new Float32Array(n * n), d = dx ? 1 : n; for (let l = 0; l < n; l++) { const at = i => dx ? l * n + ((i + n * 4) % n) : ((i + n * 4) % n) * n + l; let s = 0; for (let i = -k; i <= k; i++) s += a[at(i)]; for (let i = 0; i < n; i++) { o[at(i)] = s; s += a[at(i + k + 1)] - a[at(i - k)]; } } return o; };
  const mk = (kx, ky) => { let a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = r(); a = blur(blur(a, ky, false), ky, false); if (kx) a = blur(a, kx, true); const ix = new Uint32Array(a.length); for (let i = 0; i < ix.length; i++) ix[i] = i; const s = Array.from(ix).sort((p, q) => a[p] - a[q]), o = new Uint8Array(a.length); s.forEach((p, i) => { o[p] = i * 255 / a.length; }); return o; };
  const h = mk(0, 14), c = mk(2, 22);
  return canvasTex(n, n, x => { const im = x.createImageData(n, n); for (let i = 0; i < n * n; i++) { im.data[i * 4] = c[i]; im.data[i * 4 + 1] = h[i]; im.data[i * 4 + 2] = 128; im.data[i * 4 + 3] = 255; } x.putImageData(im, 0, 0); });
}
// cap cloth: twill, six panel seams with a double stitch, eyelets, stitched rows on the brim (texture v: 0-0.5 brim, 0.5-1 crown)
function capCloth() {
  return canvasTex(512, 512, (x, n) => {
    const im = x.createImageData(n, n), r = rnd(3); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = 232 + (((i + j) % 4) < 2 ? 5 : -5) + (r() - 0.5) * 12, k = (j * n + i) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = v; im.data[k + 3] = 255; } x.putImageData(im, 0, 0);
    const ln = (x0, y0, x1, y1, w, c, d) => { x.strokeStyle = c; x.lineWidth = w; x.setLineDash(d || []); x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke(); };
    for (let k = 0; k <= 6; k++) { const u = k / 6 * n; ln(u, 0, u, 256, 1.6, 'rgba(0,0,0,.34)'); for (const s of [-5, 5]) ln(u + s, 0, u + s, 256, 1.3, 'rgba(0,0,0,.20)', [5, 3]); x.setLineDash([]); if (k < 6) { x.fillStyle = 'rgba(0,0,0,.45)'; x.beginPath(); x.ellipse(u + n / 12, 105, 3.2, 5, 0, 0, 7); x.fill(); } }
    ln(0, 250, n, 250, 2, 'rgba(0,0,0,.25)', [5, 3]); for (let k = 0; k < 6; k++) { const v = 500 - k * 38; ln(0, v, n, v, 1.4, 'rgba(0,0,0,.18)', [6, 3]); }
  }, true);
}

export class Head {
  constructor(real, D, face) {
    const { H, A } = D; this.H = H; this.A = A; this.real = real; this.cache = new Map(); this.n = 0; this.want = null;
    const nm = H.ctl.length - H.pair.length; this.C = []; H.ctl.forEach((c, i) => { this.C.push(c); if (i >= nm) this.C.push([-c[0], c[1], c[2]]); }); H.anchors.forEach(a => { this.C.push(a); if (a[0]) this.C.push([-a[0], a[1], a[2]]); }); this.nm = nm;
    // ---- take the old head and cap off the body mesh (whole triangles above the neck cut; the new neck overlaps the ones that cross it)
    const g = real.mesh.geometry, P = g.attributes.position, ix = g.index, hb = V3(H.headBone), rb = real.rest[real.ix.head], dy = rb.y - hb.y; this.shift = rb.clone().sub(hb); const yc = H.ycut + dy + 1e-5, bones = new Set([real.ix.neck, real.ix.head, real.ix.spine01]);
    const drop = v => P.getY(v) > yc && bones.has(g.attributes.skinIndex.getX(v)) && Math.abs(P.getX(v)) < 0.16, out = [], groups = [];
    g.groups.forEach(gr => { const nm2 = (real.mats[gr.materialIndex] || {}).name, st = out.length; if (nm2 !== 'cap') for (let i = gr.start; i < gr.start + gr.count; i += 3) { const a = ix.getX(i), b = ix.getX(i + 1), c = ix.getX(i + 2); if (nm2 === 'skin' && drop(a) && drop(b) && drop(c)) continue; out.push(a, b, c); } if (out.length > st) groups.push([st, out.length - st, gr.materialIndex]); });
    g.setIndex(P.count > 65535 ? new THREE.Uint32BufferAttribute(out, 1) : new THREE.Uint16BufferAttribute(out, 1)); g.clearGroups(); groups.forEach(q => g.addGroup(...q));
    // the body colour at the neck, read where the two meet
    let best = 1e9; for (let i = 0; i < P.count; i++) { if (!bones.has(g.attributes.skinIndex.getX(i))) continue; const d = Math.hypot(P.getX(i) - rb.x, P.getY(i) - yc, P.getZ(i) - rb.z - 0.03); if (g.attributes.tone && g.attributes.tone.getX(i) < 0.9) continue; if (d < best && !drop(i)) { best = d; this.neckV = i; } }
    // ---- materials
    const u = this.u = { uNeck: { value: new THREE.Color() }, uHair: { value: new THREE.Color() }, uMask: { value: null }, uRoots: { value: 0 }, uFace: { value: face }, uSkin: { value: new THREE.Color() }, uBd: { value: new THREE.Vector2() }, uLens: { value: new THREE.Color() } }; // uBd: beard on (0/1), grown without one in the photo (0/1)
    { const rg = new Uint8Array(192 * 192 * 2); for (let i = 0; i < 192 * 192; i++) { rg[i * 2] = A.hmask[i]; rg[i * 2 + 1] = A.bmask ? A.bmask[i] : 0; } const m = new THREE.DataTexture(rg, 192, 192, THREE.RGFormat); m.wrapS = THREE.RepeatWrapping; m.magFilter = m.minFilter = THREE.LinearFilter; m.needsUpdate = true; u.uMask.value = m; } // where hair (red) and a beard (green) grow, in the face's layout
    const fm = this.faceMat = new THREE.MeshStandardMaterial({ map: face, roughness: 0.6, metalness: 0 }); fm.name = 'face'; this.defTex = face;
    fm.onBeforeCompile = sh => { sh.uniforms.uNeck = u.uNeck; sh.uniforms.uHair = u.uHair; sh.uniforms.uMask = u.uMask; sh.uniforms.uRoots = u.uRoots; sh.uniforms.uBd = u.uBd; sh.uniforms.uSkin = u.uSkin; sh.vertexShader = 'attribute vec4 aTag;\nvarying vec4 vTag;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTag = aTag;');
      sh.fragmentShader = 'uniform vec3 uNeck;\nuniform vec3 uHair;\nuniform float uRoots;\nuniform sampler2D uMask;\nvarying vec4 vTag;\n' + BEARD + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n vec3 bc; float bk = beardAt(map, uMask, vMapUv, 2.5, bc); if (uBd.y > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, uHair * 0.7, bk * 0.85); if (uRoots > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, uHair * 0.55, smoothstep(0.02, 0.75, texture2D(uMask, vMapUv).r) * uRoots); diffuseColor.rgb = mix(diffuseColor.rgb, uNeck, vTag.x * (1.0 - bk));').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.28, vTag.y);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0); totalEmissiveRadiance += vec3(1.0, 0.55, 0.42) * rimF * 0.12 * (1.0 - vTag.y); ' + FILL + ';'); };
    const hm = this.hairMat = new THREE.MeshStandardMaterial({ map: strands(), roughness: 0.62, metalness: 0 }); hm.name = 'hair'; hm.side = THREE.DoubleSide; hm.alphaToCoverage = true; // soft strand edges
    hm.onBeforeCompile = sh => { sh.uniforms.uHair = u.uHair; sh.uniforms.uMask = u.uMask; sh.uniforms.uFace = u.uFace; sh.uniforms.uLens = u.uLens; sh.uniforms.uBd = u.uBd; sh.uniforms.uSkin = u.uSkin; sh.vertexShader = 'attribute vec4 aH;\nattribute vec2 aFuv;\nvarying vec4 vH;\nvarying vec2 vFuv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vH = aH; vFuv = aFuv;');
      sh.fragmentShader = BEARD + 'uniform vec3 uHair;\nuniform vec3 uLens;\nuniform sampler2D uMask;\nuniform sampler2D uFace;\nvarying vec4 vH;\nvarying vec2 vFuv;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'vec4 hx = texture2D(map, vMapUv); if (vH.w < 0.5) { vec3 bc = uHair; float dn = vH.y; if (vH.w > 0.2) { dn *= beardAt(uFace, uMask, vFuv, 3.0, bc); if (uBd.y > 0.0) bc = uHair; } else if (vFuv.x > -0.5) dn *= texture2D(uMask, vFuv).r; float th = hx.g - (vH.x * 0.86 + (1.0 - dn) * 1.26 - 0.04), ca = clamp(th / max(fwidth(hx.g) * 1.4, 0.05) + 0.5, 0.0, 1.0); if (ca < 0.12) discard; diffuseColor.a *= ca; float lock = texture2D(map, vMapUv * vec2(0.37, 0.45) + 0.3).r; float sh = (0.48 + 0.62 * hx.r + 0.42 * lock) * mix(0.38, 1.12, vH.z); if (vH.w > 0.2) sh = mix(sh, 0.86 + 0.42 * hx.r, 0.75 * smoothstep(0.12, 0.5, dot(bc, vec3(0.2126, 0.7152, 0.0722)))); diffuseColor.rgb = (vH.w > 0.2 ? bc : uHair) * sh; } else diffuseColor.rgb = vH.w > 0.9 ? vec3(0.012) : uLens * 0.25;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n if (vH.w > 0.5) roughnessFactor = vH.w > 0.9 ? 0.25 : 0.1;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.14; if (vH.w > 0.5 && vH.w < 0.9) { vec3 vd = normalize(vViewPosition), rr = reflect(-vd, normal); float sky = smoothstep(-0.15, 0.75, rr.y), fr = pow(1.0 - clamp(dot(normal, vd), 0.0, 1.0), 4.0); totalEmissiveRadiance += uLens * (0.12 + 1.1 * sky) + vec3(0.5, 0.6, 0.7) * fr * 0.35; }'); };
    const cm = this.capMat = new THREE.MeshStandardMaterial({ map: capCloth(), vertexColors: true, roughness: 0.86, metalness: 0 }); cm.name = 'cap'; cm.bumpMap = cm.map; cm.bumpScale = 0.35; const oc = real.mats.find(m => m.name === 'cap'); if (oc) { cm.color.copy(oc.color); cm.userData.ball = oc.color.clone(); } real.mats.push(cm); // setColor finds it by name
    { const sk = real.mats.find(m => m.name === 'skin'), was = sk && sk.onBeforeCompile; if (sk && real.skinTone) { sk.onBeforeCompile = (sh, r) => { was.call(sk, sh, r); if (sh.fragmentShader.includes('varying float vTone')) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', FILL + ' * vTone;\n #include <lights_physical_fragment>'); }; sk.needsUpdate = true; } }
    // ---- meshes
    const rs = !!real.mesh.receiveShadow, mk = m => { const o = new THREE.SkinnedMesh(new THREE.BufferGeometry(), m); o.bind(real.mesh.skeleton, real.mesh.bindMatrix); o.castShadow = true; o.frustumCulled = false; real.body.add(o); return o; };
    this.mF = mk(fm); this.mH = mk(hm); this.mC = mk(cm); this.mF.receiveShadow = this.mC.receiveShadow = rs;
    // points doubled at the back seam share one normal
    const key = new Map(); this.weld = new Uint16Array(A.pos.length / 3); for (let i = 0; i < this.weld.length; i++) { const k = A.pos[i * 3].toFixed(5) + A.pos[i * 3 + 1].toFixed(5) + A.pos[i * 3 + 2].toFixed(5) + (A.tag[i * 4 + 1] ? 'e' : ''); if (!key.has(k)) key.set(k, i); this.weld[i] = key.get(k); }
    const def = this.def = this.make({ skin: H.skin, hair: [52, 38, 29], hairStyle: 'short', cap: true, glasses: false, shape: [] }, face); this.show(def);
  }
  // ---- shape: the numbers move the control points, everything between follows smoothly
  solve() { // inverse of the kernel matrix, once
    const C = this.C, n = C.length, M = C.map((a, i) => { const r = new Float64Array(n * 2); C.forEach((b, j) => { r[j] = kern(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])) + (i === j ? 1e-3 : 0); }); r[n + i] = 1; return r; });
    for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; [M[i], M[p]] = [M[p], M[i]]; const d = M[i][i]; for (let j = i; j < 2 * n; j++) M[i][j] /= d; for (let k = 0; k < n; k++) if (k !== i) { const f = M[k][i]; if (f) for (let j = i; j < 2 * n; j++) M[k][j] -= f * M[i][j]; } }
    return this.inv = M.map(r => r.subarray(n));
  }
  warp(shape) { // -> function(point array [x,y,z], amount) moving it in place
    const s = shape || [], nm = this.nm, n = this.C.length, D = []; if (!s.some(v => v)) return null; const v = i => cl(+s[i] || 0, -LIM, LIM) / 100;
    for (let i = 0; i < nm; i++) D.push([0, v(i * 2), v(i * 2 + 1)]);
    for (let i = 0; i < this.H.pair.length; i++) { const k = nm * 2 + i * 3, sg = this.H.ctl[nm + i][0] < 0 ? -1 : 1; D.push([sg * v(k), v(k + 1), v(k + 2)], [-sg * v(k), v(k + 1), v(k + 2)]); }
    while (D.length < n) D.push([0, 0, 0]);
    const I = this.inv || this.solve(), W = I.map(r => { const o = [0, 0, 0]; for (let j = 0; j < n; j++) for (let k = 0; k < 3; k++) o[k] += r[j] * D[j][k]; return o; }), C = this.C;
    return (a, i, m) => { const x = a[i], y = a[i + 1], z = a[i + 2]; let dx = 0, dy = 0, dz = 0; for (let j = 0; j < n; j++) { const c = C[j], k = kern(Math.hypot(x - c[0], y - c[1], z - c[2])); if (k) { const w = W[j]; dx += w[0] * k; dy += w[1] * k; dz += w[2] * k; } } a[i] = x + dx * m; a[i + 1] = y + dy * m; a[i + 2] = z + dz * m; };
  }
  make(L, tex) {
    const A = this.A, H = this.H, w = this.warp(L.shape), sh = this.shift, nv = A.pos.length / 3, hb = this.real.ix.head, B = (a, k, n) => new THREE.BufferAttribute(a, k, n);
    const seat = p => { for (let i = 0; i < p.length; i += 3) { p[i] += sh.x; p[i + 1] += sh.y; p[i + 2] += sh.z; } return p; };
    // face
    const pos = A.pos.slice(); let nrm = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) nrm[i * 3 + k] = A.nrm[i * 4 + k] / 127;
    if (w) { for (let i = 0; i < nv; i++) { const m = 1 - A.tag[i * 4] / 255; if (m > 0) w(pos, i * 3, m); }
      { // a full jaw sits on a full neck: thicker, and fuller under the chin
        const nm = this.nm, S = L.shape || [], q = i => +S[nm * 2 + i * 3] || 0, full = cl(((q(H.pair.indexOf(172)) + q(H.pair.indexOf(149)) + q(H.pair.indexOf(205))) / 3 - 0.2) / 1.1, 0, 1); if (full > 0) for (let i = 0; i < nv; i++) { const j = i * 3; { const X = Math.abs(pos[j]), Y0 = pos[j + 1], Z = pos[j + 2], b = (cx, cy, cz, r) => { const d2 = ((X - cx) ** 2 + (Y0 - cy) ** 2 + (Z - cz) ** 2) / (r * r); return d2 < 4 ? Math.exp(-d2 * 1.4) : 0; }, puff = full * (0.0085 * b(0.058, 0.800, 0.100, 0.034) + 0.0075 * b(0.044, 0.772, 0.118, 0.030) + 0.010 * b(0.0, 0.748, 0.118, 0.030)) * (1 - A.tag[i * 4 + 1] / 255); if (puff > 1e-5) for (let c = 0; c < 3; c++) pos[j + c] += nrm[j + c] * puff; } const y = pos[j + 1], f = full * sst(H.ycut + 0.075, H.ycut + 0.035, y) * (0.45 + 0.55 * sst(H.ycut, H.ycut + 0.02, y)); if (f <= 0) continue; const k = 1 + 0.17 * f; pos[j] *= k; pos[j + 2] = 0.03 + (pos[j + 2] - 0.03) * k; if (pos[j + 2] > 0.07) pos[j + 1] -= 0.010 * f * sst(0.07, 0.11, pos[j + 2]); } }
      const acc = src => { const N = new Float32Array(nv * 3), ix = A.idx; for (let t = 0; t < ix.length; t += 3) { const a = this.weld[ix[t]] * 3, b = this.weld[ix[t + 1]] * 3, c = this.weld[ix[t + 2]] * 3, ux = src[b] - src[a], uy = src[b + 1] - src[a + 1], uz = src[b + 2] - src[a + 2], vx = src[c] - src[a], vy = src[c + 1] - src[a + 1], vz = src[c + 2] - src[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const q of [a, b, c]) { N[q] += x; N[q + 1] += y; N[q + 2] += z; } } return N; };
      const N0 = acc(A.pos), N1 = acc(pos), un = (N, i) => { const q = this.weld[i] * 3, l = Math.hypot(N[q], N[q + 1], N[q + 2]) || 1; return [N[q] / l, N[q + 1] / l, N[q + 2] / l]; };
      for (let i = 0; i < nv; i++) { const a = un(N0, i), b = un(N1, i); for (let k = 0; k < 3; k++) nrm[i * 3 + k] += b[k] - a[k]; } } // the stored normals, turned by what the shape changed
    const gF = new THREE.BufferGeometry(); gF.setAttribute('position', B(seat(pos.slice()), 3)); gF.setAttribute('normal', B(nrm, 3)); gF.setAttribute('uv', B(A.uv, 2)); gF.setAttribute('aTag', B(A.tag, 4, true)); gF.setAttribute('skinIndex', B(A.sidx, 4)); gF.setAttribute('skinWeight', B(A.swt, 4, true)); gF.setIndex(B(A.idx, 1));
    // cap
    let gC = null; if (L.cap !== false) { const p = A.cpos.slice(), n = p.length / 3, dn = L.capCol ? 1 : 0, c = new Float32Array(p.length), si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4); if (w) for (let i = 0; i < n; i++) w(p, i * 3, 1); if (dn) for (let i = 0; i < n; i++) p[i * 3 + 1] -= 0.006 + 0.008 * sst(0.09, 0.16, p[i * 3 + 2]); /* his own cap: pulled down in front */ for (let i = 0; i < n; i++) { c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = A.csh[i] / 255; si[i * 4] = hb; sw[i * 4] = 255; }
      gC = new THREE.BufferGeometry(); gC.setAttribute('position', B(seat(p), 3)); gC.setAttribute('uv', B(A.cuv, 2)); gC.setAttribute('color', B(c, 3)); gC.setAttribute('skinIndex', B(si, 4)); gC.setAttribute('skinWeight', B(sw, 4, true)); gC.setIndex(B(A.cidx, 1)); gC.computeVertexNormals(); weldNormals(gC); }
    const gH = this.hair(L, pos, nrm, w, seat, hb);
    return { L, gF, gC, gH, tex, own: tex && tex !== this.defTex, skin: L.skin || H.skin, hair: lin(L.hair || [52, 38, 29]) };
  }
  // hair: layers of the scalp pushed out along its normal; the shader keeps fewer strands the higher the layer, so the edge is soft
  hair(L, pos, nrm, w, seat, hb) {
    const A = this.A, st = L.hairStyle || 'short', capOn = L.cap !== false, P = [], N = [], U = [], F = [], T = [], SI = [], SW = [], I = [];
    const col = { none: 0, short: 0, full: 1, long: 2 }[st];
    if (col != null) {
      const lay = st === 'none' ? [0.6, 1] : st === 'short' ? (capOn ? [0.25, 0.6, 1] : [0.12, 0.3, 0.48, 0.66, 0.83, 1]) : (capOn ? [0.5, 0.8, 1] : [0.45, 0.66, 0.77, 0.86, 0.93, 1]), solid = st === 'full' || st === 'long', nh = A.hv.length;
      lay.forEach((f, li) => { const base = P.length / 3, q = li / (lay.length - 1);
        for (let i = 0; i < nh; i++) { const v = A.hv[i] * 3, over = A.hover[i]; let t = A.hd[i * 4 + col] / 6000, d = 1; if (st === 'none') { t = 0.0012; d *= 0.72; }
          if (capOn) { t = Math.min(t, 0.004 + 0.4 * Math.max(0, -over)); d *= sst(0.014, 0.004, over); } // under the cap: flat at its edge, nothing above
          const k = t * f + 0.0004; P.push(pos[v] + nrm[v] * k, pos[v + 1] + nrm[v + 1] * k - (solid ? 0.12 * k * f : 0), pos[v + 2] + nrm[v + 2] * k); N.push(nrm[v], nrm[v + 1], nrm[v + 2]); U.push(A.huv[i * 2] + f * 0.03, A.huv[i * 2 + 1] - f * 0.10); F.push(A.uv[v / 3 * 2], A.uv[v / 3 * 2 + 1]);
          T.push(solid ? Math.max(0, (q - 0.12) * 1.05) : q * 0.9, d, st === 'none' ? 0.9 : 0.25 + 0.75 * q, 0); for (let j = 0; j < 4; j++) { SI.push(A.sidx[v / 3 * 4 + j]); SW.push(A.swt[v / 3 * 4 + j]); } }
        for (let i = 0; i < A.hidx.length; i += 3) { const a = A.hidx[i], b = A.hidx[i + 1], c = A.hidx[i + 2]; if (capOn && A.hover[a] > 0.014 && A.hover[b] > 0.014 && A.hover[c] > 0.014) continue; I.push(base + a, base + b, base + c); } });
      if (st === 'long') [0, 1, 2, 3].forEach(li => { const base = P.length / 3, p = A.lpos.slice(), n = p.length / 3, q = li / 3; if (w) for (let i = 0; i < n; i++) w(p, i * 3, 1);
        for (let i = 0; i < n; i++) { const k = 0.0035 * li, over = A.lover[i]; P.push(p[i * 3] + A.lnrm[i * 4] / 127 * k, p[i * 3 + 1], p[i * 3 + 2] + A.lnrm[i * 4 + 2] / 127 * k); N.push(A.lnrm[i * 4] / 127, A.lnrm[i * 4 + 1] / 127, A.lnrm[i * 4 + 2] / 127); U.push(A.luv[i * 2] + li * 0.03, A.luv[i * 2 + 1]); F.push(-1, 0); T.push(q * 0.8, A.ldens[i] / 255 * (capOn ? sst(0.006, -0.004, over) : 1), 0.35 + 0.65 * q, 0); SI.push(hb, 0, 0, 0); SW.push(255, 0, 0, 0); }
        for (let i = 0; i < A.lidx.length; i++) I.push(base + A.lidx[i]); });
    }
    this.beard(L, pos, nrm, { P, N, U, F, T, SI, SW, I });
    const solid0 = P.length;
    if (L.shades) this.shades(w, { P, N, U, F, T, SI, SW, I }); else if (L.glasses) { const base = P.length / 3, p = A.gpos.slice(); for (let i = 0; i < p.length; i += 3) { if (w) w(p, i, 1); P.push(p[i], p[i + 1], p[i + 2]); N.push(0, 1, 0); U.push(0, 0); F.push(-1, 0); T.push(0, 1, 1, 1); SI.push(hb, 0, 0, 0); SW.push(255, 0, 0, 0); } for (let i = 0; i < A.gidx.length; i++) I.push(base + A.gidx[i]); }
    if (!I.length) return null;
    const g = new THREE.BufferGeometry(), B = (a, k, n) => new THREE.BufferAttribute(a, k, n); g.setAttribute('position', B(seat(new Float32Array(P)), 3)); g.setAttribute('normal', B(new Float32Array(N), 3)); g.setAttribute('uv', B(new Float32Array(U), 2)); g.setAttribute('aFuv', B(new Float32Array(F), 2)); g.setAttribute('aH', B(new Float32Array(T), 4)); g.setAttribute('skinIndex', B(new Uint8Array(SI), 4)); g.setAttribute('skinWeight', B(new Uint8Array(SW), 4, true)); g.setIndex(I);
    // hair's own normals (its volume), softened toward the scalp's
    const keep = g.attributes.normal.array.slice(); g.computeVertexNormals(); const a = g.attributes.normal.array, gl = solid0; for (let i = 0; i < gl; i++) a[i] = a[i] * 0.55 + keep[i] * 0.6; return g;
  }
  // wraparound sunglasses: two curved mirror lenses in the photo's tint, a dark frame, arms back to the ears
  shades(w, o) {
    const ey = this.H.eyeY, hb = this.real.ix.head, zf = x => 0.169 - 8.2 * x * x, base0 = () => o.P.length / 3, put = (x, y, z, k) => { const p = [x, y, z]; if (w) w(p, 0, 1); o.P.push(...p); o.N.push(0, 0, 1); o.U.push(0, 0); o.F.push(-1, 0); o.T.push(0, 1, 1, k); o.SI.push(hb, 0, 0, 0); o.SW.push(255, 0, 0, 0); };
    const grid = (nu, nv, f, k, flip) => { const b = base0(); for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const [x, y, z] = f(i / nu, j / nv); put(x, y, z, k); } for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = b + i * (nv + 1) + j, c = a + nv + 1; if (flip) o.I.push(a, a + 1, c, a + 1, c + 1, c); else o.I.push(a, c, a + 1, a + 1, c, c + 1); } };
    for (const s of [1, -1]) {
      const edge = (u, v, g) => { const x = 0.0085 - g + u * (0.0595 + 2 * g), t = Math.min(1, u * 3.4, (1 - u) * 2.6), r = Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t))) * 0.5 + 0.5, top = (0.0165 - 0.003 * u + g) * r, bot = -((0.006 + 0.0165 * sst(0.0, 0.28, u)) * (1 - 0.45 * sst(0.62, 1, u)) + g) * r; return [s * x, ey - 0.001 + bot + (top - bot) * v, zf(x) + 0.0022 * Math.sin(Math.PI * v) - (g ? 0.0016 : 0)]; };
      grid(18, 6, (u, v) => edge(u, v, 0), 0.7, s < 0); grid(18, 6, (u, v) => edge(u, v, 0.0028), 1, s < 0);
      grid(4, 1, (u, v) => { const q = [[0.0665, 0.0015, 0.0125, 0.1325], [0.0735, 0.002, 0.0115, 0.112], [0.0785, 0.001, 0.0085, 0.083], [0.0800, -0.001, 0.006, 0.055], [0.0785, -0.006, 0.0005, 0.034]][Math.round(u * 4)]; return [s * q[0], ey + q[1] + (q[2] - q[1]) * v, q[3]]; }, 1, s > 0); }
    grid(4, 1, (u, v) => { const x = -0.012 + 0.024 * u; return [x, ey + 0.002 + 0.0105 * v, zf(x) + 0.0008]; }, 1, false);
  }
  // a beard with some thickness: layers off the jaw, longest under the chin, shortest on the lip and at the cheek line. How long: look.beardLen 0..1
  beard(L, pos, nrm, o) {
    const A = this.A, full = beardLen(L), len = Math.min(full, 0.0165); if (!len || !A.bmask) return; const nv = pos.length / 3, z = new Float32Array(nv), M = (x, y) => A.bmask[cl(y, 0, 191) * 192 + ((x % 192) + 192) % 192];
    for (let i = 0; i < nv; i++) if (!A.tag[i * 4 + 1]) { const x = A.uv[i * 2] * 192 - 0.5, y = A.uv[i * 2 + 1] * 192 - 0.5, a = Math.floor(x), b = Math.floor(y), f = x - a, g = y - b; z[i] = ((M(a, b) * (1 - f) + M(a + 1, b) * f) * (1 - g) + (M(a, b + 1) * (1 - f) + M(a + 1, b + 1) * f) * g) / 255; }
    const at = new Map(), vs = [], tr = []; for (let t = 0; t < A.idx.length; t += 3) { const q = [A.idx[t], A.idx[t + 1], A.idx[t + 2]]; if (Math.max(z[q[0]], z[q[1]], z[q[2]]) < 0.08 || q.some(v => A.tag[v * 4 + 1])) continue; q.forEach(v => { if (!at.has(v)) { at.set(v, vs.length); vs.push(v); } tr.push(at.get(v)); }); }
    const lay = [0.12, 0.3, 0.48, 0.66, 0.83, 1]; lay.forEach((f, li) => { const base = o.P.length / 3, q = li / (lay.length - 1);
      for (const v of vs) { const x = Math.abs(A.uv[v * 2] - 0.5) * 512, y = (1 - A.uv[v * 2 + 1]) * 512, lip = y < 352 && x < 60 ? 1 : 0, low = sst(362, 418, y), mid = sst(120, 30, x), t = Math.min(lip ? 0.007 : 1, len * (0.34 + 0.30 * low + 0.36 * low * mid)) * (0.45 + 0.55 * sst(240, 335, y)) * sst(0.0, 0.55, z[v]) + 0.0006, k = t * f, j = v * 3, dn = 0.75 * k * f;
        o.P.push(pos[j] + nrm[j] * k, pos[j + 1] + nrm[j + 1] * k * 0.8 - dn, pos[j + 2] + nrm[j + 2] * k + 0.12 * dn); o.N.push(nrm[j], nrm[j + 1], nrm[j + 2]); o.U.push(A.uv[v * 2] * 11 + f * 0.03, A.uv[v * 2 + 1] * 5 + f * 0.08); o.F.push(A.uv[v * 2], A.uv[v * 2 + 1]); o.T.push(q * 0.9, L.hairStyle === 'bald' ? sst(232, 285, y) : 1, 0.35 + 0.65 * q, 0.35); for (let c = 0; c < 4; c++) { o.SI.push(A.sidx[v * 4 + c]); o.SW.push(A.swt[v * 4 + c]); } }
      tr.forEach(i => o.I.push(base + i)); });
    // a long one hangs: strands from the jaw line down, longest in the middle, drawn in to a rounded end
    if (full > 0.0185) { const w = this.warp(L.shape), hb = this.real.ix.head, H = this.H, c = i => H.ctl[H.mid.length + H.pair.indexOf(i)], q = [[0, H.ctl[H.mid.indexOf(152)]], [0.42, c(149)], [1, c(172)]], NU = 26, NV = 7, LL = full + 0.012;
      const edge = u => { const a = Math.abs(u), k = a < 0.42 ? 0 : 1, t = (a - q[k][0]) / (q[k + 1][0] - q[k][0]), s = t * t * (3 - 2 * t) * 0.35 + t * 0.65; return [Math.sign(u) * (Math.abs(q[k][1][0]) * (1 - s) + Math.abs(q[k + 1][1][0]) * s), q[k][1][1] * (1 - s) + q[k + 1][1][1] * s, q[k][1][2] * (1 - s) + q[k + 1][1][2] * s]; };
      [[0.004, 0, 0.55], [-0.001, 0.1, 0.8], [-0.007, 0.2, 0.95], [-0.014, 0.3, 1]].forEach(([fw, sh, shade], li) => { const base = o.P.length / 3;
        for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) { const u = (i / NU * 2 - 1) * 0.86, v = j / NV, e = edge(u); if (w) w(e, 0, 1); const m = Math.pow(Math.cos(u * 1.45), 0.8), lg = LL * (0.25 + 0.75 * m) * (1 - sh * 0.35), rd = Math.sqrt(Math.max(0, 1 - v * v * 0.55));
          o.P.push(e[0] * (0.97 + 0.03 * rd) * (1 - 0.34 * v * v) , e[1] + 0.012 - lg * v, e[2] + fw + 0.006 * Math.sin(v * 2.6) * m - 0.010 * v * v - (1 - rd) * 0.006); o.N.push(e[0] * 8, 0.1, 1); o.U.push(u * 2.6 + li * 0.21, 0.9 - v * 0.45); o.F.push(0.5 + u * 0.19, 1 - (0.875 - 0.05 * Math.abs(u))); o.T.push(0.02 + 0.93 * Math.pow(v, 2.6), 1, 1.02 - shade * 0.42, 0.35); o.SI.push(hb, 0, 0, 0); o.SW.push(255, 0, 0, 0); }
        for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = base + i * (NV + 1) + j, b = a + NV + 1; o.I.push(a, a + 1, b, a + 1, b + 1, b); } }); }
  }
  show(k) {
    this.mF.geometry = k.gF; if (this.faceMat.map !== k.tex) this.faceMat.map = k.tex; this.u.uFace.value = k.tex; this.u.uSkin.value.copy(lin(k.skin)); this.u.uBd.value.set(beardLen(k.L) || (+k.L.beard || 0) > 0.3 ? 1 : 0, k.L.beardAdd ? 1 : 0);
    if (k.L.shades) this.u.uLens.value.copy(lin(k.L.shades))
    this.mC.visible = !!k.gC; if (k.gC) this.mC.geometry = k.gC; this.mH.visible = !!k.gH; if (k.gH) this.mH.geometry = k.gH;
    this.u.uHair.value.copy(k.hair); this.u.uRoots.value = { bald: 0, none: 0.5 }[k.L.hairStyle] ?? 0.72; this.skin(k.skin); if (this.real.setBuild) this.real.setBuild(cl(+k.L.build || 0, -1, 1.3)); this.now = k; this.tint();
  }
  tint() { const m = this.capMat, c = this.now && this.now.L.capCol; m.userData.own = c ? lin(c) : null; const q = m.userData.own || m.userData.ball; if (q) m.color.copy(q); } // his own cap's colour, else his ball's
  skin(c) {
    const r = this.real, g = r.mesh.geometry, col = g.attributes.color; if (r.setSkinTone) { r.setSkinTone(c[0] / 255, c[1] / 255, c[2] / 255); /* sRGB 0-1 */
      // the body's point colours are read as linear light, so that alone comes out paler and bluer than asked: set the multiplier that gives arms and hands exactly the face's skin
      if (r.skinTone && r.skinTone.value && col) { const q = lin(c), v = this.neckV; r.skinTone.value.setRGB(q.r / Math.max(0.02, col.getX(v)), q.g / Math.max(0.02, col.getY(v)), q.b / Math.max(0.02, col.getZ(v)), THREE.LinearSRGBColorSpace); } } else if (col) { // the body's bare skin: every point painted the plain skin colour
      if (!this.bare) { this.bare = []; const v = this.neckV; for (let i = 0; i < col.count; i++) if (col.array[i * 3] === col.array[v * 3] && col.array[i * 3 + 1] === col.array[v * 3 + 1] && col.array[i * 3 + 2] === col.array[v * 3 + 2]) this.bare.push(i); }
      const q = lin(c), a = [q.r, q.g, q.b].map(x => Math.round(x * 255)); this.bare.forEach(i => { col.array[i * 3] = a[0]; col.array[i * 3 + 1] = a[1]; col.array[i * 3 + 2] = a[2]; }); col.needsUpdate = true; }
    this.sync();
  }
  sync() { const g = this.real.mesh.geometry, col = g.attributes.color, sm = this.real.mats.find(m => m.name === 'skin') || this.real.mats[0], v = this.neckV; this.u.uNeck.value.copy(sm.color); if (col) this.u.uNeck.value.multiply(new THREE.Color(col.getX(v), col.getY(v), col.getZ(v))); if (this.real.skinTone && this.real.skinTone.value) this.u.uNeck.value.multiply(this.real.skinTone.value); }
  // ---- a player's look, or null for the default golfer. l: {id, look, face (url / Blob / image / canvas)}. -> Promise<bool> (true: it is on)
  setLook(l) {
    const my = this.want = l && l.look ? l : null; if (!my) { this.show(this.def); return Promise.resolve(true); }
    const hit = my.id && this.cache.get(my.id); if (hit) { this.cache.delete(my.id); this.cache.set(my.id, hit); this.show(hit); return Promise.resolve(true); }
    if (!this.now || this.now !== this.def) this.show(this.def); // never the last player's face on the next player
    return this.load(my).then(k => { if (this.want !== my) return false; this.show(k); return true; }).catch(e => { console.warn('look failed, default golfer stays', e); return false; });
  }
  load(l) {
    const old = l.id && this.cache.get(l.id); if (old) return Promise.resolve(old); this.busy = this.busy || new Map(); if (l.id && this.busy.has(l.id)) return this.busy.get(l.id);
    const p = image(l.face).then(img => { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true; const k = this.make(l.look, t);
      if (l.id) { this.cache.set(l.id, k); for (const [id, o] of this.cache) { if (this.cache.size <= KEEP) break; if (o !== this.now && id !== l.id) { this.cache.delete(id); free(o); } } } else { if (this.loose && this.loose !== this.now) free(this.loose); this.loose = k; } return k; });
    if (l.id) { this.busy.set(l.id, p); const f = () => this.busy.delete(l.id); p.then(f, f); } return p;
  }
  // the MY GOLFER screen: change choices on the look being shown without loading its picture again
  tweak(look, img) { const k0 = this.now, t = img ? Object.assign(new THREE.Texture(img), { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, anisotropy: 4, needsUpdate: true }) : k0.tex, k = this.make(look, t); this.show(k); if (k0 !== this.def && ![...this.cache.values()].includes(k0)) { [k0.gF, k0.gC, k0.gH].forEach(g => g && g.dispose()); if (k0.tex !== t && k0.own) k0.tex.dispose(); } }
}
// how far a beard stands off the face, metres: 0 = none or stubble (the picture shows it)
export const beardLen = L => { const b = +L.beard || 0; return b < 0.4 && !L.beardAdd ? 0 : 0.004 + 0.040 * cl(L.beardLen == null ? 0.25 : +L.beardLen, 0, 1); };
const V3 = a => new THREE.Vector3(a[0], a[1], a[2]);
const free = k => { [k.gF, k.gC, k.gH].forEach(g => g && g.dispose()); if (k.own) k.tex.dispose(); };
function weldNormals(g) { const p = g.attributes.position, n = g.attributes.normal, m = new Map(); for (let i = 0; i < p.count; i++) { const k = p.getX(i).toFixed(5) + p.getY(i).toFixed(5) + p.getZ(i).toFixed(5); (m.get(k) || m.set(k, []).get(k)).push(i); } m.forEach(a => { if (a.length < 2) return; for (const i of a.slice(1)) if (n.getX(i) * n.getX(a[0]) + n.getY(i) * n.getY(a[0]) + n.getZ(i) * n.getZ(a[0]) < 0.4) return; let x = 0, y = 0, z = 0; a.forEach(i => { x += n.getX(i); y += n.getY(i); z += n.getZ(i); }); const l = Math.hypot(x, y, z) || 1; a.forEach(i => n.setXYZ(i, x / l, y / l, z / l)); }); }
export function image(f) {
  if (!f) return Promise.reject(new Error('no picture')); if (typeof f !== 'string' && !(f instanceof Blob)) return Promise.resolve(f);
  return new Promise((ok, bad) => { const i = new Image(), u = typeof f === 'string' ? f : URL.createObjectURL(f), end = () => { clearTimeout(to); if (u !== f) URL.revokeObjectURL(u); }, to = setTimeout(() => { bad(new Error('picture timeout')); }, 20000); i.crossOrigin = 'anonymous'; i.onload = () => { end(); ok(i); }; i.onerror = () => { end(); bad(new Error('picture failed')); }; i.src = u; });
}
export function loadHead() { // the data; Head is made once the body is in
  return Promise.all([fetch('art/head.bin').then(r => { if (!r.ok) throw new Error('head.bin ' + r.status); return r.arrayBuffer(); }), image('art/face.jpg')]).then(([b, img]) => { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true; return { D: parse(b), tex: t }; });
}
