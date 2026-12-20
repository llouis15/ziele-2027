// Darstellung: erzeugt HTML für Kopf, Reiter und Dialoge. Alle Nutzertexte laufen durch esc().

import { briefBody, briefView } from './brief.js';
import { averages, isRun, runSuggestions, sportName, todayView, weekView, zoneSums } from './whoop.js';
import * as D from './dates.js';
import * as M from './model.js';
import * as S from './stats.js';
import { fmt as fmtTimer, remaining } from './timer.js';

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const pct = (p) => `${Math.round(p)} %`;
const bar = (p) => `<div class="balken" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, p || 0))}%"></i></div>`;

// ---------- Kopf ----------
// Großer Ring (WHOOP): Anteil 0–1, Farbe als Variablenname aus styles.css. count: Zahl zählt beim Öffnen hoch (app.js)
function ring({ frac, color, text, count = null, rest = '', name, sub = '' }) {
  const f = Math.max(0, Math.min(1, frac || 0));
  return `<div><svg class="ring" width="80" height="80" viewBox="0 0 80 80" role="img" aria-label="${esc(name)}: ${esc(text)}">
    <circle class="bahn" cx="40" cy="40" r="33" fill="none" stroke-width="8"/>
    ${f > 0 ? `<circle class="wert" cx="40" cy="40" r="33" fill="none" stroke="var(--${color})" stroke-width="8" stroke-linecap="round" pathLength="100" stroke-dasharray="${(f * 100).toFixed(1)} 100" transform="rotate(-90 40 40)"/>` : ''}
    <text x="40" y="40" dy=".35em" text-anchor="middle" font-size="${text.length > 5 ? 13 : 17}" font-weight="700"${count == null ? '' : ` data-zahl="${count}" data-rest="${esc(rest)}"`}>${esc(text)}</text>
  </svg><div class="ring-name"><span aria-hidden="true">${esc(name)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div></div>`;
}
const GEAR = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" aria-hidden="true">
  <circle cx="12" cy="12" r="8.4" stroke-width="3.2" stroke-dasharray="2.65 2.63"/><circle cx="12" cy="12" r="6" stroke-width="2.2"/><circle cx="12" cy="12" r="2.1" stroke-width="2"/></svg>`;

export function backupDue(ctx) {
  const set = M.settings(ctx.state);
  return ctx.hasData && !ctx.testMode && Date.now() - (set.lastExportAt || 0) > 30 * 86_400_000;
}

export function header(ctx) {
  const { t, tab, sync, day } = ctx;
  const due = backupDue(ctx);
  const pill = `<div class="kopf-knoepfe"><button type="button" class="pill ${sync.kind}" data-a="sync-now" aria-label="Sync-Status: ${esc(sync.text)}. Antippen synchronisiert jetzt"><span>${esc(sync.text)}</span></button>
    <button type="button" class="zahnrad" data-a="settings" aria-label="Einstellungen${due ? ' – Backup fällig' : ''}">${GEAR}${due ? '<span class="zahnrad-punkt" aria-hidden="true"></span>' : ''}</button></div>`;
  if (tab !== 'dashboard') {
    const titles = { fokus: 'Bereiche', sport: 'Sport', bingo: 'Ziele-Bingo', roadmap: 'Roadmap' };
    return `<div class="kopf-innen"><div class="kopf-zeile"><div><h1 class="kopf-titel">${titles[tab]}</h1><div class="wort">2027 · DISZIPLIN</div></div>${pill}</div></div>`;
  }
  // Reiter „Heute“: Pfeile blättern durch die Tage, das Datum darunter öffnet den Morning Brief
  const ago = D.diffDays(day, t);
  const label = ago ? `${D.fmtDay(day, { weekday: 'long' })} · ${ago === 1 ? 'gestern' : `vor ${ago} Tagen`}` : D.fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' });
  const title = `<h1 class="kopf-titel">${ago ? esc(D.fmtDay(day, { day: 'numeric', month: 'short' })) : 'Heute'}</h1>`;
  const arrow = (step, name, off) => `<button type="button" class="tag-pfeil" data-a="day-step" data-step="${step}" aria-label="${name}, gezeigt: ${esc(D.fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }))}" ${off ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${step < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}"/></svg></button>`;
  return `<div class="kopf-innen">
    <div class="kopf-zeile">${ctx.hasData ? `<div class="tag-wahl">${arrow(-1, 'Einen Tag zurück', day <= D.yearStart())}${title}${arrow(1, 'Einen Tag vor', !ago)}</div>` : title}${pill}</div>
    <div class="kopf-datum">${!ago && briefInfo(ctx)
      ? `<button type="button" class="datum-knopf" data-a="brief" aria-haspopup="dialog" aria-label="${esc(label)} – Morning Brief öffnen">${esc(label)} <span class="brief-punkt" aria-hidden="true">☀</span></button>`
      : `<span class="leise">${esc(label)}</span>`}
      ${ago ? '<button type="button" class="link klein" data-a="day-today">Zurück zu heute</button>' : ''}</div>
  </div>`;
}

// ---------- Dashboard ----------
function banners(ctx) {
  const { state, t, testMode, conflicts, hasData } = ctx;
  let h = '';
  if (ctx.demo) {
    h += `<div class="hinweis demo"><b>Demo mit Beispieldaten</b> · Die Person und alle Ziele sind erfunden. Heute ist hier der ${esc(D.fmtDay(t, { day: 'numeric', month: 'long', year: 'numeric' }))}. Änderungen verschwinden beim Neuladen.
      <div class="knopfreihe"><button type="button" class="knopf klein" data-a="demo-exit">Demo beenden</button></div></div>`;
  } else if (testMode) {
    h += `<div class="hinweis warn"><b>Testmodus</b> · simuliertes Datum ${esc(D.fmtDay(t, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}. Getrennter Speicher, kein Sync mit Drive.</div>`;
  }
  const q = M.dueReview(state, t);
  if (q && hasData) {
    h += `<div class="hinweis"><b>Quartals-Check ${q}</b> ist fällig: Pro Ziel entscheidest du, ob du es behältst, kleiner machst oder loslässt.
      <div class="knopfreihe"><button type="button" class="knopf haupt klein" data-a="review" data-q="${q}">Quartals-Check starten</button></div></div>`;
  }
  if (conflicts.length) {
    h += `<div class="hinweis warn">${conflicts.length === 1 ? 'Ein Eintrag wurde' : `${conflicts.length} Einträge wurden`} auf zwei Geräten unterschiedlich geändert. Behalten wurde jeweils die neuere Version.
      <div class="knopfreihe"><button type="button" class="knopf klein" data-a="settings">Ansehen</button></div></div>`;
  }
  return h;
}

function onboarding() {
  return `<div class="karte">
    <h2>Willkommen</h2>
    <p class="leise" style="margin:8px 0 12px">Importier deine Startdatei mit Bereichen, Zielen, Teilschritten und Bingo-Feldern. Danach ist alles auf beiden Geräten da.</p>
    <div class="knopfreihe">
      <button type="button" class="knopf haupt" data-a="import">Startdatei importieren</button>
      <button type="button" class="knopf" data-a="area-add">Leer beginnen</button>
    </div>
  </div>`;
}

// Symbol je Kachel nach Stichwort im Namen, sonst ein Haken
const ICONS = [
  [/lauf|jogg|\brun\b/i, '<circle cx="14.5" cy="4.5" r="1.8"/><path d="M5 11.5l3.5-3 4 1 2.5 3.5h3.5"/><path d="M12.5 9.5l-2 5 3.5 2.5v4.5"/><path d="M9.5 15.5l-1.5 3H4.5"/>'],
  [/handball|fu(ß|ss)ball|basketball|volleyball|tennis/i, '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3.5 3 3.5 14 0 17M12 3.5c-3.5 3-3.5 14 0 17"/>'],
  [/gym|kraft|push|pull|beine|oberk|unterk|training/i, '<path d="M7 7.5v9M4 9.5v5M17 7.5v9M20 9.5v5M7 12h10"/>'],
  [/\brad|fahrrad|bike/i, '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3.5 7H6M14.5 6H17"/>'],
  [/schwimm|wasser|trink/i, '<path d="M12 3.5c3.5 4.5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 2.5-6.5 6-11z"/>'],
  [/les|buch|bücher/i, '<path d="M12 6.5c-2-1.5-5-2-8.5-2v13.5c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2V4.5c-3.5 0-6.5.5-8.5 2zM12 6.5V20"/>'],
  [/tagebuch|journal|schreib|notiz/i, '<path d="M5 19.5l1-4L16.5 5a2 2 0 0 1 3 3L9 18.5z"/><path d="M14.5 7l3 3"/>'],
  [/trad|börse|chart/i, '<path d="M4 18l5-6 4 3 7-9M15.5 6H20v4.5"/>'],
  [/schlaf|abend|bett/i, '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>'],
  [/medit|atem|ruhe|dehn|stretch|mobil/i, '<circle cx="12" cy="6" r="2.3"/><path d="M4.5 18.5c2.5-.5 4.5-1.5 5.5-3v-4h4v4c1 1.5 3 2.5 5.5 3M7.5 20.5h9"/>'],
  [/routine|morgen/i, '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>'],
  [/uni|lern|studi/i, '<path d="M12 5l9.5 4.5L12 14 2.5 9.5zM6.5 11.5V16c2 2 9 2 11 0v-4.5"/>'],
];
const ICON_GYM = ICONS[2][1];
const ICON_STD = '<path d="M5 12.5l4.5 4.5L19 7.5"/>';
function icon(label, std = ICON_STD) {
  // „Tagebuch“ enthält „buch“: das genauere Stichwort zuerst
  const hit = /tagebuch/i.test(label) ? ICONS[6] : ICONS.find(([re]) => re.test(label));
  return `<svg class="k-icon strich" viewBox="0 0 24 24" aria-hidden="true">${hit ? hit[1] : std}</svg>`;
}

const clock = (ms) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

function tiles(ctx, day) {
  const { state } = ctx;
  let h = '';
  for (const g of M.habitGoals(state)) {
    const done = M.habitDone(state, g.id, day);
    const subs = M.habitSubs(g);
    const need = M.habitMinutes(g);
    const min = need ? M.minutesOnDay(state, g.id, day) : 0;
    const win = need ? 'minutes-open' : M.hasHabitDialog(g) ? 'habit-open' : '';
    const part = subs.filter((s) => M.subDone(state, g, day, s.id)).length;
    h += `<button type="button" class="kachel ${done ? 'erledigt' : ''}" data-a="${win || 'habit'}" data-id="${g.id}" data-day="${day}" ${win ? 'aria-haspopup="dialog"' : `aria-pressed="${done}"`}>
      ${icon(g.habitLabel || g.title)}
      <span><span class="k-titel">${esc(g.habitLabel || g.title)}</span>
      <span class="k-sub">${min ? `${min}${done ? '' : ` von ${need}`} Min. · + mehr` : done ? 'erledigt' : need ? '+ Minuten eintragen' : part ? `${part} von ${subs.length}` : 'offen'}</span></span>
      <span class="k-haken" aria-hidden="true">${done ? '✓' : need ? '+' : ''}</span></button>`;
  }
  for (const g of M.amountGoals(state)) {
    const n = M.amountOnDay(state, g.id, day);
    h += `<button type="button" class="kachel ${n ? 'erledigt' : ''}" data-a="amount-add" data-id="${esc(g.id)}" data-day="${day}">
      ${icon(g.habitLabel || g.title)}
      <span><span class="k-titel">${esc(g.habitLabel || 'Menge')}</span>
      <span class="k-sub">${n ? `${esc(S.fmtAmount(n))} ${esc(g.unit || '')} · + mehr` : `+ ${esc(g.unit || 'Menge')} eintragen`}</span></span>
      <span class="k-haken" aria-hidden="true">${n ? '✓' : '+'}</span></button>`;
  }
  const trainingGoal = M.goals(state).find((g) => g.kind === 'training');
  const sessions = M.sessionsForDay(state, day);
  sessions.forEach((s, i) => {
    h += `<div class="kachel-wrap ${s.done ? 'erledigt' : ''}">
      <button type="button" class="kachel ${s.done ? 'erledigt' : ''}" data-a="session" data-day="${day}" data-i="${i}" aria-pressed="${s.done}">
        ${icon(s.ball ? 'Handball' : s.run ? 'Lauf' : s.label, ICON_GYM)}
        <span><span class="k-titel">${esc(s.label)}</span>
        <span class="k-sub">${s.auto && s.done ? 'von WHOOP erkannt' : `${s.optional ? 'optional' : 'Training'}${s.from ? ` · ${clock(s.from)}` : ''}${s.movedFrom ? ' · verschoben' : ''}`}</span></span>
        <span class="k-haken" aria-hidden="true">${s.done ? '✓' : ''}</span></button>
      <button type="button" class="kachel-mehr" data-a="session-menu" data-day="${day}" data-i="${i}" aria-label="Optionen für ${esc(s.label)}">⋯</button>
    </div>`;
  });
  if (trainingGoal && !M.calendarStart(state) && !M.trainingPlan(state, { all: true }).length) {
    h += `<button type="button" class="kachel leer" data-a="plan-open" data-id="${trainingGoal.id}">+ Trainingsplan anlegen</button>`;
  }
  return h || '<p class="leise">Keine Gewohnheiten angelegt.</p>';
}

