import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envFile: false,
  optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false },
})
after(() => server.close())
const { selectEvidence, mediaLimits, recorderMime } = await server.ssrLoadModule('/src/features/incidents/evidenceFiles.ts')
const { uploadPendingEvidence } = await server.ssrLoadModule('/src/features/incidents/evidenceUploads.ts')
const { locateDevice, reportAddress, parseCoordinates, waitForPoint } =
  await server.ssrLoadModule('/src/features/incidents/reportLocation.ts')
const file = (name, type, contents = name) => ({ file: new File([contents], name, { type }) })
const unknownDuration = async () => undefined

test('Acepta fotos y videos hasta sus límites independientes, incluido MOV sin MIME', async () => {
  const selection = await selectEvidence([], [
    file('1.jpg', 'image/jpeg'), file('2.png', 'image/png'), file('3.webp', 'image/webp'),
    file('4.png', 'image/png'), file('clip.mp4', 'video/mp4'), file('iphone.MOV', ''),
    file('3.webm', 'video/webm'),
  ], unknownDuration)
  assert.deepEqual(selection.accepted.map(({ kind }) => kind), ['image', 'image', 'image', 'video', 'video'])
  assert.match(selection.errors[0], /hasta 3 fotografías/)
  assert.match(selection.errors[1], /hasta 2 videos/)
})

test('Rechaza tipo, vacío, exceso de tamaño y duración; acepta el límite de duración', async () => {
  const sized = (name, type, size) => ({ file: { name, type, size } })
  const selection = await selectEvidence([], [
    file('ejecutable.jpg', 'application/x-msdownload'), file('vacio.png', 'image/png', ''),
    sized('grande.png', 'image/png', mediaLimits.image.bytes + 1),
    sized('grande.mp4', 'video/mp4', mediaLimits.video.bytes + 1),
    file('larga.webm', 'video/webm'), file('limite.webm', 'video/webm'),
  ], async (selected) => selected.name === 'larga.webm' ? 300.1 : 300)
  assert.deepEqual(selection.accepted.map(({ duration }) => duration), [300])
  for (const [index, message] of [/JPEG/, /vacío/, /10 MiB/, /100 MiB/, /5 minutos/].entries()) {
    assert.match(selection.errors[index], message)
  }
})

test('Detecta contenido duplicado aunque cambie el nombre y permite archivos del mismo tamaño', async () => {
  const initial = await selectEvidence([], [file('foto.jpg', 'image/jpeg', 'original')], unknownDuration)
  const updated = await selectEvidence(initial.accepted, [
    file('renombrada.jpg', 'image/jpeg', 'original'), file('diferente.jpg', 'image/jpeg', 'distinto'),
  ], unknownDuration)
  assert.equal(updated.accepted.length, 2)
  assert.match(updated.errors[0], /ya está adjunto/)
  assert.deepEqual(await selectEvidence([], [], unknownDuration), { accepted: [], errors: [] })
})

test('Solo elige formatos de grabación que el navegador confirma', () => {
  assert.match(recorderMime((type) => type.startsWith('video/webm')), /^video\/webm/)
  assert.match(recorderMime((type) => type.startsWith('video/mp4')), /^video\/mp4/)
  assert.equal(recorderMime(() => false), undefined)
  assert.equal(recorderMime(undefined), undefined)
})

test('Conserva los archivos confirmados y reintenta solo el archivo fallido sin inventar progreso', async () => {
  const { accepted } = await selectEvidence([], [file('foto.png', 'image/png'), file('clip.webm', 'video/webm')], unknownDuration)
  const status = {}
  const changes = []
  const calls = []
  const update = (id, state) => { status[id] = state; changes.push([id, state]) }
  const signal = new AbortController().signal
  await uploadPendingEvidence(accepted, status, async ({ file: selected }, progress) => {
    calls.push(selected.name)
    if (selected.name === 'clip.webm') throw new Error('Fallo temporal')
    progress(10, 40)
  }, update, signal)
  assert.deepEqual(changes.map(([, state]) => state), [
    { state: 'uploading' }, { state: 'uploading', percent: 25 }, { state: 'saved' },
    { state: 'uploading' }, { state: 'error', error: 'No pudimos guardar este archivo. Puedes reintentar sin crear otro reporte.' },
  ])
  await uploadPendingEvidence(accepted, status, async ({ file }) => { calls.push(file.name) }, update, signal)
  assert.deepEqual(calls, ['foto.png', 'clip.webm', 'clip.webm'])
  assert.ok(Object.values(status).every(({ state }) => state === 'saved'))
})

test('Cancelar una transferencia evita iniciar las restantes', async () => {
  const { accepted } = await selectEvidence([], [file('foto.png', 'image/png'), file('clip.webm', 'video/webm')], unknownDuration)
  const controller = new AbortController()
  const calls = []
  await uploadPendingEvidence(accepted, {}, async ({ file: selected }) => {
    calls.push(selected.name)
    controller.abort()
  }, () => {}, controller.signal)
  assert.deepEqual(calls, ['foto.png'])
})

test('Solicita alta precisión solo al activarse y conserva la precisión aproximada informada', async () => {
  const options = []
  const geolocation = { getCurrentPosition(success, _error, config) {
    options.push(config)
    success({ coords: { latitude: 19.53, longitude: -96.92, accuracy: 450 } })
  } }
  assert.equal(options.length, 0)
  assert.deepEqual(await locateDevice(geolocation), { point: { latitude: 19.53, longitude: -96.92 }, accuracy: 450 })
  assert.equal(options[0].enableHighAccuracy, true)
})

test('Permite seleccionar manualmente tras denegación, indisponibilidad o tiempo agotado', async () => {
  await assert.rejects(locateDevice(), /no está disponible/)
  for (const [code, message] of [[1, /no concedió/], [2, /no pudo determinar/], [3, /agotó el tiempo/]]) {
    await assert.rejects(locateDevice({ getCurrentPosition(_success, error) { error({ code }) } }), message)
  }
  assert.deepEqual(parseCoordinates('19.53', '-96.92'), { latitude: 19.53, longitude: -96.92 })
  assert.equal(parseCoordinates('19.53', '-196.92'), undefined)
})

test('Una nueva sugerencia conserva correcciones y campos borrados, pero actualiza valores no editados', () => {
  const old = { street: 'Calle anterior', neighborhood: 'Colonia anterior', exteriorNumber: '12' }
  const next = { street: 'Calle nueva', neighborhood: 'Colonia nueva' }
  const edits = { street: ' Calle corregida ', reference: ' Frente a la farmacia ' }
  assert.deepEqual(reportAddress(old, edits), { street: 'Calle corregida', exteriorNumber: '12',
    neighborhood: 'Colonia anterior', reference: 'Frente a la farmacia' })
  assert.deepEqual(reportAddress(next, edits), { street: 'Calle corregida', neighborhood: 'Colonia nueva', reference: 'Frente a la farmacia' })
  assert.deepEqual(reportAddress(old, { exteriorNumber: '' }), { street: 'Calle anterior', neighborhood: 'Colonia anterior' })
  assert.equal(reportAddress(null, {}), undefined)
})

test('Cancelar un punto anterior interrumpe la espera antes de su consulta', async () => {
  const old = new AbortController()
  const request = waitForPoint(old.signal)
  old.abort()
  await assert.rejects(request, { name: 'AbortError' })
  await waitForPoint(new AbortController().signal, 1)
})
