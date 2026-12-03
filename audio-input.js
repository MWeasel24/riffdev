'use strict';

function runPitchWorker() {
  const history = new Float32Array(8192);
  const spectrum = new Float32Array(history.length);
  const window = Float32Array.from(history, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / (history.length - 1)));
  let rate = 48000;
  let filled = 0;
  let thresholdDb = -48;
  let mobileInstrument = false;
  let previousLevel = 0;
  let previousSample = 0;
  let filteredSample = 0;
  let noiseDb = -100;
  let quietBlocks = 0;
  let lastTransient = -Infinity;
  let stableMidi = null;
  let pendingMidi = null;
  let pendingTime = 0;
  let stableFrames = 0;
  let silenceSince = null;
  let attackId = 0;
  let lastAttackTime = -Infinity;
  let chords = [];
  let lastChordTime = -Infinity;

  function analyse(packet) {
    const block = packet.samples;
    rate = packet.rate;
    history.copyWithin(0, block.length);
    filled = Math.min(history.length, filled + block.length);
    let power = 0;
    let rawPower = 0;
    let peak = 0;
    const highPass = Math.exp(-2 * Math.PI * 38 / rate);
    for (let i = 0; i < block.length; i++) {
      const value = block[i];
      filteredSample = highPass * (filteredSample + value - previousSample);
      previousSample = value;
      history[history.length - block.length + i] = filteredSample;
      power += filteredSample * filteredSample;
      rawPower += value * value;
      peak = Math.max(peak, Math.abs(value));
    }
    const level = Math.sqrt(power / block.length);
    const db = 20 * Math.log10(Math.max(level, .00001));
    const rawDb = 20 * Math.log10(Math.max(Math.sqrt(rawPower / block.length), .00001));
    const warmingUp = quietBlocks < 4;
    if (warmingUp) {
      noiseDb = quietBlocks === 0 ? db : Math.min(noiseDb, db);
      quietBlocks++;
    } else if (db < noiseDb + 8 || db < thresholdDb) {
      noiseDb += (db - noiseDb) * (db < noiseDb ? .05 : .015);
    }
    const gateDb = mobileInstrument ? Math.max(-82, thresholdDb - 18) : Math.max(thresholdDb, noiseDb + 9);
    const audible = !warmingUp && db >= gateDb;
    let length = stableMidi !== null && stableMidi > 55 ? 1024 : 2048;
    let pitch = null;
    if (filled >= length && audible && peak < 1.1) {
      pitch = detectPitch(history.subarray(history.length - length), rate);
      if (!pitch && length === 1024 && filled >= 2048) {
        length = 2048;
        pitch = detectPitch(history.subarray(history.length - length), rate);
      }
    }
    let time = packet.endTime - length / rate / 2;
    let pitchEvidence = 1;
    let onset = false;
    const amplitudeAttack = audible && level > previousLevel * (mobileInstrument ? 1.3 : 1.65) &&
      time - lastAttackTime > .025;
    if (amplitudeAttack) lastTransient = time;
    if (pitch) {
      silenceSince = null;
      if (stableMidi === null || Math.abs(pitch.midi - stableMidi) > .48) {
        const continuing = pendingMidi !== null && Math.abs(pitch.midi - pendingMidi) < .35;
        stableFrames = continuing ? stableFrames + 1 : 1;
        if (!continuing) pendingTime = time;
        pendingMidi = pitch.midi;
        if (stableFrames >= 2) {
          onset = stableMidi !== null || time - lastTransient < .09 ||
            (mobileInstrument && pitch.confidence >= .88);
          if (onset) stableMidi = pitch.midi;
          else pitch = null;
          time = pendingTime;
          pitchEvidence = stableFrames;
          pendingMidi = null;
        } else {
          pitch = null;
        }
      } else {
        stableMidi = pitch.midi;
        stableFrames = 0;
        pendingMidi = null;
        onset = amplitudeAttack;
      }
    } else {
      silenceSince ??= time;
      if (time - silenceSince > .03) {
        stableMidi = null;
        pendingMidi = null;
        stableFrames = 0;
      }
    }
    const noiseAttack = !pitch && amplitudeAttack;
    if (onset || noiseAttack) {
      if (!(onset && !amplitudeAttack && lastAttackTime === lastTransient && Math.abs(time - lastTransient) < .065)) {
        attackId++;
        lastAttackTime = time;
      }
    }
    previousLevel = level * .65 + previousLevel * .35;
    let chordMatches = null;
    if (chords.length && audible && packet.endTime - (mobileInstrument ? lastAttackTime : lastTransient) < .35 &&
        filled === history.length && packet.endTime - lastChordTime >= .03) {
      lastChordTime = packet.endTime;
      for (let i = 0; i < history.length; i++) spectrum[i] = history[i] * window[i];
      const amplitudes = new Map();
      const amplitude = midi => {
        if (!amplitudes.has(midi)) amplitudes.set(midi, spectralAmplitude(spectrum, rate, midi));
        return amplitudes.get(midi);
      };
      chordMatches = chords.map(chord => ({
        key: chord.key,
        matches: matchChord(spectrum, rate, chord.pitches, 10 ** (gateDb / 20), amplitude)
      }));
    }
    self.postMessage({
      time, endTime: packet.endTime, pitch, pitchEvidence, onset, noiseAttack, attackId, attackTime: lastAttackTime, db, rawDb, peak,
      chordMatches, chordTime: packet.endTime - history.length / rate / 2
    });
  }

  self.onmessage = event => {
    const data = event.data;
    if (data.type === 'connect') {
      data.port.onmessage = message => analyse(message.data);
      data.port.start();
    } else if (data.type === 'config') {
      thresholdDb = data.thresholdDb;
      mobileInstrument = Boolean(data.mobileInstrument);
      chords = data.chords;
    } else if (data.type === 'samples') {
      analyse(data);
    }
  };
}

