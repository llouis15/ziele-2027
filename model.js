// Fachlogik: Bereiche, Ziele, Teilschritte, Gewohnheiten, Training, Checks, Bingo, Quartale.
// Alle Änderungen laufen über upsert/remove aus store.js (Zeitstempel + Grabsteine für den Sync).

import { upsert, remove, list, get, newId } from './store.js';
import {
  today, addDays, inYear, monthKey, isoWeekKey, lastDayOfMonth, weekMonday, yearMonths, yearWeeks,
  quarterOf, weekday, yearStart, yearEnd, yearDays, YEAR, START,
} from './dates.js';

export const KINDS = {
  meilenstein: 'Meilenstein (Teilschritte, am Ende abhaken)',
  gewohnheit: 'Tägliche Gewohnheit (80 % der Tage)',
  wiederkehrend: 'Nur wiederkehrende Aufgaben (80 % der Termine)',
  training: 'Training nach Plan (80 % der geplanten)',
  monatscheck: 'Monats-Check (Ja/Nein, 12 Monate)',
  wochencheck: 'Wochen-Check (Ja/Nein, 52 Wochen)',
  regelwerk: 'Erst Teilschritte, danach Monats-Check',
  menge: 'Menge zählen (z. B. Kilometer, Ziel fürs Jahr)',
};

export const STEP_SIZES = { klein: 'klein', mittel: 'mittel', gross: 'Arbeitsblock' };

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id));

// ---------- Bereiche ----------
export function areas(state) { return list(state, 'areas').sort(byOrder); }

export function addArea(state, name) {
  const order = Math.max(0, ...areas(state).map((a) => a.order ?? 0)) + 1;
  return upsert(state, 'areas', newId(), { name, order });
}
export function updateArea(state, id, data) { return upsert(state, 'areas', id, data); }
export function deleteArea(state, id) {
  for (const g of goalsOfArea(state, id, { all: true })) deleteGoal(state, g.id);
  remove(state, 'areas', id);
}
export function moveArea(state, id, dir) { swapOrder(state, 'areas', areas(state), id, dir); }

function swapOrder(state, coll, sorted, id, dir) {
  const i = sorted.findIndex((x) => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= sorted.length) return;
  sorted.forEach((x, k) => { if ((x.order ?? 0) !== k) upsert(state, coll, x.id, { order: k }); });
  upsert(state, coll, sorted[i].id, { order: j });
  upsert(state, coll, sorted[j].id, { order: i });
}

// ---------- Ziele ----------
export function goals(state, { all = false } = {}) {
  return list(state, 'goals')
    .filter((g) => all || g.status !== 'losgelassen')
    .sort(byOrder);
}
export function goalsOfArea(state, areaId, opts) { return goals(state, opts).filter((g) => g.areaId === areaId); }
export function getGoal(state, id) { return get(state, 'goals', id); }

// Wie viele Ziele wurden im aktuellen Quartal neu angelegt? (Regel: höchstens 3)
export function newGoalsThisQuarter(state, t = today()) {
  const q = t < START ? 0 : quarterOf(t);
  if (q < 1 || q > 4) return 0;
  return goals(state, { all: true }).filter((g) => g.addedQuarter === q).length;
}

export function addGoal(state, data, t = today()) {
  const q = t < START ? 0 : quarterOf(t);
  const order = Math.max(0, ...goals(state, { all: true }).map((g) => g.order ?? 0)) + 1;
  return upsert(state, 'goals', newId(), {
    kind: 'meilenstein', measure: '', quarters: [], placeholder: false, status: 'aktiv', done: false,
    order, addedQuarter: q >= 1 && q <= 4 ? q : null, ...data,
  });
}
export function updateGoal(state, id, data) { return upsert(state, 'goals', id, data); }
export function deleteGoal(state, id) {
  for (const s of stepsOfGoal(state, id, { all: true })) remove(state, 'steps', s.id);
  for (const r of recurringOfGoal(state, id, { all: true })) remove(state, 'recurring', r.id);
  for (const e of list(state, 'amountLog').filter((x) => x.goalId === id)) remove(state, 'amountLog', e.id);
  remove(state, 'goals', id);
}
export function moveGoal(state, id, dir) {
  const g = getGoal(state, id);
  if (!g) return;
  swapOrder(state, 'goals', goalsOfArea(state, g.areaId, { all: true }), id, dir);
}
export function setGoalDone(state, id, done, t = today()) {
  upsert(state, 'goals', id, { done, doneDay: done ? t : null });
}

