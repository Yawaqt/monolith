// Monolith 40k – small service worker so the site can be installed as an app and opens without network.
// Pages: network first (always fresh), cached copy only when offline. Versioned files (?v=…) and fonts: cache first.
// Requests to other hosts (Supabase, BCP, images from storage) are never touched.
const CACHE = 'monolith-v1';
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', './index.html', './assets/style.css', './assets/icon-192.png'])).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return;
  const versioned = url.search.includes('v=') || url.pathname.includes('/fonts/') || url.pathname.endsWith('.png') || url.pathname.endsWith('.svg');
  if (versioned) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; })));
    return;
  }
  e.respondWith(fetch(req).then(res => { if (res.ok && (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/'))) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; })
    .catch(() => caches.match(req).then(hit => hit || caches.match('./index.html'))));
});
