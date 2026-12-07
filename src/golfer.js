// Lone Star Links — the golfer: a low-poly figure posed by a small rig every frame.
// Arms and club swing about an axis through the shoulders (the swing plane), the torso and hips turn about the spine,
// elbows and knees are solved with two-bone IK so the hands stay on the grip and the feet stay planted.
// u = swing progress: 0 address, 0.5 top of backswing (driven live by the thumb), 0.62 impact, 1 finish.
// A painted sprite sheet (art/golfer.webp + golfer.json {frames, cols, rows, impact}) replaces the figure when present.
import * as THREE from './three.module.min.js';

const KEYS = [ // u, arms angle, wrist hinge, shoulder turn, hip turn, weight shift, rise
  [0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.0],
  [0.22, -0.85, -0.35, 0.55, 0.22, -0.03, 0.0],
  [0.40, -1.75, -1.25, 1.15, 0.45, -0.05, 0.0],
  [0.50, -2.30, -1.70, 1.45, 0.62, -0.06, 0.02],
  [0.56, -1.45, -1.60, 0.95, 0.15, 0.02, 0.0],
  [0.62, 0.02, 0.00, -0.30, -0.55, 0.07, 0.0],
  [0.72, 1.30, 0.30, -0.95, -0.95, 0.10, 0.15],
  [0.86, 2.30, 1.10, -1.45, -1.20, 0.12, 0.5],
  [1.00, 2.75, 1.55, -1.65, -1.30, 0.13, 0.8]
];
const PUTT = [[0, 0, 0, 0, 0, 0, 0], [0.5, -0.32, 0, 0.12, 0, 0, 0], [0.62, 0.02, 0, 0, 0, 0, 0], [1, 0.42, 0, -0.14, 0, 0, 0]];
function sample(K, u) {
  if (u <= K[0][0]) return K[0].slice(1); for (let i = 0; i < K.length - 1; i++) { const a = K[i], b = K[i + 1]; if (u <= b[0]) { let t = (u - a[0]) / (b[0] - a[0]); t = t * t * (3 - 2 * t); return a.slice(1).map((v, k) => v + (b[k + 1] - v) * t); } }
  return K[K.length - 1].slice(1);
}
function ik(a, c, l1, l2, pole) { // two-bone IK: root a, target c, returns the middle joint
  const d = c.clone().sub(a), L = Math.min(d.length(), l1 + l2 - 1e-4), dir = d.normalize();
  const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const side = pole.clone().sub(a); side.addScaledVector(dir, -side.dot(dir)).normalize();
  return a.clone().addScaledVector(dir, x).addScaledVector(side, h);
}

