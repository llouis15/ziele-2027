// Prototyp: Anmeldung + Sync mit Google Drive testen (PC und iPhone-Home-Bildschirm).

import {
  loadJSON, saveJSON, emptyState, upsert, remove, list, newId,
} from './store.js';
import {
  handleRedirect, startSignIn, getToken, tokenExpiresAt, hasClientId, maySilentRenew,
  account, setAccountEmail, signOut, redirectUri,
} from './auth.js';
import { syncWithDrive, fetchUserEmail, AuthError } from './sync.js';

const $ = (id) => document.getElementById(id);

let state = loadJSON('state', null) || emptyState();
let conflicts = loadJSON('conflicts', []);
let syncing = false;
let lastError = '';

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function deviceName() {
  const ua = navigator.userAgent;
  const base = /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'PC' : 'Gerät';
  return base + (isStandalone() ? ' (App)' : ' (Browser)');
}

function fmtTime(ms) {
  if (!ms) return '–';
  return new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

function persist() {
  saveJSON('state', state);
  saveJSON('dirty', true);
}

function setStatus(text, kind = '') {
  const el = $('syncStatus');
  el.textContent = text;
  el.className = 'pill' + (kind ? ' ' + kind : '');
}

function render() {
  const acc = account();
  $('kontoText').textContent = acc ? `Verbunden mit ${acc.email}` : 'Noch nicht verbunden.';
  $('btnLogin').hidden = !!getToken();
  $('btnLogout').hidden = !acc;

  const ul = $('testListe');
  ul.replaceChildren();
  const items = list(state, 'test').sort((a, b) => a.createdAt - b.createdAt);
  if (!items.length) {
    const li = document.createElement('li');
    li.textContent = 'Noch keine Testeinträge.';
    ul.append(li);
  }
  for (const it of items) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = it.text;
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = 'Löschen';
    del.addEventListener('click', () => {
      remove(state, 'test', it.id);
      persist();
      render();
      scheduleSync();
    });
    li.append(span, del);
    ul.append(li);
  }

  $('konfliktKarte').hidden = !conflicts.length;
  const cl = $('konfliktListe');
  cl.replaceChildren();
  for (const c of conflicts.slice(-10)) {
    const li = document.createElement('li');
    li.textContent = `${c.collection}: behalten „${c.kept.text || c.id}“ (${c.side}), andere Version „${c.other.text || '(gelöscht)'}“`;
    cl.append(li);
  }

  const diag = {
    'Gerät': deviceName(),
    'Home-Bildschirm-App': isStandalone() ? 'ja' : 'nein',
    'Online': navigator.onLine ? 'ja' : 'nein',
    'Client-ID': hasClientId() ? 'eingetragen' : 'fehlt noch',
    'Rücksprung-Adresse': redirectUri(),
    'Schlüssel gültig bis': getToken() ? fmtTime(tokenExpiresAt()) : 'kein gültiger Schlüssel',
    'Letzter Sync': fmtTime(loadJSON('lastSyncAt', 0)),
    'Ungesendete Änderungen': loadJSON('dirty', false) ? 'ja' : 'nein',
    'Letzter Fehler': lastError || '–',
  };
  const dl = $('diagnose');
  dl.replaceChildren();
  for (const [k, v] of Object.entries(diag)) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    dl.append(dt, dd);
  }
}

let syncTimer = null;
function scheduleSync(delay = 1500) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync({ auto: true }), delay);
}

async function sync({ auto = false } = {}) {
  if (syncing) return;
  if (!hasClientId()) { setStatus('Client-ID fehlt', 'warn'); render(); return; }
  if (!navigator.onLine) { setStatus('Offline', 'warn'); render(); return; }
  if (!getToken()) {
    if (auto && maySilentRenew()) {
      setStatus('Erneuere Anmeldung …');
      startSignIn({ silent: true });
      return;
    }
    setStatus(account() ? 'Anmeldung nötig' : 'Nicht verbunden', 'warn');
    render();
    return;
  }
  syncing = true;
  setStatus('Synchronisiere …');
  try {
    if (!account()) {
      const email = await fetchUserEmail();
      if (email) setAccountEmail(email);
    }
    const lastSyncAt = loadJSON('lastSyncAt', 0);
    const res = await syncWithDrive(state, lastSyncAt);
    state = res.state;
    if (res.conflicts.length) {
      conflicts = conflicts.concat(res.conflicts.map((c) => ({ ...c, at: Date.now() })));
      saveJSON('conflicts', conflicts);
    }
    saveJSON('state', state);
    saveJSON('dirty', false);
    saveJSON('lastSyncAt', Date.now());
    lastError = '';
    setStatus('Synchron · ' + new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }), 'ok');
  } catch (e) {
    console.error(e);
    lastError = e.message;
    if (e instanceof AuthError) setStatus('Anmeldung nötig', 'warn');
    else setStatus('Sync-Fehler', 'warn');
  } finally {
    syncing = false;
    render();
  }
}

function init() {
  const r = handleRedirect();
  if (r && !r.ok) {
    lastError = r.silent
      ? `Automatische Erneuerung nicht möglich (${r.error}). Bitte einmal „Mit Google verbinden“ tippen.`
      : `Anmeldung abgebrochen (${r.error}).`;
  }

  $('btnLogin').addEventListener('click', () => {
    try { startSignIn({ silent: false }); } catch (e) { lastError = e.message; render(); }
  });
  $('btnSync').addEventListener('click', () => sync({ auto: false }));
  $('btnLogout').addEventListener('click', () => {
    signOut();
    setStatus('Nicht verbunden', 'warn');
    render();
  });
  $('btnAdd').addEventListener('click', () => {
    const time = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    upsert(state, 'test', newId(), { text: `${deviceName()} · ${time}`, createdAt: Date.now() });
    persist();
    render();
    scheduleSync();
  });

  window.addEventListener('online', () => scheduleSync(300));
  window.addEventListener('offline', () => { setStatus('Offline', 'warn'); render(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleSync(300);
  });

  render();
  sync({ auto: true });
  registerServiceWorker();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // erster Start, kein Update
    $('updateBanner').hidden = false;
  });
  $('btnReload').addEventListener('click', () => location.reload());
}

init();
