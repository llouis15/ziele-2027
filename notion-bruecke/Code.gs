/**
 * Brücke für Ziele 2027: Notion-Aufgaben, Morning Brief mit Benachrichtigung, Trainings aus dem Google-Kalender und WHOOP
 * Läuft als Google Apps Script im eigenen Google-Konto. Die Web-App schickt ihren Google-Zugangsschlüssel mit;
 * das Skript prüft, dass er zu dieser App und zum erlaubten Konto gehört, und spricht erst dann mit Notion oder WHOOP.
 *
 * Einrichten (Projekteinstellungen → Script-Eigenschaften):
 *   NOTION_TOKEN   = Secret der Notion-Integration (nur hier, nirgends sonst)
 *   ALLOWED_EMAIL  = das eigene Google-Konto
 *   DATABASE_ID    = ID der Notion-Datenbank „Aufgaben“ (32 Zeichen aus dem Datenbank-Link)
 *   BRIEF_PAGE_ID  = (optional) ID der Notion-Seite, auf die der Morning Brief jeden Morgen geschrieben wird
 *   SPORT_KALENDER = (optional) Namen der Kalender mit den Trainings, mit Komma getrennt, sonst „Sport, Runna“. Sie werden nur gelesen.
 *   WHOOP_CLIENT_ID, WHOOP_CLIENT_SECRET = (optional) aus developer-dashboard.whoop.com (nur hier, nirgends sonst)
 *   WHOOP_TOKENS   = legt das Skript nach dem Verbinden selbst an, nicht anfassen
 *   PUSH_KEY, PUSH_SUBS, PUSH_TIMER, PUSH_SENT, ZEITKONTO = legt das Skript selbst an, nicht anfassen
 * Benachrichtigung und Kalender: einmal oben die Funktion „einrichten“ auswählen und ausführen. Im Protokoll steht dann „Fertig.“
 * Nach jeder Änderung am Code: speichern, dann Bereitstellen → Bereitstellungen verwalten → Stift → Version „Neue Version“. So bleibt die Adresse gleich.
 * Erstes Bereitstellen: Bereitstellen → Neue Bereitstellung → Typ „Web-App“, Ausführen als „Ich“, Zugriff „Jeder“.
 * Hinweis: „Jeder“ heißt nur, dass Anfragen ankommen dürfen. Ohne gültigen Schlüssel der eigenen App passiert nichts.
 */

const CLIENT_ID = '484655840888-pjbhbro5qo73ml22s5lp2559kub7rkim.apps.googleusercontent.com';
const NOTION_VERSION = '2022-06-28';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- Einrichten ----------
// Einmal von Hand ausführen (oben „einrichten“ wählen, dann „Ausführen“). Steht bewusst als erste Funktion in der Datei.
// Legt den Zeitplan für die Benachrichtigung an und prüft den Kalender. Mehrmals ausführen schadet nicht.
function einrichten() {
  const there = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'morgens'; });
  if (!there) ScriptApp.newTrigger('morgens').timeBased().everyMinutes(15).create();
  PropertiesService.getScriptProperties().setProperty('PUSH_TIMER', '1');
  console.log('1. Zeitplan für die Benachrichtigung: angelegt.');
  try { const k = trainings_(2); console.log('2. Kalender: ' + k.events.length + ' Trainings gefunden (' + k.found + ').'); } catch (err) { console.log('2. Kalender: ' + err.message); }
  console.log('Fertig.');
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    checkCaller_(req.token);
    const today = DAY_RE.test(req.today || '') ? req.today : Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd');
    if (req.action === 'list') out = listTasks_(today);
    else if (req.action === 'done') out = setDone_(req.id, today, false);
    else if (req.action === 'undo') out = setDone_(req.id, today, true, req.prev);
    else if (req.action === 'training') out = trainings_(req.v);
    else if (req.action === 'whoop') out = whoopData_();
    else if (req.action === 'whoop-connect') out = whoopConnect_(req.self);
    else if (req.action === 'whoop-disconnect') out = whoopDisconnect_();
    else if (req.action === 'push-key') out = { ok: true, key: pushKey_().pub };
    else if (req.action === 'push-on') out = pushOn_(req);
    else if (req.action === 'push-off') out = pushOff_(req.endpoint);
    else if (req.action === 'push-test') out = pushTest_(req.endpoint);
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
  try { out.brief = readBrief_(); noteBalance_(out.brief); } catch (err) { out.briefError = String((err && err.message) || err); }
  out.zeitkonto = JSON.parse(PropertiesService.getScriptProperties().getProperty('ZEITKONTO') || '{}');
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

