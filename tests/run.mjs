// Automatische Tests der Logik: node tests/run.mjs
import { emptyState, merge, list, upsert, remove, validateState, restamp } from '../store.js';
import * as D from '../dates.js';
import * as M from '../model.js';
import * as S from '../stats.js';

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FEHLER'}  ${msg}`); if (!cond) fails++; };
const at = (iso) => D.setSimulatedNow(new Date(iso).getTime());

// ---- Datum ----
at('2026-12-12T10:00:00');
ok(D.today() === '2026-12-12', 'heute = 12.12.2026');
ok(D.daysUntilStart() === 20, 'Start in 20 Tagen');
at('2027-03-10T02:30:00');
ok(D.today() === '2027-03-09', 'vor 3 Uhr zählt zum Vortag');
at('2027-03-10T03:00:00');
ok(D.today() === '2027-03-10', 'ab 3 Uhr neuer Tag');
ok(D.yearDays().length === 365, '2027 hat 365 Tage');
ok(D.isoWeekKey('2027-01-01') === '2026-W53' && D.isoWeekKey('2027-01-04') === '2027-W01', 'ISO-Wochen Jahresanfang');
ok(D.isoWeekKey('2027-12-31') === '2027-W52', 'ISO-Woche Jahresende');
ok(D.weekMonday('2027-W01') === '2027-01-04', 'Montag KW1');
ok(D.quarterOf('2027-04-01') === 2 && D.quarterOf('2026-12-31') === 0, 'Quartale');
ok(D.weekday('2027-01-04') === 1, 'Wochentag Montag');

// ---- Alles startet bei 0 ----
let s = emptyState();
const area = M.addArea(s, 'Ich');
const lesen = M.addGoal(s, { areaId: area.id, title: 'Lesen', kind: 'gewohnheit', habitLabel: 'Lesen' }, '2026-12-12');
const ms = M.addGoal(s, { areaId: area.id, title: 'Meilenstein A', kind: 'meilenstein', quarters: [1] }, '2026-12-12');
const geld = M.addGoal(s, { areaId: area.id, title: 'Monatsziel', kind: 'monatscheck', question: 'Diesen Monat geschafft?' }, '2026-12-12');
const lauf = M.addGoal(s, { areaId: area.id, title: 'Laufziel', kind: 'meilenstein', placeholder: true }, '2026-12-12');
const st = [1, 2, 3, 4].map((i) => M.addStep(s, ms.id, `Schritt ${i}`, i === 3 ? 'klein' : 'mittel'));
ok(S.overallProgress(s, '2026-12-20') === 0, 'Fortschritt gesamt startet bei 0');
ok(S.activeRatio(s, '2026-12-20').total === 0, 'Aktive Tage vor Start 0/0');
ok(S.goalProgress(s, lauf).pct === null, 'Platzhalter zählt nicht');

// ---- Teilschritte, nächster Schritt ----
ok(M.nextStep(s, { t: '2027-01-05' }).id === st[0].id, 'nächster Schritt = erster offener');
ok(M.nextStep(s, { t: '2027-01-05', small: true }).id === st[2].id, 'Schlechter Tag → kleiner Schritt');
M.skipStep(s, st[0].id, '2027-01-05');
ok(M.nextStep(s, { t: '2027-01-05' }).id === st[1].id, 'Überspringen → nächster');
ok(M.nextStep(s, { t: '2027-01-06' }).id === st[0].id, 'am Folgetag wieder da');
M.setStepDone(s, st[0].id, true, '2027-01-05');
M.setStepDone(s, st[1].id, true, '2027-01-05');
ok(Math.round(S.goalProgress(s, M.getGoal(s, ms.id), '2027-01-05').pct) === 50, 'Meilenstein 2 von 4 = 50 %');
M.setStepDone(s, st[2].id, true, '2027-01-06');
const fin = M.setStepDone(s, st[3].id, true, '2027-01-06');
ok(fin && fin.id === ms.id, 'alle Schritte erledigt → Frage "Ziel erreicht?"');
ok(S.goalProgress(s, M.getGoal(s, ms.id)).pct === 99, 'ohne Bestätigung max. 99 %');
M.setGoalDone(s, ms.id, true, '2027-01-06');
ok(S.goalProgress(s, M.getGoal(s, ms.id)).pct === 100, 'bestätigt = 100 %');

// ---- Gewohnheit ----
for (let i = 0; i < 10; i++) M.toggleHabit(s, lesen.id, D.addDays('2027-01-01', i));
M.toggleHabit(s, lesen.id, '2026-12-20');
ok(S.goalProgress(s, M.getGoal(s, lesen.id)).text === '10 von 292 Tagen', 'Gewohnheit zählt nur 2027');

// ---- Aktive Tage + Serie ----
const r = S.activeRatio(s, '2027-01-14');
ok(r.active === 10 && r.total === 14, `aktive Tage 10/14 (ist ${r.active}/${r.total})`);
let k = S.streak(s, '2027-01-10');
ok(k.current === 10, `Serie 10 am 10.1. (ist ${k.current})`);
k = S.streak(s, '2027-01-11'); // 11.1. heute noch offen
ok(k.current === 10, 'offener heutiger Tag bricht nicht');
k = S.streak(s, '2027-01-12'); // 11.1. verpasst (Joker), 12.1. offen
ok(k.current === 10, 'Joker-Tag: Serie bleibt');
M.toggleHabit(s, lesen.id, '2027-01-12');
k = S.streak(s, '2027-01-12');
ok(k.current === 12, `nach Joker weiter, Joker-Tag zählt mit (ist ${k.current})`);
k = S.streak(s, '2027-01-15'); // 13. + 14. verpasst, gleiche Woche → Serie gerissen
ok(k.current === 0 && k.longest === 12, `zweiter Fehltag in derselben Woche → 0, längste 12 (ist ${k.current}/${k.longest})`);

// ---- Monats-Check ----
M.setCheck(s, geld.id, '2027-01', 'ja', '2027-01-30');
M.setCheck(s, geld.id, '2027-02', 'nein', '2027-02-27');
ok(Math.round(S.goalProgress(s, M.getGoal(s, geld.id)).pct) === 8, 'Monats-Check 1/12 = 8 %');
const due = M.dueChecks(s, '2027-04-28');
ok(due.filter((d) => d.goal.id === geld.id).map((d) => d.period).join(',') === '2027-03,2027-04', 'offene Checks März (verpasst) + April (fällig)');
ok(M.dueChecks(s, '2027-04-20').filter((d) => d.goal.id === geld.id).length === 1, 'April erst in den letzten 5 Tagen fällig');

