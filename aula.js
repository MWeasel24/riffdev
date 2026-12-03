'use strict';

const aula = {
  active: false, screen: 0, current: 0, running: false, rows: [],
  attack: 0, heard: 0, model: null
};

const currentAulaScreens = () => aula.content?.screens ?? [];
const currentAulaStarts = () => currentAulaScreens().flatMap((screen,index,screens) =>
  index === 0 || screen.stageId !== screens[index-1].stageId ? [index] : []);

const aulaTooltips = {
  '#preset': 'Muda a velocidade.',
  '#metro': 'Liga ou desliga o metrônomo.',
  '#repeat': 'Repete um trecho entre A e B.',
  '#free-note-wait': 'Espera você tocar a nota certa para avançar.',
  '#mic': 'Liga ou desliga o microfone.',
  '[data-panel="tuner"]': 'Abre o afinador.',
  '[data-panel="volume"]': 'Ajusta o volume das faixas e do metrônomo.',
  '[data-panel="settings"]': 'Abre os ajustes da tablatura e da prática.',
  '[data-panel="guitar"]': 'Abre os ajustes da entrada de áudio.'
};

function guidedAulaScreen() {
  return aula.active && aula.content?.lesson.interface === 'pratica-guiada' ? aula.content.screens[aula.screen] : null;
}

function currentAulaExercise() {
  return guidedAulaScreen()?.exercicio;
}

function aulaInstruction() {
  return $(aula.hostedExercise ? 'guitar-reading-copy' : 'aula-instruction');
}

function updateAulaSkip(pending) {
  const next = $('guitar-intro-next');
  next.textContent = pending ? 'Pular' : next.dataset.nextLabel;
}

function updateAulaExerciseMic(message, active) {
  if (!currentAulaExercise() || !aula.hostedExercise) return;
  const copy = aulaInstruction();
  const error = /indisponível|recusada|interrompida|desconectado/.test(message);
  $('guitar-reading-controls').dataset.micNeeded = String(!active && (!inputPending || error));
  copy.dataset.micError = String(error);
  if (active && aula.running) return guideAulaExercise();
  const task = 'toque cada corda **solta** conforme os números **0** forem chegando.';
  setLearnCopy(copy, error ? 'Não consegui acessar o microfone. Confira a conexão ou a permissão e tente de novo.' :
    active ? 'Sua vez! Toque cada corda **solta** conforme os números **0** forem chegando.' :
    inputPending ? 'Autorize o microfone no navegador para começar.' : 'Sua vez! Ligue seu microfone e ' + task);
}

function guideAulaExercise(wrongPitch) {
  if (!currentAulaExercise()) return;
  if (aula.hostedExercise && !input) return;
  const event = assessment[aula.current];
  if (!event) return;
  const string = event.group[0].string;
  const colors = ['roxa', 'verde', 'laranja', 'azul', 'amarela', 'vermelha'];
  const thickness = string === 5 ? 'a mais grossa, ' : string === 0 ? 'a mais fina, ' : '';
  const prompt = 'Toque a **' + (string + 1) + 'ª corda** (' + thickness + 'linha ' + colors[string] + ') solta.';
  const played = standardMidi.findIndex(midi => Math.abs(midi - wrongPitch) <= .45);
  const diff = string - played;
  let message = prompt;
  if (wrongPitch !== undefined) {
    if (played < 0 || diff === 0) message = 'Essa nota não corresponde à corda solta esperada. ' + prompt;
    else if (Math.abs(diff) === 1) {
      message = 'Quase! Você tocou a **' + (played + 1) + 'ª corda**. ' +
        (diff > 0 ? 'Volte uma para a **mais grossa**' : 'Avance uma para a **mais fina**') +
        ' (' + (string + 1) + 'ª corda, ' + colors[string] + ').';
    } else {
      message = 'Você tocou a **' + (played + 1) + 'ª corda** (bem mais ' +
        (diff > 0 ? 'fina' : 'grossa') + '). Procure a **' + (string + 1) + 'ª corda** (linha ' + colors[string] +
        '), mais perto das cordas ' + (diff > 0 ? 'grossas' : 'finas') + '.';
    }
  }
  setLearnCopy(aulaInstruction(), message, keyword => {
    const ordinal = /^([1-6])ª corda$/.exec(keyword);
    return stringColors[ordinal ? Number(ordinal[1]) - 1 : string];
  });
}

