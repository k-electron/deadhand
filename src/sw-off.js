// The off switch: a build made with OFFLINE=off ships this as sw.js. It removes every offline copy and itself,
// so each visit after that comes straight from the server. Never deploy without an sw.js: old copies would stay.
self.addEventListener('install', () => { void self.skipWaiting(); });
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('deadhand-')) await caches.delete(k);
    await self.registration.unregister();
  })());
});
