// Datenspeicher: lokaler Stand (localStorage) und Zusammenführen zweier Stände.
// Jeder Eintrag: { id, updatedAt, deleted, ...daten }. Gelöschte Einträge bleiben als Grabstein erhalten,
// damit sie beim Sync nicht von einem anderen Gerät "wiederbelebt" werden.

export const SCHEMA = 3; // 2: wiederkehrende Aufgaben · 3: Mengen-Ziele (amountLog)
const PREFIX = 'ziele2027';

// Demo (?demo): erfundene Beispieldaten in einem eigenen Speicherbereich. Testmodus (?testdatum=…): simuliertes Datum.
// Beide synchronisieren nicht und sehen den echten Stand nicht.
export function isDemo() {
  try { return new URLSearchParams(location.search).has('demo'); } catch (e) { return false; }
}
export function isTestMode() {
  try { return isDemo() || new URLSearchParams(location.search).has('testdatum'); } catch (e) { return false; }
}

export function storageKey(name) {
  return `${PREFIX}:${isDemo() ? 'demo:' : isTestMode() ? 'test:' : ''}${name}`;
}

export function loadJSON(name, fallback) {
  try {
    const raw = localStorage.getItem(storageKey(name));
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.warn('Lesen fehlgeschlagen', name, e);
    return fallback;
  }
}

export function saveJSON(name, value) {
  try {
    localStorage.setItem(storageKey(name), JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn('Speichern fehlgeschlagen', name, e);
    return false;
  }
}

export function removeKey(name) {
  try { localStorage.removeItem(storageKey(name)); } catch (e) { /* egal */ }
}

export function newId() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function emptyState() {
  return { schema: SCHEMA, collections: {}, meta: {} };
}

// Zeitstempel streng steigend halten (zwei Änderungen in derselben Millisekunde).
let lastStamp = 0;
export function now() {
  const t = Date.now();
  lastStamp = t > lastStamp ? t : lastStamp + 1;
  return lastStamp;
}

function coll(state, name) {
  if (!state.collections[name]) state.collections[name] = {};
  return state.collections[name];
}

export function list(state, name, { includeDeleted = false } = {}) {
  const c = state.collections[name] || {};
  return Object.values(c).filter((e) => includeDeleted || !e.deleted);
}

export function get(state, name, id) {
  const e = (state.collections[name] || {})[id];
  return e && !e.deleted ? e : null;
}

export function upsert(state, name, id, data) {
  const c = coll(state, name);
  const prev = c[id] || {};
  c[id] = { ...prev, ...data, id, updatedAt: now(), deleted: false };
  return c[id];
}

export function remove(state, name, id) {
  const c = coll(state, name);
  if (!c[id]) return;
  c[id] = { id, updatedAt: now(), deleted: true };
}

function content(entry) {
  const { updatedAt, ...rest } = entry;
  return JSON.stringify(rest, Object.keys(rest).sort());
}

// Führt zwei Stände zusammen. Pro Eintrag gewinnt der jüngere Zeitstempel.
// Wurde derselbe Eintrag seit dem letzten Sync auf BEIDEN Seiten unterschiedlich geändert,
// wird das als Konflikt gemeldet (die ältere Version geht nicht verloren, sondern landet in conflicts).
export function merge(local, remote, lastSyncAt = 0) {
  const out = emptyState();
  out.meta = { ...(remote.meta || {}), ...(local.meta || {}) };
  const conflicts = [];
  const names = new Set([
    ...Object.keys(local.collections || {}),
    ...Object.keys(remote.collections || {}),
  ]);
  for (const name of names) {
    const a = (local.collections || {})[name] || {};
    const b = (remote.collections || {})[name] || {};
    const target = {};
    const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const id of ids) {
      const ea = a[id];
      const eb = b[id];
      if (!ea) { target[id] = eb; continue; }
      if (!eb) { target[id] = ea; continue; }
      // Gleich alte automatische Einträge (Trainingshaken, Läufe): auf allen Geräten dieselbe Fassung behalten
      const tie = (name === 'trainingLog' || name === 'amountLog') && ea.updatedAt === eb.updatedAt && content(ea) < content(eb);
      const winner = ea.updatedAt >= eb.updatedAt && !tie ? ea : eb;
      const loser = winner === ea ? eb : ea;
      target[id] = winner;
      if (
        ea.updatedAt > lastSyncAt && eb.updatedAt > lastSyncAt &&
        content(ea) !== content(eb)
      ) {
        conflicts.push({ collection: name, id, kept: winner, other: loser, side: winner === ea ? 'lokal' : 'drive' });
      }
    }
    out.collections[name] = target;
  }
  return { state: out, conflicts };
}

