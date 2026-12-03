const standard = ['E', 'B', 'G', 'D', 'A', 'E'];
const dropD = ['E', 'B', 'G', 'D', 'A', 'D'];
const standardMidi = [64, 59, 55, 50, 45, 40];
const dropMidi = [64, 59, 55, 50, 45, 38];
const stringColors = ['#a775ff', '#40d65e', '#f79336', '#589dff', '#e7d14e', '#f15757'];
const stringRings = ['#5600c4', '#00c408', '#c45e00', '#0061d3', '#d4b200', '#b30000'];

const note = (beat, string, fret, technique = '', details = {}) => ({ beat, string, fret, technique, ...details });
const readingOpenStrings = [5,4,3,2,1,0,1,2,3,4];

function readingTabChart() {
  const bars = Array.from({length: 5}, (_,bar) => ({
    notes: Array.from({length:4}, (_,beat) => note(beat,readingOpenStrings[(bar*4+beat) % readingOpenStrings.length],0))
  }));
  return { title: 'Cordas soltas', bpm: 75, tracks:[{name:'Guitarra',tuning:standard,midi:standardMidi,bars}] };
}

function readingLessonChart(demo, exercise = false) {
  const bars = Array.from({ length: readingOpenStrings.length / 2 }, (_, bar) => ({
    notes: demo ? [note(0, readingOpenStrings[bar * 2], 0), note(2, readingOpenStrings[bar * 2 + 1], 0)] : []
  }));
  if (exercise) bars.push({ notes: [note(0, 5, 0)] });
  return { title: demo ? 'Notas na tablatura' : 'Lendo a tablatura', bpm: 60, tracks: [{
    name: 'Guitarra', tuning: standard, midi: standardMidi,
    bars
  }] };
}
