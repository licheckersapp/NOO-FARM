'use strict';
/* Offline support. The app's own files are kept on the device so the app opens with no signal.
   Data from the server (Supabase) is never stored here: it always comes fresh from the network.
   Raise VERSION on every release so phones pick up the new files. */
const VERSION = 'noo-v25';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'js/vendor/supabase-2.120.0.js', 'js/vendor/jsqr-1.4.0.js', 'js/vendor/leaflet-1.9.4.js', 'css/leaflet-1.9.4.css', 'js/vendor/qrcode-generator-1.4.4.js', 'js/config.js', 'js/db.js', 'js/outbox.js',
  'js/util.js', 'js/i18n.js', 'js/data.js', 'js/store.js', 'js/ui.js', 'js/files.js', 'js/scan.js', 'js/voice.js', 'js/gps.js', 'js/charts.js', 'js/v-home.js', 'js/v-livestock.js', 'js/animals.js', 'js/v-health.js', 'js/v-production.js',
  'js/v-money.js', 'js/v-people.js', 'js/v-tasks.js', 'js/v-equipment.js', 'js/v-library.js', 'js/v-map.js', 'js/v-checks.js', 'js/v-chat.js', 'js/v-audit.js', 'js/v-settings.js', 'js/reports.js', 'js/quick.js', 'js/history.js', 'js/install.js', 'js/app.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
/* Own files: show the saved copy at once, then refresh it in the background. Anything else goes straight to the network. */
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const saved = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then(res => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => saved || cache.match('index.html'));
    return saved || fresh;
  }));
});