function showGuidedAulaResult() {
  if (!guidedAulaScreen()?.contagem) return;
  const hits = assessment.filter(event => event.result === 'correct').length;
  $('aula-guided-score').textContent = aula.scored ?
    hits + ' de ' + assessment.length + ' notas no tempo.' :
    'Ligue o microfone para medir suas notas ao repetir.';
  $('aula-guided-result').hidden = false;
}

function renderGuidedAulaHeader(starts, active) {
  const guided = Boolean(guidedAulaScreen());
  const heading = $('aula-guided-number');
  const stages = $('aula-guided-stages');
  heading.hidden = stages.hidden = !guided || Boolean(aula.content?.free);
  const exit = $('aula-close');
  const exitLabel = guided || aula.content?.free ? 'Sair' : 'Fechar aula';
  exit.textContent = exitLabel === 'Sair' ? exitLabel : '×';
  exit.setAttribute('aria-label', exitLabel);
  if (!guided || aula.content.free) return;
  const {module,lesson,screens} = aula.content;
  heading.textContent = 'Módulo ' + (learnModules.indexOf(module)+1) + ' – Aula ' + (module.lessons.indexOf(lesson)+1);
  stages.style.setProperty('--stage-count', starts.length);
  stages.replaceChildren(...starts.map((index,position) => {
    const button = node('button');
    button.type = 'button';
    button.setAttribute('aria-label',screens[index].stageTitle);
    button.style.setProperty('--stage-offset',100*position/Math.max(1,starts.length-1)+'%');
    if (index === active) button.setAttribute('aria-current','step');
    button.classList.toggle('is-visited',index < active);
    button.onclick = () => openAulaScreen(index);
    return button;
  }));
}

function setAulaTooltips(enabled) {
  Object.entries(aulaTooltips).forEach(([selector, tip]) => {
    const control = document.querySelector(selector);
    if (enabled) control.dataset.tip = tip;
    else delete control.dataset.tip;
  });
}

function setFreePlayerCollapsed(collapsed) {
  closePanel();
  $('aula').dataset.playerCollapsed = collapsed;
  $('aula-player').inert = collapsed;
  $('aula-compact-play').hidden = !collapsed;
  const button = $('aula-player-toggle');
  button.setAttribute('aria-expanded',String(!collapsed));
  button.setAttribute('aria-label',collapsed ? 'Expandir player' : 'Recolher player');
  setPlayButton();
}

function syncPracticeLayout() {
  const free = aula.active && aula.content?.free;
  const compact = free && window.riffCompactLayout.matches;
  const speed = $('speed');
  const mix = $('mix');
  if (compact) {
    $('practice-more-speed').append($('bpm'), speed);
    $('practice-more-volume').append(mix);
    if ($('aula').dataset.playerCollapsed === 'true') setFreePlayerCollapsed(false);
  } else if (speed.parentElement === $('practice-more-speed')) {
    closePanel();
    $('preset').before($('bpm'), speed);
    $('volume').append(mix);
  }
  if (free) aula.model?.setPracticePortrait(window.riffCompactLayout.matches);
}
window.riffCompactLayout.addEventListener('change', syncPracticeLayout);

function openAula(screen = 0, host = null) {
  aula.chart = currentAulaScreens()[screen].chart;
  aula.active = true;
  aula.hostedExercise = Boolean(host);
  aula.previous = { ...state, playing: false };
  (host?.tab ?? $('aula-tab')).append(highway);
  $('aula-player').append($('player-storage').querySelector('.player'));
  if (host) host.controls.append($('aula-player'));
  setAulaTooltips(true);
  $('aula').hidden = Boolean(host);
  setFreePlayerCollapsed(false);
  $('home').hidden = true;
  state.metro = false;
  togglePressed(metro,false);
  state.repeat = false;
  togglePressed($('repeat'),false);
  state.speed = 100;
  if (aula.content?.free) options($('song'),aula.content.screens.map(item => item.stageTitle));
  else renderAulaOutline();
  openAulaScreen(screen);
}

