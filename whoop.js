// WHOOP-Werte über die Brücke (Google Apps Script). Die App kennt keinen WHOOP-Schlüssel.
// Die Werte liegen bewusst nur im Arbeitsspeicher: WHOOP erlaubt keine dauerhaften Kopien.

import { call } from './notion.js';
import { dayKey, DAY_START_HOUR } from './dates.js';

const FRESH_MS = 30 * 60_000;
const WAIT_MS = 5 * 60_000; // solange WHOOP den Schlaf noch berechnet
const CONNECT_MS = 15_000; // während der Anmeldung bei WHOOP
const EMPTY = { data: null, at: 0, dataAt: 0, error: '', connected: null }; // at: letzter Versuch, dataAt: Stand der Werte
let mem = { ...EMPTY };
let gen = 0; // zählt clear(): Antworten auf ältere Anfragen werden verworfen

export function cached() { return mem; }
export function clear() { gen++; mem = { ...EMPTY }; }

const num = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const iso = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : '');
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const idOf = (v) => (/^[A-Za-z0-9-]{1,60}$/.test(String(v ?? '')) ? String(v) : '');
const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n).filter((x) => x && typeof x === 'object') : []);

// Tag eines Zeitpunkts in der Zeitzone der Aufzeichnung (Tageswechsel um 3 Uhr wie in der App)
export function dayOf(time, tz) {
  const ms = Date.parse(time);
  if (Number.isNaN(ms)) return '';
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(tz || '');
  if (!m) return dayKey(new Date(ms - DAY_START_HOUR * 3600_000));
  const off = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000;
  return new Date(ms + off - DAY_START_HOUR * 3600_000).toISOString().slice(0, 10);
}

export function clean(d) {
  const scored = (x) => x.state === 'SCORED';
  return {
    recoveries: arr(d.recoveries, 10).map((r) => ({
      sleepId: idOf(r.sleepId), state: str(r.state, 20),
      score: scored(r) ? num(r.score, 0, 100) : null, hrv: scored(r) ? num(r.hrv, 0, 1000) : null, rhr: scored(r) ? num(r.rhr, 10, 250) : null,
    })),
    sleeps: arr(d.sleeps, 10).filter((s) => idOf(s.id) && iso(s.end)).map((s) => ({
      id: idOf(s.id), day: dayOf(s.end, s.tz), nap: s.nap === true, state: str(s.state, 20),
      perf: scored(s) ? num(s.perf, 0, 100) : null, asleep: scored(s) ? num(s.asleep, 1, 86_400_000) : null,
    })),
    strain: d.cycle && typeof d.cycle === 'object' && !d.cycle.end && scored(d.cycle) ? num(d.cycle.strain, 0, 21) : null,
    workouts: arr(d.workouts, 25).filter((w) => idOf(w.id) && iso(w.start) && iso(w.end)).map((w) => ({
      id: idOf(w.id), day: dayOf(w.start, w.tz), min: Math.max(0, Math.round((Date.parse(w.end) - Date.parse(w.start)) / 60_000)),
      sport: str(w.sport, 60), strain: scored(w) ? num(w.strain, 0, 21) : null, hr: scored(w) ? num(w.hr, 20, 260) : null,
      km: scored(w) && num(w.meter, 100, 500_000) != null ? Math.round(w.meter / 10) / 100 : null,
    })),
  };
}

// Was gilt für heute? status: 'da' | 'wartet' (WHOOP rechnet noch) | 'fehlt' (nichts erfasst oder nicht messbar)
export function todayView(data, t, hour) {
  const none = { status: 'fehlt', recovery: null, hrv: null, rhr: null, sleep: null, asleep: null, strain: null };
  if (!data) return none;
  const sleep = data.sleeps.filter((s) => !s.nap && s.day === t).sort((a, b) => (b.asleep || 0) - (a.asleep || 0))[0];
  if (!sleep) return { ...none, status: hour >= 3 && hour < 13 ? 'wartet' : 'fehlt' };
  const rec = data.recoveries.find((r) => r.sleepId === sleep.id) || null;
  const waiting = sleep.state === 'PENDING_SCORE' || (rec ? rec.state === 'PENDING_SCORE' : sleep.state === 'SCORED' && hour < 13);
  const any = sleep.perf != null || (rec && rec.score != null);
  return {
    status: waiting ? 'wartet' : any ? 'da' : 'fehlt',
    recovery: rec ? rec.score : null, hrv: rec ? rec.hrv : null, rhr: rec ? rec.rhr : null,
    sleep: sleep.perf, asleep: sleep.asleep, strain: data.strain,
  };
}

