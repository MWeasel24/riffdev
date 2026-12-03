'use strict';

const $ = id => document.getElementById(id);
const viewport = $('viewport');
const highway = viewport.closest('.highway');
const score = $('score');
const beatsPerBar = 4;
const state = {
  track: 0, beat: 0, speed: 100, playing: false,
  a: null, b: null, repeat: false, metro: false
};
const mixLevels = new Map();
let audio;
let frame;
let previousTime;
let metroBeat;
let metroFlash;
let selection;
let drag;
let panelButton;
let lastSynthBeat = -Infinity;
const soundingVoices = new Set();
const transportHistory = [];
let assessmentGeneration = 0;

function transportPosition(at = audio?.currentTime ?? 0) {
  let index = transportHistory.length - 1;
  while (index > 0 && transportHistory[index].audioTime > at) index--;
  const entry = transportHistory[index];
  if (!entry) return { time: seconds(state.beat), playing: state.playing, generation: assessmentGeneration };
  let elapsed = entry.playing ? Math.max(0, at - entry.audioTime) : 0;
  let time = entry.time;
  if (time < 0) {
    const preparation = Math.min(-time, elapsed);
    time += preparation;
    elapsed -= preparation;
  }
  time += elapsed * entry.rate;
  return { time, playing: entry.playing, generation: entry.generation };
}

function captureTransport() {
  transportHistory.push({
    audioTime: audio?.currentTime ?? 0, time: seconds(state.beat),
    playing: state.playing, rate: state.speed / 100, generation: assessmentGeneration
  });
  if (transportHistory.length > 64) transportHistory.shift();
}

function syncTransport() {
  if (state.playing && audio && transportHistory.length) state.beat = beatFromSeconds(transportPosition().time);
}

let introTabChart;
const idleChart = readingTabChart();
const song = () => introTabChart ?? (aula.active ? aula.chart : idleChart);
const track = () => song().tracks[state.track];
const end = () => track().bars.length * beatsPerBar;
const timelineOffsets = new WeakMap();
function offsetsFor(timeline) {
  let offsets = timelineOffsets.get(timeline);
  if (!offsets) {
    offsets = [0];
    for (const bar of timeline) offsets.push(offsets[offsets.length - 1] + bar.seconds);
    timelineOffsets.set(timeline, offsets);
  }
  return offsets;
}
function seconds(beat) {
  const {timeline, bpm} = song();
  if (!timeline || beat < 0) return beat * 60 / bpm;
  const bar = Math.min(Math.floor(beat / 4), timeline.length - 1);
  return offsetsFor(timeline)[bar] + (beat / 4 - bar) * timeline[bar].seconds;
}
function beatFromSeconds(time) {
  const {timeline, bpm} = song();
  if (!timeline || time < 0) return time * bpm / 60;
  const offsets = offsetsFor(timeline);
  if (time >= offsets.at(-1)) return end();
  let left = 0;
  let right = timeline.length;
  while (right - left > 1) {
    const middle = (left + right) >>> 1;
    if (offsets[middle] <= time) left = middle;
    else right = middle;
  }
  return left * 4 + (time - offsets[left]) / timeline[left].seconds * 4;
}
const beatRate = () => song().timeline && state.beat >= 0 ?
  4 / song().timeline[Math.min(Math.floor(state.beat / 4), track().bars.length - 1)].seconds :
  song().bpm / 60;
const range = () => [state.a ?? 0, state.b ?? end()];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const measureWidth = () => score.querySelector('.measure').getBoundingClientRect().width;
const leadWidth = () => score.firstElementChild.getBoundingClientRect().width;
const noteInset = () => parseFloat(getComputedStyle(score.querySelector('.measure')).marginRight);
const cursorX = () => viewport.clientWidth * Number($('cursor-position').value) / 100;
const visualBeat = () => beatFromSeconds(seconds(state.beat) - Number($('delay').value) / 1000 * state.speed / 100);
function beatX(beat) {
  const width = measureWidth();
  const inset = noteInset();
  if (beat < 0) return leadWidth() + inset + beat * width / beatsPerBar;
  const index = Math.min(Math.floor(beat / beatsPerBar), track().bars.length - 1);
  const phase = beat - index * beatsPerBar;
  const gapStart = Math.min(3.99, Math.max(3.8, ...track().bars[index].notes.map(n => n.beat)));
  const extra = phase > gapStart ? inset * (phase - gapStart) / (4 - gapStart) : 0;
  return leadWidth() + index * (width + inset) + inset + phase * width / beatsPerBar + extra;
}
const introBeats = () => guidedAulaScreen()?.contagem ?? 2 * song().bpm / 60;
const timeLabel = value => {
  const rounded = value < 0 ? Math.ceil(Math.abs(value) - .001) : Math.floor(value + .001);
  return (value < -.001 ? '−' : '') + Math.floor(rounded / 60) + ':' + String(rounded % 60).padStart(2, '0');
};

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function icon(name) {
  const img = node('img');
  img.src = 'assets/' + name + '.svg';
  img.alt = '';
  img.draggable = false;
  return img;
}

function options(select, items) {
  select.replaceChildren(...items.map((label, index) => new Option(label, index)));
}

function setFill(slider) {
  const fill = 100 * (slider.value - slider.min) / (slider.max - slider.min);
  slider.style.setProperty('--fill', fill + '%');
}

const markings = {
  hammer: ['h', 'Hammer-on'], pull: ['p', 'Pull-off'], slide: ['s', 'Slide'],
  bend: ['full', 'Bend de um tom'], half: ['½', 'Bend de meio tom'],
  tap: ['T', 'Tapping'], natural: ['N.H', 'Harmônico natural'],
  pinch: ['P.H', 'Pinch harmonic'], whammy: ['', 'Alavanca'],
  vibrato: ['', 'Vibrato'], tremolo: ['', 'Tremolo'], tie: ['', 'Ligadura']
};
const waves = {
  vibrato: 'M0 6q4 -7 8 0t8 0 8 0 8 0 8 0 8 0',
  tremolo: 'M0 6l3 -5 3 10 3 -10 3 10 3 -10 3 10 3 -10 3 10 3 -10 3 10 3 -10 3 10 3 -10 3 10 3 -5',
  whammy: 'M0 3l11 8 10 -8 10 8 12 -5'
};

function drawNote(data, next) {
  const element = node('span', data.gp ? 'note gp-note' : ['note', data.technique].filter(Boolean).join(' '));
  element.style.setProperty('--x', xPosition(data.beat) + '%');
  element.style.setProperty('--string', data.string);
  element.style.setProperty('--string-color', stringColors[data.string]);
  if (next) {
    element.style.setProperty('--span', 'max(.35em, calc(var(--measure) * ' +
      (next.beat - data.beat) / beatsPerBar + ' - 1em))');
  }
  const [symbol, description] = markings[data.technique] ?? [];
  const label = (data.fret === 'X' ? 'Nota abafada' : 'Casa ' + data.fret) +
    ', corda ' + (data.string + 1) + (description ? ', ' + description : '');
  if (description) element.title = description;
  const number = node('span', 'fret', data.fret);
  number.setAttribute('aria-hidden', 'true');
  const accessible = node('span', 'sr-only note-label', label);
  accessible.dataset.label = label;
  element.append(number, accessible);
  if (data.gp) {
    decorateGpFret(element, number, data);
    return element;
  }
  if (symbol) {
    const mark = node('span', 'tech', symbol);
    mark.setAttribute('aria-hidden', 'true');
    element.append(mark);
  }
  if (['hammer', 'pull', 'slide', 'bend', 'half', 'tie'].includes(data.technique)) element.append(node('span', 'arc'));
  if (waves[data.technique]) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 48 12');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('wave');
    svg.innerHTML = '<path d="' + waves[data.technique] + '" fill="none" stroke="currentColor"/>';
    element.append(svg);
  }
  return element;
}

function xPosition(beat) {
  return beat / beatsPerBar * 100;
}

function drawLanes(staff, tuning) {
  tuning.forEach((_, string) => {
    const lane = node('span', 'lane');
    lane.style.setProperty('--string', string);
    staff.append(lane);
  });
}

function drawScore() {
  const current = track();
  $('strings').replaceChildren(...current.tuning.map((pitch, index) => {
    const lane = node('div', 'string');
    lane.style.setProperty('--string', index);
    const badge = node('span', '', pitch);
    badge.style.setProperty('--string-color', stringRings[index]);
    badge.setAttribute('aria-label', 'Corda ' + (index + 1) + ', ' + pitch);
    lane.append(badge);
    return lane;
  }));
  const meter = node('span', 'string-meter', current.bars[0].meter || '4/4');
  $('strings').prepend(meter);
  const notation = prepareGpNotation(current);
  highway.style.setProperty('--gp-space', notation.rows ? 'calc(' + notation.rows + ' * var(--gp-row-height))' : '0px');
  const measures = current.bars.map((bar, index) => {
    const measure = node('div', 'measure');
    const number = node('span', 'measure-number', index + 1);
    measure.append(number);
    if (bar.label) measure.append(node('span', 'section-label', bar.label));
    drawLanes(measure, current.tuning);
    for (const bounds of bar.mutes ?? (bar.mute ? [bar.mute] : [])) {
      const mute = node('span', 'palm', 'P.M.');
      mute.title = 'Palm mute';
      mute.style.setProperty('--x', xPosition(bounds[0]) + '%');
      mute.style.setProperty('--length', xPosition(bounds[1]) + '%');
      measure.append(mute);
    }
    const chordNames = new Set();
    for (const data of bar.notes) {
      const next = bar.notes.find(note => note.string === data.string && note.beat > data.beat);
      measure.append(drawNote(data, next));
      if (!data.gp && data.chord && !chordNames.has(data.beat)) {
        chordNames.add(data.beat);
        const label = node('span', 'chord-name', data.chord);
        label.style.setProperty('--x', xPosition(data.beat) + '%');
        measure.append(label);
      }
    }
    paintGpMeasure(measure, index, notation, bar);
    return measure;
  });
  selection = node('div');
  for (const [edge, label] of [['a', 'Ajustar início do trecho na tab'], ['b', 'Ajustar fim do trecho na tab']]) {
    const handle = node('button');
    handle.type = 'button';
    handle.dataset.abEdge = edge;
    handle.setAttribute('aria-label', label);
    selection.append(handle);
  }
  selection.id = 'selection';
  selection.hidden = true;
  const lead = node('div', 'score-edge lead-in');
  const tail = node('div', 'score-edge tail');
  for (const edge of [lead, tail]) {
    edge.setAttribute('aria-hidden', 'true');
    drawLanes(edge, current.tuning);
  }
  score.replaceChildren(lead, ...measures, tail, selection);
  buildAssessment();
  applyNoteSettings();
  resizeScore();
}

