// Ziele 2027 – Steuerung: Zustand, Ereignisse, Dialoge, Sync.

import { loadJSON, saveJSON, emptyState, merge, isTestMode, isDemo, get, newId, upsert, SCHEMA, validateState, restamp } from './store.js';
import { buildDemo, demoBrief, demoWhoop } from './demo.js';
import * as D from './dates.js';
import * as M from './model.js';
import * as S from './stats.js';
import * as V from './views.js';
import * as T from './timer.js';
import {
  handleRedirect, startSignIn, getToken, tokenExpiresAt, hasClientId, maySilentRenew,
  account, setAccountEmail, signOut,
} from './auth.js';
import { syncWithDrive, fetchUserEmail, AuthError, NewerSchemaError } from './sync.js';
import * as N from './notion.js';
import * as W from './whoop.js';
import * as C from './training.js';
import * as P from './push.js';

D.initClock();
const testMode = isTestMode();
const demo = isDemo();
const testLabel = demo ? 'Demo' : 'Testmodus';
const $ = (id) => document.getElementById(id);

// Die Demo startet bei jedem Öffnen frisch mit denselben Beispieldaten
if (demo) {
  try { Object.keys(localStorage).filter((k) => k.startsWith('ziele2027:demo:')).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* egal */ }
}
let state = demo ? buildDemo() : (loadJSON('state', null) || emptyState());
if (demo) saveJSON('state', state);
let conflicts = loadJSON('conflicts2', []);
let tab = loadJSON('tab', 'dashboard');
let viewDay = ''; // Tag im Reiter „Heute“; leer = heute
let timerOpen = false; // Timer-Einstellungen im Reiter Bereiche aufgeklappt?
let stepOpen = loadJSON('schrittOffen', false) === true; // Karte „Nächster Schritt“ aufgeklappt?
let trainingsOpen = false; // Liste „Letzte Trainings“ im Reiter Sport aufgeklappt?
let openGoals = (() => { const v = loadJSON('fokusOffen', []); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; })(); // im Fokus aufgeklappte Ziele
let bingoEdit = false;
let dialog = null; // { kind, arg }
let sync = { text: '…', kind: '' };
let syncing = false;
let lastError = '';
let changeSeq = 0; // zählt lokale Änderungen, damit ein laufender Sync sie nicht verschluckt

// Testeinträge des Prototyps entfernen
if (M.cleanupPrototype(state)) persist();
if (!testMode) { try { localStorage.removeItem('ziele2027:conflicts'); localStorage.removeItem('ziele2027:briefZu'); } catch (e) { /* egal */ } }

function badDayKey() { return `badDay-${D.today()}`; }
function isBadDay() { return loadJSON(badDayKey(), false); }

function hasData() { return M.areas(state).length > 0; }

// ---------- Notion ----------
let notionLoading = false;
function notionUrl() { return M.settings(state).notionUrl || ''; }
function notionEnabled() { return !testMode && !!notionUrl(); }
function notionCtx() {
  if (!notionEnabled()) return { enabled: false };
  return { enabled: true, loading: notionLoading, ...N.cached() };
}
function applyNotionDays() { S.setExternalDays(notionEnabled() ? N.cached().doneDays : {}); M.setCalendar(notionEnabled() ? C.byDay(C.cached().events) : null); }

async function refreshNotion({ quiet = true } = {}) {
  if (!notionEnabled() || notionLoading) return;
  const token = getToken();
  if (!token) { if (!quiet) toast('Für Notion bitte zuerst mit Google verbinden'); return; }
  notionLoading = true;
  safeRender();
  let loaded = false;
  try {
    await N.refresh(notionUrl(), token, D.today());
    loaded = true;
  } catch (e) {
    if (!quiet) toast(e.message);
  } finally {
    notionLoading = false;
    applyNotionDays();
    applyZeitkonto();
    safeRender();
    renderSettingsSafely();
    if (loaded && dialog && dialog.kind === 'brief') openDialog('brief'); // offener Brief: neuen Stand zeigen
    openWantedBrief(loaded ? 'geladen' : 'fehler');
  }
}

// Wochen-Check zum Zeitkonto eintragen. Erst nach einem Sync, sonst könnte eine Antwort vom anderen Gerät überschrieben werden.
let syncedOnce = false;
function applyZeitkonto() {
  if (!syncedOnce || !notionEnabled()) return;
  if (M.applyBalances(state, N.cached().zeitkonto)) { persist(); scheduleSync(); }
}

// ---------- Trainings aus dem Google-Kalender ----------
let calLoading = false;
function calCtx() { return { bridge: notionEnabled(), loading: calLoading, ...(notionEnabled() ? C.cached() : { events: [], at: 0, error: '' }) }; }
async function refreshCalendar({ quiet = true } = {}) {
  if (!notionEnabled() || calLoading) return false;
  if (quiet && M.settings(state).calOn === false) return false; // bewusst ausgeschaltet
  const token = getToken();
  if (!token) { if (!quiet) toast('Bitte zuerst mit Google verbinden'); return false; }
  calLoading = true;
  let loaded = false;
  safeRender();
  try {
    await C.refresh(notionUrl(), token);
    loaded = true;
    if (!quiet) toast('Trainings aus dem Kalender geladen');
  } catch (e) {
    if (!quiet) toast(e.message);
  } finally {
    calLoading = false;
    applyNotionDays();
    applyTrainings();
    safeRender();
  }
  return loaded;
}
// Gelaufene Kilometer aus WHOOP eintragen. Nur direkt nach einem Sync: sonst zählte ein Lauf doppelt,
// der inzwischen auf einem anderen Gerät eingetragen wurde, oder ein dort gelöschter käme zurück.
function newRuns() {
  const g = M.runGoal(state);
  const { on, data } = whoopCtx();
  if (!g || !on || !data) return [];
  return W.autoRuns(data, M.amountEntries(state, g.id), V.runRange(D.today(), loadJSON('whoopWeg', [])), (id) => M.runKnown(state, id));
}
function applyRuns() {
  const runs = newRuns();
  if (!runs.length) return;
  for (const w of runs) M.addRun(state, M.runGoal(state).id, w);
  persist();
  scheduleSync();
  toast(runs.length === 1 ? `Lauf übernommen: ${S.fmtAmount(runs[0].km)} km` : `${runs.length} Läufe übernommen`);
}

// Kalender beim ersten erfolgreichen Laden einschalten und Trainings über WHOOP abhaken. Erst nach einem Sync (wie beim Zeitkonto).
function applyTrainings() {
  if (!syncedOnce || !notionEnabled()) return;
  let changed = 0;
  if (M.settings(state).calOn === undefined && C.cached().events.length && M.goals(state).some((g) => g.kind === 'training')) {
    M.setSettings(state, { calOn: true, calSince: D.today() });
    toast('Deine Trainings kommen jetzt aus dem Google-Kalender');
    changed++;
  }
  const data = whoopOn() && W.cached().data;
  if (data && M.calendarStart(state) && !calLoading) {
    // Nur mit frischem Kalender, sonst bekäme ein inzwischen verschobener oder gelöschter Termin den Haken
    if (C.fresh()) changed += C.matchDone(state, data.workouts, D.today());
    else if (C.due()) refreshCalendar(); // ruft am Ende wieder hierher
  }
  if (changed) { persist(); scheduleSync(); }
}

