# The bare parts of the golfer (head, neck, arms, gloved hand) with their vertex colours, and the cap. Body faces hidden under the clothes are
# dropped. The clothes, belt and shoes are made by garment.py (Dec 27 2026); the old painted-on shells that lived here are gone.
import numpy as np

SKIN = (198, 146, 112); HAIR = (46, 32, 24); BROW = (52, 36, 26); LIP = (168, 96, 86); GLOVE = (242, 242, 238)
WHITE = (255, 255, 255)

def vnormals(V, quads):
    N = np.zeros_like(V)
    for q in quads:
        a, b, c, d = (V[i] for i in q); n = np.cross(c - a, d - b); N[list(q)] += n
    l = np.linalg.norm(N, axis=1); l[l == 0] = 1; return N / l[:, None]

def arms_and_glove(col, V, N, dom, SW, SI, J, RN, bv, G):
    """living skin on the arms and right hand (sun on the outside of the forearm, redder elbows and knuckles, paler inside and under the sleeve,
    faint mottling) and the panels of the glove on the left hand"""
    rs = np.random.RandomState(4); k1 = rs.normal(size=(10, 3)); k1 *= (90 / np.linalg.norm(k1, axis=1))[:, None]; ph = rs.uniform(0, 6.28, 10); k2 = k1[:, [1, 2, 0]] * 2.6
    B = G['M']['bones']; hd = {s: [B['finger%d-%d.%s' % (f, j, s)]['head'] for f in (2, 3, 4, 5) for j in (1, 2, 3)] for s in 'LR'}; Mb = G['Mb']; nm = {s: ['finger%d-%d.%s' % (f, j, s) for f in (2, 3, 4, 5) for j in (1, 2, 3)] for s in 'LR'}
    kn = {s: np.array([(Mb[n][:3, :3] @ p + Mb[n][:3, 3]) if n in Mb else p for n, p in zip(nm[s], hd[s])]) for s in 'LR'}
    sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
    for v in bv:
        n = dom[v]; b = n.split('.')[0]
        if b not in ('upperarm', 'lowerarm', 'twist', 'hand'): continue
        s = n[-1]; p = V[v]; E, H, U = J['lowerarm.' + s], J['hand.' + s], J['upperarm.' + s]; f = np.dot(p - E, H - E) / np.dot(H - E, H - E); ax = (H - E) / np.linalg.norm(H - E); palm = np.array(G['hands'][s]['n']); out_ = -np.dot(N[v], palm)
        glove = s == 'L' and (b == 'hand' or (b == 'twist' and f > 0.89))
        if glove:
            c = np.array([240., 240, 236]); dk = np.linalg.norm(kn['L'] - p, axis=1); kd = dk.reshape(4, 3)
            if out_ > 0.2 and kd[:, 0].min() < 0.0085: c = np.array([176., 178, 180])      # vents over the knuckles
            elif out_ > -0.2 and kd[:, 1].min() < 0.0050: c = np.array([206., 207, 208])     # flex lines at the finger joints
            if out_ < -0.4 and b == 'hand': c = c * np.array([0.955, 0.945, 0.92])           # palm leather, a little worn
            col[v] = c; continue
        c = np.array(SKIN, float); mot = np.sin(k1 @ p + ph).mean() * 0.05 + np.sin(k2 @ p + ph).mean() * 0.03; outer = np.clip(out_, -1, 1)
        if b == 'upperarm':
            t = np.dot(p - U, E - U) / np.dot(E - U, E - U); c = c * (1 + np.array([0.06, 0.075, 0.09]) * (1 - sm(0.45, 0.8, t)))   # paler where the sleeve covers it
        tan = sm(0.0, 0.5, f) * (0.35 + 0.65 * sm(-0.5, 0.5, outer)) if b != 'upperarm' else 0; c = c * (1 - np.array([0.07, 0.125, 0.16]) * tan)
        if b != 'upperarm': c = c * (1 + np.array([0.035, 0.03, 0.03]) * sm(0.1, 0.7, -outer))
        el = np.exp(-(np.linalg.norm(p - E) / 0.055) ** 2) * sm(-0.2, 0.5, outer); c = c * (1 + np.array([0.02, -0.12, -0.13]) * el)
        if b == 'hand':
            dk = np.linalg.norm(kn[s] - p, axis=1).min(); c = c * (1 + np.array([0.0, -0.15, -0.16]) * np.exp(-(dk / 0.010) ** 2) * sm(-0.4, 0.4, outer))
            if outer < -0.2: c = c * np.array([1.03, 0.95, 0.94])
        col[v] = c * (1 + mot)

