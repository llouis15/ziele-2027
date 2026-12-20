// Kennzahlen: Fortschritt pro Ziel und gesamt, aktive Tage, Serie mit Joker, Training, Bingo.

import { list } from './store.js';
import {
  today, inYear, yearDays, YEAR, yearStart, yearEnd, daysElapsed, isoWeekKey, addDays, HABIT_TARGET_DAYS,
} from './dates.js';
import {
  goals, stepsOfGoal, sessionsForDay, checkPeriods, getCheck, bingoCells, habitDone,
  recurringOfGoal, occurrences, recurringStatus, getGoal, calendarStart, calendarLoaded, calendarLogs,
} from './model.js';

// Erledigte Notion-Aufgaben pro Tag (kommen nicht aus dem Sync, sondern direkt von der Notion-Brücke).
let externalDays = {};
export function setExternalDays(map) { externalDays = map || {}; }

// Wie viel wurde an jedem Tag 2027 erledigt? Map Tag → Anzahl (für Heatmap, aktive Tage, Serie).
export function dayCounts(state) {
  const m = new Map();
  const add = (d, n = 1) => { if (d && inYear(d)) m.set(d, (m.get(d) || 0) + n); };
  for (const h of list(state, 'habitLog')) if (h.done) add(h.day);
  for (const s of list(state, 'steps')) if (s.done) add(s.doneDay);
  for (const l of list(state, 'trainingLog')) if (l.status === 'erledigt') add(l.id.split('|')[1]);
  for (const x of list(state, 'trainingExtra')) if (x.done) add(x.day);
  for (const c of list(state, 'checks')) add(c.answeredDay);
  for (const g of list(state, 'goals')) if (g.done) add(g.doneDay);
  for (const r of list(state, 'recurringLog')) if (r.status === 'erledigt') add(r.day);
  for (const a of list(state, 'amountLog')) add(a.day);
  for (const [d, n] of Object.entries(externalDays)) add(d, Number(n) || 0);
  return m;
}

// Alle Tage 2027, an denen irgendetwas abgehakt wurde.
export function activeDays(state) {
  const days = new Set();
  for (const [d, n] of dayCounts(state)) if (n > 0) days.add(d);
  return days;
}