// ---------- Teilschritte ----------
export function stepsOfGoal(state, goalId, { all = false } = {}) {
  return list(state, 'steps').filter((s) => s.goalId === goalId && (all || !s.done)).sort(byOrder);
}
export function allSteps(state) { return list(state, 'steps'); }

export function addStep(state, goalId, text, size = 'mittel') {
  const order = Math.max(0, ...stepsOfGoal(state, goalId, { all: true }).map((s) => s.order ?? 0)) + 1;
  return upsert(state, 'steps', newId(), { goalId, text, size, order, done: false, doneDay: null, skippedDay: null });
}
export function updateStep(state, id, data) { return upsert(state, 'steps', id, data); }
export function deleteStep(state, id) { remove(state, 'steps', id); }
export function moveStep(state, id, dir) {
  const s = get(state, 'steps', id);
  if (!s) return;
  swapOrder(state, 'steps', stepsOfGoal(state, s.goalId, { all: true }), id, dir);
}

// Schritt abhaken. Gibt das Ziel zurück, wenn damit alle Schritte erledigt sind.
export function setStepDone(state, id, done, t = today()) {
  const s = upsert(state, 'steps', id, { done, doneDay: done ? t : null });
  const g = getGoal(state, s.goalId);
  if (!g) return null;
  const all = stepsOfGoal(state, g.id, { all: true });
  const allDone = all.length > 0 && all.every((x) => x.done);
  if (g.kind === 'regelwerk') {
    if (allDone && !g.done) setGoalDone(state, g.id, true, t);
    if (!allDone && g.done) setGoalDone(state, g.id, false, t);
    return null;
  }
  return allDone && g.kind === 'meilenstein' && !g.done ? g : null;
}

export function skipStep(state, id, t = today()) { upsert(state, 'steps', id, { skippedDay: t }); }

function goalPriority(g, q) {
  const qs = g.quarters || [];
  if (qs.length && qs.includes(q)) return 0; // gehört zum laufenden Quartal
  if (!qs.length) return 1; // ganzjährig
  if (qs.some((x) => x > q)) return 2; // kommt später
  return 3;
}

// Nächster offener Teilschritt. small=true → zuerst kleine Schritte (Modus "Schlechter Tag").
export function nextStep(state, { small = false, t = today() } = {}) {
  const q = Math.min(4, Math.max(1, quarterOf(t)));
  const gs = goals(state).filter((g) => !(g.kind === 'meilenstein' && g.done));
  const rank = new Map(gs.map((g, i) => [g.id, [goalPriority(g, q), i]]));
  const sizeRank = { klein: 0, mittel: 1, gross: 2 };
  const cands = list(state, 'steps')
    .filter((s) => !s.done && rank.has(s.goalId) && s.skippedDay !== t)
    .sort((a, b) => {
      if (small) {
        const d = (sizeRank[a.size] ?? 1) - (sizeRank[b.size] ?? 1);
        if (d) return d;
      }
      const ra = rank.get(a.goalId);
      const rb = rank.get(b.goalId);
      return ra[0] - rb[0] || ra[1] - rb[1] || byOrder(a, b);
    });
  return cands[0] || null;
}

