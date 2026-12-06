// Service Worker: App-Dateien cachen, damit FÄHRTE offline startet. API-Aufrufe gehen immer ins Netz.
const VERSION = 'faehrte-v1.0.0';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/config.js', 'js/db.js', 'js/coach.js',
  'js/engine/util.js', 'js/engine/vdot.js', 'js/engine/library.js', 'js/engine/plan.js', 'js/engine/readiness.js', 'js/engine/adapt.js',
  'js/sync/garmin.js', 'js/sync/strava.js', 'js/sync/merge.js',
  'js/ui/h.js', 'js/ui/onboarding.js', 'js/ui/today.js', 'js/ui/plan.js', 'js/ui/progress.js', 'js/ui/profile.js', 'js/ui/sheets.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Relay, Strava, Garmin, Fonts: Netz
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      const net = fetch(e.request).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    }),
  );
});
