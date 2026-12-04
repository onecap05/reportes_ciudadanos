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
