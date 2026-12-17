import { EXERCISES, EXERCISE_BY_ID, MUSCLES } from './seed.js';
import * as db from './db.js';
import {
  DAYS, DAY_LABEL, emptyWeek, dayKey, uid, lastTime, records, allSets, newSession, finishSession,
  pendingCount, doneCount, weekWithoutRoutine, round, validateBackup,
} from './logic.js';

const state = { routines: [], sessions: [], week: emptyWeek(), progressTab: 'history', exFilter: { q: '', muscle: '' } };
const $view = document.getElementById('view');
const $tabs = document.getElementById('tabs');
const $sheet = document.getElementById('sheet');

// ---------- utilidades ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => String(round(Number(n) || 0)).replace('.', ',');
const parseNum = (s) => { const n = parseFloat(String(s).replace(',', '.')); return isNaN(n) ? 0 : n; };
const fmtDate = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(iso).toLocaleDateString('es-AR', opts);
const fmtDuration = (a, b) => {
  const m = Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};
const active = () => state.sessions.find(s => !s.endedAt) || null;
const routineById = (id) => state.routines.find(r => r.id === id);
const sortedRoutines = () => [...state.routines].sort((a, b) => a.name.localeCompare(b.name, 'es'));

function weightLabel(e) {
  if (e.logType === 'bodyweight') return 'lastre kg';
  if (e.equipment === 'Mancuernas') return 'kg c/ mancuerna';
  return 'kg';
}
const repsLabel = (e) => e.unilateral ? 'reps por lado' : 'reps';
function fmtSet(e, s) {
  if (e.logType === 'bodyweight') return Number(s.weight) > 0 ? `+${num(s.weight)} kg × ${s.reps}` : `PC × ${s.reps}`;
  return `${num(s.weight)} kg × ${s.reps}`;
}
const fmtSets = (e, sets) => sets.map(s => fmtSet(e, s)).join(' · ');

const saveTimers = new Map();
function saveSession(s, delay = 0) {
  clearTimeout(saveTimers.get(s.id));
  if (!delay) { saveTimers.delete(s.id); return db.put('sessions', s); }
  saveTimers.set(s.id, setTimeout(() => { saveTimers.delete(s.id); db.put('sessions', s); }, delay));
}
function flushSaves() {
  for (const [id, t] of saveTimers) { clearTimeout(t); const s = state.sessions.find(x => x.id === id); if (s) db.put('sessions', s); }
  saveTimers.clear();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSaves(); });
window.addEventListener('pagehide', flushSaves);

function toast(msg) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

// ---------- router ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, id] = h.split('/');
  return { name: name || 'train', id };
}
const go = (path) => { location.hash = '#/' + path; };
window.addEventListener('hashchange', render);