// Gestrichene Trainings eines früheren Tages (die der letzten Tage stehen auch im Reiter Sport)
function struckCard(ctx, day) {
  const rows = M.struckSessions(ctx.state, day).map((l) => `<li class="entfallen"><span class="schritt-text">${esc(l.label)}<small>Training gestrichen</small></span><button type="button" class="link klein" data-a="session-restore" data-id="${esc(l.id)}">zurückholen</button></li>`).join('');
  return rows ? `<div class="karte" style="margin-top:10px"><ul class="schritt-liste">${rows}</ul></div>` : '';
}

function nextStepCard(ctx) {
  const { state, t, badDay } = ctx;
  const label = `Nächster Schritt${badDay ? ' · wenig Energie' : ''}`;
  if (!ctx.stepOpen) {
    return `<button type="button" class="schritt-balken" data-a="step-card" aria-expanded="false"><span>${label}</span><span aria-hidden="true">▸</span></button>`;
  }
  const s = M.nextStep(state, { small: badDay, t });
  const g = s ? M.getGoal(state, s.goalId) : null;
  return `<div class="schritt-karte">
    <div class="s-kopf">
      <button type="button" class="s-label s-zu" data-a="step-card" aria-expanded="true">${label} <span aria-hidden="true">▾</span></button>
      <button type="button" class="s-energie" data-a="toggle-badday">${badDay ? 'Normaler Tag' : 'Wenig Energie?'}</button>
    </div>
    ${s ? `<div class="s-text">${esc(s.text)}</div>
    <div class="s-ziel">${esc(g ? g.title : '')}${s.size === 'gross' ? ' · Arbeitsblock' : ''}${badDay ? ' · ein kleiner Schritt reicht heute' : ''}</div>
    <div class="knopfreihe">
      <button type="button" class="knopf haupt" data-a="step-done" data-id="${esc(s.id)}">Erledigt</button>
      <button type="button" class="knopf" data-a="step-skip" data-id="${esc(s.id)}">Überspringen</button>
      <button type="button" class="knopf" data-a="step-timer" data-id="${esc(s.id)}">Timer</button>
    </div>` : `<div class="s-text">Keine offenen Teilschritte</div>
    <div class="s-ziel">Neue Schritte legst du im Reiter Bereiche an.</div>`}
  </div>`;
}

function checkRow(state, g, period) {
  const c = M.getCheck(state, g.id, period);
  const v = c ? c.value : null;
  const label = period.includes('-W') ? D.fmtWeek(period) : D.fmtMonth(period);
  return `<div class="check-zeile">
    <div class="check-text">${esc(g.question || g.title)}<small>${esc(label)} · ${esc(g.title)}</small></div>
    <div class="jn">
      <button type="button" class="${v === 'ja' ? 'an-ja' : ''}" data-a="check" data-id="${g.id}" data-p="${period}" data-v="ja" aria-pressed="${v === 'ja'}">Ja</button>
      <button type="button" class="${v === 'nein' ? 'an-nein' : ''}" data-a="check" data-id="${g.id}" data-p="${period}" data-v="nein" aria-pressed="${v === 'nein'}">Nein</button>
    </div></div>`;
}

function dueChecksCard(ctx) {
  const due = M.dueChecks(ctx.state, ctx.t);
  if (!due.length) return '';
  // Pro Ziel nur den neuesten offenen Zeitraum zeigen; ältere werden im Ziel nachgetragen.
  const byGoal = new Map();
  for (const d of due) {
    if (!byGoal.has(d.goal.id)) byGoal.set(d.goal.id, []);
    byGoal.get(d.goal.id).push(d);
  }
  let h = '';
  for (const list of byGoal.values()) {
    const latest = list[list.length - 1];
    h += checkRow(ctx.state, latest.goal, latest.period);
    if (list.length > 1) {
      h += `<p class="klein" style="margin:-4px 0 6px"><button type="button" class="link" data-a="goal" data-id="${latest.goal.id}">+ ${list.length - 1} ${list.length - 1 === 1 ? 'früherer' : 'frühere'} offen – nachtragen</button></p>`;
    }
  }
  return `<section class="karte" aria-label="Checks"><h3 style="margin-bottom:4px">Checks</h3>${h}</section>`;
}

function stepItem(s) {
  return `<li><button type="button" class="haken" data-a="step-toggle" data-id="${esc(s.id)}" aria-label="${esc(s.text)} abhaken"></button>
    <span class="schritt-text">${esc(s.text)}${s.size === 'gross' ? ' <span class="tag">Arbeitsblock</span>' : s.size === 'klein' ? ' <span class="tag grau">klein</span>' : ''}</span>
    <button type="button" class="icon-knopf" data-a="timer-step" data-id="${esc(s.id)}" aria-label="Timer für diesen Schritt">◷</button></li>`;
}

