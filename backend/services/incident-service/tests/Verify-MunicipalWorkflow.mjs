import assert from 'node:assert/strict'
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { cleanupIncidentFixtures, db, eventually, png, settleIncidentEvents, testVideo } from './ComposeFixtures.mjs'

const gateway = process.env.INCIDENT_TEST_GATEWAY || 'http://localhost:8080'
const root = '/api/incidents'
const fixtures = Array.from({ length: 5 }, () => randomUUID())
const [admin, worker, peer, foreignWorker, author] = fixtures
const emails = fixtures.map(id => 'incident-workflow-' + id + '@example.test')
const fixtureIds = fixtures.map(id => "'" + id + "'::uuid").join(',')
const authorFilter = '"CitizenId"=\'' + author + '\''
const password = randomBytes(24).toString('base64url') + 'a1'
const salt = randomBytes(16)
const hash = ['pbkdf2-sha256', '600000', salt.toString('base64'),
  pbkdf2Sync(password, salt, 600000, 32, 'sha256').toString('base64')].join('$')
const points = JSON.parse(db('geospatial_db', readFileSync(
  new URL('../../geospatial-service/tests/Location-Fixtures.sql', import.meta.url), 'utf8')))
const [xalapa, coatepec] = ['30087', '30038'].map(key => ({ id: points[key].id, ...JSON.parse(points[key].body) }))
const municipal = root + '/municipalities/' + xalapa.id
const anotherMunicipality = root + '/municipalities/' + coatepec.id
const workerOrders = root + '/worker/municipalities/' + xalapa.id + '/orders'
const testMedia = process.argv.includes('--media')

async function call(path, expected, token, data, options = {}) {
  const headers = { ...options.headers, ...(token ? { Authorization: 'Bearer ' + token } : {}) }
  if (options.range) headers.Range = options.range
  const file = data instanceof FormData
  if (data && !file) headers['Content-Type'] = 'application/json'
  const response = await fetch(gateway + path, {
    method: options.method || (data ? 'POST' : 'GET'), headers,
    body: data && (file ? data : JSON.stringify(data)),
    signal: AbortSignal.timeout(25000),
  })
  const content = response.headers.get('content-type')
  const body = content?.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer())
  assert.ok([expected].flat().includes(response.status), path + ' respondió ' + response.status +
    ' (esperado ' + expected + ')' + (body?.title ? ': ' + body.title : ''))
  return { status: response.status, headers: response.headers, body }
}

function upload(bytes, name = 'evidencia.dat', type = 'application/octet-stream') {
  const form = new FormData()
  form.set('file', new Blob(Array.isArray(bytes) ? bytes : [bytes], { type }), name)
  return form
}

function padding(size) {
  const bytes = Buffer.alloc(size)
  bytes.writeUInt32BE(size, 0)
  bytes.write('free', 4)
  return bytes
}

function role(user, municipality, code) {
  db('identity_db', 'INSERT INTO municipal_role_assignments ("UserId","MunicipalityId","Role","AssignedAt") VALUES ' +
    "('" + user + "','" + municipality + "','" + code + "',now())")
}

async function createReport(token, point, title) {
  return (await call(root + '/reports', 201, token, {
    title, description: 'Reporte temporal de integración', categoryCode: 'pothole',
    latitude: point.latitude, longitude: point.longitude,
  })).body
}

