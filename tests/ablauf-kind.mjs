// Startet die echte app.js in Node mit einem Mini-DOM und spielt einen Tipp auf die Benachrichtigung durch.
// Aufruf über ablauf.mjs: node ablauf-kind.mjs <fall>. Ausgabe: eine Zeile JSON.
const sc = process.argv[2];
const has = (w) => sc.split('-').includes(w);
const els = {}; const L = { doc: {}, win: {}, sw: {} };
const mk = (id) => ({
  id, innerHTML: '', textContent: '', style: { setProperty() {} }, dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, removeAttribute() {}, append() {}, open: false, scrollTop: 0, parentElement: null, hidden: true,
  addEventListener(t, f) { (this.l ||= {})[t] = f; }, showModal() { this.open = true; }, close() { this.open = false; setTimeout(() => this.l?.close?.({}), 0); },
});
const g = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
const add = (o) => (t, f) => { (o[t] ||= []).push(f); };
const store = new Map(); const jumps = []; const calls = [];
g('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) });
g('location', { origin: 'https://example.github.io', pathname: '/ziele-2027/', search: has('kalt') ? '?brief' : '', hash: '', assign: (u) => jumps.push(u), reload() {} });
g('history', { replaceState() { location.search = ''; location.hash = ''; } });
g('document', { getElementById: (i) => (els[i] ||= mk(i)), querySelector: () => null, querySelectorAll: () => [], addEventListener: add(L.doc), activeElement: null, visibilityState: 'visible', body: mk('body'), documentElement: mk('html'), createElement: mk });
g('window', globalThis); g('addEventListener', add(L.win)); g('matchMedia', () => ({ matches: true, addEventListener() {} })); g('requestAnimationFrame', (f) => setTimeout(f, 16)); g('scrollTo', () => {});
g('navigator', { onLine: !has('offline'), userAgent: 'iPhone', serviceWorker: { controller: null, register: async () => {}, addEventListener: add(L.sw), ready: new Promise(() => {}) } });
console.error = () => {};
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

const url = `https://script.google.com/macros/s/${'x'.repeat(30)}/exec`;
const brief = (daysAgo, text) => ({ edited: new Date(Date.now() - daysAgo * 864e5).toISOString(), blocks: [{ t: 'p', c: false, r: [{ x: text, b: false, i: false, u: '' }] }] });
const set = (k, v) => store.set(`ziele2027:${k}`, JSON.stringify(v));
const remote = { schema: 3, collections: { areas: { a: { id: 'a', name: 'X', updatedAt: 1, deleted: false } }, settings: { main: { id: 'main', notionUrl: url, updatedAt: 1, deleted: false } } }, meta: {} };
const old = () => set('notion', { tasks: [], doneDays: {}, brief: brief(1, 'GESTERN'), at: Date.now() - 864e5 });
if (has('kalender')) {
  Object.assign(remote.collections.settings.main, { probelauf: true, probeSince: '2026-12-01', whoopOn: true, ...(has('neu') ? {} : { calOn: true, calSince: '2026-12-01' }) });
  remote.collections.goals = { g: { id: 'g', areaId: 'a', title: 'Training', kind: 'training', status: 'aktiv', quarters: [], updatedAt: 1, deleted: false }, ...(has('lauf') ? { l: { id: 'l', areaId: 'a', title: 'Laufen', kind: 'menge', unit: 'km', target: 100, status: 'aktiv', quarters: [], updatedAt: 1, deleted: false } } : {}) };
}
const noon = new Date(Date.now() - 3 * 36e5); noon.setHours(12, 0, 0, 0);
const termin = (n, t, h) => ({ i: String(n).padStart(16, '0'), t, s: noon.getTime(), e: noon.getTime() + h * 36e5, o: false, h: false });
if (has('veraltet')) { // gestern stand hier noch ein anderes Training
  const day = `${noon.getFullYear()}-${String(noon.getMonth() + 1).padStart(2, '0')}-${String(noon.getDate()).padStart(2, '0')}`;
  set('training', { events: [{ id: '1'.padStart(16, '0'), label: 'Gym', from: noon.getTime(), to: noon.getTime() + 36e5, optional: false, ball: false, day }], at: Date.now() - 36e5, triedAt: Date.now() - 36e5, error: '' });
}
set('state', remote); set('account', { email: 'a@b.de' }); old();
let today = false; let uploads = 0;
g('fetch', async (u, o = {}) => {
  u = String(u);
  const j = (b, s = 200) => ({ ok: s < 300, status: s, json: async () => b, text: async () => '' });
  if (u.includes('drive/v3/files?')) return has('drive500') ? j({}, 500) : has('drive401') ? j({}, 401) : j({ files: [{ id: 'f' }] });
  if (u.includes('upload')) { uploads++; remote.collections = JSON.parse(o.body.match(/\{"schema"[\s\S]*\}/)?.[0] || o.body).collections; }
  if (u.includes('alt=media')) return j(structuredClone(remote));
  if (u.startsWith(url)) {
    const a = JSON.parse(o.body).action; calls.push(a);
    if (a === 'training') { if (has('altesskript')) return j({ ok: false, error: 'Unbekannte Aktion' }); await sleep(150); return j({ ok: true, events: [termin(2, 'Handball', 2)] }); }
    if (a === 'whoop') return j({ ok: true, v: 2, connected: true, recoveries: [], sleeps: [], cycles: [], cycle: null, workouts: [{ id: 'w', start: noon.toISOString(), end: new Date(noon.getTime() + 2 * 36e5).toISOString(), sport: 'handball', state: 'SCORED', strain: 10 }, ...(has('lauf') ? [{ id: 'lauf1', start: new Date(noon.getTime() - 3 * 36e5).toISOString(), end: new Date(noon.getTime() - 2 * 36e5).toISOString(), sport: 'running', state: 'SCORED', meter: 8000 }] : [])] });
    if (has('notionfehler') && today) return j({ ok: false, error: 'Störung' });
    return j(a === 'list' ? { ok: true, tasks: [], doneDays: {}, brief: today ? brief(0, 'HEUTE') : brief(1, 'GESTERN') } : { ok: true });
  }
  return j({});
});
const click = (a) => { const el = { dataset: { a }, closest: (s) => (s === '[data-a]' ? el : null) }; L.doc.click.forEach((f) => f({ target: el, preventDefault() {} })); };
const tap = () => L.sw.message.forEach((f) => f({ data: { typ: 'brief' } }));
const visible = () => L.doc.visibilitychange.forEach((f) => f());
const token = () => set('token', { accessToken: 't', expiresAt: Date.now() + 3e6 });
const look = () => {
  const t = els.dlgInhalt?.innerHTML || '';
  return { offen: !!els.dlg?.open, inhalt: /HEUTE/.test(t) ? 'heute' : /GESTERN/.test(t) ? 'gestern' : 'anderes', fehler: /konnte nicht geladen/.test(t), wunsch: JSON.parse(store.get('ziele2027:briefWunsch') || '0') > 0, spruenge: jumps.length, toast: els.toast?.textContent || '' };
};

if (has('kalt')) { today = true; if (has('gueltig')) token(); if (has('gescheitert')) set('silentFailed', true); } else token();
await import('../app.js');
await sleep(120);
const out = [];
if (has('kalender')) {
  await sleep(5200); // auch spätere Läufe abwarten: es darf sich nichts aufschaukeln
  const c = JSON.parse(store.get('ziele2027:state')).collections;
  out.push({ km: Object.values(c.amountLog || {}).map((l) => l.amount), haken: Object.values(c.trainingLog || {}).map((l) => l.label), an: c.settings.main.calOn === true, laden: calls.filter((x) => x === 'training').length, schreiben: uploads });
} else if (has('kalt')) { await sleep(700); out.push(look()); } else {
  if (has('briefoffen')) click('brief');
  if (has('einstellungen')) click('settings');
  await sleep(60);
  today = true; old(); calls.length = 0;
  if (!has('gueltig')) store.delete('ziele2027:token');
  store.delete('ziele2027:silentTriedAt'); // über Nacht
  if (has('zuerst')) { tap(); visible(); } else { visible(); await sleep(has('spaet') ? 350 : 5); tap(); }
  await sleep(700); out.push(look());
  if (has('einstellungen')) { els.dlg.close(); await sleep(400); out.push(look()); }
}
process.stdout.write(`${JSON.stringify(out)}\n`);
process.exit(0);
