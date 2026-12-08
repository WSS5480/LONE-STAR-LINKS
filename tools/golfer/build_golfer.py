# Builds dist art/golfer.bin: a realistic golfer from MakeHuman's CC0 body data (adult male, golf grip baked into the hands,
# polo with collar, slacks, belt, golf shoes, glove, cap, short hair) on a 28-bone skeleton, plus CMU mocap swing/putt clips
# retargeted onto it (see retarget.py). Run: python3 tools/golfer/build_golfer.py  (MH=<makehuman data dir>, CMU=<cmu bvh dir>)
import json, struct, os, sys, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import mh

TARGETS = [('macrodetails/caucasian-male-young.target', 0.55), ('macrodetails/african-male-young.target', 0.25), ('macrodetails/asian-male-young.target', 0.2),
           ('macrodetails/universal-male-young-averagemuscle-averageweight.target', 0.7), ('macrodetails/universal-male-young-maxmuscle-averageweight.target', 0.3),
           ('macrodetails/height/male-young-averagemuscle-averageweight-maxheight.target', 0.08)]

# reduced skeleton: name, parent, MakeHuman head joint bone, MakeHuman tail joint bone (None: use head of child)
RB = [('root', None), ('spine05', 'root'), ('spine04', 'spine05'), ('spine03', 'spine04'), ('spine02', 'spine03'), ('spine01', 'spine02'), ('neck', 'spine01'), ('head', 'neck')]
for s in 'LR':
    RB += [('clavicle.' + s, 'spine01'), ('upperarm.' + s, 'clavicle.' + s), ('lowerarm.' + s, 'upperarm.' + s), ('twist.' + s, 'lowerarm.' + s), ('hand.' + s, 'twist.' + s),
           ('upperleg.' + s, 'root'), ('lowerleg.' + s, 'upperleg.' + s), ('foot.' + s, 'lowerleg.' + s), ('toe.' + s, 'foot.' + s)]
RN = [b[0] for b in RB]; RI = {n: i for i, n in enumerate(RN)}

def reduce_name(n):
    s = n[-2:] if n[-2:] in ('.L', '.R') else ''
    if n in ('root', 'pelvis.L', 'pelvis.R') or n.startswith('genital'): return 'root'
    if n in ('spine05', 'spine04', 'spine03', 'spine02', 'spine01'): return n
    if n.startswith('breast'): return 'spine02'
    if n.startswith('neck'): return 'neck'
    if n.startswith('clavicle') or n.startswith('shoulder'): return 'clavicle' + s
    if n.startswith('upperarm'): return 'upperarm' + s
    if n.startswith('lowerarm01'): return 'lowerarm' + s
    if n.startswith('lowerarm02'): return 'twist' + s
    if n.startswith('wrist') or n.startswith('finger') or n.startswith('metacarpal'): return 'hand' + s
    if n.startswith('upperleg'): return 'upperleg' + s
    if n.startswith('lowerleg'): return 'lowerleg' + s
    if n.startswith('foot'): return 'foot' + s
    if n.startswith('toe'): return 'toe' + s
    return 'head'  # face, jaw, eyes, tongue, ears ...

def rotm(axis, ang):
    a = axis / np.linalg.norm(axis); c, s = np.cos(ang), np.sin(ang); x, y, z = a
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s], [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s], [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])
def M4(R, about):  # rotation R about point 'about'
    m = np.eye(4); m[:3, :3] = R; m[:3, 3] = about - R @ about; return m