// ---------- Gewohnheiten (Ziele vom Typ "gewohnheit") ----------
export function habitGoals(state) { return goals(state).filter((g) => g.kind === 'gewohnheit'); }
export function habitDone(state, goalId, day) {
  const e = get(state, 'habitLog', `${goalId}|${day}`);
  return !!(e && e.done);
}
export function toggleHabit(state, goalId, day) {
  const done = !habitDone(state, goalId, day);
  upsert(state, 'habitLog', `${goalId}|${day}`, { goalId, day, done, subs: null });
  return done;
}
// Gewohnheit in Minuten (z. B. Lesen): erledigt, sobald die Tagessumme minMinutes erreicht. 0 = nur abhaken.
export function habitMinutes(g) {
  if (habitSubs(g).length) return 0;
  return g.minMinutes ?? (/\blesen\b/i.test(g.habitLabel || '') ? 10 : 0);
}
export function minutesOnDay(state, goalId, day) {
  const e = get(state, 'habitLog', `${goalId}|${day}`);
  return (e && e.minutes) || 0;
}
export function addMinutes(state, g, day, n) {
  const ticked = habitDone(state, g.id, day) && !minutesOnDay(state, g.id, day); // schon ohne Minuten abgehakt: bleibt
  const minutes = Math.min(1440, minutesOnDay(state, g.id, day) + n);
  upsert(state, 'habitLog', `${g.id}|${day}`, { goalId: g.id, day, minutes, done: ticked || minutes >= habitMinutes(g) });
}
export function resetMinutes(state, goalId, day) { upsert(state, 'habitLog', `${goalId}|${day}`, { goalId, day, minutes: 0, done: false }); }
// Unterpunkte (z. B. einer Routine) liegen am Ziel, die Haken des Tages im habitLog.
// done heißt: alle Unterpunkte sind abgehakt. Serien und Auswertungen brauchen deshalb nur done.
export function habitSubs(g) { return (g && g.subs) || []; }
export function hasHabitDialog(g) { return habitSubs(g).length > 0 || /routine/i.test(g.habitLabel || g.title || ''); }
export function subDone(state, g, day, subId) {
  const e = get(state, 'habitLog', `${g.id}|${day}`);
  if (!e) return false;
  return Array.isArray(e.subs) ? e.subs.includes(subId) : !!e.done; // ohne Unterpunkte abgehakt: alles gilt als erledigt
}
export function toggleSub(state, g, day, subId) {
  const ticked = habitSubs(g).map((s) => s.id).filter((id) => subDone(state, g, day, id) !== (id === subId));
  const done = ticked.length === habitSubs(g).length;
  upsert(state, 'habitLog', `${g.id}|${day}`, { goalId: g.id, day, done, subs: ticked });
  return done;
}
// Unterpunkte ändern. Nur der heutige Tag wird neu bewertet, vergangene bleiben, wie sie waren.
export function setHabitSubs(state, goalId, subs, t) {
  const before = get(state, 'goals', goalId);
  if (!before) return;
  const ticked = habitSubs(before).filter((s) => subDone(state, before, t, s.id)).map((s) => s.id);
  upsert(state, 'goals', goalId, { subs });
  const e = get(state, 'habitLog', `${goalId}|${t}`);
  if (!e || !subs.length || !habitSubs(before).length) return;
  const left = subs.map((s) => s.id).filter((id) => ticked.includes(id));
  upsert(state, 'habitLog', `${goalId}|${t}`, { done: left.length === subs.length, subs: left });
}

// ---------- Training ----------
export function trainingPlan(state, { all = false } = {}) {
  return list(state, 'trainingPlan')
    .filter((p) => all || !p.validTo || p.validTo >= today())
    .sort((a, b) => a.weekday - b.weekday || String(a.label).localeCompare(String(b.label)));
}

export function addPlanEntry(state, weekdayNum, label, t = today()) {
  const validFrom = t < yearStart() ? yearStart() : t;
  return upsert(state, 'trainingPlan', newId(), { weekday: weekdayNum, label, validFrom, validTo: null });
}

// Planänderungen wirken ab heute; vergangene Tage behalten den alten Plan.
export function endPlanEntry(state, id, t = today()) {
  const p = get(state, 'trainingPlan', id);
  if (!p) return;
  const yesterday = addDays(t, -1);
  if (p.validFrom > yesterday) remove(state, 'trainingPlan', id);
  else upsert(state, 'trainingPlan', id, { validTo: yesterday });
}

export function updatePlanEntry(state, id, weekdayNum, label, t = today()) {
  const p = get(state, 'trainingPlan', id);
  if (!p) return;
  const effective = t < yearStart() ? yearStart() : t;
  if (p.validFrom >= effective) {
    upsert(state, 'trainingPlan', id, { weekday: weekdayNum, label });
  } else {
    endPlanEntry(state, id, t);
    addPlanEntry(state, weekdayNum, label, t);
  }
}

// Alle geplanten Trainings an einem Tag (aus Wochenplan + verschobene/zusätzliche).
// Vor dem Probelauf Angelegtes beginnt am 1. Januar; im Probelauf gilt es schon ab 1. Dezember.
function startOf(validFrom) { return !validFrom || validFrom === START ? yearStart() : validFrom; }

