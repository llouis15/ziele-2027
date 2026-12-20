// Demo-Modus: erfundene Beispieldaten zum Vorzeigen der App (keine echte Person, nichts aus dem eigenen Stand).
// Aufruf über ?demo – eigener Speicherbereich, kein Sync, kein Notion. Simuliertes Datum: 16. Juni 2027.

import { emptyState } from './store.js';
import * as D from './dates.js';
import * as M from './model.js';

export const DEMO_NOW = '2027-06-16T09:30:00';
export const DEMO_TODAY = '2027-06-16';

// Fester Zufall, damit die Demo bei jedem Start gleich aussieht
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildDemo() {
  const r = rng(2027);
  const s = emptyState();
  const T0 = '2026-12-20';
  const end = D.addDays(DEMO_TODAY, -1); // bis gestern ist alles eingetragen
  const days = [];
  for (let d = '2027-01-01'; d <= end; d = D.addDays(d, 1)) days.push(d);
  const goal = (area, data, steps = []) => {
    const g = M.addGoal(s, { areaId: area.id, ...data }, T0);
    const ids = steps.map(([text, size]) => M.addStep(s, g.id, text, size).id);
    return { g, ids };
  };
  const doSteps = (ids, dates) => dates.forEach((d, i) => { if (d) M.setStepDone(s, ids[i], true, d); });

  // ---------- Gesundheit ----------
  const ges = M.addArea(s, 'Gesundheit');
  const lauf = goal(ges, {
    title: 'Ich bin 2027 mindestens 1.000 km gelaufen.', kind: 'menge', unit: 'km', target: 1000, habitLabel: 'Laufen',
    measure: 'Kilometer nach jedem Lauf eintragen, etwa 20 km pro Woche.',
  }).g;
  const train = goal(ges, {
    title: 'Ich gehe jede Woche dreimal zum Training: Kraft, Schwimmen, Yoga.', kind: 'training',
    measure: 'Trainings aus dem Wochenplan abhaken.',
  }).g;
  M.addPlanEntry(s, 1, 'Krafttraining', T0);
  M.addPlanEntry(s, 3, 'Schwimmen', T0);
  M.addPlanEntry(s, 5, 'Yoga', T0);
  const meditation = goal(ges, {
    title: 'Ich meditiere fast jeden Morgen zehn Minuten.', kind: 'gewohnheit', habitLabel: 'Meditieren', measure: 'Täglich abhaken.',
  }).g;

  // ---------- Beruf ----------
  const beruf = M.addArea(s, 'Karriere');
  const zert = goal(beruf, {
    title: 'Ich habe die Projektmanagement-Zertifizierung bestanden.', kind: 'meilenstein', quarters: [1, 2], measure: 'Prüfung im Mai',
  }, [
    ['Prüfungstermin buchen', 'klein'], ['Lernplan für 12 Wochen erstellen', 'mittel'], ['Kapitel 1–6 durcharbeiten', 'gross'],
    ['Kapitel 7–12 durcharbeiten', 'gross'], ['Zwei Probeprüfungen schreiben', 'gross'], ['Prüfung ablegen', 'mittel'],
  ]);
  doSteps(zert.ids, ['2027-01-08', '2027-01-10', '2027-02-21', '2027-03-28', '2027-04-25', '2027-05-20']);
  M.setGoalDone(s, zert.g.id, true, '2027-05-20');
  const tagebuch = goal(beruf, {
    title: 'Ich schreibe fast jeden Abend drei Zeilen Tagebuch.', kind: 'gewohnheit', habitLabel: 'Tagebuch', measure: 'Abends abhaken.',
  }).g;
  const wochenplanung = goal(beruf, {
    title: 'Ich plane jede Woche bewusst.', kind: 'wochencheck', question: 'Woche geplant und Prioritäten gesetzt?',
    measure: 'Wöchentlicher Check.',
  }).g;

  // ---------- Finanzen ----------
  const fin = M.addArea(s, 'Finanzen');
  const spar = goal(fin, {
    title: 'Ich bleibe jeden Monat im geplanten Haushaltsbudget.', kind: 'monatscheck', question: 'Im Haushaltsbudget geblieben?',
    measure: 'Einmal im Monat ehrlich ankreuzen.',
  }).g;
  const notgroschen = goal(fin, {
    title: 'Ich habe einen Notgroschen von drei Monatsgehältern.', kind: 'meilenstein', measure: 'Drei Monatsgehälter auf dem Tagesgeldkonto',
  }, [
    ['Fixkosten pro Monat ausrechnen', 'klein'], ['Tagesgeldkonto eröffnen', 'klein'], ['Dauerauftrag einrichten', 'klein'],
    ['Erstes Monatsgehalt angespart', 'mittel'], ['Zweites Monatsgehalt angespart', 'mittel'], ['Drittes Monatsgehalt angespart', 'mittel'],
  ]);
  doSteps(notgroschen.ids, ['2027-01-05', '2027-01-12', '2027-01-12', '2027-03-31', '2027-06-01']);

  // ---------- Lernen ----------
  const lern = M.addArea(s, 'Lernen');
  const spanisch = goal(lern, {
    title: 'Ich spreche Spanisch auf Niveau B1.', kind: 'meilenstein', measure: 'B1-Test bestanden',
  }, [
    ['Sprachkurs A2 abschließen', 'gross'], ['Tandempartner finden', 'klein'], ['Zehn Gespräche mit dem Tandem führen', 'gross'],
    ['Kurs B1 anmelden', 'klein'], ['B1-Probetest schreiben', 'mittel'], ['B1-Test ablegen', 'mittel'],
  ]);
  doSteps(spanisch.ids, ['2027-02-26', '2027-01-30', '2027-05-29', '2027-04-02']);

  // ---------- Freunde und Familie ----------
  const fam = M.addArea(s, 'Abenteuer');
  const reise = goal(fam, {
    title: 'Ich war mit meinen Freunden eine Woche in Portugal.', kind: 'meilenstein', quarters: [3], measure: 'Reise im August',
  }, [
    ['Termin mit allen abstimmen', 'klein'], ['Ferienhaus buchen', 'klein'], ['Flüge buchen', 'klein'], ['Packliste schreiben', 'klein'],
  ]);
  doSteps(reise.ids, ['2027-02-14', '2027-03-07']);

  // ---------- Wiederkehrende Aufgaben ----------
  const recs = [
    M.addRecurring(s, wochenplanung.id, 'Wochenplanung am Sonntag', 'woche', 7, T0),
    M.addRecurring(s, spar.id, 'Haushaltsbuch abschließen', 'monat-anfang', 1, T0),
    M.addRecurring(s, spanisch.g.id, 'Spanisch-Vokabeln wiederholen', 'werktags', 1, T0),
  ];

  // ---------- Tage füllen ----------
  const offDays = new Set();
  for (const d of days) {
    const wd = D.weekday(d);
    const month = Number(d.slice(5, 7));
    const tired = month === 2 && Number(d.slice(8)) > 8 && Number(d.slice(8)) < 20; // eine schwache Phase im Februar
    if (r() < (tired ? 0.3 : 0.08)) { offDays.add(d); continue; } // ganz freie Tage
    if (r() < (tired ? 0.35 : 0.84)) M.toggleHabit(s, meditation.id, d);
    if (r() < (tired ? 0.3 : 0.78)) M.toggleHabit(s, tagebuch.id, d);
    if ([2, 4, 6].includes(wd) && r() < (tired ? 0.4 : 0.88)) {
      M.addAmount(s, lauf.id, d, Math.round((4 + r() * 5 + (wd === 6 ? 4 : 0)) * 10) / 10);
    }
    for (const sess of M.sessionsForDay(s, d)) {
      const x = r();
      if (x < (tired ? 0.55 : 0.86)) M.toggleSession(s, sess);
      else if (x < 0.93) M.cancelSession(s, sess);
    }
  }
  for (const rec of recs) {
    for (const o of M.occurrences(rec)) {
      if (o.closes > end) continue;
      if (offDays.has(o.opens)) continue;
      if (r() < 0.86) M.setRecurringStatus(s, rec, o.period, 'erledigt', o.opens);
      else if (r() < 0.4) M.setRecurringStatus(s, rec, o.period, 'entfaellt', o.opens);
    }
  }
  ['ja', 'ja', 'nein', 'ja', 'ja'].forEach((v, i) => {
    const m = `2027-0${i + 1}`;
    M.setCheck(s, spar.id, m, v, D.addDays(D.lastDayOfMonth(m), -1));
  });
  for (const p of M.checkPeriods(wochenplanung)) {
    const opens = M.periodOpensOn(p);
    if (opens > end) break;
    M.setCheck(s, wochenplanung.id, p, r() < 0.8 ? 'ja' : 'nein', D.addDays(opens, 2));
  }

  // ---------- Bingo ----------
  const bingo = [
    '10 km unter 50 Minuten', 'Eine Woche Digital Detox', 'Zertifizierung bestanden', 'Notgroschen komplett', 'Portugal-Reise gemacht',
    'Im See geschwommen', 'Ein Wochenende ohne Handy', 'Neues Rezept pro Woche', 'Kletterkurs gemacht', 'Spanisch-Gespräch ohne Pause',
    'Tagebuch voll geschrieben', 'Eigenes Brot gebacken', null, 'Ehrenamtlich geholfen', 'Wohnung ausgemistet',
    'Sonnenaufgang auf einem Berg', 'Eine Woche zuckerfrei', 'Konzert besucht', 'Neue Sportart probiert', 'Fahrradtour über 50 km',
    'Brief geschrieben', 'Erste-Hilfe-Kurs aufgefrischt', 'Pflanze am Leben gehalten', 'Fotoalbum gestaltet', 'Ein Tag ganz für mich',
  ];
  const marked = { 0: '2027-04-11', 2: '2027-05-20', 5: '2027-03-31', 6: '2027-02-07', 8: '2027-04-18', 11: '2027-05-08', 14: '2027-03-21', 18: '2027-05-30', 23: '2027-01-24' };
  bingo.forEach((text, i) => {
    if (text == null) return;
    M.setBingoText(s, i, text);
    if (marked[i]) M.toggleBingo(s, i, marked[i]);
  });

  // ---------- Quartale ----------
  M.setQuarterFocus(s, 1, 'Zertifizierung und Notgroschen anschieben');
  M.setQuarterFocus(s, 2, 'Prüfung bestehen, Laufumfang steigern');
  M.saveReview(s, 1, {
    [lauf.id]: { decision: 'behalten' }, [zert.g.id]: { decision: 'behalten' }, [spanisch.g.id]: { decision: 'kleiner', note: 'B1 bis Jahresende reicht' },
  }, '2027-03-28');

  M.setSettings(s, { lastExportAt: Date.parse(DEMO_NOW) });
  return s;
}

