// Morning Brief: macht aus der kompakten Textfassung (Notion-Seite „Morning Brief (App)“)
// wieder die Optik des vollen Briefs – Wetterband, Tagesansicht, Postfach, Morgen.
// Erwartetes Format: siehe Obsidian „Morning Brief“ → „App-Fassung“ (Prompt-Punkt 8).
// Was sich nicht erkennen lässt, wird als normaler Text gezeigt.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SAFE_URL = /^https:\/\/[^\s"'<>]+$/;

// ---------- Fallback: Blöcke als einfacher Text ----------
function briefRich(r) {
  return r.map((s) => {
    let h = esc(s.x);
    if (s.b) h = `<b>${h}</b>`;
    if (s.i) h = `<i>${h}</i>`;
    if (s.u && SAFE_URL.test(s.u)) h = `<a href="${esc(s.u)}" target="_blank" rel="noopener noreferrer">${h}</a>`;
    return h;
  }).join('');
}
export function briefBody(blocks) {
  let h = '';
  let list = '';
  const close = () => { if (list) { h += `</${list}>`; list = ''; } };
  for (const b of blocks) {
    const tag = b.t === 'li' || b.t === 'todo' ? 'ul' : b.t === 'ol' ? 'ol' : '';
    if (tag !== list) { close(); if (tag) { h += `<${tag}>`; list = tag; } }
    const txt = briefRich(b.r);
    if (!txt.trim() && b.t !== 'hr') continue;
    if (b.t === 'h') h += `<h4>${txt}</h4>`;
    else if (b.t === 'hr') h += '<hr>';
    else if (b.t === 'quote') h += `<blockquote>${txt}</blockquote>`;
    else if (b.t === 'todo') h += `<li class="todo">${b.c ? '☑' : '☐'} ${txt}</li>`;
    else if (tag) h += `<li>${txt}</li>`;
    else if (txt) h += `<p>${txt}</p>`;
  }
  close();
  return h;
}

// ---------- Zerlegen ----------
const plain = (b) => b.r.map((s) => s.x).join('').replace(/\s+/g, ' ').trim();
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// Reihenfolge zählt: Postfach vor „heute“, „Morgen“ nur als eigenes Wort am Anfang (nicht „Morgens“, nicht „Guten Morgen“)
const SECTIONS = [
  ['postfach', /^(postfach|mails?|e-mails?)\b/i], ['zeitkonto', /^zeitkonto\b/i], ['wetter', /^wetter\b/i], ['nachrichten', /^(nachrichten|news)\b/i],
  ['morgen', /^(morgen\b(?!s)|ausblick)/i], ['tag', /^(dein tag|termine|heute\b|tagesplan)/i],
];
const CATS = { arbeit: 'arbeit', privat: 'privat', sport: 'sport', tr: 'tr', trading: 'tr', feiertag: 'feiertag' };
const CAT_LABEL = { arbeit: 'Arbeit', privat: 'Privat', sport: 'Sport', tr: 'TR', feiertag: 'Feiertag' };
const catOf = (x) => { const k = String(x).replace(/[()]/g, '').trim().toLowerCase(); return own(CATS, k) ? CATS[k] : ''; };

// Eintrag: Klartext plus Original-Blöcke (für Links/Formatierung)
const entry = (b, txt) => ({ txt, b, rich: b.r.some((s) => s.u || s.b || s.i) });
const onlyLink = (b, txt) => txt.length < 60 && b.r.length && b.r.every((s) => !s.x.trim() || (s.u && SAFE_URL.test(s.u)));

