// Darstellung: erzeugt HTML für Kopf, Reiter und Dialoge. Alle Nutzertexte laufen durch esc().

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
function ring(t) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const before = t < D.yearStart();
  const frac = before ? 0 : Math.min(1, D.daysElapsed(t) / 365);
  const n = D.daysUntilStart(t);
  const shown = Math.floor(frac * 100);
  const big = before ? String(n) : `${shown}%`;
  const top = before ? 'Start in' : '';
  const small = before ? (n === 1 ? 'Tag' : 'Tagen') : 'vom Jahr';
  const label = before ? `Start in ${n} ${n === 1 ? 'Tag' : 'Tagen'}` : `${shown} Prozent des Jahres vorbei`;
  return `<svg class="ring" width="70" height="70" viewBox="0 0 70 70" role="img" aria-label="${label}">
    <circle cx="35" cy="35" r="${r}" fill="none" stroke="#2C3E66" stroke-width="8"/>
    ${frac > 0 ? `<circle cx="35" cy="35" r="${r}" fill="none" stroke="#2F5BD3" stroke-width="8" stroke-linecap="round"
      stroke-dasharray="${(frac * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 35 35)"/>` : ''}
    ${top ? `<text x="35" y="25" text-anchor="middle" font-size="8" fill="#A9C4F5">${top}</text>` : ''}
    <text x="35" y="${top ? 40 : 37}" text-anchor="middle" font-size="16" font-weight="600" fill="#F3EDE2">${big}</text>
    <text x="35" y="${top ? 51 : 49}" text-anchor="middle" font-size="8" fill="#A9C4F5">${small}</text>
  </svg>`;
}

export function header(ctx) {
  const { state, t, tab, sync } = ctx;
  const pill = `<button type="button" class="pill ${sync.kind}" data-a="settings" aria-label="Sync-Status: ${esc(sync.text)}. Antippen synchronisiert und öffnet die Einstellungen">${esc(sync.text)}</button>`;
  if (tab !== 'dashboard') {
    const titles = { fokus: 'Fokus', bingo: 'Ziele-Bingo', roadmap: 'Roadmap' };
    return `<div class="kopf-innen"><div class="kopf-zeile"><div><div class="kopf-titel">${titles[tab]}</div><div class="wort">2027 · DISZIPLIN</div></div>${pill}</div></div>`;
  }
  const ar = S.activeRatio(state, t);
  const st = S.streak(state, t);
  const b = S.bingoStatus(state);
  return `<div class="kopf-innen">
    <div class="kopf-zeile">
      <div><div class="jahr">2027</div><div class="wort">DISZIPLIN</div></div>
      <div class="kopf-rechts">${pill}${ring(t)}</div>
    </div>
    <div class="kennzahlen">
      <div class="kz"><div class="kz-wert">${pct(S.overallProgress(state, t))}</div><div class="kz-name">Fortschritt</div></div>
      <div class="kz"><div class="kz-wert">${ar.active}/${ar.total}</div><div class="kz-name">aktive Tage</div>
        <div class="kz-zusatz" title="Serie mit Joker: ein verpasster Tag pro Woche unterbricht sie nicht">Serie ${st.current} · max ${st.longest}</div></div>
      <div class="kz"><div class="kz-wert">${S.stepsDoneCount(state)}</div><div class="kz-name">Teilschritte</div></div>
      <div class="kz"><div class="kz-wert">${b.marked}/24</div><div class="kz-name">Bingo</div></div>
    </div>
  </div>`;
}

