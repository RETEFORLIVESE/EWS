// Service worker dell'app EWS (v3): rende installabile ews-app.html con pagina offline pulita.
// Non mette mai in cache le chiamate /api e usa sempre la rete (cache solo come ripiego offline).
const CACHE = 'ews-app-v3';
const OFFLINE_HTML = '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · EWS</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#edf2fa;color:#0b1f42;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif;text-align:center}.box{max-width:340px;background:#fff;border:1px solid #d5dfef;border-top:4px solid #c9a227;border-radius:16px;padding:24px 20px;box-shadow:0 8px 24px rgba(4,28,84,.1)}h1{margin:0 0 8px;font-size:1.15rem;color:#043a96}p{margin:0 0 16px;color:#5b6c8b;font-size:.92rem}button{padding:11px 22px;border:0;border-radius:10px;background:#043a96;color:#fff;font:700 14px/1 inherit;cursor:pointer}</style></head><body><div class="box"><h1>Nessuna connessione</h1><p>Impossibile raggiungere questo portale EWS al momento. Controlla la rete e riprova.</p><button onclick="location.reload()">Riprova</button></div></body></html>';

const IMG_CACHE = 'ews-img-v1';
async function immagine(e, url) {
  const c = await caches.open(IMG_CACHE).catch(() => null);
  const old = c && await c.match(url);
  const scarica = async () => {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    /* salva solo risposte riuscite che sono davvero immagini */
    if (c && res.ok && /^image\//.test(res.headers.get('Content-Type') || '')) {
      const h = new Headers(res.headers);
      h.set('x-ews-data', String(Date.now()));
      await c.put(url, new Response(await res.clone().blob(), { headers: h })).catch(() => {});
    }
    return res;
  };
  if (!old) return scarica();
  if (Date.now() - Number(old.headers.get('x-ews-data')) > 86400000) e.waitUntil(scarica().catch(() => {}));
  return old;
}

self.addEventListener('install', e => { self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k.indexOf('ews-app-') === 0 && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  /* Immagini pubbliche del repository EWS: copia locale, rinnovata ogni 24 ore */
  if (r.method === 'GET' && r.destination === 'image' && u.origin === 'https://raw.githubusercontent.com' && u.pathname.indexOf('/RETEFORLIVESE/') === 0) {
    e.respondWith(immagine(e, u.href));
    return;
  }
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.indexOf('/api/') === 0) return;
  if (r.mode === 'navigate') {
    e.respondWith(
      fetch(r).then(res => {
        if (/\/ews-app\.html$/i.test(u.pathname)) {
          const c = res.clone();
          caches.open(CACHE).then(k => k.put(r, c));
        }
        return res;
      }).catch(() => caches.match(r).then(m => m || new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })))
    );
  }
});
