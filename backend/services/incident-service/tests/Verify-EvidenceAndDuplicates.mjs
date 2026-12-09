import assert from 'node:assert/strict'
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { cleanupIncidentFixtures, db, eventually, minio, png, settleIncidentEvents } from './ComposeFixtures.mjs'

const gateway = process.env.INCIDENT_TEST_GATEWAY || 'http://localhost:8080'
const reports = '/api/incidents/reports'
const search = reports + '/duplicate-candidates'
const owners = [randomUUID(), randomUUID()]
const ownerIds = owners.map(id => "'" + id + "'::uuid").join(',')
const filter = '"CitizenId" IN (' + ownerIds + ')'
const projected = []
const matches = ['address', 'categoryCode', 'confidence', 'distanceMeters', 'folio', 'incidentId', 'score', 'status', 'title'].sort()

async function call(path, status, { token, json, file, key, base = gateway } = {}) {
  const headers = {}
  if (token) headers.Authorization = 'Bearer ' + token
  if (key) headers['Idempotency-Key'] = key
  if (json) headers['Content-Type'] = 'application/json'
  const response = await fetch(base + path, {
    method: json || file ? 'POST' : 'GET', headers, body: file || (json && JSON.stringify(json)),
    signal: AbortSignal.timeout(25000),
  })
  assert.ok([status].flat().includes(response.status),
    path + ' respondió ' + response.status + ' (esperado ' + status + ')')
  return response
}

function photo(bytes, filename = 'foto.exe') {
  const form = new FormData()
  form.set('file', new Blob([bytes], { type: 'application/octet-stream' }), filename)
  return form
}

function project(id, municipality, latitude, longitude) {
  projected.push(id)
  db('geospatial_db', 'INSERT INTO geo_incidents ("IncidentId","MunicipalityId","CategoryCode","Status","Location",' +
    '"CreatedAt","UpdatedAt","LastEventAt","HasStatusConflict") VALUES ' +
    "('" + id + "','" + municipality + "','pothole','Pending', ST_SetSRID(ST_MakePoint(" +
    longitude + ',' + latitude + '),4326),now(),now(),now(),false)')
}

const points = JSON.parse(db('geospatial_db', readFileSync(
  new URL('../../geospatial-service/tests/Location-Fixtures.sql', import.meta.url), 'utf8')))
const { latitude, longitude } = JSON.parse(points['30087'].body)
const location = { categoryCode: 'pothole', latitude, longitude }
const submission = { title: 'Prueba aislada de Incident', description: 'Bache junto al parque; contacto ana@example.test', ...location }
const password = randomBytes(24).toString('base64url') + 'a1'
const salt = randomBytes(16)
const hash = ['pbkdf2-sha256', '600000', salt.toString('base64'),
  pbkdf2Sync(password, salt, 600000, 32, 'sha256').toString('base64')].join('$')
const emails = owners.map(id => 'incident-test-' + id + '@example.test')
const rows = owners.map((id, index) =>
  "('" + id + "','" + emails[index] + "','" + emails[index].toUpperCase() + "','" + hash + "','Incident','Prueba',true,true,now())")

