// Dumps an FBX's meshes (world-space positions, UVs, indices, material names) as JSON for tools/bake_soldier.py.
// Usage: node tools/fbx-to-json.mjs model.fbx out.json
import fs from 'node:fs';
globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.document = { createElementNS: () => ({ style: {}, addEventListener() {}, setAttribute() {} }), createElement: () => ({ style: {}, getContext: () => null, addEventListener() {} }) };
const THREE = await import('three');
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const warn = console.warn; console.warn = () => {};
const buf = fs.readFileSync(process.argv[2]);
const mgr = new THREE.LoadingManager(); mgr.setURLModifier(() => 'data:,');
const obj = new FBXLoader(mgr).parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
console.warn = warn;
obj.updateMatrixWorld(true);
const meshes = [];
obj.traverse(o => {
  if (!o.isMesh) return;
  const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : g.attributes.position.count, materialIndex: 0 }];
  const pos = Array.from(g.attributes.position.array), uv = g.attributes.uv ? Array.from(g.attributes.uv.array) : null;
  const n = g.attributes.position.count;
  const idx = g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i);
  for (const gr of groups) meshes.push({ name: o.name, material: mats[gr.materialIndex]?.name ?? '', map: mats[gr.materialIndex]?.map?.name ?? '', pos, uv, idx: idx.slice(gr.start, gr.start + gr.count) });
});
fs.writeFileSync(process.argv[3], JSON.stringify(meshes));
console.log(meshes.map(m => `${m.name} [${m.material}] tris ${m.idx.length / 3}`).join('\n'));
