// Offline support for the web version. Always tries the network first, so a new version shows up
// right away, and falls back to the saved copy when there's no connection.
// Bump CACHE when releasing changes so old files are cleared.
const CACHE = 'loop-rider-v3.3';
const FILES = [
  './', 'index.html', 'manifest.webmanifest',
  'droid.js', 'shared.js', 'audio.js', 'song-worklet.js', 'valley.js', 'space.js', 'classic.js', 'game.js', 'menu.js', 'main.js',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'sounds/sfx_hop.wav', 'sounds/sfx_score.wav', 'sounds/sfx_crash.wav', 'sounds/sfx_best.wav', 'sounds/sfx_magic.wav',
  'sounds/sfx_jump.wav', 'sounds/space_song.mp3',
  'sounds/piano_48.wav', 'sounds/piano_54.wav', 'sounds/piano_60.wav', 'sounds/piano_66.wav', 'sounds/piano_72.wav',
  'sounds/piano_78.wav',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())
    // A page still showing the old version reloads into the new one.
    .then(() => self.clients.matchAll({ type: 'window' }))
    .then((pages) => pages.forEach((p) => { try { p.navigate(p.url); } catch (err) { /* not supported */ } })));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      const cached = await cache.match(e.request, { ignoreSearch: true });
      if (cached) return cached;
      throw err;
    }
  })());
});
