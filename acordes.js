'use strict';

const dictionaryRoots = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const dictionaryTuning = [40, 45, 50, 55, 59, 64];
// Casas e dedos da sexta para a primeira corda. Zero é corda solta.
const dictionaryTypes = [
  { name: 'Maior', suffix: '', root: 5, frets: '133211', fingers: '134211' },
  { name: 'Menor', suffix: 'm', root: 5, frets: '133111', fingers: '134111' },
  { name: 'Sétima dominante', suffix: '7', root: 5, frets: '131211', fingers: '131211' },
  { name: 'Sétima maior', suffix: 'maj7', root: 10, frets: 'x13231', fingers: '013241' },
  { name: 'Menor com sétima', suffix: 'm7', root: 5, frets: '131111', fingers: '131111' },
  { name: 'Segunda suspensa', suffix: 'sus2', root: 10, frets: 'x13311', fingers: '013411' },
  { name: 'Quarta suspensa', suffix: 'sus4', root: 5, frets: '133311', fingers: '134411' },
  { name: 'Power chord', suffix: '5', root: 5, frets: '133xxx', fingers: '134000' },
];
const dictionaryOpenShapes = {
  C: ['x32010', '032010'], D: ['xx0232', '000132'], E: ['022100', '023100'],
  G: ['320003', '210003'], A: ['x02220', '001230'],
  Am: ['x02210', '002310'], Dm: ['xx0231', '000231'], Em: ['022000', '023000'],
  A7: ['x02020', '001020'], B7: ['x21202', '021304'],
  D7: ['xx0212', '000213'], E7: ['020100', '020100'], G7: ['320001', '320001'],
  Cmaj7: ['x32000', '032000'], Amaj7: ['x02120', '002130'],
  Am7: ['x02010', '002010'], Dm7: ['xx0211', '000211'], Em7: ['020000', '020000'],
  Asus2: ['x02200', '001200'], Dsus2: ['xx0230', '000130'],
  Asus4: ['x02230', '001230'], Dsus4: ['xx0233', '000134'], Esus4: ['022200', '012300'],
  E5: ['022xxx', '012000'], A5: ['x022xx', '001200'], D5: ['xx023x', '000130'],
};

const dictionaryRootSelect = document.getElementById('dictionary-root');
const dictionaryTypeSelect = document.getElementById('dictionary-type');
const dictionaryCards = document.getElementById('chord-dictionary-cards');
const dictionaryVoices = new Set();
let dictionaryRoot = null;
let dictionaryType = 0;
let dictionaryPlayback = 0;
let dictionaryHighlight;

function dictionaryShape(root, type) {
  const name = dictionaryRoots[root] + type.suffix;
  const open = dictionaryOpenShapes[name];
  const offset = (root - type.root + 12) % 12;
  return {
    name,
    frets: [...(open?.[0] ?? type.frets)].map(fret => fret === 'x' ? -1 : Number(fret) + (open ? 0 : offset)),
    fingers: [...(open?.[1] ?? type.fingers)].map(Number),
  };
}

function dictionaryDiagram(frets, fingers, highlightFret = false) {
  const firstFret = Math.max(...frets) <= 4 ? 1 : Math.min(...frets.filter(fret => fret > 0));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 178 174');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', frets.map((fret, index) =>
    `Corda ${6 - index}, ${fret < 0 ? 'não toque' : fret === 0 ? 'solta' : `casa ${fret}, dedo ${fingers[index]}`}`).join('; '));
  const draw = (tag, attrs, content = '') => {
    const element = document.createElementNS(svg.namespaceURI, tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    element.textContent = content;
    svg.append(element);
    return element;
  };
  const x = string => 34 + string * 24;
  const y = fret => 38 + (fret - firstFret + .5) * 26;
  for (let row = 0; row <= 4; row++) {
    const line = 38 + row * 26;
    draw('line', { x1: x(0), x2: x(5), y1: line, y2: line, class: row === 0 && firstFret === 1 ? 'chord-nut' : 'chord-fret-line' });
  }
  if (firstFret > 1) {
    if (highlightFret) draw('circle', { cx: 15, cy: y(firstFret), r: 10, class: 'chord-guide-fret-ring' });
    draw('text', { x: 15, y: y(firstFret), class: 'chord-fret-number' }, firstFret);
  }
  frets.forEach((fret, string) => {
    draw('line', { x1: x(string), x2: x(string), y1: 38, y2: 142, class: 'chord-string-line' });
    if (fret <= 0) draw('text', { x: x(string), y: 20, class: fret === 0 ? 'chord-open' : 'chord-muted', 'data-chord-string': string }, fret === 0 ? '○' : '×');
    draw('text', { x: x(string), y: 158, class: 'chord-tuning-note', fill: stringColors[5 - string] }, standard[5 - string]);
  });
  const barres = new Map();
  frets.forEach((fret, string) => {
    if (fret <= 0) return;
    const key = fret + ':' + fingers[string];
    const barre = barres.get(key) ?? { fret, finger: fingers[string], strings: [] };
    barre.strings.push(string);
    barres.set(key, barre);
  });
  for (const { fret, finger, strings } of barres.values()) {
    if (strings.length < 2) continue;
    const start = x(strings[0]);
    const end = x(strings.at(-1));
    draw('line', { x1: start, x2: end, y1: y(fret), y2: y(fret), class: 'chord-barre' });
    draw('text', { x: (start + end) / 2, y: y(fret), class: 'chord-finger chord-barre-finger' }, finger);
  }
  frets.forEach((fret, string) => {
    if (fret <= 0 || barres.get(fret + ':' + fingers[string]).strings.length > 1) return;
    draw('circle', { cx: x(string), cy: y(fret), r: 9, fill: stringColors[5 - string], 'data-chord-string': string });
    draw('text', { x: x(string), y: y(fret), class: 'chord-finger' }, fingers[string]);
  });
  return svg;
}

