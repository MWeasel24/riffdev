'use strict';

let learnReturnHash = '#aprender';
let learnModules = [];
let learnCatalogPromise;
let learnRoute = 0;
let learnLoadError = '';

const learnStorageKey = 'riff:aprender:v4';
const learnProgress = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(learnStorageKey));
    if (saved && Array.isArray(saved.done)) return saved;
    return {done:[],resume:null};
  } catch { return { done: [], resume: null }; }
})();

function learnText(value) {
  return String(value ?? '').replace(/[&<>"']/g, character =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function setLearnCopy(element, text, emphasisColor) {
  element.replaceChildren(...(text ?? '').split('**').map((part, index) => {
    if (index % 2 === 0) return part;
    const emphasis = document.createElement('strong');
    emphasis.textContent = part;
    const color = emphasisColor?.(part);
    if (color) emphasis.style.setProperty('--lesson-keyword', color);
    return emphasis;
  }));
}

function learnIds(items, label) {
  if (!Array.isArray(items)) throw new Error(label + ' deve ser uma lista.');
  const ids = new Set();
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !/^[a-z0-9-]+$/.test(item.id) || ids.has(item.id)) {
      throw new Error(label + ' tem um ID inválido ou repetido.');
    }
    ids.add(item.id);
  }
  return items;
}

async function learnJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Falha ao carregar ' + url.pathname + '.');
  return response.json();
}

function learnAsset(base, relative) {
  const url = new URL(relative, base);
  const directory = new URL('.', base);
  if (url.origin !== directory.origin || !url.pathname.startsWith(directory.pathname)) {
    throw new Error('O arquivo deve ficar dentro da pasta do módulo.');
  }
  return url;
}

function loadLearnCatalog() {
  if (learnCatalogPromise) return learnCatalogPromise;
  const url = new URL('conteudo/catalogo.json', location.href);
  learnCatalogPromise = (async () => {
    const catalog = await learnJSON(url);
    learnModules = await Promise.all(learnIds(catalog.modulos, 'Módulos').map(async module => {
      const source = module.arquivo ? learnAsset(url, module.arquivo) : null;
      let lessons = [];
      if (source) {
        const data = await learnJSON(source);
        lessons = learnIds(data.aulas, 'Aulas').map(lesson => {
          const stages = learnIds(lesson.etapas ?? [], 'Etapas');
          for (const item of [lesson, ...stages]) {
            if (item.imagem) item.previewImage = learnAsset(source, item.imagem).href;
            if (item.capa) item.cover = learnAsset(source, item.capa).href;
          }
          const steps = stages.flatMap(stage => {
            const parts = stage.partes ? learnIds(stage.partes, 'Partes') : [stage];
            return parts.map(part => ({
              ...stage, ...part, stageId: stage.id, stageTitle: stage.titulo,
              id: part === stage ? stage.id : stage.id + '/' + part.id
            }));
          });
          return { ...lesson, stages, steps, available: !lesson.emBreve && steps.length > 0,
            key: module.id + '/' + lesson.id, source };
        });
      }
      return { ...module, lessons, slug: module.id, name: module.titulo, level: module.dificuldade, summary: module.descricao };
    }));
  })().catch(error => { learnCatalogPromise = null; throw error; });
  return learnCatalogPromise;
}

function learnPlayerLink(lesson, step = lesson.steps[0]?.id) {
  return '#aula/' + lesson.key + '/' + (step ?? '');
}

function learnStepIndex(lesson, id) {
  return Math.max(0, lesson.steps.findIndex(step => step.id === id || step.stageId === id));
}

