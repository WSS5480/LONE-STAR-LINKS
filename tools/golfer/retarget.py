# CMU mocap (subject 64, golf) -> the 28-bone MakeHuman golfer. Direction/frame-aligned global retarget, feet planted by leg IK,
# then converted to the game's golfer space: ball at the origin, golfer at +X facing -X, target down +Z, ground y = 0.
import numpy as np, os
from scipy.spatial.transform import Rotation as Rot, Slerp
import bvh

CMU = os.environ.get('CMU', '/home/claude/assets/cmu/data/064')

def frame_from(x, y):  # orthonormal frame (columns) with first axis x and second axis close to y
    x = x / np.linalg.norm(x); y = y - x * np.dot(x, y); y /= np.linalg.norm(y); z = np.cross(x, y); return np.stack([x, y, z], 1)
def minrot(a, b):  # smallest rotation taking direction a to b (matrix)
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = np.dot(a, b)
    if c < -0.9999: ax = np.cross(a, [1, 0, 0]); ax = ax if np.linalg.norm(ax) > 1e-3 else np.cross(a, [0, 1, 0]); return Rot.from_rotvec(ax / np.linalg.norm(ax) * np.pi).as_matrix()
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3) + vx + vx @ vx / (1 + c)
def slerp(Ra, Rb, t):
    q = Rot.from_matrix(np.stack([Ra, Rb])); return Slerp([0, 1], q)([t]).as_matrix()[0]

