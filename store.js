// Datenspeicher: lokaler Stand (localStorage) und Zusammenführen zweier Stände.
// Jeder Eintrag: { id, updatedAt, deleted, ...daten }. Gelöschte Einträge bleiben als Grabstein erhalten,
// damit sie beim Sync nicht von einem anderen Gerät "wiederbelebt" werden.

export const SCHEMA = 1;
const PREFIX = 'ziele2027';

export function isTestMode() {
  try { return new URLSearchParams(location.search).has('testdatum'); } catch (e) { return false; }
}

export function storageKey(name) {
  return `${PREFIX}:${isTestMode() ? 'test:' : ''}${name}`;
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
      const winner = ea.updatedAt >= eb.updatedAt ? ea : eb;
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

export function sameData(x, y) {
  return JSON.stringify(x.collections) === JSON.stringify(y.collections);
}
