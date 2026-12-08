// Lone Star Links — the putting venue round a putting hole (round 11): the holes sit side by side on one landscaped site, so the
// hole before and the hole after are drawn beside this one; a painted tee box with the hole number and name; a hole-marker post with
// drink holders by the tee; clipped shrubs (azaleas on Azalea Bend); palms between the holes (billboards, placed by world.js from
// venueLayout); string lights on poles along the sides; a patio with a big screen beyond the far end; a sighting pole on the Alps;
// tiered stadium seating with a crowd and a big screen on The Stadium. Scenery only: nothing here touches the ball.
// Static props are merged into a few vertex-coloured meshes to keep draw calls low.
import * as THREE from './three.module.min.js';

const G = window.Golf;
const V3 = (x, y, z) => new THREE.Vector3(x, z, -y);
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const col = c => new THREE.Color(c);
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
// a bag of coloured shapes merged into one mesh (non-indexed: position, normal, color)
function Bag() {
  const P = [], N = [], C = [];
  return {
    add(geo, m4, c) { const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(m4); if (!g.attributes.normal) g.computeVertexNormals(); const p = g.attributes.position.array, n = g.attributes.normal.array, cc = col(c);
      for (let i = 0; i < p.length; i++) { P.push(p[i]); N.push(n[i]); } for (let i = 0; i < p.length / 3; i++) C.push(cc.r, cc.g, cc.b); geo.dispose(); if (g !== geo) g.dispose(); },
    mesh(mat) { if (!P.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return new THREE.Mesh(g, mat); }
  };
}
const M4 = (x, y, z, ry, sx, sy, sz) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry || 0), new THREE.Vector3(sx || 1, sy || 1, sz || 1));

// where the neighbouring holes, the palms and the far trees go (world.js plants the billboards; buildVenue draws the rest)
export function venueLayout(H) {
  const n = H.n, b = H.bounds, D = H.def, base = n - n % 9, pv = base + (n % 9 + 8) % 9, nx = base + (n % 9 + 1) % 9; // neighbours: the holes before and after in the same nine (round 13: four nines)
  const gapL = D.stadium || G.PUTT.holes[pv].stadium ? 4 : -1.2, gapR = D.stadium || G.PUTT.holes[nx].stadium ? 4 : -1.2; // bounds carry ~4 m of path and lawn: a negative gap sets the holes ~5.5 m apart
  const L = G.hole(pv, 'putt'), R = G.hole(nx, 'putt');
  const nbs = [{ H: L, ox: b.x0 - gapL - L.bounds.x1, oy: -1.5 }, { H: R, ox: b.x1 + gapR - R.bounds.x0, oy: 1.5 }];
  const r = rnd(H.seed * 7 + 3), palms = [], oaks = [];
  const clear = (x, y) => G.playE(H, x, y) > H.bankW + 2.2 && nbs.every(nb => G.playE(nb.H, x - nb.ox, y - nb.oy) > nb.H.bankW + 2.2);
  [b.x0 - gapL / 2, b.x1 + gapR / 2].forEach(x0 => { for (let y = b.y0 + 2.5; y < b.y1 + 2; y += 5 + r() * 2) for (let dx = 0; dx <= 2.4; dx += 0.4) { const x = x0 + (dx % 0.8 ? dx / 2 : -dx / 2); if (clear(x, y)) { palms.push([x, y, 5.5 + r() * 3]); break; } } });
  for (let x = b.x0 - 4; x <= b.x1 + 4; x += 5.5 + r() * 2) palms.push([x, b.y1 + 4.5 + r(), 6 + r() * 3]); // a row of palms across the back, in front of the patio
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; for (let k = 0; k < 46; k++) { const a = k / 46 * 6.283 + r() * 0.1, d = 62 + r() * 40; oaks.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 1.2, 8 + r() * 5]); }
  // Dec 8 2026: shrub spots on the lawn just beyond the paths (world.js plants photo shrubs there when the art is loaded; else buildVenue draws balls)
  const shrubs = [], rs = rnd(H.seed * 13 + 5), e0 = H.bankW + 0.28 + 1.8, e1 = e0 + 0.35, R2 = D.azalea ? 1.15 : 1.9;
  for (let y = b.y0 + 0.4; y < b.y1 - 0.4; y += 0.45) for (let x = b.x0 + 0.4; x < b.x1 - 0.4; x += 0.45) { const e = G.playE(H, x, y); if (e < e0 || e > e1 || G.surfaceAt(H, x, y) === 'water' || Math.hypot(x - H.tee.x, y - H.tee.y) < 2.2) continue; if (shrubs.some(p => Math.hypot(p[0] - x, p[1] - y) < R2)) continue;
    const k = D.azalea ? (rs() < 0.8 ? 'shrubazalea' : 'shrubbox') : D.site === 'park' ? (rs() < 0.55 ? 'shrubflower' : 'shrubbox') : D.site === 'texas' ? 'shrubtexas' : 'shrubbox'; shrubs.push([x, y, k, 0.75 + rs() * 0.3]); if (shrubs.length > 90) break; }
  return { nbs, palms, oaks, shrubs };
}

