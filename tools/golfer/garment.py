# The golfer's clothes: a loose polo and slacks cut from the body's own surface, draped with a small cloth solver on the poses the game
# really uses (tools/golfer/dump-poses.mjs), and brought back to the rest pose as one offset set per swing point; plus belt, buckle, loops,
# collar, placket, buttons, pockets, hems, socks and golf shoes. Writes tools/golfer/cloth.npz, which make.py packs into art/golfer.bin.
#   node tools/golfer/dump-poses.mjs art/golfer.bin /tmp/poses.json && python3 tools/golfer/garment.py /tmp/poses.json
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_golfer as bg
from numba import njit
from scipy.spatial import cKDTree
import scipy.sparse as sp

HERE = os.path.dirname(os.path.abspath(__file__))
KEYS = [('swing', 0.0), ('swing', 0.25), ('swing', 0.5), ('swing', 0.62), ('swing', 0.8), ('swing', 1.0), ('putt', 0.0)]  # golfer.js reads this list from the file
sstep = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))

# ------------------------------------------------------------------ small mesh kit
def tnormals(P, T):
    n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); N = np.zeros_like(P)
    for k in range(3): np.add.at(N, T[:, k], n)
    return N / np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]
def edges_of(T):
    e = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1); return np.unique(e, axis=0, return_counts=True)