async function loadLearnLesson(moduleId, lessonId) {
  await loadLearnCatalog();
  const module = learnModules.find(item => item.id === moduleId);
  const lesson = module?.lessons.find(item => item.id === lessonId && item.available);
  if (!lesson) throw new Error('Aula indisponível.');
  if (lesson.interface === 'introducao') return { lesson, module };
  const screens = await Promise.all(lesson.steps.map(async step => {
    const mode = { 'nota-por-nota': 'wait', 'corrido': 'continuous' }[step.modo];
    if ((step.modo || step.tab || step.tabModelo || step.compassos) && !mode) throw new Error('Modo inválido em ' + step.id + '.');
    const demo = step.demonstracao;
    const validNote = (string, fret) => Number.isInteger(string) && string >= 1 && string <= 6 &&
      Number.isInteger(fret) && fret >= 0 && fret <= 36;
    if (demo && !validNote(demo.corda, demo.casa)) throw new Error('Demonstração inválida em ' + step.id + '.');
    let chart;
    if (step.tabModelo === 'cordas-soltas') {
      chart = readingLessonChart(true, Boolean(step.exercicio));
    } else if (step.tab) {
      const url = learnAsset(lesson.source, step.tab);
      const response = await fetch(url);
      if (!response.ok) throw new Error('Não foi possível carregar a tab de ' + step.id + '.');
      chart = importGuitarPro(new Uint8Array(await response.arrayBuffer()), url.pathname.split('/').at(-1));
    } else {
      const bpm = step.bpm ?? 60;
      if (!Number.isFinite(bpm) || bpm <= 0) throw new Error('BPM inválido em ' + step.id + '.');
      const bars = step.compassos?.map(bar => ({ notes: bar.map(([beat, string, fret, length]) => {
        if (!Number.isFinite(beat) || beat < 0 || beat >= 4 || !validNote(string, fret) ||
            (length !== undefined && (!Number.isFinite(length) || length <= 0))) {
          throw new Error('Nota inválida em ' + step.id + '.');
        }
        return note(beat, string - 1, fret, '', length === undefined ? {} : { length });
      }).sort((a, b) => a.beat - b.beat || a.string - b.string) })) ??
        [{ notes: demo ? [note(0, demo.corda - 1, demo.casa)] : [] }];
      if (mode && !step.compassos) throw new Error('Informe uma tab ou compassos em ' + step.id + '.');
      chart = { bpm, tracks: [{ name: 'Guitarra', tuning: standard, midi: standardMidi, bars }] };
    }
    const events = chart.tracks[0]?.bars.flatMap((bar, index) => bar.notes.map(event => ({ ...event, time: index * 4 + event.beat }))) ?? [];
    if (mode && !events.length) throw new Error('O exercício ' + step.id + ' está sem notas.');
    if (mode === 'wait' && (events.some(event => !Number.isInteger(event.fret) || event.continuation) ||
        new Set(events.map(event => event.time)).size !== events.length)) {
      throw new Error('O modo nota por nota exige notas isoladas em ' + step.id + '.');
    }
    return {
      ...step, chart: { ...chart, title: lesson.tituloNoPlayer ?? lesson.titulo },
      mode, text: step.texto ?? step.titulo ?? '', fret: demo?.casa ?? (mode ? 0 : undefined),
      string: demo ? demo.corda - 1 : undefined,
      image: step.imagem ? learnAsset(lesson.source, step.imagem).href : null
    };
  }));
  return { lesson, module, screens };
}

let freePracticePromise;

function loadFreePractice() {
  if (freePracticePromise) return freePracticePromise;
  freePracticePromise = loadLearnCatalog().then(async () => {
    const lessons = learnModules.flatMap(module => module.lessons.filter(lesson => lesson.available)
      .map(lesson => ({module,lesson})));
    const screens = [];
    for (const {module,lesson} of lessons) {
      const reading = lesson.steps.find(step => step.id === 'notas-na-tablatura/cordas-soltas');
      if (reading) screens.push({
        chart: readingTabChart(), stageTitle: reading.stageTitle, text: reading.texto.replaceAll('**', ''), mode: 'continuous', fret: 0
      });
      if (lesson.interface === 'introducao') continue;
      const content = await loadLearnLesson(module.id,lesson.id);
      for (const stage of content.screens.filter(screen => screen.mode && !screen.exercicio)) {
        screens.push({...stage,mode:'continuous',dicaMs:undefined,contagem:undefined,
          text:stage.contagem ? 'Toque a Mi grave solta uma vez por batida.' :
            stage.mode === 'wait' ? 'Toque as cordas soltas indicadas na tablatura.' : stage.text});
      }
    }
    try {
      const response = await fetch('conteudo/ritmo.gp');
      if (!response.ok) throw new Error('Arquivo Ritmo indisponível.');
      const chart = importGuitarPro(new Uint8Array(await response.arrayBuffer()), 'ritmo.gp');
      chart.title = 'Ritmo';
      screens.push({chart, stageTitle:'Ritmo', text:'', mode:'continuous', fret:0});
    } catch (error) {
      console.warn('Não foi possível carregar a tablatura Ritmo.', error);
    }
    return {free:true,lesson:{key:'pratica-livre',interface:'pratica-guiada'},screens,initial:0};
  }).catch(error => { freePracticePromise = null; throw error; });
  return freePracticePromise;
}