try {
  db('identity_db', 'INSERT INTO users ("Id","Email","NormalizedEmail","PasswordHash","Name","Surname",' +
    '"EmailVerified","IsActive","CreatedAt") VALUES ' + rows.join(','))
  const [token, other] = await Promise.all(emails.map(async email =>
    (await (await call('/api/identity/login', 200, { json: { email, password } })).json()).accessToken))
  await call(search, 401, { json: location })
  await call('/api/geo/internal/duplicates/candidates', 404, { json: location })
  const created = await (await call(reports, 201, { token, json: submission })).json()
  const evidence = reports + '/' + created.id + '/evidence'
  const publicDetails = await (await call(`/api/incidents/public/incidents/${created.incidentId}`, 200)).json()
  assert.equal(publicDetails.status, 'Pending')
  assert.equal(publicDetails.report.title, submission.title)
  assert.ok(publicDetails.report.description.includes('[dato de contacto oculto]'))
  assert.ok(!publicDetails.report.description.includes('ana@example.test'))
  assert.ok(!('citizenId' in publicDetails) && !('authorId' in publicDetails) && !('evidence' in publicDetails))
  const mapDetails = await (await call(`/api/incidents/public/incidents?ids=${created.incidentId}`, 200)).json()
  assert.equal(mapDetails.length, 1)
  assert.equal(mapDetails[0].incidentId, created.incidentId)
  const find = async json => (await (await call(search, 200, { token, json })).json()).candidates
  const stale = randomUUID()
  project(stale, created.municipalityId, latitude, longitude)
  const candidates = await eventually(async () => {
    const rows = await find(location)
    return rows.some(item => item.incidentId === created.incidentId) && rows
  }, 'la proyección de creación para buscar coincidencias')
  assert.ok(!candidates.some(item => item.incidentId === stale))
  const candidate = candidates.find(item => item.incidentId === created.incidentId)
  assert.deepEqual(Object.keys(candidate).sort(), matches)
  assert.equal(candidate.categoryCode, 'pothole')
  assert.equal(candidate.title, submission.title)
  assert.equal(candidate.folio, created.folio)
  assert.equal(candidate.status, 'Pending')
  assert.equal(candidate.distanceMeters, 0)
  assert.equal(typeof candidate.score, 'number')
  assert.equal(typeof candidate.confidence, 'string')
  assert.ok(!(await find({ ...location, categoryCode: 'power-outage' })).some(item => item.incidentId === created.incidentId))
  const linked = { ...submission, existingIncidentId: created.incidentId }
  await call(reports, 400, { token: other, json: linked })
  await call(reports, 409, { token: other, json: { ...linked, existingIncidentId: stale }, key: randomUUID() })
  await call(reports, 409, { token: other, json: { ...linked, categoryCode: 'power-outage' }, key: randomUUID() })
  const key = randomUUID()
  const retries = await Promise.all([1, 2].map(() => call(reports, [200, 201], { token: other, json: linked, key })))
  assert.deepEqual(retries.map(result => result.status).sort(), [200, 201])
  const copies = await Promise.all(retries.map(result => result.json()))
  assert.equal(copies[0].id, copies[1].id)
  assert.equal(copies[0].incidentId, created.incidentId)
  await call(reports, 409, { token: other, key, json: { ...linked, description: 'Otro contenido' } })
  const concurrentLinks = await Promise.all([token, other].map(async owner =>
    (await call(reports, 201, { token: owner, json: linked, key: randomUUID() })).json()))
  assert.equal(new Set(concurrentLinks.map(item => item.id)).size, 2)
  assert.ok(concurrentLinks.every(item => item.incidentId === created.incidentId))
  const independent = await (await call(reports, 201, { token, json: submission })).json()
  assert.notEqual(independent.incidentId, created.incidentId)
  assert.equal(db('incident_db', 'SELECT "Revision" FROM incidents WHERE "Id"=' + "'" + created.incidentId + "'"), '5')
  assert.equal(db('incident_db', 'SELECT count(*) FROM incident_status_history WHERE "IncidentId"=' + "'" + created.incidentId + "'"), '0')
  const published = await settleIncidentEvents([created.incidentId])
  assert.equal(published.filter(row => row.Type === 'IncidentCreatedV1').length, 1)
  assert.equal(published.filter(row => row.Type === 'IncidentNotificationRequestedV1').length, 1)
  const authors = JSON.parse(db('community_db', 'SELECT to_json(author_ids) FROM community_incidents WHERE incident_id=' +
    "'" + created.incidentId + "' AND source_revision=5"))
  assert.deepEqual(authors.sort(), owners.slice().sort())
  const events = await settleIncidentEvents([created.incidentId])
  assert.equal(events.filter(row => row.Type === 'IncidentCreatedV1').length, 1)
  const snapshot = JSON.parse(db('community_db', 'SELECT row_to_json(c) FROM community_incidents c WHERE incident_id=\'' +
    created.incidentId + '\''))
  assert.equal(snapshot.source_revision, 5)
  assert.deepEqual(snapshot.author_ids.sort(), owners.toSorted())

  await call(evidence, 401, { file: photo(png(1)) })
  await call(evidence, 404, { token: other, file: photo(png(1)) })
  await call(evidence, 404, { token: other })
  await call(evidence, 400, { token, file: photo(Buffer.from('MZ no es una imagen')) })
  await call(evidence, 400, { token, file: photo(Buffer.alloc(0)) })
  await call(evidence, 413, { token, file: photo(Buffer.alloc(10 * 1024 * 1024 + 1)) })
  const uploads = await Promise.all([1, 2].map(() => call(evidence, [200, 201], { token, file: photo(png(1)) })))
  assert.deepEqual(uploads.map(result => result.status).sort(), [200, 201])
  const [metadata, repeated] = await Promise.all(uploads.map(result => result.json()))
  assert.deepEqual(metadata, repeated)
  assert.equal(metadata.mimeType, 'image/png')
  assert.equal(metadata.originalName, 'foto.exe')
  assert.ok(!('objectKey' in metadata))
  const url = evidence + '/' + metadata.id
  const downloaded = await call(url, 200, { token })
  assert.match(downloaded.headers.get('content-disposition'), /attachment.*foto\.png/)
  assert.equal(downloaded.headers.get('x-content-type-options'), 'nosniff')
  assert.equal((await downloaded.arrayBuffer()).byteLength, metadata.size)
  await call(url, 404, { token: other })
  const object = db('incident_db', 'SELECT "ObjectKey" FROM report_evidence WHERE "Id"=' + "'" + metadata.id + "'")
  assert.match(object, /^reports\/[a-f0-9]{32}\/[a-f0-9]{32}$/)
  await call('/urbango-incident-evidence/' + object, 403, { base: minio.origin })
  for (const red of [2, 3]) await call(evidence, 201, { token, file: photo(png(red)) })
  await call(evidence, 409, { token, file: photo(png(4)) })
  assert.equal((await (await call(evidence, 200, { token })).json()).items.length, 3)
  const publicAfterEvidence = await (await call(`/api/incidents/public/incidents/${created.incidentId}`, 200)).json()
  assert.ok(!('evidence' in publicAfterEvidence), 'La ruta pública filtró evidencias privadas de MinIO.')
  console.log('Compose: Identity, candidatos reales, vínculos, concurrencia, evidencia privada y MinIO verificados.')
} finally {
  try {
    if (projected.length) db('geospatial_db', 'DELETE FROM geo_incidents WHERE "IncidentId" IN (' +
      projected.map(id => "'" + id + "'").join(',') + ')')
    await cleanupIncidentFixtures(filter, owners)
  } finally {
    db('identity_db', 'DELETE FROM users WHERE "Id" IN (' + ownerIds + ')')
  }
}
