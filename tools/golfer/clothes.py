# Dresses the MakeHuman body for golf: polo (collar, short sleeves) / slacks / belt / shoes / cap as offset shells of the body surface that
# carry the body's own skin weights; glove, hair, brows, lips and eyes as vertex colours. Body faces hidden deep under cloth are dropped.
import numpy as np

SKIN = (198, 146, 112); HAIR = (46, 32, 24); BROW = (52, 36, 26); LIP = (168, 96, 86); GLOVE = (242, 242, 238)
PANTS = (196, 182, 150); BELT = (36, 28, 22); SHOE = (244, 244, 242); SOLE = (40, 40, 42); WHITE = (255, 255, 255)

def vnormals(V, quads):
    N = np.zeros_like(V)
    for q in quads:
        a, b, c, d = (V[i] for i in q); n = np.cross(c - a, d - b); N[list(q)] += n
    l = np.linalg.norm(N, axis=1); l[l == 0] = 1; return N / l[:, None]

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
    border = set(v for v in bv if reg[v] and any(reg[w] != reg[v] for w in nb[v]))
    for _ in range(2): border |= set(w for v in list(border) for w in nb[v] if reg[w])
    keep = [i for i in body if not (all(reg[v] for v in F[i]) and not any(v in border for v in F[i]))] + eyes
    # ---------- shells
    out = dict(V=[], C=[], SI=[], SW=[], tri={})
    def addv(p, c, src):
        out['V'].append(p); out['C'].append(c); out['SI'].append(SI[src]); out['SW'].append(SW[src]); return len(out['V']) - 1
    def tri(mat, a, b, c): out['tri'].setdefault(mat, []).extend([a, b, c])
    vmap = {}
    for v in sorted(set(v for i in keep for v in F[i])): vmap[v] = addv(V[v], col[v], v)
    for i in keep: a, b, c, d = (vmap[v] for v in F[i]); tri('skin', a, b, c); tri('skin', a, c, d)
    def smoothed(rname, iters=12):
        vs = [v for v in bv if reg[v] == rname]; P = V.copy(); inner = [v for v in vs if v not in border]
        nbr = {v: [w for w in nb[v] if w != v and reg[w] == rname] for v in inner}
        for it in range(iters):
            for lam in (0.5, -0.53):
                Q = P.copy()
                for v in inner:
                    if nbr[v]: Q[v] = P[v] + lam * (np.mean(P[nbr[v]], 0) - P[v])
                P = Q
        return P
    def shell(rname, mat, thick, color, sole=None, P=None):
        P = V if P is None else P
        faces = [i for i in body if all(reg[v] == rname for v in F[i]) or (rname == 'shoe' and sum(reg[v] == 'shoe' for v in F[i]) >= 3)]
        m = {}
        for i in faces:
            for v in F[i]:
                if v not in m:
                    p = P[v] + N[v] * thick(v); c = color(v) if callable(color) else color
                    if sole and N[v][1] < -0.45: p = p + np.array([0, -0.011, 0]) + N[v] * 0.004; c = SOLE
                    m[v] = addv(p, c, v)
        for i in faces: a, b, c, d = (m[v] for v in F[i]); tri(mat, a, b, c); tri(mat, a, c, d)
        return faces, m
    def sleeve_t(v):
        n = dom[v]
        if n.startswith('upperarm'): return 0.016
        if n.startswith('spine0') and V[v][1] < J['spine02'][1]: return 0.013
        return 0.010
    sf, sm = shell('shirt', 'shirt', sleeve_t, WHITE, P=smoothed('shirt', 14))
    def leg_t(v):
        y = V[v][1]; s = dom[v][-1] if '.' in dom[v] else 'L'; k = np.clip((J['lowerleg.' + s][1] - y) / (J['lowerleg.' + s][1] - J['foot.' + s][1]), 0, 1) if dom[v][-2:] in ('.L', '.R') else 0
        return 0.016 + 0.014 * k
    pf, pm = shell('pants', 'pants', leg_t, PANTS, P=smoothed('pants', 16))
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
    for sd in 'LR':
        fv = np.array([V[v] for v in bv if dom[v] in ('foot.' + sd, 'toe.' + sd) or (dom[v] == 'lowerleg.' + sd and V[v][1] < J['foot.' + sd][1] + 0.03)])
        fw = J['toe.' + sd] - J['foot.' + sd]; fw[1] = 0; fw /= np.linalg.norm(fw); sdv = np.cross([0, 1, 0], fw); ys = fv[:, 1].min()
        t = (fv - J['foot.' + sd]) @ fw; lo, hi = t.min() - 0.012, t.max() + 0.012; rings = []
        for k in range(13):
            u = k / 12; tt = lo + (hi - lo) * u; near = fv[np.abs(t - tt) < (hi - lo) / 14]
            if len(near) < 3: near = fv[np.argsort(np.abs(t - tt))[:20]]
            so = (near - J['foot.' + sd]) @ sdv; w0, w1 = so.min() - 0.009, so.max() + 0.009; top = near[:, 1].max() + 0.007
            if u > 0.82: top = ys + (top - ys) * (1 - (u - 0.82) / 0.18 * 0.55); sh = 1 - ((u - 0.82) / 0.18) ** 2 * 0.75; mid = (w0 + w1) / 2; w0, w1 = mid + (w0 - mid) * sh, mid + (w1 - mid) * sh
            if u < 0.1: sh = 0.75 + 0.25 * u / 0.1; mid = (w0 + w1) / 2; w0, w1 = mid + (w0 - mid) * sh, mid + (w1 - mid) * sh
            base = J['foot.' + sd] + fw * tt; ring = []
            for j in range(14):
                a = j / 14 * 2 * np.pi; cx, cy = np.cos(a), np.sin(a)  # cy>0 top, cy<0 sole (flat)
                ox = (w0 + w1) / 2 + (w1 - w0) / 2 * cx * (1 if cy >= 0 else 0.98); oy = (ys - 0.012) + (top - ys + 0.012) * (0.5 + 0.5 * cy) if cy >= 0 else (ys - 0.012) + 0.012 * (1 + cy) * 0.6
                ring.append(np.array([base[0], 0, base[2]]) + sdv * ox + np.array([0, oy, 0]))
            rings.append(ring)
        loft(rings, 'shoes', lambda k, j: SOLE if np.sin(j / 14 * 2 * np.pi) < -0.2 else SHOE)
    # ---------- belt: a smooth band fitted round the waist at the shirt / slacks join, brass buckle in front
    wv = np.array([V[v] for v in bv if abs(V[v][1] - ybelt) < 0.02 and dom[v] in ('root', 'spine05', 'spine04', 'spine03')])
    c0 = wv.mean(0); ang = np.arctan2(wv[:, 0] - c0[0], wv[:, 2] - c0[2]); rad = np.hypot(wv[:, 0] - c0[0], wv[:, 2] - c0[2]); rings = [[], []]
    for k in range(48):
        a = k / 48 * 2 * np.pi - np.pi; da = np.abs((ang - a + np.pi) % (2 * np.pi) - np.pi); r = rad[da < 0.12].max() if np.any(da < 0.12) else rad.max(); dv = np.array([np.sin(a), 0, np.cos(a)])
        for h, ring in ((-0.017, rings[0]), (0.017, rings[1])): ring.append(np.array([c0[0], ybelt + h, c0[2]]) + dv * (r + 0.019))
    loft(rings, 'pants', lambda k, j: (150, 120, 62) if abs(j - 24) <= 1 else BELT, closeEnds=False)
    # ---------- collar: stand + turned-down leaf round the neck, open at the front (polo)
    up = J['head'] - J['neck']; up /= np.linalg.norm(up); cN = J['neck'] + up * 0.004
    nv = np.array([V[v] for v in bv if dom[v] in ('neck', 'spine01', 'clavicle.L', 'clavicle.R') and abs(np.dot(V[v] - cN, up)) < 0.012])
    rel = nv - cN; rel -= np.outer(rel @ up, up); ex = np.array([1.0, 0, 0]); ez = np.cross(ex, up); ez /= np.linalg.norm(ez); ang = np.arctan2(rel @ ex, rel @ ez); rr = np.linalg.norm(rel, axis=1)
    nn = (np.abs(rel @ ex) < 0.09) & (rr < 0.09); RX = np.percentile(np.abs(rel[nn] @ ex), 85); RZF = np.percentile(np.clip(rel[nn] @ ez, 0, None), 92); RZB = np.percentile(np.clip(-(rel[nn] @ ez), 0, None), 92)
    rows = []
    for k in range(-15, 16):
        a = k / 15 * (np.pi - 0.42); r = 1 / np.sqrt((np.sin(a) / RX) ** 2 + (np.cos(a) / (RZF if np.cos(a) > 0 else RZB)) ** 2) + 0.008
        dv = ex * np.sin(a) + ez * np.cos(a); front = np.cos(a); hgt = 0.032 - 0.012 * max(0, front) ** 2
        b0 = cN + dv * r; rows.append([b0 - up * 0.006, b0 + up * hgt + dv * 0.003, b0 + up * (hgt - 0.003) + dv * 0.014, b0 + up * (hgt * 0.35) + dv * 0.026])
    rows = rows[15:] + rows[:15]  # start at the back so the opening sits at the front
    idx = [[addn(p, WHITE) for p in r] for r in rows]
    for k in range(len(idx) - 1):
        if k == 14: continue  # the front opening
        for q in range(3): a, b, c, d = idx[k][q], idx[k + 1][q], idx[k + 1][q + 1], idx[k][q + 1]; tri('shirt', a, b, c); tri('shirt', a, c, d)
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
