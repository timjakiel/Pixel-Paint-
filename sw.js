// Keeps a copy of the app on the phone so it opens without internet.
// Change VERSION every time any file changes, or phones keep the old app.
const VERSION = '5.1';
const CACHE = `pixel-paint-${VERSION}`;
const FILES = [
  './', 'style.css', 'converter.js', 'shapes.js', 'puzzle.js', 'store.js', 'boards.js', 'painter.js', 'finish.js', 'gift.js', 'app.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

// The new version takes over once the old one is fully closed.
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith('pixel-paint-') && k !== CACHE).map((k) => caches.delete(k)))));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const want = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(want)).then((hit) => hit ?? fetch(e.request)));
});
