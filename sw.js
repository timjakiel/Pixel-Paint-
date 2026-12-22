// Keeps a copy of the app on the phone so it opens without internet.
// Change VERSION here and in app.js every time any file changes, or phones keep
// the old app.
const VERSION = '6.5';
const CACHE = `pixel-paint-${VERSION}`;
const FILES = [
  './', 'style.css', 'converter.js', 'shapes.js', 'puzzle.js', 'store.js', 'boards.js', 'hints.js', 'music.js', 'ads.js', 'painter.js', 'fireworks.js', 'finish.js', 'gift.js', 'app.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
];

self.addEventListener('install', (e) => {
  // The ?v= makes sure no server in between hands back an older copy.
  const get = async (c, f) => {
    const res = await fetch(`${f}?v=${VERSION}`, { cache: 'reload' });
    if (!res.ok) throw new Error(`Missing ${f}`);
    await c.put(f, res);
  };
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.all(FILES.map((f) => get(c, f))))
    // Take over at once instead of waiting for the app to close, because an iPhone
    // may never count it as closed. The open app has already loaded everything it
    // needs, so it carries on undisturbed and the next opening gets this version.
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith('pixel-paint-') && k !== CACHE).map((k) => caches.delete(k)))));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const want = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(want)).then((hit) => hit ?? fetch(e.request)));
});
