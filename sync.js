// Abgleich mit einer JSON-Datei im versteckten App-Ordner von Google Drive (Scope drive.appdata).

import { getToken, clearToken } from './auth.js';
import { merge, sameData, SCHEMA, emptyState, validateState } from './store.js';

const FILE_NAME = 'ziele-2027.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

export class AuthError extends Error {}
export class NewerSchemaError extends Error {}

async function api(url, opts = {}) {
  const token = getToken();
  if (!token) throw new AuthError('Kein gültiger Schlüssel');
  const res = await fetch(url, {
    ...opts,
    headers: { ...(opts.headers || {}), Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    clearToken();
    throw new AuthError('Schlüssel abgelaufen');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Drive-Fehler ${res.status}: ${text.slice(0, 200)}`);
  }
  return res;
}

export async function fetchUserEmail() {
  const res = await api(`${API}/about?fields=user(emailAddress)`);
  const j = await res.json();
  return j.user && j.user.emailAddress;
}

async function findFile() {
  const q = encodeURIComponent(`name='${FILE_NAME}'`);
  const res = await api(`${API}/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc`);
  const j = await res.json();
  return j.files && j.files[0] ? j.files[0].id : null;
}

async function readFile(id) {
  const res = await api(`${API}/files/${id}?alt=media`);
  return res.json();
}

async function createFile(data) {
  const boundary = 'ziele2027' + Date.now();
  const meta = { name: FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' };
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(data)}\r\n--${boundary}--`;
  const res = await api(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return (await res.json()).id;
}

async function updateFile(id, data) {
  await api(`${UPLOAD}/files/${id}?uploadType=media`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

// Holt den Drive-Stand, führt ihn mit dem lokalen zusammen und schreibt das Ergebnis zurück.
// Gibt { state, conflicts, created } zurück.
export async function syncWithDrive(local, lastSyncAt) {
  const id = await findFile();
  if (!id) {
    await createFile(local);
    return { state: local, conflicts: [], created: true };
  }
  const remote = (await readFile(id)) || emptyState();
  if ((remote.schema || 0) > SCHEMA) {
    throw new NewerSchemaError('Auf einem anderen Gerät läuft eine neuere App-Version. Bitte neu laden.');
  }
  const problem = validateState(remote);
  if (problem) throw new Error(`Daten in Drive beschädigt: ${problem} – nichts überschrieben.`);
  const { state, conflicts } = merge(local, remote, lastSyncAt);
  if (!sameData(state, remote)) await updateFile(id, state);
  return { state, conflicts, created: false };
}