// Termine aus dem Google-Kalender (Tag → Liste), gesetzt von app.js. Sie ersetzen ab calSince den Wochenplan.
// null: keine Brücke eingerichtet, dann gilt der Wochenplan.
let calendar = null;
export function setCalendar(map) { calendar = map; }
export function calendarLoaded() { return !!calendar && Object.keys(calendar).length > 0; }
export function calendarStart(state) {
  if (!calendar) return '';
  const s = get(state, 'settings', 'main');
  return s && s.calOn === true ? s.calSince || START : '';
}

// Kalender-Trainings eines Tages mit Haken aus trainingLog (ID „kal:…|Tag“)
export function calendarLogs(state) { // Tag → Einträge; für Auswertungen über das ganze Jahr nur einmal aufbauen
  const m = new Map();
  for (const l of list(state, 'trainingLog')) {
    if (!l.id.startsWith('kal:')) continue;
    const day = l.id.split('|')[1];
    if (m.has(day)) m.get(day).push(l); else m.set(day, [l]);
  }
  return m;
}
const isRunLog = (l) => l.run === true || /\brun(?!d)|lauf|jog/i.test(l.label || '');
function calendarSessions(state, day, withEvents, index) {
  const logs = index.get(day) || [];
  // Geplantes zuerst. past: gelaufene Läufe, die Runna zusätzlich einträgt
  const events = withEvents ? [...(calendar[day] || [])].sort((a, b) => !!a.past - !!b.past) : [];
  const free = logs.filter((l) => !events.some((e) => e.key === l.id));
  const out = [];
  for (const e of events) {
    let log = logs.find((l) => l.id === e.key);
    if (!log) { // Serie im Kalender neu angelegt: gleicher Name am selben Tag gehört zusammen
      const i = free.findIndex((l) => l.label === e.label && l.status !== 'gestrichen');
      if (i >= 0) log = free.splice(i, 1)[0];
    }
    if (!log && e.run && !e.past) { // der gelaufene Lauf wurde schon abgehakt, bevor der geplante auf diesen Tag kam
      const ran = events.find((x) => x.past && logs.some((l) => l.id === x.key && l.status === 'erledigt') && !out.some((s) => s.logId === x.key));
      if (ran) log = logs.find((l) => l.id === ran.key);
    }
    if (e.past && out.some((s) => s.logId === e.key)) continue;
    if (log && log.status === 'gestrichen') continue;
    if (e.past && !log && (out.some((s) => s.run) || free.some((l) => l.status === 'erledigt' && isRunLog(l)))) continue; // steht schon als geplanter Lauf da
    out.push({ key: e.key, logId: log ? log.id : e.key, label: e.label, done: !!log && log.status === 'erledigt', auto: !!log && log.auto === true, touched: !!log, day, from: e.from, to: e.to, optional: e.optional, ball: e.ball, run: e.run === true });
  }
  // Erledigtes bleibt stehen, auch wenn der Termin im Kalender fehlt oder noch nicht geladen ist
  for (const l of free) if (l.status === 'erledigt') out.push({ key: l.id, logId: l.id, label: l.label || 'Training', done: true, auto: l.auto === true, touched: true, day, run: isRunLog(l) });
  return out;
}
// Automatischer Haken mit Zeitstempel 0: eine eigene Antwort gewinnt immer, auch vom anderen Gerät
export function markByWorkout(state, s) {
  if ((state.collections.trainingLog || {})[s.logId]) return false;
  upsert(state, 'trainingLog', s.logId, { status: 'erledigt', label: s.label, auto: true, ...(s.run ? { run: true } : {}) }).updatedAt = 0;
  return true;
}
// Gestrichene Trainings eines Tages zum Zurückholen: aus dem Wochenplan oder aus dem Kalender (solange es den Termin noch gibt)
export function struckSessions(state, day) {
  const since = calendarStart(state);
  if (!since || day < since) {
    return list(state, 'trainingPlan').filter((p) => p.weekday === weekday(day) && startOf(p.validFrom) <= day && !(p.validTo && p.validTo < day))
      .map((p) => ({ id: `${p.id}|${day}`, label: p.label })).filter((x) => (get(state, 'trainingLog', x.id) || {}).status === 'gestrichen');
  }
  return (calendarLogs(state).get(day) || []).filter((l) => l.status === 'gestrichen' && (calendar[day] || []).some((e) => e.key === l.id));
}
export function restoreSession(state, logId) { upsert(state, 'trainingLog', logId, { status: 'offen' }); }

