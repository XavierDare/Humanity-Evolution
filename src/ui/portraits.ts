// Renders unit/building models into small cached thumbnails (Civ-style portraits).
import * as THREE from 'three';
import { buildingModel, unitModel } from '../render/models';

let renderer: THREE.WebGLRenderer | null = null;
const cache = new Map<string, string>();
const SIZE = 160;

function setup() {
  if (renderer) return renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(SIZE, SIZE);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
  } catch { renderer = null; }
  return renderer;
}

function shoot(obj: THREE.Object3D, key: string, yaw = -0.7): string {
  const hit = cache.get(key);
  if (hit) return hit;
  const r = setup();
  if (!r) return '';
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0x9fc4ff, 0x5a4636, 1.3));
  const d = new THREE.DirectionalLight(0xffe2c0, 2.8); d.position.set(3, 5, 4); scene.add(d);
  const rim = new THREE.DirectionalLight(0x6fd6ff, 1.2); rim.position.set(-4, 2, -3); scene.add(rim);
  obj.rotation.y = yaw;
  scene.add(obj);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(size.x, size.y, size.z) * 0.62 || 0.5;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  cam.position.copy(center).add(new THREE.Vector3(0, radius * 1.1, radius * 3.4));
  cam.lookAt(center);
  r.setClearColor(0x000000, 0);
  r.render(scene, cam);
  const url = r.domElement.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

export function unitPortrait(model: string, color: string) {
  return shoot(unitModel(model, color), `u:${model}:${color}`, -0.6);
}
export function buildingPortrait(model: string, color: string) {
  return shoot(buildingModel(model, color), `b:${model}:${color}`, -0.5);
}
