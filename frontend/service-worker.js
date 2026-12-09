const CACHE = 'urbango-shell-__BUILD_VERSION__'
const assets = new Set(__SHELL_ASSETS__)
const offlineRoutes = new Set(['/', '/ciudadano/reportar', '/ciudadano/borradores', '/ciudadano/reportes',
  '/cuadrilla', '/cuadrilla/ruta', '/cuadrilla/historial', '/cuadrilla/cambios'])

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll([...assets].map((path) => new Request(path, { cache: 'reload', credentials: 'omit' })))))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => key.startsWith('urbango-shell-') && key !== CACHE).map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || request.method !== 'GET' || request.headers.has('range')
      || url.pathname === '/api' || url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try { return await fetch(request) }
      catch {
        const cache = await caches.open(CACHE)
        const canOpen = offlineRoutes.has(url.pathname) || /^\/cuadrilla\/ordenes\/[^/]+$/.test(url.pathname)
        const fallback = canOpen ? '/index.html' : '/offline.html'
        return await cache.match(fallback) ?? Response.error()
      }
    })())
  } else if (!url.search && assets.has(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async (cache) => await cache.match(url.pathname) ?? fetch(request)))
  }
})

self.addEventListener('sync', (event) => {
  if (event.tag !== 'urbango-report-retry') return
  // The open application validates the account. This worker never reads drafts or credentials.
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then((clients) => {
    clients.forEach((client) => client.postMessage('urbango-report-retry'))
  }))
})
