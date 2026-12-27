# Builds the golfer's head: art/head.bin (head mesh with face UVs, scalp for the hair, golf cap, glasses, landmark table), art/face.jpg (the
# default face, 512 px) and art/face/ (only loaded when someone adds a photo: plain.jpg = bare skin, maps.png = blend mask / beard zone /
# hairline + surface normals, lm.json = where each of the 478 face-finder points sits on this head).
#   MH=<makehuman data> FM=<@mediapipe/face_mesh package> CAN=<canonical_face_model.obj> python3 tools/golfer/face_build.py [--landmarks]
# --landmarks finds the 478 points again by rendering the head and running the face finder on it (needs node + playwright); otherwise the
# saved tools/golfer/face_landmarks.json is used. Rebuild after build_golfer.py's TARGETS change, so head and body keep the same neck.
import os, sys, json, subprocess, tempfile, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); ROOT = os.path.dirname(os.path.dirname(HERE))
import bpy  # noqa
from mathutils.bvhtree import BVHTree
from mathutils import Vector
from scipy import ndimage as nd
import face_geo as fg, face_paint as fp, binfmt
CAN = os.environ.get('CAN', '/home/claude/assets/facemesh/canonical_face_model.obj'); S = fp.S
can = np.array([[float(x) for x in l.split()[1:4]] for l in open(CAN) if l.startswith('v ')]); canT = [[int(x.split('/')[0]) - 1 for x in l.split()[1:]] for l in open(CAN) if l.startswith('f ')]
MIR = [int(np.argmin(np.linalg.norm(can - [-c[0], c[1], c[2]], axis=1))) for c in can] + [473, 476, 475, 474, 477, 468, 471, 470, 469, 472]
nb = [set() for _ in range(478)]
for f in canT:
    for a in f: nb[a] |= set(f)
for c, e in ((468, (159, 145, 158, 153)), (473, (386, 374, 385, 380))):
    for k in range(5): nb[c + k] = set(e)
NB = [sorted(set(n).union(*[nb[m] for m in n]) - {i}) for i, n in enumerate(nb)]
sm = fp.sm
# the points whose moves describe a face: 8 on the middle line (up/down, in/out) and 10 pairs (sideways, up/down, in/out), 46 numbers
MID = [10, 9, 6, 4, 2, 0, 17, 152]; PAIR = [105, 33, 133, 159, 98, 61, 205, 172, 149, 234]
ANCH = [[0, .985, .04], [0, .93, -.045], [0, .85, -.045], [.05, .93, -.02], [.075, .95, .04], [.045, .975, .09], [.05, .80, -.02], [.055, .745, .0], [.05, .745, .04], [0, .745, .06], [.0, .745, -.03]]  # ... and places that never move

class Head: pass
def hairline(P, ey, wob=0):
    """metres above (+) or below (-) the edge of the hair: across the forehead, round the temples, sideburns, over the ears, down to the nape"""
    X, Y, Z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    front = ey + .064 + .006 * sm(.008, .034, X) - .036 * sm(.034, .072, X) ** 1.4; ear = ey + .012 + .014 * np.exp(-((Z - .052) / .022) ** 2); back = ey - .050 - .010 * sm(.05, .0, X)
    burn = ey - .014 + .090 * sm(.082, .097, Z); sidel = np.where(Z > .078, burn, ear + (ey - .014 - ear) * sm(.069, .078, Z)); sidel = np.where(Z < .040, back + (ear - back) * sm(.004, .036, Z), sidel)
    sd = np.where(Z > .097, front, sidel); cen = np.where(Z > .06, front, back); k = np.where(Z > .06, sm(.050, .068, X), X > .054); return Y - (cen * (1 - k) + sd * k) + wob
