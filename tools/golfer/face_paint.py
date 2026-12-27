# Paints a natural face texture in the head's cylinder layout (see face_geo.py). Used for the golfer's default face, for the "plain skin"
# map a photo is blended into (src/face.js), and for the synthetic test portraits. Everything here is drawn by code: no photo of anyone.
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd

LIPS_O = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185]
LIPS_I = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191]
EYE = {'R': [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], 'L': [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]}
LIDU = {'R': [33, 246, 161, 160, 159, 158, 157, 173, 133], 'L': [263, 466, 388, 387, 386, 385, 384, 398, 362]}
LIDL = {'R': [33, 7, 163, 144, 145, 153, 154, 155, 133], 'L': [263, 249, 390, 373, 374, 380, 381, 382, 362]}
CREASE = {'R': [226, 247, 30, 29, 27, 28, 56, 190], 'L': [446, 467, 260, 259, 257, 258, 286, 414]}
BROWU = {'R': [70, 63, 105, 66, 107], 'L': [300, 293, 334, 296, 336]}
BROWL = {'R': [46, 53, 52, 65, 55], 'L': [276, 283, 282, 295, 285]}
IRIS = {'R': (468, [469, 470, 471, 472]), 'L': (473, [474, 475, 476, 477])}
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
S = 1024

def raster(uv, T, vals, S=S, key=None):
    """per-vertex values -> texture; where two parts share a texel the one with the larger key (outermost) wins"""
    out = np.zeros((S, S, vals.shape[1]), np.float32); kb = np.full((S, S), -1e9, np.float32)
    P = np.stack([uv[:, 0] * S, (1 - uv[:, 1]) * S], 1)
    for sh in (0, -S):  # triangles that run over the seam at the back are drawn again on the other side
        for t in T:
            p = P[t].copy()
            if np.ptp(p[:, 0]) > S / 2: p[p[:, 0] < S / 2, 0] += S   # crosses the seam at the back
            p = p + [sh, 0]
            if p[:, 0].max() < 0 or p[:, 0].min() > S: continue
            x0, x1 = int(max(0, np.floor(p[:, 0].min()))), int(min(S - 1, np.ceil(p[:, 0].max()))); y0, y1 = int(max(0, np.floor(p[:, 1].min()))), int(min(S - 1, np.ceil(p[:, 1].max())))
            if x1 < x0 or y1 < y0: continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5); d = (p[1, 1] - p[2, 1]) * (p[0, 0] - p[2, 0]) + (p[2, 0] - p[1, 0]) * (p[0, 1] - p[2, 1])
            if abs(d) < 1e-9: continue
            a = ((p[1, 1] - p[2, 1]) * (X - p[2, 0]) + (p[2, 0] - p[1, 0]) * (Y - p[2, 1])) / d; b = ((p[2, 1] - p[0, 1]) * (X - p[2, 0]) + (p[0, 0] - p[2, 0]) * (Y - p[2, 1])) / d; c = 1 - a - b
            m = (a >= -.02) & (b >= -.02) & (c >= -.02); k = a * key[t[0]] + b * key[t[1]] + c * key[t[2]]; sub = kb[y0:y1 + 1, x0:x1 + 1]; m &= k > sub; sub[m] = k[m]
            out[y0:y1 + 1, x0:x1 + 1][m] = (a[..., None] * vals[t[0]] + b[..., None] * vals[t[1]] + c[..., None] * vals[t[2]])[m]
    miss = kb < -1e8; ix = nd.distance_transform_edt(miss, return_distances=False, return_indices=True); return out[ix[0], ix[1]]

def spline(p, n=60):
    p = np.asarray(p, float); t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; from scipy.interpolate import PchipInterpolator
    return PchipInterpolator(t, p)(np.linspace(0, t[-1], n))
def poly(pts, soft=0, S=S, close=True):
    im = Image.new('L', (S * 2, S * 2)); ImageDraw.Draw(im).polygon([(x * 2, y * 2) for x, y in pts], fill=255); a = np.asarray(im.resize((S, S), Image.BOX), np.float32) / 255
    return nd.gaussian_filter(a, soft) if soft else a