// Beispiel für den Morning Brief in der Demo
export function demoBrief() {
  const p = (x, b) => ({ t: 'p', r: [{ x, b: !!b, i: false, u: '' }] });
  const li = (x) => ({ t: 'li', r: [{ x, b: false, i: false, u: '' }] });
  const s = (x, u = '') => ({ x, b: false, i: false, u });
  const news = (group, title, text) => ({ t: 'li', r: [s(`${group} · `), s(title, 'https://example.com/nachricht'), s(` · ${text} · Beispielzeitung, 16.06.`)] });
  const h = (x) => ({ t: 'h', r: [{ x, b: false, i: false, u: '' }] });
  return {
    edited: new Date('2027-06-16T06:17:00').toISOString(),
    blocks: [
      { t: 'p', r: [{ x: 'Volle Version öffnen', b: false, i: false, u: 'https://example.com/brief' }] },
      p('Ein ruhiger Mittwoch: vormittags Fokusblock, abends Schwimmen.', true),
      p('Von 9 bis 12 Uhr arbeitest du am Projektbericht, um 14 Uhr ist das Team-Meeting. Am Nachmittag wird es warm, das Schwimmen am Abend passt gut. Eine Mail wartet auf deine Antwort.'),
      h('Wetter'), li('Morgens: 14° · klar, leichter Wind'), li('Mittags: 24° · sonnig'), li('Abends: 21° · heiter'), li('Nachts: 15° · klar'),
      h('Dein Tag'), li('09:00–12:00 · Fokusblock Projektbericht · Arbeit'),
      li('14:00–15:00 · Team-Meeting · Raum 2 · Arbeit'), li('18:30–19:30 · Schwimmen · Sport'),
      h('Postfach'), li('Ferienhaus Portugal: Die Vermieterin fragt nach eurer Ankunftszeit.'),
      h('Morgen'), li('07:00–07:45 · Lauf am Morgen · Sport'), li('10:00–11:00 · Zahnarzt · Privat'), p('Morgen wird es mit 26° noch etwas wärmer, sonnig.'),
      h('Nachrichten'),
      news('Deutschland', 'Neues Bahnangebot für den Sommer', 'Ab Juli fahren auf mehreren Strecken zusätzliche Züge.'),
      news('Deutschland', 'Beispielstadt eröffnet längsten Radweg', 'Die Strecke verbindet drei Stadtteile und ist durchgehend beleuchtet.'),
      news('Welt', 'Forschende kartieren unbekanntes Riff', 'Das Riff liegt in großer Tiefe und ist mehrere Kilometer lang.'),
    ],
  };
}

