// Lone Star Links — procedural textures, drawn once at boot into canvases (seamless tiles), plus the painted-art data swap:
// window.ART.tex.<name> (grass_fairway, grass_rough, green, sand, bark, leaves, water_normal, sky) replaces the drawn image.
import * as THREE from './three.module.min.js';

function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// periodic value noise so tiles wrap without seams
function tnoise(size, period, seed) {
  const R = rnd(seed), g = new Float32Array(period * period); for (let i = 0; i < g.length; i++) g[i] = R();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = x / size * period, fy = y / size * period, xi = Math.floor(fx), yi = Math.floor(fy), u = fx - xi, v = fy - yi;
    const s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v), x1 = (xi + 1) % period, y1 = (yi + 1) % period;
    const a = g[yi * period + xi], b = g[yi * period + x1], c = g[y1 * period + xi], d = g[y1 * period + x1];
    out[y * size + x] = a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
  }
  return out;
}
function fbmT(size, base, oct, seed) { const out = new Float32Array(size * size); let amp = 1, tot = 0; for (let o = 0; o < oct; o++) { const n = tnoise(size, base << o, seed + o * 31); for (let i = 0; i < out.length; i++) out[i] += n[i] * amp; tot += amp; amp *= 0.55; } for (let i = 0; i < out.length; i++) out[i] /= tot; return out; }
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; }
function fillNoise(c, n, f) { const x = c.getContext('2d'), w = c.width, h = c.height, im = x.createImageData(w, h), d = im.data; for (let i = 0; i < w * h; i++) { const col = f(n[i], i % w, (i / w) | 0); d[i * 4] = col[0]; d[i * 4 + 1] = col[1]; d[i * 4 + 2] = col[2]; d[i * 4 + 3] = col[3] == null ? 255 : col[3]; } x.putImageData(im, 0, 0); }
const mix = (a, b, t) => a + (b - a) * t;
// grass blades drawn with wrap-around so the tile stays seamless
function blades(c, n, len, wid, cols, seed, alpha) {
  const x = c.getContext('2d'), R = rnd(seed), S = c.width;
  for (let i = 0; i < n; i++) {
    const px = R() * S, py = R() * S, a = -Math.PI / 2 + (R() - 0.5) * 1.1, l = len * (0.5 + R()), col = cols[(R() * cols.length) | 0];
    x.strokeStyle = col; x.globalAlpha = alpha * (0.5 + R() * 0.5); x.lineWidth = wid * (0.6 + R() * 0.8); x.lineCap = 'round';
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { const sx = px + ox, sy = py + oy; if (sx < -l || sx > S + l || sy < -l || sy > S + l) continue; x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(a) * l, sy + Math.sin(a) * l); x.stroke(); }
  }
  x.globalAlpha = 1;
}
function speckle(c, n, r, cols, seed, alpha) { const x = c.getContext('2d'), R = rnd(seed), S = c.width; for (let i = 0; i < n; i++) { x.fillStyle = cols[(R() * cols.length) | 0]; x.globalAlpha = alpha * (0.4 + R() * 0.6); const px = R() * S, py = R() * S, rr = r * (0.4 + R()); x.beginPath(); x.arc(px, py, rr, 0, 6.283); x.fill(); } x.globalAlpha = 1; }

