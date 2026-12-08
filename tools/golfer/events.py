import numpy as np, bvh
def events(path):
    jt, D, ft = bvh.load(path); P, R = bvh.fk(jt, D); nm = [j['name'] for j in jt]; I = lambda n: nm.index(n)
    hand = P[:, I('LeftHand')]; nf = len(D); sp = np.linalg.norm(np.diff(hand, axis=0), axis=1) / ft
    # the swing: the fastest hand speed marks the downswing; walk back to the top (hands furthest from the target, +Z) and to address (still)
    pk = 30 + int(np.argmax(sp[30:]))
    top = pk; 
    while top > 30 and hand[top - 1, 2] >= hand[top, 2] - 1e-4: top -= 1
    st = top
    while st > 25 and sp[st - 1] > 0.06: st -= 1
    # impact: the hands come back to (about) their address spot on the way through: closest approach after top
    seg = range(top, min(nf - 1, top + 90)); imp = min(seg, key=lambda f: np.linalg.norm(hand[f] - hand[st]))
    fin = imp
    while fin < nf - 2 and sp[fin] > 0.25: fin += 1
    return dict(jt=jt, D=D, ft=ft, P=P, R=R, nm=nm, addr=st, top=top, imp=imp, fin=fin, peak=pk)