// ---------- Dashboard ----------
function banners(ctx) {
  const { state, t, testMode, conflicts, hasData } = ctx;
  let h = '';
  if (testMode) {
    h += `<div class="hinweis warn"><b>Testmodus</b> · simuliertes Datum ${esc(D.fmtDay(t, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}. Getrennter Speicher, kein Sync mit Drive.</div>`;
  }
  const q = M.dueReview(state, t);
  if (q && hasData) {
    h += `<div class="hinweis"><b>Quartals-Check ${q}</b> ist fällig: Pro Ziel entscheidest du, ob du es behältst, kleiner machst oder loslässt.
      <div class="knopfreihe"><button type="button" class="knopf haupt klein" data-a="review" data-q="${q}">Quartals-Check starten</button></div></div>`;
  }
  const set = M.settings(state);
  if (hasData && !testMode && Date.now() - (set.lastExportAt || 0) > 30 * 86_400_000) {
    h += `<div class="hinweis">Monatliches Backup: Sicher deine Daten als Datei (z. B. in iCloud oder OneDrive).
      <div class="knopfreihe"><button type="button" class="knopf klein" data-a="export">Backup exportieren</button></div></div>`;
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

function tiles(ctx, day) {
  const { state } = ctx;
  let h = '';
  for (const g of M.habitGoals(state)) {
    const done = M.habitDone(state, g.id, day);
    h += `<button type="button" class="kachel ${done ? 'erledigt' : ''}" data-a="habit" data-id="${g.id}" data-day="${day}" aria-pressed="${done}">
      <span class="k-titel">${esc(g.habitLabel || g.title)}</span>
      <span class="k-sub">${done ? 'erledigt' : 'antippen = erledigt'}</span>
      <span class="k-haken" aria-hidden="true">${done ? '✓' : ''}</span></button>`;
  }
  const trainingGoal = M.goals(state).find((g) => g.kind === 'training');
  const sessions = M.sessionsForDay(state, day);
  sessions.forEach((s, i) => {
    h += `<div class="kachel-wrap ${s.done ? 'erledigt' : ''}">
      <button type="button" class="kachel ${s.done ? 'erledigt' : ''}" data-a="session" data-day="${day}" data-i="${i}" aria-pressed="${s.done}">
        <span class="k-titel">${esc(s.label)}</span>
        <span class="k-sub">Training${s.movedFrom ? ' · verschoben' : ''}</span>
        <span class="k-haken" aria-hidden="true">${s.done ? '✓' : ''}</span></button>
      <button type="button" class="kachel-mehr" data-a="session-menu" data-day="${day}" data-i="${i}" aria-label="Optionen für ${esc(s.label)}">⋯</button>
    </div>`;
  });
  if (trainingGoal && !M.trainingPlan(state, { all: true }).length) {
    h += `<button type="button" class="kachel leer" data-a="goal" data-id="${trainingGoal.id}">+ Trainingsplan anlegen</button>`;
  }
  return h || '<p class="leise">Keine Gewohnheiten angelegt.</p>';
}

function nextStepCard(ctx) {
  const { state, t, badDay } = ctx;
  const s = M.nextStep(state, { small: badDay, t });
  if (!s) {
    return `<div class="schritt-karte"><div class="s-label">Teilschritte</div><div class="s-text">Keine offenen Teilschritte</div>
      <div class="s-ziel">Neue Schritte legst du im Reiter Fokus oder in einem Ziel an.</div></div>`;
  }
  const g = M.getGoal(state, s.goalId);
  return `<div class="schritt-karte">
    <div class="s-label">${badDay ? 'Kleinster Schritt für heute' : 'Nächster Schritt'}</div>
    <div class="s-text">${esc(s.text)}</div>
    <div class="s-ziel">${esc(g ? g.title : '')}${s.size === 'gross' ? ' · Arbeitsblock' : ''}</div>
    <div class="knopfreihe">
      <button type="button" class="knopf haupt" data-a="step-done" data-id="${s.id}">Erledigt</button>
      <button type="button" class="knopf" data-a="step-skip" data-id="${s.id}">Überspringen</button>
      <button type="button" class="knopf" data-a="step-timer" data-id="${s.id}">Timer</button>
    </div>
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
  return `<div class="karte" style="margin-top:10px"><h3 style="margin-bottom:4px">Checks</h3>${h}</div>`;
}

function areasSection(ctx) {
  const { state, t } = ctx;
  const cache = {};
  let h = `<div class="abschnitt"><h2>Bereiche</h2><button type="button" class="link" data-a="area-add">+ Bereich</button></div>`;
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
      const tags = (g.placeholder ? '<span class="tag grau">Platzhalter</span>' : '') +
        (g.kind === 'meilenstein' && g.done ? '<span class="tag">erreicht</span>' : '');
      h += `<button type="button" class="ziel-zeile" data-a="goal" data-id="${g.id}">
        <div class="ziel-oben"><span class="ziel-titel">${esc(g.title)}${tags}</span><span class="ziel-pct">${p.pct == null ? '' : pct(p.pct)}</span></div>
        <div class="ziel-info">${esc(p.text)}</div>${p.pct == null ? '' : bar(p.pct)}</button>`;
    }
    h += `</section>`;
  }
  return h;
}

function dots(ctx) {
  const { state, t } = ctx;
  const act = S.activeDays(state);
  let h = '';
  for (const d of D.yearDays()) {
    const cls = act.has(d) ? 'aktiv' : d > t ? 'zukunft' : '';
    h += `<span class="punkt ${cls} ${d === t ? 'heute' : ''}" title="${esc(D.fmtDay(d))}"></span>`;
  }
  return `<div class="abschnitt"><h2>2027 in Punkten</h2></div>
    <div class="karte"><div class="punkte" role="img" aria-label="${act.size} aktive Tage von 365">${h}</div>
    <div class="legende"><span><span class="punkt aktiv"></span>etwas erledigt</span><span><span class="punkt"></span>vorbei</span><span><span class="punkt zukunft"></span>kommt noch</span></div></div>`;
}

export function dashboard(ctx) {
  const { t, showYesterday, badDay, hasData } = ctx;
  if (!hasData) return banners(ctx) + onboarding();
  const day = showYesterday ? D.addDays(t, -1) : t;
  const dayLabel = D.fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' });
  const before = t < D.yearStart();
  return `${banners(ctx)}
    <section aria-label="Heute">
      <div class="heute-kopf"><h2>${showYesterday ? 'Gestern' : 'Heute'} <span class="leise" style="font-weight:400">· ${esc(dayLabel)}</span></h2>
        <div class="heute-links">
          <button type="button" class="link" data-a="toggle-yesterday">${showYesterday ? 'Zurück zu heute' : 'Gestern nachtragen'}</button>
          ${showYesterday ? '' : `<button type="button" class="link" data-a="toggle-badday">${badDay ? 'Normaler Tag' : 'Schlechter Tag?'}</button>`}
        </div></div>
      ${before ? '<p class="leise klein" style="margin-top:4px">Gewohnheiten zählen ab 1. Januar. Teilschritte, die du schon vorher erledigst, zählen als Vorbereitung mit.</p>' : ''}
      <div class="kacheln">${tiles(ctx, day)}</div>
      ${showYesterday ? '' : nextStepCard(ctx) + dueChecksCard(ctx)}
    </section>
    ${areasSection(ctx)}
    ${dots(ctx)}`;
}

// ---------- Fokus ----------
export function fokus(ctx) {
  const { state } = ctx;
  const set = M.settings(state);
  const ts = ctx.timer;
  const step = ts.stepId ? M.allSteps(state).find((s) => s.id === ts.stepId && !s.deleted) : null;
  const goalsList = M.goals(state);
  let list = '';
  for (const g of goalsList) {
    const steps = M.stepsOfGoal(state, g.id);
    if (!steps.length) continue;
    list += `<div class="gruppe-titel">${esc(g.title)}</div><ul class="schritt-liste">`;
    for (const s of steps) {
      list += `<li><button type="button" class="haken" data-a="step-toggle" data-id="${s.id}" aria-label="${esc(s.text)} abhaken"></button>
        <span class="schritt-text">${esc(s.text)}${s.size === 'gross' ? ' <span class="tag">Arbeitsblock</span>' : s.size === 'klein' ? ' <span class="tag grau">klein</span>' : ''}</span>
        <button type="button" class="icon-knopf" data-a="timer-step" data-id="${s.id}" aria-label="Timer für diesen Schritt">◷</button></li>`;
    }
    list += '</ul>';
  }
  const opts = goalsList.map((g) => `<option value="${g.id}">${esc(g.title)}</option>`).join('');
  return `<section class="karte timer" aria-label="Pomodoro-Timer">
      <div class="modus" role="group" aria-label="Modus">
        <button type="button" class="${ts.mode === 'arbeit' ? 'an' : ''}" data-a="timer-mode" data-m="arbeit">Arbeit</button>
        <button type="button" class="${ts.mode === 'pause' ? 'an' : ''}" data-a="timer-mode" data-m="pause">Pause</button>
      </div>
      <div class="timer-zeit" id="timerZeit" aria-live="off">${fmtTimer(remaining(ts))}</div>
      <div class="timer-schritt">${step ? `Woran: ${esc(step.text)}` : 'Kein Schritt gewählt – tipp in der Liste auf ◷'}</div>
      <div class="knopfreihe">
        ${ts.running
          ? '<button type="button" class="knopf haupt" data-a="timer-pause">Pause</button>'
          : `<button type="button" class="knopf haupt" data-a="timer-start">${ts.remainingMs < (ts.mode === 'arbeit' ? set.pomodoroWork : set.pomodoroPause) * 60_000 && ts.remainingMs > 0 ? 'Weiter' : 'Start'}</button>`}
        <button type="button" class="knopf" data-a="timer-reset">Zurücksetzen</button>
      </div>
      <div class="einstellungen">
        <label>Arbeit <input type="number" min="1" max="180" step="1" inputmode="numeric" value="${esc(set.pomodoroWork)}" data-f="pomodoroWork" aria-label="Arbeitszeit in Minuten"> Min</label>
        <label>Pause <input type="number" min="1" max="60" step="1" inputmode="numeric" value="${esc(set.pomodoroPause)}" data-f="pomodoroPause" aria-label="Pausenzeit in Minuten"> Min</label>
      </div>
      <p class="leise klein" style="margin-top:12px">Während der Timer läuft, bleibt der Bildschirm an. Wird das iPhone gesperrt, kommt am Ende kein Ton – die Zeit stimmt aber, sobald du die App wieder öffnest.</p>
    </section>
    <div class="abschnitt"><h2>Offene Teilschritte</h2></div>
    <section class="karte">
      ${list || '<p class="leise">Keine offenen Teilschritte.</p>'}
      <hr class="trenner">
      <form class="formular" data-form="step-add">
        <label class="feld">Neuer Teilschritt<input name="text" required maxlength="200" placeholder="z. B. Fasse Kapitel 3 zusammen"></label>
        <div class="zweispaltig">
          <label class="feld">Ziel<select name="goal" required>${opts}</select></label>
          <label class="feld">Größe<select name="size"><option value="klein">klein</option><option value="mittel" selected>mittel</option><option value="gross">Arbeitsblock</option></select></label>
        </div>
        <button type="submit" class="knopf haupt" ${goalsList.length ? '' : 'disabled'}>Hinzufügen</button>
      </form>
    </section>`;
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
export function dlgFrame(title, body) {
  return `<div class="dlg-kopf"><h2 id="dlgTitel">${esc(title)}</h2><button type="button" class="dlg-zu" data-a="dlg-close" aria-label="Schließen">×</button></div>
    <div class="dlg-inhalt">${body}</div>`;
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

  // Checks
  if (freq) {
    const periods = M.checkPeriods(g).filter((pp) => M.periodOpensOn(pp) <= t);
    body += `<hr class="trenner"><h3>${freq === 'monat' ? 'Monats-Checks' : 'Wochen-Checks'}</h3>`;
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
    body += `<hr class="trenner"><h3>Wochenplan</h3><p class="leise klein" style="margin:4px 0 6px">Änderungen gelten ab heute, vergangene Wochen bleiben, wie sie waren.</p>
      <ul class="schritt-liste">${plan.map((e) => `<li>
        <select class="eingabe" style="width:auto" data-plan-f="weekday" data-id="${e.id}" aria-label="Wochentag">${wdOpts(e.weekday)}</select>
        <input class="eingabe" style="flex:1;min-width:0" value="${esc(e.label)}" data-plan-f="label" data-id="${e.id}" aria-label="Training" maxlength="60">
        <button type="button" class="icon-knopf" data-a="plan-del" data-id="${e.id}" aria-label="aus dem Plan nehmen">×</button></li>`).join('') || '<li class="leise">Noch keine Trainings im Plan.</li>'}</ul>
      <form class="formular" data-form="plan-add" style="margin-top:8px"><div style="display:flex;gap:8px">
        <select class="eingabe" name="weekday" style="width:auto" aria-label="Wochentag">${wdOpts(1)}</select>
        <input class="eingabe" name="label" required maxlength="60" placeholder="z. B. Laufen" aria-label="Training">
        <button type="submit" class="knopf haupt">+</button></div></form>
      <form class="formular" data-form="extra-add" style="margin-top:12px"><p class="leise klein">Zusätzliches Training eintragen (zählt als geplant):</p><div style="display:flex;gap:8px">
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
    ${g.kind === 'gewohnheit' ? `<label class="feld">Kurzname auf der Kachel<input data-goal-f="habitLabel" data-id="${g.id}" value="${esc(g.habitLabel || '')}" maxlength="30"></label>` : ''}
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
      <label class="feld">Kurzname auf der Kachel (nur bei Gewohnheiten)<input name="habitLabel" maxlength="30"></label>
      <button type="submit" class="knopf haupt">${n >= 3 ? 'Trotzdem anlegen' : 'Anlegen'}</button>
    </form>`);
}

export function sessionDialog(ctx, s) {
  return dlgFrame(s.label, `
    <p class="leise">${esc(D.fmtDay(s.day, { weekday: 'long', day: 'numeric', month: 'long' }))}${s.movedFrom ? ` · verschoben vom ${esc(D.fmtDay(s.movedFrom))}` : ''}</p>
    <div class="knopfreihe" style="margin-top:12px">
      <button type="button" class="knopf haupt" data-a="session-toggle-dlg">${s.done ? 'Doch nicht erledigt' : 'Erledigt'}</button>
      <button type="button" class="knopf gefahr" data-a="session-cancel">Für diesen Tag streichen</button>
    </div>
    <hr class="trenner">
    <form class="formular" data-form="session-move">
      <label class="feld">Auf einen anderen Tag verschieben<input type="date" name="day" required min="${D.addDays(D.today(), -1) < D.yearStart() ? D.yearStart() : D.addDays(D.today(), -1)}" max="${D.yearEnd()}" value="${D.addDays(s.day, 1)}"></label>
      <button type="submit" class="knopf">Verschieben</button>
    </form>
    <p class="leise klein" style="margin-top:10px">Gestrichen zählt nicht als geplant. Verschoben bleibt geplant – am neuen Tag.</p>`);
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

export function settingsDialog(ctx) {
  const { sync, account, conflicts, testMode, diag } = ctx;
  const set = M.settings(ctx.state);
  return dlgFrame('Einstellungen', `
    <section class="karte"><h3>Google-Konto und Sync</h3>
      <p class="leise" style="margin:6px 0 10px">${account ? `Verbunden mit ${esc(account.email)}` : 'Noch nicht verbunden.'} · Status: ${esc(sync.text)}</p>
      <div class="knopfreihe">
        ${testMode ? '<p class="leise">Im Testmodus ist der Sync aus.</p>' : `
        <button type="button" class="knopf haupt" data-a="login">${account ? 'Neu anmelden' : 'Mit Google verbinden'}</button>
        <button type="button" class="knopf" data-a="sync-now">Jetzt synchronisieren</button>
        ${account ? '<button type="button" class="knopf gefahr klein" data-a="logout">Abmelden</button>' : ''}`}
      </div></section>
    <section class="karte"><h3>Daten</h3>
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