class Retarget:
    def __init__(self, G):  # G: build_golfer output (J rest joints, RB hierarchy, extra rest refs)
        self.G = G; self.J = G['J']; self.RB = G['RB']; self.names = [b[0] for b in self.RB]; self.ix = {n: i for i, n in enumerate(self.names)}
        self.parent = [self.ix[p] if p else -1 for _, p in self.RB]

    def run(self, clip, f0=None, f1=None):
        J = self.J; joints, data, ft = bvh.load(os.path.join(CMU, clip + '.bvh')); P, R = bvh.fk(joints, data); sn = [j['name'] for j in joints]; si = {n: i for i, n in enumerate(sn)}
        rp = bvh.rest(joints); S = lambda n: rp[si[n]]
        nf = len(data); f0 = f0 or 0; f1 = f1 or nf; P = P[f0:f1]; R = R[f0:f1]; nf = len(P)
        A = {}
        for s, side in (('L', 'Left'), ('R', 'Right')):
            A['clavicle.' + s] = minrot(J['upperarm.' + s] - J['clavicle.' + s], S(side + 'Arm') - S(side + 'Shoulder'))
            A['upperarm.' + s] = minrot(J['lowerarm.' + s] - J['upperarm.' + s], S(side + 'ForeArm') - S(side + 'Arm'))
            A['lowerarm.' + s] = minrot(J['hand.' + s] - J['lowerarm.' + s], S(side + 'Hand') - S(side + 'ForeArm'))
            th = 'LThumb' if s == 'L' else 'RThumb'
            Ft = frame_from(self.G['handDir'][s], self.G['thumbDir'][s]); Fs = frame_from(S(side + 'HandIndex1') - S(side + 'Hand'), S(th + '_end') - S(side + 'Hand'))
            A['hand.' + s] = Fs @ Ft.T
            A['upperleg.' + s] = minrot(J['lowerleg.' + s] - J['upperleg.' + s], S(side + 'Leg') - S(side + 'UpLeg'))
            A['lowerleg.' + s] = minrot(J['foot.' + s] - J['lowerleg.' + s], S(side + 'Foot') - S(side + 'Leg'))
            A['foot.' + s] = frame_from(S(side + 'ToeBase') - S(side + 'Foot'), [0, 1, 0]) @ frame_from(J['toe.' + s] - J['foot.' + s], [0, 1, 0]).T
            A['toe.' + s] = np.eye(3)
        # torso: align the whole MakeHuman spine chain (natural S-curve, slight forward lean at rest) to the source chain, keeping left/right
        At = frame_from(J['neck'] - J['root'], J['upperleg.L'] - J['upperleg.R']); As = frame_from(S('Neck') - S('Hips'), S('LeftUpLeg') - S('RightUpLeg')); Atorso = As @ At.T
        Ah = frame_from(J['head'] - J['neck'], J['clavicle.L'] - J['clavicle.R']); Ahs = frame_from(S('Head') - S('Neck'), S('LeftArm') - S('RightArm')); Ahead = Ahs @ Ah.T
        Q = np.zeros((nf, len(self.names), 3, 3))
        for f in range(nf):
            g = lambda n: R[f, si[n]]
            q = {'root': g('Hips'), 'spine05': slerp(g('Hips'), g('LowerBack'), 0.5), 'spine04': g('LowerBack'), 'spine03': slerp(g('LowerBack'), g('Spine'), 0.5),
                 'spine02': g('Spine'), 'spine01': g('Spine1'), 'neck': slerp(g('Neck'), g('Neck1'), 0.5), 'head': g('Head')}
            for s, side in (('L', 'Left'), ('R', 'Right')):
                q['clavicle.' + s] = g(side + 'Shoulder') @ A['clavicle.' + s]; q['upperarm.' + s] = g(side + 'Arm') @ A['upperarm.' + s]
                q['lowerarm.' + s] = g(side + 'ForeArm') @ A['lowerarm.' + s]; q['hand.' + s] = g(side + 'Hand') @ A['hand.' + s]
                q['twist.' + s] = slerp(q['lowerarm.' + s], q['hand.' + s], 0.5)
                q['upperleg.' + s] = g(side + 'UpLeg') @ A['upperleg.' + s]; q['lowerleg.' + s] = g(side + 'Leg') @ A['lowerleg.' + s]
                q['foot.' + s] = g(side + 'Foot') @ A['foot.' + s]; q['toe.' + s] = g(side + 'ToeBase') @ A['foot.' + s]
            for n in ('root', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01'): q[n] = q[n] @ Atorso
            for s_ in 'LR':  # CMU shoulder joints are noisy (shrugs): keep 30% of their motion relative to the chest
                q['clavicle.' + s_] = q['spine01'] @ slerp(np.eye(3), q['spine01'].T @ q['clavicle.' + s_], 0.3)
            q['neck'] = q['neck'] @ Ahead; q['head'] = q['head'] @ Ahead
            for n, m in q.items(): Q[f, self.ix[n]] = m
        # root translation scaled by leg length
        lt = np.linalg.norm(J['upperleg.L'] - J['lowerleg.L']) + np.linalg.norm(J['lowerleg.L'] - J['foot.L'])
        ls = np.linalg.norm(S('LeftUpLeg') - S('LeftLeg')) + np.linalg.norm(S('LeftLeg') - S('LeftFoot'))
        sc = lt / ls; root = P[:, si['Hips']] * sc
        srcAnk = {s: P[:, si[side + 'Foot']] * sc for s, side in (('L', 'Left'), ('R', 'Right'))}
        # golfer space: rotate 180 deg about Y (source faces +X with the target down -Z)
        Ry = np.diag([-1, 1, -1.0]); Q = np.einsum('ij,fbjk->fbik', Ry, Q); root = root @ Ry.T; srcAnk = {k: v @ Ry.T for k, v in srcAnk.items()}
        self.ft = ft; self.Q = Q; self.root = root; self.srcAnk = srcAnk; self.P = P; self.si = si; self.sc = sc
        return self

    def posture(self, fAddr, fImp, fFin, tilt=0.17, drop=0.05):
        """more forward bend from the hips (rotate the upper body about the lateral axis at the root) and a lower root (knees, by plant_feet)"""
        nf = len(self.Q); up = [self.ix[n] for n in self.names if not n.split('.')[0] in ('upperleg', 'lowerleg', 'foot', 'toe')]
        for f in range(nf):
            k = 1.0 if f <= fImp else max(0.0, 1 - (f - fImp) / max(1, fFin - fImp)) ** 1.5 * 0.6 + 0.4 * max(0.0, 1 - (f - fImp) / max(1, fFin - fImp))
            Rz = Rot.from_rotvec([0, 0, tilt * k]).as_matrix()
            for b in up: self.Q[f, b] = Rz @ self.Q[f, b]
            self.root[f, 1] -= drop * k
        return self

    def fk(self, Q=None, root=None):
        Q = self.Q if Q is None else Q; root = self.root if root is None else root; J = self.J; nf = len(Q); W = np.zeros((nf, len(self.names), 3))
        for b, n in enumerate(self.names):
            p = self.parent[b]
            if p < 0: W[:, b] = root
            else: W[:, b] = W[:, p] + np.einsum('fij,j->fi', Q[:, p], J[n] - J[self.names[p]])
        return W

    def plant_feet(self, fAddr):
        """two-bone leg IK: each ankle stays where it is at address, plus the source ankle's own motion (heel lift, toe pivot)"""
        W = self.fk(); J = self.J
        for s in 'LR':
            u, l, f = self.ix['upperleg.' + s], self.ix['lowerleg.' + s], self.ix['foot.' + s]
            l1 = np.linalg.norm(J['lowerleg.' + s] - J['upperleg.' + s]); l2 = np.linalg.norm(J['foot.' + s] - J['lowerleg.' + s])
            base = W[fAddr, f].copy(); srcA = self.srcAnk[s]
            for fr in range(len(self.Q)):
                tgt = base + (srcA[fr] - srcA[fAddr]); H = W[fr, u]; K = W[fr, l]
                d = tgt - H; dl = np.linalg.norm(d); dl = min(dl, (l1 + l2) * 0.999); dn = d / np.linalg.norm(d)
                a = (l1 * l1 + dl * dl - l2 * l2) / (2 * l1 * dl); a = np.clip(a, -1, 1)
                pole = K - H; pole -= dn * np.dot(pole, dn); pole /= (np.linalg.norm(pole) + 1e-9)
                K2 = H + dn * l1 * a + pole * l1 * np.sqrt(1 - a * a); A2 = H + dn * dl
                Qu = self.Q[fr, u]; Ql = self.Q[fr, l]; Qf = self.Q[fr, f].copy(); Qt = self.Q[fr, self.ix['toe.' + s]].copy()
                Qu2 = minrot(K - H, K2 - H) @ Qu
                Kc = H + Qu2 @ (J['lowerleg.' + s] - J['upperleg.' + s]); Acur = Kc + (Qu2 @ np.linalg.inv(Qu) @ Ql) @ (J['foot.' + s] - J['lowerleg.' + s])
                Ql2 = minrot(Acur - Kc, A2 - Kc) @ Qu2 @ np.linalg.inv(Qu) @ Ql
                self.Q[fr, u] = Qu2; self.Q[fr, l] = Ql2; self.Q[fr, f] = Qf; self.Q[fr, self.ix['toe.' + s]] = Qt
        return self

def arm_ik(rt, fr, s, tgt, W):
    """two-bone arm IK at frame fr: hand joint of side s to tgt, elbow keeps its bend plane"""
    J = rt.J; u, l, h = rt.ix['upperarm.' + s], rt.ix['lowerarm.' + s], rt.ix['hand.' + s]
    l1 = np.linalg.norm(J['lowerarm.' + s] - J['upperarm.' + s]); l2 = np.linalg.norm(J['hand.' + s] - J['lowerarm.' + s])
    S_ = W[fr, u]; E = W[fr, l]; d = tgt - S_; dl = min(np.linalg.norm(d), (l1 + l2) * 0.999); dn = d / np.linalg.norm(d)
    a = np.clip((l1 * l1 + dl * dl - l2 * l2) / (2 * l1 * dl), -1, 1); pole = E - S_; pole -= dn * np.dot(pole, dn); pole /= (np.linalg.norm(pole) + 1e-9)
    E2 = S_ + dn * l1 * a + pole * l1 * np.sqrt(1 - a * a); H2 = S_ + dn * dl
    Qu, Ql, Qh = rt.Q[fr, u], rt.Q[fr, l], rt.Q[fr, h].copy(); Qu2 = minrot(E - S_, E2 - S_) @ Qu
    Ec = S_ + Qu2 @ (J['lowerarm.' + s] - J['upperarm.' + s]); Hc = Ec + (Qu2 @ np.linalg.inv(Qu) @ Ql) @ (J['hand.' + s] - J['lowerarm.' + s])
    Ql2 = minrot(Hc - Ec, H2 - Ec) @ Qu2 @ np.linalg.inv(Qu) @ Ql
    rt.Q[fr, u] = Qu2; rt.Q[fr, l] = Ql2; rt.Q[fr, h] = Qh; rt.Q[fr, rt.ix['twist.' + s]] = slerp(Ql2, Qh, 0.5)
