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
    # ---- golf grip baked into the hands. Per hand: the shaft is a line across the fingers (base of the little finger -> the index finger's
    # first section: the diagonal of a real grip), each finger is closed round it joint by joint until it touches (so the fingers really wrap
    # the grip), and the thumb is laid down the top of the grip toward the club head. Nothing sticks out from the fist.
    Mb = {}; GRIP = {}
    ap4 = lambda m, x: m[:3, :3] @ x + m[:3, 3]
    def seg_line(p0, p1, q0, a):  # distance between the segment p0-p1 and the infinite line (q0, unit a)
        u0 = (p0 - q0) - a * np.dot(p0 - q0, a); u1 = (p1 - q0) - a * np.dot(p1 - q0, a); dd = u1 - u0; L2 = dd @ dd
        t = 0.0 if L2 < 1e-14 else float(np.clip(-(u0 @ dd) / L2, 0, 1)); return float(np.linalg.norm(u0 + dd * t))
    RCYL = 0.0125  # grip radius under the hands
    PAR = {'L': dict(di=0.010, hi=0.022, dp=-0.0157, hp=0.021, beta=0.12, lam=0.022), 'R': dict(di=0.011, hi=0.022, dp=-0.009, hp=0.021, beta=0.75, lam=0.016)}
    for s in 'LR':
        pr = dict(PAR[s]); pr.update({k: float(v) for k, v in (kv.split('=') for kv in os.environ.get('GRIP_' + s, '').split(',') if kv)})
        W0 = B['wrist.' + s]['head']; idx0 = B['finger2-1.' + s]['head']; pk0 = B['finger5-1.' + s]['head']; fdir = B['finger3-1.' + s]['tail'] - B['finger3-1.' + s]['head']; fdir /= np.linalg.norm(fdir)
        across = pk0 - idx0; n = np.cross(fdir, across); n /= np.linalg.norm(n)
        th = B['finger1-3.' + s]['tail']; pc = (idx0 + pk0) / 2
        if np.dot(th - pc, n) < 0: n = -n  # n: out of the palm
        ac = across / np.linalg.norm(across); e = np.cross(ac, n); e /= np.linalg.norm(e)
        if np.dot(e, fdir) < 0: e = -e  # e: toward the fingertips
        # the palm cups a little toward the little finger
        for f in (2, 3, 4, 5):
            mc = 'metacarpal%d.%s' % (f - 1, s); d = B[mc]['tail'] - B[mc]['head']; Mb[mc] = M4(rotm(np.cross(d, n), 0.05 * (f - 2)), B[mc]['head'])
        Pi = ap4(Mb['metacarpal1.' + s], idx0) + e * pr['di'] + n * pr['hi']; Pp = ap4(Mb['metacarpal4.' + s], pk0) + e * pr['dp'] + n * pr['hp']
        a = Pp - Pi; a /= np.linalg.norm(a)  # up the shaft: index side -> little-finger side (toward the butt)
        info = []
        for f in (2, 3, 4, 5):
            mc = 'metacarpal%d.%s' % (f - 1, s); names = ['finger%d-%d.%s' % (f, k, s) for k in (1, 2, 3)]
            heads = [B[nm]['head'] for nm in names]; tail = B[names[2]]['tail']; axes = [np.cross(B[nm]['tail'] - B[nm]['head'], n) for nm in names]
            rf = np.array([0.0090, 0.0080, 0.0068]) * (0.86 if f == 5 else 1.0); Rk = RCYL + rf - 0.0015; lims = [1.62, 1.95, 1.4]; ang = [0.0, 0.0, 0.0]
            # the fingers close up side by side (the index and little finger splay in the rest pose): turn each toward the middle finger's line
            d1 = B[names[0]]['tail'] - heads[0]; d1p = d1 - n * np.dot(d1, n); fp = fdir - n * np.dot(fdir, n); sa_ = np.arctan2(np.dot(n, np.cross(d1p, fp)), np.dot(d1p, fp))
            base = Mb[mc] @ M4(rotm(n, sa_ * float(os.environ.get('GRIP_SPLAY', '0.75'))), heads[0])
            def chain(ang):
                m = base; P = []; Ms = []
                for k in range(3): P.append(ap4(m, heads[k])); m = m @ M4(rotm(axes[k], ang[k]), heads[k]); Ms.append(m)
                P.append(ap4(m, tail)); return P, Ms
            def clear(ang, k0):
                P, _ = chain(ang); return min(seg_line(P[k], P[k + 1], Pi, a) - Rk[k] for k in range(k0, 3))
            for k in range(3):  # close each joint until its own section, or one further out, touches the grip
                if clear(ang, k) <= 0:
                    t = 0.0
                    while t > -0.5 and clear(ang, k) <= 0: t -= 0.02; ang[k] = t  # starts inside the grip: open until clear
                    continue
                t = 0.0; hit = False
                while t < lims[k]:
                    ang[k] = min(lims[k], t + 0.02)
                    if clear(ang, k) <= 0: hit = True; break
                    t += 0.02
                if hit:
                    lo, hi = t, ang[k]
                    for _ in range(14):
                        mid = (lo + hi) / 2; ang[k] = mid
                        if clear(ang, k) <= 0: hi = mid
                        else: lo = mid
                    ang[k] = lo
            P, Ms = chain(ang)
            for k in range(3): Mb[names[k]] = Ms[k]
            info.append('f%d %s' % (f, ' '.join('%.0f' % np.degrees(x) for x in ang)))
        # the thumb: its last section lies on the grip, pointing down the shaft (toward the club head), on the side facing the wrist
        t1, t2, t3 = ['finger1-%d.%s' % (k, s) for k in (1, 2, 3)]; h1, h2, h3 = B[t1]['head'], B[t2]['head'], B[t3]['head']; tip = B[t3]['tail']
        l1, l2, l3 = np.linalg.norm(h2 - h1), np.linalg.norm(h3 - h2), np.linalg.norm(tip - h3)
        top = -(e - a * np.dot(e, a)); top /= np.linalg.norm(top); nn_ = n - a * np.dot(n, a); nn_ /= np.linalg.norm(nn_)
        q = top * np.cos(pr['beta']) + nn_ * np.sin(pr['beta']); q /= np.linalg.norm(q)
        Ptip = Pi - a * pr['lam'] + q * (RCYL + 0.0075); Pip = Pi - a * (pr['lam'] - l3 * 0.97) + q * (RCYL + 0.0105)
        D = Pip - h1; Dl = np.linalg.norm(D); Dn = D / Dl
        if Dl >= (l1 + l2) * 0.999: pm = h1 + Dn * l1; Pip = h1 + Dn * (l1 + l2)
        else:
            x = (l1 * l1 + Dl * Dl - l2 * l2) / (2 * l1 * Dl); pole = (h2 - h1) - Dn * np.dot(h2 - h1, Dn)
            if np.linalg.norm(pole) < 1e-6: pole = q - Dn * np.dot(q, Dn)
            pole /= np.linalg.norm(pole); pm = h1 + Dn * (l1 * x) + pole * (l1 * np.sqrt(max(0.0, 1 - x * x)))
            if seg_line(pm, pm, Pi, a) < RCYL + 0.008:  # the middle joint must not sit inside the grip: bend it the other way
                pole = q - Dn * np.dot(q, Dn); pole /= np.linalg.norm(pole); pm = h1 + Dn * (l1 * x) + pole * (l1 * np.sqrt(max(0.0, 1 - x * x)))
        R1 = minrot_(h2 - h1, pm - h1); W1 = M4(R1, h1)
        R2 = minrot_(W1[:3, :3] @ (h3 - h2), Pip - pm); W2 = M4(R2, ap4(W1, h2)) @ W1
        R3 = minrot_(W2[:3, :3] @ (tip - h3), Ptip - Pip); W3 = M4(R3, ap4(W2, h3)) @ W2
        Mb[t1] = W1; Mb[t2] = W2; Mb[t3] = W3
        c0 = (Pi + Pp) / 2; GRIP[s] = dict(c=c0, g=a, n=n)
        F = np.stack([e, ac, n]); print('grip', s, ' '.join(info), '| axis vs knuckle line %.0f deg, lift %.0f deg' % (np.degrees(np.arctan2(-np.dot(a, e), np.dot(a, ac))), np.degrees(np.arcsin(np.dot(a, n)))),
                                        '| thumb reach %.3f of %.3f, tip gap %.4f' % (Dl, l1 + l2, seg_line(ap4(W3, tip), ap4(W3, tip), Pi, a) - RCYL), '| c (distal,across,palmar) cm', np.round(F @ (c0 - W0) * 100, 1))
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
