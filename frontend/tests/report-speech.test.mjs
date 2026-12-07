import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envFile: false,
  optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false },
})
after(() => server.close())
const { createReportSpeech, speechConstructor } = await server.ssrLoadModule('/src/features/incidents/reportSpeech.ts')

const heard = (transcript, isFinal = false) => ({ isFinal, 0: { transcript } })

function setup({ available = true, startError } = {}) {
  const states = [], writes = [], sessions = []
  class MockSpeech {
    constructor() { sessions.push(this) }
    start() { this.started = true; if (startError) throw startError }
    stop() { this.stopped = true }
    abort() { this.aborted = true }
    result(...results) { this.onresult?.({ resultIndex: 0, results }) }
  }
  const speech = createReportSpeech(() => available ? MockSpeech : undefined,
    (state) => states.push(state), (field, text) => writes.push([field, text]))
  return { speech, sessions, states, writes, MockSpeech }
}

test('Detecta la API estándar, la prefijada y la ausencia de reconocimiento', () => {
  const Native = class {}, Webkit = class {}
  assert.equal(speechConstructor({ SpeechRecognition: Native, webkitSpeechRecognition: Webkit }), Native)
  assert.equal(speechConstructor({ webkitSpeechRecognition: Webkit }), Webkit)
  assert.equal(speechConstructor({ SpeechRecognition: true }), undefined)
  const { speech, states, sessions } = setup({ available: false })
  speech.start('title', '', 160)
  assert.equal(sessions.length, 0)
  assert.match(states.at(-1).message, /no admite dictado/)
})

test('Inicia solo por acción del usuario, configura es-MX y espera el último resultado al detener', () => {
  const { speech, states, writes, sessions } = setup()
  assert.equal(sessions.length, 0)
  speech.start('title', 'Bache', 160)
  const [recognition] = sessions
  assert.equal(recognition.lang, 'es-MX')
  assert.equal(recognition.interimResults, true)
  assert.equal(recognition.continuous, true)
  assert.equal(states.at(-1).phase, 'starting')
  recognition.onstart()
  assert.equal(states.at(-1).phase, 'listening')
  speech.start('description', '', 500)
  assert.equal(sessions.length, 1)
  speech.stop()
  assert.equal(recognition.stopped, true)
  assert.equal(states.at(-1).phase, 'stopping')
  recognition.result(heard('en la avenida', true))
  recognition.onend()
  assert.deepEqual(writes, [['title', 'Bache en la avenida']])
  assert.equal(recognition.onresult, null)
  assert.match(states.at(-1).message, /se detuvo/)
})

test('Un provisional es reemplazable y cada resultado final se añade una sola vez por índice', () => {
  const { speech, states, writes, sessions } = setup()
  speech.start('description', 'Ya había texto.', 500)
  const [recognition] = sessions
  recognition.onstart()
  recognition.result(heard('Hay un'))
  assert.equal(states.at(-1).interim, 'Hay un')
  assert.deepEqual(writes, [])
  const first = heard('Hay un bache.', true)
  recognition.result(first, heard('Cruce'))
  assert.deepEqual(writes, [['description', 'Ya había texto. Hay un bache.']])
  assert.equal(states.at(-1).interim, 'Cruce')
  recognition.onresult({ resultIndex: 1, results: [first, heard('En el cruce')] })
  assert.equal(states.at(-1).interim, 'En el cruce')
  recognition.result(first)
  assert.equal(states.at(-1).interim, '')
  recognition.result(first, heard('Hay un bache.', true))
  recognition.result(first, heard('Hay un bache.', true))
  assert.equal(writes.length, 2)
  assert.equal(writes.at(-1)[1], 'Ya había texto. Hay un bache. Hay un bache.')
  speech.dispose()
})

test('El dictado continúa sobre el texto corregido y se detiene en el límite sin dividir emojis', () => {
  const { speech, states, writes, sessions } = setup()
  speech.start('title', 'Original', 14)
  const [recognition] = sessions
  recognition.onstart()
  speech.updateText('title', 'Texto manual')
  recognition.result(heard('😀 después', true))
  assert.deepEqual(writes, [])
  assert.match(states.at(-1).message, /límite de 14/)
  assert.equal(recognition.aborted, true)
  speech.start('description', 'Calle', 11)
  const second = sessions[1]
  second.onstart()
  second.result(heard('sin luz desde ayer', true))
  assert.equal(writes.at(-1)[1], 'Calle sin l')
  assert.equal(second.aborted, true)
})

test('Maneja permisos, micrófono, silencio, errores de red y falta de coincidencia', () => {
  for (const [error, message] of [
    ['not-allowed', /permisos/], ['audio-capture', /micrófono/], ['no-speech', /ninguna voz/],
    ['network', /perdió la conexión/], ['service-not-allowed', /no permitió/],
    ['aborted', /se detuvo/], ['other', /No fue posible reconocer/],
  ]) {
    const { speech, states, writes, sessions } = setup()
    speech.start('description', 'Texto conservado', 500)
    const [recognition] = sessions
    recognition.onerror({ error })
    assert.match(states.at(-1).message, message)
    assert.equal(recognition.onend, null)
    assert.equal(recognition.aborted, true)
    assert.deepEqual(writes, [])
    speech.start('description', 'Texto conservado', 500)
    sessions[1].onnomatch()
    assert.match(states.at(-1).message, /No fue posible reconocer/)
  }
  const { speech, states } = setup({ startError: new DOMException('Denied', 'NotAllowedError') })
  speech.start('title', '', 160)
  assert.match(states.at(-1).message, /permisos/)
})

test('Cancelar al salir o desmontar descarta callbacks tardíos y deja el micrófono disponible', () => {
  const { speech, states, writes, sessions } = setup()
  speech.start('title', '', 160)
  const [recognition] = sessions
  const lateResult = recognition.onresult
  speech.cancel()
  assert.equal(recognition.aborted, true)
  assert.equal(recognition.onstart, null)
  assert.equal(states.at(-1), undefined)
  speech.start('description', '', 500)
  lateResult({ resultIndex: 0, results: [heard('No corresponde', true)] })
  assert.deepEqual(writes, [])
  speech.dispose()
  assert.equal(sessions[1].aborted, true)
  assert.equal(sessions[1].onresult, null)
})
