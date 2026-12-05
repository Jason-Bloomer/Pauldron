import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const UNIT_TO_MM = { mm: 1, cm: 10, m: 1000, in: 25.4 };

/** Flatten any loaded object (mesh / group / scene) into a single position-only geometry. */
export function flattenObject(obj) {
  obj.updateMatrixWorld(true);
  const chunks = [];
  let total = 0;
  obj.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    const arr = g.attributes.position.array;
    // negative-determinant transforms flip winding
    if (o.matrixWorld.determinant() < 0) flipWindingArray(arr);
    chunks.push(arr); total += arr.length;
  });
  const out = new Float32Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(out, 3));
  return g;
}

export function flipWindingArray(arr) {
  for (let i = 0; i < arr.length; i += 9) {
    for (let k = 0; k < 3; k++) { const t = arr[i + 3 + k]; arr[i + 3 + k] = arr[i + 6 + k]; arr[i + 6 + k] = t; }
  }
}

/**
 * Normalise an imported geometry: convert to mm and Y-up, centre on its bounding box.
 * Returns { geometry, center } where center is where the part originally sat (mm, Y-up).
 */
export function normaliseImported(geom, { unit = 'mm', upAxis = 'z' } = {}) {
  let g = geom.index ? geom.toNonIndexed() : geom;
  g.deleteAttribute('normal'); g.deleteAttribute('uv'); g.deleteAttribute('color');
  const s = UNIT_TO_MM[unit] ?? 1;
  g.scale(s, s, s);
  if (upAxis === 'z') g.rotateX(-Math.PI / 2); // Z-up (slicers/CAD) -> Y-up
  g.computeBoundingBox();
  const center = g.boundingBox.getCenter(new THREE.Vector3());
  g.translate(-center.x, -center.y, -center.z);
  return { geometry: finishGeometry(g), center };
}

/** Index + crease-aware normals for nice shading of hard-surface armor. */
export function finishGeometry(g) {
  const nonIdx = g.index ? g.toNonIndexed() : g;
  const out = toCreasedNormals(nonIdx, THREE.MathUtils.degToRad(35));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** Guess units from raw size: tiny models are probably metres, huge ones probably tenths. */
export function guessUnit(geom) {
  geom.computeBoundingBox();
  const size = geom.boundingBox.getSize(new THREE.Vector3());
  const max = Math.max(size.x, size.y, size.z);
  if (max < 4) return 'm';
  if (max < 40) return 'in';
  return 'mm';
}

export function mirrorGeometryX(g) {
  const m = g.clone();
  const pos = m.attributes.position.array;
  for (let i = 0; i < pos.length; i += 3) pos[i] = -pos[i];
  if (m.attributes.normal) {
    const n = m.attributes.normal.array;
    for (let i = 0; i < n.length; i += 3) n[i] = -n[i];
  }
  if (m.index) {
    const idx = m.index.array;
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  } else {
    flipWindingArray(pos);
    if (m.attributes.normal) flipWindingArray(m.attributes.normal.array);
  }
  m.computeBoundingBox(); m.computeBoundingSphere();
  return m;
}

/** Triangle soup (Float32Array, 9 floats per triangle) in the given matrix's space. */
export function bakeTriangles(geometry, matrix) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const src = g.attributes.position.array;
  const out = new Float32Array(src.length);
  const v = new THREE.Vector3();
  for (let i = 0; i < src.length; i += 3) {
    v.set(src[i], src[i + 1], src[i + 2]).applyMatrix4(matrix);
    out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z;
  }
  if (matrix.determinant() < 0) flipWindingArray(out);
  return out;
}

/** Convert Y-up triangles to Z-up (what slicers expect) and drop onto the bed at the origin. */
export function toPrintSpace(tris) {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < tris.length; i += 3) {
    const x = tris[i], y = tris[i + 1], z = tris[i + 2];
    tris[i] = x; tris[i + 1] = -z; tris[i + 2] = y;
  }
  for (let i = 0; i < tris.length; i += 3) {
    minX = Math.min(minX, tris[i]); maxX = Math.max(maxX, tris[i]);
    minY = Math.min(minY, tris[i + 1]); maxY = Math.max(maxY, tris[i + 1]);
    minZ = Math.min(minZ, tris[i + 2]);
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  for (let i = 0; i < tris.length; i += 3) { tris[i] -= cx; tris[i + 1] -= cy; tris[i + 2] -= minZ; }
  return tris;
}

export function writeBinarySTL(tris, header = 'Pauldron export') {
  const n = tris.length / 9;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const h = header.slice(0, 79);
  for (let i = 0; i < h.length; i++) dv.setUint8(i, h.charCodeAt(i) & 0x7f);
  dv.setUint32(80, n, true);
  let o = 84;
  for (let t = 0; t < n; t++) {
    const i = t * 9;
    const ax = tris[i], ay = tris[i + 1], az = tris[i + 2];
    const ux = tris[i + 3] - ax, uy = tris[i + 4] - ay, uz = tris[i + 5] - az;
    const vx = tris[i + 6] - ax, vy = tris[i + 7] - ay, vz = tris[i + 8] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
    o += 12;
    for (let k = 0; k < 9; k++) { dv.setFloat32(o, tris[i + k], true); o += 4; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return buf;
}

export function trianglesBounds(tris) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) {
    if (tris[i + k] < min[k]) min[k] = tris[i + k];
    if (tris[i + k] > max[k]) max[k] = tris[i + k];
  }
  return { min, max, size: max.map((v, k) => v - min[k]) };
}

// --- compact geometry serialisation for project files -------------------------------
export function encodeGeometry(g) {
  const ng = g.index ? g.toNonIndexed() : g;
  const welded = mergeVertices(stripToPosition(ng), 1e-4);
  return {
    positions: f32ToB64(welded.attributes.position.array),
    index: welded.index ? u32ToB64(welded.index.array) : null,
  };
}
export function decodeGeometry(d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b64ToF32(d.positions), 3));
  if (d.index) g.setIndex(new THREE.BufferAttribute(b64ToU32(d.index), 1));
  return finishGeometry(g);
}
function stripToPosition(g) {
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', g.attributes.position.clone());
  return o;
}
function bytesToB64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
function b64ToBytes(b64) {
  const s = atob(b64); const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
const f32ToB64 = (a) => bytesToB64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
const u32ToB64 = (a) => bytesToB64(new Uint8Array(new Uint32Array(a).buffer));
const b64ToF32 = (s) => new Float32Array(b64ToBytes(s).buffer);
const b64ToU32 = (s) => new Uint32Array(b64ToBytes(s).buffer);
