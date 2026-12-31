# python3 tools/defringe-trees.py SRC_DIR : takes the pale rim off the photo tree cut-outs (Dec 31 2026): the outer ~2.5 px are trimmed and leaf color from inside is carried outward past the edge. Run once on originals (git show 0d..: before Dec 31).
import sys, glob, os, numpy as np
from PIL import Image
from scipy import ndimage as nd
out = os.path.join(os.path.dirname(__file__), '..', 'art', 'trees')
for n in 'oak oakb maple mesq_tidy mesquite palm pine poplar young topa topb topmesq toppalm forest bush shrubbox shrubazalea shrubflower shrubtexas'.split():
    p = os.path.join(sys.argv[1], n + '.webp')
    if not os.path.exists(p): continue
    im = np.array(Image.open(p).convert('RGBA')).astype(np.float32); a = im[..., 3] / 255; thin = n in ('palm', 'toppalm', 'pine')
    d = nd.distance_transform_edt(a > 0.6); lum = im[..., :3] @ [0.3, 0.59, 0.11]; loc = nd.gaussian_filter(lum * (d > 4), 9) / np.maximum(nd.gaussian_filter((d > 4).astype(float), 9), 1e-3)
    core = (d >= (2.2 if thin else 3.2)) & ~((d < 7) & (lum > loc * 1.35 + 8))
    i = nd.distance_transform_edt(~core, return_distances=False, return_indices=True); src = im[i[0], i[1], :3]; k = np.clip((6 - d) / 3, 0, 1)[..., None]; k = np.where(core[..., None], 0, np.maximum(k, (a < 0.6)[..., None])); rgb = im[..., :3] * (1 - k) + src * k
    cut = 0.7 if thin else 1.5; na = np.clip((d - cut) / 1.2 + 0.5, 0, 1); na = nd.gaussian_filter(na, 0.6)
    Image.fromarray(np.dstack([rgb, na * 255]).clip(0, 255).astype('uint8')).save(os.path.join(out, n + '.webp'), quality=86, exact=True, alpha_quality=95); print(n, end=' ')
