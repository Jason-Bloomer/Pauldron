import * as THREE from 'three';
import { mirrorGeometryX } from '../geo/meshUtils.js';
import { mirrorBoneId } from '../mannequin/Mannequin.js';

export const PALETTE = ['#5b8fd9', '#d9a441', '#6fb36b', '#d9734f', '#9a7fd1', '#3fb0ac', '#d46a9c', '#c9b458'];

let idCounter = 1;
export const newId = (prefix = 'p') => `${prefix}${Date.now().toString(36)}${(idCounter++).toString(36)}`;

/**
 * Owns armor pieces: their data records (serialisable, undoable) and the three.js objects
 * that render them. Geometry is stored once per source and shared by duplicates/mirrors.
 */
export class PieceManager extends EventTarget {
  constructor({ getBone }) {
    super();
    this.getBone = getBone;           // (boneId) -> THREE.Object3D
    this.geoms = new Map();           // key -> { geometry, mirroredGeometry, name, source }
    this.items = new Map();           // id -> { data, group, mesh, box, bed }
    this.selectedId = null;
    this.xray = false;
    this.globalOpacity = 1;
  }

  // ---- geometry library ---------------------------------------------------------------
  addGeometry(geometry, meta = {}) {
    const key = meta.key ?? newId('g');
    geometry.computeBoundingBox();
    this.geoms.set(key, { geometry, mirroredGeometry: null, name: meta.name ?? 'part', source: meta.source ?? 'import' });
    return key;
  }
  geometryFor(key, mirrored) {
    const g = this.geoms.get(key);
    if (!g) return null;
    if (!mirrored) return g.geometry;
    if (!g.mirroredGeometry) g.mirroredGeometry = mirrorGeometryX(g.geometry);
    return g.mirroredGeometry;
  }
  pruneGeometries() {
    const used = new Set([...this.items.values()].map(i => i.data.geom));
    for (const [k, g] of this.geoms) if (!used.has(k) && !this._keep?.has(k)) {
      g.geometry.dispose(); g.mirroredGeometry?.dispose(); this.geoms.delete(k);
    }
  }

  // ---- pieces -------------------------------------------------------------------------
  list() { return [...this.items.values()].map(i => i.data); }
  get(id) { return this.items.get(id); }
  get selected() { return this.selectedId ? this.items.get(this.selectedId) : null; }

