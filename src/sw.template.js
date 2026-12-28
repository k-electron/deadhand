// Deadhand's offline copy. vite.config.ts fills in the two constants and writes the result to dist/sw.js.
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `deadhand-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      await cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })));
      // Mid-deploy an edge server can still hand out the previous page, which would ask for files this copy lacks.
      const page = await (await cache.match('/')).text();
      const entry = FILES.find((f) => /^\/assets\/index-.*\.js$/.test(f));
      if (!page.includes(entry)) throw new Error('page and files are from different builds');
    } catch (err) {
      await caches.delete(CACHE);
      throw err;
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // The copy before this one stays: a page still open on it may yet ask for one of its files.
    const mine = (await caches.keys()).filter((k) => k.startsWith('deadhand-') && k !== CACHE);
    await Promise.all(mine.slice(0, -1).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => { if (event.data === 'take-over') void self.skipWaiting(); });

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    if (url.pathname !== '/' && url.pathname !== '/index.html') return;
    event.respondWith(caches.open(CACHE).then((c) => c.match('/')).then((hit) => hit ?? fetch(request)));
    return;
  }
  event.respondWith((async () => {
    const own = await (await caches.open(CACHE)).match(request, { ignoreSearch: true });
    return own ?? (await caches.match(request, { ignoreSearch: true })) ?? fetch(request);
  })());
});
