import assert from 'node:assert/strict'
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { db, uuidList, eventually, settleIncidentEvents, cleanupIncidentFixtures } from '../../incident-service/tests/ComposeFixtures.mjs'

// Local development only. No real accounts, emails, or broker messages injected.
assert.ok(process.argv.includes('--local-test'), 'Run only in local Compose with --local-test.')
const gateway = 'http://127.0.0.1:8080'
const fixtures = Array.from({ length: 9 }, () => randomUUID())
const users = uuidList(fixtures)
const emails = fixtures.map(id => `community-test-${id}@example.test`)
const password = randomBytes(24).toString('base64url') + 'a1!'
const salt = randomBytes(16)
const hash = ['pbkdf2-sha256', '600000', salt.toString('base64'),
  pbkdf2Sync(password, salt, 600000, 32, 'sha256').toString('base64')].join('$')
const points = JSON.parse(db('geospatial_db', readFileSync(new URL('../../geospatial-service/tests/Location-Fixtures.sql', import.meta.url), 'utf8')))
assert.ok(points['30087']?.id && points['30038']?.id, 'Importa Xalapa y Coatepec antes de ejecutar.')
const municipality = points['30087'].id
const otherMunicipality = points['30038'].id
const { latitude, longitude } = JSON.parse(points['30087'].body)
const location = { latitude, longitude, categoryCode: 'power-outage' }
const report = { ...location, title: 'Prueba Community ' + randomBytes(8).toString('hex'), description: 'Reporte temporal de prueba de concurrencia comunitaria.' }
const reports = '/api/incidents/reports'
const rank = `/api/community/municipalities/${municipality}/ranking`
const filter = '"CitizenId" IN (' + users + ')'
let created = false, success = false, incidentId

async function call(path, expected, token, body, key) {
  const response = await fetch(gateway + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(key ? { 'Idempotency-Key': key } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30000),
  })
  assert.ok([expected].flat().includes(response.status), `${path}: HTTP ${response.status}; esperado ${expected}`)
  const text = await response.text()
  return { status: response.status, body: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null }
}