function applyNoteSettings() {
  const precision = precisionEnabled();
  const feedback = $('feedback').value !== 'off';
  $('precision-help').hidden = !precision;
  score.classList.toggle('show-precision', precision);
  updateFeedbackSummary();
  score.classList.toggle('show-feedback', feedback);
  score.classList.toggle('colored', $('color').checked);
  score.classList.toggle('hide-chords', !$('chords').checked);
  score.querySelectorAll('.note-label').forEach(label => {
    const noteElement = label.parentElement;
    const verdict = noteElement.dataset.precision ? ', ' + noteElement.title :
      noteElement.classList.contains('correct') ? ', acerto' :
      noteElement.classList.contains('error') ? ', erro' : '';
    label.textContent = label.dataset.label + (feedback ? verdict : '');
  });
}

function drawMix() {
  const entries = song().tracks.map(item => [item,item.name]);
  entries.push(['metro','Metrônomo']);
  $('mix').replaceChildren(...entries.map(([key, label]) => {
    const row = node('label', '', label);
    const controls = node('span', 'slider mix-row');
    const slider = node('input');
    slider.type = 'range';
    slider.min = 0;
    slider.max = 100;
    slider.value = mixLevels.get(key) ?? (key === 'metro' ? 70 : 100);
    const output = node('output', '', slider.value + '%');
    slider.addEventListener('input', () => {
      mixLevels.set(key, Number(slider.value));
      output.value = slider.value + '%';
      setFill(slider);
    });
    controls.append(icon('volume'), slider, output);
    row.append(controls);
    setFill(slider);
    return row;
  }));
}

function setTrack() {
  stop();
  state.a = state.b = null;
  state.repeat = false;
  state.beat = -introBeats();
  $('progress').max = seconds(end());
  $('duration').textContent = timeLabel(seconds(end()));
  drawScore();
  drawMix();
  updateSpeed();
  updatePosition(true);
}

function resizeScore() {
  if (!selection || !viewport.clientWidth) return;
  updatePosition(true);
}

let abBurst;

function updateSelection() {
  const [a, b] = range();
  selection.hidden = !state.repeat;
  $('ab-progress').hidden = !state.repeat && !abBurst;
  $('progress').inert = state.repeat || Boolean(abBurst);
  togglePressed($('repeat'), state.repeat);
  if (!state.repeat) return;
  selection.style.left = beatX(a) + 'px';
  selection.style.width = (beatX(b) - beatX(a)) + 'px';
  const origin = Number($('progress').min);
  const duration = seconds(end()) - origin;
  $('ab-progress').style.setProperty('--ab-count-in', 100 * -origin / duration + '%');
  for (const [name, beat] of [['a', a], ['b', b], ['cursor', state.beat]]) {
    $('ab-progress').style.setProperty('--ab-' + name, 100 * (seconds(beat) - origin) / duration + '%');
  }
}

function drawPlayhead() {
  $('playhead').hidden = false;
  $('playhead').style.transform = 'translateX(' + cursorX() + 'px)';
}

function updatePosition(follow = false) {
  if (!viewport.clientWidth) return;
  const x = beatX(visualBeat());
  if (follow && !(drag?.edge && drag.surface === viewport)) viewport.scrollLeft = x - cursorX();
  drawPlayhead();
  updateAulaProgress();
  $('progress').value = seconds(state.beat);
  $('elapsed').textContent = timeLabel(seconds(state.beat));
  const bar = clamp(Math.floor(state.beat / 4), 0, track().bars.length - 1);
  $('strings').querySelector('.string-meter').textContent = track().bars[bar].meter || '4/4';
  setFill($('progress'));
  updateSelection();
}

function seek(beat) {
  const [a, b] = range();
  const lower = state.a === null && state.b === null ? -introBeats() : a;
  state.beat = clamp(beat, lower, b);
  if (keepsAssessmentHistory()) {
    resetAssessmentTransport();
    assessmentNeedsReplay = true;
  } else resetAssessment();
  captureTransport();
  silenceReference();
  lastSynthBeat = state.beat - .001;
  metroBeat = undefined;
  updatePosition(true);
}

function mark(a, b) {
  if (state.a === a && state.b === b) return;
  state.a = a;
  state.b = b;
  state.repeat = a !== null && b !== null;
  if (aula.content?.free && aulaWait()) seekGuidedAulaTime(state.beat);
  else seek(state.beat);
  const [start, finish] = range();
  $('announcement').textContent = a === null && b === null ? 'Seleção limpa. Música inteira.' :
    'Trecho de ' + timeLabel(seconds(start)) + ' até ' + timeLabel(seconds(finish)) + '.';
}

function setABShake(amount = 0) {
  const visual = $('ab-selection-visual');
  visual.classList.toggle('is-shaking', amount > 0);
  visual.style.setProperty('--ab-shake', Math.min(5, amount * 5) + 'px');
}

function breakAB() {
  const visual = $('ab-selection-visual');
  setABShake();
  if (!window.riffMotionReduced()) {
    const animation = visual.animate([
      { transform: 'translateX(-3px) scaleY(.9)', opacity: 1 },
      { offset: .24, transform: 'translateX(3px) scaleY(1.3)', opacity: 1 },
      { transform: 'scaleY(1.8)', opacity: 0 }
    ], { duration: 240, easing: 'ease-out' });
    abBurst = animation;
    animation.finished.finally(() => {
      if (abBurst !== animation) return;
      abBurst = null;
      updateSelection();
    }).catch(() => {});
  }
  mark(null, null);
}

function updateSpeed() {
  $('speed').value = state.speed;
  $('preset').textContent = state.speed + '%';
  $('preset').setAttribute('aria-label', 'Velocidade de reprodução: ' + state.speed + '%. Alternar predefinição');
  const tempo = song().timeline?.[Math.max(0, Math.min(Math.floor(state.beat / 4), track().bars.length - 1))]?.bpm ?? song().bpm;
  $('bpm').textContent = Math.round(tempo * state.speed / 100) + ' BPM';
  setFill($('speed'));
  highway.style.setProperty('--intro-beats', Math.max(1, introBeats()));
  updatePosition(true);
  captureTransport();
}

function setPlayButton() {
  const playing = state.playing || (aulaWait() && aula.running);
  $('play').replaceChildren(icon(playing ? 'pause' : 'play'));
  $('play').setAttribute('aria-label', playing ? 'Pausar' : 'Reproduzir');
  if (aula.content?.free) {
    $('aula-compact-play').replaceChildren(icon(playing ? 'pause' : 'play'));
    $('aula-compact-play').setAttribute('aria-label',playing ? 'Pausar' : 'Reproduzir');
  }
}

function stop() {
  syncTransport();
  if (state.playing && precisionEnabled()) {
    assessmentGeneration++;
    attackClaims.clear();
  }
  state.playing = false;
  captureTransport();
  cancelAnimationFrame(frame);
  setPlayButton();
  silenceReference();
}

function clickBeat(beat, accent = beat % beatsPerBar === 0) {
  if (!state.metro || beat < 0 || beat === metroBeat) return;
  metroBeat = beat;
  $('metro').classList.add('beat');
  $('metro').classList.toggle('downbeat', accent);
  clearTimeout(metroFlash);
  metroFlash = setTimeout(() => $('metro').classList.remove('beat', 'downbeat'), accent ? 155 : 75);
  playMetronomeClick(audio?.currentTime, accent, mixLevels.get('metro') ?? 70);
}

function playMetronomeClick(time, accent, volume = 70) {
  if (!audio || audio.state !== 'running' || volume === 0) return;
  const tone = audio.createOscillator();
  const envelope = audio.createGain();
  tone.frequency.value = accent ? 1260 : 820;
  envelope.gain.setValueAtTime(volume / 100 * .19, time);
  envelope.gain.exponentialRampToValueAtTime(.001, time + .045);
  tone.connect(envelope).connect(audio.destination);
  tone.start(time);
  tone.stop(time + .05);
  return tone;
}

function clickAtPosition() {
  if (!song().timeline || state.beat < 0) return clickBeat(Math.floor(state.beat));
  const bar = Math.min(Math.floor(state.beat / 4), track().bars.length - 1);
  const quarters = song().timeline[bar].quarters;
  const quarter = Math.floor((state.beat / 4 - bar) * quarters);
  clickBeat(bar * 64 + quarter, quarter === 0);
  $('bpm').textContent = Math.round(song().timeline[bar].bpm * state.speed / 100) + ' BPM';
}