def line(pts, w, soft=0, S=S, taper=None):
    im = Image.new('L', (S * 2, S * 2)); d = ImageDraw.Draw(im); n = len(pts)
    for i in range(n - 1):
        ww = w * (1 if taper is None else taper(i / (n - 1))); d.line([(pts[i][0] * 2, pts[i][1] * 2), (pts[i + 1][0] * 2, pts[i + 1][1] * 2)], fill=255, width=max(1, int(round(ww * 2))))
        r = ww; d.ellipse([pts[i][0] * 2 - r, pts[i][1] * 2 - r, pts[i][0] * 2 + r, pts[i][1] * 2 + r], fill=255)
    a = np.asarray(im.resize((S, S), Image.BOX), np.float32) / 255; return nd.gaussian_filter(a, soft) if soft else a
def noise(rng, sig, S=S):
    n = nd.gaussian_filter(rng.normal(size=(S, S)).astype(np.float32), sig, mode='wrap'); return n / n.std()
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def eye_gap(uv, T, isEye, L, S=S):
    """where the eyeball shows between the lids; the eye landmarks are moved onto the edge of that opening, so lids, lashes and a photo's eyes line up with it"""
    skinT = T[~isEye[T].any(1)]; lay = Image.new('L', (S * 2, S * 2)); d = ImageDraw.Draw(lay); P = np.stack([uv[:, 0] * S, (1 - uv[:, 1]) * S], 1)
    for t in skinT:
        p = P[t]
        if np.ptp(p[:, 0]) < S * .4: d.polygon([(x * 2, y * 2) for x, y in p], fill=255, outline=255)
    cov = np.asarray(lay.resize((S, S), Image.BOX), np.float32) / 255; L = L.copy(); gap = np.zeros((S, S), np.float32)
    for s in 'RL':
        box = poly([L[i] for i in EYE[s]]); near = nd.binary_dilation(box > .3, iterations=14); g = (cov < .5) & near; lab, n = nd.label(g)
        k = max(range(1, n + 1), key=lambda i: ((lab == i) & (box > .3)).sum()); g = lab == k; gap = np.maximum(gap, nd.gaussian_filter(g.astype(np.float32), .7))
        xs = np.where(g.any(0))[0]; top = np.array([np.where(g[:, x])[0].min() for x in xs], float); bot = np.array([np.where(g[:, x])[0].max() + 1 for x in xs], float); x0, x1 = xs[0], xs[-1] + 1
        a, b = L[EYE[s][0]][0], L[EYE[s][8]][0]; oa, ob = (x0, x1) if a < b else (x1, x0); old = L.copy(); ym = (nd.gaussian_filter1d(top, 2)[[0, -1]] + nd.gaussian_filter1d(bot, 2)[[0, -1]]) / 2
        for tab, e in ((LIDU[s], nd.gaussian_filter1d(top, 1.5)), (LIDL[s], nd.gaussian_filter1d(bot, 1.5))):
            for i in tab:
                x = oa + (old[i][0] - a) / (b - a) * (ob - oa); L[i] = [x, np.interp(x, xs + .5, e)]
        for i, o in ((EYE[s][0], oa), (EYE[s][8], ob)): L[i] = [o, ym[0] if o == x0 else ym[1]]
        m0 = np.mean([old[i] for i in EYE[s]], 0); m1 = np.mean([L[i] for i in EYE[s]], 0); c = IRIS[s][0]; cy = (L[LIDU[s][4]][1] + L[LIDL[s][4]][1]) / 2
        nx = oa + (old[c][0] - a) / (b - a) * (ob - oa)
        for i in [c] + IRIS[s][1]: L[i] = [nx + old[i][0] - old[c][0], cy + old[i][1] - old[c][1]]
    return gap, L

def beard_shape(z):
    """a real beard's outline from the side: up into the sideburns in front of the ear, and a back edge that follows the jaw forward to the throat (not a straight cut). z: any square size"""
    n = z.shape[0]; k = 512. / n; Y, X = np.mgrid[0:n, 0:n].astype(np.float32) * k; d = np.abs(X - 255.5); st = lambda a, b, x: sm(a, b, x)
    back = np.interp(Y, [200, 330, 380, 420, 465, 512], [141, 146, 134, 114, 88, 60]); line = 326 - np.clip(d - 84, 0, 60) * 1.25
    burn = st(108, 120, d) * st(176, 204, Y); fill = np.maximum(burn * .9, st(-8, 10, Y - line) * st(70, 90, d) * st(300 - 60, 262, Y) * (Y < 345)); fill *= Y < 400
    return np.maximum(z, fill) * (1 - st(-9, 9, d - back))