function closeAula() {
  if (!aula.active) return;
  $('practice-welcome').close();
  clearTimeout(aula.hintTimer);
  cancelAulaGlide();
  aula.running = false;
  stop();
  closePanel();
  stopInput();
  aula.active = false;
  syncPracticeLayout();
  if (aula.content?.free) {
    $('guitar').querySelector('h2').after($('input-calibration'));
    $('practice-calibration').hidden = true;
    $('song').replaceChildren();
    $('practice-camera-setting').hidden = true;
    $('aula-player').inert = false;
  }
  aula.content = null;
  $('player-storage').prepend(highway);
  highway.after($('aula-player').querySelector('.player'));
  setAulaTooltips(false);
  $('aula').hidden = true;
  if (aula.hostedExercise) {
    $('aula').querySelector('.aula-footer').append($('aula-player'));
    highway.classList.toggle('smooth-scroll', $('smooth-scroll').checked);
  } else aula.model?.suspend();
  aula.hostedExercise = false;
  aula.model = null;
  aula.modelContainer = null;
  Object.assign(state, aula.previous);
  togglePressed($('metro'),state.metro);
  togglePressed($('repeat'),state.repeat);
  options($('track'),song().tracks.map(item=>item.name));
  const { a, b, beat } = aula.previous;
  $('speed').value = state.speed;
  setTrack();
  state.a = a;
  state.b = b;
  seek(beat);
}

function openAulaScreen(index) {
  const screens = currentAulaScreens();
  const screen = screens[index];
  if (screen.interface === 'introducao') {
    location.hash = learnPlayerLink(aula.content.lesson, screen.id);
    return;
  }
  clearTimeout(aula.hintTimer);
  cancelAulaGlide();
  aula.running = false;
  stop();
  closePanel();
  aula.screen = index;
  const free = Boolean(aula.content?.free);
  if (!free) rememberLearnLesson(index);
  aula.current = 0;
  aula.target = null;
  aula.lastFreePulse = null;
  aula.lastFreeBeat = -Infinity;
  aula.lastCameraPlan = -Infinity;
  aula.model?.resetPhrase?.();
  aula.hintEvent = null;
  aula.hintVisible = false;
  aula.scored = false;
  $('aula-guided-result').hidden = true;
  aula.rows = [];
  aula.heard = aula.attack;
  aula.chart = screen.chart;
  state.track = 0;
  const guided = Boolean(guidedAulaScreen());
  const exercise = !free && Boolean(screen.exercicio);
  $('aula').dataset.guided = guided;
  $('aula').dataset.free = free;
  syncPracticeLayout();
  $('aula').dataset.exercise = exercise;
  $('aula-free-tools').hidden = !free;
  $('practice-camera-setting').hidden = !free;
  $('practice-welcome-help').hidden = !free;
  $('aula-instruction').hidden = free;
  $('aula').querySelector('.aula-nav').hidden = free;
  $('aula-free-guitar').hidden = !free && !exercise;
  if (free) {
    $('practice-calibration').hidden = false;
    $('practice-calibration').append($('input-calibration'));
    togglePressed($('free-note-wait'),Boolean(aula.freeWait));
    $('song').value = index;
    options($('track'),screen.chart.tracks.map(item=>item.name));
  }
  $('aula-guided-model').hidden = !guided || free || exercise;
  $('aula-neck-model').hidden = guided;
  if (guided && !free) {
    state.metro = Boolean(screen.contagem);
    togglePressed($('metro'),state.metro);
  }
  $('aula').dataset.screen = String(index);
  $('aula').dataset.interactive = Boolean(screen.mode);
  $('aula').dataset.intro = index === 0 && screen.fret === undefined;
  const starts = currentAulaStarts();
  const start = starts.findLast(step => step <= index);
  const stage = starts.indexOf(start) + 1;
  $('aula-title').textContent = aula.chart.title + ' · Etapa ' + stage + ' de ' + starts.length;
  setLearnCopy(aulaInstruction(), screen.text);
  if (exercise) updateAulaExerciseMic('', Boolean(input));
  const image = $('aula-content-image');
  image.hidden = !screen.image;
  $('aula-neck').hidden = Boolean(screen.image);
  if (screen.image) {
    image.src = screen.image;
    image.alt = screen.imagemAlt ?? '';
  } else image.removeAttribute('src');
  $('aula-tab').hidden = screen.fret === undefined;
  $('aula-player').hidden = !screen.mode;
  $('aula-back').disabled = index === 0;
  const last = screens.length - 1;
  if (guided) $('aula-title').textContent = screen.stageTitle;
  if (!aula.hostedExercise) renderGuidedAulaHeader(starts,start);
  $('aula-skip').hidden = guided || !starts.some(step => step > index);
  $('aula-next').textContent = index === last ? 'Concluir' : 'Continuar';
  if (guided && index < last) $('aula-next').textContent = 'Próximo';
  $('aula-next').disabled = free && index === last;
  document.querySelectorAll('[data-aula-step]').forEach(button => {
    const current = Number(button.dataset.aulaStep) === start;
    if (current) {
      button.setAttribute('aria-current', 'step');
      button.closest('details').open = true;
    }
    else button.removeAttribute('aria-current');
  });
  if (!screen.mode) stopInput();
  setTrack();
  if (aulaWait()) seekGuidedAulaTime(state.beat);
  else updateAulaTarget();
  if (!aula.hostedExercise) loadAulaModel();
  toggleAulaOutline(false);
  $('aula-title').focus({ preventScroll: true });
}

