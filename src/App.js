import * as THREE from 'three';
import { Viewport } from './view/Viewport.js';
import { MeasureTool } from './view/MeasureTool.js';
import { Mannequin, BONE_LABEL } from './mannequin/Mannequin.js';
import { PieceManager } from './armor/PieceManager.js';
import { BLANKS, buildBlank, buildTestRing } from './armor/blanks.js';
import { analysePiece, clearAnalysis, snugFit } from './armor/clearance.js';
import { defaultMeasurements, PRESETS, MEASUREMENT_BY_KEY } from './core/measurements.js';
import { presetPose, zeroPose, JOINTS } from './core/pose.js';
import { History } from './core/history.js';
import { fmt } from './core/units.js';
import { normaliseImported, finishGeometry, bakeTriangles, toPrintSpace, writeBinarySTL, encodeGeometry, decodeGeometry } from './geo/meshUtils.js';
import { readModelFile } from './io/importers.js';
import { saveFile, makeZip, safeName, probeHost, isSandboxedHost } from './io/download.js';
import { store, idb } from './io/storage.js';
import { toast } from './ui/widgets.js';

export const APP_VERSION = '0.2.0';
const D2R = Math.PI / 180;

export const DEFAULT_SETTINGS = {
  bed: [256, 256, 256],
  padding: 6,          // clearance / padding allowance (mm) between body and armor
  thickness: 3,        // wall thickness for generated blanks & rings (mm)
  snapMove: 5, snapRot: 15, snapScale: 1,
  mannequinColor: '#a4adb8', mannequinOpacity: 1, mannequinVisible: true,
  armorOpacity: 1, showGrid: true,
};

export class App {
  constructor() {
    this.listeners = {};
    this.units = store.get('units', 'mm');
    this.settings = { ...DEFAULT_SETTINGS, ...store.get('settings', {}) };
    this.measurements = { ...defaultMeasurements(), ...store.get('measurements', {}) };
    this.pose = presetPose('apose');
    this.poseSymmetric = true;
    this.projectName = 'Untitled project';
    this.tool = 'move';
    this.space = 'local';
    this.snap = false;
    this.clearanceOn = false;
    this.showBed = false;
    this.xray = false;

    this.vp = new Viewport(document.getElementById('viewport'));
    this.mann = new Mannequin();
    this.mann.build(this.measurements);
    this.mann.applyPose(this.pose);
    this.vp.world.add(this.mann.root);
    this.applyMannequinDisplay();
    this.vp.grid.visible = this.settings.showGrid;
    this.vp.fineGrid.visible = this.settings.showGrid;

    this.pieces = new PieceManager({ getBone: (id) => (id === 'world' || !this.mann.bones[id]) ? this.vp.world : this.mann.bones[id] });
    this.pieces.setGlobalOpacity(this.settings.armorOpacity);
    this.history = new History();
    this.history.onChange = () => this.emit('history');
    this.measure = new MeasureTool(this);
    this._setupBedBox();
    this._wireViewport();
    this.history.reset(this.snapshot());
    probeHost();
    this.vp.setView('persp', new THREE.Vector3(0, this.measurements.height * 0.52, 0), this.measurements.height * 2.35);
  }

  // ---- tiny event bus -------------------------------------------------------------------
  on(evt, fn) { (this.listeners[evt] ??= []).push(fn); }
  emit(evt, data) { for (const fn of this.listeners[evt] ?? []) fn(data); }

  status(msg) { const el = document.getElementById('statusMsg'); if (el) el.textContent = msg; }

  // ---- state / history ----------------------------------------------------------------
  snapshot() {
    return JSON.stringify({ m: this.measurements, pose: this.pose, pieces: this.pieces.serialize() });
  }
  applySnapshot(json) {
    const s = JSON.parse(json);
    this._clearAllAnalysis();
    const mChanged = JSON.stringify(s.m) !== JSON.stringify(this.measurements);
    this.measurements = s.m;
    if (mChanged) { this.mann.build(this.measurements); store.set('measurements', this.measurements); }
    this.pose = s.pose;
    this.mann.applyPose(this.pose);
    this.pieces.applyAll(s.pieces);
    this._refreshGizmo();
    this.emit('measurements'); this.emit('pose'); this.emit('pieces'); this.emit('selection');
    this._afterChange();
  }
  commit(label = '') {
    if (this.history.push(this.snapshot(), label)) this.scheduleAutosave();
    this._afterChange();
  }
  undo() { const s = this.history.undo(); if (s) { this.applySnapshot(s.json); this.status(`Undo ${s.label}`); } }
  redo() { const s = this.history.redo(); if (s) { this.applySnapshot(s.json); this.status(`Redo ${s.label}`); } }

