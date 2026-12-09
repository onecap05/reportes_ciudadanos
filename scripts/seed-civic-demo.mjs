import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const gateway = 'http://127.0.0.1:8080'
const api = '/api/incidents'
const reports = api + '/reports'

export async function browserGrant(actor, action, input, send = fetch) {
  let response
  const headers = { Origin: 'http://127.0.0.1:5173', 'X-UrbanGo-Browser': '1' }
  if (action === 'refresh') headers.Cookie = input.cookie
  else headers['Content-Type'] = 'application/json'
  try {
    response = await send(gateway + '/api/identity/browser/' + action, {
      method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(18000),
      body: action === 'login' ? JSON.stringify(input) : undefined,
    })
  } catch {
    throw Error(actor + ': Identity no está disponible.')
  }
  if (!response.ok) {
    await response.body?.cancel()
    const reason = {
      401: action === 'login' ? 'Identity rechazó el inicio de sesión. Revisa las credenciales y que la cuenta esté activa y verificada.'
        : 'La sesión ya no puede renovarse. Vuelve a ejecutar el diagnóstico.',
      403: 'Identity rechazó el origen local de la sesión.',
      429: 'Identity limitó los intentos. Espera antes de reintentar.',
    }[response.status] ?? 'Identity devolvió HTTP ' + response.status + '.'
    throw Error(actor + ': ' + reason)
  }
  const data = await response.json().catch(() => null)
  const cookie = response.headers.getSetCookie().map(value => value.split(';', 1)[0])
    .find(value => /^urbango_refresh=[^;\s]+$/.test(value))
  if (!cookie || !data?.accessToken || !data.userId || !data.sessionId || !(data.expiresIn > 0)) {
    throw Error(actor + ': Identity devolvió una sesión incompleta.')
  }
  if (action === 'refresh' && (data.userId !== input.userId || data.sessionId !== input.sessionId)) {
    throw Error(actor + ': Identity devolvió una sesión distinta al renovar.')
  }
  return { accessToken: data.accessToken, userId: data.userId, sessionId: data.sessionId,
    expiresAt: Date.now() + data.expiresIn * 1000, cookie }
}
export const cities = [
  { key: 'xalapa', name: 'Xalapa', code: '30087', id: '758e8050-dd8a-4d87-b831-8a690b2cbe8c', latitude: 19.52745, longitude: -96.92330 },
  { key: 'coatepec', name: 'Coatepec', code: '30038', id: '7ae8b850-8739-430e-b72e-622007b66c8b', latitude: 19.45254, longitude: -96.96161 },
]

const scenarios = [
  ['Pending', 'pothole', 'Bache en carril de circulación', 'Se nota un hundimiento en el pavimento. Los vehículos reducen la velocidad para evitarlo.'],
  ['InReview', 'street-lighting', 'Luminaria intermitente', 'La lámpara enciende por ratos y deja oscuro el paso peatonal al anochecer.'],
  ['Assigned', 'pothole', 'Baches junto al cruce', 'Varios huecos seguidos dificultan el paso de vehículos y bicicletas.'],
  ['InProgress', 'pothole', 'Pavimento levantado al borde del carril', 'El material desprendido ocupa parte del carril y se dispersa con el tránsito.'],
  ['Resolved', 'pothole', 'Bache en la entrada del paso vehicular', 'Se observa un hueco profundo en la entrada. Después de llover se llena de agua.'],
  ['Assigned', 'pothole', 'Hoyo próximo a la guarnición', 'La orilla de la calle presenta un hueco que obliga a desviarse.'],
  ['InProgress', 'pothole', 'Hundimiento sobre la trayectoria de las ruedas', 'El pavimento cedió en un tramo corto y se percibe un golpe al pasar.'],
  ['Resolved', 'pothole', 'Carpeta asfáltica desprendida', 'Hay fragmentos de asfalto suelto cerca del paso vehicular.'],
  ['Pending', 'water-leak', 'Escurrimiento continuo sobre la banqueta', 'Corre agua desde la unión del pavimento con la banqueta incluso cuando no llueve.'],
  ['InReview', 'waste', 'Residuos acumulados cerca del paso', 'Hay bolsas y cartón sobre la banqueta que reducen el espacio para peatones.'],
  ['Assigned', 'street-lighting', 'Poste sin iluminación', 'La luminaria no enciende durante la noche y dificulta distinguir el cruce.'],
  ['InProgress', 'water-leak', 'Agua saliendo entre las juntas', 'Se ve agua brotar en varias juntas y correr hacia la parte baja del tramo.'],
  ['Resolved', 'waste', 'Desechos dispersos en espacio común', 'Se encontraron residuos ligeros esparcidos alrededor de una zona de paso.'],
  ['Pending', 'power-outage', 'Falla de suministro en un tramo', 'Se reporta interrupción de energía visible en el tramo durante la tarde.'],
  ['InReview', 'other', 'Daño en la rampa peatonal', 'Se desprendió un borde de concreto de la rampa y hay desnivel para las ruedas.'],
]
const offsets = [
  [0, 0], [.00015, .00018], [.00023, -.00017], [.00037, .00024], [.00055, -.00022],
  [-.00022, .00029], [-.00035, -.00025], [-.00048, .00012], [.004, .0014], [-.0030, .0035],
  [.003, -.0038], [-.0044, -.0023], [.0018, .0046], [-.0025, -.0043], [.0044, -.0014],
]

