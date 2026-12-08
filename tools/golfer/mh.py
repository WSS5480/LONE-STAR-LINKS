# MakeHuman (CC0 mesh data) loader: base mesh + macro targets + joints + weights. Units: metres, Y up, facing +Z.
import json, numpy as np, os
MH = os.environ.get('MH', '/home/claude/assets/makehuman/makehuman/data')
def load_obj(p):
    V, VT, F, FT, G = [], [], [], [], []; g = None
    for line in open(p):
        if line.startswith('v '): V.append([float(x) for x in line.split()[1:4]])
        elif line.startswith('vt '): VT.append([float(x) for x in line.split()[1:3]])
        elif line.startswith('g '): g = line.split(None, 1)[1].strip()
        elif line.startswith('f '):
            parts = [p.split('/') for p in line.split()[1:]]
            F.append([int(a[0]) - 1 for a in parts]); FT.append([int(a[1]) - 1 if len(a) > 1 and a[1] else -1 for a in parts]); G.append(g)
    return np.array(V), np.array(VT), F, FT, G
def load_target(p, n):
    d = np.zeros((n, 3))
    for line in open(p):
        if line.startswith('#') or not line.strip(): continue
        a = line.split(); d[int(a[0])] = [float(a[1]), float(a[2]), float(a[3])]
    return d
def build(targets):
    V, VT, F, FT, G = load_obj(MH + '/3dobjs/base.obj'); n = len(V); P = V.copy()
    for name, w in targets:
        if w: P += w * load_target(MH + '/targets/' + name, n)
    skel = json.load(open(MH + '/rigs/default.mhskel')); W = json.load(open(MH + '/rigs/default_weights.mhw'))['weights']
    J = {k: P[v].mean(0) for k, v in skel['joints'].items()}
    bones = {}
    for k, b in skel['bones'].items(): bones[k] = dict(parent=b['parent'], head=J[b['head']] * 0.1, tail=J[b['tail']] * 0.1)
    return dict(V=P * 0.1, VT=VT, F=F, FT=FT, G=G, bones=bones, W=W, joints={k: v * 0.1 for k, v in J.items()}, skel=skel)
