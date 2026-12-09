export type DictationField = 'title' | 'description'

type Result = { isFinal: boolean; readonly 0?: { transcript: string } }
type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onend: (() => void) | null
  onnomatch: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: { resultIndex: number; results: ArrayLike<Result> }) => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognitionConstructor = new () => Recognition
export type SpeechState = {
  field: DictationField
  phase: 'starting' | 'listening' | 'stopping' | 'ended' | 'error'
  message: string
  interim?: string
}

export function speechConstructor(host: object | undefined) {
  const browser = host as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor } | undefined
  if (typeof browser?.SpeechRecognition === 'function') return browser.SpeechRecognition
  if (typeof browser?.webkitSpeechRecognition === 'function') return browser.webkitSpeechRecognition
}

const errorMessages: Partial<Record<string, string>> = {
  'not-allowed': 'No se pudo acceder al micrófono. Revisa los permisos del navegador.',
  'audio-capture': 'No se pudo acceder al micrófono. Comprueba que esté disponible.',
  'service-not-allowed': 'El navegador no permitió el servicio de dictado.',
  'language-not-supported': 'El servicio de dictado no admite español de México en este navegador.',
  'no-speech': 'No se detectó ninguna voz.',
  network: 'Se perdió la conexión con el servicio de reconocimiento.',
  aborted: 'El dictado se detuvo.',
}
const unrecognized = 'No fue posible reconocer lo que dijiste.'
const stopped = 'El dictado se detuvo.'

function appendSpeech(text: string, transcript: string, limit: number) {
  const phrase = transcript.trim()
  if (!phrase) return text
  const separator = text && !/\s$/.test(text) && !/^[,.;:!?…]/.test(phrase) ? ' ' : ''
  const available = limit - text.length - separator.length
  if (available <= 0) return text
  const addition = phrase.slice(0, available).replace(/[\uD800-\uDBFF]$/, '').trimEnd()
  return addition ? text + separator + addition : text
}

export function createReportSpeech(
  constructor: () => RecognitionConstructor | undefined,
  notify: (state?: SpeechState) => void,
  write: (field: DictationField, value: string) => void,
) {
  type Session = {
    recognition: Recognition; field: DictationField; text: string; limit: number
    phase: 'starting' | 'listening' | 'stopping'; stopTimer?: ReturnType<typeof setTimeout>
  }
  let active: Session | undefined

  function close(session: Session, abort: boolean) {
    if (active !== session) return
    active = undefined
    clearTimeout(session.stopTimer)
    const { recognition } = session
    recognition.onstart = recognition.onend = recognition.onnomatch = recognition.onresult = recognition.onerror = null
    if (abort) {
      try { recognition.abort() } catch { /* The browser may already have closed the session. */ }
    }
  }

  function finish(session: Session, phase: 'ended' | 'error', message: string, abort: boolean) {
    if (active !== session) return
    close(session, abort)
    notify({ field: session.field, phase, message })
  }

  function limitReached(session: Session) {
    finish(session, 'ended', `Llegaste al límite de ${session.limit} caracteres. El dictado se detuvo.`, true)
  }

  return {
    start(field: DictationField, value: string, limit: number) {
      if (active) return
      const Speech = constructor()
      if (!Speech) { notify({ field, phase: 'error', message: 'El navegador no admite dictado por voz.' }); return }
      if (value.length >= limit) {
        notify({ field, phase: 'ended', message: `Llegaste al límite de ${limit} caracteres. Edita el texto para volver a dictar.` })
        return
      }
      try {
        const recognition = new Speech()
        const session: Session = { recognition, field, text: value, limit, phase: 'starting' }
        active = session
        recognition.lang = 'es-MX'
        recognition.continuous = true
        recognition.interimResults = true
        const finalized = new Set<number>()
        recognition.onstart = () => {
          if (active !== session || session.phase !== 'starting') return
          session.phase = 'listening'
          notify({ field, phase: 'listening', message: 'Escuchando…' })
        }
        recognition.onresult = ({ resultIndex, results }) => {
          if (active !== session) return
          for (let index = resultIndex; index < results.length; index++) {
            const result = results[index]
            if (!result.isFinal || finalized.has(index)) continue
            finalized.add(index)
            const phrase = result[0]?.transcript?.trim()
            if (!phrase) continue
            const previous = session.text
            const unrestricted = appendSpeech(previous, phrase, Infinity)
            session.text = appendSpeech(previous, phrase, limit)
            if (session.text !== previous) write(field, session.text)
            if (unrestricted.length >= limit) { limitReached(session); return }
          }
          const provisional = Array.from(results)
            .filter((result, index) => !result.isFinal && !finalized.has(index))
            .map((result) => result[0]?.transcript.trim()).filter(Boolean).join(' ')
          const interim = appendSpeech(session.text, provisional, limit).slice(session.text.length).trim()
          notify({ field, phase: session.phase, message: session.phase === 'stopping' ? 'Terminando el dictado…' : 'Escuchando…', interim })
        }
        recognition.onerror = ({ error }) =>
          finish(session, error === 'aborted' ? 'ended' : 'error', errorMessages[error] ?? unrecognized, true)
        recognition.onnomatch = () => finish(session, 'error', unrecognized, true)
        recognition.onend = () => finish(session, 'ended', stopped, false)
        notify({ field, phase: 'starting', message: 'Activando el micrófono…' })
        recognition.start()
      } catch (error) {
        if (active) close(active, true)
        const message = error instanceof Error && error.name === 'NotAllowedError'
          ? errorMessages['not-allowed']! : 'No se pudo iniciar el dictado. Inténtalo de nuevo.'
        notify({ field, phase: 'error', message })
      }
    },
    updateText(field: DictationField, value: string) {
      if (active?.field !== field) return
      active.text = value
      if (value.length >= active.limit) limitReached(active)
    },
    stop() {
      const session = active
      if (!session || session.phase === 'stopping') return
      if (session.phase === 'starting') { finish(session, 'ended', stopped, true); return }
      session.phase = 'stopping'
      notify({ field: session.field, phase: 'stopping', message: 'Terminando el dictado…' })
      session.stopTimer = setTimeout(() => finish(session, 'ended', stopped, true), 2500)
      try { session.recognition.stop() } catch { finish(session, 'ended', stopped, true) }
    },
    cancel(announce = false) {
      if (announce && active) finish(active, 'ended', stopped, true)
      if (!announce) {
        if (active) close(active, true)
        notify()
      }
    },
    dispose() {
      if (active) close(active, true)
    },
  }
}