try {
  const rows = fixtures.map((id, i) => `('${id}','${emails[i]}','${emails[i].toUpperCase()}','${hash}','Community','Prueba',true,true,now())`)
  db('identity_db', 'INSERT INTO users ("Id","Email","NormalizedEmail","PasswordHash","Name","Surname","EmailVerified","IsActive","CreatedAt") VALUES ' + rows.join(','))
  created = true
  db('identity_db', `INSERT INTO municipal_role_assignments ("UserId","MunicipalityId","Role","AssignedAt") VALUES ('${fixtures[0]}','${municipality}','municipal',now())`)
  const tokens = await Promise.all(emails.map(async email => (await call('/api/identity/login', 200, null, { email, password })).body.accessToken))
  const [author, ...voters] = tokens
  const root = (await call(reports, 201, author, report)).body
  incidentId = root.incidentId
  console.log('Incidente temporal:', incidentId, root.folio)
  assert.equal(root.municipalityId, municipality)
  await settleIncidentEvents([incidentId])
  const mapQuery = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude),
    radiusMeters: '1000', municipalityId: municipality, status: 'Pending' })
  await eventually(async () => (await call(`/api/geo/incidents/nearby?${mapQuery}`, 200)).body.items
    .some(item => item.incidentId === incidentId), 'el mapa público para el reporte Pending')
  const publicDetails = (await call(`/api/incidents/public/incidents/${incidentId}`, 200)).body
  assert.equal(publicDetails.status, 'Pending')
  assert.equal(publicDetails.report.title, report.title)
  assert.ok(!('citizenId' in publicDetails) && !('authorId' in publicDetails) && !('evidence' in publicDetails))
  const mapDetails = (await call(`/api/incidents/public/incidents?ids=${incidentId}`, 200)).body
  assert.equal(mapDetails.length, 1)
  assert.equal(mapDetails[0].incidentId, incidentId)
  console.log('OK reporte Pending público, detalle real y datos personales/evidencias omitidos')
  const workflow = `/api/incidents/municipalities/${municipality}/incidents/${incidentId}`
  const pendingIncident = (await call(workflow, 200, author)).body
  await call(workflow + '/status', 200, author, { revision: pendingIncident.revision, status: 'InReview' })
  await settleIncidentEvents([incidentId])
  const query = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude),
    radiusMeters: '1000', municipalityId: municipality })
  const visible = (await call(`/api/geo/incidents/nearby?${query}`, 200)).body.items
  const publicIncident = visible.find(item => item.incidentId === incidentId)
  assert.ok(publicIncident && publicIncident.status === 'InReview', 'El ciudadano no encontró el incidente en revisión.')
  assert.ok(!('title' in publicIncident) && !('description' in publicIncident) &&
    !('authorId' in publicIncident) && !('evidence' in publicIncident), 'La búsqueda pública expuso datos privados.')
  const priorityUrl = `/api/incidents/municipalities/${municipality}/incidents/priorities?incidentId=${incidentId}&limit=1`
  const baselinePriorities = (await call(priorityUrl, 200, author)).body
  const baselinePriority = baselinePriorities.items.find(item => item.incidentId === incidentId)
  assert.ok(baselinePriority, 'El municipio no obtuvo la prioridad operativa inicial.')
  console.log('OK descubrimiento público acotado: En revisión, sin datos personales ni evidencias')
  const base = `/api/community/incidents/${incidentId}`
  const summary = async token => (await call(base + '/summary', 200, token)).body
  const publicSummary = async () => (await call(`/api/community/incidents/public-summary?ids=${incidentId}`, 200)).body
  const vote = (token, expected) => call(base + '/confirmations', expected, token, {})
  const check = async (score, level, revision) => {
    const value = await summary(author)
    assert.equal(value.confirmations, score)
    assert.equal(value.priority, level)
    assert.equal(value.revision, revision)
    const publicValues = await publicSummary()
    assert.deepEqual(Object.keys(publicValues[0]).sort(), ['confirmations', 'incidentId', 'priority'])
    assert.equal(publicValues[0].confirmations, score)
    assert.equal(publicValues[0].priority, level)
    const row = db('community_db', `SELECT count(*) FROM community_confirmations WHERE incident_id='${incidentId}'`)
    assert.equal(row, String(score))
    if (revision > 0) await eventually(() => db('incident_db', `SELECT count(*) FROM incident_community_priority WHERE "IncidentId"='${incidentId}' AND "Revision"=${revision} AND "Score"=${score} AND "Level"='${level}'`) === '1', 'prioridad en Incident')
    console.log(`OK ${score} votos / ${level} / revision ${revision}`)
  }
  await call(base + '/summary', 401)
  await vote(null, 401)
  assert.equal((await summary(author)).isAuthor, true)
  assert.equal((await summary(voters[0])).isAuthor, false)
  await vote(author, 403)
  await check(0, 'low', 0)
  const duplicates = await Promise.all(Array.from({ length: 8 }, () => vote(voters[0], [200, 409])))
  assert.equal(duplicates.filter(r => r.status === 200).length, 1)
  assert.equal(duplicates.filter(r => r.status === 409).length, 7)
  assert.equal((await summary(voters[0])).confirmedByMe, true)
  await check(1, 'low', 1)
  await Promise.all(voters.slice(1, 3).map(token => vote(token, 200)))
  await check(3, 'medium', 3)
  const priorities = (await call(priorityUrl, 200, author)).body
  const operational = priorities.items.find(item => item.incidentId === incidentId)
  assert.equal(priorities.methodologyVersion, 'municipal-v1')
  assert.equal(operational.confirmations, 3)
  assert.equal(operational.communityPriority, 'medium')
  const communityPoints = Math.min(20, 3 * priorities.policy.confirmationPoints)
  assert.equal(operational.factors.find(factor => factor.key === 'community').points, communityPoints)
  assert.ok(operational.score >= baselinePriority.score + communityPoints)
  console.log('OK detalle municipal: participación y prioridad operativa municipal-v1')
  await Promise.all(voters.slice(3).map(token => vote(token, 200)))
  await check(8, 'high', 8)
  await call(rank, 401)
  await call(rank, 403, voters[0])
  await call(`/api/community/municipalities/${otherMunicipality}/ranking`, 403, author)
  const ranking = (await call(rank, 200, author)).body
  assert.ok(ranking.some(r => r.incidentId === incidentId && r.confirmations === 8 && r.priority === 'high'))
  assert.ok(ranking.every((r, i) => !i || ranking[i-1].confirmations >= r.confirmations))
  console.log('OK ranking municipal y permisos')
  // Link an actual report by a voter, not a fabricated broker event.
  await eventually(async () => (await call(reports + '/duplicate-candidates', 200, voters[0], location)).body.candidates.some(r =>
    r.incidentId === incidentId && r.status === 'InReview'), 'candidato real y elegible para vincular')
  const linked = { ...report, existingIncidentId: incidentId }
  const key = randomUUID()
  const first = (await call(reports, 201, voters[0], linked, key)).body
  const replay = (await call(reports, 200, voters[0], linked, key)).body
  assert.equal(first.id, replay.id)
  assert.equal(first.incidentId, incidentId)
  await settleIncidentEvents([incidentId])
  await check(7, 'medium', 9)
  const linkedAuthor = await summary(voters[0])
  assert.equal(linkedAuthor.isAuthor, true)
  assert.equal(linkedAuthor.confirmedByMe, false)
  await vote(voters[0], 403)
  await check(7, 'medium', 9)
  console.log('OK autor vinculado, voto retirado e idempotencia')
  const detail = (await call(workflow, 200, author)).body
  await call(workflow + '/status', 200, author, { revision: detail.revision, status: 'Rejected', observation: 'Cierre de prueba local' })
  await settleIncidentEvents([incidentId])
  assert.equal((await summary(voters[1])).isOpen, false)
  await call(`/api/incidents/public/incidents/${incidentId}`, 404)
  await vote(voters[1], 409)
  await check(7, 'medium', 9)
  assert.ok(!(await call(rank, 200, author)).body.some(r => r.incidentId === incidentId))
  // Verify all 9 priority events have reached the consumer before removing fixtures.
  await eventually(() => db('incident_db', `SELECT count(*) FROM community_priority_inbox WHERE "IncidentId"='${incidentId}'`) === '9', 'recepcion de los nueve eventos de prioridad')
  console.log('OK cierre real y bloqueo de votos')
  success = true
} finally {
  if (created) {
    // Disable generated accounts even if a test fails. Keep failed data for diagnosis.
    db('identity_db', `UPDATE users SET "IsActive"=false WHERE "Id" IN (${users})`)
    if (success) {
      await cleanupIncidentFixtures(filter, fixtures)
      db('community_db', `DELETE FROM community_confirmation_attempts WHERE user_id IN (${users})`)
      db('identity_db', `BEGIN; DELETE FROM municipal_role_assignments WHERE "UserId" IN (${users}); DELETE FROM users WHERE "Id" IN (${users}); COMMIT;`)
      console.log('OK datos temporales eliminados. Pruebas principales terminadas.')
    } else {
      console.error('Prueba incompleta. Cuentas temporales desactivadas; datos conservados para diagnostico.', incidentId ?? '')
    }
  }
}