def beard_zone(L, M, S=S):
    """where a full beard grows: below a line from the sideburns to the mouth corners, round the lips, along the jaw, fading out under it and toward the ears"""
    lm = lambda i: L[i]
    pts = [[S * .06, lm(132)[1] * .5 + lm(58)[1] * .5 - 26], lm(132) * .5 + lm(58) * .5, lm(213), lm(207) * .55 + lm(216) * .45, lm(206) * .6 + lm(92) * .4, lm(98) * .5 + lm(97) * .5 + [0, 3], lm(2) + [0, 5], lm(327) * .5 + lm(326) * .5 + [0, 3], lm(426) * .6 + lm(322) * .4, lm(427) * .55 + lm(436) * .45, lm(433), lm(361) * .5 + lm(288) * .5, [S * .94, lm(361)[1] * .5 + lm(288)[1] * .5 - 26], [S * .94, S], [S * .06, S]]
    up = nd.gaussian_filter(poly(pts), 7); p = M['pos']; yc = M['chin']; low = sm(-.036, -.006, p[..., 1] - yc + .10 * np.clip(.095 - p[..., 2], 0, .05)); side = sm(.020, .078, p[..., 2] + .004 * noise(np.random.RandomState(9), 5)); z = beard_shape(nd.gaussian_filter(up * low * side, 5))
    return z * (1 - poly([L[i] for i in LIPS_O], 1.5)) * (1 - .55 * poly([lm(84) + [0, 5], lm(314) + [0, 5], lm(18) + [10, 8], lm(18) + [-10, 8]], 4))