export function parseBrief(blocks) {
  const out = { link: '', headline: '', lede: [], sec: {}, other: [] };
  let cur = null;
  let inOther = false;
  for (const b of blocks || []) {
    if (!b || !Array.isArray(b.r)) continue;
    const txt = plain(b);
    // Gruppen der Nachrichten als eigene Zeile oder Überschrift: gelten für die Meldungen darunter
    if (cur && cur.key === 'nachrichten' && NEWS_GROUP.test(txt)) { cur.group = cap(NEWS_GROUP.exec(txt)[1]); continue; }
    if (b.t === 'h') {
      const m = txt.length <= 30 ? SECTIONS.find(([, re]) => re.test(txt)) : null;
      if (m && !out.sec[m[0]]) { cur = { key: m[0], title: txt, items: [], notes: [] }; out.sec[m[0]] = cur; inOther = false; }
      else if (!m && !cur && !inOther && !out.headline && !out.lede.length && /morning brief/i.test(txt)) { /* Seitentitel – weglassen */ }
      else { cur = null; inOther = true; out.other.push(b); } // unbekannt oder doppelt: als Text zeigen
      continue;
    }
    if (b.t === 'hr' || !txt) continue;
    if (onlyLink(b, txt) && !out.link && (!cur || cur.key !== 'nachrichten')) { out.link = b.r.find((s) => s.u).u; continue; }
    if (inOther) { out.other.push(b); continue; }
    if (!cur) {
      if (!out.headline && (b.r.every((s) => s.b || !s.x.trim()) || !out.lede.length)) out.headline = txt;
      else out.lede.push(txt);
      continue;
    }
    if (b.t === 'li' || b.t === 'ol' || b.t === 'todo') cur.items.push({ ...entry(b, txt), group: cur.group || '' }); else cur.notes.push(entry(b, txt));
  }
  // Nur ein langer Absatz ohne Fettdruck: das ist die Zusammenfassung, keine Überschrift.
  if (out.headline && !out.lede.length && out.headline.length > 140) { out.lede.push(out.headline); out.headline = ''; }
  return out;
}

const DASH = '[–—−‑‒-]';
const T = String.raw`(\d{1,2})(?:[:.](\d{2}))?\s*(?:Uhr)?`;
const RANGE = new RegExp(`^${T}\\s*(?:${DASH}|bis)\\s*${T}(?:\\s*(?:·|:|,|${DASH})\\s*|\\s+|$)`, 'i');
const SINGLE = new RegExp(`^(?:ab\\s+)?(\\d{1,2})[:.](\\d{2})\\s*(?:Uhr)?(?:\\s*(?:·|:|,|${DASH})\\s*|\\s+|$)`, 'i');
const ALLDAY = new RegExp(`^ganzt(?:ä|ae)gig(?:\\s*(?:·|:|,|${DASH})\\s*|\\s+|$)`, 'i');
const toMin = (h, m) => { const H = Number(h); const M = m == null ? 0 : Number(m); return H <= 24 && M < 60 && H * 60 + M <= 1440 ? H * 60 + M : null; };
const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// „09:30–11:00 · Long Run · optional · Sport“ → Termin; „frei …“ und Fließtext → null
export function parseEvent(s) {
  const str = String(s).trim();
  if (!str || /^frei\b/i.test(str)) return null;
  const ev = { allDay: false, open: false, start: null, end: null, title: '', extra: '', cat: '' };
  let m; let rest;
  const notes = [];
  if ((m = RANGE.exec(str))) {
    const a = toMin(m[1], m[2]); const z = toMin(m[3], m[4]);
    if (a == null || z == null || a >= 1440) return null;
    ev.start = a;
    if (z > a) ev.end = z; else { ev.end = 1440; notes.push(`bis ${hm(z)}`); } // über Mitternacht
    rest = str.slice(m[0].length);
  } else if ((m = SINGLE.exec(str))) {
    const a = toMin(m[1], m[2]);
    if (a == null || a >= 1440) return null;
    ev.start = a; ev.end = Math.min(a + 30, 1440); ev.open = true;
    rest = str.slice(m[0].length);
  } else if ((m = ALLDAY.exec(str))) {
    ev.allDay = true; rest = str.slice(m[0].length);
  } else return null;
  const parts = rest.split(/\s+·\s+/).map((p) => p.trim()).filter(Boolean);
  // Kategorie: bevorzugt das letzte Feld, sonst irgendein Feld
  for (let i = parts.length - 1; i >= 1 && !ev.cat; i--) if (catOf(parts[i])) { ev.cat = catOf(parts[i]); parts.splice(i, 1); }
  if (!parts.length) return null;
  let title = parts.shift();
  const pm = /\s*\(([^)]+)\)$/.exec(title);
  if (pm && catOf(pm[1])) { if (!ev.cat) ev.cat = catOf(pm[1]); title = title.slice(0, pm.index); }
  ev.title = title.trim();
  if (!ev.title) return null;
  ev.extra = [...parts, ...notes].join(' · ');
  return ev;
}

