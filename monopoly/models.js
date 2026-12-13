// The table's models: pieces, table set, furniture and city, made in Blender by tools/build_*.py and kept
// in assets/models as glTF binaries. The game starts with the plain shapes it builds in code and swaps each
// model in when its file arrives; if a file never arrives the plain shapes stay.
import * as THREE from 'three/webgpu';

const STAMP = '20261213-10';
// What each file holds, so a model can be asked for by name before anything is loaded.
export const MODEL_FILES = ['pieces', 'tableset', 'room', 'city'];
const parts = new Map(), files = new Map();

/** Fetch one file once. Resolves to true when its models are ready, false when it could not be loaded. */
export function loadModels(file) {
  if (!files.has(file)) files.set(file, (async () => {
    const { GLTFLoader } = await import('./vendor/addons/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(new URL(`./assets/models/${file}.glb?v=${STAMP}`, import.meta.url).href);
    for (const node of [...gltf.scene.children]) {
      // In the Blender file the models stand in a row; here each is its own thing at its own origin.
      node.removeFromParent(); node.position.set(0, 0, 0); node.updateMatrix();
      parts.set(node.name, node);
    }
    return true;
  })().catch(error => { console.warn(`The ${file} models could not be loaded; the plain shapes stay.`, error); return false; }));
  return files.get(file);
}

export const hasModel = name => parts.has(name);

/**
 * A copy of a model, or null while it has not arrived. swap(materialName, mesh) may return a material to use
 * in place of the one from the file (a player's colour, glass, a lamp that is lit at night).
 */
export function model(name, swap, shadow = true) {
  const template = parts.get(name);
  if (!template) return null;
  const copy = template.clone();
  copy.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = shadow; node.receiveShadow = true;
    const material = swap?.(node.material.name, node);
    if (material) node.material = material;
  });
  return copy;
}

/** The meshes of a model as { geometry, material, name } (name is the material's), for instancing. */
export function modelMeshes(name) {
  const template = parts.get(name), list = [];
  template?.traverse(node => { if (node.isMesh) list.push({ geometry: node.geometry, material: node.material, name: node.material.name }); });
  return list;
}