def paint(M, L, p, seed=3):
    """M: maps (ao, px = metres per texel hints not needed); L: landmark pixels at S; p: skin/brow/lip/iris/stubble/age ...  -> sRGB float image"""
    rng = np.random.RandomState(seed); skin = np.array(p.get('skin', (206, 158, 128)), np.float32) / 255; Y, X = np.mgrid[0:S, 0:S].astype(np.float32); lum = skin @ [.3, .59, .11]
    img = np.ones((S, S, 3), np.float32) * skin
    def blob(c, rx, ry=None): ry = ry or rx; return np.exp(-(((X - c[0]) / rx) ** 2 + ((Y - c[1]) / ry) ** 2))
    def mul(m, c): nonlocal img; img = img * (1 + m[..., None] * (np.asarray(c, np.float32) - 1))
    def mix(m, c): nonlocal img; img = img + m[..., None] * (np.asarray(c, np.float32) - img)
    soft = .55 + .45 * lum                                                    # redness reads less on dark skin
    red = np.array([1.03, .87, .85]) * soft + (1 - soft)
    for i in (50, 280): mul(blob(L[i], 70, 56) * .5 * p.get('ruddy', 1), red)
    mul(blob(L[4], 36, 32) * .7 * p.get('ruddy', 1), red); mul(blob(L[152] + [0, -14], 40, 26) * .4, red)
    mul(blob(L[10] + [0, 26], 150, 50) * .6, [1.03, 1.03, 1.0])
    for u in (M['earL'], M['earR']): mul(np.clip(u, 0, 1) * .34, np.array([1.02, .80, .78]) * soft + (1 - soft))
    for i, j in ((111, 143), (340, 372)): mul(blob(L[i] * .6 + L[230 if i == 111 else 450] * .4, 34, 14) * .55 * p.get('tired', 1), [.90, .86, .90])   # under the eyes
    img *= 1 + (.012 * noise(rng, 30) + .008 * noise(rng, 8))[..., None]; img *= 1 + noise(rng, 16)[..., None] * np.array([.002, .008, .009])
    img *= 1 + (.020 * noise(rng, .9) - .014 * np.maximum(0, noise(rng, 1.6) - .8))[..., None]                                                               # pores
    for _ in range(int(p.get('freckles', 14))):
        c = [rng.uniform(L[234][0], L[454][0]), rng.uniform(L[10][1], L[152][1])]; mul(blob(c, rng.uniform(1.2, 2.6)) * rng.uniform(.15, .45), [.72, .6, .55])
    ao = M['ao']; img *= (1 - p.get('ao', .75) * (1 - ao))[..., None] * np.stack([np.ones_like(ao), 1 - .10 * (1 - ao), 1 - .12 * (1 - ao)], -1)
    # folds: nose to mouth, forehead, crow's feet (age)
    age = p.get('age', .35)
    for a, b, c, d in ((129, 203, 206, 216), (358, 423, 426, 436)): mul(line(spline([L[a] + [0, 4], L[b], L[c], L[d]]), 3.2, 3.4) * (.22 + .5 * age), [.72, .62, .6])
    for k in range(3):
        y = L[151][1] - 6 - k * 17; xs = np.linspace(L[103][0] + 26, L[332][0] - 26, 9); mul(line(spline([[x, y + 3 * np.sin(j * 1.3 + k) + .0016 * (x - L[10][0]) ** 2 * .35] for j, x in enumerate(xs)]), 1.6, 1.8) * (.05 + .30 * age), [.74, .66, .64])
    for s, sg in (('R', -1), ('L', 1)):
        c = L[EYE[s][0]]
        for k in (-1, 0, 1): mul(line(spline([c + [sg * 8, k * 5], c + [sg * 18, k * 9], c + [sg * 28, k * 15]], 20), 1.2, 1.4) * .4 * age, [.72, .64, .62])
    # beard: shadow under the skin, then stubble / hair
    bz = beard_zone(L, M); bd = p.get('beard', 0.0); hair = np.array(p.get('hair', (58, 42, 32)), np.float32) / 255; bcol = np.array(p.get('beardcol', p.get('hair', (58, 42, 32))), np.float32) / 255
    sh = p.get('shadow', .5); mul(bz * (.5 * sh) * (1 - bd), [.86, .88, .92]); dots = np.maximum(0, noise(rng, .8) - .7); mul(np.clip(bz * bz * dots * .22 * sh, 0, 1), [.45, .42, .42])
    if bd > 0:
        st = nd.gaussian_filter1d(rng.normal(size=(S, S)).astype(np.float32), 5, axis=0); st = st / st.std(); den = np.clip(bd * 1.5 - .15 + .28 * st, 0, 1) * sm(.12, .75, bz + .10 * noise(rng, 3) * bd)
        mix(np.clip(den * min(1, .35 + bd * .75), 0, .96), bcol * (1 + .25 * np.clip(st, -1.6, 2))[..., None])
    # lips
    lo = poly(spline([L[i] for i in LIPS_O + LIPS_O[:1]], 160), 2.2); lc = np.array(p['lip'], np.float32) / 255 if 'lip' in p else skin * np.array([.86, .66, .66]) * (1 if lum > .4 else 1.12); k = lo * p.get('lipk', .72)
    lx = nd.gaussian_filter1d(rng.normal(size=(S, S)).astype(np.float32), 6, axis=0); lx = nd.gaussian_filter1d(lx, .8, axis=1); lx /= lx.std(); mix(k * (1 - .0), lc); mul(lo * (.5 + .5 * np.tanh(lx)) * .22, [.8, .76, .76])
    mid = spline([L[i] for i in (78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308)], 80); mid2 = spline([L[i] for i in (78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308)], 80); mm = (mid + mid2) / 2
    mul(line(mm, 3.6, 1.3, taper=lambda t: .7 + .3 * np.sin(np.pi * t)) * .92, np.array([.30, .20, .19])); mul(blob(L[14] + [0, 7], 30, 4) * .25, [1.22, 1.2, 1.2])
    # nostrils
    for i, j in ((2, 98), (2, 327)): mul(blob(L[i] * .52 + L[j] * .48 + [0, -1], 12, 5.5) * .85, [.34, .24, .22])
    # eyes
    ir = np.array(p.get('iris', (92, 64, 42)), np.float32) / 255
    for s, sg in (('R', -1), ('L', 1)):
        E = spline([L[i] for i in EYE[s] + EYE[s][:1]], 120); em = M['gap'] * (np.sign(X - S / 2) == sg); up = spline([L[i] for i in LIDU[s]]); lowr = spline([L[i] for i in LIDL[s]]); c = L[IRIS[s][0]].copy(); w = abs(L[EYE[s][0]][0] - L[EYE[s][8]][0]); r = w * .215; top = L[LIDU[s][4]][1]; bot = L[LIDL[s][4]][1]
        c = np.array([c[0], (top + bot) / 2 - (bot - top) * .04]); d = np.hypot(X - c[0], (Y - c[1]) * M['asp'])
        scl = np.array([.86, .83, .80]) * (1 - .30 * np.exp(-((Y - top) / (.30 * max(6, bot - top))) ** 2))[..., None] * (1 - .14 * (np.abs(X - c[0]) / w * 1.6) ** 2)[..., None]; img = img + em[..., None] * (scl - img)
        mul(em * blob(L[EYE[s][8]], 6, 5) * .8, [1.0, .68, .66])
        ang = np.arctan2(Y - c[1], X - c[0]); fib = .5 + .5 * np.sin(ang * 23 + 3 * np.sin(ang * 7)); irc = ir[None, None] * (.62 + .5 * np.clip(d / r, 0, 1) * fib + .25 * np.clip((Y - c[1]) / r, 0, 1))[..., None]
        im = sm(r + .9, r - .9, d) * em; img = img + im[..., None] * (irc - img); mul(im * sm(r * .72, r * .98, d), [.42, .40, .40]); mix(sm(r * .42 + .9, r * .42 - .9, d) * em, [.02, .018, .016])
        mul(em * np.exp(-((Y - top) / (.22 * max(6, bot - top))) ** 2) * .55, [.45, .42, .42]); mix(np.exp(-(((X - c[0] + r * .32) ** 2 + ((Y - c[1] + r * .34) * M['asp']) ** 2) / (r * .17) ** 2)) * .9 * em, [.98, .98, .98])
        lash = np.array(p.get('lash', (30, 22, 18)), np.float32) / 255; mix(line(up + [0, -.4], 2.6, .7, taper=lambda t: .75 + .25 * np.sin(np.pi * t)) * .92, lash); mix(line(lowr + [0, 1], 1.3, .8) * .42, lash); mul(line(lowr + [0, 5], 3, 2.4) * .22, [.84, .74, .72])
        cr = spline([L[i] for i in CREASE[s]]); mul(line(cr, 2.4, 1.8) * .45, [.58, .46, .43])
        # brow: single hairs, growing out and up
        bu = spline([L[i] for i in BROWU[s]], 40); bl = spline([L[i] for i in BROWL[s]], 40); bl = bu + (bl - bu) * p.get('browh', .85); bc = np.array(p.get('brow', p.get('hair', (58, 42, 32))), np.float32) / 255; lay = Image.new('L', (S * 2, S * 2)); dr = ImageDraw.Draw(lay)
        for _ in range(int(560 * p.get('browd', 1))):
            t = rng.uniform(0, 1); f = rng.uniform(0, 1); i = min(38, int(t * 39)); a = bu[i] * (1 - f) + bl[i] * f; tn = bu[i] - bu[i + 1]; tn /= np.linalg.norm(tn); lift = (1 - t) * .15 + t * 1.1   # t=1: inner end
            v = tn * (1 - .35 * lift) + np.array([0, -1]) * (lift * .75 - .25 * (1 - f) + .1); v /= np.linalg.norm(v); ln = rng.uniform(7, 13); b = a + v * ln; dr.line([(a[0] * 2, a[1] * 2), (b[0] * 2, b[1] * 2)], fill=int(rng.uniform(120, 235) * (min(1, t * 6 + .45) * min(1, (1 - t) * 5 + .5))), width=2)
        bm = nd.gaussian_filter(np.asarray(lay.resize((S, S), Image.BOX), np.float32) / 255, .5); body = poly(np.r_[bu, bl[::-1]], 3.2); mix(np.clip(body * .38 + bm * .85, 0, .95) * p.get('browk', 1), bc)
    if p.get('shaved'):  # clipped scalp: the shadow of the roots
        mix(M['scalp'] * (.30 + .10 * np.clip(noise(rng, .9), -1, 1)) * p['shaved'], hair)
    return np.clip(img, 0, 1)
def save(img, path, size=512, q=88):
    im = Image.fromarray((img * 255 + .5).astype(np.uint8)).resize((size, size), Image.LANCZOS); im.save(path, quality=q) if str(path).endswith('jpg') else im.save(path)