function tick(now) {
  if (!state.playing) return;
  const [a, b] = range();
  const wallTime = (now - previousTime) / 1000;
  previousTime = now;
  const currentTime = seconds(state.beat);
  const nextTime = currentTime < 0 ? currentTime + wallTime : currentTime + wallTime * state.speed / 100;
  state.beat = beatFromSeconds(audio ? transportPosition().time :
    currentTime < 0 && nextTime > 0 ? nextTime * state.speed / 100 : nextTime);
  if (precisionEnabled()) finalizePrecision(seconds(state.beat), state.beat >= b);
  if (state.beat >= b) {
    if (!state.repeat) {
      state.beat = b;
      state.playing = false;
      captureTransport();
      cancelAnimationFrame(frame);
      setPlayButton();
      silenceReference();
      updatePosition(true);
      showGuidedAulaResult();
      return;
    }
    state.beat = aula.content?.free && state.a === null && state.b === null ? -introBeats() :
      a + (state.beat - b) % (b - a);
    if (keepsAssessmentHistory()) resetAssessment(a, b);
    else resetAssessment();
    captureTransport();
    silenceReference();
    lastSynthBeat = a - .001;
    metroBeat = undefined;
  }
  clickAtPosition();
  playReference();
  updatePosition(true);
  frame = requestAnimationFrame(tick);
}

function togglePlayback() {
  if (calibration) cancelCalibration('Calibração interrompida.');
  if (state.playing) return stop();
  const [a, b] = range();
  if (state.beat >= b) seek(state.a === null && state.b === null ? -introBeats() : a);
  if (assessmentNeedsReplay) resetAssessment(state.beat);
  state.playing = true;
  if (guidedAulaScreen()?.contagem) {
    $('aula-guided-result').hidden = true;
    aula.scored = Boolean(input);
  }
  try {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    audio ??= new Audio();
    audio.resume().catch(() => {});
  } catch { $('announcement').textContent = 'Áudio de referência indisponível.'; }
  lastSynthBeat = state.beat - .001;
  previousTime = performance.now();
  captureTransport();
  metroBeat = undefined;
  setPlayButton();
  clickAtPosition();
  updatePosition(true);
  playReference();
  frame = requestAnimationFrame(tick);
}

function silenceReference() {
  for (const voice of soundingVoices) {
    try { voice.stop(); } catch {}
  }
  soundingVoices.clear();
}

function playReference() {
  if (guidedAulaScreen()?.contagem || !audio || audio.state !== 'running' || state.beat < 0) return;
  const start = lastSynthBeat;
  lastSynthBeat = state.beat;
  if (precisionEnabled() || (input && aula.content?.free)) return;
  const volume = (mixLevels.get(track()) ?? 100) / 100;
  for (let index = firstAssessmentAt(start, true); index < assessment.length; index++) {
    const event = assessment[index];
    if (event.start > state.beat) break;
    if (event.continuation) continue;
    for (const n of event.group) {
      if (!Number.isInteger(n.fret) || !volume) continue;
      const midi = n.soundingMidi ?? track().midi[n.string] +
        (n.harmonic ? 12 * Math.log2(n.harmonic) : n.fret);
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      const now = audio.currentTime;
      const remaining = Math.max(.045, (seconds(Math.min(end(), event.start + (n.length ?? .65))) -
        seconds(event.start)) * 100 / state.speed);
      oscillator.type = 'triangle';
      oscillator.frequency.setValueAtTime(440 * 2 ** ((midi - 69) / 12), now);
      if (n.shift) oscillator.frequency.exponentialRampToValueAtTime(440 * 2 ** ((midi + n.shift - 69) / 12), now + remaining * .7);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(volume * .075 / Math.sqrt(event.group.length), now + .005);
      gain.gain.exponentialRampToValueAtTime(.0001, now + remaining);
      oscillator.connect(gain).connect(audio.destination);
      soundingVoices.add(oscillator);
      oscillator.onended = () => { soundingVoices.delete(oscillator); gain.disconnect(); oscillator.disconnect(); };
      oscillator.start(now);
      oscillator.stop(now + remaining + .01);
    }
  }
}

function togglePressed(button, pressed) {
  button.setAttribute('aria-pressed', String(pressed));
  if (button.id) $('practice-more').querySelector('[data-practice-action="' + button.id + '"]')
    ?.setAttribute('aria-pressed', String(pressed));
}

function closePanel(restoreFocus = false) {
  if (!panelButton) return;
  if (panelButton.dataset.panel === 'tuner') {
    clearTunerConfirmation();
  }
  $(panelButton.dataset.panel).hidden = true;
  panelButton.setAttribute('aria-expanded', 'false');
  if (restoreFocus) (panelButton.closest('#practice-more') ? $('practice-more-toggle') : panelButton).focus();
  panelButton = undefined;
}

function togglePanel(button) {
  const alreadyOpen = panelButton === button;
  closePanel();
  if (alreadyOpen) return;
  panelButton = button;
  button.setAttribute('aria-expanded', 'true');
  const panel = $(button.dataset.panel);
  panel.hidden = false;
  alignPanel();
  if (button.closest('#practice-more')) {
    panel.tabIndex = -1;
    panel.focus({ preventScroll: true });
  }
}

function alignPanel() {
  if (!panelButton) return;
  const panel = $(panelButton.dataset.panel);
  const anchor = panelButton.closest('#practice-more') ? $('practice-more-toggle') : panelButton;
  const center = anchor.getBoundingClientRect().left + anchor.offsetWidth / 2;
  const left = clamp(center - panel.offsetWidth / 2, 14, innerWidth - panel.offsetWidth - 14);
  panel.style.right = innerWidth - left - panel.offsetWidth + 'px';
}

let routeRequest = 0;
let practiceWelcomeSeen = false;

function showPracticeWelcome(force = false) {
  const dialog = $('practice-welcome');
  if (!aula.active || !aula.content?.free || dialog.open) return;
  if (!force) {
    if (practiceWelcomeSeen) return;
    try {
      if (localStorage.getItem('riff:practice-welcome:v1') === 'seen') return;
    } catch {}
  }
  dialog.showModal();
  practiceWelcomeSeen = true;
  try { localStorage.setItem('riff:practice-welcome:v1', 'seen'); } catch {}
}

async function route() {
  const request = ++routeRequest;
  const hash = location.hash;
  if (/^#(?:aula|aprender)\/primeiros-passos\/o-inicio\/lendo-a-tablatura(?:\/|$)/.test(hash)) {
    location.replace(hash.replace('/o-inicio/', '/cordas/'));
    return;
  }
  const tuner = hash === '#praticar/afinador';
  const freePractice = hash === '#praticar' || tuner;
  const learning = /^#aprender(?:\/|$)/.test(hash);
  const guide = hash === '#ferramentas/tecnicas';
  const standaloneTuner = hash === '#ferramentas/afinador';
  const metronome = hash === '#ferramentas/metronomo';
  const guitarTool = hash === '#ferramentas/conhecendo-a-guitarra';
  const chordDictionary = hash === '#ferramentas/acordes';
  const tools = guide || standaloneTuner || metronome || chordDictionary;
  if (!chordDictionary) stopDictionaryAudio();
  if (chordDictionary) $('chord-dictionary-link').setAttribute('aria-current', 'page');
  else $('chord-dictionary-link').removeAttribute('aria-current');
  if (!metronome) standaloneMetronome.leave();
  if (metronome) $('metronome-link').setAttribute('aria-current', 'page');
  else $('metronome-link').removeAttribute('aria-current');
  if (!standaloneTuner) unmountStandaloneTuner();
  $('tools-menu').open = false;
  if (guide) $('guide-link').setAttribute('aria-current', 'page');
  else $('guide-link').removeAttribute('aria-current');
  if (standaloneTuner) $('standalone-tuner-link').setAttribute('aria-current', 'page');
  else $('standalone-tuner-link').removeAttribute('aria-current');
  const lessonHash = guitarTool ? '#aula/primeiros-passos/o-inicio/conhecendo-a-guitarra' : hash;
  const contentRoute = /^#aula\/([a-z0-9-]+)\/([a-z0-9-]+)(?:\/([a-z0-9-]+(?:\/[a-z0-9-]+)?))?$/.exec(lessonHash);
  let content;
  let lessonIndex = 0;
  let intro = false;
  if (contentRoute || freePractice) {
    try {
      content = freePractice ? await loadFreePractice() : await loadLearnLesson(contentRoute[1], contentRoute[2]);
      if (contentRoute) {
        lessonIndex = learnStepIndex(content.lesson, contentRoute[3]);
        const step = content.lesson.steps[lessonIndex];
        intro = content.lesson.interface === 'introducao' || step.interface === 'introducao' || Boolean(step.exercicio);
        if (intro) await import('./guitarra-intro.js');
      }
    } catch (error) {
      if (request !== routeRequest || location.hash !== hash) return;
      learnLoadError = error.message;
      learnCatalogDirty = true;
      location.replace('#aprender');
      return;
    }
    if (request !== routeRequest || location.hash !== hash) return;
  }
  const introStep = intro ? content.lesson.steps[lessonIndex] : null;
  const sameReadingStage = ['lendo-a-tablatura', 'notas-na-tablatura'].includes(introStep?.stageId) &&
    !$('guitar-intro').hidden && $('guitar-intro').dataset.stage === introStep.stageId;
  if (!sameReadingStage) window.setGuitarIntro?.(null);
  const inLearning = !$('aprender').hidden && $('technique-guide').hidden && $('standalone-tuner').hidden &&
    $('metronome-tool').hidden && $('chord-dictionary').hidden;
  $('chord-dictionary').hidden = !chordDictionary;
  $('metronome-tool').hidden = !metronome;
  $('technique-guide').hidden = !guide;
  $('standalone-tuner').hidden = !standaloneTuner;
  if (learning && inLearning) {
    renderLearnPage(hash);
    return;
  }
  $('aprender').hidden = !learning && !tools;
  const headerParent = learning || tools ? $('aprender') : $('home');
  if ($('riff-masthead').parentElement !== headerParent) headerParent.prepend($('riff-masthead'));
  if (learning) $('learn-link').setAttribute('aria-current', 'page');
  else $('learn-link').removeAttribute('aria-current');
  if (intro) {
    if (!sameReadingStage) {
      closeAula();
      stop();
      closePanel();
      stopInput();
    }
    $('home').hidden = true;
    const exit = guitarTool ? '#' : '#aprender/' + content.module.id + '/' + content.lesson.id;
    window.setGuitarIntro({ ...content, stage: introStep.id, index: lessonIndex, exit, standalone: guitarTool });
    return;
  }
  if (content) {
    if (aula.active && aula.content?.lesson.key !== content?.lesson.key) closeAula();
    aula.content = content;
    const fallback = content.module ? '#aprender/' + content.module.id + '/' + content.lesson.id : '#';
    $('aula-close').href = freePractice ? '#' : learnReturnHash !== '#aprender' ? learnReturnHash : fallback;
    if (content && !freePractice) learnReturnHash = $('aula-close').getAttribute('href');
    const index = freePractice ? (aula.active ? aula.screen : content.initial) : lessonIndex;
    if (!aula.active) {
      stop();
      closePanel();
      stopInput();
      openAula(index);
    } else if (aula.screen !== index) {
      openAulaScreen(index);
    }
    if (tuner && $('tuner').hidden) document.querySelector('[data-panel="tuner"]').click();
    if (freePractice && !tuner) showPracticeWelcome();
    return;
  }
  closeAula();
  $('home').hidden = learning || tools;
  stop();
  closePanel();
  stopInput();
  if (learning) renderLearnPage(hash);
  if (tools) {
    $('learn-content').hidden = true;
    $('learn-module-content').hidden = true;
    window.scrollTo(0, 0);
  }
  if (guide) {
    renderTechniqueGuide();
    $('guide-title').focus({ preventScroll: true });
  }
  if (standaloneTuner) mountStandaloneTuner();
  if (metronome) {
    $('metronome-title').focus({ preventScroll: true });
    standaloneMetronome.enter();
  }
  if (chordDictionary) $('chord-dictionary-title').focus({ preventScroll: true });
}