let timer = null;
function render() {
  closeSheet();
  clearInterval(timer);
  const r = route();
  const views = { train, week, routines, routine, exercises, progress, history, backup, session };
  const fn = views[r.name] || train;
  const tab = { train: 'train', week: 'train', routines: 'train', routine: 'train', backup: 'train', exercises: 'exercises', progress: 'progress', history: 'progress' }[r.name] || 'train';
  const fullscreen = r.name === 'session';
  document.body.classList.toggle('fullscreen', fullscreen);
  $tabs.querySelectorAll('a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  $view.innerHTML = fn(r.id) || '';
  if (!keepScroll) window.scrollTo(0, 0);
  keepScroll = false;
  after.splice(0).forEach(f => f());
}
let keepScroll = false;
const after = [];
const rerender = () => { keepScroll = true; render(); };

const header = (title, back) => `
  <header class="bar">
    ${back ? `<a class="back" href="#/${back}">‹ Volver</a>` : ''}
    <h1>${esc(title)}</h1>
  </header>`;

// ---------- Entrenar ----------
function train() {
  const a = active();
  const today = dayKey();
  let main;
  if (a) {
    const total = a.exercises.reduce((n, x) => n + x.sets.length, 0);
    main = `
      <section class="card hero">
        <div class="eyebrow">Sesión en curso</div>
        <h2>${esc(a.routineName)}</h2>
        <p class="muted">Empezaste a las ${new Date(a.startedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} · ${doneCount(a)} de ${total} series</p>
        <a class="btn primary big" href="#/session">Continuar</a>
      </section>`;
  } else if (!state.routines.length) {
    main = `
      <section class="card hero">
        <h2>Empecemos</h2>
        <p class="muted">Primero armá una rutina con los ejercicios que hacés. Después asignala a los días de tu semana.</p>
        <button class="btn primary big" data-action="new-routine">Crear rutina</button>
      </section>`;
  } else {
    const r = routineById(state.week[today]);
    main = r ? `
      <section class="card hero">
        <div class="eyebrow">Hoy, ${DAY_LABEL[today].toLowerCase()}</div>
        <h2>${esc(r.name)}</h2>
        <p class="muted">${r.items.map(i => esc(EXERCISE_BY_ID[i.exerciseId]?.name)).join(' · ') || 'Sin ejercicios'}</p>
        <button class="btn primary big" data-action="start" data-id="${r.id}" ${r.items.length ? '' : 'disabled'}>Empezar</button>
        <button class="btn ghost" data-action="pick-routine">Hacer otra rutina</button>
      </section>` : `
      <section class="card hero">
        <div class="eyebrow">Hoy, ${DAY_LABEL[today].toLowerCase()}</div>
        <h2>Descanso</h2>
        <p class="muted">Hoy no tenés rutina asignada. Si querés recuperar un día, elegí cualquiera.</p>
        <button class="btn big" data-action="pick-routine">Elegir una rutina</button>
      </section>`;
  }
  const last = Number(localStorage.getItem('lastBackup') || 0);
  const needsBackup = state.sessions.some(s => s.endedAt) && Date.now() - last > 14 * 864e5;
  return `
    ${header('Entrenar')}
    ${main}
    ${needsBackup ? `<a class="card notice" href="#/backup">${last ? 'Hace más de dos semanas que no hacés' : 'Todavía no hiciste'} un respaldo de tus datos. Tocá para hacerlo.</a>` : ''}
    <nav class="list">
      <a href="#/week"><span>Mi semana</span><span class="chev">›</span></a>
      <a href="#/routines"><span>Mis rutinas</span><span class="chev">›</span></a>
      <a href="#/backup"><span>Respaldo de datos</span><span class="chev">›</span></a>
    </nav>`;
}

function pickRoutineSheet() {
  const list = sortedRoutines().filter(r => r.items.length);
  openSheet(`
    <h2>Elegir rutina</h2>
    ${list.length ? `<div class="list">${list.map(r => `
      <button data-action="start" data-id="${r.id}"><span>${esc(r.name)}<small>${r.items.length} ejercicios</small></span><span class="chev">›</span></button>`).join('')}</div>`
      : '<p class="muted">No tenés rutinas con ejercicios todavía.</p>'}
  `);
}

async function startRoutine(id) {
  if (active()) return go('session');
  const r = routineById(id);
  if (!r || !r.items.length) return;
  const s = newSession(r, EXERCISE_BY_ID, state.sessions);
  state.sessions.push(s);
  await saveSession(s);
  go('session');
}

// ---------- Sesión en curso (pantalla completa) ----------
function session() {
  const s = active();
  if (!s) { setTimeout(() => go('train')); return ''; }
  after.push(() => {
    const el = document.getElementById('elapsed');
    const tick = () => { if (el) el.textContent = fmtDuration(s.startedAt, new Date()); };
    tick(); timer = setInterval(tick, 15000);
  });
  return `
    <header class="session-bar">
      <a class="icon-btn" href="#/train" aria-label="Minimizar">⌄</a>
      <div class="session-title"><strong>${esc(s.routineName)}</strong><small id="elapsed"></small></div>
      <button class="btn primary small" data-action="finish">Terminar</button>
    </header>
    ${s.exercises.map((sx, i) => exerciseCard(s, sx, i)).join('')}
    <button class="btn ghost danger" data-action="discard-session">Descartar sesión</button>`;
}

function exerciseCard(s, sx, i) {
  const last = lastTime(state.sessions, sx.exerciseId, s.id);
  const wl = weightLabel(sx), rl = repsLabel(sx);
  return `
    <section class="card ex-card" id="ex-${i}">
      <button class="ex-name" data-action="ex-sheet" data-id="${sx.exerciseId}">
        <span>${esc(sx.name)}</span><span class="info">i</span>
      </button>
      <div class="target">Objetivo: ${sx.targetSets} × ${sx.repMin}${sx.repMax !== sx.repMin ? '–' + sx.repMax : ''} ${rl}</div>
      <div class="last">${last ? `<b>La última vez</b> (${fmtDate(last.date, { day: 'numeric', month: 'short' })}): ${fmtSets(sx, last.sets)}` : '<b>La última vez:</b> primera vez'}</div>
      <div class="set-head"><span>${wl}</span><span>${rl}</span><span></span></div>
      ${sx.sets.map((set, j) => setRow(i, j, set)).join('')}
      <div class="row-actions">
        <button class="btn small" data-action="add-set" data-ex="${i}">+ Serie</button>
        <button class="btn small ghost" data-action="remove-set" data-ex="${i}" ${sx.sets.length ? '' : 'disabled'}>− Serie</button>
      </div>
    </section>`;
}

function setRow(i, j, set) {
  return `
    <div class="set ${set.done ? 'done' : ''}" data-ex="${i}" data-set="${j}">
      <div class="stepper">
        <button data-action="step" data-field="weight" data-d="-2.5" aria-label="menos 2,5 kg">−</button>
        <input data-field="weight" inputmode="decimal" value="${num(set.weight)}" aria-label="kg">
        <button data-action="step" data-field="weight" data-d="2.5" aria-label="más 2,5 kg">+</button>
      </div>
      <div class="stepper">
        <button data-action="step" data-field="reps" data-d="-1" aria-label="menos 1 rep">−</button>
        <input data-field="reps" inputmode="numeric" pattern="[0-9]*" value="${set.reps}" aria-label="reps">
        <button data-action="step" data-field="reps" data-d="1" aria-label="más 1 rep">+</button>
      </div>
      <button class="check" data-action="toggle-set" aria-label="completar serie">${set.done ? '✓' : j + 1}</button>
    </div>`;
}

function setFromRow(row) {
  const s = active();
  const sx = s.exercises[Number(row.dataset.ex)];
  return { s, sx, set: sx.sets[Number(row.dataset.set)] };
}

function refreshCard(i) {
  const s = active();
  const el = document.getElementById('ex-' + i);
  if (el) el.outerHTML = exerciseCard(s, s.exercises[i], i);
}

async function finish() {
  const s = active();
  const pending = pendingCount(s);
  if (!doneCount(s)) {
    if (!confirm('No completaste ninguna serie. ¿Descartar la sesión?')) return;
    return discardSession(true);
  }
  if (pending && !confirm(`Tenés ${pending} ${pending === 1 ? 'serie' : 'series'} sin completar. Si terminás, se descartan.`)) return;
  flushSaves();
  const f = finishSession(s);
  state.sessions[state.sessions.indexOf(s)] = f;
  await saveSession(f);
  toast('¡Sesión guardada!');
  go('history/' + f.id);
}

async function discardSession(skipConfirm) {
  const s = active();
  if (!skipConfirm && !confirm('¿Descartar la sesión entera? No se guarda nada.')) return;
  clearTimeout(saveTimers.get(s.id)); saveTimers.delete(s.id);
  state.sessions = state.sessions.filter(x => x !== s);
  await db.del('sessions', s.id);
  go('train');
}

// ---------- Mi semana ----------
function week() {
  const today = dayKey();
  const opts = sortedRoutines();
  return `
    ${header('Mi semana', 'train')}
    <p class="muted pad">Cada día tiene una rutina o es descanso. Es una sugerencia: cualquier rutina se puede hacer cualquier día.</p>
    <div class="list">
      ${DAYS.map(d => `
        <label class="day ${d === today ? 'today' : ''}">
          <span>${DAY_LABEL[d]}</span>
          <select data-field="week" data-day="${d}">
            <option value="">Descanso</option>
            ${opts.map(r => `<option value="${r.id}" ${state.week[d] === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
          </select>
        </label>`).join('')}
    </div>
    ${opts.length ? '' : '<p class="muted pad">Todavía no tenés rutinas. <a href="#/routines">Crear una</a>.</p>'}`;
}

// ---------- Mis rutinas ----------
function routines() {
  const days = (id) => DAYS.filter(d => state.week[d] === id).map(d => DAY_LABEL[d].slice(0, 3)).join(', ');
  return `
    ${header('Mis rutinas', 'train')}
    <div class="list">
      ${sortedRoutines().map(r => `
        <a href="#/routine/${r.id}"><span>${esc(r.name)}<small>${r.items.length} ejercicios${days(r.id) ? ' · ' + days(r.id) : ''}</small></span><span class="chev">›</span></a>`).join('')}
    </div>
    <button class="btn primary big" data-action="new-routine">+ Nueva rutina</button>`;
}

async function newRoutine() {
  const r = { id: uid(), name: 'Nueva rutina', items: [] };
  state.routines.push(r);
  await db.put('routines', r);
  after.push(() => { const i = document.querySelector('[data-field="routine-name"]'); i?.focus(); i?.select(); });
  go('routine/' + r.id);
}

function routine(id) {
  const r = routineById(id);
  if (!r) { setTimeout(() => go('routines')); return ''; }
  after.push(() => setupDrag(r));
  return `
    ${header('Editar rutina', 'routines')}
    <label class="field"><span>Nombre</span><input data-field="routine-name" value="${esc(r.name)}" maxlength="40"></label>
    <div id="items">
      ${r.items.map((it, i) => {
        const e = EXERCISE_BY_ID[it.exerciseId];
        return `
        <section class="card item" data-index="${i}">
          <div class="item-top">
            <span class="handle" aria-label="Arrastrar para reordenar">≡</span>
            <button class="ex-name" data-action="ex-sheet" data-id="${it.exerciseId}"><span>${esc(e?.name)}</span><span class="info">i</span></button>
            <button class="icon-btn" data-action="remove-item" data-index="${i}" aria-label="Quitar">✕</button>
          </div>
          <div class="item-fields">
            <div class="mini"><span>Series</span>
              <div class="stepper sm">
                <button data-action="item-sets" data-index="${i}" data-d="-1">−</button>
                <output>${it.sets}</output>
                <button data-action="item-sets" data-index="${i}" data-d="1">+</button>
              </div>
            </div>
            <div class="mini"><span>Reps${e?.unilateral ? ' por lado' : ''}</span>
              <div class="range">
                <input data-field="repMin" data-index="${i}" inputmode="numeric" pattern="[0-9]*" value="${it.repMin}">
                <span>–</span>
                <input data-field="repMax" data-index="${i}" inputmode="numeric" pattern="[0-9]*" value="${it.repMax}">
              </div>
            </div>
          </div>
        </section>`;
      }).join('')}
    </div>
    ${r.items.length ? '' : '<p class="muted pad">Agregá los ejercicios de esta rutina.</p>'}
    <button class="btn primary big" data-action="add-item">+ Agregar ejercicio</button>
    <button class="btn ghost danger" data-action="delete-routine">Borrar rutina</button>`;
}

function saveRoutine(r) { return db.put('routines', r); }

function setupDrag(r) {
  const box = document.getElementById('items');
  if (!box) return;
  box.querySelectorAll('.handle').forEach(h => {
    h.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      const card = h.closest('.item');
      card.classList.add('dragging');
      const move = (e) => {
        if (e.pointerId !== ev.pointerId) return;
        e.preventDefault();
        const siblings = [...box.querySelectorAll('.item:not(.dragging)')];
        const next = siblings.find(s => { const b = s.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
        if (next) box.insertBefore(card, next); else box.appendChild(card);
      };
      const up = async () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        card.classList.remove('dragging');
        const order = [...box.querySelectorAll('.item')].map(c => Number(c.dataset.index));
        r.items = order.map(i => r.items[i]);
        await saveRoutine(r);
        rerender();
      };
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
  });
}

function addItemSheet(r) {
  const draw = (q = '') => {
    const ql = q.trim().toLowerCase();
    const list = EXERCISES.filter(e => !ql || e.name.toLowerCase().includes(ql) || e.muscle.toLowerCase().includes(ql));
    const count = (id) => r.items.filter(i => i.exerciseId === id).length;
    return list.map(e => `
      <button data-action="pick-ex" data-id="${e.id}">
        <span>${esc(e.name)}<small>${esc(e.muscle)} · ${esc(e.equipment)}</small></span>
        <span class="chev">${count(e.id) ? '✓' : '+'}</span>
      </button>`).join('') || '<p class="muted pad">Sin resultados.</p>';
  };
  openSheet(`
    <h2>Agregar ejercicio</h2>
    <input class="search" type="search" placeholder="Buscar por nombre o músculo" data-field="pick-q">
    <div class="list" id="pick-list">${draw()}</div>
  `);
  $sheet.querySelector('[data-field="pick-q"]').addEventListener('input', (e) => {
    document.getElementById('pick-list').innerHTML = draw(e.target.value);
  });
  addItemSheet.draw = draw;
}

async function deleteRoutine(r) {
  if (!confirm(`¿Borrar "${r.name}"? Las sesiones que ya hiciste quedan en el historial.`)) return;
  state.routines = state.routines.filter(x => x.id !== r.id);
  const w = weekWithoutRoutine(state.week, r.id);
  state.week = w;
  await db.del('routines', r.id);
  await db.putWeek(w);
  go('routines');
}

// ---------- Ejercicios ----------
function exercises() {
  const { q, muscle } = state.exFilter;
  after.push(() => {
    const i = document.querySelector('[data-field="ex-q"]');
    i.addEventListener('input', () => { state.exFilter.q = i.value; document.getElementById('ex-list').innerHTML = exerciseList(); });
  });
  return `
    ${header('Ejercicios')}
    <input class="search" type="search" placeholder="Buscar" data-field="ex-q" value="${esc(q)}">
    <div class="chips">
      <button class="chip ${!muscle ? 'on' : ''}" data-action="ex-muscle" data-m="">Todos</button>
      ${MUSCLES.filter(m => EXERCISES.some(e => e.muscle === m)).map(m => `<button class="chip ${muscle === m ? 'on' : ''}" data-action="ex-muscle" data-m="${m}">${m}</button>`).join('')}
    </div>
    <div id="ex-list">${exerciseList()}</div>`;
}

function exerciseList() {
  const { q, muscle } = state.exFilter;
  const ql = q.trim().toLowerCase();
  const list = EXERCISES.filter(e => (!muscle || e.muscle === muscle) && (!ql || e.name.toLowerCase().includes(ql)));
  if (!list.length) return '<p class="muted pad">Sin resultados.</p>';
  const groups = MUSCLES.map(m => [m, list.filter(e => e.muscle === m)]).filter(([, l]) => l.length);
  return groups.map(([m, l]) => `
    <h3 class="group">${m}</h3>
    <div class="list">${l.map(e => `
      <button data-action="ex-sheet" data-id="${e.id}"><span>${esc(e.name)}<small>${esc(e.equipment)}${e.unilateral ? ' · unilateral' : ''}</small></span><span class="chev">›</span></button>`).join('')}
    </div>`).join('');
}

function exerciseSheet(id) {
  const e = EXERCISE_BY_ID[id];
  if (!e) return;
  const last = lastTime(state.sessions.filter(s => s.endedAt), id);
  const recs = records(state.sessions, id);
  const video = e.video || `https://www.youtube.com/results?search_query=${encodeURIComponent(e.name + ' técnica shorts')}`;
  openSheet(`
    <h2>${esc(e.name)}</h2>
    <div class="photos">
      <figure><img src="img/${e.id}-0.jpg" alt="Posición inicial" onerror="this.closest('.photos').remove()"><figcaption>Inicio</figcaption></figure>
      <figure><img src="img/${e.id}-1.jpg" alt="Posición final" onerror="this.closest('.photos').remove()"><figcaption>Final</figcaption></figure>
    </div>
    <div class="tags">
      <span class="tag strong">${esc(e.muscle)}</span>
      ${e.secondary.map(m => `<span class="tag">${esc(m)}</span>`).join('')}
    </div>
    <a class="btn primary" href="${esc(video)}" target="_blank" rel="noopener">${e.video ? '▶ Ver video' : '▶ Buscar video en YouTube'}</a>
    <p class="muted">${esc(e.equipment)}${e.unilateral ? ' · unilateral, las reps se anotan por lado' : ''}${e.logType === 'bodyweight' ? ' · se anota el lastre (0 si no usás)' : ''}${e.equipment === 'Mancuernas' ? ' · el peso es el de una mancuerna' : ''}</p>
    <p>${esc(e.description)}</p>
    <h3>Técnica</h3>
    <ul class="cues">${e.cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
    <h3>Errores frecuentes</h3>
    <ul class="cues bad">${e.mistakes.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
    <h3>La última vez</h3>
    <p>${last ? `${fmtDate(last.date)}: ${fmtSets(e, last.sets)}` : '<span class="muted">Todavía no lo registraste.</span>'}</p>
    ${recs.length ? `<h3>Récords</h3>${recordsTable(e, recs)}` : ''}
  `);
}

function recordsTable(e, recs) {
  return `<table class="records">
    <thead><tr><th>Reps</th><th>${e.logType === 'bodyweight' ? 'Lastre' : 'Peso'}</th><th>Fecha</th></tr></thead>
    <tbody>${recs.map(r => `<tr><td>${r.reps}+</td><td>${e.logType === 'bodyweight' && !r.weight ? 'PC' : num(r.weight) + ' kg'}</td><td class="muted">${fmtDate(r.date, { day: 'numeric', month: 'short', year: '2-digit' })}</td></tr>`).join('')}</tbody>
  </table>`;
}

// ---------- Progreso ----------
function progress() {
  const t = state.progressTab;
  return `
    ${header('Progreso')}
    <div class="segmented">
      <button class="${t === 'history' ? 'on' : ''}" data-action="ptab" data-t="history">Historial</button>
      <button class="${t === 'records' ? 'on' : ''}" data-action="ptab" data-t="records">Récords</button>
    </div>
    ${t === 'history' ? historyList() : recordsList()}`;
}

function historyList() {
  const list = state.sessions.filter(s => s.endedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  if (!list.length) return '<p class="muted pad">Cuando termines tu primera sesión, aparece acá.</p>';
  let month = '';
  return list.map(s => {
    const m = fmtDate(s.startedAt, { month: 'long', year: 'numeric' });
    const head = m !== month ? `<h3 class="group">${month = m}</h3>` : '';
    return `${head}<div class="list"><a href="#/history/${s.id}"><span>${esc(s.routineName)}<small>${fmtDate(s.startedAt)} · ${doneCount(s)} series · ${fmtDuration(s.startedAt, s.endedAt)}</small></span><span class="chev">›</span></a></div>`;
  }).join('');
}

function recordsList() {
  const done = state.sessions.filter(s => s.endedAt);
  const ids = [...new Set(done.flatMap(s => s.exercises.filter(x => x.sets.some(y => y.done)).map(x => x.exerciseId)))];
  if (!ids.length) return '<p class="muted pad">Tus récords y última carga aparecen cuando registres series.</p>';
  const rows = ids.map(id => ({ e: EXERCISE_BY_ID[id], last: lastTime(done, id) })).filter(r => r.e)
    .sort((a, b) => b.last.date.localeCompare(a.last.date));
  return `<div class="list">${rows.map(({ e, last }) => {
    const best = allSets(done, e.id).reduce((m, s) => (s.weight > m.weight || (s.weight === m.weight && s.reps > m.reps)) ? s : m, { weight: -1, reps: 0 });
    return `<button data-action="ex-sheet" data-id="${e.id}"><span>${esc(e.name)}<small>Última: ${fmtSets(e, last.sets)}</small><small>Máximo: ${fmtSet(e, best)}</small></span><span class="chev">›</span></button>`;
  }).join('')}</div>`;
}

function history(id) {
  const s = state.sessions.find(x => x.id === id && x.endedAt);
  if (!s) { setTimeout(() => go('progress')); return ''; }
  return `
    ${header(s.routineName, 'progress')}
    <p class="muted pad">${fmtDate(s.startedAt, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${fmtDuration(s.startedAt, s.endedAt)}</p>
    ${s.exercises.map((sx, i) => `
      <section class="card">
        <button class="ex-name" data-action="ex-sheet" data-id="${sx.exerciseId}"><span>${esc(sx.name)}</span><span class="info">i</span></button>
        ${sx.sets.length ? `<div class="hset-head"><span>${weightLabel(sx)}</span><span>${repsLabel(sx)}</span><span></span></div>` : '<p class="muted">Sin series.</p>'}
        ${sx.sets.map((set, j) => `
          <div class="hset" data-ex="${i}" data-set="${j}">
            <input data-field="h-weight" inputmode="decimal" value="${num(set.weight)}" aria-label="kg">
            <input data-field="h-reps" inputmode="numeric" pattern="[0-9]*" value="${set.reps}" aria-label="reps">
            <button class="icon-btn" data-action="h-del-set" aria-label="Borrar serie">✕</button>
          </div>`).join('')}
      </section>`).join('')}
    <p class="muted pad">Podés corregir el peso y las reps tocando cada número.</p>
    <button class="btn ghost danger" data-action="delete-session" data-id="${s.id}">Borrar sesión</button>`;
}

// ---------- Respaldo ----------
function backup() {
  const last = Number(localStorage.getItem('lastBackup') || 0);
  const n = state.sessions.filter(s => s.endedAt).length;
  return `
    ${header('Respaldo de datos', 'train')}
    <section class="card">
      <p>Tus datos se guardan solo en este teléfono. Si borrás la app o cambiás de teléfono, se pierden, salvo que tengas un respaldo.</p>
      <p class="muted">Tenés ${state.routines.length} ${state.routines.length === 1 ? 'rutina' : 'rutinas'} y ${n} ${n === 1 ? 'sesión' : 'sesiones'}. ${last ? `Último respaldo: ${fmtDate(new Date(last).toISOString(), { day: 'numeric', month: 'long' })}.` : 'Nunca hiciste un respaldo.'}</p>
      <button class="btn primary big" data-action="export">Exportar respaldo</button>
      <p class="muted small">Guardalo en Archivos (iCloud Drive) o mandátelo por mail.</p>
    </section>
    <section class="card">
      <p>Para recuperar tus datos, importá un archivo de respaldo. <b>Reemplaza todo lo que hay ahora en la app.</b></p>
      <label class="btn big">Importar respaldo<input type="file" accept=".json,application/json" data-field="import" hidden></label>
    </section>`;
}

async function exportBackup() {
  flushSaves();
  const data = { app: 'mi-rutina', version: 1, exportedAt: new Date().toISOString(), routines: state.routines, sessions: state.sessions, week: state.week };
  const name = `mi-rutina-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(data, null, 1)], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Respaldo Mi rutina' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
    localStorage.setItem('lastBackup', String(Date.now()));
    toast('Respaldo listo');
    rerender();
  } catch (err) {
    if (err.name !== 'AbortError') alert('No se pudo exportar: ' + err.message);
  }
}

async function importBackup(file) {
  try {
    const data = validateBackup(JSON.parse(await file.text()));
    const n = data.sessions.filter(s => s.endedAt).length;
    if (!confirm(`El respaldo tiene ${data.routines.length} rutinas y ${n} sesiones. Va a reemplazar todo lo que hay ahora. ¿Seguir?`)) return;
    await db.replaceAll(data);
    Object.assign(state, data);
    toast('Datos importados');
    go('train');
  } catch (err) {
    alert(err instanceof SyntaxError ? 'El archivo no es un respaldo válido.' : err.message);
  }
}

// ---------- sheet ----------
function openSheet(html) {
  $sheet.innerHTML = `<div class="sheet-backdrop" data-action="close-sheet"></div>
    <div class="sheet-panel" role="dialog" aria-modal="true">
      <div class="sheet-grab"></div>
      <button class="sheet-close" data-action="close-sheet" aria-label="Cerrar">✕</button>
      <div class="sheet-body">${html}</div>
    </div>`;
  $sheet.hidden = false;
  document.body.classList.add('sheet-open');
  requestAnimationFrame(() => $sheet.classList.add('open'));
}
function closeSheet() {
  if ($sheet.hidden) return;
  $sheet.classList.remove('open');
  $sheet.hidden = true;
  $sheet.innerHTML = '';
  document.body.classList.remove('sheet-open');
}

// ---------- eventos ----------
const actions = {
  'close-sheet'() { const wasPicker = !!document.getElementById('pick-list'); closeSheet(); if (wasPicker) rerender(); },
  'new-routine': newRoutine,
  'pick-routine': pickRoutineSheet,
  start: (el) => startRoutine(el.dataset.id),
  'ex-sheet': (el) => exerciseSheet(el.dataset.id),
  finish,
  'discard-session': () => discardSession(false),
  step(el) {
    const row = el.closest('.set');
    const { s, set } = setFromRow(row);
    const f = el.dataset.field, d = Number(el.dataset.d);
    set[f] = Math.max(0, round((Number(set[f]) || 0) + d));
    row.querySelector(`input[data-field="${f}"]`).value = f === 'weight' ? num(set[f]) : set[f];
    saveSession(s, 400);
  },
  'toggle-set'(el) {
    const row = el.closest('.set');
    const { s, set } = setFromRow(row);
    set.done = !set.done;
    set.completedAt = set.done ? new Date().toISOString() : null;
    row.classList.toggle('done', set.done);
    el.textContent = set.done ? '✓' : Number(row.dataset.set) + 1;
    if (set.done && navigator.vibrate) navigator.vibrate(15);
    saveSession(s);
  },
  'add-set'(el) {
    const s = active(); const i = Number(el.dataset.ex); const sx = s.exercises[i];
    const prev = sx.sets[sx.sets.length - 1];
    sx.sets.push({ id: uid(), weight: prev ? prev.weight : 0, reps: prev ? prev.reps : sx.repMin, done: false, completedAt: null });
    saveSession(s); refreshCard(i);
  },
  'remove-set'(el) {
    const s = active(); const i = Number(el.dataset.ex); const sx = s.exercises[i];
    let idx = sx.sets.map(x => x.done).lastIndexOf(false);
    if (idx === -1) {
      if (!confirm('Todas las series están completadas. ¿Borrar la última?')) return;
      idx = sx.sets.length - 1;
    }
    sx.sets.splice(idx, 1);
    saveSession(s); refreshCard(i);
  },
  async 'item-sets'(el) {
    const r = routineById(route().id); const it = r.items[Number(el.dataset.index)];
    it.sets = Math.min(10, Math.max(1, it.sets + Number(el.dataset.d)));
    el.parentElement.querySelector('output').textContent = it.sets;
    await saveRoutine(r);
  },
  async 'remove-item'(el) {
    const r = routineById(route().id);
    r.items.splice(Number(el.dataset.index), 1);
    await saveRoutine(r); rerender();
  },
  'add-item'() { addItemSheet(routineById(route().id)); },
  async 'pick-ex'(el) {
    const r = routineById(route().id);
    r.items.push({ exerciseId: el.dataset.id, sets: 3, repMin: 8, repMax: 12 });
    await saveRoutine(r);
    const q = $sheet.querySelector('[data-field="pick-q"]').value;
    document.getElementById('pick-list').innerHTML = addItemSheet.draw(q);
    toast('Agregado: ' + EXERCISE_BY_ID[el.dataset.id].name);
  },
  'delete-routine'() { deleteRoutine(routineById(route().id)); },
  'ex-muscle'(el) { state.exFilter.muscle = el.dataset.m; rerender(); },
  ptab(el) { state.progressTab = el.dataset.t; rerender(); },
  async 'h-del-set'(el) {
    const row = el.closest('.hset');
    const s = state.sessions.find(x => x.id === route().id);
    if (!confirm('¿Borrar esta serie?')) return;
    s.exercises[Number(row.dataset.ex)].sets.splice(Number(row.dataset.set), 1);
    await saveSession(s); rerender();
  },
  async 'delete-session'(el) {
    if (!confirm('¿Borrar esta sesión del historial? No se puede deshacer.')) return;
    state.sessions = state.sessions.filter(x => x.id !== el.dataset.id);
    await db.del('sessions', el.dataset.id);
    go('progress');
  },
  export: exportBackup,
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) { ev.preventDefault(); fn(el, ev); }
});

document.addEventListener('input', (ev) => {
  const el = ev.target; const f = el.dataset.field;
  if (f === 'weight' || f === 'reps') {
    const { s, set } = setFromRow(el.closest('.set'));
    set[f] = f === 'weight' ? Math.max(0, parseNum(el.value)) : Math.max(0, parseInt(el.value, 10) || 0);
    saveSession(s, 600);
  } else if (f === 'h-weight' || f === 'h-reps') {
    const row = el.closest('.hset');
    const s = state.sessions.find(x => x.id === route().id);
    const set = s.exercises[Number(row.dataset.ex)].sets[Number(row.dataset.set)];
    if (f === 'h-weight') set.weight = Math.max(0, parseNum(el.value)); else set.reps = Math.max(0, parseInt(el.value, 10) || 0);
    saveSession(s, 600);
  } else if (f === 'routine-name') {
    const r = routineById(route().id);
    r.name = el.value.trim() || 'Sin nombre';
    clearTimeout(actions._rn); actions._rn = setTimeout(() => saveRoutine(r), 400);
  }
});

document.addEventListener('change', async (ev) => {
  const el = ev.target; const f = el.dataset.field;
  if (f === 'week') {
    state.week = { ...state.week, [el.dataset.day]: el.value || null };
    await db.putWeek(state.week);
  } else if (f === 'repMin' || f === 'repMax') {
    const r = routineById(route().id); const it = r.items[Number(el.dataset.index)];
    const v = Math.max(1, parseInt(el.value, 10) || 1);
    it[f] = v;
    if (it.repMin > it.repMax) { if (f === 'repMin') it.repMax = v; else it.repMin = v; }
    await saveRoutine(r); rerender();
  } else if (f === 'weight' || f === 'h-weight') {
    el.value = num(parseNum(el.value));
  } else if (f === 'import' && el.files[0]) {
    importBackup(el.files[0]); el.value = '';
  }
});

// Seleccionar el número al tocar el campo, para reemplazarlo de una.
document.addEventListener('focusin', (ev) => {
  if (ev.target.matches('input[inputmode]')) setTimeout(() => ev.target.select(), 0);
});

// ---------- inicio ----------
async function init() {
  try {
    const data = await db.loadAll();
    state.routines = data.routines;
    state.sessions = data.sessions;
    state.week = { ...emptyWeek(), ...(data.week || {}) };
  } catch (err) {
    $view.innerHTML = `<p class="pad">No se pudieron cargar los datos: ${esc(err.message)}</p>`;
    return;
  }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  // Al abrir la app: si hay una sesión en curso, ir directo a ella.
  if (active() && route().name === 'train' && !location.hash) go('session'); else render();
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
init();