// „Morgens: 2–3° · Glätte, bis 40 % Niesel“ → { label, temp, desc }
const WX_LABEL = /^(früh|morgens?|vormittags?|mittags?|nachmittags?|abends?|nachts?)(?![a-zäöü])[:\s]*/i;
const TEMP = new RegExp(`(?:[-−]?\\d+(?:[,.]\\d)?\\s*(?:${DASH}|bis)\\s*)?[-−]?\\d+(?:[,.]\\d)?\\s*°\\s*C?`);
export function parseWeather(items) {
  // Jeder Punkt kann mehrere Tageszeiten enthalten („Morgens … · mittags …“); Teile ohne Tageszeit gehören zur vorigen.
  const parts = [];
  for (const it of items) {
    for (const seg of String(it).split(/\s+·\s+/)) {
      if (WX_LABEL.test(seg.trim()) || !parts.length) parts.push(seg.trim());
      else parts[parts.length - 1] += ` · ${seg.trim()}`;
    }
  }
  const out = [];
  for (const p of parts) {
    const m = WX_LABEL.exec(p);
    if (!m) return null;
    let rest = p.slice(m[0].length);
    const tm = TEMP.exec(rest);
    const temp = tm ? tm[0].replace(/\s*bis\s*/, '–').replace(/\s+/g, '').replace(/C$/, '') : '';
    if (tm) rest = rest.slice(0, tm.index) + rest.slice(tm.index + tm[0].length);
    const desc = rest.replace(/^[\s,·:;–-]+|[\s,·;]+$/g, '').replace(/\s*·\s*/g, ', ');
    out.push({ label: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), temp, desc });
  }
  return out.length ? out : null;
}
const wet = (d) => /(?<!kein(?:e[nr]?)?\s)(?<!ohne\s)(regen|niesel|schauer)/i.test(d);
function wxIcon(desc) {
  const d = desc.toLowerCase();
  if (/glätte|glatteis|frost|\beis\b|überfrier/.test(d)) return '🧊';
  if (/(?<!kein(?:e[nr]?)?\s)schnee/.test(d)) return '❄️';
  if (/(?<!kein(?:e[nr]?)?\s)gewitter/.test(d)) return '⛈️';
  if (wet(d)) return '🌧️';
  if (/nebel|dunst/.test(d)) return '🌫️';
  if (/sonnig|sonne|\bklar\b/.test(d)) return '☀️';
  if (/heiter|wolkig/.test(d)) return '⛅';
  return '☁️';
}

// „Deutschland · [Titel](Link) · Ein Satz. · Quelle, 19.12.“ → { group, title, url, text, src }
// Passt eine Zeile nicht in dieses Format (Text vor dem Titel, mehrere Links …), kommt raw: true zurück:
// Sie wird dann unzerlegt gezeigt, damit nichts verloren geht.
const NEWS_GROUP = /^(deutschland|welt|region)\s*:?$/i;
const NEWS_HEAD = /^(deutschland|welt|region)\s*(?::|·)\s*/i;
const cap = (s) => s[0].toUpperCase() + s.slice(1).toLowerCase();
export function parseNews(b) {
  const join = (list) => list.map((s) => s.x).join('').replace(/\s+/g, ' ');
  const linked = (s) => s.u && SAFE_URL.test(s.u) && s.x.trim();
  const all = join(b.r).trim();
  const m = NEWS_HEAD.exec(all);
  const out = { group: m ? cap(m[1]) : '', title: '', url: '', text: '', src: '', raw: false };
  const at = b.r.findIndex(linked);
  let rest;
  if (at >= 0) {
    out.url = b.r[at].u;
    let end = at; // ein Link kann auf mehrere Textstücke verteilt sein (z. B. teils fett)
    while (end + 1 < b.r.length && b.r[end + 1].u === out.url) end++;
    const before = join(b.r.slice(0, at)).trim();
    const after = join(b.r.slice(end + 1));
    if (before.replace(NEWS_HEAD, '') || b.r.slice(end + 1).some(linked) || (after.trim() && !/^\s*·/.test(after))) return { ...out, raw: true };
    out.title = join(b.r.slice(at, end + 1)).trim();
    rest = after;
  } else {
    const plainText = m ? all.slice(m[0].length) : all;
    const cut = plainText.search(/\s·\s/);
    out.title = cut < 0 ? plainText : plainText.slice(0, cut).trim();
    rest = cut < 0 ? '' : plainText.slice(cut);
  }
  const parts = ` ${rest} `.split(/\s·\s/).map((x) => x.trim()).filter(Boolean);
  if (parts.length > 1) out.src = parts.pop();
  out.text = parts.join(' · ');
  return out.title ? out : { ...out, raw: true };
}

