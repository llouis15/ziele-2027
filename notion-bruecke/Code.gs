/**
 * Notion-Brücke für Ziele 2027
 * Läuft als Google Apps Script im eigenen Google-Konto. Die Web-App schickt ihren Google-Zugangsschlüssel mit;
 * das Skript prüft, dass er zu dieser App und zum erlaubten Konto gehört, und spricht erst dann mit Notion.
 *
 * Einrichten (Projekteinstellungen → Script-Eigenschaften):
 *   NOTION_TOKEN   = Secret der Notion-Integration (nur hier, nirgends sonst)
 *   ALLOWED_EMAIL  = das eigene Google-Konto
 *   DATABASE_ID    = ID der Notion-Datenbank „Aufgaben“ (32 Zeichen aus dem Datenbank-Link)
 *   BRIEF_PAGE_ID  = (optional) ID der Notion-Seite, auf die der Morning Brief jeden Morgen geschrieben wird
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
    else throw new Error('Unbekannte Aktion');
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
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
