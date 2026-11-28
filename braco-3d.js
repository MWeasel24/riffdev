import {
  AmbientLight, Box3, Color, DirectionalLight, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PerspectiveCamera, Quaternion, Scene, SphereGeometry, Vector3, WebGLRenderer
} from 'three';
import { GLTFLoader } from './assets/vendor/three/examples/jsm/loaders/GLTFLoader.js';

export async function createAulaNeck(container, { returnDelay = 2500, freeRotation = false, verticalOffset = 0, fullGuitar = false } = {}) {
  const { scene: model } = await new GLTFLoader().loadAsync(new URL(fullGuitar ? './assets/home-guitarra.glb' : './assets/aula-braco.glb', import.meta.url).href);
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const scene = new Scene();
  const box = new Box3().setFromObject(fullGuitar ? model : model.getObjectByName('Neck') ?? model);
  const center = box.getCenter(new Vector3());
  const neckWidth = box.max.x - box.min.x;
  const distance = neckWidth * 2.6;
  const camera = new PerspectiveCamera(30, 1, .1, distance * 3);
  camera.position.set(center.x, center.y + distance, center.z);
  camera.up.set(0, 0, -1);
  camera.lookAt(center);
  const fill = new AmbientLight(0xf3e7f5, 2.1);
  const key = new DirectionalLight(0xffead9, 2.6);
  key.position.set(-2, 7, -4);
  const pivot = new Group();
  pivot.rotation.order = 'ZXY';
  pivot.position.copy(center);
  model.position.sub(center);
  pivot.add(model);
  scene.add(pivot, fill, key);
  const colors = [0xa775ff, 0x40d65e, 0xf79336, 0x589dff, 0xe7d14e, 0xff5465];
  const originalNames = new Map();
  model.traverse(object => {
    if (object.isMesh && object.userData.name) originalNames.set(object.userData.name, object);
  });
  const strings = colors.map((_, index) => {
    const object = originalNames.get('String #' + (index + 1));
    if (!object?.isMesh) return null;
    return { object, material: object.material, highlight: new MeshBasicMaterial({ color: colors[index] }) };
  });
  if (fullGuitar) {
    model.getObjectByName('Neck')?.traverse(part => {
      if (!part.isMesh) return;
      const matte = material => new MeshLambertMaterial({
        map: material.map, color: material.color, aoMap: material.aoMap, side: material.side
      });
      part.material = Array.isArray(part.material) ? part.material.map(matte) : matte(part.material);
    });
  }
  const dot = new Mesh(new SphereGeometry(.044, 16, 8), new MeshBasicMaterial());
  dot.visible = false;
  pivot.add(dot);
  const badge = document.createElement('span');
  badge.className = 'aula-model-badge';
  badge.hidden = true;
  container.replaceChildren(renderer.domElement, badge);
  container.parentElement.classList.add('has-model');

  let shown = true;
  let position;
  let activeString;
  let frame = 0;
  let returnFrame = 0;
  let returnTimer;
  let drag;
  const restingX = fullGuitar ? 0 : -.07;
  pivot.rotation.x = restingX;
  if (fullGuitar) pivot.rotation.y = Math.PI - .33;
  const restingRotation = pivot.quaternion.clone();
  let cameraMode = 'acompanhar';
  const frets = fullGuitar ? [3.585825, ...Array.from({length:22},(_,index) =>
    originalNames.get(index === 0 ? 'Fret' : 'Fret.' + String(index).padStart(3,'0'))?.position.x)] : [];
  const fretPositions = frets.map((x,index) => index ? frets[index-1] + (x-frets[index-1])*.72 : x+.075);
  const guitarMarkers = fullGuitar ? strings.map(item => item ? locateStringMarkers(item.object,pivot,center.x,fretPositions) : []) : [];
  let framing = null;
  let compactSince = null;
  const markerInView = new Vector3();
  const projected = new Vector3();

  function followPhrase(low,high,isolated,imminent = false) {
    const previous = framing;
    if (!Number.isFinite(low) || !Number.isFinite(high) || low === null) {
      framing = null;
      compactSince = null;
    } else {
      const span = Math.max(6,high-low+2);
      const now = performance.now();
      if (previous && span <= previous.span-2) compactSince ??= now;
      else compactSince = null;
      const keepWide = !imminent && compactSince !== null && now-compactSince < 420;
      const width = keepWide ? previous.span : span;
      const safe = width / 2 - 1;
      let middle = (low+high)/2;
      if (previous && width === previous.span) {
        // Move only as far as needed to keep the phrase inside the safe margins.
        middle = Math.max(high-safe,Math.min(low+safe,previous.middle));
      }
      middle = Math.max(1,Math.min(22,middle));
      framing = {middle,span:width,isolated};
    }
    if (previous?.middle === framing?.middle && previous?.span === framing?.span &&
        previous?.isolated === framing?.isolated) return;
    const distance = Math.abs((previous?.middle ?? framing?.middle ?? 0)-(framing?.middle ?? previous?.middle ?? 0));
    if (cameraMode === 'acompanhar' && !drag && returnTimer === undefined) animateReturn(distance);
  }
  const turn = new Quaternion();
  const horizontalAxis = new Vector3(0,0,1);
  const verticalAxis = new Vector3(1,0,0);
  function render() {
    if (!shown || !container.clientWidth || !container.clientHeight) return;
    renderer.render(scene, camera);
    if (!position) return;
    const world = pivot.localToWorld(projected.copy(position));
    if (fullGuitar) {
      markerInView.copy(world).applyMatrix4(camera.matrixWorldInverse);
      const pixels = .20 * camera.projectionMatrix.elements[5] * container.clientHeight / (2 * -markerInView.z);
      const diameter = Math.max(10,Math.min(86,pixels));
      badge.style.width = diameter + 'px';
      badge.style.fontSize = Math.max(7,diameter*.55) + 'px';
    }
    projected.project(camera);
    if (fullGuitar) badge.hidden = projected.z > 1 || Math.abs(projected.x)>1 || Math.abs(projected.y)>1 ||
      new Vector3(0,1,0).applyQuaternion(pivot.quaternion).y < .05;
    badge.style.left = (50 + projected.x * 50) + '%';
    badge.style.top = (50 - projected.y * 50) + '%';
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;
    if (!shown || !width || !height) return;
    const frameWidth = container.parentElement.clientWidth;
    const halfHeight = fullGuitar ? neckWidth * Math.max(.27,.56 * height / frameWidth) :
      neckWidth * .55 * height / frameWidth;
    camera.aspect = width / height;
    camera.fov = 2 * Math.atan(halfHeight / distance) * 180 / Math.PI;
    if (verticalOffset) camera.setViewOffset(width,height,0,height * verticalOffset,width,height);
    else camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    render();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  container.addEventListener('pointerdown', event => {
    if (!event.isPrimary || (event.button !== 0 && !(fullGuitar && event.button === 2))) return;
    clearTimeout(returnTimer);
    returnTimer = undefined;
    cancelAnimationFrame(returnFrame);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY,
      pitch: pivot.rotation.x, yaw: pivot.rotation.z, pan: event.button === 2 };
    container.setPointerCapture(event.pointerId);
  });
  container.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    if (drag.pan) {
      const unit = 2 * distance * Math.tan(camera.fov*Math.PI/360) / (container.clientHeight * camera.zoom);
      pivot.position.x += (event.clientX-drag.x)*unit;
      pivot.position.z += (event.clientY-drag.y)*unit;
      drag.x = event.clientX;
      drag.y = event.clientY;
    } else if (freeRotation) {
      pivot.quaternion.premultiply(turn.setFromAxisAngle(horizontalAxis,(drag.x-event.clientX)*.009));
      pivot.quaternion.premultiply(turn.setFromAxisAngle(verticalAxis,(event.clientY-drag.y)*.009)).normalize();
      drag.x = event.clientX;
      drag.y = event.clientY;
    } else {
      pivot.rotation.x = Math.max(-.65, Math.min(.65, drag.pitch + (event.clientY - drag.y) * .006));
      pivot.rotation.z = Math.max(-.65, Math.min(.65, drag.yaw + (event.clientX - drag.x) * .006));
    }
    render();
  });
  function release(event) {
    if (event.pointerId !== drag?.id) return;
    drag = null;
    scheduleReturn();
  }
  function scheduleReturn() {
    clearTimeout(returnTimer);
    returnTimer = undefined;
    if (fullGuitar && cameraMode === 'livre') return;
    returnTimer = setTimeout(() => {
      returnTimer = undefined;
      animateReturn();
    },returnDelay);
  }
  function animateReturn(fretDistance = 0) {
      cancelAnimationFrame(returnFrame);
      const destination = center.clone();
      const orientation = restingRotation.clone();
      const closeUp = fullGuitar && framing;
      if (closeUp) {
        const {middle} = framing;
        const fret = Math.floor(middle);
        const anchor = guitarMarkers[2]?.[fret]?.clone() ??
          new Vector3(fretPositions[fret]-center.x,0,0);
        const next = guitarMarkers[2]?.[fret+1];
        if (next) anchor.lerp(next,middle-fret);
        const adjacent = guitarMarkers[3]?.[fret];
        if (adjacent) anchor.z = (anchor.z+adjacent.z)/2;
        orientation.setFromAxisAngle(new Vector3(0,1,0),Math.PI-.24);
        anchor.applyQuaternion(orientation);
        destination.x -= anchor.x;
        destination.z -= anchor.z + .20;
      }
      const destinationZoom = closeUp ? Math.max(1.05,2.12 * 6 / framing.span * (framing.isolated ? .90 : 1)) : 1;
      const rotation = pivot.quaternion.clone();
      const pan = pivot.position.clone();
      const zoom = camera.zoom;
      const pitch = pivot.rotation.x;
      const yaw = pivot.rotation.z;
      const start = performance.now();
      const duration = fullGuitar ? Math.max(330,780-fretDistance*33) : 500;
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      function restore(now) {
        const progress = reduced ? 1 : Math.min(1, (now - start) / duration);
        const remain = (1 - progress) ** 3;
        if (freeRotation) pivot.quaternion.slerpQuaternions(rotation,orientation,1-remain);
        else {
          pivot.rotation.x = restingX + (pitch - restingX) * remain;
          pivot.rotation.z = yaw * remain;
        }
        if (fullGuitar) {
          pivot.position.lerpVectors(pan,destination,1-remain);
          camera.zoom = destinationZoom + (zoom-destinationZoom)*remain;
          camera.updateProjectionMatrix();
        }
        render();
        if (progress < 1) returnFrame = requestAnimationFrame(restore);
      }
      returnFrame = requestAnimationFrame(restore);
  }
  container.addEventListener('lostpointercapture', release);
  if (fullGuitar) {
    container.addEventListener('contextmenu',event => event.preventDefault());
    container.addEventListener('wheel',event => {
      event.preventDefault();
      cancelAnimationFrame(returnFrame);
      camera.zoom = Math.max(.45,Math.min(4,camera.zoom*Math.exp(-event.deltaY*.001)));
      camera.updateProjectionMatrix();
      render();
      scheduleReturn();
    },{passive:false});
  }

  return {
    ...(fullGuitar ? {
      followPhrase,
      resetPhrase() {
        compactSince = null;
        followPhrase(null,null,false);
      }
    } : {}),
    setCameraMode(mode) {
      cameraMode = mode;
      clearTimeout(returnTimer);
      cancelAnimationFrame(returnFrame);
      if (mode === 'acompanhar') scheduleReturn();
    },
    target(note) {
      cancelAnimationFrame(frame);
      dot.scale.setScalar(1);
      activeString = note ? note.string - 1 : null;
      strings.forEach((item, index) => item?.highlight.color.setHex(colors[index]));
      strings.forEach((item, index) => {
        if (item) item.object.material = note?.string === index + 1 ? item.highlight : item.material;
      });
      const marker = note && model.getObjectByName('RIFF_S' + note.string + '_F' + note.fret);
      position = fullGuitar && note ? guitarMarkers[activeString]?.[note.fret] ?? null :
        marker ? pivot.worldToLocal(marker.getWorldPosition(new Vector3())) : null;
      dot.visible = Boolean(position);
      badge.hidden = !position;
      if (position) {
        const color = new Color(colors[note.string - 1]);
        dot.position.copy(position);
        dot.material.color.copy(color);
        badge.style.backgroundColor = '#' + color.getHexString();
        badge.textContent = note.fret;
      }
      render();
    },
    pluck() {
      if (!position || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      cancelAnimationFrame(frame);
      const start = performance.now();
      function pulse(now) {
        const progress = Math.min(1, (now - start) / 300);
        const wave = Math.sin(progress * Math.PI);
        dot.scale.setScalar(1 + wave * .65);
        strings[activeString]?.highlight.color.setHex(colors[activeString]).multiplyScalar(1 + wave * .6);
        render();
        if (progress < 1 && shown) frame = requestAnimationFrame(pulse);
      }
      frame = requestAnimationFrame(pulse);
      badge.animate([{ scale: '1' }, { scale: '1.35' }, { scale: '1' }], 300);
    },
    suspend() {
      shown = false;
      framing = null;
      compactSince = null;
      clearTimeout(returnTimer);
      returnTimer = undefined;
      cancelAnimationFrame(returnFrame);
      drag = null;
      if (!fullGuitar || cameraMode === 'acompanhar') {
        pivot.quaternion.copy(restingRotation);
        pivot.position.copy(center);
        camera.zoom = 1;
        camera.updateProjectionMatrix();
      }
      cancelAnimationFrame(frame);
      dot.scale.setScalar(1);
      strings[activeString]?.highlight.color.setHex(colors[activeString]);
    },
    resume() {
      shown = true;
      resize();
    }
  };
}