async function assertScopedPhoto(path, token, size) {
  const downloaded = await call(path, 200, token)
  assert.equal(downloaded.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(downloaded.headers.get('content-type'), 'image/png')
  assert.equal(downloaded.body.length, size)
}

try {
  const rows = fixtures.map((id, index) =>
    "('" + id + "','" + emails[index] + "','" + emails[index].toUpperCase() + "','" + hash + "','Incident','Prueba',true,true,now())")
  db('identity_db', 'INSERT INTO users ("Id","Email","NormalizedEmail","PasswordHash","Name","Surname",' +
    '"EmailVerified","IsActive","CreatedAt") VALUES ' + rows.join(','))
  role(admin, xalapa.id, 'municipal')
  role(worker, xalapa.id, 'worker')
  role(peer, xalapa.id, 'worker')
  role(foreignWorker, coatepec.id, 'worker')
  const [adminToken, workerToken, peerToken, foreignToken, citizenToken] = await Promise.all(emails.map(async email =>
    (await call('/api/identity/login', 200, null, { email, password })).body.accessToken))

  const report = await createReport(citizenToken, xalapa, 'Revisión y reparación')
  const rejected = await createReport(citizenToken, xalapa, 'Revisión rechazada')
  const cancelled = await createReport(citizenToken, xalapa, 'Orden suspendida')
  const outside = await createReport(citizenToken, coatepec, 'Aislamiento municipal')
  const incident = municipal + '/incidents/' + report.incidentId
  const outsideInXalapa = municipal + '/incidents/' + outside.incidentId
  const detail = async path => (await call(path, 200, adminToken)).body
  const status = (path, expected, revision, target, observation) =>
    call(path + '/status', expected, adminToken, { revision, status: target, observation })
  const community = '/api/community/incidents/' + report.incidentId
  const nearby = '/api/geo/incidents/nearby?' + new URLSearchParams({
    latitude: xalapa.latitude, longitude: xalapa.longitude, radiusMeters: 25, limit: 100,
  })
  const geo = async () => (await call(nearby, 200)).body.items.find(row => row.incidentId === report.incidentId)
  const scopedId = "'" + report.incidentId + "'"
  const outboxCount = () => db('incident_db', 'SELECT count(*) FROM incident_outbox WHERE "IncidentId"=' + scopedId)

  const creation = await settleIncidentEvents([report.incidentId])
  assert.deepEqual(creation.map(row => row.Type).sort(),
    ['IncidentCommunitySnapshotV1', 'IncidentCreatedV1', 'IncidentNotificationRequestedV1'].sort())
  assert.equal((await geo())?.status, 'Pending', 'Un reporte pendiente debe aparecer en el mapa de incidentes activos')
  assert.equal((await call(community + '/summary', 200, citizenToken)).body.isOpen, true)
  await call(community + '/confirmations', 403, citizenToken, {})
  assert.equal((await call(community + '/confirmations', 200, adminToken, {})).body.confirmations, 1)
  await eventually(() => db('incident_db', 'SELECT "Score" FROM incident_community_priority WHERE "IncidentId"=' +
    scopedId + ' AND "Revision"=1 AND "Level"=\'low\'') === '1', 'la prioridad devuelta por Community')

  await call(municipal + '/incidents', 401)
  await call(municipal + '/incidents', 401, 'invalid-session')
  await call(municipal + '/incidents', 403, citizenToken)
  await call(municipal + '/incidents', 403, workerToken)
  await call(anotherMunicipality + '/incidents', 403, adminToken)
  await call(outsideInXalapa, 404, adminToken)
  await status(outsideInXalapa, 404, 2, 'InReview')
  role(admin, coatepec.id, 'municipal')
  assert.equal((await detail(anotherMunicipality + '/incidents/' + outside.incidentId)).id, outside.incidentId)

  const filters = new URLSearchParams({ status: 'Pending', categoryCode: 'pothole', folio: report.folio.toLowerCase(),
    from: report.createdAt.slice(0, 10), to: new Date(Date.parse(report.createdAt) + 60_000).toISOString(), order: 'asc', limit: '1' })
  const found = await detail(municipal + '/incidents?' + filters)
  assert.deepEqual(found.items.map(row => row.id), [report.incidentId])
  assert.equal(found.nextOffset, null)
  const first = await detail(municipal + '/incidents?limit=1&order=desc')
  assert.equal(first.nextOffset, 1)
  const second = await detail(municipal + '/incidents?limit=1&offset=1&order=desc')
  assert.notEqual(first.items[0].id, second.items[0].id)
  assert.deepEqual((await detail(municipal + '/incidents?folio=' + outside.folio)).items, [])
  await call(municipal + '/incidents?status=1&limit=0', 400, adminToken)
  assert.deepEqual((await detail(incident + '/reports')).items.map(row => row.id), [report.id])
  assert.equal((await detail(incident)).status, 'Pending')

  const form = new FormData()
  form.set('file', new Blob([png(10)], { type: 'image/png' }), 'reporte.png')
  const uploaded = (await call(root + '/reports/' + report.id + '/evidence', 201, citizenToken, form)).body
  let uploadedVideo
  if (testMedia) {
    assert.equal(uploaded.kind, 'image')
    const evidence = root + '/reports/' + report.id + '/evidence'
    const mp4 = testVideo('mp4', 'red')
    const webm = testVideo('webm', 'blue')
    const padded = [mp4, padding(32 * 1024 * 1024)]
    await call(evidence, 400, citizenToken, upload(Buffer.from('MZ no es un video'), 'falso.mp4', 'video/mp4'))
    await call(evidence, 400, citizenToken, upload(mp4.subarray(0, 24), 'truncado.mp4'))
    await call(evidence, 400, citizenToken, upload(Buffer.alloc(0), 'vacio.webm', 'video/webm'))
    await call(evidence, 413, citizenToken, upload([mp4, padding(100 * 1024 * 1024)]))
    const captures = await Promise.all([
      call(evidence, 201, citizenToken, upload(padded, 'movil.exe')),
      call(evidence, 201, citizenToken, upload(webm, 'captura.webm')),
    ])
    uploadedVideo = captures[0].body
    assert.equal(uploadedVideo.kind, 'video')
    assert.equal(uploadedVideo.mimeType, 'video/mp4')
    assert.equal(captures[1].body.mimeType, 'video/webm')
    assert.equal((await call(evidence, 200, citizenToken, upload(padded, 'reintento.mp4'))).body.id, uploadedVideo.id)
    await call(evidence, 409, citizenToken, upload(mp4, 'otro.mp4'))
    const mov = testVideo('mov', 'green')
    const converted = (await call(root + '/reports/' + rejected.id + '/evidence', 201, citizenToken,
      upload(mov, 'iPhone.mov', 'video/quicktime'))).body
    assert.equal(converted.mimeType, 'video/mp4')
    assert.equal(converted.originalName, 'iPhone.mov')
    assert.equal((await call(evidence, 200, citizenToken)).body.items.length, 3)

    const url = evidence + '/' + uploadedVideo.id
    const full = await call(url, 200, citizenToken)
    assert.match(full.headers.get('content-disposition'), /^inline.*movil\.mp4/)
    assert.equal(full.headers.get('accept-ranges'), 'bytes')
    assert.equal(full.body.length, uploadedVideo.size)
    const part = await call(url, 206, citizenToken, null, { range: 'bytes=3-14' })
    assert.equal(part.headers.get('content-range'), 'bytes 3-14/' + uploadedVideo.size)
    assert.deepEqual(part.body, full.body.subarray(3, 15))
    const tail = await call(url, 206, citizenToken, null, { range: 'bytes=-16' })
    assert.deepEqual(tail.body, full.body.subarray(-16))
    const invalid = await call(url, 416, citizenToken, null, { range: 'bytes=' + uploadedVideo.size + '-' })
    assert.equal(invalid.headers.get('content-range'), 'bytes */' + uploadedVideo.size)
    assert.equal((await call(url, 200, citizenToken, null, { method: 'HEAD' })).headers.get('content-length'), String(uploadedVideo.size))
    await call(url, 401, null, null, { range: 'bytes=0-3' })
    await call(url, 404, peerToken, null, { range: 'bytes=0-3' })

    const playback = url + '/playback'
    const post = { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', Origin: 'http://localhost:5173' } }
    await call(playback, 401, null, null, post)
    await call(playback, 404, peerToken, null, post)
    await call(evidence + '/' + uploaded.id + '/playback', 404, citizenToken, null, post)
    await call(playback, 403, citizenToken, null, { ...post, headers: { 'Sec-Fetch-Site': 'cross-site' } })
    const secure = await call(playback, 204, citizenToken, null, { ...post, headers: { Origin: 'https://urbango.example' } })
    assert.match(secure.headers.get('set-cookie'), /; secure(?:;|$)/i)
    const granted = await call(playback, 204, citizenToken, null, post)
    const setCookie = granted.headers.get('set-cookie')
    assert.ok(setCookie)
    assert.match(setCookie, /httponly/i)
    assert.match(setCookie, /samesite=strict/i)
    assert.match(setCookie, /max-age=600/i)
    assert.ok(setCookie.includes('path=' + playback))
    const cookie = setCookie.split(';')[0]
    assert.ok(!cookie.includes(citizenToken))
    const ranged = { range: 'bytes=3-14', headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' } }
    const streamed = await call(playback, 206, null, null, ranged)
    assert.deepEqual(streamed.body, part.body)
    assert.equal(streamed.headers.get('content-range'), part.headers.get('content-range'))
    assert.equal(streamed.headers.get('cross-origin-resource-policy'), 'same-origin')
    await call(playback, 416, null, null, { ...ranged, range: 'bytes=' + uploadedVideo.size + '-' })
    assert.equal((await call(playback, 200, null, null, { method: 'HEAD', headers: ranged.headers }))
      .headers.get('content-length'), String(uploadedVideo.size))
    await call(playback, 401, null)
    await call(playback, 403, null, null, { headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-site' } })
    await call(evidence + '/' + captures[1].body.id + '/playback', 401, null, null, ranged)

    const temporarySession = (await call('/api/identity/login', 200, null, { email: emails[4], password })).body
    const revokeCookie = (await call(playback, 204, temporarySession.accessToken, null, post)).headers.get('set-cookie').split(';')[0]
    const { sid } = JSON.parse(Buffer.from(temporarySession.accessToken.split('.')[1], 'base64url').toString())
    assert.match(sid, /^[0-9a-f-]{36}$/i)
    db('identity_db', 'UPDATE refresh_sessions SET "ExpiresAt"=now() WHERE "SessionId"=\'' +
      sid + '\' AND "UserId"=\'' + author + '\'')
    await call(playback, 401, null, null, { headers: { Cookie: revokeCookie } })
  }
  const photos = incident + '/reports/' + report.id + '/evidence'
  assert.ok((await detail(photos)).items.some(row => row.id === uploaded.id))
  await assertScopedPhoto(photos + '/' + uploaded.id, adminToken, uploaded.size)
  await call(incident + '/reports/' + outside.id + '/evidence/' + uploaded.id, 404, adminToken)
  await call(photos, 403, workerToken)
  if (uploadedVideo) {
    const partial = await call(photos + '/' + uploadedVideo.id, 206, adminToken, null, { range: 'bytes=0-7' })
    assert.equal(partial.body.length, 8)
    await call(outsideInXalapa + '/reports/' + report.id + '/evidence/' + uploadedVideo.id, 404, adminToken)
  }

  await status(incident, 409, 2, 'Resolved')
  await status(incident, 409, 2, 'Assigned')
  const review = (await status(incident, 200, 2, 'InReview', 'Se valida la solicitud')).body
  assert.equal(review.revision, 3)
  assert.equal(review.status, 'InReview')
  await eventually(async () => (await geo())?.status === 'InReview', 'el incidente en revision en el mapa activo')
  const assign = (path, expected, workerId, revision) => call(path + '/orders', expected, adminToken, { workerId, revision })
  await assign(incident, 422, foreignWorker, review.revision)
  await assign(incident, 422, randomUUID(), review.revision)
  db('identity_db', 'UPDATE users SET "IsActive"=false WHERE "Id"=\'' + peer + '\'')
  await assign(incident, 422, peer, review.revision)
  await call(workerOrders, 401, peerToken)
  db('identity_db', 'UPDATE users SET "IsActive"=true WHERE "Id"=\'' + peer + '\'')
  assert.equal((await detail(incident)).revision, review.revision)

  const assignments = await Promise.all([worker, peer].map(id => assign(incident, [201, 409], id, review.revision)))
  assert.deepEqual(assignments.map(result => result.status).sort(), [201, 409])
  const winner = assignments.find(result => result.status === 201)
  const order = winner.body
  assert.equal(order.assignedBy, admin)
  assert.equal(order.incidentId, report.incidentId)
  const ownerToken = order.workerId === worker ? workerToken : peerToken
  const otherToken = order.workerId === worker ? peerToken : workerToken
  await assign(incident, 409, order.workerId, (await detail(incident)).revision)
  assert.equal((await detail(winner.headers.get('location'))).order.id, order.id)
  assert.deepEqual((await detail(municipal + '/orders?status=Assigned')).items.filter(row => row.incidentId === report.incidentId)
    .map(row => row.id), [order.id])
  assert.equal((await call(workerOrders, 200, ownerToken)).body.items.find(row => row.id === order.id).workerId, order.workerId)
  await call(workerOrders, 403, foreignToken)
  const work = workerOrders + '/' + order.id
  await call(work, 404, otherToken)
  await call(work + '/evidence/' + uploaded.id, 404, otherToken)
  await call(work + '/start', 404, otherToken, { revision: order.revision })
  await call(work + '/start', 403, adminToken, { revision: order.revision })
  assert.ok((await call(work + '/evidence', 200, ownerToken)).body.items.some(row => row.id === uploaded.id))
  await assertScopedPhoto(work + '/evidence/' + uploaded.id, ownerToken, uploaded.size)
  if (uploadedVideo) {
    const url = work + '/evidence/' + uploadedVideo.id
    const partial = await call(url, 206, ownerToken, null, { range: 'bytes=0-7' })
    assert.equal(partial.body.length, 8)
    await call(url, 404, otherToken, null, { range: 'bytes=0-7' })
  }
  await call(work + '/complete', 409, ownerToken, { revision: order.revision })
  const started = (await call(work + '/start', 200, ownerToken, { revision: order.revision, observation: 'En sitio' })).body
  assert.equal(started.status, 'InProgress')
  const inProgress = await detail(incident)
  assert.equal(inProgress.status, 'InProgress')
  await eventually(async () => (await geo())?.status === 'InProgress', 'el estado InProgress en Geospatial')
  const beforeCompletion = outboxCount()
  await status(incident, 409, inProgress.revision, 'Resolved')
  const progress = await Promise.all([30, 50].map(value => call(work + '/progress', [200, 409], ownerToken,
    { revision: started.revision, progress: value, observation: 'Avance registrado' })))
  assert.deepEqual(progress.map(result => result.status).sort(), [200, 409])
  const current = progress.find(result => result.status === 200).body
  await call(work + '/progress', 409, ownerToken, { revision: current.revision, progress: 0 })
  await call(work + '/progress', 400, ownerToken, { revision: current.revision, progress: 100 })
  await call(work + '/complete', 409, ownerToken, { revision: current.revision })
  const photoPath = work + '/resolution-photo?revision=' + current.revision
  await call(photoPath, 404, otherToken, upload(png(20), 'reparacion.png', 'image/png'))
  const photo = (await call(photoPath, 200, ownerToken, upload(png(20), 'reparacion.png', 'image/png'))).body
  assert.ok(photo.resolutionPhotoId)
  assert.equal(photo.resolutionPhotoRevision, current.revision)
  await call(work + '/resolution-photo', 404, otherToken)
  await call(municipal + '/orders/' + order.id + '/resolution-photo', 200, adminToken)
  const complete = (await call(work + '/complete', 200, ownerToken, { revision: current.revision, observation: 'Reparación terminada' })).body
  assert.equal(complete.status, 'Completed')
  assert.equal(complete.progress, 100)
  assert.ok(complete.finishedAt)
  assert.equal((await detail(incident)).status, 'InProgress')
  assert.equal(outboxCount(), beforeCompletion)
  await call(incident + '/status', 403, ownerToken, { status: 'Resolved', revision: inProgress.revision })
  assert.ok((await call(workerOrders + '/history', 200, ownerToken)).body.items.some(row => row.id === order.id))
  assert.ok(!(await call(workerOrders, 200, ownerToken)).body.items.some(row => row.id === order.id))

  const activity = (await call(work + '/activity', 200, ownerToken)).body.items
  assert.deepEqual(activity.map(row => row.action), ['Assigned', 'Started', 'Progress', 'Completed'])
  assert.deepEqual(activity.map(row => row.actorId), [admin, order.workerId, order.workerId, order.workerId])
  assert.equal((await status(incident, 200, inProgress.revision, 'Resolved', 'Resultado aprobado')).body.status, 'Resolved')
  const history = (await detail(incident + '/history')).items
  assert.deepEqual(history.map(row => row.newStatus), ['InReview', 'Assigned', 'InProgress', 'Resolved'])
  assert.deepEqual(history.map(row => row.actorId), [admin, admin, order.workerId, admin])
  assert.deepEqual(history.map(row => row.incidentRevision), [3, 4, 5, 6])
  assert.equal((await call(root + '/reports/' + report.id, 200, citizenToken)).body.status, 'Resolved')
  const published = await settleIncidentEvents([report.incidentId])
  assert.equal(published.filter(row => row.Type === 'IncidentResolvedV1').length, 1)
  assert.equal(db('geospatial_db', 'SELECT "Status" FROM geo_incidents WHERE "IncidentId"=' + scopedId), 'Resolved',
    'La proyeccion debe conservar el estado Resolved')
  assert.equal(await geo(), undefined, 'El mapa activo debe retirar el incidente resuelto')
  assert.equal((await call(community + '/summary', 200, adminToken)).body.isOpen, false)
  await call(community + '/confirmations', 409, peerToken, {})
  const notices = async token => (await call('/api/notifications/inbox', 200, token)).body
    .filter(row => row.incidentId === report.incidentId).map(row => row.kind).sort()
  assert.deepEqual(await notices(citizenToken), ['incident-created', 'incident-resolved', 'status-changed', 'status-changed', 'status-changed'])
  assert.deepEqual(await notices(ownerToken), ['work-assigned'])
  assert.deepEqual(await notices(adminToken), [])

  const rejectedPath = municipal + '/incidents/' + rejected.incidentId
  await status(rejectedPath, 200, 2, 'InReview')
  await status(rejectedPath, 400, 3, 'Rejected')
  assert.equal((await status(rejectedPath, 200, 3, 'Rejected', 'Sin competencia municipal')).body.status, 'Rejected')
  const cancelledPath = municipal + '/incidents/' + cancelled.incidentId
  await status(cancelledPath, 200, 2, 'InReview')
  const cancelledOrder = (await assign(cancelledPath, 201, worker, 3)).body
  await status(cancelledPath, 200, 4, 'Cancelled', 'Atención suspendida')
  assert.equal((await call(workerOrders + '/' + cancelledOrder.id, 200, workerToken)).body.order.status, 'Cancelled')
  assert.equal((await call(workerOrders + '/' + cancelledOrder.id + '/activity', 200, workerToken)).body.items.at(-1).actorId, admin)
  await call(workerOrders + '/' + cancelledOrder.id + '/start', 409, workerToken, { revision: 2 })

  db('identity_db', 'DELETE FROM municipal_role_assignments WHERE "UserId"=\'' + order.workerId + '\'' +
    ' AND "MunicipalityId"=\'' + xalapa.id + '\' AND "Role"=\'worker\'')
  await call(work, 403, ownerToken)
  await call(work + '/evidence', 403, ownerToken)
  assert.equal(db('incident_db', 'SELECT count(*) FROM work_orders WHERE "IncidentId"=\'' + report.incidentId + '\''), '1')
  console.log('Compose: gestión municipal, MinIO, proyección Geospatial, prioridad Community y avisos Notification verificados.')
  if (testMedia) console.log('Compose: MP4, WebM, MOV HEVC, límites, rangos, reintentos, cookie acotada y revocación multimedia verificados.')
} finally {
  try {
    await cleanupIncidentFixtures(authorFilter, fixtures)
    assert.equal(db('incident_db', 'SELECT count(*) FROM reports WHERE ' + authorFilter), '0')
  } finally {
    db('identity_db', 'BEGIN; DELETE FROM municipal_role_assignments WHERE "UserId" IN (' + fixtureIds +
      '); DELETE FROM users WHERE "Id" IN (' + fixtureIds + '); COMMIT;')
  }
}