def adj(n, E):
    A = sp.coo_matrix((np.ones(len(E) * 2), (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), (n, n)).tocsr(); d = np.maximum(np.asarray(A.sum(1)).ravel(), 1); return sp.diags(1 / d) @ A
class Mesh:  # triangles + any number of per-vertex attributes carried through cutting and subdivision
    def __init__(s, A, T): s.A = A; s.T = T
    @property
    def P(s): return s.A['P']
    @property
    def n(s): return len(s.A['P'])
    def compact(s):
        u, inv = np.unique(s.T, return_inverse=True); s.A = {k: v[u] for k, v in s.A.items()}; s.T = inv.reshape(-1, 3); return s
    def subdivide(s):
        E, _ = edges_of(s.T); key = {(a, b): i + s.n for i, (a, b) in enumerate(E.tolist())}; A = {k: np.concatenate([v, (v[E[:, 0]] + v[E[:, 1]]) / 2]) for k, v in s.A.items()}; T = []
        for a, b, c in s.T.tolist():
            ab, bc, ca = key[min(a, b), max(a, b)], key[min(b, c), max(b, c)], key[min(c, a), max(c, a)]; T += [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]
        s.A = A; s.T = np.array(T); return s
    def cut(s, f):  # keep f >= 0; vertices next to the line are moved onto it, so the edge is a clean line
        f = f.copy(); E, _ = edges_of(s.T); a, b = E[:, 0], E[:, 1]; x = f[a] * f[b] < 0; a, b = a[x], b[x]; t = f[a] / (f[a] - f[b]); near = np.where(t < 0.5, a, b)
        cnt = np.bincount(near, minlength=s.n); hit = cnt > 0; new = {}
        for k, v in s.A.items():
            c = v[a] + (v[b] - v[a]) * (t[:, None] if v.ndim > 1 else t); acc = np.zeros_like(v); np.add.at(acc, near, c); v = v.copy(); v[hit] = acc[hit] / (cnt[hit][:, None] if v.ndim > 1 else cnt[hit]); new[k] = v
        s.A = new; f[hit] = 0; s.T = s.T[(f[s.T] >= 0).all(1)]; on = f == 0; s.A['on'] = np.maximum(s.A.get('on', np.zeros(s.n)), on * 1.0)
        return s.compact()
def loops(T):  # ordered boundary loops
    E, c = edges_of(T); be = E[c == 1]; nb = {}
    for a, b in be.tolist(): nb.setdefault(a, []).append(b); nb.setdefault(b, []).append(a)
    seen, out = set(), []
    for st in nb:
        if st in seen: continue
        L = [st]; seen.add(st); cur = st
        while True:
            nx = [w for w in nb[cur] if w not in seen]
            if not nx: break
            cur = nx[0]; seen.add(cur); L.append(cur)
        out.append(np.array(L))
    return out
def largest(m):
    from scipy.sparse.csgraph import connected_components
    E, _ = edges_of(m.T); k, lab = connected_components(sp.coo_matrix((np.ones(len(E)), (E[:, 0], E[:, 1])), (m.n, m.n)), False); big = np.bincount(lab).argmax(); m.T = m.T[lab[m.T[:, 0]] == big]; return m.compact()

# ------------------------------------------------------------------ poses
class Pose:
    def __init__(s, J, q, p):
        from scipy.spatial.transform import Rotation as R
        s.R = R.from_quat(np.array(q)).as_matrix(); s.t = np.array(p) - np.einsum('bij,bj->bi', s.R, J)
    def mats(s, W): return np.einsum('vb,bij->vij', W, s.R), W @ s.t
    def apply(s, P, W): A, t = s.mats(W); return np.einsum('vij,vj->vi', A, P) + t

# ------------------------------------------------------------------ cloth solver: position-based, quasi-static (the cloth is carried by the body and settles)
@njit(cache=True)
def solve(x, s, sn, back, rmax, inv, E, L, kE, kC, B, LB, kB, cp, cn, cd, g, iters, relax):
    n = len(x)
    for it in range(iters):
        for i in range(n):
            if inv[i] > 0: x[i, 1] -= g
        for e in range(len(E)):
            a, b = E[e, 0], E[e, 1]; w = inv[a] + inv[b]
            if w == 0: continue
            dx = x[b, 0] - x[a, 0]; dy = x[b, 1] - x[a, 1]; dz = x[b, 2] - x[a, 2]; l = (dx * dx + dy * dy + dz * dz) ** 0.5 + 1e-12
            c = (l - L[e]) / l / w * (kE if l > L[e] else kC)
            wa = inv[a] * c; wb = inv[b] * c; x[a, 0] += dx * wa; x[a, 1] += dy * wa; x[a, 2] += dz * wa; x[b, 0] -= dx * wb; x[b, 1] -= dy * wb; x[b, 2] -= dz * wb
        for e in range(len(B)):
            a, b = B[e, 0], B[e, 1]; w = inv[a] + inv[b]
            if w == 0: continue
            dx = x[b, 0] - x[a, 0]; dy = x[b, 1] - x[a, 1]; dz = x[b, 2] - x[a, 2]; l = (dx * dx + dy * dy + dz * dz) ** 0.5 + 1e-12
            if l > LB[e]: continue
            c = (l - LB[e]) / l / w * kB
            wa = inv[a] * c; wb = inv[b] * c; x[a, 0] += dx * wa; x[a, 1] += dy * wa; x[a, 2] += dz * wa; x[b, 0] -= dx * wb; x[b, 1] -= dy * wb; x[b, 2] -= dz * wb
        for i in range(n):
            if inv[i] == 0: continue
            for k in range(cp.shape[1]):  # stay outside the body: planes of the nearest skin points
                d = (x[i, 0] - cp[i, k, 0]) * cn[i, k, 0] + (x[i, 1] - cp[i, k, 1]) * cn[i, k, 1] + (x[i, 2] - cp[i, k, 2]) * cn[i, k, 2] - cd[i]
                if d < 0: d *= 0.6; x[i, 0] -= cn[i, k, 0] * d; x[i, 1] -= cn[i, k, 1] * d; x[i, 2] -= cn[i, k, 2] * d
            dx = x[i, 0] - s[i, 0]; dy = x[i, 1] - s[i, 1]; dz = x[i, 2] - s[i, 2]; d = dx * sn[i, 0] + dy * sn[i, 1] + dz * sn[i, 2]
            if d < -back[i]: q = -back[i] - d; x[i, 0] += sn[i, 0] * q; x[i, 1] += sn[i, 1] * q; x[i, 2] += sn[i, 2] * q; dx = x[i, 0] - s[i, 0]; dy = x[i, 1] - s[i, 1]; dz = x[i, 2] - s[i, 2]
            l = (dx * dx + dy * dy + dz * dz) ** 0.5  # never further than rmax from where the skeleton carries it
            if l > rmax[i]: k_ = rmax[i] / l; x[i, 0] = s[i, 0] + dx * k_; x[i, 1] = s[i, 1] + dy * k_; x[i, 2] = s[i, 2] + dz * k_

def drape(m, body, seq, caps, J, rest, rmax, pin, clear, g, warp, kC=0.5, kB=0.25, frames_it=(14, 60), rng=None):
    """m: garment (rest). body: (P, W, T) collider. seq: poses to run through; caps: index -> name of the ones to keep (settled longer).
    returns {name: posed positions}"""
    T = m.T; E, c = edges_of(T); P = m.P; W = m.A['W']; L = np.linalg.norm((P[E[:, 0]] - P[E[:, 1]]) * 1.0, axis=1) * warp(P[E].mean(1), P[E[:, 1]] - P[E[:, 0]])
    opp = {}
    for a, b, c_ in T.tolist():
        for u, v, w in ((a, b, c_), (b, c_, a), (c_, a, b)): opp.setdefault((min(u, v), max(u, v)), []).append(w)
    B = np.array([o for o in opp.values() if len(o) == 2]); LB = np.linalg.norm(P[B[:, 0]] - P[B[:, 1]], axis=1) * 0.97
    ord_ = np.random.RandomState(1).permutation(len(E)); E, L = E[ord_], L[ord_]; o2 = np.random.RandomState(2).permutation(len(B)); B, LB = B[o2], LB[o2]
    inv = 1.0 - pin; x = P.copy(); A0, t0 = np.tile(np.eye(3), (len(P), 1, 1)), np.zeros((len(P), 3)); out = {}
    bP, bW, bT = body; tr0 = cKDTree(bP); nb0 = bP[tr0.query(P)[1]]; back = np.maximum(np.linalg.norm(P - nb0, axis=1) - clear, 0.001)
    for f, ps in enumerate(seq):
        A1, t1 = ps.mats(W); loc = np.linalg.solve(A0, (x - t0)[..., None])[..., 0]; x = np.einsum('vij,vj->vi', A1, loc) + t1; A0, t0 = A1, t1
        s = np.einsum('vij,vj->vi', A1, P) + t1; sn = tnormals(s, T); bp = ps.apply(bP, bW); bn = tnormals(bp, bT); tr = cKDTree(bp)
        for r in range(frames_it[1] // frames_it[0] if f in caps else 1):
            _, ix = tr.query(x, k=3); solve(x, s, sn, back, rmax, inv, E, L, 1.0, kC, B, LB, kB, bp[ix], bn[ix], clear, g, frames_it[0], 1.0)
        if f in caps: out[caps[f]] = x.copy()
    return out

def sequence(poses, J, part):
    """a run through the whole motion: rest pose -> address, then the game's own swing; indexes of the captured keys"""
    from scipy.spatial.transform import Rotation as R, Slerp
    ps = [p for p in poses if p['part'] == part]; seq, caps = [], {}
    q1 = np.array(ps[0]['q']); p1 = np.array(ps[0]['p']); nb = len(q1); par = [bg.RI[p] if p else -1 for _, p in bg.RB]
    def loc(q): Q = R.from_quat(q).as_matrix(); return [Q[b] if par[b] < 0 else Q[par[b]].T @ Q[b] for b in range(nb)]
    L1 = loc(q1); sl = [Slerp([0, 1], R.from_matrix(np.stack([np.eye(3), l]))) for l in L1]
    for k in range(1, 25):
        t = k / 24; Q, P = [None] * nb, [None] * nb
        for b in range(nb):
            M = sl[b](t).as_matrix()
            if par[b] < 0: Q[b] = M; P[b] = J[b] * (1 - t) + p1[b] * t
            else: Q[b] = Q[par[b]] @ M; P[b] = P[par[b]] + Q[par[b]] @ (J[b] - J[par[b]])
        seq.append(Pose(J, R.from_matrix(np.stack(Q)).as_quat(), P))
    for p in ps:
        seq.append(Pose(J, p['q'], p['p']))
        if (part, p['u']) in KEYS: caps[len(seq) - 1] = (part, p['u'])
    return seq, caps

# ------------------------------------------------------------------ the body: rest points, weights, build (heavy / slim) offsets
def body_data(G):
    V = G['Vg']; F = G['M']['F']; Gr = G['M']['G']; J = G['J']; nb = len(bg.RB); W = np.zeros((len(V), nb)); np.add.at(W, (np.repeat(np.arange(len(V)), 4), G['SI'].astype(int).ravel()), G['SW'].ravel())
    Q = np.array([F[i] for i in range(len(F)) if Gr[i] == 'body']); T = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]]); JJ = np.stack([J[n] for n in bg.RN])
    tg = np.load(os.path.join(HERE, 'build_targets.npz')); hv, sl = tg['heavy'] * 1e-4, tg['slim'] * 1e-4
    # MakeHuman's heavy body is only a little heavier: add a belly, sides, seat, chest and thicker limbs along the skin's own normal
    N = tnormals(V, T); dom = np.array(bg.RN)[W.argmax(1)]; b = np.array([d.split('.')[0] for d in dom]); y = V[:, 1]; yb = J['root'][1] + 0.075
    A = lambda ks: sum(W[:, bg.RI[k]] for k in ks); sd = lambda n: [n + '.L', n + '.R']
    torso = np.clip(A(['root', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01'] + sd('clavicle')), 0, 1)
    Nh = N * [1, 0.35, 1]; fr = np.clip(N[:, 2], 0, 1); side = np.abs(N[:, 0]); bk = np.clip(-N[:, 2], 0, 1); gau = lambda c, w: np.exp(-((y - c) / w) ** 2)
    amt = torso * (gau(yb + 0.055, 0.125) * (0.082 * fr + 0.050 * side + 0.022 * bk) + gau(yb + 0.30, 0.10) * (0.020 * fr + 0.012 * side + 0.012 * bk) + gau(yb - 0.13, 0.10) * (0.018 * bk + 0.018 * side))
    def along(p, q): d = J[q] - J[p]; return ((V - J[p]) @ d) / (d @ d)
    for s in 'LR':
        t = along('upperarm.' + s, 'lowerarm.' + s); amt += 0.013 * W[:, bg.RI['upperarm.' + s]] * sstep(0.0, 0.35, t); t = along('lowerarm.' + s, 'hand.' + s); amt += 0.008 * (W[:, bg.RI['lowerarm.' + s]] + W[:, bg.RI['twist.' + s]]) * (1 - sstep(0.45, 0.8, t))
        t = along('upperleg.' + s, 'lowerleg.' + s); amt += 0.017 * W[:, bg.RI['upperleg.' + s]] * (1 - 0.6 * sstep(0.5, 1, t)); t = along('lowerleg.' + s, 'foot.' + s); amt += 0.008 * W[:, bg.RI['lowerleg.' + s]] * (1 - sstep(0.5, 0.85, t))
    fade = np.clip(1 - A(['head'] + sd('hand') + sd('foot') + sd('toe')) * 3, 0, 1) * (1 - sstep(J['neck'][1] - 0.03, J['neck'][1] + 0.03, y) * (np.abs(V[:, 0]) < 0.12))
    for s in 'LR': fade *= 1 - np.where(W[:, bg.RI['twist.' + s]] > 0.2, sstep(0.55, 0.85, along('lowerarm.' + s, 'hand.' + s)), 0)
    hv = (hv * 0.8 + Nh * amt[:, None]) * fade[:, None]; sl = sl * fade[:, None]
    used = np.unique(Q); palm = G['hands']['L']['n']
    return dict(V=V, Q=Q, T=T, W=W, J=J, JJ=JJ, hv=hv, sl=sl, N=N, dom=dom, used=used, palm=palm)

def taut(P, T, fixedN, bodyP, bodyN, clear, iters, ringf=None):
    """a taut skin over the body: smooth, but never closer to it than 'clear' (cloth bridges hollows, it doesn't follow every muscle)"""
    E, c = edges_of(T); A = adj(len(P), E); bd = np.zeros(len(P), bool); bd[np.unique(E[c == 1])] = True; EB = E[c == 1]; Ab = adj(len(P), EB); tr = cKDTree(bodyP); x = P.copy()
    for it in range(iters):
        q = A @ x; q[bd] = (Ab @ x)[bd] * 0.5 + x[bd] * 0.5
        if ringf is not None: q[bd] = ringf(q[bd], bd)
        x += 0.6 * (q - x)
        if it % 2 == 0:
            d, ix = tr.query(x, k=4)
            for k in range(4): h = ((x - bodyP[ix[:, k]]) * bodyN[ix[:, k]]).sum(1) - clear * (1 if k == 0 else 0.92); x -= bodyN[ix[:, k]] * np.minimum(h, 0)[:, None] * (0.9 if k == 0 else 0.35)
    return x

def make_base(B):
    V, W, J = B['V'], B['W'], B['J']; ybelt = J['root'][1] + 0.075; dom = B['dom']; base = np.array([d.split('.')[0] for d in dom]); N = B['N']
    bp = V[B['used']]; bn = N[B['used']]
    def pick(okv): f = B['Q'][okv[B['Q']].all(1)]; return np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])
    def attrs(): return dict(P=V.copy(), W=W.copy(), hv=B['hv'].copy(), sl=B['sl'].copy(), P0=V.copy())
    def finish(m, wi):
        E, _ = edges_of(m.T); A = adj(m.n, E); w = m.A['W']
        for _ in range(wi): w = 0.5 * w + 0.5 * (A @ w)
        i = np.argsort(-w, 1)[:, 4:]; np.put_along_axis(w, i, 0, 1); w /= w.sum(1, keepdims=True); m.A['W'] = w
        for k in ('hv', 'sl'):
            for _ in range(14): m.A[k] = 0.5 * m.A[k] + 0.5 * (A @ m.A[k])
        return m
    out = {}
    # ---- polo
    arm = {s: ((V - J['upperarm.' + s]) @ (J['lowerarm.' + s] - J['upperarm.' + s])) / np.sum((J['lowerarm.' + s] - J['upperarm.' + s]) ** 2) for s in 'LR'}
    isarm = {s: (dom == 'upperarm.' + s) | (dom == 'lowerarm.' + s) for s in 'LR'}
    ok = np.isin(base, ['spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'clavicle', 'root', 'upperarm', 'neck']) | (np.isin(base, ['lowerarm']))
    m = Mesh(attrs(), pick(ok)); f = np.full(len(V), 1.0)
    up = J['head'] - J['neck']; up /= np.linalg.norm(up); cN = J['neck'] + up * 0.004; ntilt = up * 0.86 + np.array([0, 0, 0.51]) * 1.0; ntilt /= np.linalg.norm(ntilt)
    f = np.minimum(f, (V[:, 1] - (ybelt - 0.012)) * 4)
    nk = (np.abs(V[:, 0]) < 0.10) & (V[:, 1] > J['neck'][1] - 0.09); f = np.where(nk, np.minimum(f, -((V - (J['neck'] + np.array([0, -0.004, 0]))) @ ntilt) * 4), f)
    SL = 0.60
    for s in 'LR': f = np.where(isarm[s], np.minimum(f, (SL - arm[s]) * 1.1), f)
    m = largest(m.cut(f)); m.subdivide()
    ta = np.zeros(m.n); t_ = {}
    for s in 'LR':
        d = J['lowerarm.' + s] - J['upperarm.' + s]; t = ((m.P - J['upperarm.' + s]) @ d) / (d @ d); a = m.A['W'][:, bg.RI['upperarm.' + s]] + m.A['W'][:, bg.RI['lowerarm.' + s]]; ta = np.maximum(ta, np.where(a > 0.35, np.clip(t, 0, SL) / SL * np.clip((a - 0.35) * 3, 0, 1), 0))
    y = m.P[:, 1]; belly = 1 - sstep(J['spine03'][1] - 0.02, J['spine02'][1] + 0.06, y)
    neckd = np.linalg.norm(m.P - cN, axis=1); clear = 0.007 + 0.008 * sstep(0.08, 0.2, neckd) + 0.012 * belly + 0.012 * ta ** 1.2; hemw = sstep(ybelt + 0.012, ybelt + 0.06, y); clear = clear * hemw + 0.007 * (1 - hemw)
    m.A['P'] = taut(m.P, m.T, None, bp, bn, clear, 70); m.A['ta'] = ta; m.A['clear'] = clear; out['shirt'] = finish(m, 6)
    # ---- slacks
    ok = np.isin(base, ['root', 'spine05', 'spine04', 'upperleg', 'lowerleg', 'foot']); m = Mesh(attrs(), pick(ok)); f = np.minimum(1.0, (ybelt + 0.012 - V[:, 1]) * 4)
    for s in 'LR': sel = (V[:, 0] > 0) == (s == 'L'); f = np.where(sel & np.isin(base, ['lowerleg', 'foot']), np.minimum(f, (V[:, 1] - (J['foot.' + s][1] - 0.002)) * 4), f)
    m = largest(m.cut(f)); m.subdivide(); y = m.P[:, 1]; yk = J['lowerleg.L'][1]; yf = J['foot.L'][1]; yh = J['upperleg.L'][1]
    clear = 0.007 + 0.004 * (1 - sstep(yh, ybelt, y)) + 0.008 * (1 - sstep(yk, yh - 0.02, y)) + 0.002 * (1 - sstep(yf, yk, y))
    leg = 1 - sstep(yk - 0.05, yk + 0.12, y)
    ybot = {s: J['foot.' + s][1] for s in 'LR'}
    P = taut(m.P, m.T, None, bp, bn, clear, 80)
    # lower legs: a straight tube round the shin (cloth hangs from knee and calf, it doesn't follow the ankle)
    for s in 'LR':
        sel = (P[:, 0] > 0) == (s == 'L'); a, b = J['lowerleg.' + s], J['foot.' + s]; ax = b - a; t = ((P - a) @ ax) / (ax @ ax); c = a + np.clip(t, -0.3, 1.2)[:, None] * ax + np.array([0, 0, -0.012]) * sstep(0, 0.6, t)[:, None] + np.array([0, 0, 0.030]) * sstep(0.6, 1.0, t)[:, None]
        r = P - c; r -= np.outer(r @ ax, ax) / (ax @ ax); l = np.linalg.norm(r, axis=1); tgt = 0.080 - 0.011 * np.clip(t, 0, 1); k = sel * sstep(0.02, 0.45, t); P += (r / np.maximum(l, 1e-6)[:, None]) * (np.maximum(tgt - l, 0) * k)[:, None]
    P = taut(P, m.T, None, bp, bn, clear, 6); m.A['P'] = P; m.A['clear'] = clear; out['pants'] = finish(m, 6)
    for s in 'LR':  # below the knee the slacks follow the shin bone alone (the hem doesn't turn with the shoe)
        fi, li = bg.RI['foot.' + s], bg.RI['lowerleg.' + s]; w = m.A['W']; w[:, li] += w[:, fi] * 0.85; w[:, fi] *= 0.15
    return out

if __name__ == '__main__' and os.environ.get('STEP') == 'base':
    G = bg.main(); B = body_data(G); g = make_base(B)
    for k, m in g.items(): E, c = edges_of(m.T); print(k, m.n, len(m.T), 'edge cm %.2f' % (100 * np.linalg.norm(m.P[E[:, 0]] - m.P[E[:, 1]], axis=1).mean()), 'loops', [len(l) for l in loops(m.T)])
    import pickle; pickle.dump({k: (m.A, m.T) for k, m in g.items()}, open('/tmp/body/w/base.pkl', 'wb'))

def limits(g, B):  # how far each point may swing from where the skeleton carries it, and which are held (belt line, neck line)
    J = B['J']; ybelt = J['root'][1] + 0.075; m = g['shirt']; P = m.P; y = P[:, 1]; cN = J['neck']; nd = np.linalg.norm(P - cN, axis=1); on = m.A['on'] > 0.5
    pin_s = ((on & ((y < ybelt + 0.004) | (nd < 0.11)))).astype(float); hb = sstep(ybelt + 0.012, ybelt + 0.06, y); hn = sstep(0.075, 0.16, nd); rs = 0.001 + hb * hn * (0.012 + 0.034 * (1 - sstep(J['spine02'][1] + 0.03, J['clavicle.L'][1] - 0.03, y)) + 0.016 * m.A['ta'])
    m = g['pants']; y = m.P[:, 1]; on = m.A['on'] > 0.5; pin_p = (on & (y > ybelt)).astype(float); rp = 0.001 + sstep(ybelt + 0.01, ybelt - 0.07, y) * 0.0 + (1 - sstep(ybelt - 0.09, ybelt + 0.006, y)) * (0.030 + 0.006 * (1 - sstep(-0.3, 0.0, y)))
    return dict(shirt=(pin_s, rs), pants=(pin_p, rp))

def settle(m, x, B, nm, ps=None):
    """after the drape: iron out crumbs smaller than a fold, unpick the knot under each arm, true up the hems"""
    J = B['J']; E, c = edges_of(m.T); A = adj(m.n, E); EB = E[c == 1]; bd = np.zeros(m.n, bool); bd[np.unique(EB)] = True; Ab = adj(m.n, EB); w = np.full(m.n, 0.55); P = m.P; pin = np.zeros(m.n, bool)
    if nm == 'shirt':
        for s in 'LR': d = np.linalg.norm(P - (J['upperarm.' + s] + np.array([-0.012 if s == 'L' else 0.012, -0.095, 0])), axis=1); w = np.maximum(w, 1 - sstep(0.09, 0.18, d)); 
        knot = w > 0.56
    else: d = np.linalg.norm(P - np.array([0, J['root'][1] - 0.10, 0.0]), axis=1); knot = d < 0.09; w = np.where(knot, 0.9, w)
    # wherever the skeleton has crushed the cloth together (a shoulder turned right round, an armpit, the crotch) it is unpicked more
    area = lambda P_: np.bincount(m.T.ravel(), np.repeat(np.linalg.norm(np.cross(P_[m.T[:, 1]] - P_[m.T[:, 0]], P_[m.T[:, 2]] - P_[m.T[:, 0]]), axis=1), 3), m.n); q = 1 - sstep(0.35, 0.85, area(x) / area(P))
    for _ in range(5): q = np.maximum(q, 0.96 * (A @ q))
    if nm == 'shirt' and ps is not None:  # an arm swung across the chest pinches the shoulder off like a ball: smooth the cap over
        for s in 'LR':
            i, c_ = bg.RI['upperarm.' + s], bg.RI['spine01']; turn = np.degrees(np.arccos(np.clip((np.trace(ps.R[i] @ ps.R[c_].T) - 1) / 2, -1, 1))); d = np.linalg.norm(P - J['upperarm.' + s], axis=1); q = np.maximum(q, 0.8 * sstep(88, 130, turn) * (1 - sstep(0.09, 0.16, d)))
    for _ in range(4): q = 0.5 * q + 0.5 * (A @ q)
    w = np.maximum(w, np.where(q > 0.3, 0.55 + 0.45 * q, 0)); knot = knot | (q > 0.3); x = x.copy()
    for it in range(110):
        ww = np.where(knot, w, 0 if it >= 3 else w) if it < 30 else np.where(q > 0.3, q, 0); y = A @ x; y[bd] = x[bd]; x = x + 0.5 * ww[:, None] * (y - x)
        if it < 12: y = Ab @ x; mv = bd & (P[:, 1] < (J['root'][1] + 0.06 if nm == 'pants' else 9)) & (True if nm == 'pants' else (m.A['ta'] > 0.5)); x[mv] += 0.5 * (y - x)[mv]
    if nm == 'shirt' and ps is not None:  # last word to the arms: no skin through a sleeve, in any pose
        ok = np.isin([d.split('.')[0] for d in B['dom']], ['upperarm', 'lowerarm']); arm_ = ok & (np.abs(B['V'][:, 0]) > J['upperarm.L'][0] + 0.32 * (J['lowerarm.L'][0] - J['upperarm.L'][0])); T = B['T'][arm_[B['T']].all(1)]; bp = ps.apply(B['V'], B['W']); bn = tnormals(bp, B['T']); u = np.unique(T); tr = cKDTree(bp[u]); sl_ = m.A['ta'] > 0.35
        for it in range(8):
            d, i = tr.query(x, k=3); mv = np.zeros_like(x)
            for k in range(3): j = u[i[:, k]]; h = ((x - bp[j]) * bn[j]).sum(1); near = np.linalg.norm(x - bp[j], axis=1) < 0.05; mv += bn[j] * (np.maximum(0.0055 - h, 0) * sl_ * near)[:, None] / 3
            x += mv
            if it in (2, 5): y = A @ x; y[bd] = x[bd]; x = x + 0.35 * sl_[:, None] * (y - x)
    return x

def simulate(g, B, poses):
    J = B['J']; ybelt = J['root'][1] + 0.075; lim = limits(g, B); res = {}
    def cmask(names): return np.isin(np.array([d.split('.')[0] for d in B['dom']]), names)
    def collider(names): ok = cmask(names); T = B['T'][ok[B['T']].all(1)]; u, inv = np.unique(T, return_inverse=True); return B['V'][u], B['W'][u], inv.reshape(-1, 3)
    def ws(mid, d): v = np.abs(d[:, 1]) / (np.linalg.norm(d, axis=1) + 1e-9); low = 1 - sstep(J['spine03'][1], J['spine02'][1] + 0.05, mid[:, 1]); return 1.02 + 0.07 * v * low + 0.03 * (1 - v) * low + 0.01 * (1 - low)
    def wp(mid, d): v = np.abs(d[:, 1]) / (np.linalg.norm(d, axis=1) + 1e-9); low = 1 - sstep(-0.60, -0.42, mid[:, 1]); hip = np.exp(-((mid[:, 1] - 0.08) / 0.12) ** 2); hem = 1 - sstep(-0.735, -0.70, mid[:, 1]); return 1.015 + (0.055 * v * low + 0.02 * v * hip) * (1 - hem)
    for part in ('swing', 'putt'):
        seq, caps = sequence(poses, B['JJ'], part)
        for nm, col, wf, g_, kc, kb in (('shirt', collider(['root', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'clavicle', 'upperarm', 'lowerarm', 'neck']), ws, float(os.environ.get("GS", 1.2e-5)), 0.5, 0.55), ('pants', collider(['root', 'spine05', 'upperleg', 'lowerleg', 'foot', 'toe']), wp, float(os.environ.get("GP", 1.2e-5)), 0.5, 0.75)):
            pin, r = lim[nm]; o = drape(g[nm], col, seq, caps, J, None, r, pin, np.minimum(g[nm].A['clear'] * 0.45, 0.006), g_, wf, kc, kb)
            for k, x in o.items(): res[(nm,) + k] = settle(g[nm], x, B, nm, next(seq[i] for i in caps if caps[i] == k))
        res[('seq', part)] = {caps[i]: seq[i] for i in caps}
    return res

if __name__ == '__main__' and os.environ.get('STEP') == 'sim':
    import pickle, time; G = bg.main(); B = body_data(G); g = make_base(B); t0 = time.time(); r = simulate(g, B, json.load(open(sys.argv[1]))); print('sim s', time.time() - t0)
    for k, x in r.items():
        if k[0] != 'seq': m = g[k[0]]; ps = r[('seq', k[1])][k[1:]]; s = ps.apply(m.P, m.A['W']); print(k, 'moved cm mean %.2f max %.2f' % (100 * np.linalg.norm(x - s, axis=1).mean(), 100 * np.linalg.norm(x - s, axis=1).max()))
    pickle.dump((B, {k: (m.A, m.T) for k, m in g.items()}, r), open('/tmp/body/w/sim.pkl', 'wb'))

# ------------------------------------------------------------------ the finished outfit: every part knows its place in each captured pose
POLO, PANT, BELTC, BRASS, WHITEC = (255, 255, 255), (197, 184, 156), (70, 52, 40), (190, 160, 96), (238, 238, 234)
class Out:  # colour 0-255; mask = (tinted by the player's colour, roughness, weave: 0 none / 128 knit / 255 twill, metal)
    def __init__(s): s.parts = []
    def add(s, name, P, T, W, posed, col, mask, hv=None, sl=None, mats=None):
        n = len(P); z = np.zeros((n, 3)); col = np.asarray(col, float); col = np.tile(col, (n, 1)) if col.ndim == 1 else col; mask = np.asarray(mask, float); mask = np.tile(mask, (n, 1)) if mask.ndim == 1 else mask
        s.parts.append(dict(name=name, P=P, T=np.asarray(T), W=W, posed=posed, col=col, mask=mask, hv=z if hv is None else hv, sl=z if sl is None else sl))

class Skin:  # a garment surface other pieces can be sewn on: find a spot in the rest pose, follow it in every pose
    def __init__(s, m, posed): s.m = m; s.posed = posed; s.P0 = m.P; s.N0 = tnormals(m.P, m.T); s.cent = cKDTree(m.P[m.T].mean(1)); s.Nk = {k: tnormals(x, m.T) for k, x in posed.items()}
    def find(s, p):
        ci = s.cent.query(p, k=8)[1]; best = None
        for t in ci:
            a, b, c = s.m.P[s.m.T[t]]; n = np.cross(b - a, c - a); A = n @ n; q = p - a; w = np.dot(np.cross(b - a, q), n) / A; v = np.dot(np.cross(q, c - a), n) / A; bc = np.clip([1 - v - w, v, w], 0, 1); bc /= bc.sum(); d = np.linalg.norm(bc @ s.m.P[s.m.T[t]] - p)
            if best is None or d < best[0]: best = (d, s.m.T[t], bc)
        return best[1], best[2]
    def sew(s, pts, off):  # -> rest places, weights, posed places, build offsets
        ix, bc = zip(*[s.find(p) for p in pts]); ix = np.array(ix); bc = np.array(bc); off = np.asarray(off, float); off = np.full(len(pts), off) if off.ndim == 0 else off; g = lambda X: np.einsum('nk,nkj->nj', bc, X[ix])
        def at(P, N): n = g(N); n /= np.linalg.norm(n, axis=1, keepdims=True); return g(P) + n * off[:, None]
        return at(s.P0, s.N0), g(s.m.A['W']), {k: at(x, s.Nk[k]) for k, x in s.posed.items()}, g(s.m.A['hv']), g(s.m.A['sl'])
def grid(nu, nv, wrap=False):
    T = []
    for i in range(nu - 1 + (1 if wrap else 0)):
        for j in range(nv - 1): a, b, c, d = i * nv + j, ((i + 1) % nu) * nv + j, ((i + 1) % nu) * nv + j + 1, i * nv + j + 1; T += [[a, b, c], [a, c, d]]
    return np.array(T)
def outward(P, T, c):  # wind triangles away from c
    n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); m = (n * (P[T].mean(1) - c)).sum(1); return T if m.sum() > 0 else T[:, ::-1]

def shoe(B, s):
    """one golf shoe in the rest pose: sole with a welt, rounded upper, throat with tongue and laces, padded opening"""
    J = B['J']; sg = 1 if s == 'L' else -1; V = B['V'][B['used']]; dm = B['dom'][B['used']]; fv = V[np.isin(dm, ['foot.' + s, 'toe.' + s])]; fv = fv[fv[:, 1] < J['foot.' + s][1] + 0.01]
    low = fv[fv[:, 1] < fv[:, 1].min() + 0.03]; q = low[:, [0, 2]] - low[:, [0, 2]].mean(0); fw = np.linalg.svd(q, full_matrices=False)[2][0]; fw = np.array([fw[0], 0, fw[1]]); fw *= np.sign(fw[2]); lat = np.cross([0, 1, 0], fw) * sg  # lat: outer side of the foot
    o = np.array([low[:, 0].mean(), 0, low[:, 2].mean()]); t = (low - o) @ fw; z0, z1 = t.min() - 0.013, t.max() + 0.016; Ls = z1 - z0; o = o + fw * z0; o[1] = fv[:, 1].min() - 0.0185; mid = np.median((low - o) @ lat)
    pt = lambda x, y, u: o + lat * (x + mid) + np.array([0, y, 0]) + fw * (u * Ls)
    def halfw(u, side):  # outline half widths; side +1 outer, -1 inner
        base = np.interp(u, [0, .06, .16, .30, .45, .60, .72, .82, .90, .96, 1.0], [0, .0215, .0325, .0345, .0345, .0425, .0475, .0465, .0385, .0245, 0]) if side > 0 else np.interp(u, [0, .06, .16, .30, .45, .60, .72, .82, .90, .96, 1.0], [0, .0215, .0320, .0315, .0300, .0390, .0445, .0430, .0365, .0240, 0])
        return base
    def outline(M=56):
        th = np.linspace(0, 2 * np.pi, M, endpoint=False); pts = []
        for a in th:  # 0 = heel, pi = toe; +side = outer
            u = 0.5 - 0.5 * np.cos(a); side = 1 if np.sin(a) >= 0 else -1; us = np.linspace(max(0, u - 0.03), min(1, u + 0.03), 5); w = np.mean([halfw(x, side) for x in us]) if 0.02 < u < 0.98 else halfw(u, side); shift = -0.007 * sstep(0.55, 1.0, u); pts.append((side * w + shift, u, side))
        return np.array(pts)
    OL = outline(); M = len(OL); spring = lambda u: 0.011 * sstep(0.72, 1.0, u) ** 1.4 + 0.003 * (1 - sstep(0, 0.10, u))
    P, T, C, R = [], [], [], []
    def strip(rings, cols, rough, cap=False):
        b = len(P); n = len(rings)
        for r, c in zip(rings, cols): P.extend(r); C.extend(c if isinstance(c, list) else [c] * len(r)); R.extend([rough] * len(r))
        for i in range(n - 1):
            for j in range(M): a, bb = b + i * M + j, b + i * M + (j + 1) % M; T.append([a, bb, bb + M]); T.append([a, bb + M, a + M])
        return b
    RUB, MIDS, WH, GR, NV = (62, 62, 64), (226, 226, 222), (240, 240, 236), (196, 198, 200), (70, 78, 92)
    ring = lambda k, y: [pt(x * k + (0 if u > 0.5 else 0), y + spring(u), 0.5 + (u - 0.5) * (1 + (k - 1) * 0.35)) for x, u, sd in OL]
    hs = lambda u: 0.0235 + (0.0045 * (1 - sstep(0.25, 0.5, u)))  # top of the sole
    side_ = [ring(0.93, 0.0), ring(1.0, 0.0035), ring(1.012, 0.0085)]; b0 = strip(side_, [RUB, RUB, RUB], 0.75)
    strip([ring(1.012, 0.0085), ring(1.022, 0.0125), [pt(x * 1.02, hs(u) - 0.002 + spring(u), 0.5 + (u - 0.5) * 1.008) for x, u, sd in OL], [pt(x * 0.985, hs(u) + 0.0005 + spring(u), 0.5 + (u - 0.5) * 0.995) for x, u, sd in OL]], [MIDS] * 4, 0.6)
    c = len(P); P.append(pt(0, 0.001, 0.45)); C.append(RUB); R.append(0.8)
    for j in range(M): T.append([c, b0 + (j + 1) % M, b0 + j])
    # upper: from the welt up to the opening (rear) or in to the throat (front)
    UO, UT = 0.375, 0.66  # opening front edge, throat end
    top_h = lambda u: np.interp(u, [0, .08, .2, .30, .375, .45, .55, .66, .76, .86, .95, 1], [.092, .092, .080, .083, .098, .093, .0815, .0675, .0585, .0530, .0460, .040])
    rings = [[] for _ in range(11)]; cols = [[] for _ in range(11)]
    for x, u, sd in OL:
        b_ = np.array([x * 0.965, hs(u) + spring(u), 0.5 + (u - 0.5) * 0.985])
        if u < UO: k = u / UO; w = 0.0315 * np.sqrt(max(0, 1 - ((k - 0.5) / 0.5) ** 2) + 1e-4) ** 0.8; ut = 0.045 + (UO - 0.045 - 0.0) * k; w = max(w, 0.0095 * sstep(0.75, 1.0, k)); tp = np.array([sd * w, top_h(ut), ut]); lift = 1.0
        else: ut = UO + (0.925 - UO) * ((u - UO) / (1 - UO)) ** 1.0; w = 0.0125 * (1 - sstep(UT - 0.06, UT + 0.012, ut)); tp = np.array([sd * w - 0.004 * sstep(0.6, 0.95, ut), top_h(ut), ut])
        for k in range(11):
            f = k / 10; a = f * np.pi / 2; h_ = 1 - np.cos(a) ** (0.86 if u >= UO else 1.0); v_ = np.sin(a) ** (0.90 if u >= UO else 0.95)
            if u < UO: h_ = 0.35 * h_ + 0.65 * f ** 2.0; v_ = f ** 0.95
            bulge = 0.0035 * np.sin(np.pi * f) * (1 if u < UO else 0.4); xx = b_[0] + (tp[0] - b_[0]) * h_ + np.sign(b_[0]) * bulge; uu = b_[2] + (tp[2] - b_[2]) * h_ - (bulge / Ls if u < 0.06 else 0); yy = b_[1] + (tp[1] + spring(u) * 0.4 - b_[1]) * v_; rings[k].append(pt(xx, yy, uu))
            cl = WH
            if u < 0.20 and k <= 5: cl = GR  # heel counter
            if u < 0.075 and k >= 6: cl = NV  # heel tab
            if 0.40 < u < 0.60 and k <= 8: cl = GR  # saddle
            cols[k].append(cl)
    # edges sewn down: a slightly darker line at the top edge and the welt
    cols[0] = [tuple(int(v * 0.72) for v in c) for c in cols[0]]
    b1 = strip(rings, cols, 0.42)
    # padded opening: roll the rear edge in and down
    inner = []; 
    for (x, u, sd), p in zip(OL, rings[-1]): inner.append(p + (np.array([0, -0.006, 0]) + (pt(0, 0, 0.2) - pt(sd * 0.02 if u < UO else 0, 0, 0.2)) * 0.25 if u < UO else np.array([0, -0.004, 0])))
    strip([rings[-1], inner], [[tuple(int(v * 0.86) for v in c) for c in cols[-1]], [(120, 120, 122)] * M], 0.8)
    # tongue: a curved strip under the laces, standing a little above the opening
    nu, nv = 9, 5; b = len(P)
    for i in range(nu):
        f = i / (nu - 1); uu = 0.325 + (UT + 0.02 - 0.325) * f; hh = np.interp(uu, [.325, .375, .45, .55, .68], [.130, .1065, .0915, .0800, .0655])
        for j in range(nv): g = j / (nv - 1) * 2 - 1; P.append(pt(g * 0.0195, hh - 0.0075 * g * g + spring(uu) * 0.4, uu)); C.append((226, 226, 222)); R.append(0.6)
    T += (grid(nu, nv) + b).tolist()
    # laces: five flat bars across the throat, each a little crossed, and a small bow
    def cord(pts, r, col, seg=6):
        b = len(P); pts = np.array(pts); n = len(pts)
        for i, p in enumerate(pts):
            d = pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]; d /= np.linalg.norm(d); a1 = np.cross(d, [0, 1, 0]); a1 /= np.linalg.norm(a1) + 1e-9; a2 = np.cross(a1, d)
            for k in range(seg): a = k / seg * 2 * np.pi; P.append(p + (a1 * np.cos(a) * 1.35 + a2 * np.sin(a) * 0.8) * r); C.append(col); R.append(0.85)
        for i in range(n - 1):
            for k in range(seg): a, c_ = b + i * seg + k, b + i * seg + (k + 1) % seg; T.append([a, a + seg, c_ + seg]); T.append([a, c_ + seg, c_])
    LC = (250, 250, 248)
    for i in range(5):
        uu = 0.405 + i * 0.05; hh = np.interp(uu, [.375, .45, .55, .66], [.1035, .0935, .0825, .0695]) + 0.0022; w = 0.0165; sk = 0.010 * (1 if i % 2 else -1); cord([pt(g * w, hh - 0.0065 * g * g - (0.003 if abs(g) == 1 else 0) + spring(uu) * 0.4, uu + sk * g) for g in (-1, -0.5, 0, 0.5, 1)], 0.0021, LC)
    k0 = pt(0, 0.1035, 0.42)
    for sd in (-1, 1): cord([k0, pt(sd * 0.012, 0.108, 0.41), pt(sd * 0.024, 0.101, 0.43), pt(sd * 0.021, 0.094, 0.455), pt(sd * 0.006, 0.0985, 0.435)], 0.0018, LC, 5); cord([k0, pt(sd * 0.010, 0.1015, 0.455), pt(sd * 0.021, 0.0875, 0.50)], 0.0017, LC, 5)
    P = np.array(P); T = np.array(T); W = np.zeros((len(P), len(bg.RB))); tq = ((P - J['toe.' + s]) @ fw); wt = sstep(-0.012, 0.03, tq) * 0.85; W[:, bg.RI['toe.' + s]] = wt; W[:, bg.RI['foot.' + s]] = 1 - wt
    # every strip faces outward whichever foot it is: check each against the middle of the shoe
    T = T if sg < 0 else T[:, ::-1]
    return P, T, W, np.array(C, float), np.array(R)

def make_room(B, m, posed, res):
    """a heavy player's arms rest on the belly instead of vanishing in it: the build offset stops short of the arms in the poses where they
    hang in front (address, start back, impact, putting), smoothed so no groove shows when the arms are up"""
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    b = np.array([d.split('.')[0] for d in B['dom']]); ok = np.isin(b, ['lowerarm', 'twist', 'hand']) | (np.isin(b, ['upperarm']) & (np.abs(B['V'][:, 0]) > J_x(B))); T = B['T'][ok[B['T']].all(1)]; f = np.ones(m.n); hv = m.A['hv'] * 1.3; L = np.linalg.norm(hv, axis=1)
    for k in KEYS:
        if k[1] not in (0.0, 0.25, 0.62): continue
        ps = res[('seq', k[0])][k]; bv = BVHTree.FromPolygons(ps.apply(B['V'] + 1.3 * B['hv'], B['W']).tolist(), T.tolist()); A, t = ps.mats(m.A['W']); d = np.einsum('vij,vj->vi', A, hv); x = posed[k]
        for i in np.nonzero(L > 0.006)[0]:
            u = d[i] / L[i]; h = bv.ray_cast(Vector(x[i] - u * 0.004), Vector(u), L[i] + 0.016)
            if h[0] is not None: f[i] = min(f[i], max(0.0, (h[3] - 0.014) / L[i]))
    E, _ = edges_of(m.T); A = adj(m.n, E); f0 = f.copy()
    for _ in range(40): f = np.minimum(A @ f * 0.5 + f * 0.5, f0)
    for _ in range(4): f = 0.5 * f + 0.5 * (A @ f)
    m.A['hv'] = m.A['hv'] * f[:, None]
def J_x(B): return B['J']['lowerarm.L'][0] * 0.8

def dress_up(B, g, res):
    import bpy  # noqa: brings in mathutils
    J = B['J']; ybelt = J['root'][1] + 0.075; O = Out(); keys = KEYS; seqp = {k: res[('seq', k[0])][k] for k in keys}
    lbs = lambda P, W: {k: seqp[k].apply(P, W) for k in keys}
    sh, pa = g['shirt'], g['pants']; ps = {k: res[('shirt',) + k] for k in keys}; pp = {k: res[('pants',) + k] for k in keys}
    crease(pa, pp, B); make_room(B, sh, ps, res); make_room(B, pa, pp, res)
    # hems turned under: a second, inner row so an edge has thickness
    def hem(m, posed, name, depth, thick, col, mask, sel):
        S = Skin(m, posed)
        for L in loops(m.T):
            if not sel(m.P[L].mean(0)): continue
            ctr = m.P[L].mean(0); inward = {k: None for k in keys}; T = grid(len(L), 3, True); N0 = tnormals(m.P, m.T)
            E, _ = edges_of(m.T); nbm = {}
            for a, b in E.tolist(): nbm.setdefault(a, []).append(b); nbm.setdefault(b, []).append(a)
            Ls = set(L.tolist())
            def rows(P, N):
                upv = np.array([np.mean([P[w] for w in nbm[v] if w not in Ls] or [P[v]], 0) - P[v] for v in L]); upv /= np.linalg.norm(upv, axis=1, keepdims=True) + 1e-9
                for _ in range(2): upv = (upv + np.roll(upv, 1, 0) + np.roll(upv, -1, 0)) / 3
                a = P[L]; return np.stack([a, a - N[L] * thick + upv * 0.0012, a - N[L] * thick * 0.8 + upv * depth], 1).reshape(-1, 3)
            P = rows(m.P, N0); W = np.repeat(m.A['W'][L], 3, 0); po = {k: rows(posed[k], S.Nk[k]) for k in keys}; hv = np.repeat(m.A['hv'][L], 3, 0); sl = np.repeat(m.A['sl'][L], 3, 0)
            tn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); v = P[T].mean(1) - ctr; ax = m.A['W']; T = T if ((tn * v).sum(1)).sum() < 0 else T[:, ::-1]
            O.add(name, P, T, W, po, col, mask, hv, sl)
    skn = (255, 215, 128, 0); twl = (0, 205, 255, 0)
    cs = np.tile(np.array(POLO, float), (sh.n, 1)); cp = np.tile(np.array(PANT, float), (pa.n, 1))
    O.add('shirt', sh.P, sh.T, sh.A['W'], ps, cs, skn, sh.A['hv'], sh.A['sl']); O.add('pants', pa.P, pa.T, pa.A['W'], pp, cp, twl, pa.A['hv'], pa.A['sl'])
    hem(sh, ps, 'shirt', 0.008, 0.0026, POLO, skn, lambda c: abs(c[0]) > 0.15); hem(pa, pp, 'pants', 0.008, 0.0028, PANT, twl, lambda c: c[1] < -0.3)
    Ss, Sp = Skin(sh, ps), Skin(pa, pp)
    def patch(S, name, uv, off, col, mask, edge=0.0004):  # uv: grid of rest points (nu, nv, 3); raised by off in the middle, sewn down at the rim
        nu, nv = uv.shape[:2]; of = np.full((nu, nv), off); of[0] = of[-1] = edge; of[:, 0] = of[:, -1] = edge; P, W, po, hv, sl = S.sew(uv.reshape(-1, 3), of.ravel()); T = grid(nu, nv); n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]).sum(0); T = T if n @ S.N0[S.cent.query(P.mean(0))[1] * 0 + S.m.T[S.cent.query(P.mean(0))[1]][0]] > 0 else T[:, ::-1]
        O.add(name, P, T, W, po, col, mask, hv, sl)
    fz = lambda S, x, y, sgn=1: ray_z(S, x, y, sgn)
    # placket and buttons
    ytop = sh.P[(np.abs(sh.P[:, 0]) < 0.02) & (sh.P[:, 2] > J['neck'][2])][:, 1].max(); xs = [-0.0165, -0.015, -0.0125, 0.0125, 0.015, 0.0165]; ys = np.linspace(ytop - 0.001, ytop - 0.135, 15); ys = np.r_[ys, ys[-1] - 0.002]
    patch(Ss, 'shirt', np.array([[fz(Ss, x, y) for x in xs] for y in ys]), 0.0024, POLO, skn, 0.0002)
    for yb in (ytop - 0.030, ytop - 0.088):
        c = fz(Ss, 0.0, yb); n = 10; pts = [c]; of = [0.0052]; cl = [(225, 225, 220)]
        for r_, h_, col in ((0.0032, 0.0046, (150, 150, 146)), (0.0050, 0.0060, (244, 244, 240)), (0.0060, 0.0030, (170, 170, 166))):
            for k in range(n): a = k / n * 2 * np.pi; pts.append(fz(Ss, c[0] + r_ * np.cos(a), c[1] + r_ * np.sin(a))); of.append(h_); cl.append(col)
        P, W, po, hv, sl = Ss.sew(np.array(pts), np.array(of)); T = [[0, 1 + k, 1 + (k + 1) % n] for k in range(n)]
        for q in range(2):
            for k in range(n): a, b = 1 + q * n + k, 1 + q * n + (k + 1) % n; T += [[a, a + n, b + n], [a, b + n, b]]
        O.add('shirt', P, np.array(T), W, po, np.array(cl, float), (0, 70, 0, 0), hv, sl)
    # slant pocket welts on the slacks and back pockets with a button
    for sd in (-1, 1):
        a = np.array([sd * 0.088, ybelt - 0.022]); b = np.array([sd * 0.142, ybelt - 0.155]); q = np.array([[side_pt(Sp, a + (b - a) * t + np.array([sd * w, w * 0.4])) for w in (-0.004, -0.0028, 0.0028, 0.004)] for t in np.linspace(0, 1, 9)]); patch(Sp, 'pants', q, 0.0030, tuple(int(v * 0.93) for v in PANT), twl, 0.0)
        q = np.array([[fz(Sp, sd * (0.045 + 0.105 * t), ybelt - 0.082 - 0.006 * t + w, -1) for w in (-0.0055, -0.0042, 0.0042, 0.0055)] for t in np.linspace(0, 1, 9)]); patch(Sp, 'pants', q, 0.0020, tuple(int(v * 0.90) for v in PANT), twl, 0.0)
    # fly seam
    q = np.array([[fz(Sp, 0.012 + 0.010 * 0 + w, y) for w in (-0.0016, 0, 0.0016)] for y in np.linspace(ybelt - 0.02, ybelt - 0.125, 8)]); patch(Sp, 'pants', q, 0.0012, tuple(int(v * 0.86) for v in PANT), twl, 0.0)
    # ---- belt: a rounded leather strap, buckle, tip and loops, carried by the waist
    ring = B['V'][B['used']]; ring = ring[np.abs(ring[:, 1] - ybelt) < 0.02]; dm = np.isin(B['dom'][B['used']], ['root', 'spine05', 'spine04', 'spine03']); ring = B['V'][B['used']][dm & (np.abs(B['V'][B['used']][:, 1] - ybelt) < 0.02)]
    c0 = np.array([0, ybelt, (ring[:, 2].max() + ring[:, 2].min()) / 2]); an = np.arctan2(ring[:, 0], ring[:, 2] - c0[2]); rad = np.hypot(ring[:, 0], ring[:, 2] - c0[2]); K = 72; aa = np.arange(K) / K * 2 * np.pi; r = np.array([rad[np.abs((an - a + np.pi) % (2 * np.pi) - np.pi) < 0.16].max() for a in aa])
    for _ in range(6): r = np.maximum(r, (np.roll(r, 1) + np.roll(r, -1) + r) / 3); 
    for _ in range(4): r = (np.roll(r, 1) + np.roll(r, -1) + 2 * r) / 4
    Rb = lambda a, extra: np.interp(a % (2 * np.pi), np.r_[aa, 2 * np.pi], np.r_[r, r[0]]) + extra
    tilt = lambda a: -0.004 * np.cos(a)  # sits a touch lower in front
    def bpt(a, y, off): rr = Rb(a, off); return np.array([np.sin(a) * rr, ybelt + y + tilt(a), c0[2] + np.cos(a) * rr])
    tw = cKDTree(pa.P); topi = np.where(pa.A['on'] > 0.5)[0]; topi = topi[pa.P[topi, 1] > ybelt]
    def bw(P):  # weights of the waist line at the same bearing, so the whole strap moves as one
        ta_ = np.arctan2(pa.P[topi, 0], pa.P[topi, 2] - c0[2]); a = np.arctan2(P[:, 0], P[:, 2] - c0[2]); W = np.zeros((len(P), pa.A['W'].shape[1])); hv = np.zeros((len(P), 3)); sl = np.zeros((len(P), 3))
        for i in range(len(P)): d = np.abs((ta_ - a[i] + np.pi) % (2 * np.pi) - np.pi); w = np.exp(-(d / 0.09) ** 2); w /= w.sum(); W[i] = w @ pa.A['W'][topi]; hv[i] = w @ pa.A['hv'][topi]; sl[i] = w @ pa.A['sl'][topi]
        return W, hv, sl
    def solid(name, P, T, col, mask): W, hv, sl = bw(P); O.add('_' + name, P, T, W, lbs(P, W), col, mask, hv, sl)
    prof = [(-0.0165, 0.0085), (-0.0170, 0.0125), (-0.0145, 0.0140), (0, 0.0146), (0.0145, 0.0140), (0.0170, 0.0125), (0.0165, 0.0085)]
    P = np.array([bpt(a, y, o_) for a in aa for y, o_ in prof]); T = outward(P, grid(K, len(prof), True), c0); shade = np.array([0.7, 0.8, 1, 1.12, 1, 0.8, 0.7] * K)[:, None]; solid('pants', P, T, np.array(BELTC) * shade, (0, 105, 0, 0))
    a = np.linspace(-0.17, -0.40, 7); P = np.array([bpt(x, y, o_ + 0.0035) for x in a for y, o_ in prof]); T = outward(P, grid(len(a), len(prof)), c0); solid('pants', P, T, np.array(BELTC) * 1.05, (0, 105, 0, 0))  # the tip through the loop
    def frame(y0, y1, x0, x1, bar, off):  # buckle: a metal frame and prong
        P, T = [], []
        def boxa(xa, xb, ya, yb, o0, o1):
            b = len(P); xs_ = np.linspace(xa, xb, 4)
            for x in xs_: P.extend([bpt(x, ya, o0), bpt(x, ya, o1), bpt(x, yb, o1), bpt(x, yb, o0)])
            t = grid(4, 4, False); T.extend((t + b).tolist())
            for e in (b, b + 12): T.extend([[e, e + 1, e + 2], [e, e + 2, e + 3]])
        boxa(x0, x1, y1 - bar, y1, off, off + 0.004); boxa(x0, x1, y0, y0 + bar, off, off + 0.004); boxa(x0, x0 + bar * 6, y0, y1, off, off + 0.0042); boxa(x1 - bar * 6, x1, y0, y1, off, off + 0.0042); boxa(x0, x1, -0.0015, 0.0015, off + 0.002, off + 0.0055); return np.array(P), np.array(T)
    P, T = frame(-0.021, 0.021, -0.165, 0.165, 0.0042, 0.0135); solid('pants', P, T, BRASS, (0, 72, 0, 235))
    for x in (0.55, 1.30, 2.35, np.pi, -2.35, -1.30, -0.55): P = np.array([bpt(x + w, y, o_) for w in (-0.034, -0.028, 0.028, 0.034) for y, o_ in ((-0.024, 0.009), (-0.021, 0.0165), (0, 0.0175), (0.021, 0.0165), (0.024, 0.009))]); solid('pants', P, outward(P, grid(4, 5), c0), tuple(v * 0.95 for v in PANT), twl)
    collar(B, g, O, lbs, skn, ps); glove(B, O, lbs)
    # ---- socks and shoes
    V, dom = B['V'], B['dom']
    for s in 'LR':
        ok = np.isin(dom, ['lowerleg.' + s, 'foot.' + s]) & (V[:, 1] < J['foot.' + s][1] + 0.13) & (V[:, 1] > J['foot.' + s][1] - 0.028) & (((V - J['foot.' + s]) @ ((J['toe.' + s] - J['foot.' + s]) * [1, 0, 1]) / 0.15) < 0.055); T = B['T'][ok[B['T']].all(1)]; m = Mesh(dict(P=V + B['N'] * 0.0015, W=B['W'].copy()), T).compact(); E, _ = edges_of(m.T); A = adj(m.n, E); w = m.A['W']; w = 0.5 * w + 0.5 * (A @ w); m.P[:] = 0.6 * m.P + 0.4 * (A @ m.P); O.add('_shoes', m.P, m.T, w, lbs(m.P, w), (214, 214, 212), (0, 225, 0, 0))
        P, T, W, C, R = shoe(B, s); O.add('_shoes', P, T, W, lbs(P, W), C, np.stack([R * 0, R * 255, R * 0, R * 0], 1))
    return O