export function keyFor(batch, label) {
  const hex = createHash('sha256').update('urbango-civic-demo/v1/' + batch + '/' + label).digest('hex')
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-5' + hex.slice(13, 16)
    + '-8' + hex.slice(17, 20) + '-' + hex.slice(20, 32)
}

export function makePlan(batch) {
  if (!/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(batch)) throw Error('Identificador de lote DEMO inválido.')
  return cities.flatMap(city => scenarios.map(([target, categoryCode, title, description], index) => {
    const label = city.key + '-' + String(index + 1).padStart(2, '0')
    const marker = `[DEMO ${batch} ${label}]`
    return { label, city, target, picture: [0, 3, 12].includes(index), payload: {
      title: marker + ' ' + title, description: 'Ejercicio de demostración. ' + description,
      categoryCode, latitude: +(city.latitude + offsets[index][0]).toFixed(5),
      longitude: +(city.longitude + offsets[index][1]).toFixed(5),
    } }
  }))
}

export async function request(path, { method = 'GET', token, body, key, statuses = [200], binary = false } = {}) {
  const multipart = body instanceof FormData
  const response = await fetch(gateway + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(18000),
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(body && !multipart && { 'Content-Type': 'application/json' }),
      ...(key && { 'Idempotency-Key': key }),
    },
    body: multipart ? body : body === undefined ? undefined : JSON.stringify(body),
  })
  if (!statuses.includes(response.status)) {
    await response.body?.cancel()
    throw Error(method + ' ' + path + ' respondió HTTP ' + response.status)
  }
  const data = response.status === 204 || response.status >= 400 ? undefined
    : binary ? await response.arrayBuffer() : await response.json()
  return { status: response.status, data }
}

const get = async (call, path, token) => (await call(path, { token })).data
const post = (call, path, token, body, statuses, key) => call(path, { method: 'POST', token, body, statuses, key })
const municipal = city => api + '/municipalities/' + city.id
const workerPath = city => api + '/worker/municipalities/' + city.id

function responseArray(body, field, path) {
  const rows = body?.[field]
  if (!Array.isArray(rows)) throw Error('Respuesta incompatible de ' + path + ': se esperaba una lista en ' + field + '.')
  return rows
}

