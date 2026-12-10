import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyPlan, browserGrant, cities, diagnose, keyFor, makePlan } from './seed-civic-demo.mjs'

test('login local y renovación por cookie rotada, sin incluir contraseña al renovar', async () => {
  const response = (cookie, userId = 'u') => new Response(JSON.stringify({
    accessToken: 'access', userId, sessionId: 'session', expiresIn: 900,
  }), { headers: { 'Set-Cookie': 'urbango_refresh=' + cookie + '; HttpOnly' } })
  const login = await browserGrant('citizen', 'login', { email: 'example@example.test', password: 'fixture' }, async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:8080/api/identity/browser/login')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers['X-UrbanGo-Browser'], '1')
    assert.equal(JSON.parse(options.body).password, 'fixture')
    return response('one')
  })
  const refresh = await browserGrant('citizen', 'refresh', login, async (url, options) => {
    assert.ok(url.endsWith('/browser/refresh'))
    assert.equal(options.headers.Cookie, 'urbango_refresh=one')
    assert.equal(options.body, undefined)
    return response('two')
  })
  assert.equal(refresh.cookie, 'urbango_refresh=two')
  await assert.rejects(browserGrant('citizen', 'refresh', refresh, async () => response('three', 'other')), /sesión distinta/)
  await assert.rejects(browserGrant('citizen', 'login', {}, async () => new Response(null, { status: 401 })), /rechazó el inicio/)
})

