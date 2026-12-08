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
def minrot_(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = np.dot(a, b)
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3) + vx + vx @ vx / (1 + c)
def M4(R, about):  # rotation R about point 'about'
    m = np.eye(4); m[:3, :3] = R; m[:3, 3] = about - R @ about; return m

def main():
    M = mh.build(TARGETS); V = M['V']; B = M['bones']; nV = len(V)
    keep = [i for i, g in enumerate(M['G']) if g in ('body', 'helper-l-eye', 'helper-r-eye')]
    # ---- full weights (MakeHuman bones) per vertex
    Wf = [dict() for _ in range(nV)]
    for b, lst in M['W'].items():
        for vi, w in lst: Wf[vi][b] = Wf[vi].get(b, 0) + w
    # ---- golf grip baked into the fingers: a firm, slightly open fist (fingers hooked round a grip), thumb along the shaft; the grip axis is
    # the line through the centres of the curled fingers (fitted below), so the shaft runs through the fist
    Mb = {}; GRIP = {}
    ap4 = lambda m, x: m[:3, :3] @ x + m[:3, 3]
    def circ(P):  # centre of the circle through 3+ points (least squares in their plane)
        P = np.array(P); c0 = P.mean(0); u, s_, vt = np.linalg.svd(P - c0); e1, e2 = vt[0], vt[1]; Q = np.stack([(P - c0) @ e1, (P - c0) @ e2], 1)
        A_ = np.c_[2 * Q, np.ones(len(Q))]; b_ = (Q ** 2).sum(1); x = np.linalg.lstsq(A_, b_, rcond=None)[0]; return c0 + e1 * x[0] + e2 * x[1], np.sqrt(x[2] + x[0] ** 2 + x[1] ** 2)
    for s in 'LR':
        idx0 = B['finger2-1.' + s]['head']; pk0 = B['finger5-1.' + s]['head']; fdir = B['finger3-1.' + s]['tail'] - B['finger3-1.' + s]['head']; fdir /= np.linalg.norm(fdir)
        across = pk0 - idx0; n = np.cross(fdir, across); n /= np.linalg.norm(n)
        th = B['finger1-3.' + s]['tail']; pc = (idx0 + pk0) / 2
        if np.dot(th - pc, n) < 0: n = -n
        cen = []
        for f, curls in ((2, (0.95, 1.2, 0.75)), (3, (1.0, 1.25, 0.8)), (4, (1.05, 1.3, 0.8)), (5, (1.1, 1.35, 0.85))):
            mc = 'metacarpal%d.%s' % (f - 1, s); d = B[mc]['tail'] - B[mc]['head']; m = M4(rotm(np.cross(d, n), 0.05 * (f - 2)), B[mc]['head']); Mb[mc] = m; pts = [ap4(m, B['finger%d-1.%s' % (f, s)]['head'])]
            for k in range(3):
                bn = 'finger%d-%d.%s' % (f, k + 1, s); d = B[bn]['tail'] - B[bn]['head']; m = m @ M4(rotm(np.cross(d, n), curls[k]), B[bn]['head']); Mb[bn] = m; pts.append(ap4(m, B[bn]['tail']))
            cen.append(circ(pts)[0])
        cen = np.array(cen); c0 = cen.mean(0); g = np.linalg.svd(cen - c0)[2][0]
        if np.dot(g, pk0 - idx0) < 0: g = -g  # index -> pinky
        # a golf grip runs the shaft diagonally (heel pad -> base of the index finger): tip the axis back toward the wrist, 40 deg in the
        # lead hand, 25 deg in the trail hand (more in the fingers)
        hk = idx0 + across * 0.5 - B['wrist.' + s]['head']; hk -= g * np.dot(hk, g); hk /= np.linalg.norm(hk); th_ = 0.7 if s == 'L' else 0.44
        g = g * np.cos(th_) - hk * np.sin(th_); g /= np.linalg.norm(g)
        GRIP[s] = dict(c=c0, g=g, n=n)
        # thumb laid down the shaft (toward the club head = the index side of the grip axis), lightly bent at the tip
        t0 = B['finger1-1.' + s]['head']; td = B['finger1-3.' + s]['tail'] - t0; want = -g * 0.9 + n * 0.42
        R0 = minrot_(td, want); m = M4(R0, t0); Mb['finger1-1.' + s] = m
        for k, ang in ((2, 0.15), (3, 0.2)):
            bn = 'finger1-%d.%s' % (k, s); d = B[bn]['tail'] - B[bn]['head']; m = m @ M4(rotm(np.cross(d, n), ang), B[bn]['head']); Mb[bn] = m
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
        h = K.mean(0) - B['wrist.' + s]['head']; h -= a * np.dot(h, a); h /= np.linalg.norm(h)  # wrist -> knuckles, across the tunnel
        gg = GRIP[s]; nn = gg['n'] - gg['g'] * np.dot(gg['n'], gg['g']); nn /= np.linalg.norm(nn)
        hands[s] = dict(c=(gg['c'] - B['wrist.' + s]['head']).tolist(), a=gg['g'].tolist(), n=nn.tolist(), h=h.tolist(), axis=True)
    handDir = {s: B['finger3-1.' + s]['head'] - B['wrist.' + s]['head'] for s in 'LR'}; thumbDir = {s: B['finger1-1.' + s]['head'] - B['wrist.' + s]['head'] for s in 'LR'}
    out = dict(Vg=Vg, SI=SI, SW=SW, J=J, keep=keep, M=M, Wf=Wf, RB=RB, handDir=handDir, thumbDir=thumbDir, Mb=Mb, hands=hands)
    return out

if __name__ == '__main__':
    o = main(); print('ok', len(o['keep']))