function aulaWait() {
  return aula.active && (aula.content?.free ? Boolean(aula.freeWait) : currentAulaScreens()[aula.screen]?.mode === 'wait');
}

function paintPracticeNotes(beat, notes, changed) {
  if (aula.paintedAssessment !== assessment) {
    aula.paintedAssessment = assessment;
    aula.passedCount = 0;
    aula.paintedNotes = new Set();
    changed = true;
  }
  const passedCount = firstAssessmentAt(beat);
  const previous = aula.paintedNotes;
  const active = changed ? new Set(notes) : previous;
  for (let index = Math.min(passedCount, aula.passedCount); index < Math.max(passedCount, aula.passedCount); index++) {
    for (const note of assessment[index].group) {
      note.element.classList.toggle('aula-passed', index < passedCount && !active.has(note));
    }
  }
  if (changed) {
    for (const note of previous) if (!active.has(note)) {
      note.element.classList.remove('aula-current');
      note.element.classList.toggle('aula-passed', note.start < beat);
    }
    for (const note of active) {
      note.element.classList.remove('aula-passed');
      note.element.classList.add('aula-current');
    }
    aula.paintedNotes = active;
  }
  aula.passedCount = passedCount;
}

function updateAulaProgress() {
  if (aula.active && !aulaWait() && currentAulaScreens()[aula.screen]?.mode === 'continuous') {
    const free = aula.content?.free;
    const beat = free ? visualBeat() : state.beat;
    const target = assessment[Math.max(0, firstAssessmentAt(beat + (free ? 0 : .025), true) - 1)];
    const notes = free ? practiceNotesAt(beat) : [];
    const changed = free && (notes.length !== aula.activeNotes?.length ||
      notes.some((note, index) => note !== aula.activeNotes[index]));
    if (changed || target !== aula.target) {
      aula.target = target;
      aula.activeNotes = notes;
      if (changed || !free) updateAulaTarget(false);
    }
    if (free) {
      if (!state.playing || beat < 0 || beat < aula.lastFreeBeat) aula.lastFreePulse = null;
      if (state.playing && notes.some(note => note.start === target?.start && !note.continuation) &&
          target !== aula.lastFreePulse) {
        aula.lastFreePulse = target;
        aula.model?.pluck();
      }
      aula.lastFreeBeat = beat;
      planPracticeCamera(target);
      paintPracticeNotes(beat, notes, changed);
      return;
    }
    for (const event of assessment) for (const note of event.group) {
      const current = Math.abs(event.start - beat) <= .08;
      note.element.classList.toggle('aula-passed', event.start < beat - .08);
      note.element.classList.toggle('aula-current', current);
    }
  }
  if (aula.content?.free && aulaWait()) {
    const current = assessment[Math.max(0, firstAssessmentAt(state.beat + .025, true) - 1)];
    planPracticeCamera(current);
  }
}

