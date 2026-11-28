'use strict';

// alphaTab fornece a leitura binária. O RIFF mantém sua própria notação horizontal.
function importGuitarPro(bytes, fileName) {
  const parsed = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes);
  const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  let tempo = parsed.tempo || 120;
  const timeline = parsed.masterBars.map(master => {
    tempo = master.tempoAutomations?.[0]?.value || master.tempoAutomation?.value || tempo;
    const quarters = master.timeSignatureNumerator * 4 / master.timeSignatureDenominator;
    return { quarters, bpm: tempo, seconds: quarters * 60 / tempo,
      meter: master.timeSignatureNumerator + '/' + master.timeSignatureDenominator };
  });
  const tracks = parsed.tracks.flatMap(part => part.staves.flatMap((staff, staffIndex) => {
    if (staff.isPercussion || staff.tuning.length !== 6) return [];
    const midi = staff.tuning.map(value => value + (staff.capo || 0));
    const bars = staff.bars.map((bar, index) => {
      const span = timeline[index].quarters;
      const notes = [];
      const mutes = [];
      for (const voice of bar.voices) for (const beat of voice.beats) {
        const at = beat.playbackStart / 960 / span * 4;
        const length = beat.playbackDuration / 960 / span * 4;
        if (beat.isRest || beat.isEmpty) continue;
        if (beat.isPalmMute || beat.notes.some(n => n.isPalmMute)) mutes.push([at, Math.min(4, at + length)]);
        for (const n of beat.notes) {
          if (!n.string || n.string > 6) continue;
          let technique = '';
          if (n.harmonicType) technique = n.harmonicType === 1 ? 'natural' : 'pinch';
          else if (n.bendType) technique = n.maxBendPoint?.value === 2 ? 'half' : 'bend';
          else if (n.isHammerPullOrigin) technique = n.hammerPullDestination?.fret > n.fret ? 'hammer' : 'pull';
          else if (n.slideOutType) technique = 'slide';
          else if (beat.tap || n.isLeftHandTapped) technique = 'tap';
          else if (n.vibrato || beat.vibrato) technique = 'vibrato';
          else if (beat.tremoloSpeed) technique = 'tremolo';
          else if (n.tieDestination) technique = 'tie';
          else if (beat.whammyBarType) technique = 'whammy';
          const target = n.slideTarget;
          const shift = n.bendType ? (n.maxBendPoint?.value || 0) / 2 :
            target ? target.fret - n.fret : undefined;
          notes.push({
            // alphaTab conta a partir da corda grave. O RIFF conta as linhas de cima para baixo.
            beat: at, string: staff.tuning.length - n.string, fret: n.isDead ? 'X' : n.fret,
            technique, length: Math.min(length, 4 - at), shift,
            soundingMidi: n.harmonicType ? n.realValue : undefined,
            harmonic: n.harmonicType === 1 ? 2 : undefined,
            continuation: n.isTieDestination,
            legato: Boolean(n.hammerPullOrigin || n.slideOrigin),
            chord: beat.chord?.name || undefined
          });
        }
      }
      notes.sort((a, b) => a.beat - b.beat || a.string - b.string);
      return { notes, mutes, meter: timeline[index].meter };
    });
    return [{ name: part.name + (part.staves.length > 1 ? ' ' + (staffIndex + 1) : ''),
      tuning: midi.map(value => names[value % 12]), midi, bars,
      program: part.playbackInfo?.program }];
  }));
  if (!tracks.length) throw new Error('O arquivo não contém uma faixa de seis cordas compatível.');
  tracks.sort((a, b) => Number(/guitar|guitarra|lead/i.test(b.name)) - Number(/guitar|guitarra|lead/i.test(a.name)));
  return { title: parsed.title || fileName, artist: parsed.artist || 'Arquivo local',
    bpm: parsed.tempo || 120, timeline, tracks, imported: true,
    instruction: 'Sequência escrita · áudio de referência sintetizado' };
}
