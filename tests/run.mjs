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

console.log(fails ? `\n${fails} Test(s) fehlgeschlagen` : '\nAlle Tests bestanden');
process.exit(fails ? 1 : 0);