// ---- Regelwerk ----
const rw = M.addGoal(s, { areaId: area.id, title: 'Erst Schritte, dann Check', kind: 'regelwerk', question: 'Eingehalten?' }, '2026-12-12');
const rs = [M.addStep(s, rw.id, 'a'), M.addStep(s, rw.id, 'b')];
ok(M.checkPeriods(M.getGoal(s, rw.id)).length === 0, 'Schritte+Check: keine Checks, solange die Schritte offen sind');
M.setStepDone(s, rs[0].id, true, '2027-02-10');
M.setStepDone(s, rs[1].id, true, '2027-03-15');
const rwg = M.getGoal(s, rw.id);
ok(rwg.done && M.checkPeriods(rwg)[0] === '2027-03' && M.checkPeriods(rwg).length === 10, 'Schritte fertig → Checks ab März (10 Monate)');
ok(Math.round(S.goalProgress(s, rwg).pct) === 50, 'Schritte fertig = 50 %');

// ---- Training ----
const tr = M.addGoal(s, { areaId: area.id, title: 'Training', kind: 'training' }, '2026-12-12');
const p1 = M.addPlanEntry(s, 1, 'Kraft', '2026-12-12'); // montags
const p2 = M.addPlanEntry(s, 3, 'Laufen', '2026-12-12'); // mittwochs
let ts = S.trainingStats(s, '2027-01-10');
ok(ts.plannedYear === 104, `geplante Trainings im Jahr 104 (ist ${ts.plannedYear})`);
const mon = M.sessionsForDay(s, '2027-01-04');
M.toggleSession(s, mon[0]);
const wed = M.sessionsForDay(s, '2027-01-06');
M.moveSession(s, wed[0], '2027-01-07');
ok(M.sessionsForDay(s, '2027-01-06').length === 0 && M.sessionsForDay(s, '2027-01-07').length === 1, 'Training verschieben');
M.cancelSession(s, M.sessionsForDay(s, '2027-01-11')[0]);
ts = S.trainingStats(s, '2027-01-12');
ok(ts.plannedToDate === 2 && ts.doneToDate === 1, `bis 12.1.: 1 von 2 (Mo erledigt, Mi→Do verschoben, Mo 11. gestrichen) (ist ${ts.doneToDate}/${ts.plannedToDate})`);
// Planänderung wirkt erst ab heute
M.endPlanEntry(s, p2.id, '2027-07-01');
ts = S.trainingStats(s, '2027-07-01');
ok(ts.plannedYear === 52 + 26 - 1, `Plan ab Juli ohne Mittwochstraining (ist ${ts.plannedYear})`);
void p1; void tr;

// ---- Bingo ----
for (const i of [0, 1, 2, 3, 4]) M.setBingoText(s, i, `Feld ${i}`);
for (const i of [10, 11, 13, 14]) M.toggleBingo(s, i);
let b = S.bingoStatus(s);
ok(b.lines.length === 1 && b.marked === 4, 'Reihe mit Freifeld = Bingo');
M.toggleBingo(s, 10);
b = S.bingoStatus(s);
ok(b.lines.length === 0, 'Feld abwählen → kein Bingo');

// ---- Quartals-Check ----
ok(M.dueReview(s, '2027-03-23') === 0 && M.dueReview(s, '2027-03-24') === 1, 'Quartals-Check Q1 ab 24.3.');
M.saveReview(s, 1, { [lesen.id]: { decision: 'behalten' }, [geld.id]: { decision: 'loslassen' } }, '2027-03-28');
ok(M.dueReview(s, '2027-04-02') === 0, 'nach Erledigung nicht mehr fällig');
ok(!M.goals(s).find((g) => g.id === geld.id), 'losgelassenes Ziel zählt nicht mehr');
ok(M.newGoalsThisQuarter(s, '2027-04-02') === 0, 'Start-Ziele zählen nicht als neue Quartalsziele');
M.addGoal(s, { areaId: area.id, title: 'Neu', kind: 'meilenstein' }, '2027-04-02');
ok(M.newGoalsThisQuarter(s, '2027-04-10') === 1, 'neues Ziel in Q2 gezählt');

// ---- Sync zweier Geräte mit Fachdaten ----
const pc = JSON.parse(JSON.stringify(s));
const phone = JSON.parse(JSON.stringify(s));
const sync = Date.now();
await new Promise((res) => setTimeout(res, 5));
M.toggleHabit(pc, lesen.id, '2027-04-05');
M.toggleBingo(phone, 20);
const mm = merge(pc, phone, sync);
ok(M.habitDone(mm.state, lesen.id, '2027-04-05') && S.bingoStatus(mm.state).cells[20].marked && mm.conflicts.length === 0, 'Änderungen beider Geräte kommen zusammen, kein Konflikt');

// ---- Prototyp-Aufräumen ----
upsert(s, 'test', 'x', { text: 'alt' });
M.cleanupPrototype(s);
ok(list(s, 'test').length === 0, 'Testeinträge des Prototyps entfernt');


// ---- Import-Prüfung und Wiederherstellen ----
ok(validateState(JSON.parse(JSON.stringify(s))) === null, 'eigener Stand ist gültig');
const bad1 = JSON.parse(JSON.stringify(s)); bad1.collections.__proto__x = {};
ok(validateState(bad1) !== null, 'unbekannte Sammlung abgelehnt');
const bad2 = JSON.parse(JSON.stringify(s)); const gid = Object.keys(bad2.collections.goals)[0];
bad2.collections.goals['x"><img src=x onerror=alert(1)>'] = { ...bad2.collections.goals[gid], id: 'x"><img src=x onerror=alert(1)>' };
ok(validateState(bad2) !== null, 'präparierte ID abgelehnt');
const bad3 = JSON.parse(JSON.stringify(s)); bad3.collections.goals[gid].quarters = 5;
ok(validateState(bad3) !== null, 'kaputte Quartalsangabe abgelehnt');
ok(validateState({ schema: 99, collections: {} }) !== null, 'neuere Datenversion abgelehnt');
const backup = JSON.parse(JSON.stringify(s));
remove(s, 'goals', lesen.id);
ok(!M.getGoal(merge(s, backup, Number.MAX_SAFE_INTEGER).state, lesen.id), 'Zusammenführen: neuere Löschung gewinnt');
ok(!!M.getGoal(merge(s, restamp(backup), Number.MAX_SAFE_INTEGER).state, lesen.id), 'Backup wiederherstellen holt Gelöschtes zurück');
ok(D.isoWeekKey('2026-07-02') === '2026-W27', 'Kalenderwoche im Sommer (Sommerzeit) korrekt');

