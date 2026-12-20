// Trainings aus den Google-Kalendern „Sport“ und „Runna“ (über das eigene Google-Skript, nur lesend) und der Abgleich mit WHOOP.
// Die Termine liegen nur als Zwischenspeicher auf dem Gerät. Synchronisiert wird nur, was abgehakt oder gestrichen ist.

import { call } from './notion.js';
import { loadJSON, saveJSON } from './store.js';
import { addDays, dayKey, DAY_START_HOUR } from './dates.js';
import { sessionsForDay, markByWorkout, calendarStart } from './model.js';

const FRESH_MS = 10 * 60_000;
export function cached() { return { events: [], at: 0, triedAt: 0, error: '', ...loadJSON('training', {}) }; }
let gen = 0; // zählt clear(): eine Antwort, die nach dem Abmelden ankommt, wird verworfen
export function clear() { gen++; saveJSON('training', {}); }
export function due() { const c = cached(); return Date.now() - c.triedAt > (c.error ? 60_000 : FRESH_MS); } // nach einem Fehler schneller wieder
export function fresh() { return Date.now() - cached().at <= FRESH_MS; }

const HANDBALL = /handball|\u{1F93E}/iu;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// „🏃 5 km Dauerlauf - 5 km“ → „5 km Dauerlauf“, „🏃 Intervalle - 4,5 km“ → „Intervalle · 4,5 km“
function labelOf(title) {
  const t = title.replace(/\s+/g, ' ').replace(/^\s*\u{1F3C3}\S*\s*/u, '').trim();
  return t.replace(/ - ([\d.,]+ km)$/, (_, km, at) => (t.slice(0, at).includes(km) ? '' : ` · ${km}`)).slice(0, 60) || 'Training';
}
// Aus dem Skript: i Kennung, t Titel, s/e Beginn und Ende, o optional, h Handball, d Tag (nur ganztägige), p schon gelaufen (nur Runna)
export function clean(list) {
  return (Array.isArray(list) ? list : []).slice(0, 1500)
    .filter((e) => e && /^[0-9a-f]{16}$/.test(e.i) && typeof e.t === 'string' && Number.isFinite(e.s) && Number.isFinite(e.e) && e.e > e.s && !(e.p === true && e.e - e.s < 10 * 60_000))
    .sort((a, b) => a.s - b.s)
    .map((e) => ({
      id: e.i, label: labelOf(e.t), from: DAY.test(e.d) ? null : e.s, to: DAY.test(e.d) ? null : e.e,
      optional: e.o === true || e.p === true, past: e.p === true, run: kindOf(e.t) === 'lauf' && !HANDBALL.test(e.t), ball: HANDBALL.test(e.t) || (e.h === true && !kindOf(e.t)), day: DAY.test(e.d) ? e.d : dayKey(new Date(e.s - DAY_START_HOUR * 3600_000)),
    }));
}

// Tag → Termine. Die Kennung bleibt gleich, wenn sich nur Uhrzeit oder Titel ändern.
export function byDay(events) {
  const out = {};
  for (const e of events) {
    const list = out[e.day] || (out[e.day] = []);
    const same = list.filter((x) => x.id === e.id).length;
    list.push({ ...e, key: `kal:${e.id}${same ? `.${same + 1}` : ''}|${e.day}` });
  }
  return out;
}

export async function refresh(url, token) {
  const mine = gen;
  try {
    const d = await call(url, { action: 'training', v: 2, token });
    if (mine !== gen) return;
    saveJSON('training', { events: clean(d.events), at: Date.now(), triedAt: Date.now(), error: '' });
  } catch (e) {
    if (mine !== gen) return;
    const error = /Unbekannte Aktion/.test(e.message) ? `Unter der Adresse, die diese App aufruft (Ende: …${url.slice(-13, -5)}/exec), läuft noch der alte Code. Bitte im Google-Skript unter „Bereitstellungen verwalten“ genau diese Bereitstellung auf „Neue Version“ stellen.` : e.message;
    saveJSON('training', { ...cached(), triedAt: Date.now(), error });
    throw new Error(error);
  }
}

// ---------- Abgleich mit WHOOP ----------
const KINDS = [['lauf', /\brun(?!d)|running|jog|lauf|\u{1F3C3}/iu], ['ball', HANDBALL], ['kraft', /gym|kraft|strength|weight ?lift|power ?lift|functional|push|pull|beine|oberk|unterk/i], ['rad', /cycling|\bbik|\brad/i], ['schwimmen', /swim|schwimm/i], ['yoga', /yoga/i]];
export function kindOf(text) { const hit = KINDS.find(([, re]) => re.test(text.replace(/[_-]+/g, ' '))); return hit ? hit[0] : ''; }
const GENTLE = /walk|sauna|meditat|stretch|ice|commut/i; // zählt nie allein über die Uhrzeit

const sessionKind = (s) => (s.run ? 'lauf' : s.ball ? 'ball' : kindOf(s.label));
const overlap = (s, w) => (s.from ? Math.max(0, Math.min(s.to, w.to) - Math.max(s.from, w.from)) / (s.to - s.from) : 0);
const longEnough = (s, w) => w.min >= 20 || (!!s.from && w.min * 60_000 >= (s.to - s.from) / 2);

// Ordnet Termine und WHOOP-Trainings einander zu, das beste Paar zuerst (meiste Überschneidung, dann nächste Startzeit).
// Verbrauchte Trainings verschwinden aus left. Gibt die zugeordneten Termine zurück.
function assign(sessions, left, fits) {
  const pairs = sessions.flatMap((s) => left.filter((w) => fits(s, w)).map((w) => ({ s, w, o: overlap(s, w), gap: s.from ? Math.abs(s.from - w.from) : 0 })));
  pairs.sort((a, b) => b.o - a.o || a.gap - b.gap);
  const hit = new Set();
  for (const { s, w } of pairs) {
    if (hit.has(s) || !left.includes(w)) continue;
    hit.add(s);
    left.splice(left.indexOf(w), 1);
  }
  return hit;
}

// Hakt geplante Trainings ab, zu denen WHOOP am selben Tag ein passendes Training hat: gleiche Sportart
// oder mindestens die halbe Termindauer. Was schon von Hand beantwortet ist, bleibt. Gibt die Zahl neuer Haken zurück.
export function matchDone(state, workouts, t) {
  const since = calendarStart(state);
  if (!since) return 0;
  const sameKind = (s, w) => sessionKind(s) !== '' && kindOf(w.sport) === sessionKind(s) && longEnough(s, w);
  const sameTime = (s, w) => overlap(s, w) >= 0.5 && !GENTLE.test(w.sport);
  let n = 0;
  for (let day = addDays(t, -6); day <= t; day = addDays(day, 1)) {
    if (day < since) continue;
    const left = workouts.filter((w) => w.day === day && w.min >= 10);
    if (!left.length) continue;
    const all = sessionsForDay(state, day).filter((s) => s.logId);
    for (const list of [all.filter((s) => s.done), all.filter((s) => !s.done && !s.touched)]) { // Abgehaktes verbraucht sein Training zuerst
      const first = assign(list, left, sameKind);
      const second = assign(list.filter((s) => !first.has(s)), left, sameTime);
      for (const s of [...first, ...second]) if (!s.done && markByWorkout(state, s)) n++;
    }
  }
  return n;
}
