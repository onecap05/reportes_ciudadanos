import assert from 'node:assert/strict'
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { cleanupIncidentFixtures } from './ComposeFixtures.mjs'

const gateway = (process.env.INCIDENT_TEST_GATEWAY || 'http://localhost:8080').replace(/\/$/, '')
const reportsRoute = '/api/incidents/reports'
const identities = Array.from({ length: 3 }, () => {
  const id = randomUUID()
  return { id, email: 'incident-test-' + id + '@example.test' }
})
const [author, reader, unverified] = identities
const authorIds = identities.map(({ id }) => "'" + id + "'::uuid").join(',')
const prefix = 'Inc-Test-' + randomUUID()
const password = randomBytes(24).toString('base64url') + 'a1'
let fixturesCreated = false

function db(database, sql) {
  const result = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-c',
    'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d ' + database],
  { input: sql, encoding: 'utf8' })
  if (result.status !== 0) throw new Error('Falló la consulta de prueba en ' + database + '.')
  return result.stdout.trim()
}

async function request(path, status, { body, token, base = gateway } = {}) {
  const response = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    signal: AbortSignal.timeout(18000),
  })
  assert.equal(response.status, status, path)
  const text = await response.text()
  return { headers: response.headers, body: text ? JSON.parse(text) : null }
}

async function login(person) {
  const result = await request('/api/identity/login', 200, { body: { email: person.email, password } })
  return result.body.accessToken
}

const points = JSON.parse(db('geospatial_db', readFileSync(
  new URL('../../geospatial-service/tests/Location-Fixtures.sql', import.meta.url), 'utf8')))
const [xalapa, coatepec, boundary, shared, outside] = ['30087', '30038', 'boundary', 'shared', 'outside']
  .map(key => ({ municipalityId: points[key].id, ...JSON.parse(points[key].body) }))
const input = (point = xalapa) => ({
  title: prefix, description: '  Texto original de prueba  ', categoryCode: 'pothole',
  latitude: point.latitude, longitude: point.longitude,
})
const reportFilter = '"CitizenId" IN (' + authorIds + ')'