export async function diagnose(plan, tokens, call = request) {
  for (const service of ['identity','incidents','geo','community','notifications']) await get(call, '/api/' + service + '/health')
  const actors = {}
  const scopes = {}
  for (const [name, credential] of Object.entries(tokens)) {
    const city = cities.find(item => name === item.key + 'Manager' || name === item.key + 'Worker')
    if (!city && name !== 'citizen' && name !== 'community') throw Error('Actor desconocido.')
    const token = credential.trim()
    const fail = reason => { throw Error(name + ': ' + reason) }
    if (!token || /\s/.test(token)) fail('pega únicamente el access token, sin el prefijo Bearer.')
    let response
    try {
      response = await call('/api/identity/me', { token, statuses: [200, 401, 403] })
    } catch {
      fail('Identity no pudo consultar el perfil. Comprueba que el servicio esté disponible.')
    }
    if (response.status === 401) fail('Identity rechazó la sesión o el perfil. Puede ser un token inválido o vencido, una sesión revocada, una cuenta inactiva o un correo sin verificar.')
    if (response.status === 403) fail('Identity denegó el acceso al perfil.')
    const me = response.data
    const role = name.endsWith('Manager') ? 'municipal' : 'worker'
    if (!me?.id) fail('el perfil de Identity no contiene un identificador de usuario.')
    if (me.emailVerified !== true) fail('el perfil no confirma la verificación del correo.')
    if (me.systemAdmin === true) fail('el generador requiere una cuenta dedicada sin el rol system_admin.')
    if (!Array.isArray(me.municipalRoles)) fail('el perfil no incluye la lista municipalRoles del contrato de Identity.')
    if (city) {
      const assignments = me.municipalRoles.filter(item => item.role === role)
      if (!assignments.length) fail('la cuenta no tiene una asignación activa con el rol ' + role + '.')
      if (!assignments.some(item => item.municipalityId === city.id)) {
        fail('la asignación activa con el rol ' + role + ' no corresponde a ' + city.name + '.')
      }
    } else if (me.municipalRoles.length) {
      fail('el actor ciudadano requiere una cuenta sin asignaciones de personal.')
    }
    actors[name] = me.id
  }
  if (actors.citizen && actors.citizen === actors.community) throw Error('La confirmación requiere un ciudadano distinto del autor.')
  for (const city of cities) {
    const found = await get(call, '/api/geo/municipalities/' + city.id)
    if (!found.isActive || found.id !== city.id) throw Error(city.name + ' no está activo.')
    scopes[city.key] = { manager: actors[city.key + 'Manager'], worker: actors[city.key + 'Worker'] }
  }
  for (const { city, label, payload } of plan) {
    const { data: coverage } = await post(call, '/api/geo/locations/validate', undefined,
      { latitude: payload.latitude, longitude: payload.longitude })
    if (!coverage?.valid || coverage.reason !== 'inside' || coverage.municipality?.id !== city.id) {
      throw Error('Geospatial no confirmó el punto interior ' + label)
    }
  }
  return { actors, scopes }
}

async function allPages(call, path, token, limit = 20) {
  const rows = []
  let offset = 0
  for (let pages = 0; pages < limit; pages++) {
    const page = await get(call, path + (path.includes('?') ? '&' : '?') + 'limit=50&offset=' + offset, token)
    rows.push(...responseArray(page, 'items', path))
    if (page.nextOffset == null) return rows
    if (page.nextOffset <= offset) break
    offset = page.nextOffset
  }
  throw Error('No se pudo revisar la colección completa en ' + path)
}

function assertReport(report, fixture) {
  if (!report?.id || !report.incidentId || report.title !== fixture.payload.title ||
      report.municipalityId !== fixture.city.id || report.categoryCode !== fixture.payload.categoryCode ||
      report.latitude !== fixture.payload.latitude || report.longitude !== fixture.payload.longitude ||
      report.description !== fixture.payload.description) {
    throw Error('La API no devolvió el reporte DEMO esperado: ' + fixture.label)
  }
}

async function applyEvidence(call, path, token, batch, fixture) {
  const filename = 'DEMO-' + batch + '-' + fixture.label + '.png'
  const rows = responseArray(await get(call, path, token), 'items', path)
  let item = rows.find(row => row.originalName === filename)
  if (!item) {
    const form = new FormData()
    form.set('file', new Blob([readFileSync(new URL('civic-demo-card.png', import.meta.url))], { type: 'image/png' }), filename)
    item = (await post(call, path, token, form, [200, 201])).data
  }
  if (!item?.id) throw Error('La API no devolvió el identificador de la evidencia DEMO.')
  const result = await call(path + '/' + item.id, { token, binary: true })
  if (!result.data?.byteLength) throw Error('La evidencia DEMO no pudo leerse desde MinIO.')
  return item.id
}

