# python3 tools/golfer/make.py [out]  -> golfer.bin (body + clips)
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import build_golfer as bg, retarget as rg, binfmt
from scipy.spatial.transform import Rotation as Rot

def mesh_arrays(G):
    F = G['M']['F']; keep = G['keep']
    vs = sorted(set(v for i in keep for v in F[i])); remap = {v: k for k, v in enumerate(vs)}; tri = []
    for i in keep: a, b, c, d = [remap[v] for v in F[i]]; tri += [a, b, c, a, c, d]
    P = G['Vg'][vs].astype(np.float32); col = np.tile(np.array([196, 150, 118], np.uint8), (len(vs), 1))
    return P, col, G['SI'][vs], (G['SW'][vs] * 255).round().astype(np.uint8), np.array(tri, np.uint16)

def clip_arrays(r, fa, fb, fps=60):
    """local quaternions (int16, xyzw) per bone + root position, resampled to fps"""
    n = len(r.names); t_src = np.arange(fa, fb) * r.ft; t = np.arange(t_src[0], t_src[-1], 1 / fps)
    Lq = np.zeros((len(t_src), n, 4))
    for b in range(n):
        p = r.parent[b]; Lm = r.Q[fa:fb, b] if p < 0 else np.einsum('fji,fjk->fik', r.Q[fa:fb, p], r.Q[fa:fb, b]); Lq[:, b] = Rot.from_matrix(Lm).as_quat()
    from scipy.spatial.transform import Slerp
    out = np.zeros((len(t), n, 4))
    for b in range(n): out[:, b] = Slerp(t_src, Rot.from_quat(Lq[:, b]))(t).as_quat()
    root = np.stack([np.interp(t, t_src, r.root[fa:fb, k]) for k in range(3)], 1)
    return (out * 32767).round().astype(np.int16), root.astype(np.float32), t - t_src[0]

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/golfer.bin'
    G = bg.main()
    import clothes
    D = clothes.dress(G, bg); order = [('skin', 0.6, None, 0), ('shirt', 0.85, None, 2), ('pants', 0.9, None, 2), ('shoes', 0.5, None, 0), ('cap', 0.8, None, 2)]
    tris, groups, mats = [], [], []
    for mi, (nm, rough, colr, side) in enumerate(order):
        t = D['tri'].get(nm, []); groups.append([len(tris), len(t), mi]); tris += t; mats.append(dict(name=nm, rough=rough, side=side))
    P = np.array(D['V'], np.float32); col = np.clip(np.array(D['C']), 0, 255).astype(np.uint8); si = np.array(D['SI'], np.uint8); sw = (np.array(D['SW']) * 255).round().astype(np.uint8)
    idx = np.array(tris, np.uint16 if len(P) < 65536 else np.uint32); print('verts', len(P), 'tris', len(tris) // 3, {g[0]: n // 3 for g, n in zip(order, [len(D['tri'].get(o[0], [])) for o in order])})
    import events
    def clip(name, ev, tilt, drop, pad=48):
        fa = max(0, ev['addr'] - pad); fb = min(len(ev['D']), ev['fin'] + pad)
        r = rg.Retarget(G).run(name, fa, fb); A0, I0, F0 = ev['addr'] - fa, ev['imp'] - fa, ev['fin'] - fa
        r.posture(A0, I0, F0, tilt, drop); r.plant_feet(A0)
        W = r.fk(); ank = G['J']['foot.L'][1] - sole
        g0 = min(W[A0, r.ix['foot.L'], 1], W[A0, r.ix['foot.R'], 1]) - ank - 0.019;  # shoe soles under the bare feet
        r.root[:, 1] -= g0
        q, root, t = clip_arrays(r, 0, fb - fa)
        evs = {k: round((ev[k] - fa) * r.ft, 4) for k in ('addr', 'top', 'imp', 'fin')}
        return q, root, evs
    body = [i for i, g in enumerate(G['M']['G']) if g == 'body']; vb = sorted(set(v for i in body for v in G['M']['F'][i])); sole = G['Vg'][vb][:, 1].min()
    e = events.events(os.path.join(rg.CMU, '64_08.bvh')); q, root, ev = clip('64_08', e, 0.17, 0.05)
    pe = dict(addr=76, top=182, imp=249, fin=331); pe['D'] = [0] * 438
    pq, proot, pev = clip('64_13', pe, 0.3, 0.03)
    print('events', ev, pev)
    bones = [dict(name=nm, parent=(bg.RI[p] if p else -1), pos=[float(x) for x in G['J'][nm]]) for nm, p in bg.RB]
    n = binfmt.write(out, dict(bones=bones, clips=[dict(name='swing', frames=len(q), fps=60, ev=ev), dict(name='putt', frames=len(pq), fps=60, ev=pev)], hands=G['hands'], sole=float(sole), groups=groups, mats=mats), [('pos', P), ('col', col), ('sidx', si), ('swt', sw), ('idx', idx), ('swing_q', q), ('swing_root', root), ('putt_q', pq), ('putt_root', proot)])
    print('wrote', out, n, 'bytes; swing frames', len(q))
