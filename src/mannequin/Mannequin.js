import * as THREE from 'three';
import { LoftProfile, ellipseFromCirc, ellipseCirc } from '../geo/loft.js';
import { clamp } from '../geo/pchip.js';

const D2R = Math.PI / 180;

export const BONES = [
  // id, parent, label
  ['pelvis', null, 'Pelvis'],
  ['spine', 'pelvis', 'Torso'],
  ['neck', 'spine', 'Neck'],
  ['head', 'neck', 'Head'],
  ['shoulder.L', 'spine', 'Upper arm L'],
  ['elbow.L', 'shoulder.L', 'Forearm L'],
  ['wrist.L', 'elbow.L', 'Hand L'],
  ['shoulder.R', 'spine', 'Upper arm R'],
  ['elbow.R', 'shoulder.R', 'Forearm R'],
  ['wrist.R', 'elbow.R', 'Hand R'],
  ['hip.L', 'pelvis', 'Thigh L'],
  ['knee.L', 'hip.L', 'Shin L'],
  ['ankle.L', 'knee.L', 'Foot L'],
  ['hip.R', 'pelvis', 'Thigh R'],
  ['knee.R', 'hip.R', 'Shin R'],
  ['ankle.R', 'knee.R', 'Foot R'],
];
export const BONE_LABEL = Object.fromEntries(BONES.map(b => [b[0], b[2]]));
export const mirrorBoneId = (id) => id.endsWith('.L') ? id.slice(0, -1) + 'R' : id.endsWith('.R') ? id.slice(0, -1) + 'L' : id;

/** Circumference of a superellipse (numeric). */
function superCirc(a, b, n, seg = 96) {
  let L = 0, px = a, pz = 0;
  for (let i = 1; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), e = 2 / n;
    const x = a * Math.sign(c) * Math.abs(c) ** e, z = b * Math.sign(s) * Math.abs(s) ** e;
    L += Math.hypot(x - px, z - pz); px = x; pz = z;
  }
  return L;
}
function widthForCirc(C, b, n) {
  let lo = 0.2 * b, hi = 6 * b;
  for (let i = 0; i < 50; i++) { const a = (lo + hi) / 2; if (superCirc(a, b, n) > C) hi = a; else lo = a; }
  return (lo + hi) / 2;
}