// one neighbouring hole: a 0.3 m height mesh (its play surface, wrinkles, edging and a lawn margin) painted with a 0.08 m surface map,
// softened, so every boundary is a smooth curve (round 11b: per-vertex colours on the 0.3 m grid drew stair-stepped edges)
function neighbourMesh(N, ox, oy, H, holeTex) {
  const b = N.bounds, st = 0.3, nx = Math.ceil((b.x1 - b.x0) / st) + 1, ny = Math.ceil((b.y1 - b.y0) / st) + 1;
  const sat = c => { const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; return new THREE.Color(Math.max(0, l + (c.r - l) * 1.3), Math.max(0, l + (c.g - l) * 1.3), Math.max(0, l + (c.b - l) * 1.3)); }; // the terrain shader's saturation lift
  const C = {}; Object.entries({ greenL: '#a6cc5c', greenD: '#9ac355', fairL: '#8cbd50', fairD: '#7aac44', bank: '#6fa848', rail: '#cdc5b1', sand: '#f6ebcc', path: '#e6dfcf', tee: '#2f7a3a', rough: '#5e9640', water: '#2f5c5a' }).forEach(([k, v]) => { const c = sat(col(v)); C[k] = [Math.round(Math.min(1, c.convertLinearToSRGB().r) * 255), Math.round(Math.min(1, c.g) * 255), Math.round(Math.min(1, c.b) * 255)]; });
  const R = 0.08, tw = Math.ceil((b.x1 - b.x0) / R), th = Math.ceil((b.y1 - b.y0) / R), im = { data: new Uint8Array(tw * th * 4) }, raw = new Float32Array(tw * th * 3), al = new Float32Array(tw * th);
  for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) { const x = b.x0 + (i + 0.5) * R, y = b.y1 - (j + 0.5) * R, s = G.surfaceAt(N, x, y), e = G.playE(N, x, y);
    let c = C.rough; if (s === 'green') c = ((Math.floor(x / 1.9) + Math.floor(y / 1.9)) & 1) ? C.greenL : C.greenD; else if (s === 'fairway' || s === 'tee') c = (Math.floor(y / 1.3) & 1) ? C.fairL : C.fairD; else if (s === 'bank') c = C.bank; else if (s === 'rail') c = C.rail; else if (s === 'sand') c = C.sand; else if (s === 'path') c = C.path; else if (s === 'water') c = C.water; else if (e < N.bankW + 1.6) c = C.path;
    const k = (j * tw + i) * 3; raw[k] = c[0]; raw[k + 1] = c[1]; raw[k + 2] = c[2]; al[j * tw + i] = s === 'water' || e < N.bankW + 1.6 ? 255 : 0; }
  for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) { let r = 0, g = 0, bb = 0, aa = 0, n = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = Math.min(th - 1, Math.max(0, j + dj)), ii = Math.min(tw - 1, Math.max(0, i + di)), k = (jj * tw + ii) * 3; r += raw[k]; g += raw[k + 1]; bb += raw[k + 2]; aa += al[jj * tw + ii]; n++; } const o = (j * tw + i) * 4; im.data[o] = r / n; im.data[o + 1] = g / n; im.data[o + 2] = bb / n; im.data[o + 3] = aa / n; }
  const tex = new THREE.DataTexture(im.data, tw, th, THREE.RGBAFormat); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true; holeTex.push(tex); // a DataTexture keeps the colour under alpha 0 (a canvas would premultiply it to black and fringe the edge)
  const keep = new Uint8Array(nx * ny), pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = Math.min(b.x1, b.x0 + i * st), y = Math.min(b.y1, b.y0 + j * st), k = j * nx + i, e = G.playE(N, x, y), wet = G.surfaceAt(N, x, y) === 'water';
    keep[k] = (e < N.bankW + 2.6 || wet) && G.playE(H, x + ox, y + oy) > H.bankW + 2.0 ? 1 : 0; // a margin round it; the visible edge is the texture's smooth alpha outline (the path's outer edge), not the mesh grid
    let h = G.heightAt(N, x, y); if (wet) h = -0.025; h = Math.max(h, -0.03);
    const p = V3(x + ox, y + oy, h + 0.012); pos[k * 3] = p.x; pos[k * 3 + 1] = p.y; pos[k * 3 + 2] = p.z; uv[k * 2] = (x - b.x0) / (tw * R); uv[k * 2 + 1] = (b.y1 - y) / (th * R); }
  const idx = []; for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, c = a + nx; if (keep[a] && keep[a + 1] && keep[c] && keep[c + 1]) idx.push(a, a + 1, c, a + 1, c + 1, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })); m.receiveShadow = true; m.userData.thin = true; return m;
}

