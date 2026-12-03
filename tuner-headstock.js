import {
  Box3, Color, DirectionalLight, Group, HemisphereLight, MeshBasicMaterial,
  OrthographicCamera, Scene, Vector3, WebGLRenderer
} from 'three';
import { GLTFLoader } from './assets/vendor/three/examples/jsm/loaders/GLTFLoader.js';

const width = 609;
const height = 340;
let modelPromise;

function boundsInView(object, camera, knobOnly = false) {
  const bounds = new Box3();
  const vertex = new Vector3();
  object.traverse(mesh => {
    if (!mesh.isMesh) return;
    const count = mesh.geometry.attributes.position.count;
    for (let index = 0; index < count; index++) {
      mesh.getVertexPosition(index, vertex);
      if (knobOnly && vertex.y >= 2) continue;
      vertex.applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      bounds.expandByPoint(vertex);
    }
  });
  return bounds;
}

function separatePegKnob(mesh) {
  const geometry = mesh.geometry.clone();
  const { index, attributes: { position } } = geometry;
  const count = index?.count ?? position.count;
  geometry.clearGroups();
  let start = 0;
  let material = -1;
  for (let offset = 0; offset < count; offset += 3) {
    const knob = [0, 1, 2].every(corner =>
      position.getY(index ? index.getX(offset + corner) : offset + corner) < 2);
    const nextMaterial = Number(knob);
    if (material === nextMaterial) continue;
    if (offset > start) geometry.addGroup(start, offset - start, material);
    start = offset;
    material = nextMaterial;
  }
  geometry.addGroup(start, count - start, material);
  mesh.geometry = geometry;
}

export async function mountTunerHeadstock(frame, overlay, strings, colors) {
  modelPromise ??= new GLTFLoader().loadAsync(new URL('./assets/tuner-headstock.glb', import.meta.url).href);
  const { scene: source } = await modelPromise;
  const scene = new Scene();
  const headstock = new Group();
  headstock.rotation.y = Math.PI;
  headstock.add(source.clone(true));
  scene.add(headstock, new HemisphereLight(0xffffff, 0xbba7ce, 2));
  const key = new DirectionalLight(0xfff2df, 2.5);
  key.position.set(-2, 5, -3);
  scene.add(key);

  const center = new Box3().setFromObject(headstock, true).getCenter(new Vector3());
  const camera = new OrthographicCamera(-1, 1, 1, -1, .01, 20);
  camera.position.copy(center).add(new Vector3(-.6, 5, 1.75));
  camera.up.set(0, 0, -1);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  const bounds = boundsInView(headstock, camera);
  const size = bounds.getSize(new Vector3());
  const unitsPerPixel = Math.max(size.x / (width - 24), size.y / (height - 54)) / .97;
  const middle = bounds.getCenter(new Vector3());
  camera.left = middle.x - width * unitsPerPixel / 2;
  camera.right = middle.x + width * unitsPerPixel / 2;
  camera.top = middle.y + (height / 2 - 15) * unitsPerPixel;
  camera.bottom = camera.top - height * unitsPerPixel;
  camera.updateProjectionMatrix();

  const named = new Map();
  headstock.traverse(object => {
    if (object.userData.name) named.set(object.userData.name, object);
  });
  const targets = strings.map(({ position }, index) => {
    const string = named.get('String #' + (index + 1));
    const peg = named.get('Tuning peg #' + (index + 1));
    if (!string || !peg) throw new Error('Modelo do afinador sem corda ou tarraxa.');
    let knob;
    peg.traverse(part => {
      if (part.isMesh && part.material.name === 'Pegs') knob = part;
    });
    if (!knob) throw new Error('Modelo do afinador sem botão da tarraxa.');
    const pegBounds = boundsInView(knob, camera, true);
    // The angled shaft shifts the projected bounds to the right of the knob face.
    const x = (pegBounds.getCenter(new Vector3()).x - camera.left) / unitsPerPixel - 21;
    const y = Math.min(height - 22, (camera.top - pegBounds.min.y) / unitsPerPixel + 24);
    const parts = [];
    string.traverse(part => {
      if (part.isMesh) parts.push([part, part.material]);
    });
    separatePegKnob(knob);
    const knobBase = knob.material;
    const material = new MeshBasicMaterial();
    const knobMaterials = [knobBase, material];
    return { parts, knob, knobBase, knobMaterials, material, color: new Color(colors[index]),
      translation: 'translate(' + (x - position[0]) + ' ' + (y - position[1]) + ')' };
  });

  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.riffCompactLayout.matches ? 1 : 2));
  renderer.setSize(width, height, false);
  renderer.domElement.setAttribute('aria-hidden', 'true');
  frame.prepend(renderer.domElement);
  overlay.querySelector('[clip-path]').style.display = 'none';
  const neutral = new Color(0x777777);
  let frameRequest = 0;
  strings.forEach(({ group, visual }, index) => {
    const { parts, knob, knobBase, knobMaterials, material, color, translation } = targets[index];
    group.setAttribute('transform', translation);
    visual.paint = (active, opacity) => {
      if (active) material.color.copy(neutral).lerp(color, opacity);
      knob.material = active ? knobMaterials : knobBase;
      for (const [part, base] of parts) part.material = active ? material : base;
      if (!frameRequest) frameRequest = requestAnimationFrame(() => {
        frameRequest = 0;
        renderer.render(scene, camera);
      });
    };
    visual.paint(visual.active, visual.opacity);
  });
}
