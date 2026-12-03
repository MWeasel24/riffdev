'use strict';

// YIN sobre uma janela decimada. Usar o primeiro mínimo evita preferir sub-harmônicos.
function detectPitch(samples, sampleRate, minHz = 64, maxHz = 1800, threshold = .17) {
  const stride = 2;
  const rate = sampleRate / stride;
  const maxLag = Math.min(Math.floor(rate / minHz), Math.floor(samples.length / stride / 2) - 1);
  const minLag = Math.max(2, Math.floor(rate / maxHz));
  const length = Math.floor(samples.length / stride) - maxLag;
  const difference = new Float32Array(maxLag + 1);
  let cumulative = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0;
    for (let j = 0; j < length; j++) {
      const delta = samples[j * stride] - samples[(j + lag) * stride];
      sum += delta * delta;
    }
    cumulative += sum;
    difference[lag] = cumulative > 0 ? sum * lag / cumulative : 1;
  }
  for (let lag = minLag; lag < maxLag; lag++) {
    if (difference[lag] >= threshold) continue;
    while (lag < maxLag && difference[lag + 1] < difference[lag]) lag++;
    if (lag === maxLag) return null;
    const left = difference[lag - 1];
    const center = difference[lag];
    const right = difference[lag + 1];
    const denominator = 2 * (left - 2 * center + right);
    const offset = denominator ? (left - right) / denominator : 0;
    return { midi: 69 + 12 * Math.log2(rate / (lag + offset) / 440), confidence: 1 - center };
  }
  return null;
}

// Compara alvos conhecidos com seus vizinhos de semitom usando uma janela Hann.
// O fundamental é exigido para não aceitar um acorde só pelos harmônicos da tônica.
function spectralAmplitude(samples, rate, midi) {
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const omega = 2 * Math.PI * frequency / rate;
  const coefficient = 2 * Math.cos(omega);
  let previous = 0;
  let previous2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const current = samples[i] + coefficient * previous - previous2;
    previous2 = previous;
    previous = current;
  }
  return Math.sqrt(Math.max(0, previous2 * previous2 + previous * previous -
    coefficient * previous * previous2)) * 4 / samples.length;
}

function matchChord(samples, rate, expected, floor, amplitude) {
  const pitches = [...new Set(expected.map(midi => Math.round(midi)))];
  if (!pitches.length) return false;
  return pitches.every(midi => {
    const target = amplitude(midi);
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    // A resolução da janela é em Hz: um semitom grave pode cair no mesmo pico.
    const offset = Math.max(1, 12 * Math.log2(1 + 1.35 * rate / (samples.length * frequency)));
    const neighbors = Math.max(...[-offset, offset].map(delta => {
      const probe = midi + delta;
      return pitches.some(other => other !== midi && Math.abs(other - probe) < offset) ? 0 :
        amplitude(probe);
    }));
    return target > floor / Math.sqrt(pitches.length) && target > neighbors * 1.35;
  });
}