def dress(G, bg):
    V = G['Vg']; F = G['M']['F']; Gr = G['M']['G']; SI, SW = G['SI'], G['SW']; J = G['J']; RN = bg.RN; jt = G['M']['joints']
    body = [i for i, g in enumerate(Gr) if g == 'body']; eyes = [i for i, g in enumerate(Gr) if g in ('helper-l-eye', 'helper-r-eye')]
    N = vnormals(V, [F[i] for i in body])
    dom = np.array([RN[SI[v, 0]] for v in range(len(V))])
    # ---------- regions
    ybelt = J['root'][1] + 0.075; ycollar = J['neck'][1] + 0.012
    reg = np.array([''] * len(V), dtype=object)
    bv = sorted(set(v for i in body for v in F[i]))
    for v in bv:
        n = dom[v]; p = V[v]; b = n.split('.')[0]; s = n[-1] if '.' in n else ''
        if b in ('spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'clavicle'): reg[v] = 'shirt' if p[1] > ybelt else 'pants'
        elif b == 'neck': reg[v] = 'shirt' if p[1] < ycollar else ''
        elif b == 'root': reg[v] = 'shirt' if p[1] > ybelt else 'pants'
        elif b == 'upperarm':
            ua = J['upperarm.' + s]; la = J['lowerarm.' + s]; d = la - ua; t = np.dot(p - ua, d) / np.dot(d, d)
            reg[v] = 'shirt' if t < 0.48 else ''
        elif b in ('upperleg', 'lowerleg'): reg[v] = 'pants' if p[1] > J['foot.' + s][1] + 0.05 else 'shoe'
        elif b in ('foot', 'toe'): reg[v] = 'shoe'
    # ---------- vertex colours on the skin
    col = np.tile(np.array(SKIN, float), (len(V), 1))
    eyeL, eyeR = jt['eye.L____head'], jt['eye.R____head']; ey = (eyeL[1] + eyeR[1]) / 2; ez = (eyeL[2] + eyeR[2]) / 2
    for v in bv:
        p = V[v]; n = dom[v]
        if n == 'hand.L' or (n == 'twist.L' and np.dot(p - J['twist.L'], J['hand.L'] - J['twist.L']) > 0.75 * np.dot(J['hand.L'] - J['twist.L'], J['hand.L'] - J['twist.L'])): col[v] = GLOVE; continue
        if n not in ('head', 'neck'): continue
        front = N[v][2] > 0.25
        # brows / lips
        for e in (eyeL, eyeR):
            if abs(p[0] - e[0]) < 0.026 and e[1] + 0.011 < p[1] < e[1] + 0.025 and p[2] > e[2] - 0.005 and front: col[v] = BROW
        if abs(p[0]) < 0.024 and abs(p[1] - (ey - 0.074)) < 0.0085 and p[2] > ez + 0.005 and front: col[v] = LIP
        # short hair: above the ears and round the back, with sideburns; the hairline sits a little above the brows
        hair = (p[1] > ey + 0.045 and not (front and p[1] < ey + 0.075 and abs(p[0]) < 0.05)) or (p[1] > ey - 0.035 and p[2] < ez - 0.075) or (p[1] > ey - 0.02 and abs(p[0]) > 0.062 and p[2] < ez - 0.035 and p[2] > ez - 0.075)
        if hair and n == 'head': col[v] = HAIR
    arms_and_glove(col, V, N, dom, SW, SI, J, RN, bv, G)
    # eyes: sclera, iris, pupil looking down the eye bone
    for i in eyes:
        for v in F[i]:
            side = 'L' if V[v][0] > 0 else 'R'; c = jt['eye.%s____head' % side]; ax = jt['eye.%s____tail' % side] - c; ax /= np.linalg.norm(ax)
            d = V[v] - c; d /= np.linalg.norm(d); a = np.degrees(np.arccos(np.clip(np.dot(d, ax), -1, 1)))
            col[v] = (20, 14, 10) if a < 8 else (86, 58, 36) if a < 21 else (236, 232, 226)
    # ---------- body faces: keep unless deep under cloth (all corners clothed and none on the region border)
    nb = {}
    for i in body:
        q = F[i]
        for k in range(4): nb.setdefault(q[k], set()).update(q)
    def seen(v):  # bare skin, or skin that a loose sleeve, the open neck or a hem can show
        p = V[v]; n = dom[v]; b = n.split('.')[0]
        if b in ('head', 'neck', 'lowerarm', 'twist', 'hand'): return True
        if b == 'upperarm': ua, la = J[n], J['lowerarm.' + n[-1]]; return np.dot(p - ua, la - ua) / np.dot(la - ua, la - ua) > 0.45
        return b in ('spine01', 'clavicle') and np.linalg.norm(p - J['neck']) < 0.115
    vis = {v: seen(v) for v in bv}; keep = [i for i in body if any(vis[v] for v in F[i])] + eyes
    # ---------- shells
    out = dict(V=[], C=[], SI=[], SW=[], SRC=[], tri={})
    def addv(p, c, src):
        out['V'].append(p); out['C'].append(c); out['SI'].append(SI[src]); out['SW'].append(SW[src]); out['SRC'].append(src); return len(out['V']) - 1
    def tri(mat, a, b, c): out['tri'].setdefault(mat, []).extend([a, b, c])
    vmap = {}
    for v in sorted(set(v for i in keep for v in F[i])): vmap[v] = addv(V[v], col[v], v)
    for i in keep: a, b, c, d = (vmap[v] for v in F[i]); tri('skin', a, b, c); tri('skin', a, c, d)
    from scipy.spatial import cKDTree
    tree = cKDTree(V[bv]); bva = np.array(bv)
    def addn(p, c):  # new vertex weighted like the nearest body vertex
        return addv(p, c, bva[tree.query(p)[1]])
    def loft(rings, mat, cols, closeEnds=True):
        idx = [[addn(p, cols(k, j)) for j, p in enumerate(r)] for k, r in enumerate(rings)]; m = len(rings[0])
        for k in range(len(idx) - 1):
            for j in range(m):
                a, b, c, d = idx[k][j], idx[k][(j + 1) % m], idx[k + 1][(j + 1) % m], idx[k + 1][j]; tri(mat, a, b, c); tri(mat, a, c, d)
        if closeEnds:
            for k, sgn in ((0, 1), (len(idx) - 1, -1)):
                cidx = addn(np.mean(rings[k], 0), cols(k, 0))
                for j in range(m): a, b = idx[k][j], idx[k][(j + 1) % m]; (tri(mat, cidx, b, a) if sgn > 0 else tri(mat, cidx, a, b))
    # ---------- cap: a crown fitted over the skull (ellipsoid from the scalp points) and a curved brim
    hp = np.array([V[v] for v in bv if dom[v] == 'head' and V[v][1] > ey - 0.01]); cx_, cz_ = hp[:, 0].mean(), hp[:, 2].mean(); top = hp[:, 1].max()
    ytopc = top + 0.011; yfr = ey + 0.048; ybk = ey - 0.002; cy_ = ey + 0.01
    def rad_at(phi, y):
        dv = np.array([np.sin(phi), np.cos(phi)]); rel = hp[:, [0, 2]] - [cx_, cz_]; band = hp[np.abs(hp[:, 1] - y) < 0.012]
        if len(band) < 5: return 0.0
        rb = band[:, [0, 2]] - [cx_, cz_]; a = np.arctan2(rb[:, 0], rb[:, 1]); da = np.abs((a - phi + np.pi) % (2 * np.pi) - np.pi); sel = rb[da < 0.25]
        return (np.hypot(sel[:, 0], sel[:, 1]).max() if len(sel) else np.hypot(rb[:, 0], rb[:, 1]).max())
    cyc = ey + 0.012; R0 = {}
    def eq(phi):  # radius of the skull at the cap's widest band
        k = round(phi, 4)
        if k not in R0: R0[k] = max(rad_at(phi, cyc + 0.02), 0.06)
        return R0[k]
    ryy = ytopc - cyc + 0.006; NP = 32; rings = []
    sc = 1.0
    for v in bv:  # grow the crown until no scalp point pokes through it
        p = V[v]
        if dom[v] != 'head' or p[1] < cyc: continue
        phi = np.arctan2(p[0] - cx_, p[2] - cz_); yb = yfr * (1 + np.cos(phi)) / 2 + ybk * (1 - np.cos(phi)) / 2
        if p[1] < yb: continue
        rr_ = np.hypot(p[0] - cx_, p[2] - cz_); cap_r = (eq(phi) + 0.014) * np.sqrt(max(1e-4, 1 - ((p[1] - cyc) / ryy) ** 2))
        if rr_ + 0.006 > cap_r * sc: sc = max(sc, (rr_ + 0.006) / cap_r)
    sc = min(sc, 1.08)
    for k in range(9):
        ring = []
        for jj in range(NP):
            phi = jj / NP * 2 * np.pi; yb = yfr * (1 + np.cos(phi)) / 2 + ybk * (1 - np.cos(phi)) / 2; f = np.sin(k / 8 * np.pi / 2); y = yb + (ytopc - yb) * f
            r = sc * (eq(phi) + 0.014) * np.sqrt(max(0.0, 1 - ((max(y, cyc) - cyc) / ryy) ** 2)) if k < 8 else 0.0
            ring.append(np.array([cx_ + np.sin(phi) * r, y, cz_ + np.cos(phi) * r]))
        rings.append(ring)
    loft(rings, 'cap', lambda k, j: WHITE, closeEnds=False)
    rows = []
    for jj in range(-10, 11):
        phi = jj / 10 * 1.15; yb = yfr * (1 + np.cos(phi)) / 2 + ybk * (1 - np.cos(phi)) / 2; r = sc * (eq(phi) + 0.014) * np.sqrt(max(0.0, 1 - ((max(yb, cyc) - cyc) / ryy) ** 2)); dv = np.array([np.sin(phi), 0, np.cos(phi)]); L = 0.072 * np.cos(phi / 1.15 * np.pi / 2) ** 0.6
        b0 = np.array([cx_, yb, cz_]) + dv * r; rows.append([b0, b0 + dv * L * 0.5 + [0, -0.004, 0], b0 + dv * L + [0, -0.012 - 0.01 * abs(np.sin(phi)), 0]])
    idx = [[addn(p, WHITE) for p in r] for r in rows]
    for k in range(len(idx) - 1):
        for q in range(2): a, b, c, d = idx[k][q], idx[k + 1][q], idx[k + 1][q + 1], idx[k][q + 1]; tri('cap', a, b, c); tri('cap', a, c, d)
    return out