def ray_z(S, x, y, sgn):  # front (sgn 1) or back (-1) point of a garment at x, y in the rest pose
    P, T = S.m.P, S.m.T
    if not hasattr(S, 'fr'): N = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); S.fr = {1: T[N[:, 2] > 0], -1: T[N[:, 2] < 0]}
    F = S.fr[sgn]; a, b, c = P[F[:, 0]], P[F[:, 1]], P[F[:, 2]]; d = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1]); d = np.where(np.abs(d) < 1e-12, 1e-12, d)
    v = ((x - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (y - a[:, 1])) / d; w = ((b[:, 0] - a[:, 0]) * (y - a[:, 1]) - (x - a[:, 0]) * (b[:, 1] - a[:, 1])) / d; ok = (v >= -1e-6) & (w >= -1e-6) & (v + w <= 1 + 1e-6)
    if not ok.any(): i = np.argmin(np.hypot(P[:, 0] - x, P[:, 1] - y) + (P[:, 2] * sgn < -0.02) * 1.0); return P[i]
    z = (a[:, 2] + v * (b[:, 2] - a[:, 2]) + w * (c[:, 2] - a[:, 2]))[ok]; return np.array([x, y, z.max() if sgn > 0 else z.min()])
def side_pt(S, xy): return ray_z(S, xy[0], xy[1], 1)

def crease(m, posed, B):
    """the pressed line down the front and back of each leg (added after the drape, along the cloth's own normal)"""
    J = B['J']; P = m.P; w = np.zeros(m.n)
    for s in 'LR':
        a, b = J['upperleg.' + s], J['lowerleg.' + s]; c = J['foot.' + s]; sel = (P[:, 0] > 0) == (s == 'L'); y = P[:, 1]; cx = np.interp(y, [c[1] - 0.05, c[1], b[1], a[1]], [c[0], c[0], b[0], a[0]]); d = (P[:, 0] - cx); k = np.exp(-(d / 0.012) ** 2) * sel; w += k * (0.0065 + 0.0025 * (1 - sstep(-0.6, -0.2, y))) * (1 - sstep(a[1] - 0.12, a[1] - 0.01, y))
    m.A['P'] = P + tnormals(P, m.T) * w[:, None]
    for k, x in posed.items(): posed[k] = x + tnormals(x, m.T) * w[:, None]

def glove(B, O, lbs):
    """the glove's elastic cuff and the velcro tab across the back of the wrist (left hand)"""
    V, J = B['V'], B['J']; ok = np.isin(B['dom'], ['twist.L', 'hand.L', 'lowerarm.L']); m = Mesh(dict(P=V.copy(), W=B['W'].copy(), hv=B['hv'] * 0, sl=B['sl'] * 0), B['T'][ok[B['T']].all(1)]).compact(); S = Skin(m, {}); E, H = J['twist.L'], J['hand.L']; ax = (H - E) / np.linalg.norm(H - E); L = np.linalg.norm(H - E); th = np.asarray(B['palm']); th = th - ax * (th @ ax); th /= np.linalg.norm(th); sd = np.cross(ax, th)
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    bv = BVHTree.FromPolygons(m.P.tolist(), m.T.tolist())
    def on(t, a, off): c = E + ax * (L + t); d = -th * np.cos(a) + sd * np.sin(a); h = bv.ray_cast(Vector(c + d * 0.09), Vector(-d), 0.09); p = np.array(h[0]) if h[0] is not None else c + d * 0.028; return p + d * off, p
    def part(ts, offs, aa, wrap, col, mask):
        X = [[on(t, a, o) for t, o in zip(ts, offs)] for a in aa]; P = np.array([q[0] for r in X for q in r]); base = np.array([q[1] for r in X for q in r])
        if wrap:
            P = P.reshape(len(aa), -1, 3)
            for _ in range(2): P = (np.roll(P, 1, 0) + np.roll(P, -1, 0) + 2 * P) / 4
            P = P.reshape(-1, 3)
        W = np.array([bc @ m.A['W'][i] for i, bc in map(S.find, base)]); T = outward(P, grid(len(aa), len(ts), wrap), E + ax * (L + np.mean(ts))); O.add('_glove', P, T, W, lbs(P, W), col, mask)
    a = np.linspace(-np.pi, np.pi, 28, endpoint=False); part([-0.034, -0.033, -0.029, -0.022, -0.015, -0.013], [-0.001, 0.0022, 0.0030, 0.0026, 0.0028, 0.0004], a, True, (232, 233, 232), (0, 200, 128, 0))
    a = np.linspace(-1.15, 0.75, 13); part([-0.013, -0.012, -0.002, 0.008, 0.009], [0.0010, 0.0034, 0.0038, 0.0034, 0.0010], a, False, (196, 200, 206), (0, 150, 0, 0))
    a = np.linspace(-1.02, -0.50, 5); part([-0.0085, -0.008, 0.004, 0.0045], [0.0036, 0.0046, 0.0046, 0.0036], a, False, (92, 98, 108), (0, 190, 0, 0))

def collar(B, g, O, lbs, mask, posed):
    """a polo collar: a low stand and a turned-down leaf with points, open at the front, with real thickness"""
    J = B['J']; m = g['shirt']; L = max((l for l in loops(m.T) if m.P[l][:, 1].mean() > J['clavicle.L'][1] - 0.02), key=len); R = m.P[L]; ctr = R.mean(0); n = np.linalg.svd(R - ctr)[2][2]; n = n * np.sign(n[1]); fx = np.array([1.0, 0, 0]); fz = np.cross(fx, n); fz /= np.linalg.norm(fz)
    rel = R - ctr; an = np.arctan2(rel @ fx, rel @ fz); rr = np.linalg.norm(rel - np.outer(rel @ n, n), axis=1); hh = rel @ n; o = np.argsort(an); an, rr, hh = an[o], rr[o], hh[o]; W0 = m.A['W'][L][o]; hv0 = m.A['hv'][L][o]; sl0 = m.A['sl'][L][o]
    it = lambda a, y: np.interp(a, np.r_[an[-3:] - 2 * np.pi, an, an[:3] + 2 * np.pi], np.r_[y[-3:], y, y[:3]]); K = 45; rows, Wc, Hc, Sc = [], [], [], []
    up = J['head'] - J['neck']; up /= np.linalg.norm(up); prof_n = 9
    for i in range(K):
        t = i / (K - 1); a = 0.10 + t * (2 * np.pi - 0.20); a_ = (a + np.pi) % (2 * np.pi) - np.pi; dv = fx * np.sin(a_) + fz * np.cos(a_); base = ctr + dv * it(a_, rr) + n * it(a_, hh); fr = np.cos(a_ / 2) ** 2; edge = min(t, 1 - t) * 2; bk = 1 - fr
        H = 0.026 + 0.012 * bk; leaf = 0.050 + 0.004 * bk + 0.022 * np.exp(-(edge / 0.10) ** 2); lean = -0.10 * bk  # leaf longer at the points
        axu = n * 0.8 + up * 0.35; axu /= np.linalg.norm(axu); spread = fx * np.sign(np.sin(a_)) * 0.010 * np.exp(-(edge / 0.10) ** 2)
        top = base + axu * H + dv * 0.001; pts = [base - n * 0.004 - dv * 0.001, base + axu * H * 0.55, top, top + dv * 0.0045 + axu * 0.0022, top + dv * 0.0095 - axu * 0.001]
        out = dv * 0.78 * 1.0; dn = -axu
        for q, (l, k) in enumerate(((0.33, 0.30), (0.66, 0.42), (1.0, 0.52))): pts.append(pts[4] + dn * leaf * l * 0.86 + dv * leaf * l * k + spread * l)
        pts.append(pts[-1] - dv * 0.0050 - dn * 0.0010)
        rows.append(pts); W = np.array([it(a_, W0[:, b]) for b in range(W0.shape[1])]); Wc += [W] * prof_n; Hc += [np.array([it(a_, hv0[:, b]) for b in range(3)])] * prof_n; Sc += [np.array([it(a_, sl0[:, b]) for b in range(3)])] * prof_n
    P = np.array(rows).reshape(-1, 3)
    # the leaf must lie on the shirt, not in it
    q = np.tile(np.array([0, 0, 0, 0, 0.3, 0.7, 1, 1, 0.55]), K)
    def lift(P, S):
        N = tnormals(S, m.T); d, ix = cKDTree(S).query(P, k=3); need = np.max([0.0055 - ((P - S[ix[:, j]]) * N[ix[:, j]]).sum(1) for j in range(3)], 0) * (q > 0); need = np.clip(need, 0, 0.03).reshape(K, -1); need = np.maximum(need, 0.85 * np.maximum(np.roll(need, 1, 0), np.roll(need, -1, 0)))
        for _ in range(2): need = (need + np.roll(need, 1, 0) + np.roll(need, -1, 0)) / 3
        n = N[ix[:, 0]].reshape(K, -1, 3); n = (n + np.roll(n, 1, 0) + np.roll(n, -1, 0)); n /= np.linalg.norm(n, axis=2, keepdims=True); return P + n.reshape(-1, 3) * (np.maximum(need.ravel(), 0) * q)[:, None]
    P = lift(P, m.P)
    W = np.array(Wc); W /= W.sum(1, keepdims=True); T = grid(K, prof_n); nn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); sel = (T % prof_n >= 4).all(1); T = T if ((nn * (P[T].mean(1) - ctr))[sel]).sum() > 0 else T[:, ::-1]
    O.add('shirt', P, T, W, {k: lift(x, posed[k]) for k, x in lbs(P, W).items()}, (244, 244, 244), mask, np.array(Hc), np.array(Sc))

