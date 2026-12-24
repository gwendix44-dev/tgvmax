// Places libres : fonctionne hors ligne (quai, train). Réseau d'abord, copie locale en secours.
const CACHE = 'places-libres-v14';
const SHELL = ['./', 'index.html', 'app.js', 'materials.js', 'three.bundle.js', 'view3d.js', 'render.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'version.json', 'fonts/barlow-400.woff2', 'fonts/barlow-500.woff2', 'fonts/barlow-600.woff2', 'fonts/barlow-700.woff2', 'fonts/barlowc-600.woff2', 'fonts/barlowc-700.woff2', 'fonts/barlowc-800.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('places-libres-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('.xpi')) return;
  e.respondWith(fetch(req, { cache: 'no-cache' }).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); } return r; }).catch(() => caches.match(req, { ignoreSearch: true })));
});