async function advance(call, fixture, report, entry, tokens, actors, batch, persist) {
  const { city, target, label } = fixture
  const observation = 'DEMO ' + batch + ' · ' + label
  const managerToken = tokens[city.key + 'Manager']
  const workerToken = tokens[city.key + 'Worker']
  const workerId = actors[city.key + 'Worker']
  if (!managerToken || target === 'Pending') return report.status
  const incident = municipal(city) + '/incidents/' + report.incidentId
  let state = await get(call, incident, managerToken)
  if (state.status === 'Pending') {
    state = (await post(call, incident + '/status', managerToken, { status: 'InReview', revision: state.revision, observation })).data
  }
  if (target === 'InReview' || !workerToken) return state.status
  if (state.status === 'InReview') {
    const result = await post(call, incident + '/orders', managerToken,
      { workerId, revision: state.revision, observation }, [201])
    entry.orderId = result.data.id
    persist()
  }
  if (!entry.orderId) {
    const rows = await allPages(call, workerPath(city) + '/orders', workerToken)
    const history = await allPages(call, workerPath(city) + '/orders/history', workerToken)
    const matching = [...rows, ...history].filter(item => item.incidentId === report.incidentId)
    if (matching.length !== 1) throw Error('No se encontró una única orden DEMO compatible para ' + label)
    entry.orderId = matching[0].id
    persist()
  }
  const path = workerPath(city) + '/orders/' + entry.orderId
  let { order } = await get(call, path, workerToken)
  if (order.workerId !== workerId || order.incidentId !== report.incidentId) throw Error('La orden DEMO cambió de alcance.')
  if (target === 'Assigned') return (await get(call, incident, managerToken)).status
  async function change(action, fields = {}) {
    await post(call, path + '/' + action, workerToken, { revision: order.revision, observation, ...fields },
      [200], keyFor(batch, label + '/' + action))
    order = (await get(call, path, workerToken)).order
  }
  if (order.status === 'Assigned') await change('start')
  if (order.status === 'InProgress' && order.progress < 45) await change('progress', { progress: 45 })
  if (target === 'Resolved' && order.status === 'InProgress') {
    if (order.resolutionPhotoRevision !== order.revision) {
      const form = new FormData()
      form.set('file', new Blob([readFileSync(new URL('civic-demo-card.png', import.meta.url))], { type: 'image/png' }), 'DEMO-reparacion.png')
      await post(call, path + '/resolution-photo?revision=' + order.revision, workerToken, form, [200])
    }
    await change('complete')
  }
  state = await get(call, incident, managerToken)
  if (target === 'Resolved' && state.status === 'InProgress' && order.status === 'Completed') {
    state = (await post(call, incident + '/status', managerToken, { status: 'Resolved', revision: state.revision, observation })).data
  }
  return state.status
}

async function itineraries(call, plan, journal, city, tokens, persist) {
  const workerToken = tokens[city.key + 'Worker']
  const managerToken = tokens[city.key + 'Manager']
  if (!workerToken || !managerToken) return
  const path = municipal(city) + '/routes'
  const routeLabels = new Set(['02','03','04','06','07','11','12'].map(n => city.key + '-' + n))
  const active = plan.filter(item => item.city === city && routeLabels.has(item.label)
    && ['Assigned','InProgress'].includes(journal.reports[item.label]?.status))
  for (const [index, stops] of [active.slice(0, 2), active.slice(2, 4)].entries()) {
    if (stops.length !== 2) continue
    const id = keyFor(journal.batch, city.key + '/route/' + index)
    let { data: route } = await call(path + '/' + id, { token: managerToken, statuses: [200, 404] })
    const orderIds = stops.map(stop => journal.reports[stop.label].orderId)
    if (!route) {
      const start = { latitude: city.latitude, longitude: city.longitude }
      const { data: preview } = await post(call, path + '/preview', managerToken,
        { start, orderIds, criterion: index ? 'efficient' : 'priority' })
      if (responseArray(preview, 'excludedOrders', path + '/preview').length ||
          responseArray(preview, 'stops', path + '/preview').length !== stops.length || preview.geometry?.type !== 'LineString') {
        console.log(city.name + ': OSRM devolvió una ruta incompleta. Queda pendiente.')
        continue
      }
      await post(call, path, managerToken, { id, preview }, [200, 201])
      route = await get(call, path + '/' + id, managerToken)
    }
    const savedStops = responseArray(route.preview, 'stops', path + '/' + id)
    if (route.itinerary?.id !== id || route.itinerary.workerId !== journal.actors[city.key + 'Worker'] ||
        savedStops.length !== orderIds.length || savedStops.some(stop => !orderIds.includes(stop.orderId))) {
      throw Error('El itinerario existente no coincide con las órdenes DEMO esperadas.')
    }
    const entry = journal.routes[id] = { municipalityId: city.id, status: route.itinerary.state, orderIds }
    persist()
    if (index === 0 && route.itinerary.state === 'Draft') {
      route = (await post(call, path + '/' + id + '/publish', managerToken, { revision: route.itinerary.revision })).data
      entry.status = route.state
      persist()
    }
    if (entry.status === 'Published') await get(call, workerPath(city) + '/routes/' + id, workerToken)
  }
}

async function confirmCommunity(call, incidentId, token) {
  const path = '/api/community/incidents/' + incidentId
  for (let attempt = 0; attempt < 8; attempt++) {
    const summary = (await call(path + '/summary', { token, statuses: [200, 404] })).data
    if (summary) {
      if (summary.confirmedByMe) return true
      const result = await post(call, path + '/confirmations', token, undefined, [200, 409])
      if (result.status === 200) return true
      return Boolean((await get(call, path + '/summary', token)).confirmedByMe)
    }
    await delay(1000)
  }
  return false
}