// ---- Wiederkehrende Aufgaben ----
{
  const r = emptyState();
  const a = M.addArea(r, 'X');
  const g = M.addGoal(r, { areaId: a.id, title: 'Monatsziel', kind: 'monatscheck', question: 'Geschafft?' }, '2026-12-12');
  const wk = M.addRecurring(r, g.id, 'Report schreiben', 'woche', 7, '2026-12-12');
  ok(M.occurrences(wk).length === 52, 'wöchentlich (Sonntag): 52 Termine in 2027');
  ok(M.occurrences(wk)[0].opens === '2027-01-03' && M.occurrences(wk)[0].closes === '2027-01-09', 'erster Sonntag 03.01., nachholbar bis Samstag');
  const me = M.addRecurring(r, g.id, 'Monatsende prüfen', 'monat-ende', 7, '2026-12-12');
  const occ = M.occurrences(me);
  ok(occ.length === 12 && occ[0].opens === '2027-01-27' && occ[0].closes === '2027-02-23', 'monatlich Ende: öffnet 27.01., offen bis vor dem nächsten Termin');
  const dl = M.addRecurring(r, g.id, 'Täglich', 'taeglich', 7, '2026-12-12');
  ok(M.occurrences(dl).length === 365, 'täglich: 365 Termine');
  ok(M.recurringForDay(r, '2027-01-05').some((x) => x.r.id === wk.id && x.overdue), 'Sonntags-Aufgabe ist Dienstag noch nachholbar');
  ok(!M.recurringForDay(r, '2027-01-02').some((x) => x.r.id === wk.id), 'vor dem ersten Termin nicht fällig');
  M.setRecurringStatus(r, wk, '2027-01-03', 'erledigt', '2027-01-04');
  ok(S.dayCounts(r).get('2027-01-04') === 1, 'erledigte wiederkehrende Aufgabe zählt am Erledigungstag');
  M.setRecurringStatus(r, wk, '2027-01-10', 'entfaellt', '2027-01-10');
  const rs = S.recurringStats(r, g.id);
  ok(rs.total === 52 + 12 + 365 && rs.skipped === 1 && rs.done === 1, 'Statistik zählt Termine, entfällt und erledigt');
  ok(rs.need === Math.ceil((rs.total - 1) * 0.8), 'Ziel: 80 % der Termine ohne entfallene');
  const gp = S.goalProgress(r, g);
  ok(gp.pct > 0 && gp.pct < 1 && /Wiederkehrend 1 von/.test(gp.text), 'wiederkehrende Aufgaben zählen in den Ziel-Fortschritt');
  // Messart „Nur wiederkehrende Aufgaben“
  const w = emptyState();
  const wa = M.addArea(w, 'Test');
  const wg = M.addGoal(w, { title: 'Ich mache regelmäßig Übungen.', areaId: wa.id, kind: 'gewohnheit', habitLabel: 'Übung' }, '2027-01-01');
  const now = () => M.getGoal(w, wg.id);
  ok(M.habitGoals(w).length === 1, 'Gewohnheit: Kachel da');
  M.updateGoal(w, wg.id, { kind: 'wiederkehrend' });
  ok(M.habitGoals(w).length === 0 && M.amountGoals(w).length === 0 && M.checkFrequency(now()) === null, 'Nur wiederkehrend: keine Kachel, kein Check');
  ok(S.goalProgress(w, now()).pct === 0 && /Noch keine/.test(S.goalProgress(w, now()).text), 'Nur wiederkehrend: ohne Aufgabe 0 %');
  const wr = M.addRecurring(w, wg.id, 'Übung', 'woche', 7, '2027-01-01');
  M.addStep(w, wg.id, 'Teilschritt');
  const occs = M.occurrences(wr);
  ok(M.recurringForDay(w, occs[0].opens).length === 1, 'Nur wiederkehrend: Aufgabe steht unter Wiederkehrend');
  occs.slice(0, 21).forEach((o) => M.setRecurringStatus(w, wr, o.period, 'erledigt', o.opens));
  ok(S.goalProgress(w, now()).pct === 50 && S.goalProgress(w, now()).text === '21 von 42 nötigen Terminen' && S.overallProgress(w, '2027-06-01') === 50, 'Nur wiederkehrend: Fortschritt allein aus den Aufgaben');
  occs.slice(21, 45).forEach((o) => M.setRecurringStatus(w, wr, o.period, 'erledigt', o.opens));
  ok(S.goalProgress(w, now()).pct === 100, 'Nur wiederkehrend: 100 % bei 80 % der Termine');
  ok(validateState(JSON.parse(JSON.stringify(w))) === null, 'Nur wiederkehrend: Stand bleibt gültig');
  const late = M.addRecurring(r, g.id, 'Später angelegt', 'woche', 3, '2027-06-15');
  ok(M.occurrences(late)[0].opens === '2027-06-16', 'mitten im Jahr angelegt: zählt ab dem nächsten Termin');
  M.deleteGoal(r, g.id);
  ok(!M.allRecurring(r).length, 'Ziel löschen löscht seine wiederkehrenden Aufgaben');
  ok(validateState(JSON.parse(JSON.stringify(r))) === null, 'Stand mit wiederkehrenden Aufgaben ist gültig');
  const badR = JSON.parse(JSON.stringify(r)); const rid = Object.keys(badR.collections.recurring)[0];
  badR.collections.recurring[rid] = { ...badR.collections.recurring[rid], deleted: false, rhythm: 'stündlich', weekday: 1 };
  ok(validateState(badR) !== null, 'ungültiger Rhythmus abgelehnt');
}