  _afterChange() {
    if (this.clearanceOn) this._scheduleAnalysis();
    this._updateBedBox();
    this.emit('status');
  }

  // ---- units & settings -----------------------------------------------------------------
  setUnits(u) { this.units = u; store.set('units', u); this.measure.refreshText(); this.emit('units'); this.emit('status'); }
  updateSettings(patch) {
    Object.assign(this.settings, patch);
    store.set('settings', this.settings);
    this.applyMannequinDisplay();
    this.pieces.setGlobalOpacity(this.settings.armorOpacity);
    this.vp.grid.visible = this.vp.fineGrid.visible = this.settings.showGrid;
    this._applySnap();
    this._afterChange();
    this.emit('settings');
  }
  applyMannequinDisplay() {
    const s = this.settings;
    this.mann.setDisplay({ visible: s.mannequinVisible, opacity: s.mannequinOpacity, color: s.mannequinColor });
  }

  // ---- measurements -----------------------------------------------------------------------
  setMeasurement(key, mm, commit = true) {
    if (!isFinite(mm) || mm <= 0) return;
    this.measurements = { ...this.measurements, [key]: Math.round(mm * 10) / 10 };
    this._rebuildMannequin();
    if (commit) this.commit(`${MEASUREMENT_BY_KEY[key]?.label ?? key}`);
  }
  setAllMeasurements(values, label = 'Measurements') {
    this.measurements = { ...defaultMeasurements(), ...values };
    this._rebuildMannequin();
    this.commit(label);
  }
  applyPreset(key) { this.setAllMeasurements(PRESETS[key].values, PRESETS[key].label); }
  _rebuildMannequin() {
    this._clearAllAnalysis();
    this.mann.build(this.measurements);
    store.set('measurements', this.measurements);
    this.emit('measurements');
    this._updateBedBox();
  }
  showGuide(key) { this.mann.showGuide(key); }
  hideGuide() { this.mann.hideGuide(); }

  // ---- pose -------------------------------------------------------------------------------
  setPoseValue(jointKey, axis, deg, commit = false) {
    const p = structuredClone(this.pose);
    const apply = (k) => { p[k] = { ...p[k], [axis]: deg }; };
    apply(jointKey);
    if (this.poseSymmetric && /\.(L|R)$/.test(jointKey)) apply(jointKey.endsWith('.L') ? jointKey.replace(/L$/, 'R') : jointKey.replace(/R$/, 'L'));
    this.pose = p;
    this.mann.applyPose(p);
    this._updateBedBox();
    if (commit) this.commit('Pose');
    else if (this.clearanceOn) this._scheduleAnalysis();
    this.emit('pose-live');
  }
  applyPosePreset(key) {
    this.pose = presetPose(key);
    this.mann.applyPose(this.pose);
    this.commit('Pose preset');
    this.emit('pose');
  }

  // ---- selection & tools ----------------------------------------------------------------
  select(id) {
    this.pieces.select(id);
    this._refreshGizmo();
    this._updateBedBox();
    this.emit('selection');
    this.emit('status');
  }
  setTool(t) {
    this.tool = t;
    if (t === 'measure') { this.measure.setActive(true); this.vp.transform.detach(); this._hint('Measure: click two points on the body or armor · Esc clears'); }
    else { this.measure.setActive(false); this._hint(''); this._refreshGizmo(); }
    this.emit('tool');
  }
  toggleSpace() { this.space = this.space === 'local' ? 'world' : 'local'; this.vp.transform.setSpace(this.space); this.emit('tool'); }
  toggleSnap() { this.snap = !this.snap; this._applySnap(); this.emit('tool'); }
  _applySnap() {
    const tc = this.vp.transform, s = this.settings;
    tc.setTranslationSnap(this.snap ? s.snapMove : null);
    tc.setRotationSnap(this.snap ? s.snapRot * D2R : null);
    tc.setScaleSnap(this.snap ? s.snapScale / 100 : null);
  }
  _refreshGizmo() {
    const tc = this.vp.transform;
    const it = this.pieces.selected;
    if (!it || it.data.locked || !it.data.visible || !['move', 'rotate', 'scale'].includes(this.tool)) { tc.detach(); return; }
    tc.setMode({ move: 'translate', rotate: 'rotate', scale: 'scale' }[this.tool]);
    tc.setSpace(this.tool === 'scale' ? 'local' : this.space);
    tc.attach(it.group);
  }
  _hint(text) {
    const el = document.getElementById('vpHint');
    el.textContent = text; el.classList.toggle('show', !!text);
  }

