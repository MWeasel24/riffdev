const standaloneMetronome = (() => {
  const panel = document.getElementById('metronome-tool');
  const range = panel.querySelector('#metronome-range');
  const readout = panel.querySelector('#metronome-bpm');
  const beats = panel.querySelector('#metronome-beats');
  const toggle = panel.querySelector('#metronome-toggle');
  const training = panel.querySelector('#metronome-train');
  const legend = panel.querySelector('#metronome-legend');
  const inputHint = panel.querySelector('#metronome-input-hint');
  const welcome = document.getElementById('metronome-welcome');
  const help = panel.querySelector('#metronome-help');
  const welcomeKey = 'riff:metronome-welcome:v1';
  const meters = [...panel.querySelectorAll('[data-meter]')];
  const steps = [...panel.querySelectorAll('[data-tempo-step]')];
  const results = {
    pending: ['−', 'Aguardando'],
    missed: ['×', 'Sem ataque no tempo'],
    hit: ['✓', 'No tempo'],
    late: ['▶', 'Atrasou'],
    early: ['◀', 'Adiantou'],
  };
  const hits = new Map();
  const clicks = new Set();
  let meter = 4;
  let clock = null;
  let generation = 0;
  let changingInput = 0;
  let listening = false;
  let lastAttackId = null;
  let welcomeSeen = false;

  function setMicrophone(active) {
    listening = active;
    training.setAttribute('aria-pressed', String(active));
    legend.hidden = !active;
  }

  function showWelcome() {
    if (welcome.open) return;
    welcome.showModal();
    welcomeSeen = true;
    try { localStorage.setItem(welcomeKey, 'seen'); } catch {}
  }
  help.addEventListener('click', showWelcome);
  welcome.addEventListener('click', event => {
    if (event.target !== welcome) return;
    const bounds = welcome.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) welcome.close();
  });

  function redraw(now = -Infinity) {
    const elapsed = clock ? now - clock.start : -Infinity;
    const index = elapsed >= 0 ? Math.floor(elapsed / clock.period) : -1;
    const barStart = Math.max(0, index - index % meter);
    const cells = Array.from({ length: meter }, (_, slot) => {
      const beat = barStart + slot;
      const active = beat === index;
      const pastWindow = listening && clock && elapsed > beat * clock.period + clock.window + .12;
      const offset = beat <= index ? hits.get(beat) : undefined;
      const result = !listening ? '' : offset === undefined
        ? pastWindow ? 'missed' : 'pending'
        : Math.abs(offset) <= .055 ? 'hit' : offset < 0 ? 'early' : 'late';
      return [result, active];
    });
    while (beats.children.length > meter) beats.lastElementChild.remove();
    while (beats.children.length < meter) beats.append(document.createElement('li'));
    cells.forEach(([result, active], slot) => {
      const item = beats.children[slot];
      const [symbol, description] = results[result] ?? [String(slot + 1), ''];
      item.dataset.result = result;
      item.classList.toggle('is-current', active);
      if (item.textContent !== symbol) item.textContent = symbol;
      item.setAttribute('aria-label', description ? `Batida ${slot + 1}, ${description}` : `Batida ${slot + 1}`);
    });
    for (const beat of hits.keys()) if (beat < barStart) hits.delete(beat);
  }

  function tick() {
    const now = audio.currentTime;
    const { start, period } = clock;
    clock.next = Math.max(clock.next, Math.ceil((now - .015 - start) / period));
    while (start + clock.next * period <= now + .08) {
      const time = Math.max(now, start + clock.next * period);
      const beat = clock.next % meter;
      const tone = playMetronomeClick(time, beat === 0 || (meter === 6 && beat === 3));
      if (tone) {
        clicks.add(tone);
        tone.onended = () => clicks.delete(tone);
      }
      clock.next++;
    }
    redraw(now);
  }

  function stop() {
    generation++;
    clearInterval(clock?.timer);
    clock = null;
    for (const tone of clicks) tone.stop();
    clicks.clear();
    hits.clear();
    lastAttackId = null;
    toggle.textContent = 'Iniciar';
    redraw();
  }

  function startClock() {
    const period = 60 / Number(range.value);
    clock = { start: audio.currentTime + .08, period, next: 0, window: Math.min(.18, period * .49) };
    clock.timer = setInterval(tick, 25);
    toggle.textContent = 'Parar';
    tick();
  }

  function restartClock() {
    if (!clock) return redraw();
    stop();
    startClock();
  }

  function setTempo(value) {
    range.value = value;
    readout.value = range.value;
    steps[0].disabled = range.value === range.min;
    steps[1].disabled = range.value === range.max;
    restartClock();
  }

  range.addEventListener('input', () => setTempo(range.value));
  for (const step of steps) {
    step.addEventListener('click', () => setTempo(Number(range.value) + Number(step.dataset.tempoStep)));
  }
  for (const button of meters) {
    button.addEventListener('click', () => {
      meter = Number(button.dataset.meter);
      for (const option of meters) option.setAttribute('aria-pressed', String(option === button));
      restartClock();
    });
  }
  toggle.addEventListener('click', async () => {
    if (clock) return stop();
    const request = ++generation;
    try {
      const Audio = window.AudioContext ?? window.webkitAudioContext;
      audio ??= new Audio();
      await audio.resume();
      if (request === generation && !panel.hidden && !clock) startClock();
    } catch (error) {
      console.error('Falha ao iniciar o metrônomo', error);
    }
  });
  training.addEventListener('click', async () => {
    inputHint.hidden = true;
    if (input || inputPending) return stopInput();
    const request = ++changingInput;
    training.setAttribute('aria-busy', 'true');
    await startInput();
    if (request !== changingInput) return;
    training.removeAttribute('aria-busy');
    if (!input) {
      inputHint.hidden = false;
      return;
    }
    setMicrophone(true);
    restartClock();
  });
  redraw();

  return {
    enter() {
      if (welcomeSeen) return;
      try { if (localStorage.getItem(welcomeKey) === 'seen') return; } catch {}
      showWelcome();
    },
    leave() {
      if (listening || training.hasAttribute('aria-busy')) stopInput();
      welcome.close();
      inputHint.hidden = true;
      stop();
    },
    inputStopped() {
      changingInput++;
      training.removeAttribute('aria-busy');
      if (!listening) return;
      setMicrophone(false);
      hits.clear();
      redraw(audio?.currentTime);
    },
    sample(sample) {
      if (!clock || !listening || (!sample.onset && !sample.noiseAttack)) return;
      if (sample.attackId === lastAttackId) return;
      lastAttackId = sample.attackId;
      const at = Number.isFinite(sample.attackTime) ? sample.attackTime : sample.time;
      const elapsed = at - Number(document.getElementById('input-delay').value) / 1000 - clock.start;
      const beat = Math.round(elapsed / clock.period);
      const offset = elapsed - beat * clock.period;
      if (beat < 0 || Math.abs(offset) > clock.window || hits.has(beat)) return;
      hits.set(beat, offset);
    },
  };
})();