{
  const q = emptyState();
  const a = M.addArea(q, 'X');
  const g = M.addGoal(q, { areaId: a.id, title: 'Arbeit schreiben', kind: 'meilenstein', quarters: [2, 3] }, '2026-12-12');
  const w = M.addRecurring(q, g.id, 'Schreib drei Blöcke', 'woche', 6, '2026-12-12');
  const occ = M.occurrences(w, g.quarters);
  ok(occ.length === 26 && occ[0].opens >= '2027-04-01' && occ[occ.length - 1].opens <= '2027-09-30', 'Ziel mit Q2/Q3: wiederkehrende Termine nur in Q2 und Q3');
  ok(!M.recurringForDay(q, '2027-03-13').length && M.recurringForDay(q, '2027-04-03').length === 1, 'außerhalb der Quartale nicht fällig');
  const wt = M.addRecurring(q, g.id, 'Werktags', 'werktags', 7, '2026-12-12');
  ok(M.occurrences(wt).length === 261, 'werktags: 261 Termine (Mo–Fr)');
}

// ---- Heatmap ----
ok(S.heatLevel(0) === 0 && S.heatLevel(1) === 1 && S.heatLevel(3) === 3 && S.heatLevel(5) === 4 && S.heatLevel(9) === 5, 'Heatmap-Stufen 0–5');
{
  const h = emptyState();
  S.setExternalDays({ '2027-02-02': 2 });
  ok(S.dayCounts(h).get('2027-02-02') === 2 && S.activeDays(h).has('2027-02-02'), 'erledigte Notion-Aufgaben zählen für Heatmap und aktive Tage');
  ok(S.dayDetails(h, '2027-02-02').some((x) => x.includes('Notion')), 'Tagesansicht nennt Notion-Aufgaben');
  S.setExternalDays({});
  const bad = JSON.parse(JSON.stringify(h)); bad.collections.settings = { main: { id: 'main', updatedAt: 1, notionUrl: 'https://evil.example/x' } };
  ok(validateState(bad) !== null, 'fremde Adresse für die Notion-Brücke abgelehnt');
}

// ---- Befunde der Prüfung ----
{
  const v = emptyState();
  const a = M.addArea(v, 'X');
  const wg = M.addGoal(v, { areaId: a.id, title: 'Wochenziel', kind: 'wochencheck', question: 'Geschafft?' }, '2026-12-12');
  M.setCheck(v, wg.id, '2027-W05', 'ja', '2027-02-05');
  ok(validateState(JSON.parse(JSON.stringify(v))) === null, 'Stand mit beantwortetem Wochen-Check ist gültig (Sync bleibt möglich)');

  const q1 = M.addGoal(v, { areaId: a.id, title: 'Nur Q1', kind: 'meilenstein', quarters: [1] }, '2026-12-12');
  M.addStep(v, q1.id, 'Schritt');
  M.setStepDone(v, M.stepsOfGoal(v, q1.id)[0].id, true, '2027-02-01');
  M.addRecurring(v, q1.id, 'Zu spät angelegt', 'woche', 1, '2027-05-03');
  ok(S.goalProgress(v, M.getGoal(v, q1.id)).pct === 99, 'Aufgabe ohne mögliche Termine halbiert den Fortschritt nicht');

  const g = M.addGoal(v, { areaId: a.id, title: 'Report', kind: 'monatscheck' }, '2026-12-12');
  const r = M.addRecurring(v, g.id, 'Report', 'woche', 7, '2026-12-12');
  M.setRecurringStatus(v, r, '2027-01-03', 'erledigt', '2027-01-03');
  const nr = M.rescheduleRecurring(v, r.id, { weekday: 6 }, '2027-03-10');
  ok(nr.id !== r.id && M.getGoal(v, g.id) && list(v, 'recurring').find((x) => x.id === r.id).validTo === '2027-03-09', 'Wochentag ändern: alte Aufgabe endet gestern, neue gilt ab heute');
  ok(S.recurringStats(v, g.id).done === 1, 'bisherige Erledigungen zählen nach der Änderung weiter');
  ok(M.recurringOfGoal(v, g.id, { t: '2027-03-10' }).length === 1, 'im Ziel steht nur noch die laufende Aufgabe');
  ok(M.occurrences(nr)[0].opens === '2027-03-13', 'neuer Rhythmus startet beim nächsten Samstag');

  const wt = M.addRecurring(v, g.id, 'Werktags', 'werktags', 7, '2026-12-12');
  const fri = M.occurrences(wt).find((o) => o.opens === '2027-01-08');
  ok(fri && fri.closes === '2027-01-10', 'werktags: Freitag bleibt bis Sonntag nachholbar');
  ok(M.recurringForDay(v, '2027-01-09').some((x) => x.r.id === wt.id), 'werktags-Aufgabe vom Freitag erscheint am Samstag');
}

// ---- Mengen-Ziel (z. B. Kilometer) ----
{
  const m = emptyState();
  const a = M.addArea(m, 'Fitness');
  const g = M.addGoal(m, { areaId: a.id, title: 'Ich bin 2027 mindestens 500 km gelaufen.', kind: 'menge', unit: 'km', target: 500, habitLabel: 'Laufen' }, '2026-12-12');
  M.addAmount(m, g.id, '2027-01-04', 5.5);
  M.addAmount(m, g.id, '2027-01-04', 4.5);
  M.addAmount(m, g.id, '2027-01-07', 10);
  M.addAmount(m, g.id, '2026-12-20', 8); // vor 2027 zählt nicht
  ok(M.amountOnDay(m, g.id, '2027-01-04') === 10, 'Tagessumme aus mehreren Läufen');
  const p = S.goalProgress(m, M.getGoal(m, g.id), '2027-01-10');
  ok(Math.abs(p.pct - 4) < 0.001 && p.text.startsWith('20 von 500 km'), 'Fortschritt: 20 von 500 km = 4 %');
  ok(/im Plan wären 14/.test(p.text), 'Plan-Wert anteilig zum Jahr (10 von 365 Tagen)');
  ok(S.dayCounts(m).get('2027-01-04') === 2, 'jeder Lauf zählt in die Heatmap');
  ok(S.dayDetails(m, '2027-01-07').includes('Laufen: 10 km'), 'Tagesansicht zeigt den Lauf');
  ok(validateState(JSON.parse(JSON.stringify(m))) === null, 'Stand mit Mengen-Ziel ist gültig');
  const bad = JSON.parse(JSON.stringify(m)); const eid = Object.keys(bad.collections.amountLog)[0];
  bad.collections.amountLog[eid].amount = -3;
  ok(validateState(bad) !== null, 'negative Menge abgelehnt');
  const bad2 = JSON.parse(JSON.stringify(m)); delete bad2.collections.amountLog[eid].day;
  ok(validateState(bad2) !== null, 'Mengen-Eintrag ohne Datum abgelehnt');
  const ng = M.addGoal(m, { areaId: a.id, title: 'Ohne Ziel', kind: 'menge', unit: 'km' }, '2026-12-12');
  ok(S.goalProgress(m, M.getGoal(m, ng.id), '2027-01-10').pct === 0, 'Mengen-Ziel ohne Zielwert: 0 %, kein Absturz');
  M.deleteGoal(m, g.id);
  ok(!list(m, 'amountLog').some((e) => e.goalId === g.id), 'Ziel löschen löscht seine Einträge');
}