export function sessionsForDay(state, day, index = calendarLogs(state)) {
  const out = [];
  if (!inYear(day)) return out;
  const wd = weekday(day);
  const since = calendarStart(state);
  const fromCalendar = !!since && day >= since;
  for (const p of list(state, 'trainingPlan')) {
    if (p.weekday !== wd || startOf(p.validFrom) > day || (p.validTo && p.validTo < day)) continue;
    const log = get(state, 'trainingLog', `${p.id}|${day}`);
    const status = log ? log.status : 'offen';
    if (status === 'gestrichen' || status === 'verschoben' || (fromCalendar && status !== 'erledigt')) continue;
    out.push({ key: `p:${p.id}|${day}`, label: p.label, done: status === 'erledigt', planId: p.id, day });
  }
  for (const x of list(state, 'trainingExtra')) {
    if (x.day !== day) continue;
    out.push({ key: `x:${x.id}`, label: x.label, done: !!x.done, extraId: x.id, day, movedFrom: x.movedFrom });
  }
  out.push(...calendarSessions(state, day, fromCalendar, index));
  return out;
}

export function toggleSession(state, s) {
  if (s.logId) upsert(state, 'trainingLog', s.logId, { status: s.done ? 'offen' : 'erledigt', label: s.label, auto: false, ...(s.run ? { run: true } : {}) });
  else if (s.extraId) upsert(state, 'trainingExtra', s.extraId, { done: !s.done });
  else upsert(state, 'trainingLog', `${s.planId}|${s.day}`, { status: s.done ? 'offen' : 'erledigt' });
}

export function cancelSession(state, s) {
  if (s.logId) upsert(state, 'trainingLog', s.logId, { status: 'gestrichen', label: s.label, auto: false });
  else if (s.extraId) remove(state, 'trainingExtra', s.extraId);
  else upsert(state, 'trainingLog', `${s.planId}|${s.day}`, { status: 'gestrichen' });
}

export function moveSession(state, s, toDay) {
  if (s.extraId) { upsert(state, 'trainingExtra', s.extraId, { day: toDay }); return; }
  upsert(state, 'trainingLog', `${s.planId}|${s.day}`, { status: 'verschoben' });
  upsert(state, 'trainingExtra', newId(), { day: toDay, label: s.label, done: false, movedFrom: s.day });
}

export function addExtraSession(state, day, label) {
  return upsert(state, 'trainingExtra', newId(), { day, label, done: false });
}

// ---------- Mengen (Ziele vom Typ "menge", z. B. gelaufene Kilometer) ----------
export function amountGoals(state) { return goals(state).filter((g) => g.kind === 'menge' && !g.placeholder); }
export function amountEntries(state, goalId) {
  return list(state, 'amountLog').filter((e) => e.goalId === goalId).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}
// run: Trainings-ID, wenn ein Lauf aus WHOOP übernommen wurde (verhindert doppelte Vorschläge;
// feste ID, damit derselbe Lauf auf zwei Geräten nur einmal zählt)
export function addAmount(state, goalId, day, amount, run = '') {
  return upsert(state, 'amountLog', run ? `run|${run}` : newId(), { goalId, day, amount: Math.round(Number(amount) * 100) / 100, ...(run ? { run } : {}) });
}
// Automatisch eingetragen: Zeitstempel 0, damit jede eigene Änderung gewinnt, auch Löschen auf einem anderen Gerät
export function addRun(state, goalId, w) { addAmount(state, goalId, w.day, w.km, w.id).updatedAt = 0; }
export function runKnown(state, id) { return !!(state.collections.amountLog || {})[`run|${id}`]; } // auch gelöschte
// Ausgeblendeter Lauf: als gelöscht merken, sonst trägt ihn ein anderes Gerät ein
export function skipRun(state, id) {
  if (runKnown(state, id)) return;
  upsert(state, 'amountLog', `run|${id}`, {});
  remove(state, 'amountLog', `run|${id}`);
}
// Ziel, in das gelaufene Kilometer gehören
export function runGoal(state) {
  const km = amountGoals(state).filter((g) => /^(km|kilometer)$/i.test((g.unit || '').trim()));
  return km.find((g) => /lauf|jog/i.test(`${g.habitLabel || ''} ${g.title}`)) || null;
}
export function deleteAmount(state, id) { remove(state, 'amountLog', id); }
export function amountOnDay(state, goalId, day) {
  return amountEntries(state, goalId).filter((e) => e.day === day).reduce((s, e) => s + e.amount, 0);
}