# ------------------------------------------------------------------ export
def sphere_dirs(n): i = np.arange(n) + 0.5; p = np.arccos(1 - 2 * i / n); t = np.pi * (1 + 5 ** 0.5) * i; return np.stack([np.cos(t) * np.sin(p), np.sin(t) * np.sin(p), np.cos(p)], 1)
def ao(P, N, occ, dmax=0.22, nd=44, bias=0.004):  # occ: list of (P, T). open fraction of the hemisphere over each point, near things count most
    import bpy  # noqa: brings in mathutils
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    Pa, Ta, o = [], [], 0
    for p, t in occ: Pa.append(p); Ta.append(np.asarray(t) + o); o += len(p)
    bv = BVHTree.FromPolygons(np.concatenate(Pa).tolist(), np.concatenate(Ta).tolist()); D = sphere_dirs(nd * 2); out = np.zeros(len(P))
    for i in range(len(P)):
        c = D @ N[i]; s = w = 0.0; p = Vector(P[i] + N[i] * bias)
        for k in np.nonzero(c > 0.08)[0]:
            h = bv.ray_cast(p, Vector(D[k]), dmax); w += c[k]
            if h[0] is not None: s += c[k] * (1 - (h[3] / dmax) ** 1.0 * 0.7)
        out[i] = 1 - s / w
    return out
