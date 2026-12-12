// Datumslogik: Tageswechsel um 3 Uhr, simuliertes Datum für Tests (?testdatum=2027-05-10 oder 2027-05-10T08:30).
// Alle Tage werden als Schlüssel "JJJJ-MM-TT" in Ortszeit geführt.

export const YEAR = 2027;
export const DAY_START_HOUR = 3;
export const HABIT_TARGET_DAYS = 292; // 80 % von 365

let sim = null;

export function initClock(search = (typeof location !== 'undefined' ? location.search : '')) {
  sim = null;
  const q = new URLSearchParams(search);
  const p = q.has('demo') ? '2027-06-16T09:30' : q.get('testdatum');
  if (!p) return;
  const d = new Date(p.length <= 10 ? `${p}T12:00:00` : p);
  if (!isNaN(d)) sim = { base: d.getTime(), started: Date.now() };
}

export function setSimulatedNow(ms) { sim = ms == null ? null : { base: ms, started: Date.now() }; }
export function isSimulated() { return !!sim; }

export function nowMs() {
  return sim ? sim.base + (Date.now() - sim.started) : Date.now();
}

const pad = (n) => String(n).padStart(2, '0');

export function dayKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

// "Heute" im Sinne der App: bis 2:59 Uhr zählt noch zum Vortag.
export function today() {
  return dayKey(new Date(nowMs() - DAY_START_HOUR * 3600_000));
}

export function addDays(key, n) {
  const d = parseDay(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

// Anzahl Tage von a nach b (b - a).
export function diffDays(a, b) {
  return Math.round((parseDay(b) - parseDay(a)) / 86_400_000);
}

// 1 = Montag … 7 = Sonntag
export function weekday(key) {
  const w = parseDay(key).getDay();
  return w === 0 ? 7 : w;
}

export const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function monthKey(key) { return key.slice(0, 7); }

export function lastDayOfMonth(mKey) {
  const [y, m] = mKey.split('-').map(Number);
  return dayKey(new Date(y, m, 0, 12));
}

// ISO-Woche, z. B. "2027-W05". Jede Woche beginnt am Montag.
export function isoWeekKey(key) {
  const d = parseDay(key);
  const wd = weekday(key);
  d.setDate(d.getDate() + 4 - wd); // Donnerstag der Woche
  const isoYear = d.getFullYear();
  const jan1 = new Date(isoYear, 0, 1, 12);
  const week = Math.floor(Math.round((d - jan1) / 86_400_000) / 7) + 1; // runden wegen Sommerzeit
  return `${isoYear}-W${pad(week)}`;
}

// Montag einer ISO-Woche
export function weekMonday(wKey) {
  const [y, w] = wKey.split('-W').map(Number);
  const jan4 = new Date(y, 0, 4, 12);
  const wd = jan4.getDay() === 0 ? 7 : jan4.getDay();
  jan4.setDate(jan4.getDate() - (wd - 1) + (w - 1) * 7);
  return dayKey(jan4);
}

// Probelauf: Im Dezember davor zählt schon alles mit, als liefe das Jahr bereits.
// Ab dem 1. Januar endet er von selbst, dann zählt nur noch das echte Jahr.
export const START = `${YEAR}-01-01`;
export const PROBE_START = `${YEAR - 1}-12-01`;
let probeOn = false;
let probeT = null; // nur für Tests: festes "heute"
let probeFrom = PROBE_START;
// since: Tag, an dem der Probelauf gestartet wurde – ab dann wird gezählt (frühestens 1. Dezember)
export function setProbe(on, t = null, since = null) {
  probeOn = !!on; probeT = t;
  probeFrom = typeof since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(since) && since > PROBE_START && since < START && since <= (t || today()) ? since : PROBE_START;
}
// Wird bei jedem Aufruf neu bewertet, damit der Probelauf am 1. Januar sofort endet.
export function probeActive() { return probeOn && (probeT || today()) < START; }

export function yearStart() { return probeActive() ? probeFrom : START; }
export function yearEnd() { return `${YEAR}-12-31`; }

export function inYear(key) { return key >= yearStart() && key <= yearEnd(); }

export function yearDays() {
  const out = [];
  for (let k = yearStart(); k <= yearEnd(); k = addDays(k, 1)) out.push(k);
  return out;
}

export function yearMonths() {
  const months = Array.from({ length: 12 }, (_, i) => `${YEAR}-${pad(i + 1)}`);
  return probeActive() ? [`${YEAR - 1}-12`, ...months] : months;
}

// Die 52 ISO-Wochen, die 2027 zugeordnet sind (1.–3. Januar gehören zur letzten Woche 2026).
export function yearWeeks() {
  const weeks = Array.from({ length: 52 }, (_, i) => `${YEAR}-W${pad(i + 1)}`);
  if (!probeActive()) return weeks;
  const probe = [];
  for (let d = yearStart(); d < START; d = addDays(d, 7)) probe.push(isoWeekKey(d));
  const last = isoWeekKey(addDays(START, -1));
  if (!probe.includes(last)) probe.push(last);
  return [...probe, ...weeks];
}

export const QUARTERS = [
  { q: 1, label: 'Q1', months: 'Januar – März', start: `${YEAR}-01-01`, end: `${YEAR}-03-31` },
  { q: 2, label: 'Q2', months: 'April – Juni', start: `${YEAR}-04-01`, end: `${YEAR}-06-30` },
  { q: 3, label: 'Q3', months: 'Juli – September', start: `${YEAR}-07-01`, end: `${YEAR}-09-30` },
  { q: 4, label: 'Q4', months: 'Oktober – Dezember', start: `${YEAR}-10-01`, end: `${YEAR}-12-31` },
];

// 0 = vor 2027, 1–4 = Quartal, 5 = nach 2027. Der Probelauf im Dezember zählt als Q1.
export function quarterOf(key) {
  if (key < START) return key >= yearStart() ? 1 : 0;
  if (key > yearEnd()) return 5;
  return Math.floor((Number(key.slice(5, 7)) - 1) / 3) + 1;
}

// Wie viele Tage von 2027 sind vorbei (vollständig abgeschlossen)?
export function daysElapsed(t = today()) {
  if (t < yearStart()) return 0;
  if (t > yearEnd()) return 365;
  return diffDays(yearStart(), t); // heute läuft noch
}

export function daysUntilStart(t = today()) {
  return Math.max(0, diffDays(t, START));
}

export function fmtDay(key, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return parseDay(key).toLocaleDateString('de-DE', opts);
}

export function fmtMonth(mKey) {
  return MONTHS[Number(mKey.slice(5, 7)) - 1];
}

export function fmtWeek(wKey) {
  const mon = weekMonday(wKey);
  return `KW ${Number(wKey.slice(-2))} (${fmtDay(mon, { day: 'numeric', month: 'numeric' })} – ${fmtDay(addDays(mon, 6), { day: 'numeric', month: 'numeric' })})`;
}
