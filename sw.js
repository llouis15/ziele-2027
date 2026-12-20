// Service Worker: App offline verfügbar machen.
// Strategie: zuerst Netz (immer aktuell), bei Funkloch nach 3 s der gespeicherte Stand.
// Google-Anmeldung und Drive-API werden nie zwischengespeichert.

const VERSION = 'v1.15.0';
const CACHE = `ziele2027-${VERSION}`;
const FONT_CACHE = 'ziele2027-fonts';
const SHELL = [
  './', './index.html', './styles.css', './app.js', './auth.js', './sync.js', './store.js', './config.js',
  './dates.js', './model.js', './stats.js', './timer.js', './views.js', './brief.js', './notion.js', './whoop.js', './push.js', './training.js', './demo.js', './datenschutz.html',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE && k !== FONT_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// Immer beim Server nachfragen (statt den Browser-Cache zu nehmen), damit nie alte und neue Dateien gemischt werden.
// Navigationsanfragen lassen sich nicht mit Optionen kopieren, daher dort nur die Adresse übernehmen.
function fresh(req) {
  return req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache' }) : new Request(req, { cache: 'no-cache' });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith((async () => {
      const cache = await caches.open(FONT_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      // Hängt die Verbindung, lieber Systemschrift zeigen als eine leere Seite
      try {
        const res = await withTimeout(fetch(req), 3000);
        if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
        return res;
      } catch (e) {
        return Response.error();
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return; // Google-Login/Drive: nicht anfassen

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await withTimeout(fetch(fresh(req)), 3000);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (e) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html');
        if (shell) return shell;
      }
      throw e;
    }
  })());
});

// ---------- Benachrichtigung zum Morning Brief ----------
// Die Nachricht kommt ohne Inhalt an. Jede muss sofort sichtbar werden, sonst entzieht das iPhone die Erlaubnis.
self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('Dein Morning Brief ist da', {
    body: 'Antippen öffnet ihn in der Ziele-App.', icon: './icons/icon-192.png', tag: 'brief',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Demo und Testmodus nicht anfassen
    const open = all.find((c) => { const u = new URL(c.url); return u.href.startsWith(self.registration.scope) && !/[?&](demo|testdatum)/.test(u.search) && !u.pathname.endsWith('datenschutz.html'); });
    if (open) {
      try { await open.focus(); open.postMessage({ typ: 'brief' }); return; } catch (e) { /* dann neu öffnen */ }
    }
    await self.clients.openWindow('./?brief');
  })());
});
