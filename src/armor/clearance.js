import * as THREE from 'three';

const RED = new THREE.Color('#ff3b3b');
const AMBER = new THREE.Color('#ffb020');

/**
 * Clearance analysis: colour armor vertices that sit inside the body (red) or closer than
 * the padding allowance (amber). Uses the mannequin's analytic profiles in the current pose,
 * so it also catches armor that collides when you pose the mannequin.
 */
export function analysePiece(item, mann, padding) {
  const mesh = item.mesh;
  const shared = item.sharedGeometry ?? mesh.geometry;
  item.sharedGeometry = shared;
  let g = mesh.geometry;
  if (g === shared) {
    g = shared.clone();
    g.userData.ownedBy = item.data.id;
    mesh.geometry = g;
  }
  const pos = g.attributes.position;
  const n = pos.count;
  let col = g.attributes.color;
  if (!col || col.count !== n) { col = new THREE.BufferAttribute(new Float32Array(n * 3), 3); g.setAttribute('color', col); }
  mesh.updateMatrixWorld(true);
  const M = mesh.matrixWorld;
  const dist = mann.makeDistanceFn();
  const base = new THREE.Color(item.data.color);
  const v = new THREE.Vector3();
  let inside = 0, tight = 0, minD = Infinity;
  const cache = new Map(); // shared vertices of non-indexed geometry
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i);
    const k = `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`;
    let d = cache.get(k);
    if (d === undefined) { v.applyMatrix4(M); d = dist(v.x, v.y, v.z).d; cache.set(k, d); if (d < 0) inside++; else if (d < padding) tight++; }
    if (d < minD) minD = d;
    const c = d < 0 ? RED : d < padding ? AMBER : base;
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
  mesh.material.vertexColors = true;
  mesh.material.color.set(0xffffff);
  mesh.material.needsUpdate = true;
  item.analysis = { inside, tight, minD, total: cache.size };
  return item.analysis;
}

export function clearAnalysis(item) {
  if (!item.analysis) return;
  if (item.sharedGeometry && item.mesh.geometry !== item.sharedGeometry) {
    item.mesh.geometry.dispose();
    item.mesh.geometry = item.sharedGeometry;
  }
  item.sharedGeometry = null;
  item.analysis = null;
  item.mesh.material.vertexColors = false;
  item.mesh.material.color.set(item.data.color);
  item.mesh.material.needsUpdate = true;
}

/**
 * "Snug fit": find the smallest scale factor (on the chosen local axes) that keeps every
 * vertex at least `padding` mm from the body. Scaling happens about the body axis nearest
 * the piece, not the piece's own centre, so a front plate grows away from the chest instead
 * of sliding into it.
 * Returns { factor, pos, scale } in the piece's parent (bone) space, or { error }.
 */
export function snugFit(item, mann, { axes = [true, true, true], padding = 6 } = {}) {
  const geo = item.sharedGeometry ?? item.mesh.geometry;
  const pos = geo.attributes.position;
  const stride = Math.max(1, Math.floor(pos.count / 5000));
  const pts = [];
  for (let i = 0; i < pos.count; i += stride) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i));

  const group = item.group;
  group.updateMatrixWorld(true);
  const parentW = group.parent.matrixWorld.clone();
  const parentInv = parentW.clone().invert();
  const allDist = mann.makeDistanceFn();

  // pivot: axis of the closest body part, at the piece's centre height
  const centerW = new THREE.Box3().setFromObject(item.mesh).getCenter(new THREE.Vector3());
  const near = allDist(centerW.x, centerW.y, centerW.z).part;
  const partInv = near.mesh.matrixWorld.clone().invert();
  const cp = centerW.clone().applyMatrix4(partInv);
  const ring = near.profile.ringAt(cp.y) ?? near.profile.sample(cp.y);
  const pivotW = new THREE.Vector3(ring.x, cp.y, ring.z).applyMatrix4(near.mesh.matrixWorld);
  const q = pivotW.clone().applyMatrix4(parentInv);

  // only parts the piece is actually near count (a bracer shouldn't care about the head)
  const relevantNames = new Set([near.name]);
  const base = group.matrixWorld.clone();
  for (const p of pts) {
    const w = p.clone().applyMatrix4(base);
    const r = allDist(w.x, w.y, w.z);
    if (r.d < padding + 40) relevantNames.add(r.part.name);
  }
  const dist = mann.makeDistanceFn([...relevantNames]);

  const R = new THREE.Matrix4().makeRotationFromQuaternion(group.quaternion);
  const Rinv = R.clone().invert();
  const P0 = group.position.clone();
  const S0 = group.scale.clone();
  const transformFor = (f) => {
    const D = new THREE.Vector3(axes[0] ? f : 1, axes[1] ? f : 1, axes[2] ? f : 1);
    const Dm = new THREE.Matrix4().makeScale(D.x, D.y, D.z);
    const newPos = P0.clone().sub(q).applyMatrix4(Rinv).applyMatrix4(Dm).applyMatrix4(R).add(q);
    const newScale = S0.clone().multiply(D);
    return { pos: newPos, scale: newScale };
  };
  const minClear = (f) => {
    const t = transformFor(f);
    const local = new THREE.Matrix4().compose(t.pos, group.quaternion, t.scale);
    const W = parentW.clone().multiply(local);
    let m = Infinity;
    const v = new THREE.Vector3();
    for (const p of pts) {
      v.copy(p).applyMatrix4(W);
      const d = dist(v.x, v.y, v.z).d;
      if (d < m) m = d;
    }
    return m;
  };
  let lo = 0.4, hi = 3.0;
  if (minClear(hi) < padding) return { error: 'Even at 300% this piece still touches the body. Move or rotate it so it surrounds the limb, then try again.' };
  if (minClear(lo) >= padding) lo = 0.1;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (minClear(mid) >= padding) hi = mid; else lo = mid;
  }
  const t = transformFor(hi);
  return { factor: hi, pos: t.pos.toArray(), scale: t.scale.toArray(), parts: [...relevantNames] };
}
