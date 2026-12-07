import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { deflateSync } from 'node:zlib'

export const minio = new URL('http://127.0.0.1:9000')

function compose(args, input) {
  const result = spawnSync('docker', ['compose', 'exec', '-T', ...args], { input, encoding: 'utf8' })
  assert.equal(result.status, 0, 'Falló la preparación o limpieza de la prueba en ' + args[0])
  return result.stdout.trim()
}

export function db(database, sql) {
  return compose(['postgres', 'sh', '-c',
    'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d ' + database], sql)
}

export function uuidList(ids) {
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i)
  return ids.length ? ids.map(id => "'" + id + "'::uuid").join(',') : 'NULL'
}

export function testVideo(format, color) {
  const container = process.env.INCIDENT_TEST_MEDIA_CONTAINER
  const command = container ? ['exec', '-i', container] : ['compose', 'exec', '-T', 'incident-service']
  const codec = format === 'webm' ? ['-c:v', 'libvpx', '-threads', '1']
    : format === 'mov' ? ['-c:v', 'libx265', '-x265-params', 'pools=none:frame-threads=1', '-tag:v', 'hvc1']
      : ['-c:v', 'libx264', '-threads', '1']
  const flags = format === 'webm' ? [] : ['-movflags', 'frag_keyframe+empty_moov']
  const result = spawnSync('docker', [...command, 'ffmpeg', '-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
    'color=c=' + color + ':s=80x60:r=12', '-t', '1', ...codec, ...flags, '-f', format, 'pipe:1'],
  { maxBuffer: 2 * 1024 * 1024 })
  assert.equal(result.status, 0, 'No se pudo generar el video temporal ' + format)
  assert.ok(result.stdout.length > 32)
  return result.stdout
}

export async function eventually(read, description, timeout = 45000) {
  const deadline = Date.now() + timeout
  do {
    const value = await read()
    if (value) return value
    await new Promise(resolve => setTimeout(resolve, 330))
  } while (Date.now() < deadline)
  assert.fail('No se confirmó ' + description)
}

const channels = [
  ['geospatial_db', 'geo_incident_inbox', '"EventId"', ['IncidentCreatedV1', 'IncidentStatusChangedV1', 'IncidentResolvedV1']],
  ['community_db', 'community_inbox', 'event_id', ['IncidentCommunitySnapshotV1']],
  ['notification_db', 'notification_inbox', 'event_id', ['IncidentNotificationRequestedV1']],
]

export async function settleIncidentEvents(ids) {
  if (!ids.length) return
  const predicate = '"IncidentId" IN (' + uuidList(ids) + ')'
  const events = await eventually(() => {
    const rows = JSON.parse(db('incident_db', 'SELECT COALESCE(json_agg(o),\'[]\') FROM ' +
      '(SELECT "EventId","Type","PublishedAt" FROM incident_outbox WHERE ' + predicate + ') o'))
    return rows.every(row => row.PublishedAt) && rows
  }, 'la publicación de los eventos propios')
  for (const [database, table, eventId, kinds] of channels) {
    const expected = events.filter(row => kinds.includes(row.Type)).map(row => row.EventId)
    if (expected.length)
      await eventually(() => db(database, 'SELECT count(*) FROM ' + table + ' WHERE ' + eventId +
        ' IN (' + uuidList(expected) + ')') === String(expected.length), 'la recepción en ' + database)
  }
  return events
}

export async function cleanupIncidentFixtures(reportFilter, testUsers) {
  // Include only roots whose reports all belong to this invocation.
  const ids = db('incident_db', 'SELECT "IncidentId" FROM reports GROUP BY "IncidentId" HAVING bool_and(' + reportFilter + ')')
    .split(/\r?\n/).filter(Boolean)
  if (!ids.length) return
  const events = await settleIncidentEvents(ids)
  const roots = uuidList(ids)
  for (const [database, table, eventId, kinds] of channels) {
    const expected = events.filter(row => kinds.includes(row.Type)).map(row => row.EventId)
    if (expected.length)
      db(database, 'DELETE FROM ' + table + ' WHERE ' + eventId + ' IN (' + uuidList(expected) + ')')
  }
  db('geospatial_db', 'DELETE FROM geo_incidents WHERE "IncidentId" IN (' + roots + ')')
  db('community_db', 'BEGIN; DELETE FROM community_confirmations WHERE incident_id IN (' + roots + '); ' +
    'DELETE FROM community_outbox WHERE (payload::jsonb->>\'IncidentId\')::uuid IN (' + roots + '); ' +
    'DELETE FROM community_incidents WHERE incident_id IN (' + roots + '); COMMIT;')
  db('notification_db', 'BEGIN; DELETE FROM notifications WHERE incident_id IN (' + roots + '); ' +
    'DELETE FROM notification_preferences WHERE user_id IN (' + uuidList(testUsers) + '); COMMIT;')
  const keys = db('incident_db', 'SELECT "ObjectKey" FROM report_evidence WHERE "ReportId" IN ' +
    '(SELECT "Id" FROM reports WHERE "IncidentId" IN (' + roots + '))')
  for (const key of keys.split(/\r?\n/).filter(Boolean)) await deleteObject(key)
  db('incident_db', 'BEGIN; ' +
    'DELETE FROM incident_outbox WHERE "IncidentId" IN (' + roots + '); ' +
    'DELETE FROM community_priority_inbox WHERE "IncidentId" IN (' + roots + '); ' +
    'DELETE FROM incident_community_priority WHERE "IncidentId" IN (' + roots + '); ' +
    'DELETE FROM work_order_activity WHERE "OrderId" IN (SELECT "Id" FROM work_orders WHERE "IncidentId" IN (' + roots + ')); ' +
    'DELETE FROM work_orders WHERE "IncidentId" IN (' + roots + '); ' +
    'DELETE FROM incident_status_history WHERE "IncidentId" IN (' + roots + '); ' +
    'DELETE FROM report_evidence WHERE "ReportId" IN (SELECT "Id" FROM reports WHERE "IncidentId" IN (' + roots + ')); ' +
    'DELETE FROM reports WHERE "IncidentId" IN (' + roots + '); ' +
    'DELETE FROM incidents WHERE "Id" IN (' + roots + '); COMMIT;')
}

// A one-pixel RGB PNG with a different value for each test image.
export function png(red) {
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

export async function deleteObject(key) {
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
