// Lone Star Links — a photo becomes the golfer's face (Dec 27 2026, Steve: "Upload photo and play resembles player"). Loaded only when a
// player adds a photo; everything runs on the phone and the photo never leaves it. MediaPipe Face Mesh (Google, Apache 2.0, face/) finds 478
// points on the face; the photo is laid over the golfer's face layout triangle by triangle (face/lm.json, tools/golfer/face_build.py), the
// light is evened out, the edges run into plain skin of the same tone, and the points give the shape numbers, hair and skin colours.
//   makeLook(file | image) -> {look, face: Blob, pic: Blob, ed}   (throws FaceError with plain words to show)
//   nudge(ed, n) -> {face, skin}   the same face a little lighter / darker;  fromSaved(faceUrl, look) -> ed, to change a saved golfer
import { image } from './head.js';
export class FaceError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const S = 512, C0 = 768, cl = (x, a, b) => Math.min(b, Math.max(a, x)), sst = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const LIN = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
const srgb = v => { v = cl(v, 0, 1); return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); };
const Lm = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; };
const cx = c => c.getContext('2d', { willReadFrequently: true });
const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185], EYES = [[33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]], BROWS = [[70, 63, 105, 66, 107, 55, 65, 52, 53, 46], [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]];
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

// ---------------------------------------------------------------- the face finder, fetched once
let kit = null;
const script = u => new Promise((ok, bad) => { const s = document.createElement('script'); s.src = u; s.crossOrigin = 'anonymous'; s.onload = ok; s.onerror = () => { s.remove(); bad(new Error('load ' + u)); }; document.head.appendChild(s); });
export function ready() {
  if (kit) return kit; const lost = new FaceError('net', "Couldn't load the face finder. Check your signal and try again.");
  kit = Promise.race([(async () => {
    const [lm, maps, plain] = await Promise.all([fetch('face/lm.json').then(r => { if (!r.ok) throw lost; return r.json(); }), image('face/maps.png'), image('face/plain.jpg'), window.FaceMesh ? 0 : script('face/face_mesh.js')]);
    const fm = new window.FaceMesh({ locateFile: f => 'face/' + f }); fm.setOptions({ staticImageMode: true, maxNumFaces: 4, refineLandmarks: true, minDetectionConfidence: 0.5 }); let res = null; fm.onResults(r => { res = r; }); await fm.initialize();
    const sq = cv(C0), find = async c => { // always the same square size: the finder mixes up shapes when the picture size changes between calls
      const k = C0 / Math.max(c.width, c.height), x = cx(sq); x.fillStyle = '#777'; x.fillRect(0, 0, C0, C0); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, c.width * k, c.height * k); res = null; fm.reset(); await fm.send({ image: sq }); return ((res && res.multiFaceLandmarks) || []).filter(l => l.length >= 478).map(l => l.map(p => [p.x * C0 / k, p.y * C0 / k, p.z * C0 / k])); };
    const m = cv(S * 2, S), x = cx(m); x.imageSmoothingQuality = 'high'; x.drawImage(maps, 0, 0, S * 2, S); const a = x.getImageData(0, 0, S, S).data, n = x.getImageData(S, 0, S, S).data; x.drawImage(plain, 0, 0, S, S); const pl = x.getImageData(0, 0, S, S).data, N = S * S;
    const K = { lm, find, mask: new Float32Array(N), beard: new Float32Array(N), nrm: new Float32Array(N * 3), plain: new Float32Array(N * 3) };
    for (let i = 0; i < N; i++) { K.mask[i] = a[i * 4] / 255; K.beard[i] = a[i * 4 + 1] / 255; for (let k = 0; k < 3; k++) { K.nrm[i * 3 + k] = n[i * 4 + k] / 127.5 - 1; K.plain[i * 3 + k] = LIN[pl[i * 4 + k]]; } }
    return K; })(), new Promise((_, bad) => setTimeout(() => bad(lost), 90000))]).catch(e => { kit = null; throw e instanceof FaceError ? e : (console.warn('face finder', e), lost); });
  return kit;
}
// ---------------------------------------------------------------- small image tools
function blur1(a, w, h, r) { // three box passes ~ a soft blur of sigma r
  const k = Math.max(1, Math.round(r)); let s = a, o = new Float32Array(a.length);
  for (let p = 0; p < 3; p++) { for (let y = 0; y < h; y++) { let t = 0; const at = x => s[y * w + cl(x, 0, w - 1)]; for (let x = -k; x <= k; x++) t += at(x); for (let x = 0; x < w; x++) { o[y * w + x] = t / (2 * k + 1); t += at(x + k + 1) - at(x - k); } }
    const q = new Float32Array(a.length); for (let x = 0; x < w; x++) { let t = 0; const at = y => o[cl(y, 0, h - 1) * w + x]; for (let y = -k; y <= k; y++) t += at(y); for (let y = 0; y < h; y++) { q[y * w + x] = t / (2 * k + 1); t += at(y + k + 1) - at(y - k); } } s = q; }
  return s;
}
function zone(uv, polys, soft, grow) { const c = cv(S), x = cx(c); x.fillStyle = x.strokeStyle = '#fff'; x.lineWidth = grow || 0; x.lineJoin = 'round'; polys.forEach(p => { x.beginPath(); p.forEach((i, k) => x[k ? 'lineTo' : 'moveTo'](uv[i][0] * S, uv[i][1] * S)); x.closePath(); x.fill(); if (grow) x.stroke(); }); const d = x.getImageData(0, 0, S, S).data, o = new Float32Array(S * S); for (let i = 0; i < o.length; i++) o[i] = d[i * 4] / 255; return soft ? blur1(o, S, S, soft) : o; }
const pick = (a, q) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[cl(Math.floor(q * s.length), 0, s.length - 1)]; };
// best turn + size + move taking points A onto B (Horn): B ~ s R A + t
function fitPose(A, B, W) {
  let w = 0; const a = [0, 0, 0], b = [0, 0, 0]; A.forEach((p, i) => { w += W[i]; for (let k = 0; k < 3; k++) { a[k] += p[k] * W[i]; b[k] += B[i][k] * W[i]; } }); for (let k = 0; k < 3; k++) { a[k] /= w; b[k] /= w; }
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let va = 0; A.forEach((p, i) => { for (let r = 0; r < 3; r++) { va += W[i] * (p[r] - a[r]) ** 2; for (let c = 0; c < 3; c++) M[r][c] += W[i] * (p[r] - a[r]) * (B[i][c] - b[c]); } });
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = M, N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, yy - xx - zz, yz + zy], [xy - yx, zx + xz, yz + zy, zz - xx - yy]];
  const sh = Math.max(...N.map(r => r.reduce((s, v) => s + Math.abs(v), 0))); let q = [1, 0.01, 0.02, 0.01]; for (let it = 0; it < 200; it++) { const o = N.map((r, i) => r.reduce((s, v, j) => s + v * q[j], 0) + sh * q[i]), l = Math.hypot(...o); q = o.map(v => v / l); }
  const [u, x, y, z] = q, R = [[1 - 2 * (y * y + z * z), 2 * (x * y - u * z), 2 * (x * z + u * y)], [2 * (x * y + u * z), 1 - 2 * (x * x + z * z), 2 * (y * z - u * x)], [2 * (x * z - u * y), 2 * (y * z + u * x), 1 - 2 * (x * x + y * y)]];
  let tr = 0; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) tr += R[c][r] * M[r][c]; const s = tr / va; return { R, s, inv: p => { const d = p.map((v, k) => (v - b[k]) / s); return [0, 1, 2].map(k => R[0][k] * d[0] + R[1][k] * d[1] + R[2][k] * d[2] + a[k]); } };
}
function solve(A, b) { const n = b.length, M = A.map((r, i) => Array.from(r).concat(b[i])); for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; [M[i], M[p]] = [M[p], M[i]]; for (let k = 0; k < n; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; } } return M.map((r, i) => r[n] / r[i]); }
const sh9 = (x, y, z) => [1, x, y, z, x * y, x * z, y * z, x * x - y * y, 3 * z * z - 1];
const hsv = (r, g, b) => { const M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m; let h = 0; if (d) h = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, M ? d / M : 0, M]; };
const jpeg = async (c, max, q0) => { let b = null; for (let q = q0; q > 0.3; q -= 0.07) { b = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); if (b && b.size <= max) break; } return b; };