  _wireViewport() {
    const vp = this.vp;
    vp.pickables = () => [...this.pieces.meshes(), ...(this.settings.mannequinVisible ? this.mann.parts.map(p => p.mesh) : [])];
    vp.addEventListener('pick', (e) => {
      const hit = e.detail.hit;
      if (this.tool === 'measure') {
        if (!hit) return;
        const d = this.measure.addPoint(hit.point);
        if (d !== null) this.status(`Distance ${fmt(d, this.units)}`);
        else {
          const pid = hit.object.userData.pieceId;
          if (pid) {
            const gap = this.mann.makeDistanceFn()(hit.point.x, hit.point.y, hit.point.z);
            this.status(`First point set · gap to body here ≈ ${fmt(Math.max(0, gap.d), this.units)}${gap.d < 0 ? ' (inside the body!)' : ''}`);
          } else this.status('First point set — click the second point');
        }
        return;
      }
      const pid = hit?.object.userData.pieceId;
      if (pid) this.select(pid);
      else {
        this.select(null);
        if (hit?.object.userData.isBody) this.status(`${BONE_LABEL[hit.object.userData.boneId] ?? 'Body'} · click a part to select it`);
      }
    });
    vp.addEventListener('dblpick', (e) => {
      const pid = e.detail.hit.object.userData.pieceId;
      if (pid) { this.select(pid); this.frameSelection(); }
    });
    let lastLive = 0;
    vp.addEventListener('transform-change', () => {
      const it = this.pieces.selected; if (!it) return;
      this.pieces.readTransform(it.data.id);
      this._updateBedBox();
      const now = performance.now();
      if (now - lastLive > 60) { lastLive = now; this.emit('piece-live'); }
    });
    vp.addEventListener('transform-end', () => {
      const it = this.pieces.selected; if (!it) return;
      this.pieces.readTransform(it.data.id);
      this.commit({ move: 'Move', rotate: 'Rotate', scale: 'Scale' }[this.tool] ?? 'Transform');
      this.emit('piece-live');
    });
    vp.addEventListener('camera-change', () => this.emit('camera'));
  }

  frameSelection() {
    const it = this.pieces.selected;
    const box = it ? new THREE.Box3().setFromObject(it.mesh) : new THREE.Box3().setFromObject(this.mann.root);
    this.vp.frameBox(box);
  }
  frameAll() {
    const box = new THREE.Box3().setFromObject(this.mann.root);
    for (const m of this.pieces.meshes()) box.expandByObject(m);
    this.vp.frameBox(box);
  }