// ---------- Wiederkehrende Aufgaben ----------
// Rhythmus: täglich, werktags (Mo–Fr), wöchentlich (an einem Wochentag), monatlich am Anfang oder am Ende.
// Jeder Termin bleibt offen, bis der nächste Termin beginnt ("bis zum nächsten Mal nachholbar").
// Hat das Ziel Quartale, gibt es Termine nur in diesen Quartalen.
export const RHYTHMS = {
  taeglich: 'täglich',
  werktags: 'werktags (Mo–Fr)',
  woche: 'wöchentlich',
  'monat-anfang': 'monatlich, Anfang',
  'monat-ende': 'monatlich, Ende',
};

// all=false: nur laufende Aufgaben (für die Bearbeitung); all=true: auch beendete (für die Statistik)
export function recurringOfGoal(state, goalId, { all = false, t = today() } = {}) {
  return list(state, 'recurring')
    .filter((r) => r.goalId === goalId && (all || !r.validTo || r.validTo >= t))
    .sort(byOrder);
}
export function allRecurring(state) {
  const active = new Set(goals(state).filter((g) => !g.placeholder).map((g) => g.id));
  return list(state, 'recurring').filter((r) => active.has(r.goalId)).sort(byOrder);
}
export function addRecurring(state, goalId, text, rhythm = 'woche', wd = 7, t = today()) {
  const order = Math.max(0, ...recurringOfGoal(state, goalId).map((r) => r.order ?? 0)) + 1;
  const validFrom = t < yearStart() ? yearStart() : t;
  return upsert(state, 'recurring', newId(), { goalId, text, rhythm, weekday: wd, order, validFrom });
}
export function updateRecurring(state, id, data) { return upsert(state, 'recurring', id, data); }

// Rhythmus oder Wochentag ändern: Die bisherige Aufgabe endet gestern (ihre erledigten Termine bleiben),
// ab heute gilt eine neue mit dem neuen Rhythmus. So wird nichts rückwirkend umgedeutet.
export function rescheduleRecurring(state, id, data, t = today()) {
  const r = get(state, 'recurring', id);
  if (!r) return null;
  const next = { ...r, ...data };
  const effective = t < yearStart() ? yearStart() : t;
  if ((r.validFrom || yearStart()) >= effective) return upsert(state, 'recurring', id, data); // noch kein Termin vorbei
  upsert(state, 'recurring', id, { validTo: addDays(effective, -1) });
  return upsert(state, 'recurring', newId(), {
    goalId: r.goalId, text: r.text, rhythm: next.rhythm, weekday: next.weekday, order: r.order, validFrom: effective,
  });
}
export function deleteRecurring(state, id) { remove(state, 'recurring', id); }

// Alle Termine einer Aufgabe in 2027: { period, opens, closes }
const occCache = new Map();
export function occurrences(r, quarters = []) {
  const qs = Array.isArray(quarters) ? quarters : [];
  const key = `${yearStart()}|${r.rhythm}|${r.weekday}|${r.validFrom}|${r.validTo || ''}|${qs.join(',')}`;
  if (occCache.has(key)) return occCache.get(key);
  let out = [];
  const from = startOf(r.validFrom);
  if (r.rhythm === 'taeglich' || r.rhythm === 'werktags') {
    for (const d of yearDays()) {
      if (d < from || (r.rhythm === 'werktags' && weekday(d) > 5)) continue;
      // werktags: Freitag bleibt übers Wochenende nachholbar
      out.push({ period: d, opens: d, closes: r.rhythm === 'werktags' && weekday(d) === 5 ? addDays(d, 2) : d });
    }
  } else if (r.rhythm === 'woche') {
    const wd = Number(r.weekday) || 7;
    for (const d of yearDays()) {
      if (weekday(d) !== wd) continue;
      const closes = addDays(d, 6);
      if (d >= from) out.push({ period: d, opens: d, closes });
    }
  } else {
    const months = yearMonths();
    const opensOf = (m) => (r.rhythm === 'monat-anfang' ? `${m}-01` : addDays(lastDayOfMonth(m), -4));
    months.forEach((m, i) => {
      const opens = opensOf(m);
      const closes = i + 1 < months.length ? addDays(opensOf(months[i + 1]), -1) : addDays(opens, r.rhythm === 'monat-anfang' ? 30 : 9);
      if (opens >= from) out.push({ period: m, opens, closes });
    });
  }
  if (qs.length) out = out.filter((o) => qs.includes(quarterOf(o.opens)));
  if (r.validTo) out = out.filter((o) => o.opens <= r.validTo);
  occCache.set(key, out);
  return out;
}

