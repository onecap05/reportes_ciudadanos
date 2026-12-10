// Production build, real Chrome network emulation and IndexedDB, local HTTP fixture for API failures.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const workerMode = process.argv.includes('--worker')
let owner = workerMode ? 'test-worker' : 'test-citizen'
const municipality = 'xalapa-test'
const planId = 'plan-xalapa'
const fixtureOrders = new Map()
const receipts = new Map()
const workRequests = []
const repairPhotos = []
const time = '2026-12-08T08:00:00Z'
const publicIncidentId = '6bdd34cc-0071-4a56-a000-6dc3a5397c71'
const resolvedReport = {
  id: 'resolved-report', incidentId: 'resolved-incident', municipalityId: municipality, status: 'Resolved',
  title: 'Bache reparado en la avenida', folio: 'RPT-RESUELTO', categoryCode: 'pothole',
  description: 'La reparación quedó registrada.', latitude: 19.54, longitude: -96.92, createdAt: time,
}
let confirmed = false
let visiblePlan = true
let allowWorker = true
function fixtureOrder(id) {
  return {
    id, incidentId: 'incident-' + id, municipalityId: municipality, workerId: 'test-worker', assignedBy: 'manager',
    status: 'Assigned', assignedAt: time, startedAt: null, finishedAt: null, updatedAt: time, progress: 0, revision: 1,
  }
}
fixtureOrders.set('order-active', fixtureOrder('order-active'))
fixtureOrders.set('order-cancelled', fixtureOrder('order-cancelled'))
fixtureOrders.set('order-reassigned', fixtureOrder('order-reassigned'))
const workerRoles = () => workerMode && allowWorker && owner === 'test-worker' ? [{ municipalityId: municipality, role: 'worker' }] : []
const submissions = []
const uploads = []
const publications = []
const profile = await mkdtemp(join(tmpdir(), 'urbango-pwa-'))
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  const json = (body, status = 200) =>
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  async function body() {
    const parts = []
    for await (const part of req) parts.push(part)
    return Buffer.concat(parts)
  }
  if (path === '/api/identity/browser/refresh') return owner
    ? json({ accessToken: 'test-grant', expiresIn: 3600, userId: owner, sessionId: 'test-session' }) : json({}, 401)
  if (path === '/api/identity/browser/login') {
    owner = 'test-citizen'
    return json({ accessToken: 'test-grant', expiresIn: 3600, userId: owner, sessionId: 'test-session' })
  }
  if (path === '/api/identity/me') return json({ id: owner, emailVerified: true, name: 'Cuenta', surname: 'Prueba', municipalRoles: workerRoles() })
  if (path === '/api/identity/municipalities/' + municipality + '/access') return workerRoles().length
    ? json({ municipalityId: municipality, roles: workerRoles() }) : json({}, 403)
  if (path === '/api/incidents/worker/municipalities/' + municipality + '/crews') return json([])
  if (path.startsWith('/api/incidents/worker/municipalities/')) {
    const [, scope, resource, id, action] = /municipalities\/([^/]+)\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?/.exec(path)
    if (scope !== municipality || !workerRoles().length) return json({}, 403)
    if (resource === 'routes') {
      const itinerary = { id: planId, municipalityId: municipality, workerId: owner, createdAt: time, publishedAt: time,
        state: 'Published', revision: 2 }
      if (!id) return json({ items: visiblePlan ? [itinerary] : [], nextOffset: null })
      if (!visiblePlan || id !== planId) return json({}, 404)
      const point = { latitude: 19.54, longitude: -96.92 }
      return json({ itinerary, needsReview: false, currentOrders: [{ orderId: 'order-active', incidentId: 'incident-order-active',
        categoryCode: 'pothole', status: 'Assigned' }], preview: { municipalityId: municipality, workerId: owner,
        start: point, end: null, criterion: 'efficient', calculatedAt: time, status: 'complete', fixedOrder: false, warnings: [],
        excludedOrders: [], legs: [{ distanceMeters: 200, travelDurationSeconds: 50 }], totalDistanceMeters: 200, travelDurationSeconds: 50,
        geometry: { type: 'LineString', coordinates: [[-96.93, 19.54], [-96.92, 19.54]] },
        stops: [{ sequence: 1, orderId: 'order-active', incidentId: 'incident-order-active', orderStatus: 'Assigned', position: point }],
      } })
    }
    if (!id || id === 'history') return json({ items: id ? [] : [...fixtureOrders.values()], nextOffset: null })
    const order = fixtureOrders.get(id)
    if (!order) return json({}, 404)
    if (req.method === 'GET' && action) return json({ items: [], nextOffset: null })
    if (req.method === 'GET') return json({ order, incident: { id: order.incidentId, municipalityId: municipality, categoryCode: 'pothole',
      status: order.status, latitude: 19.54, longitude: -96.92, createdAt: time, updatedAt: time, revision: 1 },
      problem: { description: 'Bache con indicaciones para atención', address: { street: 'Calle de prueba' } },
      latestObservation: 'Revisar acceso de peatones' })
    if (action === 'resolution-photo') {
      const revision = Number(new URL(req.url, 'http://localhost').searchParams.get('revision'))
      const file = /filename="([^"]+)"/.exec((await body()).toString('latin1'))?.[1]
      if (revision !== order.revision || order.status !== 'InProgress' || !file) return json({}, 409)
      repairPhotos.push({ id, revision, file })
      order.resolutionPhotoId = 'repair-photo'
      order.resolutionPhotoRevision = revision
      return json(order)
    }
    const input = JSON.parse(await body())
    const operation = req.headers['idempotency-key']
    workRequests.push({ operation, id, action, input })
    if (receipts.has(operation)) return json(order)
    if (order.revision !== input.revision || order.status === 'Cancelled') return json({ title: 'Revisión distinta' }, 409)
    if (action === 'complete' && order.resolutionPhotoRevision !== input.revision) return json({ title: 'Falta la foto.' }, 409)
    order.status = action === 'complete' ? 'Completed' : 'InProgress'
    order.progress = action === 'complete' ? 100 : action === 'progress' ? input.progress : order.progress
    order.revision++
    receipts.set(operation, input)
    if (receipts.size === 1) {
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': 1000 })
      res.write('{"id":')
      await delay(80)
      return res.destroy()
    }
    return json(order)
  }
  if (path.endsWith('/location')) return json({ municipalityId: municipality, addressStatus: 'suggested',
    address: { street: 'Calle sugerida', neighborhood: 'Centro', municipality: 'Xalapa', state: 'Veracruz' } })
  if (path.endsWith('/duplicate-candidates')) return json({ candidates: [{
    incidentId: publicIncidentId, categoryCode: 'pothole', distanceMeters: 120, status: 'Pending',
    title: 'Bache en una calle cercana', folio: 'RPT-COINCIDENCIA', address: { street: 'Calle cercana' },
  }] })
  if (path.endsWith('/suggestions')) return json({ suggestions: [{ code: 'pothole', name: 'Bache en vialidad', matchedTerms: ['bache'] }] })
  if (path === '/api/geo/municipalities') return json([{ id: 'xalapa-test', name: 'Xalapa', isActive: true }])
  if (path === '/api/incidents/reports' && req.method === 'GET') return json({ items: [resolvedReport], nextOffset: null })
  if (path === '/api/incidents/reports/resolved-report') return json(resolvedReport)
  if (path === '/api/incidents/reports/resolved-report/evidence') return json({ items: [
    { id: 'vid', kind: 'video', mimeType: 'video/webm', originalName: 'video.webm' },
    { id: 'photo', kind: 'image', mimeType: 'image/png', publiclyVisible: true, originalName: 'foto.png' },
  ] })
  if (path === '/api/incidents/reports/resolved-report/evidence/photo') {
    assert.equal(req.headers.authorization, 'Bearer test-grant')
    return res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB9sAAAAASUVORK5CYII=', 'base64'))
  }
  if (path === '/api/incidents/public/incidents/' + publicIncidentId) return json({
    ...resolvedReport, incidentId: publicIncidentId, status: 'Pending', report: { ...resolvedReport, address: null }, history: [],
  })
  if (path.startsWith('/api/community/incidents/') && path.endsWith('/confirmations')) confirmed = true
  if (path.startsWith('/api/community/incidents/') && (path.endsWith('/summary') || path.endsWith('/confirmations'))) {
    return json({ incidentId: publicIncidentId, isOpen: true, isAuthor: false, confirmedByMe: confirmed,
      confirmations: confirmed ? 4 : 3, priority: 'medium', revision: confirmed ? 2 : 1 })
  }
  if (path === '/api/incidents/reports' && req.method === 'POST') {
    const input = JSON.parse(await body())
    submissions.push({ key: req.headers['idempotency-key'], input, owner })
    if (submissions.length === 1) {
      // A truncated receipt prevents the browser from transparently replaying an unused connection.
      res.writeHead(201, { 'content-type': 'application/json', 'content-length': 1000 })
      res.write('{"id":')
      await delay(80)
      return res.destroy()
    }
    return json({ ...input, id: 'report-fixture', folio: 'FOLIO-PRUEBA-PWA', status: 'Pending' }, 201)
  }
  if (path === '/api/incidents/reports/report-fixture/evidence') {
    const file = /filename="([^"]+)"/.exec((await body()).toString('latin1'))?.[1]
    uploads.push(file)
    return file === 'video-offline.webm' && uploads.filter((name) => name === file).length === 1
      ? json({}, 503) : json({ id: file }, 201)
  }
  if (path.startsWith('/api/incidents/reports/report-fixture/evidence/') && path.endsWith('/publication')) {
    publications.push({ path, ...JSON.parse(await body()) })
    return publications.length === 1 ? json({}, 503) : json({ publiclyVisible: true })
  }
  if (path.startsWith('/api/')) return json([])
  const file = path.startsWith('/assets/') || extname(path) ? 'dist' + path : 'dist/index.html'
  const types = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png' }
  try { res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(await readFile(file)) }
  catch { res.destroy() }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const url = 'http://127.0.0.1:' + server.address().port
const chromePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const chrome = spawn(chromePath, ['--headless=new', '--no-first-run', '--disable-background-networking', '--disable-popup-blocking', '--enable-unsafe-swiftshader',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore', windowsHide: true })
chrome.on('error', (error) => console.error(error.message))

async function until(check, label) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (await check()) return
    await delay(100)
  }
  throw new Error(label)
}

let socket
let run
try {
  let debuggerPort
  await until(async () => {
    try { debuggerPort = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; return debuggerPort }
    catch { return false }
  }, 'Chrome DevTools')
  const tabs = await (await fetch('http://127.0.0.1:' + debuggerPort + '/json/list')).json()
  socket = new WebSocket(tabs[0].webSocketDebuggerUrl)
  await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }))
  const pending = new Map()
  let sequence = 0
  socket.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data)
    if (!pending.has(reply.id)) return
    const { resolve, reject } = pending.get(reply.id)
    pending.delete(reply.id)
    if (reply.error) reject(new Error(reply.error.message))
    else resolve(reply.result)
  })
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++sequence, { resolve, reject })
    socket.send(JSON.stringify({ id: sequence, method, params }))
  })
  run = async (expression) => {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result?.value
  }
  const has = (value) => run('document.body?.innerText.includes(' + JSON.stringify(value) + ')')
  const click = async (label) => {
    const expression = '[...document.querySelectorAll("button")].find(e => !e.disabled && e.textContent.trim() === ' + JSON.stringify(label) + ')'
    await until(() => run('!!(' + expression + ')'), 'Botón ' + label)
    await run('(' + expression + ').click()')
  }
  const fill = async (selector, value, type = 'HTMLInputElement') => {
    await until(() => run('!!document.querySelector(' + JSON.stringify(selector) + ')'), selector)
    return run(`(() => {
      const field = document.querySelector(${JSON.stringify(selector)})
      Object.getOwnPropertyDescriptor(${type}.prototype, 'value').set.call(field, ${JSON.stringify(value)})
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
  }
  const network = (offline) => command('Network.emulateNetworkConditions',
    { offline, latency: 0, downloadThroughput: offline ? 0 : -1, uploadThroughput: offline ? 0 : -1 })

  await command('Page.enable')
  await command('Network.enable')
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  if (workerMode) await runWorker()
  else await runCitizen()

  async function runCitizen() {
  const navigate = (path) => command('Page.navigate', { url: url + path })
  const dimensions = (width, height) => command('Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 1, mobile: width < 600 })
  const checkWizardLayout = async () => {
    for (const [width, height] of [[1366, 850], [768, 1024], [390, 844]]) {
      await dimensions(width, height)
      for (const theme of ['claro', 'oscuro']) {
        const selector = JSON.stringify('.citizen-topbar [aria-label="Activar modo ' + theme + '"]')
        await run('document.querySelector(' + selector + ')?.click()')
        assert.equal(await run('!!document.querySelector(".app.dark")'), theme === 'oscuro')
        assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'), 'Formulario desbordado a ' + width)
        assert.ok(await run(`[...document.querySelectorAll(".report-wizard :is(button, input, select, textarea):not([hidden])")]
          .filter(element => element.getClientRects().length)
          .every(element => { const box = element.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth + 1 })`),
          'Controles del formulario fuera de pantalla a ' + width)
        assert.ok(await run(`(() => {
          const map = document.querySelector('.report-location-map .geographic-map')?.getBoundingClientRect()
          const address = document.querySelector('.report-location-address')?.getBoundingClientRect()
          if (!map || !address) return true
          return ${width >= 1024 ? 'Math.abs(map.top - address.top) < 1 && Math.abs(map.bottom - address.bottom) < 1'
            : 'map.bottom <= address.top'}
        })()`), 'Alineación del mapa y la dirección a ' + width)
      }
    }
  }
  const follow = async (selector) => {
    await until(() => run('!!document.querySelector(' + JSON.stringify(selector) + ')'), selector)
    await run(`(() => {
      const link = document.querySelector(${JSON.stringify(selector)})
      const toggle = document.querySelector('.citizen-topbar .mobile-menu')
      if (!link.getClientRects().length && link.closest('#main-navigation')) toggle.click()
    })()`)
    await until(() => run('document.querySelector(' + JSON.stringify(selector) + ')?.getClientRects().length > 0'), 'Enlace visible ' + selector)
    await run('document.querySelector(' + JSON.stringify(selector) + ').click()')
  }
  owner = ''
  await navigate('/')
  await until(() => run('!!document.querySelector(".citizen-topbar .public-login")'), 'Inicio público')
  await follow('#main-navigation a[href="/mapa"]')
  await until(() => run('location.pathname === "/mapa" && !!document.querySelector(".map-page")'), 'Mapa público')
  await follow('#main-navigation a[href="/ciudadano/reportar"]')
  await until(() => run('location.pathname === "/iniciar-sesion"'), 'Crear reporte exige autenticación')
  await fill('[name=email]', 'vecina@example.test')
  await fill('[name=password]', 'Clave de prueba 123')
  await click('Iniciar sesión')
  await until(() => run('!!navigator.serviceWorker.controller && !!document.querySelector("[name=title]")'), 'Worker y formulario')
  const labels = await run('[...document.querySelectorAll("#main-navigation a")].map(a => a.textContent.trim())')
  assert.deepEqual(labels, ['Inicio', 'Explorar mapa', 'Crear reporte', 'Mis reportes', 'Cómo funciona'])
  await command('Page.bringToFront')
  await run('document.querySelector(".citizen-topbar .mobile-menu").focus()')
  assert.ok(await run('document.activeElement.matches(".citizen-topbar .mobile-menu")'), 'El botón del menú recibe el foco')
  await command('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  await command('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  await until(() => run('!!document.querySelector(".citizen-topbar .mobile-menu[aria-expanded=true]")'), 'Teclado abre el menú')
  const { nodes } = await command('Accessibility.getFullAXTree')
  assert.ok(nodes.some(({ role, name }) => role?.value === 'navigation' && name?.value === 'Navegación principal'))
  assert.ok(nodes.some(({ role, name }) => role?.value === 'link' && name?.value === 'Crear reporte'))
  await command('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  assert.equal(await run('document.activeElement.textContent.trim()'), 'Inicio')
  await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  assert.ok(await run('document.activeElement.matches(".citizen-topbar .mobile-menu[aria-expanded=false]")'))
  await fill('textarea[name=description]', 'Un bache en la avenida', 'HTMLTextAreaElement')
  await click('Continuar')
  await until(() => has('Escribe un título para el reporte.'), 'Validación de campos obligatorios')
  await click('Usar categoría')
  assert.equal(await run('document.querySelector("[name=category]").value'), 'pothole')
  await until(() => has('Borrador guardado'), 'Guardado de borrador en el formulario')
  await follow('#main-navigation a[href="/ciudadano/reportes"]')
  await until(() => has('RPT-RESUELTO'), 'Reporte resuelto en Mis reportes')
  assert.ok(await has('Resuelto'))
  await until(() => run('document.querySelector(".citizen-report-thumbnail img")?.naturalWidth > 0'), 'Portada autorizada')
  await follow('.citizen-report-sections a[href="/ciudadano/borradores"]')
  await until(() => has('Continuar reporte'), 'Borrador editable separado')
  assert.ok(await run('!!document.querySelector(".citizen-topbar nav")'))
  assert.ok(await run(`(() => {
    const confirm = window.confirm
    let requested = false
    window.confirm = () => { requested = true; return false }
    document.querySelector('.report-draft-card button').click()
    window.confirm = confirm
    return requested
  })()`), 'La eliminación de un borrador requiere confirmación')
  await follow('.report-draft-card a')
  await until(() => run('document.querySelector("[name=category]")?.value === "pothole"'), 'Se recuperó la categoría guardada')
  await follow('.citizen-report-back')
  await until(() => has('Continuar reporte'), 'El formulario vuelve a su sección de origen')
  await follow('.citizen-report-sections a[href="/ciudadano/reportes"]')
  await until(() => has('RPT-RESUELTO'), 'Regreso a Mis reportes')
  for (const [width, height] of [[1600, 960], [1366, 768], [768, 1024], [390, 844]]) {
    await dimensions(width, height)
    for (const theme of ['claro', 'oscuro']) {
      const themeButton = JSON.stringify('.citizen-topbar [aria-label="Activar modo ' + theme + '"]')
      await run('document.querySelector(' + themeButton + ')?.click()')
      assert.equal(await run('!!document.querySelector(".app.dark")'), theme === 'oscuro')
      for (const [path, title] of [['/ciudadano/reportes', 'RPT-RESUELTO'], ['/ciudadano/borradores', 'Continuar reporte'], ['/ciudadano/reportar', 'Descripción del problema']]) {
        await follow('a[href="' + path + '"]')
        await until(() => has(title), 'Vista ' + path)
        assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'), 'Desbordamiento en ' + path + ' a ' + width)
        assert.ok(await run(`[...document.querySelectorAll("main .button-row .btn, .top-actions > *")]
          .filter(element => element.getClientRects().length)
          .every(element => { const box = element.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth + 1 })`),
          'Acciones fuera de pantalla en ' + path + ' a ' + width)
        assert.ok(await run(`[...document.querySelectorAll("main .button-row, .top-actions")].every(group => {
          const boxes = [...group.children].filter(child => child.getClientRects().length)
            .map(child => child.getBoundingClientRect())
          return boxes.every((a, index) => boxes.slice(index + 1).every(b =>
            a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top))
        })`), 'Acciones superpuestas en ' + path + ' a ' + width)
      }
    }
  }
  await navigate('/incidentes/' + publicIncidentId)
  await click('Yo también tengo este problema')
  await until(() => has('Ya confirmaste este problema'), 'Confirmación comunitaria registrada')
  await navigate('/ciudadano/reportar')
  await until(() => run('!!document.querySelector("[name=title]")'), 'Formulario nuevo')
  await command('Browser.grantPermissions', { origin: url, permissions: ['geolocation'] })
  await command('Emulation.setGeolocationOverride', { latitude: 19.54, longitude: -96.92, accuracy: 10 })
  await network(true)
  await until(() => run('!navigator.onLine'), 'Red deshabilitada en Chrome')
  await command('Page.reload')
  await delay(350)
  await until(() => run('!!document.querySelector("[name=title]") && !!document.body.innerText.includes("Cerrar espacio local")'),
    'Formulario abierto offline desde Cache Storage')
  await fill('[name=title]', 'Bache guardado sin conexión')
  await fill('textarea[name=description]', 'Hay un bache que dificulta el paso de peatones.', 'HTMLTextAreaElement')
  await run(`(() => {
    const field = document.querySelector('select[name=category]')
    field.value = field.options[1].value
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await click('Continuar')
  await until(() => has('El mapa necesita conexión'), 'Ubicación sin mapa')
  assert.equal(await has('Coordenadas'), false)
  await click('Usar mi ubicación actual')
  await until(() => has('Precisión aproximada de 10 m'), 'Ubicación del dispositivo sin conexión')
  await fill('.report-location-address input', 'Calle guardada')
  await click('Continuar')
  await until(() => run('!!document.querySelector("input[type=file]")'), 'Paso Evidencias')
  await run('Object.defineProperty(navigator.storage, "estimate", { configurable: true, value: async () => ({ quota: 0, usage: 0 }) })')
  await run(`(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 48; canvas.height = 48
    const context = canvas.getContext('2d')
    context.fillRect(0, 0, 48, 48)
    const photo = await new Promise(resolve => canvas.toBlob(resolve))
    context.clearRect(0, 0, 24, 24)
    const privatePhoto = await new Promise(resolve => canvas.toBlob(resolve))
    const stream = canvas.captureStream(15)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
    const video = await new Promise(resolve => {
      const parts = []
      recorder.ondataavailable = e => parts.push(e.data)
      recorder.onstop = () => resolve(new Blob(parts, { type: 'video/webm' }))
      recorder.start()
      const frame = setInterval(() => context.fillRect(0, 0, 30, 30), 50)
      setTimeout(() => { clearInterval(frame); recorder.stop() }, 400)
    })
    stream.getTracks().forEach(track => track.stop())
    const transfer = new DataTransfer()
    transfer.items.add(new File([photo], 'foto-offline.png', { type: photo.type }))
    transfer.items.add(new File([privatePhoto], 'foto-privada.png', { type: privatePhoto.type }))
    transfer.items.add(new File([video], 'video-offline.webm', { type: video.type }))
    const field = document.querySelector('input[type=file]')
    field.files = transfer.files
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await until(() => has('video-offline.webm'), 'Video adjunto offline')
  await until(() => has('No hay espacio'), 'Cuota insuficiente sin confirmación falsa')
  await run('delete navigator.storage.estimate')
  await click('Reintentar guardado')
  await until(() => has('Borrador guardado'), 'Guardado después de recuperar espacio')
  assert.ok(await run(`(() => {
    const checks = [...document.querySelectorAll('.media-photo-visibility input')]
    return checks.length === 2 && checks.every(check => !check.checked)
  })()`), 'Dos fotografías privadas por defecto, sin selector en el video')
  const publicPhoto = 'input[aria-label="Publicar foto: foto-offline.png"]'
  await follow(publicPhoto)
  await follow(publicPhoto)
  assert.equal(await run('document.querySelector(' + JSON.stringify(publicPhoto) + ').checked'), false)
  await follow(publicPhoto)
  await until(() => has('Borrador guardado'), 'Cambio de visibilidad guardado sin modificar otros campos')
  await click('Continuar')
  assert.ok(await has('Pública'))
  assert.ok(await has('Privada'))
  await click('Dejar pendiente de envío')
  await until(() => has('Pendiente de envío. Revisa'), 'Transacción local confirmada')
  assert.equal(submissions.length, 0)
  const draftUrl = await run('location.href')
  await command('Page.navigate', { url: url + '/ciudadano/borradores?vista=sincronizacion' })
  await until(() => has('3 evidencias'), 'Lista offline con inventario')
  await command('Page.navigate', { url: draftUrl })
  await until(() => run('document.querySelector("[name=title]")?.value === "Bache guardado sin conexión"'), 'Borrador recuperado')
  await click('Continuar')
  await click('Continuar')
  await until(() => has('foto-offline.png'), 'Foto y video restaurados de IndexedDB')
  assert.ok(await run('document.querySelector(' + JSON.stringify(publicPhoto) + ').checked'))
  assert.ok(await has('video-offline.webm'))

  await network(false)
  await click('Comprobar sesión y conexión')
  await until(() => run('document.querySelector("[name=title]")?.value === "Bache guardado sin conexión"'), 'Cuenta restaurada')
  await click('Continuar')
  await until(() => run('!!document.querySelector(".report-location-map .maplibregl-canvas")'), 'Mapa interactivo visible')
  await click('Usar mi ubicación actual')
  await until(() => has('Precisión aproximada de 10 m'), 'Ubicación actual aplicada al mapa')
  await until(() => run('document.querySelector(".report-location-address label:nth-child(3) input")?.value === "Centro"'),
    'Dirección sugerida incorporada al formulario')
  assert.equal(await run('document.querySelector(".report-location-address input").value'), 'Calle guardada')
  await checkWizardLayout()
  await click('Continuar')
  await until(() => run('document.querySelector(".media-card-preview img")?.naturalWidth > 0'), 'Vista previa fotográfica recuperada')
  await checkWizardLayout()
  await click('Continuar')
  await until(() => has('RPT-COINCIDENCIA'), 'Validación territorial y búsqueda tras volver la conexión')
  await checkWizardLayout()
  assert.ok(await has('Xalapa'))
  await run('document.querySelector(".incident-candidate-card input").click()')
  assert.ok(await run('document.querySelector(".incident-candidate-card input").checked'))
  await run('document.querySelector(".incident-candidate-options > label input").click()')
  assert.ok(await run('document.querySelector(".incident-candidate-options > label input").checked'))
  await follow('button[aria-label="Editar ubicación"]')
  await until(() => has('Volver a revisión'), 'Edición desde el resumen')
  await click('Volver a revisión')
  await until(() => has('RPT-COINCIDENCIA'), 'Retorno al resumen')
  await click('Enviar reporte')
  await until(() => has('Reintentar envío'), 'Pérdida de respuesta antes de confirmar folio')
  await run(`new Promise(resolve => {
    const id = new URLSearchParams(location.search).get('draft')
    navigator.locks.request('urbango-report/test-citizen/' + id, () => new Promise(release => {
      window.releaseTestLock = release
      resolve()
    }))
  })`)
  await click('Reintentar envío')
  await until(() => has('otra pestaña'), 'Exclusión mutua en el envío')
  assert.equal(submissions.length, 1)
  await run('window.releaseTestLock()')
  await click('Reintentar envío')
  await until(() => has('Reintentar evidencias pendientes'), 'Folio confirmado y carga parcial')
  assert.ok(await has('FOLIO-PRUEBA-PWA'))
  await click('Reintentar evidencias pendientes')
  await until(() => has('todas sus evidencias quedaron registrados'), 'Reintento de multimedia')
  await checkWizardLayout()
  assert.equal(submissions.length, 2)
  assert.ok(submissions[0].key)
  assert.deepEqual(submissions[0], submissions[1])
  assert.equal(submissions[1].input.address.street, 'Calle guardada')
  assert.equal(submissions[1].input.existingIncidentId, undefined)
  assert.deepEqual(uploads, ['foto-offline.png', 'foto-privada.png', 'video-offline.webm', 'video-offline.webm'])
  assert.deepEqual(publications, Array(2).fill({
    path: '/api/incidents/reports/report-fixture/evidence/foto-offline.png/publication', publiclyVisible: true,
  }))
  assert.ok(await run(`(async () => {
    const cache = await caches.open((await caches.keys()).find(key => key.startsWith('urbango-shell-')))
    return (await cache.keys()).every(req => !new URL(req.url).pathname.startsWith('/api/'))
  })()`))
  owner = 'other-test-citizen'
  await command('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false })
  await run('localStorage.setItem("urbango-theme", "dark")')
  await command('Page.navigate', { url: url + '/ciudadano/borradores' })
  await until(() => has('Todavía no tienes borradores'), 'Borrador privado entre cuentas')
  assert.ok(await run('!!document.querySelector(".app.dark")'))
  assert.equal(await has('FOLIO-PRUEBA-PWA'), false)
  owner = ''
  await command('Page.navigate', { url: url + '/ciudadano/borradores' })
  await until(() => run('location.pathname === "/iniciar-sesion"'), 'Sesión expirada requiere autenticación')
  console.log('OK Chrome: visita pública, autenticación, menú por teclado, pantallas y temas, reportes, portada, confirmación y sincronización IndexedDB.')
  }

  async function runWorker() {
    const navigate = async (path) => { await command('Page.navigate', { url: url + path }); await delay(350) }
    await navigate('/offline.html')
    await run(`new Promise((resolve, reject) => {
      localStorage.setItem('urbango-theme', 'dark')
      const db = indexedDB.open('urbango-reports', 1)
      db.onupgradeneeded = () => {
        const drafts = db.result.createObjectStore('drafts', { keyPath: ['owner', 'id'] })
        drafts.createIndex('owner', 'owner')
        drafts.add({ owner: 'test-citizen', id: 'prior-draft', title: 'Borrador anterior' })
        db.result.createObjectStore('files', { keyPath: ['owner', 'draftId', 'id'] })
      }
      db.onsuccess = () => { db.result.close(); resolve() }
      db.onerror = reject
    })`)
    await navigate('/cuadrilla')
    await until(() => run('!!navigator.serviceWorker.controller'), 'Service Worker instalado')
    await navigate('/cuadrilla/perfil')
    await until(() => run('!!document.querySelector(".worker-account-summary")'), 'Perfil operativo')
    assert.equal(await run('!!document.querySelector(".worker-shell a[href^=\'/ciudadano\'], .worker-shell .account-portals")'), false)
    await navigate('/ciudadano/reportar')
    await until(() => has('Esta cuenta no tiene acceso a esta sección'), 'Ruta ciudadana protegida')
    await navigate('/cuadrilla')
    await click('Guardar trabajos para usar sin internet')
    await until(() => has('Copia guardada. Abre los trabajos descargados'), 'Descarga confirmada por IndexedDB')
    assert.ok(await run('!!document.querySelector(".app.dark")'))
    await run(`(() => {
      const put = IDBObjectStore.prototype.put
      window.restoreWorkerPut = () => { IDBObjectStore.prototype.put = put }
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'workerOrders') throw new DOMException('Cuota agotada en la prueba', 'QuotaExceededError')
        return put.apply(this, args)
      }
    })()`)
    await click('Actualizar copia de trabajos')
    await until(() => has('No hay espacio suficiente'), 'Una descarga sin espacio conserva la copia anterior')
    await run('window.restoreWorkerPut()')
    assert.equal(await run(`new Promise((resolve, reject) => {
      const db = indexedDB.open('urbango-reports', 2)
      db.onerror = reject
      db.onsuccess = () => {
        const read = db.result.transaction('drafts').objectStore('drafts').get(['test-citizen', 'prior-draft'])
        read.onerror = reject
        read.onsuccess = () => { db.result.close(); resolve(read.result.title) }
      }
    })`), 'Borrador anterior')
    await network(true)
    await until(() => run('!navigator.onLine'), 'Chrome sin conexión')
    await navigate('/cuadrilla/ruta')
    await until(() => has('Próxima parada según la copia: 1'), 'Itinerario y próxima parada sin conexión')
    assert.ok(await has('El mapa necesita internet'))
    assert.equal(await run('!!document.querySelector("canvas")'), false)
    await navigate('/cuadrilla/ordenes/desconocida')
    await until(() => has('Esta orden no está disponible'), 'Orden sin descarga')
    await navigate('/cuadrilla/ordenes/order-active')
    await until(() => has('Calle de prueba'), 'Detalle offline')
    await fill('textarea', 'Inicio guardado fuera de línea', 'HTMLTextAreaElement')
    await click('Guardar inicio en este dispositivo')
    await until(() => has('1 cambio guardado en este dispositivo'), 'Inicio persistido')
    await fill('input[type=number]', '50')
    await fill('textarea', 'Avance guardado fuera de línea', 'HTMLTextAreaElement')
    await click('Guardar avance en este dispositivo')
    await until(() => has('50 %'), 'Progreso proyectado')
    await run('window.confirm = () => true')
    await run(`(async () => {
      const canvas = document.createElement('canvas')
      canvas.getContext('2d').fillRect(0, 0, 20, 20)
      const blob = await new Promise(resolve => canvas.toBlob(resolve))
      const transfer = new DataTransfer()
      transfer.items.add(new File([blob], 'reparacion.png', { type: blob.type }))
      const field = document.querySelector('input[type=file]')
      field.files = transfer.files
      field.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await click('Guardar foto y finalización para enviar')
    await until(() => has('Finalización preparada') && has('La foto también está guardada'), 'Finalización y fotografía en copia local')
    await navigate('/cuadrilla/ordenes/order-cancelled')
    await click('Guardar inicio en este dispositivo')
    await until(() => has('1 cambio guardado en este dispositivo'), 'Otra orden en cola')
    await navigate('/cuadrilla/ordenes/order-reassigned')
    await click('Guardar inicio en este dispositivo')
    await until(() => has('1 cambio guardado en este dispositivo'), 'Orden que se reasignará en cola')
    await navigate('/cuadrilla/cambios')
    await until(() => has('Avance guardado fuera de línea'), 'Cola persistida tras cambios de documento')
    assert.equal(workRequests.length, 0)
    assert.equal(repairPhotos.length, 0)

    fixtureOrders.get('order-cancelled').revision = 2
    fixtureOrders.get('order-cancelled').status = 'Cancelled'
    fixtureOrders.delete('order-reassigned')
    visiblePlan = false
    await network(false)
    await click('Comprobar sesión y conexión')
    await until(() => has('Enviar cambios y fotos al municipio'), 'Portal en línea')
    await run(`new Promise(resolve => {
      const secondTab = window.open('about:blank', 'worker-second-tab')
      secondTab.navigator.locks.request('urbango-worker/test-worker/xalapa-test', () => new Promise(release => {
        window.endWorkerLock = () => { release(); secondTab.close() }
        resolve()
      }))
    })`)
    await click('Enviar cambios y fotos al municipio')
    await until(() => has('Otra pestaña está procesando'), 'Bloqueo real entre pestañas')
    assert.equal(workRequests.length, 0)
    await run('window.endWorkerLock()')
    await click('Enviar cambios y fotos al municipio')
    await until(() => has('No se confirmó · vuelve a enviar') && has('La orden cambió · revisa antes de enviar'), 'Respuesta perdida y cancelación detectadas')
    assert.equal(workRequests.length, 1)
    await click('Enviar cambios y fotos al municipio')
    await until(() => has('3 actividades confirmadas por el servidor'), 'Tres actividades secuenciales recibidas')
    assert.equal(receipts.size, 3)
    assert.equal(workRequests.length, 4)
    assert.deepEqual(workRequests[0], workRequests[1])
    assert.deepEqual(workRequests.filter(({ id }) => id === 'order-active').map(({ action, input }) => [action, input.revision]),
      [['start', 1], ['start', 1], ['progress', 2], ['complete', 3]])
    assert.equal(fixtureOrders.get('order-active').status, 'Completed')
    assert.deepEqual(repairPhotos, [{ id: 'order-active', revision: 3, file: 'reparacion.png' }])
    assert.equal(fixtureOrders.get('order-cancelled').status, 'Cancelled')
    assert.ok(await has('La orden ya no está disponible'))
    await network(true)
    await navigate('/cuadrilla/ruta')
    await until(() => has('No hay itinerarios disponibles en esta copia'), 'Se retiró el itinerario sustituido')
    await navigate('/cuadrilla/ordenes/order-reassigned')
    await until(() => has('Esta orden no está disponible'), 'Se retiró la copia de la orden reasignada')
    await navigate('/cuadrilla/cambios')
    await run('window.confirm = () => true')
    await until(() => has('Administrar almacenamiento de este dispositivo'), 'Controles de almacenamiento')
    await run('document.querySelector(".offline-guide details summary").click()')
    await click('Eliminar copia local')
    await until(() => has('Se eliminó la copia'), 'Eliminación local confirmada')
    await network(false)
    allowWorker = false
    await navigate('/cuadrilla')
    await until(() => has('Esta cuenta no tiene acceso a esta sección'), 'Permiso retirado')
    owner = 'other-worker'
    await navigate('/cuadrilla')
    await until(() => has('Esta cuenta no tiene acceso a esta sección'), 'Otra cuenta sin acceso a la copia')
    owner = ''
    await navigate('/cuadrilla/cambios')
    await until(() => run('location.pathname === "/iniciar-sesion"'), 'Sesión caducada requiere autenticación')
    console.log('OK Cuadrillas en Chrome móvil: descarga, desconexión real, itinerarios, cola persistente, reintento idempotente, cancelación y retirada de acceso.')
  }
} catch (error) {
  if (run) console.error(await run('document.body?.innerText').catch(() => undefined))
  throw error
} finally {
  socket?.close()
  chrome.kill()
  server.closeAllConnections()
  server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(() => {})
}