// ---- Probelauf im Dezember ----
{
  const P = emptyState();
  const a = M.addArea(P, 'Fitness');
  const hab = M.addGoal(P, { areaId: a.id, title: 'Lesen', kind: 'gewohnheit', habitLabel: 'Lesen' }, '2026-12-12');
  const km = M.addGoal(P, { areaId: a.id, title: '500 km', kind: 'menge', unit: 'km', target: 500, habitLabel: 'Laufen' }, '2026-12-12');
  const mc = M.addGoal(P, { areaId: a.id, title: 'Plus?', kind: 'monatscheck', question: 'Plus?' }, '2026-12-12');
  const q1 = M.addGoal(P, { areaId: a.id, title: 'Nur Q1', kind: 'meilenstein', quarters: [1] }, '2026-12-12');
  ok(M.getGoal(P, hab.id).addedQuarter == null, 'Ziel vor 2027 zählt nicht als neues Q1-Ziel');

  D.setProbe(false, '2026-12-12');
  ok(D.yearStart() === '2027-01-01' && !D.probeActive(), 'ohne Probelauf beginnt das Jahr am 1. Januar');
  const pe = M.addPlanEntry(P, 1, 'Handball', '2026-12-05');
  const rv = M.addRecurring(P, mc.id, 'Vorher angelegt', 'taeglich', 7, '2026-12-05');
  ok(pe.validFrom === '2027-01-01' && rv.validFrom === '2027-01-01', 'vor dem Probelauf Angelegtes beginnt am 1. Januar');
  D.setProbe(true, '2026-12-12');
  ok(D.yearStart() === '2026-12-01' && D.probeActive(), 'Probelauf zählt ab 1. Dezember');
  ok(M.sessionsForDay(P, '2026-12-14').some((x) => x.planId === pe.id), 'vorher angelegter Trainingsplan gilt im Probelauf');
  ok(M.occurrences(rv)[0].opens === '2026-12-01', 'vorher angelegte Aufgabe gilt im Probelauf ab 1. Dezember');
  ok(D.quarterOf('2026-12-12') === 1 && D.daysUntilStart('2026-12-12') === 20, 'Dezember zählt als Q1, Countdown bleibt 20 Tage');
  ok(D.yearMonths().length === 13 && D.yearMonths()[0] === '2026-12', 'Dezember 2026 als 13. Monat');
  ok(D.yearWeeks().slice(0, 5).join() === '2026-W49,2026-W50,2026-W51,2026-W52,2026-W53', 'Wochen-Checks ab KW 49');
  M.toggleHabit(P, hab.id, '2026-12-12');
  M.addAmount(P, km.id, '2026-12-12', 8);
  ok(S.dayCounts(P).get('2026-12-12') === 2, 'Dezember-Einträge in der Heatmap');
  ok(S.goalProgress(P, M.getGoal(P, km.id), '2026-12-12').text.startsWith('8 von 500 km'), 'Kilometer im Dezember zählen');
  ok(M.checkPeriods(M.getGoal(P, mc.id))[0] === '2026-12', 'Monats-Check Dezember im Probelauf');
  const r = M.addRecurring(P, q1.id, 'Lernen', 'woche', 1, '2026-12-12');
  ok(r.validFrom === '2026-12-12' && M.occurrences(r, [1])[0].opens === '2026-12-14', 'Q1-Aufgabe läuft im Probelauf ab nächstem Montag');
  ok(validateState(JSON.parse(JSON.stringify((M.setSettings(P, { probelauf: true, probeSince: '2026-12-12' }), P)))) === null, 'Einstellung Probelauf ist gültig');
  const wc = M.addGoal(P, { areaId: a.id, title: 'Woche?', kind: 'wochencheck', question: 'Woche?' }, '2026-12-12');
  ok(!M.dueChecks(P, '2026-12-12').some((x) => x.goal.id === wc.id && x.period === '2026-W49'), 'vergangene Woche vor dem Probelauf wird nicht nachgefordert');
  ok(M.dueChecks(P, '2026-12-12').some((x) => x.goal.id === wc.id && x.period === '2026-W50'), 'laufende Woche ist fällig');
  M.setCheck(P, mc.id, '2026-12', 'ja', '2026-12-28');
  ok(/Ja in 1 von 13 Monaten/.test(S.goalProgress(P, M.getGoal(P, mc.id), '2026-12-28').text), 'Monats-Check im Probelauf: von 13');
  ok(!/im Plan/.test(S.goalProgress(P, M.getGoal(P, km.id), '2026-12-12').text), 'kein Plan-Wert im Probelauf');

  D.setProbe(true, '2026-12-12', '2026-12-12');
  ok(D.yearStart() === '2026-12-12' && D.yearWeeks()[0] === '2026-W50', 'mit Startdatum zählt der Probelauf erst ab diesem Tag');
  ok(S.activeRatio(P, '2026-12-12').total === 1, 'aktive Tage: 1 von 1 am Starttag');
  ok(D.yearMonths()[0] === '2026-12', 'Dezember bleibt als Monat sichtbar');
  D.setProbe(true, '2026-12-12', '2026-12-25');
  ok(D.yearStart() === '2026-12-01', 'Startdatum in der Zukunft wird ignoriert');
  D.setProbe(true, '2027-01-01');
  ok(D.yearStart() === '2027-01-01' && !D.probeActive(), 'am 1. Januar endet der Probelauf von selbst');
  ok(!S.dayCounts(P).has('2026-12-12'), 'Dezember zählt danach nicht mehr');
  ok(S.goalProgress(P, M.getGoal(P, km.id), '2027-01-02').text.startsWith('0 von 500 km'), 'Kilometer starten 2027 bei null');
  ok(M.checkPeriods(M.getGoal(P, mc.id))[0] === '2027-01', 'Monats-Checks wieder ab Januar');
  ok(M.occurrences(r, [1])[0].opens === '2027-01-04', 'wiederkehrende Aufgabe läuft 2027 normal weiter');
  ok(M.occurrences(rv)[0].opens === '2027-01-01' && !M.sessionsForDay(P, '2026-12-14').length, 'ab Januar gilt wieder nur 2027');
  D.setProbe(false);
}