def geometry():
    h = Head(); H = fg.load(); V = H['V']; Q = np.concatenate([H['hq'], H['eyes']]); T = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]]); vs, inv = np.unique(T, return_inverse=True)
    h.P = P = V[vs]; h.T = T = inv.reshape(-1, 3); h.N = N = H['N'][vs]; h.isEye = isEye = np.isin(vs, H['eyes']); N[isEye] = fg.normals(P, T)[isEye]; h.SI, h.SW = H['SI'][vs], H['SW'][vs]; h.J = H['J']; h.ycut = H['ycut']
    h.y0, h.y1 = P[:, 1].min(), P[:, 1].max(); h.uv = fg.head_uv(P, h.y0, h.y1); h.bvh = BVHTree.FromPolygons([tuple(p) for p in P], [tuple(map(int, t)) for t in T]); h.eL, h.eR = H['joints']['eye.L____head'], H['joints']['eye.R____head']
    rng = np.random.RandomState(2); D = rng.normal(size=(256, 3)); D /= np.linalg.norm(D, axis=1)[:, None]; h.AO = np.zeros(len(P))
    for i in range(len(P)):
        k = t = 0
        for d in D[D @ N[i] > .05]:
            c = d @ N[i]; t += c; r = h.bvh.ray_cast(Vector(P[i] + N[i] * 6e-4), Vector(d), .12); k += c * (0 if r[0] is None else 1 - (r[3] / .12) ** .5)
        h.AO[i] = 1 - k / t
    ey = h.ey = h.eL[1]; X, Y, Z = np.abs(P[:, 0]), P[:, 1], P[:, 2]
    h.ear = ((X > .066) & (Y > ey - .055) & (Y < ey + .02) & (Z < .09) & (Z > .02)).astype(float); h.ear = np.maximum(h.ear, ((X > .074) & (Y > ey - .06) & (Y < ey + .040) & (Z < .07)).astype(float))
    h.over_line = lambda P, wob=0: hairline(P, ey, wob); h.scalp = sm(-.005, .009, h.over_line(P)) * (1 - h.ear)
    m = fp.raster(h.uv, T, np.stack([h.AO, h.ear * (X > .074) * (P[:, 0] > 0), h.ear * (X > .074) * (P[:, 0] < 0), h.scalp, *N.T, *P.T, h.ear], 1).astype(np.float32), S, np.hypot(P[:, 0], P[:, 2] - fg.AXZ))
    h.M = dict(ao=nd.gaussian_filter(m[..., 0], 1.5), earL=nd.gaussian_filter(m[..., 1], 5), earR=nd.gaussian_filter(m[..., 2], 5), scalp=nd.gaussian_filter(m[..., 3], 3), nrm=m[..., 4:7], pos=m[..., 7:10], chin=ey - .1, asp=.72); rng = np.random.RandomState(5)
    wob = fp.noise(rng, 14) * .0018 + fp.noise(rng, 5) * .0012; h.hmask = nd.gaussian_filter(sm(-.008, .012, h.over_line(m[..., 7:10], wob)), 2) * (1 - np.clip(nd.gaussian_filter(m[..., 10], 2) * 1.2, 0, 1)); return h

def project(h, lm, W, Hh, tg, dist, lens):
    f = lens / 36 * max(W, Hh); o = np.array([tg[0], tg[1], tg[2] + dist]); out, rays = [], []
    for x, y, z in lm:
        d = np.array([(x * W - W / 2) / f, -(y * Hh - Hh / 2) / f, -1.]); d /= np.linalg.norm(d); r = h.bvh.ray_cast(Vector(o), Vector(d), 5)[0]; out.append((np.nan,) * 3 if r is None else tuple(r)); rays.append(d)
    out = np.array(out)
    for i in range(len(out)):  # rays that slip through the eye or mouth gap, or past the cheek: put them at their neighbours' depth
        z = np.nanmedian(out[NB[i], 2])
        if np.isnan(out[i, 2]) or out[i, 2] < z - .014: out[i] = tuple(h.bvh.find_nearest(Vector(o + rays[i] * ((z - o[2]) / rays[i][2])))[0])
    return out