function locateStringMarkers(mesh, pivot, centerX, fretPositions) {
  const geometry = mesh.geometry;
  const positions = geometry.getAttribute('position');
  const indices = geometry.index;
  const point = new Vector3();
  mesh.updateWorldMatrix(true,false);
  const matrix = mesh.matrixWorld;
  const inverse = pivot.matrixWorld.clone().invert();
  const vertices = Array.from({length:positions.count},(_,index) =>
    new Vector3().fromBufferAttribute(positions,index).applyMatrix4(matrix).applyMatrix4(inverse));
  return fretPositions.map(fret => {
    const x = fret - centerX;
    const cut = new Box3();
    const count = indices?.count ?? vertices.length;
    for (let i=0;i<count;i+=3) {
      for (let edge=0;edge<3;edge++) {
        const a = vertices[indices ? indices.getX(i+edge) : i+edge];
        const other = i+(edge+1)%3;
        const b = vertices[indices ? indices.getX(other) : other];
        if (a.x === b.x || x < Math.min(a.x,b.x) || x > Math.max(a.x,b.x)) continue;
        cut.expandByPoint(point.lerpVectors(a,b,(x-a.x)/(b.x-a.x)));
      }
    }
    return cut.isEmpty() ? null : cut.getCenter(new Vector3());
  });
}
