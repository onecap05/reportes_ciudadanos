import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const { ADMIN_TEST_GATEWAY: gateway, ADMIN_TEST_MAIL: mail, ADMIN_TEST_POSTGRES: postgres,
  ADMIN_TEST_MAIL_CONTAINER: mailContainer } = process.env
assert.match(gateway ?? '', /^http:\/\/127\.0\.0\.1:[0-9]+$/)
assert.match(mail ?? '', /^http:\/\/127\.0\.0\.1:[0-9]+$/)
assert.match(postgres ?? '', /^urbango-admin-pg-[a-f0-9]{10}$/)
assert.match(mailContainer ?? '', /^urbango-admin-mail-[a-f0-9]{10}$/)
const password = 'Fixture-' + randomUUID()
const fixture = randomUUID().slice(0, 8)
const xalapa = '758e8050-dd8a-4d87-b831-8a690b2cbe8c'
const coatepec = '7ae8b850-8739-430e-b72e-622007b66c8b'
const identity = '/api/identity'
const admin = identity + '/admin'
const scoped = (municipality) => identity + '/municipalities/' + municipality
const testEmail = (label) => label + '-' + fixture + '@example.test'

async function call(method, path, expected, body, token) {
  const response = await fetch(gateway + path, {
    method, signal: AbortSignal.timeout(24_000),
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }) },
    ...(body && { body: JSON.stringify(body) }),
  })
  assert.ok([expected].flat().includes(response.status), method + ' ' + path + ' returned ' + response.status + ' expected ' + expected)
  return { status: response.status, body: response.status === 204 ? undefined : await response.json().catch(() => undefined) }
}
function sql(input) {
  const args = ['exec', '-i', postgres, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'identity_db', '-f', '-']
  const result = spawnSync('docker', args, { input, encoding: 'utf8' })
  assert.equal(result.status, 0, 'SQL execution in isolated test database')
  return result.stdout.trim()
}
function bootstrap(email, target) {
  const template = readFileSync(new URL('bootstrap-system-admin.sql', import.meta.url), 'utf8')
  return JSON.parse(sql([
    '\\set email_hex ' + Buffer.from(email.toUpperCase()).toString('hex'),
    '\\set expected_id ' + (target ?? '00000000-0000-0000-0000-000000000000'),
    '\\set apply ' + Boolean(target), template,
  ].join('\n')))
}
async function mailText(email, subject) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { messages } = await (await fetch(mail + '/api/v1/messages')).json()
    const match = messages?.find((item) => item.Subject.includes(subject) && item.To.some((target) => target.Address === email))
    if (match) return (await (await fetch(mail + '/api/v1/message/' + match.ID)).json()).Text
    await delay(500)
  }
  assert.fail('Se esperaba correo de prueba en Mailpit')
}
async function register(label, verify = true) {
  const email = testEmail(label)
  await call('POST', identity + '/register', 202, { email, password, name: 'Cuenta', surname: label })
  if (verify) {
    const code = /\b\d{6}\b/.exec(await mailText(email, 'Verifica'))?.[0]
    assert.ok(code)
    await call('POST', identity + '/verify-email', 200, { email, code })
  }
  return email
}
async function login(email) {
  return (await call('POST', identity + '/login', 200, { email, password })).body.accessToken
}
async function acceptance(email) {
  const match = /#([a-f0-9-]{36})\.([A-F0-9]{64})/.exec(await mailText(email, 'personal'))
  assert.ok(match, 'Formato de enlace de prueba')
  return { id: match[1], token: match[2] }
}

const unverified = await register('unverified', false)
assert.equal(bootstrap(unverified).status, 'unverified')
assert.equal(bootstrap(testEmail('missing')).status, 'not_found')
const adminEmail = await register('administrator')
const adminToken = await login(adminEmail)
await call('GET', admin + '/access', 401)
await call('GET', admin + '/access', 403, undefined, adminToken)
const preview = bootstrap(adminEmail)
assert.equal(preview.status, 'ready')
assert.equal(sql('SELECT count(*) FROM system_administrators;'), '0')
assert.equal(bootstrap(adminEmail, randomUUID()).status, 'account_changed')
assert.equal(bootstrap(adminEmail, preview.accountId).status, 'applied')
assert.equal(bootstrap(adminEmail).status, 'duplicate')
await call('GET', admin + '/access', 204, undefined, adminToken)
await call('GET', scoped(xalapa) + '/access', 403, undefined, adminToken)
console.log('OK Bootstrap aislado, diagnóstico, verificación y acceso de ADMIN separado')

await call('PUT', '/api/geo/internal/administration/municipalities/' + xalapa + '/active', 404, { active: false }, adminToken)
await call('POST', '/api/notifications/internal/personnel-invitations', 404, {}, adminToken)
await call('PUT', admin + '/municipalities/' + xalapa + '/active', 204, { active: false }, adminToken)
const inactive = await call('GET', '/api/geo/municipalities/' + xalapa, 200)
assert.equal(inactive.body.isActive, false)
await call('PUT', admin + '/municipalities/' + xalapa + '/active', 204, { active: true }, adminToken)
await call('PUT', admin + '/municipalities/' + randomUUID() + '/active', 404, { active: true }, adminToken)
await call('POST', admin + '/municipalities/requests', 409, { code: '30087' }, adminToken)
await call('POST', admin + '/municipalities/requests', 200, { code: '30001' }, adminToken)
await call('POST', admin + '/municipalities/requests', 409, { code: '30001' }, adminToken)
const counts = (await call('GET', admin + '/dashboard', 200, undefined, adminToken)).body
assert.equal(counts.registered, 2)
assert.equal(counts.active, 2)
console.log('OK Cobertura oficial, duplicados INEGI, solicitud pendiente y protección de rutas internas')

