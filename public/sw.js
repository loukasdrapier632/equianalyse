// Service worker minimal pour l'installation PWA + un démarrage hors-ligne du
// shell. RÈGLE : on ne met JAMAIS en cache /api/* (données réelles PMU/stats),
// ni les requêtes cross-origin. Navigation = réseau d'abord (fallback shell),
// assets statiques = cache d'abord.
const CACHE = 'ea2-shell-v6'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  )
  self.clients.claim()
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return

  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((resp) => { const copy = resp.clone(); caches.open(CACHE).then((c) => c.put('/index.html', copy)); return resp })
        .catch(() => caches.match('/index.html'))
    )
    return
  }

  if (/\.(js|css|svg|png|webp|woff2?)$/.test(url.pathname)) {
    e.respondWith(
      caches.open(CACHE).then((c) =>
        c.match(e.request).then((r) => r || fetch(e.request).then((resp) => { c.put(e.request, resp.clone()); return resp }))
      )
    )
  }
})