// Heatmap-Stufe 0–5 aus der Anzahl
export function heatLevel(n) {
  if (!n) return 0;
  if (n === 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  if (n <= 5) return 4;
  return 5;
}

// Was wurde an einem Tag erledigt? Liste von Texten für die Tagesansicht.
export function dayDetails(state, day) {
  const out = [];
  const gTitle = (id) => { const g = getGoal(state, id); return g ? (g.habitLabel || g.title) : ''; };
  for (const h of list(state, 'habitLog')) if (h.done && h.day === day) out.push(`Gewohnheit: ${gTitle(h.goalId)}`);
  for (const s of list(state, 'steps')) if (s.done && s.doneDay === day) out.push(`Teilschritt: ${s.text}`);
  for (const ss of sessionsForDay(state, day)) if (ss.done) out.push(`Training: ${ss.label}`);
  for (const r of list(state, 'recurringLog')) {
    if (r.status !== 'erledigt' || r.day !== day) continue;
    const rec = list(state, 'recurring').find((x) => x.id === r.recId);
    out.push(`Wiederkehrend: ${rec ? rec.text : gTitle(r.goalId)}`);
  }
  for (const c of list(state, 'checks')) if (c.answeredDay === day) out.push(`Check: ${gTitle(c.goalId)} – ${c.value === 'ja' ? 'Ja' : 'Nein'}`);
  for (const g of list(state, 'goals')) if (g.done && g.doneDay === day) out.push(`Ziel erreicht: ${g.title}`);
  for (const a of list(state, 'amountLog')) {
    if (a.day !== day) continue;
    const g = getGoal(state, a.goalId);
    out.push(`${g ? (g.habitLabel || 'Menge') : 'Menge'}: ${fmtAmount(a.amount)} ${g ? (g.unit || '') : ''}`.trim());
  }
  const n = Number(externalDays[day]) || 0;
  if (n) out.push(`${n} Notion-${n === 1 ? 'Aufgabe' : 'Aufgaben'}`);
  return out;
}

// ---------- Wiederkehrende Aufgaben eines Ziels ----------
// Ziel: 80 % der Termine im Jahr ("entfällt" zählt nicht mit).
export function recurringStats(state, goalId) {
  const recs = recurringOfGoal(state, goalId, { all: true });
  const g = getGoal(state, goalId);
  let total = 0;
  let skipped = 0;
  let done = 0;
  for (const r of recs) {
    for (const o of occurrences(r, g && g.quarters)) {
      total++;
      const st = recurringStatus(state, r.id, o.period);
      if (st === 'entfaellt') skipped++;
      else if (st === 'erledigt') done++;
    }
  }
  const need = Math.ceil((total - skipped) * 0.8);
  return { count: recs.length, total, skipped, done, need, share: need ? Math.min(1, done / need) : 0 };
}

// "12/14": aktive Tage / bisherige Tage 2027 (inkl. heute).
export function activeRatio(state, t = today()) {
  if (t < yearStart()) return { active: 0, total: 0 };
  const total = Math.min(365, daysElapsed(t) + 1);
  const end = t > yearEnd() ? yearEnd() : t;
  let active = 0;
  for (const d of activeDays(state)) if (d <= end) active++;
  return { active, total };
}

// Serie mit Joker: pro Kalenderwoche (Mo–So) darf ein Tag fehlen, ohne dass die Serie reißt.
// Ein noch offener heutiger Tag bricht die Serie nicht. Gezählt werden alle Tage der Serie.
export function streak(state, t = today()) {
  const active = activeDays(state);
  if (t < yearStart()) return { current: 0, longest: 0 };
  const end = t > yearEnd() ? yearEnd() : t;
  let run = 0;
  let longest = 0;
  let jokerWeek = null;
  let pendingJoker = 0; // Jokertage am Ende einer Serie zählen erst, wenn danach wieder ein aktiver Tag kommt
  for (let d = yearStart(); d <= end; d = addDays(d, 1)) {
    const wk = isoWeekKey(d);
    if (active.has(d)) {
      run += 1 + pendingJoker;
      pendingJoker = 0;
    } else if (d === end) {
      // heute noch offen → Serie bleibt stehen
    } else if (run > 0 && jokerWeek !== wk) {
      jokerWeek = wk;
      pendingJoker += 1;
    } else {
      run = 0;
      pendingJoker = 0;
    }
    longest = Math.max(longest, run);
  }
  return { current: run, longest };
}

// ---------- Training ----------
// Optionale Trainings zählen nur, wenn sie gemacht wurden: auslassen kostet nichts.
export function trainingStats(state, t = today()) {
  let plannedYear = 0;
  let plannedToDate = 0;
  let doneToDate = 0;
  let doneYear = 0;
  const index = calendarLogs(state);
  for (const d of yearDays()) {
    const ss = sessionsForDay(state, d, index).filter((s) => !s.optional || s.done);
    plannedYear += ss.length;
    const done = ss.filter((s) => s.done).length;
    doneYear += done;
    if (d <= t) {
      plannedToDate += ss.length;
      doneToDate += done;
    }
  }
  return { plannedYear, plannedToDate, doneToDate, doneYear };
}

// ---------- Fortschritt pro Ziel (0–100) ----------
export function goalProgress(state, g, t = today(), cache = {}) {
  const base = baseProgress(state, g, t, cache);
  if (base.pct == null || g.kind === 'wiederkehrend') return base; // dort sind die Aufgaben schon der ganze Fortschritt
  const rs = recurringStats(state, g.id);
  if (!rs.count || rs.total - rs.skipped === 0) return base; // keine möglichen Termine → zählt nicht
  const text = `${base.text} · Wiederkehrend ${rs.done} von ${rs.need}`;
  if (g.kind === 'meilenstein' && g.done) return { pct: 100, text };
  return { pct: (base.pct + rs.share * 100) / 2, text };
}

function baseProgress(state, g, t, cache) {
  if (g.placeholder) return { pct: null, text: 'Platzhalter – wird beim Quartals-Check festgelegt' };
  const steps = stepsOfGoal(state, g.id, { all: true });
  const stepsDone = steps.filter((s) => s.done).length;
  const stepShare = steps.length ? stepsDone / steps.length : 0;

  switch (g.kind) {
    case 'gewohnheit': {
      let n = 0;
      let min = 0;
      for (const h of list(state, 'habitLog')) {
        if (h.goalId !== g.id || !inYear(h.day)) continue;
        if (h.done) n++;
        min += h.minutes || 0;
      }
      return { pct: Math.min(100, (n / HABIT_TARGET_DAYS) * 100), text: `${n} von ${HABIT_TARGET_DAYS} Tagen${min ? ` · ${min < 60 ? `${min} Min.` : `${fmtAmount(Math.round(min / 6) / 10)} Std.`}` : ''}` };
    }
    case 'wiederkehrend': { // keine Kachel, nur die Aufgaben unter „Wiederkehrend“ zählen
      const rs = recurringStats(state, g.id);
      if (!rs.count) return { pct: 0, text: 'Noch keine wiederkehrende Aufgabe angelegt' };
      return { pct: rs.share * 100, text: rs.need ? `${rs.done} von ${rs.need} nötigen Terminen` : 'Keine Termine in diesem Jahr' };
    }
    case 'training': {
      const ts = cache.training || (cache.training = trainingStats(state, t));
      if (calendarStart(state) && !calendarLoaded()) return { pct: 0, text: 'Trainings aus dem Kalender werden noch geladen' };
      if (!ts.plannedYear) return { pct: 0, text: calendarStart(state) ? 'Noch keine Trainings im Kalender' : 'Noch kein Wochenplan angelegt' };
      const need = Math.ceil(ts.plannedYear * 0.8);
      const quote = ts.plannedToDate ? Math.round((ts.doneToDate / ts.plannedToDate) * 100) : 0;
      return {
        pct: Math.min(100, (ts.doneYear / need) * 100),
        text: `${ts.doneYear} von ${need} nötigen Trainings · bisher ${ts.doneToDate}/${ts.plannedToDate} (${quote} %)`,
      };
    }
    case 'menge': {
      const target = Number(g.target) || 0;
      const unit = g.unit || '';
      let sum = 0;
      for (const a of list(state, 'amountLog')) if (a.goalId === g.id && inYear(a.day)) sum += a.amount;
      if (!target) return { pct: 0, text: `${fmtAmount(sum)} ${unit} · Ziel noch nicht festgelegt` };
      const elapsed = t < `${YEAR}-01-01` ? 0 : Math.min(365, daysElapsed(t) + 1); // im Probelauf kein Plan-Wert
      const plan = Math.round((target * elapsed) / 365);
      return {
        pct: Math.min(100, (sum / target) * 100),
        text: `${fmtAmount(sum)} von ${fmtAmount(target)} ${unit}${elapsed ? ` · im Plan wären ${fmtAmount(plan)}` : ''}`,
      };
    }
    case 'monatscheck':
    case 'wochencheck': {
      const periods = checkPeriods(g);
      const yes = periods.filter((p) => { const c = getCheck(state, g.id, p); return c && c.value === 'ja'; }).length;
      const total = periods.length; // 12 bzw. 52, im Probelauf plus Dezember
      const unit = g.kind === 'monatscheck' ? 'Monaten' : 'Wochen';
      return { pct: total ? Math.min(100, (yes / total) * 100) : 0, text: `Ja in ${yes} von ${total} ${unit}` };
    }
    case 'regelwerk': {
      const periods = checkPeriods(g);
      const yes = periods.filter((p) => { const c = getCheck(state, g.id, p); return c && c.value === 'ja'; }).length;
      const rulePart = g.done ? 1 : stepShare;
      const checkPart = periods.length ? yes / periods.length : 0;
      const text = g.done
        ? `Teilschritte erledigt · Ja in ${yes} von ${periods.length} Monaten`
        : `${stepsDone} von ${steps.length} Teilschritten, danach Monats-Check`;
      return { pct: ((rulePart + checkPart) / 2) * 100, text };
    }
    default: { // meilenstein
      if (g.done) return { pct: 100, text: 'Erreicht' };
      const pct = steps.length ? Math.min(99, stepShare * 100) : 0;
      return { pct, text: `${stepsDone} von ${steps.length} Teilschritten` };
    }
  }
}

export function overallProgress(state, t = today()) {
  const cache = {};
  const vals = goals(state)
    .map((g) => goalProgress(state, g, t, cache).pct)
    .filter((p) => p != null);
  if (!vals.length) return 0;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

export function areaProgress(state, areaId, t = today(), cache = {}) {
  const vals = goals(state)
    .filter((g) => g.areaId === areaId)
    .map((g) => goalProgress(state, g, t, cache).pct)
    .filter((p) => p != null);
  if (!vals.length) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

export function stepsDoneCount(state) {
  return list(state, 'steps').filter((s) => s.done).length;
}

export function fmtAmount(n) {
  return Number(n || 0).toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

// ---------- Bingo ----------
export const BINGO_LINES = (() => {
  const L = [];
  for (let r = 0; r < 5; r++) L.push([0, 1, 2, 3, 4].map((c) => r * 5 + c));
  for (let c = 0; c < 5; c++) L.push([0, 1, 2, 3, 4].map((r) => r * 5 + c));
  L.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);
  return L;
})();

export function bingoStatus(state) {
  const cells = bingoCells(state);
  const lines = BINGO_LINES.filter((line) => line.every((i) => cells[i].marked));
  const marked = cells.filter((c) => c.marked && c.i !== 12).length;
  return { cells, lines, marked, winCells: new Set(lines.flat()) };
}

export { habitDone };