const tunerPegs = [[51,218],[117,236],[181,254],[245,272],[307,290],[370,308]];
let tuningMode = 'standard';
let playerTunerView;
let target = 5;
let tuned = new Set();
let tunerHeld = 0;
let tunerLastTime = null;
let tunerBadSince = null;
let tunerWasGood = false;

function activeTuning() {
  return { standard, drop: dropD }[tuningMode];
}

function buildTunerHeadstock(container, id, selectString) {
  const svg = $('riff-tuner-svg').content.querySelector('svg').cloneNode(true);
  const clip = id + '-clip';
  svg.querySelector('clipPath').id = clip;
  svg.querySelector('[clip-path]').setAttribute('clip-path','url(#'+clip+')');
  svg.setAttribute('viewBox','0 0 609 340');
  svg.setAttribute('height','340');
  if (selectString) {
    svg.removeAttribute('role');
    svg.setAttribute('aria-label','Cordas da guitarra');
  }
  const element = name => document.createElementNS(svg.namespaceURI,name);
  const strings = tunerPegs.map(([x,y],index) => {
    const paths = [...svg.querySelectorAll('path[data-string="' + index + '"]')];
    const group = element('g');
    const ring = element('circle');
    ring.setAttribute('class','tuning-lesson-string-ring');
    ring.setAttribute('cx',x);
    ring.setAttribute('cy',y);
    ring.setAttribute('r',19);
    ring.style.setProperty('--string-color',stringColors[index]);
    const label = element('text');
    label.setAttribute('class','tuning-lesson-string-label');
    label.setAttribute('x',x);
    label.setAttribute('y',y+9);
    if (selectString) {
      group.setAttribute('role','button');
      const choose = () => { if (activeTuning()) selectString(index); };
      group.addEventListener('click',choose);
      group.addEventListener('keydown',event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        choose();
      });
    }
    group.append(ring,label);
    svg.append(group);
    return { group, ring, visual: { paths }, label, position: [x,y] };
  });
  const frame = document.createElement('div');
  frame.className = 'tuner-headstock-frame';
  frame.append(svg);
  container.append(frame);
  import('./tuner-headstock.js')
    .then(({mountTunerHeadstock}) => mountTunerHeadstock(frame, svg, strings, stringColors))
    .catch(error => console.warn('Modelo 3D do afinador indisponível.', error));
  return strings;
}

function colorTunerString(visual,index,active,opacity=1) {
  if (visual.active === active && visual.opacity === opacity) return;
  visual.active = active;
  visual.opacity = opacity;
  if (visual.paint) return visual.paint(active, opacity);
  for (const path of visual.paths) {
    const attribute = path.hasAttribute('stroke-width') ? 'stroke' : 'fill';
    path.style[attribute] = active ? stringColors[index] : '';
    path.style.opacity = active ? String(opacity) : '';
  }
}

function drawTunerDial(centsText,needle,pitchText,pitch,deviation) {
  const angle = clamp(deviation ?? 0,-50,50) * Math.PI / 105;
  needle.style.visibility = deviation === null ? 'hidden' : '';
  needle.setAttribute('cx',110+100*Math.sin(angle));
  needle.setAttribute('cy',116-100*Math.cos(angle));
  centsText.textContent = deviation === null ? '—' : String(deviation).replace('-','−') + ' C';
  pitchText.textContent = pitch ?? '—';
}

function initPlayerTuner() {
  const panel = document.querySelector('#guitar-tuning-lesson .tuning-lesson-panel').cloneNode(true);
  panel.setAttribute('aria-label','Visor do afinador');
  panel.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  const headstock = panel.lastElementChild;
  headstock.className = 'riff-tuner-headstock';
  headstock.removeAttribute('aria-hidden');
  const selector = panel.querySelector('details');
  const summary = selector.querySelector('summary');
  const menu = selector.querySelector('.tuning-lesson-standard-info');
  menu.classList.add('player-tuning-options');
  const modes = [['standard','EADGBe'],['drop','DADGBe'],['free','Livre']];
  const setMode = (mode,label) => {
    tuningMode = mode;
    target = activeTuning() ? 5 : null;
    tuned.clear();
    clearTunerConfirmation();
    showPitch(null,null);
    drawHeadstock();
    summary.replaceChildren(document.createTextNode(label));
    summary.insertAdjacentHTML('beforeend',learnRowChevron('down'));
    selector.open = false;
  };
  menu.replaceChildren(...modes.map(([mode,label]) => {
    const button = node('button','',label);
    button.type = 'button';
    button.onclick = () => { setMode(mode,label); summary.focus(); };
    return button;
  }));
  const strings = buildTunerHeadstock(headstock,'riff-player-tuner',index => {
    if (target === index && !tuned.has(index)) return;
    target = index;
    clearTunerConfirmation();
    tuned.delete(index);
    showPitch(null,null);
    drawHeadstock();
  });
  $('tuner').append(panel);
  playerTunerView = {
    cents: panel.querySelector('.riff-tuner-cents'),
    needle: panel.querySelector('.riff-tuner-needle'),
    note: panel.querySelector('.riff-tuner-note'),
    fill: panel.querySelector('.riff-tuner-fill'),
    strings
  };
  setMode('standard','EADGBe');
  observeTunerPulse($('tuner'), strings);
}

function tunerPulseOpacity(elapsed) {
  return window.riffMotionReduced() ? 1 : .26 + .74 * (1 + Math.cos(elapsed * Math.PI / 490)) / 2;
}

function observeTunerPulse(panel, strings) {
  let frame;
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (!entry.isIntersecting) return;
    const start = performance.now();
    function animate(now) {
      if (target !== null) {
        const { ring, visual } = strings[target];
        const opacity = tunerPulseOpacity(now - start);
        colorTunerString(visual, target, true, opacity);
        ring.style.opacity = opacity;
      }
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
  }).observe(panel);
}

let tunerPopoverParent;

function mountStandaloneTuner() {
  const tuner = $('tuner');
  if (!tunerPopoverParent) tunerPopoverParent = tuner.parentElement;
  const controls = node('div', 'standalone-tuner-controls');
  const selector = tuner.querySelector('.tuning-lesson-standard');
  selector.before(controls);
  const mic = $('standalone-tuner-mic');
  controls.append(selector, mic);
  mic.hidden = false;
  $('standalone-tuner-host').append(tuner);
  tuner.hidden = false;
  $('standalone-tuner-title').focus({ preventScroll: true });
}

function unmountStandaloneTuner() {
  if (!tunerPopoverParent) return;
  $('tuner-help-dialog').close();
  stopInput();
  const tuner = $('tuner');
  const controls = tuner.querySelector('.standalone-tuner-controls');
  const selector = controls.querySelector('details');
  selector.open = false;
  controls.before(selector);
  const mic = $('standalone-tuner-mic');
  mic.hidden = true;
  $('standalone-tuner').append(mic);
  controls.remove();
  tuner.hidden = true;
  tunerPopoverParent.append(tuner);
  tunerPopoverParent = undefined;
}

function buildTunerExamples(cards, id) {
  const strings = buildTunerHeadstock(cards.querySelector('[data-tuner-example="headstock"]'), id);
  strings.forEach(({label}, index) => { label.textContent = standard[index]; });
  const {visual, ring} = strings[2];
  const examples = ['offset', 'confirm'].map(name => {
    const meter = $('tuner').querySelector('.tuning-lesson-meter').cloneNode(true);
    meter.querySelector('details').remove();
    cards.querySelector('[data-tuner-example="' + name + '"]').append(meter);
    return [meter.querySelector('.riff-tuner-cents'), meter.querySelector('.riff-tuner-needle'),
      meter.querySelector('.riff-tuner-note'), meter.querySelector('.riff-tuner-fill')];
  });
  const show = ([readout, needle, note, fill], cents, progress) => {
    const rounded = Math.round(cents);
    drawTunerDial(readout, needle, note, 'G', rounded);
    if (rounded > 0) readout.textContent = '+' + readout.textContent;
    fill.style.transform = 'scaleX(' + progress + ')';
  };
  return (elapsed, reduced) => {
    const opacity = tunerPulseOpacity(elapsed);
    colorTunerString(visual, 2, true, opacity);
    ring.classList.add('is-tuned');
    ring.style.opacity = opacity;
    show(examples[0], reduced ? 20 : 24 * Math.sin(elapsed * Math.PI / 1000), 0);
    const phase = elapsed % 5200;
    const deviation = phase < 2200 ? Math.cos(phase * Math.PI / 460) * 24 * (1 - phase / 2200) : 0;
    show(examples[1], reduced ? 0 : deviation, reduced ? 1 : clamp((phase - 2200) / 1700, 0, 1));
  };
}