// ---------- Darstellung ----------
const catCls = (c) => (c ? ` k-${c}` : '');
const catSr = (c) => (c ? `<span class="sr"> (${CAT_LABEL[c]})</span>` : '');
const chip = (c) => (c ? `<span class="b-chip k-${c}">${CAT_LABEL[c]}</span>` : '');
const when = (e) => (e.allDay ? 'ganztägig' : e.open ? `ab ${hm(e.start)}` : `${hm(e.start)} – ${hm(e.end)}`);
const entryHtml = (e) => (e.rich ? briefRich(e.b.r) : esc(e.txt));

function weatherHtml(list) {
  return `<div class="b-wetter" style="grid-template-columns:repeat(${Math.min(list.length, 4)},1fr)">${list.map((w) => `<div class="b-wx${wet(w.desc) ? ' nass' : ''}">
    <span class="b-wx-l">${esc(w.label)}</span><span class="b-wx-i" aria-hidden="true">${wxIcon(w.desc)}</span>
    <span class="b-wx-t">${esc(w.temp)}</span><span class="b-wx-d">${esc(w.desc)}</span></div>`).join('')}</div>`;
}

const HOUR = 40;
const MIN_VIS = 35; // so hoch (in Minuten) ist ein Block mindestens – zählt auch für Überschneidungen
function dayHtml(events) {
  const timed = events.filter((e) => !e.allDay).map((e) => ({ ...e, vEnd: Math.max(e.end, e.start + MIN_VIS) }))
    .sort((a, b) => a.start - b.start || b.vEnd - a.vEnd);
  const allDay = events.filter((e) => e.allDay);
  const h = allDay.length ? `<div class="b-ganz">${allDay.map((e) => `<div class="b-ev kurz${catCls(e.cat)}" title="${esc(e.title)}"><b>${esc(e.title)}</b><span class="b-wann">ganztägig${e.extra ? ` · ${esc(e.extra)}` : ''}</span>${catSr(e.cat)}</div>`).join('')}</div>` : '';
  if (!timed.length) return h;
  const first = Math.floor(timed[0].start / 60);
  let from = first <= 8 ? first : Math.min(8, first - 1);
  if (first > 10) from = first - 1;
  let to = Math.min(24, Math.ceil(Math.max(...timed.map((e) => e.vEnd)) / 60));
  if (to - from < 6) { to = Math.min(24, from + 6); from = Math.max(0, to - 6); }
  // Überschneidungen: zusammenhängende Gruppen bilden, innerhalb einer Gruppe Spalten verteilen
  let group = []; let groupEnd = -1;
  const flush = () => { const n = Math.max(...group.map((e) => e.col)) + 1; for (const e of group) e.cols = n; group = []; };
  const colEnds = [];
  for (const e of timed) {
    if (e.start >= groupEnd && group.length) { flush(); colEnds.length = 0; }
    let c = colEnds.findIndex((end) => end <= e.start);
    if (c < 0) { c = colEnds.length; colEnds.push(0); }
    colEnds[c] = e.vEnd; e.col = c;
    group.push(e); groupEnd = Math.max(groupEnd, e.vEnd);
  }
  if (group.length) flush();
  const y = (m) => ((m - from * 60) / 60) * HOUR;
  let grid = '';
  for (let hr = from; hr <= to; hr++) grid += `<div class="b-std" style="top:${y(hr * 60)}px"><span>${hm(hr * 60)}</span></div>`;
  let evs = '';
  // freie Lücken ab einer Stunde zwischen Terminen
  let busy = timed[0].end;
  for (const e of timed.slice(1)) {
    if (e.start - busy >= 60) evs += `<div class="b-frei" style="top:${y(busy) + 2}px;height:${y(e.start) - y(busy) - 4}px">${e.start - busy} min frei</div>`;
    busy = Math.max(busy, e.end);
  }
  for (const e of timed) {
    const height = Math.max(22, y(e.vEnd) - y(e.start) - 2);
    const short = height < 44;
    const w = 100 / e.cols;
    evs += `<div class="b-ev${short ? ' kurz' : ''}${catCls(e.cat)}" title="${esc(`${e.title} · ${when(e)}${e.extra ? ` · ${e.extra}` : ''}`)}" style="top:${y(e.start) + 1}px;height:${height}px;left:${w * e.col}%;width:calc(${w}% - ${e.cols > 1 ? 3 : 0}px)">
      <b>${esc(e.title)}</b><span class="b-wann">${when(e)}${e.extra ? ` · ${esc(e.extra)}` : ''}</span>${catSr(e.cat)}</div>`;
  }
  return `${h}<div class="b-tag"><div class="b-raster" style="height:${y(to * 60)}px">${grid}<div class="b-termine">${evs}</div></div></div>`;
}