// ---- Fokus: aufklappbare Ziele ----
{
  const V = await import('../views.js');
  const F = emptyState();
  const a = M.addArea(F, 'Bereich');
  const g = M.addGoal(F, { areaId: a.id, title: '<b>Ziel</b>', kind: 'meilenstein' }, '2026-12-12');
  M.addStep(F, g.id, 'Schritt <i>eins</i>', 'klein');
  const ctxF = { state: F, t: '2026-12-12', timer: { mode: 'arbeit', running: false, remainingMs: 0, stepId: null }, openGoals: [] };
  const zu = V.fokus(ctxF);
  ok(zu.includes('aria-expanded="false"') && !zu.includes('Schritt &lt;i&gt;eins'), 'Fokus: Ziel zu, Schritte verborgen');
  const auf = V.fokus({ ...ctxF, openGoals: [g.id, 'geloescht'] });
  ok(auf.includes('aria-expanded="true"') && auf.includes('Schritt &lt;i&gt;eins&lt;/i&gt;') && !auf.includes('<b>Ziel</b>'), 'Fokus: aufgeklappt, Texte escaped');
}

// ---- Morning Brief: Darstellung ----
{
  const V = await import('../views.js');
  const h = V.briefBody([
    { t: 'p', r: [{ x: 'Volle Version', u: 'https://claude.ai/artifact/x' }] },
    { t: 'p', r: [{ x: '<img src=x onerror=alert(1)>' }] },
    { t: 'h', r: [{ x: 'Dein Tag' }] },
    { t: 'li', r: [{ x: '08:00 Arbeit' }] }, { t: 'li', r: [{ x: '18:00 Handball' }] },
    { t: 'p', r: [{ x: 'böse', u: 'javascript:alert(1)' }] },
  ]);
  ok(!h.includes('<img'), 'Brief: HTML im Text wird escaped');
  ok(h.includes('<ul><li>08:00 Arbeit</li><li>18:00 Handball</li></ul>'), 'Brief: Listenpunkte werden zu einer Liste');
  ok(h.includes('href="https://claude.ai/artifact/x"') && !h.includes('javascript:'), 'Brief: nur https-Links');
}