// Erfundene WHOOP-Werte, im Format der Brücke
export function demoWhoop() {
  const MIN = 60_000;
  const at = (day, time) => `2027-06-${String(day).padStart(2, '0')}T${time}:00+02:00`;
  // zones: Minuten in Zone 1 bis 5
  const w = (id, day, time, min, sport, strain, hr, meter, zones) => ({
    id, start: at(day, time), end: new Date(Date.parse(at(day, time)) + min * MIN).toISOString(), tz: '+02:00', sport, state: 'SCORED', strain, hr, meter, zones: zones.map((z) => z * MIN),
  });
  // Nächte bis heute (16. Juni): Erholung, HRV, Ruhepuls, Schlaf in Prozent, geschlafene Minuten, Belastung des Tages
  const nights = [
    [72, 58, 54, 86, 443, 6.4], [58, 51, 56, 78, 405, 9.1], [81, 63, 52, 91, 468, 12.4], [64, 54, 55, 83, 431, 7.2], [29, 38, 61, 61, 322, 5.8], [47, 46, 57, 74, 388, 13.1],
    [76, 60, 53, 88, 452, 8.6], [69, 56, 54, 84, 436, 14.2], [55, 49, 56, 77, 402, 10.3], [83, 64, 52, 92, 471, 12.9], [61, 53, 55, 81, 420, 6.9], [44, 45, 58, 70, 365, 11.5],
  ];
  return {
    v: 2,
    recoveries: nights.map(([score, hrv, rhr], i) => ({ sleepId: `schlaf-${i}`, cycleId: `tag-${i}`, state: 'SCORED', score, hrv, rhr })),
    sleeps: nights.map(([, , , perf, min], i) => ({
      id: `schlaf-${i}`, start: at(15 - i, '22:48'), end: at(16 - i, '06:41'), tz: '+02:00', nap: false, state: 'SCORED', perf, asleep: min * MIN,
    })),
    cycles: nights.map((n, i) => ({ id: `tag-${i}`, start: at(15 - i, '22:48'), tz: '+02:00', state: 'SCORED', strain: n[5] })),
    cycle: { start: at(15, '22:48'), end: '', state: 'SCORED', strain: nights[0][5] },
    workouts: [
      w('demo-lauf-1', 16, '07:05', 34, 'running', 9.8, 148, 5640, [3, 9, 14, 7, 1]), w('demo-2', 14, '18:30', 62, 'strength_trainer', 8.1, 112, undefined, [28, 21, 8, 2, 0]),
      w('demo-3', 11, '19:00', 55, 'yoga', 4.2, 92, undefined, [38, 6, 0, 0, 0]), w('demo-4', 9, '18:30', 48, 'swimming', 11.3, 139, 1800, [6, 15, 18, 8, 1]),
      w('demo-5', 7, '18:15', 66, 'strength_trainer', 8.7, 115, undefined, [30, 23, 9, 3, 0]),
    ],
  };
}
