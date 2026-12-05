// Headless checks for the geometry core. Run: npm test
import * as THREE from 'three';
import { Mannequin } from '../src/mannequin/Mannequin.js';
import { PRESETS } from '../src/core/measurements.js';
import { BLANKS, buildBlank, buildTestRing, RING_SITES } from '../src/armor/blanks.js';
import { bakeTriangles, toPrintSpace, writeBinarySTL, trianglesBounds, mirrorGeometryX } from '../src/geo/meshUtils.js';
import { presetPose } from '../src/core/pose.js';

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.log('  FAIL', msg); } else console.log('  ok  ', msg); };

function edgeManifold(g) {
  // weld by rounded position, then every edge must be used exactly twice, in opposite directions
  const pos = g.attributes.position.array;
  const key = (i) => `${pos[i * 3].toFixed(3)},${pos[i * 3 + 1].toFixed(3)},${pos[i * 3 + 2].toFixed(3)}`;
  const ids = new Map(); const vid = [];
  for (let i = 0; i < pos.length / 3; i++) { const k = key(i); if (!ids.has(k)) ids.set(k, ids.size); vid.push(ids.get(k)); }
  const edges = new Map();
  let bad = 0;
  for (let t = 0; t < vid.length; t += 3) {
    const tri = [vid[t], vid[t + 1], vid[t + 2]];
    if (tri[0] === tri[1] || tri[1] === tri[2] || tri[0] === tri[2]) continue;
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      const k = `${a}>${b}`;
      edges.set(k, (edges.get(k) || 0) + 1);
    }
  }
  for (const [k, n] of edges) {
    const [a, b] = k.split('>');
    if (n !== 1 || edges.get(`${b}>${a}`) !== 1) bad++;
  }
  return { edges: edges.size, bad };
}

function signedVolume(tris) {
  let v = 0;
  for (let i = 0; i < tris.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = tris.slice(i, i + 9);
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return v;
}

for (const [pk, preset] of Object.entries(PRESETS)) {
  console.log(`\nPreset: ${pk}`);
  const mann = new Mannequin();
  mann.build(preset.values);
  mann.applyPose(presetPose('apose'));
  const m = preset.values;
  // top of head and floor
  const box = mann.withRestPose(() => new THREE.Box3().setFromObject(mann.root));
  ok(Math.abs(box.max.y - m.height) < 3, `height ${box.max.y.toFixed(1)} ≈ ${m.height}`);
  ok(box.min.y > -3 && box.min.y < 3, `feet on floor (min y ${box.min.y.toFixed(1)})`);
  for (const [key, [partName, yFn]] of Object.entries(RING_SITES)) {
    if (key === 'kneeCirc' || key === 'ankleCirc' || key === 'wristCirc') continue; // transitional rings
    const y = yFn(mann.d, mann.m);
    const c = mann.measureRing(partName, y);
    const err = Math.abs(c - m[key]) / m[key];
    ok(err < 0.06, `${key}: model ${c.toFixed(0)} vs measured ${m[key]} (${(err * 100).toFixed(1)}%)`);
  }
  // distance fn sanity: a point at the chest centre is inside, a point 1 m away outside
  mann.withRestPose(() => {
    const dist = mann.makeDistanceFn();
    ok(dist(0, mann.d.chestY, 0).d < 0, 'chest centre is inside body');
    ok(dist(0, mann.d.chestY, 1000).d > 500, 'far point is outside body');
  });
  for (const b of BLANKS) {
    const g = buildBlank(b.key, mann, { clearance: 6, thickness: 3 });
    const man = edgeManifold(g);
    const tris = bakeTriangles(g, new THREE.Matrix4());
    const vol = signedVolume(tris);
    ok(man.bad === 0 && vol > 0, `blank ${b.key}: ${tris.length / 9} tris, non-manifold edges ${man.bad}, volume ${(vol / 1000).toFixed(1)} cm³`);
    const mg = mirrorGeometryX(g);
    const mvol = signedVolume(bakeTriangles(mg, new THREE.Matrix4()));
    ok(Math.abs(mvol - vol) / vol < 1e-3, `  mirrored ${b.key} keeps positive volume`);
    // clearance: no vertex of the blank's inner face should be inside the body
    const own = { helmet: ['head'], chest: ['torso'], back: ['torso'], ab: ['pelvis'], pauldron: ['upperArm.L'], bicep: ['upperArm.L'], bracer: ['forearm.L'], thigh: ['thigh.L'], shin: ['shin.L'] }[b.key];
    mann.withRestPose(() => {
      const dist = mann.makeDistanceFn(own);
      let minD = Infinity;
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) minD = Math.min(minD, dist(p[i], p[i + 1], p[i + 2]).d);
      ok(minD > -1, `  ${b.key} min clearance ${minD.toFixed(1)} mm`);
    });
  }
  // In the default A-pose, every blank (attached to its bone) must clear the WHOLE body.
  {
    const own2 = { helmet: 'head', chest: 'spine', back: 'spine', ab: 'pelvis', pauldron: 'spine', bicep: 'shoulder.L', bracer: 'elbow.L', thigh: 'hip.L', shin: 'knee.L' };
    for (const b of BLANKS) {
      const g = buildBlank(b.key, mann, { clearance: 6, thickness: 3 });
      // geometry is world-rest; in the posed body it moves with its bone: M = boneWorld * T(-pivot)
      const bone = mann.bones[own2[b.key]];
      const M = bone.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(mann.pivots[own2[b.key]].clone().negate()));
      const dist = mann.makeDistanceFn();
      const p = g.attributes.position.array; let inside = 0, minD = Infinity, worst = '';
      const v = new THREE.Vector3();
      for (let i = 0; i < p.length; i += 3) { v.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(M); const r = dist(v.x, v.y, v.z); if (r.d < minD) { minD = r.d; worst = r.part.name; } if (r.d < 0) inside++; }
      ok(inside === 0, `  A-pose: ${b.key} clears whole body (min ${minD.toFixed(1)} mm near ${worst})`);
    }
  }
  const ring = buildTestRing('forearmCirc', mann, { clearance: 0, thickness: 2 });
  const rt = bakeTriangles(ring.geometry, new THREE.Matrix4());
  ok(edgeManifold(ring.geometry).bad === 0 && signedVolume(rt) > 0, 'forearm test ring is watertight');
  const stl = writeBinarySTL(toPrintSpace(rt));
  ok(stl.byteLength === 84 + (rt.length / 9) * 50, 'STL byte length matches triangle count');
  const bb = trianglesBounds(rt);
  ok(Math.abs(bb.min[2]) < 1e-3, 'print-space part sits on z=0');
}

console.log('\nNumber field maths');
const { evalArith } = await import('../src/ui/widgets.js');
ok(evalArith('320*0.95') === 304, '320*0.95 = 304');
ok(evalArith('(10+5)/3') === 5, '(10+5)/3 = 5');
ok(Number.isNaN(evalArith('2+')), 'rejects incomplete input');
ok(evalArith('-4*-2') === 8, 'unary minus');

console.log(failures ? `\n${failures} failure(s)` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
