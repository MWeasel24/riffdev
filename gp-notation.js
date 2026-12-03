'use strict';

const gpChordShapes = [
  ['', [0, 4, 7]], ['m', [0, 3, 7]], ['5', [0, 7]],
  ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['m7', [0, 3, 7, 10]],
  ['sus2', [0, 2, 7]], ['sus4', [0, 5, 7]], ['dim', [0, 3, 6]], ['aug', [0, 4, 8]]
];

function gpChordName(notes, tuning) {
  const written = notes.find(note => note.chord)?.chord;
  if (written) return written;
  const pitches = notes.filter(note => Number.isInteger(note.fret) && !note.gp.harmonic)
    .map(note => tuning[note.string] + note.fret).sort((a, b) => a - b);
  const classes = [...new Set(pitches.map(pitch => pitch % 12))];
  if (pitches.length < 3 || classes.length < 2) return '';
  const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  for (const root of classes) {
    const suffix = gpChordShapes.find(([, intervals]) => intervals.length === classes.length &&
      intervals.every(interval => classes.includes((root + interval) % 12)));
    if (suffix) return names[root] + suffix[0] + (root === classes[0] ? '' : '/' + names[classes[0]]);
  }
  return '';
}

function decorateGpFret(element, number, note) {
  const gp = note.gp;
  const natural = gp.harmonic === 1;
  if (gp.ghost || note.continuation || natural) {
    number.prepend(node('span', 'gp-delimiter', natural ? '‹' : '('));
    number.append(node('span', 'gp-delimiter', natural ? '›' : ')'));
  }
  if (gp.harmonic) {
    if (!natural) element.classList.add('gp-harmonic');
    element.append(node('span', 'gp-fret-label', ['', 'N.H.', 'A.H.', 'P.H.', 'T.H.', 'S.H.', 'Fdbk.'][gp.harmonic]));
  }
  if (gp.trill !== null) element.append(node('span', 'gp-trill-fret', '(' + gp.trill + ')'));
}

function prepareGpNotation(track) {
  const locations = new Map();
  for (const [index, bar] of track.bars.entries()) {
    for (const note of bar.notes) if (note.gp) locations.set(note.gp.id, { ...note, index });
  }
  const noteLetters = new Map();
  const centeredLetters = new Map();
  const explicitSlurs = new Map();
  for (const note of locations.values()) {
    const destination = locations.get(note.gp.hammer);
    if (destination) {
      const letter = destination.fret > note.fret ? 'H' : 'P';
      const slur = note.gp.slur ?? note.gp.effectSlur;
      if (slur === destination.gp.id && !note.gp.tap && !destination.gp.tap) {
        centeredLetters.set(note.gp.id, letter);
      } else {
        noteLetters.set(destination.gp.id, letter);
      }
    }
    const end = locations.get(note.gp.slur);
    if (end) {
      if (!explicitSlurs.has(note.string)) explicitSlurs.set(note.string, []);
      explicitSlurs.get(note.string).push([note.index * 4 + note.beat, end.index * 4 + end.beat]);
    }
  }
  const bars = track.bars.map(() => []);
  const palm = [];
  for (const [index, bar] of track.bars.entries()) {
    const onsets = new Map();
    for (const note of bar.notes) if (note.gp) {
      if (!onsets.has(note.beat)) onsets.set(note.beat, []);
      onsets.get(note.beat).push(note);
    }
    for (const [at, group] of onsets) {
      const label = gpChordName(group, track.midi);
      if (label) bars[index].push({ at, length: .42, kind: 'chord', label });
    }
    for (const effect of bar.effects ?? []) {
      if (effect.palm) palm.push({ index, at: effect.at, start: index * 4 + effect.at, length: effect.length });
      for (const kind of ['trill', 'vibrato', 'tremolo']) {
        if (effect[kind]) bars[index].push({ ...effect, kind });
      }
    }
  }
  palm.sort((a, b) => a.start - b.start);
  let sequence;
  for (const event of palm) {
    if (!sequence || event.start > sequence.tail + .001) {
      sequence = { ...event, last: event.start, tail: event.start + event.length };
      bars[event.index].push({ at: event.at, kind: 'palm', sequence });
    } else {
      sequence.last = event.start;
      sequence.tail = Math.max(sequence.tail, event.start + event.length);
    }
  }
  const occupied = [];
  for (const [index, marks] of bars.entries()) {
    marks.sort((a, b) => a.at - b.at);
    for (const mark of marks) {
      const start = index * 4 + mark.at;
      const end = mark.sequence ? Math.max(start + .4, mark.sequence.last + .12) : start + mark.length;
      let row = occupied.findIndex(until => until <= start + .001);
      if (row < 0) row = occupied.length;
      occupied[row] = end;
      mark.row = row;
    }
  }
  return { bars, locations, noteLetters, centeredLetters, explicitSlurs, rows: occupied.length };
}

