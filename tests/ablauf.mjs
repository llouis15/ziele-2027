// Tipp auf die Benachrichtigung in allen Lagen. Jeder Fall startet die App in einem eigenen Prozess.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const child = fileURLToPath(new URL('./ablauf-kind.mjs', import.meta.url));
const run = (name) => new Promise((resolve) => {
  execFile(process.execPath, [child, name], { timeout: 20_000 }, (e, stdout, stderr) => {
    try { resolve(JSON.parse(stdout)); } catch (x) { resolve([{ kaputt: String(stderr || e).slice(0, 300) }]); }
  });
});
const today = (r) => r.offen && r.inhalt === 'heute' && !r.wunsch;
const jumped = (r) => r.spruenge === 1 && r.wunsch && !r.offen; // Wunsch übersteht den Sprung zu Google

const CASES = [
  ['warm-gueltig', 'App offen, angemeldet: Brief geht auf', (r) => today(r[0])],
  ['warm-abgelaufen', 'über Nacht abgelaufen: Wunsch übersteht den Sprung', (r) => jumped(r[0])],
  ['warm-abgelaufen-zuerst', 'dasselbe, Tipp kommt zuerst an', (r) => jumped(r[0])],
  ['warm-abgelaufen-spaet', 'dasselbe, Tipp kommt spät an', (r) => jumped(r[0])],
  ['warm-gueltig-briefoffen', 'Brief von gestern noch offen: wird ersetzt', (r) => today(r[0])],
  ['warm-abgelaufen-briefoffen', 'Brief von gestern offen und abgelaufen: springt', (r) => jumped(r[0])],
  ['warm-gueltig-einstellungen', 'Einstellungen offen: Brief kommt nach dem Schließen', (r) => r[0].offen && r[0].inhalt === 'anderes' && r[0].wunsch && today(r[1])],
  ['warm-abgelaufen-einstellungen', 'Einstellungen offen und abgelaufen: springt nach dem Schließen', (r) => r[0].spruenge === 0 && r[0].wunsch && jumped(r[1])],
  ['warm-gueltig-drive500', 'Drive gestört: Brief kommt trotzdem', (r) => today(r[0])],
  ['warm-gueltig-drive401', 'Schlüssel ungültig geworden: springt', (r) => jumped(r[0])],
  ['warm-gueltig-notionfehler', 'Notion gestört: sagt das auch', (r) => r[0].offen && r[0].inhalt === 'gestern' && r[0].fehler && !r[0].wunsch],
  ['warm-gueltig-offline', 'offline: sagt das auch', (r) => r[0].offen && r[0].fehler],
  ['kalt-gueltig', 'App neu gestartet: Brief geht auf', (r) => today(r[0])],
  ['kalt-abgelaufen', 'neu gestartet und abgelaufen: springt', (r) => jumped(r[0])],
  ['kalt-gescheitert', 'Anmeldung nötig: Wunsch bleibt, Hinweis erscheint', (r) => !r[0].offen && r[0].wunsch && /mit Google verbinden/.test(r[0].toast)],
  ['kalender-veraltet', 'Kalender veraltet: nur der aktuelle Termin bekommt den Haken', (r) => r[0].haken.join() === 'Handball' && r[0].laden === 1 && r[0].schreiben <= 2],
  ['kalender-neu', 'Kalender schaltet sich ein und WHOOP hakt ab, ohne Dauer-Sync', (r) => r[0].an && r[0].haken.join() === 'Handball' && r[0].schreiben <= 2],
  ['kalender-neu-lauf', 'Lauf aus WHOOP wird einmal übernommen, ohne Dauer-Sync', (r) => r[0].km.join() === '8' && r[0].schreiben <= 2],
  ['kalender-neu-altesskript', 'altes Skript: Kalender bleibt aus, nichts geht kaputt', (r) => !r[0].an && r[0].haken.length === 0 && r[0].laden === 1],
];

export async function runFlowTests(ok) {
  for (let i = 0; i < CASES.length; i += 4) { // höchstens vier Prozesse gleichzeitig
    const part = CASES.slice(i, i + 4);
    const results = await Promise.all(part.map(([name]) => run(name)));
    part.forEach(([name, label, check], n) => {
      let good = false;
      try { good = !!check(results[n]); } catch (e) { /* Ergebnis fehlt */ }
      ok(good, `Ablauf: ${label}${good ? '' : ` (${name}: ${JSON.stringify(results[n])})`}`);
    });
  }
}
