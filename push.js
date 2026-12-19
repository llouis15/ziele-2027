// Benachrichtigung zum Morning Brief. Verschickt wird sie vom eigenen Google-Skript, ohne Inhalt:
// Der Service Worker (sw.js) zeigt immer denselben Text, aus dem Brief geht nichts an Apple oder Google.

import { call } from './notion.js';
import { loadJSON, saveJSON } from './store.js';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const local = () => loadJSON('push', null); // { endpoint, at, timer } – gilt nur für dieses Gerät
const bytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const device = () => (/iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Windows/.test(navigator.userAgent) ? 'PC' : 'Gerät');

export function status() {
  if (!supported()) return { status: 'none' };
  if (Notification.permission === 'denied') return { status: 'denied' };
  const l = local();
  return l && Notification.permission === 'granted' ? { status: 'on', timer: l.timer } : { status: 'off' };
}

async function ask(url, payload) {
  try { return await call(url, payload); } catch (e) {
    throw new Error(/Unbekannte Aktion/.test(e.message) ? 'Das Google-Skript kennt Benachrichtigungen noch nicht. Bitte den neuen Code einfügen und unter Bereitstellen → Bereitstellungen verwalten eine neue Version veröffentlichen.' : e.message);
  }
}

async function register(url, token) {
  const { key } = await ask(url, { action: 'push-key', token });
  if (!/^[A-Za-z0-9_-]{87}$/.test(key || '')) throw new Error('Unerwartete Antwort der Brücke.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && (!sub.options || !sub.options.applicationServerKey || b64(sub.options.applicationServerKey) !== key)) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  const old = local();
  const d = await ask(url, { action: 'push-on', token, endpoint: sub.endpoint, old: old ? old.endpoint : '', name: device() });
  saveJSON('push', { endpoint: sub.endpoint, at: Date.now(), timer: d.timer === true });
}

// Muss direkt aus einem Tipp heraus aufgerufen werden, sonst fragt das iPhone nicht nach der Erlaubnis
export async function enable(url, token) {
  const p = await Notification.requestPermission();
  if (p !== 'granted') throw new Error('Ohne Erlaubnis kann die App keine Nachricht schicken.');
  await register(url, token);
}

export async function disable(url, token) {
  const l = local();
  if (l) await ask(url, { action: 'push-off', token, endpoint: l.endpoint });
  saveJSON('push', null);
  try { const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) { /* das Skript schickt ohnehin nichts mehr */ }
}

export async function test(url, token) {
  const l = local();
  if (!l) throw new Error('Benachrichtigungen sind auf diesem Gerät aus.');
  await ask(url, { action: 'push-test', token, endpoint: l.endpoint });
}

// Beim Öffnen: Das Gerät kann die Anmeldung still verlieren oder erneuern. Einmal pro Woche ohnehin auffrischen.
export async function keepAlive(url, token) {
  const l = local();
  if (!l || status().status !== 'on') return;
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (sub && sub.endpoint === l.endpoint && Date.now() - l.at < (l.timer ? 7 * 86_400_000 : 3600_000)) return;
  await register(url, token);
}