try {
  const salt = randomBytes(16)
  const hash = ['pbkdf2-sha256', '600000', salt.toString('base64'),
    pbkdf2Sync(password, salt, 600000, 32, 'sha256').toString('base64')].join('$')
  const rows = identities.map(({ id, email }) =>
    "('" + id + "','" + email + "','" + email.toUpperCase() + "','" + hash + "','Incident','Prueba',true,true,now())")
  db('identity_db', 'INSERT INTO users ("Id","Email","NormalizedEmail","PasswordHash","Name","Surname","EmailVerified","IsActive","CreatedAt") VALUES ' + rows.join(',') + ';')
  fixturesCreated = true
  const [token, otherToken, unverifiedToken] = await Promise.all(identities.map(login))
  db('identity_db', 'UPDATE users SET "EmailVerified"=false WHERE "Id"=\'' + unverified.id + '\';')

  const unauthenticated = await request(reportsRoute, 401, { body: input() })
  assert.match(unauthenticated.headers.get('www-authenticate'), /Bearer/)
  await request(reportsRoute, 401)
  await request(reportsRoute, 401, { token: 'invalid-test-token', body: input() })
  await request(reportsRoute, 401, { token: unverifiedToken, body: input() })
  await request('/api/identity/login', 401, { body: { email: unverified.email, password } })

  const expiredSessionToken = await login(reader)
  const { sid: sessionId } = JSON.parse(Buffer.from(expiredSessionToken.split('.')[1], 'base64url').toString())
  assert.match(sessionId, /^[0-9a-f-]{36}$/i)
  db('identity_db', 'UPDATE refresh_sessions SET "ExpiresAt"=now()-interval \'1 minute\' WHERE "UserId"=\'' + reader.id +
    '\' AND "SessionId"=\'' + sessionId + '\';')
  await request(reportsRoute, 401, { token: expiredSessionToken, body: input() })

  const missing = await request(reportsRoute, 400, { token, body: {} })
  assert.deepEqual(Object.keys(missing.body.errors).sort(), ['categoryCode', 'description', 'latitude', 'longitude', 'title'])
  for (const body of [
    { ...input(), categoryCode: 'unknown' }, { ...input(), latitude: 91 }, { ...input(), longitude: '-96.92' },
    { ...input(), title: 'x'.repeat(161) }, { ...input(), description: 'x'.repeat(501) },
    { ...input(), citizenId: reader.id }, { ...input(), municipalityId: coatepec.municipalityId },
  ]) await request(reportsRoute, 400, { token, body })

  const rejectedOutside = await request(reportsRoute, 422, { token, body: input(outside) })
  assert.equal(rejectedOutside.body.reason, 'outside_coverage')
  const rejectedShared = await request(reportsRoute, 409, { token, body: input(shared) })
  assert.equal(rejectedShared.body.reason, 'ambiguous_territory')
  assert.equal(rejectedShared.body.matchType, 'boundary')
  const locationRoute = reportsRoute + '/location'
  const coordinates = ({ latitude, longitude }) => ({ latitude, longitude })
  await request(locationRoute, 401, { body: coordinates(xalapa) })
  await request(locationRoute, 400, { token, body: { latitude: '19.53', longitude: -96.92 } })
  const location = await request(locationRoute, 200, { token, body: coordinates(xalapa) })
  assert.equal(location.body.municipalityId, xalapa.municipalityId)
  assert.ok(['suggested', 'no_address', 'not_configured', 'busy', 'unavailable'].includes(location.body.addressStatus))
  assert.equal((await request(locationRoute, 422, { token, body: coordinates(outside) })).body.reason, 'outside_coverage')
  if (process.env.INCIDENT_TEST_OFFLINE_URL) {
    const base = process.env.INCIDENT_TEST_OFFLINE_URL.replace(/\/$/, '')
    const unavailable = await request('/reports', 503, { token, body: input(), base })
    assert.equal(unavailable.body.reason, 'geospatial_unavailable')
    console.log('Compose: Geospatial indisponible devuelve HTTP 503 y no guarda un reporte.')
  }
  assert.equal(db('incident_db', 'SELECT count(*) FROM reports WHERE ' + reportFilter), '0')

  const created = []
  const address = { street: 'Avenida Xalapa', exteriorNumber: null, neighborhood: 'Macuiltépetl',
    postalCode: '91000', municipality: 'Municipio escrito por el ciudadano', state: 'Veracruz', reference: 'Frente a una farmacia' }
  for (const point of [xalapa, coatepec, boundary]) {
    const withAddress = point === xalapa
    const response = await request(reportsRoute, 201, { token,
      body: { ...input(point), ...(withAddress ? { address: { ...address, street: '  Avenida Xalapa  ' } } : {}) } })
    assert.equal(response.body.municipalityId, point.municipalityId)
    assert.deepEqual(response.body.address, withAddress ? address : null)
    assert.equal(response.body.status, 'Pending')
    assert.equal(response.body.title, prefix)
    assert.equal(response.body.description, input().description)
    assert.equal(response.body.latitude, point.latitude)
    assert.equal(response.body.longitude, point.longitude)
    assert.equal(response.headers.get('location'), reportsRoute + '/' + response.body.id)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    created.push(response.body)
  }

  const concurrent = await Promise.allSettled(Array.from({ length: 8 },
    () => request(reportsRoute, 201, { token, body: input() })))
  for (const response of concurrent) {
    if (response.status === 'rejected') throw response.reason
    created.push(response.value.body)
  }
  const ids = new Set(created.map(report => report.id))
  const folios = new Set(created.map(report => report.folio))
  assert.equal(ids.size, created.length)
  assert.equal(folios.size, created.length)
  assert.ok(created.every(report => /^RPT-\d{4}-\d{8,}$/.test(report.folio) && report.id !== report.incidentId))
  assert.equal(db('incident_db',
    'SELECT count(*) FROM reports r JOIN incidents i ON i."Id"=r."IncidentId" WHERE r."CitizenId"=\'' +
    author.id + '\' AND i."Status"=\'Pending\' AND i."Revision"=2'), String(created.length))

  const read = await request(reportsRoute + '/' + created[0].id, 200, { token })
  assert.deepEqual(read.body, created[0])
  await request(reportsRoute + '/' + created[0].id, 404, { token: otherToken })
  await request(reportsRoute + '/' + randomUUID(), 404, { token })
  assert.deepEqual((await request(reportsRoute + '?citizenId=' + author.id, 200, { token: otherToken })).body.items, [])

  const received = []
  let offset = 0
  do {
    const { body } = await request(reportsRoute + '?limit=3&offset=' + offset, 200, { token })
    assert.ok(body.items.length <= 3)
    received.push(...body.items)
    offset = body.nextOffset
  } while (offset !== null)
  assert.deepEqual(new Set(received.map(report => report.id)), ids)
  assert.equal(received.length, ids.size)
  const returnedDates = new Map(created.map(report => [report.id, report.createdAt]))
  assert.ok(received.every(report => report.createdAt === returnedDates.get(report.id)))
  assert.ok(received.every((row, index) => index === 0 ||
    Date.parse(received[index - 1].createdAt) >= Date.parse(row.createdAt)))
  await request(reportsRoute + '?limit=0', 400, { token })
  await request(reportsRoute + '?offset=-1', 400, { token })
  db('identity_db', 'UPDATE users SET "IsActive"=false WHERE "Id"=\'' + reader.id + '\';')
  await request(reportsRoute, 401, { token: otherToken, body: input() })
  const suggestions = await request('/api/incidents/categories/suggestions?text=se%20fue%20la%20luz', 200)
  assert.equal(suggestions.body.suggestions[0].code, 'power-outage')
  console.log('Compose: registro, dirección por reporte, Identity, Xalapa, Coatepec, fronteras, rechazo territorial, folios concurrentes, consultas privadas y sugerencias verificados.')
} finally {
  if (fixturesCreated) {
    try {
      await cleanupIncidentFixtures(reportFilter, identities.map(row => row.id))
      assert.equal(db('incident_db', 'SELECT count(*) FROM reports WHERE ' + reportFilter), '0')
    } finally {
      db('identity_db', 'DELETE FROM users WHERE "Id" IN (' + authorIds + ');')
      assert.equal(db('identity_db', 'SELECT count(*) FROM users WHERE "Id" IN (' + authorIds + ')'), '0')
    }
  }
}