// ---- Morning Brief: Brief-Optik ----
{
  const B = await import('../brief.js');
  const e = B.parseEvent('09:30–11:00 · Long Run · optional · Sport');
  ok(e && e.start === 570 && e.end === 660 && e.title === 'Long Run' && e.extra === 'optional' && e.cat === 'sport', 'Brief: Termin wird erkannt');
  const e2 = B.parseEvent('13:00–16:00 · Work (TR)');
  ok(e2 && e2.cat === 'tr' && e2.title === 'Work', 'Brief: Kategorie in Klammern');
  ok(B.parseEvent('frei 11:00–13:00') === null && B.parseEvent('Heute keine Termine') === null, 'Brief: frei und Text sind keine Termine');
  ok(B.parseEvent('ganztägig · Dritter Advent · Feiertag').allDay, 'Brief: ganztägig');
  const w = B.parseWeather(['Morgens 2–3°, Glätte, bis 40 % Niesel · mittags 3–4°, bis 45 % Regen · abends 2–3°, bis 35 % Regen']);
  ok(w && w.length === 3 && w[0].label === 'Morgens' && w[0].temp === '2–3°' && /Glätte/.test(w[0].desc), 'Brief: altes Wetterformat in einer Zeile');
  const w2 = B.parseWeather(['Morgens: 2–3° · Glätte', 'Mittags: 4°', 'Abends: −1 bis 2° · klar', 'Nachts: −3° · Glatteis']);
  ok(w2 && w2.length === 4 && w2[2].temp === '−1–2°' && w2[3].desc === 'Glatteis' && w2[0].desc === 'Glätte', 'Brief: Wetter als vier Punkte');
  const L = (x) => ({ t: 'li', r: [{ x }] }); const H = (x) => ({ t: 'h', r: [{ x }] }); const P = (x, b) => ({ t: 'p', r: [{ x, b }] });
  const html = B.briefView([
    { t: 'p', r: [{ x: 'Volle Version öffnen', u: 'https://claude.ai/artifact/x' }] }, P('Ruhiger Tag <b>', true), P('Zusammenfassung'),
    H('Wetter'), L('Morgens: 2° · Regen'), H('Dein Tag'), L('09:00–10:00 · A · Arbeit'), L('09:30–11:00 · <img src=x> · Sport'), L('15:00–16:00 · C'), L('frei 11:00–15:00'),
    H('Postfach'), L('Keine Mail wartet auf deine Antwort'), H('Morgen'), L('10:00–13:30 · Work · TR'), H('Sonstiges'), L('Extra'),
  ], '2026-12-12', 'Erstellt heute');
  ok(!html.includes('<img') && html.includes('Ruhiger Tag &lt;b&gt;'), 'Brief-Optik: Text wird escaped');
  ok(html.includes('b-wetter') && html.includes('3 Termine') && html.includes('240 min frei') && html.includes('b-morgen') && html.includes('So<strong>13'), 'Brief-Optik: Wetter, Termine, Lücke, Morgen');
  ok((html.match(/width:calc\(50%/g) || []).length === 2, 'Brief-Optik: überlappende Termine nebeneinander');
  ok(html.includes('Extra') && html.includes('href="https://claude.ai/artifact/x"'), 'Brief-Optik: unbekannter Abschnitt und Link bleiben');
  // Randfälle aus der Prüfung
  ok(B.parseEvent('9–10 Uhr · Meeting').start === 540 && B.parseEvent('09:00 Uhr – 10:00 Uhr: Meeting').title === 'Meeting', 'Brief: lockere Zeitformate');
  ok(B.parseEvent('09:00−10:00 Meeting').title === 'Meeting' && B.parseEvent('09:00‑10:00 · A').end === 600, 'Brief: andere Bindestriche, ohne Trenner');
  ok(B.parseEvent('27:00–28:99 · X') === null && B.parseEvent('ganztägig') === null, 'Brief: ungültige Zeiten');
  const mn = B.parseEvent('22:00–01:00 · Party');
  ok(mn.end === 1440 && /bis 01:00/.test(mn.extra), 'Brief: über Mitternacht');
  ok(B.parseEvent('09:00–10:00 · A · constructor').cat === '' && B.parseEvent('09:00–10:00 · A · Sport · optional').cat === 'sport', 'Brief: Kategorie robust');
  ok(B.parseWeather(['Morgens: 14° · klar', 'Mittag: 24° · sonnig']).length === 2, 'Brief: Wetter im Singular');
  const pb = B.parseBrief([H('Guten Morgen, Louis'), P('Text'), H('Wetter'), L('Morgens: 2°'), H('Wetter morgen'), L('Morgens: 5°'), H('Postfach heute'), L('Keine'), P('Ende'), { t: 'p', r: [{ x: 'Volle Version öffnen', u: 'https://a.b/c' }] }]);
  ok(pb.sec.postfach && !pb.sec.morgen && pb.other.length >= 2 && pb.link === 'https://a.b/c', 'Brief: Abschnitte, Duplikate, Link am Ende');
  const viel = B.briefView([H('Dein Tag'), ...['08:00-11:00 · a', '11:00-14:00 · b', '11:30-12:30 · c', '09:30-12:30 · d', '11:00-13:30 · e', '12:30-14:00 · f', '09:00–09:15 · g', '09:15–09:30 · h'].map(L), P('10:00–11:00 · Absatztermin')], '2026-12-12');
  ok(/9 Termine/.test(viel), 'Brief: Termine auch aus Absätzen');
  // Zufallstest: Blöcke dürfen sich nicht überdecken
  let overlap = 0;
  for (let run = 0; run < 1500; run++) {
    const items = [];
    for (let k = 0, n = 3 + (run % 6); k < n; k++) { const a = 7 * 60 + Math.floor(Math.random() * 48) * 15; const d = 15 * (1 + Math.floor(Math.random() * 12)); const z = Math.min(a + d, 23 * 60 + 45); items.push(L(`${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}–${String(Math.floor(z / 60)).padStart(2, '0')}:${String(z % 60).padStart(2, '0')} · t${k}`)); }
    const html = B.briefView([H('Dein Tag'), ...items], '2026-12-12');
    const boxes = [...html.matchAll(/top:([\d.]+)px;height:([\d.]+)px;left:([\d.]+)%;width:calc\(([\d.]+)%/g)].map((m) => ({ t: +m[1], b: +m[1] + +m[2], l: +m[3], r: +m[3] + +m[4] }));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i], Bx = boxes[j];
      if (A.t < Bx.b - 0.5 && Bx.t < A.b - 0.5 && A.l < Bx.r - 0.5 && Bx.l < A.r - 0.5) overlap++;
    }
  }
  ok(overlap === 0, `Brief: keine überdeckten Termine (Zufallstest, ${overlap} Treffer)`);
  const roh = B.briefView([P('Nur ein Satz'), L('irgendwas')], '2026-12-12');
  ok(roh.includes('irgendwas'), 'Brief-Optik: unstrukturierter Text geht nicht verloren');

  // Nachrichten
  const N = (...r) => ({ t: 'li', r: r.map(([x, u]) => ({ x, u: u || '' })) });
  const n1 = B.parseNews(N(['Deutschland · '], ['Neue Bahnstrecke', 'https://example.com/a'], [' · Züge fahren ab Juli. · Zeitung, 16.06.']));
  ok(n1.group === 'Deutschland' && n1.title === 'Neue Bahnstrecke' && n1.url === 'https://example.com/a' && n1.text === 'Züge fahren ab Juli.' && n1.src === 'Zeitung, 16.06.', 'Nachrichten: Meldung zerlegt');
  const n2 = B.parseNews(N(['Welt · Titel ohne Link · Ein Satz. · Quelle, 1.1.']));
  ok(n2.group === 'Welt' && n2.title === 'Titel ohne Link' && n2.text === 'Ein Satz.' && n2.src === 'Quelle, 1.1.' && !n2.url, 'Nachrichten: auch ohne Link');
  const NU = (...r) => B.briefView([H('Nachrichten'), N(...r)], '2026-12-12');
  for (const [name, html, parts] of [
    ['Quelle statt Titel verlinkt', NU(['Deutschland · Titel X · Satz Y. · '], ['Zeitung', 'https://example.com/q'], [', 19.12.']), ['Titel X', 'Satz Y.', 'Zeitung', '19.12.', 'Deutschland']],
    ['Gruppe mit Doppelpunkt', NU(['Welt: Titel X · Satz Y. · Quelle']), ['>Welt<', '>Titel X<', '>Satz Y.<', '>Quelle<']],
    ['Titel beginnt wie eine Gruppe', NU(['Deutschland gewinnt das Spiel · Satz Y. · Quelle']), ['>Deutschland gewinnt das Spiel<', '>Satz Y.<']],
    ['Link im Satz', NU(['Welt · Titel X · Satz mit '], ['Link', 'https://example.com/l'], [' Ende. · Quelle']), ['Titel X', 'Satz mit', 'Link', 'Ende.', 'Quelle']],
    ['Text vor dem Titel', NU(['Region Nord · '], ['T', 'https://example.com/t'], [' · Satz']), ['Region Nord', '>T<', 'Satz']],
    ['zweiter Link', NU(['T', 'https://example.com/1'], [' · Satz · '], ['Q', 'https://example.com/2']), ['example.com/1', 'example.com/2', 'Satz']],
  ]) ok(parts.every((x) => html.includes(x)), `Nachrichten: nichts verloren (${name})`);
  const sub = B.briefView([H('Nachrichten'), H('Deutschland'), N(['A', 'https://example.com/a'], [' · S · Q']), P('Welt'), N(['Nur Titel', 'https://example.com/b'])], '2026-12-12');
  ok(sub.includes('2 Meldungen') && /Deutschland<[\s\S]*>A<[\s\S]*>Welt<[\s\S]*Nur Titel/.test(sub) && !sub.includes('Volle Version'), 'Nachrichten: Gruppen als Zwischenüberschrift');
  const n3 = B.parseNews(N(['Titel mit · Punkt', 'https://example.com/b'], [' · Satz mit · Punkt. · Quelle']));
  ok(n3.group === '' && n3.title === 'Titel mit · Punkt' && n3.text === 'Satz mit · Punkt.' && n3.src === 'Quelle', 'Nachrichten: Trennpunkt im Text, Gruppe fehlt');
  ok(B.parseNews(N(['Weltcup startet · Satz. · Q'])).group === '' && B.parseNews(N(['Region: '], ['T', 'https://example.com/c'])).group === 'Region', 'Nachrichten: Gruppe nur als ganzes Wort');
  const news = B.briefView([H('Nachrichten'), N(['Welt · '], ['W1', 'https://example.com/w'], [' · <img src=x> · Q']), N(['Deutschland · '], ['D1', 'javascript:alert(1)'], [' · Satz · Q']), N(['Nur Link', 'https://example.com/z'])], '2026-12-12');
  ok(news.includes('3 Meldungen') && news.indexOf('D1') < news.indexOf('W1') && !news.includes('javascript:') && !news.includes('<img') && news.includes('Nur Link') && !news.includes('Volle Version'), 'Nachrichten: Reihenfolge, sichere Links, nichts verloren');
  ok(!B.briefView([H('Nachrichten'), H('Morgen'), L('10:00–11:00 · A')], '2026-12-12').includes('b-news'), 'Nachrichten: leerer Abschnitt fehlt');
}