function planPracticeCamera(current) {
  if (aula.hostedExercise || !aula.model?.followPhrase || $('practice-camera').value === 'livre') return;
  const now = performance.now();
  if (aula.cameraGeneration === assessmentGeneration && now-aula.lastCameraPlan < 85) return;
  aula.cameraGeneration = assessmentGeneration;
  aula.lastCameraPlan = now;
  const time = Math.max(0,seconds(state.beat));
  const speed = state.speed / 100;
  const limit = time + 1.5 * speed;
  const groups = [];
  let low = Infinity;
  let high = -Infinity;
  let isolated = false;
  const relevantFrets = event => event?.group.map(note => note.fret)
    .filter(fret => Number.isInteger(fret) && fret > 0 && fret <= 22) ?? [];
  const currentFrets = relevantFrets(current);
  const first = current ? firstAssessmentAt(current.start) : 0;
  for (let index=first; index<assessment.length && assessment[index].time<=limit; index++) {
    const event = assessment[index];
    const frets = relevantFrets(event);
    if (frets.length) groups.push({event,frets,index});
  }
  if (!groups.length || (!currentFrets.length && groups[0].event.time-time > .45 * speed)) {
    aula.model.followPhrase(null,null,false);
    return;
  }
  // A sustained landing far from the current phrase can be framed just before its attack.
  const leading = groups[0].frets;
  const landing = groups.findIndex(({event,frets},index) => index > 0 &&
    event.time > time && event.time-time <= .62 * speed &&
    (Math.min(...frets)-Math.max(...leading) >= 8 || Math.min(...leading)-Math.max(...frets) >= 8) &&
    (event.tailDuration >= .24 * speed || groups[index+1]?.frets.some(fret =>
      frets.some(landingFret => Math.abs(fret-landingFret) <= 3))));
  if (landing > 0) groups.splice(0,landing);
  for (const {event,frets,index} of groups) {
    const before = assessment[index-1];
    const after = assessment[index+1];
    const neighboring = [...relevantFrets(before),...relevantFrets(after)];
    const short = event.tailDuration <= .18 * speed && after && after.time-event.time <= .23 * speed;
    const isolatedJump = frets.length === 1 && short && relevantFrets(before).length &&
      relevantFrets(after).length && neighboring.every(fret => Math.abs(fret-frets[0]) >= 7) &&
      Math.max(...neighboring)-Math.min(...neighboring) <= 3;
    if (isolatedJump && groups.length > 1) { isolated = true; continue; }
    low = Math.min(low,...frets);
    high = Math.max(high,...frets);
  }
  aula.model.followPhrase(low,high,isolated,landing > 0);
}

