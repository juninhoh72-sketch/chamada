const cachePrefix = 'caderno-chamada:' + self.registration.scope + ':';
const cacheName = cachePrefix + '2.1';
const appFiles = ['./','./index.html','./app.js','./drive.js','./style.css','./app.webmanifest','./icon-192.png','./icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    appFiles.map(file => new Request(new URL(file, self.registration.scope), { cache: 'reload' }))
  )).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names
    .filter(name => name.startsWith(cachePrefix) && name !== cacheName)
    .map(name => caches.delete(name))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
  const file = new URL(event.request.url);
  const home = new URL('./index.html', self.registration.scope);
  const isAppHome = event.request.mode === 'navigate' &&
    (file.pathname === new URL(self.registration.scope).pathname || file.pathname === home.pathname);
  event.respondWith(caches.open(cacheName).then(async cache => {
    const stored = await cache.match(isAppHome ? home.href : event.request);
    return stored || fetch(event.request);
  }));
});