function listHtml(items, notes = []) {
  if (!items.length && !notes.length) return '';
  return `<div class="b-liste">${items.map((e) => {
    const ok = /^keine\b/i.test(e.txt);
    const i = e.txt.indexOf(': ');
    const split = !ok && !e.rich && i > 0 && i < 50;
    return `<div class="b-item"><span class="b-punkt${ok ? ' ok' : ''}" aria-hidden="true"></span><div><div class="b-titel">${split ? esc(e.txt.slice(0, i)) : entryHtml(e)}</div>${split ? `<div class="b-notiz">${esc(e.txt.slice(i + 2))}</div>` : ''}</div></div>`;
  }).join('')}${notes.map((n) => `<div class="b-item"><span></span><div class="b-notiz">${entryHtml(n)}</div></div>`).join('')}</div>`;
}

function section(title, small, body) {
  if (!body) return '';
  return `<section class="b-abschnitt"><h3>${esc(title)}${small ? ` <small>${esc(small)}</small>` : ''}</h3>${body}</section>`;
}

// Nachrichten: nach Gruppen, per Tipp auf die Überschrift ein- und ausklappbar
function newsHtml(sec) {
  const list = sec.items.map((e) => { const n = parseNews(e.b); return { ...n, e, group: n.group || e.group }; });
  const groups = ['Deutschland', 'Welt', 'Region', ''].map((g) => [g, list.filter((n) => n.group === g)]).filter(([, l]) => l.length);
  const body = groups.map(([g, l]) => `${g || groups.length > 1 ? `<div class="b-gruppe">${g || 'Weitere'}</div>` : ''}<div class="b-liste">${l.map((n) => (n.raw ? `<div class="b-item"><div class="b-notiz">${entryHtml(n.e)}</div></div>` : `<div class="b-item"><div>
    <div class="b-titel">${n.url ? `<a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : esc(n.title)}</div>
    ${n.text ? `<div class="b-notiz">${esc(n.text)}</div>` : ''}${n.src ? `<div class="b-quelle">${esc(n.src)}</div>` : ''}</div></div>`)).join('')}</div>`).join('')
    + listHtml([], sec.notes);
  if (!body) return '';
  return `<details class="b-abschnitt b-news" open><summary><h3>Nachrichten${list.length ? ` <small>${list.length} ${list.length === 1 ? 'Meldung' : 'Meldungen'}</small>` : ''}</h3></summary>${body}</details>`;
}

// Termine aus Punkten UND Absätzen; was kein Termin ist, bleibt als Text
function splitEvents(sec) {
  const evs = []; const items = []; const notes = [];
  for (const e of sec.items) { const ev = parseEvent(e.txt); if (ev) evs.push(ev); else if (!/^frei\b/i.test(e.txt)) items.push(e); }
  for (const e of sec.notes) { const ev = parseEvent(e.txt); if (ev) evs.push(ev); else notes.push(e); }
  return { evs, items, notes };
}

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
// day: Tag des Briefs (YYYY-MM-DD); meta: Zeile „Erstellt heute um 06:18 Uhr“
export function briefView(blocks, day, meta = '') {
  const p = parseBrief(blocks);
  const s = p.sec;
  const date = new Date(`${day}T12:00:00`);
  let h = `<div class="b-kopf"><div class="b-datum">${esc(date.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(', ', ' · '))}</div>
    ${p.headline ? `<p class="b-satz">${esc(p.headline)}</p>` : ''}${p.lede.map((l) => `<p class="b-lede">${esc(l)}</p>`).join('')}</div>`;
  if (s.wetter) {
    const all = [...s.wetter.items, ...s.wetter.notes];
    const wx = parseWeather(s.wetter.items.length ? s.wetter.items.map((e) => e.txt) : s.wetter.notes.map((e) => e.txt));
    const restNotes = s.wetter.items.length ? s.wetter.notes : [];
    h += section('Wetter', '', wx ? weatherHtml(wx) + listHtml([], restNotes) : listHtml(all));
  }
  if (s.tag) {
    const { evs, items, notes } = splitEvents(s.tag);
    const n = evs.length;
    h += section('Dein Tag', n ? `${n} ${n === 1 ? 'Termin' : 'Termine'}` : '', (n ? dayHtml(evs) : '') + listHtml(items, notes));
  }
  if (s.postfach) h += section('Postfach', '', listHtml(s.postfach.items, s.postfach.notes));
  if (s.zeitkonto) {
    const rows = s.zeitkonto.items.map((e) => { const i = e.txt.indexOf(': '); return i > 0 ? [e.txt.slice(0, i), e.txt.slice(i + 2)] : [e.txt, '']; });
    const body = rows.length || s.zeitkonto.notes.length
      ? `<div class="b-zk">${rows.map(([a, b]) => `<span>${esc(a)}</span><span>${esc(b)}</span>`).join('')}${s.zeitkonto.notes.map((n) => `<p class="b-notiz">${entryHtml(n)}</p>`).join('')}</div>` : '';
    h += section('Zeitkonto', 'Wochenrückblick', body);
  }
  if (s.morgen) {
    const next = new Date(date.getTime() + 86400_000);
    const { evs, items, notes } = splitEvents(s.morgen);
    const rows = evs.map((e) => `<div class="b-titel">${esc(e.title)} · ${when(e)}${e.extra ? ` · ${esc(e.extra)}` : ''} ${chip(e.cat)}</div>`).join('')
      + items.map((e) => `<div class="b-titel">${entryHtml(e)}</div>`).join('');
    const body = rows || notes.length ? `<div class="b-morgen"><div class="b-tagnr">${WD[next.getDay()]}<strong>${next.getDate()}</strong></div>
      <div>${rows}${notes.map((n) => `<div class="b-notiz">${entryHtml(n)}</div>`).join('')}</div></div>` : '';
    h += section('Morgen', '', body);
  }
  if (s.nachrichten) h += newsHtml(s.nachrichten);
  if (p.other.length) h += `<div class="brief-text">${briefBody(p.other)}</div>`;
  if (!Object.keys(s).length && !p.headline && !p.lede.length && !p.other.length) h = `<div class="brief-text">${briefBody(blocks)}</div>`;
  const link = p.link ? `<a href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">Volle Version öffnen</a>` : '';
  h += `<p class="b-fuss">${esc(meta)}${meta && link ? ' · ' : ''}${link}</p>`;
  return `<div class="b-brief">${h}</div>`;
}