function updateAulaTarget(moveCursor = true) {
  const screen = currentAulaScreens()[aula.screen];
  const continuous = screen.mode === 'continuous' && !aulaWait();
  const event = continuous ? aula.target ?? assessment[0] : assessment[aula.current];
  const notes = continuous && aula.content?.free ? practiceNotesAt(visualBeat()) :
    screen.mode ? event?.group ?? [] : [{ string: screen.string ?? 5, fret: screen.fret }];
  const { fret, string } = notes[0] ?? {};
  const hintDelay = screen.dicaMs;
  if (hintDelay && event !== aula.hintEvent) {
    clearTimeout(aula.hintTimer);
    aula.hintEvent = event;
    aula.hintVisible = false;
    if (event) aula.hintTimer = setTimeout(() => {
      aula.hintVisible = true;
      updateAulaTarget(false);
    },hintDelay);
  }
  const targetVisible = fret !== undefined && string !== undefined && (!hintDelay || aula.hintVisible);
  $('aula-neck-target').hidden = !targetVisible;
  $('aula-neck-target').style.setProperty('--target-y', (40 + (string ?? 0) * 5) + '%');
  $('aula-neck-target').dataset.fret = fret ?? '';
  $('aula-neck-target').querySelector('span').textContent = fret ?? '';
  aula.model?.target(targetVisible ? notes.map(note => ({ string: note.string + 1, fret: note.fret })) : null);
  const highlighted = new Set(targetVisible && !hintDelay ? notes.map(note => note.string) : []);
  for (const group of score.querySelectorAll('.measure, .score-edge')) {
    group.querySelectorAll('.lane').forEach((lane, index) => {
      lane.classList.toggle('aula-lane-target', highlighted.has(index));
      if (highlighted.has(index)) lane.style.setProperty('--aula-string', stringColors[index]);
    });
  }
  if (continuous || (fret === undefined && !guidedAulaScreen())) return;
  if (moveCursor) seek(event?.start ?? end());
  assessment.forEach((item, index) => item.group.forEach(({ element: noteElement }) => {
    noteElement.classList.toggle('aula-current', index === aula.current);
    noteElement.classList.toggle('aula-passed', index < aula.current);
    noteElement.dataset.aulaResult = aula.rows[index] ? '✓' : '';
    const label = noteElement.querySelector('.note-label');
    label.textContent = label.dataset.label + (aula.rows[index] ? ', acerto' : '');
  }));
}

function seekGuidedAulaTime(beat) {
  cancelAulaGlide();
  seek(beat);
  const next = assessment.findIndex(event => event.start >= state.beat - .0001 &&
    (!aula.content?.free || waitForPracticeEvent(event)));
  aula.current = next < 0 ? assessment.length : next;
  aula.heard = aula.attack;
  updateAulaTarget(false);
  if (aula.running) continueGuidedAula();
}

function waitForPracticeEvent(event) {
  return event?.eligible && event.group.some(note => Number.isInteger(note.fret));
}

function continueGuidedAula() {
  const [start,finish] = range();
  const free = aula.content?.free;
  if (free) {
    while (aula.current < assessment.length && !waitForPracticeEvent(assessment[aula.current])) aula.current++;
  }
  const next = assessment[aula.current];
  const event = next && next.start < finish ? next : null;
  const to = event?.start ?? finish;
  const finishRun = () => {
    if (free && state.repeat) {
      aula.rows = [];
      seekGuidedAulaTime(state.a === null && state.b === null ? -introBeats() : start);
    } else {
      aula.running = false;
      setPlayButton();
    }
  };
  if (state.beat >= to - .0001) {
    if (!event) finishRun();
    else if (currentAulaExercise()) aula.model?.pluck();
    return;
  }
  let previous = performance.now();
  function move(now) {
    const time = seconds(state.beat);
    const elapsed = (now-previous)/1000;
    previous = now;
    const delta = time < 0 ? elapsed : elapsed * state.speed / 100;
    state.beat = Math.min(to,beatFromSeconds(time+delta));
    clickAtPosition();
    updatePosition(true);
    if (state.beat < to) aula.glide = requestAnimationFrame(move);
    else {
      aula.glide = 0;
      aula.heard = aula.attack;
      configureInputAnalysis();
      if (!event) finishRun();
      else if (currentAulaExercise()) aula.model?.pluck();
    }
  }
  metroBeat = undefined;
  clickAtPosition();
  aula.glide = requestAnimationFrame(move);
}

function cancelAulaGlide() {
  cancelAnimationFrame(aula.glide);
  aula.glide = 0;
}

