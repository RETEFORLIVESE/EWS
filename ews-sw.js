// Service worker minimo dell'app EWS: rende installabile ews-app.html su iOS/Android/desktop.
// Non mette mai in cache le chiamate /api e usa sempre la rete (cache solo come ripiego offline sulla shell).
const CACHE = 'ews-app-v2';
self.addEventListener('install', e => { self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.indexOf('/api/') === 0) return;
  if (r.mode === 'navigate' && /\/ews-app\.html$/i.test(u.pathname)) {
    e.respondWith(
      fetch(r).then(res => {
        const c = res.clone();
        caches.open(CACHE).then(k => k.put(r, c));
        return res;
      }).catch(() => caches.match(r))
    );
  }
});