// ---------- Benachrichtigung zum Morning Brief ----------
// Wunsch merken (übersteht auch den kurzen Sprung zur Google-Anmeldung) und den Brief öffnen, sobald der heutige da ist.
const briefWanted = () => !testMode && Date.now() - Number(loadJSON('briefWunsch', 0) || 0) < 5 * 60_000;
function wantBrief() {
  saveJSON('briefWunsch', Date.now());
  briefResult = '';
  if (tab !== 'dashboard') { tab = 'dashboard'; saveJSON('tab', tab); }
  viewDay = '';
}
// result: 'geladen' (Laden ist durch) oder 'fehler' (ging nicht): dann zeigen, was da ist. Ohne Ergebnis nur den Brief von heute.
let briefResult = '';
function openWantedBrief(result = '') {
  if (!briefWanted()) return;
  if (result) briefResult = result;
  if (dialog && dialog.kind !== 'brief') return; // Fenster mit Eingaben offen: erst nach dem Schließen
  const info = V.briefInfo(ctx());
  const fresh = !!info && info.age === 0;
  if (!fresh && !briefResult) return;
  saveJSON('briefWunsch', 0);
  openDialog('brief', !fresh && briefResult === 'fehler' ? 'fehler' : undefined);
}
async function pushAction(fn, done) {
  const token = getToken();
  if (!token) { toast('Bitte zuerst mit Google verbinden'); return; }
  try { await fn(notionUrl(), token); if (done) toast(done); } catch (e) { toast(e.message); }
  renderSettingsSafely();
}

// ---------- WHOOP ----------
// whoopOn (synchronisiert): verbunden. whoopWarten (nur dieses Gerät): Zeitpunkt, zu dem die Anmeldung gestartet wurde.
const whoopConnecting = () => Date.now() - Number(loadJSON('whoopWarten', 0) || 0) < 15 * 60_000;
let whoopLoading = false;
const appHour = () => new Date(D.nowMs()).getHours();
function whoopOn() { return demo || (notionEnabled() && M.settings(state).whoopOn === true); }
function whoopCtx() {
  const m = demo ? { data: W.clean(demoWhoop()), dataAt: D.nowMs(), error: '', connected: true } : W.cached();
  return { ...m, on: whoopOn(), bridge: notionEnabled(), connecting: !demo && whoopConnecting(), testMode, loading: whoopLoading, t: D.today(), hour: appHour(), hidden: loadJSON('whoopWeg', []) };
}
async function refreshWhoop({ quiet = true } = {}) {
  if (demo) { if (!quiet) toast('In der Demo sind das Beispielwerte'); return; }
  if (!notionEnabled() || whoopLoading || !(whoopOn() || whoopConnecting())) return;
  const token = getToken();
  if (!token) { if (!quiet) toast('Für WHOOP bitte zuerst mit Google verbinden'); return; }
  const had = !!W.cached().data;
  whoopLoading = true;
  safeRender();
  try {
    const r = await W.refresh(notionUrl(), token);
    if (r && r.connected && whoopConnecting()) {
      saveJSON('whoopWarten', 0);
      M.setSettings(state, { whoopOn: true });
      persist();
      scheduleSync();
      toast('WHOOP ist verbunden');
    } else if (r && !r.connected && !quiet && whoopConnecting()) toast('Noch nicht verbunden. Bitte erst bei WHOOP zustimmen');
  } catch (e) {
    if (!quiet) toast(e.message);
  } finally {
    whoopLoading = false;
    applyTrainings();
    if (!testMode && newRuns().length) runSync(); // trägt sie danach ein
    safeRender();
    if (!had && W.cached().data) pop('.whoop-karte', 'neu');
    renderSettingsSafely();
  }
}
function whoopIfDue() {
  if (document.visibilityState === 'visible' && W.due(D.today(), appHour(), whoopConnecting())) refreshWhoop();
}

const notionBusy = new Set(); // gegen Doppeltipps
async function notionDone(id) {
  if (notionBusy.has(id)) return;
  const token = getToken();
  if (!token) { toast('Für Notion bitte zuerst mit Google verbinden'); return; }
  const task = N.taskOf(id);
  if (!task) return;
  const undo = !!task.doneDay;
  const day = undo ? task.doneDay : D.today();
  notionBusy.add(id);
  N.setLocalDone(id, D.today(), !undo);
  applyNotionDays();
  render();
  try {
    if (undo) {
      await N.markUndone(notionUrl(), token, id, day, task.prev);
      toast('In Notion wieder geöffnet');
    } else {
      N.setPrev(id, await N.markDone(notionUrl(), token, id, day));
      toast('In Notion erledigt – nochmal tippen macht es rückgängig');
    }
  } catch (e) {
    N.setLocalDone(id, D.today(), undo); // zurücknehmen
    applyNotionDays();
    render();
    toast(`Notion: ${e.message}`);
  } finally {
    notionBusy.delete(id);
  }
}

// "5,5" oder "5.5" → 5.5; ungültig oder ≤ 0 → null
function parseAmount(v) {
  const t = String(v).trim();
  if (!/^\d+([.,]\d+)?$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 10000 ? n : null;
}

// Einstellungen nicht neu zeichnen, während dort gerade getippt wird
function renderSettingsSafely() {
  const a = document.activeElement;
  if (a && a.closest && a.closest('#dlg') && a.matches('input, textarea, select')) return;
  if (dialog && dialog.kind === 'settings') renderDialog();
}

// Angezeigter Tag: zurück bis zum Beginn der Zählung, nie in die Zukunft
function shownDay() {
  const t = D.today();
  return viewDay && viewDay < t && viewDay >= D.yearStart() ? viewDay : t;
}
function showDay(day) {
  viewDay = day < D.today() ? day : '';
  render();
}

function ctx() {
  const set0 = M.settings(state);
  D.setProbe(!!set0.probelauf, null, set0.probeSince);
  return {
    state, t: D.today(), tab, sync, testMode, demo, conflicts, hasData: hasData(), openGoals, timerOpen, stepOpen, trainingsOpen,
    day: shownDay(), badDay: isBadDay(), bingoEdit, timer: T.timerState(M.settings(state).pomodoroWork),
    account: account(), diag: diagnose(), notion: notionCtx(), whoop: whoopCtx(), cal: calCtx(), push: testMode ? { status: 'none' } : P.status(), brief: demo ? demoBrief() : notionEnabled() ? N.cached().brief : null,
  };
}

function diagnose() {
  return {
    'Gerät': /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Windows/.test(navigator.userAgent) ? 'PC' : 'anderes Gerät',
    'Home-Bildschirm-App': (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) ? 'ja' : 'nein',
    'Online': navigator.onLine ? 'ja' : 'nein',
    'Schlüssel gültig bis': getToken() ? new Date(tokenExpiresAt()).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '–',
    'Letzter Sync': loadJSON('lastSyncAt', 0) ? new Date(loadJSON('lastSyncAt', 0)).toLocaleString('de-DE') : '–',
    'Ungesendete Änderungen': loadJSON('dirty', false) ? 'ja' : 'nein',
    'Datenversion': String(SCHEMA),
    'Letzter Fehler': lastError || '–',
  };
}

// ---------- Darstellung ----------
// Einstiegs-Bewegung beim Öffnen, Reiterwechsel und Umschalten des Designs. Zwischendurch neu gezeichnete
// Elemente laufen an der richtigen Stelle weiter (--v), statt von vorn zu beginnen.
const ENTRY_MS = 1600;
let entryStart = -Infinity;
let entryTimer = null;
const entryRunning = () => performance.now() - entryStart < ENTRY_MS;
function entry() {
  entryStart = performance.now();
  clearTimeout(entryTimer);
  entryTimer = setTimeout(() => {
    // pop/auf mit entfernen, sonst starten sie erst jetzt (während .einstieg sind sie überdeckt)
    document.querySelectorAll('#inhalt .pop, #inhalt .auf').forEach((el) => el.classList.remove('pop', 'auf'));
    $('kopf').classList.remove('einstieg'); $('inhalt').classList.remove('einstieg');
  }, ENTRY_MS);
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) requestAnimationFrame(countUp);
}
// Zahlen in den Ringen zählen in 900 ms hoch. Sucht die Elemente in jedem Bild neu, weil render() sie ersetzt.
function countUp() {
  const f = Math.min(1, Math.max(0, (performance.now() - entryStart - 120) / 900));
  const e = 1 - (1 - f) ** 3;
  document.querySelectorAll('[data-zahl]').forEach((el) => { el.textContent = `${Math.round(Number(el.dataset.zahl) * e)}${el.dataset.rest}`; });
  if (f < 1) requestAnimationFrame(countUp);
}
// Kurzes Antippen-Feedback auf der frisch gezeichneten Kachel
function pop(selector, cls = 'pop') { const el = document.querySelector(selector); if (el) el.classList.add(cls); }

