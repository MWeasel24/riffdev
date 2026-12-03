import {
  Box3, DirectionalLight, Group, HemisphereLight, PerspectiveCamera, Quaternion,
  Scene, SRGBColorSpace, Vector3, WebGLRenderer
} from 'three';
import { GLTFLoader } from './assets/vendor/three/examples/jsm/loaders/GLTFLoader.js';

const home = document.getElementById('home');
const hero = home.querySelector('.riff-hero');
const header = document.getElementById('riff-masthead');
const nextTitle = document.getElementById('riff-faq-title');
const host = document.getElementById('home-guitar');
const motionReduced = window.riffMotionReduced;
let heroVisible = true;
let scrollFrame = 0;

function fadeBetween(position, start, end) {
  const progress = Math.max(0, Math.min(1, (position - start) / (end - start)));
  return progress * progress * (3 - 2 * progress);
}

function updateOpening() {
  scrollFrame = 0;
  if (home.hidden) return;
  const titleY = nextTitle.getBoundingClientRect().top;
  const position = Math.max(0, Math.min(1, (innerHeight - titleY) / Math.max(1, innerHeight - header.offsetHeight - 16)));
  heroVisible = hero.getBoundingClientRect().bottom > header.offsetHeight;
  home.style.setProperty('--background-fade', 1 - fadeBetween(position, .05, 1));
  home.style.setProperty('--background-zoom', 1 + .045 * position);
}

function requestOpeningUpdate() {
  if (!scrollFrame) scrollFrame = requestAnimationFrame(updateOpening);
}

window.addEventListener('scroll', requestOpeningUpdate, { passive: true });
window.addEventListener('resize', requestOpeningUpdate);
window.addEventListener('hashchange', requestOpeningUpdate);
requestOpeningUpdate();

async function mountGuitar() {
  const { scene: guitar } = await new GLTFLoader().loadAsync(new URL('./assets/home-guitarra.glb', import.meta.url).href);
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, window.riffCompactLayout.matches ? 1 : 1.5));
  const scene = new Scene();
  const camera = new PerspectiveCamera(31, 1, .1, 120);
  camera.up.set(0, 0, -1);
  const bounds = new Box3().setFromObject(guitar);
  const size = bounds.getSize(new Vector3());
  guitar.position.sub(bounds.getCenter(new Vector3()));
  const pivot = new Group();
  pivot.add(guitar);
  scene.add(pivot, new HemisphereLight(0xe9e2ff, 0x7f618c, 2.15));
  for (const [color, intensity, position] of [
    [0xffeee0, 3.1, [-4, 7, -5]], [0x9eaaff, 2, [5, -4, 1]], [0xffb3dc, 1.25, [3, 1, 6]]
  ]) {
    const light = new DirectionalLight(color, intensity);
    light.position.set(...position);
    scene.add(light);
  }
  const canvas = renderer.domElement;
  host.append(canvas);
  const tiltAngle = .72;
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), tiltAngle);
  const inverseTilt = tilt.clone().invert();
  const spinAxis = new Vector3(1, 0, 0);
  const spin = new Quaternion();
  const turn = new Quaternion();
  const front = new Vector3();
  let angle = .12;
  let drag;
  let released;
  let previousTime;
  let elapsed = 0;

  function restingPose() {
    return tilt.clone().multiply(spin.setFromAxisAngle(spinAxis, angle));
  }

  function settlePose(release) {
    front.set(0, 1, 0).applyQuaternion(pivot.quaternion).applyQuaternion(inverseTilt);
    if (Math.hypot(front.y, front.z) > .001) angle = Math.atan2(front.z, front.y);
    release.from = pivot.quaternion.clone();
    release.to = restingPose();
  }

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const frameWidth = host.clientWidth;
    const frameHeight = host.clientHeight;
    if (!width || !height || !frameWidth || !frameHeight) return;
    camera.aspect = width / height;
    const projectedWidth = size.x * Math.cos(tiltAngle) + size.z * Math.sin(tiltAngle);
    const projectedHeight = size.x * Math.sin(tiltAngle) + size.z * Math.cos(tiltAngle);
    const halfHeight = Math.max(projectedHeight, projectedWidth * frameHeight / frameWidth) * .331;
    camera.position.set(0, halfHeight / Math.tan(camera.fov * Math.PI / 360), 0);
    camera.zoom = frameHeight / height * (window.riffCompactLayout.matches ? 1.1 : 1);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  function trackball(event) {
    const rect = canvas.getBoundingClientRect();
    const radius = Math.min(rect.width, rect.height) * .48;
    const x = (event.clientX - rect.left - rect.width / 2) / radius;
    const z = (event.clientY - rect.top - rect.height / 2) / radius;
    return new Vector3(x, Math.sqrt(Math.max(0, 1 - x * x - z * z)), z).normalize();
  }

  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    released = null;
    drag = { id: event.pointerId, point: trackball(event), at: event.timeStamp, velocity: new Vector3() };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const point = trackball(event);
    turn.setFromUnitVectors(drag.point, point);
    pivot.quaternion.premultiply(turn).normalize();
    const axis = new Vector3(turn.x, turn.y, turn.z);
    const magnitude = axis.length();
    if (magnitude > .00001) {
      const seconds = Math.max(.008, (event.timeStamp - drag.at) / 1000);
      const speed = Math.min(9, 2 * Math.atan2(magnitude, turn.w) / seconds);
      drag.velocity.lerp(axis.multiplyScalar(speed / magnitude), .65);
    }
    drag.point = point;
    drag.at = event.timeStamp;
  });
  canvas.addEventListener('lostpointercapture', event => {
    if (event.pointerId !== drag?.id) return;
    const speed = drag.velocity.length() * Math.max(0, 1 - (event.timeStamp - drag.at) / 100);
    released = { axis: drag.velocity.normalize(), speed: motionReduced() ? 0 : speed, at: performance.now() };
    drag = null;
  });

  resize();
  new ResizeObserver(resize).observe(host);
  pivot.quaternion.copy(restingPose());
  canvas.dataset.guitarModel = 'ready';
  host.classList.add('is-ready');
  renderer.setAnimationLoop(now => {
    if (home.hidden || !heroVisible || document.hidden) {
      previousTime = undefined;
      return;
    }
    const delta = previousTime === undefined ? 0 : Math.min(.05, (now - previousTime) / 1000);
    previousTime = now;
    if (released) {
      const coast = now - released.at;
      if (!motionReduced() && coast < 1000 && released.speed > .05) {
        const decay = Math.exp(-5.5 * delta);
        turn.setFromAxisAngle(released.axis, released.speed * (1 - decay) / 5.5);
        pivot.quaternion.premultiply(turn).normalize();
        released.speed *= decay;
      }
      if (motionReduced() || coast >= 1000) {
        if (!released.to) settlePose(released);
        const progress = motionReduced() ? 1 : Math.min(1, (coast - 1000) / 420);
        pivot.quaternion.slerpQuaternions(released.from, released.to, 1 - (1 - progress) ** 3);
        if (progress === 1) released = null;
      }
    } else if (!drag && !motionReduced()) {
      elapsed += delta;
      angle += delta * .29;
      pivot.quaternion.copy(restingPose());
      pivot.position.z = Math.sin(elapsed * 1.45) * .085;
    }
    renderer.render(scene, camera);
  });
}

const load = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  load.disconnect();
  mountGuitar().catch(error => console.info('Modelo 3D da home:', error.message));
});
load.observe(host);