def to_px(h, L3): u = fg.head_uv(L3, h.y0, h.y1); return np.stack([u[:, 0] * S, (1 - u[:, 1]) * S], 1)
def find(img, tmp):
    js = os.path.join(tmp, 'lm.json'); subprocess.run(['node', os.path.join(HERE, 'face_lm.js'), js, img], check=True); j = json.load(open(js))[img]; return np.array(j['lms'][0]), j['w'], j['h']
def landmarks(h):
    import face_render as R; tmp = tempfile.mkdtemp(); tg = (0, .86, .08); tex = tmp + '/t.png'; from PIL import Image; L3 = None
    for it in range(3):
        if it == 0: Image.new('RGB', (8, 8), (206, 158, 128)).save(tex)
        else: Lp = to_px(h, L3); h.M['gap'], Lp = fp.eye_gap(h.uv, h.T, h.isEye, Lp); fp.save(fp.paint(h.M, Lp, {}), tex, 1024)
        R.reset(560, 640, 24); o = R.mesh('h', h.P, h.T, h.N, uv=h.uv); R.seam(o); R.mat(o, img=tex, rough=.5, sss=.15)
        if it == 0: R.eyes(h)
        R.cam(tg, 0, 0, 1.2); R.world(); R.light(tg, -35, 35, 25); R.light(tg, 50, 10, 8); R.go(tmp + '/h.png'); l, W, Hh = find(tmp + '/h.png', tmp)
        p = project(h, l, W, Hh, tg, 1.2, 85); p = (p + p[MIR] * [-1, 1, 1]) / 2; n = np.array([tuple(h.bvh.find_nearest(Vector(x))[0]) for x in p]); print('landmarks: moved', None if L3 is None else round(float(np.linalg.norm(n - L3, axis=1).mean() * 1000), 2), 'mm'); L3 = n
    asp = Hh / W; mp = l * [1, asp, 1]; json.dump(dict(p3=np.round(L3, 5).tolist(), mp=np.round(mp, 5).tolist()), open(HERE + '/face_landmarks.json', 'w'))

