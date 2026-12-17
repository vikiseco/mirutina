// Lógica pura (sin DOM): semana, "la última vez", récords y prellenado.
export const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
export const DAY_LABEL = {
  monday: 'Lunes', tuesday: 'Martes', wednesday: 'Miércoles', thursday: 'Jueves',
  friday: 'Viernes', saturday: 'Sábado', sunday: 'Domingo',
};

export function emptyWeek() {
  return Object.fromEntries(DAYS.map(d => [d, null]));
}

export function dayKey(date = new Date()) {
  return DAYS[(date.getDay() + 6) % 7];
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Series completadas de un ejercicio en una sesión.
const doneSets = (sx) => sx.sets.filter(s => s.done);

// Sesiones con fecha (más reciente primero).
const byRecent = (a, b) => (b.startedAt || '').localeCompare(a.startedAt || '');

// "La última vez": series completadas de la sesión más reciente que tenga
// ese ejercicio, sin importar la rutina. Se puede excluir la sesión en curso.
export function lastTime(sessions, exerciseId, excludeId = null) {
  const list = sessions.filter(s => s.id !== excludeId).sort(byRecent);
  for (const s of list) {
    for (const sx of s.exercises) {
      if (sx.exerciseId !== exerciseId) continue;
      const sets = doneSets(sx);
      if (sets.length) return { date: s.startedAt, sessionId: s.id, sets: sets.map(x => ({ weight: x.weight, reps: x.reps })) };
    }
  }
  return null;
}

// Todas las series completadas de un ejercicio.
export function allSets(sessions, exerciseId) {
  const out = [];
  for (const s of sessions) for (const sx of s.exercises) {
    if (sx.exerciseId !== exerciseId) continue;
    for (const x of doneSets(sx)) out.push({ weight: Number(x.weight) || 0, reps: Number(x.reps) || 0, date: s.startedAt });
  }
  return out;
}

// Récord para N reps = mayor peso levantado en una serie de al menos N reps.
// Se calcula para cada cantidad de reps que se haya hecho.
export function records(sessions, exerciseId) {
  const sets = allSets(sessions, exerciseId).filter(s => s.reps > 0);
  const repCounts = [...new Set(sets.map(s => s.reps))].sort((a, b) => a - b);
  return repCounts.map(n => {
    let best = null;
    for (const s of sets) {
      if (s.reps < n) continue;
      if (!best || s.weight > best.weight || (s.weight === best.weight && s.date < best.date)) best = s;
    }
    return { reps: n, weight: best.weight, date: best.date };
  });
}

// Copia la rutina a una sesión nueva, con las series prellenadas desde la última vez.
export function newSession(routine, exerciseById, sessions, now = new Date()) {
  const id = uid();
  return {
    id,
    routineId: routine.id,
    routineName: routine.name,
    startedAt: now.toISOString(),
    endedAt: null,
    exercises: routine.items.map(item => {
      const e = exerciseById[item.exerciseId];
      const last = lastTime(sessions, item.exerciseId);
      const sets = [];
      for (let i = 0; i < item.sets; i++) {
        const prev = last ? (last.sets[i] || last.sets[last.sets.length - 1]) : null;
        sets.push({ id: uid(), weight: prev ? prev.weight : 0, reps: prev ? prev.reps : item.repMin, done: false, completedAt: null });
      }
      return {
        exerciseId: item.exerciseId,
        name: e.name, muscle: e.muscle, equipment: e.equipment, logType: e.logType, unilateral: e.unilateral,
        targetSets: item.sets, repMin: item.repMin, repMax: item.repMax,
        sets,
      };
    }),
  };
}

// Al terminar: descarta las series pendientes y los ejercicios sin series.
export function finishSession(session, now = new Date()) {
  const exercises = session.exercises
    .map(sx => ({ ...sx, sets: sx.sets.filter(s => s.done) }))
    .filter(sx => sx.sets.length);
  return { ...session, endedAt: now.toISOString(), exercises };
}

export const pendingCount = (session) =>
  session.exercises.reduce((n, sx) => n + sx.sets.filter(s => !s.done).length, 0);

export const doneCount = (session) =>
  session.exercises.reduce((n, sx) => n + sx.sets.filter(s => s.done).length, 0);

// Si se borra una rutina asignada, ese día queda como descanso.
export function weekWithoutRoutine(week, routineId) {
  const w = { ...week };
  for (const d of DAYS) if (w[d] === routineId) w[d] = null;
  return w;
}

export function round(n) {
  return Math.round(n * 100) / 100;
}

// Valida un respaldo importado.
export function validateBackup(data) {
  if (!data || data.app !== 'mi-rutina') throw new Error('El archivo no es un respaldo de Mi rutina.');
  if (!Array.isArray(data.routines) || !Array.isArray(data.sessions)) throw new Error('El respaldo está incompleto.');
  const week = { ...emptyWeek(), ...(data.week || {}) };
  const ids = new Set(data.routines.map(r => r.id));
  for (const d of DAYS) if (week[d] && !ids.has(week[d])) week[d] = null;
  return { routines: data.routines, sessions: data.sessions, week };
}
