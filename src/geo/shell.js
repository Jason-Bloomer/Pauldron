import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Build a closed, printable solid shell from a parametric inner surface.
 *   surf(u, v, target) -> Vector3   u,v in [0,1]
 *   outwardHint(u, v, p) -> Vector3 a rough "away from body" direction at p
 * The inner surface is offset outward by `thickness` along the surface normal.
 * Rims (open edges) are closed with walls so the result is watertight.
 */
export function buildShell(surf, { nu = 48, nv = 24, closedU = false, thickness = 3, outwardHint }) {
  const cols = closedU ? nu : nu + 1;
  const rows = nv + 1;
  const P = [], N = [];
  const p = new THREE.Vector3(), pu = new THREE.Vector3(), pv = new THREE.Vector3();
  const du = 1e-3, dv = 1e-3;
  for (let i = 0; i < rows; i++) {
    const v = i / nv;
    for (let j = 0; j < cols; j++) {
      const u = j / nu;
      surf(u, v, p);
      const a = surf(Math.min(1, u + du), v, new THREE.Vector3()).sub(surf(Math.max(0, u - du), v, new THREE.Vector3()));
      const b = surf(u, Math.min(1, v + dv), new THREE.Vector3()).sub(surf(u, Math.max(0, v - dv), new THREE.Vector3()));
      let n = new THREE.Vector3().crossVectors(a, b);
      const hint = outwardHint(u, v, p.clone());
      if (n.lengthSq() < 1e-14) n.copy(hint);
      n.normalize();
      if (n.dot(hint) < 0) n.negate();
      P.push(p.clone()); N.push(n);
    }
  }
  const pos = [];
  const push = (v) => pos.push(v.x, v.y, v.z);
  const tri = (a, b, c, want) => {
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3().subVectors(b, a), new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-12) return; // degenerate (e.g. at a pole)
    if (n.dot(want) < 0) { push(a); push(c); push(b); } else { push(a); push(b); push(c); }
  };
  const id = (i, j) => i * cols + (closedU ? ((j % nu) + nu) % nu : j);
  const inner = P;
  const outer = P.map((q, k) => q.clone().addScaledVector(N[k], thickness));
  const jMax = closedU ? nu : nu;
  for (let i = 0; i < nv; i++) {
    for (let j = 0; j < jMax; j++) {
      const a = id(i, j), b = id(i + 1, j), c = id(i, j + 1), d = id(i + 1, j + 1);
      const nAvg = N[a].clone().add(N[b]).add(N[c]).add(N[d]);
      tri(outer[a], outer[b], outer[c], nAvg); tri(outer[c], outer[b], outer[d], nAvg);
      const nIn = nAvg.clone().negate();
      tri(inner[a], inner[b], inner[c], nIn); tri(inner[c], inner[b], inner[d], nIn);
    }
  }
  // Rim walls: want direction = away from the shell interior across the open edge.
  const wall = (k1, k2, away) => {
    tri(inner[k1], inner[k2], outer[k1], away); tri(outer[k1], inner[k2], outer[k2], away);
  };
  for (let j = 0; j < jMax; j++) {
    // v = 0 edge and v = 1 edge
    const a0 = id(0, j), b0 = id(0, j + 1), a1 = id(1, j);
    wall(a0, b0, P[a0].clone().sub(P[a1]));
    const aN = id(nv, j), bN = id(nv, j + 1), aM = id(nv - 1, j);
    wall(aN, bN, P[aN].clone().sub(P[aM]));
  }
  if (!closedU) {
    for (let i = 0; i < nv; i++) {
      const a0 = id(i, 0), b0 = id(i + 1, 0), a1 = id(i, 1);
      wall(a0, b0, P[a0].clone().sub(P[a1]));
      const aN = id(i, nu), bN = id(i + 1, nu), aM = id(i, nu - 1);
      wall(aN, bN, P[aN].clone().sub(P[aM]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return smoothIndexed(g);
}

/** Smooth normals across gentle curvature, keep rims crisp. */
export function smoothIndexed(g, creaseDeg = 45) {
  return toCreasedNormals(g, THREE.MathUtils.degToRad(creaseDeg));
}