def cap(h, off=.0065):
    """a six-panel golf cap: crown fitted over the skull, curved brim with a top and an underside, button; -> pos, uv, shade, tris"""
    ey = h.ey; top = h.P[:, 1].max(); cz = .040; NP, NR = 48, 9; yf, yb = ey + .053, ey + .004; band = lambda a: yb + (yf - yb) * (1 + np.cos(a)) / 2 + .004 * np.sin(a) ** 2; ytop = top + .013; bz = BVHTree.FromPolygons([tuple(p) for p in h.P], [tuple(map(int, t)) for t in h.T[(h.ear[h.T].max(1) == 0)]])
    def r_at(a, y):
        d = np.array([np.sin(a), 0, np.cos(a)]); r = bz.ray_cast(Vector(np.array([0, y, cz]) + d * .3), Vector(-d), .3)[0]; return 0 if r is None else np.hypot(r[0], r[2] - cz)
    A = np.arange(NP) / NP * 2 * np.pi; Rb = np.array([max(r_at(a, band(a)), r_at(a, band(a) + .012)) for a in A]); Rb = nd.gaussian_filter1d(Rb, 1.2, mode='wrap') + off
    pos, uv, sh, T = [], [], [], []
    def add(p, t, s): pos.append(p); uv.append(t); sh.append(s); return len(pos) - 1
    grid = []
    for k in range(NR):
        q = k / (NR - 1); row = []
        for j in range(NP + 1):
            a = A[j % NP]; fr = max(0, np.cos(a)); f = np.sin(q * np.pi / 2); y = band(a) + (ytop - band(a)) * f; pw = 2.3 + .9 * fr; r = Rb[j % NP] * max(0, 1 - f ** pw) ** (1 / pw)   # the front panels stand up a little straighter
            sk = r_at(a, min(y, top - .004)) + .004 if q < .93 else 0; r = max(r, min(sk, Rb[j % NP] * 1.05)); row.append(add([np.sin(a) * r, y, cz + np.cos(a) * r], [j / NP, .5 + .5 * q], 1))
        grid.append(row)
    for k in range(NR - 1):
        for j in range(NP): a, b, c, d = grid[k][j], grid[k][j + 1], grid[k + 1][j + 1], grid[k + 1][j]; T += [[a, b, c]] + ([[a, c, d]] if k < NR - 1 else [])
    c = add([0, ytop + .005, cz], [.5, .995], .92)   # the button
    br = [add([np.sin(t) * .008, ytop - .001, cz + np.cos(t) * .008], [.5, .97], .8) for t in np.arange(8) / 8 * 2 * np.pi]; T += [[c, br[i], br[(i + 1) % 8]] for i in range(8)]
    # turned-in rim, so the crown has an edge
    rim = [add([np.sin(A[j % NP]) * (Rb[j % NP] - .005), band(A[j % NP]) + .003, cz + np.cos(A[j % NP]) * (Rb[j % NP] - .005)], [j / NP, .5], .35) for j in range(NP + 1)]; e0 = [add(pos[grid[0][j]], [j / NP, .502], .5) for j in range(NP + 1)]
    for j in range(NP): T += [[e0[j], rim[j], rim[j + 1]], [e0[j], rim[j + 1], e0[j + 1]]]
    # brim: starts on the band, curved down at the sides
    NB_, MB = 20, 5; up, dn = [], []
    for side, tab in ((0, up), (1, dn)):
        for i in range(NB_ + 1):
            t = i / NB_ * 2 - 1; a = t * 1.06; rb = np.interp(a % (2 * np.pi), np.r_[A, 2 * np.pi], np.r_[Rb, Rb[0]]); b0 = np.array([np.sin(a) * (rb - .003), band(a) + .004, cz + np.cos(a) * (rb - .003)]); L = .074 * max(0, 1 - abs(t) ** 2.6) ** .5; row = []
            for m in range(MB):
                q = m / (MB - 1); x = b0[0] * (1 + .10 * q); z = b0[2] + L * q; y = b0[1] - (.006 * q + 5.2 * q * x * x * (1 - .25 * q) + .004 * q * q) * (L / .074) - (.0030 if side else 0) * (1 - .4 * q); row.append(add([x, y, z], [.5 + .46 * t, .02 + .44 * q], .42 if side else 1.0))
            tab.append(row)
    for i in range(NB_):
        for m in range(MB - 1):
            a, b, c, d = up[i][m], up[i + 1][m], up[i + 1][m + 1], up[i][m + 1]; T += [[a, d, c], [a, c, b]]; a, b, c, d = dn[i][m], dn[i + 1][m], dn[i + 1][m + 1], dn[i][m + 1]; T += [[a, b, c], [a, c, d]]
        a, b, c, d = up[i][-1], up[i + 1][-1], dn[i + 1][-1], dn[i][-1]; T += [[a, d, c], [a, c, b]]
    h.band = lambda P: band(np.arctan2(P[:, 0], P[:, 2] - cz)); return [np.array(x, float) for x in (pos, uv, sh)] + [np.array(T)]