function assessAulaSample(sample) {
  if (!aulaWait()) return false;
  aula.attack = sample.attackId;
  if (!aula.running || aula.glide || sample.attackId === aula.heard) return true;
  const event = assessment[aula.current];
  const chord = aula.content?.free && event?.pitches.length > 1;
  if (!sample.pitch && !chord) return true;
  const matches = chord ? sample.chordMatches?.some(item => item.key === event.start && item.matches) :
    sample.pitch && event && Math.abs(sample.pitch.midi - (aula.content?.free ? event.pitches[0] ?? event.midi : event.midi)) <= .45;
  if (matches) {
    aula.heard = sample.attackId;
    aula.rows[aula.current] = true;
    updateAulaTarget(false);
    aula.model?.pluck();
    aula.current++;
    if (aula.content?.free) {
      while (aula.current < assessment.length && !waitForPracticeEvent(assessment[aula.current])) aula.current++;
    }
    updateAulaTarget(false);
    if (currentAulaExercise() && aula.current === assessment.length &&
        assessment.every((_, index) => aula.rows[index])) {
      completeLearnExercise(aula.content.lesson, currentAulaExercise());
      if (aula.hostedExercise) updateAulaSkip(false);
      setLearnCopy(aulaInstruction(), 'Isso aí! Você conseguiu.');
      aula.running = false;
      setPlayButton();
      return true;
    }
    guideAulaExercise();
    continueGuidedAula();
  } else if (currentAulaExercise() && sample.pitch) {
    aula.heard = sample.attackId;
    guideAulaExercise(sample.pitch.midi);
  }
  return true;
}

function toggleAulaWait() {
  if (aula.running) {
    aula.running = false;
    cancelAulaGlide();
    setPlayButton();
    return;
  }
  if (aula.current >= assessment.length || state.beat >= range()[1]) {
    aula.rows = [];
    seekGuidedAulaTime(state.a !== null || state.b !== null ? range()[0] : -introBeats());
  }
  aula.heard = aula.attack;
  aula.running = true;
  setPlayButton();
  guideAulaExercise();
  if (!input && !inputPending) {
    aula.heard = aula.attack = 0;
    startInput();
  }
  continueGuidedAula();
}

function toggleAulaOutline(open) {
  $('aula-outline').hidden = !open;
  $('aula-lessons').setAttribute('aria-expanded', String(open));
}

const aulaModels = new Map();

async function loadAulaModel() {
  const container = $(aula.content?.free || currentAulaExercise() ? 'aula-free-guitar' :
    guidedAulaScreen() ? 'aula-guided-model' : 'aula-neck-model');
  if (container === aula.modelContainer) return;
  aula.model?.suspend();
  aula.modelContainer = container;
  aula.model = null;
  if (location.protocol === 'file:') return;
  if (!aulaModels.has(container)) {
    const options = container.id === 'aula-free-guitar' ?
      {returnDelay:1000,freeRotation:true,verticalOffset:.13,fullGuitar:true} : container.id === 'aula-guided-model' ?
      {returnDelay:1000,freeRotation:true,verticalOffset:.13} : {};
    aulaModels.set(container,import('./braco-3d.js').then(({createAulaNeck}) => createAulaNeck(container,options)));
  }
  try {
    const model = await aulaModels.get(container);
    if (!aula.active || container !== aula.modelContainer) return model.suspend();
    aula.model = model;
    model.resume();
    if (aula.content?.free) {
      model.setCameraMode($('practice-camera').value);
      model.setPracticePortrait(window.riffCompactLayout.matches);
    }
    updateAulaTarget(false);
    if (aula.content?.free) planPracticeCamera(aula.target ?? assessment[0]);
  } catch (error) {
    aulaModels.delete(container);
    if (aula.modelContainer === container) aula.modelContainer = null;
    console.info('Braço 2D disponível:',error.message);
  }
}

function renderAulaOutline() {
  const outline = $('aula-outline');
  const { module, lesson, screens } = aula.content;
  const group = document.createElement('details');
  group.open = true;
  group.append(node('summary', '', lesson.titulo));
  currentAulaStarts().forEach((index, stage) => {
    const button = node('button', '', 'Etapa ' + (stage + 1) + ' · ' + screens[index].stageTitle);
    button.dataset.aulaStep = index;
    group.append(button);
  });
  outline.replaceChildren(node('p', '', module.titulo), group);
}