  // ---- piece operations -----------------------------------------------------------------
  updatePiece(id, patch, label) {
    this.pieces.update(id, patch);
    if (label !== false) this.commit(label ?? 'Edit part');
    this.emit('pieces');
  }
  deleteSelected() {
    const it = this.pieces.selected; if (!it) return;
    const name = it.data.name;
    this.vp.transform.detach();
    this.pieces.remove(it.data.id);
    this.pieces.pruneGeometries();
    this.select(null);
    this.commit(`Delete ${name}`);
    this.emit('pieces');
  }
  duplicateSelected() {
    const it = this.pieces.selected; if (!it) return;
    const d = structuredClone(it.data);
    delete d.id; d.twin = null; d.name = d.name + ' copy';
    d.pos = [d.pos[0] + 40, d.pos[1], d.pos[2]];
    const n = this.pieces.create(d);
    this.select(n.data.id);
    this.commit('Duplicate');
    this.emit('pieces');
  }
  mirrorSelected() {
    const it = this.pieces.selected; if (!it) return;
    if (it.data.twin) { toast('This part already has a linked mirror.', 'warn'); return; }
    const twin = this.pieces.mirror(it.data.id);
    this.commit('Mirror');
    this.emit('pieces');
    toast(`Linked mirror created: ${twin.data.name}. Edits to either side now apply to both.`, 'ok');
  }
  unlinkSelected() {
    const it = this.pieces.selected; if (!it) return;
    this.pieces.unlink(it.data.id);
    this.commit('Unlink mirror');
    this.emit('pieces');
  }
  attachSelected(boneId) {
    const it = this.pieces.selected; if (!it) return;
    if (boneId === 'auto') boneId = this.nearestBone(it);
    this.pieces.reattach(it.data.id, boneId);
    const t = it.data.twin && this.pieces.get(it.data.twin);
    if (t) { this.pieces.reattach(t.data.id, mirrorBone(boneId)); this.pieces.syncTwin(it.data.id); }
    this.commit('Attach');
    this.emit('pieces');
    this.status(`${it.data.name} now follows ${BONE_LABEL[boneId] ?? 'the world'}`);
  }
  nearestBone(item) {
    const c = new THREE.Box3().setFromObject(item.mesh).getCenter(new THREE.Vector3());
    const r = this.mann.makeDistanceFn()(c.x, c.y, c.z);
    return r.part && r.d < 250 ? r.part.bone : 'world';
  }
  resetScale() {
    const it = this.pieces.selected; if (!it) return;
    this.updatePiece(it.data.id, { scale: [1, 1, 1] }, 'Reset scale');
  }
  /** Scale every part about the floor origin (handy when a whole pre-aligned set is the wrong size). */
  scaleAll(factor) {
    const all = [...this.pieces.items.values()];
    for (const it of all) {
      const parentW = it.group.parent.matrixWorld;
      const W = new THREE.Matrix4().makeScale(factor, factor, factor).multiply(it.group.matrixWorld);
      const L = parentW.clone().invert().multiply(W);
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      L.decompose(p, q, s);
      it.data.pos = p.toArray(); it.data.quat = q.toArray(); it.data.scale = s.toArray();
    }
    for (const it of all) this.pieces.update(it.data.id, { pos: it.data.pos, quat: it.data.quat, scale: it.data.scale });
    this.commit(`Scale all ${Math.round(factor * 1000) / 10}%`);
    this.emit('pieces');
  }

  addBlank(key) {
    const def = BLANKS.find(b => b.key === key);
    const geo = buildBlank(key, this.mann, { clearance: this.settings.padding, thickness: this.settings.thickness });
    const src = this._addWorldRestGeometry(geo, def.label + (def.mirror ? ' L' : ''), def.bone, 'blank');
    if (def.mirror) this.pieces.mirror(src.data.id);
    this.select(src.data.id);
    this.commit(`Add ${def.label}`);
    this.emit('pieces');
    this.status(`${def.label} added with ${fmt(this.settings.padding, this.units)} padding. Scale it, or use it as a test-fit reference.`);
  }
  addTestRing(measureKey) {
    const { geometry, bone } = buildTestRing(measureKey, this.mann, { clearance: this.settings.padding, thickness: Math.max(1.6, this.settings.thickness * 0.7) });
    const label = MEASUREMENT_BY_KEY[measureKey].label;
    const it = this._addWorldRestGeometry(geometry, `Test ring · ${label}`, bone, 'ring');
    this.select(it.data.id);
    this.commit('Add test ring');
    this.emit('pieces');
    toast(`Test ring for ${label.toLowerCase()} added. Print it before committing to a full part.`, 'ok');
  }
  /** Geometry built in world rest-pose coords -> centred piece attached to a bone. */
  _addWorldRestGeometry(geo, name, bone, source) {
    geo.computeBoundingBox();
    const c = geo.boundingBox.getCenter(new THREE.Vector3());
    geo.translate(-c.x, -c.y, -c.z);
    const finished = finishGeometry(geo);
    const key = this.pieces.addGeometry(finished, { name, source });
    const piv = this.mann.pivots[bone] ?? new THREE.Vector3();
    const local = c.clone().sub(piv);
    // bone frames have identity rotation in rest pose, so world-rest offsets are bone-local
    return this.pieces.create({ name, geom: key, bone, pos: local.toArray() });
  }