function initStandaloneTuner() {
  $('standalone-tuner-mic').onclick = () => input || inputPending ? stopInput() : startInput();
  const dialog = $('tuner-help-dialog');
  const paint = buildTunerExamples(dialog, 'riff-help-tuner');
  let frame;
  $('tuner-help').onclick = () => {
    dialog.showModal();
    const start = performance.now();
    const reduced = window.riffMotionReduced();
    paint(0, reduced);
    if (reduced) return;
    const animate = now => {
      if (!dialog.open) return;
      paint(now - start, false);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
  };
  dialog.addEventListener('close', () => cancelAnimationFrame(frame));
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
}

function drawHeadstock() {
  const tuning = activeTuning();
  playerTunerView.strings.forEach(({group,ring,visual,label},index) => {
    label.textContent = tuning?.[index] ?? '−';
    group.setAttribute('tabindex',tuning ? '0' : '-1');
    group.setAttribute('aria-disabled',String(!tuning));
    group.setAttribute('aria-label','Corda '+(index+1)+', '+label.textContent+(tuned.has(index) ? ', afinada' : ''));
    group.setAttribute('aria-pressed',String(index === target));
    ring.classList.toggle('is-tuned',tuned.has(index) || index === target);
    ring.style.opacity = '';
    colorTunerString(visual,index,index === target);
  });
}

function showPitch(pitch,deviation) {
  const {cents,needle,note} = playerTunerView;
  drawTunerDial(cents,needle,note,activeTuning()?.[target] ?? pitch,deviation);
}

function confirmString() {
  tuned.add(target);
  const completed = target + 1;
  target = target > 0 ? target - 1 : null;
  clearTunerConfirmation();
  drawHeadstock();
  $('announcement').textContent = 'Corda ' + completed + ' afinada.' +
    (target === null ? '' : ' Próxima corda ' + (target + 1) + '.');
}

function beatAt(clientX) {
  const x = clientX - viewport.getBoundingClientRect().left + viewport.scrollLeft;
  return beatAtScoreX(x);
}

function beatAtScoreX(x) {
  let low = -introBeats();
  let high = end();
  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2;
    if (beatX(middle) < x) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

function moveABEdge(edge, beat, keepViewport = false) {
  if (!state.repeat) return;
  const snapped = Math.round(beat * 4) / 4;
  const [a, b] = range();
  const nextA = edge === 'a' ? clamp(snapped, 0, b - .25) : a;
  const nextB = edge === 'b' ? clamp(snapped, a + .25, end()) : b;
  const scroll = viewport.scrollLeft;
  if (state.beat >= nextA && state.beat < nextB) {
    state.a = nextA;
    state.b = nextB;
    updateSelection();
  } else mark(nextA, nextB);
  if (keepViewport) viewport.scrollLeft = scroll;
}

function scrollDuringABDrag(now) {
  if (!drag?.edge || drag.surface !== viewport || !drag.moved) return;
  const { left, right } = viewport.getBoundingClientRect();
  const margin = Math.min(60, viewport.clientWidth / 5);
  const previous = drag.scrollTime ?? now;
  drag.scrollTime = now;
  const proximity = clamp((drag.clientX - right + margin) / margin, 0, 1) -
    clamp((left + margin - drag.clientX) / margin, 0, 1);
  if (proximity) {
    viewport.scrollLeft += proximity * Math.min(32, now - previous) * .14;
    moveABEdge(drag.edge, beatAt(clamp(drag.clientX, left, right)), true);
  }
  drag.scrollFrame = requestAnimationFrame(scrollDuringABDrag);
}

function seekFromPlayer(beat) {
  if (aulaWait()) seekGuidedAulaTime(beat);
  else {
    if (keepsAssessmentHistory() && state.playing) stop();
    seek(beat);
  }
}

function updatePlayerDrag(event) {
  const delta = event.clientX - drag.x;
  if (Math.abs(delta) > 5) drag.moved = true;
  if (!drag.moved) return;
  if (drag.edge) {
    drag.clientX = event.clientX;
    const beat = drag.surface === viewport ? beatAt(event.clientX) :
      beatFromSeconds(Number($('progress').min) + (Number($('progress').max) - Number($('progress').min)) *
        clamp((event.clientX - drag.bounds.left) / drag.bounds.width, 0, 1));
    const onTab = drag.surface === viewport;
    moveABEdge(drag.edge, beat, onTab);
    if (onTab && !drag.scrollFrame) drag.scrollFrame = requestAnimationFrame(scrollDuringABDrag);
    return;
  }
  const position = drag.scoreX - delta;
  const releaseDistance = clamp(viewport.clientWidth * .18, 88, 180);
  if (state.repeat) {
    const excess = Math.max(0, beatX(state.a) - position, position - beatX(state.b));
    if (excess > releaseDistance) breakAB();
    else setABShake(excess / releaseDistance);
  }
  seekFromPlayer(beatAtScoreX(position));
}

for (const surface of [viewport, $('ab-progress')]) {
  surface.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || currentAulaExercise() || (aula.active && !aula.content?.free)) return;
    const edge = event.target.closest('[data-ab-edge]')?.dataset.abEdge;
    if (surface !== viewport && !edge) return;
    drag = { surface, id: event.pointerId, x: event.clientX, scoreX: beatX(state.beat), edge,
      bounds: surface.getBoundingClientRect(), moved: false };
    surface.setPointerCapture(event.pointerId);
  });
  surface.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) updatePlayerDrag(event);
  });
  surface.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    updatePlayerDrag(event);
    if (!drag.moved && !drag.edge && surface === viewport) seekFromPlayer(beatAt(event.clientX));
    cancelAnimationFrame(drag.scrollFrame);
    setABShake();
    drag = undefined;
  });
  surface.addEventListener('lostpointercapture', event => {
    if (drag?.id === event.pointerId) {
      cancelAnimationFrame(drag.scrollFrame);
      setABShake();
      drag = undefined;
    }
  });
}
document.addEventListener('keydown', event => {
  const edge = event.target.closest('[data-ab-edge]')?.dataset.abEdge;
  if (!edge || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  moveABEdge(edge, state[edge] + (event.key === 'ArrowLeft' ? -.25 : .25));
});
viewport.addEventListener('scroll', drawPlayhead, { passive: true });

document.querySelectorAll('[data-icon]').forEach(button => {
  const image = icon(button.dataset.icon);
  button.append(image);
  button.style.setProperty('--player-icon', 'url(' + image.getAttribute('src') + ')');
});
document.querySelectorAll('[data-panel]').forEach(button => {
  button.setAttribute('aria-controls', button.dataset.panel);
  button.addEventListener('click', () => togglePanel(button));
});
$('practice-more').addEventListener('click', event => {
  const action = event.target.closest('[data-practice-action]');
  if (!action) return;
  closePanel(true);
  $(action.dataset.practiceAction).click();
});
document.addEventListener('pointerdown', event => {
  document.documentElement.classList.toggle('touch-input', event.pointerType === 'touch');
  if (event.target.closest('.player')) {
    if (!event.target.closest('[data-panel], .popover')) closePanel();
    return;
  }
  closePanel();
});
document.addEventListener('pointermove', event => {
  if (event.pointerType === 'mouse') document.documentElement.classList.remove('touch-input');
}, { passive: true });
document.addEventListener('keydown', event => {
  if (event.key === 'Tab') document.documentElement.classList.remove('touch-input');
  if (event.key === 'Escape' && panelButton) {
    closePanel(true);
    return;
  }
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
      (aula.active ? $('aula-player').hidden : !viewport.clientWidth) ||
      event.target.closest('dialog, textarea, [contenteditable]:not([contenteditable="false"]), input:not([type="range"]):not([type="checkbox"])')) return;
  if (event.code === 'Space') {
    event.preventDefault();
    if (!event.repeat) $('play').click();
    return;
  }
  if (currentAulaExercise()) return;
  if (event.target.closest('select, #progress')) return;
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    const speed = $('speed');
    const delta = event.key === 'ArrowUp' ? 5 : -5;
    syncTransport();
    state.speed = clamp(state.speed + delta, Number(speed.min), Number(speed.max));
    updateSpeed();
    return;
  }
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  event.preventDefault();
  syncTransport();
  const [start, finish] = range();
  const notes = assessment.filter(note => note.start >= start && note.start < finish);
  const next = event.key === 'ArrowRight' ?
    notes.find(note => note.start > state.beat + .0001) :
    notes.findLast(note => note.start < state.beat - .0001);
  if (next) seekFromPlayer(next.start);
});