function render() {
  const run = entryRunning();
  for (const id of ['kopf', 'inhalt']) {
    $(id).style.setProperty('--v', run ? `${-Math.round(performance.now() - entryStart)}ms` : '0ms');
    $(id).classList.toggle('einstieg', run);
  }
  const c = ctx();
  $('kopf').innerHTML = V.header(c);
  const views = { dashboard: V.dashboard, fokus: V.fokus, sport: V.sport, bingo: V.bingo, roadmap: V.roadmap };
  $('inhalt').innerHTML = (views[tab] || V.dashboard)(c);
  document.querySelectorAll('.reiter button').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('an', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}

// Training im offenen Dialog. Über die Kennung, weil der Kalender inzwischen neu geladen sein kann.
function sessionOf(arg) { return M.sessionsForDay(state, arg.day).find((s) => s.key === arg.key) || null; }

function renderDialog() {
  if (!dialog) return;
  const c = ctx();
  const { kind, arg } = dialog;
  let html = '';
  if (kind === 'goal') html = V.goalDialog(c, arg);
  else if (kind === 'area') html = V.areaDialog(c, arg);
  else if (kind === 'goal-new') html = V.newGoalDialog(c, arg);
  else if (kind === 'session') {
    const s = sessionOf(arg);
    if (!s) { closeDialog(); return; }
    html = V.sessionDialog(c, s);
  } else if (kind === 'review') html = V.reviewDialog(c, arg);
  else if (kind === 'settings') html = V.settingsDialog(c);
  else if (kind === 'day') html = V.dayDialog(c, arg);
  else if (kind === 'habit') {
    html = V.habitDialog(c, arg);
    if (!html) { closeDialog(); return; }
  } else if (kind === 'minutes') {
    html = V.minutesDialog(c, arg);
    if (!html) { closeDialog(); return; }
  } else if (kind === 'amount') html = V.amountDialog(c, arg.id, arg.day, arg.run);
  else if (kind === 'probe') html = V.probeDialog(c);
  else if (kind === 'brief') html = V.briefDialog(c, arg === 'fehler');
  else if (kind === 'html') html = arg;
  const box = $('dlgInhalt');
  const scroll = $('dlg').scrollTop;
  const news = box.querySelector && box.querySelector('.b-news'); // zugeklappte Nachrichten bleiben beim Neuzeichnen zu
  const closed = !!news && !news.open;
  box.innerHTML = html;
  if (closed && box.querySelector('.b-news')) box.querySelector('.b-news').open = false;
  $('dlg').scrollTop = scroll;
  if ($('dlg').open) startWheels();
}

// ---------- Auswahlrad ----------
const RAD_H = 40; // Zeilenhöhe, siehe .rad-spalte in styles.css
const radIndex = (c) => Math.max(0, Math.min(c.children.length - 1, Math.round(c.scrollTop / RAD_H)));
function radValue(form, name) {
  const c = form.querySelector(`[data-rad="${name}"]`);
  return Number(c.dataset.min) + radIndex(c);
}
function radMark(c) {
  const i = radIndex(c);
  const old = c.querySelector('.an');
  if (old === c.children[i]) return;
  if (old) old.classList.remove('an');
  c.children[i].classList.add('an');
  c.setAttribute('aria-valuenow', Number(c.dataset.min) + i);
}
// Erst im sichtbaren Fenster möglich: vorher lässt sich nicht scrollen
function startWheels() {
  for (const c of document.querySelectorAll('#dlgInhalt [data-rad]')) {
    c.scrollTop = (Number(c.dataset.start) - Number(c.dataset.min)) * RAD_H;
    radMark(c);
    c.addEventListener('scroll', () => radMark(c), { passive: true });
    c.addEventListener('keydown', (e) => {
      const step = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
      if (!step) return;
      e.preventDefault();
      c.scrollTop = (radIndex(c) + step) * RAD_H;
    });
  }
}

function openDialog(kind, arg) {
  dialog = { kind, arg };
  renderDialog();
  const d = $('dlg');
  if (!d.open) { d.showModal(); d.scrollTop = 0; startWheels(); }
}

// Unterpunkte der geöffneten Routine ändern
function changeSubs(fn, opts) {
  const { id } = dialog.arg;
  commit(() => M.setHabitSubs(state, id, fn(M.habitSubs(get(state, 'goals', id))), D.today()), opts);
}
function addSub(text) { changeSubs((l) => [...l, { id: newId(), text: text.trim() }]); }

function closeDialog() {
  dialog = null;
  const d = $('dlg');
  if (d.open) d.close();
}

let toastTimer = null;
function toast(text) {
  const el = $('toast');
  // Bei offenem Dialog liegt der Dialog ganz oben – dann die Meldung im Dialog zeigen.
  const host = $('dlg').open ? $('dlg') : document.body;
  if (el.parentElement !== host) host.append(el);
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

function persist() {
  changeSeq++;
  const ok = saveJSON('state', state);
  saveJSON('dirty', true);
  if (!ok) toast('Speichern auf diesem Gerät fehlgeschlagen – Speicher voll? Bitte Backup exportieren.');
}

// Neu zeichnen, ohne dem Nutzer ein halb ausgefülltes Feld unter den Fingern wegzuziehen.
let renderPending = false;
function safeRender() {
  const a = document.activeElement;
  if (a && a.closest && a.closest('#inhalt') && a.matches('input, textarea, select')) {
    renderPending = true;
    return;
  }
  render();
}

// Änderung durchführen, speichern, neu zeichnen, Sync anstoßen.
function commit(fn, { redrawDialog = true } = {}) {
  const r = fn();
  persist();
  render();
  if (redrawDialog) renderDialog();
  scheduleSync();
  return r;
}

// ---------- Sync ----------
function setSync(text, kind = '') {
  sync = { text, kind };
  const pill = document.querySelector('.pill');
  if (pill) { pill.textContent = text; pill.className = `pill ${kind}`; pill.setAttribute('aria-label', `Sync-Status: ${text}. Antippen synchronisiert jetzt`); }
}

let syncTimer = null;
let syncAgain = false;
function scheduleSync(delay = 1500) {
  if (testMode) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync(), delay);
}

function conflictLabel(c) {
  const e = c.kept.deleted ? c.other : c.kept;
  const name = e.title || e.text || e.name || e.label || e.focus || c.id;
  return `${name} (${{ goals: 'Ziel', steps: 'Teilschritt', areas: 'Bereich', bingo: 'Bingo-Feld', checks: 'Check', habitLog: 'Gewohnheit' }[c.collection] || c.collection})`;
}

// Darf die App jetzt für eine stille Erneuerung kurz zu Google springen?
// Nur beim Öffnen bzw. Zurückkehren – nie, während ein Dialog offen ist oder der Timer läuft.
function mayRedirectNow() {
  return !dialog && !T.timerState().running;
}

// Solange die Seite von Google noch lädt, läuft die App hier weiter. Dann nichts mehr anfangen.
let redirecting = false;
function silentSignIn() {
  redirecting = true;
  setTimeout(() => { redirecting = false; runSync(); }, 15_000); // Sprung hat nicht geklappt
  setSync('Anmeldung …');
  startSignIn({ silent: true });
}

async function runSync({ allowRedirect = false } = {}) {
  if (testMode) { setSync(testLabel, 'warn'); return; }
  if (redirecting) return;
  if (syncing) { syncAgain = true; return; }
  if (!hasClientId()) { setSync('Client-ID fehlt', 'warn'); return; }
  if (!navigator.onLine) { setSync('Offline', 'warn'); openWantedBrief('fehler'); return; }
  if (!getToken()) {
    if ((allowRedirect || briefWanted()) && mayRedirectNow() && maySilentRenew()) { silentSignIn(); return; }
    setSync(account() ? 'Anmeldung nötig' : 'Nicht verbunden', 'warn');
    if (briefWanted() && !dialog) toast('Bitte einmal mit Google verbinden, dann öffnet sich der Brief'); // der Wunsch bleibt bestehen
    return;
  }
  syncing = true;
  syncAgain = false;
  setSync('Sync …');
  const seqAtStart = changeSeq;
  try {
    if (!account()) {
      const email = await fetchUserEmail();
      if (email) setAccountEmail(email);
    }
    const before = JSON.stringify(state.collections);
    const syncStart = Date.now();
    const res = await syncWithDrive(state, loadJSON('lastSyncAt', 0));
    // Was während des Syncs lokal geändert wurde, steckt nur in `state` – nochmals zusammenführen.
    state = changeSeq === seqAtStart ? res.state : merge(state, res.state, Number.MAX_SAFE_INTEGER).state;
    if (res.conflicts.length) {
      conflicts = conflicts.concat(res.conflicts.map((c) => ({ ...c, label: conflictLabel(c), at: Date.now() }))).slice(-30);
      saveJSON('conflicts2', conflicts);
    }
    if (!whoopOn() && !whoopConnecting() && W.cached().at) W.clear(); // auf einem anderen Gerät getrennt
    saveJSON('state', state);
    const changedMeanwhile = changeSeq !== seqAtStart;
    saveJSON('dirty', changedMeanwhile);
    saveJSON('lastSyncAt', syncStart);
    lastError = '';
    setSync(`Sync ✓ ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`, 'ok');
    if (changedMeanwhile) syncAgain = true;
    applyNotionDays();
    syncedOnce = true;
    applyZeitkonto();
    applyRuns();
    applyTrainings();
    if (notionEnabled() && C.due()) refreshCalendar();
    if (notionEnabled() && (briefWanted() || Date.now() - N.cached().at > 5 * 60_000)) refreshNotion();
    if (notionEnabled()) P.keepAlive(notionUrl(), getToken()).then(renderSettingsSafely).catch((e) => console.warn('Push', e));
    if (JSON.stringify(state.collections) !== before) {
      safeRender();
      // Offene Dialoge mit Eingaben nicht neu zeichnen (Getipptes ginge verloren).
      if (dialog && ['session'].includes(dialog.kind)) renderDialog();
    }
  } catch (e) {
    console.error(e);
    lastError = e instanceof TypeError ? 'Keine Verbindung zu Google' : e.message;
    if (e instanceof AuthError) setSync('Anmeldung nötig', 'warn');
    else if (e instanceof NewerSchemaError) setSync('Bitte neu laden', 'warn');
    else setSync('Sync-Fehler', 'warn');
  } finally {
    syncing = false;
    renderSettingsSafely();
    whoopIfDue(); // auch wenn Drive gerade hakt
    if (briefWanted() && !notionLoading) {
      if (!getToken()) syncAgain = true; // Schlüssel ist gerade abgelaufen: neu anmelden, dann öffnen
      else if (notionEnabled() && !briefResult) refreshNotion(); // Drive hakt, der Brief kommt trotzdem
      else openWantedBrief('fehler');
    }
    if (syncAgain) scheduleSync(500);
  }
}

// ---------- Import / Export ----------
async function exportData() {
  const copy = JSON.parse(JSON.stringify(state));
  if (testMode) copy.meta = { ...(copy.meta || {}), testExport: true };
  const name = `ziele-2027-backup-${D.dayKey(new Date())}${testMode ? '-TEST' : ''}.json`;
  const file = new File([JSON.stringify(copy, null, 1)], name, { type: 'application/json' });
  let done = false;
  // iPhone: über das Teilen-Menü (z. B. „In Dateien sichern“) – ein Download bleibt dort oft hängen.
  if (/iPhone|iPad/.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Ziele 2027 Backup' }); done = true; } catch (e) {
      if (e && e.name === 'AbortError') return; // abgebrochen
    }
  }
  if (!done) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  commit(() => M.setSettings(state, { lastExportAt: Date.now() }));
  toast('Backup-Datei erstellt');
}