function learnExerciseDone(lesson, exercise) {
  return learnProgress.exercises?.includes(lesson.key + '/' + exercise) ?? false;
}

function completeLearnExercise(lesson, exercise) {
  if (learnExerciseDone(lesson, exercise)) return;
  (learnProgress.exercises ??= []).push(lesson.key + '/' + exercise);
  saveLearnProgress();
}

function resetLearnExercise(lessonKey, exerciseKey) {
  if (!learnProgress.exercises?.includes(exerciseKey)) return;
  learnProgress.exercises = learnProgress.exercises.filter(key => key !== exerciseKey);
  learnProgress.done = learnProgress.done.filter(key => key !== lessonKey);
  saveLearnProgress();
}

function learnStageExercises(lesson, stageId) {
  return lesson.steps.filter(step => step.stageId === stageId && step.exercicio);
}

function learnStageDone(lesson, stageId) {
  const exercises = learnStageExercises(lesson, stageId);
  if (exercises.length) return exercises.every(step => learnExerciseDone(lesson, step.exercicio));
  return Boolean(learnProgress.stages?.includes(lesson.key + '/' + stageId)) ||
    (learnProgress.done.includes(lesson.key) && !lesson.steps.some(step => step.exercicio));
}

function completeLearnStage(lesson, stageId) {
  if (learnStageExercises(lesson, stageId).length || learnStageDone(lesson, stageId)) return;
  (learnProgress.stages ??= []).push(lesson.key + '/' + stageId);
  saveLearnProgress();
}

function learnRequiredStagesDone(lesson) {
  return lesson.stages.filter(stage => !stage.emBreve).every(stage => learnStageDone(lesson, stage.id));
}

function learnDone(lesson) {
  return learnProgress.done.includes(lesson.key) && learnRequiredStagesDone(lesson);
}
function learnResume(lesson) {
  if (learnDone(lesson) || learnProgress.resume?.key !== lesson.key) return null;
  const step = learnProgress.resume.step;
  const migrated = lesson.steps.find(item => item.id === step || item.id.endsWith('/' + step));
  return migrated?.id ?? lesson.steps[0]?.id ?? null;
}
let learnCatalogScroll = 0;
let learnCatalogDirty = true;
let learnModuleScroll = null;

function saveLearnProgress() {
  learnCatalogDirty = true;
  try { localStorage.setItem(learnStorageKey, JSON.stringify(learnProgress)); } catch {}
}

function rememberLearnLesson(screen) {
  if (!aula.content || learnDone(aula.content.lesson)) return;
  learnProgress.resume = { key: aula.content.lesson.key, step: aula.content.screens[screen].id };
  saveLearnProgress();
}

function completeLearnLesson(lesson = aula.content.lesson) {
  if (!learnRequiredStagesDone(lesson)) return;
  const key = lesson.key;
  if (!learnProgress.done.includes(key)) learnProgress.done.push(key);
  learnProgress.resume = null;
  saveLearnProgress();
}

