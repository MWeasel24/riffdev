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
      const effects = [];
      for (const voice of bar.voices) for (const beat of voice.beats) {
        const at = beat.playbackStart / 960 / span * 4;
        const length = beat.playbackDuration / 960 / span * 4;
        // Eventos além do fim escrito deste compasso não cabem na linha do tempo do RIFF.
        if (at >= 4 || length <= 0 || beat.isRest || beat.isEmpty) continue;
        const palm = beat.isPalmMute || beat.notes.some(n => n.isPalmMute);
        const vibrato = Math.max(beat.vibrato || 0, ...beat.notes.map(n => n.vibrato || 0));
        const whammy = beat.whammyBarPoints;
        if (palm || vibrato || beat.tremoloSpeed || beat.notes.some(n => n.isTrill) || whammy?.length) {
          effects.push({ at, length: Math.min(length, 4 - at), palm, vibrato,
            tremolo: beat.tremoloSpeed, trill: beat.notes.some(n => n.isTrill), whammy,
            string: Math.min(5, ...beat.notes.filter(n => n.string > 0).map(n => 6 - n.string)) });
        }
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
            chord: beat.chord?.name || undefined,
            gp: {
              id: n.id, ghost: n.isGhost, harmonic: n.harmonicType,
              tap: beat.tap || n.isLeftHandTapped, trill: n.isTrill ? n.trillFret : null,
              hammer: n.hammerPullDestination?.id, slide: target?.id,
              slideIn: n.slideInType, slideOut: n.slideOutType,
              slur: n.slurDestination?.id, effectSlur: n.effectSlurDestination?.id,
              tie: n.tieDestination?.id, bend: n.bendPoints, continuedBend: n.isContinuedBend
            }
          });
        }
      }
      notes.sort((a, b) => a.beat - b.beat || a.string - b.string);
      return { notes, effects, meter: timeline[index].meter };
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