const managerEmail = await register('manager')
const managerToken = await login(managerEmail)
const invited = (await call('POST', admin + '/invitations', 200, { municipalityId: xalapa, email: managerEmail }, adminToken)).body
assert.equal(invited.delivery, 'smtp-accepted')
const managerInvite = await acceptance(managerEmail)
await call('POST', identity + '/invitations/accept', 409, managerInvite, adminToken)
const competing = await Promise.all([1, 2].map(() => call('POST', identity + '/invitations/accept', [204, 409], managerInvite, managerToken)))
assert.deepEqual(competing.map(({ status }) => status).sort(), [204, 409])
await call('GET', scoped(xalapa) + '/access', 200, undefined, managerToken)
await call('GET', admin + '/access', 403, undefined, managerToken)
await call('POST', scoped(coatepec) + '/invitations', 403, { email: testEmail('wrong-scope') }, managerToken)
await call('POST', scoped(xalapa) + '/staff', 405, { email: adminEmail, role: 'municipal' }, managerToken)
console.log('OK Invitación a cuenta existente, rechazo de correo ajeno y consumo único concurrente')

const workerEmail = await register('worker')
const workerToken = await login(workerEmail)
const workInvite = (await call('POST', scoped(xalapa) + '/invitations', 200,
  { email: workerEmail, role: 'system_admin' }, managerToken)).body
assert.equal(workInvite.role, 'worker')
await call('POST', identity + '/invitations/accept', 204, await acceptance(workerEmail), workerToken)
const worker = (await call('GET', identity + '/me', 200, undefined, workerToken)).body
const manager = (await call('GET', identity + '/me', 200, undefined, managerToken)).body
const work = '/api/incidents/worker/municipalities/' + xalapa + '/orders'
assert.equal(worker.systemAdmin, false)
await call('GET', scoped(coatepec) + '/access', 403, undefined, workerToken)
await call('GET', work, 200, undefined, workerToken)
await call('POST', admin + '/managers/' + manager.id + '/municipalities/' + xalapa, 409, { action: 'revoke' }, adminToken)
await call('POST', scoped(xalapa) + '/workers/' + worker.id, 204, { action: 'suspend' }, managerToken)
await call('GET', scoped(xalapa) + '/access', 403, undefined, workerToken)
await call('GET', work, 403, undefined, workerToken)
await call('POST', scoped(xalapa) + '/workers/' + worker.id, 204, { action: 'resume' }, managerToken)
await call('GET', scoped(xalapa) + '/access', 200, undefined, workerToken)
await call('GET', work, 200, undefined, workerToken)
console.log('OK Trabajador acotado, sin escalación, suspensión visible y protección del último encargado')

let browserError
if (process.argv.includes('--browser')) {
  try {
    const citizenEmail = await register('citizen')
    const { checkAdminBrowser } = await import('../frontend/tests/admin-browser.mjs')
    await checkAdminBrowser({ gateway, adminEmail, managerEmail, workerEmail, citizenEmail, password })
  } catch (error) {
    // Finish all independent administration API assertions, then report the browser failure.
    browserError = error
    console.error('FALLO navegador de administracion:', error.stack ?? error.message)
  }
}

const retryAddress = testEmail('smtp-retry')
assert.equal(spawnSync('docker', ['pause', mailContainer]).status, 0)
let failed
try {
  failed = (await call('POST', admin + '/invitations', 200, { email: retryAddress, municipalityId: coatepec }, adminToken)).body
  assert.equal(failed.delivery, 'failed')
  assert.equal(failed.status, 'pending')
} finally {
  assert.equal(spawnSync('docker', ['unpause', mailContainer]).status, 0)
}
assert.match(failed.id, /^[a-f0-9-]{36}$/)
sql('UPDATE personnel_invitations SET "SentAt" = now() - interval \'2 minutes\', "ExpiresAt" = now() - interval \'1 minute\' WHERE "Id" = \'' + failed.id + '\';')
const expired = (await call('GET', admin + '/invitations', 200, undefined, adminToken)).body.find((item) => item.id === failed.id)
assert.equal(expired.status, 'expired')
const resend = (await call('POST', admin + '/invitations/' + failed.id + '/resend', 200, undefined, adminToken)).body
assert.equal(resend.delivery, 'smtp-accepted')
await acceptance(retryAddress)
await call('DELETE', admin + '/invitations/' + failed.id, 204, undefined, adminToken)
await call('POST', admin + '/invitations/' + failed.id + '/resend', 409, undefined, adminToken)
console.log('OK Fallo SMTP, conservación de estado pendiente, nuevo envío y cancelación')

await call('POST', scoped(xalapa) + '/workers/' + worker.id, 204, { action: 'revoke' }, managerToken)
await call('POST', admin + '/managers/' + manager.id + '/municipalities/' + xalapa, 204, { action: 'transfer', destination: coatepec }, adminToken)
await call('GET', scoped(xalapa) + '/access', 403, undefined, managerToken)
await call('GET', scoped(coatepec) + '/access', 200, undefined, managerToken)
const audit = (await call('GET', admin + '/audit', 200, undefined, adminToken)).body
for (const expected of ['system-admin.bootstrap', 'worker.invitation-accept', 'municipal.transfer-in'])
  assert.ok(audit.some((row) => row.action === expected))
assert.equal(sql('SELECT count(*) FROM personnel_invitations WHERE length("TokenHash") = 64;'), '3')
assert.equal(sql('SELECT count(*) FROM municipal_role_assignments WHERE "Role" = \'worker\';'), '0')
console.log('OK Revocación, traslado atómico, hashes y auditoría')
if (browserError) throw browserError