$('play').addEventListener('click', () => aulaWait() ? toggleAulaWait() : togglePlayback());
$('practice-welcome-help').addEventListener('click', () => {
  closePanel(true);
  showPracticeWelcome(true);
});
$('practice-welcome').addEventListener('click', event => {
  const dialog = event.currentTarget;
  if (!dialog.open || event.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
});
$('repeat').addEventListener('click', () => {
  syncTransport();
  if (abBurst) {
    abBurst.cancel();
    abBurst = null;
  }
  if (state.repeat) return mark(null, null);
  const start = clamp(Math.floor(state.beat / beatsPerBar) * beatsPerBar, 0, end() - beatsPerBar);
  mark(start, start + beatsPerBar);
});
$('mic').addEventListener('click', () => {
  if (input || inputPending) return stopInput();
  if (aulaWait()) aula.heard = aula.attack = 0;
  startInput();
});
$('metro').addEventListener('click', async () => {
  state.metro = !state.metro;
  togglePressed($('metro'), state.metro);
  metroBeat = undefined;
  if (!state.metro) {
    $('metro').classList.remove('beat', 'downbeat');
    return;
  }
  try {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (Audio) {
      audio ??= new Audio();
      await audio.resume();
    }
  } catch {
    $('announcement').textContent = 'Som do metrônomo indisponível. Sinal visual ativo.';
  }
});
$('preset').addEventListener('click', () => {
  syncTransport();
  const presets = [25, 50, 75, 100];
  state.speed = guidedAulaScreen() ? presets.findLast(preset => preset < state.speed) ?? 100 :
    presets.find(preset => preset > state.speed) ?? presets[0];
  updateSpeed();
});
$('speed').addEventListener('input', () => {
  syncTransport();
  state.speed = Number($('speed').value);
  updateSpeed();
});
$('progress').addEventListener('input', () => {
  seekFromPlayer(beatFromSeconds(Number($('progress').value)));
});
$('song').addEventListener('change',() => {
  if (aula.content?.free) openAulaScreen(Number($('song').value));
});
$('track').addEventListener('change', () => {
  state.track = Number($('track').value);
  setTrack();
});
$('file').addEventListener('change', async () => {
  const file = $('file').files[0];
  const content = aula.content;
  if (!file || !content?.free) return;
  $('file-status').hidden = false;
  $('file-status').textContent = 'Carregando ' + file.name + '…';
  try {
    const imported = importGuitarPro(new Uint8Array(await file.arrayBuffer()), file.name);
    if (aula.content !== content) return;
    const screens = content.screens;
    screens.push({chart:imported,stageTitle:imported.title,text:'',mode:'continuous',fret:0});
    options($('song'),screens.map(item=>item.stageTitle));
    openAulaScreen(screens.length-1);
    $('file-status').textContent = '';
    $('file-status').hidden = true;
  } catch (error) {
    $('file-status').textContent = 'Não foi possível importar. ' + error.message;
  }
  $('file').value = '';
});
for (const id of ['color', 'chords']) $(id).addEventListener('change', applyNoteSettings);
$('feedback').addEventListener('change', () => {
  syncTransport();
  resetAssessment();
  captureTransport();
  if (precisionEnabled()) silenceReference();
  applyNoteSettings();
});
$('delay').addEventListener('input', () => {
  $('delay-value').value = (Number($('delay').value) > 0 ? '+' : '') + $('delay').value + ' ms';
  setFill($('delay'));
  updatePosition(true);
});
$('cursor-position').addEventListener('input', () => {
  $('cursor-position-value').value = $('cursor-position').value + '%';
  setFill($('cursor-position'));
  updatePosition(true);
});
$('smooth-scroll').addEventListener('change', () => {
  highway.classList.toggle('smooth-scroll', $('smooth-scroll').checked);
  updatePosition(true);
});
$('spacing').addEventListener('input', () => {
  highway.style.setProperty('--highway-speed', Number($('spacing').value) / 100);
  $('spacing-value').value = $('spacing').value + '%';
  setFill($('spacing'));
  resizeScore();
});
$('zoom').addEventListener('change', () => {
  highway.style.setProperty('--zoom', Number($('zoom').value) / 100);
  resizeScore();
  $('announcement').textContent = 'Zoom da tablatura em ' + $('zoom').selectedOptions[0].textContent + '.';
});
initPlayerTuner();
window.addEventListener('resize', () => {
  resizeScore();
  alignPanel();
});
window.addEventListener('hashchange', route);

let input;
let inputPending = false;
let inputRequest = 0;
let assessment = [];
let practiceStrings = [];
const attackClaims = new Map();
let precisionCursor = 0;
let assessmentPassStart = 0;
let assessmentNeedsReplay = false;
let assessmentTotal = 0;
const assessmentCounts = { correct: 0, error: 0, early: 0, late: 0 };
const precisionResults = {
  correct: ['✓', 'No tempo'],
  early: ['◀', 'Adiantou'],
  late: ['▶', 'Atrasou'],
  error: ['×', 'Errou ou perdeu a nota'],
};

function precisionEnabled() {
  return $('feedback').value === 'precision' && !aulaWait() && Boolean(aula.content?.free);
}

function keepsAssessmentHistory() {
  return Boolean(aula.content?.free) && !aulaWait() && $('feedback').value !== 'off';
}

function updateFeedbackSummary() {
  $('practice-feedback-summary').hidden = !keepsAssessmentHistory();
  $('practice-feedback-timing-chip').hidden = !precisionEnabled();
  $('practice-feedback-correct').value = assessmentCounts.correct + '/' + assessmentTotal;
  $('practice-feedback-error').value = assessmentCounts.error + '/' + assessmentTotal;
  $('practice-feedback-timing').value = (assessmentCounts.early + assessmentCounts.late) + '/' + assessmentTotal;
}

function firstAssessmentAt(beat, after = false) {
  let left = 0;
  let right = assessment.length;
  while (left < right) {
    const middle = (left + right) >>> 1;
    if (assessment[middle].start < beat || (after && assessment[middle].start === beat)) left = middle + 1;
    else right = middle;
  }
  return left;
}

const noteNames = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

function buildAssessment() {
  const byBeat = new Map();
  const rendered = [...score.querySelectorAll('.note')];
  track().bars.flatMap((bar, index) => bar.notes.map(data => ({
    ...data, start: Math.round((index * beatsPerBar + data.beat) * 1e8) / 1e8
  }))).forEach((data, index) => {
    const group = byBeat.get(data.start) ?? [];
    group.push({ ...data, finish: data.start + (data.length ?? 1), element: rendered[index] });
    byBeat.set(data.start, group);
  });
  assessment = [...byBeat.values()].sort((a, b) => a[0].start - b[0].start).map(group => {
    const attacks = group.filter(note => !note.continuation);
    const data = attacks.find(note => Number.isInteger(note.fret)) ?? attacks[0] ?? group[0];
    const eligible = attacks.some(note => note.technique !== 'whammy');
    const midi = data.soundingMidi ?? track().midi[data.string] +
      (data.harmonic ? 12 * Math.log2(data.harmonic) : Number(data.fret));
    return { ...data, eligible, midi, group, continuation: attacks.length === 0,
      pitches: attacks.filter(n => Number.isInteger(n.fret)).map(n => n.soundingMidi ??
        track().midi[n.string] + n.fret) };
  });
  assessmentTotal = assessment.filter(event => event.eligible).length;
  for (const result of Object.keys(assessmentCounts)) assessmentCounts[result] = 0;
  practiceStrings = track().tuning.map(() => []);
  for (const event of assessment) for (const note of event.group) {
    practiceStrings[note.string].push(note);
  }
  let nextTime = null;
  for (let index = assessment.length - 1; index >= 0; index--) {
    const event = assessment[index];
    event.time = seconds(event.start);
    event.tailDuration = Math.max(0, seconds(Math.min(end(), Math.max(...event.group.map(note => note.finish)))) - event.time);
    event.previousTime = index ? seconds(assessment[index - 1].start) : null;
    event.nextTime = nextTime;
    if (!event.continuation) nextTime = event.time;
  }
  resetAssessment();
}

function practiceNotesAt(beat) {
  if (beat < 0 || beat >= end()) return [];
  return practiceStrings.flatMap(notes => {
    let left = 0;
    let right = notes.length;
    while (left < right) {
      const middle = (left + right) >>> 1;
      if (notes[middle].start <= beat) left = middle + 1;
      else right = middle;
    }
    const note = notes[left - 1];
    return note && beat < note.finish ? [note] : [];
  });
}

function resetAssessmentTransport() {
  assessmentGeneration++;
  attackClaims.clear();
  assessmentPassStart = firstAssessmentAt(state.beat - 1e-7);
  precisionCursor = assessmentPassStart;
}

function resetAssessment(from = -Infinity, until = Infinity) {
  resetAssessmentTransport();
  assessmentNeedsReplay = false;
  const end = firstAssessmentAt(until);
  for (let index = firstAssessmentAt(from - 1e-7); index < end; index++) {
    const event = assessment[index];
    if (event.result) assessmentCounts[event.result]--;
    event.result = null;
    event.anchor = false;
    event.evidence = 0;
    event.wrongFrames = 0;
    event.confirmAt = null;
    event.timingOffset = null;
    event.precisionAttack = null;
    for (const note of event.group) {
      note.element.classList.remove('correct', 'error');
      if (note.element.dataset.precision) {
        if (note.element.dataset.precisionTitle) note.element.title = note.element.dataset.precisionTitle;
        else note.element.removeAttribute('title');
      }
      delete note.element.dataset.precision;
      delete note.element.dataset.precisionSymbol;
      delete note.element.dataset.precisionTitle;
      note.element.querySelector('.note-label').textContent = note.element.querySelector('.note-label').dataset.label;
    }
  }
  updateFeedbackSummary();
  configureInputAnalysis();
}

function showAssessment(event, result) {
  if (event.result) assessmentCounts[event.result]--;
  event.result = result;
  assessmentCounts[result]++;
  if (keepsAssessmentHistory()) updateFeedbackSummary();
  const lessonFeedback = aula.active && !aulaWait();
  for (const note of event.group) {
    const label = note.element.querySelector('.note-label');
    if (precisionEnabled()) {
      if (note.continuation) continue;
      const [symbol, description] = precisionResults[result];
      const timing = event.timingOffset === null || result === 'error' ? '' : event.timingOffset === 0 ? ' · 0 ms' :
        ' · ' + Math.round(Math.abs(event.timingOffset) * 1000) + ' ms' +
        (event.timingOffset < 0 ? ' antes' : ' depois');
      note.element.dataset.precision = result;
      note.element.dataset.precisionSymbol = symbol;
      note.element.dataset.precisionTitle = note.element.title;
      note.element.title = description + timing;
      label.textContent = label.dataset.label + ', ' + description + timing;
    } else {
      note.element.classList.add(result);
      if ($('feedback').value !== 'off') label.textContent = label.dataset.label + (result === 'correct' ? ', acerto' : ', erro');
    }
  }
  if (lessonFeedback && result === 'correct' && !aula.content?.free) aula.model?.pluck();
}

function eventWindow(event, tolerance, rate, endTime) {
  const start = event.time;
  const early = event.previousTime !== null ? Math.min(tolerance, (start - event.previousTime) / rate * .7) : tolerance;
  const late = event.nextTime !== null ? Math.min(tolerance, (event.nextTime - start) / rate * .7) : tolerance;
  const tail = event.tailDuration;
  return {
    start, open: start - early * rate,
    close: Math.min(endTime, event.nextTime ?? Infinity, start + tail + late * rate)
  };
}

function precisionWindow(event, tolerance, rate, endTime) {
  const start = event.time;
  const reach = Math.max(tolerance * 2, .25) * rate;
  return {
    start,
    open: Math.max(start - reach, event.previousTime === null ? -Infinity : (start + event.previousTime) / 2),
    close: Math.min(endTime, start + reach, event.nextTime === null ? Infinity : (start + event.nextTime) / 2),
  };
}

function finalizePrecision(time, finishing) {
  const [a, b] = range();
  const rate = state.speed / 100;
  const tolerance = Number($('timing-tolerance').value) / 1000;
  const endTime = seconds(b);
  const grace = (.16 + Math.max(0, Number($('input-delay').value) / 1000)) * rate;
  while (precisionCursor < assessment.length) {
    const event = assessment[precisionCursor];
    if (event.start >= b) break;
    if (event.eligible && event.start >= a && !event.result) {
      if (!finishing && time < precisionWindow(event, tolerance, rate, endTime).close + grace) break;
      showAssessment(event, 'error');
    }
    precisionCursor++;
  }
}

function assessSample(sample) {
  const position = transportPosition(sample.time);
  if (position.generation !== assessmentGeneration) return;
  const rate = state.speed / 100;
  const time = position.time - Number($('input-delay').value) / 1000 * rate;
  const [a, b] = range();
  const endTime = seconds(b);
  const tolerance = Number($('timing-tolerance').value) / 1000;
  const precision = precisionEnabled();
  const delay = Number($('input-delay').value) / 1000;
  const attack = precision && Number.isFinite(sample.attackTime) ? transportPosition(sample.attackTime - delay) : null;
  if (precision && (!state.playing || !attack?.playing || attack.generation !== assessmentGeneration)) return;
  const latest = precision ? attack.time + Math.max(tolerance * 2, .25) * rate : time + tolerance * rate;
  const candidates = [];
  for (let index = precision ? precisionCursor : keepsAssessmentHistory() ? assessmentPassStart : 0;
    index < assessment.length; index++) {
    const event = assessment[index];
    if (event.time > latest) break;
    if (!event.eligible || event.start < a || event.start >= b || event.result) continue;
    const bounds = precision ? precisionWindow(event, tolerance, rate, endTime) : eventWindow(event, tolerance, rate, endTime);
    if (precision && (attack.time < bounds.open || attack.time > bounds.close)) continue;
    const observation = precision ? attack : event.pitches.length > 1 ? transportPosition(sample.chordTime) : position;
    const observationTime = precision ? attack.time : event.pitches.length > 1 ? observation.time - delay * rate : time;
    if (event.confirmAt !== null && sample.endTime >= event.confirmAt) {
      showAssessment(event, 'correct');
      continue;
    }
    if (observationTime > bounds.close + .035 * rate) {
      if (!precision && event.wrongFrames >= 3 && event.evidence === 0) showAssessment(event, 'error');
      continue;
    }
    if (!observation.playing || observation.generation !== assessmentGeneration ||
      observationTime < bounds.open || observationTime > bounds.close) continue;
    candidates.push({ event, bounds, time: observationTime });
  }
  if (!position.playing || !candidates.length) return;
  const claimed = attackClaims.get(sample.attackId);
  const matches = [];
  for (const candidate of candidates) {
    const { event, bounds } = candidate;
    if (claimed && claimed !== event) continue;
    let match = false;
    let difference = Infinity;
    if (event.pitches.length > 1) {
      const chord = sample.chordMatches?.find(item => item.key === event.start);
      const chordTime = precision ? attack.time : transportPosition(sample.chordTime).time - delay * rate;
      if (chord && chordTime >= bounds.open && chordTime <= bounds.close) match = chord.matches;
    } else if (event.fret === 'X') {
      match = sample.noiseAttack && !sample.pitch;
    } else if (sample.pitch) {
      difference = Math.abs(sample.pitch.midi - event.midi);
      if (event.technique === 'pinch' && event.soundingMidi === undefined) {
        const harmonic = Math.round(2 ** ((sample.pitch.midi - event.midi) / 12));
        difference = harmonic >= 2 && harmonic <= 8 ?
          Math.abs(sample.pitch.midi - event.midi - 12 * Math.log2(harmonic)) : Infinity;
      }
      if (event.shift) {
        if (difference < .36) event.anchor = true;
        match = event.anchor && Math.abs(sample.pitch.midi - event.midi - event.shift) < .36;
      } else {
        match = difference < (event.technique === 'vibrato' ? .47 : .36);
      }
    }
    if (match) matches.push({
      ...candidate,
      score: Math.abs(candidate.time - bounds.start) / Math.max(.01, bounds.close - bounds.open) + Math.min(difference, 1) * .1
    });
  }
  matches.sort((left, right) => left.score - right.score);
  const best = matches[0];
  if (best) {
    const event = best.event;
    attackClaims.set(sample.attackId, event);
    if (precision && event.precisionAttack !== sample.attackId) {
      event.precisionAttack = sample.attackId;
      event.evidence = 0;
    }
    event.evidence += event.pitches.length > 1 ? 1 : (sample.pitchEvidence ?? 1);
    event.wrongFrames = 0;
    const clearPitch = precision && event.pitches.length === 1 && sample.pitch?.confidence >= .88;
    if (event.evidence >= (event.fret === 'X' || clearPitch ? 1 : 2)) {
      if (precision) {
        const offset = (attack.time - event.time) / rate;
        event.timingOffset = offset;
        showAssessment(event, Math.abs(offset) <= tolerance ? 'correct' : offset < 0 ? 'early' : 'late');
        return;
      }
      event.confirmAt ??= sample.endTime + .025;
    }
    return;
  }
  // Transições ambíguas não recebem erro. Uma altura estável precisa persistir.
  if (!precision && sample.pitch?.confidence >= .88 && !claimed) {
    const nearest = candidates.filter(item => item.event.group.length === 1 &&
      !item.event.shift && item.event.fret !== 'X')
      .sort((left, right) => Math.abs(time - left.bounds.start) - Math.abs(time - right.bounds.start))[0];
    if (nearest && Math.abs(sample.pitch.midi - nearest.event.midi) > .65) nearest.event.wrongFrames++;
  }
}

function clearTunerConfirmation() {
  tunerHeld = 0;
  tunerLastTime = null;
  tunerBadSince = null;
  tunerWasGood = false;
  playerTunerView.fill.style.transform = 'scaleX(0)';
}

function updateTuner(pitch, now) {
  if ($('tuner').hidden) {
    clearTunerConfirmation();
    return;
  }
  const tuning = activeTuning();
  let cents = null;
  if (pitch) {
    const closest = Math.round(pitch.midi);
    const expected = tuning && target !== null ? (tuning === dropD ? dropMidi : standardMidi)[target] : closest;
    cents = Math.round((pitch.midi - expected) * 100);
    showPitch(noteNames[((closest % 12) + 12) % 12], cents);
  } else {
    showPitch(null, null);
  }
  if (!tuning || target === null) {
    clearTunerConfirmation();
    return;
  }
  const elapsed = tunerLastTime === null ? 0 : Math.max(0, Math.min(100, now - tunerLastTime));
  tunerLastTime = now;
  const good = cents !== null && Math.abs(cents) <= 6;
  if (good) {
    if (tunerWasGood) tunerHeld += elapsed;
    tunerBadSince = null;
  } else {
    tunerBadSince ??= now;
    if (now - tunerBadSince >= 220) tunerHeld = 0;
  }
  tunerWasGood = good;
  playerTunerView.fill.style.transform = 'scaleX(' + Math.min(1,tunerHeld/1500) + ')';
  if (tunerHeld >= 1500) confirmString();
}

function setInputStatus(message, active) {
  $('input-status').textContent = message;
  $('announcement').textContent = $('standalone-tuner').hidden && $('metronome-tool').hidden ? message : '';
  togglePressed($('mic'), active);
  $('mic').title = aula.hostedExercise ? '' : message;
  const tunerMic = $('standalone-tuner-mic');
  tunerMic.setAttribute('aria-label', active ? 'Desligar microfone' : 'Ligar microfone');
  togglePressed(tunerMic, active);
  window.updateIntroMic?.(message, active);
  updateAulaExerciseMic(message, active);
}

async function openInputStream(media, mobileInstrument, echoCancellation) {
  const filters = {echoCancellation, noiseSuppression: false, autoGainControl: false};
  if (!mobileInstrument) return media.getUserMedia({audio: filters});
  const supported = media.getSupportedConstraints?.() ?? {};
  const audio = { ...filters, channelCount: {ideal: 1} };
  for (const name of Object.keys(filters)) {
    if (supported[name]) audio[name] = {exact: false};
  }
  try {
    return await media.getUserMedia({audio});
  } catch (error) {
    if (error.name !== 'OverconstrainedError') throw error;
    return media.getUserMedia({audio: {...filters, channelCount: {ideal: 1}}});
  }
}

function showMobileInputFilters(settings) {
  const status = $('input-mobile-filters');
  status.hidden = !settings;
  if (!settings) return;
  const filters = [settings.echoCancellation, settings.noiseSuppression, settings.autoGainControl];
  status.textContent = filters.some(value => value === true || typeof value === 'string') ?
    'O navegador ainda informa processamento de voz ativo nesta entrada.' :
    filters.every(value => value === false) ? 'O navegador informa que os filtros de voz estão desligados.' :
    'O navegador não informou o estado de todos os filtros de voz.';
}

async function startInput() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setInputStatus('Microfone indisponível neste contexto. Abra a página em localhost ou HTTPS.', false);
    return;
  }
  const request = ++inputRequest;
  clearTunerConfirmation();
  inputPending = true;
  setInputStatus('Aguardando permissão para o microfone…', false);
  let stream;
  try {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    audio ??= new Audio();
    await audio.resume();
    const metroCapture = !$('metronome-tool').hidden;
    const mobileInstrument = window.riffCompactLayout.matches && !metroCapture;
    stream = await openInputStream(navigator.mediaDevices, mobileInstrument, metroCapture);
    if (request !== inputRequest) {
      stream.getTracks().forEach(item => item.stop());
      return;
    }
    const source = audio.createMediaStreamSource(stream);
    const gain = audio.createGain();
    source.connect(gain);
    const pipeline = await createInputPipeline(audio, gain, sampleInput, () => {
      stopInput();
      setInputStatus('A análise de áudio foi interrompida. Ligue o microfone para tentar novamente.', false);
    });
    if (request !== inputRequest) {
      pipeline.close();
      source.disconnect();
      gain.disconnect();
      stream.getTracks().forEach(item => item.stop());
      return;
    }
    input = { stream, source, gain, pipeline, configKey: null, mobileInstrument };
    $('input-level').min = mobileInstrument ? -82 : -60;
    showMobileInputFilters(mobileInstrument ? stream.getAudioTracks()[0]?.getSettings?.() ?? {} : null);
    if (aula.content?.free) silenceReference();
    workerLastTime = -Infinity;
    stream.getAudioTracks().forEach(item => item.addEventListener('ended', () => {
      if (input?.stream === stream) stopInput('Microfone desconectado.');
    }));
    updateInputControls();
    setInputStatus('Microfone ativo. Toque para testar o nível.', true);
  } catch (error) {
    console.error('Falha ao iniciar a entrada de áudio', error);
    stream?.getTracks().forEach(item => item.stop());
    if (request === inputRequest) setInputStatus(error.name === 'NotAllowedError' ?
      'Permissão do microfone recusada.' : 'Entrada de áudio indisponível.', false);
  } finally {
    if (request === inputRequest) inputPending = false;
  }
}

