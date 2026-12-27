# python3 tools/golfer/make.py [out]  -> golfer.bin (body + clothes from cloth.npz + clips). The clothes are made by garment.py, only when they change.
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

def outfit(G, D):
    """the clothes (cloth.npz) and what the skin needs with them: which vertices take the player's skin tone, soft shade under the sleeves,
    and the heavier / slimmer build offsets"""
    import garment as gm
    Z = np.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cloth.npz')); B = gm.body_data(G); src = np.array(D['SRC']); col = np.array(D['C'], float); n = len(src)
    names = np.array(bg.RN)[np.array(G['SI'])[src, 0]]; arm = np.isin([x.split('.')[0] for x in names], ['upperarm', 'lowerarm', 'twist', 'hand', 'clavicle', 'spine01']); eye = ~np.isin(src, B['used'])
    glove = (np.abs(col - col.mean(1, keepdims=True)).max(1) < 9) & arm; r, g_, b_ = col.T; skin = ((r - b_ > 40) & (r > 120) & ~eye & ~glove)
    cap = np.zeros(n, bool); cap[[i for i in D['tri'].get('cap', [])]] = True; skin &= ~cap; a = Z['skinao'][src] / 255.0; shade = 0.42 + 0.58 * np.clip((a - 0.12) / 0.62, 0, 1); col[arm] *= shade[arm][:, None]; D['C'] = col
    hv, sl = B['hv'][src], B['sl'][src]; hv[cap | eye] = 0; sl[cap | eye] = 0; bs = max(np.abs(hv).max(), np.abs(sl).max()) / 127
    A = [('tone', (skin * 255).astype(np.uint8)), ('heavy', (hv / bs).round().astype(np.int8)), ('slim', (sl / bs).round().astype(np.int8))] + [('c_' + k, Z[k]) for k in ('pos', 'idx', 'sidx', 'swt', 'col', 'mask', 'd', 'nrm0', 'nrm', 'ao0', 'ao', 'heavy', 'slim')]
    return dict(head=dict(lo=Z['lo'].tolist(), hi=Z['hi'].tolist(), dscale=Z['dscale'].tolist(), bscale=float(Z['bscale']), skinScale=float(bs), keys=json.loads(str(Z['keys'])), nmorph=int(Z['nmorph']), nbuild=int(Z['nbuild']), pal=Z['pal'].tolist(), cpal=Z['cpal'].tolist()), arrays=A)

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/golfer.bin'
    G = bg.main()
    import clothes
    D = clothes.dress(G, bg); order = [('skin', 0.6, None, 0), ('cap', 0.8, None, 2)]
    tris, groups, mats = [], [], []
    for mi, (nm, rough, colr, side) in enumerate(order):
        t = D['tri'].get(nm, []); groups.append([len(tris), len(t), mi]); tris += t; mats.append(dict(name=nm, rough=rough, side=side))
    extra = outfit(G, D)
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
    e = events.events(os.path.join(rg.CMU, '64_08.bvh')); q, root, ev = clip('64_08', e, 0.28, 0.075)
    pe = dict(addr=76, top=182, imp=249, fin=331); pe['D'] = [0] * 438
    pq, proot, pev = clip('64_13', pe, 0.3, 0.03)
    print('events', ev, pev)
    bones = [dict(name=nm, parent=(bg.RI[p] if p else -1), pos=[float(x) for x in G['J'][nm]]) for nm, p in bg.RB]
    n = binfmt.write(out, dict(bones=bones, clips=[dict(name='swing', frames=len(q), fps=60, ev=ev), dict(name='putt', frames=len(pq), fps=60, ev=pev)], hands=G['hands'], sole=float(sole), groups=groups, mats=mats, cloth=extra['head']), [('pos', P), ('col', col), ('sidx', si), ('swt', sw), ('idx', idx), ('swing_q', q), ('swing_root', root), ('putt_q', pq), ('putt_root', proot)] + extra['arrays'])
    print('wrote', out, n, 'bytes; swing frames', len(q))