def main():
    M = mh.build(TARGETS); V = M['V']; B = M['bones']; nV = len(V)
    keep = [i for i, g in enumerate(M['G']) if g in ('body', 'helper-l-eye', 'helper-r-eye')]
    # ---- full weights (MakeHuman bones) per vertex
    Wf = [dict() for _ in range(nV)]
    for b, lst in M['W'].items():
        for vi, w in lst: Wf[vi][b] = Wf[vi].get(b, 0) + w
    # ---- golf grip baked into the fingers (curl toward the palm), thumb along the shaft
    Mb = {}
    for s in 'LR':
        wr = B['wrist.' + s]; idx0 = B['finger2-1.' + s]['head']; pk0 = B['finger5-1.' + s]['head']; fdir = B['finger3-1.' + s]['tail'] - B['finger3-1.' + s]['head']; fdir /= np.linalg.norm(fdir)
        across = pk0 - idx0; n = np.cross(fdir, across); n /= np.linalg.norm(n)
        th = B['finger1-3.' + s]['tail']; pc = (idx0 + pk0) / 2
        if np.dot(th - pc, n) < 0: n = -n
        for f, curls in ((2, (1.05, 1.35, 0.85)), (3, (1.15, 1.4, 0.9)), (4, (1.2, 1.45, 0.9)), (5, (1.25, 1.5, 0.95))):
            m = M4(np.eye(3), np.zeros(3))
            mc = 'metacarpal%d.%s' % (f - 1, s); d = B[mc]['tail'] - B[mc]['head']; m = m @ M4(rotm(np.cross(d, n), 0.06 * (f - 2)), B[mc]['head']); Mb[mc] = m
            for k in range(3):
                bn = 'finger%d-%d.%s' % (f, k + 1, s); d = B[bn]['tail'] - B[bn]['head']; m = m @ M4(rotm(np.cross(d, n), curls[k]), B[bn]['head']); Mb[bn] = m
        m = np.eye(4)
        for k, a in enumerate((0.55, 0.7, 0.45)):
            bn = 'finger1-%d.%s' % (k + 1, s); d = B[bn]['tail'] - B[bn]['head']; m = m @ M4(rotm(np.cross(d, n), a), B[bn]['head']); Mb[bn] = m
    Vg = V.copy()
    for vi in range(nV):
        ws = Wf[vi]
        if not any(b in Mb for b in ws): continue
        tot = sum(ws.values()) or 1; acc = np.zeros(3)
        for b, w in ws.items(): m = Mb.get(b); acc += w / tot * ((m[:3, :3] @ V[vi] + m[:3, 3]) if m is not None else V[vi])
        Vg[vi] = acc
    # ---- reduced weights, top 4
    SI = np.zeros((nV, 4), np.uint8); SW = np.zeros((nV, 4), np.float32)
    for vi in range(nV):
        r = {}
        for b, w in Wf[vi].items(): rb = reduce_name(b); r[rb] = r.get(rb, 0) + w
        if not r: r = {'root': 1}
        top = sorted(r.items(), key=lambda x: -x[1])[:4]; tot = sum(w for _, w in top)
        for k, (b, w) in enumerate(top): SI[vi, k] = RI[b]; SW[vi, k] = w / tot
    # ---- reduced skeleton rest joints (world, metres)
    J = {}
    J['root'] = (B['upperleg01.L']['head'] + B['upperleg01.R']['head']) / 2 * np.array([0, 1, 1]) + np.array([0, 0.02, 0])
    for n in ('spine05', 'spine04', 'spine03', 'spine02', 'spine01'): J[n] = B[n]['head']
    J['neck'] = B['neck01']['head']; J['head'] = B['head']['head']
    for s in 'LR':
        J['clavicle.' + s] = B['clavicle.' + s]['head']; J['upperarm.' + s] = B['upperarm01.' + s]['head']; J['lowerarm.' + s] = B['lowerarm01.' + s]['head']
        J['twist.' + s] = B['lowerarm02.' + s]['head']; J['hand.' + s] = B['wrist.' + s]['head']; J['upperleg.' + s] = B['upperleg01.' + s]['head']
        J['lowerleg.' + s] = B['lowerleg01.' + s]['head']; J['foot.' + s] = B['foot.' + s]['head']; J['toe.' + s] = np.mean([B['toe%d-1.%s' % (t, s)]['head'] for t in range(1, 6)], 0)
    ap = lambda m, x: m[:3, :3] @ x + m[:3, 3]
    hands = {}
    for s in 'LR':
        K, Mi, Tt = [], [], []
        for f in range(2, 6):
            K.append(ap(Mb['metacarpal%d.%s' % (f - 1, s)], B['finger%d-1.%s' % (f, s)]['head'])); Mi.append(ap(Mb['finger%d-1.%s' % (f, s)], B['finger%d-2.%s' % (f, s)]['head'])); Tt.append(ap(Mb['finger%d-3.%s' % (f, s)], B['finger%d-3.%s' % (f, s)]['tail']))
        K, Mi, Tt = np.array(K), np.array(Mi), np.array(Tt); c = (K + Mi + Tt).mean(0) / 3; a = K[3] - K[0]; a /= np.linalg.norm(a)
        idx0 = B['finger2-1.' + s]['head']; pk0 = B['finger5-1.' + s]['head']; fdir = B['finger3-1.' + s]['tail'] - B['finger3-1.' + s]['head']; fdir /= np.linalg.norm(fdir)
        n = np.cross(fdir, pk0 - idx0); n /= np.linalg.norm(n); th = B['finger1-3.' + s]['tail']
        if np.dot(th - (idx0 + pk0) / 2, n) < 0: n = -n
        n = n - a * np.dot(n, a); n /= np.linalg.norm(n)
        hands[s] = dict(c=(c - B['wrist.' + s]['head']).tolist(), a=a.tolist(), n=n.tolist())
    handDir = {s: B['finger3-1.' + s]['head'] - B['wrist.' + s]['head'] for s in 'LR'}; thumbDir = {s: B['finger1-1.' + s]['head'] - B['wrist.' + s]['head'] for s in 'LR'}
    out = dict(Vg=Vg, SI=SI, SW=SW, J=J, keep=keep, M=M, Wf=Wf, RB=RB, handDir=handDir, thumbDir=thumbDir, Mb=Mb, hands=hands)
    return out

if __name__ == '__main__':
    o = main(); print('ok', len(o['keep']))
