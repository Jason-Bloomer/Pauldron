import * as THREE from 'three';
import { fmt } from '../core/units.js';

/** Click two points on anything (body or armor) to measure the straight-line distance. */
export class MeasureTool {
  constructor(app) {
    this.app = app;
    this.active = false;
    this.items = []; // { a, b, line, label }
    this.pending = null;
    this.group = new THREE.Group();
    app.vp.overlay.add(this.group);
    this.mat = new THREE.LineBasicMaterial({ color: 0xff4f8b, depthTest: false });
    this.dotGeo = new THREE.SphereGeometry(4, 12, 8);
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xff4f8b, depthTest: false });
    app.vp.beforeRender.push(() => this.updateLabels());
  }
  setActive(on) {
    this.active = on;
    if (!on) this.pending && this._dropPending();
  }
  addPoint(p) {
    const dot = new THREE.Mesh(this.dotGeo, this.dotMat);
    dot.position.copy(p); dot.renderOrder = 1000;
    this.group.add(dot);
    if (!this.pending) { this.pending = { a: p.clone(), dots: [dot] }; return null; }
    const a = this.pending.a, b = p.clone();
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), this.mat);
    line.renderOrder = 1000;
    this.group.add(line);
    const label = document.createElement('div');
    label.className = 'm-label';
    document.getElementById('vpOverlay').appendChild(label);
    const item = { a, b, line, label, dots: [...this.pending.dots, dot] };
    this.items.push(item);
    this.pending = null;
    this.refreshText();
    return a.distanceTo(b);
  }
  _dropPending() { for (const d of this.pending.dots) d.removeFromParent(); this.pending = null; }
  clear() {
    if (this.pending) this._dropPending();
    for (const it of this.items) { it.line.removeFromParent(); it.line.geometry.dispose(); it.label.remove(); it.dots.forEach(d => d.removeFromParent()); }
    this.items = [];
  }
  refreshText() { for (const it of this.items) it.label.textContent = fmt(it.a.distanceTo(it.b), this.app.units); }
  updateLabels() {
    for (const it of this.items) {
      const mid = it.a.clone().add(it.b).multiplyScalar(0.5);
      const s = this.app.vp.project(mid);
      it.label.style.display = s.behind ? 'none' : 'block';
      it.label.style.left = s.x + 'px'; it.label.style.top = s.y + 'px';
    }
  }
}
