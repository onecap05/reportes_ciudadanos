import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const template = await readFile(new URL('../service-worker.js', import.meta.url), 'utf8')

test('El manifest declara UrbanGo, modo standalone e iconos reales para instalación', async () => {
  const manifest = JSON.parse(await readFile(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'))
  assert.equal(manifest.name, 'UrbanGo')
  assert.equal(manifest.display, 'standalone')
  assert.ok(manifest.icons.some(({ purpose }) => purpose === 'maskable'))
  for (const icon of manifest.icons) {
    const png = await readFile(new URL('../public' + icon.src, import.meta.url))
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), icon.sizes)
  }
})

test('El trabajador sirve recursos de la app sin conexión y deja intactas API, Range y teselas', async () => {
  const handlers = {}
  const precached = []
  const cache = { addAll: async (requests) => precached.push(...requests), match: async (path) => path }
  vm.runInNewContext(template.replace('__SHELL_ASSETS__', '["/index.html","/offline.html","/assets/app.js"]'), {
    self: { location: { origin: 'http://localhost' }, addEventListener: (name, callback) => { handlers[name] = callback } },
    caches: { open: async () => cache }, URL, Response,
    Request: (class { constructor(path, options) { this.path = path; this.options = options } }),
    fetch: async () => { throw new Error('Sin conexión') },
  })
  let result
  handlers.install({ waitUntil: (promise) => { result = promise } })
  await result
  assert.equal(precached.length, 3)
  assert.ok(precached.every((request) => request.options.credentials === 'omit'))
  function handle(path, { mode = 'cors', method = 'GET', headers = {} } = {}) {
    let response
    handlers.fetch({
      request: { url: new URL(path, 'http://localhost').href, method, mode, headers: new Headers(headers) },
      respondWith: (promise) => { response = promise },
    })
    return response
  }
  assert.equal(await handle('/ciudadano/reportar?draft=local', { mode: 'navigate' }), '/index.html')
  assert.equal(await handle('/cuadrilla', { mode: 'navigate' }), '/index.html')
  assert.equal(await handle('/cuadrilla/ruta', { mode: 'navigate' }), '/index.html')
  assert.equal(await handle('/cuadrilla/ordenes/local', { mode: 'navigate' }), '/index.html')
  assert.equal(await handle('/cuadrilla/notificaciones', { mode: 'navigate' }), '/offline.html')
  assert.equal(await handle('/assets/app.js'), '/assets/app.js')
  assert.equal(handle('/api/incidents/reports'), undefined)
  assert.equal(handle('/api/identity/browser/refresh', { method: 'POST' }), undefined)
  assert.equal(handle('/assets/app.js', { headers: { Range: 'bytes=0-20' } }), undefined)
  assert.equal(handle('https://maps.example.test/tile.png'), undefined)
})