  async importFiles(files, opts) {
    const created = [];
    let i = 0;
    for (const f of files) {
      const { geometry, center } = normaliseImported(f.geometry, { unit: f.unit, upAxis: f.up });
      const key = this.pieces.addGeometry(geometry, { name: f.name, source: f.ext });
      const pos = opts.keepPositions ? center.toArray() : [((i++) - (files.length - 1) / 2) * 120, this.mann.d.chestY, this.mann.d.chestB + 120];
      const it = this.pieces.create({ name: f.name, geom: key, bone: 'world', pos });
      if (opts.attach && opts.attach !== 'world') {
        const bone = opts.attach === 'auto' ? this.nearestBone(it) : opts.attach;
        if (bone !== 'world') this.pieces.reattach(it.data.id, bone);
      }
      created.push(it);
    }
    if (!created.length) return;
    this.select(created[created.length - 1].data.id);
    this.commit(created.length > 1 ? `Import ${created.length} parts` : `Import ${created[0].data.name}`);
    this.emit('pieces');
    if (opts.keepPositions) this.frameAll(); else this.frameSelection();
    return created;
  }

  // ---- clearance analysis ----------------------------------------------------------------
  toggleClearance(on = !this.clearanceOn) {
    this.clearanceOn = on;
    if (on) this.runAnalysis(); else { this._clearAllAnalysis(); this.status('Clearance check off'); }
    this.emit('tool'); this.emit('pieces');
  }
  runAnalysis() {
    const results = [];
    for (const it of this.pieces.items.values()) {
      if (!it.data.visible) { clearAnalysis(it); continue; }
      results.push({ name: it.data.name, ...analysePiece(it, this.mann, this.settings.padding) });
    }
    const bad = results.filter(r => r.inside > 0), tight = results.filter(r => r.inside === 0 && r.tight > 0);
    this.status(results.length ? `Clearance check: ${bad.length} part(s) intersect the body, ${tight.length} tighter than ${fmt(this.settings.padding, this.units)} padding` : 'Clearance check: no parts');
    this.emit('analysis');
  }
  _scheduleAnalysis() { clearTimeout(this._anT); this._anT = setTimeout(() => this.clearanceOn && this.runAnalysis(), 120); }
  _clearAllAnalysis() { for (const it of this.pieces.items.values()) clearAnalysis(it); }

  snugFitSelected(axes) {
    const it = this.pieces.selected; if (!it) return;
    const r = snugFit(it, this.mann, { axes, padding: this.settings.padding });
    if (r.error) { toast(r.error, 'warn', 5000); return; }
    this.pieces.update(it.data.id, { pos: r.pos, scale: r.scale });
    this.commit('Snug fit');
    this.emit('pieces'); this.emit('piece-live');
    const pct = r.scale.map(v => `${(v * 100).toFixed(1)}%`);
    toast(`Snug fit: scale now ${pct.join(' / ')} (X/Y/Z), keeping ${fmt(this.settings.padding, this.units)} from the body.`, 'ok');
  }

