// Lone Star Links — the 3D world for one hole: terrain (splat-mapped, mow stripes, baked tree shade), water, sky, hills,
// instanced trees and brush, flag, cup, tee markers, ball + shadow + trail, aim marker, green-read grid, particles, decals.
// Engine frame (x right, y forward, z up) maps to Three as (x, z, -y).
import * as THREE from './three.module.min.js';

const G = window.Golf;
export const V3 = (x, y, z) => new THREE.Vector3(x, z, -y);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// sun: engine-frame direction toward the sun (from behind-right, mid afternoon)
const SUN = new THREE.Vector3(0.52, -0.42, 0.74).normalize();
const SUN3 = new THREE.Vector3(SUN.x, SUN.z, -SUN.y);

function merge(geos) { // tiny BufferGeometryUtils.mergeGeometries: position / normal / uv (+ index)
  let pos = [], nor = [], uv = [], idx = [], off = 0;
  geos.forEach(g => { g = g.index ? g : g; const p = g.attributes.position.array, n = g.attributes.normal ? g.attributes.normal.array : null, u = g.attributes.uv ? g.attributes.uv.array : null, cnt = g.attributes.position.count;
    for (let i = 0; i < cnt * 3; i++) pos.push(p[i]); for (let i = 0; i < cnt * 3; i++) nor.push(n ? n[i] : 0); for (let i = 0; i < cnt * 2; i++) uv.push(u ? u[i] : 0);
    if (g.index) { const ia = g.index.array; for (let i = 0; i < ia.length; i++) idx.push(ia[i] + off); } else for (let i = 0; i < cnt; i++) idx.push(i + off);
    off += cnt; });
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); m.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); m.setIndex(idx); return m;
}
// leaf-card canopy: quads scattered in clumps, normals pointing out from the crown so it shades like a soft volume
function canopyGeo(clumps, cards, size, seed) {
  const R = rnd(seed), geos = [];
  clumps.forEach(c => {
    for (let i = 0; i < cards; i++) {
      const g = new THREE.PlaneGeometry(size * (0.75 + R() * 0.5), size * (0.75 + R() * 0.5));
      const u = R() * 6.283, v = Math.acos(2 * R() - 1), rr = Math.pow(R(), 0.45);
      const p = new THREE.Vector3(Math.sin(v) * Math.cos(u) * c[3] * rr, Math.cos(v) * c[4] * rr, Math.sin(v) * Math.sin(u) * c[3] * rr);
      g.rotateZ(R() * 6.283); g.rotateX((R() - 0.5) * 2.2); g.rotateY(R() * 6.283);
      g.translate(c[0] + p.x, c[1] + p.y, c[2] + p.z);
      // spherical normals from the whole crown centre, biased up
      const n = g.attributes.normal, ps = g.attributes.position;
      for (let k = 0; k < n.count; k++) { const d = new THREE.Vector3(ps.getX(k) - clumps.cx, (ps.getY(k) - clumps.cy) * 1.3 + 0.6, ps.getZ(k) - clumps.cz).normalize(); n.setXYZ(k, d.x, d.y, d.z); }
      geos.push(g);
    }
  });
  return merge(geos);
}
function trunkGeo(parts) { // parts: [x0,y0,z0, x1,y1,z1, r0, r1]
  return merge(parts.map(p => { const a = new THREE.Vector3(p[0], p[1], p[2]), b = new THREE.Vector3(p[3], p[4], p[5]), L = a.distanceTo(b); const g = new THREE.CylinderGeometry(p[7], p[6], L, 7, 1, true); g.translate(0, L / 2, 0); const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); g.applyQuaternion(q); g.translate(a.x, a.y, a.z); return g; }));
}
function treeModels(lod) {
  const M = {}; const K = lod ? 0.4 : 1;
  // live oak: short heavy trunk, limbs spreading into a broad dark crown
  { const T = G.TREE.oak, cl = []; cl.cx = 0; cl.cy = T.cz; cl.cz = 0; const R = rnd(5);
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + R() * 0.5, d = T.R * (0.35 + R() * 0.25); cl.push([Math.cos(a) * d, T.cz + (R() - 0.3) * T.Rz * 0.6, Math.sin(a) * d, T.R * 0.5, T.Rz * 0.62]); }
    cl.push([0, T.cz + T.Rz * 0.35, 0, T.R * 0.55, T.Rz * 0.6]);
    M.oak = { canopy: canopyGeo(cl, Math.round(20 * K), 2.3 / Math.sqrt(K), 11), trunk: trunkGeo([[0, -0.3, 0, 0.2, T.base + 0.8, 0.1, 0.42, 0.3], [0.1, T.base * 0.8, 0, 2.6, T.cz, 1.2, 0.22, 0.1], [0.1, T.base * 0.85, 0, -2.4, T.cz - 0.3, 1.4, 0.2, 0.08], [0.1, T.base * 0.9, 0, 0.6, T.cz + 0.4, -2.6, 0.2, 0.08], [0.2, T.base, 0, -1.2, T.cz + 1, -1.6, 0.16, 0.06]]) }; }
  // mesquite: leaning multi-stem, wide flat airy crown
  { const T = G.TREE.mesq, cl = []; cl.cx = 0; cl.cy = T.cz; cl.cz = 0; const R = rnd(6);
    for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + R() * 0.6, d = T.R * (0.3 + R() * 0.45); cl.push([Math.cos(a) * d, T.cz + (R() - 0.5) * T.Rz * 0.5, Math.sin(a) * d, T.R * 0.42, T.Rz * 0.55]); }
    M.mesq = { canopy: canopyGeo(cl, Math.round(15 * K), 2.1 / Math.sqrt(K), 12), trunk: trunkGeo([[0, -0.3, 0, 1.3, T.cz - 0.2, 0.6, 0.2, 0.08], [0, -0.3, 0, -1.4, T.cz, -0.4, 0.18, 0.07], [0, -0.3, 0, 0.2, T.cz + 0.3, -1.6, 0.16, 0.06], [0.6, T.base, 0.3, 2.8, T.cz, -0.8, 0.09, 0.04], [-0.6, T.base, -0.2, -2.6, T.cz + 0.2, 1.4, 0.09, 0.04]]) }; }
  // palm (Washingtonia): tall slightly curved trunk, crown of arching fronds
  { const T = G.TREE.palm, parts = [], n = 6; for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n, c0 = Math.sin(t0 * 1.6) * 0.6, c1 = Math.sin(t1 * 1.6) * 0.6; parts.push([c0, t0 * T.base, 0, c1, t1 * T.base, 0, 0.3 - t0 * 0.1, 0.3 - t1 * 0.1]); }
    parts.push([0.6, T.base - 0.6, 0, 0.6, T.base + 0.5, 0, 0.32, 0.26]);
    const fr = [], R = rnd(7);
    const NF = lod ? 10 : 18; for (let i = 0; i < NF; i++) { const a = i / NF * 6.283 + R() * 0.2, len = 3.6 + R() * 0.8, segs = 6, droop = 0.4 + R() * 0.7; const g = new THREE.PlaneGeometry(1.25, len, 1, segs); const ps = g.attributes.position;
      for (let k = 0; k < ps.count; k++) { const yy = ps.getY(k) + len / 2, t = yy / len; const x = ps.getX(k) * (1 - t * 0.5); const ang = 0.9 - t * (1.4 + droop); ps.setXYZ(k, x, Math.sin(ang) * yy * 0.5 + 0.2, Math.cos(ang) * yy * 0.9); }
      g.computeVertexNormals(); const nn = g.attributes.normal; for (let k = 0; k < nn.count; k++) nn.setXYZ(k, nn.getX(k) * 0.4, 0.9, nn.getZ(k) * 0.4);
      g.rotateY(a); g.translate(0.6, T.base + 0.4, 0); fr.push(g); }
    M.palm = { canopy: merge(fr), trunk: trunkGeo(parts) }; }
  return M;
}
function crossGeo(w, h) { const a = new THREE.PlaneGeometry(w, h); a.translate(0, h / 2, 0); const b = a.clone(); b.rotateY(Math.PI / 2); const c = a.clone(); c.rotateY(Math.PI / 4); const g = merge([a, b, c]); const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); return g; }
// Lambert that does not flip normals on back faces (leaf cards / grass light the same from both sides)
function foliageMat(map, opt) {
  const m = new THREE.MeshLambertMaterial(Object.assign({ map: map, alphaTest: 0.42, side: THREE.DoubleSide }, opt || {}));
  m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '').replace('normal = normal * faceDirection;', '')); };
  return m;
}