def glasses(h):
    pos, T = [], []; ey = h.ey; bz = h.bvh
    def tube(path, r, closed, n=5):
        path = np.array(path, float); m = len(path); base = len(pos)
        for i in range(m):
            t = path[(i + 1) % m] - path[i - 1] if closed else path[min(m - 1, i + 1)] - path[max(0, i - 1)]; t /= np.linalg.norm(t); a = np.cross(t, [0, .3, 1.]); a /= np.linalg.norm(a); b = np.cross(t, a)
            for k in range(n): w = k / n * 2 * np.pi; pos.append(path[i] + (a * np.cos(w) + b * np.sin(w)) * r)
        for i in range(m if closed else m - 1):
            for k in range(n): p, q, u, v = base + i * n + k, base + i * n + (k + 1) % n, base + ((i + 1) % m) * n + (k + 1) % n, base + ((i + 1) % m) * n + k; T.extend([[p, q, u], [p, u, v]])
    zf = max(tuple(bz.ray_cast(Vector((0, ey + .004, .4)), Vector((0, 0, -1)), 1)[0])[2], h.P[:, 2].max() - .03) + .004
    for s in (1, -1):
        ring = []
        for k in range(22):
            w = k / 22 * 2 * np.pi; cx, sy = np.cos(w), np.sin(w); x = .0325 + .0245 * np.sign(cx) * abs(cx) ** .72; y = ey - .006 + .0185 * np.sign(sy) * abs(sy) ** .72; ring.append([s * x, y, zf - 2.6 * max(0, x - .02) ** 2 * 3 - .001])
        tube(ring, .0014, True); xo = .057; tube([[s * xo, ey + .004, zf - 2.6 * (xo - .02) ** 2 * 3 - .001], [s * .069, ey + .004, zf - .022], [s * .0745, ey + .003, .085], [s * .0765, ey + .001, .055], [s * .076, ey - .008, .036]], .0013, False, 4)
    tube([[.0095, ey + .001, zf - .001], [.005, ey + .004, zf + .001], [0, ey + .005, zf + .0018], [-.005, ey + .004, zf + .001], [-.0095, ey + .001, zf - .001]], .0014, False)
    return np.array(pos), np.array(T)

def long_hair(h):
    """the hanging part of long hair: a curtain from the temples round the back, to the bottom of the neck"""
    ey = h.ey; pos, nor, T, dens, uv = [], [], [], [], []; n, m = 30, 9; bz = h.bvh
    for i in range(n + 1):
        t = i / n * 2 - 1; a = np.pi + t * 1.88; d = np.array([np.sin(a), 0, np.cos(a)])
        for k in range(m):
            q = k / (m - 1); y = ey + .045 - q * .150; r = bz.ray_cast(Vector(np.array([0, max(y, h.ycut + .02), .04]) + d * .3), Vector(-d), .3)[0]; rr = np.hypot(r[0], r[2] - .04); r0 = bz.ray_cast(Vector(np.array([0, ey + .03, .04]) + d * .3), Vector(-d), .3)[0]; r0 = np.hypot(r0[0], r0[2] - .04)
            rad = max(rr, r0 * (1 - .22 * q ** 1.5)) + .002 + .006 * np.sin(q * np.pi) - .004 * q * q; pos.append(np.array([0, y, .04]) + d * rad); nor.append(d); dens.append(min(1, (1 - q) * 5 + .15) * min(1, (1 - abs(t)) * 9 + .1)); uv.append([a / (2 * np.pi) * 9, .35 + q * .9])
    for i in range(n):
        for k in range(m - 1): a, b, c, d = i * m + k, (i + 1) * m + k, (i + 1) * m + k + 1, i * m + k + 1; T += [[a, c, b], [a, d, c]]
    return [np.array(x, float) for x in (pos, nor, dens, uv)] + [np.array(T)]

