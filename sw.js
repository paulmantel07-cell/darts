// Mit Internet immer die neueste Version, ohne Internet die zuletzt geladene.
const C = 'wurflinie-11';
const F = ['./', 'index.html', 'engine.js', 'app.js', 'fb.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'barlow-400.woff2', 'barlow-500.woff2', 'barlow-600.woff2', 'barlow-condensed-600.woff2', 'barlow-condensed-700.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('wurflinie-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((e.request.mode === 'navigate' ? fetch(e.request) : fetch(e.request, { cache: 'no-cache' })).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(e.request, k))); } return r; }).catch(() => caches.open(C).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || Response.error())));
});
