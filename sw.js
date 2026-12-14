// Monolith 40k – service worker: the site installs as an app and opens without network.
// Own pages and data files: network first, the last copy when offline. Versioned files (?v=…), fonts, icons: cache first.
// Supabase: read requests of the data API (GET) network first with the last answer as offline fallback, public pictures cache first.
// Sign-in, writes and RPC calls are never cached. Signing out clears the data cache (message 'clear-data').
const CACHE = 'monolith-v3', DATA = 'monolith-data-v1', IMG = 'monolith-img-v1';
const SHELL = ['./', './index.html', './assets/style.css', './assets/icon-192.png', './assets/icon-512.png', './manifest.webmanifest', './assets/fonts/fonts.css'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => ![CACHE, DATA, IMG].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('message', e => { if (e.data === 'clear-data') caches.delete(DATA); });
const put = (name, req, res) => { if (res && res.ok) { const copy = res.clone(); caches.open(name).then(c => c.put(req, copy)).catch(() => {}); } return res; };
const netFirst = (name, req) => fetch(req).then(res => put(name, req, res)).catch(() => caches.match(req, { cacheName: name }).then(hit => hit || Promise.reject(new Error('offline'))));
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) {
    if (/\.supabase\.co$/.test(url.hostname)) {
      if (url.pathname.startsWith('/storage/v1/object/public/')) { e.respondWith(caches.open(IMG).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok) { c.put(req, res.clone()); trim(c, 300); } return res; })))); return; }
      if (url.pathname.startsWith('/rest/v1/') && !url.pathname.startsWith('/rest/v1/rpc/')) { e.respondWith(netFirst(DATA, req)); return; }
    }
    return;
  }
  const versioned = url.search.includes('v=') || /[?&]b=/.test(url.search) || /* game data stamped with its build */ url.pathname.includes('/fonts/') || /\.(png|svg|jpg|webp)$/.test(url.pathname);
  if (versioned) { e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => put(CACHE, req, res)))); return; }
  e.respondWith(fetch(req).then(res => put(CACHE, req, res)).catch(() => caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Promise.reject(new Error('offline'))))));
});
async function trim(c, max) { const ks = await c.keys(); for (let i = 0; i < ks.length - max; i++) await c.delete(ks[i]); }