test('lote reproducible y etiquetado, con cinco estados y seis categorías por municipio', () => {
  const plan = makePlan('PRUEBA-01')
  assert.equal(plan.length, 30)
  assert.deepEqual(plan, makePlan('PRUEBA-01'))
  assert.equal(new Set(plan.map(item => keyFor('PRUEBA-01', item.label))).size, 30)
  assert.notEqual(keyFor('PRUEBA-01', plan[0].label), keyFor('PRUEBA-02', plan[0].label))
  assert.throws(() => makePlan('../desvio'))
  assert.equal(plan.filter(item => item.picture).length, 6)
  for (const city of cities) {
    const fixtures = plan.filter(item => item.city === city)
    assert.equal(fixtures.length, 15)
    assert.equal(new Set(fixtures.map(item => item.target)).size, 5)
    assert.equal(new Set(fixtures.map(item => item.payload.categoryCode)).size, 6)
    for (const { payload } of fixtures) {
      assert.match(payload.title, /^\[DEMO PRUEBA-01 /)
      assert.ok(!('createdAt' in payload) && !('address' in payload) && !('municipalityId' in payload))
    }
  }
})

test('el diagnóstico permanece en lectura y rechaza territorio y actores incompatibles', async () => {
  const plan = makePlan('PRUEBA-01')
  function simulate({ mismatch = false, privileged = false } = {}) {
    return async (path, { method, body } = {}) => {
      if (path === '/api/identity/me') return { status: 200, data: { id: 'actor', emailVerified: true, municipalRoles: [], systemAdmin: privileged } }
      if (path.endsWith('/health')) return { data: {} }
      if (path.startsWith('/api/geo/municipalities/')) return { data: { id: path.split('/').at(-1), isActive: true } }
      assert.equal(path, '/api/geo/locations/validate')
      assert.equal(method, 'POST')
      const fixture = plan.find(item => item.payload.latitude === body.latitude && item.payload.longitude === body.longitude)
      return { data: { valid: true, reason: mismatch ? 'boundary' : 'inside', municipality: { id: fixture.city.id } } }
    }
  }
  const accepted = await diagnose(plan, { citizen: 'sesion' }, simulate())
  assert.deepEqual(accepted.actors, { citizen: 'actor' })
  await assert.rejects(diagnose(plan, {}, simulate({ mismatch: true })), /punto interior/)
  await assert.rejects(diagnose(plan, { citizen: 'sesion' }, simulate({ privileged: true })), /system_admin/)
  await assert.rejects(diagnose(plan, { citizen: 'sesion', community: 'sesion' }, simulate()), /distinto/)
})

test('Identity expone municipalRoles y el diagnóstico distingue sesión, correo, rol y municipio', async () => {
  const [xalapa, coatepec] = cities
  const profile = { id: 'actor', emailVerified: true, systemAdmin: false,
    municipalRoles: [{ municipalityId: xalapa.id, role: 'municipal' }] }
  const check = (data, status = 200, token = 'sesion') => diagnose([], { xalapaManager: token }, async path => {
    if (path === '/api/identity/me') return { status, data }
    return { data: { id: path.split('/').at(-1), isActive: true } }
  })
  assert.equal((await check(profile)).actors.xalapaManager, 'actor')
  await assert.rejects(check(undefined, 401), /rechazó la sesión/)
  await assert.rejects(check(undefined, 403), /denegó el acceso/)
  await assert.rejects(check(profile, 200, 'Bearer sesion'), /sin el prefijo Bearer/)
  await assert.rejects(check({ ...profile, id: undefined }), /identificador/)
  await assert.rejects(check({ ...profile, emailVerified: false }), /verificación del correo/)
  await assert.rejects(check({ ...profile, municipalRoles: undefined, roles: [] }), /lista municipalRoles/)
  await assert.rejects(check({ ...profile, municipalRoles: [{ municipalityId: xalapa.id, role: 'worker' }] }), /no tiene.*rol municipal/)
  await assert.rejects(check({ ...profile, municipalRoles: [{ municipalityId: coatepec.id, role: 'municipal' }] }), /no corresponde a Xalapa/)
})

test('reanuda el reporte ya creado, lee { items } y sube la evidencia una sola vez', async () => {
  const [fixture] = makePlan('PRUEBA-01')
  const report = { ...fixture.payload, id: 'report-id', incidentId: 'incident-id', municipalityId: fixture.city.id,
    status: 'Pending', folio: 'folio' }
  const metadata = { id: 'evidence-id', originalName: 'DEMO-PRUEBA-01-xalapa-01.png' }
  const journal = { batch: 'PRUEBA-01', actors: { citizen: 'citizen-id' },
    reports: { [fixture.label]: { reportId: report.id, incidentId: report.incidentId, status: 'Pending' } }, routes: {} }
  let evidence
  let writes = 0
  const call = async (path, { token, method, body, key, binary } = {}) => {
    assert.equal(token, 'sesion')
    if (method === 'POST') {
      writes++
      assert.equal(path, '/api/incidents/reports/report-id/evidence')
      assert.equal(body.get('file').name, metadata.originalName)
      assert.deepEqual(new Uint8Array(await body.get('file').arrayBuffer()).slice(0, 4), Uint8Array.of(137, 80, 78, 71))
      evidence = metadata
      return { data: evidence }
    }
    if (binary) return { data: new ArrayBuffer(100) }
    return { data: path.endsWith('/evidence') ? { items: evidence ? [evidence] : [] } : report }
  }
  for (let run = 0; run < 2; run++) await applyPlan([fixture], journal, { citizen: 'sesion' }, () => {}, call)
  assert.equal(writes, 1)
  assert.equal(journal.reports[fixture.label].evidenceId, metadata.id)
})

test('una lista de evidencias con estructura inesperada bloquea la subida e identifica el contrato', async () => {
  const [fixture] = makePlan('PRUEBA-01')
  const journal = { batch: 'PRUEBA-01', actors: {}, reports: {}, routes: {} }
  const call = async (path, options) => {
    if (path === '/api/incidents/reports') {
      assert.equal(options.key, keyFor(journal.batch, fixture.label))
      return { data: { ...fixture.payload, id: 'report-id', incidentId: 'incident-id',
        municipalityId: fixture.city.id, status: 'Pending' } }
    }
    assert.equal(options.method, undefined)
    return { data: { unexpected: [] } }
  }
  await assert.rejects(applyPlan([fixture], journal, { citizen: 'sesion' }, () => {}, call),
    /\/reports\/report-id\/evidence: se esperaba una lista en items/)
  assert.equal(journal.reports[fixture.label].reportId, 'report-id')
})

test('la resolución pasa por revisión, asignación, avance, finalización y resolución administrativa', async () => {
  const fixture = { ...makePlan('PRUEBA-01')[4], label: 'resuelto' }
  let status = 'Pending'
  let order = null
  let revision = 1
  const actions = []
  const journal = { batch: 'PRUEBA-01', actors: { xalapaWorker: 'worker-id' }, reports: {}, routes: {} }
  const call = async (path, { method, token, body, key } = {}) => {
    if (path === '/api/incidents/reports') return { data: { ...fixture.payload, id: 'report-id',
      incidentId: 'incident-id', municipalityId: fixture.city.id, folio: 'folio', status } }
    if (path.endsWith('/incidents/incident-id')) return { data: { status, revision } }
    if (path.endsWith('/status')) {
      assert.equal(token, 'municipal')
      assert.equal(body.revision, revision++)
      if (body.status === 'Resolved') assert.equal(order.status, 'Completed')
      actions.push(status = body.status)
      return { data: { status, revision } }
    }
    if (path.endsWith('/incidents/incident-id/orders')) {
      assert.equal(status, 'InReview')
      assert.equal(body.workerId, 'worker-id')
      actions.push(status = 'Assigned')
      order = { id: 'order-id', incidentId: 'incident-id', workerId: 'worker-id', status, revision: 1, progress: 0 }
      return { data: order }
    }
    if (method === 'POST' && path.includes('/resolution-photo?')) {
      assert.equal(token, 'worker')
      assert.equal(path.split('?')[1], 'revision=' + order.revision)
      assert.equal(order.status, 'InProgress')
      assert.ok(body instanceof FormData)
      const photo = body.get('file')
      assert.equal(photo.name, 'DEMO-reparacion.png')
      assert.equal(photo.type, 'image/png')
      assert.deepEqual(new Uint8Array(await photo.arrayBuffer()).slice(0, 4), Uint8Array.of(137, 80, 78, 71))
      order.resolutionPhotoRevision = order.revision
      actions.push('resolution-photo')
      return { data: { order } }
    }
    if (method === 'POST') {
      const operation = path.split('/').at(-1)
      assert.equal(token, 'worker')
      assert.equal(key, keyFor('PRUEBA-01', fixture.label + '/' + operation))
      assert.equal(body.revision, order.revision++)
      actions.push(operation)
      if (operation === 'start') order.status = status = 'InProgress'
      if (operation === 'progress') order.progress = body.progress
      if (operation === 'complete') {
        assert.equal(order.resolutionPhotoRevision, body.revision)
        order.status = 'Completed'
      }
    }
    return { data: { order } }
  }
  await applyPlan([fixture], journal, { citizen: 'sesion', xalapaManager: 'municipal', xalapaWorker: 'worker' }, () => {}, call)
  assert.deepEqual(actions, ['InReview', 'Assigned', 'start', 'progress', 'resolution-photo', 'complete', 'Resolved'])
  assert.equal(journal.reports.resuelto.status, 'Resolved')
  assert.equal(journal.reports.resuelto.orderId, 'order-id')
})

test('guarda con la vista previa de OSRM, publica con revisión y conserva el segundo borrador', async () => {
  const plan = makePlan('PRUEBA-01').filter(item => /^xalapa-(03|06|07|11)$/.test(item.label))
    .map(item => ({ ...item, target: 'Assigned' }))
  const journal = { batch: 'PRUEBA-01', actors: { xalapaWorker: 'worker-id' }, reports: {}, routes: {} }
  const states = new Map()
  const saved = new Map()
  const calls = []
  const call = async (path, { token, method, body, key } = {}) => {
    const id = path.split('/').at(-1)
    if (path === '/api/incidents/reports') {
      const fixture = plan.find(item => keyFor(journal.batch, item.label) === key)
      states.set(fixture.label, { status: 'InReview', revision: 2 })
      return { data: { ...body, id: 'report-' + fixture.label, incidentId: fixture.label,
        municipalityId: fixture.city.id, status: 'InReview' } }
    }
    if (path.includes('/incidents/') && path.endsWith('/orders') && method === 'POST') {
      const incidentId = path.split('/').at(-2)
      states.get(incidentId).status = 'Assigned'
      return { data: { id: 'order-' + incidentId } }
    }
    if (id.startsWith('order-')) return { data: { order: { workerId: 'worker-id', incidentId: id.slice(6) } } }
    if (states.has(id)) return { data: states.get(id) }
    if (id === 'preview') {
      calls.push(body.criterion)
      return { data: { saveToken: 'aporte-del-servidor', workerId: 'worker-id',
        geometry: { type: 'LineString' }, stops: body.orderIds.map(orderId => ({ orderId })), excludedOrders: [] } }
    }
    if (id === 'routes') {
      assert.equal(body.preview.saveToken, 'aporte-del-servidor')
      const itinerary = { id: body.id, workerId: 'worker-id', state: 'Draft', revision: 1 }
      saved.set(body.id, { itinerary, preview: body.preview })
      return { data: itinerary }
    }
    if (id === 'publish') {
      const { itinerary } = saved.get(path.split('/').at(-2))
      assert.equal(body.revision, 1)
      itinerary.state = 'Published'
      return { data: itinerary }
    }
    if (token === 'worker') assert.equal(saved.get(id)?.itinerary.state, 'Published')
    return { data: saved.get(id) }
  }
  await applyPlan(plan, journal, { citizen: 'sesion', xalapaManager: 'municipal', xalapaWorker: 'worker' }, () => {}, call)
  assert.deepEqual(calls, ['priority', 'efficient'])
  assert.deepEqual(Object.values(journal.routes).map(route => route.status), ['Published', 'Draft'])
})
