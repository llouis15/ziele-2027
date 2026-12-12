// Pomodoro-Timer. Rechnet mit dem Endzeitpunkt, damit er nach Hintergrund/Sperre wieder stimmt.
// Der Zustand liegt nur auf diesem Gerät (localStorage), nicht in Drive.

import { loadJSON, saveJSON } from './store.js';

const KEY = 'timer';
let wakeLock = null;
let audioCtx = null;
let tickHandle = null;
let onChange = () => {};
let onFinish = () => {};

function defaults(workMin) {
  return { mode: 'arbeit', running: false, endAt: 0, remainingMs: workMin * 60_000, stepId: null };
}

export function timerState(workMin = 25) {
  return loadJSON(KEY, null) || defaults(workMin);
}

function save(s) { saveJSON(KEY, s); }

export function remaining(s) {
  return s.running ? Math.max(0, s.endAt - Date.now()) : s.remainingMs;
}

export function fmt(ms) {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function init({ change, finish }) {
  onChange = change;
  onFinish = finish;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const s = timerState();
      if (s.running) { requestWakeLock(); checkEnd(); }
    }
  });
  const s = timerState();
  if (s.running) startTicking();
}

function startTicking() {
  clearInterval(tickHandle);
  tickHandle = setInterval(() => { checkEnd(); onChange(); }, 500);
}

function checkEnd() {
  const s = timerState();
  if (!s.running || Date.now() < s.endAt) return;
  const finished = s.mode;
  s.running = false;
  s.remainingMs = 0;
  save(s);
  clearInterval(tickHandle);
  releaseWakeLock();
  beep();
  onFinish(finished, s);
  onChange();
}

export function start(workMin, pauseMin, stepId) {
  unlockAudio();
  const s = timerState(workMin);
  if (stepId !== undefined) s.stepId = stepId;
  if (s.remainingMs <= 0) s.remainingMs = (s.mode === 'arbeit' ? workMin : pauseMin) * 60_000;
  s.running = true;
  s.endAt = Date.now() + s.remainingMs;
  save(s);
  requestWakeLock();
  startTicking();
  onChange();
}

export function pause() {
  const s = timerState();
  if (!s.running) return;
  s.remainingMs = Math.max(0, s.endAt - Date.now());
  s.running = false;
  save(s);
  clearInterval(tickHandle);
  releaseWakeLock();
  onChange();
}

export function reset(workMin, pauseMin, mode) {
  const s = timerState(workMin);
  s.mode = mode || s.mode;
  s.running = false;
  s.remainingMs = (s.mode === 'arbeit' ? workMin : pauseMin) * 60_000;
  save(s);
  clearInterval(tickHandle);
  releaseWakeLock();
  onChange();
}

export function setStep(stepId) {
  const s = timerState();
  s.stepId = stepId;
  save(s);
  onChange();
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { wakeLock = null; }
}

function releaseWakeLock() {
  try { if (wakeLock) wakeLock.release(); } catch (e) { /* egal */ }
  wakeLock = null;
}

function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { audioCtx = null; }
}

function beep() {
  try {
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime;
    [0, 0.35, 0.7].forEach((off) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t0 + off);
      g.gain.exponentialRampToValueAtTime(0.3, t0 + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.25);
      o.connect(g).connect(audioCtx.destination);
      o.start(t0 + off);
      o.stop(t0 + off + 0.3);
    });
  } catch (e) { /* kein Ton möglich */ }
  try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) { /* egal */ }
}
