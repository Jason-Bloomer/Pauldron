import * as THREE from 'three';
import { buildShell } from '../geo/shell.js';

const D2R = Math.PI / 180;

/**
 * Starter blanks: simple armor shells generated directly from the mannequin surface plus
 * a clearance gap. Good for test-fitting, test rings, or as a base to kitbash from.
 * Each builder returns geometry in world (rest-pose) millimetres.
 */
export const BLANKS = [
  { key: 'helmet', label: 'Helmet dome', bone: 'head', mirror: false },
  { key: 'chest', label: 'Chest plate', bone: 'spine', mirror: false },
  { key: 'back', label: 'Back plate', bone: 'spine', mirror: false },
  { key: 'ab', label: 'Ab / belt plate', bone: 'pelvis', mirror: false },
  { key: 'pauldron', label: 'Pauldron', bone: 'spine', mirror: true },
  { key: 'bicep', label: 'Bicep band', bone: 'shoulder.L', mirror: true },
  { key: 'bracer', label: 'Bracer (forearm)', bone: 'elbow.L', mirror: true },
  { key: 'thigh', label: 'Thigh plate', bone: 'hip.L', mirror: true },
  { key: 'shin', label: 'Shin guard', bone: 'knee.L', mirror: true },
];

// circumference measurement -> [part, y-from-derived]
export const RING_SITES = {
  headCirc: ['head', d => d.headCircY, 'head'],
  neckCirc: ['neck', d => (d.SH + d.chinY) / 2 + 10, 'neck'],
  chestCirc: ['torso', d => d.chestY, 'spine'],
  waistCirc: ['pelvis', d => d.WH, 'pelvis'],
  hipCirc: ['pelvis', d => d.hipY, 'pelvis'],
  bicepCirc: ['upperArm.L', d => d.elbowY + d.upperLen * 0.72, 'shoulder.L'],
  forearmCirc: ['forearm.L', (d, m) => d.wristY + m.forearmLength * 0.8, 'elbow.L'],
  wristCirc: ['forearm.L', d => d.wristY + 12, 'elbow.L'],
  thighCirc: ['thigh.L', d => d.CH - 25, 'hip.L'],
  kneeCirc: ['thigh.L', d => d.KH + 8, 'hip.L'],
  calfCirc: ['shin.L', d => d.AH + (d.KH - d.AH) * 0.68, 'knee.L'],
  ankleCirc: ['shin.L', d => d.AH + d.ankle.a * 0.6 + 15, 'knee.L'],
};

function wrapPart(mann, partName, { y0, y1, phi0, phi1, clearance, thickness, closed = false, nu = 56, nv = 28, avoid = [] }) {
  const part = mann.partByName(partName);
  const M = part.toWorldRest;
  const rot = new THREE.Matrix3().setFromMatrix4(M);
  // neighbouring parts (e.g. the pelvis for a thigh plate) push the shell outward where they bulge
  const dist = avoid.length ? mann.makeDistanceFn([partName, ...avoid]) : null;
  const surf = (u, v, t) => {
    const y = y0 + (y1 - y0) * v;
    const phi = phi0 + (phi1 - phi0) * u;
    part.profile.surfacePoint(y, phi, clearance, t).applyMatrix4(M);
    if (dist) {
      const dir = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi)).applyMatrix3(rot).normalize();
      for (let i = 0; i < 8; i++) {
        const d = dist(t.x, t.y, t.z).d;
        if (d >= clearance - 0.25) break;
        t.addScaledVector(dir, Math.max(1, clearance - d + 0.5));
      }
    }
    return t;
  };
  const hint = (u, v) => {
    const y = y0 + (y1 - y0) * v;
    const phi = phi0 + (phi1 - phi0) * u;
    return new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi)).applyMatrix3(rot);
  };
  return buildShell(surf, { nu, nv, closedU: closed, thickness, outwardHint: hint });
}

export function buildBlank(key, mann, opts = {}) {
  return mann.withRestPose(() => buildBlankRest(key, mann, opts));
}

/** Push a parametric surface point outward until it clears the given body parts. */
function clearOf(mann, partNames, clearance, surf, center, extraDist = null) {
  const base = mann.makeDistanceFn(partNames);
  const dist = extraDist ? (x, y, z) => { const a = base(x, y, z), b = extraDist(x, y, z); return a.d < b.d ? a : b; } : base;
  return (u, v, t) => {
    surf(u, v, t);
    for (let i = 0; i < 4; i++) {
      const d = dist(t.x, t.y, t.z).d;
      if (d >= clearance - 0.25) break;
      const dir = t.clone().sub(center).normalize();
      t.addScaledVector(dir, clearance - d + 0.3);
    }
    return t;
  };
}