export function buildVenue(ctx) {
  const { H, num, group, holeTex, hAt } = ctx, D = H.def, b = H.bounds, lay = ctx.layout || venueLayout(H), r = rnd(H.seed * 13 + 1);
  const bag = Bag(), lam = new THREE.MeshLambertMaterial({ vertexColors: true });
  const th = H.teeHead, fwd = [Math.sin(th), Math.cos(th)], left = [-Math.cos(th), Math.sin(th)], tx = H.tee.x, ty = H.tee.y, tz = G.heightAt(H, tx, ty);
  const ground = (x, y) => hAt(x, y);
  // -- neighbouring holes (the course carries on either side), each with its flag and tee mat
  lay.nbs.forEach(nb => { group.add(neighbourMesh(nb.H, nb.ox, nb.oy, H, holeTex)); const p = nb.H.def.pins[0], z = G.heightAt(nb.H, p[0], p[1]) + 0.012;
    bag.add(new THREE.CylinderGeometry(0.012, 0.012, 1.15, 6), M4(p[0] + nb.ox, p[1] + nb.oy, z + 0.575), '#f4f2ea');
    bag.add(new THREE.BoxGeometry(0.32, 0.2, 0.01), M4(p[0] + nb.ox + 0.16, p[1] + nb.oy, z + 1.03), '#d32f2f');
    bag.add(new THREE.CylinderGeometry(0.06, 0.06, 0.004, 14), M4(p[0] + nb.ox, p[1] + nb.oy, z + 0.003), '#0c0f08');
    bag.add(new THREE.BoxGeometry(0.84, 0.01, 0.6), M4(nb.H.tee.x + nb.ox, nb.H.tee.y + nb.oy, G.heightAt(nb.H, nb.H.tee.x, nb.H.tee.y) + 0.018, nb.H.teeHead), '#2f7a3a'); });
  // -- painted tee box: hole number and name on the turf behind the tee mat, reading from the player's side
  { const name = (H.name || '').toUpperCase(), t = canvasTex(1024, 256, (x, w, h) => { x.clearRect(0, 0, w, h); x.strokeStyle = 'rgba(255,255,255,0.92)'; x.lineWidth = 10; x.strokeRect(14, 14, w - 28, h - 28);
      x.fillStyle = 'rgba(255,255,255,0.95)'; x.textAlign = 'center'; x.textBaseline = 'middle'; let fs = 120; x.font = 'italic 900 ' + fs + 'px system-ui, sans-serif'; const txt = num + '  ' + name; while (x.measureText(txt).width > w - 90 && fs > 40) { fs -= 6; x.font = 'italic 900 ' + fs + 'px system-ui, sans-serif'; } x.fillText(txt, w / 2, h / 2 + 6); });
    holeTex.push(t); const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshLambertMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    pl.rotation.x = -Math.PI / 2; pl.rotation.z = -th; const px = tx - fwd[0] * 0.78, py = ty - fwd[1] * 0.78; pl.position.copy(V3(px, py, G.heightAt(H, px, py) + 0.006)); pl.renderOrder = 2; pl.userData.thin = true; group.add(pl); }
  // -- hole-marker post with two drink holders, just off the tee on the left
  { const w0 = D.route[0][2] + H.bankW + 0.28 + 0.55, px = tx + left[0] * w0 + fwd[0] * 0.5, py = ty + left[1] * w0 + fwd[1] * 0.5, pz = ground(px, py), ry = -th;
    bag.add(new THREE.BoxGeometry(0.1, 1.05, 0.1), M4(px, py, pz + 0.525, -th), '#5b4632');
    bag.add(new THREE.BoxGeometry(0.66, 0.48, 0.05), M4(px, py, pz + 1.22, -th), '#3e2f22');
    [-1, 1].forEach(sd => { const hx = px + left[0] * 0.11 * sd, hy = py + left[1] * 0.11 * sd; bag.add(new THREE.CylinderGeometry(0.048, 0.04, 0.11, 12), M4(hx, hy, pz + 0.8), '#2a2d30'); bag.add(new THREE.CylinderGeometry(0.036, 0.036, 0.004, 12), M4(hx, hy, pz + 0.857), '#0b0c0d'); bag.add(new THREE.BoxGeometry(0.06, 0.03, 0.03), M4(px + left[0] * 0.07 * sd, py + left[1] * 0.07 * sd, pz + 0.79, -th), '#2a2d30'); });
    const par = H.par, ft = H.feet, t = canvasTex(512, 384, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#1f5a2c'); g.addColorStop(1, '#123d1c'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.strokeStyle = '#ffcf3f'; x.lineWidth = 12; x.strokeRect(10, 10, w - 20, h - 20);
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = 'italic 900 170px system-ui, sans-serif'; x.fillText(String(num), w / 2, 175); let fs = 52; x.font = 'italic 900 ' + fs + 'px system-ui, sans-serif'; const nm = (H.name || '').toUpperCase(); while (x.measureText(nm).width > w - 50 && fs > 26) { fs -= 3; x.font = 'italic 900 ' + fs + 'px system-ui, sans-serif'; } x.fillText(nm, w / 2, 262);
      x.fillStyle = '#ffcf3f'; x.font = '900 44px system-ui, sans-serif'; x.fillText('PAR ' + par + ' · ' + ft + ' FT', w / 2, 330); });
    holeTex.push(t); const face = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.43), new THREE.MeshLambertMaterial({ map: t })); face.position.copy(V3(px - fwd[0] * 0.027, py - fwd[1] * 0.027, pz + 1.22)); face.rotation.y = ry; face.userData.thin = true; group.add(face); }
  // -- clipped shrubs on the lawn just beyond the paths (azaleas in flower on Azalea Bend)
  if (!lay.shrubsDone) { const pts = [], e0 = H.bankW + 0.28 + 1.8, e1 = e0 + 0.35, R2 = D.azalea ? 1.15 : 1.9;
    for (let y = b.y0 + 0.4; y < b.y1 - 0.4; y += 0.45) for (let x = b.x0 + 0.4; x < b.x1 - 0.4; x += 0.45) { const e = G.playE(H, x, y); if (e < e0 || e > e1 || G.surfaceAt(H, x, y) === 'water' || Math.hypot(x - tx, y - ty) < 2.2) continue; if (pts.some(p => Math.abs(p[0] - x) < R2 && Math.abs(p[1] - y) < R2 && Math.hypot(p[0] - x, p[1] - y) < R2)) continue; pts.push([x, y]); if (pts.length > 90) break; }
    if (pts.length) { const geo = new THREE.IcosahedronGeometry(1, 1), im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff }), pts.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
      const az = ['#e8418f', '#f26fb0', '#ffffff', '#c22d7a', '#f59ac6'];
      pts.forEach((p, i) => { const s = (D.azalea ? 0.42 : 0.34) + r() * 0.14; m.compose(V3(p[0], p[1], ground(p[0], p[1]) + s * 0.55), q, new THREE.Vector3(s, s * 0.8, s)); im.setMatrixAt(i, m); const fl = ['#ff5a5f', '#ffd23f', '#ffffff', '#ff8fd0', '#7bd3ff'], dry = ['#5f7a33', '#6b8438', '#55702c']; c.set(D.azalea && r() < 0.8 ? az[(r() * az.length) | 0] : D.site === 'park' && r() < 0.55 ? fl[(r() * fl.length) | 0] : D.site === 'texas' ? dry[(r() * dry.length) | 0] : r() < 0.5 ? '#3f7d2a' : '#356f23'); /* Putt Park: flower beds; Texas Nine: dry olive brush */ im.setColorAt(i, c); });
      im.castShadow = true; im.receiveShadow = true; im.userData.thin = true; group.add(im); } }
  // -- string lights on poles along both sides and across the back
  { const poles = [], wires = [], bulbs = [], sides = [b.x0 + 0.9, b.x1 - 0.9];
    sides.forEach(x => { const row = []; for (let y = b.y0 + 3; y <= b.y1 - 0.8; y += 6.5) { if (G.surfaceAt(H, x, y) === 'water' || G.playE(H, x, y) < H.bankW + 1.7) continue; row.push([x, y]); } poles.push(row); });
    const back = [[sides[0], b.y1 - 0.8], [sides[1], b.y1 - 0.8]].filter(p => G.surfaceAt(H, p[0], p[1]) !== 'water' && G.playE(H, p[0], p[1]) > H.bankW + 1.7);
    const runs = poles.concat(back.length === 2 ? [back] : []);
    runs.forEach(row => row.forEach(p => bag.add(new THREE.CylinderGeometry(0.045, 0.06, 3.2, 6), M4(p[0], p[1], ground(p[0], p[1]) + 1.6), '#3b3f44')));
    runs.forEach(row => { for (let k = 0; k < row.length - 1; k++) { const a = row[k], c = row[k + 1], za = ground(a[0], a[1]) + 3.1, zc = ground(c[0], c[1]) + 3.1, L = Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.max(4, Math.round(L / 0.55)); let prev = null;
      for (let i = 0; i <= n; i++) { const u = i / n, x = a[0] + (c[0] - a[0]) * u, y = a[1] + (c[1] - a[1]) * u, z = za + (zc - za) * u - Math.sin(u * Math.PI) * Math.min(0.7, L * 0.08), p = V3(x, y, z); if (prev) wires.push(prev.x, prev.y, prev.z, p.x, p.y, p.z); prev = p; if (i > 0 && i < n) bulbs.push(V3(x, y, z - 0.07)); } } });
    if (wires.length) { const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)); group.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2b2b2b }))); }
    if (bulbs.length) { const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.05, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff1c4').multiplyScalar(1.6) }), bulbs.length), m = new THREE.Matrix4(); bulbs.forEach((p, i) => { m.makeTranslation(p.x, p.y, p.z); im.setMatrixAt(i, m); }); im.userData.thin = true; group.add(im); } }
  // -- the patio with a big screen beyond the far end
  { const cx = (b.x0 + b.x1) / 2, py = b.y1 + 9.5, pz = -0.04;
    bag.add(new THREE.BoxGeometry(15, 0.3, 6.5), M4(cx, py, pz + 0.15), '#b98a5a');
    for (let k = -2; k <= 2; k++) { const x = cx + k * 2.8, y = py - 0.6 + (k & 1) * 0.9; bag.add(new THREE.CylinderGeometry(0.45, 0.45, 0.05, 14), M4(x, y, pz + 1.05), '#f2efe6'); bag.add(new THREE.CylinderGeometry(0.04, 0.04, 0.75, 6), M4(x, y, pz + 0.68), '#3b3f44');
      bag.add(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6), M4(x, y, pz + 1.45), '#e8e4d8'); bag.add(new THREE.ConeGeometry(1.25, 0.5, 10), M4(x, y, pz + 2.55), ['#c8202c', '#f3efe4', '#1f5fbf', '#f3efe4', '#ffb703'][k + 2]); }
    for (let k = -3; k <= 3; k++) bag.add(new THREE.BoxGeometry(1.6, 0.45, 0.5), M4(cx + k * 2.1, py - 3.4, pz + 0.23), '#7a5a3a'); // planters along the front
    for (let k = -3; k <= 3; k++) bag.add(new THREE.IcosahedronGeometry(0.32, 1), M4(cx + k * 2.1, py - 3.4, pz + 0.62, 0, 2.2, 0.9, 0.9), '#3f7d2a');
    const sx = cx, sy = py + 2.6, sz = pz + 1.6; bag.add(new THREE.BoxGeometry(0.16, 4.4, 0.16), M4(sx - 2.9, sy, sz + 0.6), '#25282c'); bag.add(new THREE.BoxGeometry(0.16, 4.4, 0.16), M4(sx + 2.9, sy, sz + 0.6), '#25282c'); bag.add(new THREE.BoxGeometry(6.2, 3.6, 0.22), M4(sx, sy + 0.08, sz + 1.9), '#16181b');
    const course = (['famous', 'classic', 'texas', 'park'].map(k => G.PCOURSES[k]).find(c => c.holes.indexOf(H.n) >= 0) || G.PCOURSES.famous).short;
    const t = canvasTex(1024, 576, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0f3d6e'); g.addColorStop(1, '#0a2340'); x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.fillStyle = '#ffcf3f'; x.textAlign = 'center'; x.font = 'italic 900 92px system-ui, sans-serif'; x.fillText('LONE STAR LINKS', w / 2, 140); x.fillStyle = '#fff'; x.font = '900 60px system-ui, sans-serif'; x.fillText(course, w / 2, 250);
      x.fillStyle = '#7fd4ff'; x.font = 'italic 900 78px system-ui, sans-serif'; let nm = 'HOLE ' + num + ' · ' + (H.name || '').toUpperCase(), fs = 78; while (x.measureText(nm).width > w - 80 && fs > 40) { fs -= 4; x.font = 'italic 900 ' + fs + 'px system-ui, sans-serif'; } x.fillText(nm, w / 2, 400); x.fillStyle = '#fff'; x.font = '900 52px system-ui, sans-serif'; x.fillText('PAR ' + H.par, w / 2, 500); });
    holeTex.push(t); const scr = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 3.26), new THREE.MeshBasicMaterial({ map: t, toneMapped: false, color: new THREE.Color(0.92, 0.92, 0.92) })); scr.position.copy(V3(sx, sy - 0.04, sz + 1.9)); group.add(scr); }
  // -- Alps: the sighting pole on the hill
  if (D.marker) { const [mx, my] = D.marker, mz = ground(mx, my); for (let k = 0; k < 6; k++) bag.add(new THREE.CylinderGeometry(0.035, 0.035, 0.4, 8), M4(mx, my, mz + 0.2 + k * 0.4), k & 1 ? '#f4f2ea' : '#d32f2f'); bag.add(new THREE.SphereGeometry(0.1, 10, 8), M4(mx, my, mz + 2.45), '#ffcf3f'); }
  // -- The Stadium: a horseshoe of stepped seating round the arena, open to the tee, a crowd and a big screen
  if (D.stadium) { const gc = D.areas[0], cx = gc[0], cy = gc[1], r0 = Math.max(gc[2], gc[3]) + H.bankW + 0.28 + 0.9, rows = 7, dep = 0.85, rise = 0.42, a0 = -Math.PI / 2 + 0.85, a1 = 1.5 * Math.PI - 0.85, segs = 54;
    const sb = Bag(), crowdP = [], crowdC = [], pal = ['#f4f4f4', '#e53935', '#1e63d6', '#ffcf3f', '#43a047', '#fb8c00', '#26262e', '#8e24aa'];
    for (let k = 0; k < rows; k++) { const ri = r0 + k * dep, hz = (k + 1) * rise; for (let s = 0; s < segs; s++) { const u0 = a0 + (a1 - a0) * s / segs, u1 = a0 + (a1 - a0) * (s + 1) / segs, um = (u0 + u1) / 2, len = (ri + dep / 2) * (u1 - u0) + 0.02;
        const x = cx + Math.cos(um) * (ri + dep / 2), y = cy + Math.sin(um) * (ri + dep / 2), yaw = um + Math.PI / 2; // box depth runs radially
        sb.add(new THREE.BoxGeometry(len, hz, dep), M4(x, y, -0.04 + hz / 2, yaw), k % 2 ? '#2f6db5' : '#e9e4d8');
        for (let c = 0; c < 3; c++) { if (r() < 0.1) continue; const ua = u0 + (u1 - u0) * (c + 0.5) / 3, rr = ri + dep * 0.55; crowdP.push(V3(cx + Math.cos(ua) * rr, cy + Math.sin(ua) * rr, hz + 0.3 - 0.04)); crowdC.push(col(pal[(r() * pal.length) | 0])); } } }
    for (let s = 0; s < segs; s++) { const um = a0 + (a1 - a0) * (s + 0.5) / segs, rr = r0 + rows * dep + 0.1, len = rr * (a1 - a0) / segs + 0.02; sb.add(new THREE.BoxGeometry(len, rows * rise + 0.9, 0.2), M4(cx + Math.cos(um) * rr, cy + Math.sin(um) * rr, -0.04 + (rows * rise + 0.9) / 2, um + Math.PI / 2), '#8f9aa6'); } // back wall
    for (let s = 0; s < segs; s++) { const um = a0 + (a1 - a0) * (s + 0.5) / segs, rr = r0 - 0.08, len = rr * (a1 - a0) / segs + 0.02; sb.add(new THREE.BoxGeometry(len, 0.55, 0.12), M4(cx + Math.cos(um) * rr, cy + Math.sin(um) * rr, 0.24, um + Math.PI / 2), '#1f4a2a'); } // green front rail
    const sm = sb.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })); sm.castShadow = true; sm.receiveShadow = true; group.add(sm);
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(crowdP.flatMap(v => [v.x, v.y, v.z]), 3)); cg.setAttribute('color', new THREE.Float32BufferAttribute(crowdC.flatMap(c => [c.r, c.g, c.b]), 3));
    group.add(new THREE.Points(cg, new THREE.PointsMaterial({ size: 0.5, vertexColors: true, map: ctx.soft, transparent: true, alphaTest: 0.3 })));
    const rr = r0 + rows * dep + 0.6, bx = cx, by = cy + rr, bz = rows * rise + 1.2; bag.add(new THREE.BoxGeometry(5.4, 3.1, 0.25), M4(bx, by + 0.15, bz + 1.6), '#16181b'); bag.add(new THREE.BoxGeometry(0.2, bz + 0.2, 0.2), M4(bx - 2.2, by + 0.2, (bz + 0.2) / 2 - 0.04), '#25282c'); bag.add(new THREE.BoxGeometry(0.2, bz + 0.2, 0.2), M4(bx + 2.2, by + 0.2, (bz + 0.2) / 2 - 0.04), '#25282c');
    const t = canvasTex(1024, 576, (x, w, h) => { x.fillStyle = '#101a2c'; x.fillRect(0, 0, w, h); x.textAlign = 'center'; x.fillStyle = '#ffcf3f'; x.font = 'italic 900 120px system-ui, sans-serif'; x.fillText('QUIET', w / 2, 200); x.fillText('PLEASE!', w / 2, 330); x.fillStyle = '#7fd4ff'; x.font = '900 64px system-ui, sans-serif'; x.fillText('HOLE ' + num + ' · PAR ' + H.par, w / 2, 470); });
    holeTex.push(t); const scr = new THREE.Mesh(new THREE.PlaneGeometry(5.1, 2.87), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); scr.position.copy(V3(bx, by - 0.04, bz + 1.6)); group.add(scr); }
  const pm = bag.mesh(lam); if (pm) { pm.castShadow = true; pm.receiveShadow = true; pm.userData.thin = true; group.add(pm); }
}
