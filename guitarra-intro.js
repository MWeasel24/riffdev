import {
  Box3, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  PerspectiveCamera, PlaneGeometry, Quaternion, Scene, Vector3, WebGLRenderer
} from 'three';
import { GLTFLoader } from './assets/vendor/three/examples/jsm/loaders/GLTFLoader.js';

const get = id => document.getElementById(id);
const screen = get('guitar-intro');
const view = get('guitar-intro-view');
const points = get('guitar-intro-points');
const detail = get('guitar-intro-detail');
const status = get('guitar-intro-status');
const tuningLesson = get('guitar-tuning-lesson');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const purple = '#c47dff';
const indexed = (count, name) => Array.from({length: count}, (_, index) => name(index));
const parts = [
  { name: 'Casas', text: 'São os espaços entre os trastes onde você aperta a corda para mudar a nota.',
    nodes: indexed(5, i => 'Casa' + i), anchor: [2.9, .15, .18], order: [0,1,2,3,4,3,2,1], distance: 2.9 },
  { name: 'Tarraxas', text: 'São as peças giratórias que apertam ou soltam as cordas para afinar a guitarra.',
    nodes: indexed(6, i => 'Tuning peg #' + (6-i)), colors: [...stringColors].reverse(), anchor: [4.55,.11,-.19], distance: 3.1 },
  { name: 'Captadores', text: 'Captam a vibração das cordas e transformam essa vibração em um sinal elétrico.',
    nodes: ['Pickup','Pickup.001','Middle bridge','Pickup Magnet.004','Pickup Magnet.005','Pickup Magnet.011'], anchor: [-1.03,.15,-.39], distance: 3.2 },
  { name: 'Cordas', text: 'São os fios esticados na guitarra. Quando tocados, vibram e produzem som.',
    nodes: indexed(6, i => 'String #' + (i+1)), colors: stringColors, anchor: [1.4,.15,-.10], distance: 6.2, focus: [1.5,.04,-.12] },
  { name: 'Knobs e chave', text: 'Os botões giratórios ajustam o volume e o timbre. A chave seleciona os captadores.',
    nodes: ['Volume regulator','Tone regulator #1','Tone regulator #2','Pickup selection switch'], anchor: [-1.60,.15,.71], distance: 2.5 },
  { name: 'Jack', text: 'É a entrada onde você conecta o cabo P10 para levar o som da guitarra ao amplificador ou à interface.',
    nodes: ['Input','Input hole'], anchor: [-2.35,.13,.68], distance: 1.9 }
];

let modelPromise;
let frame = 0;
let model;
let hovered;
let locked;
let drag;
let animation;
const sideways = new Quaternion().setFromAxisAngle(new Vector3(0,1,0), Math.PI);
const upright = new Quaternion().setFromAxisAngle(new Vector3(0,1,0), Math.PI/2);
let readingPose = false;
let readingReturnTimer;
const front = new Quaternion().setFromAxisAngle(new Vector3(0,1,0), .78);
const closeUp = new Quaternion().setFromAxisAngle(new Vector3(0,1,0), 1.11);
const target = new Vector3();
const projection = new Vector3();
const face = new Vector3();
const highlightColor = new Color();

for (const part of parts) {
  const button = document.createElement('button');
  button.className = 'guitar-point';
  button.type = 'button';
  button.setAttribute('aria-label', part.name);
  const label = document.createElement('span');
  label.textContent = part.name;
  button.append(label);
  button.addEventListener('pointerenter', () => { hovered = part; });
  button.addEventListener('pointerleave', () => { if (hovered === part) hovered = null; });
  button.addEventListener('focus', () => { hovered = part; });
  button.addEventListener('blur', () => { if (hovered === part) hovered = null; });
  button.addEventListener('click', () => showPart(part));
  points.append(button);
  part.button = button;
}

function showPart(part) {
  const previous = locked;
  if (!previous && model) {
    model.previous = { rotation: model.pivot.quaternion.clone(), target: target.clone(), distance: model.distance };
  }
  locked = part;
  drag = null;
  points.hidden = true;
  view.classList.add('is-locked');
  get('guitar-part-title').textContent = part.name;
  get('guitar-part-description').textContent = part.text;
  detail.hidden = false;
  get('guitar-intro-dismiss').focus({preventScroll: true});
  if (model) moveTo(closeUp, part.center.clone().applyQuaternion(closeUp), part.distance);
}

