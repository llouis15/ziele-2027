/**
 * Brücke für Ziele 2027: Notion-Aufgaben, Morning Brief und WHOOP
 * Läuft als Google Apps Script im eigenen Google-Konto. Die Web-App schickt ihren Google-Zugangsschlüssel mit;
 * das Skript prüft, dass er zu dieser App und zum erlaubten Konto gehört, und spricht erst dann mit Notion oder WHOOP.
 *
 * Einrichten (Projekteinstellungen → Script-Eigenschaften):
 *   NOTION_TOKEN   = Secret der Notion-Integration (nur hier, nirgends sonst)
 *   ALLOWED_EMAIL  = das eigene Google-Konto
 *   DATABASE_ID    = ID der Notion-Datenbank „Aufgaben“ (32 Zeichen aus dem Datenbank-Link)
 *   BRIEF_PAGE_ID  = (optional) ID der Notion-Seite, auf die der Morning Brief jeden Morgen geschrieben wird
 *   WHOOP_CLIENT_ID, WHOOP_CLIENT_SECRET = (optional) aus developer-dashboard.whoop.com (nur hier, nirgends sonst)
 *   WHOOP_TOKENS   = legt das Skript nach dem Verbinden selbst an, nicht anfassen
 * Bereitstellen: Bereitstellen → Neue Bereitstellung → Typ „Web-App“, Ausführen als „Ich“, Zugriff „Jeder“.
 * Hinweis: „Jeder“ heißt nur, dass Anfragen ankommen dürfen. Ohne gültigen Schlüssel der eigenen App passiert nichts.
 */

const CLIENT_ID = '484655840888-pjbhbro5qo73ml22s5lp2559kub7rkim.apps.googleusercontent.com';
const NOTION_VERSION = '2022-06-28';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    checkCaller_(req.token);
    const today = DAY_RE.test(req.today || '') ? req.today : Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd');
    if (req.action === 'list') out = listTasks_(today);
    else if (req.action === 'done') out = setDone_(req.id, today, false);
    else if (req.action === 'undo') out = setDone_(req.id, today, true, req.prev);
    else if (req.action === 'whoop') out = whoopData_();
    else if (req.action === 'whoop-connect') out = whoopConnect_(req.self);
    else if (req.action === 'whoop-disconnect') out = whoopDisconnect_();
    else throw new Error('Unbekannte Aktion');
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.state && (p.code || p.error)) return whoopCallback_(p); // Rückkehr von der WHOOP-Anmeldung
  return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Bitte über die Ziele-App aufrufen.' }))
    .setMimeType(ContentService.MimeType.JSON);
}

// Gehört der Google-Schlüssel zu unserer App und zum erlaubten Konto?
function checkCaller_(token) {
  if (!token || typeof token !== 'string' || token.length > 4096) throw new Error('Nicht angemeldet. Bitte in der App mit Google verbinden.');
  const cache = CacheService.getScriptCache();
  const key = 'ok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  if (cache.get(key)) return;

  const info = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
  if (info.getResponseCode() !== 200) throw new Error('Google-Anmeldung abgelaufen. Bitte die App neu laden.');
  const ti = JSON.parse(info.getContentText());
  if (ti.aud !== CLIENT_ID && ti.azp !== CLIENT_ID) throw new Error('Unbekannte App.');

  const about = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
    headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true,
  });
  if (about.getResponseCode() !== 200) throw new Error('Google-Konto konnte nicht geprüft werden.');
  const email = (JSON.parse(about.getContentText()).user || {}).emailAddress || '';
  const allowed = (PropertiesService.getScriptProperties().getProperty('ALLOWED_EMAIL') || '').trim().toLowerCase();
  if (!allowed || email.toLowerCase() !== allowed) throw new Error('Dieses Google-Konto ist für die Notion-Brücke nicht freigeschaltet.');

  const left = Number(ti.expires_in || 0);
  if (left > 90) cache.put(key, '1', Math.min(600, left - 30));
}