export class Golfer {
  constructor(T) {
    this.group = new THREE.Group(); this.u = 0; this.putt = false; this.club = '7I'; this.len = 0.95; this.look = 0;
    const L = (c, r) => new THREE.MeshStandardMaterial({ color: c, roughness: r == null ? 0.85 : r, metalness: 0 });
    this.mShirt = L(0xffffff, 0.9); this.mPants = L(0xb3a27c, 0.92); this.mSkin = L(0xb97a55, 0.6); this.mShoe = L(0xf3f0ea, 0.5); this.mCap = L(0x1d2733); this.mGlove = L(0xf8f8f8, 0.7); this.mHair = L(0x3b2a1d, 0.7); this.mTrim = L(0x1d2733, 0.8);
    this.mShaft = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.8, roughness: 0.3 }); this.mHead = new THREE.MeshStandardMaterial({ color: 0x22252a, metalness: 0.6, roughness: 0.35 });
    // limbs: unit cylinders (base at 0, top at 1) stretched between joints, with spheres at the joints
    const cyl = (r0, r1, m) => { const g = new THREE.CylinderGeometry(r1, r0, 1, 14, 1); g.translate(0, 0.5, 0); const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; this.group.add(mesh); return mesh; };
    const ball = (r, m) => { const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), m); mesh.castShadow = true; this.group.add(mesh); return mesh; };
    const lathe = (pts, m) => { const g = new THREE.LatheGeometry(pts.map(q => new THREE.Vector2(q[0], q[1])), 20); const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; this.group.add(mesh); return mesh; };
    this.parts = {
      torso: lathe([[0.02, -0.02], [0.135, 0], [0.15, 0.1], [0.172, 0.27], [0.178, 0.38], [0.15, 0.47], [0.08, 0.52], [0.04, 0.53]], this.mShirt),
      pelvis: lathe([[0.02, -0.13], [0.11, -0.12], [0.15, -0.04], [0.145, 0.06], [0.135, 0.1], [0.02, 0.11]], this.mPants),
      belt: lathe([[0.139, 0.045], [0.141, 0.075]], L(0x2a1d14)),
      uArmL: cyl(0.05, 0.043, this.mSkin), uArmR: cyl(0.05, 0.043, this.mSkin), fArmL: cyl(0.042, 0.033, this.mSkin), fArmR: cyl(0.042, 0.033, this.mSkin),
      slvL: cyl(0.066, 0.06, this.mShirt), slvR: cyl(0.066, 0.06, this.mShirt), bandL: cyl(0.0615, 0.0615, this.mTrim), bandR: cyl(0.0615, 0.0615, this.mTrim),
      thighL: cyl(0.088, 0.066, this.mPants), thighR: cyl(0.088, 0.066, this.mPants), shinL: cyl(0.064, 0.048, this.mPants), shinR: cyl(0.064, 0.048, this.mPants), neck: cyl(0.05, 0.045, this.mSkin)
    };
    this.collar = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.02, 8, 18), this.mShirt); this.collar.castShadow = true; this.group.add(this.collar);
    this.joints = { shL: ball(0.072, this.mShirt), shR: ball(0.072, this.mShirt), elL: ball(0.044, this.mSkin), elR: ball(0.044, this.mSkin), knL: ball(0.068, this.mPants), knR: ball(0.068, this.mPants), hpL: ball(0.09, this.mPants), hpR: ball(0.09, this.mPants) };
    const add = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = true; this.group.add(o); return o; };
    this.head = new THREE.Group(); this.group.add(this.head);
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), this.mSkin); hd.scale.set(0.92, 1.08, 1); hd.castShadow = true; this.head.add(hd);
    [-1, 1].forEach(sd => { const ear = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), this.mSkin); ear.scale.set(0.5, 1, 0.8); ear.position.set(sd * 0.095, -0.005, -0.005); this.head.add(ear); });
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), this.mSkin); nose.scale.set(0.8, 1, 1.2); nose.position.set(0, -0.015, 0.1); this.head.add(nose);
    const back = new THREE.Mesh(new THREE.SphereGeometry(0.104, 14, 10, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.4), this.mHair); back.rotation.x = 0.5; back.position.set(0, -0.005, -0.012); this.head.add(back);
    const capTop = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), this.mCap); capTop.position.y = 0.025; capTop.castShadow = true; this.head.add(capTop);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.012, 16, 1, false, -Math.PI / 2, Math.PI), this.mCap); brim.scale.set(1, 1, 1.4); brim.position.set(0, 0.03, 0); brim.rotation.y = Math.PI / 2; this.head.add(brim); this.brim = brim;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.108, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 4), this.mHair); hair.position.y = 0.01; this.head.add(hair);
    const shoeG = new THREE.SphereGeometry(0.075, 14, 8); shoeG.scale(0.8, 0.55, 1.75); shoeG.translate(0, 0.0, 0.05); this.shoeL = add(shoeG, this.mShoe); this.shoeR = add(shoeG, this.mShoe); const soleG = new THREE.BoxGeometry(0.1, 0.022, 0.27); soleG.translate(0, -0.035, 0.05); [this.shoeL, this.shoeR].forEach(sh => sh.add(new THREE.Mesh(soleG, L(0x2a2420))));
    const hG = new THREE.SphereGeometry(0.044, 12, 9); hG.scale(0.85, 1.25, 1); this.handL = add(hG, this.mGlove); this.handR = add(hG, this.mSkin);
    this.shaft = add(new THREE.CylinderGeometry(0.0085, 0.006, 1, 8), this.mShaft); this.grip = add(new THREE.CylinderGeometry(0.014, 0.012, 0.26, 8), L(0x111111));
    this.clubHead = new THREE.Group(); this.group.add(this.clubHead);
    this.heads = {
      wood: new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), this.mHead), iron: new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.05, 0.016), new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 0.9, roughness: 0.25 })),
      putter: new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.03), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.3 }))
    };
    this.heads.wood.scale.set(1.25, 0.6, 1); Object.values(this.heads).forEach(h => { h.castShadow = true; this.clubHead.add(h); });
    this.sprite = null;
    this.pose();
  }
  setColor(c) { this.mShirt.color.set(c); const k = new THREE.Color(c); const lum = k.r * 0.3 + k.g * 0.59 + k.b * 0.11; const acc = lum > 0.75 ? 0x1d2733 : 0xf4f2ec; this.mCap.color.set(acc); this.mTrim.color.set(acc); }
  setClub(id) { this.club = id; const C = window.Golf.CLUB[id]; this.len = C ? C.len : 0.95; this.putt = id === 'PT'; this.heads.wood.visible = /DR|3W|5W/.test(id); this.heads.iron.visible = !this.heads.wood.visible && !this.putt; this.heads.putter.visible = this.putt; }
  // place at the ball (three coords) facing the aim (engine heading)
  place(pos, aim) { this.group.position.copy(pos); this.group.rotation.y = Math.PI - aim; }
  limb(m, a, b) { const d = b.clone().sub(a), L = d.length(); m.position.copy(a); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); m.scale.set(1, Math.max(0.01, L), 1); }
  pose() {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const p = this.putt, k = sample(p ? PUTT : KEYS, this.u), th = k[0], hg = k[1], sh = k[2], hp = k[3], wz = k[4], rise = k[5];
    const reach = p ? 0 : (this.len - 0.95) * 0.55; // longer clubs stand farther from the ball
    const bend = p ? 1.25 : 1;
    // lower body
    const pel = V(0.9 + reach, (p ? 0.9 : 0.93) + rise * 0.04, wz);
    const footL = V(0.8 + reach, 0.04, 0.22 + (p ? -0.05 : 0)), footR = V(0.8 + reach, 0.04, -0.22 - (p ? -0.05 : 0));
    const hipAx = V(0, 1, 0), hipL = V(0, 0, 0.11).applyAxisAngle(hipAx, hp).add(pel), hipR = V(0, 0, -0.11).applyAxisAngle(hipAx, hp).add(pel);
    // spine: tilted toward the ball, straightens in the finish
    const tilt = (p ? 0.68 : 0.58) * (1 - rise * 0.6), spineDir = V(-Math.sin(tilt), Math.cos(tilt), 0).normalize();
    const chest = pel.clone().addScaledVector(spineDir, 0.53);
    const shL = V(0, -0.03, 0.2).applyAxisAngle(spineDir, sh).add(chest), shR = V(0, -0.03, -0.2).applyAxisAngle(spineDir, sh).add(chest);
    // swing plane: arms + club rotate about n through the shoulder centre
    const C = V(0.6 + reach, 1.38, 0), ball = V(0, 0, 0), toBall = ball.clone().sub(C), n = toBall.clone().cross(V(0, 0, 1)).normalize();
    const hands0 = p ? V(0.38, 0.82 * bend * 0.86, 0.02) : V(0.4 + reach * 0.6, 0.8, 0.05);
    const hands = hands0.clone().sub(C).applyAxisAngle(n, th).add(C);
    const clubDir = ball.clone().sub(hands0).normalize().applyAxisAngle(n, th + hg);
    const clubLen = hands0.distanceTo(ball);
    const headPos = hands.clone().addScaledVector(clubDir, clubLen);
    const gripL = hands.clone().addScaledVector(clubDir, -0.03), gripR = hands.clone().addScaledVector(clubDir, 0.07);
    // arms: IK from each shoulder to its hand, elbows pointing down/out
    const pole = chest.clone().add(V(0.2, -0.8, 0));
    const elL = ik(shL, gripL, 0.29, 0.27, pole.clone().add(V(0, 0, 0.4))), elR = ik(shR, gripR, 0.29, 0.27, pole.clone().add(V(0, 0, -0.4)));
    const P = this.parts;
    this.limb(P.uArmL, shL, elL); this.limb(P.fArmL, elL, gripL); this.limb(P.uArmR, shR, elR); this.limb(P.fArmR, elR, gripR);
    this.limb(P.slvL, shL, shL.clone().lerp(elL, 0.5)); this.limb(P.slvR, shR, shR.clone().lerp(elR, 0.5)); this.limb(P.bandL, shL.clone().lerp(elL, 0.46), shL.clone().lerp(elL, 0.51)); this.limb(P.bandR, shR.clone().lerp(elR, 0.46), shR.clone().lerp(elR, 0.51));
    const J = this.joints; J.shL.position.copy(shL); J.shR.position.copy(shR); J.elL.position.copy(elL); J.elR.position.copy(elR);
    this.handL.position.copy(gripL); this.handR.position.copy(gripR);
    // legs: knees flexed forward, trail heel up in the finish
    const rh = Math.max(0, (this.u - 0.66) / 0.34) * (p ? 0 : 1);
    const fR = footR.clone().add(V(-0.02 * rh, 0.08 * rh, 0.06 * rh));
    const kneePole = V(-1, 0.5, 0);
    const knL = ik(hipL, footL, 0.45, 0.45, pel.clone().add(kneePole).add(V(0, 0, 0.1))), knR = ik(hipR, fR, 0.45, 0.45, pel.clone().add(kneePole).add(V(0, 0, -0.1)));
    this.limb(P.thighL, hipL, knL); this.limb(P.shinL, knL, footL.clone().add(V(0, 0.04, 0))); this.limb(P.thighR, hipR, knR); this.limb(P.shinR, knR, fR.clone().add(V(0, 0.04, 0)));
    J.knL.position.copy(knL); J.knR.position.copy(knR); J.hpL.position.copy(hipL); J.hpR.position.copy(hipR);
    this.shoeL.position.copy(footL).add(V(-0.05, 0, 0)); this.shoeR.position.copy(fR).add(V(-0.05, 0, 0)); this.shoeL.rotation.set(0, Math.PI / 2 + 0.25, 0); this.shoeR.rotation.set(0, Math.PI / 2 - 0.25 + rh * 0.5, rh * 0.9);
    // trunk
    const qs = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), spineDir);
    P.pelvis.position.copy(pel); P.pelvis.quaternion.copy(qs).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), hp)); P.pelvis.scale.set(0.78, 1, 1);
    P.belt.position.copy(pel); P.belt.quaternion.copy(P.pelvis.quaternion); P.belt.scale.set(0.8, 1, 1.02);
    P.torso.position.copy(pel).addScaledVector(spineDir, 0.08); P.torso.quaternion.copy(qs).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), sh)); P.torso.scale.set(0.7, 1, 1.05);
    this.collar.position.copy(chest).addScaledVector(spineDir, 0.01); this.collar.quaternion.setFromUnitVectors(V(0, 0, 1), spineDir);
    const neckTop = chest.clone().addScaledVector(spineDir, 0.14).add(V(-0.03, 0.02, 0));
    this.limb(P.neck, chest.clone().addScaledVector(spineDir, 0.0), neckTop);
    this.head.position.copy(neckTop).add(V(-0.04, 0.09, 0));
    // eyes on the ball until after impact, then follow it down the line
    const look = Math.max(0, Math.min(1, (this.u - 0.66) / 0.2)) * (p ? 0.4 : 1);
    this.head.rotation.set(0, 0, 0); this.head.rotateY(-Math.PI / 2 + look * 1.25 + this.look); this.head.rotateX(0.55 * (1 - look * 0.6));
    // club
    const sd = headPos.clone().sub(hands); this.shaft.position.copy(hands).addScaledVector(sd, 0.5); this.shaft.quaternion.setFromUnitVectors(V(0, 1, 0), sd.clone().normalize()); this.shaft.scale.set(1, sd.length(), 1);
    this.grip.position.copy(hands).addScaledVector(clubDir, 0.06); this.grip.quaternion.copy(this.shaft.quaternion);
    this.clubHead.position.copy(headPos); this.clubHead.quaternion.copy(this.shaft.quaternion);
    this.headWorldLocal = headPos;
  }
  // painted sprite sheet swap: frames left-to-right, top-to-bottom covering u = 0..1 (address .. finish), seen from behind
  useSheet(img, sheet) {
    const T = new THREE.Texture(img); T.colorSpace = THREE.SRGBColorSpace; T.needsUpdate = true;
    const cols = sheet.cols || 8, rows = sheet.rows || 1; T.repeat.set(1 / cols, 1 / rows);
    const h = sheet.height || 1.95, w = h * (img.width / cols) / (img.height / rows);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: T, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }));
    m.geometry.translate((sheet.anchorX || 0) * w, h / 2, 0); this.group.children.forEach(c => { c.visible = false; }); this.group.add(m);
    this.sheet = { m, T, cols, rows, n: sheet.frames || cols * rows, x: sheet.offsetX != null ? sheet.offsetX : 0.75 };
    m.position.set(this.sheet.x, 0, 0); this.pose();
  }
  set(u) { this.u = u; if (this.sheet) { const S = this.sheet, f = Math.min(S.n - 1, Math.round(u * (S.n - 1))); S.T.offset.set((f % S.cols) / S.cols, 1 - (Math.floor(f / S.cols) + 1) / S.rows); return; } this.pose(); }
}
