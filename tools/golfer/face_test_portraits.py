# Synthetic people for testing the photo feature: this head pulled into other face shapes, painted with other skin, brows, eyes, beards, given
# strand hair and glasses, and photographed in Cycles. Nobody real. python3 tools/golfer/face_test_portraits.py <outdir> [names]
import os, sys, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import face_build as fb, face_paint as fp, face_geo as fg, face_render as R
from PIL import Image
OUT = sys.argv[1]; ONLY = sys.argv[2:]
# shape: landmark -> (outward, up, forward) in cm; pairs are mirrored
P = dict(
  ann=dict(p=dict(skin=(238, 200, 178), hair=(176, 132, 78), brow=(140, 100, 62), iris=(88, 126, 160), age=.3, shadow=.25, lipk=.6), hs='short', sh={10: (0, .5, 0), 152: (0, -1.0, .1), 172: (-.7, -.4, 0), 149: (-.5, -.7, 0), 234: (-.5, 0, 0), 205: (-.4, 0, 0), 98: (-.25, 0, 0), 4: (0, -.2, .35), 105: (0, .2, 0)}),
  bo=dict(p=dict(skin=(196, 146, 112), hair=(34, 24, 20), iris=(70, 46, 28), beard=.95, browd=1.5, browh=1.25, age=.45), hs='full', sh={152: (0, -.3, .4), 172: (.8, 0, 0), 149: (.7, -.2, 0), 234: (.4, 0, 0), 4: (0, -.1, .4), 6: (0, 0, .3), 98: (.25, 0, 0), 105: (0, -.35, .2)}),
  cal=dict(p=dict(skin=(82, 52, 38), hair=(18, 15, 14), brow=(20, 16, 14), iris=(44, 28, 20), lip=(96, 52, 48), age=.25, shadow=.5), hs='crop', sh={98: (.55, 0, 0), 4: (0, 0, -.2), 0: (0, .25, .25), 17: (0, -.35, .3), 61: (.3, 0, 0), 205: (.45, 0, .2), 234: (.35, 0, 0), 152: (0, .3, 0)}),
  dee=dict(p=dict(skin=(244, 208, 190), hair=(150, 66, 34), brow=(150, 84, 52), iris=(92, 122, 84), age=.1, shadow=0, freckles=160, lip=(196, 104, 100), browd=.7, browh=.6), hs='long', sh={172: (-.8, .3, 0), 149: (-.8, .4, 0), 152: (0, .7, -.1), 98: (-.3, 0, 0), 4: (0, .3, -.1), 33: (.15, .1, 0), 159: (0, .15, 0), 145: (0, -.1, 0), 105: (0, .35, 0), 0: (0, .1, .1)}),
  eli=dict(p=dict(skin=(142, 96, 68), hair=(120, 116, 112), brow=(60, 52, 48), iris=(54, 36, 26), age=1.0, beard=.28, beardcol=(130, 126, 122), tired=1.6), hs='bald', sh={4: (0, -.3, .6), 6: (0, 0, .35), 98: (.4, -.1, 0), 152: (0, -.5, .3), 172: (.3, -.3, 0), 205: (-.3, -.2, -.2), 10: (0, .4, 0)}),
  fay=dict(p=dict(skin=(226, 182, 148), hair=(22, 18, 18), iris=(40, 26, 18), age=.15, shadow=.1, browd=.9), hs='full', glasses=True, sh={205: (.4, .2, .15), 234: (.45, 0, 0), 152: (0, .4, -.1), 172: (0, .3, 0), 6: (0, 0, -.3), 4: (0, .1, -.3), 98: (.15, 0, 0), 159: (0, -.12, 0), 105: (0, .2, -.1)}))
