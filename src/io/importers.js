import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { flattenObject, guessUnit } from '../geo/meshUtils.js';

export const IMPORT_EXTENSIONS = ['stl', 'obj', 'ply', 'glb', 'gltf', '3mf'];
export const ACCEPT = IMPORT_EXTENSIONS.map(e => '.' + e).join(',');

// Most print-oriented formats are Z-up; OBJ/glTF from Blender & friends are Y-up.
export const DEFAULT_UP = { stl: 'z', '3mf': 'z', ply: 'z', obj: 'y', glb: 'y', gltf: 'y' };

export const extOf = (name) => name.split('.').pop().toLowerCase();

/** Read a File into a raw (unconverted) BufferGeometry. */
export async function readModelFile(file) {
  const ext = extOf(file.name);
  const buf = await file.arrayBuffer();
  let geometry;
  switch (ext) {
    case 'stl': geometry = new STLLoader().parse(buf); break;
    case 'ply': geometry = new PLYLoader().parse(buf); break;
    case 'obj': geometry = flattenObject(new OBJLoader().parse(new TextDecoder().decode(buf))); break;
    case '3mf': geometry = flattenObject(new ThreeMFLoader().parse(buf)); break;
    case 'glb': case 'gltf': {
      const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
      geometry = flattenObject(gltf.scene);
      break;
    }
    default: throw new Error(`Unsupported file type .${ext}`);
  }
  if (!geometry.attributes.position || geometry.attributes.position.count < 3) throw new Error(`${file.name} contains no triangles`);
  if (!geometry.index && geometry.attributes.position.count % 3 !== 0) throw new Error(`${file.name} looks like a point cloud, not a mesh`);
  const tris = geometry.index ? geometry.index.count / 3 : geometry.attributes.position.count / 3;
  // 3MF is millimetres by spec; others are guessed from size
  const unit = ext === '3mf' ? 'mm' : guessUnit(geometry);
  geometry.computeBoundingBox();
  return { name: file.name.replace(/\.[^.]+$/, ''), ext, geometry, tris, unit, up: DEFAULT_UP[ext] ?? 'z', rawSize: geometry.boundingBox.getSize(new THREE.Vector3()) };
}