function gpDistance(index, beat, destination) {
  return gpWidth((destination.index - index) * 4 + destination.beat - beat, destination.index - index);
}

function gpWidth(duration, bars = 0) {
  return 'calc(var(--measure) * ' + duration / 4 + ' + var(--note-inset) * ' + bars + ')';
}

function gpMark(parent, kind, beat, string, width) {
  const mark = node('span', 'gp-mark gp-' + kind);
  mark.style.setProperty('--x', xPosition(beat) + '%');
  mark.style.setProperty('--string', string);
  if (width) mark.style.setProperty('--gp-width', width);
  parent.append(mark);
  return mark;
}

function gpPath(mark, pathData) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 40');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', pathData);
  path.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(path);
  mark.prepend(svg);
}

function gpLabel(mark, text, x, y) {
  const label = node('span', 'gp-label', text);
  label.style.left = x + '%';
  label.style.top = y + '%';
  mark.append(label);
}

function gpBendLabel(value) {
  if (value === 4) return 'FULL';
  const fraction = ['', '1/4', '1/2', '3/4'][value % 4];
  return [Math.floor(value / 4) || '', fraction].filter(Boolean).join(' ');
}

function paintGpBend(measure, note, bendGroup, index, destination) {
  const { bend, continuedBend } = note.gp;
  const peak = Math.max(4, ...bend.map(point => point.value));
  const string = bendGroup[0].string;
  const baseline = 38 + (note.string - string) * 20;
  const raised = value => 38 - value / peak * 32;
  const pre = bend[0].value > 0 && !continuedBend;
  const constant = bend.every(point => point.value === bend[0].value);
  const width = destination ? gpDistance(index, note.beat, destination) : gpWidth(note.length * .67);
  const mark = gpMark(measure, 'bend', note.beat, string, width);
  if (destination) mark.classList.add('gp-held-bend');
  if (pre) mark.classList.add('gp-prebend');
  const coords = bend.map(({ offset, value }) => [offset / .6, value ? raised(value) : baseline, value]);
  const [firstX, firstY, firstValue] = coords[0];
  let path = pre ? 'M0 32 L' + firstX + ' ' + firstY : 'M' + firstX + ' ' + firstY;
  const showTips = bendGroup[0] === note;
  function tip(x, y, value, down) {
    if (!showTips && !down) return;
    const arrow = node('span', 'gp-arrow' + (down ? ' gp-arrow-down' : ''));
    arrow.style.left = x + '%';
    arrow.style.top = y * 2.5 + '%';
    mark.append(arrow);
    if (!down) gpLabel(mark, gpBendLabel(value), x, y * 2.5);
  }
  if (pre) tip(firstX, firstY, firstValue, false);
  if (!(constant && pre && !destination)) for (let i = 1; i < coords.length; i++) {
    const [x, y, value] = coords[i];
    const [px, py, previous] = coords[i - 1];
    if (value === previous) path += ' L' + x + ' ' + y;
    else {
      path += ' C' + (px + (x - px) * .72) + ' ' + py + ' ' + x + ' ' + py + ' ' + x + ' ' + y;
      tip(x, y, value, value < previous);
    }
  }
  gpPath(mark, path);
}