P['gus'] = dict(p=dict(skin=(222, 172, 146), hair=(168, 164, 160), brow=(120, 112, 104), iris=(84, 112, 138), age=.9, beard=.9, beardcol=(196, 192, 186), tired=1.2, ruddy=1.3), hs='short', sh={152: (0, -.2, .2), 172: (.5, 0, 0), 205: (.3, 0, .1), 234: (.3, 0, 0), 98: (.25, 0, 0)})  # gray full beard
P['bo0'] = dict(P['bo'], p=dict(P['bo']['p'], beard=0))  # bo shaved (for a goatee made of the two)
SHOT = dict(gus=[('gus', {})], bo0=[('bo0', {})], ann=[('ann', {}), ('ann_turn', dict(yaw=17, pitch=4))], bo=[('bo', {}), ('bo_side', dict(light='side'))], cal=[('cal', {}), ('cal_dim', dict(light='dim'))], dee=[('dee', {}), ('dee_warm', dict(light='warm'))], eli=[('eli', {}), ('eli_tilt', dict(roll=14, yaw=-12))], fay=[('fay', {}), ('fay_turn50', dict(yaw=50))])
if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); h = fb.geometry(); lj = json.load(open(fb.HERE + '/face_landmarks.json')); L3 = np.array(lj['p3']); h.M['chin'] = L3[152][1]; Lp = fb.to_px(h, L3); h.M['gap'], Lp = fp.eye_gap(h.uv, h.T, h.isEye, Lp); h.M['scalp'] = h.hmask
    G = fg.load.__globals__['bg'].main(); V, F, Gr = G['Vg'], G['M']['F'], G['M']['G']; bq = np.array([F[i] for i, g in enumerate(Gr) if g == 'body' and V[F[i]].mean(0)[1] < h.ycut + .006 and V[F[i]].mean(0)[1] > .3]); by = V[bq].mean(1)[:, 1]
    A = [np.array(a) for a in fb.ANCH] + [np.array(a) * [-1, 1, 1] for a in fb.ANCH if a[0]]; kern = lambda r, RR=.105: np.where(r < RR, (1 - r / RR) ** 4 * (4 * r / RR + 1), 0)
    for nm, d in P.items():
        if ONLY and nm not in ONLY: continue
        ctl, mv = [], []
        for i in fb.MID + fb.PAIR:
            c = L3[i]; o = np.array(d['sh'].get(i, (0, 0, 0)), float) / 100; sg = np.sign(c[0]) if i in fb.PAIR else 0; ctl.append(c); mv.append(o * [sg, 1, 1])
            if i in fb.PAIR: ctl.append(c * [-1, 1, 1]); mv.append(o * [-sg, 1, 1])
        ctl = np.array(ctl + A); mv = np.array(mv + [np.zeros(3)] * len(A)); K = kern(np.linalg.norm(ctl[:, None] - ctl[None], axis=-1)) + np.eye(len(ctl)) * 1e-3; W = np.linalg.solve(K, mv); warp = lambda p: p + kern(np.linalg.norm(p[:, None] - ctl[None], axis=-1)) @ W
        Pw = warp(h.P) * 1.0; m = fp.sm(h.ycut + .045, h.ycut + .012, h.P[:, 1])[:, None]; Pw = Pw * (1 - m) + h.P * m; Nw = h.N + fg.normals(Pw, h.T) - fg.normals(h.P, h.T); Nw /= np.linalg.norm(Nw, axis=1)[:, None]
        pp = dict(d['p']); pp['ao'] = .35; pp['shaved'] = {'bald': 0, 'long': .6, 'full': .8}.get(d['hs'], 1.0); tex = f'{OUT}/_{nm}.png'; fp.save(fp.paint(h.M, Lp, pp, seed=hash(nm) % 1000 if False else sum(map(ord, nm))), tex, 1024)
        rng = np.random.RandomState(4); lin = lambda c: tuple((np.array(c) / 255.) ** 2.2)
        def strands(n, zone, length, lift, curl, wid=.00022):
            T = h.T; ar = np.linalg.norm(np.cross(Pw[T[:, 1]] - Pw[T[:, 0]], Pw[T[:, 2]] - Pw[T[:, 0]]), axis=1); ar *= zone[T].max(1) > .05; t = rng.choice(len(T), n, p=ar / ar.sum()); b = rng.dirichlet((1, 1, 1), n); p = np.einsum('nk,nkd->nd', b, Pw[T[t]]); q = np.einsum('nk,nkd->nd', b, h.P[T[t]]); no = np.einsum('nk,nkd->nd', b, Nw[T[t]]); no /= np.linalg.norm(no, axis=1)[:, None]
            return p, q, no
        def ribbons(p, no, dirs, L, wid, grav):
            vs, ts = [], []; sd = np.cross(dirs, no + .3); sd /= np.linalg.norm(sd, axis=1)[:, None]; n = len(p); prev = p; rows = []
            for k in range(5):
                f = k / 4; c = p + dirs * (L * f)[:, None] + no * (L * .0)[:, None] + np.array([0, -1, 0]) * (grav * f * f)[:, None]; w = wid * (1 - .75 * f); rows.append((c - sd * w, c + sd * w))
            Vv = np.concatenate([np.stack(r, 1).reshape(-1, 3) for r in rows]); T = []
            for k in range(4):
                a = k * 2 * n + np.arange(n) * 2; b = a + 2 * n; T += [np.stack([a, a + 1, b + 1], 1), np.stack([a, b + 1, b], 1)]
            return Vv, np.concatenate(T)
        parts = []
        if d['hs'] != 'bald':
            n = dict(crop=34000, short=30000, full=32000, long=30000)[d['hs']]; p, q, no = strands(n, fp.sm(-.012, .0, h.over_line(h.P)) * (1 - h.ear), 0, 0, 0); ol = h.over_line(q) + rng.normal(size=n) * .002; k = ol > 0; p, q, no, ol = p[k], q[k], no[k], ol[k]
            crown = np.array([.012, h.y1, .015]); out = p - crown; out -= no * np.sum(out * no, 1)[:, None]; out /= np.linalg.norm(out, axis=1)[:, None] + 1e-6; topk = fp.sm(h.ey + .04, h.ey + .1, q[:, 1]); r = rng.normal(size=(len(p), 3)) * .18
            if d['hs'] == 'crop': D = no + r * 1.5; L = np.full(len(p), .005); gr = 0 * L
            elif d['hs'] == 'short': D = no * (.7 + .5 * topk[:, None]) + out * .8 + r; L = .008 + .016 * topk; gr = L * 0
            elif d['hs'] == 'full': D = no * (.75 + .5 * topk[:, None]) + out * .9 + r; L = (.014 + .034 * topk) * np.clip(ol / .02, .35, 1); gr = L * .35
            else: D = no * .5 + out * .9 + r * .7; L = np.where(topk > .5, .06, .04); gr = np.where(topk > .5, .0, .05)
            D /= np.linalg.norm(D, axis=1)[:, None]; Vv, Tt = ribbons(p, no, D, L * rng.uniform(.7, 1.1, len(p)), .0004, gr); parts.append((Vv, Tt, lin(pp['hair'])))
            if d['hs'] == 'long':
                lh = fb.long_hair(h); q0 = lh[0].reshape(31, 9, 3); n = 12000; i = rng.uniform(0, 30, n); i0 = np.minimum(i.astype(int), 29); fr = (i - i0)[:, None]; rows = []
                off = rng.uniform(0, .014, n)[:, None]; Vv = []; 
                for k in range(9): c = q0[i0, k] * (1 - fr) + q0[i0 + 1, k] * fr; o = c * [1, 0, 1] - [0, 0, .04]; o /= np.linalg.norm(o, axis=1)[:, None]; c = c + o * (off + .004) + rng.normal(size=(n, 3)) * .0012; s = np.cross(o, [0, 1, 0]); Vv.append(np.stack([c - s * .00045, c + s * .00045], 1).reshape(-1, 3))
                T = []; 
                for k in range(8): a = k * 2 * n + np.arange(n) * 2; b = a + 2 * n; T += [np.stack([a, a + 1, b + 1], 1), np.stack([a, b + 1, b], 1)]
                parts.append((np.concatenate(Vv), np.concatenate(T), lin(pp['hair'])))
        if pp.get('beard', 0) > .5:
            bz = fp.beard_zone(Lp, h.M); u = np.clip((h.uv * [1, -1] + [0, 1]) * fp.S, 0, fp.S - 1).astype(int); z = bz[u[:, 1], u[:, 0] % fp.S]; p, q, no = strands(18000, z, 0, 0, 0); uq = fg.head_uv(q, h.y0, h.y1); zz = bz[np.clip(((1 - uq[:, 1]) * fp.S).astype(int), 0, fp.S - 1), (uq[:, 0] * fp.S).astype(int) % fp.S]; k = rng.uniform(size=len(p)) < zz; p, no = p[k], no[k]
            D = no * .5 + np.array([0, -.8, 0]) + rng.normal(size=(len(p), 3)) * .3; D /= np.linalg.norm(D, axis=1)[:, None]; parts.append((*ribbons(p, no, D, np.full(len(p), .009), .0002, np.zeros(len(p))), lin(pp.get('beardcol', pp['hair']))))
        for name, s in SHOT[nm]:
            sc = R.reset(720, 900, 20); o = R.mesh('h', Pw, h.T, Nw, uv=h.uv); R.seam(o); R.mat(o, img=tex, rough=.42, sss=.12)
            for k, (Vv, Tt, c) in enumerate(parts): ho = R.mesh('hair%d' % k, Vv, Tt); R.mat(ho, color=c, rough=.42)
            sv, inv = np.unique(bq[by <= h.ycut + .006], return_inverse=True); sk = by[:] > 9; bt = inv.reshape(-1, 4); B = V[sv].copy(); hi = B[:, 1] > h.ycut - .03; B = B + fg.normals(V, np.concatenate([bq[:, :3], bq[:, [0, 2, 3]]]))[sv] * .006; bo = R.mesh('body', B, np.concatenate([bt[:, :3], bt[:, [0, 2, 3]]])); R.mat(bo, color=(.10, .16, .28), rough=.9)
            if d.get('glasses'): g, gt = fb.glasses(h); go = R.mesh('gl', warp(g), gt); R.mat(go, color=(.01, .01, .01), rough=.25)
            tg = (0, .845, .06); R.cam(tg, s.get('yaw', 0), s.get('pitch', 2), .95, 48, s.get('roll', 0)); L = s.get('light', 'soft')
            if L == 'soft': R.world((.62, .68, .74), .75); R.light(tg, -30, 35, 16, 1.0); R.light(tg, 60, 10, 5, 1)
            elif L == 'side': R.world((.45, .5, .55), .35); R.light(tg, -75, 20, 26, .5)
            elif L == 'dim': R.world((.3, .32, .4), .30); R.light(tg, 25, 30, 4.5, .7, (1, .85, .7))
            else: R.world((.7, .5, .32), .55); R.light(tg, 35, 40, 15, .4, (1, .74, .45))
            R.go(f'{OUT}/{name}.png'); Image.open(f'{OUT}/{name}.png').convert('RGB').save(f'{OUT}/{name}.jpg', quality=92); print(name)