export function recurringStatus(state, recId, period) {
  const e = get(state, 'recurringLog', `${recId}|${period}`);
  return e ? e.status : 'offen';
}
// status: 'erledigt' | 'entfaellt' | null (= wieder offen)
export function setRecurringStatus(state, r, period, status, t = today()) {
  const id = `${r.id}|${period}`;
  if (!status) { remove(state, 'recurringLog', id); return; }
  upsert(state, 'recurringLog', id, { recId: r.id, goalId: r.goalId, period, status, day: t });
}

// Was ist an diesem Tag fällig (oder noch nachholbar)?
export function recurringForDay(state, day) {
  const out = [];
  for (const r of allRecurring(state)) {
    const g = getGoal(state, r.goalId);
    const occ = occurrences(r, g && g.quarters).find((o) => o.opens <= day && day <= o.closes);
    if (!occ) continue;
    const log = get(state, 'recurringLog', `${r.id}|${occ.period}`);
    out.push({ r, occ, status: log ? log.status : 'offen', overdue: occ.opens < day, on: log ? log.day : '' });
  }
  return out;
}

// ---------- Monats-/Wochen-Checks ----------
export function checkId(goalId, period) { return `${goalId}|${period}`; }
export function getCheck(state, goalId, period) { return get(state, 'checks', checkId(goalId, period)); }
export function setCheck(state, goalId, period, value, t = today()) {
  if (value == null) { remove(state, 'checks', checkId(goalId, period)); return; }
  upsert(state, 'checks', checkId(goalId, period), { goalId, period, value, answeredDay: t });
}

export function checkFrequency(goal) {
  if (goal.kind === 'monatscheck' || goal.kind === 'regelwerk') return 'monat';
  if (goal.kind === 'wochencheck') return 'woche';
  return null;
}

// Ab welchem Monat läuft der Check? Beim Typ "regelwerk" erst, wenn alle Teilschritte erledigt sind.
export function checkStartMonth(goal) {
  const first = monthKey(yearStart());
  if (goal.kind !== 'regelwerk') return first;
  if (!goal.done || !goal.doneDay) return null;
  const m = monthKey(goal.doneDay);
  return m < first ? first : m;
}

export function checkPeriods(goal) {
  const f = checkFrequency(goal);
  if (f === 'woche') return yearWeeks();
  if (f === 'monat') {
    const start = checkStartMonth(goal);
    return start ? yearMonths().filter((m) => m >= start) : [];
  }
  return [];
}

// Ab wann darf/soll ein Zeitraum beantwortet werden?
export function periodOpensOn(period) {
  if (period.includes('-W')) return addDays(weekMonday(period), 4); // Freitag
  return addDays(lastDayOfMonth(period), -4); // letzte 5 Tage des Monats
}

// Der Wochen-Check zum Zeitkonto beantwortet sich selbst: Die Brücke liest den Kontostand montags aus dem Morning Brief.
export function isAutoCheck(state, g) {
  return g.kind === 'wochencheck' && !g.placeholder && !!settings(state).notionUrl && /zeitkonto/i.test(`${g.title} ${g.question || ''}`);
}
// balances: { '2026-W51': Minuten }. Gibt die Zahl der Änderungen zurück.
// Automatische Einträge tragen den Zeitstempel 0: Eine eigene Antwort (auch eine zurückgenommene) gewinnt dadurch immer, auch vom anderen Gerät.
export function applyBalances(state, balances) {
  let n = 0;
  for (const g of goals(state)) {
    if (!isAutoCheck(state, g)) continue;
    for (const p of checkPeriods(g)) {
      if (!Number.isFinite(balances[p])) continue;
      const value = balances[p] >= 0 ? 'ja' : 'nein';
      const there = (state.collections.checks || {})[checkId(g.id, p)];
      if (there && (there.updatedAt !== 0 || there.value === value)) continue;
      setCheck(state, g.id, p, value, addDays(weekMonday(p), 7)); // fester Tag: auf allen Geräten derselbe Eintrag
      state.collections.checks[checkId(g.id, p)].updatedAt = 0;
      n++;
    }
  }
  return n;
}