export class Mannequin {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'mannequin-root';
    this.bones = {};
    for (const [id, parent] of BONES) {
      const g = new THREE.Group();
      g.name = `bone:${id}`;
      g.userData.boneId = id;
      g.rotation.order = (id.startsWith('shoulder') || id.startsWith('hip')) ? 'ZXY' : 'XYZ';
      const body = new THREE.Group();
      body.name = 'body';
      g.add(body);
      g.userData.body = body;
      this.bones[id] = g;
      (parent ? this.bones[parent] : this.root).add(g);
    }
    this.material = new THREE.MeshStandardMaterial({ color: 0xa4adb8, roughness: 0.78, metalness: 0.0, transparent: false });
    this.parts = [];
    this.pivots = {};
    this.guideGroup = new THREE.Group();
    this.root.add(this.guideGroup);
    this.pose = null;
  }

  build(m) {
    this.m = { ...m };
    const H = m.height, SH = m.shoulderHeight, WH = m.waistHeight, CH = m.inseam, KH = m.kneeHeight, AH = m.ankleHeight;
    const HL = m.headLength;
    const chinY = H - HL;
    const neckLen = Math.max(30, chinY - SH);
    const shTop = Math.min(SH, chinY - 30);
    const d = {}; // derived dimensions, shared with guides and blanks
    this.d = d;
    d.H = H; d.SH = shTop; d.WH = WH; d.CH = CH; d.KH = KH; d.AH = AH; d.chinY = chinY; d.HL = HL;

    // ---- torso cross-sections ---------------------------------------------------------
    const hip = ellipseFromCirc(m.hipCirc, 1.42);
    const waist = ellipseFromCirc(m.waistCirc, 1.32);
    const chestB = m.chestDepth / 2;
    const chestN = 2.35;
    const chestA = widthForCirc(m.chestCirc, chestB, chestN);
    const neckR = m.neckCirc / (2 * Math.PI);
    const bicepR = m.bicepCirc / (2 * Math.PI);
    const thighR = m.thighCirc / (2 * Math.PI);
    const hipY = CH + 0.4 * (WH - CH);
    const chestY = shTop - 0.095 * H;
    const armpitY = shTop - 0.062 * H;
    const shX = Math.max(chestA * 0.85, m.shoulderWidth / 2 - bicepR * 0.95);
    const shY = shTop - bicepR * 0.85;
    Object.assign(d, { hip, waist, chestA, chestB, chestN, neckR, bicepR, thighR, hipY, chestY, armpitY, shX, shY });

    const hipJointY = CH + 0.055 * H;
    const hipX = Math.max(thighR * 0.97, hip.a * 0.45);
    d.hipJointY = hipJointY; d.hipX = hipX;

    // ---- pivots (world, rest pose) ---------------------------------------------------
    const upperLen = Math.max(120, m.upperArmLength - 0.85 * bicepR);
    const elbowY = shY - upperLen;
    const wristY = elbowY - m.forearmLength;
    d.elbowY = elbowY; d.wristY = wristY; d.upperLen = upperLen;
    const P = {
      pelvis: [0, hipJointY, 0],
      spine: [0, WH, -waist.b * 0.25],
      neck: [0, shTop + 0.008 * H, -neckR * 0.25],
      head: [0, chinY + 0.22 * HL, -neckR * 0.1],
      'shoulder.L': [shX, shY, -chestB * 0.12], 'shoulder.R': [-shX, shY, -chestB * 0.12],
      'elbow.L': [shX, elbowY, -chestB * 0.12], 'elbow.R': [-shX, elbowY, -chestB * 0.12],
      'wrist.L': [shX, wristY, -chestB * 0.12], 'wrist.R': [-shX, wristY, -chestB * 0.12],
      'hip.L': [hipX, hipJointY, 0], 'hip.R': [-hipX, hipJointY, 0],
      'knee.L': [hipX, KH, 0], 'knee.R': [-hipX, KH, 0],
      'ankle.L': [hipX, AH, 0], 'ankle.R': [-hipX, AH, 0],
    };
    this.pivots = Object.fromEntries(Object.entries(P).map(([k, v]) => [k, new THREE.Vector3(...v)]));
    for (const [id, parent] of BONES) {
      const p = this.pivots[id].clone();
      if (parent) p.sub(this.pivots[parent]);
      this.bones[id].position.copy(p);
    }

    // ---- parts -----------------------------------------------------------------------
    for (const part of this.parts) { part.mesh.removeFromParent(); part.mesh.geometry.dispose(); }
    this.parts = [];
    const add = (name, bone, profile, mat = new THREE.Matrix4(), seg = 40) => {
      const geo = profile.buildGeometry(seg);
      const mesh = new THREE.Mesh(geo, this.material);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.name = `body:${name}`;
      mesh.userData.isBody = true;
      mesh.userData.boneId = bone;
      // profile space -> world(rest) is `mat`; mesh lives in bone space
      const local = new THREE.Matrix4().makeTranslation(this.pivots[bone].clone().negate()).multiply(mat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(local);
      this.bones[bone].userData.body.add(mesh);
      const part = { name, bone, profile, mesh, toWorldRest: mat.clone(), toProfile: new THREE.Matrix4() };
      this.parts.push(part);
      return part;
    };

    // Pelvis: crotch -> a little above waist
    add('pelvis', 'pelvis', new LoftProfile([
      { y: CH + 20, a: hip.a * 0.74, b: hip.b * 0.78, z: -hip.b * 0.05 },
      { y: hipY, a: hip.a, b: hip.b, z: -hip.b * 0.12 },
      { y: WH, a: waist.a, b: waist.b, z: 0 },
      { y: WH + 45, a: waist.a * 1.01, b: waist.b * 1.0, z: 0 },
    ], { capStartH: 45, capEndH: 20 }));

    // Chest: below waist (hidden overlap) -> base of neck
    const shA = shX + bicepR * 0.15;
    add('torso', 'spine', new LoftProfile([
      { y: WH - 50, a: waist.a * 0.99, b: waist.b * 0.98 },
      { y: WH, a: waist.a, b: waist.b, z: 0 },
      { y: (WH + chestY) / 2, a: (waist.a + chestA) / 2 * 0.98, b: (waist.b + chestB) / 2, z: chestB * 0.04, n: 2.15 },
      { y: chestY, a: chestA, b: chestB, z: chestB * 0.08, n: chestN },
      { y: armpitY, a: Math.max(chestA * 1.0, shA * 0.82), b: chestB * 0.93, z: chestB * 0.02, n: 2.5 },
      { y: shTop - 0.018 * H, a: shA, b: chestB * 0.7, z: -chestB * 0.12, n: 2.9 },
      { y: shTop + 0.006 * H, a: Math.max(neckR * 2.1, shA * 0.55), b: chestB * 0.5, z: -chestB * 0.2, n: 2.4 },
    ], { capStartH: 30, capEndH: 18 }));

    // Neck
    add('neck', 'neck', new LoftProfile([
      { y: shTop - 0.01 * H, a: neckR * 1.25, b: neckR * 1.15, z: -neckR * 0.35 },
      { y: shTop + neckLen * 0.4, a: neckR, b: neckR * 0.98, z: -neckR * 0.2 },
      { y: chinY + HL * 0.32, a: neckR * 0.97, b: neckR, z: -neckR * 0.15 },
    ], { capStartH: 10, capEndH: 10 }));

    // Head: width/depth ratio ~0.8 (heads are longer than wide)
    const hd = ellipseFromCirc(m.headCirc, 0.8);
    d.headA = hd.a; d.headB = hd.b;
    const hz = neckR * 0.35;
    const headTopRing = chinY + HL * 0.86;
    add('head', 'head', new LoftProfile([
      { y: chinY + 2, a: hd.a * 0.3, b: hd.b * 0.28, z: hz + hd.b * 0.62 },
      { y: chinY + HL * 0.12, a: hd.a * 0.62, b: hd.b * 0.62, z: hz + hd.b * 0.32 },
      { y: chinY + HL * 0.32, a: hd.a * 0.86, b: hd.b * 0.86, z: hz + hd.b * 0.14 },
      { y: chinY + HL * 0.55, a: hd.a * 0.98, b: hd.b * 0.98, z: hz + hd.b * 0.06 },
      { y: chinY + HL * 0.7, a: hd.a, b: hd.b, z: hz + hd.b * 0.03 },
      { y: headTopRing, a: hd.a * 0.9, b: hd.b * 0.93, z: hz },
    ], { capStartH: 8, capEndH: H - headTopRing }), undefined, 48);
    d.headCircY = chinY + HL * 0.7;
    d.headZ = hz;

    // Arms
    const forearmR = m.forearmCirc / (2 * Math.PI);
    const wrist = ellipseFromCirc(m.wristCirc, 1.45); // wider than deep; width runs front-back (palms in)
    const elbowR = (bicepR * 0.8 + forearmR * 0.9) / 2;
    const handLen = m.handLength, handW = m.handWidth;
    d.forearmR = forearmR; d.elbowR = elbowR; d.wrist = wrist;
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1;
      const x = shX * s, z = this.pivots[`shoulder.${side}`].z;
      add(`upperArm.${side}`, `shoulder.${side}`, new LoftProfile([
        { y: elbowY, a: elbowR, b: elbowR, x, z },
        { y: elbowY + upperLen * 0.4, a: bicepR * 0.96, b: bicepR * 1.0, x, z },
        { y: elbowY + upperLen * 0.75, a: bicepR * 1.05, b: bicepR * 1.02, x, z },
        { y: shY, a: bicepR * 1.15, b: bicepR * 1.08, x: x - s * bicepR * 0.05, z },
      ], { capStartH: elbowR * 0.7, capEndH: bicepR * 1.05 }));
      const L = m.forearmLength;
      add(`forearm.${side}`, `elbow.${side}`, new LoftProfile([
        { y: wristY, a: wrist.b, b: wrist.a, x, z },
        { y: wristY + L * 0.4, a: forearmR * 0.78, b: forearmR * 0.88, x, z },
        { y: wristY + L * 0.8, a: forearmR * 0.98, b: forearmR * 1.02, x, z },
        { y: elbowY, a: elbowR, b: elbowR, x, z: z - elbowR * 0.05 },
      ], { capStartH: wrist.b * 0.6, capEndH: elbowR * 0.8 }));
      // hand: a mitten paddle, palm facing the thigh
      const ht = handW * 0.15; // half thickness
      add(`hand.${side}`, `wrist.${side}`, new LoftProfile([
        { y: wristY - handLen * 0.86, a: ht * 0.75, b: handW * 0.4, x: x - s * ht * 0.2, z: z + handW * 0.02 },
        { y: wristY - handLen * 0.55, a: ht * 1.0, b: handW * 0.5, x, z },
        { y: wristY - handLen * 0.25, a: ht * 1.15, b: handW * 0.5, x, z },
        { y: wristY - 10, a: wrist.b * 0.95, b: wrist.a * 0.95, x, z },
      ], { capStartH: handLen * 0.14, capEndH: 10 }));
      // thumb
      const thumbLen = handLen * 0.42, tr = handW * 0.12;
      const thumbM = new THREE.Matrix4().makeTranslation(x - s * ht * 0.3, wristY - handLen * 0.12, z + handW * 0.36)
        .multiply(new THREE.Matrix4().makeRotationX(-28 * D2R))
        .multiply(new THREE.Matrix4().makeRotationZ(s * -8 * D2R));
      add(`thumb.${side}`, `wrist.${side}`, new LoftProfile([
        { y: -thumbLen, a: tr * 0.8, b: tr * 0.85 },
        { y: -thumbLen * 0.4, a: tr, b: tr * 1.05 },
        { y: 0, a: tr * 1.15, b: tr * 1.3 },
      ], { capStartH: tr * 0.8, capEndH: tr }), thumbM, 20);
    }

    // Legs
    const kneeR = m.kneeCirc / (2 * Math.PI), calfR = m.calfCirc / (2 * Math.PI);
    const ankle = ellipseFromCirc(m.ankleCirc, 1.08);
    d.kneeR = kneeR; d.calfR = calfR; d.ankle = ankle;
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1, x = hipX * s;
      const thighLen = hipJointY - KH;
      add(`thigh.${side}`, `hip.${side}`, new LoftProfile([
        { y: KH, a: kneeR * 0.98, b: kneeR * 1.0, x },
        { y: KH + thighLen * 0.35, a: thighR * 0.78, b: thighR * 0.84, x, z: thighR * 0.04 },
        { y: CH - 20, a: thighR * 0.98, b: thighR * 1.02, x, z: 0 },
        { y: hipJointY, a: thighR * 1.0, b: thighR * 1.05, x: x + s * thighR * 0.05, z: -thighR * 0.05 },
      ], { capStartH: kneeR * 0.6, capEndH: thighR * 0.6 }));
      const shinLen = KH - AH;
      add(`shin.${side}`, `knee.${side}`, new LoftProfile([
        { y: AH + ankle.a * 0.3, a: ankle.a, b: ankle.b, x },
        { y: AH + shinLen * 0.3, a: calfR * 0.72, b: calfR * 0.78, x, z: -calfR * 0.06 },
        { y: AH + shinLen * 0.68, a: calfR * 0.97, b: calfR * 1.03, x, z: -calfR * 0.14 },
        { y: KH, a: kneeR * 0.95, b: kneeR * 0.98, x, z: -kneeR * 0.02 },
      ], { capStartH: ankle.a * 0.5, capEndH: kneeR * 0.75 }));
      // foot: profile Y = forward, profile Z = -height
      const FL = m.footLength, FW = m.footWidth;
      const footM = new THREE.Matrix4().makeTranslation(x, 0, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      const ring = (f, a, hh, vc) => ({ y: f * FL, a, b: hh, z: -vc, x: 0 });
      add(`foot.${side}`, `ankle.${side}`, new LoftProfile([
        ring(-0.17, FW * 0.3, AH * 0.55, AH * 0.6),
        ring(0.0, FW * 0.4, AH * 0.75, AH * 0.8),
        ring(0.3, FW * 0.47, AH * 0.48, AH * 0.5),
        ring(0.55, FW * 0.5, AH * 0.33, AH * 0.34),
        ring(0.72, FW * 0.42, AH * 0.22, AH * 0.24),
      ], { capStartH: FL * 0.07, capEndH: FL * 0.06 }), footM, 32);
    }

    this.root.updateMatrixWorld(true);
    if (this.pose) this.applyPose(this.pose);
    this._guideKey && this.showGuide(this._guideKey);
  }

  applyPose(pose) {
    this.pose = pose;
    const R = (v) => (v || 0) * D2R;
    const set = (id, x, y, z) => this.bones[id].rotation.set(x, y, z);
    const sp = pose.spine ?? {}; set('spine', R(sp.bend), R(sp.twist), -R(sp.side));
    const nk = pose.neck ?? {};
    set('neck', R(nk.bend) * 0.5, R(nk.twist) * 0.4, -R(nk.side) * 0.5);
    set('head', R(nk.bend) * 0.5, R(nk.twist) * 0.6, -R(nk.side) * 0.5);
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1;
      const sh = pose[`shoulder.${side}`] ?? {};
      set(`shoulder.${side}`, -R(sh.forward), s * R(sh.twist), s * R(sh.raise));
      set(`elbow.${side}`, -R(pose[`elbow.${side}`]?.bend), 0, 0);
      const wr = pose[`wrist.${side}`] ?? {};
      set(`wrist.${side}`, R(wr.bend), 0, s * R(wr.side));
      const hp = pose[`hip.${side}`] ?? {};
      set(`hip.${side}`, -R(hp.forward), s * R(hp.twist), s * R(hp.raise));
      set(`knee.${side}`, R(pose[`knee.${side}`]?.bend), 0, 0);
      set(`ankle.${side}`, R(pose[`ankle.${side}`]?.bend), 0, 0);
    }
    this.ground();
  }

  /** Drop (or lift) the whole body so its lowest point rests on the floor, like a real person. */
  ground() {
    this.root.position.y = 0;
    this.root.updateMatrixWorld(true);
    let minY = Infinity;
    const v = new THREE.Vector3();
    for (const p of this.parts) {
      const pos = p.mesh.geometry.attributes.position;
      const M = p.mesh.matrixWorld;
      for (let i = 0; i < pos.count; i += 2) { v.fromBufferAttribute(pos, i).applyMatrix4(M); if (v.y < minY) minY = v.y; }
    }
    if (isFinite(minY)) this.root.position.y = -minY;
    this.root.updateMatrixWorld(true);
  }

  /** Run fn with the mannequin temporarily in rest pose (used for export & fitting). */
  withRestPose(fn) {
    const saved = Object.values(this.bones).map(b => b.rotation.clone());
    const savedY = this.root.position.y;
    for (const b of Object.values(this.bones)) b.rotation.set(0, 0, 0);
    this.root.position.y = 0;
    this.root.updateMatrixWorld(true);
    try { return fn(); } finally {
      Object.values(this.bones).forEach((b, i) => b.rotation.copy(saved[i]));
      this.root.position.y = savedY;
      this.root.updateMatrixWorld(true);
    }
  }

  /** Signed clearance (mm) from the body for a world-space point; negative = inside. */
  makeDistanceFn(onlyParts = null) {
    const mats = this.parts.filter(p => !onlyParts || onlyParts.includes(p.name)).map(p => {
      const inv = new THREE.Matrix4().copy(p.mesh.matrixWorld).invert();
      return { profile: p.profile, inv, part: p };
    });
    const v = new THREE.Vector3();
    return (x, y, z) => {
      let best = Infinity, bestPart = null;
      for (const m of mats) {
        v.set(x, y, z).applyMatrix4(m.inv);
        const dd = m.profile.signedDistance(v.x, v.y, v.z);
        if (dd < best) { best = dd; bestPart = m.part; }
      }
      return { d: best, part: bestPart };
    };
  }

  partByName(name) { return this.parts.find(p => p.name === name); }

  setDisplay({ visible, opacity, color, wireframe }) {
    if (visible !== undefined) this.root.visible = visible;
    if (opacity !== undefined) {
      this.material.opacity = opacity;
      this.material.transparent = opacity < 0.999;
      this.material.depthWrite = opacity > 0.6;
    }
    if (color !== undefined) this.material.color.set(color);
    if (wireframe !== undefined) this.material.wireframe = wireframe;
    this.material.needsUpdate = true;
  }

  // ---- measurement guides ------------------------------------------------------------
  guideFor(key) {
    const d = this.d, m = this.m;
    if (!d) return null;
    const ring = (partName, y, inflate = 2) => {
      const part = this.partByName(partName);
      const pts = [];
      const v = new THREE.Vector3();
      for (let i = 0; i <= 72; i++) {
        part.profile.surfacePoint(y, (i / 72) * Math.PI * 2, inflate, v);
        pts.push(v.clone().applyMatrix4(part.toWorldRest));
      }
      return { bone: part.bone, pts };
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const side = -(m.shoulderWidth / 2 + 110);
    const vert = (y, ticksTo) => ({ bone: null, pts: [V(side, 0, 0), V(side, y, 0)], ticks: [[V(side - 25, y, 0), V(ticksTo ?? side + 60, y, 0)], [V(side - 25, 0, 0), V(side + 25, 0, 0)]] });
    const L = (bone, a, b) => ({ bone, pts: [a, b], ticks: [] });
    const ox = d.shX + d.bicepR * 1.4;
    switch (key) {
      case 'height': return vert(d.H, 0);
      case 'shoulderHeight': return vert(d.SH, -d.shX);
      case 'waistHeight': return vert(d.WH, -d.waist.a);
      case 'inseam': return vert(d.CH, 0);
      case 'kneeHeight': return vert(d.KH, -d.hipX);
      case 'ankleHeight': return vert(d.AH, -d.hipX);
      case 'headCirc': return ring('head', d.headCircY);
      case 'headLength': return L('head', V(d.headA + 30, d.chinY, d.headZ), V(d.headA + 30, d.H, d.headZ));
      case 'neckCirc': return ring('neck', (d.SH + d.chinY) / 2 + 10);
      case 'shoulderWidth': return L('spine', V(-m.shoulderWidth / 2, d.SH - 25, d.chestB + 40), V(m.shoulderWidth / 2, d.SH - 25, d.chestB + 40));
      case 'chestCirc': return ring('torso', d.chestY);
      case 'chestDepth': return L('spine', V(-(d.chestA + 40), d.chestY, -d.chestB + d.chestB * 0.08), V(-(d.chestA + 40), d.chestY, d.chestB + d.chestB * 0.08));
      case 'waistCirc': return ring('pelvis', d.WH);
      case 'hipCirc': return ring('pelvis', d.hipY);
      case 'upperArmLength': return L('shoulder.L', V(ox, d.SH, this.pivots['shoulder.L'].z), V(ox, d.elbowY, this.pivots['shoulder.L'].z));
      case 'forearmLength': return L('elbow.L', V(ox, d.elbowY, this.pivots['elbow.L'].z), V(ox, d.wristY, this.pivots['elbow.L'].z));
      case 'bicepCirc': return ring('upperArm.L', d.elbowY + d.upperLen * 0.72);
      case 'forearmCirc': return ring('forearm.L', d.wristY + m.forearmLength * 0.8);
      case 'wristCirc': return ring('forearm.L', d.wristY + 12);
      case 'handLength': return L('wrist.L', V(ox, d.wristY, this.pivots['wrist.L'].z), V(ox, d.wristY - m.handLength, this.pivots['wrist.L'].z));
      case 'handWidth': { const z = this.pivots['wrist.L'].z, y = d.wristY - m.handLength * 0.35; return L('wrist.L', V(d.shX + 30, y, z - m.handWidth / 2), V(d.shX + 30, y, z + m.handWidth / 2)); }
      case 'thighCirc': return ring('thigh.L', d.CH - 25);
      case 'kneeCirc': return ring('thigh.L', d.KH + 8);
      case 'calfCirc': return ring('shin.L', d.AH + (d.KH - d.AH) * 0.68);
      case 'ankleCirc': return ring('shin.L', d.AH + d.ankle.a * 0.6 + 15);
      case 'footLength': return L('ankle.L', V(d.hipX + m.footWidth * 0.7, 2, -m.footLength * 0.24), V(d.hipX + m.footWidth * 0.7, 2, m.footLength * 0.76));
      case 'footWidth': return L('ankle.L', V(d.hipX - m.footWidth / 2, 2, m.footLength * 0.55 + 30), V(d.hipX + m.footWidth / 2, 2, m.footLength * 0.55 + 30));
      default: return null;
    }
  }

  showGuide(key) {
    this.hideGuide();
    this._guideKey = key;
    const g = this.guideFor(key);
    if (!g) return;
    const mat = new THREE.LineBasicMaterial({ color: 0xff4f8b, depthTest: false, transparent: true });
    const parent = g.bone ? this.bones[g.bone] : this.root;
    const off = g.bone ? this.pivots[g.bone] : new THREE.Vector3();
    const mk = (pts) => {
      const geo = new THREE.BufferGeometry().setFromPoints(pts.map(p => p.clone().sub(off)));
      const line = new THREE.Line(geo, mat);
      line.renderOrder = 999;
      line.userData.isGuide = true;
      parent.add(line);
      this._guideObjs.push(line);
    };
    this._guideObjs = [];
    mk(g.pts);
    for (const t of g.ticks ?? []) mk(t);
    // end dots
    const dotGeo = new THREE.SphereGeometry(5, 12, 8);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xff4f8b, depthTest: false });
    if (g.pts.length === 2) for (const p of g.pts) {
      const s = new THREE.Mesh(dotGeo, dotMat); s.position.copy(p).sub(off); s.renderOrder = 999; parent.add(s); this._guideObjs.push(s);
    }
  }

  hideGuide() {
    for (const o of this._guideObjs ?? []) { o.removeFromParent(); o.geometry?.dispose(); }
    this._guideObjs = [];
    this._guideKey = null;
  }

  /** Measure a loft's circumference at a world-rest height (used by tests & test rings). */
  measureRing(partName, y, inflate = 0) {
    const part = this.partByName(partName);
    const r = part.profile.ringAt(y);
    return superCirc(r.a + inflate, r.b + inflate, r.n);
  }
}

export { superCirc, ellipseCirc, clamp };