def oct_enc(n):
    n = n / np.maximum(np.abs(n).sum(1), 1e-9)[:, None]; x, y = n[:, 0].copy(), n[:, 1].copy(); m = n[:, 2] < 0; sx, sy = np.where(x >= 0, 1, -1), np.where(y >= 0, 1, -1); X = np.where(m, (1 - np.abs(y)) * sx, x); Y = np.where(m, (1 - np.abs(x)) * sy, y); return np.stack([X, Y], 1)

def export(B, O, res, out):
    # parts named '_x' ride the skeleton only (belt, collar, socks, shoes): they come last and carry no offsets, so the file and the phone save them
    keys = KEYS; seqp = {k: res[('seq', k[0])][k] for k in keys}; off = 0; T = []; O.parts.sort(key=lambda p: (p['name'][0] == '_') + (p['name'] == '_shoes')); nm = sum(len(p['P']) for p in O.parts if p['name'][0] != '_')
    for p in O.parts: T.append(p['T'] + off); off += len(p['P'])
    T = np.concatenate(T); cat = lambda f: np.concatenate([f(p) for p in O.parts]); W = cat(lambda p: p['W']); P0 = cat(lambda p: p['P']); hv = cat(lambda p: p['hv']); sl = cat(lambda p: p['sl'])
    ix = np.argsort(-W, 1)[:, :3]; w4 = np.take_along_axis(W, ix, 1); w4 /= w4.sum(1, keepdims=True); w8 = np.floor(w4 * 255).astype(int); w8[:, 0] += 255 - w8.sum(1); Wq = np.zeros_like(W); np.put_along_axis(Wq, ix, w8 / 255.0, 1)  # the weights the phone will use
    bodyT = B['T']; rest, nrm, occl = [], [], []; parts_n = [tnormals]
    def smooth_n(P): return np.concatenate([tnormals(P[a:a + len(p['P'])], p['T']) for a, p in zip(np.cumsum([0] + [len(p['P']) for p in O.parts[:-1]]), O.parts)])
    skinao = np.zeros((len(keys), len(B['V'])))
    # only the skin that is still there under the clothes may shade them (head, neck, arms from inside the sleeve down)
    J = B['J']; fb = np.array([d.split('.')[0] for d in B['dom']]); bare = np.isin(fb, ['head', 'neck', 'lowerarm', 'twist', 'hand']) | ((fb == 'upperarm') & (np.abs(B['V'][:, 0]) > J['upperarm.L'][0] + 0.46 * (J['lowerarm.L'][0] - J['upperarm.L'][0])))
    for ki, k in enumerate(keys):
        X = cat(lambda p: p['posed'][k]); A, t = seqp[k].mats(Wq); r = np.linalg.solve(A, (X - t)[..., None])[..., 0]; d = r - P0; l = np.linalg.norm(d, axis=1); d *= np.minimum(1, 0.13 / np.maximum(l, 1e-9))[:, None]; rest.append(P0 + d)
        X2 = np.einsum('vij,vj->vi', A, P0 + d) + t; N = smooth_n(X2); nr = np.einsum('vji,vj->vi', np.transpose(np.linalg.inv(A), (0, 2, 1)), N) if False else np.linalg.solve(A, N[..., None])[..., 0]; nrm.append(nr / np.linalg.norm(nr, axis=1, keepdims=True))
        bp = seqp[k].apply(B['V'], B['W']); occ = [(X2, T), (bp, bodyT[bare[bodyT].all(1)])]; occl.append(ao(X2, N, occ)); print(k, 'max offset cm %.1f' % (100 * l.max()), 'ao %.2f' % occl[-1].mean(), flush=True)
        if ki in (0, 2, 5): vis = B['used']; bn = tnormals(bp, bodyT); a_ = ao(bp[vis], bn[vis], [(X2, T), (bp, bodyT)], nd=32); skinao[ki, vis] = a_
    rest = np.array(rest); nrm = np.array(nrm); occl = np.array(occl)
    E, _ = edges_of(T); A = adj(len(P0), E); leaf = cat(lambda p: np.full(len(p['P']), p['col'][0, 0] == 244 and p['name'] == 'shirt')); occl[:, leaf] = np.maximum(occl[:, leaf], 0.52); occl = np.array([0.6 * o + 0.4 * (A @ o) for o in occl])
    dl = rest[1:] - rest[0]; sc = np.abs(dl[:, :nm]).max((1, 2)); bs = max(np.abs(hv).max(), np.abs(sl).max()) / 127
    lo, hi = rest[0].min(0), rest[0].max(0); posq = ((rest[0] - lo) / (hi - lo) * 65535).round().astype(np.uint16)
    occl[:, nm:] = occl[:, nm:].mean(0); pal, mi = np.unique(cat(lambda p: p['mask']).round().astype(np.uint8), axis=0, return_inverse=True); cpal, ci = np.unique(np.clip(cat(lambda p: p['col']), 0, 255).round().astype(np.uint8), axis=0, return_inverse=True); assert len(cpal) < 256; nb_ = sum(len(p['P']) for p in O.parts if p['name'] != '_shoes'); enc = lambda n: (oct_enc(n) * 127).round().astype(np.int8)
    # offsets are stored as signed square roots (fine steps where they are small), scaled per swing point
    np.savez_compressed(out, pos=posq, lo=lo, hi=hi, idx=T.astype(np.uint16), sidx=ix.astype(np.uint8), swt=w8[:, :2].astype(np.uint8), col=ci.ravel().astype(np.uint8), cpal=cpal, nbuild=nb_, mask=mi.ravel().astype(np.uint8), pal=pal, nmorph=nm,
        d=(np.sign(dl[:, :nm]) * np.sqrt(np.abs(dl[:, :nm]) / sc[:, None, None]) * 127).round().astype(np.int8), dscale=sc, nrm0=enc(nrm[0]), nrm=np.stack([enc(n[:nm]) for n in nrm[1:]]), ao0=(occl[0] * 255).round().astype(np.uint8), ao=(occl[1:, :nm] * 255).round().astype(np.uint8), heavy=(hv[:nb_] / bs).round().astype(np.int8), slim=(sl[:nb_] / bs).round().astype(np.int8), bscale=bs,
        skinao=(skinao[[0, 2, 5]].mean(0) * 255).round().astype(np.uint8), keys=json.dumps([list(k) for k in keys]))
    print('cloth verts', len(P0), 'with offsets', nm, 'tris', len(T), 'bytes', os.path.getsize(out), {n: sum(len(p['P']) for p in O.parts if p['name'] == n) for n in sorted(set(p['name'] for p in O.parts))})

if __name__ == '__main__' and not os.environ.get('STEP'):
    G = bg.main(); B = body_data(G); g = make_base(B); r = simulate(g, B, json.load(open(sys.argv[1]))); O = dress_up(B, g, r); export(B, O, r, os.path.join(HERE, 'cloth.npz'))
