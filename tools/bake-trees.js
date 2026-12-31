// node build.js && node tools/bake-trees.js && node build.js : the far cut-outs (art/trees/oak.webp ...) are pictures of the solid trees in src/trees3d.js, so near and far match. Run after changing a tree.
const { chromium } = require('/opt/npm-tools/node_modules/playwright'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), R = path.join(__dirname, '..');
(async () => { const b = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] }), p = await b.newPage(); p.on('pageerror', e => console.log(e.message)); p.on('console', m => m.type() === 'error' && console.log(m.text().slice(0, 600)));
  await p.route('http://bake.local/**', r => { const u = new URL(r.request().url()).pathname; if (u === '/') return r.fulfill({ contentType: 'text/html', body: '<p>' }); const f = path.join(R, 'dist', u); r.fulfill(fs.existsSync(f) ? { contentType: u.endsWith('.js') ? 'application/javascript' : 'image/webp', body: fs.readFileSync(f) } : { status: 404, body: '' }); }); await p.goto('http://bake.local/'); fs.mkdirSync('/tmp/baketrees', { recursive: true });
  for (const [out, slot, top] of [['oak', 'oak'], ['oakb', 'oakb'], ['maple', 'maple'], ['poplar', 'poplar'], ['mesq_tidy', 'mesq'], ['palm', 'palm'], ['pine', 'pine'], ['topa', 'oak', 1], ['topb', 'maple', 1], ['topmesq', 'mesq', 1], ['toppalm', 'palm', 1]]) { const d = await p.evaluate(async ([s, t]) => (await import('/trees3d.js')).bakeCutout(s, t), [slot, !!top]); fs.writeFileSync('/tmp/baketrees/' + out + '.png', Buffer.from(d.split(',')[1], 'base64')); }
  await b.close(); fs.writeFileSync('/tmp/baketrees/p.py', `
import numpy as np, glob, os, random
from PIL import Image
from scipy import ndimage as nd
def bleed(im):
    a=im[...,3]; i=nd.distance_transform_edt(a<200,return_distances=False,return_indices=True); im[...,:3]=im[i[0],i[1],:3]; return im
def half(im):  # 2x2 average, color weighted by coverage
    h,w=im.shape[0]//2*2,im.shape[1]//2*2; q=im[:h,:w].reshape(h//2,2,w//2,2,4); al=q[...,3:]/255; s=al.sum((1,3)); rgb=(q[...,:3]*al).sum((1,3))/np.maximum(s,1e-3); return np.dstack([rgb,s[...,0]*255/4])
o='${R}/art/trees/'; P={}
for f in sorted(glob.glob('/tmp/baketrees/*.png')):
    n=os.path.basename(f)[:-4]; im=half(np.array(Image.open(f).convert('RGBA')).astype(np.float32)); P[n]=im; Image.fromarray(bleed(im.copy()).clip(0,255).astype('uint8')).save(o+n+'.webp',quality=86,exact=True,alpha_quality=95); print(n,im.shape[:2],os.path.getsize(o+n+'.webp'))
Image.open(o+'poplar.webp').save(o+'young.webp',quality=86,exact=True)
random.seed(5); W,H=1500,560; c=Image.new('RGBA',(W,H),(0,0,0,0))  # the wall of woods behind: the same trees, overlapped, darker toward the back
for row,(k,sc,n) in enumerate([(0.42,0.98,15),(0.6,0.9,14),(0.82,0.78,12)]):
    for j in range(n):
        t=P[random.choice(['oak','oakb','maple','poplar','maple'])].copy(); t[...,:3]*=k*random.uniform(.88,1.1); g=int(H*sc*random.uniform(.8,1)); im=Image.fromarray(t.clip(0,255).astype('uint8')); w=int(im.width*g/im.height); im=im.resize((w,g)); x=int((j+.5)/n*(W-w*.4)-w*.3+random.uniform(-30,30)); x=max(0,min(W-w,x)); c.alpha_composite(im,(x,H-g))
Image.fromarray(bleed(np.array(c).astype(np.float32)).clip(0,255).astype('uint8')).save(o+'forest.webp',quality=84,exact=True)
`); console.log(execFileSync('python3', ['/tmp/baketrees/p.py']).toString()); })();