function notion_(method, path, body, notFound) {
  const token = PropertiesService.getScriptProperties().getProperty('NOTION_TOKEN');
  if (!token) throw new Error('In der Notion-Brücke fehlt NOTION_TOKEN.');
  const res = UrlFetchApp.fetch('https://api.notion.com/v1/' + path, {
    method: method,
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token, 'Notion-Version': NOTION_VERSION },
    payload: body ? JSON.stringify(body) : undefined,
    muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  const data = JSON.parse(res.getContentText() || '{}');
  if (code === 401) throw new Error('Notion lehnt den Schlüssel ab. Stimmt NOTION_TOKEN?');
  if (code === 404) throw new Error(notFound || 'Notion findet die Datenbank nicht. Ist die Integration mit „Aufgaben“ verbunden?');
  if (code >= 300) throw new Error('Notion-Fehler ' + code + ': ' + (data.message || ''));
  return data;
}

function dbId_() {
  const id = (PropertiesService.getScriptProperties().getProperty('DATABASE_ID') || '').replace(/-/g, '').trim();
  if (!/^[0-9a-f]{32}$/i.test(id)) throw new Error('In der Notion-Brücke fehlt DATABASE_ID.');
  return id.toLowerCase();
}

function plain_(rich) { return (rich || []).map(function (r) { return r.plain_text; }).join(''); }

function queryAll_(filter, sorts, maxPages) {
  const results = [];
  let cursor;
  for (let i = 0; i < (maxPages || 10); i++) {
    const body = { filter: filter, page_size: 100 };
    if (sorts) body.sorts = sorts;
    if (cursor) body.start_cursor = cursor;
    const data = notion_('post', 'databases/' + dbId_() + '/query', body);
    Array.prototype.push.apply(results, data.results || []);
    if (!data.has_more) break;
    cursor = data.next_cursor;
  }
  return results;
}

function listTasks_(today) {
  // Offene Aufgaben, die heute oder früher fällig sind
  const open = queryAll_({
    and: [
      { property: 'Status', status: { does_not_equal: 'Erledigt' } },
      { property: 'Fällig', date: { on_or_before: today } },
    ],
  }, [{ property: 'Fällig', direction: 'ascending' }], 3);
  const tasks = open.map(function (p) {
    const pr = p.properties || {};
    return {
      id: p.id,
      title: plain_((pr['Aufgabe'] || {}).title) || '(ohne Titel)',
      due: ((pr['Fällig'] || {}).date || {}).start || '',
      area: ((pr['Bereich'] || {}).select || {}).name || '',
      prio: ((pr['Priorität'] || {}).select || {}).name || '',
    };
  });

  // Erledigte Aufgaben 2027 pro Tag (für die Heatmap)
  const done = queryAll_({
    and: [
      { property: 'Status', status: { equals: 'Erledigt' } },
      { property: 'Erledigt am', date: { on_or_after: '2026-12-01' } },
    ],
  }, null, 20);
  const doneDays = {};
  done.forEach(function (p) {
    const d = ((((p.properties || {})['Erledigt am'] || {}).date || {}).start || '').slice(0, 10);
    if (DAY_RE.test(d)) doneDays[d] = (doneDays[d] || 0) + 1;
  });
  const out = { ok: true, tasks: tasks, doneDays: doneDays };
  try { out.brief = readBrief_(); } catch (err) { out.briefError = String((err && err.message) || err); }
  return out;
}

// ---------- Morning Brief (nur lesen) ----------
// Gelesen werden nur Blöcke der obersten Ebene (Absätze, Überschriften, Listen, Trennlinien); Unterblöcke und Tabellen nicht.
const BRIEF_TYPES = {
  paragraph: 'p', heading_1: 'h', heading_2: 'h', heading_3: 'h', bulleted_list_item: 'li',
  numbered_list_item: 'ol', to_do: 'todo', quote: 'quote', callout: 'quote', toggle: 'p', divider: 'hr',
};

function rich_(list) {
  return (list || []).slice(0, 60).map(function (r) {
    const a = r.annotations || {};
    const href = r.href || ((r.text || {}).link || {}).url || '';
    return { x: String(r.plain_text || '').slice(0, 2000), b: !!a.bold, i: !!a.italic, u: /^https:\/\//.test(href) ? href.slice(0, 500) : '' };
  });
}

function readBrief_() {
  const id = (PropertiesService.getScriptProperties().getProperty('BRIEF_PAGE_ID') || '').replace(/-/g, '').trim();
  if (!id) return null; // nicht eingerichtet
  if (!/^[0-9a-f]{32}$/i.test(id)) throw new Error('BRIEF_PAGE_ID ist keine gültige Seiten-ID.');
  const miss = 'Notion findet die Brief-Seite nicht. Ist sie mit der Integration verbunden?';
  const page = notion_('get', 'pages/' + id, null, miss);
  const blocks = [];
  let cursor;
  for (let i = 0; i < 3 && blocks.length < 200; i++) {
    const data = notion_('get', 'blocks/' + id + '/children?page_size=100' + (cursor ? '&start_cursor=' + encodeURIComponent(cursor) : ''), null, miss);
    (data.results || []).forEach(function (b) {
      const t = BRIEF_TYPES[b.type];
      if (!t || blocks.length >= 200) return;
      const body = b[b.type] || {};
      blocks.push({ t: t, r: t === 'hr' ? [] : rich_(body.rich_text), c: !!body.checked });
    });
    if (!data.has_more) break;
    cursor = data.next_cursor;
  }
  return { edited: page.last_edited_time || '', blocks: blocks };
}

const STATUSES = ['Inbox', 'Offen', 'PAUSED', 'In Arbeit'];

function setDone_(id, today, undo, prev) {
  if (!/^[0-9a-f-]{32,36}$/i.test(id || '')) throw new Error('Ungültige Aufgabe.');
  // Nur Seiten aus der Aufgaben-Datenbank dürfen geändert werden
  const page = notion_('get', 'pages/' + id);
  const parent = ((page.parent || {}).database_id || '').replace(/-/g, '');
  if (parent.toLowerCase() !== dbId_()) throw new Error('Diese Seite gehört nicht zur Aufgaben-Datenbank.');
  const before = ((((page.properties || {}).Status || {}).status) || {}).name || '';
  const back = STATUSES.indexOf(prev) >= 0 ? prev : 'Offen';
  const props = undo
    ? { Status: { status: { name: back } }, 'Erledigt am': { date: null } }
    : { Status: { status: { name: 'Erledigt' } }, 'Erledigt am': { date: { start: today } } };
  notion_('patch', 'pages/' + id, { properties: props });
  return { ok: true, prev: before === 'Erledigt' ? '' : before };
}

// ---------- WHOOP (nur lesen) ----------
// Werte werden nicht gespeichert, sondern bei jeder Anfrage frisch geholt und durchgereicht (WHOOP-Bedingungen).
// Dauerhaft liegt hier nur der Zugangsschlüssel. Der Erneuerungsschlüssel gilt immer nur einmal, daher die Sperre.
const WHOOP_AUTH = 'https://api.prod.whoop.com/oauth/oauth2/auth';
const WHOOP_TOKEN = 'https://api.prod.whoop.com/oauth/oauth2/token';
const WHOOP_API = 'https://api.prod.whoop.com/developer/v2/';
const WHOOP_SCOPES = 'read:recovery read:cycles read:sleep read:workout offline';
const APP_URL = 'https://llouis15.github.io/ziele-2027/';
const SELF_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/;

function whoopClient_() {
  const p = PropertiesService.getScriptProperties();
  const id = (p.getProperty('WHOOP_CLIENT_ID') || '').trim();
  const secret = (p.getProperty('WHOOP_CLIENT_SECRET') || '').trim();
  if (!id || !secret) throw new Error('In der Brücke fehlt WHOOP_CLIENT_ID oder WHOOP_CLIENT_SECRET.');
  return { id: id, secret: secret };
}

// Adresse der WHOOP-Anmeldung. state ist einmalig und 15 Minuten gültig, damit niemand ein fremdes Konto unterschieben kann.
function whoopConnect_(self) {
  if (!SELF_RE.test(self || '')) throw new Error('Die Adresse der Brücke stimmt nicht.');
  const client = whoopClient_();
  const state = Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('whoop_' + state, self, 900);
  const q = { response_type: 'code', client_id: client.id, redirect_uri: self, scope: WHOOP_SCOPES, state: state };
  return { ok: true, url: WHOOP_AUTH + '?' + Object.keys(q).map(function (k) { return k + '=' + encodeURIComponent(q[k]); }).join('&') };
}

function whoopCallback_(p) {
  let text = 'WHOOP ist verbunden.';
  try {
    const cache = CacheService.getScriptCache();
    const key = 'whoop_' + String(p.state).slice(0, 64);
    const self = cache.get(key);
    if (!self) throw new Error('Die Anmeldung ist abgelaufen. Bitte in der App noch einmal auf „Mit WHOOP verbinden“ tippen.');
    cache.remove(key);
    if (p.error || !p.code) throw new Error('WHOOP hat den Zugriff nicht erlaubt.');
    const lock = whoopLock_();
    try { whoopToken_({ grant_type: 'authorization_code', code: p.code, redirect_uri: self }); } finally { lock.releaseLock(); }
  } catch (err) {
    text = String((err && err.message) || err);
  }
  const safe = text.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  return HtmlService.createHtmlOutput('<div style="font:18px/1.5 system-ui,sans-serif;max-width:420px;margin:60px auto;padding:0 20px;color:#14213F">'
    + '<h2 style="margin:0 0 8px">' + safe + '</h2><p>Schließ dieses Fenster oder geh <a target="_top" href="' + APP_URL + '">zurück zur Ziele-App</a>.</p></div>')
    .setTitle('Ziele 2027').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function whoopLock_() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Die Brücke ist gerade beschäftigt. Bitte gleich noch einmal.');
  return lock;
}

// Schlüssel holen oder erneuern und sofort sichern. Nur innerhalb der Sperre aufrufen.
function whoopToken_(params) {
  const client = whoopClient_();
  const body = { client_id: client.id, client_secret: client.secret };
  Object.keys(params).forEach(function (k) { body[k] = params[k]; });
  let res;
  try { res = UrlFetchApp.fetch(WHOOP_TOKEN, { method: 'post', payload: body, muteHttpExceptions: true }); } catch (err) { throw new Error('WHOOP ist gerade nicht erreichbar.'); }
  const code = res.getResponseCode();
  const props = PropertiesService.getScriptProperties();
  let data = {};
  try { data = JSON.parse(res.getContentText() || '{}'); } catch (err) { /* keine JSON-Antwort */ }
  if (code !== 200 || !data.access_token) {
    // Nur eine eindeutige Absage von WHOOP löscht die Verbindung, keine Störung dazwischen
    if (params.grant_type === 'refresh_token' && (code === 400 || code === 401) && data.error && data.error !== 'invalid_client') {
      props.deleteProperty('WHOOP_TOKENS'); // Schlüssel verbraucht oder Zugriff entzogen: neu verbinden
      return null;
    }
    throw new Error(data.error === 'invalid_client'
      ? 'WHOOP lehnt die Zugangsdaten ab. Stimmen WHOOP_CLIENT_ID und WHOOP_CLIENT_SECRET?' : 'WHOOP-Anmeldung fehlgeschlagen (Fehler ' + code + ').');
  }
  const t = { access: data.access_token, refresh: data.refresh_token || params.refresh_token || '', exp: Date.now() + Number(data.expires_in || 3600) * 1000 };
  props.setProperty('WHOOP_TOKENS', JSON.stringify(t));
  return t;
}

// Gültiger Schlüssel oder null (nicht verbunden). stale: dieser Schlüssel wurde gerade abgelehnt.
function whoopAccess_(stale) {
  const read = function () { return JSON.parse(PropertiesService.getScriptProperties().getProperty('WHOOP_TOKENS') || 'null'); };
  const good = function (t) { return t && t.access !== stale && t.exp > Date.now() + 60000; };
  let t = read();
  if (!t) return null;
  if (good(t)) return t.access;
  const lock = whoopLock_();
  try {
    t = read(); // ein zweites Gerät kann inzwischen erneuert haben
    if (!t) return null;
    if (good(t)) return t.access;
    if (!t.refresh) { PropertiesService.getScriptProperties().deleteProperty('WHOOP_TOKENS'); return null; }
    t = whoopToken_({ grant_type: 'refresh_token', refresh_token: t.refresh, scope: 'offline' });
    return t ? t.access : null;
  } finally { lock.releaseLock(); }
}

function whoopData_() {
  whoopClient_();
  let access = whoopAccess_();
  if (!access) return { ok: true, connected: false };
  const since = encodeURIComponent(new Date(Date.now() - 30 * 86400000).toISOString());
  const paths = ['recovery?limit=3', 'activity/sleep?limit=5', 'cycle?limit=1', 'activity/workout?limit=25&start=' + since];
  const load = function () {
    try {
      return UrlFetchApp.fetchAll(paths.map(function (p) {
        return { url: WHOOP_API + p, headers: { Authorization: 'Bearer ' + access }, muteHttpExceptions: true };
      }));
    } catch (err) { throw new Error('WHOOP ist gerade nicht erreichbar.'); }
  };
  let res = load();
  if (res.some(function (r) { return r.getResponseCode() === 401; })) {
    access = whoopAccess_(access);
    if (!access) return { ok: true, connected: false };
    res = load();
  }
  const bad = res.filter(function (r) { return r.getResponseCode() !== 200; });
  if (bad.length === res.length) {
    const c = bad[0].getResponseCode();
    throw new Error(c === 429 ? 'WHOOP braucht eine kurze Pause. Bitte in ein paar Minuten noch einmal.' : 'WHOOP antwortet gerade nicht (Fehler ' + c + ').');
  }
  const rec = res.map(function (r) { return r.getResponseCode() === 200 ? JSON.parse(r.getContentText()).records || [] : []; });
  return {
    ok: true, connected: true, partial: bad.length > 0,
    recoveries: rec[0].map(function (r) {
      const s = r.score || {};
      return { sleepId: r.sleep_id, state: r.score_state, score: s.recovery_score, hrv: s.hrv_rmssd_milli, rhr: s.resting_heart_rate };
    }),
    sleeps: rec[1].map(function (r) {
      const s = r.score || {};
      const g = s.stage_summary || {};
      return {
        id: r.id, start: r.start, end: r.end, tz: r.timezone_offset, nap: !!r.nap, state: r.score_state, perf: s.sleep_performance_percentage,
        asleep: (g.total_light_sleep_time_milli || 0) + (g.total_slow_wave_sleep_time_milli || 0) + (g.total_rem_sleep_time_milli || 0),
      };
    }),
    cycle: rec[2][0] ? { start: rec[2][0].start, end: rec[2][0].end || '', state: rec[2][0].score_state, strain: (rec[2][0].score || {}).strain } : null,
    workouts: rec[3].map(function (r) {
      const s = r.score || {};
      return { id: r.id, start: r.start, end: r.end, tz: r.timezone_offset, sport: r.sport_name, state: r.score_state, strain: s.strain, hr: s.average_heart_rate, meter: s.distance_meter };
    }),
  };
}

function whoopDisconnect_() {
  let revoked = true;
  try {
    const access = whoopAccess_();
    if (access) {
      const res = UrlFetchApp.fetch(WHOOP_API + 'user/access', { method: 'delete', headers: { Authorization: 'Bearer ' + access }, muteHttpExceptions: true });
      revoked = res.getResponseCode() < 300;
    }
  } catch (err) { revoked = false; } // der Schlüssel hier wird trotzdem gelöscht
  PropertiesService.getScriptProperties().deleteProperty('WHOOP_TOKENS');
  return { ok: true, revoked: revoked };
}