function stopInput(message = 'Microfone desligado.') {
  cancelCalibration('Calibração interrompida.');
  inputRequest++;
  inputPending = false;
  input?.pipeline.close();
  input?.stream.getTracks().forEach(item => item.stop());
  input?.source.disconnect();
  input?.gain.disconnect();
  input = undefined;
  standaloneMetronome.inputStopped();
  clearTunerConfirmation();
  if (tunerPopoverParent) showPitch(null, null);
  $('input-level').value = $('input-level').min;
  showMobileInputFilters(null);
  $('input-level').dataset.clipping = 'false';
  setInputStatus(message, false);
}

function updateInputControls() {
  const gain = $('input-gain');
  const sensitivity = $('input-sensitivity');
  $('gain-value').value = gain.value + ' dB';
  $('sensitivity-value').value = sensitivity.value + '%';
  setFill(gain);
  setFill(sensitivity);
  if (input) input.gain.gain.setTargetAtTime(10 ** (Number(gain.value) / 20), audio.currentTime, .01);
  configureInputAnalysis();
}

function sampleInput(sample) {
  if (!input) return;
  if (sample.endTime <= workerLastTime) return;
  workerLastTime = sample.endTime;
  if (!$('guitar').hidden || (!$('settings').hidden && $('practice-calibration').open)) {
    const meter = $('input-level');
    meter.value = Math.max(meter.min, input.mobileInstrument ? sample.rawDb : sample.db);
    meter.dataset.clipping = String(sample.peak >= .98);
  }
  if (!$('metronome-tool').hidden) {
    standaloneMetronome.sample(sample);
    return;
  }
  if (window.sampleIntroTuning?.(sample)) return;
  if (!$('tuner').hidden) updateTuner(sample.pitch, sample.time * 1000);
  if ($('standalone-tuner-host').contains($('tuner'))) return;
  if (calibration) collectCalibration(sample);
  else if (!assessAulaSample(sample) && state.playing) assessSample(sample);
  configureInputAnalysis();
}