export async function applyPlan(plan, journal, tokens, persist, call = request) {
  for (const fixture of plan) {
    const { label, payload } = fixture
    const entry = journal.reports[label] ??= {}
    const existing = entry.reportId ? await get(call, reports + '/' + entry.reportId, tokens.citizen) : null
    const report = existing ?? (await post(call, reports, tokens.citizen, payload,
      [200, 201], keyFor(journal.batch, label))).data
    assertReport(report, fixture)
    Object.assign(entry, { reportId: report.id, incidentId: report.incidentId, folio: report.folio,
      municipalityId: fixture.city.id, status: report.status })
    persist()
    if (fixture.picture) {
      entry.evidenceId = await applyEvidence(call, reports + '/' + report.id + '/evidence', tokens.citizen, journal.batch, fixture)
      persist()
    }
    entry.status = await advance(call, fixture, report, entry, tokens, journal.actors, journal.batch, persist)
    persist()
  }
  for (const city of cities) {
    if (tokens.community) {
      for (const fixture of plan.filter(item => item.city === city && ['03','04'].some(n => item.label.endsWith('-' + n)))) {
        const entry = journal.reports[fixture.label]
        entry.communityConfirmed = await confirmCommunity(call, entry.incidentId, tokens.community)
        persist()
      }
    }
    await itineraries(call, plan, journal, city, tokens, persist).catch(error => {
      console.log(city.name + ': itinerarios pendientes. ' + error.message)
    })
  }
}

const publicStates = new Set(['Assigned', 'InProgress', 'Resolved'])

async function verifyProjections(plan, journal, tokens, call) {
  for (const city of cities) {
    const fixtures = plan.filter(item => item.city === city)
    const entries = fixtures.map(item => journal.reports[item.label])
    const query = new URLSearchParams({ municipalityId: city.id, south: city.latitude - .01,
      north: city.latitude + .01, west: city.longitude - .01, east: city.longitude + .01 })
    const path = '/api/geo/incidents/in-bounds?' + query
    let publicRows
    for (let attempt = 0; attempt < 12; attempt++) {
      publicRows = []
      let cursor = null
      for (let page = 0; page < 20; page++) {
        const result = await get(call, path + (cursor ? '&after=' + encodeURIComponent(cursor) : ''))
        publicRows.push(...responseArray(result, 'items', path))
        cursor = result.nextCursor
        if (!cursor) break
      }
      if (cursor) throw Error('La proyección pública supera el límite de verificación.')
      if (entries.every(entry => !publicStates.has(entry.status) ||
        publicRows.some(item => item.incidentId === entry.incidentId && item.status === entry.status))) break
      await delay(1000)
    }
    const unexpected = entries.filter(entry => !publicStates.has(entry.status)
      && publicRows.some(row => row.incidentId === entry.incidentId))
    if (unexpected.length) throw Error(city.name + ': Geospatial muestra incidentes DEMO que deberían ser privados.')
    const visible = entries.filter(entry => publicRows.some(row => row.incidentId === entry.incidentId && row.status === entry.status))
    const spatial = '/api/geo/'
    const filter = '?municipalityId=' + city.id
    const cluster = await get(call, spatial + 'clusters' + filter)
    const hotspots = await get(call, spatial + 'hotspots' + filter)
    const manager = tokens[city.key + 'Manager']
    let priorities
    if (manager) {
      const ids = new Set(entries.map(item => item.incidentId))
      priorities = (await allPages(call, municipal(city) + '/incidents/priorities', manager))
        .filter(item => ids.has(item.incidentId))
        .reduce((result, item) => ({ ...result, [item.level]: (result[item.level] ?? 0) + 1 }), {})
    }
    console.log(JSON.stringify({ municipio: city.name, visiblesDelLote: visible.length,
      esperadosPublicos: entries.filter(entry => publicStates.has(entry.status)).length,
      clustersMunicipales: responseArray(cluster, 'clusters', spatial + 'clusters').length,
      hotspotsMunicipales: responseArray(hotspots, 'hotspots', spatial + 'hotspots').length, nivelesDelLote: priorities }))
  }
}

