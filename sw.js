// Offline support for the web version.
//
// - Always asks GitHub for the latest files first (skipping the browser's own 10-minute cache),
//   so a new version shows up the next time the game is opened, never mixed with old files.
// - Keeps a copy of every file it fetches, and uses that copy only when there's no connection.
// - Installs fast: only the small code files are fetched up front; the sounds are saved the first
//   time the game loads them (it loads them all at start), so offline still works afterwards.
//
// Bump CACHE when releasing changes so old copies are cleared.
const CACHE = 'loop-rider-v3.3.1';
const CORE = [
  './', 'index.html', 'manifest.webmanifest',
  'droid.js', 'shared.js', 'audio.js', 'song-worklet.js', 'valley.js', 'space.js', 'classic.js', 'game.js', 'menu.js', 'main.js',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
/** The first web version's cache: a phone that still has it is showing the old game right now. */
const FIRST_VERSION = 'loop-rider-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const fromFirstVersion = keys.includes(FIRST_VERSION);
    // Keep the sounds already saved by the previous 3.x version, so they needn't download again.
    const keep = await caches.open(CACHE);
    for (const k of keys) {
      if (k === CACHE) continue;
      if (k !== FIRST_VERSION) {
        const old = await caches.open(k);
        for (const req of await old.keys()) {
          if (req.url.includes('/sounds/') && !(await keep.match(req))) {
            const res = await old.match(req);
            if (res) await keep.put(req, res);
          }
        }
      }
      await caches.delete(k);
    }
    await self.clients.claim();
    // Only a page still showing the first version needs reloading into this one.
    if (fromFirstVersion) {
      const pages = await self.clients.matchAll({ type: 'window' });
      for (const p of pages) { try { p.navigate(p.url); } catch (err) { /* not supported */ } }
    }
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const saved = await cache.match(req, { ignoreSearch: true });
      if (saved) return saved;
      throw err;
    }
  })());
});