export function createWorld(renderer, T) {
  const scene = new THREE.Scene();
  const W = { scene, hole: null, q: 0, t: 0, T };
  // ---------------------------------------------------------------- sky
  const HAZE = new THREE.Color('#c9dbe6');
  scene.fog = new THREE.FogExp2(new THREE.Color('#b8cede'), 0.0011);
  const skyU = { sunDir: { value: SUN3 }, zen: { value: new THREE.Color('#2a63b8') }, hor: { value: new THREE.Color('#c4d8e6') }, gnd: { value: new THREE.Color('#9fae86') }, time: { value: 0 }, skyTex: { value: null }, useTex: { value: 0 }, tint: { value: new THREE.Color(1, 1, 1) } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), new THREE.ShaderMaterial({ uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }',
    fragmentShader: `varying vec3 vDir; uniform vec3 sunDir, zen, hor, gnd, tint; uniform float time, useTex; uniform sampler2D skyTex;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float t=0., a=.5; for(int i=0;i<5;i++){ t += n(p)*a; p = p*2.03 + 1.7; a *= .5; } return t; }
      void main(){ vec3 d = normalize(vDir); float y = d.y;
        vec3 col = y > 0. ? mix(hor, zen, pow(clamp(y,0.,1.), .55)) : mix(hor, gnd, clamp(-y*6.,0.,1.));
        if (useTex > .5) { vec2 uv = vec2(atan(d.z, d.x) / 6.2832 + .5, asin(clamp(y,-1.,1.)) / 3.1416 + .5); col = texture2D(skyTex, uv).rgb; }
        else if (y > 0.) { vec2 p = d.xz / (y + .08) * 1.6 + vec2(time*.004, 0.); float c = fbm(p); float cov = smoothstep(.58, .84, c) * smoothstep(0., .22, y);
          float sh = fbm(p + vec2(.06,.04)); vec3 cc = mix(vec3(1.), vec3(.66,.7,.78), smoothstep(.45,.85,sh)*.8); col = mix(col, cc, cov*.92); }
        float s = max(dot(d, sunDir), 0.); col += vec3(1.,.92,.75) * (pow(s, 900.) * 6. + pow(s, 12.) * .25);
        gl_FragColor = vec4(col * tint, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky); W.sky = sky; W.skyU = skyU;
  // ---------------------------------------------------------------- light
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5d6a3a, 1.0); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.3); sun.position.copy(SUN3).multiplyScalar(120); scene.add(sun); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); const sc = sun.shadow.camera; sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 300; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  W.sun = sun; W.hemi = hemi;
  // ---------------------------------------------------------------- shared models
  const models = treeModels(false), far = treeModels(true);
  const mats = {
    oak: foliageMat(T.leafOak), mesq: foliageMat(T.leafMesq), palm: foliageMat(T.frond, { alphaTest: 0.35 }),
    bark: new THREE.MeshLambertMaterial({ map: T.bark }), palmBark: new THREE.MeshLambertMaterial({ map: T.palmBark }),
    bush: foliageMat(T.bush, { alphaTest: 0.5 }), cactus: foliageMat(T.cactus, { alphaTest: 0.5 }), tuft: foliageMat(T.tuft, { alphaTest: 0.4 })
  };
  W.mats = mats;
  // painted leaves (a plain jpg has no alpha): use it as colour over the drawn clusters' alpha
  W.applyArt = () => { if (T.leafColor) { [mats.oak, mats.mesq].forEach(m => { m.alphaMap = m.map; m.map = T.leafColor; m.needsUpdate = true; }); }
    if (T.sky) { skyU.skyTex.value = T.sky; skyU.useTex.value = 1; } if (W.terrainMat) W.terrainMat.needsUpdate = true; };
  // ---------------------------------------------------------------- ball, shadow, trail, markers (persist between holes)
  const ball = new THREE.Mesh(new THREE.SphereGeometry(G.BALL_R, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, emissive: 0x555555 }));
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
  const dotMat = new THREE.PointsMaterial({ size: 6, sizeAttenuation: false, map: T.soft, transparent: true, depthWrite: false, color: 0xfff6c0, opacity: 0.7 });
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
      if (kind === 'sand') { p.col = [0.86 + R() * 0.08, 0.76 + R() * 0.08, 0.58]; p.size = 0.16 + R() * 0.25; p.life = p.max = 0.9 + R() * 0.7; p.frame = R() < 0.5 ? 0 : 3; if (R() < 0.2) { p.frame = 0; p.size = 0.25 + R() * 0.3; p.g = 0.6; p.drag = 3; p.col = [0.92, 0.85, 0.7]; } }
      else if (kind === 'dirt') { p.col = R() < 0.5 ? [0.32, 0.22, 0.13] : [0.3 + R() * 0.1, 0.48, 0.18]; p.size = 0.08 + R() * 0.12; p.life = p.max = 0.8 + R() * 0.5; p.frame = 3; }
      else if (kind === 'splash') { p.col = [0.92, 0.96, 1]; p.size = 0.14 + R() * 0.3; p.life = p.max = 0.8 + R() * 0.6; p.frame = 2; if (R() < 0.18) { p.frame = 0; p.size = 0.3 + R() * 0.4; p.g = 2; p.drag = 3; p.col = [0.95, 0.97, 1]; } }
      else if (kind === 'leaf') { p.col = R() < 0.6 ? [0.3, 0.45, 0.16] : [0.55, 0.6, 0.25]; p.size = 0.12 + R() * 0.12; p.life = p.max = 2 + R() * 1.5; p.frame = 1; p.g = 1.6; p.drag = 2.5; }
      else if (kind === 'puff') { p.col = o.col || [0.9, 0.86, 0.75]; p.size = 0.12 + R() * 0.15; p.life = p.max = 0.8 + R() * 0.4; p.frame = 0; p.g = -0.3; p.drag = 3; }
      else if (kind === 'spark') { p.col = [1, 0.95, 0.7]; p.size = 0.07; p.life = p.max = 0.35; p.frame = 2; p.g = 3; }
      else if (kind === 'confetti') { p.col = [[1, .85, .2], [1, .3, .3], [.3, .8, 1], [1, 1, 1]][(R() * 4) | 0]; p.size = 0.035 + R() * 0.03; p.life = p.max = 2.5; p.frame = 1; p.g = 2; p.drag = 1.8; }
    }
  };
  // ---------------------------------------------------------------- decals: ball marks, divots, splash rings
  const decals = []; const decalG = new THREE.CircleGeometry(1, 16);
  W.decal = (kind, x, y, dir) => {
    const H = W.hole; if (!H) return; const z = G.heightAt(H, x, y), n = G.normalAt(H, x, y);
    let d = decals.find(q => !q.m.visible && q.kind === kind);
    if (!d) { d = { kind, m: new THREE.Mesh(decalG, new THREE.MeshBasicMaterial({ color: kind === 'mark' ? 0x2a3f1a : kind === 'divot' ? 0x4a3420 : 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide, map: kind === 'ripple' ? null : T.soft })) }; d.m.renderOrder = 2; decals.push(d); scene.add(d.m); }
    if (kind === 'ripple') { d.m.geometry = new THREE.RingGeometry(0.86, 1, 40); d.m.material.opacity = 0.8; }
    d.m.visible = true; d.age = 0; d.m.position.copy(V3(x, y, (kind === 'ripple' ? H.waterLevel : z) + 0.02));
    d.m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), kind === 'ripple' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(n[0], n[2], -n[1]));
    if (kind === 'divot') { d.m.scale.set(0.16, 0.36, 1); if (dir != null) d.m.rotateZ(-dir); } else if (kind === 'mark') d.m.scale.set(0.05, 0.05, 1); else d.m.scale.set(0.3, 0.3, 1);
  };
  // ---------------------------------------------------------------- per-hole build
  let holeGroup = null;
  W.loadHole = (H, num) => {
    if (holeGroup) { scene.remove(holeGroup); holeGroup.traverse(o => { if (o.geometry && !o.userData.keepGeo) o.geometry.dispose(); }); }
    decals.forEach(d => { d.m.visible = false; });
    W.hole = H; holeGroup = new THREE.Group(); scene.add(holeGroup);
    const b = H.bounds, Wd = b.x1 - b.x0, Ld = b.y1 - b.y0, r = rnd(H.seed);
    // far ground height beyond the course edge (shared by the terrain skirt)
    const farH = (x, y) => H.teeH * 0.3 + 7 + G.fbm(x / 260, y / 260, 9, 3) * 9;
    const hAt = (x, y) => { const e = Math.min(x - b.x0, b.x1 - x, y - b.y0, b.y1 - y); if (e < 0) return farH(x, y); const h = G.heightAt(H, x, y); return e < 30 ? farH(x, y) + (h - farH(x, y)) * sstep(0, 30, e) : h; };
    W.hAt = hAt;
    // -- terrain: rectilinear grid, 2 m inside the course, stretching out to the horizon
    const step = W.q >= 2 ? 3 : 2;
    const axis = (a0, a1) => { const out = []; const far = [1400, 900, 600, 400, 260, 170, 110, 70, 45, 28, 16, 8]; far.forEach(d => out.push(a0 - d)); for (let v = a0; v < a1; v += step) out.push(v); out.push(a1); far.slice().reverse().forEach(d => out.push(a1 + d)); return out; };
    const xs = axis(b.x0, b.x1), ys = axis(b.y0, b.y1), nx = xs.length, ny = ys.length;
    const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, x = xs[i], y = ys[j], h = hAt(x, y); pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = -y; uv[k * 2] = (x - b.x0) / Wd; uv[k * 2 + 1] = (y - b.y0) / Ld; }
    const idx = new Uint32Array((nx - 1) * (ny - 1) * 6); let q = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, c = a + nx; idx[q++] = a; idx[q++] = a + 1; idx[q++] = c; idx[q++] = a + 1; idx[q++] = c + 1; idx[q++] = c; }
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); tg.setIndex(new THREE.BufferAttribute(idx, 1)); tg.computeVertexNormals();
    // -- splat maps from the engine's own surface function (what you see is the lie you get)
    const res = 0.7, sw = Math.ceil(Wd / res), sh = Math.ceil(Ld / res);
    const A = new Uint8Array(sw * sh * 4), B = new Uint8Array(sw * sh * 4);
    const CH = { fairway: [A, 0], rough: [A, 1], deep: [A, 2], ob: [A, 2], sand: [A, 3], green: [B, 0], fringe: [B, 1], tee: [B, 1], path: [B, 2], water: [B, 3] };
    for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) {
      const x = b.x0 + (i + 0.5) * res, y = b.y0 + (j + 0.5) * res, s = G.surfaceAt(H, x, y), k = (j * sw + i) * 4, c = CH[s] || CH.deep;
      c[0][k + c[1]] = 255;
      if (s === 'deep' || s === 'rough') { const wq = G.waterQ(H, x, y); if (wq < 1.3) { const m = Math.round(255 * sstep(1.3, 1.0, wq)); B[k + 3] = m; c[0][k + c[1]] = 255 - m; } }
    }
    const mkData = d => { const t = new THREE.DataTexture(d, sw, sh, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
    const sA = mkData(A), sB = mkData(B);
    // -- baked shade: soft tree shadows cast away from the sun, plus darker bunker faces
    const shc = document.createElement('canvas'); shc.width = Math.ceil(Wd / 1.2); shc.height = Math.ceil(Ld / 1.2); const sx = shc.getContext('2d');
    sx.fillStyle = '#fff'; sx.fillRect(0, 0, shc.width, shc.height);
    const toC = (x, y) => [(x - b.x0) / 1.2, (y - b.y0) / 1.2];
    const off = [-SUN.x / SUN.z, -SUN.y / SUN.z];
    H.trees.forEach(t => { const [cx, cy] = toC(t.x + off[0] * t.cz * 0.85, t.y + off[1] * t.cz * 0.85), rr = t.R / 1.2 * 1.05; const g = sx.createRadialGradient(cx, cy, 0, cx, cy, rr); g.addColorStop(0, 'rgba(0,0,0,0.62)'); g.addColorStop(0.6, 'rgba(0,0,0,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)'); sx.fillStyle = g; sx.save(); sx.translate(cx, cy); sx.rotate(Math.atan2(off[1], off[0])); sx.scale(1.25, 0.95); sx.translate(-cx, -cy); sx.beginPath(); sx.arc(cx, cy, rr, 0, 6.283); sx.fill(); sx.restore();
      const [bx, by] = toC(t.x, t.y); sx.strokeStyle = 'rgba(0,0,0,0.35)'; sx.lineWidth = Math.max(1, t.trunkR * 2 / 1.2); sx.beginPath(); sx.moveTo(bx, by); sx.lineTo(bx + off[0] * t.base / 1.2, by + off[1] * t.base / 1.2); sx.stroke(); });
    const shT = new THREE.CanvasTexture(shc); shT.flipY = false; shT.needsUpdate = true;
    // -- terrain material: Lambert + splat blend injected in place of the map lookup
    const hd = Math.atan2(H.green.c[0] - H.tee.x, H.green.c[1] - H.tee.y);
    const tu = { splatB: { value: sB }, shadeT: { value: shT }, tFair: { value: T.fair }, tRough: { value: T.rough }, tDeep: { value: T.deep }, tSand: { value: T.sand }, tGreen: { value: T.green }, tPath: { value: T.path }, tMacro: { value: T.macro },
      tSize: { value: new THREE.Vector2(Wd, Ld) }, tOrig: { value: new THREE.Vector2(b.x0, b.y0) }, sDir: { value: new THREE.Vector2(Math.sin(hd), Math.cos(hd)) } };
    const tm = new THREE.MeshLambertMaterial({ map: sA });
    tm.onBeforeCompile = shd => {
      Object.assign(shd.uniforms, tu);
      shd.fragmentShader = shd.fragmentShader.replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
        uniform sampler2D splatB, shadeT, tFair, tRough, tDeep, tSand, tGreen, tPath, tMacro; uniform vec2 tSize, tOrig, sDir;`)
        .replace('#include <map_fragment>', `
        vec2 wp = tOrig + vMapUv * tSize; vec2 cuv = clamp(vMapUv, vec2(0.001), vec2(0.999));
        vec4 sa = texture2D(map, cuv), sb = texture2D(splatB, cuv);
        vec3 mac = texture2D(tMacro, wp / 210.).rgb; vec3 mac2 = texture2D(tMacro, wp / 47.).rgb;
        float along = dot(wp, sDir), across = dot(wp, vec2(sDir.y, -sDir.x));
        float stripe = smoothstep(.42, .58, abs(fract(along / 18.) - .5) * 2.);
        vec3 cF = texture2D(tFair, wp / 3.2).rgb * mix(.9, 1.1, mac.r) * mix(.94, 1.06, mac2.g) * mix(.9, 1.1, stripe);
        vec3 cR = texture2D(tRough, wp / 4.5).rgb * mix(.82, 1.12, mac.g) * mix(.9, 1.08, mac2.r);
        vec3 cD = texture2D(tDeep, wp / 6.).rgb * mix(.78, 1.15, mac.r) * mix(.85, 1.1, mac2.b);
        vec3 cS = texture2D(tSand, wp / 2.6).rgb * mix(.93, 1.05, mac2.g);
        float gst = smoothstep(.4, .6, abs(fract(along / 7.) - .5) * 2.) * .5 + smoothstep(.4, .6, abs(fract(across / 7.) - .5) * 2.) * .5;
        vec3 cG = texture2D(tGreen, wp / 2.2).rgb * mix(.93, 1.07, gst) * mix(.96, 1.04, mac2.r);
        vec3 cFr = mix(cG, cF, .5) * vec3(.94, 1., .92);
        vec3 cP = texture2D(tPath, wp / 3.).rgb;
        vec3 cMud = cS * vec3(.55, .47, .36);
        float ws = sa.r + sa.g + sa.b + sa.a + sb.r + sb.g + sb.b + sb.a + 1e-4;
        vec3 col = (cF * sa.r + cR * sa.g + cD * sa.b + cS * sa.a + cG * sb.r + cFr * sb.g + cP * sb.b + cMud * sb.a) / ws;
        float far = smoothstep(0., .04, max(max(-vMapUv.x, vMapUv.x - 1.), max(-vMapUv.y, vMapUv.y - 1.)));
        col = mix(col, cD * vec3(.92, .9, .8), far);
        col *= mix(.5, 1., texture2D(shadeT, cuv).r);
        diffuseColor.rgb = col;`);
    };
    W.terrainMat = tm;
    const terrain = new THREE.Mesh(tg, tm); terrain.receiveShadow = true; holeGroup.add(terrain); W.terrain = terrain;
    // -- water
    W.water = null;
    if (H.def.water) {
      const wb = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }; H.def.water.shapes.forEach(s => { const m = Math.max(s[2], s[3]) * 1.3; wb.x0 = Math.min(wb.x0, s[0] - m); wb.x1 = Math.max(wb.x1, s[0] + m); wb.y0 = Math.min(wb.y0, s[1] - m); wb.y1 = Math.max(wb.y1, s[1] + m); });
      const st = 1.5, wx = Math.ceil((wb.x1 - wb.x0) / st) + 1, wy = Math.ceil((wb.y1 - wb.y0) / st) + 1, wp = new Float32Array(wx * wy * 3), wd = new Float32Array(wx * wy), keep = new Uint8Array(wx * wy);
      for (let j = 0; j < wy; j++) for (let i = 0; i < wx; i++) { const x = wb.x0 + i * st, y = wb.y0 + j * st, k = j * wx + i; wp[k * 3] = x; wp[k * 3 + 1] = H.waterLevel; wp[k * 3 + 2] = -y; wd[k] = H.waterLevel - G.heightAt(H, x, y); keep[k] = G.waterQ(H, x, y) < 1.22 ? 1 : 0; }
      const wi = []; for (let j = 0; j < wy - 1; j++) for (let i = 0; i < wx - 1; i++) { const a = j * wx + i, c = a + wx; if (keep[a] || keep[a + 1] || keep[c] || keep[c + 1]) wi.push(a, a + 1, c, a + 1, c + 1, c); }
      const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.BufferAttribute(wp, 3)); wg.setAttribute('depth', new THREE.BufferAttribute(wd, 1)); wg.setIndex(wi);
      const wu = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, nTex: { value: T.waterN }, sunDir: { value: SUN3 }, zen: { value: new THREE.Color('#4a86c8') }, hor: { value: new THREE.Color('#dbe8ee') }, hq: { value: 1 } }]);
      wu.nTex.value = T.waterN;
      const wm = new THREE.ShaderMaterial({ uniforms: wu, transparent: true, fog: true, depthWrite: false,
        vertexShader: `attribute float depth; varying float vD; varying vec3 vW; #include <fog_pars_vertex>
          void main(){ vD = depth; vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition; #include <fog_vertex> }`.replace(/#include <fog_pars_vertex>/, '\n#include <fog_pars_vertex>\n').replace(/#include <fog_vertex>/, '\n#include <fog_vertex>\n'),
        fragmentShader: `uniform float time, hq; uniform sampler2D nTex; uniform vec3 sunDir, zen, hor; varying float vD; varying vec3 vW;
          #include <fog_pars_fragment>
          void main(){ vec2 p = vW.xz;
            vec3 a = texture2D(nTex, p / 11. + time * vec2(.011, .007)).xyz * 2. - 1., c = texture2D(nTex, p / 4.7 - time * vec2(.009, -.013)).xyz * 2. - 1.;
            vec3 n = normalize(vec3(a.x + c.x * hq, 4.2, a.y + c.y * hq));
            vec3 V = normalize(cameraPosition - vW); float ndv = max(dot(n, V), 0.);
            float fr = .03 + .97 * pow(1. - ndv, 5.);
            vec3 R = reflect(-V, n); vec3 sk = mix(hor, zen, pow(clamp(R.y, 0., 1.), .5));
            float sp = pow(max(dot(R, sunDir), 0.), 220.) * 5. + pow(max(dot(R, sunDir), 0.), 18.) * .15;
            float dd = smoothstep(0., 1.4, vD);
            vec3 base = mix(vec3(.30, .34, .22), vec3(.05, .15, .14), dd);
            vec3 col = mix(base, sk, clamp(fr * 1.1, 0., .9)) + vec3(1., .95, .85) * sp;
            col = mix(col, vec3(.85, .88, .8), (1. - smoothstep(0., .12, vD)) * .35);
            gl_FragColor = vec4(col, smoothstep(-.02, .22, vD));
            #include <fog_fragment>
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }` });
      const water = new THREE.Mesh(wg, wm); water.renderOrder = 1; holeGroup.add(water); W.water = water;
    }
    // -- trees (instanced), brush, tufts
    const all = H.trees.slice(), back = [], rb = rnd(H.seed + 99);
    for (let k = 0; k < 300; k++) { const x = b.x0 - 220 + rb() * (Wd + 440), y = b.y0 - 160 + rb() * (Ld + 380); if (x > b.x0 + 6 && x < b.x1 - 6 && y > b.y0 + 6 && y < b.y1 - 6) continue; const tp = rb() < 0.55 ? 'oak' : rb() < 0.75 ? 'mesq' : 'palm'; back.push({ type: tp, x, y, s: 0.9 + rb() * 0.6, rot: rb() * 6.28 }); }
    W.treeMeshes = [];
    const plant = (list, mdl, tp) => {
      if (!list.length) return;
      const trunk = new THREE.InstancedMesh(mdl.trunk, tp === 'palm' ? mats.palmBark : mats.bark, list.length), crown = new THREE.InstancedMesh(mdl.canopy, mats[tp], list.length);
      trunk.userData.keepGeo = crown.userData.keepGeo = true;
      const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), col = new THREE.Color();
      list.forEach((t, i) => { const h = hAt(t.x, t.y); qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot); m4.compose(V3(t.x, t.y, h - 0.05), qq, new THREE.Vector3(t.s, t.s * (0.92 + ((i * 7) % 5) * 0.04), t.s)); trunk.setMatrixAt(i, m4); crown.setMatrixAt(i, m4);
        const v = 0.82 + rb() * 0.36; col.setRGB(v * (0.95 + rb() * 0.1), v, v * (0.9 + rb() * 0.12)); crown.setColorAt(i, col); });
      crown.instanceColor.needsUpdate = true; crown.full = list.length; trunk.full = list.length;
      holeGroup.add(trunk); holeGroup.add(crown); W.treeMeshes.push(trunk, crown);
    };
    ['oak', 'mesq', 'palm'].forEach(tp => { plant(all.filter(t => t.type === tp), models[tp], tp); plant(back.filter(t => t.type === tp), far[tp], tp); });
    // brush + prickly pear in the junk, bunch grass along the rough
    const bushes = [], tufts = [];
    for (let k = 0; k < 9000 && bushes.length < 900; k++) { const x = b.x0 + r() * Wd, y = b.y0 + r() * Ld, s = G.surfaceAt(H, x, y); if (s === 'deep' || (s === 'ob' && r() < 0.4)) { const c = G.corr(H, x, y); if (c.d < c.w + 14) continue; bushes.push([x, y, r() < 0.12 ? 1 : 0, 0.7 + r() * 1.1]); } }
    for (let k = 0; k < 14000 && tufts.length < 1400; k++) { const x = b.x0 + r() * Wd, y = b.y0 + r() * Ld, s = G.surfaceAt(H, x, y); if (s === 'rough' && r() < 0.5 || s === 'deep') tufts.push([x, y, 0.5 + r() * 0.6]); }
    const inst = (geo, mat, list, sc) => { const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)); const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(); list.forEach((p, i) => { qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (p[0] * 13.1 + p[1] * 7.7) % 6.28); m4.compose(V3(p[0], p[1], hAt(p[0], p[1]) - 0.05), qq, new THREE.Vector3(p[p.length - 1] * sc, p[p.length - 1] * sc, p[p.length - 1] * sc)); im.setMatrixAt(i, m4); }); im.count = list.length; im.full = list.length; holeGroup.add(im); return im; };
    const bushG = crossGeo(2.2, 1.5), cactG = crossGeo(1.2, 1.1), tuftG = crossGeo(0.9, 0.7);
    W.brush = [inst(bushG, mats.bush, bushes.filter(p => !p[2]), 1), inst(cactG, mats.cactus, bushes.filter(p => p[2]), 1), inst(tuftG, mats.tuft, tufts, 1)];
    // -- far hills ring
    const hr = [], hc = [], cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, rows = [1500, 1900, 2500], hn = 96, hcol = [new THREE.Color('#6f7d55'), new THREE.Color('#8797a0'), new THREE.Color('#a9b8c4')];
    for (let j = 0; j < rows.length; j++) for (let i = 0; i <= hn; i++) { const a = i / hn * 6.283, hgt = (j === 0 ? 10 : j === 1 ? 40 : 75) * (0.5 + 0.5 * G.fbm(Math.cos(a) * 3 + j * 9, Math.sin(a) * 3, 5, 4) + 0.5) - 6; hr.push(cx + Math.cos(a) * rows[j], hgt, -(cy + Math.sin(a) * rows[j])); hr.push(cx + Math.cos(a) * rows[j], -30, -(cy + Math.sin(a) * rows[j])); hc.push(hcol[j].r, hcol[j].g, hcol[j].b, hcol[j].r * 0.85, hcol[j].g * 0.85, hcol[j].b * 0.85); }
    const hi = []; for (let j = 0; j < rows.length; j++) for (let i = 0; i < hn; i++) { const a = (j * (hn + 1) + i) * 2; hi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hr, 3)); hg.setAttribute('color', new THREE.Float32BufferAttribute(hc, 3)); hg.setIndex(hi);
    const hills = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })); holeGroup.add(hills);
    // -- tee markers (painted longhorn-red blocks), flag, cup
    const th = H.teeHead, tmG = new THREE.CylinderGeometry(0.11, 0.13, 0.22, 10);
    [-1, 1].forEach(sd => { const x = H.tee.x + Math.cos(th) * 3.2 * sd + Math.sin(th) * 2.5, y = H.tee.y - Math.sin(th) * 3.2 * sd + Math.cos(th) * 2.5; const m = new THREE.Mesh(tmG, new THREE.MeshLambertMaterial({ color: 0xb02a2a })); m.position.copy(V3(x, y, G.heightAt(H, x, y) + 0.11)); m.castShadow = true; holeGroup.add(m); const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 6, 0, 6.3, 0, 1.6), new THREE.MeshLambertMaterial({ color: 0xf2efe6 })); cap.position.copy(m.position).add(new THREE.Vector3(0, 0.11, 0)); holeGroup.add(cap); });
    const flagG = new THREE.Group(); holeGroup.add(flagG); W.flagG = flagG;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 2.3, 8), new THREE.MeshLambertMaterial({ color: 0xf4f1e8 })); pole.position.y = 1.15; pole.castShadow = true; flagG.add(pole);
    const fg = new THREE.PlaneGeometry(0.62, 0.4, 12, 4); fg.translate(0.31, 0, 0);
    const flag = new THREE.Mesh(fg, new THREE.MeshLambertMaterial({ map: T.flag(num), side: THREE.DoubleSide })); flag.position.y = 2.08; flag.castShadow = true; flagG.add(flag); W.flag = flag; W.flagBase = fg.attributes.position.array.slice();
    const cup = new THREE.Mesh(new THREE.CircleGeometry(G.CUP_R * 1.05, 20), new THREE.MeshBasicMaterial({ color: 0x0c0f08, polygonOffset: true, polygonOffsetFactor: -3, depthWrite: false })); cup.renderOrder = 2;
    const liner = new THREE.Mesh(new THREE.RingGeometry(G.CUP_R * 1.05, G.CUP_R * 1.35, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -3, depthWrite: false, transparent: true, opacity: 0.85 })); liner.renderOrder = 2;
    const cupG = new THREE.Group(); cupG.add(cup); cupG.add(liner); holeGroup.add(cupG); W.cupG = cupG;
    // -- green read grid + flowing slope dots (hidden until putting)
    W.buildGreenGrid();
    W.setQuality(W.q, true);
  };
  W.setPin = (pin) => {
    const H = W.hole, z = G.heightAt(H, pin.x, pin.y), n = G.normalAt(H, pin.x, pin.y);
    W.pin = pin; W.flagG.position.copy(V3(pin.x, pin.y, z));
    W.cupG.position.copy(V3(pin.x, pin.y, z + 0.004)); W.cupG.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n[0], n[2], -n[1]));
    if (W.gridG) W.buildGreenGrid();
  };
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
    const FN = 240, fp = new Float32Array(FN * 3), fd = []; for (let i = 0; i < FN; i++) fd.push({ x: 0, y: 0, life: 0 });
    const fgeo = new THREE.BufferGeometry(); fgeo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    const flow = new THREE.Points(fgeo, new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, color: 0xffffff, map: T.soft, transparent: true, depthWrite: false, opacity: 0.95 }));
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
    for (let i = 3; i <= land; i += 3) pts.push(...V3(samples[i * 3], samples[i * 3 + 1], samples[i * 3 + 2]).toArray());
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
  W.setBall = (x, y, z, cam, color) => {
    W.ball.position.copy(V3(x, y, z + G.BALL_R));
    // keep the ball readable at distance: at least ~2.5 px radius
    const d = cam ? cam.position.distanceTo(W.ball.position) : 10, px = cam ? (window.innerHeight / 2) / Math.tan(cam.fov * Math.PI / 360) : 800;
    const s = Math.max(1, (W.ballPx || 2.6) * d / px / G.BALL_R); W.ball.scale.setScalar(s);
    const H = W.hole, g = H ? (G.surfaceAt(H, x, y) === 'water' ? H.waterLevel : G.heightAt(H, x, y)) : 0, hag = Math.max(0, z - g);
    W.blob.position.copy(V3(x, y, g + 0.03)); const bs = Math.max(G.BALL_R * 1.4 * s, 0.06 + hag * 0.03); W.blob.scale.setScalar(bs); W.blob.material.opacity = clamp(0.55 - hag * 0.012, 0.12, 0.55);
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
    W.t += dt; skyU.time.value = W.t; if (W.water) W.water.material.uniforms.time.value = W.t;
    sky.position.copy(cam.position);
    // shadow box follows the camera's focus
    if (W.focus) { sun.target.position.copy(W.focus); sun.position.copy(W.focus).addScaledVector(SUN3, 120); }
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
    W.q = q;
    renderer.shadowMap.enabled = q < 3; sun.castShadow = q < 3;
    if (q >= 1 && sun.shadow.mapSize.x > 512) { sun.shadow.mapSize.set(512, 512); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    if (W.treeMeshes) W.treeMeshes.forEach(m => { m.count = q >= 2 ? Math.round(m.full * 0.7) : m.full; });
    if (W.brush) W.brush.forEach((m, i) => { m.visible = q < 2 || i < 2; if (q >= 3) m.visible = false; });
    if (W.water) W.water.material.uniforms.hq.value = q >= 2 ? 0 : 1;
  };
  return W;
}
