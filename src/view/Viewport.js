import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export class Viewport extends EventTarget {
  constructor(container) {
    super();
    this.container = container;
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;
    container.appendChild(renderer.domElement);

    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x24272c);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;

    this.persp = new THREE.PerspectiveCamera(35, 1, 10, 50000);
    this.persp.position.set(1500, 1500, 3600);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -20000, 20000);
    this.camera = this.persp;

    // lights
    const hemi = new THREE.HemisphereLight(0xdfe8f5, 0x3a3631, 0.85);
    scene.add(hemi);
    const key = this.keyLight = new THREE.DirectionalLight(0xfff6ea, 1.7);
    key.position.set(1200, 3000, 1800);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -1400; sc.right = 1400; sc.top = 2400; sc.bottom = -600; sc.near = 100; sc.far = 8000;
    key.shadow.bias = -0.0004;
    key.shadow.radius = 4;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 0.8);
    rim.position.set(-1800, 1400, -2200);
    scene.add(rim);

    // floor
    this.grid = new THREE.GridHelper(4000, 40, 0x4b525c, 0x353a41);
    this.grid.material.transparent = true; this.grid.material.opacity = 0.9;
    scene.add(this.grid);
    this.fineGrid = new THREE.GridHelper(1000, 100, 0x30353b, 0x30353b);
    this.fineGrid.position.y = -0.5;
    scene.add(this.fineGrid);
    const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.ShadowMaterial({ opacity: 0.28 }));
    shadowFloor.rotation.x = -Math.PI / 2;
    shadowFloor.receiveShadow = true;
    scene.add(shadowFloor);

    // groups the app populates
    this.world = new THREE.Group(); this.world.name = 'world';
    scene.add(this.world);
    this.overlay = new THREE.Group(); this.overlay.name = 'overlay';
    scene.add(this.overlay);

    // controls
    const orbit = this.orbit = new OrbitControls(this.camera, renderer.domElement);
    orbit.target.set(0, 1000, 0);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.12;
    orbit.screenSpacePanning = true;
    orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    orbit.update();

    const tc = this.transform = new TransformControls(this.camera, renderer.domElement);
    tc.setSpace('local');
    tc.setSize(0.9);
    scene.add(tc.getHelper());
    tc.addEventListener('dragging-changed', (e) => {
      orbit.enabled = !e.value;
      this.dispatchEvent(new CustomEvent(e.value ? 'transform-start' : 'transform-end'));
    });
    tc.addEventListener('objectChange', () => this.dispatchEvent(new CustomEvent('transform-change')));

    // picking
    this.raycaster = new THREE.Raycaster();
    this.pickables = () => [];
    let down = null;
    const el = renderer.domElement;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, b: e.button }; });
    el.addEventListener('pointerup', (e) => {
      if (!down || down.b !== 0) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 4 || tc.dragging) return;
      const hit = this.pick(e.clientX, e.clientY);
      this.dispatchEvent(new CustomEvent('pick', { detail: { hit, event: e } }));
    });
    el.addEventListener('dblclick', (e) => {
      const hit = this.pick(e.clientX, e.clientY);
      if (hit) this.dispatchEvent(new CustomEvent('dblpick', { detail: { hit } }));
    });
    el.addEventListener('pointermove', (e) => {
      this._hover = { x: e.clientX, y: e.clientY };
    });

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();

    this.beforeRender = [];
    const loop = () => {
      requestAnimationFrame(loop);
      orbit.update();
      for (const f of this.beforeRender) f();
      renderer.render(scene, this.camera);
    };
    loop();
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.persp.aspect = w / h;
    this.persp.updateProjectionMatrix();
    this._updateOrtho();
  }

  _updateOrtho() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    const dist = this.persp.position.distanceTo(this.orbit.target);
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2)) * dist;
    const o = this.ortho;
    o.top = halfH; o.bottom = -halfH; o.left = -halfH * w / h; o.right = halfH * w / h;
    o.updateProjectionMatrix();
  }

  setOrtho(on) {
    const from = this.camera;
    const to = on ? this.ortho : this.persp;
    if (from === to) return;
    if (on) { this._updateOrtho(); this.ortho.zoom = 1; }
    to.position.copy(from.position);
    to.quaternion.copy(from.quaternion);
    if (!on && from === this.ortho) {
      // keep apparent size when leaving ortho
      const dir = this.persp.position.clone().sub(this.orbit.target).normalize();
      const halfH = (this.ortho.top / this.ortho.zoom);
      const dist = halfH / Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2));
      this.persp.position.copy(this.orbit.target).addScaledVector(dir, dist);
    }
    this.camera = to;
    this.orbit.object = to;
    this.transform.camera = to;
    this.orbit.update();
    this.dispatchEvent(new CustomEvent('camera-change'));
  }
  get isOrtho() { return this.camera === this.ortho; }

  setView(name, target = this.orbit.target.clone(), dist) {
    const dirs = {
      front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0],
      top: [0, 1, 0.0001], persp: [0.42, 0.28, 1],
    };
    const d = new THREE.Vector3(...dirs[name]).normalize();
    const curDist = dist ?? this.camera.position.distanceTo(this.orbit.target);
    this.orbit.target.copy(target);
    this.camera.position.copy(target).addScaledVector(d, curDist);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(target);
    this.orbit.update();
  }

  frameBox(box, keepDirection = true) {
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z) * 0.62 + 40;
    const dist = r / Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2));
    const dir = keepDirection ? this.camera.position.clone().sub(this.orbit.target).normalize() : new THREE.Vector3(0.42, 0.28, 1).normalize();
    this.orbit.target.copy(c);
    this.persp.position.copy(c).addScaledVector(dir, dist);
    if (this.isOrtho) {
      this.ortho.position.copy(this.persp.position);
      this._updateOrtho(); this.ortho.zoom = 1; this.ortho.updateProjectionMatrix();
    }
    this.orbit.update();
  }

  pick(cx, cy, objects = this.pickables()) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(objects, false).filter(h => h.object.visible && isVisibleChain(h.object));
    return hits[0] ?? null;
  }

  project(v) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const p = v.clone().project(this.camera);
    return { x: (p.x + 1) / 2 * rect.width, y: (1 - p.y) / 2 * rect.height, behind: p.z > 1 };
  }

  screenshot() { return this.renderer.domElement.toDataURL('image/png'); }
}

function isVisibleChain(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}
