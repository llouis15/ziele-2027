// Tests für Trainings aus dem Google-Kalender und den Abgleich mit WHOOP. Wird von run.mjs mit ausgeführt.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import * as C from '../training.js';
import * as M from '../model.js';
import * as S from '../stats.js';
import * as D from '../dates.js';
import { emptyState, get, merge, validateState } from '../store.js';

const ms = (day, time) => new Date(`${day}T${time}:00`).getTime();

export function runTrainingTests(ok) {
  // ---- Google-Skript ----
  const signed = (b) => [...b].map((x) => (x > 127 ? x - 256 : x));
  const ev = (id, title, day, from, to, about = '', all = false) => ({ getId: () => id, getTitle: () => title, getDescription: () => about, isAllDayEvent: () => all, getStartTime: () => new Date(ms(day, from)), getEndTime: () => new Date(ms(day, to)), getAllDayStartDate: () => new Date(`${day}T00:00:00`) });
  let cals = [{ getEvents: () => [ev('a@x', 'Kraft A', '2027-03-01', '17:30', '18:30'), ev('b@x', 'Dauerlauf', '2027-03-02', '09:00', '10:00', 'Optional '), ev('c@x', 'TEAM X - TEAM Y', '2027-03-06', '16:00', '18:00', 'Handball Liga'), ev('d@x', 'Urlaub', '2027-03-03', '00:00', '23:00', '', true)] }];
  let runna = [];
  let asked = ''; let allowed = true; const logs = []; const props = {};
  const env = vm.createContext({
    BigInt, Date, JSON, console: { log: (x) => logs.push(x) },
    CalendarApp: { getCalendarsByName: (n) => { asked += `${n};`; if (!allowed) throw new Error('Keine Berechtigung'); return n === 'Runna' ? runna : cals; } },
    Session: { getScriptTimeZone: () => 'Europe/Berlin' },
    ScriptApp: { getProjectTriggers: () => [{ getHandlerFunction: () => 'morgens' }] },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: { DigestAlgorithm: { SHA_256: 1 }, newBlob: (t) => ({ getBytes: () => signed(Buffer.from(t)) }), formatDate: (d) => D.dayKey(d), computeDigest: (_, v) => signed(createHash('sha256').update(Buffer.from(v.map((b) => b & 255))).digest()) },
  });
  const code = readFileSync(new URL('../notion-bruecke/Code.gs', import.meta.url), 'utf8');
  vm.runInContext(code, env);
  ok(/^function (\w+)/m.exec(code)[1] === 'einrichten', 'Kalender: „einrichten“ ist die erste Funktion im Skript');
  const got = env.trainings_(2).events;
  ok(asked === 'Sport;Runna;' && got.length === 3 && got[1].o && got[2].h && !got[0].o && !got[0].h && new Set(got.map((x) => x.i)).size === 3, 'Kalender: Termine ohne ganztägige, optional und Handball erkannt');
  ok(!JSON.stringify(got).includes('Liga') && !JSON.stringify(got).includes('@x'), 'Kalender: Beschreibung und echte Kennung bleiben im Skript');
  const plan = (id, title, day, all) => ev(id, title, day, '09:00', '09:40', 'Ansicht: https://example.com/workout?dayId=1', all);
  const ran = (id, day, from, to) => ev(id, '🏃 Lauf am Morgen', day, from, to, 'Ansicht: https://example.com/activities?activityId=1');
  runna = [{ getEvents: () => [plan('r1', '🏃 5 km Dauerlauf - 5 km', '2027-03-01'), plan('r2', '🏃 Tempo', '2027-03-03', true), ran('r3', '2027-03-01', '09:10', '09:50'), ran('r4', '2027-03-04', '10:00', '10:50'), ran('r5', '2027-03-04', '13:00', '13:01')] }];
  const both = C.byDay(C.clean(env.trainings_(2).events));
  const labels = (st, day) => M.sessionsForDay(st, day).map((x) => `${x.label}${x.optional ? '?' : ''}${x.done ? '!' : ''}`).join();
  const R = emptyState();
  M.setSettings(R, { calOn: true, calSince: '2027-02-25' });
  M.setCalendar(both);
  D.setProbe(false);
  ok(labels(R, '2027-03-01') === '5 km Dauerlauf,Kraft A', 'Runna: geplanter Lauf erscheint, der gelaufene daneben nicht doppelt');
  ok(labels(R, '2027-03-03') === 'Tempo' && M.sessionsForDay(R, '2027-03-03')[0].from === null && M.sessionsForDay(R, '2027-03-03')[0].run, 'Runna: ganztägiger Lauf erscheint am richtigen Tag ohne Uhrzeit');
  ok(labels(R, '2027-03-04') === 'Lauf am Morgen?', 'Runna: ungeplanter Lauf ist freiwillig, Fehlstart fällt weg');
  const rw = (day, from, to) => ({ id: day, sport: 'running', day, from: ms(day, from), to: ms(day, to), min: (ms(day, to) - ms(day, from)) / 60_000 });
  ok(C.matchDone(R, [rw('2027-03-01', '09:10', '09:50'), rw('2027-03-03', '18:00', '18:40'), rw('2027-03-04', '10:00', '10:50')], '2027-03-04') === 3 && labels(R, '2027-03-01') === '5 km Dauerlauf!,Kraft A' && labels(R, '2027-03-03') === 'Tempo!' && labels(R, '2027-03-04') === 'Lauf am Morgen?!', 'Runna: WHOOP hakt geplante und ungeplante Läufe je einmal ab');
  ok(C.clean([{ i: '1'.repeat(16), t: '🏃 400-m-Wiederholungen - 4,5 km', s: 1, e: 2, d: '2027-03-05' }])[0].label === '400-m-Wiederholungen · 4,5 km', 'Runna: Titel aufgeräumt');
  ok(env.trainings_().events.length === 3, 'Runna: ältere App-Version bekommt nur den ersten Kalender');
  // geplanter Termin verschwindet nach dem Lauf, übrig bleibt der gelaufene
  const DAY = '2027-03-03';
  const one = [rw(DAY, '09:10', '09:50')];
  const tempo = { i: 'a'.repeat(16), t: '🏃 Tempo', s: ms(DAY, '09:00'), e: ms(DAY, '09:40'), o: false, h: false };
  const past = { i: 'b'.repeat(16), t: '🏃 Lauf am Morgen', s: ms(DAY, '09:10'), e: ms(DAY, '09:50'), o: false, h: false, p: true };
  const fresh1 = () => { const st = emptyState(); M.setSettings(st, { calOn: true, calSince: '2027-02-25' }); return st; };
  const show = (list) => M.setCalendar(C.byDay(C.clean(list)));
  let q = fresh1();
  show([tempo]); C.matchDone(q, one, DAY); show([past]);
  ok(C.matchDone(q, one, DAY) === 0 && labels(q, DAY) === 'Tempo!' && validateState(q) === null, 'Runna: verschwindet der geplante Termin, zählt der Lauf nicht doppelt');
  q = fresh1();
  show([past]); C.matchDone(q, one, DAY); show([past, tempo]);
  ok(C.matchDone(q, one, DAY) === 0 && labels(q, DAY) === 'Tempo!', 'Runna: kommt der geplante Termin später dazu, übernimmt er den Haken');
  ok(!C.clean([{ ...tempo, t: 'Handball Runde 2' }])[0].run && C.kindOf('Runde') === '', 'Kalender: „Runde“ ist kein Lauf');
  M.setCalendar(null); runna = [];
  env.einrichten();
  ok(logs.join().includes('3 Trainings gefunden') && logs.at(-1) === 'Fertig.', 'Kalender: einrichten meldet das Ergebnis');
  allowed = false; logs.length = 0; env.einrichten();
  ok(/Zugriff erlauben/.test(logs.join()) && props.PUSH_TIMER === '1', 'Kalender: fehlende Erlaubnis stört den Zeitplan nicht');
  allowed = true; cals = []; props.SPORT_KALENDER = 'Testkalender';
  let msg = ''; try { env.trainings_(); } catch (e) { msg = e.message; }
  ok(/„Testkalender“/.test(msg), 'Kalender: falscher Name wird gemeldet');

  // ---- App ----
  D.setProbe(false);
  const id = (n) => String(n).padStart(16, '0');
  const e = (n, t, day, from, to, more = {}) => ({ i: id(n), t, s: ms(day, from), e: ms(day, to), o: false, h: false, ...more });
  const W1 = '2027-03-01'; // Montag
  const raw = [e(1, 'Kraft', W1, '17:30', '18:30'), e(2, '🤾🏻‍♂️ Training', '2027-03-02', '20:00', '21:30'), e(3, 'Long  Run ', '2027-03-02', '09:00', '10:30', { o: true }), e(4, 'Kraft', '2027-03-03', '17:30', '18:30'), e(5, 'Z2 Run', '2027-03-04', '09:00', '10:00'), e(5, 'Z2 Run', '2027-03-04', '18:00', '19:00')];
  const events = C.clean([...raw, { i: 'x', t: 'kaputt', s: 1, e: 2 }, null]);
  ok(events.length === 6 && events.find((x) => x.id === id(3)).label === 'Long Run' && events.find((x) => x.id === id(2)).ball, 'Kalender: Antwort geprüft und aufgeräumt');
  const s = emptyState();
  const area = M.addArea(s, 'Test');
  const g = M.addGoal(s, { areaId: area.id, title: 'Testziel', kind: 'training' });
  M.addPlanEntry(s, 1, 'Plan', '2027-01-01');
  M.setCalendar(C.byDay(events));
  ok(M.sessionsForDay(s, W1).map((x) => x.label).join() === 'Plan', 'Kalender aus: Wochenplan gilt');
  M.toggleSession(s, M.sessionsForDay(s, '2027-02-22')[0]);
  M.setSettings(s, { calOn: true, calSince: '2027-02-25' });
  ok(validateState(s) === null && M.sessionsForDay(s, W1).map((x) => x.label).join() === 'Kraft', 'Kalender an: ersetzt den Wochenplan');
  ok(M.sessionsForDay(s, '2027-02-22')[0].done && M.sessionsForDay(s, '2027-02-15').length === 1, 'Kalender an: Zeit davor bleibt, wie sie war');
  const base = S.trainingStats(s, '2027-03-07');
  M.setCalendar({ x: [] });
  const without = S.trainingStats(s, '2027-03-07');
  M.setCalendar(C.byDay(events));
  ok(base.plannedYear - without.plannedYear === 5, 'Kalender: Optionales zählt ungemacht nicht als geplant');
  const tue = () => M.sessionsForDay(s, '2027-03-02');
  M.toggleSession(s, tue().find((x) => x.optional));
  ok(S.trainingStats(s, '2027-03-07').plannedYear - base.plannedYear === 1 && S.dayCounts(s).get('2027-03-02') === 1, 'Kalender: gemachtes Optionales zählt, auch im Kalenderbild');
  M.setCalendar({});
  ok(tue().length === 1 && tue()[0].done && tue()[0].label === 'Long Run', 'Kalender: Erledigtes bleibt ohne geladenen Kalender stehen');
  M.setCalendar(C.byDay(C.clean([...raw.slice(0, 2), { ...raw[2], i: id(99) }, ...raw.slice(3)])));
  ok(tue().length === 2 && tue().find((x) => x.label === 'Long Run').done, 'Kalender: neu angelegte Serie behält den Haken und zählt nicht doppelt');
  M.setCalendar(C.byDay(events));
  const two = M.sessionsForDay(s, '2027-03-04');
  ok(two.length === 2 && two[0].key !== two[1].key, 'Kalender: zwei gleiche Termine am Tag bleiben getrennt');

  // ---- WHOOP ----
  const w = (sport, day, from, to) => ({ id: `${sport}${day}${from}`, sport, day, from: ms(day, from), to: ms(day, to), min: (ms(day, to) - ms(day, from)) / 60_000 });
  const T = '2027-03-04';
  const fresh = JSON.parse(JSON.stringify(s));
  const list = [w('strength_trainer', W1, '07:00', '08:00'), w('activity', '2027-03-02', '20:05', '21:30'), w('walking', '2027-03-03', '17:30', '18:30'), w('running', '2027-03-04', '08:30', '09:20')];
  ok(C.matchDone(s, list, T) === 3 && C.matchDone(s, list, T) === 0, 'WHOOP: hakt genau die passenden Trainings ab');
  ok(M.sessionsForDay(s, W1)[0].auto && tue().every((x) => x.done), 'WHOOP: gleiche Sportart zu anderer Zeit und andere Sportart zur gleichen Zeit');
  ok(!M.sessionsForDay(s, '2027-03-03')[0].done, 'WHOOP: ein Spaziergang hakt nichts ab');
  ok(M.sessionsForDay(s, T).map((x) => x.done).join() === 'true,false', 'WHOOP: ein Lauf hakt nur einen Termin ab, den zeitlich nächsten');
  ok(!/strain|hr|zones|whoop/i.test(JSON.stringify(s.collections.trainingLog)), 'WHOOP: keine Messwerte gespeichert');
  M.toggleSession(s, M.sessionsForDay(s, W1)[0]);
  ok(C.matchDone(s, list, T) === 0 && !M.sessionsForDay(s, W1)[0].done, 'WHOOP: zurückgenommener Haken bleibt weg');
  C.matchDone(fresh, list, T);
  const m = merge(fresh, s, 5);
  ok(m.conflicts.length === 0 && !M.sessionsForDay(m.state, W1)[0].done && validateState(m.state) === null, 'WHOOP: eigene Antwort gewinnt zwischen zwei Geräten ohne Konflikt');
  M.cancelSession(s, M.sessionsForDay(s, '2027-03-03')[0]);
  ok(M.sessionsForDay(s, '2027-03-03').length === 0 && C.matchDone(s, [w('strength_trainer', '2027-03-03', '17:30', '18:30')], T) === 0, 'Kalender: gestrichenes Training bleibt gestrichen');
  // Zwei Läufe am Tag, WHOOP hat nur den am Abend
  const twice = JSON.parse(JSON.stringify(fresh));
  const D2 = '2027-03-03';
  M.setCalendar(C.byDay(C.clean([e(11, 'Long Run', D2, '09:00', '10:30', { o: true }), e(12, 'Intervall Run', D2, '18:00', '19:00'), e(13, 'Kraft mit Ball', D2, '12:00', '13:00', { h: true })])));
  ok(C.matchDone(twice, [w('running', D2, '18:02', '18:58'), w('running', D2, '08:00', '08:11')], T) === 1 && M.sessionsForDay(twice, D2).filter((x) => x.done).map((x) => x.label).join() === 'Intervall Run', 'WHOOP: der Lauf am Abend hakt den Termin am Abend ab, Einlaufen zählt nicht');
  ok(C.matchDone(twice, [w('running', D2, '18:02', '18:58'), w('weightlifting', D2, '07:00', '08:00')], T) === 1 && M.sessionsForDay(twice, D2).find((x) => x.label === 'Kraft mit Ball').done, 'WHOOP: Name im Titel zählt vor der Beschreibung');
  M.cancelSession(twice, M.sessionsForDay(twice, D2)[0]);
  const gone = M.struckSessions(twice, D2);
  M.restoreSession(twice, gone[0].id);
  ok(gone.length === 1 && M.sessionsForDay(twice, D2).length === 3 && M.struckSessions(twice, D2).length === 0, 'Kalender: Gestrichenes lässt sich zurückholen');
  M.setCalendar({});
  ok(S.goalProgress(twice, g, T).pct === 0, 'Kalender: ohne geladene Termine kein falscher Fortschritt');
  M.setCalendar(null);
  ok(M.sessionsForDay(twice, '2027-03-08')[0].label === 'Plan', 'Kalender: ohne Brücke gilt wieder der Wochenplan');
  const x1 = { schema: 3, meta: {}, collections: { trainingLog: { k: { id: 'k', updatedAt: 0, deleted: false, label: 'A' } } } };
  const x2 = { schema: 3, meta: {}, collections: { trainingLog: { k: { id: 'k', updatedAt: 0, deleted: false, label: 'B' } } } };
  ok(merge(x1, x2).state.collections.trainingLog.k.label === merge(x2, x1).state.collections.trainingLog.k.label, 'Kalender: beide Geräte behalten dieselbe Fassung');
  M.setCalendar(C.byDay(events));
  ok(C.matchDone(fresh, [w('running', '2027-02-20', '09:00', '10:00')], T) === 0, 'WHOOP: ältere Tage bleiben unberührt');
  ok(/von \d+ nötigen/.test(S.goalProgress(s, g, T).text), 'Kalender: Ziel-Fortschritt rechnet mit');
  M.setSettings(s, { calOn: false });
  ok(tue().filter((x) => x.done).length === 2 && M.sessionsForDay(s, '2027-03-08')[0].label === 'Plan', 'Kalender ausgeschaltet: Erledigtes bleibt, Wochenplan gilt wieder');
  M.setCalendar(null);

  // ---- Gewohnheit mit Unterpunkten ----
  const h = emptyState();
  const r = M.addGoal(h, { areaId: M.addArea(h, 'A').id, title: 'X', kind: 'gewohnheit', habitLabel: 'Morgenroutine' }, '2026-12-12');
  const goal = () => get(h, 'goals', r.id);
  const Y = '2027-03-03';
  ok(M.hasHabitDialog(goal()) && !M.hasHabitDialog({ title: 'Lesen' }), 'Routine: öffnet das Fenster, andere Gewohnheiten nicht');
  M.toggleHabit(h, r.id, Y);
  M.setHabitSubs(h, r.id, [{ id: 'a1', text: 'Eins' }, { id: 'b2', text: 'Zwei' }], T);
  ok(M.habitDone(h, r.id, Y) && M.subDone(h, goal(), Y, 'a1') && !M.habitDone(h, r.id, T), 'Routine: frühere Tage bleiben erledigt');
  ok(!M.toggleSub(h, goal(), T, 'a1') && !M.habitDone(h, r.id, T) && M.toggleSub(h, goal(), T, 'b2') && M.habitDone(h, r.id, T), 'Routine: erst mit allen Unterpunkten erledigt');
  M.setHabitSubs(h, r.id, [...M.habitSubs(goal()), { id: 'c3', text: 'Drei' }], T);
  ok(!M.habitDone(h, r.id, T) && M.subDone(h, goal(), T, 'a1') && M.habitDone(h, r.id, Y), 'Routine: neuer Unterpunkt zählt ab heute');
  M.setHabitSubs(h, r.id, M.habitSubs(goal()).filter((x) => x.id !== 'c3'), T);
  ok(M.habitDone(h, r.id, T) && M.toggleSub(h, goal(), T, 'a1') === false && !M.habitDone(h, r.id, T), 'Routine: Unterpunkt löschen und Haken zurücknehmen');
  ok(validateState(h) === null && validateState({ ...h, collections: { ...h.collections, goals: { g: { ...goal(), subs: [{ id: 'a"', text: 1 }] } } } }) !== null, 'Routine: Daten werden geprüft');

  // ---- Gewohnheit in Minuten ----
  const l = M.addGoal(h, { areaId: r.areaId, title: 'Y', kind: 'gewohnheit', habitLabel: 'Lesen' }, '2026-12-12');
  const L = () => get(h, 'goals', l.id);
  ok(M.habitMinutes(L()) === 10 && M.habitMinutes({ habitLabel: 'Tagebuch' }) === 0 && M.habitMinutes({ habitLabel: 'Tagebuch', minMinutes: 5 }) === 5, 'Minuten: Lesen zählt ab 10, andere nur auf Wunsch');
  M.addMinutes(h, L(), T, 6);
  ok(!M.habitDone(h, l.id, T) && M.minutesOnDay(h, l.id, T) === 6, 'Minuten: unter 10 noch nicht erledigt');
  M.addMinutes(h, L(), T, 5);
  M.toggleHabit(h, l.id, Y);
  M.addMinutes(h, L(), Y, 3);
  ok(M.habitDone(h, l.id, T) && M.habitDone(h, l.id, Y), 'Minuten: Summe zählt, frühere Haken bleiben');
  ok(S.goalProgress(h, L(), T).text.endsWith('14 Min.') && validateState(h) === null, 'Minuten: Summe im Fortschritt');
  M.resetMinutes(h, l.id, T);
  ok(!M.habitDone(h, l.id, T) && M.minutesOnDay(h, l.id, T) === 0, 'Minuten: Eintrag löschen');
}
