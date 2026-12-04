import assert from 'node:assert/strict'
import { createHash, createHmac, pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { deflateSync } from 'node:zlib'

const gateway = process.env.INCIDENT_TEST_GATEWAY || 'http://localhost:8080'
const minio = new URL('http://127.0.0.1:9000')
const reports = '/api/incidents/reports'
const search = reports + '/duplicate-candidates'
const owners = [randomUUID(), randomUUID()]
const ownerIds = owners.map(id => "'" + id + "'::uuid").join(',')
const filter = '"CitizenId" IN (' + ownerIds + ')'
const projected = []
const matches = ['categoryCode', 'confidence', 'distanceMeters', 'incidentId', 'score'].sort()

function compose(args, input) {
  const result = spawnSync('docker', ['compose', 'exec', '-T', ...args], { input, encoding: 'utf8' })
  assert.equal(result.status, 0, 'Falló la preparación o limpieza de la prueba en ' + args[0])
  return result.stdout.trim()
}

function db(database, sql) {
  return compose(['postgres', 'sh', '-c',
    'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d ' + database], sql)
}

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

// A one-pixel RGB PNG with a different value for each test image.
function png(red) {
  const row = Buffer.from([0, red, 0, 0])
  function chunk(type, bytes) {
    const payload = Buffer.concat([Buffer.from(type), bytes])
    let crc = 0xffffffff
    for (const byte of payload) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320)
    }
    const size = Buffer.alloc(4)
    const checksum = Buffer.alloc(4)
    size.writeUInt32BE(bytes.length)
    checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
    return Buffer.concat([size, payload, checksum])
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.from('00000001000000010802000000', 'hex')), chunk('IDAT', deflateSync(row)), chunk('IEND', Buffer.alloc(0))])
}

function project(id, municipality, latitude, longitude) {
  projected.push(id)
  db('geospatial_db', 'INSERT INTO geo_incidents ("IncidentId","MunicipalityId","CategoryCode","Status","Location",' +
    '"CreatedAt","UpdatedAt","LastEventAt","HasStatusConflict") VALUES ' +
    "('" + id + "','" + municipality + "','pothole','Pending', ST_SetSRID(ST_MakePoint(" +
    longitude + ',' + latitude + '),4326),now(),now(),now(),false)')
}

async function deleteObject(key) {
  const date = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')
  const access = compose(['incident-service', 'printenv', 'ObjectStorage__AccessKey'])
  const secret = compose(['incident-service', 'printenv', 'ObjectStorage__SecretKey'])
  const scope = date.slice(0, 8) + '/us-east-1/s3/aws4_request'
  const sign = (key, value) => createHmac('sha256', key).update(value).digest()
  const hash = value => createHash('sha256').update(value).digest('hex')
  const path = '/urbango-incident-evidence/' + key
  const headers = 'host;x-amz-content-sha256;x-amz-date'
  const payload = hash('')
  const canonical = ['DELETE', path, '', 'host:' + minio.host, 'x-amz-content-sha256:' + payload,
    'x-amz-date:' + date, '', headers, payload].join('\n')
  const signing = scope.split('/').reduce(sign, Buffer.from('AWS4' + secret))
  const signature = sign(signing, ['AWS4-HMAC-SHA256', date, scope, hash(canonical)].join('\n')).toString('hex')
  const response = await fetch(new URL(path, minio), {
    method: 'DELETE', signal: AbortSignal.timeout(10000), headers: {
      'x-amz-content-sha256': payload, 'x-amz-date': date,
      Authorization: 'AWS4-HMAC-SHA256 Credential=' + access + '/' + scope + ', SignedHeaders=' + headers + ', Signature=' + signature,
    },
  })
  assert.equal(response.status, 204, 'No se pudo retirar el objeto de prueba')
}

const points = JSON.parse(db('geospatial_db', readFileSync(
  new URL('../../geospatial-service/tests/Location-Fixtures.sql', import.meta.url), 'utf8')))
const { latitude, longitude } = JSON.parse(points['30087'].body)
const location = { categoryCode: 'pothole', latitude, longitude }
const submission = { title: 'Prueba aislada de Incident', description: 'Describe un bache de prueba', ...location }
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
  const beforeProjection = await (await call(search, 200, { token, json: location })).json()
  assert.ok(!beforeProjection.candidates.some(item => item.incidentId === created.incidentId))
  const evidence = reports + '/' + created.id + '/evidence'
  const find = async json => (await (await call(search, 200, { token, json })).json()).candidates
  assert.ok(!(await find(location)).some(item => item.incidentId === created.incidentId))
  project(created.incidentId, created.municipalityId, latitude, longitude)
  const stale = randomUUID()
  project(stale, created.municipalityId, latitude, longitude)
  const candidates = await find(location)
  assert.ok(!candidates.some(item => item.incidentId === stale))
  const candidate = candidates.find(item => item.incidentId === created.incidentId)
  assert.deepEqual(Object.keys(candidate).sort(), matches)
  assert.equal(candidate.categoryCode, 'pothole')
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
  console.log('Compose: Identity, candidatos reales, vínculos, concurrencia, evidencia privada y MinIO verificados.')
} finally {
  try {
    if (projected.length) db('geospatial_db', 'DELETE FROM geo_incidents WHERE "IncidentId" IN (' +
      projected.map(id => "'" + id + "'").join(',') + ')')
    const keys = db('incident_db', 'SELECT "ObjectKey" FROM report_evidence WHERE "ReportId" IN ' +
      '(SELECT "Id" FROM reports WHERE ' + filter + ')')
    for (const key of keys.split(/\r?\n/).filter(Boolean)) await deleteObject(key)
    db('incident_db', 'BEGIN; CREATE TEMP TABLE test_roots ON COMMIT DROP AS SELECT "IncidentId" id FROM reports WHERE ' +
      filter + '; DELETE FROM report_evidence WHERE "ReportId" IN (SELECT "Id" FROM reports WHERE ' + filter +
      '); DELETE FROM reports WHERE ' + filter + '; DELETE FROM incidents WHERE "Id" IN (SELECT id FROM test_roots) ' +
      'AND NOT EXISTS (SELECT 1 FROM reports WHERE reports."IncidentId"=incidents."Id"); COMMIT;')
  } finally {
    db('identity_db', 'DELETE FROM users WHERE "Id" IN (' + ownerIds + ')')
  }
}