function grassTex(size, base, dark, light, bladeN, bladeL, seed) {
  const c = canvas(size), n = fbmT(size, 4, 4, seed), n2 = tnoise(size, 32, seed + 9);
  fillNoise(c, n, (v, x, y) => { const t = v * 0.8 + n2[y * size + x] * 0.2; return [mix(dark[0], light[0], t), mix(dark[1], light[1], t), mix(dark[2], light[2], t)]; });
  blades(c, bladeN, bladeL, 1.3, base, seed + 1, 0.55);
  return c;
}
function sandTex(size, seed) {
  const c = canvas(size), n = fbmT(size, 8, 4, seed), rip = tnoise(size, 16, seed + 3);
  fillNoise(c, n, (v, x, y) => { const r = Math.sin((y / size) * 6.283 * 22 + rip[y * size + x] * 5) * 0.5 + 0.5, t = v * 0.75 + r * 0.12 + Math.random() * 0.13; return [mix(198, 236, t), mix(176, 214, t), mix(136, 172, t)]; });
  speckle(c, 2600, 0.9, ['#8f7a5c', '#fff4dc', '#a58d6b', '#6e5d46'], seed + 4, 0.5);
  return c;
}
function concreteTex(size, seed) { const c = canvas(size), n = fbmT(size, 8, 4, seed); fillNoise(c, n, (v) => { const t = v * 0.8 + Math.random() * 0.2; return [mix(150, 196, t), mix(146, 190, t), mix(136, 178, t)]; }); const x = c.getContext('2d'); x.strokeStyle = 'rgba(70,64,56,0.5)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, size / 2); x.lineTo(size, size / 2); x.stroke(); speckle(c, 900, 0.8, ['#6d665c', '#d8d2c4'], seed + 2, 0.5); return c; }
function macroTex(size, seed) { const c = canvas(size), n = fbmT(size, 4, 5, seed), m = fbmT(size, 3, 3, seed + 50); fillNoise(c, n, (v, x, y) => [v * 255, m[y * size + x] * 255, Math.random() * 255]); return c; }
function waterNormal(size, seed) {
  const h = fbmT(size, 8, 4, seed), c = canvas(size);
  fillNoise(c, h, (v, x, y) => { const xl = (x + size - 1) % size, xr = (x + 1) % size, yu = (y + size - 1) % size, yd = (y + 1) % size; const dx = (h[y * size + xr] - h[y * size + xl]) * 6, dy = (h[yd * size + x] - h[yu * size + x]) * 6; const l = Math.hypot(dx, dy, 1); return [(-dx / l * 0.5 + 0.5) * 255, (-dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255]; });
  return c;
}
// leaf clusters on transparent canvases: color map (painted leaves can replace it) + the alpha mask
function leafCluster(size, kind, seed) {
  const c = canvas(size), x = c.getContext('2d'), R = rnd(seed);
  const pal = kind === 'oak' ? ['#2f4a1d', '#3b5a23', '#466b2a', '#2a3f18', '#557a32', '#5f8538'] : kind === 'mesq' ? ['#5d7a33', '#6f8c3c', '#7f9a45', '#4f6a2b', '#8aa64f', '#a0b45e'] : ['#4d6e2a', '#5b7d31'];
  const N = kind === 'oak' ? 900 : 1400;
  for (let i = 0; i < N; i++) {
    const a = R() * 6.283, d = Math.pow(R(), 0.7) * size * 0.46, px = size / 2 + Math.cos(a) * d, py = size / 2 + Math.sin(a) * d * 0.9;
    x.fillStyle = pal[(R() * pal.length) | 0]; x.save(); x.translate(px, py); x.rotate(R() * 6.283);
    if (kind === 'mesq') { x.beginPath(); x.ellipse(0, 0, size * 0.012, size * 0.004, 0, 0, 6.283); x.fill(); }
    else { x.beginPath(); x.ellipse(0, 0, size * 0.02, size * 0.011, 0, 0, 6.283); x.fill(); }
    x.restore();
  }
  // twigs
  x.strokeStyle = kind === 'mesq' ? '#3a2c1d' : '#2c2416'; x.lineWidth = size * 0.006;
  for (let i = 0; i < 10; i++) { const a = R() * 6.283; x.beginPath(); x.moveTo(size / 2, size / 2); x.lineTo(size / 2 + Math.cos(a) * size * 0.3, size / 2 + Math.sin(a) * size * 0.3); x.globalAlpha = 0.35; x.stroke(); }
  x.globalAlpha = 1;
  return c;
}
function frondTex(w, h, seed) {
  const c = canvas(w, h), x = c.getContext('2d'), R = rnd(seed);
  x.strokeStyle = '#6f6a3a'; x.lineWidth = 3; x.beginPath(); x.moveTo(w / 2, 0); x.lineTo(w / 2, h); x.stroke();
  for (let i = 0; i < 70; i++) { const t = i / 70, y = t * h, l = (w * 0.48) * Math.sin(Math.min(1, t * 1.4 + 0.1) * Math.PI) * (0.8 + R() * 0.25); x.strokeStyle = ['#4f7a2c', '#5e8a33', '#3f6823', '#6c9440'][(R() * 4) | 0]; x.lineWidth = 2.2; x.beginPath(); x.moveTo(w / 2, y); x.quadraticCurveTo(w / 2 - l * 0.6, y + 6, w / 2 - l, y + 14); x.stroke(); x.beginPath(); x.moveTo(w / 2, y); x.quadraticCurveTo(w / 2 + l * 0.6, y + 6, w / 2 + l, y + 14); x.stroke(); }
  return c;
}
function barkTex(size, seed, light) {
  const c = canvas(size, size), n = tnoise(size, 8, seed), n2 = fbmT(size, 4, 3, seed + 1);
  fillNoise(c, n, (v, x, y) => { const s = Math.abs(Math.sin(x / size * 6.283 * 9 + n2[y * size + x] * 6)), t = v * 0.4 + s * 0.6; const b = light ? [96, 86, 74] : [56, 42, 30], l = light ? [150, 138, 120] : [104, 84, 62]; return [mix(b[0], l[0], t), mix(b[1], l[1], t), mix(b[2], l[2], t)]; });
  return c;
}
function palmBark(size) { const c = barkTex(size, 77, true), x = c.getContext('2d'); x.strokeStyle = 'rgba(60,50,40,0.6)'; x.lineWidth = 3; for (let y = 0; y < size; y += 10) { x.beginPath(); x.moveTo(0, y); x.lineTo(size, y + 3); x.stroke(); } return c; }
function bushTex(size, seed, kind) {
  const c = canvas(size), x = c.getContext('2d'), R = rnd(seed);
  if (kind === 'cactus') { // prickly pear pads
    for (let i = 0; i < 9; i++) { const px = size * (0.3 + R() * 0.4), py = size * (0.35 + R() * 0.55), r = size * (0.09 + R() * 0.06); x.fillStyle = ['#5f7f3d', '#6d8c45', '#55743a'][(R() * 3) | 0]; x.beginPath(); x.ellipse(px, py, r * 0.8, r, (R() - 0.5) * 1.2, 0, 6.283); x.fill(); x.fillStyle = 'rgba(255,240,200,0.6)'; for (let k = 0; k < 6; k++) { x.fillRect(px + (R() - 0.5) * r, py + (R() - 0.5) * r * 1.4, 1.5, 1.5); } }
    return c;
  }
  if (kind === 'tuft') { // tall bunch grass
    for (let i = 0; i < 90; i++) { const bx = size * (0.25 + R() * 0.5), l = size * (0.4 + R() * 0.5), a = -Math.PI / 2 + (R() - 0.5) * 0.9; x.strokeStyle = ['#8e9a52', '#a8a861', '#6f7d3c', '#b7b071', '#7c8a43'][(R() * 5) | 0]; x.lineWidth = 2; x.beginPath(); x.moveTo(bx, size); x.quadraticCurveTo(bx + Math.cos(a) * l * 0.5, size - l * 0.6, bx + Math.cos(a) * l, size + Math.sin(a) * l); x.stroke(); }
    return c;
  }
  // scrub brush (blackbrush / cenizo): twiggy stems with clumps of small grey-olive leaves, ragged outline
  x.lineCap = 'round';
  const stems = [];
  for (let i = 0; i < 16; i++) { const a = -Math.PI / 2 + (R() - 0.5) * 2.4, l = size * (0.25 + R() * 0.3), bx = size * (0.42 + R() * 0.16); const ex = bx + Math.cos(a) * l, ey = size + Math.sin(a) * l; stems.push([ex, ey]); x.strokeStyle = 'rgba(70,52,36,0.9)'; x.lineWidth = 2 + R() * 2; x.beginPath(); x.moveTo(bx, size); x.quadraticCurveTo(bx + (ex - bx) * 0.3, size - l * 0.5, ex, ey); x.stroke(); }
  const pal = kind === 'bush' ? ['#56653a', '#677646', '#7a8752', '#47552f', '#8a9466', '#6b7a52', '#9aa07a'] : ['#5b6b38'];
  stems.forEach(st => { for (let k = 0; k < 110; k++) { const a = R() * 6.283, d = Math.pow(R(), 0.8) * size * 0.13; x.fillStyle = pal[(R() * pal.length) | 0]; x.beginPath(); x.ellipse(st[0] + Math.cos(a) * d, st[1] + Math.sin(a) * d * 0.8, size * 0.011, size * 0.007, R() * 3, 0, 6.283); x.fill(); } });
  return c;
}
function soft(size) { const c = canvas(size), x = c.getContext('2d'), g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, size, size); return c; }
// particle atlas 2x2: soft puff, leaf, droplet, clump
function particleAtlas() {
  const S = 128, c = canvas(S * 2), x = c.getContext('2d');
  let g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, S, S);
  x.fillStyle = '#fff'; x.save(); x.translate(S * 1.5, S / 2); x.rotate(0.6); x.beginPath(); x.ellipse(0, 0, S * 0.36, S * 0.16, 0, 0, 6.283); x.fill(); x.restore();
  g = x.createRadialGradient(S / 2, S * 1.5, 0, S / 2, S * 1.5, S * 0.3); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.7, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, S, S, S);
  x.fillStyle = '#fff'; x.beginPath(); for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283, r = S * (0.22 + (i % 2) * 0.1); x.lineTo(S * 1.5 + Math.cos(a) * r, S * 1.5 + Math.sin(a) * r); } x.fill();
  return c;
}
function flagTex(num) {
  const c = canvas(256, 160), x = c.getContext('2d');
  x.fillStyle = '#c8202c'; x.fillRect(0, 0, 256, 160); x.fillStyle = '#e8343f'; x.fillRect(0, 0, 256, 18);
  // a five-point star with the hole number
  x.fillStyle = '#fff'; x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 26 : 62; x.lineTo(150 + Math.cos(a) * r, 84 + Math.sin(a) * r); } x.fill();
  x.fillStyle = '#c8202c'; x.font = '900 46px Arial Black, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(num), 150, 90);
  return c;
}