function printPlan(plan, scopes) {
  for (const { label, city, target, picture, payload } of plan) {
    const { manager, worker } = scopes[city.key]
    const effective = !manager || target === 'Pending' ? 'Pending' : !worker ? 'InReview' : target
    const transition = effective === target ? effective : effective + ' (objetivo: ' + target + ')'
    console.log(`${label} · ${payload.categoryCode} · ${transition}${picture ? ' · imagen DEMO' : ''} · ${payload.title}`)
  }
  for (const city of cities) {
    const { manager, worker } = scopes[city.key]
    console.log(city.name + ': ' + (manager && worker ? '9 órdenes posibles; hasta 1 itinerario publicado y 1 borrador.'
      : 'Órdenes y rutas pendientes hasta validar una cuenta municipal y una de cuadrilla.'))
  }
  console.log('Fechas: asignadas por el servidor al crear y transicionar. Sin direcciones postales inventadas.')
  console.log('Los reportes Pending e InReview no se muestran públicamente en Geospatial.')
}

async function main() {
  const { batch, mode, tokens = {}, sessions = {}, actor, credentials } = JSON.parse(readFileSync(0, 'utf8'))
  if (mode === 'login') {
    console.log(JSON.stringify(await browserGrant(actor, 'login', credentials)))
    return
  }
  for (const name of Object.keys(tokens)) tokens[name] = tokens[name].trim()
  if (mode !== 'plan' && mode !== 'apply') throw Error('Usa la entrada PowerShell del generador.')
  const plan = makePlan(batch)
  for (const [name, session] of Object.entries(sessions)) tokens[name] = session.accessToken
  const names = new Map(Object.entries(tokens).map(([name, token]) => [token, name]))
  const call = async (path, options = {}) => {
    const name = names.get(options.token)
    let session = sessions[name]
    if (!session || mode === 'plan') return request(path, options)
    if (session.expiresAt <= Date.now() + 30000) {
      session = sessions[name] = await browserGrant(name, 'refresh', session)
    }
    return request(path, { ...options, token: session.accessToken })
  }
  const { actors, scopes } = await diagnose(plan, tokens, call)
  const folder = fileURLToPath(new URL('../secrets/local-demo/', import.meta.url))
  const inventory = resolve(folder, batch + '.json')
  if (mode === 'plan') {
    printPlan(plan, scopes)
    if (existsSync(inventory)) {
      const previous = JSON.parse(readFileSync(inventory, 'utf8'))
      for (const [role, id] of Object.entries(actors)) {
        if (previous.actors[role] && previous.actors[role] !== id) throw Error('El inventario pertenece a otra cuenta para ' + role)
      }
      console.log('Reportes registrados en el inventario del lote: ' + Object.keys(previous.reports).length)
    }
    if (tokens.citizen) {
      const own = await allPages(call, reports, tokens.citizen)
      console.log('Reportes del lote encontrados en Incident: ' + own.filter(row => row.title.startsWith('[DEMO ' + batch + ' ')).length)
    }
    console.log(`${plan.length} reportes previstos. Diagnóstico de solo lectura; 0 registros creados.`)
    return
  }
  if (!actors.citizen) throw Error('Falta la cuenta ciudadana dedicada.')
  mkdirSync(folder, { recursive: true })
  const lock = inventory + '.lock'
  const fd = openSync(lock, 'wx')
  try {
    const journal = existsSync(inventory) ? JSON.parse(readFileSync(inventory, 'utf8')) : {
      version: 1, batch, actors: {}, reports: {}, routes: {},
    }
    if (journal.version !== 1 || journal.batch !== batch) throw Error('Inventario no compatible.')
    for (const [role, id] of Object.entries(actors)) {
      if (journal.actors[role] && journal.actors[role] !== id) throw Error('No cambies la cuenta de ' + role + ' en un lote iniciado.')
      journal.actors[role] = id
    }
    function persist() {
      writeFileSync(inventory + '.tmp', JSON.stringify(journal, null, 2))
      renameSync(inventory + '.tmp', inventory)
    }
    persist()
    await applyPlan(plan, journal, tokens, persist, call)
    const results = Object.values(journal.reports)
    const states = Object.fromEntries([...new Set(results.map(row => row.status))]
      .map(state => [state, results.filter(row => row.status === state).length]))
    console.log(JSON.stringify({ reportes: results.length, estados: states,
      evidencias: results.filter(row => row.evidenceId).length, ordenes: results.filter(row => row.orderId).length,
      itinerarios: Object.values(journal.routes).map(route => route.status), inventario: inventory }))
    await verifyProjections(plan, journal, tokens, call)
  } finally {
    closeSync(fd)
    unlinkSync(lock)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
