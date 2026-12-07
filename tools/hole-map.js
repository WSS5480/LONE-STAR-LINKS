// node tools/hole-map.js [hole idx...] -> /tmp/map-<i>.png : top-down engine map of main-course holes (surface colours, hill-shade,
// bunker depth, trees as dots, the route, tee + pins). For designing / checking holes without a browser. No deps (zlib PNG).
const G = require('../golf.js'), zlib = require('zlib'), fs = require('fs');
const COL = { green: [126, 205, 70], fringe: [104, 182, 62], tee: [47, 122, 58], fairway: [110, 186, 66], rough: [70, 140, 44], deep: [48, 110, 34], sand: [240, 226, 186], water: [54, 120, 190], path: [214, 208, 194], ob: [150, 140, 110] };
function png(w, h, rgb) { const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const crc = b => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (ty, d) => { const L = Buffer.alloc(4); L.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), C = Buffer.alloc(4); C.writeUInt32BE(crc(td)); return Buffer.concat([L, td, C]); };
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); }
const list = process.argv.slice(2).map(Number); const idx = list.length ? list : G.COURSE.holes.map((_, i) => i);
for (const i of idx) {
  const H = G.hole(i), D = H.def; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  [D.route].concat(D.pads || []).forEach(l => l.forEach(p => { x0 = Math.min(x0, p[0] - p[2]); x1 = Math.max(x1, p[0] + p[2]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }));
  x0 = Math.min(x0, D.green.c[0] - 25, -10) - 45; x1 = Math.max(x1, D.green.c[0] + 25, 10) + 45; y0 = -15; y1 = Math.max(y1, D.green.c[1] + 30);
  const S = 0.5, w = Math.ceil((x1 - x0) / S), h = Math.ceil((y1 - y0) / S), rgb = Buffer.alloc(w * h * 3);
  for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) { const x = x0 + k * S, y = y1 - j * S, s = G.surfaceAt(H, x, y), c = COL[s] || [255, 0, 255];
    const z = G.heightAt(H, x, y), zx = G.heightAt(H, x + 0.5, y), zy = G.heightAt(H, x, y + 0.5), sh = Math.max(0.55, Math.min(1.25, 1 + ((z - zx) * 0.7 + (zy - z) * 0.7) * 1.2));
    const o = (j * w + k) * 3; rgb[o] = Math.min(255, c[0] * sh); rgb[o + 1] = Math.min(255, c[1] * sh); rgb[o + 2] = Math.min(255, c[2] * sh); }
  const dot = (x, y, r, c) => { for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { if (a * a + b * b > r * r) continue; const k = Math.round((x - x0) / S) + a, j = Math.round((y1 - y) / S) + b; if (k < 0 || j < 0 || k >= w || j >= h) continue; const o = (j * w + k) * 3; rgb[o] = c[0]; rgb[o + 1] = c[1]; rgb[o + 2] = c[2]; } };
  H.trees.forEach(t => dot(t.x, t.y, t.type === 'palm' ? 2 : 3, t.type === 'palm' ? [20, 70, 20] : [25, 55, 15]));
  D.route.forEach(p => dot(p[0], p[1], 2, [255, 255, 255])); dot(H.tee.x, H.tee.y, 4, [255, 255, 255]); D.pins.forEach(p => dot(p[0], p[1], 2, [200, 0, 0]));
  fs.writeFileSync('/tmp/map-' + i + '.png', png(w, h, rgb));
  const bk = G.bunkersOf(H).map(b => b.kind + ' D' + b.D.toFixed(2) + ' floor ' + (G.heightAt(H, b.x, b.y) - G.heightAt(H, b.x + b.fx * (Math.max(b.rx, b.ry) * 1.3 + 2.5), b.y + b.fy * (Math.max(b.rx, b.ry) * 1.3 + 2.5))).toFixed(2));
  console.log(i, H.name, 'par', H.par, H.yards + ' yd', 'teeH', H.teeH, 'gElev', H.gElev.toFixed(1), 'water', H.waterLevel > -900 ? H.waterLevel.toFixed(1) : '-', 'trees', H.trees.length, w + 'x' + h, bk.join(' | '));
}
