// Tests für WHOOP: Google-Skript mit nachgebauter Umgebung und Auswertung in der App. Wird von run.mjs mit ausgeführt.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as W from '../whoop.js';
import * as M from '../model.js';
import { demoWhoop } from '../demo.js';
import { emptyState, merge, validateState } from '../store.js';

export async function runWhoopTests(ok) {
  const SELF = 'https://script.google.com/macros/s/AKfycbTESTTESTTESTTESTTEST/exec';
  const props = { ALLOWED_EMAIL: 'a@b.de', WHOOP_CLIENT_ID: 'cid', WHOOP_CLIENT_SECRET: 'geheim' };
  const cache = {};
  let locked = 0; let validRefresh = ''; let validAccess = ''; let n = 0; const log = [];
  let tokenAnswer = null; let apiCode = 200;
  const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  const fetchOne = (url, o = {}) => {
    log.push([url, o]);
    if (url.includes('tokeninfo')) return reply(200, { aud: '484655840888-pjbhbro5qo73ml22s5lp2559kub7rkim.apps.googleusercontent.com', expires_in: 3000 });
    if (url.includes('drive/v3/about')) return reply(200, { user: { emailAddress: 'a@b.de' } });
    if (url.endsWith('/oauth2/token')) {
      ok(locked === 1, 'WHOOP: Schlüsseltausch nur unter Sperre');
      if (tokenAnswer) return tokenAnswer;
      const p = o.payload;
      if (p.client_secret !== 'geheim') return reply(401, { error: 'invalid_client' });
      if (p.grant_type === 'refresh_token' && p.refresh_token !== validRefresh) return reply(400, { error: 'invalid_grant' });
      n++; validAccess = `A${n}`; validRefresh = `R${n}`;
      return reply(200, { access_token: validAccess, refresh_token: validRefresh, expires_in: 3600 });
    }
    if (o.method === 'delete') return reply(204, '');
    if (apiCode !== 200) return reply(apiCode, {});
    if (o.headers.Authorization !== `Bearer ${validAccess}`) return reply(401, {});
    if (url.includes('recovery')) return reply(200, { records: [{ sleep_id: 's1', cycle_id: 93845, score_state: 'SCORED', score: { recovery_score: 71, hrv_rmssd_milli: 62.4, resting_heart_rate: 51 } }] });
    if (url.includes('sleep')) return reply(200, { records: [{ id: 's1', start: '2027-06-15T21:00:00Z', end: '2027-06-16T04:30:00Z', timezone_offset: '+02:00', nap: false, score_state: 'SCORED', score: { sleep_performance_percentage: 84, stage_summary: { total_light_sleep_time_milli: 1e7, total_slow_wave_sleep_time_milli: 6e6, total_rem_sleep_time_milli: 8e6 }, sleep_needed: { baseline_milli: 27e6, need_from_sleep_debt_milli: 1e6, need_from_recent_strain_milli: 5e5, need_from_recent_nap_milli: -5e5 } } }] });
    if (url.includes('cycle')) return reply(200, { records: [{ id: 93845, start: '2027-06-15T21:00:00Z', timezone_offset: '+02:00', score_state: 'SCORED', score: { strain: 8.2 } }] });
    return reply(200, { records: [{ id: 'w1', start: '2027-06-15T16:00:00Z', end: '2027-06-15T16:35:00Z', timezone_offset: '+02:00', sport_name: 'running', score_state: 'SCORED', score: { strain: 10.1, average_heart_rate: 150, distance_meter: 6210, zone_durations: { zone_zero_milli: 60000, zone_one_milli: 120000, zone_two_milli: 600000, zone_three_milli: 900000, zone_four_milli: 360000, zone_five_milli: 60000 } } }] });
  };
  const env = vm.createContext({
    console, JSON, Date, encodeURIComponent,
    UrlFetchApp: { fetch: fetchOne, fetchAll: (list) => list.map((r) => fetchOne(r.url, r)) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => { locked++; return true; }, releaseLock: () => { locked--; } }) },
    Utilities: { getUuid: () => '12345678-1234-1234-1234-1234567890ab', computeDigest: () => [1], base64EncodeWebSafe: () => 'x', DigestAlgorithm: {}, formatDate: () => '2027-06-16' },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    HtmlService: { createHtmlOutput: (h) => ({ h, setTitle() { return this; }, addMetaTag() { return this; } }) },
  });
  vm.runInContext(readFileSync(new URL('../notion-bruecke/Code.gs', import.meta.url), 'utf8'), env);
  const post = (body) => JSON.parse(env.doPost({ postData: { contents: JSON.stringify({ token: 'g', ...body }) } }).t);

  ok(post({ action: 'whoop' }).connected === false, 'WHOOP-Skript: ohne Anmeldung „nicht verbunden“');
  ok(post({ action: 'whoop-connect', self: 'https://boese.example/exec' }).ok === false, 'WHOOP-Skript: fremde Rücksprungadresse abgelehnt');
  const c = post({ action: 'whoop-connect', self: SELF });
  const q = new URL(c.url).searchParams;
  ok(q.get('redirect_uri') === SELF && q.get('scope').includes('offline') && q.get('response_type') === 'code' && q.get('state').length >= 8, 'WHOOP-Skript: Anmeldeadresse vollständig');
  ok(!c.url.includes('geheim'), 'WHOOP-Skript: Secret steht nicht in der Adresse');
  ok(env.doGet({ parameter: { state: 'falsch', code: 'x' } }).h.includes('abgelaufen') && !props.WHOOP_TOKENS, 'WHOOP-Skript: unbekannter state abgelehnt');
  ok(env.doGet({ parameter: { state: q.get('state'), code: 'x' } }).h.includes('verbunden') && !!props.WHOOP_TOKENS, 'WHOOP-Skript: Anmeldung speichert Schlüssel');
  ok(env.doGet({ parameter: { state: q.get('state'), code: 'x' } }).h.includes('abgelaufen'), 'WHOOP-Skript: state gilt nur einmal');
  const raw = post({ action: 'whoop' });
  ok(raw.connected && raw.workouts[0].meter === 6210 && !JSON.stringify(raw).includes('A1'), 'WHOOP-Skript: liefert Werte, aber keinen Schlüssel');
  props.WHOOP_TOKENS = JSON.stringify({ ...JSON.parse(props.WHOOP_TOKENS), exp: 0 });
  ok(post({ action: 'whoop' }).connected && JSON.parse(props.WHOOP_TOKENS).refresh === 'R2', 'WHOOP-Skript: abgelaufener Schlüssel wird erneuert und gesichert');
  validAccess = 'anders';
  ok(post({ action: 'whoop' }).connected && JSON.parse(props.WHOOP_TOKENS).refresh === 'R3', 'WHOOP-Skript: abgelehnter Schlüssel wird einmal erneuert');
  const keep = props.WHOOP_TOKENS;
  props.WHOOP_TOKENS = JSON.stringify({ ...JSON.parse(keep), exp: 0 });
  tokenAnswer = reply(503, 'kaputt');
  ok(post({ action: 'whoop' }).ok === false && !!props.WHOOP_TOKENS, 'WHOOP-Skript: Störung bei WHOOP löscht die Verbindung nicht');
  tokenAnswer = reply(403, '<html>');
  ok(post({ action: 'whoop' }).ok === false && !!props.WHOOP_TOKENS, 'WHOOP-Skript: 403 einer Zwischenstation löscht die Verbindung nicht');
  tokenAnswer = reply(503, '');
  const off = post({ action: 'whoop-disconnect' });
  ok(off.ok && off.revoked === false && !props.WHOOP_TOKENS, 'WHOOP-Skript: Trennen klappt auch bei Störung');
  props.WHOOP_TOKENS = JSON.stringify({ ...JSON.parse(keep), exp: 0 });
  tokenAnswer = reply(400, { error: 'invalid_grant' });
  ok(post({ action: 'whoop' }).connected === false && !props.WHOOP_TOKENS, 'WHOOP-Skript: entzogener Zugriff → neu verbinden');
  tokenAnswer = null; props.WHOOP_TOKENS = keep; apiCode = 429;
  ok(/Pause/.test(post({ action: 'whoop' }).error), 'WHOOP-Skript: zu viele Anfragen verständlich gemeldet');
  apiCode = 200;
  ok(post({ action: 'whoop-disconnect' }).ok && !props.WHOOP_TOKENS && log.some(([u, o]) => u.endsWith('user/access') && o.method === 'delete'), 'WHOOP-Skript: Trennen entzieht den Zugriff');
  ok(locked === 0, 'WHOOP-Skript: Sperre immer wieder frei');
  ok(env.doGet({ parameter: {} }).t.includes('Ziele-App'), 'WHOOP-Skript: normaler Aufruf unverändert');

  // ---- Auswertung in der App ----
  const d = W.clean(raw);
  const T = '2027-06-16';
  const v = W.todayView(d, T, 9);
  ok(v.status === 'da' && v.recovery === 71 && v.sleep === 84 && v.asleep === 2.4e7 && v.strain === 8.2, 'WHOOP: Werte für heute');
  ok(v.need === 28e6 && v.deep === 14e6, 'WHOOP: Schlafbedarf und Tief-/REM-Schlaf');
  const wk = W.weekView(d, T);
  ok(wk.length === 7 && wk[6].day === T && wk[6].recovery === 71 && wk[6].asleep === 2.4e7 && wk[6].strain === 8.2 && wk[5].recovery === null && wk[5].strain === null, 'WHOOP: Wochenverlauf ordnet dem richtigen Tag zu');
  const late = W.clean({ ...raw, cycles: [{ id: 5, start: '2027-06-14T23:30:00Z', tz: '+02:00', state: 'SCORED', strain: 4 }], recoveries: [] });
  ok(W.weekView(late, T)[5].strain === 4, 'WHOOP: Tag ohne Erholung zählt trotz Einschlafen nach Mitternacht richtig');
  const z = W.zoneSums(d, '2027-06-10', T);
  ok(z.total === 2_040_000 && z.zones[1] === 600_000 && z.count === 1, 'WHOOP: Zeit je Zone ohne Zone 0');
  ok(W.zoneSums(d, '2027-06-16', T).total === 0, 'WHOOP: Zonen nur im Zeitraum');
  ok(W.averages(d, T).hrv === null && W.averages(null, T).rhr === null, 'WHOOP: Schnitt erst ab 5 Werten');
  const many = W.clean(demoWhoop());
  ok(many.full && Math.round(W.averages(many, T).hrv) === 53 && W.weekView(many, T).every((x) => x.recovery != null && x.strain != null), 'WHOOP: Schnitt und Woche mit Verlauf');
  const oldScript = W.clean({ ...raw, v: undefined, cycles: undefined, workouts: raw.workouts.map(({ zones, ...x }) => x) });
  ok(!oldScript.full && oldScript.workouts[0].zones === null && W.todayView(oldScript, T, 9).recovery === 71, 'WHOOP: altes Skript funktioniert weiter');
  ok(W.todayView(d, '2027-06-17', 7).status === 'wartet' && W.todayView(d, '2027-06-17', 7).strain === null, 'WHOOP: neuer Tag ohne Schlaf → wird berechnet, keine alten Werte');
  ok(W.todayView(d, '2027-06-17', 15).status === 'fehlt', 'WHOOP: nachmittags ohne Schlaf → nichts erfasst');
  const pend = W.clean({ ...raw, recoveries: [{ sleepId: 's1', state: 'PENDING_SCORE' }] });
  ok(W.todayView(pend, T, 8).status === 'wartet' && W.todayView(pend, T, 8).sleep === 84, 'WHOOP: Erholung noch offen, Schlaf schon da');
  const uns = W.clean({ ...raw, recoveries: [{ sleepId: 's1', state: 'UNSCORABLE' }], sleeps: [{ ...raw.sleeps[0], state: 'UNSCORABLE' }] });
  ok(W.todayView(uns, T, 8).status === 'fehlt', 'WHOOP: nicht messbar');
  ok(W.dayOf('2027-06-15T22:30:00Z', '+02:00') === '2027-06-15' && W.dayOf('2027-06-16T01:30:00Z', '+02:00') === T, 'WHOOP: Tageswechsel um 3 Uhr');
  ok(W.clean({ workouts: 'x', sleeps: [null, { id: '<b>' }], recoveries: null }).sleeps.length === 0, 'WHOOP: kaputte Antwort macht nichts kaputt');
  const opt = { from: '2027-06-10', to: T };
  ok(d.workouts[0].km === 6.21 && W.runSuggestions(d, [], opt).length === 1, 'WHOOP: Lauf wird vorgeschlagen');
  ok(W.runSuggestions(d, [{ day: '2027-06-15', amount: 6.21, run: 'w1' }], opt).length === 0, 'WHOOP: übernommener Lauf verschwindet');
  ok(W.runSuggestions(d, [{ day: '2027-06-15', amount: 6 }], opt).length === 0, 'WHOOP: von Hand eingetragener Lauf wird nicht doppelt vorgeschlagen');
  ok(W.runSuggestions(d, [{ day: '2027-06-15', amount: 3 }], opt).length === 1, 'WHOOP: zweiter Lauf am Tag bleibt Vorschlag');
  ok(W.runSuggestions(d, [], { ...opt, hidden: ['w1'] }).length === 0, 'WHOOP: ausgeblendeter Lauf bleibt weg');
  const two = { ...d, workouts: [{ ...d.workouts[0], id: 'w2', km: null, from: d.workouts[0].from + 4 * 36e5, to: d.workouts[0].to + 4 * 36e5 }, d.workouts[0]] };
  ok(W.runSuggestions(two, [{ day: '2027-06-15', amount: 6 }], opt).map((w) => w.id).join() === 'w2', 'WHOOP: Lauf mit Strecke wird zuerst zugeordnet');
  // automatisch übernehmen
  const no = () => false;
  const run = d.workouts[0];
  const auto = (list, entries = [], known = no) => W.autoRuns({ ...d, workouts: list }, entries, opt, known).map((w) => w.id).join();
  ok(auto([run]) === 'w1' && auto([{ ...run, km: null }]) === '' && auto([{ ...run, km: 0.3 }]) === '', 'WHOOP: Lauf mit Strecke wird automatisch übernommen, unklare nicht');
  ok(auto([run], [{ day: '2027-06-15', amount: 3 }]) === '' && auto([run], [], () => true) === '', 'WHOOP: nicht neben Einträgen von Hand und nicht nach dem Löschen');
  const twin = { ...run, id: 'w9', km: 6.3, from: run.from + 60_000 };
  ok(auto([run, twin]) === 'w1' && auto([run, twin], [{ day: '2027-06-15', amount: 6.21, run: 'w1' }]) === '' && auto([twin], [{ day: '2027-06-15', amount: 6.21, run: 'w1' }]) === '', 'WHOOP: derselbe Lauf über Strava zählt nicht doppelt');
  ok(auto([{ ...twin, km: 7.2 }], [{ day: '2027-06-15', amount: 6, run: 'w1' }]) === '', 'WHOOP: neue Kennung mit anderer Strecke wird nicht dazugezählt');
  ok(auto([twin, run], [], (id) => id === 'w1') === '', 'WHOOP: nach dem Löschen kommt auch die zweite Aufzeichnung nicht zurück');
  ok(W.runSuggestions({ ...d, workouts: [{ ...run, km: null, min: 1 }] }, [], opt).length === 0, 'WHOOP: Fehlstart wird nicht vorgeschlagen');
  const x = emptyState(); const y = emptyState();
  M.addRun(x, 'g', run); M.addRun(y, 'g', { ...run, km: 6.3 });
  ok(merge(x, y).state.collections.amountLog['run|w1'].amount === merge(y, x).state.collections.amountLog['run|w1'].amount && merge(x, y).conflicts.length === 0, 'WHOOP: zwei Geräte behalten denselben Wert');
  M.deleteAmount(y, 'run|w1');
  ok(merge(x, y).state.collections.amountLog['run|w1'].deleted && M.runKnown(y, 'w1') && validateState(y) === null, 'WHOOP: gelöschter Lauf kommt nicht zurück');
  M.skipRun(x, 'w7');
  ok(M.runKnown(x, 'w7') && M.amountEntries(x, 'g').length === 1 && validateState(x) === null, 'WHOOP: ausgeblendeter Lauf wird für alle Geräte gemerkt');
  // gleicher Lauf auf zwei Geräten übernommen → zählt einmal
  const a = emptyState(); const b = emptyState();
  M.addAmount(a, 'g', '2027-06-15', 6.21, 'w1'); M.addAmount(b, 'g', '2027-06-15', 6.21, 'w1');
  const m = merge(a, b, 0);
  ok(M.amountOnDay(m.state, 'g', '2027-06-15') === 6.21 && m.conflicts.length === 0 && validateState(m.state) === null, 'WHOOP: derselbe Lauf von zwei Geräten zählt einmal');
  // Abruf-Takt und überholte Antworten
  const realFetch = globalThis.fetch; const realNow = Date.now; let answer = { ok: true, connected: false }; let hold = null;
  globalThis.fetch = async () => { if (hold) await hold; return { json: async () => answer }; };
  try {
    await W.refresh(SELF, 'g');
    const t0 = realNow();
    Date.now = () => t0 + 20_000;
    ok(W.due(T, 9, true) && !W.due(T, 9), 'WHOOP: während der Anmeldung wird schnell nachgesehen');
    Date.now = () => t0 + 6 * 60_000;
    ok(W.due(T, 9), 'WHOOP: „nicht verbunden“ wird nach 5 Minuten neu geprüft');
    Date.now = realNow;
    answer = { ...raw, partial: true };
    await W.refresh(SELF, 'g');
    ok(/nicht alle/.test(W.cached().error) && !!W.cached().data, 'WHOOP: unvollständige Antwort wird gemeldet');
    let go; hold = new Promise((r) => { go = r; });
    const late = W.refresh(SELF, 'g'); W.clear(); go();
    ok(await late === null && W.cached().data === null, 'WHOOP: Antwort von vor dem Trennen wird verworfen');
  } finally { globalThis.fetch = realFetch; Date.now = realNow; W.clear(); }
  ok(W.sportName('strength_trainer') === 'Krafttraining' && W.sportName('kite boarding') === 'Kite boarding', 'WHOOP: Sportnamen');
}