const tex = (c, srgb, repeat) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; } t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return t; };

export function makeTextures() {
  const T = {};
  T.fair = tex(grassTex(512, ['#5f9a34', '#6faa3b', '#4f8a2b', '#7cb646', '#5a922f'], [72, 122, 40], [112, 164, 62], 9000, 7, 11), true, true);
  T.green = tex(grassTex(512, ['#4f9a3a', '#5aa642', '#478f33', '#62ae49'], [64, 128, 50], [92, 158, 70], 16000, 3.5, 21), true, true);
  T.rough = tex(grassTex(512, ['#4c7a29', '#5b8a31', '#3f6b22', '#6b8f3a', '#7a8f45'], [52, 88, 30], [96, 130, 56], 7000, 14, 31), true, true);
  T.deep = tex(grassTex(512, ['#7a7a3f', '#8a8648', '#5e6a33', '#9a9058', '#6b7038', '#a49a62'], [96, 98, 56], [150, 142, 92], 6000, 18, 41), true, true);
  T.sand = tex(sandTex(512, 51), true, true);
  T.path = tex(concreteTex(256, 61), true, true);
  T.macro = tex(macroTex(256, 71), false, true);
  T.waterN = tex(waterNormal(256, 81), false, true);
  T.leafOak = tex(leafCluster(256, 'oak', 91), true, false);
  T.leafMesq = tex(leafCluster(256, 'mesq', 92), true, false);
  T.frond = tex(frondTex(128, 512, 93), true, false);
  T.bark = tex(barkTex(128, 94), true, true);
  T.palmBark = tex(palmBark(128), true, true);
  T.bush = tex(bushTex(256, 95, 'bush'), true, false);
  T.cactus = tex(bushTex(256, 96, 'cactus'), true, false);
  T.tuft = tex(bushTex(128, 97, 'tuft'), true, false);
  T.soft = tex(soft(128), false, false);
  T.atlas = tex(particleAtlas(), false, false);
  T.flag = n => tex(flagTex(n), true, false);
  return T;
}

// painted / photoreal art: replace the image inside the existing texture so every material picks it up
const SWAP = { grass_fairway: 'fair', grass_rough: 'rough', green: 'green', sand: 'sand', bark: 'bark', leaves: 'leafColor', water_normal: 'waterN', sky: 'sky', grass_deep: 'deep', cart_path: 'path' };
export function loadArt(T, onDone) {
  const A = (window.ART && window.ART.tex) || {}, keys = Object.keys(A).filter(k => SWAP[k]);
  let left = keys.length; if (!left) { onDone && onDone([]); return; }
  const done = [];
  keys.forEach(k => {
    const img = new Image(); img.onload = () => {
      const slot = SWAP[k];
      if (slot === 'sky' || slot === 'leafColor') { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; if (slot === 'leafColor') { t.wrapS = t.wrapT = THREE.RepeatWrapping; } t.needsUpdate = true; T[slot] = t; }
      else if (T[slot]) { T[slot].image = img; T[slot].needsUpdate = true; T[slot].painted = true; }
      done.push(k); if (--left === 0) onDone && onDone(done);
    };
    img.onerror = () => { if (--left === 0) onDone && onDone(done); };
    img.src = A[k];
  });
}