function stopDictionaryAudio() {
  dictionaryPlayback++;
  for (const voice of dictionaryVoices) voice.stop();
  dictionaryVoices.clear();
  dictionaryHighlight?.classList.remove('is-sounding');
  dictionaryHighlight = null;
}

async function playDictionaryChord(card, frets) {
  stopDictionaryAudio();
  const playback = dictionaryPlayback;
  try {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    audio ??= new Audio();
    await audio.resume();
    if (playback !== dictionaryPlayback) return;
    dictionaryHighlight = card;
    card.classList.add('is-sounding');
    const harmonic = audio.createPeriodicWave(
      new Float32Array(7), new Float32Array([0, 1, .45, .22, .14, .065, .03])
    );
    let time = audio.currentTime + .02;
    frets.forEach((fret, string) => {
      if (fret < 0) return;
      const voice = audio.createOscillator();
      const envelope = audio.createGain();
      voice.setPeriodicWave(harmonic);
      voice.frequency.value = 440 * 2 ** ((dictionaryTuning[string] + fret - 69) / 12);
      envelope.gain.setValueAtTime(.001, time);
      envelope.gain.exponentialRampToValueAtTime(.11, time + .009);
      envelope.gain.exponentialRampToValueAtTime(.04, time + .12);
      envelope.gain.exponentialRampToValueAtTime(.001, time + .78);
      voice.connect(envelope).connect(audio.destination);
      dictionaryVoices.add(voice);
      voice.onended = () => {
        voice.disconnect();
        envelope.disconnect();
        dictionaryVoices.delete(voice);
        if (playback === dictionaryPlayback && dictionaryVoices.size === 0) stopDictionaryAudio();
      };
      voice.start(time);
      voice.stop(time + .8);
      time += .065;
    });
  } catch (error) {
    if (playback === dictionaryPlayback) stopDictionaryAudio();
    console.error('Falha ao tocar o acorde', error);
  }
}

function renderDictionary() {
  stopDictionaryAudio();
  const type = dictionaryTypes[dictionaryType];
  const roots = dictionaryRoot === null ? dictionaryRoots.map((_, index) => index) : [dictionaryRoot];
  dictionaryCards.replaceChildren(...roots.map(root => {
    const { name, frets, fingers } = dictionaryShape(root, type);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'chord-dictionary-card learn-card';
    card.setAttribute('aria-label', `Ouvir ${name}, ${type.name.toLowerCase()}`);
    const title = document.createElement('strong');
    title.textContent = name;
    const action = document.createElement('span');
    action.textContent = '▶ Ouvir';
    const diagram = dictionaryDiagram(frets, fingers);
    diagram.id = 'dictionary-diagram-' + root;
    card.setAttribute('aria-describedby', diagram.id);
    card.append(title, diagram, action);
    card.onclick = () => playDictionaryChord(card, frets);
    return card;
  }));
}

function setupDictionaryFilter(details, choices, initial, select) {
  const summary = details.querySelector('summary');
  const label = summary.querySelector('span');
  summary.insertAdjacentHTML('beforeend', learnRowChevron('down'));
  const buttons = choices.map(([name, value]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.setAttribute('aria-pressed', String(initial === value));
    button.onclick = () => {
      label.textContent = name;
      for (const option of buttons) option.setAttribute('aria-pressed', String(option === button));
      details.open = false;
      summary.focus();
      select(value);
      renderDictionary();
    };
    return button;
  });
  details.querySelector('.player-tuning-options').append(...buttons);
  details.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !details.open) return;
    details.open = false;
    summary.focus();
  });
}

setupDictionaryFilter(dictionaryRootSelect, [['Todas', null], ...dictionaryRoots.map((name, index) => [name, index])], null,
  value => { dictionaryRoot = value; });
setupDictionaryFilter(dictionaryTypeSelect, dictionaryTypes.map(({ name }, index) => [name, index]), 0,
  value => { dictionaryType = value; });
document.getElementById('chord-reading-title').insertAdjacentHTML('beforeend', learnRowChevron('down'));
for (const example of document.querySelectorAll('[data-chord-example]')) {
  const kind = example.dataset.chordExample;
  const shape = dictionaryShape(kind === 'strings' ? 0 : 1,
    kind === 'fret' ? dictionaryTypes.find(type => type.suffix === '5') : dictionaryTypes[0]);
  example.append(dictionaryDiagram(shape.frets, shape.fingers, kind === 'fret'));
}
renderDictionary();
