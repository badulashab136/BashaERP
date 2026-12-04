// Minimal service worker — exists only so the app meets Chrome's PWA
// installability criteria (a registered service worker with a fetch
// handler). It deliberately does NOT cache anything: this is a live,
// Supabase-backed app, and caching responses here risks showing stale
// data or a stale build. Every request just passes straight through to
// the network, unchanged.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request));
});