def main():
    h = geometry(); os.makedirs(ROOT + '/art/face', exist_ok=True); lf = HERE + '/face_landmarks.json'
    if '--landmarks' in sys.argv or not os.path.exists(lf): landmarks(h)
    lj = json.load(open(lf)); L3 = np.array(lj['p3']); h.M['chin'] = L3[152][1]; Lp = to_px(h, L3); h.M['gap'], Lp = fp.eye_gap(h.uv, h.T, h.isEye, Lp); SKIN = (206, 158, 128)
    fp.save(fp.paint(h.M, Lp, dict(skin=SKIN, shadow=.45)), ROOT + '/art/face.jpg', 512, 86); print('face.jpg', os.path.getsize(ROOT + '/art/face.jpg'))
    fp.save(fp.paint(h.M, Lp, dict(skin=SKIN, shadow=0, freckles=0, age=.1, browk=0)), ROOT + '/art/face/plain.jpg', 512, 84)
    # maps for the photo: where it goes (inside the face outline, soft at jaw / ears / hairline), beard zone, scalp (hairline); surface normals
    ov = Lp[fp.OVAL].copy(); c = ov.mean(0); inn = c + (ov - c) * np.array([.955, .965]); hard = fp.poly(fp.spline(np.r_[inn, inn[:1]], 200)) > .5; dist = nd.distance_transform_edt(hard); feather = 30.; mask = sm(0, feather, dist)
    big = nd.binary_dilation(hard, iterations=60); bz = fp.beard_zone(Lp, h.M); ch = np.stack([mask, bz, h.hmask], -1); nr = nd.gaussian_filter(h.M['nrm'], (3, 3, 0)); nr /= np.linalg.norm(nr, axis=-1)[..., None] + 1e-9; nr[..., 0] = nr[..., 0]
    from PIL import Image
    q = lambda a: np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).resize((256, 256), Image.BOX)); Image.fromarray(np.concatenate([q(ch), q(nr * .5 + .5)], 1)).save(ROOT + '/art/face/maps.png', optimize=True)
    tri = [[f[0], f[1], f[2]] for f in canT]; json.dump(dict(uv=np.round(Lp / S, 5).tolist(), p3=np.round(L3, 5).tolist(), mp=lj['mp'], tri=tri, mir=MIR, skin=SKIN, mid=MID, pair=PAIR), open(ROOT + '/art/face/lm.json', 'w'), separators=(',', ':'))
    # ---- the head, with the seam at the back closed by doubled points
    P, T, uv = h.P, h.T.copy(), h.uv.copy(); dup = {}; src = list(range(len(P))); uv = [list(x) for x in uv]
    for t in T:
        us = [uv[v][0] for v in t]
        if max(us) - min(us) > .5:
            for k in range(3):
                if us[k] < .5:
                    v = t[k]
                    if v not in dup: dup[v] = len(src); src.append(src[v]); uv.append([uv[v][0] + 1, uv[v][1]])
                    t[k] = dup[v]
    src = np.array(src); uv = np.array(uv); pos = P[src]; neck = sm(h.ycut + .045, h.ycut + .012, pos[:, 1]); capv, capuv, capsh, capT = cap(h); gl, glT = glasses(h); lh = long_hair(h)
    n8 = lambda n: np.clip(np.round(np.c_[n, np.zeros(len(n))] * 127), -127, 127).astype(np.int8); u8 = lambda x: np.clip(np.round(np.asarray(x) * 255), 0, 255).astype(np.uint8)
    # scalp: what the hair grows on. thickness (mm) per style, how dense, how far above the cap's edge, strand direction out from the crown
    st = np.where((h.over_line(pos) > -.030))[0]; use = np.zeros(len(src), bool); use[st] = True; sT = T[use[T].any(1) & ~h.isEye[src[T]].any(1) & ((h.ear[src[T]] > .5).sum(1) < 3)]; sv, si = np.unique(sT, return_inverse=True); sT = si.reshape(-1, 3); sp = pos[sv]; ey = h.ey
    X, Y, Z = np.abs(sp[:, 0]), sp[:, 1], sp[:, 2]; topk = sm(ey + .025, ey + .125, Y); lump = np.sin(sp[:, 0] * 95 + sp[:, 2] * 40 + 1.) * np.sin(sp[:, 2] * 85 - sp[:, 0] * 30) * .5 + .5 * np.sin(sp[:, 0] * 60 - Y * 90 + 2.); short = 3.2 + 6.8 * topk + 2.5 * topk * sm(.06, .13, Z); full = 7 + 15 * topk + 12 * topk * sm(.05, .14, Z) - 2 * sm(.05, .0, Z) * (1 - topk) + 5 * topk * np.sin(sp[:, 0] * 38 + .6) + (1.2 + 4.5 * topk) * lump; short += (.4 + 1.6 * topk) * lump; lng = 7 + 9 * topk + 3 * topk * sm(.05, .14, Z) + (1 + 3 * topk) * lump
    d0 = sm(-.006, .022, h.over_line(sp)); fr = sm(.09, .125, Z) * sm(ey + .05, ey + .075, Y); short *= .25 + .75 * d0; full *= .3 + .7 * d0
    cr = np.array([.012, h.y1 + .004, .015]); rel = sp - cr; ang = np.arctan2(rel[:, 0], rel[:, 2]); dist = np.linalg.norm(rel, axis=1); suv = np.stack([ang / (2 * np.pi) * 9, dist / .11], 1); over = Y - h.band(sp)
    # strands cross the 180-degree line at the back: doubled points there too
    sv2 = list(range(len(sv))); suv = [list(x) for x in suv]; dd = {}
    for t in sT:
        a = [suv[v][0] for v in t]
        if max(a) - min(a) > 4.5:
            for k in range(3):
                if a[k] < 0:
                    v = t[k]
                    if v not in dd: dd[v] = len(sv2); sv2.append(sv2[v]); suv.append([suv[v][0] + 9, suv[v][1]])
                    t[k] = dd[v]
    sv2 = np.array(sv2); hv = sv[sv2]; mm = lambda x: np.clip(np.round(x[sv2] * 6), 0, 255).astype(np.uint8)
    hd = np.stack([mm(short), mm(full), mm(lng), u8(d0[sv2])], 1)
    from PIL import Image as I2; hm = np.asarray(I2.fromarray((h.hmask * 255).astype(np.uint8)).resize((192, 192), I2.BOX))[::-1]
    arrays = [('pos', pos.astype(np.float32)), ('nrm', n8(h.N[src])), ('uv', uv.astype(np.float32)), ('sidx', h.SI[src]), ('swt', (h.SW[src] * 255).round().astype(np.uint8)), ('tag', np.stack([u8(neck), u8(h.isEye[src] * 1.), u8(h.AO[src]), u8(h.scalp[src])], 1)), ('idx', T.astype(np.uint16)),
              ('hmask', hm), ('bmask', np.asarray(Image.fromarray(np.asarray(Image.open(ROOT + '/art/face/maps.png'))[:, :256, 1]).resize((192, 192), Image.BOX))[::-1]), ('hv', hv.astype(np.uint16)), ('hd', hd), ('huv', np.array(suv, np.float32)), ('hover', (over[sv2]).astype(np.float32)), ('hidx', sT.astype(np.uint16)),
              ('cpos', capv.astype(np.float32)), ('cuv', capuv.astype(np.float32)), ('csh', u8(capsh)), ('cidx', capT.astype(np.uint16)), ('gpos', gl.astype(np.float32)), ('gidx', glT.astype(np.uint16)),
              ('lpos', lh[0].astype(np.float32)), ('lnrm', n8(lh[1])), ('ldens', u8(lh[2])), ('luv', lh[3].astype(np.float32)), ('lover', (lh[0][:, 1] - h.band(lh[0])).astype(np.float32)), ('lidx', lh[4].astype(np.uint16))]
    ctl = [L3[i].tolist() for i in MID] + [L3[i].tolist() for i in PAIR]
    hdr = dict(ycut=float(h.ycut), headBone=h.J['head'].tolist(), skin=SKIN, mid=MID, pair=PAIR, ctl=np.round(ctl, 5).tolist(), anchors=ANCH, eyeY=float(ey))
    n = binfmt.write(ROOT + '/art/head.bin', hdr, arrays); print('head.bin', n, 'verts', len(pos), 'tris', len(T), 'scalp', len(hv), len(sT), 'cap', len(capv), len(capT), 'glasses', len(gl), len(glT))
    for f in ('plain.jpg', 'maps.png', 'lm.json'): print('face/' + f, os.path.getsize(ROOT + '/art/face/' + f))
if __name__ == '__main__': main()
