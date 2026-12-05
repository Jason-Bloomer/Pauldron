import * as THREE from 'three';
import { pchip } from './pchip.js';

/**
 * A loft is a stack of superellipse cross-sections along local +Y.
 * Each ring: { y, a, b, x=0, z=0, n=2 }  (a = half-width on X, b = half-depth on Z,
 * x/z = centre offset, n = superellipse exponent; 2 = ellipse, >2 = boxier).
 *
 * The same profile is used for three things:
 *   1. the rendered mannequin mesh,
 *   2. an analytic inside/outside + clearance test (no BVH needed),
 *   3. body-hugging starter armor blanks and test rings.
 */
export class LoftProfile {
  constructor(rings, { capStart = 0.85, capEnd = 0.85, capStartH, capEndH, density = 8 } = {}) {
    rings = rings.map(r => ({ x: 0, z: 0, n: 2, ...r })).sort((p, q) => p.y - q.y);
    const ys = rings.map(r => r.y);
    const f = {};
    for (const k of ['a', 'b', 'x', 'z', 'n']) f[k] = pchip(ys, rings.map(r => r[k]));
    this.fn = f;
    const y0 = ys[0], y1 = ys[ys.length - 1];
    const span = y1 - y0;
    const steps = Math.max(8, Math.min(80, Math.round(span / density)));

    const dense = [];
    // bottom cap
    const r0 = rings[0], rN = rings[rings.length - 1];
    const h0 = capStartH ?? Math.min(r0.a, r0.b) * capStart;
    const h1 = capEndH ?? Math.min(rN.a, rN.b) * capEnd;
    const CAP = 7;
    for (let i = CAP; i >= 1; i--) {
      const th = (i / CAP) * Math.PI / 2;
      dense.push({ y: y0 - h0 * Math.sin(th), s: Math.cos(th), base: r0 });
    }
    for (let i = 0; i <= steps; i++) {
      const y = y0 + span * (i / steps);
      dense.push({ y, s: 1, base: null });
    }
    for (let i = 1; i <= CAP; i++) {
      const th = (i / CAP) * Math.PI / 2;
      dense.push({ y: y1 + h1 * Math.sin(th), s: Math.cos(th), base: rN });
    }
    this.rings = dense.map(d => {
      const src = d.base ?? this.sample(d.y);
      return { y: d.y, a: src.a * d.s, b: src.b * d.s, x: src.x, z: src.z, n: src.n };
    });
    this.yMin = this.rings[0].y;
    this.yMax = this.rings[this.rings.length - 1].y;
    this._ys = this.rings.map(r => r.y);
  }

  /** Interpolated cross-section within the defined rings (no caps). */
  sample(y) {
    const f = this.fn;
    return { y, a: Math.max(0, f.a(y)), b: Math.max(0, f.b(y)), x: f.x(y), z: f.z(y), n: f.n(y) };
  }

  /** Interpolated cross-section including caps (a,b -> 0 at tips). */
  ringAt(y) {
    const R = this.rings, ys = this._ys;
    if (y <= ys[0] || y >= ys[ys.length - 1]) return null;
    let lo = 0, hi = ys.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ys[m] > y) hi = m; else lo = m; }
    const t = (y - ys[lo]) / (ys[hi] - ys[lo]);
    const A = R[lo], B = R[hi];
    return {
      y,
      a: A.a + (B.a - A.a) * t, b: A.b + (B.b - A.b) * t,
      x: A.x + (B.x - A.x) * t, z: A.z + (B.z - A.z) * t, n: A.n + (B.n - A.n) * t,
    };
  }

  /**
   * Approximate signed radial distance from the surface for a point in loft-local space.
   * Negative = inside the body. Returns +Infinity when beyond the loft's ends.
   */
  signedDistance(px, py, pz) {
    const r = this.ringAt(py);
    if (!r) {
      // beyond the tips: straight-line distance to the nearest tip point
      const tip = py < this.yMin ? this.rings[0] : this.rings[this.rings.length - 1];
      return Math.hypot(py - tip.y, px - tip.x, pz - tip.z);
    }
    const dx = px - r.x, dz = pz - r.z;
    const rp = Math.hypot(dx, dz);
    if (r.a < 1e-6 || r.b < 1e-6) return rp;
    const k = Math.pow(Math.pow(Math.abs(dx / r.a), r.n) + Math.pow(Math.abs(dz / r.b), r.n), 1 / r.n);
    if (k < 1e-9) return -Math.min(r.a, r.b);
    return rp * (1 - 1 / k);
  }

  /** Point on the (optionally inflated) surface at height y and parametric angle phi. */
  surfacePoint(y, phi, inflate = 0, target = new THREE.Vector3()) {
    const r = this.ringAt(y) ?? this.sample(y);
    return superPoint(r, phi, inflate, target);
  }

  buildGeometry(segments = 40) {
    const R = this.rings;
    const pos = [];
    // bottom tip
    const tipB = R[0], tipT = R[R.length - 1];
    pos.push(tipB.x, tipB.y, tipB.z);
    const v = new THREE.Vector3();
    for (let i = 1; i < R.length - 1; i++) {
      for (let j = 0; j < segments; j++) {
        superPoint(R[i], (j / segments) * Math.PI * 2, 0, v);
        pos.push(v.x, v.y, v.z);
      }
    }
    pos.push(tipT.x, tipT.y, tipT.z);
    const rings = R.length - 2;
    const idx = [];
    const ring = (i, j) => 1 + i * segments + (j % segments);
    // bottom fan (looking from below, wind so normal faces -Y)
    for (let j = 0; j < segments; j++) idx.push(0, ring(0, j), ring(0, j + 1));
    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < segments; j++) {
        const a = ring(i, j), b = ring(i + 1, j), c = ring(i, j + 1), d = ring(i + 1, j + 1);
        idx.push(a, b, c, c, b, d);
      }
    }
    const top = pos.length / 3 - 1;
    for (let j = 0; j < segments; j++) idx.push(top, ring(rings - 1, j + 1), ring(rings - 1, j));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
}

export function superPoint(r, phi, inflate = 0, target = new THREE.Vector3()) {
  const c = Math.cos(phi), s = Math.sin(phi);
  const e = 2 / r.n;
  const x = (r.a + inflate) * Math.sign(c) * Math.pow(Math.abs(c), e);
  const z = (r.b + inflate) * Math.sign(s) * Math.pow(Math.abs(s), e);
  return target.set(r.x + x, r.y, r.z + z);
}

/** Half-axes of an ellipse with circumference C and width/depth ratio. */
export function ellipseFromCirc(C, ratio = 1) {
  const f = 3 * (ratio + 1) - Math.sqrt((3 * ratio + 1) * (ratio + 3));
  const b = C / (Math.PI * f);
  return { a: ratio * b, b };
}

/** Half-width of an ellipse with circumference C and known half-depth b. */
export function ellipseWidthForDepth(C, b) {
  let lo = 0.2 * b, hi = 6 * b;
  for (let i = 0; i < 60; i++) {
    const a = (lo + hi) / 2;
    const c = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    if (c > C) hi = a; else lo = a;
  }
  return (lo + hi) / 2;
}

export function ellipseCirc(a, b) {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}