  // ---- print bed ------------------------------------------------------------------------
  bedFit(id) {
    const s = this.pieces.size(id).toArray().sort((a, b) => b - a);
    const bed = [...this.settings.bed].sort((a, b) => b - a);
    const fits = s.every((v, i) => v <= bed[i] + 0.01);
    const pieces = fits ? 1 : s.reduce((n, v, i) => n * Math.max(1, Math.ceil(v / bed[i])), 1);
    return { fits, size: s, pieces };
  }
  toggleBed(on = !this.showBed) { this.showBed = on; this._updateBedBox(); this.emit('tool'); }
  _setupBedBox() {
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.bedBox = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x4cc38a, transparent: true, opacity: 0.9 }));
    const fill = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x4cc38a, transparent: true, opacity: 0.06, depthWrite: false }));
    this.bedBox.add(fill);
    this.bedBox.visible = false;
    this.vp.overlay.add(this.bedBox);
  }
  _updateBedBox() {
    const it = this.pieces.selected;
    if (!this.showBed || !it || !it.data.visible) { this.bedBox.visible = false; return; }
    it.group.updateMatrixWorld(true);
    const bb = it.mesh.geometry.boundingBox;
    const center = bb.getCenter(new THREE.Vector3()).applyMatrix4(it.group.matrixWorld);
    const q = new THREE.Quaternion(); it.group.getWorldQuaternion(q);
    // give the biggest bed axis to the biggest part axis, so the box shows the best orientation
    const size = this.pieces.size(it.data.id).toArray();
    const order = [0, 1, 2].sort((a, b) => size[b] - size[a]);
    const bed = [...this.settings.bed].sort((a, b) => b - a);
    const dims = [0, 0, 0]; order.forEach((axis, i) => { dims[axis] = bed[i]; });
    const fit = this.bedFit(it.data.id);
    this.bedBox.material.color.set(fit.fits ? 0x4cc38a : 0xff5a5a);
    this.bedBox.children[0].material.color.set(fit.fits ? 0x4cc38a : 0xff5a5a);
    this.bedBox.position.copy(center);
    this.bedBox.quaternion.copy(q);
    this.bedBox.scale.set(...dims);
    this.bedBox.visible = true;
  }

  // ---- export ---------------------------------------------------------------------------
  /** Rest-pose, Z-up, millimetre triangles for a piece. */
  printTriangles(id) {
    const it = this.pieces.get(id);
    return this.mann.withRestPose(() => {
      it.group.updateMatrixWorld(true);
      const geo = this.pieces.geometryFor(it.data.geom, it.data.mirrored);
      return toPrintSpace(bakeTriangles(geo, it.group.matrixWorld));
    });
  }
  async exportPieces(ids, { combine = false, sheet = true, zipName } = {}) {
    if (!ids.length) { toast('Nothing to export.', 'warn'); return; }
    const files = {};
    const used = new Set();
    const uniq = (n) => { let s = n, i = 2; while (used.has(s)) s = `${n}_${i++}`; used.add(s); return s; };
    if (combine) {
      const all = ids.map(id => this.mann.withRestPose(() => {
        const it = this.pieces.get(id); it.group.updateMatrixWorld(true);
        return bakeTriangles(this.pieces.geometryFor(it.data.geom, it.data.mirrored), it.group.matrixWorld);
      }));
      const n = all.reduce((a, t) => a + t.length, 0);
      const merged = new Float32Array(n); let o = 0; for (const t of all) { merged.set(t, o); o += t.length; }
      // keep relative placement; just switch to Z-up and drop to the bed
      files[`${safeName(zipName || this.projectName)}_combined.stl`] = writeBinarySTL(toPrintSpace(merged), 'Pauldron combined export');
    } else {
      for (const id of ids) {
        const it = this.pieces.get(id);
        files[uniq(safeName(it.data.name)) + '.stl'] = writeBinarySTL(this.printTriangles(id), `Pauldron: ${it.data.name}`.slice(0, 79));
      }
    }
    const names = Object.keys(files);
    let result;
    if (names.length === 1 && !sheet) {
      result = await saveFile(names[0], files[names[0]]);
    } else {
      if (sheet) files['scale_sheet.csv'] = this.scaleSheetCSV(ids);
      result = await saveFile(`${safeName(zipName || this.projectName)}_stl.zip`, makeZip(files));
    }
    if (result.ok) toast(`Exported ${names.length} STL file${names.length > 1 ? 's' : ''}${isSandboxedHost() && names.length === 1 && !sheet ? ' (zipped)' : ''}${result.path ? ` to ${result.path}` : ''}.`, 'ok');
  }
  scaleSheetCSV(ids = [...this.pieces.items.keys()]) {
    const rows = [['Part', 'Attached to', 'Scale X %', 'Scale Y %', 'Scale Z %', 'Width mm', 'Height mm', 'Depth mm', 'Fits bed', 'Est. pieces', 'Mirror of']];
    for (const id of ids) {
      const it = this.pieces.get(id), d = it.data;
      const s = this.pieces.size(id), f = this.bedFit(id);
      const twin = d.twin && d.mirrored ? this.pieces.get(d.twin)?.data.name ?? '' : '';
      rows.push([d.name, BONE_LABEL[d.bone] ?? 'World', ...d.scale.map(v => (v * 100).toFixed(2)), s.x.toFixed(1), s.y.toFixed(1), s.z.toFixed(1), f.fits ? 'yes' : 'no', f.pieces, twin]);
    }
    const head = `# Pauldron scale sheet · ${this.projectName} · bed ${this.settings.bed.join('x')} mm · height ${this.measurements.height} mm\n`;
    return head + rows.map(r => r.map(c => /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c).join(',')).join('\n') + '\n';
  }
  async exportMannequin(rest = false) {
    const run = () => {
      const chunks = this.mann.parts.map(p => { p.mesh.updateMatrixWorld(true); return bakeTriangles(p.mesh.geometry, p.mesh.matrixWorld); });
      const n = chunks.reduce((a, c) => a + c.length, 0), out = new Float32Array(n); let o = 0;
      for (const c of chunks) { out.set(c, o); o += c.length; }
      return out;
    };
    const tris = rest ? this.mann.withRestPose(run) : run();
    // keep floor at z=0 and the body centred
    const res = await saveFile('mannequin.stl', writeBinarySTL(toPrintSpace(tris), 'Pauldron mannequin'));
    if (res.ok) toast('Mannequin exported (1:1 scale, millimetres).', 'ok');
  }

  // ---- project files --------------------------------------------------------------------
  projectData() {
    const pieces = this.pieces.serialize();
    const geomKeys = [...new Set(pieces.map(p => p.geom))];
    this._geoCache ??= new Map();
    const geometries = {};
    for (const k of geomKeys) {
      if (!this._geoCache.has(k)) {
        const g = this.pieces.geoms.get(k);
        this._geoCache.set(k, { name: g.name, source: g.source, ...encodeGeometry(g.geometry) });
      }
      geometries[k] = this._geoCache.get(k);
    }
    return {
      format: 'pauldron-project', version: 1, app: APP_VERSION, saved: new Date().toISOString(),
      name: this.projectName, units: this.units, measurements: this.measurements, pose: this.pose,
      settings: { bed: this.settings.bed, padding: this.settings.padding, thickness: this.settings.thickness },
      pieces, geometries,
    };
  }
  async saveProject() {
    const data = JSON.stringify(this.projectData());
    const r = await saveFile(`${safeName(this.projectName)}.pauldron`, data);
    if (r.ok) toast(`Project saved${r.path ? ` to ${r.path}` : ''}.`, 'ok');
  }
  loadProjectData(p, { silent = false } = {}) {
    if (p?.format !== 'pauldron-project') throw new Error('That file is not a Pauldron project.');
    this.select(null);
    this._clearAllAnalysis();
    this.pieces.clear();
    this.pieces.geoms.clear();
    this._geoCache = new Map();
    for (const [k, g] of Object.entries(p.geometries ?? {})) {
      this.pieces.addGeometry(decodeGeometry(g), { key: k, name: g.name, source: g.source });
      this._geoCache.set(k, g);
    }
    this.projectName = p.name || 'Untitled project';
    if (p.settings) this.updateSettings({ ...p.settings });
    if (p.units) this.setUnits(p.units);
    this.measurements = { ...defaultMeasurements(), ...p.measurements };
    this.mann.build(this.measurements);
    store.set('measurements', this.measurements);
    this.pose = { ...zeroPose(), ...p.pose };
    this.mann.applyPose(this.pose);
    this.pieces.applyAll(p.pieces ?? []);
    this.history.reset(this.snapshot());
    this.emit('measurements'); this.emit('pose'); this.emit('pieces'); this.emit('selection'); this.emit('project');
    this._afterChange();
    if (!silent) toast(`Opened ${this.projectName}.`, 'ok');
  }
  newProject() {
    this.select(null);
    this.pieces.clear(); this.pieces.geoms.clear(); this._geoCache = new Map();
    this.projectName = 'Untitled project';
    this.history.reset(this.snapshot());
    this.emit('pieces'); this.emit('project'); this.emit('selection');
    this.scheduleAutosave();
  }
  renameProject(name) { this.projectName = name || 'Untitled project'; this.emit('project'); this.scheduleAutosave(); }

  scheduleAutosave() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => {
      try { idb.set('autosave', JSON.stringify(this.projectData())).catch(() => {}); } catch { /* storage unavailable */ }
    }, 1500);
  }
  async readAutosave() {
    try { const s = await idb.get('autosave'); return s ? JSON.parse(s) : null; } catch { return null; }
  }
}

function mirrorBone(id) { return id.endsWith('.L') ? id.slice(0, -1) + 'R' : id.endsWith('.R') ? id.slice(0, -1) + 'L' : id; }

export { JOINTS };