let pendingImport = null;
async function readImport(file) {
  try {
    let data;
    try { data = JSON.parse(await file.text()); } catch (e) { throw new Error('Die Datei ist kein gültiges JSON.'); }
    const problem = validateState(data);
    if (problem) throw new Error(problem);
    if (!testMode && data.meta && data.meta.testExport) throw new Error('Das ist ein Backup aus dem Testmodus – es gehört nicht zu deinen echten Daten.');
    pendingImport = data;
    const count = (n) => Object.values(data.collections[n] || {}).filter((e) => !e.deleted).length;
    openDialog('html', V.importDialog(count('areas'), count('goals'), count('steps'), count('bingo')));
  } catch (e) {
    toast(`Import nicht möglich: ${e.message}`);
  }
}

// ---------- Ereignisse ----------
const actions = {
  'settings': () => { openDialog('settings'); runSync({ allowRedirect: false }); },
  'dlg-close': () => closeDialog(),
  'login': () => { if (briefWanted()) saveJSON('briefWunsch', Date.now()); try { startSignIn({ silent: false }); } catch (e) { toast(e.message); } },
  'logout': () => { signOut(); N.clear(); W.clear(); C.clear(); applyNotionDays(); setSync('Nicht verbunden', 'warn'); render(); renderDialog(); },
  'sync-now': () => { if (notionEnabled() && M.settings(state).calOn !== false) refreshCalendar(); runSync(); },
  'export': () => exportData(),
  'import': () => { $('importFile').value = ''; $('importFile').click(); },
  'import-confirm': (el) => {
    if (!pendingImport) return;
    // "merge": neuere Einträge gewinnen · "restore": der Stand aus der Datei gewinnt (holt auch Gelöschtes zurück)
    const imp = el.dataset.mode === 'restore' ? restamp(pendingImport) : pendingImport;
    pendingImport = null;
    commit(() => { state = merge(state, imp, Number.MAX_SAFE_INTEGER).state; });
    closeDialog();
    toast(el.dataset.mode === 'restore' ? 'Backup wiederhergestellt' : 'Import abgeschlossen');
  },
  'conflict-restore': (el) => {
    const c = conflicts[Number(el.dataset.i)];
    if (!c) return;
    commit(() => {
      const { id, updatedAt, ...data } = c.other;
      if (c.other.deleted) { state.collections[c.collection][c.id] = { ...c.other, updatedAt: Date.now() }; } else upsert(state, c.collection, c.id, data);
    });
    conflicts.splice(Number(el.dataset.i), 1);
    saveJSON('conflicts2', conflicts);
    renderDialog();
    toast('Andere Version wiederhergestellt');
  },
  'conflict-clear': () => { conflicts = []; saveJSON('conflicts2', conflicts); render(); renderDialog(); },

  'day-step': (el) => {
    const step = Number(el.dataset.step);
    showDay(D.addDays(shownDay(), step));
    const same = document.querySelector(`.tag-pfeil[data-step="${step}"]`); // Tastatur: Fokus bleibt auf dem Pfeil
    if (same) (same.disabled ? document.querySelector('.tag-pfeil:not(:disabled)') || same : same).focus({ preventScroll: true });
  },
  'day-today': () => showDay(D.today()),
  'heat-day': (el) => openDialog('day', el.dataset.day),
  'probe-info': () => openDialog('probe'),
  'brief': () => openDialog('brief'),
  'trainings-open': () => { trainingsOpen = !trainingsOpen; render(); pop('.trainings', 'auf'); },
  'push-on': () => pushAction(P.enable, 'Benachrichtigung eingeschaltet'),
  'push-off': () => pushAction(P.disable, 'Benachrichtigung ausgeschaltet'),
  'push-test': () => pushAction(P.test, 'Test ist unterwegs'),
  'timer-open': () => { timerOpen = !timerOpen; render(); pop('.timer-mehr', 'auf'); },
  'step-card': () => { stepOpen = !stepOpen; saveJSON('schrittOffen', stepOpen); render(); pop('.schritt-karte', 'auf'); },
  'goal-steps': (el) => {
    const id = el.dataset.id;
    openGoals = openGoals.includes(id) ? openGoals.filter((x) => x !== id) : [...openGoals, id];
    openGoals = openGoals.filter((x) => M.getGoal(state, x)); // gelöschte Ziele vergessen
    saveJSON('fokusOffen', openGoals);
    render();
    pop(`.ziel-zeile[data-id="${CSS.escape(id)}"] + .ziel-schritte`, 'auf');
  },
  'demo-open': () => { location.href = './?demo'; },
  'demo-exit': () => { location.href = './'; },
  'probe-toggle': () => {
    const on = !M.settings(state).probelauf;
    commit(() => M.setSettings(state, on ? { probelauf: true, probeSince: D.today() } : { probelauf: false }));
    closeDialog();
    toast(on ? 'Probelauf läuft – alles zählt schon mit' : 'Probelauf beendet');
  },
  'amount-add': (el) => {
    if (!D.inYear(el.dataset.day)) { toast('Einträge zählen ab 1. Januar 2027'); return; }
    openDialog('amount', { id: el.dataset.id, day: el.dataset.day });
    setTimeout(() => { const i = document.querySelector('[data-form="amount-quick"] input'); if (i) i.focus(); }, 50);
  },
  'amount-del': (el) => commit(() => M.deleteAmount(state, el.dataset.id)),
  'rec-toggle': (el) => {
    const r = M.allRecurring(state).find((x) => x.id === el.dataset.id);
    if (!r) return;
    const cur = M.recurringStatus(state, r.id, el.dataset.p);
    commit(() => M.setRecurringStatus(state, r, el.dataset.p, cur === 'erledigt' ? null : 'erledigt', el.dataset.day));
    if (cur !== 'erledigt') toast('Erledigt');
  },
  'rec-skip': (el) => {
    const r = M.allRecurring(state).find((x) => x.id === el.dataset.id);
    if (!r) return;
    const cur = M.recurringStatus(state, r.id, el.dataset.p);
    commit(() => M.setRecurringStatus(state, r, el.dataset.p, cur === 'entfaellt' ? null : 'entfaellt', el.dataset.day));
    if (cur !== 'entfaellt') toast('Entfällt diesmal – zählt nicht gegen dich');
  },
  'rec-del': (el) => commit(() => M.deleteRecurring(state, el.dataset.id)),
  'notion-done': (el) => notionDone(el.dataset.id),
  'whoop-refresh': () => refreshWhoop({ quiet: false }),
  'whoop-connect': async () => {
    const token = getToken();
    if (!notionEnabled()) { toast('Zuerst die Brücke in den Einstellungen eintragen'); return; }
    if (!token) { toast('Bitte zuerst mit Google verbinden'); return; }
    toast('WHOOP wird geöffnet …');
    try {
      const url = await W.connectUrl(notionUrl(), token);
      W.clear();
      saveJSON('whoopWarten', Date.now());
      location.href = url;
    } catch (e) { toast(e.message); }
  },
  'whoop-disconnect': async () => {
    const token = getToken();
    if (!token) { toast('Bitte zuerst mit Google verbinden'); return; }
    try {
      const revoked = await W.disconnect(notionUrl(), token);
      saveJSON('whoopWarten', 0);
      commit(() => M.setSettings(state, { whoopOn: false }));
      toast(revoked ? 'WHOOP getrennt' : 'Getrennt. Entzieh den Zugriff zur Sicherheit auch in der WHOOP-App');
    } catch (e) { toast(e.message); }
  },
  'whoop-copy': async () => {
    try { await navigator.clipboard.writeText(notionUrl()); toast('Adresse kopiert'); } catch (e) { toast('Kopieren nicht möglich. Bitte das Feld markieren und kopieren'); }
  },
  'run-take': (el) => {
    const g = M.runGoal(state);
    const w = g && whoopCtx().data && whoopCtx().data.workouts.find((x) => x.id === el.dataset.id);
    if (!w) return;
    if (M.amountEntries(state, g.id).some((e) => e.run === w.id)) return; // Doppeltipp
    if (w.km == null) {
      openDialog('amount', { id: g.id, day: w.day, run: w.id });
      setTimeout(() => { const i = document.querySelector('[data-form="amount-quick"] input'); if (i) i.focus(); }, 50);
      return;
    }
    commit(() => M.addAmount(state, g.id, w.day, w.km, w.id));
    toast(`${S.fmtAmount(w.km)} km eingetragen`);
  },
  'run-hide': (el) => {
    saveJSON('whoopWeg', [...loadJSON('whoopWeg', []), el.dataset.id].slice(-50));
    commit(() => M.skipRun(state, el.dataset.id));
  },
  'notion-refresh': () => refreshNotion({ quiet: false }),
  'toggle-badday': () => { saveJSON(badDayKey(), !isBadDay()); render(); },
  'design': (el) => {
    if (!window.design.setzen(el.dataset.design)) { toast('Speichern auf diesem Gerät nicht möglich'); return; }
    entry(); render(); renderDialog();
    const b = document.querySelector(`[data-design="${el.dataset.design}"]`);
    if (b) b.focus();
  },
  'habit': (el) => {
    commit(() => M.toggleHabit(state, el.dataset.id, el.dataset.day));
    pop(`.kachel.erledigt[data-a="habit"][data-id="${CSS.escape(el.dataset.id)}"]`);
  },
  'rad-item': (el) => { el.parentElement.scrollTop = Number(el.dataset.i) * RAD_H; }, // ohne Animation: sonst nähme ein schnelles „Eintragen“ die alte Zahl
  'minutes-open': (el) => openDialog('minutes', { id: el.dataset.id, day: el.dataset.day }),
  'minutes-reset': (el) => { commit(() => M.resetMinutes(state, el.dataset.id, el.dataset.day)); toast('Eintrag gelöscht'); },
  'habit-open': (el) => openDialog('habit', { id: el.dataset.id, day: el.dataset.day, edit: !!el.dataset.edit }),
  'habit-edit': () => {
    const input = document.querySelector('#dlgInhalt [data-form="sub-add"] input');
    if (dialog.arg.edit && input && input.value.trim()) addSub(input.value); // getippt, aber nicht auf + gedrückt
    dialog.arg.edit = !dialog.arg.edit;
    renderDialog();
  },
  'sub-toggle': (el) => {
    const { id, day } = dialog.arg;
    const sub = el.dataset.id;
    if (commit(() => M.toggleSub(state, get(state, 'goals', id), day, sub))) pop(`.kachel.erledigt[data-a="habit-open"][data-id="${CSS.escape(id)}"]`);
    const b = document.querySelector(`#dlgInhalt [data-a="sub-toggle"][data-id="${CSS.escape(sub)}"]`);
    if (b) b.focus();
  },
  'sub-del': (el) => changeSubs((l) => l.filter((s) => s.id !== el.dataset.id)),
  'session': (el) => {
    const s = M.sessionsForDay(state, el.dataset.day)[Number(el.dataset.i)];
    if (!s) return;
    commit(() => M.toggleSession(state, s));
    pop(`.kachel.erledigt[data-a="session"][data-i="${el.dataset.i}"]`);
  },
  'session-menu': (el) => { const s = M.sessionsForDay(state, el.dataset.day)[Number(el.dataset.i)]; if (s) openDialog('session', { day: el.dataset.day, key: s.key }); },
  'cal-refresh': () => refreshCalendar({ quiet: false }),
  'cal-on': async () => { // erst laden, dann umschalten: sonst wären ohne Kalender alle Trainings weg
    if (!(await refreshCalendar({ quiet: false }))) return;
    commit(() => M.setSettings(state, { calOn: true, calSince: M.settings(state).calSince || D.today() }));
    applyTrainings();
  },
  'session-restore': (el) => { commit(() => M.restoreSession(state, el.dataset.id)); toast('Training ist wieder geplant'); },
  'cal-off': () => { commit(() => M.setSettings(state, { calOn: false })); toast('Der Kalender ist aus, es gilt wieder der Wochenplan'); },
  'session-toggle-dlg': () => {
    const s = sessionOf(dialog.arg);
    if (s) commit(() => M.toggleSession(state, s));
    closeDialog();
  },
  'session-cancel': () => {
    const s = sessionOf(dialog.arg);
    if (s) commit(() => M.cancelSession(state, s));
    closeDialog();
    toast('Training für diesen Tag gestrichen');
  },

  'step-done': (el) => stepDone(el.dataset.id),
  'step-skip': (el) => { commit(() => M.skipStep(state, el.dataset.id)); toast('Übersprungen – morgen ist er wieder dran'); },
  'step-timer': (el) => { T.setStep(el.dataset.id); tab = 'fokus'; saveJSON('tab', tab); entry(); render(); window.scrollTo(0, 0); },
  'step-toggle': (el) => stepDone(el.dataset.id),
  'timer-step': (el) => { T.setStep(el.dataset.id); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
  'check': (el) => {
    const cur = M.getCheck(state, el.dataset.id, el.dataset.p);
    const v = cur && cur.value === el.dataset.v ? null : el.dataset.v;
    commit(() => M.setCheck(state, el.dataset.id, el.dataset.p, v));
  },

  'timer-start': () => { const s = M.settings(state); T.start(s.pomodoroWork, s.pomodoroPause); },
  'timer-pause': () => T.pause(),
  'timer-reset': () => { const s = M.settings(state); T.reset(s.pomodoroWork, s.pomodoroPause); },
  'timer-mode': (el) => { const s = M.settings(state); T.reset(s.pomodoroWork, s.pomodoroPause, el.dataset.m); },

  'bingo': (el) => {
    const i = Number(el.dataset.i);
    if (i === M.FREE_CELL) return;
    if (bingoEdit) {
      const c = M.bingoCells(state)[i];
      openDialog('html', V.textDialog('Bingo-Feld', 'Kleiner Erfolg', c.text, 'bingo-text', `data-i="${i}"`));
      return;
    }
    const n0 = S.bingoStatus(state).lines.length;
    commit(() => M.toggleBingo(state, i));
    if (S.bingoStatus(state).lines.length > n0) toast('Bingo!');
  },
  'bingo-edit': () => { bingoEdit = !bingoEdit; render(); },

  'q-focus': (el) => {
    const q = Number(el.dataset.q);
    openDialog('html', V.textDialog(`Fokus-Satz Q${q}`, 'Worauf liegt der Fokus in diesem Quartal?', M.quarterInfo(state, q).focus, 'q-focus', `data-q="${q}"`));
  },
  'review': (el) => openDialog('review', Number(el.dataset.q)),

  'goal': (el) => openDialog('goal', el.dataset.id),
  'plan-open': (el) => {
    openDialog('goal', el.dataset.id);
    setTimeout(() => {
      const h = document.getElementById('wochenplan');
      if (h) h.scrollIntoView({ block: 'center' });
      const i = document.querySelector('[data-form="plan-add"] input[name="label"]');
      if (i) i.focus({ preventScroll: true });
    }, 60);
  },
  'goal-add': (el) => openDialog('goal-new', el.dataset.area || (M.areas(state)[0] || {}).id),
  'goal-done': (el) => {
    const g = M.getGoal(state, el.dataset.id);
    commit(() => M.setGoalDone(state, g.id, !g.done));
    if (!g.done) toast('Ziel erreicht – stark!');
  },
  'goal-done-confirm': (el) => { commit(() => M.setGoalDone(state, el.dataset.id, true)); closeDialog(); toast('Ziel erreicht – stark!'); },
  'goal-up': (el) => commit(() => M.moveGoal(state, el.dataset.id, -1)),
  'goal-letgo': (el) => {
    openDialog('html', V.confirmDialog('Ziel loslassen', 'Das Ziel zählt dann nicht mehr zum Fortschritt. Du kannst es im Bereich jederzeit zurückholen.', 'Loslassen', 'goal-letgo-yes', `data-id="${el.dataset.id}"`));
  },
  'goal-letgo-yes': (el) => { commit(() => M.updateGoal(state, el.dataset.id, { status: 'losgelassen' })); closeDialog(); },
  'goal-revive': (el) => commit(() => M.updateGoal(state, el.dataset.id, { status: 'aktiv' })),
  'goal-del': (el) => {
    const g = M.getGoal(state, el.dataset.id);
    openDialog('html', V.confirmDialog('Ziel löschen', `„${g.title}“ mit allen Teilschritten löschen? Das lässt sich nicht rückgängig machen. (Loslassen wäre die sanftere Variante.)`, 'Endgültig löschen', 'goal-del-yes', `data-id="${g.id}"`));
  },
  'goal-del-yes': (el) => { commit(() => M.deleteGoal(state, el.dataset.id)); closeDialog(); toast('Ziel gelöscht'); },

  'dlg-step-toggle': (el) => stepDone(el.dataset.id, { inDialog: true }),
  'dlg-step-up': (el) => commit(() => M.moveStep(state, el.dataset.id, -1)),
  'dlg-step-del': (el) => commit(() => M.deleteStep(state, el.dataset.id)),
  'plan-del': (el) => commit(() => M.endPlanEntry(state, el.dataset.id)),

  'area-add': () => openDialog('area', null),
  'area-edit': (el) => openDialog('area', el.dataset.id),
  'area-up': (el) => commit(() => M.moveArea(state, el.dataset.id, -1)),
  'area-del': (el) => {
    const a = M.areas(state).find((x) => x.id === el.dataset.id);
    openDialog('html', V.confirmDialog('Bereich löschen', `„${a.name}“ mit allen Zielen und Teilschritten löschen? Das lässt sich nicht rückgängig machen.`, 'Endgültig löschen', 'area-del-yes', `data-id="${a.id}"`));
  },
  'area-del-yes': (el) => { commit(() => M.deleteArea(state, el.dataset.id)); closeDialog(); },
};

function stepDone(id, { inDialog = false } = {}) {
  const s = M.allSteps(state).find((x) => x.id === id);
  if (!s) return;
  const finished = commit(() => M.setStepDone(state, id, !s.done), { redrawDialog: inDialog });
  if (!s.done && !inDialog) toast('Erledigt');
  if (finished) {
    openDialog('html', V.confirmDialog('Alle Teilschritte erledigt', `Ist das Ziel „${finished.title}“ damit erreicht?`, 'Ja, erreicht', 'goal-done-confirm', `data-id="${finished.id}"`, 'Noch nicht'));
  }
}

const forms = {
  'step-add': (f) => {
    const text = f.text.value.trim();
    if (!text) return;
    const goalId = f.goal.value;
    commit(() => M.addStep(state, goalId, text, f.size.value));
    toast('Teilschritt angelegt');
    const inp = [...document.querySelectorAll('[data-form="step-add"]')].find((x) => x.goal && x.goal.value === goalId);
    if (inp) inp.text.focus();
  },
  'dlg-step-add': (f) => {
    const text = f.text.value.trim();
    if (!text) return;
    commit(() => M.addStep(state, f.dataset.goal, text, 'mittel'));
    const inp = document.querySelector('[data-form="dlg-step-add"] input[name="text"]');
    if (inp) inp.focus();
  },
  'minutes-add': (f) => {
    const g = M.getGoal(state, f.dataset.goal);
    if (!g) return;
    const n = radValue(f, 'min');
    commit(() => M.addMinutes(state, g, f.dataset.day, n), { redrawDialog: false });
    closeDialog();
    toast(`${n} ${n === 1 ? 'Minute' : 'Minuten'} eingetragen`);
    pop(`.kachel.erledigt[data-a="minutes-open"][data-id="${CSS.escape(g.id)}"]`);
  },
  'amount-quick': (f) => {
    const n = f.amount ? parseAmount(f.amount.value) : radValue(f, 'ganz') + radValue(f, 'zehntel') / 10 || null;
    if (n == null) { toast(f.amount ? 'Bitte eine Zahl größer 0 eingeben, z. B. 5,5' : 'Bitte mehr als 0 km einstellen'); return; }
    commit(() => M.addAmount(state, f.dataset.goal, f.dataset.day, n, f.dataset.run || ''));
    closeDialog();
    const g = M.getGoal(state, f.dataset.goal);
    toast(`${S.fmtAmount(n)}${g && g.unit ? ` ${g.unit}` : ''} eingetragen`);
  },
  'amount-add': (f) => {
    const n = parseAmount(f.amount.value);
    if (n == null) { toast('Bitte eine Zahl größer 0 eingeben, z. B. 5,5'); return; }
    if (!D.inYear(f.day.value) || f.day.value > D.today()) { toast('Bitte ein Datum in 2027 bis heute wählen'); return; }
    commit(() => M.addAmount(state, f.dataset.goal, f.day.value, n));
  },
  'rec-add': (f) => {
    const text = f.text.value.trim();
    if (!text) return;
    commit(() => M.addRecurring(state, f.dataset.goal, text, f.rhythm.value, Number(f.weekday.value)));
    const inp = document.querySelector('[data-form="rec-add"] input[name="text"]');
    if (inp) inp.focus();
  },
  'plan-add': (f) => {
    const label = f.label.value.trim();
    if (!label) return;
    commit(() => M.addPlanEntry(state, Number(f.weekday.value), label));
  },
  'sub-add': (f) => {
    if (!f.text.value.trim()) return;
    addSub(f.text.value);
    const input = document.querySelector('#dlgInhalt [data-form="sub-add"] input');
    if (input) input.focus();
  },
  'extra-add': (f) => {
    const label = f.label.value.trim();
    if (!label) return;
    if (!D.inYear(f.day.value) || f.day.value < D.addDays(D.today(), -1)) { toast('Bitte ein Datum ab gestern in 2027 wählen'); return; }
    commit(() => M.addExtraSession(state, f.day.value, label));
    toast('Training eingetragen');
  },
  'session-move': (f) => {
    const to = f.day.value;
    const s = sessionOf(dialog.arg);
    const min = V.moveFrom(s ? s.day : D.today(), D.today());
    if (!D.inYear(to) || to < min) { toast(`Bitte ein Datum ab ${D.fmtDay(min)} wählen`); return; }
    if (s) commit(() => M.moveSession(state, s, to));
    closeDialog();
    toast(`Verschoben auf ${D.fmtDay(to)}`);
  },
  'area-save': (f) => {
    const name = f.name.value.trim();
    if (!name) return;
    if (f.dataset.id) commit(() => M.updateArea(state, f.dataset.id, { name }));
    else commit(() => M.addArea(state, name));
    closeDialog();
  },
  'goal-new': (f) => {
    const title = f.title.value.trim();
    if (!title) return;
    const g = commit(() => M.addGoal(state, {
      title, areaId: f.areaId.value, kind: f.kind.value,
      question: f.question.value.trim(), habitLabel: f.habitLabel.value.trim(),
    }));
    openDialog('goal', g.id);
  },
  'bingo-text': (f) => { commit(() => M.setBingoText(state, Number(f.dataset.i), f.text.value.trim())); closeDialog(); },
  'q-focus': (f) => { commit(() => M.setQuarterFocus(state, Number(f.dataset.q), f.text.value.trim())); closeDialog(); },
  'review': (f) => {
    const q = Number(f.dataset.q);
    const fd = new FormData(f);
    const decisions = {};
    commit(() => {
      for (const g of M.goals(state)) {
        const d = fd.get(`d-${g.id}`);
        if (!d) continue;
        const entry = { decision: d };
        const nt = String(fd.get(`t-${g.id}`) || '').trim();
        if (d === 'kleiner' && nt && nt !== g.title) entry.newTitle = nt;
        const fix = String(fd.get(`fix-${g.id}`) || '').trim();
        if (g.placeholder && fix) M.updateGoal(state, g.id, { title: fix, placeholder: false });
        if (g.timeframeOpen) {
          const qs = fd.getAll(`q-${g.id}`).map(Number);
          if (qs.length) M.updateGoal(state, g.id, { quarters: qs, timeframeOpen: false });
        }
        decisions[g.id] = entry;
      }
      const books = String(fd.get('books') || '').trim();
      if (books) M.addGoal(state, { title: books, areaId: fd.get('booksArea'), kind: 'meilenstein', measure: 'Bücherziel aus dem Quartals-Check' });
      M.saveReview(state, q, decisions);
    });
    closeDialog();
    toast(`Quartals-Check Q${q} abgeschlossen`);
  },
};

function onFieldChange(el) {
  const id = el.dataset.id;
  if (el.dataset.goalF) {
    const f = el.dataset.goalF;
    let v = el.type === 'checkbox' ? el.checked : el.value.trim();
    if (f === 'title' && !v) return;
    if (f === 'target') {
      v = v === '' ? 0 : parseAmount(v);
      if (v == null) { toast('Bitte eine Zahl eingeben, z. B. 500'); return; }
    }
    if (f === 'minMinutes') {
      v = Number(v || 0);
      if (!Number.isInteger(v) || v < 0 || v > 180) { toast('Bitte eine ganze Zahl von 0 bis 180 eingeben'); return; }
    }
    commit(() => M.updateGoal(state, id, { [f]: v }), { redrawDialog: f === 'kind' });
  } else if (el.dataset.goalQ) {
    const qs = [...document.querySelectorAll(`[data-goal-q][data-id="${id}"]`)].filter((x) => x.checked).map((x) => Number(x.dataset.goalQ));
    commit(() => M.updateGoal(state, id, { quarters: qs }), { redrawDialog: false });
  } else if (el.dataset.stepF) {
    const v = el.value.trim();
    if (!v) return;
    commit(() => M.updateStep(state, id, { [el.dataset.stepF]: v }), { redrawDialog: false });
  } else if (el.dataset.recF) {
    const f = el.dataset.recF;
    const v = f === 'weekday' ? Number(el.value) : el.value.trim();
    if (!v) return;
    if (f === 'text') { commit(() => M.updateRecurring(state, id, { text: v }), { redrawDialog: false }); return; }
    // Rhythmus/Wochentag: gilt ab heute, bisherige Termine bleiben unverändert
    commit(() => M.rescheduleRecurring(state, id, { [f]: v }));
    toast('Gilt ab heute – bisherige Termine bleiben, wie sie waren');
  } else if (el.matches('[data-notion-url]')) {
    const v = el.value.trim();
    if (v && !N.URL_RE.test(v)) { toast('Die Adresse muss mit https://script.google.com/macros/s/ beginnen und auf /exec enden'); return; }
    commit(() => M.setSettings(state, { notionUrl: v }), { redrawDialog: false });
    applyNotionDays();
    if (v) refreshNotion({ quiet: false });
  } else if (el.matches('[data-sub-f]')) {
    const text = el.value.trim();
    if (!text) { renderDialog(); return; }
    changeSubs((l) => l.map((s) => (s.id === id ? { ...s, text } : s)), { redrawDialog: false });
  } else if (el.dataset.planF) {
    const p = M.trainingPlan(state).find((x) => x.id === id);
    if (!p) return;
    const wd = el.dataset.planF === 'weekday' ? Number(el.value) : p.weekday;
    const label = el.dataset.planF === 'label' ? el.value.trim() : p.label;
    if (!label) return;
    commit(() => M.updatePlanEntry(state, id, wd, label));
  } else if (el.dataset.f) {
    const n = Math.round(Number(el.value));
    const max = el.dataset.f === 'pomodoroWork' ? 180 : 60;
    if (!Number.isFinite(n) || n < 1 || n > max) { toast(`Bitte 1 bis ${max} Minuten`); render(); return; }
    commit(() => M.setSettings(state, { [el.dataset.f]: n }));
    const ts = T.timerState();
    if (!ts.running) { const s = M.settings(state); T.reset(s.pomodoroWork, s.pomodoroPause); }
  }
}

function bindEvents() {
  document.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      tab = tabBtn.dataset.tab;
      saveJSON('tab', tab);
      viewDay = '';
      entry();
      render();
      window.scrollTo(0, 0);
      return;
    }
    const el = e.target.closest('[data-a]');
    if (!el) return;
    const fn = actions[el.dataset.a];
    if (fn) { e.preventDefault(); fn(el); }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-form]');
    if (!f) return;
    e.preventDefault();
    const fn = forms[f.dataset.form];
    if (fn) fn(f);
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.matches('[data-goal-f],[data-goal-q],[data-step-f],[data-rec-f],[data-plan-f],[data-f],[data-notion-url]')) onFieldChange(el);
  });
  // „close“ kommt verzögert: Ist inzwischen schon der nächste Dialog offen, gehört das Ereignis noch zum alten.
  $('dlg').addEventListener('close', () => {
    if ($('dlg').open) return;
    dialog = null;
    if (briefWanted()) { if (getToken()) openWantedBrief(); else runSync({ allowRedirect: true }); }
  });
  $('dlg').addEventListener('click', (e) => { if (e.target === $('dlg')) closeDialog(); }); // Klick auf den Hintergrund
  $('importFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) readImport(f); });

  window.addEventListener('focus', () => { if (!testMode && whoopConnecting()) whoopIfDue(); }); // zurück von der WHOOP-Anmeldung
  window.addEventListener('online', () => scheduleSync(300));
  window.addEventListener('offline', () => setSync('Offline', 'warn'));
  let lastDay = D.today();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (D.today() !== lastDay) { lastDay = D.today(); viewDay = ''; safeRender(); }
    // Zurück in der App = "Öffnen": hier darf eine abgelaufene Anmeldung still erneuert werden.
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => runSync({ allowRedirect: true }), 300);
  });
  // Aufgeschobenes Neuzeichnen nachholen, sobald das Eingabefeld verlassen wird.
  document.addEventListener('focusout', () => {
    setTimeout(() => { if (renderPending) { renderPending = false; safeRender(); } }, 50);
  });
  // Tageswechsel um 3 Uhr auch bei offener App mitbekommen
  setInterval(() => { if (!testMode) whoopIfDue(); if (D.today() !== lastDay) { lastDay = D.today(); if (document.visibilityState !== 'visible') viewDay = ''; safeRender(); } }, 60_000);
}