function buildBlankRest(key, mann, { clearance = 6, thickness = 3 } = {}) {
  const d = mann.d, m = mann.m;
  const o = { clearance, thickness };
  switch (key) {
    case 'helmet': {
      const c = new THREE.Vector3(0, d.headCircY - 0.05 * d.HL, d.headZ + d.headB * 0.05);
      const rx = d.headA + clearance + 4, rz = d.headB + clearance + 10, ry = (d.H - c.y) + clearance + 2;
      const thMax = 118 * D2R, skirt = d.HL * 0.28;
      const surf = (u, v, t) => {
        const th = v * thMax, ph = u * Math.PI * 2;
        // dome above the equator, near-straight skirt below it (heads don't narrow much at the jaw)
        const below = Math.max(0, th - Math.PI / 2) / (thMax - Math.PI / 2);
        const hr = th <= Math.PI / 2 ? Math.sin(th) : 1 - 0.03 * below;
        const y = th <= Math.PI / 2 ? c.y + ry * Math.cos(th) : c.y - skirt * below;
        return t.set(c.x + rx * hr * Math.cos(ph), y, c.z + rz * hr * Math.sin(ph));
      };
      const hint = (u, v, p) => p.clone().sub(c);
      return buildShell(clearOf(mann, ['head', 'neck'], clearance, surf, c), { nu: 72, nv: 36, closedU: true, thickness, outwardHint: hint });
    }
    case 'chest':
      return wrapPart(mann, 'torso', { ...o, y0: d.WH + 0.18 * (d.chestY - d.WH), y1: d.armpitY + 0.3 * (d.SH - d.armpitY), phi0: 22 * D2R, phi1: 158 * D2R, avoid: ['neck', 'pelvis'] });
    case 'back':
      return wrapPart(mann, 'torso', { ...o, y0: d.WH + 0.12 * (d.chestY - d.WH), y1: d.armpitY + 0.55 * (d.SH - d.armpitY), phi0: 214 * D2R, phi1: 326 * D2R, avoid: ['neck', 'pelvis'] });
    case 'ab':
      return wrapPart(mann, 'pelvis', { ...o, y0: d.hipY - 0.1 * (d.hipY - d.CH), y1: d.WH + 25, phi0: 28 * D2R, phi1: 152 * D2R, nv: 16, avoid: ['torso', 'thigh.L', 'thigh.R'] });
    case 'pauldron': {
      const piv = mann.pivots['shoulder.L'];
      const R = d.bicepR * 1.15 + clearance + 16;
      const tilt = new THREE.Matrix4().makeRotationZ(-34 * D2R);
      const c = piv.clone().add(new THREE.Vector3(d.bicepR * 0.1, d.bicepR * 0.05, 0));
      const thMax = 78 * D2R;
      const surf = (u, v, t) => {
        const th = v * thMax, ph = u * Math.PI * 2;
        t.set(R * Math.sin(th) * Math.cos(ph), R * Math.cos(th) * 0.92, R * 1.12 * Math.sin(th) * Math.sin(ph));
        return t.applyMatrix4(tilt).add(c);
      };
      const hint = (u, v, p) => p.clone().sub(c);
      // also clear the arm when it is raised to the fitting A-pose (the pauldron hangs from the torso)
      const sh = mann.bones['shoulder.L'];
      sh.rotation.set(0, 0, 40 * D2R); mann.root.updateMatrixWorld(true);
      const raised = mann.makeDistanceFn(['upperArm.L']);
      sh.rotation.set(0, 0, 0); mann.root.updateMatrixWorld(true);
      return buildShell(clearOf(mann, ['upperArm.L', 'torso', 'neck'], clearance, surf, c, raised), { nu: 64, nv: 22, closedU: true, thickness, outwardHint: hint });
    }
    case 'bicep':
      return wrapPart(mann, 'upperArm.L', { ...o, y0: d.elbowY + d.upperLen * 0.3, y1: d.elbowY + d.upperLen * 0.62, phi0: 0, phi1: Math.PI * 2, closed: true, nv: 10, avoid: ['forearm.L'] });
    case 'bracer':
      return wrapPart(mann, 'forearm.L', { ...o, y0: d.wristY + m.forearmLength * 0.1, y1: d.wristY + m.forearmLength * 0.82, phi0: 222 * D2R, phi1: 498 * D2R, avoid: ['upperArm.L', 'hand.L'] });
    case 'thigh': {
      const len = d.hipJointY - d.KH;
      return wrapPart(mann, 'thigh.L', { ...o, y0: d.KH + 0.2 * len, y1: d.CH - 45, phi0: -70 * D2R, phi1: 150 * D2R, avoid: ['pelvis'] });
    }
    case 'shin': {
      const len = d.KH - d.AH;
      return wrapPart(mann, 'shin.L', { ...o, y0: d.AH + 0.2 * len, y1: d.KH - 0.08 * len, phi0: -30 * D2R, phi1: 210 * D2R, avoid: ['thigh.L', 'foot.L'] });
    }
    default: throw new Error(`Unknown blank ${key}`);
  }
}

/** A printable test band at the place a circumference is measured. */
export function buildTestRing(measureKey, mann, opts = {}) {
  return mann.withRestPose(() => buildTestRingRest(measureKey, mann, opts));
}
function buildTestRingRest(measureKey, mann, { clearance = 6, thickness = 2, height = 15 } = {}) {
  const site = RING_SITES[measureKey];
  if (!site) throw new Error(`No ring site for ${measureKey}`);
  const [partName, yFn, bone] = site;
  const y = yFn(mann.d, mann.m);
  const geometry = wrapPart(mann, partName, { clearance, thickness, y0: y - height / 2, y1: y + height / 2, phi0: 0, phi1: Math.PI * 2, closed: true, nu: 96, nv: 3 });
  return { geometry, bone };
}
