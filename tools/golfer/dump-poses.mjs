// node tools/golfer/dump-poses.mjs <golfer.bin> <poses.json|-> : runs the game's own golfer (src/golfer.js: clips, club fit, arm and leg IK) without a
// browser and writes each bone's rotation and place for the poses the clothes are fitted to (tools/golfer/garment.py reads them).
// With '-' it only prints the hand check: how far the trail hand is off its spot (cm) and the wrist bends (deg), per club and swing point.
import fs from 'fs'; import os from 'os'; import path from 'path'; import { pathToFileURL, fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), src = path.join(here, '../../src'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'golfer-'));
fs.writeFileSync(tmp + '/package.json', '{"type":"module"}'); fs.copyFileSync(src + '/vendor/three.module.min.js', tmp + '/three.module.min.js'); fs.copyFileSync(src + '/oldgolfer.js', tmp + '/oldgolfer.js');
fs.writeFileSync(tmp + '/golfer.js', fs.readFileSync(src + '/golfer.js', 'utf8') + '\nexport { RealGolfer, parse };\n');
const ctx = new Proxy({}, { get: (t, k) => k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => ({ addColorStop() {} }), set: () => true });
globalThis.document = { createElement: () => ({ getContext: () => ctx, width: 0, height: 0 }), createElementNS: () => ({ getContext: () => ctx }) };
const LEN = { DR: 1.14, '3W': 1.09, '7I': 0.95, SW: 0.9, PT: 0.87 }; globalThis.window = globalThis;
const gj = fs.readFileSync(path.join(here, '../../golf.js'), 'utf8'); globalThis.module = undefined; try { (0, eval)(gj); } catch (e) { console.warn('golf.js:', e.message); }
if (!globalThis.Golf) globalThis.Golf = { CLUB: Object.fromEntries(Object.entries(LEN).map(([k, v]) => [k, { len: v }])) };
const { RealGolfer, parse } = await import(pathToFileURL(tmp + '/golfer.js'));
const buf = fs.readFileSync(process.argv[2]), g = new RealGolfer(parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)), {});
const out = [], r5 = v => +v.toFixed(5);
const snap = (club, u, part) => { out.push({ club, u, part, q: g.Gq.map(q => [q.x, q.y, q.z, q.w].map(r5)), p: g.P.map(p => p.toArray().map(r5)) }); };
if (process.argv[3] === '-') {
  for (const c of ['DR', '7I', 'SW', 'PT']) { g.setClub(c); let s = c.padEnd(3); for (const u of [0, 0.25, 0.5, 0.56, 0.62, 0.7, 0.8, 1]) { g.set(u); s += ` | ${u}: ${(g.missR * 100).toFixed(1)}cm L${(g.wr.L * 57.3).toFixed(0)} R${(g.wr.R * 57.3).toFixed(0)}`; } console.log(s); }
} else {
  g.setClub('7I'); for (let k = 0; k <= 100; k++) { g.set(k / 100); snap('7I', k / 100, 'swing'); }
  g.setClub('PT'); for (let k = 0; k <= 50; k++) { g.set(k / 50); snap('PT', k / 50, 'putt'); }
  for (const c of ['DR', 'SW']) { g.setClub(c); for (const u of [0, 0.25, 0.5, 0.56, 0.62, 0.8, 1]) { g.set(u); snap(c, u, 'check'); } }
  fs.writeFileSync(process.argv[3], JSON.stringify(out)); console.log('poses', out.length);
}
fs.rmSync(tmp, { recursive: true, force: true });