function initTimer() {
  T.init({
    change: () => {
      const el = $('timerZeit');
      const ts = T.timerState();
      if (el) el.textContent = T.fmt(T.remaining(ts));
      const running = !!document.querySelector('[data-a="timer-pause"]');
      if (tab === 'fokus' && running !== ts.running && !document.activeElement.closest('form')) render();
    },
    finish: (mode) => {
      const s = M.settings(state);
      T.reset(s.pomodoroWork, s.pomodoroPause, mode === 'arbeit' ? 'pause' : 'arbeit');
      toast(mode === 'arbeit' ? 'Arbeitszeit vorbei – Zeit für eine Pause' : 'Pause vorbei – weiter geht’s');
      if (tab === 'fokus' && !document.activeElement.closest('form')) render();
    },
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  navigator.serviceWorker.addEventListener('message', (e) => { // Tipp auf die Benachrichtigung, App war schon offen
    if (testMode || !e.data || e.data.typ !== 'brief') return;
    if (dialog && ['brief', 'day'].includes(dialog.kind)) closeDialog(); // reine Anzeige, z. B. der Brief von gestern
    wantBrief();
    render();
    if (dialog) toast('Der Morning Brief öffnet sich, sobald du dieses Fenster schließt');
    if (getToken()) openWantedBrief();
    runSync({ allowRedirect: true });
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) $('updateBanner').hidden = false;
  });
  $('btnReload').addEventListener('click', () => location.reload());
}

function init() {
  const r = handleRedirect();
  if (r && !r.ok) {
    lastError = r.error === 'scope'
      ? 'Google hat keinen Drive-Zugriff erlaubt. Bitte neu anmelden und das Häkchen für den App-Ordner setzen.'
      : r.silent ? `Automatische Anmeldung nicht möglich (${r.error}). Bitte einmal „Mit Google verbinden“ tippen.` : `Anmeldung abgebrochen (${r.error})`;
  }
  if (!testMode && new URLSearchParams(location.search).has('brief')) { // aus der Benachrichtigung geöffnet
    wantBrief();
    history.replaceState(null, '', location.pathname);
  }
  bindEvents();
  initTimer();
  applyNotionDays();
  entry();
  render();
  if (testMode) setSync(testLabel, 'warn');
  else { if (getToken()) openWantedBrief(); runSync({ allowRedirect: true }); }
  if (r && r.error === 'scope') toast('Drive-Zugriff fehlt – bitte neu anmelden und das Häkchen setzen');
  else if (r && !r.ok && !r.silent) toast('Anmeldung abgebrochen');
  registerServiceWorker();
}

init();
