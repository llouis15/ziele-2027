// Tests für Benachrichtigung und Zeitkonto: Google-Skript mit nachgebauter Umgebung. Wird von run.mjs mit ausgeführt.
import { readFileSync } from 'node:fs';
import { createHash, createHmac, createPublicKey, randomUUID, verify } from 'node:crypto';
import vm from 'node:vm';
import * as M from '../model.js';
import * as D from '../dates.js';
import { emptyState, merge, validateState } from '../store.js';

const signed = (buf) => [...buf].map((b) => (b > 127 ? b - 256 : b));
const raw = (list) => { if (list.some((b) => !Number.isInteger(b) || b < -128 || b > 127)) throw new Error('kein Byte[]'); return Buffer.from(list.map((b) => b & 255)); };
const APPLE = 'https://web.push.apple.com/QAbc-123_x';

export function runPushTests(ok) {
  const props = { ALLOWED_EMAIL: 'a@b.de', NOTION_TOKEN: 'n', DATABASE_ID: 'a'.repeat(32), BRIEF_PAGE_ID: 'b'.repeat(32) };
  const cache = {}; const triggers = []; const pushes = [];
  let now = '2026-12-21T06:05:00Z'; let edited = '2026-12-21T05:21:00.000Z'; let pushCode = 201; let locked = 0;
  let lines = [['heading_3', 'Dein Tag'], ['bulleted_list_item', 'Heute keine Termine'], ['heading_3', 'Zeitkonto'], ['bulleted_list_item', 'Kontostand: −1:30'], ['bulleted_list_item', 'Saldo der Woche: +2:20'], ['heading_3', 'Morgen']];
  const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return Date.parse(now); } }
  const env = vm.createContext({
    console: { log() {} }, JSON, Date: FakeDate, BigInt, encodeURIComponent,
    UrlFetchApp: { fetch: (url, o = {}) => {
      if (url.includes('tokeninfo')) return reply(200, { aud: '484655840888-pjbhbro5qo73ml22s5lp2559kub7rkim.apps.googleusercontent.com', expires_in: 3000 });
      if (url.includes('drive/v3/about')) return reply(200, { user: { emailAddress: 'a@b.de' } });
      if (url.includes('/query')) return reply(200, { results: [] });
      if (url.includes('/children')) return reply(200, { results: lines.map(([type, t]) => ({ type, [type]: { rich_text: [{ plain_text: t }] } })) });
      if (url.includes('/pages/')) return reply(200, { last_edited_time: edited });
      pushes.push([url, o]);
      return reply(typeof pushCode === 'function' ? pushCode(url) : pushCode, { reason: 'BadJwtToken' });
    } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => { locked++; return true; }, releaseLock: () => { locked--; } }) },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((t) => ({ getHandlerFunction: () => t })),
      newTrigger: (fn) => ({ timeBased: () => ({ everyMinutes: (n) => ({ create: () => { if (![1, 5, 10, 15, 30].includes(n)) throw new Error('Takt'); triggers.push(fn); } }) }) }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 1 }, getUuid: () => randomUUID(),
      newBlob: (t) => ({ getBytes: () => signed(Buffer.from(t, 'utf8')) }),
      computeDigest: (_, v) => signed(createHash('sha256').update(typeof v === 'string' ? v : raw(v)).digest()),
      computeHmacSha256Signature: (v, k) => signed(createHmac('sha256', raw(k)).update(raw(v)).digest()),
      base64EncodeWebSafe: (v) => (typeof v === 'string' ? Buffer.from(v) : raw(v)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      formatDate: (d, tz, f) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(d.getTime())).map((x) => [x.type, x.value]));
        return f === 'H' ? String(Number(p.hour)) : `${p.year}-${p.month}-${p.day}`;
      },
    },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
  });
  vm.runInContext(readFileSync(new URL('../notion-bruecke/Code.gs', import.meta.url), 'utf8'), env);
  const post = (body) => JSON.parse(env.doPost({ postData: { contents: JSON.stringify({ token: 'g', ...body }) } }).t);

  // ---- Anmeldung und Unterschrift ----
  const { key } = post({ action: 'push-key' });
  ok(/^[A-Za-z0-9_-]{87}$/.test(key) && post({ action: 'push-key' }).key === key && !JSON.stringify(post({ action: 'push-key' })).includes(JSON.parse(props.PUSH_KEY).d), 'Push: Schlüssel bleibt gleich, privater Teil verlässt das Skript nicht');
  ok(!post({ action: 'push-on', endpoint: 'https://boese.example/x' }).ok && !post({ action: 'push-on', endpoint: 'https://push.apple.com.boese.example/x' }).ok, 'Push: fremde Adressen abgelehnt');
  ok(post({ action: 'push-on', endpoint: APPLE }).timer === false, 'Push: fehlender Zeitplan wird gemeldet');
  env.einrichten(); env.einrichten();
  ok(triggers.join() === 'morgens' && post({ action: 'push-on', endpoint: APPLE }).timer === true && JSON.parse(props.PUSH_SUBS).length === 1, 'Push: Zeitplan und Gerät nur einmal angelegt');
  ok(post({ action: 'push-test', endpoint: APPLE }).ok && !post({ action: 'push-test', endpoint: `${APPLE}9` }).ok, 'Push: Test nur an angemeldete Geräte');
  const [, sent] = pushes[0];
  const [, t, k] = /^vapid t=(\S+), k=(\S+)$/.exec(sent.headers.Authorization);
  const [head, body, sig] = t.split('.');
  const pub = Buffer.from(k, 'base64url');
  const jwk = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  ok(k === key && pub[0] === 4 && verify('sha256', Buffer.from(`${head}.${body}`), { key: jwk, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), 'Push: Unterschrift ist gültig (unabhängig geprüft)');
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  ok(claims.aud === 'https://web.push.apple.com' && claims.sub.startsWith('https://') && claims.exp - Date.parse(now) / 1000 <= 86400 && JSON.parse(Buffer.from(head, 'base64url')).alg === 'ES256', 'Push: Ausweis nach Apples Vorgaben');
  ok(Number(sent.headers.TTL) > 0 && sent.payload === undefined && !JSON.stringify(sent).includes('a@b.de'), 'Push: leer, ohne persönliche Daten');
  let good = 0;
  for (let i = 0; i < 25; i++) {
    const msg = Buffer.from(`Nachricht ${i}`);
    if (verify('sha256', msg, { key: jwk, dsaEncoding: 'ieee-p1363' }, raw(env.signed_(env.sign_(signed(msg), JSON.parse(props.PUSH_KEY).d))))) good++;
  }
  ok(good === 25, 'Push: 25 weitere Unterschriften gültig');
  pushCode = 403;
  ok(/403, BadJwtToken/.test(post({ action: 'push-test', endpoint: APPLE }).error), 'Push: Ablehnung wird mit Grund gemeldet');

  // ---- Morgens ----
  pushCode = 201; pushes.length = 0;
  now = '2026-12-21T05:40:00Z'; env.morgens();
  ok(pushes.length === 0, 'Push: vor 7 Uhr keine Nachricht');
  now = '2026-12-21T06:05:00Z'; edited = '2026-12-20T05:21:00.000Z'; env.morgens();
  ok(pushes.length === 0 && !props.PUSH_SENT, 'Push: Brief von gestern löst nichts aus');
  edited = '2026-12-21T05:21:00.000Z'; pushCode = 503; env.morgens();
  ok(pushes.length === 1 && !props.PUSH_SENT, 'Push: bei Störung später noch einmal');
  props.PUSH_SUBS = JSON.stringify([...JSON.parse(props.PUSH_SUBS), { e: `${APPLE}-PC`, n: 'PC' }]);
  pushCode = (url) => (url.endsWith('-PC') ? 201 : 503); env.morgens();
  ok(pushes.length === 3 && !props.PUSH_SENT, 'Push: ein Gerät hat sie, das andere kommt noch dran');
  post({ action: 'push-on', endpoint: `${APPLE}-PC2`, old: `${APPLE}-PC` });
  pushCode = 201; env.morgens(); env.morgens();
  ok(pushes.length === 4 && pushes[3][0] === APPLE && props.PUSH_SENT === '2026-12-21', 'Push: genau eine Nachricht am Tag');
  now = '2026-12-22T06:05:00Z'; edited = '2026-12-22T05:21:00.000Z'; pushCode = 410; env.morgens();
  ok(props.PUSH_SUBS === '[]', 'Push: abgemeldetes Gerät wird entfernt');
  ok(locked === 0, 'Push: Sperre immer wieder frei');

  // ---- Zeitkonto ----
  ok(props.ZEITKONTO === '{"2026-W51":-90}', 'Zeitkonto: Kontostand der Vorwoche gemerkt, auch im Minus');
  ok(env.weekBefore_('2027-01-04') === '2026-W53' && env.weekBefore_('2027-01-11') === '2027-W01' && env.weekBefore_('2026-12-27') === '2026-W51', 'Zeitkonto: Wochen über den Jahreswechsel');
  lines = [['heading_3', 'Dein Tag'], ['bulleted_list_item', 'Kontostand: 5:00']];
  ok(post({ action: 'list' }).zeitkonto['2026-W51'] === -90 && props.ZEITKONTO === '{"2026-W51":-90}', 'Zeitkonto: ohne Abschnitt bleibt der alte Stand, App bekommt ihn');

  D.setProbe(false);
  const s = emptyState();
  const area = M.addArea(s, 'Ich');
  const g = M.addGoal(s, { areaId: area.id, title: 'Testziel mit Zeitkonto', kind: 'wochencheck', question: 'Testfrage?' });
  ok(M.dueChecks(s, '2027-02-01').length > 0 && M.applyBalances(s, { '2027-W01': 5 }) === 0, 'Zeitkonto: ohne Brücke weiter von Hand');
  M.setSettings(s, { notionUrl: 'https://script.google.com/macros/s/AKfycbTESTTESTTESTTESTTEST/exec' });
  const open = (t) => M.dueChecks(s, t).map((x) => x.period).pop();
  ok(open('2027-01-29') === '2027-W03' && open('2027-02-01') === '2027-W03' && open('2027-02-02') === '2027-W04', 'Zeitkonto: gefragt wird erst ab Dienstag, wenn nichts ankam');
  M.setCheck(s, g.id, '2027-W02', 'ja', '2027-01-17');
  const other = JSON.parse(JSON.stringify(s));
  const bal = { '2027-W01': 0, '2027-W02': -30, '2027-W03': -1, '2026-W51': -90 };
  ok(M.applyBalances(s, bal) === 2 && M.applyBalances(s, bal) === 0, 'Zeitkonto: jede Woche nur einmal, 2026 außerhalb des Probelaufs nicht');
  ok(M.getCheck(s, g.id, '2027-W01').value === 'ja' && M.getCheck(s, g.id, '2027-W02').value === 'ja' && M.getCheck(s, g.id, '2027-W03').value === 'nein', 'Zeitkonto: ab 0:00 Ja, Minus Nein, eigene Antwort bleibt');
  M.applyBalances(other, bal);
  M.setCheck(other, g.id, '2027-W01', 'nein', '2027-01-10'); // eigene Antwort auf dem anderen Gerät, noch nicht abgeglichen
  const late = merge(s, other, 5);
  ok(late.conflicts.length === 0 && M.getCheck(late.state, g.id, '2027-W01').value === 'nein', 'Zeitkonto: eigene Antwort vom anderen Gerät gewinnt ohne Konflikt');
  M.setCheck(other, g.id, '2027-W03', null);
  ok(M.applyBalances(other, bal) === 0, 'Zeitkonto: zurückgenommene Antwort wird nicht wieder eingetragen');
  ok(M.applyBalances(s, { '2027-W03': 4, '2027-W02': -5 }) === 1 && M.getCheck(s, g.id, '2027-W03').value === 'ja', 'Zeitkonto: korrigierter Kontostand ändert nur die automatische Antwort');
  const m = merge(s, other, 0);
  ok(m.conflicts.length === 0 && validateState(m.state) === null, 'Zeitkonto: zwei Geräte ohne Konflikt');
}