function initAula() {
  $('free-note-wait').onclick = () => {
    if (!aula.content?.free) return;
    const wasPlaying = state.playing || aula.running;
    stop();
    cancelAulaGlide();
    aula.running = false;
    aula.freeWait = !aula.freeWait;
    applyNoteSettings();
    aula.rows = [];
    aula.target = null;
    togglePressed($('free-note-wait'),aula.freeWait);
    if (aula.freeWait) {
      seekGuidedAulaTime(state.beat);
      if (wasPlaying) toggleAulaWait();
    } else {
      for (const event of assessment) for (const note of event.group) {
        note.element.classList.remove('aula-current', 'aula-passed');
      }
      aula.paintedAssessment = null;
      seek(state.beat);
      setPlayButton();
      if (wasPlaying) togglePlayback();
    }
  };
  $('aula-player-collapse').innerHTML = learnRowChevron('down');
  $('aula-player-collapse').onclick = () => setFreePlayerCollapsed(true);
  $('aula-player-toggle').innerHTML = learnRowChevron('down');
  $('aula-player-toggle').onclick = async () => {
    if ($('aula').dataset.playerCollapsed !== 'true') {
      setFreePlayerCollapsed(true);
      return;
    }
    if (window.riffMotionReduced()) {
      setFreePlayerCollapsed(false);
      return;
    }
    const button = $('aula-player-toggle');
    const content = aula.content;
    if (button.dataset.fading) return;
    button.dataset.fading = 'true';
    const animations = [$('aula-compact-play'),button].map(control =>
      control.animate([{opacity:getComputedStyle(control).opacity},{opacity:0}],
        {duration:190,easing:'ease-in',fill:'forwards'}));
    try {
      await Promise.allSettled(animations.map(animation => animation.finished));
      if (aula.active && aula.content === content) setFreePlayerCollapsed(false);
    } finally {
      animations.forEach(animation => animation.cancel());
      delete button.dataset.fading;
    }
  };
  $('aula-compact-play').onclick = () => $('play').click();
  $('practice-camera').onchange = () => {
    if (!aula.content?.free) return;
    aula.model?.setCameraMode($('practice-camera').value);
    aula.lastCameraPlan = -Infinity;
    planPracticeCamera(aula.target);
  };
  $('aula-lessons').onclick = () => toggleAulaOutline($('aula-outline').hidden);
  $('aula-outline').addEventListener('click', event => {
    const button = event.target.closest('[data-aula-step]');
    if (button) openAulaScreen(Number(button.dataset.aulaStep));
  });
  $('aula').addEventListener('pointerdown', event => {
    if (!event.target.closest('.aula-menu')) toggleAulaOutline(false);
  });
  $('aula').addEventListener('keydown', event => {
    if (event.key !== 'Escape' || $('aula-outline').hidden) return;
    toggleAulaOutline(false);
    $('aula-lessons').focus();
  });
  $('aula-guided-repeat').onclick = () => {
    seek(-introBeats());
    togglePlayback();
  };
  $('aula-next').onclick = () => {
    if (aula.content?.free) { openAulaScreen(aula.screen + 1); return; }
    if (aula.content && aula.screen === currentAulaScreens().length - 1) {
      const guided = guidedAulaScreen();
      const {module,lesson} = aula.content;
      const next = guided ? module.lessons[module.lessons.indexOf(lesson)+1] : null;
      completeLearnLesson();
      location.hash = next?.available ? learnPlayerLink(next) : next ?
        '#aprender/' + module.id + '/' + next.id :
        guided ? '#aprender/' + module.id + '/' + lesson.id : learnReturnHash;
      return;
    }
    if (aula.screen < currentAulaScreens().length - 1) openAulaScreen(aula.screen + 1);
    else location.hash = '';
  };
  $('aula-back').onclick = () => openAulaScreen(aula.screen - 1);
  $('aula-skip').onclick = () => {
    const next = currentAulaStarts().find(step => step > aula.screen);
    if (next !== undefined) openAulaScreen(next);
  };
}