// connecting: Anmeldung bei WHOOP läuft, das Ergebnis soll schnell sichtbar werden
export function due(t, hour, connecting = false) {
  const age = Date.now() - mem.at;
  if (!mem.at || age > FRESH_MS) return true;
  if (connecting) return age > CONNECT_MS;
  return age > WAIT_MS && (!!mem.error || mem.connected === false || (!!mem.data && todayView(mem.data, t, hour).status === 'wartet'));
}

// Gibt null zurück, wenn inzwischen getrennt oder neu verbunden wurde.
export async function refresh(url, token) {
  const mine = gen;
  try {
    const d = await call(url, { action: 'whoop', token });
    if (mine !== gen) return null;
    mem = d.connected === true
      ? { data: clean(d), at: Date.now(), dataAt: Date.now(), error: d.partial === true ? 'WHOOP hat gerade nicht alle Werte geliefert.' : '', connected: true }
      : { ...EMPTY, at: Date.now(), connected: false };
    return mem;
  } catch (e) {
    if (mine !== gen) return null;
    const old = /Unbekannte Aktion/.test(e.message);
    mem = { ...mem, at: Date.now(), error: old ? 'Das Google-Skript kennt WHOOP noch nicht. Bitte dort den neuen Code einfügen und eine neue Version bereitstellen.' : e.message };
    throw new Error(mem.error);
  }
}

export async function connectUrl(url, token) {
  let d;
  try { d = await call(url, { action: 'whoop-connect', token, self: url }); } catch (e) {
    throw new Error(/Unbekannte Aktion/.test(e.message) ? 'Das Google-Skript kennt WHOOP noch nicht. Bitte erst den neuen Code einfügen.' : e.message);
  }
  if (typeof d.url !== 'string' || !d.url.startsWith('https://api.prod.whoop.com/oauth/')) throw new Error('Unerwartete Antwort der Brücke.');
  return d.url;
}
export async function disconnect(url, token) {
  const d = await call(url, { action: 'whoop-disconnect', token });
  clear();
  return d.revoked !== false;
}

// ---------- Läufe als Vorschlag ----------
const RUN_RE = /run|jog|lauf/i;
export function isRun(w) { return RUN_RE.test(w.sport); }

// Läufe der letzten 7 Tage, die noch nicht eingetragen sind. entries: Mengen-Einträge des km-Ziels.
// Als eingetragen gilt: schon übernommen (run = Trainings-ID) oder am selben Tag von Hand mit ähnlicher Strecke.
export function runSuggestions(data, entries, { from, to, hidden = [] }) {
  if (!data) return [];
  const byHand = entries.filter((e) => !e.run).map((e) => ({ day: e.day, km: e.amount }));
  // Läufe mit Strecke zuerst zuordnen, sonst verbraucht ein Lauf ohne Strecke den passenden Eintrag
  const order = [...data.workouts].sort((a, b) => (a.km == null) - (b.km == null));
  return order.filter((w) => {
    if (!isRun(w) || w.day < from || w.day > to || hidden.includes(w.id) || entries.some((e) => e.run === w.id)) return false;
    const i = byHand.findIndex((e) => e.day === w.day && (w.km == null || Math.abs(e.km - w.km) <= Math.max(0.5, w.km * 0.1)));
    if (i >= 0) { byHand.splice(i, 1); return false; }
    return true;
  }).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

const SPORTS = {
  running: 'Laufen', 'trail running': 'Trailrunning', cycling: 'Radfahren', 'mountain biking': 'Mountainbike', swimming: 'Schwimmen', walking: 'Gehen',
  'strength trainer': 'Krafttraining', weightlifting: 'Krafttraining', powerlifting: 'Krafttraining', 'functional fitness': 'Functional Fitness',
  handball: 'Handball', soccer: 'Fußball', basketball: 'Basketball', volleyball: 'Volleyball', tennis: 'Tennis', yoga: 'Yoga', pilates: 'Pilates',
  'hiking/rucking': 'Wandern', hiking: 'Wandern', rowing: 'Rudern', stretching: 'Dehnen', sauna: 'Sauna', 'ice bath': 'Eisbad', meditation: 'Meditation', activity: 'Aktivität',
};
export function sportName(s) {
  const k = s.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return SPORTS[k] || (k ? k[0].toUpperCase() + k.slice(1) : 'Training');
}