// Montags steht im Brief der Kontostand des Zeitkontos. Hier merken, weil die Seite am Dienstag schon überschrieben ist.
function noteBalance_(brief) {
  if (!brief || !brief.edited) return;
  let inside = false; let min = null;
  brief.blocks.forEach(function (b) {
    const text = b.r.map(function (r) { return r.x; }).join('').trim();
    if (b.t === 'h') inside = /^zeitkonto/i.test(text);
    else if (inside && min === null) {
      const m = /^Kontostand\s*:\s*([+\-−–]?)\s*(\d{1,3}):(\d{2})/i.exec(text);
      if (m) min = (m[1] && m[1] !== '+' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
    }
  });
  if (min === null) return;
  const week = weekBefore_(berlin_(new Date(brief.edited), 'yyyy-MM-dd'));
  const props = PropertiesService.getScriptProperties();
  const all = JSON.parse(props.getProperty('ZEITKONTO') || '{}');
  if (all[week] === min) return;
  all[week] = min;
  Object.keys(all).sort().slice(0, -60).forEach(function (k) { delete all[k]; });
  props.setProperty('ZEITKONTO', JSON.stringify(all));
}

function berlin_(date, format) { return Utilities.formatDate(date, 'Europe/Berlin', format); }

// ISO-Woche vor der Woche eines Tages, z. B. „2026-12-21“ → „2026-W51“
function weekBefore_(day) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 4); // Donnerstag der Vorwoche
  const y = d.getUTCFullYear();
  const n = Math.floor((d.getTime() - Date.UTC(y, 0, 1, 12)) / 86400000 / 7) + 1;
  return y + '-W' + ('0' + n).slice(-2);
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
    const lock = lock_();
    try { whoopToken_({ grant_type: 'authorization_code', code: p.code, redirect_uri: self }); } finally { lock.releaseLock(); }
  } catch (err) {
    text = String((err && err.message) || err);
  }
  const safe = text.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  return HtmlService.createHtmlOutput('<div style="font:18px/1.5 system-ui,sans-serif;max-width:420px;margin:60px auto;padding:0 20px;color:#14213F">'
    + '<h2 style="margin:0 0 8px">' + safe + '</h2><p>Schließ dieses Fenster oder geh <a target="_top" href="' + APP_URL + '">zurück zur Ziele-App</a>.</p></div>')
    .setTitle('Ziele 2027').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function lock_() {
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
  const lock = lock_();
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
  const paths = ['recovery?limit=16', 'activity/sleep?limit=25', 'cycle?limit=10', 'activity/workout?limit=25&start=' + since];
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
    ok: true, v: 2, connected: true, partial: bad.length > 0,
    recoveries: rec[0].map(function (r) {
      const s = r.score || {};
      return { sleepId: r.sleep_id, cycleId: r.cycle_id, state: r.score_state, score: s.recovery_score, hrv: s.hrv_rmssd_milli, rhr: s.resting_heart_rate };
    }),
    sleeps: rec[1].map(function (r) {
      const s = r.score || {};
      const g = s.stage_summary || {};
      const n = s.sleep_needed || {};
      return {
        id: r.id, start: r.start, end: r.end, tz: r.timezone_offset, nap: !!r.nap, state: r.score_state, perf: s.sleep_performance_percentage,
        asleep: (g.total_light_sleep_time_milli || 0) + (g.total_slow_wave_sleep_time_milli || 0) + (g.total_rem_sleep_time_milli || 0),
        deep: (g.total_slow_wave_sleep_time_milli || 0) + (g.total_rem_sleep_time_milli || 0),
        need: (n.baseline_milli || 0) + (n.need_from_sleep_debt_milli || 0) + (n.need_from_recent_strain_milli || 0) + (n.need_from_recent_nap_milli || 0),
      };
    }),
    cycles: rec[2].map(function (r) { return { id: r.id, start: r.start, tz: r.timezone_offset, state: r.score_state, strain: (r.score || {}).strain }; }),
    cycle: rec[2][0] ? { start: rec[2][0].start, end: rec[2][0].end || '', state: rec[2][0].score_state, strain: (rec[2][0].score || {}).strain } : null,
    workouts: rec[3].map(function (r) {
      const s = r.score || {};
      const z = s.zone_durations;
      return { id: r.id, start: r.start, end: r.end, tz: r.timezone_offset, zones: z ? [z.zone_one_milli || 0, z.zone_two_milli || 0, z.zone_three_milli || 0, z.zone_four_milli || 0, z.zone_five_milli || 0] : null, sport: r.sport_name, state: r.score_state, strain: s.strain, hr: s.average_heart_rate, meter: s.distance_meter };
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

// ---------- Trainings aus dem Google-Kalender (nur lesen) ----------
// v: Die App kennt ab Version 2 mehrere Kalender. Ältere bekommen nur den ersten, sonst zählten sie Läufe falsch.
function trainings_(v) {
  const names = (PropertiesService.getScriptProperties().getProperty('SPORT_KALENDER') || 'Sport, Runna').split(',').map(function (n) { return n.trim(); }).filter(String).slice(0, v >= 2 ? 10 : 1);
  const events = [];
  const found = [];
  names.forEach(function (name, n) {
    let cals;
    try { cals = CalendarApp.getCalendarsByName(name); } catch (err) {
      throw new Error('Das Skript kann den Kalender nicht lesen. Bitte dort einmal die Funktion „einrichten“ ausführen und den Zugriff erlauben. (Google: ' + String((err && err.message) || err).slice(0, 120) + ')');
    }
    if (!cals.length) {
      if (n === 0) throw new Error('Kein Kalender mit dem Namen „' + name + '“ gefunden.');
      return; // weitere Kalender sind freiwillig
    }
    const list = trainingsIn_(cals[0], /runna/i.test(name));
    found.push(name + ': ' + list.length);
    list.forEach(function (x) { events.push(x); });
  });
  return { ok: true, events: events, found: found.join(', ') };
}

// Runna legt Läufe ohne Uhrzeit ganztägig an und trägt zusätzlich ein, was schon gelaufen ist (p)
function trainingsIn_(cal, runna) {
  return cal.getEvents(new Date('2026-12-01T00:00:00+01:00'), new Date('2028-01-01T00:00:00+01:00'))
    .filter(function (e) { return runna || !e.isAllDayEvent(); })
    .map(function (e) {
      const title = e.getTitle() || '';
      const about = title + ' ' + (e.getDescription() || '');
      const id = hex_(int_(sha_(Utilities.newBlob(e.getId()).getBytes()).slice(0, 8))).slice(-16);
      const out = { i: id, t: title.slice(0, 100), s: e.getStartTime().getTime(), e: e.getEndTime().getTime(), o: /\boptional/i.test(about), h: /handball/i.test(about) };
      if (e.isAllDayEvent()) out.d = Utilities.formatDate(e.getAllDayStartDate(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
      if (runna && /activityId=/.test(about)) out.p = true;
      return out;
    });
}

// ---------- Benachrichtigung zum Morning Brief ----------
// Web Push nach Standard (RFC 8030/8292): leeres Signal an die Zustelladresse des Geräts, unterschrieben mit dem eigenen Schlüssel.
// Den Text zeigt die App selbst an. Aus dem Brief wird nichts verschickt.
const PUSH_HOSTS = /^https:\/\/((?:[a-z0-9-]+\.)*push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)\/[^\s"'<>]{1,1500}$/;

// Läuft alle 15 Minuten: zwischen 7 und 12 Uhr einmal am Tag melden, sobald der Brief von heute da ist
function morgens() {
  const props = PropertiesService.getScriptProperties();
  const now = new Date();
  const today = berlin_(now, 'yyyy-MM-dd');
  const hour = Number(berlin_(now, 'H'));
  if (hour < 7 || hour >= 12 || props.getProperty('PUSH_SENT') === today) return;
  let brief;
  try { brief = readBrief_(); } catch (err) { console.log('Brief nicht lesbar: ' + err.message); return; } // beim nächsten Mal wieder
  if (!brief || !brief.edited || berlin_(new Date(brief.edited), 'yyyy-MM-dd') !== today) return;
  noteBalance_(brief);
  const lock = lock_(); // damit zwei Läufe gleichzeitig nicht doppelt melden
  try {
    if (props.getProperty('PUSH_SENT') === today) return;
    let again = false;
    const left = pushSubs_().filter(function (s) {
      if (s.d === today) return true; // dieses Gerät hat die Nachricht schon
      const code = pushSend_(s.e).code;
      if (code === 404 || code === 410) return false; // Gerät abgemeldet
      if (code === 0 || code === 429 || code >= 500) again = true; else s.d = today;
      return true;
    });
    props.setProperty('PUSH_SUBS', JSON.stringify(left));
    if (!again) props.setProperty('PUSH_SENT', today); // sonst in 15 Minuten noch einmal
  } finally { lock.releaseLock(); }
}

function pushSubs_() { return JSON.parse(PropertiesService.getScriptProperties().getProperty('PUSH_SUBS') || '[]'); }

function pushChange_(fn) {
  const lock = lock_();
  try { PropertiesService.getScriptProperties().setProperty('PUSH_SUBS', JSON.stringify(fn(pushSubs_()).slice(-5))); } finally { lock.releaseLock(); }
}

function pushOn_(req) {
  if (!PUSH_HOSTS.test(req.endpoint || '')) throw new Error('Unbekannter Benachrichtigungsdienst.');
  pushChange_(function (list) {
    const same = function (s) { return s.e === req.endpoint || s.e === req.old; };
    const before = list.filter(same)[0] || {};
    return list.filter(function (s) { return !same(s); }).concat({ e: req.endpoint, n: String(req.name || '').slice(0, 20), d: before.d });
  });
  return { ok: true, timer: PropertiesService.getScriptProperties().getProperty('PUSH_TIMER') === '1' };
}

function pushOff_(endpoint) {
  pushChange_(function (list) { return list.filter(function (s) { return s.e !== endpoint; }); });
  return { ok: true };
}

function pushTest_(endpoint) {
  if (!pushSubs_().some(function (s) { return s.e === endpoint; })) throw new Error('Dieses Gerät ist nicht angemeldet. Bitte einmal aus- und wieder einschalten.');
  const r = pushSend_(endpoint);
  if (r.code === 404 || r.code === 410) { pushOff_(endpoint); throw new Error('Das Gerät ist abgemeldet. Bitte aus- und wieder einschalten.'); }
  if (r.code < 200 || r.code >= 300) throw new Error('Der Benachrichtigungsdienst lehnt ab (Fehler ' + r.code + (r.reason ? ', ' + r.reason : '') + ').');
  return { ok: true };
}

function pushSend_(endpoint) {
  try {
    const res = UrlFetchApp.fetch(endpoint, {
      method: 'post', muteHttpExceptions: true,
      headers: { TTL: '14400', Urgency: 'high', Authorization: 'vapid t=' + pushToken_(endpoint) + ', k=' + pushKey_().pub },
    });
    const reason = /"reason"\s*:\s*"([A-Za-z]{1,40})"/.exec(res.getContentText() || '');
    return { code: res.getResponseCode(), reason: reason ? reason[1] : '' };
  } catch (err) { return { code: 0, reason: '' }; }
}

// Ausweis für den Dienst: 12 Stunden gültig, 6 Stunden wiederverwendet (Apple will höchstens einen pro Stunde)
function pushToken_(endpoint) {
  const aud = /^https:\/\/[^\/]+/.exec(endpoint)[0];
  const cache = CacheService.getScriptCache();
  const key = 'push_' + aud;
  const hit = cache.get(key);
  if (hit) return hit;
  const part = function (o) { return b64_(Utilities.newBlob(JSON.stringify(o)).getBytes()); };
  const input = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: APP_URL });
  const jwt = input + '.' + b64_(sign_(Utilities.newBlob(input).getBytes(), pushKey_().d));
  cache.put(key, jwt, 21600);
  return jwt;
}

// Schlüsselpaar des Skripts, entsteht beim ersten Einschalten und bleibt in den Script-Eigenschaften
function pushKey_() {
  const props = PropertiesService.getScriptProperties();
  const read = function () { return JSON.parse(props.getProperty('PUSH_KEY') || 'null'); };
  if (read()) return read();
  const lock = lock_();
  try {
    if (read()) return read();
    const seed = [1, 2, 3, 4].map(function () { return Utilities.getUuid(); }).join('');
    const d = mod_(int_(sha_(Utilities.newBlob(seed + 'a').getBytes()).concat(sha_(Utilities.newBlob(seed + 'b').getBytes()))), EC.n - BigInt(1)) + BigInt(1);
    const q = times_(d, EC.g);
    const k = { d: hex_(d), pub: b64_([4].concat(bytes_(q[0]), bytes_(q[1]))) };
    props.setProperty('PUSH_KEY', JSON.stringify(k));
    return k;
  } finally { lock.releaseLock(); }
}

// ---------- Unterschrift ES256 (Kurve P-256); Apps Script bringt dafür nichts mit ----------
const EC = {
  p: BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
  n: BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
  g: [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')],
};
function mod_(a, m) { const r = a % m; return r < BigInt(0) ? r + m : r; }
function inverse_(a, m) {
  let r0 = m; let r1 = mod_(a, m); let t0 = BigInt(0); let t1 = BigInt(1);
  while (r1 > BigInt(0)) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [t0, t1] = [t1, t0 - q * t1]; }
  return mod_(t0, m);
}
function plus_(a, b) {
  if (!a) return b;
  if (!b) return a;
  const p = EC.p;
  if (a[0] === b[0] && a[1] !== b[1]) return null;
  const s = a[0] === b[0]
    ? mod_((BigInt(3) * a[0] * a[0] - BigInt(3)) * inverse_(BigInt(2) * a[1], p), p)
    : mod_((b[1] - a[1]) * inverse_(b[0] - a[0], p), p);
  const x = mod_(s * s - a[0] - b[0], p);
  return [x, mod_(s * (a[0] - x) - a[1], p)];
}
function times_(k, point) {
  let out = null; let add = point;
  for (let n = k; n > BigInt(0); n = n / BigInt(2)) { if (n % BigInt(2) === BigInt(1)) out = plus_(out, add); add = plus_(add, add); }
  return out;
}
// Die Einmalzahl k hängt fest an Schlüssel und Text, deshalb kann sie sich nie für einen anderen Text wiederholen
function sign_(message, dHex) {
  const d = BigInt('0x' + dHex);
  const hash = sha_(message);
  const z = int_(hash);
  const one = BigInt(1);
  for (let i = 0; i < 100; i++) {
    const mac = function (x) { return Utilities.computeHmacSha256Signature(signed_(hash.concat([i, x])), signed_(bytes_(d))).map(unsigned_); };
    const k = mod_(int_(mac(0).concat(mac(1))), EC.n - one) + one;
    const r = mod_(times_(k, EC.g)[0], EC.n);
    const s = mod_(inverse_(k, EC.n) * (z + r * d), EC.n);
    if (r > BigInt(0) && s > BigInt(0)) return bytes_(r).concat(bytes_(s));
  }
  throw new Error('Unterschrift nicht möglich.');
}
function unsigned_(b) { return (b + 256) % 256; }
function signed_(list) { return list.map(function (b) { return b > 127 ? b - 256 : b; }); } // Apps Script rechnet mit −128 bis 127
function sha_(message) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, signed_(message)).map(unsigned_); }
function hex_(n) { return ('0'.repeat(64) + n.toString(16)).slice(-64); }
function bytes_(n) { return hex_(n).match(/../g).map(function (h) { return parseInt(h, 16); }); }
function int_(list) { return BigInt('0x' + list.map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('')); }
function b64_(list) { return Utilities.base64EncodeWebSafe(signed_(list)).replace(/=+$/, ''); }
