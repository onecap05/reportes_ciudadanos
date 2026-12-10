import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const report = '4ac62204-75ff-47aa-91da-ca78d1c5b662'
const incident = '6bdd34cc-0071-4a56-a000-6dc3a5397c71'
const municipality = 'df8e7669-8af0-4546-a9e9-a5b4bdc7764d'
const order = '61b6417e-78ae-485c-a929-e31630e7274d'
const photo = 'fe98353d-432e-462c-ae3c-b14e11d7188f'
const user = '1846e37a-2ee3-4778-92ff-44601d34b1f9'
const key = '2a1eeb67-5da8-475d-99d5-665a780e4819'
const point = { categoryCode: 'pothole', latitude: 19.53, longitude: -96.92 }
const signal = new AbortController().signal

test('El cliente de Incident respeta el transporte y las rutas del Gateway', async (t) => {
  const server = await createServer({
    root,
    configFile: false,
    envFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api') },
    server: { middlewareMode: true, ws: false },
  })
  const originals = Object.getOwnPropertyDescriptors(globalThis)
  const requests = []
  const responses = []
  const json = (content, status = 200) => new Response(JSON.stringify(content), {
    status,
    headers: { 'content-type': 'application/json' },
  })

  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    locks: { request: async (_name, action) => action() },
  } })
  Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: undefined })
  globalThis.fetch = async (path, init) => {
    requests.push({ path, ...init })
    const reply = responses.shift()
    if (!reply) throw new TypeError('Sin conexión en la prueba.')
    return reply
  }
  t.after(async () => {
    for (const name of ['fetch', 'navigator', 'BroadcastChannel']) Object.defineProperty(globalThis, name, originals[name])
    await server.close()
  })

  const account = await server.ssrLoadModule('/src/services/connectedAccount.ts')
  const { ApiConnectionError } = await server.ssrLoadModule('/src/services/apiErrors.ts')
  const { citizenIncidents, municipalIncidents, workerIncidents, publicIncidents } = await server.ssrLoadModule('/src/services/incidents.ts')
  const { geospatial } = await server.ssrLoadModule('/src/services/geospatial.ts')
  const { routing, moveStop, navigationUrl } = await server.ssrLoadModule('/src/services/routing.ts')
  const { priorityPoints } = await server.ssrLoadModule('/src/features/geospatial/priorityMarkers.ts')
  const { accountError, codeIssue, emailIssue, nameIssue, recoveryAccepted } = await server.ssrLoadModule('/src/features/auth/authFeedback.ts')
  const { citizenError, territoryMessage } = await server.ssrLoadModule('/src/features/incidents/citizenFeedback.ts')
  const { descriptionErrors, evidenceError, reportLimits } = await server.ssrLoadModule('/src/features/incidents/reportWizardValidation.ts')
  const last = () => requests.at(-1)
  await t.test('El reproductor público usa una URL del Gateway sin solicitar el video ni generar credenciales', () => {
    const count = requests.length
    assert.equal(publicIncidents.videoUrl(incident, photo), `/api/incidents/public/incidents/${incident}/evidence/${photo}`)
    assert.equal(requests.length, count)
  })
  const assertRequest = (path, method = 'GET') => {
    assert.equal(last().path, '/api' + path)
    assert.equal(last().method, method)
    assert.equal(last().headers.Authorization, 'Bearer test-access')
    assert.equal(last().credentials, 'same-origin')
  }

  await t.test('El selector conserva solo los portales de personal autorizados', () => {
    assert.deepEqual(account.staffPortals({ municipalRoles: [] }), [])
    assert.deepEqual(account.staffPortals({ systemAdmin: true, municipalRoles: [] }), ['admin'])
    assert.deepEqual(account.staffPortals({ systemAdmin: false, municipalRoles: [
      { role: 'worker', municipalityId: municipality }, { role: 'worker', municipalityId: key },
    ] }), ['worker'])
    assert.deepEqual(account.staffPortals({ systemAdmin: true, municipalRoles: [
      { role: 'worker', municipalityId: municipality }, { role: 'municipal', municipalityId: key },
    ] }), ['admin', 'municipal', 'worker'])
  })

  await t.test('La revisión exige descripción y categoría y vuelve a comprobar límites de evidencias', () => {
    assert.deepEqual(descriptionErrors(' ', '  ', ''), {
      title: 'Escribe un título para el reporte.', description: 'Describe el problema.', category: 'Selecciona una categoría.',
    })
    assert.equal(descriptionErrors('a'.repeat(reportLimits.title), 'Hay un bache', 'pothole').title, '')
    assert.match(descriptionErrors('a'.repeat(reportLimits.title + 1), 'Hay un bache', 'pothole').title, /160/)
    const photo = (id) => ({ id, kind: 'image', file: new File(['prueba'], 'foto.png', { type: 'image/png' }) })
    const video = { id: 5, kind: 'video', file: new File(['prueba'], 'video.mp4', { type: 'video/mp4' }), duration: 300 }
    assert.equal(evidenceError([]), '')
    assert.equal(evidenceError([photo(1), video]), '')
    assert.match(evidenceError([photo(1), photo(2), photo(3), photo(4)]), /3 fotografías/)
    assert.match(evidenceError([{ ...video, duration: 301 }]), /cinco minutos/)
    assert.match(evidenceError([{ ...video, file: { type: 'video/mp4', name: 'video.mp4', size: 100 * 1024 * 1024 + 1 } }]), /100 MiB/)
  })

  await t.test('Restauración desde cookie HttpOnly mediante Identity', async () => {
    responses.push(json({ accessToken: 'test-access', expiresIn: 300, userId: user, sessionId: key }),
      json({ id: user, emailVerified: true, municipalRoles: [] }))
    await account.restoreSession()
    assert.equal(requests[0].path, '/api/identity/browser/refresh')
    assert.equal(requests[0].credentials, 'same-origin')
    assert.equal(requests[0].headers['X-UrbanGo-Browser'], '1')
    assert.equal(requests[0].headers.Authorization, undefined)
    assertRequest('/identity/me')
  })

  await t.test('Candidatos y alta con clave idempotente y selección explícita', async () => {
    responses.push(json({ candidates: [] }))
    assert.deepEqual(await citizenIncidents.duplicates(point, signal), { candidates: [] })
    assertRequest('/incidents/reports/duplicate-candidates', 'POST')
    assert.deepEqual(JSON.parse(last().body), point)
    responses.push(json({ id: report, folio: 'RPT-2026-00000001' }, 201))
    const input = { ...point, title: 'Bache', description: 'Afecta la avenida', existingIncidentId: incident }
    assert.equal((await citizenIncidents.create(input, key)).folio, 'RPT-2026-00000001')
    assertRequest('/incidents/reports', 'POST')
    assert.equal(last().headers['Idempotency-Key'], key)
    assert.deepEqual(JSON.parse(last().body), input)
  })

  await t.test('El PDF de personal recorre todas las páginas y conserva las acciones y la numeración', async () => {
    const { entirePersonnelReport } = await server.ssrLoadModule('/src/services/personnelReports.ts')
    const { createPersonnelPdf } = await server.ssrLoadModule('/src/features/municipal/personnelReportPdf.ts')
    const worker = { id: user, name: 'Elena Pérez', status: 'suspended' }
    const filters = { worker: user, from: '2026-11-01', to: '2026-11-30', status: 'Completed' }
    const assignedAt = '2026-11-20T17:00:00Z'
    const totals = { orders: 101, assigned: 0, inProgress: 0, completed: 101, cancelled: 0, employeeActions: 101 }
    const orders = Array.from({ length: 101 }, (_, index) => ({
      order: { id: 'work-' + index, folio: 'FOLIO-' + index, status: 'Completed', progress: 100, assignedAt,
        startedAt: assignedAt, finishedAt: assignedAt, workerAssignedAt: assignedAt, employeeActions: 1 },
      activity: [{ id: 'event-' + index, action: 'Completed', actorId: user, occurredAt: assignedAt,
        progress: 100, observation: 'OBS-' + index + '-registro-final' }],
    }))
    const envelope = { worker, totals, timeZone: 'America/Mexico_City' }
    responses.push(json({ ...envelope, orders: orders.slice(0, 100), nextOffset: 100 }),
      json({ ...envelope, orders: orders.slice(100), nextOffset: null }))
    const data = await entirePersonnelReport(municipality, filters, signal)
    assertRequest(`/incidents/municipalities/${municipality}/personnel-reports/${user}?from=2026-11-01&to=2026-11-30&offset=100&limit=100&status=Completed`)
    assert.equal(data.orders.length, 101)
    const doc = createPersonnelPdf(data, filters, 'Xalapa', [worker], new Date(assignedAt), 'https://test.example')
    const pages = doc.getNumberOfPages()
    assert.ok(pages > 1)
    const pdf = doc.output()
    assert.match(pdf, /FOLIO-100/)
    assert.match(pdf, /OBS-100-registro-final/)
    assert.match(pdf, new RegExp(`gina ${pages} de ${pages}`))
  })

  await t.test('Valida el punto con Incident y conserva la dirección corregida en el alta', async () => {
    const location = { latitude: 19.53, longitude: -96.92 }
    const address = { street: 'Avenida Xalapa', neighborhood: 'Progreso Macuiltépetl' }
    responses.push(json({ municipalityId: municipality, addressStatus: 'suggested', address }))
    assert.equal((await citizenIncidents.checkLocation(location, signal)).address.street, address.street)
    assertRequest('/incidents/reports/location', 'POST')
    assert.deepEqual(JSON.parse(last().body), location)
    assert.equal(last().signal, signal)
    responses.push(json({ title: 'La ubicación está fuera de la cobertura municipal.', reason: 'outside_coverage' }, 422))
    await assert.rejects(citizenIncidents.checkLocation(location, signal), { status: 422, reason: 'outside_coverage' })
    responses.push(json({ id: report, address }, 201))
    const corrected = { ...address, reference: 'Frente a una farmacia' }
    await citizenIncidents.create({ ...point, title: 'Bache', description: 'Daño vial', address: corrected }, key)
    assert.deepEqual(JSON.parse(last().body).address, corrected)
    assert.equal(JSON.parse(last().body).municipalityId, undefined)
  })

  await t.test('Carga multipart, lecturas por UUID y descarga autenticada', async () => {
    responses.push(json({ id: photo }, 201))
    await citizenIncidents.upload(report, new File(['contenido de prueba'], 'foto.png', { type: 'image/png' }))
    assertRequest('/incidents/reports/' + report + '/evidence', 'POST')
    assert.equal(last().headers['Content-Type'], undefined)
    assert.equal(last().body.get('file').name, 'foto.png')
    responses.push(json({ items: [], nextOffset: null }))
    await citizenIncidents.list(20, signal)
    assertRequest('/incidents/reports?offset=20&limit=20')
    responses.push(json({ id: report }))
    await citizenIncidents.detail(report, signal)
    assertRequest('/incidents/reports/' + report)
    responses.push(new Response('foto binaria', { headers: { 'content-type': 'image/png' } }))
    assert.equal((await citizenIncidents.photo(report, photo, signal)).type, 'image/png')
    assertRequest('/incidents/reports/' + report + '/evidence/' + photo)
  })

  await t.test('Carga de video autenticada con progreso medido y problemas del backend', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'XMLHttpRequest')
    const transfers = []
    let status = 201
    class UploadRequest {
      headers = {}
      upload = {}
      open(method, path) { Object.assign(this, { method, path }) }
      setRequestHeader(name, value) { this.headers[name] = value }
      getResponseHeader() { return 'application/problem+json' }
      send(body) {
        transfers.push({ path: this.path, method: this.method, headers: this.headers, file: body.get('file') })
        this.upload.onprogress({ lengthComputable: false, loaded: 20, total: 0 })
        this.upload.onprogress({ lengthComputable: true, loaded: 50, total: 100 })
        this.status = status
        this.responseText = JSON.stringify(status === 201 ? { id: photo, kind: 'video' } : { title: 'Video inválido' })
        this.onload()
        this.onloadend()
      }
    }
    Object.defineProperty(globalThis, 'XMLHttpRequest', { configurable: true, value: UploadRequest })
    try {
      const video = new File(['datos de prueba'], 'clip.webm', { type: 'video/webm' })
      const progress = []
      assert.equal((await citizenIncidents.upload(report, video, (...counts) => progress.push(counts), signal)).kind, 'video')
      assert.deepEqual(progress, [[50, 100]])
      assert.equal(transfers[0].headers.Authorization, 'Bearer test-access')
      assert.equal(transfers[0].headers['Content-Type'], undefined)
      assert.equal(transfers[0].method, 'POST')
      assert.equal(transfers[0].path, '/api/incidents/reports/' + report + '/evidence')
      assert.equal(transfers[0].file, video)
      status = 422
      await assert.rejects(citizenIncidents.upload(report, video, () => {}, signal), { status, message: 'Video inválido' })
    } finally {
      if (original) Object.defineProperty(globalThis, 'XMLHttpRequest', original)
      else delete globalThis.XMLHttpRequest
    }
  })

  await t.test('El reproductor obtiene una cookie en el mismo origen y usa una URL sin tokens', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { origin: 'https://urbango.example' } } })
    try {
      responses.push(new Response(null, { status: 204 }))
      const path = '/incidents/reports/' + report + '/evidence/' + photo + '/playback'
      assert.equal(await citizenIncidents.playback(report, photo, signal), 'https://urbango.example/api' + path)
      assertRequest(path, 'POST')
      assert.equal(last().body, undefined)
    } finally {
      if (original) Object.defineProperty(globalThis, 'window', original)
      else delete globalThis.window
    }
  })

  await t.test('Ámbitos municipal y de cuadrilla, avance y revisión', async () => {
    const municipal = '/incidents/municipalities/' + municipality
    const worker = '/incidents/worker/municipalities/' + municipality + '/orders'
    responses.push(json([]))
    await municipalIncidents.staff(municipality, signal)
    assertRequest('/identity/municipalities/' + municipality + '/staff')
    responses.push(json({ items: [], nextOffset: null }))
    await municipalIncidents.list(municipality, new URLSearchParams({ status: 'InReview', folio: 'RPT-1' }), signal)
    assertRequest(municipal + '/incidents?status=InReview&folio=RPT-1')
    responses.push(json({ id: order }, 201))
    await municipalIncidents.assign(municipality, incident, { revision: 2, workerId: user })
    assertRequest(municipal + '/incidents/' + incident + '/orders', 'POST')
    assert.deepEqual(JSON.parse(last().body), { revision: 2, workerId: user })
    responses.push(json({ status: 'Resolved' }))
    await municipalIncidents.status(municipality, incident, { revision: 3, status: 'Resolved' })
    assertRequest(municipal + '/incidents/' + incident + '/status', 'POST')
    responses.push(json({ items: [], nextOffset: null }))
    await workerIncidents.list(municipality, true, 0, signal)
    assertRequest(worker + '/history?offset=0&limit=20')
    responses.push(json({ id: order }))
    await workerIncidents.update(municipality, order, { action: 'progress', revision: 4, progress: 40, observation: 'Avance' })
    assertRequest(worker + '/' + order + '/progress', 'POST')
    assert.deepEqual(JSON.parse(last().body), { revision: 4, progress: 40, observation: 'Avance' })
  })

  await t.test('Los errores HTTP y de red no devuelven un éxito', async () => {
    responses.push(json({ title: 'El recurso cambió.' }, 409), json({ title: 'Privado' }, 403))
    await assert.rejects(workerIncidents.update(municipality, order, { action: 'complete', revision: 3 }),
      (error) => error instanceof account.ApiError && error.status === 409 && error.message === 'El recurso cambió.')
    await assert.rejects(citizenIncidents.photo(report, photo, signal),
      (error) => error instanceof account.ApiError && error.status === 403)
    await assert.rejects(citizenIncidents.list(0, signal), /No se pudo conectar/)
  })

  await t.test('Prioridades conservan el orden y la página de Incident y cancelan con la señal de la consulta', async () => {
    const items = [
      { incidentId: incident, categoryCode: 'pothole', status: 'Pending', level: 'high', score: 78, longitude: -96.92, latitude: 19.53,
        factors: [{ key: 'community', points: 0, available: false, explanation: 'No disponible' }] },
      { incidentId: order, categoryCode: 'pothole', status: 'Pending', level: 'high', score: 78, longitude: -96.93, latitude: 19.52 },
      { incidentId: user, categoryCode: 'waste', status: 'Assigned', level: 'medium', score: 32, longitude: -96.89, latitude: 19.54 },
      { incidentId: photo, categoryCode: 'waste', status: 'Pending', level: 'low', score: 14, longitude: -96.90, latitude: 19.55 },
    ]
    const page = { items, nextOffset: 40, municipalityId: municipality, methodologyVersion: 'municipal-v1' }
    responses.push(json(page))
    const result = await municipalIncidents.priorities(municipality, {}, 20, 20, signal)
    assertRequest('/incidents/municipalities/' + municipality + '/incidents/priorities?offset=20&limit=20&order=desc')
    assert.equal(last().signal, signal)
    assert.deepEqual(result, page)
    assert.deepEqual(priorityPoints(items).features.map(({ properties, geometry }) => [properties.incidentId, properties.level, geometry.coordinates]), [
      [incident, 'high', [-96.92, 19.53]], [order, 'high', [-96.93, 19.52]],
      [user, 'medium', [-96.89, 19.54]], [photo, 'low', [-96.90, 19.55]],
    ])
    assert.deepEqual(priorityPoints([]).features, [])
  })

  await t.test('La consulta filtra en el servidor y rechaza ámbitos ajenos o permisos revocados', async () => {
    const filters = { categoryCode: 'pothole', status: 'Pending', level: 'high' }
    responses.push(json({ items: [], nextOffset: null, municipalityId: incident }), json({ title: 'Sin autorización' }, 403),
      json({ title: 'Identity no está disponible' }, 503))
    await assert.rejects(municipalIncidents.priorities(municipality, filters, 0, 20, signal), /municipio seleccionado/)
    assertRequest('/incidents/municipalities/' + municipality +
      '/incidents/priorities?offset=0&limit=20&order=desc&categoryCode=pothole&status=Pending&level=high')
    for (const status of [403, 503]) {
      await assert.rejects(municipalIncidents.priorities(municipality, filters, 0, 20, signal),
        (error) => error instanceof account.ApiError && error.status === status)
    }
  })

  await t.test('OSRM recibe el orden manual y devuelve su GeoJSON y los tiempos sin recalcularlos en React', async () => {
    const original = [report, order, incident]
    const orderIds = moveStop(original, 1, -1)
    assert.deepEqual(orderIds, [order, report, incident])
    assert.deepEqual(moveStop(original, 0, -1), original)
    const geometry = { type: 'LineString', coordinates: [[-96.9, 19.5], [-96.91, 19.51], [-96.92, 19.52]] }
    const preview = { geometry, travelDurationSeconds: 130, totalDistanceMeters: 943, status: 'partial', saveToken: 'signed-preview' }
    const input = { start: { latitude: 19.5, longitude: -96.9 }, end: { latitude: 19.52, longitude: -96.92 },
      orderIds, criterion: 'priority', fixedOrder: true }
    responses.push(json(preview))
    assert.deepEqual(await routing.preview(municipality, input, signal), preview)
    assertRequest(`/incidents/municipalities/${municipality}/routes/preview`, 'POST')
    assert.deepEqual(JSON.parse(last().body), input)
    responses.push(json({ title: 'OSRM no está disponible' }, 503))
    await assert.rejects(routing.preview(municipality, input, signal), (error) => error.status === 503)

    responses.push(json({ id: key, revision: 1, state: 'Draft' }, 201))
    await routing.save(municipality, key, preview)
    assertRequest(`/incidents/municipalities/${municipality}/routes`, 'POST')
    assert.deepEqual(JSON.parse(last().body), { id: key, preview })
    const command = { revision: 1, acknowledgeExcluded: true, replacesId: report }
    responses.push(json({ id: key, revision: 2, state: 'Published' }))
    await routing.change(municipality, key, 'publish', command)
    assertRequest(`/incidents/municipalities/${municipality}/routes/${key}/publish`, 'POST')
    assert.deepEqual(JSON.parse(last().body), command)
  })

  await t.test('El trabajador consulta rutas propias y la navegación externa solo incluye el destino válido', async () => {
    responses.push(json({ items: [], nextOffset: null }), json({ preview: null, needsReview: true }), json({ title: 'Ajeno' }, 403))
    await routing.list(municipality, 20, true, signal)
    assertRequest(`/incidents/worker/municipalities/${municipality}/routes?offset=20&limit=20`)
    assert.deepEqual(await routing.detail(municipality, key, true, signal), { preview: null, needsReview: true })
    assertRequest(`/incidents/worker/municipalities/${municipality}/routes/${key}`)
    await assert.rejects(routing.detail(municipality, key, true, signal), (error) => error.status === 403)
    const url = new URL(navigationUrl({ latitude: 19.5, longitude: -96.9 }))
    assert.equal(url.origin, 'https://www.google.com')
    assert.deepEqual(Object.fromEntries(url.searchParams), { api: '1', destination: '19.5,-96.9', travelmode: 'driving' })
    assert.equal(navigationUrl({ latitude: 95, longitude: -96.9 }), undefined)
  })

  await t.test('Las capas espaciales piden GeoJSON por municipio y mantienen un error independiente de Incident', async () => {
    const spatial = { type: 'FeatureCollection', features: [],
      parameters: { municipalityId: municipality }, metrics: { clusterCount: 0, hotspotCount: 0 } }
    responses.push(json(spatial), json(spatial), json({}, 503))
    for (const kind of ['clusters', 'hotspots']) {
      assert.deepEqual(await geospatial.analysis(kind, { municipalityId: municipality }, signal), spatial)
      assert.equal(last().path, '/api/geo/' + kind + '?format=geojson&municipalityId=' + municipality)
      assert.equal(last().headers.Authorization, undefined)
    }
    await assert.rejects(geospatial.analysis('hotspots', { municipalityId: municipality }, signal), /503/)
  })

  await t.test('Acceso distingue red, límite de intentos y credenciales sin revelar la cuenta', async () => {
    for (const unsafe of ['El correo no existe', 'Cuenta desactivada', 'Confirma tu correo']) {
      responses.push(json({ message: unsafe }, 401))
      await assert.rejects(account.login('cuenta@example.test', 'credencial'), (error) =>
        accountError(error, 'login') === 'Correo o contraseña incorrectos.')
    }
    responses.push(json({ message: 'Dato interno' }, 429), json({ message: 'Trace interno' }, 503))
    await assert.rejects(account.login('cuenta@example.test', 'credencial'), (error) =>
      /demasiados intentos/i.test(accountError(error, 'login')))
    for (const operation of [() => account.login('cuenta@example.test', 'credencial'), () => account.login('cuenta@example.test', 'credencial')]) {
      await assert.rejects(operation, (error) => /No pudimos conectarnos/.test(accountError(error, 'login')))
    }
    const session = new account.ApiError(401, 'No autorizado')
    assert.equal(accountError(session, 'profile'), 'Tu sesión ha expirado. Inicia sesión nuevamente.')
  })

  await t.test('Recuperación neutral, errores de código y límites por campo', async () => {
    assert.match(recoveryAccepted, /^Si existe una cuenta/)
    assert.equal(emailIssue('  '), 'Escribe tu correo electrónico.')
    assert.equal(emailIssue('sin-arroba'), 'Introduce un correo electrónico válido.')
    assert.equal(emailIssue(' vecina@example.test '), '')
    assert.equal(nameIssue('surname', '  '), 'Escribe tus apellidos.')
    assert.equal(codeIssue('012345'), '')
    assert.match(codeIssue('12345'), /seis dígitos/)
    responses.push(json({ message: 'Causa interna' }, 400), json({ errors: { newPassword: ['Detalle de prueba'] } }, 400))
    await assert.rejects(account.publicPost('verify-email', { email: 'vecina@example.test', code: '000000' }), (error) =>
      accountError(error, 'verify') === 'El código es incorrecto o ha expirado. Solicita uno nuevo.')
    await assert.rejects(account.publicPost('reset-password', { email: 'vecina@example.test', code: '000000' }), (error) =>
      accountError(error, 'reset') === 'La contraseña debe cumplir los requisitos indicados.')
  })

  await t.test('El formulario distingue rechazos territoriales, errores recuperables y errores del servidor', () => {
    const rejected = new account.ApiError(422, 'Detalle técnico', 'outside_coverage')
    assert.match(territoryMessage(rejected), /fuera de los municipios disponibles/)
    const offline = new account.ApiError(503, 'Detalle técnico', 'geospatial_unavailable')
    assert.equal(territoryMessage(offline), undefined)
    assert.match(citizenError(offline, 'Alternativa'), /Reintenta la consulta/)
    assert.equal(citizenError(new account.ApiError(500, 'Trace interno'), 'Reintenta el envío'), 'Reintenta el envío')
    assert.match(citizenError(new ApiConnectionError('Socket cerrado'), 'Alternativa'), /perdió la conexión/)
  })
  assert.equal(responses.length, 0)
})