// ---- Durch die Tage blättern ----
{
  const V = await import('../views.js');
  D.setProbe(false);
  const t = '2027-03-10';
  const head = (day) => V.header({ state: emptyState(), t, day, tab: 'dashboard', sync: { text: 'Sync', kind: '' }, hasData: true, brief: { edited: '2027-03-10T06:17:00', blocks: [{ t: 'p', r: [{ x: 'a' }] }] } });
  const off = (h, name) => new RegExp(`aria-label="${name}, gezeigt: [^"]*" disabled`).test(h);
  const now = head(t); const gestern = head('2027-03-09'); const start = head('2027-01-01');
  ok(now.includes('>Heute</h1>') && off(now, 'Einen Tag vor') && !off(now, 'Einen Tag zurück') && now.includes('data-a="brief"') && !now.includes('day-today'), 'Blättern: heute, vorwärts gesperrt');
  ok(gestern.includes('>9. März</h1>') && gestern.includes('Dienstag · gestern') && !off(gestern, 'Einen Tag vor') && gestern.includes('day-today') && !gestern.includes('data-a="brief"'), 'Blättern: früherer Tag zeigt das Datum');
  ok(off(start, 'Einen Tag zurück') && start.includes('vor 68 Tagen'), 'Blättern: endet am ersten Tag');
  const st = emptyState();
  M.addPlanEntry(st, 2, 'Gym', '2027-01-01');
  const s0 = M.sessionsForDay(st, '2027-03-09')[0];
  if (s0) M.cancelSession(st, s0);
  const weg = M.struckSessions(st, '2027-03-09');
  ok(s0 && weg.length === 1 && M.sessionsForDay(st, '2027-03-09').length === 0 && M.struckSessions(st, '2027-03-10').length === 0, 'Wochenplan: gestrichenes Training lässt sich zurückholen');
  M.restoreSession(st, weg[0].id);
  ok(M.sessionsForDay(st, '2027-03-09').length === 1 && !M.struckSessions(st, '2027-03-09').length, 'Wochenplan: zurückgeholt');
  ok(V.moveFrom('2027-02-01', t) === '2027-02-01' && V.moveFrom('2027-03-12', t) === '2027-03-09' && V.moveFrom('2027-01-01', '2027-01-01') === '2027-01-01', 'Verschieben: frühester Tag');
}

// ---- Demo-Modus ----
{
  D.setProbe(false);
  const { buildDemo, demoBrief, DEMO_TODAY } = await import('../demo.js');
  const demo = buildDemo();
  const demo2 = buildDemo();
  ok(validateState(JSON.parse(JSON.stringify(demo))) === null, 'Demo-Daten sind gültig');
  ok(M.goals(demo).length >= 10, 'Demo hat alle Ziele');
  const pr = (st) => M.goals(st).map((g) => Math.round(S.goalProgress(st, g, DEMO_TODAY).pct || 0)).join();
  ok(pr(demo) === pr(demo2), 'Demo sieht bei jedem Start gleich aus');
  const all = S.overallProgress(demo, DEMO_TODAY);
  ok(all > 25 && all < 75, `Gesamtfortschritt Mitte Juni plausibel (${Math.round(all)} %)`);
  ok(S.activeRatio(demo, DEMO_TODAY).active > 120, 'viele aktive Tage');
  ok(!list(demo, 'habitLog').some((h) => h.day >= DEMO_TODAY), 'heute ist noch nichts abgehakt');
  ok(demoBrief().blocks.length > 5, 'Demo-Brief vorhanden');
  D.initClock('?demo&testdatum=2027-03-01');
  ok(D.today() === DEMO_TODAY, 'Demo hat immer ihr eigenes Datum');
  D.initClock('');
  console.log('   Demo:', M.goals(demo).map((g) => `${g.title.slice(0, 28)}… ${S.goalProgress(demo, g, DEMO_TODAY).text}`).join('\n         '));
}

// ---- WHOOP ----
{
  const { runWhoopTests } = await import('./whoop.mjs');
  await runWhoopTests(ok);
  const { runPushTests } = await import('./push.mjs');
  runPushTests(ok);
  const { runTrainingTests } = await import('./training.mjs');
  runTrainingTests(ok);
  const { runFlowTests } = await import('./ablauf.mjs');
  await runFlowTests(ok);
}

console.log(fails ? `\n${fails} Test(s) fehlgeschlagen` : '\nAlle Tests bestanden');
process.exit(fails ? 1 : 0);