function dismissPart(restoreFocus = true) {
  if (!locked) return;
  const button = locked.button;
  locked = hovered = null;
  points.hidden = Boolean(model);
  detail.hidden = true;
  view.classList.remove('is-locked');
  if (model?.previous) {
    const {rotation, target: position, distance} = model.previous;
    moveTo(rotation, position, distance);
  }
  if (restoreFocus) button.focus({preventScroll: true});
}
get('guitar-intro-dismiss').onclick = () => dismissPart();
screen.addEventListener('keydown', event => { if (event.key === 'Escape') dismissPart(); });

function moveTo(rotation, position, distance) {
  animation = {
    start: performance.now(), fromRotation: model.pivot.quaternion.clone(), toRotation: rotation,
    fromTarget: target.clone(), toTarget: position, fromDistance: model.distance, toDistance: distance
  };
}

async function mountModel() {
  const {scene: guitar} = await new GLTFLoader().loadAsync('./assets/home-guitarra.glb');
  const renderer = new WebGLRenderer({alpha:true, antialias:true, powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const camera = new PerspectiveCamera(33, 1, .03, 100);
  camera.up.set(0,0,-1);
  const scene = new Scene();
  const pivot = new Group();
  const bounds = new Box3().setFromObject(guitar);
  const center = bounds.getCenter(new Vector3());
  guitar.position.sub(center);
  pivot.add(guitar);
  pivot.quaternion.copy(front);
  scene.add(pivot, new HemisphereLight(0xe9e2ff, 0x947ab0, 2.15));
  for (const [color, intensity, position] of [[0xffeee0, 2.8, [-4,7,-5]], [0xa8bbff, 1.7, [5,-4,1]]]) {
    const light = new DirectionalLight(color,intensity);
    light.position.set(...position);
    scene.add(light);
  }

  const frets = [3.5858,3.2829,3.0008,2.7269,2.4685,2.2308];
  frets.slice(1).forEach((end,index) => {
    const plane = new Mesh(new PlaneGeometry(frets[index]-end-.012,.37),
      new MeshBasicMaterial({color:purple, transparent:true, opacity:0, depthWrite:false, side:DoubleSide}));
    plane.name = 'Casa' + index;
    plane.position.set((frets[index]+end)/2,.057,-.118);
    plane.rotation.x = -Math.PI/2;
    guitar.add(plane);
  });
  guitar.updateMatrixWorld(true);
  const meshes = new Map();
  guitar.traverse(node => { meshes.set(node.userData.name ?? node.name, node); });
  for (const part of parts) {
    part.location = new Vector3(...part.anchor).sub(center);
    part.center = new Vector3(...(part.focus ?? part.anchor)).sub(center);
    part.meshes = part.nodes.map(name => {
      const node = meshes.get(name);
      if (!node) throw Error('Peça ausente no modelo: ' + name);
      const highlights = [];
      node.traverse(mesh => {
        if (!mesh.isMesh) return;
        const originals = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const materials = originals.map(material => material.clone());
        mesh.material = Array.isArray(mesh.material) ? materials : materials[0];
        for (const material of materials) highlights.push({
          material, initial: material.color.clone(), emissive: material.emissive?.clone(),
          intensity: material.emissiveIntensity, plane: name.startsWith('Casa')
        });
      });
      return highlights;
    });
  }
  const canvas = renderer.domElement;
  view.prepend(canvas);
  model = {renderer, camera, scene, pivot, distance: 15};

  canvas.addEventListener('pointerdown', event => {
    if (locked || event.button !== 0 || drag) return;
    clearTimeout(readingReturnTimer);
    animation = null;
    hovered = null;
    drag = {id:event.pointerId, x:event.clientX, y:event.clientY};
    canvas.setPointerCapture(event.pointerId);
  });
  const turn = new Quaternion();
  canvas.addEventListener('pointermove', event => {
    if (locked || event.pointerId !== drag?.id) return;
    pivot.quaternion.premultiply(turn.setFromAxisAngle(new Vector3(0,0,1), (drag.x-event.clientX)*.009));
    pivot.quaternion.premultiply(turn.setFromAxisAngle(new Vector3(1,0,0), (event.clientY-drag.y)*.009));
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  canvas.addEventListener('lostpointercapture', event => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    if (readingPose) readingReturnTimer = setTimeout(() => moveTo(sideways,target.clone(),9.5),1000);
  });
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    if (readingPose || locked) return;
    animation = null;
    model.distance = Math.min(32, Math.max(3, model.distance * Math.exp(event.deltaY * .001)));
  }, {passive:false});
  canvas.addEventListener('click', () => { if (locked) dismissPart(); });

  if (!screen.hidden && !view.hidden) {
    status.textContent = '';
    resetFullModel();
    startDrawing();
  }
}

function resetFullModel() {
  target.set(0,0,0);
  model.offset = 0;
  model.distance = 15;
  model.pivot.quaternion.copy(readingPose ? upright : front);
  points.hidden = readingPose;
  if (readingPose) moveTo(sideways,target.clone(),9.5);
}

function draw(time) {
  if (screen.hidden || !model) { frame = 0; return; }
  const {renderer,camera,scene,pivot} = model;
  if (animation) {
    const progress = reduced.matches ? 1 : Math.min(1, (time-animation.start)/500);
    const easing = 1-Math.pow(1-Math.max(0,progress),3);
    pivot.quaternion.slerpQuaternions(animation.fromRotation, animation.toRotation, easing);
    target.lerpVectors(animation.fromTarget, animation.toTarget, easing);
    model.distance = animation.fromDistance + (animation.toDistance-animation.fromDistance)*easing;
    if (progress === 1) {
      animation = null;
      if (!locked && !readingPose) points.hidden = false;
    }
  }
  const width = view.clientWidth;
  const height = view.clientHeight;
  if (model.width !== width || model.height !== height) {
    renderer.setSize(width,height,false);
    model.width = width;
    model.height = height;
    camera.aspect = width/height;
  }
  const distance = model.distance * Math.max(1, (readingPose ? 1.12 : .85) / camera.aspect);
  camera.position.copy(target).add(new Vector3(0,distance,0));
  camera.lookAt(target);
  // Leave space for the description without shrinking the model canvas.
  const offset = locked ? (width > 650 ? width*.18 : width*.02) : 0;
  const previousOffset = model.offset ?? 0;
  model.offset = reduced.matches || Math.abs(offset-previousOffset) < .5 ? offset : previousOffset + (offset-previousOffset)*.22;
  camera.setViewOffset(width,height,model.offset,locked && width <= 650 ? height*.08 : 0,width,height);
  camera.updateMatrixWorld();

  const active = locked ?? hovered;
  face.set(0,1,0).applyQuaternion(pivot.quaternion);
  for (const part of parts) {
    projection.copy(part.location).applyQuaternion(pivot.quaternion).project(camera);
    const visible = face.y > .12 && Math.abs(projection.x) < .98 && Math.abs(projection.y) < .94 && projection.z < 1;
    part.button.style.visibility = visible ? 'visible' : 'hidden';
    part.button.style.left = (50+projection.x*50)+'%';
    part.button.style.top = (50-projection.y*50)+'%';
    const sequence = part.order ?? (part.colors ? part.nodes.map((_,i) => i) : null);
    const pulse = Math.floor(time / 390);
    const selected = sequence?.[pulse % sequence.length];
    part.meshes.forEach((group,index) => {
      const on = part === active && (!sequence || reduced.matches || selected === index);
      const color = part.colors?.[index] ?? purple;
      const strength = reduced.matches ? 1 : .72 + .28 * Math.sin(time * .012);
      for (const {material, initial, emissive, intensity, plane} of group) {
        if (plane) material.opacity = on ? .59 * strength : 0;
        else {
          material.color.copy(initial);
          if (on) material.color.lerp(highlightColor.set(color), .9 * strength);
          if (material.emissive) {
            if (on) material.emissive.set(color);
            else material.emissive.copy(emissive);
            material.emissiveIntensity = on ? .85 * strength : intensity;
          }
        }
      }
    });
  }
  renderer.render(scene,camera);
  frame = requestAnimationFrame(draw);
}
function startDrawing() {
  if (!frame) frame = requestAnimationFrame(draw);
}

let tuningFrame = 0;
let tuningStrings;

function prepareTuningStrings() {
  tuningStrings = buildTunerHeadstock(get('tuning-lesson-headstock'),'riff-lesson-tuner');
  tuningStrings.forEach(({label},index) => { label.textContent = standard[index]; });
}

const tuningSequence = [5,4,3,2,1,0];
const tuningPractice = get('tuning-lesson-practice');
const tuningMic = get('tuning-lesson-mic');
let liveTuning;
let micRequest = 0;

function paintTuning(step, cents, confirmation, pulse = 1) {
  const targetString = tuningSequence[step];
  const needle = get('tuning-lesson-needle');
  drawTunerDial(get('tuning-lesson-cents'),needle,get('tuning-lesson-note'),standard[targetString] ?? '✓',cents);
  get('tuning-lesson-fill').style.transform = 'scaleX(' + confirmation + ')';
  tuningStrings.forEach(({ring,paths},index) => {
    const active = targetString === index;
    const tuned = tuningSequence.indexOf(index) < step || (active && confirmation === 1);
    ring.classList.toggle('is-tuned',tuned);
    colorTunerString(paths,index,active,.55+.45*pulse);
  });
}

function startTuningLesson(practice) {
  if (!tuningStrings) prepareTuningStrings();
  const selector = tuningLesson.querySelector('details');
  const summary = selector.querySelector('summary');
  if (!summary.querySelector('svg')) summary.insertAdjacentHTML('beforeend',learnRowChevron('down'));
  selector.open = false;
  tuningLesson.querySelector('figure').setAttribute('aria-label', practice ?
    'Afinador para praticar com o microfone' : 'Demonstração do afinador em afinação padrão');
  tuningPractice.hidden = !practice;
  tuningLesson.querySelector(':scope > .tuning-lesson-help').hidden = practice;
  if (practice) {
    liveTuning = { step: 0, held: 0, lastGood: null };
    tuningMic.removeAttribute('aria-busy');
    window.updateIntroMic('',false);
    paintTuning(0,null,0);
    return;
  }
  const duration = 3300;
  const start = performance.now();
  function tick(now) {
    const elapsed = Math.max(0,now-start) % (tuningSequence.length * duration);
    const step = Math.floor(elapsed / duration);
    const phase = elapsed % duration;
    const settling = Math.max(0,1-phase / 1800);
    const cents = Math.round(Math.sin(phase / 290 + (step % 2 ? 1 : -1)) * 29 * settling);
    const confirmation = Math.min(1,Math.max(0,(phase-1800)/1050));
    paintTuning(step,reduced.matches ? 0 : cents,
      reduced.matches ? Number(confirmation === 1) : confirmation,
      reduced.matches ? 1 : .58 + .42*Math.cos(phase / 95));
    tuningFrame = requestAnimationFrame(tick);
  }
  tuningFrame = requestAnimationFrame(tick);
}

window.updateIntroMic = (message,active) => {
  if (!liveTuning) return;
  tuningMic.setAttribute('aria-pressed',String(active));
  tuningMic.setAttribute('aria-label',active ? 'Desligar microfone' : 'Ligar microfone');
  get('tuning-lesson-mic-status').textContent = active ? 'Toque a corda solta indicada no visor.' :
    !message || message === 'Microfone desligado.' ? 'Ligue o microfone e toque a corda solta indicada no visor.' : message === 'Entrada de áudio indisponível.' ?
      'Nenhum microfone disponível. Confira a conexão e tente novamente.' : message;
  if (!active) {
    liveTuning.held = 0;
    liveTuning.lastGood = null;
    paintTuning(liveTuning.step,null,Number(liveTuning.step === tuningSequence.length));
  }
};

tuningMic.onclick = async () => {
  if (input || inputPending) {
    stopInput();
    tuningMic.removeAttribute('aria-busy');
    return;
  }
  const request = ++micRequest;
  tuningMic.setAttribute('aria-busy','true');
  await startInput();
  if (request === micRequest) tuningMic.removeAttribute('aria-busy');
};

window.sampleIntroTuning = sample => {
  if (!liveTuning) return false;
  const state = liveTuning;
  if (state.step >= tuningSequence.length) return true;
  const expected = standardMidi[tuningSequence[state.step]];
  const cents = sample.pitch ? Math.round((sample.pitch.midi-expected)*100) : null;
  const now = sample.time * 1000;
  const good = cents !== null && Math.abs(cents) <= 6;
  if (good) {
    if (state.lastGood !== null) state.held += Math.min(100,Math.max(0,now-state.lastGood));
    state.lastGood = now;
  } else {
    state.lastGood = null;
    state.held = 0;
  }
  if (state.held >= 1500) {
    state.held = 0;
    state.lastGood = null;
    state.step++;
    paintTuning(state.step,null,Number(state.step === tuningSequence.length));
    if (state.step === tuningSequence.length) {
      stopInput();
      get('tuning-lesson-mic-status').textContent = 'As seis cordas estão afinadas.';
      tuningMic.disabled = true;
    }
  } else paintTuning(state.step,cents,state.held/1500);
  return true;
};

const readingLesson = get('guitar-reading-lesson');
const readingTab = get('guitar-reading-tab');
const readingModel = get('guitar-reading-model');
let neckPromise;
let readingNeck;
let readingFrame;
let readingTrack;

function stopReadingTab() {
  if (!introTabChart) return;
  cancelAnimationFrame(readingFrame);
  readingNeck?.suspend();
  introTabChart = undefined;
  state.track = readingTrack;
  get('player-storage').prepend(highway);
  highway.classList.toggle('smooth-scroll',get('smooth-scroll').checked);
  drawScore();
}

function startReadingTab() {
  readingTrack = state.track;
  state.track = 0;
  introTabChart = readingTabChart();
  readingTab.append(highway);
  drawScore();
  highway.classList.add('smooth-scroll');
  drawPlayhead();
  const notes = [...readingTab.querySelectorAll('.note')];
  const lanes = [...readingTab.querySelectorAll('.lane')];
  if (!neckPromise) neckPromise = import('./braco-3d.js').then(({createAulaNeck}) => createAulaNeck(readingModel,{ returnDelay: 1000, freeRotation: true, verticalOffset: .065 }))
    .then(neck => {
      readingNeck = neck;
      if (!introTabChart) neck.suspend();
      else {
        const highlighted = notes.findIndex(element => element.classList.contains('is-demonstrated'));
        neck.target({string: readingOpenStrings[Math.max(0,highlighted) % readingOpenStrings.length]+1, fret:0});
      }
    }).catch(error => console.error('Falha ao carregar o braço da guitarra.',error));
  readingNeck?.resume();
  let last = -1;
  const start = performance.now();
  function tick(now) {
    const beat = (Math.max(0,now-start)/800) % readingOpenStrings.length;
    const index = Math.floor(beat);
    viewport.scrollLeft = beatX(reduced.matches ? index : beat)-cursorX();
    drawPlayhead();
    if (index !== last) {
      notes[last]?.classList.remove('is-demonstrated');
      notes[index]?.classList.add('is-demonstrated');
      const string = readingOpenStrings[index];
      readingTab.style.setProperty('--reading-string-color',stringColors[string]);
      for (const lane of lanes) lane.classList.toggle('is-demonstrated',Number(lane.style.getPropertyValue('--string')) === string);
      readingNeck?.target({string:string+1,fret:0});
      readingNeck?.pluck();
      last = index;
    }
    readingFrame = requestAnimationFrame(tick);
  }
  readingFrame = requestAnimationFrame(tick);
}

window.setGuitarIntro = data => {
  if (!data) {
    if (screen.hidden) return;
    screen.hidden = true;
    cancelAnimationFrame(frame);
    cancelAnimationFrame(tuningFrame);
    clearTimeout(readingReturnTimer);
    stopReadingTab();
    if (liveTuning) {
      liveTuning = null;
      micRequest++;
      stopInput();
    }
    frame = 0;
    dismissPart(false);
    hovered = drag = animation = null;
    return;
  }
  const {lesson,module,exit} = data;
  const available = lesson.stages.filter(stage => !stage.emBreve);
  const stage = available.find(item => item.id === data.stage?.split('/')[0]) ?? available[0];
  const steps = lesson.steps.filter(step => !step.emBreve);
  const selected = steps.find(step => step.id === data.stage) ?? steps.find(step => step.stageId === stage.id);
  const stepIndex = steps.indexOf(selected);
  const index = lesson.stages.indexOf(stage);
  screen.hidden = false;
  get('guitar-intro-exit').href = exit;
  get('guitar-intro-number').textContent = 'Módulo ' + (learnModules.indexOf(module)+1) + ' – Aula ' + (module.lessons.indexOf(lesson)+1);
  get('guitar-intro-title').textContent = stage.titulo;
  get('guitar-intro-title').focus({preventScroll:true});
  const stageNav = get('guitar-intro-stages');
  stageNav.hidden = lesson.stages.length <= 1;
  stageNav.style.setProperty('--stage-count',lesson.stages.length);
  stageNav.replaceChildren(...lesson.stages.map((item,number) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.style.setProperty('--stage-offset',100*number/Math.max(1,lesson.stages.length-1)+'%');
    button.setAttribute('aria-label', item.titulo + (item.emBreve ? ' · Em breve' : ''));
    button.title = button.getAttribute('aria-label');
    button.disabled = Boolean(item.emBreve);
    if (item === stage) button.setAttribute('aria-current','step');
    button.classList.toggle('is-visited',lesson.stages.indexOf(item) < index);
    button.onclick = () => { location.hash = learnPlayerLink(lesson,item.id); };
    return button;
  }));
  const next = get('guitar-intro-next');
  const nextStage = steps[stepIndex+1];
  const final = !nextStage;
  next.disabled = false;
  next.textContent = final ? 'Próxima aula' : 'Próximo';
  next.classList.toggle('is-final',final);
  next.onclick = () => {
    if (nextStage) { location.hash = learnPlayerLink(lesson,nextStage.id); return; }
    if (!learnDone(lesson)) learnProgress.done.push(lesson.key);
    if (learnProgress.resume?.key === lesson.key) learnProgress.resume = null;
    saveLearnProgress();
    const following = module.lessons[module.lessons.indexOf(lesson)+1];
    location.hash = following?.available ? learnPlayerLink(following) :
      following ? '#aprender/' + module.id + '/' + following.id : exit;
  };
  const back = get('guitar-intro-back');
  const previousStage = steps[stepIndex-1];
  back.disabled = !previousStage;
  back.onclick = () => { if (!back.disabled) location.hash = learnPlayerLink(lesson,previousStage.id); };
  const tuning = stage.id === 'afinando-a-guitarra';
  const reading = stage.id === 'lendo-a-tablatura';
  const tab = reading && selected.id.endsWith('/cordas');
  readingPose = reading && !tab;
  readingLesson.hidden = !reading;
  readingLesson.querySelector('.guitar-reading-neck').hidden = !tab;
  readingTab.hidden = !tab;
  get('guitar-reading-copy').textContent = reading ? selected.texto : '';
  tuningLesson.hidden = !tuning;
  view.hidden = tuning || tab;
  view.classList.toggle('is-reading',readingPose);
  if (tab) { startReadingTab(); return; }
  if (tuning) {
    tuningMic.disabled = false;
    startTuningLesson(selected.id.endsWith('/pratica'));
    return;
  }
  if (model) {
    resetFullModel();
    startDrawing();
    return;
  }
  if (!modelPromise) {
    status.textContent = 'Carregando guitarra…';
    modelPromise = mountModel().catch(error => {
      console.error(error);
      view.classList.add('is-fallback');
      status.textContent = 'Modelo 3D indisponível. Você pode explorar as partes abaixo.';
    });
  }
};
