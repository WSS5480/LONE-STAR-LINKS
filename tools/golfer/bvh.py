# Minimal BVH reader + forward kinematics (CMU / cgspeed conversion: Y up, units ~ 0.0564 m)
import numpy as np, re
UNIT = 0.056444

def rot(axis, deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    if axis == 'X': return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    if axis == 'Y': return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])

def load(path):
    txt = open(path).read(); hier, motion = txt.split('MOTION')
    tok = re.findall(r'\S+', hier); joints = []; stack = []; i = 0
    while i < len(tok):
        t = tok[i]
        if t in ('ROOT', 'JOINT'):
            joints.append(dict(name=tok[i + 1], parent=stack[-1] if stack else -1, offset=None, ch=[])); i += 2; continue
        if t == 'End': joints.append(dict(name=joints[stack[-1]]['name'] + '_end', parent=stack[-1], offset=None, ch=[], end=True)); i += 2; continue
        if t == '{': stack.append(len(joints) - 1)
        elif t == '}': stack.pop()
        elif t == 'OFFSET': joints[stack[-1]]['offset'] = np.array([float(x) for x in tok[i + 1:i + 4]]) * UNIT; i += 4; continue
        elif t == 'CHANNELS': n = int(tok[i + 1]); joints[stack[-1]]['ch'] = tok[i + 2:i + 2 + n]; i += 2 + n; continue
        i += 1
    lines = motion.strip().split('\n'); nf = int(lines[0].split()[1]); ft = float(lines[1].split()[2])
    data = np.array([[float(x) for x in l.split()] for l in lines[2:2 + nf]])
    return joints, data, ft

def fk(joints, data):
    """returns world positions P[f, j, 3] and world rotations R[f, j, 3, 3]"""
    nf, nj = len(data), len(joints); P = np.zeros((nf, nj, 3)); R = np.zeros((nf, nj, 3, 3))
    for f in range(nf):
        c = 0
        for j, J in enumerate(joints):
            lr = np.eye(3); t = J['offset'].copy()
            for ch in J['ch']:
                v = data[f, c]; c += 1
                if ch.endswith('position'): t['XYZ'.index(ch[0])] = v * UNIT
                else: lr = lr @ rot(ch[0], v)
            if J['parent'] < 0: R[f, j] = lr; P[f, j] = t
            else: pR = R[f, J['parent']]; R[f, j] = pR @ lr; P[f, j] = P[f, J['parent']] + pR @ t
    return P, R

def rest(joints):
    nj = len(joints); P = np.zeros((nj, 3))
    for j, J in enumerate(joints): P[j] = J['offset'] if J['parent'] < 0 else P[J['parent']] + J['offset']
    return P