// Prüft einen Stand (aus Import oder Drive), bevor er übernommen wird.
// Gibt null zurück, wenn alles passt, sonst eine Fehlermeldung.
const KNOWN = new Set([
  'areas', 'goals', 'steps', 'habitLog', 'trainingPlan', 'trainingLog', 'trainingExtra', 'checks',
  'bingo', 'quarters', 'reviews', 'reviewItems', 'settings', 'test', 'recurring', 'recurringLog', 'amountLog',
]);
const ID_RE = /^[A-Za-z0-9_.:|-]{1,120}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validateState(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'Das ist keine Datei von Ziele 2027.';
  if (typeof data.schema !== 'number') return 'Datenversion fehlt.';
  if ((data.schema || 0) > SCHEMA) return 'Die Daten stammen aus einer neueren App-Version. Bitte App neu laden.';
  const cols = data.collections;
  if (!cols || typeof cols !== 'object' || Array.isArray(cols)) return 'Die Datei enthält keine Daten.';
  for (const name of Object.keys(cols)) {
    if (!KNOWN.has(name)) return `Unbekannter Bereich „${name.slice(0, 30)}“.`;
    const coll = cols[name];
    if (!coll || typeof coll !== 'object' || Array.isArray(coll)) return `Bereich ${name} ist beschädigt.`;
    for (const [id, e] of Object.entries(coll)) {
      if (!ID_RE.test(id) || !e || typeof e !== 'object' || e.id !== id) return `Eintrag in ${name} ist beschädigt.`;
      if (typeof e.updatedAt !== 'number' || !Number.isFinite(e.updatedAt)) return `Eintrag in ${name} hat keinen Zeitstempel.`;
      if (e.deleted) continue;
      for (const k of ['goalId', 'areaId']) if (e[k] != null && !ID_RE.test(String(e[k]))) return `Verweis in ${name} ist beschädigt.`;
      for (const k of ['day', 'doneDay', 'validFrom', 'validTo', 'answeredDay', 'skippedDay', 'movedFrom', 'markedDay']) {
        if (e[k] != null && !DAY_RE.test(String(e[k]))) return `Datum in ${name} ist beschädigt.`;
      }
      for (const k of ['title', 'text', 'name', 'label', 'focus', 'measure', 'question', 'habitLabel', 'note']) {
        if (e[k] != null && typeof e[k] !== 'string') return `Text in ${name} ist beschädigt.`;
      }
      if (e.quarters != null && (!Array.isArray(e.quarters) || !e.quarters.every((q) => [1, 2, 3, 4].includes(q)))) return 'Quartalsangabe ist beschädigt.';
      if (e.minMinutes != null && !(Number.isInteger(e.minMinutes) && e.minMinutes >= 0 && e.minMinutes <= 600)) return 'Minuten eines Ziels sind beschädigt.';
      if (e.minutes != null && !(Number.isInteger(e.minutes) && e.minutes >= 0 && e.minutes <= 1440)) return 'Minuten-Eintrag ist beschädigt.';
      if (e.subs != null) {
        const okSub = (x) => (name === 'goals' ? x && ID_RE.test(String(x.id)) && typeof x.text === 'string' : ID_RE.test(String(x)));
        if (!Array.isArray(e.subs) || !e.subs.every(okSub)) return 'Unterpunkte sind beschädigt.';
      }
      if (name === 'trainingPlan' && !(Number.isInteger(e.weekday) && e.weekday >= 1 && e.weekday <= 7)) return 'Trainingsplan ist beschädigt.';
      if (name === 'recurring') {
        if (!['taeglich', 'werktags', 'woche', 'monat-anfang', 'monat-ende'].includes(e.rhythm)) return 'Rhythmus einer wiederkehrenden Aufgabe ist beschädigt.';
        if (typeof e.text !== 'string') return 'Text einer wiederkehrenden Aufgabe fehlt.';
        if (!(Number.isInteger(e.weekday) && e.weekday >= 1 && e.weekday <= 7)) return 'Wochentag einer wiederkehrenden Aufgabe ist beschädigt.';
      }
      if (name === 'amountLog' && !(DAY_RE.test(e.day) && ID_RE.test(e.goalId))) return 'Mengen-Eintrag ist beschädigt.';
      if (name === 'amountLog' && !(typeof e.amount === 'number' && Number.isFinite(e.amount) && e.amount > 0 && e.amount <= 10000)) return 'Mengen-Eintrag ist beschädigt.';
      if (name === 'amountLog' && e.run != null && !ID_RE.test(String(e.run))) return 'Mengen-Eintrag ist beschädigt.';
      if (name === 'goals' && e.target != null && !(typeof e.target === 'number' && Number.isFinite(e.target) && e.target >= 0 && e.target <= 1e6)) return 'Zielwert ist beschädigt.';
      if (name === 'goals' && e.unit != null && typeof e.unit !== 'string') return 'Einheit ist beschädigt.';
      if (name === 'recurringLog' && !['erledigt', 'entfaellt'].includes(e.status)) return 'Eintrag einer wiederkehrenden Aufgabe ist beschädigt.';
      if (e.period != null && !/^\d{4}-(\d{2}(-\d{2})?|W\d{2})$/.test(String(e.period))) return `Zeitraum in ${name} ist beschädigt.`;
      if (e.recId != null && !ID_RE.test(String(e.recId))) return `Verweis in ${name} ist beschädigt.`;
      if (name === 'settings') {
        if (e.notionUrl != null && e.notionUrl !== '' && !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(String(e.notionUrl))) return 'Adresse der Notion-Brücke ist beschädigt.';
        if (e.whoopOn != null && typeof e.whoopOn !== 'boolean') return 'Einstellungen sind beschädigt.';
        if (e.calOn != null && typeof e.calOn !== 'boolean') return 'Einstellungen sind beschädigt.';
        if (e.calSince != null && !DAY_RE.test(String(e.calSince))) return 'Einstellungen sind beschädigt.';
        if (e.probelauf != null && typeof e.probelauf !== 'boolean') return 'Einstellungen sind beschädigt.';
        if (e.probeSince != null && !DAY_RE.test(String(e.probeSince))) return 'Einstellungen sind beschädigt.';
        for (const k of ['pomodoroWork', 'pomodoroPause', 'lastExportAt']) {
          if (e[k] != null && (typeof e[k] !== 'number' || !Number.isFinite(e[k]) || e[k] < 0)) return 'Einstellungen sind beschädigt.';
        }
      }
    }
  }
  return null;
}

// Alle Einträge neu stempeln (für "Backup wiederherstellen": der Stand aus der Datei gewinnt).
export function restamp(data) {
  const copy = JSON.parse(JSON.stringify(data));
  for (const coll of Object.values(copy.collections)) {
    for (const e of Object.values(coll)) e.updatedAt = now();
  }
  return copy;
}

export function sameData(x, y) {
  return JSON.stringify(x.collections) === JSON.stringify(y.collections);
}