  create(data) {
    const d = {
      name: 'Part', bone: 'world', pos: [0, 0, 0], quat: [0, 0, 0, 1], scale: [1, 1, 1],
      color: PALETTE[this.items.size % PALETTE.length], opacity: 1, visible: true, locked: false,
      mirrored: false, twin: null, ...data,
    };
    d.id = d.id ?? newId();
    const geo = this.geometryFor(d.geom, d.mirrored);
    if (!geo) throw new Error(`Missing geometry ${d.geom}`);
    const group = new THREE.Group();
    group.name = `piece:${d.id}`;
    group.userData.pieceId = d.id;
    const mat = new THREE.MeshStandardMaterial({ color: d.color, metalness: 0.35, roughness: 0.42, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.pieceId = d.id;
    group.add(mesh);
    const box = makeBoxLines(geo.boundingBox, 0x4da3ff);
    box.visible = false;
    group.add(box);
    const item = { data: d, group, mesh, box, bed: null };
    this.items.set(d.id, item);
    this._attach(item, d.bone);
    this._applyTransform(item);
    this._applyLook(item);
    this.dispatchEvent(new CustomEvent('changed'));
    return item;
  }

  remove(id) {
    const it = this.items.get(id);
    if (!it) return;
    if (it.data.twin && this.items.get(it.data.twin)) this.items.get(it.data.twin).data.twin = null;
    it.group.removeFromParent();
    it.mesh.material.dispose();
    if (it.mesh.geometry.userData.ownedBy === id) it.mesh.geometry.dispose();
    it.box.geometry.dispose();
    this.items.delete(id);
    if (this.selectedId === id) this.selectedId = null;
    this.dispatchEvent(new CustomEvent('changed'));
  }

  clear() { for (const id of [...this.items.keys()]) this.remove(id); }

  _attach(item, boneId) {
    const parent = this.getBone(boneId);
    parent.add(item.group);
  }

  /** Re-parent keeping the world transform (like Armorsmith's "attach to bone"). */
  reattach(id, boneId) {
    const it = this.items.get(id);
    if (!it) return;
    const parent = this.getBone(boneId);
    parent.attach(it.group);
    it.data.bone = boneId;
    this.readTransform(id);
  }

  _applyTransform(item) {
    const d = item.data, g = item.group;
    g.position.fromArray(d.pos);
    g.quaternion.fromArray(d.quat);
    g.scale.fromArray(d.scale);
    g.updateMatrixWorld(true);
  }

  _applyLook(item) {
    const d = item.data, m = item.mesh.material;
    item.group.visible = d.visible;
    if (!item.analysis) m.color.set(d.color);
    const op = Math.min(d.opacity, this.xray ? 0.35 : 1) * this.globalOpacity;
    m.opacity = op;
    m.transparent = op < 0.999;
    m.depthWrite = op > 0.6;
    m.needsUpdate = true;
  }

  /** Copy the live object transform back into the data record (after gizmo drags). */
  readTransform(id) {
    const it = this.items.get(id);
    const g = it.group;
    it.data.pos = g.position.toArray().map(round4);
    it.data.quat = g.quaternion.toArray().map(v => +v.toFixed(7));
    it.data.scale = g.scale.toArray().map(v => +v.toFixed(5));
    this.syncTwin(id);
  }

  update(id, patch) {
    const it = this.items.get(id);
    if (!it) return;
    Object.assign(it.data, patch);
    if (patch.bone && it.group.parent !== this.getBone(patch.bone)) this._attach(it, patch.bone);
    this._applyTransform(it);
    this._applyLook(it);
    if ('pos' in patch || 'quat' in patch || 'scale' in patch) this.syncTwin(id);
    if ('color' in patch || 'name' in patch || 'visible' in patch || 'locked' in patch || 'opacity' in patch) this.syncTwinLook(id, patch);
    this.dispatchEvent(new CustomEvent('changed', { detail: { id } }));
  }

  // ---- mirroring -----------------------------------------------------------------------
  mirror(id) {
    const src = this.items.get(id);
    if (!src) return null;
    if (src.data.twin && this.items.get(src.data.twin)) return this.items.get(src.data.twin);
    const d = src.data;
    const twin = this.create({
      name: mirrorName(d.name), geom: d.geom, mirrored: !d.mirrored, bone: mirrorBoneId(d.bone),
      color: d.color, opacity: d.opacity, twin: d.id, pos: d.pos, quat: d.quat, scale: d.scale,
    });
    d.twin = twin.data.id;
    this.syncTwin(id);
    return twin;
  }
  unlink(id) {
    const it = this.items.get(id);
    if (!it?.data.twin) return;
    const t = this.items.get(it.data.twin);
    if (t) t.data.twin = null;
    it.data.twin = null;
    this.dispatchEvent(new CustomEvent('changed'));
  }
  syncTwin(id) {
    const it = this.items.get(id);
    const t = it?.data.twin && this.items.get(it.data.twin);
    if (!t) return;
    const [x, y, z] = it.data.pos, [qx, qy, qz, qw] = it.data.quat;
    t.data.pos = [-x, y, z];
    t.data.quat = [qx, -qy, -qz, qw];
    t.data.scale = [...it.data.scale];
    this._applyTransform(t);
  }
  syncTwinLook(id, patch) {
    const it = this.items.get(id);
    const t = it?.data.twin && this.items.get(it.data.twin);
    if (!t) return;
    for (const k of ['color', 'visible', 'locked', 'opacity']) if (k in patch) t.data[k] = patch[k];
    this._applyLook(t);
  }

  // ---- selection & display --------------------------------------------------------------
  select(id) {
    if (this.selectedId && this.items.get(this.selectedId)) {
      const prev = this.items.get(this.selectedId);
      prev.box.visible = false;
      prev.mesh.material.emissive.set(0x000000);
    }
    this.selectedId = id && this.items.has(id) ? id : null;
    const it = this.selected;
    if (it) {
      it.box.visible = true;
      it.mesh.material.emissive.set(0x0b2240);
    }
    this.dispatchEvent(new CustomEvent('selection', { detail: { id: this.selectedId } }));
  }
  setXray(on) { this.xray = on; for (const it of this.items.values()) this._applyLook(it); }
  setGlobalOpacity(v) { this.globalOpacity = v; for (const it of this.items.values()) this._applyLook(it); }
  meshes() { return [...this.items.values()].filter(i => i.data.visible).map(i => i.mesh); }

  // ---- state -------------------------------------------------------------------------
  serialize() { return this.list().map(d => JSON.parse(JSON.stringify(d))); }

  /** Make the scene match a list of piece records (used by undo/redo and project load). */
  applyAll(list) {
    const keep = new Set(list.map(d => d.id));
    for (const id of [...this.items.keys()]) if (!keep.has(id)) this.remove(id);
    for (const d of list) {
      const it = this.items.get(d.id);
      if (!it) { this.create(JSON.parse(JSON.stringify(d))); continue; }
      const needsGeo = it.data.geom !== d.geom || it.data.mirrored !== d.mirrored;
      it.data = JSON.parse(JSON.stringify(d));
      if (needsGeo) { it.mesh.geometry = this.geometryFor(d.geom, d.mirrored); replaceBox(it); }
      if (it.group.parent !== this.getBone(d.bone)) this._attach(it, d.bone);
      this._applyTransform(it);
      this._applyLook(it);
    }
    if (this.selectedId && !this.items.has(this.selectedId)) this.select(null);
    else if (this.selectedId) this.select(this.selectedId);
    this.dispatchEvent(new CustomEvent('changed'));
  }

  /** Local-space size (mm) of the piece after scale. */
  size(id) {
    const it = this.items.get(id);
    const bb = it.mesh.geometry.boundingBox;
    const s = bb.getSize(new THREE.Vector3());
    return new THREE.Vector3(s.x * Math.abs(it.data.scale[0]), s.y * Math.abs(it.data.scale[1]), s.z * Math.abs(it.data.scale[2]));
  }
}

const round4 = (v) => +v.toFixed(4);

function mirrorName(n) {
  if (/\bL\b/.test(n)) return n.replace(/\bL\b/, 'R');
  if (/\bR\b/.test(n)) return n.replace(/\bR\b/, 'L');
  if (/left/i.test(n)) return n.replace(/left/i, m => m[0] === 'L' ? 'Right' : 'right');
  if (/right/i.test(n)) return n.replace(/right/i, m => m[0] === 'R' ? 'Left' : 'left');
  return `${n} (mirror)`;
}

function makeBoxLines(bb, color) {
  const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
  const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85, depthTest: true }));
  const s = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
  l.scale.copy(s).addScalar(2); l.position.copy(c);
  l.userData.isHelper = true;
  return l;
}
function replaceBox(it) {
  const s = it.mesh.geometry.boundingBox.getSize(new THREE.Vector3()), c = it.mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
  it.box.scale.copy(s).addScalar(2); it.box.position.copy(c);
}