// Fällige, noch offene Checks (inkl. verpasster), für die Karte im Reiter Bereiche.
export function dueChecks(state, t = today()) {
  const out = [];
  // Im Probelauf: Zeiträume, die vor seinem Start schon vorbei waren, nicht nachfordern.
  const since = (get(state, 'settings', 'main') || {}).probeSince || '';
  const closes = (p) => (p.includes('-W') ? addDays(weekMonday(p), 6) : lastDayOfMonth(p));
  for (const g of goals(state)) {
    if (g.placeholder || !checkFrequency(g) ) continue;
    const auto = isAutoCheck(state, g);
    for (const p of checkPeriods(g)) {
      if (periodOpensOn(p) > t) continue;
      if (auto && t < addDays(weekMonday(p), 8)) continue; // kommt montags von selbst; ab Dienstag doch von Hand
      if (p < String(YEAR) && since && closes(p) < since) continue;
      if (!getCheck(state, g.id, p)) out.push({ goal: g, period: p });
    }
  }
  return out;
}

export function currentPeriod(goal, t = today()) {
  return checkFrequency(goal) === 'woche' ? isoWeekKey(t) : monthKey(t);
}

// ---------- Bingo ----------
export const FREE_CELL = 12;
export function bingoCells(state) {
  const cells = [];
  for (let i = 0; i < 25; i++) {
    const c = get(state, 'bingo', `cell-${i}`);
    cells.push({ i, text: i === FREE_CELL ? 'Frei' : (c && c.text) || '', marked: i === FREE_CELL ? true : !!(c && c.marked) });
  }
  return cells;
}
export function toggleBingo(state, i, t = today()) {
  if (i === FREE_CELL) return;
  const c = get(state, 'bingo', `cell-${i}`) || {};
  upsert(state, 'bingo', `cell-${i}`, { text: c.text || '', marked: !c.marked, markedDay: !c.marked ? t : null });
}
export function setBingoText(state, i, text) {
  const c = get(state, 'bingo', `cell-${i}`) || {};
  upsert(state, 'bingo', `cell-${i}`, { text, marked: !!c.marked });
}

// ---------- Quartale / Quartals-Check ----------
export function quarterInfo(state, q) { return get(state, 'quarters', `Q${q}`) || { focus: '' }; }
export function setQuarterFocus(state, q, focus) { upsert(state, 'quarters', `Q${q}`, { focus }); }

export function reviewDone(state, q) { const r = get(state, 'reviews', `Q${q}`); return !!(r && r.done); }

// Quartals-Check ist ab 7 Tage vor Quartalsende fällig (Q4: ab 24.12.), bis er erledigt ist.
export function dueReview(state, t = today()) {
  for (let q = 1; q <= 4; q++) {
    const end = `${YEAR}-${String(q * 3).padStart(2, '0')}-${q === 1 || q === 4 ? '31' : '30'}`;
    if (t >= addDays(end, -7) && !reviewDone(state, q)) return q;
  }
  return 0;
}

export function saveReview(state, q, decisions, t = today()) {
  for (const [goalId, d] of Object.entries(decisions)) {
    upsert(state, 'reviewItems', `Q${q}|${goalId}`, { q, goalId, decision: d.decision, note: d.note || '' });
    if (d.decision === 'loslassen') updateGoal(state, goalId, { status: 'losgelassen' });
    if (d.newTitle) updateGoal(state, goalId, { title: d.newTitle });
  }
  upsert(state, 'reviews', `Q${q}`, { done: true, day: t });
}

// ---------- Einstellungen ----------
export function settings(state) {
  return { pomodoroWork: 25, pomodoroPause: 5, lastExportAt: 0, ...(get(state, 'settings', 'main') || {}) };
}
export function setSettings(state, data) {
  const cur = get(state, 'settings', 'main') || {};
  upsert(state, 'settings', 'main', { ...cur, ...data });
}

// ---------- Aufräumen ----------
// Testeinträge aus dem Prototyp entfernen (als gelöscht markieren, damit sie nicht zurückkommen).
export function cleanupPrototype(state) {
  let changed = false;
  for (const e of list(state, 'test')) { remove(state, 'test', e.id); changed = true; }
  return changed;
}