let workerLastTime = -Infinity;
let calibration = null;

function configureInputAnalysis() {
  if (!input) return;
  let chords = [];
  if (!calibration && !$('aula').hidden && $('tuner').hidden &&
      (state.playing || (aulaWait() && aula.running)) && $('metronome-tool').hidden) {
    const beat = aulaWait() ? state.beat : beatFromSeconds(transportPosition().time);
    chords = assessment.slice(firstAssessmentAt(beat - 4), firstAssessmentAt(beat + 8, true))
      .filter(event => event.pitches.length > 1)
      .map(event => ({ key: event.start, pitches: event.pitches }));
  }
  const config = { thresholdDb: -24 - Number($('input-sensitivity').value) * .44, chords,
    mobileInstrument: input.mobileInstrument };
  const key = JSON.stringify(config);
  if (input.configKey === key) return;
  input.configKey = key;
  input.pipeline.configure(config);
}

function updateTimingControls() {
  const delay = Number($('input-delay').value);
  $('input-delay-value').value = (delay > 0 ? '+' : '') + delay + ' ms';
  $('timing-tolerance-value').value = $('timing-tolerance').value + ' ms';
  setFill($('input-delay'));
  setFill($('timing-tolerance'));
}

function cancelCalibration(message) {
  if (!calibration) return;
  clearTimeout(calibration.timer);
  calibration.tones.forEach(tone => { try { tone.stop(); } catch {} });
  calibration = null;
  $('calibrate-input').textContent = 'Calibrar com metrônomo';
  if (message) $('calibration-status').textContent = message;
  configureInputAnalysis();
}

function finishCalibration() {
  if (!calibration) return;
  const offsets = [...calibration.hits.values()].sort((left, right) => left - right);
  if (offsets.length < 5) {
    cancelCalibration('Poucas notas reconhecidas. Confira o nível e tente novamente.');
    return;
  }
  const median = offsets[Math.floor(offsets.length / 2)];
  const deviations = offsets.map(value => Math.abs(value - median)).sort((left, right) => left - right);
  if (deviations[Math.floor(deviations.length / 2)] > .075) {
    cancelCalibration('As entradas variaram muito. Tente novamente acompanhando os cliques.');
    return;
  }
  $('input-delay').value = clamp(Math.round(median * 200) * 5, -500, 500);
  updateTimingControls();
  cancelCalibration('Compensação aplicada em ' + $('input-delay-value').value + ' com ' + offsets.length + ' notas.');
}

function collectCalibration(sample) {
  if (!calibration || !sample.onset || !sample.pitch ||
    sample.pitch.confidence < .85 || sample.pitch.midi > 76) return;
  const nearest = calibration.times.map((time, index) => ({ index, offset: sample.time - time }))
    .sort((left, right) => Math.abs(left.offset) - Math.abs(right.offset))[0];
  if (Math.abs(nearest.offset) > .28 || calibration.hits.has(nearest.index)) return;
  calibration.hits.set(nearest.index, nearest.offset);
  $('calibration-status').textContent = calibration.hits.size + '/8 notas reconhecidas. Continue junto dos cliques.';
}

async function startCalibration() {
  if (calibration) {
    cancelCalibration('Calibração cancelada.');
    return;
  }
  $('calibrate-input').disabled = true;
  try {
    if (!input) await startInput();
    if (!input) return;
    stop();
    await audio.resume();
    const start = audio.currentTime + .35;
    const times = Array.from({ length: 8 }, (_, index) => start + (index + 4) * .6);
    calibration = { times, hits: new Map(), tones: [] };
    $('calibrate-input').textContent = 'Cancelar calibração';
    $('calibration-status').textContent = 'Ouça 4 cliques de preparação. Depois toque a corda grave uma vez em cada um dos 8 cliques.';
    for (let index = 0; index < 12; index++) {
      const time = start + index * .6;
      const tone = audio.createOscillator();
      const envelope = audio.createGain();
      tone.frequency.value = index % 4 === 0 ? 1260 : 980;
      envelope.gain.setValueAtTime(.14, time);
      envelope.gain.exponentialRampToValueAtTime(.001, time + .045);
      tone.connect(envelope).connect(audio.destination);
      tone.onended = () => { tone.disconnect(); envelope.disconnect(); };
      tone.start(time);
      tone.stop(time + .05);
      calibration.tones.push(tone);
    }
    calibration.timer = setTimeout(finishCalibration, (times.at(-1) + .5 - audio.currentTime) * 1000);
    configureInputAnalysis();
  } finally {
    $('calibrate-input').disabled = false;
  }
}

for (const id of ['input-delay', 'timing-tolerance']) $(id).addEventListener('input', updateTimingControls);
$('calibrate-input').addEventListener('click', startCalibration);
updateTimingControls();

for (const id of ['input-gain', 'input-sensitivity']) $(id).addEventListener('input', updateInputControls);
window.addEventListener('pagehide', () => stopInput());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (input || inputPending)) stopInput();
});
updateInputControls();
drawHeadstock();
setFill($('spacing'));
setFill($('delay'));
setFill($('cursor-position'));
initAula();
initStandaloneTuner();
route();