// Bereiche mit Zielen; ein Tipp auf ein Ziel klappt seine offenen Teilschritte auf
function areasSection(ctx) {
  const { state, t } = ctx;
  const cache = {};
  const open = new Set(ctx.openGoals || []);
  let h = `<div class="abschnitt"><h2>Bereiche <small class="leise">· ${S.stepsDoneCount(state)} ${S.stepsDoneCount(state) === 1 ? 'Teilschritt' : 'Teilschritte'} erledigt</small></h2><button type="button" class="link" data-a="area-add">+ Bereich</button></div>`;
  for (const a of M.areas(state)) {
    const ap = S.areaProgress(state, a.id, t, cache);
    const gs = M.goalsOfArea(state, a.id);
    h += `<section class="karte" aria-label="${esc(a.name)}">
      <div class="bereich-kopf"><h3>${esc(a.name)}</h3>
        <div style="display:flex;gap:10px;align-items:center"><span class="bereich-pct">${ap == null ? '–' : pct(ap)}</span>
        <button type="button" class="icon-knopf" data-a="area-edit" data-id="${a.id}" aria-label="Bereich ${esc(a.name)} bearbeiten">✎</button></div></div>`;
    if (!gs.length) h += `<p class="leise">Noch keine Ziele. <button type="button" class="link" data-a="goal-add" data-area="${a.id}">Ziel hinzufügen</button></p>`;
    for (const g of gs) {
      const p = S.goalProgress(state, g, t, cache);
      const steps = M.stepsOfGoal(state, g.id);
      const isOpen = open.has(g.id);
      const tags = (g.placeholder ? '<span class="tag grau">Platzhalter</span>' : '') +
        (g.kind === 'meilenstein' && g.done ? '<span class="tag">erreicht</span>' : '');
      h += `<div class="ziel-block${isOpen ? ' offen' : ''}"><button type="button" class="ziel-zeile" data-a="goal-steps" data-id="${esc(g.id)}" aria-expanded="${isOpen}">
        <div class="ziel-oben"><span class="ziel-titel"><span class="pfeil" aria-hidden="true">${isOpen ? '▾' : '▸'}</span> ${esc(g.title)}${tags}</span><span class="ziel-pct">${p.pct == null ? '' : pct(p.pct)}</span></div>
        <div class="ziel-info">${esc(p.text)}${steps.length ? ` · ${steps.length} ${steps.length === 1 ? 'Schritt' : 'Schritte'} offen` : ''}</div>${p.pct == null ? '' : bar(p.pct)}</button>`;
      if (isOpen) {
        h += `<div class="ziel-schritte">
          ${steps.length ? `<ul class="schritt-liste">${steps.map(stepItem).join('')}</ul>` : '<p class="leise klein">Keine offenen Teilschritte.</p>'}
          <form class="formular schritt-neu" data-form="step-add"><input type="hidden" name="goal" value="${esc(g.id)}"><input type="hidden" name="size" value="mittel">
            <div style="display:flex;gap:8px"><input class="eingabe" name="text" required maxlength="200" placeholder="Neuer Teilschritt" aria-label="Neuer Teilschritt für ${esc(g.title)}" style="flex:1;min-width:0">
            <button type="submit" class="knopf">+</button></div></form>
          <button type="button" class="link klein" data-a="goal" data-id="${esc(g.id)}">Ziel bearbeiten</button>
        </div>`;
      }
      h += '</div>';
    }
    h += `</section>`;
  }
  return h;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

function heatmap(ctx) {
  const { state, t } = ctx;
  const counts = S.dayCounts(state);
  let months = '';
  D.yearMonths().forEach((m) => {
    const mi = Number(m.slice(5, 7)) - 1;
    const probeMonth = `${m}-01` < D.START;
    const first = `${m}-01`;
    let cells = '<span class="wt">M</span><span class="wt">D</span><span class="wt">M</span><span class="wt">D</span><span class="wt">F</span><span class="wt">S</span><span class="wt">S</span>';
    for (let i = 1; i < D.weekday(first); i++) cells += '<span></span>';
    for (let d = first; d <= D.lastDayOfMonth(m); d = D.addDays(d, 1)) {
      const n = counts.get(d) || 0;
      const lvl = S.heatLevel(n);
      const future = d > t;
      cells += `<button type="button" class="hm s${lvl}${future ? ' zukunft' : ''}${d === t ? ' heute' : ''}" data-a="heat-day" data-day="${d}" aria-label="${esc(D.fmtDay(d))}: ${n} erledigt"></button>`;
    }
    months += `<div class="monat${probeMonth ? ' probe' : ''}"><div class="monat-name">${MONTH_SHORT[mi]}${probeMonth ? ` ${m.slice(2, 4)} · Probe` : ''}</div><div class="monat-grid">${cells}</div></div>`;
  });
  const act = S.activeDays(state);
  const st = S.streak(state, t);
  return `<div class="abschnitt"><h2>2027 im Kalender</h2><span class="leise klein" title="Serie mit Joker: ein verpasster Tag pro Woche unterbricht sie nicht">Serie ${st.current} · längste ${st.longest}</span></div>
    <div class="karte"><div class="heatmap" role="group" aria-label="${act.size} aktive Tage von ${D.yearDays().length}">${months}</div>
    <div class="legende-heat"><span>weniger</span>${[0, 1, 2, 3, 4, 5].map((l) => `<span class="hm s${l}" aria-hidden="true"></span>`).join('')}<span>mehr</span></div>
    <p class="leise klein" style="margin-top:6px">Je mehr du an einem Tag erledigst, desto kräftiger das Feld. Tipp auf einen Tag für Details.</p></div>`;
}

// Auswahlrad zum Wischen wie beim iPhone-Timer. app.js stellt den Startwert ein und liest den Wert in der Mitte.
function wheel(cols, unit) {
  return `<div class="rad">${cols.map((c) => `${c.before || ''}<div class="rad-spalte" data-rad="${c.name}" data-min="${c.min}" data-start="${c.start}" tabindex="0" role="spinbutton" aria-label="${esc(c.label)}" aria-valuemin="${c.min}" aria-valuemax="${c.max}" aria-valuenow="${c.start}">${Array.from({ length: c.max - c.min + 1 }, (_, i) => `<div data-a="rad-item" data-i="${i}">${c.min + i}</div>`).join('')}</div>`).join('')}<span class="rad-einheit">${esc(unit)}</span></div>`;
}

export function minutesDialog(ctx, { id, day }) {
  const { state, t } = ctx;
  const g = M.habitGoals(state).find((x) => x.id === id);
  if (!g) return '';
  const need = M.habitMinutes(g);
  const sum = M.minutesOnDay(state, g.id, day);
  const done = M.habitDone(state, g.id, day);
  return dlgFrame(`${g.habitLabel || g.title} eintragen`, `
    <p class="leise">${esc(D.fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }))}${sum ? ` · bisher ${sum} Min.` : done ? ' · erledigt' : ''}</p>
    <form class="formular" data-form="minutes-add" data-goal="${esc(g.id)}" data-day="${day}">
      ${wheel([{ name: 'min', min: 1, max: 180, start: Math.min(180, Math.max(1, need)), label: 'Minuten' }], 'Min.')}
      <button type="submit" class="knopf haupt">${sum ? 'Dazuzählen' : 'Eintragen'}</button>
    </form>
    <p class="leise klein" style="margin-top:10px">Zählt ab ${need} Minuten am Tag. ${esc(S.goalProgress(state, g, t).text)}</p>
    ${sum || done ? `<button type="button" class="link klein" data-a="minutes-reset" data-id="${esc(g.id)}" data-day="${day}">Eintrag für diesen Tag löschen</button>` : ''}`);
}

export function amountDialog(ctx, goalId, day, run = '') {
  const g = M.getGoal(ctx.state, goalId);
  if (!g) return dlgFrame('Eintragen', '<p>Dieses Ziel gibt es nicht mehr.</p>');
  const today = M.amountOnDay(ctx.state, g.id, day);
  const p = S.goalProgress(ctx.state, g, ctx.t);
  return dlgFrame(`${g.habitLabel || 'Menge'} eintragen`, `
    <p class="leise" style="margin-bottom:10px">${esc(D.fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }))}${today ? ` · bisher ${esc(S.fmtAmount(today))} ${esc(g.unit || '')}` : ''}</p>
    <form class="formular" data-form="amount-quick" data-goal="${esc(g.id)}" data-day="${day}" data-run="${esc(run)}">
      ${/^(km|kilometer)$/i.test((g.unit || '').trim())
    ? wheel([{ name: 'ganz', min: 0, max: 60, start: 5, label: 'Kilometer' }, { name: 'zehntel', min: 0, max: 9, start: 0, label: 'Zehntel', before: '<span class="rad-komma">,</span>' }], 'km')
    : `<label class="feld">Wie viel${g.unit ? ` (${esc(g.unit)})` : ''}?<input name="amount" required inputmode="decimal" autocomplete="off" placeholder="z. B. 5,5"></label>`}
      <button type="submit" class="knopf haupt">Eintragen</button>
    </form>
    <p class="leise klein" style="margin-top:10px">${esc(p.text)}</p>`);
}

export function probeDialog(ctx) {
  const on = D.probeActive();
  const n = D.daysUntilStart(ctx.t);
  if (ctx.t >= D.START) return dlgFrame('Probelauf', '<p>Der Probelauf ist vorbei, 2027 läuft.</p>');
  return dlgFrame('Probelauf im Dezember', `
    <p>Bis zum Start sind es noch ${n} ${n === 1 ? 'Tag' : 'Tage'}. Im Probelauf kannst du die App schon jetzt richtig benutzen:</p>
    <ul class="tag-liste" style="margin:10px 0">
      <li>Gewohnheiten, Trainings, Kilometer und wiederkehrende Aufgaben zählen schon ab 1. Dezember.</li>
      <li>Fortschritt, aktive Tage, Serie und Heatmap (mit Dezember als Probemonat) laufen mit.</li>
      <li>Der Monats-Check für Dezember und die Wochen-Checks kommen wie später auch.</li>
    </ul>
    <p>Am <b>1. Januar</b> endet der Probelauf von selbst: Die Zählung startet bei null, die Dezember-Einträge zählen nicht für 2027. Alles, was du eingerichtet hast, bleibt: Trainingsplan, wiederkehrende Aufgaben, erledigte Teilschritte, Bingo.</p>
    <p class="leise klein" style="margin-top:8px">Gilt auf allen deinen Geräten (wird synchronisiert).</p>
    <button type="button" class="knopf ${on ? '' : 'haupt'}" style="margin-top:12px;width:100%" data-a="probe-toggle">${on ? 'Probelauf beenden' : 'Probelauf starten'}</button>`);
}

export function dayDialog(ctx, day) {
  const items = S.dayDetails(ctx.state, day);
  const title = D.fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const body = day > ctx.t
    ? '<p class="leise">Dieser Tag kommt noch.</p>'
    : items.length
      ? `<p class="leise" style="margin-bottom:8px">${S.dayCounts(ctx.state).get(day) || 0} erledigt</p><ul class="tag-liste">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
      : '<p class="leise">An diesem Tag ist nichts abgehakt. Kein Drama – es geht einfach weiter.</p>';
  return dlgFrame(title, body);
}

function recurringCard(ctx, day) {
  const items = M.recurringForDay(ctx.state, day);
  if (!items.length) return '';
  const rows = items.map(({ r, occ, status, overdue, on }) => {
    const g = M.getGoal(ctx.state, r.goalId);
    const done = status === 'erledigt';
    const skip = status === 'entfaellt';
    const until = r.rhythm === 'taeglich' || r.rhythm === 'werktags' ? '' : ` · nachholbar bis ${esc(D.fmtDay(occ.closes, { weekday: 'short', day: 'numeric', month: 'numeric' }))}`;
    return `<li class="${skip ? 'entfallen' : ''}">
      <button type="button" class="haken ${done ? 'an' : ''}" data-a="rec-toggle" data-id="${esc(r.id)}" data-p="${esc(occ.period)}" data-day="${day}" aria-pressed="${done}" aria-label="${esc(r.text)} ${done ? 'erledigt' : 'abhaken'}" ${skip ? 'disabled' : ''}>${done ? '✓' : ''}</button>
      <div class="schritt-text">${esc(r.text)}<small>${esc(g ? g.title : '')} · ${esc(M.RHYTHMS[r.rhythm])}${overdue && !done && !skip ? until : ''}${done && on && on !== day ? ` · erledigt am ${esc(D.fmtDay(on, { weekday: 'short', day: 'numeric', month: 'numeric' }))}` : ''}</small></div>
      ${done ? '' : `<button type="button" class="link klein" data-a="rec-skip" data-id="${esc(r.id)}" data-p="${esc(occ.period)}" data-day="${day}">${skip ? 'doch machen' : 'entfällt'}</button>`}
    </li>`;
  }).join('');
  return `<div class="karte" style="margin-top:10px"><h3 style="margin-bottom:4px">Wiederkehrend</h3><ul class="schritt-liste">${rows}</ul></div>`;
}

// Morning Brief (kompakte Fassung von der Notion-Seite) – Darstellung in brief.js
export { briefBody };
// Brief von heute (ab 3 Uhr) oder gestern; sonst null
export function briefInfo(ctx) {
  const b = ctx.brief;
  if (!b || !b.blocks || !b.blocks.length) return null;
  const ed = new Date(b.edited);
  if (isNaN(ed)) return null;
  const age = D.diffDays(D.dayKey(new Date(ed.getTime() - D.DAY_START_HOUR * 3600_000)), ctx.t);
  if (age < 0 || age > 1) return null;
  return { age, time: ed.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }), blocks: b.blocks };
}
export function briefDialog(ctx, failed = false) {
  const info = briefInfo(ctx);
  if (!info) return dlgFrame('Morning Brief', failed ? '<p>Der heutige Brief konnte nicht geladen werden. Prüf kurz deine Verbindung und tipp dann noch einmal auf das Datum.</p>' : '<p>Heute gibt es noch keinen Morning Brief.</p>');
  const meta = info.age === 0 ? `Erstellt heute um ${info.time} Uhr` : failed ? 'Von gestern – der heutige konnte nicht geladen werden' : 'Von gestern – der heutige ist noch nicht da';
  return dlgFrame('Morning Brief', briefView(info.blocks, D.addDays(ctx.t, -info.age), meta));
}

function notionCard(ctx) {
  const n = ctx.notion;
  if (!n || !n.enabled) return '';
  const when = n.at ? new Date(n.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
  let rows = '';
  for (const task of n.tasks) {
    const overdue = task.due && task.due < ctx.t;
    const done = !!task.doneDay;
    rows += `<li>
      <button type="button" class="haken ${done ? 'an' : ''}" data-a="notion-done" data-id="${esc(task.id)}" aria-pressed="${done}" aria-label="${esc(task.title)} ${done ? 'erledigt – antippen macht es rückgängig' : 'abhaken'}">${done ? '✓' : ''}</button>
      <div class="schritt-text">${esc(task.title)}<small>${esc(task.area || 'ohne Bereich')}${task.due ? ` · <span class="${overdue ? 'ueberfaellig' : ''}">${overdue ? 'überfällig seit' : 'fällig'} ${esc(D.fmtDay(task.due.slice(0, 10), { day: 'numeric', month: 'numeric' }))}</span>` : ''}${task.prio === 'Hoch' ? ' · <b>Hoch</b>' : ''}</small></div>
    </li>`;
  }
  const status = (n.error ? `<p class="hinweis-fehler klein">${esc(n.error)}</p>` : '')
    + (n.briefError ? `<p class="hinweis-fehler klein">Morning Brief: ${esc(n.briefError)}</p>` : '');
  return `<div class="karte" style="margin-top:10px">
    <div class="abschnitt" style="margin:0 0 4px"><h3>Notion-Aufgaben</h3><button type="button" class="link klein" data-a="notion-refresh">${n.loading ? 'lädt …' : `↻ ${esc(when)}`}</button></div>
    ${status}${rows ? `<ul class="schritt-liste">${rows}</ul>` : `<p class="leise">${n.at ? 'Heute nichts fällig.' : 'Noch nicht geladen.'}</p>`}</div>`;
}

export function dashboard(ctx) {
  const { t, day, hasData } = ctx;
  const past = day !== t;
  if (!hasData) return banners(ctx) + onboarding();
  const before = t < D.yearStart();
  return `${banners(ctx)}
    <section aria-label="${past ? esc(D.fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' })) : 'Heute'}">
      ${past ? '' : whoopRings(ctx)}
      ${before ? '<p class="leise klein" style="margin-top:4px">Gewohnheiten zählen ab 1. Januar. Teilschritte, die du schon vorher erledigst, zählen als Vorbereitung mit. <button type="button" class="link" data-a="probe-info">Schon im Dezember ausprobieren?</button></p>' : ''}
      <div class="kacheln">${tiles(ctx, day)}</div>
      ${past ? struckCard(ctx, day) : nextStepCard(ctx)}
      ${recurringCard(ctx, day)}
      ${past ? '' : notionCard(ctx)}
    </section>
    ${heatmap(ctx)}`;
}

// ---------- WHOOP und Sport ----------
const dec = (n) => n.toFixed(1).replace('.', ',');
const hours = (ms) => { const m = Math.round(ms / 60_000); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`; };
const WAIT = 'wird berechnet';

function whoopStatus(w, v) {
  if (w.error) return `<p class="hinweis-fehler klein">${esc(w.error)}</p>`;
  if (w.connected === false) return `<p class="hinweis-fehler klein">WHOOP ist nicht mehr verbunden. <button type="button" class="link klein" data-a="whoop-connect">Neu verbinden</button></p>`;
  if (w.data && v.status === 'fehlt' && v.recovery == null && v.sleep == null) return '<p class="leise klein whoop-text">Für heute hat WHOOP keinen Schlaf erfasst.</p>';
  return '';
}

const zoneColor = (score) => (score >= 67 ? 'erholung-gut' : score >= 33 ? 'erholung-mittel' : 'erholung-tief');

// Reihenfolge und Farben wie bei WHOOP: Schlaf, Erholung, Belastung
function threeRings(w) {
  const v = todayView(w.data, w.t, w.hour);
  const open = !w.data ? (w.loading ? 'lädt …' : '') : v.status === 'wartet' ? WAIT : '';
  const val = (n, rest) => (n == null ? { text: '–', frac: 0 } : { text: `${Math.round(n)}${rest}`, count: Math.round(n), rest, frac: n / 100 });
  return { v, html: `<div class="ringe">
      ${ring({ ...val(v.sleep, ' %'), color: 'schlaf', name: 'Schlaf', sub: v.asleep != null ? hours(v.asleep) : v.sleep == null ? open : '' })}
      ${ring({ ...val(v.recovery, ' %'), color: zoneColor(v.recovery), name: 'Erholung', sub: v.recovery == null ? open : '' })}
      ${ring({ text: v.strain == null ? '–' : dec(v.strain), frac: v.strain == null ? 0 : v.strain / 21, color: 'belastung', name: 'Belastung', sub: v.strain == null ? '' : 'von 21' })}
    </div>` };
}

// Karte unter „Heute“; ein Tipp öffnet den Reiter Sport
function whoopRings(ctx) {
  const w = ctx.whoop;
  if (!w.on) return '';
  const { v, html } = threeRings(w);
  const runs = openRuns(ctx).length;
  const say = [['Schlaf', v.sleep, ' %'], ['Erholung', v.recovery, ' %'], ['Belastung', v.strain, '']].map(([n, x, u]) => `${n} ${x == null ? 'noch offen' : `${u ? Math.round(x) : dec(x)}${u}`}`).join(', ');
  const status = whoopStatus(w, v);
  return `<div class="karte whoop-karte"><button type="button" class="whoop-knopf" data-tab="sport" aria-label="WHOOP: ${esc(say)}. Reiter Sport öffnen">${html}</button>${status}
    ${runs ? `<button type="button" class="link klein whoop-text" data-tab="sport">${runs === 1 ? '1 Lauf' : `${runs} Läufe`} zum Übernehmen ›</button>` : ''}</div>`;
}

export function runRange(t, hidden) {
  const from = D.addDays(t, -7);
  return { from: from < D.yearStart() ? D.yearStart() : from, to: t, hidden };
}
function openRuns(ctx) {
  const g = M.runGoal(ctx.state);
  if (!g || !ctx.whoop.on || !ctx.whoop.data) return [];
  return runSuggestions(ctx.whoop.data, M.amountEntries(ctx.state, g.id), runRange(ctx.t, ctx.whoop.hidden));
}

function whoopCard(ctx) {
  const w = ctx.whoop;
  if (w.testMode && !ctx.demo) return '<section class="karte"><h3>WHOOP</h3><p class="leise" style="margin-top:6px">Im Testmodus ist WHOOP aus.</p></section>';
  if (!w.on && w.connecting && w.bridge) {
    return `<section class="karte"><h3>WHOOP</h3>
      <p class="leise" style="margin:6px 0 10px">Warte auf deine Zustimmung bei WHOOP. Danach erscheinen die Werte hier von selbst.</p>
      ${w.error ? `<p class="hinweis-fehler klein" style="margin-bottom:10px">${esc(w.error)}</p>` : ''}
      <div class="knopfreihe"><button type="button" class="knopf haupt" data-a="whoop-refresh">${w.loading ? 'prüft …' : 'Jetzt prüfen'}</button><button type="button" class="knopf" data-a="whoop-connect">WHOOP noch einmal öffnen</button></div></section>`;
  }
  if (!w.on) {
    return `<section class="karte"><h3>WHOOP</h3>
      <p class="leise" style="margin:6px 0 10px">Zeigt Erholung, Schlaf, Belastung und deine letzten Trainings. ${w.bridge ? '' : 'Dafür braucht es zuerst die Brücke (Einstellungen → Notion-Aufgaben).'}</p>
      ${w.error ? `<p class="hinweis-fehler klein" style="margin-bottom:10px">${esc(w.error)}</p>` : ''}
      ${w.bridge ? '<button type="button" class="knopf haupt" data-a="whoop-connect">Mit WHOOP verbinden</button>' : '<button type="button" class="knopf" data-a="settings">Einstellungen öffnen</button>'}</section>`;
  }
  const { v, html } = threeRings(w);
  const when = w.dataAt ? new Date(w.dataAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
  const cell = (val, name) => `<div><b>${val}</b><span>${name}</span></div>`;
  const avg = averages(w.data, w.t);
  const mean = (n) => (n == null ? '' : ` · Ø ${Math.round(n)}`);
  const cells = [
    v.hrv == null ? '' : cell(`${Math.round(v.hrv)} ms`, `HRV${mean(avg.hrv)}`),
    v.rhr == null ? '' : cell(`${Math.round(v.rhr)}`, `Ruhepuls${mean(avg.rhr)}`),
  ].join('');
  return `<section class="karte whoop-karte" aria-label="WHOOP heute"><div class="abschnitt" style="margin:0 0 8px"><h3>Heute mit WHOOP</h3><button type="button" class="link klein" data-a="whoop-refresh" aria-label="WHOOP neu laden${when ? `, Stand ${esc(when)}` : ''}">${w.loading ? 'lädt …' : `↻ ${esc(when)}`}</button></div>
    ${html}${whoopStatus(w, v)}
    ${cells ? `<div class="werte">${cells}</div>` : ''}
    ${avg.hrv != null || avg.rhr != null ? '<p class="leise klein whoop-text">Ø = dein Schnitt der letzten 14 Tage</p>' : ''}</section>`;
}

// Letzte 7 Tage: Erholung, Schlaf und Belastung als Balken untereinander, jeder mit eigener Skala ab 0
function weekCard(ctx) {
  const w = ctx.whoop;
  if (!w.on || !w.data) return '';
  if (!w.data.full) return '<section class="karte"><p class="leise">Für Wochenverlauf und Herzfrequenzzonen braucht das Google-Skript den neuen Code (Anleitung „WHOOP einrichten“, Schritt 1).</p></section>';
  const days = weekView(w.data, ctx.t);
  if (!days.some((d) => d.recovery != null || d.asleep != null || d.strain != null)) return '';
  const avg = (key) => { const l = days.map((d) => d[key]).filter((x) => x != null); return l.reduce((a, b) => a + b, 0) / l.length; };
  const chart = (title, key, max, show, label, color) => {
    if (!days.some((d) => d[key] != null)) return '';
    const cols = days.map((d) => {
      const n = d[key];
      return `<div class="tag-spalte${d.day === ctx.t ? ' jetzt' : ''}"><span class="w-km">${n == null ? '–' : show(n)}</span><span class="w-bahn"><i style="height:${n == null ? 0 : Math.min(100, Math.max(4, (n / max) * 100))}%;background:var(--${color(n)})"></i></span><span class="w-tag">${D.WEEKDAYS_SHORT[D.weekday(d.day) - 1]}</span></div>`;
    }).join('');
    const words = days.map((d) => `${D.fmtDay(d.day, { weekday: 'long' })} ${d[key] == null ? 'offen' : label(d[key])}`).join(', ');
    return `<div class="verlauf" role="img" aria-label="${esc(`${title}: ${words}`)}"><p class="verlauf-kopf"><b>${title}</b><span>Ø ${label(avg(key))}</span></p><div class="wochen sieben">${cols}</div></div>`;
  };
  const longest = Math.max(9 * 36e5, ...days.map((d) => d.asleep || 0));
  return `<section class="karte" aria-label="Letzte 7 Tage"><h3>Letzte 7 Tage</h3>
    ${chart('Erholung', 'recovery', 100, (n) => Math.round(n), (n) => `${Math.round(n)} %`, zoneColor)}
    ${chart('Schlaf', 'asleep', longest, (n) => hours(n).replace(' h', ''), hours, () => 'schlaf')}
    ${chart('Belastung', 'strain', 21, dec, dec, () => 'belastung')}</section>`;
}

const ZONES = ['Locker', 'Grundlage', 'Tempo', 'Schwelle', 'Maximal']; // Zone 1–5
// Zeit je Herzfrequenzzone in allen Trainings der letzten 7 Tage
function zonesCard(ctx) {
  const w = ctx.whoop;
  if (!w.on || !w.data || !w.data.full) return '';
  const now = zoneSums(w.data, D.addDays(ctx.t, -6), ctx.t);
  const before = zoneSums(w.data, D.addDays(ctx.t, -13), D.addDays(ctx.t, -7));
  const head = '<h3>Herzfrequenzzonen</h3>';
  if (!now.total) return `<section class="karte" aria-label="Herzfrequenzzonen">${head}<p class="leise" style="margin-top:6px">In den letzten 7 Tagen kein Training mit Herzfrequenz.</p></section>`;
  const max = Math.max(...now.zones, 1);
  const rows = [5, 4, 3, 2, 1].map((z) => {
    const ms = now.zones[z - 1];
    return `<div class="zone"><span class="z-name"><b>${z}</b> ${ZONES[z - 1]}</span><span class="z-bahn"><i style="width:${ms ? Math.max(2, (ms / max) * 100) : 0}%;background:var(--z${z})"></i></span><span class="z-zeit">${hours(ms)}<small>${Math.round((ms / now.total) * 100)} %</small></span></div>`;
  }).join('');
  const diff = before.total ? ` · Woche davor ${hours(before.total)}` : '';
  return `<section class="karte" aria-label="Herzfrequenzzonen">${head}
    <p class="leise klein" style="margin:2px 0 10px">Letzte 7 Tage: ${now.count} ${now.count === 1 ? 'Training' : 'Trainings'}, ${hours(now.total)} in Zone 1–5${diff}</p>${rows}</section>`;
}

function runCard(ctx) {
  const { state, t } = ctx;
  const g = M.runGoal(state);
  if (!g) return '';
  const p = S.goalProgress(state, g, t);
  const entries = M.amountEntries(state, g.id);
  const runs = openRuns(ctx);
  const day = (d) => D.fmtDay(d, { weekday: 'short', day: 'numeric', month: 'numeric' });
  const sug = runs.map((w) => `<li><span class="schritt-text">${esc(day(w.day))} · ${w.km == null ? 'ohne Strecke' : `${esc(S.fmtAmount(w.km))} km`}<small>${w.min} min${w.km == null || !w.min ? '' : ` · ${pace(w.min, w.km)}`}${w.hr == null ? '' : ` · Ø\u00A0Puls\u00A0${Math.round(w.hr)}`}</small></span>
      <button type="button" class="knopf klein haupt" data-a="run-take" data-id="${esc(w.id)}">${w.km == null ? 'km eintragen' : 'Übernehmen'}</button>
      <button type="button" class="icon-knopf" data-a="run-hide" data-id="${esc(w.id)}" aria-label="Lauf vom ${esc(day(w.day))} nicht übernehmen">✕</button></li>`).join('');
  // Kilometer der letzten 8 Wochen
  const monday = D.addDays(t, 1 - D.weekday(t));
  const weeks = Array.from({ length: 8 }, (_, i) => D.addDays(monday, (i - 7) * 7)).map((from) => {
    const to = D.addDays(from, 6);
    return { from, km: entries.filter((e) => e.day >= from && e.day <= to && D.inYear(e.day)).reduce((sum, e) => sum + e.amount, 0) };
  });
  const max = Math.max(...weeks.map((w) => w.km), 1);
  const bars = weeks.map((w, i) => `<div class="woche${i === 7 ? ' jetzt' : ''}" role="img" aria-label="Woche ab ${esc(D.fmtDay(w.from, { day: 'numeric', month: 'long' }))}: ${esc(S.fmtAmount(Math.round(w.km * 10) / 10))} km">
      <span class="w-km">${w.km ? esc(S.fmtAmount(Math.round(w.km * 10) / 10)) : ''}</span><span class="w-bahn"><i style="height:${w.km ? Math.max(4, (w.km / max) * 100) : 0}%"></i></span>
      <span class="w-tag">${i === 7 ? 'diese' : esc(D.fmtDay(w.from, { day: 'numeric', month: 'numeric' }))}</span></div>`).join('');
  const total = entries.filter((e) => D.inYear(e.day)).reduce((sum, e) => sum + e.amount, 0);
  const left = (g.target || 0) - total;
  const weeksLeft = Math.max(1, (D.diffDays(t < D.START ? D.START : t, D.yearEnd()) + 1) / 7);
  const need = left > 0 ? `Noch ${esc(S.fmtAmount(Math.round(left * 10) / 10))} km, das sind rund ${dec(left / weeksLeft)} km pro Woche.` : 'Jahresziel erreicht.';
  return `<section class="karte" aria-label="Laufen"><div class="bereich-kopf"><h3>${esc(g.habitLabel || 'Laufen')}</h3><button type="button" class="link klein" data-a="amount-add" data-id="${esc(g.id)}" data-day="${t}">+ km eintragen</button></div>
    ${sug ? `<p class="gruppe-titel" style="margin-top:0">Aus WHOOP, noch nicht eingetragen</p><ul class="schritt-liste laeufe">${sug}</ul>` : ''}
    <div class="wochen">${bars}</div>
    <div class="ziel-oben" style="margin:12px 0 6px"><span class="ziel-info" style="margin:0">${esc(p.text)}</span><span class="ziel-pct">${p.pct == null ? '' : pct(p.pct)}</span></div>${p.pct == null ? '' : bar(p.pct)}
    ${g.target ? `<p class="leise klein" style="margin-top:8px">${need}</p>` : ''}</section>`;
}

const pace = (min, km) => { const s = Math.round((min * 60) / km); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min/km`; };
function zoneStrip(zones) {
  const total = zones ? zones.reduce((a, b) => a + b, 0) : 0;
  if (!total) return '';
  const text = zones.map((ms, i) => (ms >= 30_000 ? `Zone ${i + 1} ${Math.round(ms / 60_000)} min` : '')).filter(Boolean).join(', ');
  return `<span class="z-streifen" role="img" aria-label="${text}">${zones.map((ms, i) => (ms ? `<i style="flex:${Math.round(ms / 1000)};background:var(--z${i + 1})"></i>` : '')).join('')}</span>`;
}

function workoutsCard(ctx) {
  const w = ctx.whoop;
  if (!w.on || !w.data) return '';
  const n = w.data.workouts.length;
  const open = !!ctx.trainingsOpen;
  const list = !open ? '' : w.data.workouts.slice(0, 10).map((x) => `<li><span class="schritt-text">${esc(sportName(x.sport))}<small>${esc(D.fmtDay(x.day, { weekday: 'short', day: 'numeric', month: 'numeric' }))} · ${x.min} min${x.km == null ? '' : ` · ${esc(S.fmtAmount(x.km))} km${isRun(x) && x.min ? ` · ${pace(x.min, x.km)}` : ''}`}${x.hr == null ? '' : ` · Ø\u00A0Puls\u00A0${Math.round(x.hr)}`}</small>${zoneStrip(x.zones)}</span>
      <span class="belastung"><b>${x.strain == null ? '–' : dec(x.strain)}</b><small>Belastung</small></span></li>`).join('');
  return `<section class="karte" aria-label="Letzte Trainings"><button type="button" class="klapp-kopf" data-a="trainings-open" aria-expanded="${open}"><h3>Letzte Trainings</h3><span class="leise">${n || 'keine'} <span class="pfeil" aria-hidden="true">${open ? '▾' : '▸'}</span></span></button>
    ${open ? (list ? `<ul class="schritt-liste trainings">${list}</ul>${w.data.full ? '<p class="leise klein">Streifen: Zeit in Zone 1 bis 5, von links nach rechts.</p>' : ''}` : '<p class="leise trainings">In den letzten 30 Tagen nichts erfasst.</p>') : ''}</section>`;
}

// Trainings dieser Woche (Montag bis Sonntag) aus Kalender oder Wochenplan
function planCard(ctx) {
  const { state, t, cal } = ctx;
  if (!M.goals(state).some((g) => g.kind === 'training')) return '';
  const on = !!M.calendarStart(state);
  const monday = D.weekMonday(D.isoWeekKey(t));
  const list = Array.from({ length: 7 }, (_, i) => D.addDays(monday, i)).flatMap((day) => M.sessionsForDay(state, day));
  const wants = cal.bridge && M.settings(state).calOn !== false;
  if (!list.length && !on && !(wants && cal.error)) return '';
  const must = list.filter((s) => !s.optional || s.done);
  const struck = [D.addDays(t, -1), t].filter((d) => d >= monday).flatMap((d) => M.struckSessions(state, d).map((l) => `<li class="entfallen"><span class="plan-tag">${D.WEEKDAYS_SHORT[D.weekday(d) - 1]}</span><span class="schritt-text">${esc(l.label)}</span><button type="button" class="link klein" data-a="session-restore" data-id="${esc(l.id)}">zurückholen</button></li>`)).join('');
  const early = D.addDays(monday, 6) < D.yearStart();
  const rows = list.map((s) => {
    const note = s.done ? (s.auto ? 'von WHOOP erkannt' : '') : s.optional ? 'optional' : '';
    const mark = s.done ? 'erledigt' : s.day < t ? 'nicht abgehakt' : 'geplant';
    return `<li class="${s.day === t ? 'heute' : ''}"><span class="plan-tag">${D.WEEKDAYS_SHORT[D.weekday(s.day) - 1]}</span>
      <span class="schritt-text">${esc(s.label)}<small>${[s.from ? `${clock(s.from)} Uhr` : '', note].filter(Boolean).join(' · ')}</small></span>
      <span class="plan-haken ${s.done ? 'an' : s.day < t ? 'aus' : ''}" role="img" aria-label="${mark}">${s.done ? '✓' : s.day < t ? '–' : ''}</span></li>`;
  }).join('');
  return `<section class="karte" aria-label="Trainings diese Woche"><div class="abschnitt" style="margin:0 0 4px"><h3>Diese Woche${must.length ? ` <span class="leise klein">${must.filter((s) => s.done).length} von ${must.length}</span>` : ''}</h3>
    ${on ? `<button type="button" class="link klein" data-a="cal-refresh" aria-label="Kalender neu laden">${cal.loading ? 'lädt …' : `↻ ${cal.at ? clock(cal.at) : 'laden'}`}</button>` : ''}</div>
    ${wants && cal.error ? `<p class="hinweis-fehler klein">Kalender nicht geladen. ${esc(cal.error)}${list.length ? `<br><b>Unten siehst du ${on ? `den Stand von ${cal.at ? new Date(cal.at).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'früher'}` : 'solange deinen Wochenplan aus der App, nicht den Kalender'}.</b>` : ''}</p>` : ''}
    ${rows || struck ? `<ul class="schritt-liste plan-liste">${rows}${struck}</ul>` : early ? '<p class="leise">Gezählt wird ab 1. Januar 2027. Dann stehen hier deine Trainings.</p>' : on && !cal.error ? `<p class="leise">${cal.at ? 'Diese Woche steht kein Training im Kalender.' : 'Der Kalender wird noch geladen.'}</p>` : ''}</section>`;
}

export function sport(ctx) { return whoopCard(ctx) + planCard(ctx) + weekCard(ctx) + zonesCard(ctx) + runCard(ctx) + workoutsCard(ctx); }

// ---------- Bereiche (Reiter-ID bleibt 'fokus') ----------
export function fokus(ctx) {
  const { state } = ctx;
  const set = M.settings(state);
  const ts = ctx.timer;
  const step = ts.stepId ? M.allSteps(state).find((s) => s.id === ts.stepId && !s.deleted) : null;
  const open = !!ctx.timerOpen;
  const full = (ts.mode === 'arbeit' ? set.pomodoroWork : set.pomodoroPause) * 60_000;
  const play = ts.running
    ? '<button type="button" class="timer-play" data-a="timer-pause" aria-label="Timer anhalten">❚❚</button>'
    : `<button type="button" class="timer-play" data-a="timer-start" aria-label="Timer ${ts.remainingMs < full && ts.remainingMs > 0 ? 'fortsetzen' : 'starten'}">▶\uFE0E</button>`;
  return `<section class="karte timer-mini${open ? ' offen' : ''}${ts.running ? ' laeuft' : ''}" aria-label="Pomodoro-Timer">
      <div class="timer-zeile">
        <button type="button" class="timer-anzeige" data-a="timer-open" aria-expanded="${open}" aria-label="Timer ${fmtTimer(remaining(ts))}, ${ts.mode === 'arbeit' ? 'Arbeit' : 'Pause'} – Einstellungen ${open ? 'zuklappen' : 'aufklappen'}">
          <span class="timer-zeit" id="timerZeit" aria-live="off">${fmtTimer(remaining(ts))}</span>
          <span class="timer-modus"${step ? ` title="${esc(step.text)}"` : ''}>${ts.mode === 'arbeit' ? 'Arbeit' : 'Pause'}${step ? ` · ${esc(step.text)}` : ''}</span>
        </button>
        ${play}
      </div>
      ${open ? `<div class="timer-mehr">
        <div class="modus" role="group" aria-label="Modus">
          <button type="button" class="${ts.mode === 'arbeit' ? 'an' : ''}" data-a="timer-mode" data-m="arbeit">Arbeit</button>
          <button type="button" class="${ts.mode === 'pause' ? 'an' : ''}" data-a="timer-mode" data-m="pause">Pause</button>
        </div>
        <button type="button" class="knopf klein" data-a="timer-reset">Zurücksetzen</button>
        <div class="einstellungen">
          <label>Arbeit <input type="number" min="1" max="180" step="1" inputmode="numeric" value="${esc(set.pomodoroWork)}" data-f="pomodoroWork" aria-label="Arbeitszeit in Minuten"> Min</label>
          <label>Pause <input type="number" min="1" max="60" step="1" inputmode="numeric" value="${esc(set.pomodoroPause)}" data-f="pomodoroPause" aria-label="Pausenzeit in Minuten"> Min</label>
        </div>
      </div>` : ''}
    </section>
    ${dueChecksCard(ctx)}${areasSection(ctx)}`;
}

// ---------- Bingo ----------
export function bingo(ctx) {
  const b = S.bingoStatus(ctx.state);
  const cells = b.cells.map((c) => {
    const cls = c.i === M.FREE_CELL ? 'frei' : c.marked ? 'an' : c.text ? '' : 'leer';
    const label = c.i === M.FREE_CELL ? 'Freifeld' : c.text || (ctx.bingoEdit ? '+ Text' : '–');
    return `<button type="button" class="bingo-feld ${cls} ${b.winCells.has(c.i) ? 'gewonnen' : ''}" data-a="bingo" data-i="${c.i}"
      aria-pressed="${c.marked}" aria-label="${esc(label)}${c.marked ? ', markiert' : ''}">${esc(c.i === M.FREE_CELL ? 'FREI' : label)}</button>`;
  }).join('');
  return `<div class="karte">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
        <p class="leise">${b.marked} von 24 Feldern · ${b.lines.length} ${b.lines.length === 1 ? 'Reihe' : 'Reihen'} voll</p>
        <button type="button" class="link" data-a="bingo-edit">${ctx.bingoEdit ? 'Fertig' : 'Felder bearbeiten'}</button>
      </div>
      ${ctx.bingoEdit ? '<p class="leise klein" style="margin-top:6px">Tipp auf ein Feld, um den Text zu ändern.</p>' : ''}
      ${b.lines.length ? `<div class="bingo-banner">Bingo!<small>${b.lines.length === 1 ? 'Eine volle Reihe' : `${b.lines.length} volle Reihen`}</small></div>` : ''}
      <div class="bingo" role="group" aria-label="Bingo-Feld 5 mal 5">${cells}</div>
    </div>`;
}

// ---------- Roadmap ----------
export function roadmap(ctx) {
  const { state, t } = ctx;
  const cur = D.quarterOf(t);
  const cache = {};
  const yearRound = M.goals(state).filter((g) => !(g.quarters || []).length);
  let h = '';
  for (const Q of D.QUARTERS) {
    const qInfo = M.quarterInfo(state, Q.q);
    const gs = M.goals(state).filter((g) => (g.quarters || []).includes(Q.q));
    const isNow = cur === Q.q;
    const badge = isNow ? '<span class="badge">Jetzt</span>' : cur === 0 && Q.q === 1 ? '<span class="badge hell">Als Nächstes</span>' : (cur > Q.q ? '<span class="badge hell">Vorbei</span>' : '');
    const done = M.reviewDone(state, Q.q);
    const due = M.dueReview(state, t) === Q.q;
    h += `<section class="karte quartal ${isNow ? 'jetzt' : ''}" aria-label="${Q.label}">
      <div class="quartal-kopf"><div><span class="quartal-name">${Q.label}</span> <span class="leise">${Q.months}</span></div>${badge}</div>
      <p class="fokus-satz ${qInfo.focus ? '' : 'leer'}">${qInfo.focus ? esc(qInfo.focus) : 'Noch kein Fokus-Satz'}
        <button type="button" class="link" data-a="q-focus" data-q="${Q.q}" aria-label="Fokus-Satz ${Q.label} bearbeiten">✎</button></p>
      <ul class="q-ziele">
        ${gs.map((g) => { const p = S.goalProgress(state, g, t, cache); return `<li><span>${esc(g.title)}${g.timeframeOpen ? ' <span class="tag grau">Zeitraum offen</span>' : ''}</span><span>${p.pct == null ? '' : pct(p.pct)}</span></li>`; }).join('')}
        ${yearRound.length ? `<li><span class="leise">+ ${yearRound.length} Ganzjahresziele</span><span></span></li>` : ''}
      </ul>
      <div class="knopfreihe" style="margin-top:10px">
        ${done ? `<button type="button" class="knopf klein" data-a="review" data-q="${Q.q}">Quartals-Check ansehen</button>`
          : due ? `<button type="button" class="knopf haupt klein" data-a="review" data-q="${Q.q}">Quartals-Check starten</button>`
          : `<span class="leise klein">Quartals-Check ab ${esc(D.fmtDay(D.addDays(Q.end, -7), { day: 'numeric', month: 'long' }))}</span>`}
      </div>
    </section>`;
  }
  if (yearRound.length) {
    h += `<div class="abschnitt"><h2>Ganzjährig ab Q1</h2></div><section class="karte"><ul class="q-ziele">
      ${yearRound.map((g) => { const p = S.goalProgress(state, g, t, cache); return `<li><span>${esc(g.title)}</span><span>${p.pct == null ? '' : pct(p.pct)}</span></li>`; }).join('')}
    </ul></section>`;
  }
  return h;
}

// ---------- Dialoge ----------
export function dlgFrame(title, body, extra = '') {
  return `<div class="dlg-kopf"><h2 id="dlgTitel">${esc(title)}</h2>${extra}<button type="button" class="dlg-zu" data-a="dlg-close" aria-label="Schließen">×</button></div>
    <div class="dlg-inhalt">${body}</div>`;
}

// Routine: Unterpunkte abhaken, über den Stift bearbeiten
export function habitDialog(ctx, { id, day, edit }) {
  const { state, t } = ctx;
  const g = M.habitGoals(state).find((x) => x.id === id);
  if (!g) return '';
  const subs = M.habitSubs(g);
  const name = g.habitLabel || g.title;
  const done = M.habitDone(state, g.id, day);
  const row = (attrs, on, text) => `<li><button type="button" class="haken ${on ? 'an' : ''}" ${attrs} aria-pressed="${on}" aria-label="${esc(text)} ${on ? 'erledigt' : 'abhaken'}">${on ? '✓' : ''}</button><span class="schritt-text ${on ? 'erledigt' : ''}">${esc(text)}</span></li>`;
  const pencil = `<button type="button" class="dlg-zu dlg-stift" data-a="habit-edit" aria-label="${edit ? 'Bearbeiten beenden' : 'Bearbeiten'}" aria-pressed="${!!edit}">${edit ? '✓' : '<svg class="strich" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19z M14 7l3 3"/></svg>'}</button>`;
  let body = day === t ? '' : `<p class="leise klein" style="margin-bottom:6px">Für ${esc(D.fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>`;
  if (edit) {
    body += `${subs.length ? `<ul class="schritt-liste">${subs.map((s) => `<li><input class="eingabe" data-sub-f data-id="${esc(s.id)}" value="${esc(s.text)}" maxlength="80" aria-label="Unterpunkt"><button type="button" class="dlg-zu" data-a="sub-del" data-id="${esc(s.id)}" aria-label="${esc(s.text)} löschen">×</button></li>`).join('')}</ul>` : ''}
      <form class="formular" data-form="sub-add" style="margin-top:8px"><div style="display:flex;gap:8px"><input class="eingabe" name="text" maxlength="80" placeholder="Neuer Unterpunkt" autocomplete="off" aria-label="Neuer Unterpunkt"><button class="knopf" type="submit">+</button></div></form>`;
  } else if (subs.length) {
    body += `<ul class="schritt-liste">${subs.map((s) => row(`data-a="sub-toggle" data-id="${esc(s.id)}"`, M.subDone(state, g, day, s.id), s.text)).join('')}</ul>`;
  } else {
    body += `<ul class="schritt-liste">${row(`data-a="habit" data-id="${esc(g.id)}" data-day="${day}"`, done, name)}</ul><p class="leise klein" style="margin-top:8px">Noch keine Unterpunkte. Tipp oben auf den Stift, um welche anzulegen.</p>`;
  }
  return dlgFrame(name, body, pencil);
}

const sel = (cur, val) => (cur === val ? 'selected' : '');

export function goalDialog(ctx, goalId) {
  const { state, t } = ctx;
  const g = M.getGoal(state, goalId);
  if (!g) return dlgFrame('Ziel', '<p>Dieses Ziel gibt es nicht mehr.</p>');
  const p = S.goalProgress(state, g, t);
  const areaOpts = M.areas(state).map((a) => `<option value="${a.id}" ${sel(g.areaId, a.id)}>${esc(a.name)}</option>`).join('');
  const kindOpts = Object.entries(M.KINDS).map(([k, v]) => `<option value="${k}" ${sel(g.kind, k)}>${esc(v)}</option>`).join('');
  const qs = g.quarters || [];
  const steps = M.stepsOfGoal(state, g.id, { all: true });
  const freq = M.checkFrequency(g);

  let body = `<div class="karte"><p><b>${p.pct == null ? 'Platzhalter' : pct(p.pct)}</b> · ${esc(p.text)}</p>${p.pct == null ? '' : `<div style="margin-top:8px">${bar(p.pct)}</div>`}
    ${g.kind === 'meilenstein' ? `<div class="knopfreihe" style="margin-top:10px"><button type="button" class="knopf ${g.done ? '' : 'haupt'} klein" data-a="goal-done" data-id="${g.id}">${g.done ? 'Doch noch nicht erreicht' : 'Ziel erreicht'}</button></div>` : ''}
    ${g.kind === 'wiederkehrend' ? '<p class="leise klein" style="margin-top:8px">Hier zählen nur die wiederkehrenden Aufgaben weiter unten, Teilschritte nicht. Oben unter „Heute“ gibt es dafür keine Kachel.</p>' : ''}
    ${g.kind === 'regelwerk' ? `<p class="leise klein" style="margin-top:8px">Sobald alle Teilschritte erledigt sind, beginnt der Monats-Check.</p>` : ''}
  </div>`;

  // Teilschritte
  body += `<h3>Teilschritte</h3><ul class="schritt-liste" style="margin-top:6px">`;
  for (const s of steps) {
    body += `<li class="schritt-edit">
      <div class="se-zeile">
        <button type="button" class="haken ${s.done ? 'an' : ''}" data-a="dlg-step-toggle" data-id="${esc(s.id)}" aria-pressed="${s.done}" aria-label="${esc(s.text)} ${s.done ? 'erledigt' : 'abhaken'}">${s.done ? '✓' : ''}</button>
        <textarea class="eingabe se-text" rows="${Math.min(4, Math.max(2, Math.ceil(s.text.length / 30)))}" data-step-f="text" data-id="${esc(s.id)}" aria-label="Text des Teilschritts" maxlength="200">${esc(s.text)}</textarea>
      </div>
      <div class="se-werkzeuge">
        <select class="eingabe" data-step-f="size" data-id="${esc(s.id)}" aria-label="Größe">
          <option value="klein" ${sel(s.size, 'klein')}>klein</option><option value="mittel" ${sel(s.size, 'mittel')}>mittel</option><option value="gross" ${sel(s.size, 'gross')}>Arbeitsblock</option></select>
        <button type="button" class="icon-knopf" data-a="dlg-step-up" data-id="${esc(s.id)}" aria-label="nach oben">↑</button>
        <button type="button" class="icon-knopf" data-a="dlg-step-del" data-id="${esc(s.id)}" aria-label="löschen">×</button>
      </div></li>`;
  }
  body += `</ul><form class="formular" data-form="dlg-step-add" data-goal="${g.id}" style="margin-top:8px">
      <div style="display:flex;gap:8px"><input class="eingabe" name="text" required maxlength="200" placeholder="Neuer Teilschritt, mit Verb vorne" aria-label="Neuer Teilschritt">
      <button type="submit" class="knopf haupt">+</button></div></form>`;

  // Mengen-Einträge
  if (g.kind === 'menge') {
    const entries = M.amountEntries(state, g.id);
    body += `<hr class="trenner"><h3>Einträge</h3>
      <form class="formular" data-form="amount-add" data-goal="${esc(g.id)}" style="margin-top:8px"><div style="display:flex;gap:8px">
        <input class="eingabe" type="date" name="day" value="${t < D.yearStart() ? D.yearStart() : t}" min="${D.yearStart()}" max="${t > D.yearEnd() ? D.yearEnd() : t < D.yearStart() ? D.yearStart() : t}" style="width:auto" aria-label="Datum">
        <input class="eingabe" name="amount" required inputmode="decimal" placeholder="${esc(g.unit || 'Menge')}" aria-label="Menge" style="flex:1;min-width:0">
        <button type="submit" class="knopf haupt">+</button></div></form>
      <ul class="schritt-liste" style="margin-top:6px">${entries.slice(0, 30).map((e) => `<li>
        <span class="schritt-text">${esc(D.fmtDay(e.day, { weekday: 'short', day: 'numeric', month: 'numeric' }))} · <b>${esc(S.fmtAmount(e.amount))} ${esc(g.unit || '')}</b></span>
        <button type="button" class="icon-knopf" data-a="amount-del" data-id="${esc(e.id)}" aria-label="Eintrag löschen">×</button></li>`).join('') || '<li class="leise">Noch keine Einträge.</li>'}</ul>
      ${entries.length > 30 ? `<p class="leise klein">… und ${entries.length - 30} ältere</p>` : ''}`;
  }

  // Wiederkehrende Aufgaben
  const recs = M.recurringOfGoal(state, g.id);
  const rs = S.recurringStats(state, g.id);
  const rhythmOpts = (cur) => Object.entries(M.RHYTHMS).map(([k, v]) => `<option value="${k}" ${sel(cur, k)}>${esc(v)}</option>`).join('');
  const wdOpts2 = (cur) => D.WEEKDAYS.map((w, i) => `<option value="${i + 1}" ${Number(cur) === i + 1 ? 'selected' : ''}>${w}</option>`).join('');
  const firstOcc = (r) => { const o = M.occurrences(r, g.quarters)[0]; return o && o.opens > t ? ` · ab ${esc(D.fmtDay(o.opens, { day: 'numeric', month: 'numeric' }))}` : ''; };
  body += `<hr class="trenner"><h3>Wiederkehrende Aufgaben</h3>
    <p class="leise klein" style="margin:4px 0 6px">Erscheinen am jeweiligen Tag unter „Heute“ und bleiben bis zum nächsten Termin nachholbar. Hat das Ziel Quartale, laufen sie nur dort. Ziel: 80 % der Termine.${rs.count ? ` Bisher ${rs.done} von ${rs.need} nötigen.` : ''}</p>
    <ul class="schritt-liste">${recs.map((r) => `<li class="schritt-edit">
      <div class="se-zeile"><textarea class="eingabe se-text" rows="${Math.min(4, Math.max(2, Math.ceil(String(r.text || '').length / 30)))}" data-rec-f="text" data-id="${esc(r.id)}" aria-label="Text der Aufgabe" maxlength="200">${esc(r.text)}</textarea></div>
      <div class="se-werkzeuge">
        <select class="eingabe" data-rec-f="rhythm" data-id="${esc(r.id)}" aria-label="Rhythmus">${rhythmOpts(r.rhythm)}</select>
        ${r.rhythm === 'woche' ? `<select class="eingabe" data-rec-f="weekday" data-id="${esc(r.id)}" aria-label="Wochentag">${wdOpts2(r.weekday)}</select>` : ''}
        <span class="leise klein">${firstOcc(r)}</span>
        <button type="button" class="icon-knopf" data-a="rec-del" data-id="${esc(r.id)}" aria-label="löschen">×</button>
      </div></li>`).join('') || '<li class="leise">Keine wiederkehrenden Aufgaben.</li>'}</ul>
    <form class="formular" data-form="rec-add" data-goal="${g.id}" style="margin-top:8px">
      <input class="eingabe" name="text" required maxlength="200" placeholder="z. B. Erstell den Weekly Report" aria-label="Neue wiederkehrende Aufgabe">
      <div style="display:flex;gap:8px">
        <select class="eingabe" name="rhythm" aria-label="Rhythmus">${rhythmOpts('woche')}</select>
        <select class="eingabe" name="weekday" aria-label="Wochentag (nur bei wöchentlich)">${wdOpts2(7)}</select>
        <button type="submit" class="knopf haupt">+</button></div></form>`;

  // Checks
  if (freq) {
    const periods = M.checkPeriods(g).filter((pp) => M.periodOpensOn(pp) <= t);
    body += `<hr class="trenner"><h3>${freq === 'monat' ? 'Monats-Checks' : 'Wochen-Checks'}</h3>`;
    if (M.isAutoCheck(state, g)) body += '<p class="leise klein" style="margin:4px 0 2px">Wird automatisch eingetragen, sobald am Montag der Morning Brief da ist: Ja, wenn das Konto am Sonntag nicht im Minus war. Kommt nichts an, fragt die App ab Dienstag im Reiter „Bereiche“ nach. Du kannst die Antwort hier ändern.</p>';
    if (!periods.length) {
      body += `<p class="leise" style="margin-top:6px">${g.kind === 'regelwerk' && !g.done ? 'Startet, sobald alle Teilschritte erledigt sind.' : 'Der erste Check wird am Ende des ersten Zeitraums fällig.'}</p>`;
    } else {
      body += `<div class="perioden">${periods.slice().reverse().map((pp) => checkRow(state, g, pp)).join('')}</div>`;
    }
  }

  // Training: Wochenplan
  if (g.kind === 'training') {
    const plan = M.trainingPlan(state);
    const wdOpts = (cur) => D.WEEKDAYS.map((w, i) => `<option value="${i + 1}" ${cur === i + 1 ? 'selected' : ''}>${w}</option>`).join('');
    const calOn = !!M.calendarStart(state);
    if (calOn) {
      body += `<hr class="trenner"><h3 id="wochenplan">Trainings aus dem Kalender</h3><p class="leise klein" style="margin:4px 0 8px">Die App liest deine Google-Kalender „Sport“ und „Runna“. Trag Trainings in „Sport“ ein, verschieb oder lösch sie dort. Läufe verschiebst du in der Runna-App. Bei Serien bitte „Diesen und alle folgenden Termine“ wählen, sonst ändern sich auch vergangene Wochen. Erkennt WHOOP ein passendes Training, setzt die App den Haken selbst. Steht „optional“ in der Beschreibung, zählt der Termin nur, wenn du ihn machst.</p>
        ${ctx.cal.error ? `<p class="hinweis-fehler klein" style="margin-bottom:8px">${esc(ctx.cal.error)}</p>` : ''}
        <div class="knopfreihe"><button type="button" class="knopf klein" data-a="cal-refresh">Neu laden</button><button type="button" class="knopf gefahr klein" data-a="cal-off">Kalender ausschalten</button></div>`;
    } else body += `<hr class="trenner"><h3 id="wochenplan">Wochenplan</h3>${ctx.cal.bridge ? '<button type="button" class="knopf klein" style="margin-top:6px" data-a="cal-on">Aus dem Google-Kalender holen</button>' : ''}<p class="leise klein" style="margin:4px 0 6px">Trag ein, an welchen Wochentagen du was trainierst (z. B. Dienstag Handball, Donnerstag Laufen). Diese Trainings erscheinen dann am jeweiligen Tag unter „Heute“ zum Abhaken. Änderungen gelten ab heute, vergangene Wochen bleiben, wie sie waren.</p>
      <ul class="schritt-liste">${plan.map((e) => `<li>
        <select class="eingabe" style="width:auto" data-plan-f="weekday" data-id="${e.id}" aria-label="Wochentag">${wdOpts(e.weekday)}</select>
        <input class="eingabe" style="flex:1;min-width:0" value="${esc(e.label)}" data-plan-f="label" data-id="${e.id}" aria-label="Training" maxlength="60">
        <button type="button" class="icon-knopf" data-a="plan-del" data-id="${e.id}" aria-label="aus dem Plan nehmen">×</button></li>`).join('') || '<li class="leise">Noch keine Trainings im Plan.</li>'}</ul>
      <form class="formular" data-form="plan-add" style="margin-top:8px"><div style="display:flex;gap:8px">
        <select class="eingabe" name="weekday" style="width:auto" aria-label="Wochentag">${wdOpts(1)}</select>
        <input class="eingabe" name="label" required maxlength="60" placeholder="z. B. Laufen" aria-label="Training">
        <button type="submit" class="knopf haupt">+</button></div></form>`;
    body += `<form class="formular" data-form="extra-add" style="margin-top:12px"><p class="leise klein">Zusätzliches Training eintragen (zählt als geplant):</p><div style="display:flex;gap:8px">
        <input class="eingabe" type="date" name="day" value="${t < D.yearStart() ? D.yearStart() : t}" min="${D.addDays(t, -1) < D.yearStart() ? D.yearStart() : D.addDays(t, -1)}" max="${D.yearEnd()}" style="width:auto" aria-label="Datum">
        <input class="eingabe" name="label" required maxlength="60" placeholder="Training" aria-label="Training">
        <button type="submit" class="knopf">+</button></div></form>`;
  }

  // Einstellungen des Ziels
  body += `<hr class="trenner"><h3>Ziel bearbeiten</h3><div class="formular" style="margin-top:8px">
    <label class="feld">Ziel als Ja/Nein-Satz<textarea data-goal-f="title" data-id="${g.id}" maxlength="200">${esc(g.title)}</textarea></label>
    <label class="feld">Wie die App misst (Notiz)<input data-goal-f="measure" data-id="${g.id}" value="${esc(g.measure || '')}" maxlength="200"></label>
    <div class="zweispaltig">
      <label class="feld">Bereich<select data-goal-f="areaId" data-id="${g.id}">${areaOpts}</select></label>
      <label class="feld">Messart<select data-goal-f="kind" data-id="${g.id}">${kindOpts}</select></label>
    </div>
    ${freq ? `<label class="feld">Frage beim Check<input data-goal-f="question" data-id="${g.id}" value="${esc(g.question || '')}" maxlength="120"></label>` : ''}
    ${g.kind === 'gewohnheit' || g.kind === 'menge' ? `<label class="feld">Kurzname auf der Kachel<input data-goal-f="habitLabel" data-id="${g.id}" value="${esc(g.habitLabel || '')}" maxlength="30" placeholder="${g.kind === 'menge' ? 'z. B. Laufen' : ''}"></label>` : ''}
    ${g.kind === 'gewohnheit' && !M.habitSubs(g).length ? `<label class="feld">Minuten pro Tag (0 = nur abhaken)<input data-goal-f="minMinutes" data-id="${g.id}" value="${M.habitMinutes(g)}" inputmode="numeric" maxlength="3"></label>` : ''}
    ${g.kind === 'gewohnheit' ? `<button type="button" class="link klein" data-a="habit-open" data-edit="1" data-id="${esc(g.id)}" data-day="${t}">Unterpunkte bearbeiten (${M.habitSubs(g).length})</button>` : ''}
    ${g.kind === 'menge' ? `<div class="zweispaltig">
      <label class="feld">Ziel fürs Jahr<input data-goal-f="target" data-id="${g.id}" value="${g.target ? esc(S.fmtAmount(g.target).replace(/\./g, '')) : ''}" inputmode="decimal" placeholder="z. B. 500"></label>
      <label class="feld">Einheit<input data-goal-f="unit" data-id="${g.id}" value="${esc(g.unit || '')}" maxlength="12" placeholder="z. B. km"></label></div>` : ''}
    <div class="feld">Quartale (keins gewählt = ganzjährig)<div class="wahl">
      ${[1, 2, 3, 4].map((q) => `<label><input type="checkbox" data-goal-q="${q}" data-id="${g.id}" ${qs.includes(q) ? 'checked' : ''}> Q${q}</label>`).join('')}
    </div></div>
    <div class="wahl">
      <label><input type="checkbox" data-goal-f="placeholder" data-id="${g.id}" ${g.placeholder ? 'checked' : ''}> Platzhalter (zählt noch nicht)</label>
      <label><input type="checkbox" data-goal-f="timeframeOpen" data-id="${g.id}" ${g.timeframeOpen ? 'checked' : ''}> Zeitraum noch offen</label>
    </div>
    <div class="knopfreihe" style="margin-top:6px">
      <button type="button" class="knopf klein" data-a="goal-up" data-id="${g.id}">Nach oben</button>
      <button type="button" class="knopf klein" data-a="goal-letgo" data-id="${g.id}">Loslassen</button>
      <button type="button" class="knopf gefahr klein" data-a="goal-del" data-id="${g.id}">Ziel löschen</button>
    </div>
  </div>`;
  return dlgFrame(g.title, body);
}

export function areaDialog(ctx, areaId) {
  const a = areaId ? M.areas(ctx.state).find((x) => x.id === areaId) : null;
  const lost = a ? M.goalsOfArea(ctx.state, a.id, { all: true }).filter((g) => g.status === 'losgelassen') : [];
  return dlgFrame(a ? 'Bereich bearbeiten' : 'Neuer Bereich', `
    <form class="formular" data-form="area-save" data-id="${a ? a.id : ''}">
      <label class="feld">Name<input name="name" required maxlength="40" value="${esc(a ? a.name : '')}"></label>
      <button type="submit" class="knopf haupt">${a ? 'Speichern' : 'Anlegen'}</button>
    </form>
    ${a ? `<hr class="trenner"><div class="knopfreihe">
      <button type="button" class="knopf" data-a="goal-add" data-area="${a.id}">+ Ziel in diesem Bereich</button>
      <button type="button" class="knopf klein" data-a="area-up" data-id="${a.id}">Nach oben</button>
      <button type="button" class="knopf gefahr klein" data-a="area-del" data-id="${a.id}">Bereich löschen</button></div>
      ${lost.length ? `<hr class="trenner"><h3>Losgelassene Ziele</h3><ul class="schritt-liste">${lost.map((g) => `<li><span class="schritt-text">${esc(g.title)}</span><button type="button" class="knopf klein" data-a="goal-revive" data-id="${g.id}">Zurückholen</button></li>`).join('')}</ul>` : ''}` : ''}`);
}

export function newGoalDialog(ctx, areaId) {
  const n = M.newGoalsThisQuarter(ctx.state, ctx.t);
  const areaOpts = M.areas(ctx.state).map((a) => `<option value="${a.id}" ${sel(areaId, a.id)}>${esc(a.name)}</option>`).join('');
  const kindOpts = Object.entries(M.KINDS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  return dlgFrame('Neues Ziel', `
    ${n >= 3 ? `<div class="hinweis warn">Deine Regel: höchstens 3 neue Ziele pro Quartal. In diesem Quartal hast du schon ${n} angelegt.</div>` : ''}
    <form class="formular" data-form="goal-new">
      <label class="feld">Ziel als Satz, den du am 31.12. mit Ja oder Nein beantworten kannst<textarea name="title" required maxlength="200" placeholder="Ich habe …"></textarea></label>
      <div class="zweispaltig">
        <label class="feld">Bereich<select name="areaId">${areaOpts}</select></label>
        <label class="feld">Messart<select name="kind">${kindOpts}</select></label>
      </div>
      <label class="feld">Frage beim Check (nur bei Checks)<input name="question" maxlength="120" placeholder="z. B. Diesen Monat eingehalten?"></label>
      <label class="feld">Kurzname auf der Kachel (nur bei Gewohnheiten und Mengen)<input name="habitLabel" maxlength="30"></label>
      <button type="submit" class="knopf haupt">${n >= 3 ? 'Trotzdem anlegen' : 'Anlegen'}</button>
    </form>`);
}

// Frühester Tag zum Verschieben: gestern, bei einem älteren Training dessen eigener Tag
export function moveFrom(day, t) {
  const min = [day, D.addDays(t, -1)].sort()[0];
  return min < D.yearStart() ? D.yearStart() : min;
}

export function sessionDialog(ctx, s) {
  return dlgFrame(s.label, `
    <p class="leise">${esc(D.fmtDay(s.day, { weekday: 'long', day: 'numeric', month: 'long' }))}${s.from ? ` · ${clock(s.from)}–${clock(s.to)} Uhr` : ''}${s.optional ? ' · optional' : ''}${s.movedFrom ? ` · verschoben vom ${esc(D.fmtDay(s.movedFrom))}` : ''}</p>
    <div class="knopfreihe" style="margin-top:12px">
      <button type="button" class="knopf haupt" data-a="session-toggle-dlg">${s.done ? 'Doch nicht erledigt' : 'Erledigt'}</button>
      <button type="button" class="knopf gefahr" data-a="session-cancel">Für diesen Tag streichen</button>
    </div>
    ${s.logId ? `<p class="leise klein" style="margin-top:12px">Gestrichen zählt nicht als geplant. Verschieben geht direkt im Google-Kalender „Sport“${s.run ? ', bei Läufen von Runna in der Runna-App' : ''}.</p>` : `<hr class="trenner">
    <form class="formular" data-form="session-move">
      <label class="feld">Auf einen anderen Tag verschieben<input type="date" name="day" required min="${moveFrom(s.day, ctx.t)}" max="${D.yearEnd()}" value="${D.addDays(s.day, 1)}"></label>
      <button type="submit" class="knopf">Verschieben</button>
    </form>
    <p class="leise klein" style="margin-top:10px">Gestrichen zählt nicht als geplant. Verschoben bleibt geplant – am neuen Tag.</p>`}`);
}

export function textDialog(title, label, value, form, extra = '') {
  return dlgFrame(title, `<form class="formular" data-form="${form}" ${extra}>
    <label class="feld">${esc(label)}<textarea name="text" maxlength="200">${esc(value || '')}</textarea></label>
    <button type="submit" class="knopf haupt">Speichern</button></form>`);
}

export function confirmDialog(title, text, yesLabel, action, data = '', noLabel = 'Abbrechen') {
  return dlgFrame(title, `<p style="line-height:1.5">${esc(text)}</p>
    <div class="knopfreihe" style="margin-top:14px">
      <button type="button" class="knopf haupt" data-a="${action}" ${data}>${esc(yesLabel)}</button>
      <button type="button" class="knopf" data-a="dlg-close">${esc(noLabel)}</button></div>`);
}

export function importDialog(areas, goals, steps, bingo) {
  return dlgFrame('Datei importieren', `<p style="line-height:1.5">Gefunden: ${areas} Bereiche, ${goals} Ziele, ${steps} Teilschritte, ${bingo} Bingo-Felder.</p>
    <div class="karte" style="margin-top:12px"><p><b>Zusammenführen</b> – für die Startdatei oder Daten von einem anderen Gerät. Bei doppelten Einträgen gewinnt der neuere.</p>
      <div class="knopfreihe" style="margin-top:10px"><button type="button" class="knopf haupt" data-a="import-confirm" data-mode="merge">Zusammenführen</button></div></div>
    <div class="karte"><p><b>Backup wiederherstellen</b> – der Stand aus der Datei gewinnt, auch versehentlich Gelöschtes kommt zurück. Einträge, die nur hier existieren, bleiben erhalten.</p>
      <div class="knopfreihe" style="margin-top:10px"><button type="button" class="knopf" data-a="import-confirm" data-mode="restore">Backup wiederherstellen</button></div></div>
    <div class="knopfreihe"><button type="button" class="knopf" data-a="dlg-close">Abbrechen</button></div>`);
}

export function reviewDialog(ctx, q) {
  const { state } = ctx;
  const done = M.reviewDone(state, q);
  const gs = M.goals(state, { all: true });
  if (done) {
    const items = gs.map((g) => {
      const it = (state.collections.reviewItems || {})[`Q${q}|${g.id}`];
      return it && !it.deleted ? `<li><span class="schritt-text">${esc(g.title)}</span><span class="tag">${esc(it.decision)}</span></li>` : '';
    }).join('');
    return dlgFrame(`Quartals-Check Q${q}`, `<p class="leise">Erledigt. Deine Entscheidungen:</p><ul class="schritt-liste" style="margin-top:8px">${items || '<li class="leise">Keine Einträge.</li>'}</ul>`);
  }
  const active = gs.filter((g) => g.status !== 'losgelassen');
  let body = `<p class="leise" style="margin-bottom:10px">Pro Ziel: behalten, kleiner machen oder loslassen. Loslassen ist kein Scheitern – es macht Platz.</p>
    <form class="formular" data-form="review" data-q="${q}">`;
  for (const g of active) {
    body += `<fieldset class="karte" style="margin:0">
      <legend class="sr">${esc(g.title)}</legend>
      <p style="font-weight:600">${esc(g.title)}</p>
      ${g.placeholder ? `<label class="feld" style="margin-top:8px">Ziel jetzt festlegen (als Ja/Nein-Satz)<input name="fix-${g.id}" maxlength="200" placeholder="${g.kind === 'meilenstein' ? 'Ich bin … gelaufen.' : ''}"></label>` : ''}
      ${g.timeframeOpen ? `<div class="feld" style="margin-top:8px">Zeitraum festlegen<div class="wahl">${[1, 2, 3, 4].map((x) => `<label><input type="checkbox" name="q-${g.id}" value="${x}" ${(g.quarters || []).includes(x) ? 'checked' : ''}> Q${x}</label>`).join('')}</div></div>` : ''}
      <div class="wahl">
        <label><input type="radio" name="d-${g.id}" value="behalten" checked> behalten</label>
        <label><input type="radio" name="d-${g.id}" value="kleiner"> kleiner machen</label>
        <label><input type="radio" name="d-${g.id}" value="loslassen"> loslassen</label>
      </div>
      <label class="feld" style="margin-top:8px">Neue Formulierung (nur bei „kleiner machen“)<input name="t-${g.id}" maxlength="200" value="${esc(g.title)}"></label>
    </fieldset>`;
  }
  if (q === 1) {
    const ich = M.areas(state).find((a) => /ich/i.test(a.name)) || M.areas(state)[0];
    body += `<fieldset class="karte" style="margin:0"><legend class="sr">Bücherziel</legend><p style="font-weight:600">Bücherziel (optional)</p>
      <label class="feld" style="margin-top:8px">Als Satz, z. B. „Ich habe 2027 mindestens 6 Bücher gelesen.“<input name="books" maxlength="200"></label>
      <input type="hidden" name="booksArea" value="${ich ? ich.id : ''}"></fieldset>`;
  }
  body += `<button type="submit" class="knopf haupt">Quartals-Check abschließen</button></form>`;
  return dlgFrame(`Quartals-Check Q${q}`, body);
}

function designCard() {
  if (!window.design) return ''; // alte index.html aus dem Cache (einmalig nach dem Update möglich)
  const now = window.design.wahl();
  return `<section class="karte"><h3>Design</h3>
      <div class="modus breit" role="group" aria-label="Design" style="margin-top:10px">${[['hell', 'Hell'], ['dunkel', 'Dunkel'], ['auto', 'Wie Gerät']].map(([id, name]) =>
        `<button type="button" class="${now === id ? 'an' : ''}" data-a="design" data-design="${id}" aria-pressed="${now === id}">${name}</button>`).join('')}</div></section>`;
}

function whoopSettings(ctx, set) {
  const w = ctx.whoop;
  if (!set.notionUrl) return '';
  return `<section class="karte"><h3>WHOOP</h3>
      <p class="leise" style="margin:6px 0 10px">${w.on ? 'Verbunden. Die Werte werden beim Öffnen frisch geholt und nicht gespeichert.' : 'Läuft über dieselbe Brücke wie Notion. Diese Adresse trägst du bei WHOOP als „Redirect URL“ ein:'}</p>
      ${w.on ? '' : `<label class="feld" style="margin-bottom:10px">Redirect URL<input class="eingabe" readonly value="${esc(set.notionUrl)}"></label>`}
      ${w.error ? `<p class="hinweis-fehler klein" style="margin-bottom:10px">${esc(w.error)}</p>` : ''}
      <div class="knopfreihe">${w.on ? '<button type="button" class="knopf klein" data-a="whoop-connect">Neu verbinden</button><button type="button" class="knopf gefahr klein" data-a="whoop-disconnect">Trennen</button>'
        : '<button type="button" class="knopf" data-a="whoop-copy">Adresse kopieren</button><button type="button" class="knopf haupt" data-a="whoop-connect">Mit WHOOP verbinden</button>'}</div></section>`;
}

const PUSH_TEXT = {
  on: 'Eingeschaltet auf diesem Gerät. Die Nachricht kommt morgens ab 7 Uhr, sobald der Brief da ist. Ein Tipp darauf öffnet ihn hier.',
  off: 'Sagt dir morgens ab 7 Uhr Bescheid, sobald der Morning Brief da ist. Ein Tipp auf die Nachricht öffnet ihn hier.',
  denied: 'Benachrichtigungen sind für diese App gesperrt. Bitte in den Einstellungen deines Geräts erlauben (iPhone: Einstellungen → Mitteilungen → Ziele 2027).',
  none: 'Hier nicht möglich. Auf dem iPhone geht es nur in der App vom Home-Bildschirm, nicht in Safari.',
};
function pushSettings(ctx, set) {
  if (!set.notionUrl) return '';
  const p = ctx.push;
  return `<section class="karte"><h3>Benachrichtigung zum Morning Brief</h3>
      <p class="leise" style="margin:6px 0 10px">${PUSH_TEXT[p.status]}</p>
      ${p.status === 'on' && p.timer === false ? '<p class="hinweis-fehler klein" style="margin-bottom:10px">Im Google-Skript fehlt noch der Zeitplan: dort einmal die Funktion „einrichten“ ausführen.</p>' : ''}
      ${p.status === 'on' ? '<div class="knopfreihe"><button type="button" class="knopf" data-a="push-test">Test schicken</button><button type="button" class="knopf gefahr klein" data-a="push-off">Ausschalten</button></div>'
        : p.status === 'off' ? '<button type="button" class="knopf haupt" data-a="push-on">Einschalten</button>' : ''}</section>`;
}

export function settingsDialog(ctx) {
  const { sync, account, conflicts, testMode, diag } = ctx;
  const set = M.settings(ctx.state);
  if (ctx.demo) {
    return dlgFrame('Einstellungen', `${designCard()}<section class="karte"><h3>Demo</h3>
      <p class="leise" style="margin:6px 0 10px">In der Demo sind Konto, Sync, Notion und Backup ausgeschaltet. Deine echten Daten werden hier nicht geladen.</p>
      <button type="button" class="knopf haupt" data-a="demo-exit">Demo beenden</button></section>`);
  }
  return dlgFrame('Einstellungen', `${designCard()}
    <section class="karte"><h3>Google-Konto und Sync</h3>
      <p class="leise" style="margin:6px 0 10px">${account ? `Verbunden mit ${esc(account.email)}` : 'Noch nicht verbunden.'} · Status: ${esc(sync.text)}</p>
      <div class="knopfreihe">
        ${testMode ? '<p class="leise">Im Testmodus ist der Sync aus.</p>' : `
        <button type="button" class="knopf haupt" data-a="login">${account ? 'Neu anmelden' : 'Mit Google verbinden'}</button>
        <button type="button" class="knopf" data-a="sync-now">Jetzt synchronisieren</button>
        ${account ? '<button type="button" class="knopf gefahr klein" data-a="logout">Abmelden</button>' : ''}`}
      </div></section>
    ${ctx.t < D.START ? `<section class="karte"><h3>Probelauf im Dezember</h3>
      <p class="leise klein" style="margin:4px 0 8px">${D.probeActive() ? 'Läuft: Alles zählt schon ab 1. Dezember mit und startet am 1. Januar neu bei null.' : 'Die App schon vor dem 1. Januar richtig benutzen. Ab 1. Januar zählt dann nur noch 2027.'}</p>
      <button type="button" class="knopf" data-a="probe-info">${D.probeActive() ? 'Probelauf ansehen oder beenden' : 'Probelauf starten'}</button></section>` : ''}
    ${testMode ? '' : `<section class="karte"><h3>Demo zum Vorzeigen</h3>
      <p class="leise klein" style="margin:4px 0 8px">Öffnet die App mit einer erfundenen Person und Beispieldaten bis Mitte Juni. Deine Ziele und Daten sind dort nicht sichtbar.</p>
      <button type="button" class="knopf" data-a="demo-open">Demo öffnen</button></section>`}
    <section class="karte"><h3>Notion-Aufgaben</h3>
      <p class="leise" style="margin:6px 0 8px">Zeigt deine heute fälligen und überfälligen Notion-Aufgaben unter „Heute“. Dafür braucht es die Notion-Brücke (ein kleines Google-Skript in deinem Konto). Hier die Adresse des Skripts eintragen, sie endet auf <code>/exec</code>.</p>
      <label class="feld">Adresse der Notion-Brücke<input class="eingabe" data-notion-url value="${esc(set.notionUrl || '')}" placeholder="https://script.google.com/macros/s/…/exec" inputmode="url" autocomplete="off" spellcheck="false"></label>
      ${ctx.notion && ctx.notion.error ? `<p class="hinweis-fehler klein" style="margin-top:6px">${esc(ctx.notion.error)}</p>` : ''}
      ${testMode ? '<p class="leise klein" style="margin-top:6px">Im Testmodus ist Notion aus.</p>' : ''}
    </section>
    ${testMode ? '' : whoopSettings(ctx, set) + pushSettings(ctx, set)}
    <section class="karte"><h3>Backup</h3>
      ${backupDue(ctx) ? '<p class="hinweis-fehler klein" style="margin:6px 0">Dein letztes Backup ist über 30 Tage her. Sicher deine Daten als Datei, z. B. in iCloud oder OneDrive.</p>' : ''}
      <p class="leise" style="margin:6px 0 10px">Letztes Backup: ${set.lastExportAt ? esc(new Date(set.lastExportAt).toLocaleDateString('de-DE')) : 'noch keins'}. Beim Import wählst du: zusammenführen (Neueres gewinnt) oder Backup wiederherstellen (Stand aus der Datei gewinnt).</p>
      <div class="knopfreihe">
        <button type="button" class="knopf" data-a="export">Backup exportieren</button>
        <button type="button" class="knopf" data-a="import">Datei importieren</button>
      </div></section>
    ${conflicts.length ? `<section class="karte"><h3>Konflikte</h3><p class="leise" style="margin:6px 0">Diese Einträge wurden auf zwei Geräten unterschiedlich geändert. Behalten wurde die neuere Version.</p>
      <ul class="schritt-liste">${conflicts.map((c, i) => `<li><span class="schritt-text">${esc(c.label)}</span>
        <button type="button" class="knopf klein" data-a="conflict-restore" data-i="${i}">Andere Version</button></li>`).join('')}</ul>
      <div class="knopfreihe" style="margin-top:8px"><button type="button" class="knopf klein" data-a="conflict-clear">Liste leeren</button></div></section>` : ''}
    <section class="karte"><h3>Diagnose</h3>
      <dl style="display:grid;grid-template-columns:max-content 1fr;gap:4px 12px;font-size:13px;margin:8px 0 0">
        ${Object.entries(diag).map(([k, v]) => `<dt class="leise">${esc(k)}</dt><dd style="margin:0;word-break:break-word">${esc(v)}</dd>`).join('')}
      </dl>
      <p class="leise klein" style="margin-top:10px"><a href="datenschutz.html">Datenschutz</a></p>
    </section>`);
}