function paintGpMeasure(measure, index, notation, bar) {
  const { locations, noteLetters, centeredLetters, explicitSlurs } = notation;
  for (const mark of notation.bars[index]) {
    const { kind, at, length, row } = mark;
    let width = gpWidth(length ?? 0);
    if (mark.sequence) {
      const end = mark.sequence.last;
      width = gpDistance(index, at, { index: Math.floor(end / 4), beat: end % 4 });
    }
    const element = gpMark(measure, kind, at, 0, width);
    element.classList.add('gp-above');
    element.style.setProperty('--gp-row', row);
    if (kind === 'chord') {
      element.classList.add('chord-name');
      element.textContent = mark.label;
    } else if (kind === 'palm') {
      element.append(node('span', '', 'P.M.'), node('i'));
    } else if (kind === 'trill') {
      const tildes = node('span', 'gp-trill-run', '~'.repeat(Math.max(12, Math.ceil(length * 90))));
      tildes.setAttribute('aria-hidden', 'true');
      element.append(node('span', '', 'TR'), tildes);
    } else {
      const repetitions = Math.max(4, Math.round(length * (kind === 'tremolo' ? 14 : 8)));
      const step = 100 / repetitions;
      const zigzag = kind === 'tremolo';
      let path = 'M0 ' + (zigzag ? 32 : 20);
      for (let i = 0; i < repetitions; i++) {
        path += zigzag ? ' l' + step / 2 + ' -23 ' + step / 2 + ' 23' :
          ' q' + step / 4 + ' -16 ' + step / 2 + ' 0 t' + step / 2 + ' 0';
      }
      if (kind === 'vibrato' && mark.vibrato > 1) element.classList.add('gp-wide');
      gpPath(element, path);
    }
  }
  for (const effect of bar.effects ?? []) if (effect.whammy?.length) {
    const extreme = effect.whammy.reduce((peak, point) =>
      Math.abs(point.value) > Math.abs(peak) ? point.value : peak, 0);
    const top = Math.max(4, Math.abs(extreme));
    const path = effect.whammy.map(({ offset, value }, i) =>
      (i ? 'L' : 'M') + offset / .6 + ' ' + (20 - value / top * 18)).join(' ');
    const mark = gpMark(measure, 'whammy', effect.at, effect.string, gpWidth(effect.length * .86));
    gpPath(mark, path);
    if (extreme) gpLabel(mark, (extreme < 0 ? '−' : '+') + Math.abs(extreme / 2) + ' st', 50, 50);
  }
  const bends = new Map();
  for (const note of bar.notes) if (note.gp?.bend?.length) {
    const key = JSON.stringify([note.beat, note.gp.bend.map(p => [p.offset, p.value]), note.gp.continuedBend]);
    if (!bends.has(key)) bends.set(key, []);
    bends.get(key).push(note);
  }
  for (const group of bends.values()) for (const note of group) {
    paintGpBend(measure, note, group, index, locations.get(note.gp.tie));
  }
  for (const note of bar.notes) {
    const gp = note.gp;
    if (!gp) continue;
    const letter = gp.tap ? 'T' : noteLetters.get(gp.id);
    if (letter) gpMark(measure, 'letter', note.beat, note.string).textContent = letter;
    const slide = locations.get(gp.slide);
    const inferred = locations.get(gp.effectSlur);
    const start = index * 4 + note.beat;
    const overlapsExplicit = inferred && explicitSlurs.get(note.string)?.some(([a, b]) =>
      a < inferred.index * 4 + inferred.beat && b > start);
    const slur = locations.get(gp.slur) ?? (overlapsExplicit ? null : inferred);
    const tie = locations.get(gp.tie);
    if (slur || tie) {
      for (const destination of new Set([slur, tie].filter(Boolean))) {
        const held = destination === tie;
        const arc = gpMark(measure, held ? 'tie' : 'slur', note.beat, note.string, gpDistance(index, note.beat, destination));
        gpPath(arc, held ? 'M0 3 Q50 36 100 3' : 'M0 38 Q50 2 100 38');
        const hit = centeredLetters.get(gp.id);
        if (!held && hit && destination.gp.id === gp.hammer) gpLabel(arc, hit, 50, 50);
      }
    }
    if (slide || gp.slideIn || gp.slideOut === 3 || gp.slideOut === 4) {
      const slides = [];
      if (gp.slideIn) slides.push(['slide-in', gp.slideIn === 2]);
      if (slide) slides.push([gp.slideOut === 2 ? 'slide-legato' : 'slide-shift', slide.fret < note.fret, gpDistance(index, note.beat, slide)]);
      else if (gp.slideOut === 3 || gp.slideOut === 4) slides.push(['slide-out', gp.slideOut === 4]);
      for (const [type, down, width] of slides) {
        const line = gpMark(measure, 'slide gp-' + type, note.beat, note.string, width);
        gpPath(line, down ? 'M0 12 L100 28' : 'M0 28 L100 12');
        gpLabel(line, 'S', 50, type === 'slide-legato' ? -72 : 7);
      }
    }
  }
}
