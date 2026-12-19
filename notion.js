// Notion-Aufgaben über die Notion-Brücke (Google Apps Script im eigenen Google-Konto).
// Die App kennt keinen Notion-Schlüssel: Sie schickt nur ihren Google-Zugangsschlüssel mit,
// das Skript prüft damit, wer fragt, und spricht erst dann mit Notion.

import { loadJSON, saveJSON } from './store.js';

export const URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/;

export function cached() {
  return { tasks: [], doneDays: {}, zeitkonto: {}, brief: null, briefError: '', at: 0, error: '', ...loadJSON('notion', {}) };
}
function save(c) { saveJSON('notion', c); }

export async function call(url, payload) {
  if (!URL_RE.test(url)) throw new Error('Die Adresse der Brücke stimmt nicht (sie muss auf /exec enden).');
  let res;
  try {
    // text/plain → einfache Anfrage ohne Vorab-Prüfung, die Apps Script nicht beantworten würde
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), redirect: 'follow' });
  } catch (e) {
    throw new Error('Brücke nicht erreichbar. Bist du online?');
  }
  let data;
  try { data = await res.json(); } catch (e) { throw new Error('Die Brücke hat unerwartet geantwortet. Ist sie für „Jeder“ freigegeben?'); }
  if (!data.ok) throw new Error(data.error || 'Fehler in der Brücke');
  return data;
}

function cleanTasks(list) {
  const ok = (v) => typeof v === 'string';
  return (Array.isArray(list) ? list : [])
    .filter((t) => t && ok(t.id) && /^[0-9a-f-]{32,36}$/i.test(t.id) && ok(t.title))
    .map((t) => ({
      id: t.id, title: t.title.slice(0, 300),
      due: ok(t.due) && /^\d{4}-\d{2}-\d{2}/.test(t.due) ? t.due.slice(0, 10) : '',
      area: ok(t.area) ? t.area.slice(0, 40) : '', prio: ok(t.prio) ? t.prio.slice(0, 20) : '',
    }));
}
function cleanDays(obj) {
  const out = {};
  for (const [d, n] of Object.entries(obj && typeof obj === 'object' ? obj : {})) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Number(n))) out[d] = Math.max(0, Math.min(50, Number(n)));
  }
  return out;
}

// Kontostand je Woche in Minuten
function cleanBalances(obj) {
  const out = {};
  for (const [w, n] of Object.entries(obj && typeof obj === 'object' ? obj : {})) {
    if (/^\d{4}-W\d{2}$/.test(w) && Number.isFinite(n)) out[w] = n;
  }
  return out;
}

const BRIEF_T = ['p', 'h', 'li', 'ol', 'todo', 'quote', 'hr'];
function cleanBrief(b) {
  if (!b || typeof b !== 'object' || typeof b.edited !== 'string' || !Array.isArray(b.blocks)) return null;
  const edited = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(b.edited) ? b.edited : '';
  if (!edited) return null;
  const blocks = b.blocks.slice(0, 200)
    .filter((x) => x && BRIEF_T.includes(x.t))
    .map((x) => ({
      t: x.t, c: x.c === true,
      r: (Array.isArray(x.r) ? x.r : []).slice(0, 60).filter((r) => r && typeof r.x === 'string').map((r) => ({
        x: r.x.slice(0, 2000), b: r.b === true, i: r.i === true,
        u: typeof r.u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(r.u) ? r.u.slice(0, 500) : '',
      })),
    }));
  return { edited, blocks };
}

export async function refresh(url, token, today) {
  const c = cached();
  try {
    const data = await call(url, { action: 'list', token, today });
    const next = {
      tasks: cleanTasks(data.tasks), doneDays: cleanDays(data.doneDays), zeitkonto: cleanBalances(data.zeitkonto), at: Date.now(), error: '',
      brief: data.briefError ? c.brief : cleanBrief(data.brief), briefError: typeof data.briefError === 'string' ? data.briefError.slice(0, 300) : '',
    };
    save(next);
    return next;
  } catch (e) {
    const next = { ...c, error: e.message };
    save(next);
    throw e;
  }
}

// Aufgabe in Notion erledigen. Gibt den vorherigen Status zurück (für Rückgängig).
export async function markDone(url, token, id, today) {
  const data = await call(url, { action: 'done', token, id, today });
  return typeof data.prev === 'string' ? data.prev : '';
}
// Erledigt rückgängig machen: vorherigen Status wiederherstellen
export async function markUndone(url, token, id, today, prev) {
  await call(url, { action: 'undo', token, id, today, prev: prev || '' });
}

// Lokal sofort anzeigen, bevor Notion antwortet. Die Aufgabe bleibt mit Haken stehen (bis zum nächsten Laden),
// damit ein versehentlicher Tipp rückgängig gemacht werden kann.
export function setLocalDone(id, today, done, prev) {
  const c = cached();
  const task = c.tasks.find((t) => t.id === id);
  if (!task || !!task.doneDay === done) return false;
  const day = done ? today : task.doneDay;
  task.doneDay = done ? today : '';
  if (prev !== undefined) task.prev = prev;
  c.doneDays = { ...c.doneDays, [day]: Math.max(0, (c.doneDays[day] || 0) + (done ? 1 : -1)) };
  save(c);
  return true;
}
export function setPrev(id, prev) {
  const c = cached();
  const task = c.tasks.find((t) => t.id === id);
  if (task) { task.prev = prev; save(c); }
}
export function taskOf(id) { return cached().tasks.find((t) => t.id === id) || null; }
export function clear() { saveJSON('notion', {}); }
