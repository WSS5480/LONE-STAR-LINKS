# Head geometry for the golfer (used by face_build.py and the test portraits). Takes MakeHuman's CC0 head from the same body build as
# golfer.bin (so it sits on the same skeleton and neck), cuts it at the neck, drops faces nobody can see (inside of the mouth) and gives it a
# cylinder UV layout: u = angle round the head (0.5 = nose, more texture on the front), v = height (0 = neck cut, 1 = top of the skull).
import os, sys, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_golfer as bg

K = 0.8            # how much of the texture's width the front of the face gets
AXZ = 0.052        # the cylinder's axis, metres in front of the body's origin
def head_uv(P, y0, y1):
    phi = np.arctan2(P[:, 0], P[:, 2] - AXZ) / np.pi
    return np.stack([0.5 + 0.5 * (1 + K) * phi / (1 + K * np.abs(phi)), (P[:, 1] - y0) / (y1 - y0)], 1)
def uv_dir(u):     # texture u -> angle (rad)
    g = (u - 0.5) * 2; return np.pi * g / (1 + K - K * np.abs(g))

def normals(V, tris):
    N = np.zeros_like(V); a, b, c = V[tris[:, 0]], V[tris[:, 1]], V[tris[:, 2]]; n = np.cross(b - a, c - a)
    for k in range(3): np.add.at(N, tris[:, k], n)
    l = np.linalg.norm(N, axis=1); l[l == 0] = 1; return N / l[:, None]

def load():
    G = bg.main(); M = G['M']; V = G['Vg'].copy(); F = M['F']; Gr = M['G']; J = G['J']
    ycut = J['neck'][1] + 0.004
    body = [i for i, g in enumerate(Gr) if g == 'body']; allq = np.array([F[i] for i in body]); hb = {bg.RI['neck'], bg.RI['head'], bg.RI['spine01']}
    ctr = V[allq].mean(1); SI, SW = G['SI'].copy(), G['SW'].copy()
    isH = (V[allq][:, :, 1].max(1) > ycut) & (np.abs(ctr[:, 0]) < 0.12)
    for v in np.unique(allq[isH]):  # a few scalp points carry no weight in the source data (they would stay at the hips): they belong to the head
        if SI[v, 0] not in hb: SI[v] = [bg.RI['head'], 0, 0, 0]; SW[v] = [1, 0, 0, 0]
    full = np.concatenate([allq[:, [0, 1, 2]], allq[:, [0, 2, 3]]]); N = normals(V, full)
    hq = allq[isH]
    # faces nobody can see from outside: cast rays outward from each face
    import bpy  # noqa (brings mathutils)
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    eyes = np.array([F[i] for i, g in enumerate(Gr) if g in ('helper-l-eye', 'helper-r-eye')])
    T = np.concatenate([hq[:, [0, 1, 2]], hq[:, [0, 2, 3]], eyes[:, [0, 1, 2]], eyes[:, [0, 2, 3]]]); bvh = BVHTree.FromPolygons([tuple(p) for p in V], [tuple(int(x) for x in t) for t in T])
    rng = np.random.RandomState(1); D = rng.normal(size=(160, 3)); D /= np.linalg.norm(D, axis=1)[:, None]
    def seen(q):
        P = V[q]; c = (P[0] + P[2]) / 2; n = np.cross(P[2] - P[0], P[3] - P[1]); n /= np.linalg.norm(n) + 1e-12; k = 0
        for d in D:
            if d @ n < 0.12: continue
            if bvh.ray_cast(Vector(c + n * 4e-4), Vector(d), 0.4)[0] is None: k += 1
        return k
    vis = np.array([seen(q) for q in hq]); hq = hq[(vis > 1) | (V[hq][:, :, 1].min(1) < ycut + 0.01)]
    eyes = np.array([q for q in eyes if seen(q) > 1])
    return dict(G=G, V=V, N=N, hq=hq, eyes=eyes, ycut=ycut, J=J, joints=M['joints'], SI=SI, SW=SW, bg=bg)

if __name__ == '__main__':
    H = load(); print('head quads', len(H['hq']), 'eye quads', len(H['eyes']), 'ycut', H['ycut'])