const learnRowChevron = direction => `<svg class="learn-row-chevron ${direction}" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function learnBars(fills, label, overall = false) {
  return `<div class="learn-bars${overall ? ' overall' : ''}" role="img" aria-label="${label}">${fills.map((fill, index) =>
    `<span><i style="${overall ? `--fill:${fill}%;--offset:${100 * index / Math.max(1, fills.length - 1)}%;--gradient-width:${fills.length * 100}%` : `width:${fill}%`}"></i></span>`).join('')}</div>`;
}

function learnModuleBars(lessons) {
  const fills = lessons.map(lesson => learnDone(lesson) ? 100 : 0);
  return learnBars(fills, `${lessons.filter(learnDone).length} de ${lessons.length} aulas concluídas`);
}

function learnBadge(icon, text) {
  return `<span class="learn-badge"><span aria-hidden="true">${icon}</span> ${text}</span>`;
}

function renderLearnCatalog() {
  const availableLessons = learnModules.flatMap(module => module.lessons.filter(lesson => lesson.available));
  const completed = availableLessons.filter(learnDone).length;
  const total = availableLessons.length;
  const percent = total ? Math.round(completed * 100 / total) : 0;
  const fills = learnModules.map(module => {
    const lessons = module.lessons.filter(lesson => lesson.available);
    return lessons.length ? lessons.filter(learnDone).length * 100 / lessons.length : 0;
  });
  return `<section class="learn-progress">
    <h1>Aprender</h1>
    ${learnLoadError ? '<p role="alert">' + learnText(learnLoadError) + '</p>' : ''}
    <details class="learn-progress-panel" open>
      <summary><span class="when-closed">PROGRESSO TOTAL&nbsp; (${completed}/${total})</span><span class="when-open">PROGRESSO TOTAL - SUA JORNADA ATÉ AQUI</span>${learnRowChevron('down')}</summary>
      <div class="learn-progress-expanded">
        <div class="learn-totals"><strong>${percent}%</strong><div><small>Aulas concluídas</small><b>${completed}/${total}</b></div></div>
        ${learnBars(fills, `${percent}% das aulas disponíveis concluídas.`, true)}
      </div>
    </details>
  </section>
  <section class="learn-catalog">
    <h2>MÓDULOS</h2>
    <div class="learn-grid">${learnModules.map((module, index) => {
      const lessons = module.lessons.filter(lesson => lesson.available);
      const totalMinutes = lessons.reduce((total, lesson) => total + (Number(lesson.minutos) || 0), 0);
      const done = lessons.filter(learnDone).length;
      const resume = lessons.find(learnResume);
      const status = !lessons.length ? 'Em breve' : done === lessons.length ? '<b>✓</b>Concluído' : resume || done ? '<i></i>Em andamento' : 'A fazer';
      const tone = { 'Iniciante': 1, 'Intermediário': 2, 'Avançado': 3, 'Expert': 4 }[module.level] ?? 1;
      return `<article class="learn-card tone-${tone}" style="--order:${index}">
        <div class="learn-card-heading">
          <h3><span>${index + 1}</span><a href="#aprender/${module.slug}">${learnText(module.name)}</a></h3>
          <div class="learn-status">${status}</div>
        </div>
        <div class="learn-badges"><span class="learn-badge difficulty">${learnText(module.level)}</span>${lessons.length ? learnBadge('📚', lessons.length + (lessons.length === 1 ? ' aula disponível' : ' aulas disponíveis')) : ''}${totalMinutes ? learnBadge('⏱️', totalMinutes + ' min') : ''}</div>
        <p>${learnText(module.summary)}</p>
        ${lessons.length ? `<div>Aulas – ${done}/${lessons.length}</div>${learnModuleBars(lessons)}` : ''}
        <div class="learn-actions">${resume
          ? `<a class="learn-button primary" href="${learnPlayerLink(resume, learnResume(resume))}" data-learn-player>Continuar · ${learnText(resume.titulo)} <span>→</span></a>`
          : `<a class="learn-button" href="#aprender/${module.slug}">Abrir Módulo</a>`}</div>
      </article>`;
    }).join('')}</div>
  </section>`;
}

function renderLearnOutline(module) {
  const root = '#aprender/' + module.slug;
  return `<nav class="learn-outline" aria-label="Aulas do módulo">${module.lessons.map((lesson, index) => {
    const done = learnDone(lesson);
    const row = `<b>${index + 1}</b><span>${learnText(lesson.titulo)}</span>${done ? '<i class="learn-check" aria-label="Concluída">✓</i>' : ''}`;
    const href = root + '/' + lesson.id;
    if (!lesson.stages.length) {
      const player = lesson.available ? ` data-compact-player="${learnPlayerLink(lesson, learnResume(lesson) ?? lesson.steps[0]?.id)}"` : '';
      return `<a class="learn-row${done ? ' done' : ''}" data-lesson-index="${index}" href="${href}"${player}>${row}${learnRowChevron('right')}</a>`;
    }
    return `<details class="learn-group" data-lesson-index="${index}">
      <summary class="learn-row" data-lesson="${href}/${lesson.stages[0].id}">${row}${learnRowChevron('down')}</summary>
      <div class="learn-stages">${lesson.stages.map((stage, step) => {
        const exercises = learnStageExercises(lesson, stage.id);
        const completed = learnStageDone(lesson, stage.id);
        const entry = lesson.steps.find(item => item.stageId === stage.id);
        const player = lesson.available && entry ? ` data-compact-player="${learnPlayerLink(lesson, entry.id)}"` : '';
        return `<a href="${href}/${stage.id}" data-stage="${step}"${player}>
          <i class="learn-dot"></i><span>${index + 1}.${step + 1}</span><span>${learnText(stage.titulo)}</span>
          ${completed ? '<i class="learn-check" aria-label="Etapa concluída" title="Etapa concluída">✓</i>' :
            exercises.length ? '<small class="learn-exercise-pending">Etapa pendente</small>' : ''}
        </a>`;
      }).join('')}</div>
    </details>`;
  }).join('')}</nav>`;
}

function renderLearnModule(module, index) {
  const lessons = module.lessons.filter(lesson => lesson.available);
  const heading = `<header class="learn-module-heading">
    <a href="#aprender">←&nbsp; Voltar para Módulos</a>
    <h1>Módulo ${index + 1} – ${learnText(module.name)}</h1>
    ${lessons.length ? `<p>Progresso: ${lessons.filter(learnDone).length}/${lessons.length}</p>${learnModuleBars(lessons)}` : ''}
  </header>`;
  if (!module.lessons.length) return `${heading}<section class="learn-unavailable"><h2>Aulas em breve</h2><p>${learnText(module.summary)}</p></section>`;
  return `${heading}<div class="learn-layout lesson-detail">
    ${renderLearnOutline(module)}<article class="learn-lesson" aria-labelledby="learn-selection-title"></article></div>`;
}

function showLearnSelection(moduleContent, module, path) {
  const lessonIndex = Math.max(0, module.lessons.findIndex(lesson => lesson.id === path[2]));
  const lesson = module.lessons[lessonIndex];
  const stageIndex = Math.max(0, lesson.stages.findIndex(stage => stage.id === path[3]));
  const stage = path[3] || !lesson.available ? lesson.stages[stageIndex] ?? lesson : lesson;
  const resume = stage === lesson ? learnResume(lesson) : null;
  const selectedStep = stage === lesson ? lesson.steps[0] : lesson.steps.find(step => step.stageId === stage.id);
  const exercise = stage === lesson ? null : learnStageExercises(lesson, stage.id)[0];
  const canRestart = exercise?.exercicio && learnExerciseDone(lesson, exercise.exercicio);
  const detail = moduleContent.querySelector('.learn-lesson');
  const selection = lessonIndex + '/' + (stage === lesson ? 'aula' : stageIndex);
  if (detail.dataset.selection === selection) return;
  detail.dataset.selection = selection;
  moduleContent.querySelectorAll('[data-lesson-index]').forEach(row => {
    const active = Number(row.dataset.lessonIndex) === lessonIndex;
    const label = row.matches('details') ? row.querySelector('summary') : row;
    label.classList.toggle('active', active);
    if (row.matches('details')) row.open = active;
    else if (active) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
    row.querySelectorAll('[data-stage]').forEach(link => {
      if (active && stage !== lesson && Number(link.dataset.stage) === stageIndex) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    });
  });
  detail.innerHTML = `<div class="learn-stage-enter">
      <div class="learn-lesson-heading">
        <h2 id="learn-selection-title">Aula ${lessonIndex + 1} – ${stage !== lesson ? 'Etapa ' + (stageIndex + 1) + ' de ' + lesson.stages.length : learnText(lesson.titulo)}</h2>
        ${lesson.minutos ? learnBadge('⏱️', Number(lesson.minutos) + ' min') : ''}
      </div>
      <p class="learn-lesson-summary">${learnText(stage.descricao ?? stage.texto ?? stage.titulo)}</p>
      <figure class="learn-lesson-cover">
        <img src="${learnText(stage.cover ?? lesson.cover ?? stage.previewImage ?? 'assets/aula-braco.webp')}"
          alt="${learnText(stage.capaAlt ?? lesson.capaAlt ?? stage.imagemAlt ?? 'Braço da guitarra com seis cordas')}">
      </figure>
      <div class="learn-actions">${!lesson.available ? '<span class="learn-preview-status">Prévia · Aula em breve</span>' :
        `${exercise ? `<a class="learn-button" href="${learnPlayerLink(lesson, exercise.id)}" data-learn-player${canRestart ?
          ` data-restart-lesson="${learnText(lesson.key)}" data-restart-exercise="${learnText(lesson.key + '/' + exercise.exercicio)}"` : ''}>
          ${canRestart ? 'Refazer exercício' : 'Ir para o exercício'} <span>→</span></a>` : ''}
        <a class="learn-button primary" href="${learnPlayerLink(lesson, resume ?? selectedStep?.id)}" data-learn-player>${resume ? 'Continuar aula' : stage === lesson ? 'Assistir à aula' : 'Abrir etapa'} <span>→</span></a>`}
      </div></div>`;
}

async function renderLearnPage(hash) {
  const request = ++learnRoute;
  try { await loadLearnCatalog(); }
  catch (error) {
    if (request === learnRoute && location.hash === hash) {
      $('learn-content').hidden = false;
      $('learn-module-content').hidden = true;
      $('learn-content').innerHTML = '<p class="learn-progress" role="status">' + learnText(error.message) + ' Abra o RIFF em localhost para carregar as aulas.</p>';
      learnCatalogDirty = true;
    }
    return;
  }
  if (request !== learnRoute || location.hash !== hash) return;
  const path = hash.slice(1).split('/');
  const index = learnModules.findIndex(module => module.slug === path[1]);
  const content = document.getElementById('learn-content');
  const moduleContent = document.getElementById('learn-module-content');
  const leavingCatalog = !content.hidden && index >= 0;
  const returningCatalog = content.hidden && index < 0;
  if (leavingCatalog) learnCatalogScroll = window.scrollY;
  if (index < 0 && (!content.firstElementChild || learnCatalogDirty)) {
    const open = content.querySelector('.learn-progress-panel')?.open ?? true;
    content.innerHTML = renderLearnCatalog();
    content.querySelector('.learn-progress-panel').open = open;
    learnCatalogDirty = false;
  }
  content.hidden = index >= 0;
  moduleContent.hidden = index < 0;
  if (index >= 0) {
    const moduleState = JSON.stringify([index, learnProgress.done, learnProgress.resume, learnProgress.exercises, learnProgress.stages]);
    const newModule = leavingCatalog || moduleContent.dataset.module !== moduleState;
    if (newModule) {
      moduleContent.innerHTML = renderLearnModule(learnModules[index], index);
      moduleContent.dataset.module = moduleState;
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (learnModules[index].lessons.length) showLearnSelection(moduleContent, learnModules[index], path);
    if (learnModuleScroll !== null && hash === learnReturnHash) {
      window.scrollTo({ top: learnModuleScroll, behavior: 'instant' });
      learnModuleScroll = null;
    }
  } else if (returningCatalog) {
    window.scrollTo({ top: learnCatalogScroll, behavior: 'instant' });
  }
}

document.getElementById('aprender').addEventListener('click', event => {
  const expanded = event.target.closest('.learn-progress-expanded');
  if (expanded && !window.getSelection()?.toString()) {
    const panel = expanded.closest('details');
    panel.open = false;
    panel.querySelector('summary').focus({ preventScroll: true });
  }
  const row = event.target.closest('summary[data-lesson]');
  if (row && window.riffCompactLayout.matches) return;
  if (row && !row.classList.contains('active') && !row.parentElement.open) {
    event.preventDefault();
    location.hash = row.dataset.lesson;
  }
  const direct = window.riffCompactLayout.matches ? event.target.closest('[data-compact-player]') : null;
  const playerLink = direct ?? event.target.closest('[data-learn-player]');
  if (playerLink && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    if (playerLink.dataset.restartExercise) {
      resetLearnExercise(playerLink.dataset.restartLesson, playerLink.dataset.restartExercise);
    }
    const inModule = location.hash.startsWith('#aprender/');
    learnReturnHash = inModule ? location.hash : '#aprender';
    learnModuleScroll = inModule ? window.scrollY : null;
    if (direct) {
      event.preventDefault();
      location.hash = direct.dataset.compactPlayer;
    }
  }
});

const techniqueGuide = [
  ['sustain', 'Ligadura de duração', 'As casas entre parênteses continuam soando. Deixe as notas sustentarem sem palhetar de novo.'],
  ['vibrato', 'Vibrato', 'Oscile a corda com movimentos pequenos e regulares enquanto a nota soa.'],
  ['hammer', 'Hammer-on', 'Toque a primeira nota e pressione a casa mais alta com outro dedo para fazê-la soar sem outra palhetada.'],
  ['pull', 'Pull-off', 'Mantenha a casa mais baixa pressionada. Depois de tocar a nota mais alta, puxe levemente a corda ao soltar o dedo.'],
  ['tapping', 'Tapping', 'Bata na casa indicada com um dedo da mão da palheta. Combine o ataque com os ligados indicados na tab.'],
  ['slide', 'Slide', 'Toque a nota e deslize o dedo até a casa indicada, mantendo a pressão sobre a corda.'],
  ['bend_release', 'Bend e release', 'Estique a corda até atingir a altura indicada e volte à altura original enquanto a nota ainda soa.'],
  ['pre_bend', 'Pre-bend', 'Estique a corda até a altura indicada antes de palhetar.'],
  ['mute', 'Notas abafadas', 'Encoste os dedos nas cordas sem pressionar até os trastes. Palhete para gerar um som percussivo.'],
  ['palm_mute', 'Palm muting', 'Apoie de leve a lateral da mão da palheta perto da ponte. Mantenha o abafamento até o fim da linha de P.M.'],
  ['harmonic', 'Harmônico natural', 'Toque de leve sobre o traste indicado e palhete. Solte o dedo sem pressionar a corda contra o braço.'],
  ['p_harmonic', 'Pinch harmonic', 'Logo depois de palhetar, encoste de leve a lateral do polegar na mesma corda para destacar um harmônico agudo.'],
  ['tremolo', 'Tremolo picking', 'Alterne palhetadas para cima e para baixo rapidamente na mesma nota.'],
  ['whammy', 'Alavanca', 'Siga a direção da linha e o intervalo indicado. No exemplo, a altura desce dois semitons e volta à nota original.']
];

function renderTechniqueGuide() {
  const cards = $('guide-cards');
  if (cards.childElementCount) return;
  for (const [file, title, copy] of techniqueGuide) {
    const card = node('article', 'learn-card');
    const example = node('img');
    example.src = 'assets/tecnicas/' + file + '.png';
    example.alt = 'Exemplo de ' + title + ' na tablatura do RIFF.';
    example.loading = 'lazy';
    card.append(node('h2', '', title), example, node('p', '', copy));
    cards.append(card);
  }
}

const toolsMenu = document.getElementById('tools-menu');
const siteMenuToggle = document.getElementById('riff-menu-toggle');
const siteMenu = document.getElementById('riff-menu');
function setSiteMenu(open) {
  siteMenuToggle.setAttribute('aria-expanded', String(open));
  if (!open) toolsMenu.open = false;
}
siteMenuToggle.onclick = () => setSiteMenu(siteMenuToggle.getAttribute('aria-expanded') === 'false');
window.riffCompactLayout.addEventListener('change', () => setSiteMenu(false));
window.addEventListener('hashchange', () => {
  if (window.riffCompactLayout.matches) setSiteMenu(false);
});
siteMenu.addEventListener('click', event => {
  if (window.riffCompactLayout.matches && event.target.closest('a')) setSiteMenu(false);
});
document.addEventListener('pointerdown', event => {
  if (!siteMenu.contains(event.target) && !siteMenuToggle.contains(event.target) &&
      siteMenuToggle.getAttribute('aria-expanded') === 'true') setSiteMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || siteMenuToggle.getAttribute('aria-expanded') !== 'true') return;
  if (toolsMenu.open) return;
  setSiteMenu(false);
  siteMenuToggle.focus();
});
const toolsSummary = toolsMenu.querySelector('summary');
toolsSummary.insertAdjacentHTML('beforeend', learnRowChevron('down'));
toolsMenu.addEventListener('click', event => {
  if (event.target.closest('a')) toolsMenu.open = false;
});
toolsMenu.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !toolsMenu.open) return;
  if (window.riffCompactLayout.matches) event.stopPropagation();
  toolsMenu.open = false;
  toolsSummary.focus();
});
document.addEventListener('pointerdown', event => {
  if (!toolsMenu.contains(event.target)) toolsMenu.open = false;
});
