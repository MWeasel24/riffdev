'use strict';

function runPitchWorker() {
  const history = new Float32Array(8192);
  let rate = 48000;
  let filled = 0;
  let thresholdDb = -48;
  let previousLevel = 0;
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
    history.set(block, history.length - block.length);
    filled = Math.min(history.length, filled + block.length);
    let power = 0;
    let peak = 0;
    for (const value of block) {
      power += value * value;
      peak = Math.max(peak, Math.abs(value));
    }
    const level = Math.sqrt(power / block.length);
    const db = 20 * Math.log10(Math.max(level, .00001));
    let length = stableMidi !== null && stableMidi > 55 ? 1024 : 2048;
    let pitch = null;
    if (filled >= length && db >= thresholdDb && peak < 1.1) {
      pitch = detectPitch(history.subarray(history.length - length), rate);
      if (!pitch && length === 1024 && filled >= 2048) {
        length = 2048;
        pitch = detectPitch(history.subarray(history.length - length), rate);
      }
    }
    let time = packet.endTime - length / rate / 2;
    let pitchEvidence = 1;
    let onset = false;
    const amplitudeAttack = level > Math.max(previousLevel * 1.7, 10 ** (thresholdDb / 20)) &&
      time - lastAttackTime > .025;
    if (pitch) {
      silenceSince = null;
      if (stableMidi === null || Math.abs(pitch.midi - stableMidi) > .48) {
        const continuing = pendingMidi !== null && Math.abs(pitch.midi - pendingMidi) < .35;
        stableFrames = continuing ? stableFrames + 1 : 1;
        if (!continuing) pendingTime = time;
        pendingMidi = pitch.midi;
        if (stableFrames >= 2) {
          stableMidi = pitch.midi;
          onset = true;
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
    const noiseAttack = !pitch && amplitudeAttack && db >= thresholdDb;
    if (onset || noiseAttack) {
      attackId++;
      lastAttackTime = time;
    }
    previousLevel = level * .65 + previousLevel * .35;
    let chordMatches = null;
    if (chords.length && filled === history.length && packet.endTime - lastChordTime >= .03) {
      lastChordTime = packet.endTime;
      chordMatches = chords.map(chord => ({
        key: chord.key,
        matches: db >= thresholdDb && matchChord(history, rate, chord.pitches, 10 ** (thresholdDb / 20))
      }));
    }
    self.postMessage({
      time, endTime: packet.endTime, pitch, pitchEvidence, onset, noiseAttack, attackId, db, peak,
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