// ---------------------------------------------------------------- photo -> look
export async function makeLook(src, say) {
  say = say || (() => {}); let img; const T0 = performance.now(), dbg = {};
  try { img = await image(src); if (img.decode) await img.decode().catch(() => {}); } catch (e) { throw new FaceError('open', "Couldn't open that picture. Try another photo."); }
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height; if (!W || !H) throw new FaceError('open', "Couldn't open that picture. Try another photo.");
  say('Getting ready…'); const K = await ready(), T1 = performance.now(); say('Finding your face…');
  // the whole photo first (browsers turn it upright from its own notes), then the middle, then sideways / upside down
  const sc = Math.min(1, 1280 / Math.max(W, H)), full = cv(Math.round(W * sc), Math.round(H * sc)), fw = full.width, fh = full.height; { const x = cx(full); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, fw, fh); }
  let faces = await K.find(full), turn = 0;
  if (!faces.length) for (const [ox, oy, k] of [[0.2, 0.05, 0.6], [0.2, 0.35, 0.6], [0, 0.2, 0.5], [0.5, 0.2, 0.5], [0.3, 0.3, 0.4]]) { const c = cv(Math.round(fw * k), Math.round(fh * k)); cx(c).drawImage(full, -fw * ox, -fh * oy); const f = await K.find(c); if (f.length) { faces = f.map(l => l.map(p => [p[0] + fw * ox, p[1] + fh * oy, p[2]])); break; } }
  if (!faces.length) for (const t of [90, 270, 180]) { const c = cv(t === 180 ? fw : fh, t === 180 ? fh : fw), x = cx(c); x.translate(c.width / 2, c.height / 2); x.rotate(t * Math.PI / 180); x.drawImage(full, -fw / 2, -fh / 2); const f = await K.find(c); if (f.length) { turn = t; const a = -t * Math.PI / 180; faces = f.map(l => l.map(p => { const dx = p[0] - c.width / 2, dy = p[1] - c.height / 2; return [dx * Math.cos(a) - dy * Math.sin(a) + fw / 2, dx * Math.sin(a) + dy * Math.cos(a) + fh / 2, p[2]]; })); break; } }
  if (!faces.length) throw new FaceError('none', "Can't see a face. Move closer, look at the camera, nothing covering your face.");
  const size = l => Math.hypot(l[10][0] - l[152][0], l[10][1] - l[152][1]); faces.sort((a, b) => size(b) - size(a));
  if (faces.length > 1 && size(faces[1]) > size(faces[0]) * 0.45) throw new FaceError('many', 'More than one person in the photo. Use one with just you.');
  // a second look, up close: upright crop from the full-size photo
  const F0 = faces[0], fh0 = size(F0), ctr = [(F0[10][0] + F0[152][0]) / 2, (F0[10][1] + F0[152][1]) / 2], roll = Math.atan2(F0[152][0] - F0[10][0], F0[152][1] - F0[10][1]); // 0 = upright
  if (fh0 / sc < 120) throw new FaceError('small', 'Your face is too small in the photo. Move closer, or crop it.');
  const C = 768, zf = 360 / fh0, crop = cv(C), xc = cx(crop); xc.fillStyle = '#777'; xc.fillRect(0, 0, C, C); xc.imageSmoothingQuality = 'high'; xc.translate(C / 2, C / 2 + 20); xc.rotate(roll); xc.scale(zf, zf); xc.translate(-ctr[0], -ctr[1]);
  if (zf / sc < 0.5 || sc === 1) xc.drawImage(full, 0, 0); else xc.drawImage(img, 0, 0, fw, fh); xc.setTransform(1, 0, 0, 1, 0, 0);
  let near = await K.find(crop); near = near.filter(l => Math.hypot(l[4][0] - C / 2, l[4][1] - C / 2) < 220).sort((a, b) => size(b) - size(a));
  const P = near[0] || F0.map(p => { const x = (p[0] - ctr[0]) * zf, y = (p[1] - ctr[1]) * zf, c = Math.cos(roll), s = Math.sin(roll); return [x * c - y * s + C / 2, x * s + y * c + C / 2 + 20, p[2] * zf]; });
  // which way he faces
  const lm = K.lm, still = new Array(478).fill(0).map((_, i) => i < 468 ? 1 : 0); LIPS.forEach(i => { still[i] = 0.2; }); const pose = fitPose(lm.mp, P, still), yaw = Math.atan2(-pose.R[0][2], pose.R[2][2]) * 57.3, pitch = Math.atan2(-pose.R[1][2], pose.R[2][2]) * 57.3; dbg.yaw = yaw; dbg.pitch = pitch;
  if (Math.abs(yaw) > 30 || Math.abs(pitch) > 30) throw new FaceError('turned', 'Look straight at the camera and try again.');
  const T2 = performance.now(); say('Making your golfer…');
  // light and focus
  const cd = xc.getImageData(0, 0, C, C).data, at = (x, y) => { const i = (cl(Math.round(y), 0, C - 1) * C + cl(Math.round(x), 0, C - 1)) * 4; return [LIN[cd[i]], LIN[cd[i + 1]], LIN[cd[i + 2]]]; };
  const inside = []; { const xs = OVAL.map(i => P[i][0]), ys = OVAL.map(i => P[i][1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); for (let y = y0 + 20; y < y1 - 20; y += 3) for (let x = x0 + 20; x < x1 - 20; x += 3) { const dx = (x - (x0 + x1) / 2) / (x1 - x0) * 2, dy = (y - (y0 + y1) / 2) / (y1 - y0) * 2; if (dx * dx + dy * dy < 0.72) inside.push(Lm(...at(x, y))); } }
  const whites = []; EYES.forEach((E, k) => { const c = P[k ? 473 : 468], a = P[E[0]], b = P[E[8]], u = P[E[12]], d = P[E[4]]; for (let i = 1; i < 20; i++) for (let j = 2; j < 9; j++) { const t = i / 20, x = a[0] + (b[0] - a[0]) * t, y = u[1] + (d[1] - u[1]) * j / 10; const r = Math.abs(P[E[0]][0] - P[E[8]][0]) * 0.24; if (Math.abs(x - c[0]) > r && t > 0.12 && t < 0.88) whites.push(Lm(...at(x, y))); } });
  const p90 = srgb(pick(inside, 0.9)), scl = srgb(pick(whites, 0.8)); dbg.p90 = p90; dbg.scl = scl; if (p90 < 46 && scl < 72) throw new FaceError('dark', 'The photo is too dark. Face a window or a light and try again.');
  { let s = 0, s2 = 0, n = 0; const g = (x, y) => { const i = (y * C + x) * 4; return cd[i] * 0.3 + cd[i + 1] * 0.59 + cd[i + 2] * 0.11; }; const vals = []; [[P[33], P[133]], [P[263], P[362]], [P[61], P[291]], [P[70], P[107]], [P[300], P[336]]].forEach(([a, b]) => { const x0 = Math.min(a[0], b[0]) | 0, x1 = Math.max(a[0], b[0]) | 0, ym = (a[1] + b[1]) / 2 | 0; for (let y = ym - 14; y < ym + 14; y++) for (let x = x0; x < x1; x++) { if (x < 2 || y < 2 || x > C - 3 || y > C - 3) continue; const l = g(x + 1, y) + g(x - 1, y) + g(x, y + 1) + g(x, y - 1) - 4 * g(x, y), v = g(x, y); s += Math.abs(l); n++; vals.push(v); } }); const sp = pick(vals, 0.92) - pick(vals, 0.08); dbg.sharp = s / Math.max(1, n) / Math.max(12, sp) * 100; if (dbg.sharp < 1.9) throw new FaceError('blur', 'The photo is blurry. Hold still and try again.'); }

  // ---- the photo laid over the golfer's face layout
  const N = S * S, uv = lm.uv, ph = new Float32Array(N * 3), ok = new Float32Array(N), g0 = cl(Math.pow(LIN[178] / Math.max(0.02, pick(whites, 0.85)), 0.55), 1, 1.35), gA = cl(LIN[238] / Math.max(0.05, pick(inside, 0.97)), 0.8, 2.4), gain = scl < 170 ? Math.min(g0, gA) : 1; dbg.gain = gain;
  for (const t of lm.tri) { const [a, b, c] = t.map(i => [uv[i][0] * S, uv[i][1] * S]), [A, B, D] = t.map(i => P[i]), d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-6) continue;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(S - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(S - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const u = ((b[1] - c[1]) * (x + 0.5 - c[0]) + (c[0] - b[0]) * (y + 0.5 - c[1])) / d, v = ((c[1] - a[1]) * (x + 0.5 - c[0]) + (a[0] - c[0]) * (y + 0.5 - c[1])) / d, w = 1 - u - v; if (u < -0.02 || v < -0.02 || w < -0.02) continue;
      const sx = cl(u * A[0] + v * B[0] + w * D[0] - 0.5, 0, C - 1.001), sy = cl(u * A[1] + v * B[1] + w * D[1] - 0.5, 0, C - 1.001), ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, i0 = (iy * C + ix) * 4, o = y * S + x;
      for (let k = 0; k < 3; k++) ph[o * 3 + k] = gain * ((LIN[cd[i0 + k]] * (1 - fx) + LIN[cd[i0 + 4 + k]] * fx) * (1 - fy) + (LIN[cd[i0 + C * 4 + k]] * (1 - fx) + LIN[cd[i0 + C * 4 + 4 + k]] * fx) * fy); ok[o] = 1; } }
  // how well each spot could be seen (the far cheek of a turned head is filled from the near one)
  const R = pose.R, see = new Float32Array(N), nm = K.nrm; const core = zone(uv, [LIPS, ...EYES, ...BROWS], 2, 16); for (let i = 0; i < N; i++) if (ok[i]) { const f = -(R[2][0] * nm[i * 3] - R[2][1] * nm[i * 3 + 1] - R[2][2] * nm[i * 3 + 2]); const far = Math.abs(yaw * (0.5 - (i % S) / S)) > 1.2 && f < 0.3; see[i] = Math.max(sst(0.22, 0.55, f), far ? 0 : core[i]); }
  if (Math.abs(yaw) > 6) { const s0 = blur1(see, S, S, 5); const src2 = ph.slice(); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, j = y * S + S - 1 - x; if (!ok[i] || !ok[j]) continue; const k = cl((s0[j] - s0[i]) * 1.4, 0, 1); if (k > 0) for (let q = 0; q < 3; q++) ph[i * 3 + q] = src2[i * 3 + q] * (1 - k) + src2[j * 3 + q] * k; } }
  // ---- even light: fit a smooth light to the bare skin and divide it out
  const feat = zone(uv, [LIPS, ...EYES, ...BROWS], 3, 12), mask = K.mask, lum = new Float32Array(N); for (let i = 0; i < N; i++) lum[i] = Math.log(Math.max(1e-4, Lm(ph[i * 3], ph[i * 3 + 1], ph[i * 3 + 2])));
  const pts = []; for (let y = 2; y < S; y += 4) for (let x = 2; x < S; x += 4) { const i = y * S + x; if (mask[i] > 0.6 && feat[i] < 0.05) pts.push([i, sh9(nm[i * 3], nm[i * 3 + 1], nm[i * 3 + 2]), 1 - 0.75 * K.beard[i]]); }
  const med = pick(pts.map(p => lum[p[0]]), 0.55); let co = null; for (let it = 0; it < 6; it++) { const A = Array.from({ length: 9 }, () => new Float64Array(9)), b = new Float64Array(9); for (const [i, h, w0] of pts) { const e = co ? lum[i] - h.reduce((s, v, k) => s + v * co[k], 0) : lum[i] - med, w = w0 * (e < 0 ? 1 / (1 + (e / 0.16) ** 4) : 1 / (1 + (e / 0.30) ** 4)) + 1e-6; for (let r = 0; r < 9; r++) { b[r] += w * h[r] * lum[i]; for (let c = 0; c < 9; c++) A[r][c] += w * h[r] * h[c]; } } for (let r = 1; r < 9; r++) A[r][r] += pts.length * (r < 4 ? 0.004 : 0.012); co = solve(A, b); }
  const fitAt = i => { const h = sh9(nm[i * 3], nm[i * 3 + 1], nm[i * 3 + 2]); let s = 0; for (let k = 0; k < 9; k++) s += h[k] * co[k]; return s; };
  const mean = pick(pts.map(p => fitAt(p[0])), 0.6); for (let i = 0; i < N; i++) if (ok[i]) { const g = Math.exp(cl(-0.88 * (fitAt(i) - mean), -0.75, 0.95)); for (let k = 0; k < 3; k++) ph[i * 3 + k] *= g; lum[i] += Math.log(g); }
  { // what is left of a side light (a hard shadow): bring both halves to the same soft brightness
    const w = new Float32Array(N), a = new Float32Array(N); for (let i = 0; i < N; i++) { w[i] = mask[i] * (1 - feat[i]); a[i] = w[i] * lum[i]; } const A = blur1(a, S, S, 13), B = blur1(w, S, S, 13); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, j = y * S + S - 1 - x; if (!ok[i] || B[i] < 0.02 || B[j] < 0.02) continue; const d = cl(A[j] / B[j] - A[i] / B[i], -0.9, 0.9), g = Math.exp((d > 0 ? 0.72 : 0.28) * d * 0.9); for (let k = 0; k < 3; k++) ph[i * 3 + k] *= g; } }
  // ---- skin tone: the middle of the bare skin; an odd colour cast is pulled back to a natural skin colour
  const clean = [151, 9, 108, 337, 50, 280, 205, 425, 101, 330, 6].map(i => [uv[i][0] * S, uv[i][1] * S]), bare = pts.filter(p => K.beard[p[0]] < 0.2 && see[p[0]] > 0.8 && clean.some(c => Math.hypot(p[0] % S - c[0], Math.floor(p[0] / S) - c[1]) < 22)).map(p => p[0]), L1 = i => Lm(ph[i * 3], ph[i * 3 + 1], ph[i * 3 + 2]), lo = pick(bare.map(L1), 0.35), hi = pick(bare.map(L1), 0.80); let sk = [0, 0, 0], ns = 0; for (const i of bare) { const l = L1(i); if (l >= lo && l <= hi) { ns++; for (let k = 0; k < 3; k++) sk[k] += ph[i * 3 + k]; } } sk = sk.map(v => v / Math.max(1, ns));
  const s8 = sk.map(srgb), hs = hsv(...s8), hue = hs[0] > 180 ? hs[0] - 360 : hs[0], hh = cl(hue, 8, 32), ss = cl(hs[1], 0.18, 0.62); dbg.skin0 = s8.map(Math.round);
  { const M = cl(hs[2], 52, 246), f = (n) => { const k = (n + hh / 60) % 6; return M - M * ss * Math.max(0, Math.min(k, 4 - k, 1)); }, t8 = [f(5), f(3), f(1)], tl = t8.map(v => LIN[Math.round(cl(v, 0, 255))]), g = tl.map((v, k) => v / Math.max(1e-4, sk[k])); for (let i = 0; i < N * 3; i++) ph[i] *= g[i % 3]; sk = tl; }
  const skL = Lm(...sk), dist = (r, g, b) => { const l = Math.max(1e-4, Lm(r, g, b)); return Math.abs(Math.log(l / skL)) * 0.55 + 1.6 * (Math.abs(r / l - sk[0] / skL) + Math.abs(b / l - sk[2] / skL)) * 0.5; };
  // ---- beard: how much of the beard area is hair (darker than the skin, or another colour: gray and white beards too), its colour, and where
  // along the jaw it grows (a goatee stays a goatee). Dec 27 2026, Steve: "Whole beard did not come over"
  const hairAt = i => { const l = Math.max(1e-4, L1(i)), c = Math.abs(ph[i * 3] / l - sk[0] / skL) + Math.abs(ph[i * 3 + 2] / l - sk[2] / skL); return Math.max(sst(0.24, 0.6, 1 - l / skL), sst(0.28, 0.7, c)); };
  // (evening out the skin's colour turns gray hair a little blue: hair is never bluer than it is red)
  for (let i = 0; i < N; i++) if (ok[i] && K.beard[i] > 0.05) { const w = Math.min(1, K.beard[i] * 2) * hairAt(i), r = ph[i * 3], g = Math.min(ph[i * 3 + 1], r * 0.96), b = Math.min(ph[i * 3 + 2], r * 0.87); if (w > 0) { ph[i * 3 + 1] += (g - ph[i * 3 + 1]) * w; ph[i * 3 + 2] += (b - ph[i * 3 + 2]) * w; } }
  let bd = 0, bw = 0, bn = 0; const bc = [0, 0, 0], colH = new Float32Array(S), colW = new Float32Array(S), low = uv[17][1] * S;
  for (let i = 0; i < N; i += 1) { const w = K.beard[i] * mask[i] * (1 - feat[i]); if (w <= 0.5 || !ok[i]) continue; const k = hairAt(i); bd += w * k; bw += w; if (Math.floor(i / S) > low - 40) { colH[i % S] += w * k; colW[i % S] += w; } if (k > 0.6) { bn++; for (let q = 0; q < 3; q++) bc[q] += ph[i * 3 + q]; } }
  bd = bw ? bd / bw : 0; const beard = cl((bd - 0.16) / 0.5, 0, 1), bcol = bn > 80 ? bc.map(v => v / bn) : sk.map(v => v * 0.25); dbg.bd = bd;
  const grow = new Float32Array(S); { const has = []; for (let x = 0; x < S; x++) if (colW[x] > 4) has.push(x); for (let x = 0; x < S && has.length; x++) { const c = cl(x, has[0] + 8, has[has.length - 1] - 8); let a = 0, b = 0; for (let k = -14; k <= 14; k++) { const q = c + k; if (q >= 0 && q < S) { a += colH[q]; b += colW[q]; } } grow[x] = b ? sst(0.25, 0.7, a / b) : 0; } }
  // ---- hair over the forehead / temples: not skin, so it is left out and plain skin goes there (the golfer's own hair and cap sit over it)
  const by = Math.min(uv[159][1], uv[386][1]) * S - 7, hairy = new Float32Array(N); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x; if (!ok[i]) continue; const top = y < by, side = Math.abs(x / S - 0.5) > 0.13 && y < uv[172][1] * S && K.beard[i] < 0.5; if ((top || side) && feat[i] < 0.3) hairy[i] = sst(0.30, 0.55, dist(ph[i * 3], ph[i * 3 + 1], ph[i * 3 + 2])); } const hb = blur1(hairy, S, S, 3);
  // ---- plain skin of this tone, with the beard carried on under the jaw
  const base = new Float32Array(N * 3), p0 = lm.skin.map(v => LIN[v]); for (let i = 0; i < N; i++) { const n = 0.72 + 0.56 * ((((i % S) * 7919 + ((i / S / 5) | 0) * 104729) % 97) / 97), k = (beard > 0.12 ? grow[i % S] : 0) * cl(K.beard[i] * 1.1, 0, 1) * 0.97; for (let q = 0; q < 3; q++) { const v = K.plain[i * 3 + q] * sk[q] / p0[q]; base[i * 3 + q] = v * (1 - k) + bcol[q] * n * k; } }
  // ---- joined in two steps: broad tones over a wide band, detail over a narrow one
  const seen = blur1(see, S, S, 3), mk = new Float32Array(N); for (let i = 0; i < N; i++) mk[i] = ok[i] * mask[i] * sst(0.30, 0.85, Math.max(seen[i], seen[i - i % S + S - 1 - i % S] * (Math.abs(yaw) > 6 ? 1 : 0))) * (1 - sst(0.25, 0.8, hb[i])); const inn = blur1(mk, S, S, 9), out = new Float32Array(N * 3);
  for (let q = 0; q < 3; q++) { const a = new Float32Array(N), b = new Float32Array(N); for (let i = 0; i < N; i++) { a[i] = Math.log(Math.max(1e-4, ph[i * 3 + q])) * mk[i]; b[i] = Math.log(Math.max(1e-4, base[i * 3 + q])); } const al = blur1(a, S, S, 9), bl = blur1(b, S, S, 9); for (let i = 0; i < N; i++) { const pl = inn[i] > 0.02 ? al[i] / inn[i] : bl[i], wd = sst(0.45, 1, inn[i]), hd = Math.log(Math.max(1e-4, ph[i * 3 + q])) - pl, hb2 = b[i] - bl[i], m = mk[i]; out[i * 3 + q] = Math.exp(bl[i] * (1 - wd) + pl * wd + hb2 * (1 - m) + (m > 0 ? hd : 0) * m); } }
  // ---- hair colour and style, from just above the forehead and beside the jaw
  const up = [P[10][0] - P[152][0], P[10][1] - P[152][1]], fH = Math.hypot(...up), U = up.map(v => v / fH), Rr = [-U[1], U[0]], fW = Math.hypot(P[454][0] - P[234][0], P[454][1] - P[234][1]), band = (t0, t1, s0, s1, o) => { const a = []; for (let t = t0; t <= t1; t += 0.012) for (let s = s0; s <= s1; s += 0.03) { const x = o[0] + U[0] * t * fH + Rr[0] * s * fW, y = o[1] + U[1] * t * fH + Rr[1] * s * fW; if (x > 0 && y > 0 && x < C && y < C) a.push(at(x, y).map(v => v * gain)); } return a; };
  const ds = c => { const l = Math.max(1e-4, Lm(...c)); return Math.abs(Math.log(l / skL)) * 0.5 + 1.4 * (Math.abs(c[0] / l - sk[0] / skL) + Math.abs(c[2] / l - sk[2] / skL)) * 0.5; };
  const topB = band(0.06, 0.16, -0.22, 0.22, P[10]), skinny = topB.filter(c => ds(c) < 0.34).length / Math.max(1, topB.length); dbg.skinny = skinny; const browC = []; BROWS.forEach(b => b.slice(0, 5).forEach((i, k) => { const j = b[9 - k]; browC.push(at((P[i][0] + P[j][0]) / 2, (P[i][1] + P[j][1]) / 2).map(v => v * gain)); })); const brow = [0, 1, 2].map(k => pick(browC.map(c => c[k]), 0.3));
  const hr = topB.filter(c => ds(c) >= 0.34); let hair = brow, style = 'short', hat = false;
  if (skinny > 0.6) style = 'bald'; else if (hr.length > 20) { const far = hr.map(c => { const l = Math.max(1e-4, Lm(...c)); return [Math.abs(c[0] / l - sk[0] / skL) + Math.abs(c[2] / l - sk[2] / skL) + 0.35 * Math.abs(Math.log(l / skL)), c]; }).sort((a, b) => b[0] - a[0]).slice(0, Math.max(12, hr.length * 0.45 | 0)).map(x => x[1]); hair = [0, 1, 2].map(k => pick(far.map(c => c[k]), 0.55) / Math.sqrt(gain)); /* the least skin-like of them: thin hair shows scalp between */ const h8 = hair.map(srgb), v = hsv(...h8), hu = v[0]; hat = v[1] > 0.30 && !(hu < 50 || hu > 345) && v[2] > 60; if (hat) hair = brow; else { const like = c => { const l = Math.max(1e-4, Lm(...c)), m = Math.max(1e-4, Lm(...hair)); return Math.abs(Math.log(l / m)) < 1.3 && Math.abs(c[0] / l - hair[0] / m) + Math.abs(c[2] / l - hair[2] / m) < 0.9 && ds(c) > 0.34; }, fr = a => a.length ? a.filter(like).length / a.length : 0;
    const jl = band(-0.02, 0.14, -0.17, -0.05, [P[172][0], P[172][1]]), jr = band(-0.02, 0.14, 0.05, 0.17, [P[397][0], P[397][1]]), bgL = band(0.45, 0.5, -0.9, -0.75, P[10]).concat(band(0.45, 0.5, 0.75, 0.9, P[10])); dbg.jaw = [fr(jl), fr(jr), fr(bgL)]; if (fr(jl) + fr(jr) > 0.5 && Math.min(fr(jl), fr(jr)) > 0.08 && fr(bgL) < 0.3) style = 'long'; else { const t2 = band(0.35, 0.40, -0.12, 0.12, P[10]); dbg.top = fr(t2); if (fr(t2) > 0.6 && fr(bgL) < 0.5) style = 'full'; } } }
  { const h8 = hair.map(srgb), v = hsv(...h8), m = Math.max(14, v[2]); let s = v[1], h = v[0] > 180 ? v[0] - 360 : v[0]; if (h < 0 || h > 45) s = Math.min(s, 0.18); h = cl(h, 4, 42); s = Math.min(s, 0.72); const f = n => { const k = (n + h / 60) % 6; return m - m * s * Math.max(0, Math.min(k, 4 - k, 1)); }; hair = [f(5), f(3), f(1)].map(x => Math.round(cl(x, 8, 235))); }
  // ---- glasses: a dark line across the nose bridge and under both eyes
  const dip = (i0, i1, e) => { let hit = 0, n = 0; for (let k = 0; k <= 12; k++) { const x = Math.round((uv[i0][0] + (uv[i1][0] - uv[i0][0]) * k / 12) * S), yc = (uv[i0][1] + (uv[i1][1] - uv[i0][1]) * k / 12) * S; let mn = 9, av = 0, m = 0; for (let y = Math.round(yc) - e; y <= yc + e; y++) { const l = L1(y * S + x) / skL; mn = Math.min(mn, l); av += l; m++; } n++; if (mn < 0.55 * av / m + 0.0 || (mn < 0.35 && av / m > 0.5)) hit++; } return hit / n; };
  dbg.gl = [dip(230, 232, 16), dip(450, 452, 16), dip(193, 417, 12)]; const glasses = dbg.gl[2] > 0.7;
  // ---- how far the beard hangs below the chin: straight down while it still looks like the beard (a shirt of the same colour doesn't count)
  let beardLen = 0.2; { const cAt = (t, s) => at(P[152][0] + U[0] * t * fH + Rr[0] * s * fW, P[152][1] + U[1] * t * fH + Rr[1] * s * fW), ref = [0, 0, 0]; let n = 0; for (let t = 0.02; t < 0.10; t += 0.01) for (let s = -0.12; s <= 0.12; s += 0.02) { const c = cAt(t, s); n++; for (let q = 0; q < 3; q++) ref[q] += c[q]; } for (let q = 0; q < 3; q++) ref[q] /= n;
    const rl = Math.max(1e-4, Lm(...ref)), same = c => { const l = Math.max(1e-4, Lm(...c)); return Math.abs(Math.log(l / rl)) < 1.0 && Math.abs(c[0] / l - ref[0] / rl) + Math.abs(c[2] / l - ref[2] / rl) < 0.55; }; let t = 0; for (; t < 0.6; t += 0.01) { let k = 0, m = 0; for (let s = -0.09; s <= 0.09; s += 0.02) { m++; if (same(cAt(-t, s))) k++; } if (k / m < 0.5) break; }
    dbg.hang = t; if (t < 0.55) beardLen = cl((t * 0.17 + 0.002) / 0.034, 0.10, 1); }
  // ---- shape: the points with the head turned back to straight, against this golfer's own
  const kM = Math.hypot(...lm.p3[454].map((v, k) => v - lm.p3[234][k])) / Math.hypot(...lm.mp[454].map((v, k) => v - lm.mp[234][k])), Q = P.map(pose.inv), dl = i => { const a = Q[i], b = lm.mp[i]; return [(a[0] - b[0]) * kM, -(a[1] - b[1]) * kM, -(a[2] - b[2]) * kM]; }, soft = (v, m) => m * Math.tanh(v / m), shape = [], yb = cl(yaw / 45, -0.45, 0.45), r3 = v => Math.round(v * 1e5) / 1e3;
  const off = [0, 0, 0]; lm.mid.forEach(i => { const d = dl(i); off[0] += d[0] / lm.mid.length; }); // (centred, so a small turn doesn't push the face sideways)
  lm.mid.forEach(i => { const d = dl(i); shape.push(r3(soft(d[1], 0.010)), r3(soft(d[2] * 0.6, 0.007))); });
  lm.pair.forEach(i => { const j = lm.mir[i], a = dl(i), b = dl(j), sg = lm.p3[i][0] < 0 ? -1 : 1, near2 = 0.5 + sg * -yb, k = i === 61 ? 0.5 : 1; const mx = (sg * (a[0] - off[0]) * near2 - sg * (b[0] - off[0]) * (1 - near2)), my = a[1] * near2 + b[1] * (1 - near2), mz = a[2] * near2 + b[2] * (1 - near2); shape.push(r3(soft(mx * k, 0.009)), r3(soft(my * k, 0.009)), r3(soft(mz * 0.6, 0.006))); });
  // ---- the round picture: head and a little of the shoulders
  const pc = cv(128), xp = cx(pc), z = fH * 1.75; xp.imageSmoothingQuality = 'high'; const mxy = [(P[10][0] + P[152][0]) / 2 + U[0] * fH * 0.10, (P[10][1] + P[152][1]) / 2 + U[1] * fH * 0.10]; xp.fillStyle = '#777'; xp.fillRect(0, 0, 128, 128);
  { const bx = cv(256), xb = cx(bx); xb.imageSmoothingQuality = 'high'; xb.drawImage(crop, mxy[0] - z / 2, mxy[1] - z / 2, z, z, 0, 0, 256, 256); xp.drawImage(bx, 0, 0, 128, 128); }
  const look = { v: 1, skin: sk.map(v => Math.round(srgb(v))), hair, hairStyle: style, cap: true, glasses, beard: Math.round(beard * 100) / 100, beardLen: Math.round(beardLen * 100) / 100, build: 0, shape }, ed = { px: out, skin: sk, eyes: zone(uv, EYES, 2, 2) }, f = await nudge(ed, 0), pic = await jpeg(pc, 14 * 1024 - 200, 0.86);
  dbg.ms = { load: Math.round(T1 - T0), find: Math.round(T2 - T1), paint: Math.round(performance.now() - T2) }; dbg.hat = hat; dbg.turn = turn; if (window.LSL_FACEDBG) window.LSL_FACEDBG = dbg;
  return { look: Object.assign(look, { skin: f.skin }), face: f.face, pic, ed, canvas: f.canvas, dbg };
}
// the same face n steps lighter (+) or darker (-); the eyes keep their own brightness
export async function nudge(ed, n) {
  const c = cv(S), x = cx(c), im = x.createImageData(S, S), k = Math.pow(1.16, n || 0); for (let i = 0; i < S * S; i++) { const g = 1 + (k - 1) * (1 - ed.eyes[i]); for (let q = 0; q < 3; q++) im.data[i * 4 + q] = srgb(ed.px[i * 3 + q] * g) + 0.5; im.data[i * 4 + 3] = 255; } x.putImageData(im, 0, 0);
  return { face: await jpeg(c, 60 * 1024 - 500, 0.92), canvas: c, skin: ed.skin.map(v => Math.round(srgb(v * k))) };
}
export async function fromSaved(url, look) {
  const [i, lm] = await Promise.all([image(url), fetch('face/lm.json').then(r => r.json())]), c = cv(S), x = cx(c); x.drawImage(i, 0, 0, S, S); const d = x.getImageData(0, 0, S, S).data, px = new Float32Array(S * S * 3); for (let j = 0; j < S * S; j++) for (let k = 0; k < 3; k++) px[j * 3 + k] = LIN[d[j * 4 + k]]; return { px, skin: look.skin.map(v => LIN[cl(Math.round(v), 0, 255)]), eyes: zone(lm.uv, EYES, 2, 2) };
}