function captureWorkletSource() {
  return `
class RiffInputCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Float32Array(512);
    this.offset = 0;
    this.capture = null;
    this.port.onmessage = event => { this.capture = event.data.port; };
  }
  process(inputs) {
    const channels = inputs[0];
    if (!channels?.length) return true;
    for (let i = 0; i < channels[0].length; i++) {
      let sample = 0;
      for (const channel of channels) sample += channel[i] / channels.length;
      this.samples[this.offset++] = sample;
      if (this.offset === this.samples.length) {
        if (this.capture) this.capture.postMessage({
          samples: this.samples, rate: sampleRate,
          endTime: (currentFrame + i + 1) / sampleRate
        }, [this.samples.buffer]);
        this.samples = new Float32Array(512);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('riff-input-capture', RiffInputCapture);
`;
}

async function createInputPipeline(context, gain, onSample, onFailure) {
  const workerSource = [detectPitch, spectralAmplitude, matchChord].map(fn => fn.toString()).join('\n') +
    '\n(' + runPitchWorker.toString() + ')();';
  const workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'application/javascript' }));
  let worker;
  let capture;
  let channel;
  const sink = context.createGain();
  sink.gain.value = 0;
  try {
    worker = new Worker(workerUrl);
    worker.onmessage = event => onSample(event.data);
    worker.onerror = event => {
      event.preventDefault();
      onFailure();
    };
    let workletReady = Boolean(context.riffCaptureLoaded);
    if (context.audioWorklet && !workletReady) {
        const workletUrl = URL.createObjectURL(new Blob([captureWorkletSource()], { type: 'application/javascript' }));
        try {
          await context.audioWorklet.addModule(workletUrl);
          context.riffCaptureLoaded = true;
          workletReady = true;
        } catch {
          // Arquivos locais podem bloquear módulos worklet. A análise continua no Worker.
        } finally { URL.revokeObjectURL(workletUrl); }
    }
    if (workletReady) {
      capture = new AudioWorkletNode(context, 'riff-input-capture');
      capture.onprocessorerror = onFailure;
      channel = new MessageChannel();
      worker.postMessage({ type: 'connect', port: channel.port1 }, [channel.port1]);
      capture.port.postMessage({ port: channel.port2 }, [channel.port2]);
    } else {
      capture = context.createScriptProcessor(512, 1, 1);
      capture.onaudioprocess = event => {
        const samples = new Float32Array(event.inputBuffer.getChannelData(0));
        worker.postMessage({
          type: 'samples', samples, rate: context.sampleRate,
          endTime: event.playbackTime - event.inputBuffer.duration
        }, [samples.buffer]);
      };
    }
    gain.connect(capture).connect(sink).connect(context.destination);
    return {
      mode: workletReady ? 'worklet' : 'compatibility',
      configure(config) { worker.postMessage({ type: 'config', ...config }); },
      close() {
        capture.disconnect();
        capture.port?.close();
        if (capture.onaudioprocess) capture.onaudioprocess = null;
        sink.disconnect();
        worker.terminate();
      }
    };
  } catch (error) {
    capture?.disconnect();
    sink.disconnect();
    worker?.terminate();
    throw error;
  } finally { URL.revokeObjectURL(workerUrl); }
}
