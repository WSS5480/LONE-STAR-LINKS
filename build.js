// node build.js -> dist/ (index.html + engine + Three.js module + renderer modules + art + PWA). No npm, no network:
// Three.js is vendored at src/vendor/three.module.min.js. Served from a sub-path (/golf/), so every URL is relative.
// Art is a data swap: any art/tex/<name>.jpg|png|webp (grass_fairway, grass_rough, sand, green, bark, leaves, water_normal, sky)
// and art/golfer.webp (+ golfer.json) are copied and listed in window.ART; the renderer uses them instead of its procedural textures.
const fs = require('fs'), path = require('path');
const out = 'dist';
fs.rmSync(out, { recursive: true, force: true });
const cp = (a, b) => { fs.mkdirSync(path.dirname(path.join(out, b)), { recursive: true }); fs.copyFileSync(a, path.join(out, b)); };
const art = { tex: {}, trees: {}, golfer: null };
if (fs.existsSync('art/tex')) for (const f of fs.readdirSync('art/tex')) {
  const m = f.match(/^([a-z_]+)\.(jpg|jpeg|png|webp)$/i); if (!m) continue;
  cp('art/tex/' + f, 'art/tex/' + f); art.tex[m[1].toLowerCase()] = 'art/tex/' + f;
}
if (fs.existsSync('art/trees')) for (const f of fs.readdirSync('art/trees')) { const m = f.match(/^([a-z_]+)\.(webp|png)$/i); if (!m) continue; cp('art/trees/' + f, 'art/trees/' + f); art.trees[m[1].toLowerCase()] = 'art/trees/' + f; }
if (fs.existsSync('art/golfer.bin')) cp('art/golfer.bin', 'art/golfer.bin'); // the realistic golfer (tools/golfer/make.py)
if (fs.existsSync('art/bay')) for (const f of fs.readdirSync('art/bay')) cp('art/bay/' + f, 'art/bay/' + f); // Laguna's skyline and rocket (tools/bake-bay.js)
for (const f of ['head.bin', 'face.jpg']) if (fs.existsSync('art/' + f)) cp('art/' + f, 'art/' + f); // his head and default face (tools/golfer/face_build.py)
// the face finder + maps for ADD PHOTO (~16 MB): copied to face/, loaded only when someone adds a photo, never in the offline list below
const FM = 'src/vendor/facemesh'; if (fs.existsSync(FM)) for (const f of fs.readdirSync(FM)) cp(FM + '/' + f, 'face/' + f);
if (fs.existsSync('art/face')) for (const f of fs.readdirSync('art/face')) cp('art/face/' + f, 'face/' + f);
if (fs.existsSync('art/golfer.webp')) { cp('art/golfer.webp', 'art/golfer.webp'); art.golfer = { src: 'art/golfer.webp' }; if (fs.existsSync('art/golfer.json')) art.golfer.sheet = JSON.parse(fs.readFileSync('art/golfer.json', 'utf8')); }
cp('src/vendor/three.module.min.js', 'three.module.min.js');
const JS = ['golf.js', 'net.js', 'src/sfx.js', 'src/tex.js', 'src/venue.js', 'src/bay.js', 'src/trees3d.js', 'src/world.js', 'src/oldgolfer.js', 'src/head.js', 'src/face.js', 'src/myface.js', 'src/golfer.js', 'src/ui.js', 'src/howto.js', 'src/lobby.js', 'src/auto.js', 'src/main.js'];
const V = Date.now().toString(36);
// human build label in US Central time, e.g. "Build Dec 7 · 12:41 AM"
const BUILT = 'Build ' + new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' }) + ' · ' + new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
for (const f of JS) {
  // module imports carry the build version so a phone never mixes old and new files
  const src = fs.readFileSync(f, 'utf8').replace(/(from |import\()'\.\/([a-z]+)\.js'/g, (m, k, n) => `${k}'./${n}.js?v=${V}'`).replace(/from '\.\/three\.module\.min\.js\?v=[a-z0-9]+'/g, "from './three.module.min.js'");
  fs.writeFileSync(path.join(out, path.basename(f)), src);
}
let h = fs.readFileSync('src/index.html', 'utf8').replace('/*ART*/{}', () => JSON.stringify(art)).replace(/__V__/g, V).replace(/__BUILT__/g, BUILT);
fs.writeFileSync(path.join(out, 'index.html'), h);
for (const f of fs.readdirSync('pwa')) cp('pwa/' + f, f);
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]);
const list = ['./'].concat(walk(out).map(f => f.slice(out.length + 1)).filter(f => f !== 'index.html' && f !== 'sw.js' && !f.startsWith('face/') && f !== 'face.js'));
const sw = fs.readFileSync(path.join(out, 'sw.js'), 'utf8').replace("['./']", () => JSON.stringify(list)).replace('__V__', V);
fs.writeFileSync(path.join(out, 'sw.js'), sw);
const kb = walk(out).reduce((a, f) => a + fs.statSync(f).size, 0) / 1024;
console.log('dist/ built:', list.length, 'files,', Math.round(kb), 'KB; painted textures:', Object.keys(art.tex).join(', ') || 'none yet (procedural)', art.golfer ? '+ golfer sheet' : '');
