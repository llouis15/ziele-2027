// Google-Anmeldung per Weiterleitung (OAuth 2.0 für clientseitige Web-Apps, response_type=token).
// Bewusst KEIN Popup: In iOS-Home-Bildschirm-Apps kommt der Schlüssel aus einem Popup oft nicht zurück.
// Der Zugriffsschlüssel gilt ca. 1 Stunde. Danach erneuert die App ihn mit prompt=none
// (kurzer Sprung zu Google und zurück, ohne Eingabe, solange du bei Google angemeldet bist).

import { CLIENT_ID } from './config.js';
import { loadJSON, saveJSON, removeKey, newId } from './store.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

export function redirectUri() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

export function hasClientId() {
  return typeof CLIENT_ID === 'string' && CLIENT_ID.endsWith('.apps.googleusercontent.com');
}

export function getToken() {
  const t = loadJSON('token', null);
  if (!t || !t.accessToken) return null;
  if (Date.now() > t.expiresAt - 60_000) return null;
  return t.accessToken;
}

export function tokenExpiresAt() {
  const t = loadJSON('token', null);
  return t ? t.expiresAt : 0;
}

export function clearToken() {
  removeKey('token');
}

export function signOut() {
  clearToken();
  removeKey('account');
  removeKey('silentTriedAt');
}

export function account() {
  return loadJSON('account', null);
}

export function setAccountEmail(email) {
  saveJSON('account', { email });
}

// Startet die Weiterleitung zu Google. silent=true → ohne Eingabe (prompt=none).
export function startSignIn({ silent = false } = {}) {
  if (!hasClientId()) throw new Error('Client-ID fehlt in config.js');
  const state = newId();
  saveJSON('oauthState', { state, silent, at: Date.now() });
  if (silent) saveJSON('silentTriedAt', Date.now());
  const p = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state,
  });
  const acc = account();
  if (acc && acc.email) p.set('login_hint', acc.email);
  if (silent) p.set('prompt', 'none');
  location.assign(`${AUTH_URL}?${p.toString()}`);
}

// Beim Laden aufrufen: liest die Antwort von Google aus der Adresse (#access_token=...).
// Gibt { ok, error, silent } zurück oder null, wenn keine Antwort da war.
export function handleRedirect() {
  if (!location.hash || location.hash.length < 2) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has('access_token') && !h.has('error')) return null;
  const expected = loadJSON('oauthState', null);
  removeKey('oauthState');
  // Adresse aufräumen, damit der Schlüssel nicht in der Adresszeile/Verlauf bleibt.
  history.replaceState(null, '', location.pathname + location.search);
  if (!expected || h.get('state') !== expected.state) {
    return { ok: false, error: 'state_mismatch', silent: false };
  }
  if (h.has('error')) {
    // Stille Erneuerung ging nicht → keine automatischen Versuche mehr, bis du selbst „Anmelden“ tippst.
    if (expected.silent) saveJSON('silentFailed', true);
    return { ok: false, error: h.get('error'), silent: !!expected.silent };
  }
  const granted = (h.get('scope') || '').split(' ');
  if (!granted.includes(SCOPE)) {
    return { ok: false, error: 'scope', silent: !!expected.silent };
  }
  const expiresIn = Number(h.get('expires_in') || 3600);
  saveJSON('token', { accessToken: h.get('access_token'), expiresAt: Date.now() + expiresIn * 1000 });
  removeKey('silentTriedAt');
  removeKey('silentFailed');
  return { ok: true, silent: !!expected.silent };
}

// Darf die App jetzt automatisch (still) erneuern? Höchstens alle 10 Minuten und nie wieder,
// nachdem eine stille Erneuerung gescheitert ist – sonst entstünde eine Endlosschleife.
export function maySilentRenew() {
  if (!hasClientId() || !navigator.onLine) return false;
  if (!account()) return false; // noch nie angemeldet → erst bewusst anmelden
  if (loadJSON('silentFailed', false)) return false;
  const tried = loadJSON('silentTriedAt', 0);
  return Date.now() - tried > 10 * 60_000;
}
