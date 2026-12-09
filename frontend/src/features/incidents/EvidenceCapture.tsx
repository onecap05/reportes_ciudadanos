import { useEffect, useRef, useState } from 'react'
import { Button, ErrorMessage, Modal } from '../../components/ui'
import { mediaLimits, mediaTime, recorderMime, videoSeconds, type MediaKind } from './evidenceFiles'

type Capture = { file: File; duration?: number }
type Phase = 'opening' | 'live' | 'recording' | 'processing' | 'review' | 'error'

export function useMediaUrl(file?: Blob) {
  const [preview, setPreview] = useState<{ file: Blob; url: string }>()
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview({ file, url })
    return () => URL.revokeObjectURL(url)
  }, [file])
  return file && preview?.file === file ? preview.url : undefined
}

export function useEvidenceCapture() {
  const [mode, setMode] = useState<MediaKind>()
  const [phase, setPhase] = useState<Phase>('opening')
  const [stream, setStream] = useState<MediaStream>()
  const [capture, setCapture] = useState<Capture>()
  const [error, setError] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const live = useRef<MediaStream | undefined>(undefined)
  const recorder = useRef<MediaRecorder | undefined>(undefined)
  const version = useRef(0)
  const timers = useRef<{ tick?: ReturnType<typeof setInterval>; end?: ReturnType<typeof setTimeout> }>({})
  const video = useRef<HTMLVideoElement>(null)

  function clearTimers() {
    clearInterval(timers.current.tick)
    clearTimeout(timers.current.end)
  }

  function releaseStream() {
    live.current?.getTracks().forEach((track) => track.stop())
    live.current = undefined
  }

  function dispose() {
    version.current++
    clearTimers()
    const active = recorder.current
    recorder.current = undefined
    if (active) {
      active.onstop = active.ondataavailable = active.onerror = null
      if (active.state !== 'inactive') {
        try { active.stop() } catch { /* The device may already have stopped. */ }
      }
    }
    releaseStream()
  }

  useEffect(() => () => dispose(), [])
  useEffect(() => {
    const element = video.current
    if (!element || !stream) return
    element.srcObject = stream
    return () => { element.srcObject = null }
  }, [stream])

  function fail(message: string) {
    dispose()
    setStream(undefined)
    setError(message)
    setPhase('error')
  }

  function mimeType() {
    return typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? recorderMime((mime) => MediaRecorder.isTypeSupported(mime)) : undefined
  }

  async function open(kind: MediaKind) {
    dispose()
    const session = version.current
    setStream(undefined)
    setCapture(undefined)
    setMode(kind)
    setError('')
    setElapsed(0)
    setPhase('opening')
    if (!navigator.mediaDevices?.getUserMedia) {
      fail('La cámara no está disponible en este navegador o conexión. Puedes seleccionar un archivo.')
      return
    }
    if (kind === 'video' && !mimeType()) {
      fail('Este navegador no puede grabar en un formato compatible. Puedes seleccionar un video de tu dispositivo.')
      return
    }
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: kind === 'video',
      })
      if (session !== version.current) {
        acquired.getTracks().forEach((track) => track.stop())
        return
      }
      live.current = acquired
      for (const track of acquired.getTracks()) {
        track.addEventListener('ended', () => {
          if (live.current === acquired) fail('La cámara o el micrófono se desconectaron. Intenta de nuevo.')
        }, { once: true })
      }
      setStream(acquired)
      setPhase('live')
    } catch {
      if (session === version.current) fail(kind === 'video'
        ? 'No se pudo acceder a la cámara o al micrófono. Revisa los permisos del navegador.'
        : 'No se pudo acceder a la cámara. Revisa los permisos del navegador.')
    }
  }

  function close() {
    dispose()
    setStream(undefined)
    setCapture(undefined)
    setMode(undefined)
  }

  function review(value: Capture) {
    releaseStream()
    setStream(undefined)
    setCapture(value)
    setPhase('review')
  }

  function takePhoto() {
    const frame = video.current
    if (!frame?.videoWidth || !frame.videoHeight) {
      setError('Espera a que aparezca la imagen de la cámara.')
      return
    }
    const session = version.current
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 2048 / Math.max(frame.videoWidth, frame.videoHeight))
    canvas.width = Math.max(1, Math.round(frame.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(frame.videoHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) { fail('No se pudo capturar la fotografía.'); return }
    setError('')
    setPhase('processing')
    try {
      context.drawImage(frame, 0, 0, canvas.width, canvas.height)
      canvas.toBlob((blob) => {
        if (session !== version.current) return
        if (!blob?.size) { fail('No se pudo capturar la fotografía.'); return }
        review({ file: new File([blob], `foto-${Date.now()}.jpg`, { type: 'image/jpeg' }) })
      }, 'image/jpeg', 0.9)
    } catch { fail('No se pudo capturar la fotografía.') }
  }

  function stopVideo() {
    const active = recorder.current
    if (!active || active.state === 'inactive') return
    clearTimers()
    setPhase('processing')
    try { active.stop() } catch { fail('La grabación se interrumpió. Puedes volver a grabar.'); return }
    releaseStream()
    setStream(undefined)
  }

  function startVideo() {
    const input = live.current
    const mime = mimeType()
    if (!input || !mime || recorder.current) return
    try {
      const active = new MediaRecorder(input, { mimeType: mime, videoBitsPerSecond: 2_000_000 })
      const chunks: Blob[] = []
      let size = 0
      const start = performance.now()
      recorder.current = active
      active.ondataavailable = ({ data }) => {
        if (recorder.current !== active || !data.size) return
        size += data.size
        if (size > mediaLimits.video.bytes) {
          fail('Este video supera los 100 MiB permitidos. Graba un video más corto.')
          return
        }
        chunks.push(data)
      }
      active.onerror = () => fail('La grabación se interrumpió. Puedes repetirla o seleccionar un video.')
      active.onstop = () => {
        if (recorder.current !== active) return
        recorder.current = undefined
        clearTimers()
        if (!size) { fail('La grabación está vacía.'); return }
        const type = (chunks[0]?.type || active.mimeType || mime).split(';')[0]
        if (type !== 'video/mp4' && type !== 'video/webm') {
          fail('La cámara generó un formato de video incompatible.')
          return
        }
        const extension = type === 'video/mp4' ? 'mp4' : 'webm'
        review({
          file: new File(chunks, `video-${Date.now()}.${extension}`, { type }),
          duration: Math.min(videoSeconds, Math.max(0, (performance.now() - start) / 1000)),
        })
      }
      active.start(1000)
      setError('')
      setPhase('recording')
      timers.current.tick = setInterval(() => setElapsed(Math.min(videoSeconds, (performance.now() - start) / 1000)), 250)
      timers.current.end = setTimeout(stopVideo, videoSeconds * 1000)
    } catch { fail('No se pudo iniciar la grabación. Puedes seleccionar un video de tu dispositivo.') }
  }

  return { mode, phase, capture, error, elapsed, video, open, close, takePhoto, startVideo, stopVideo }
}

export function EvidenceCapture({ camera, confirm, chooseFile }: {
  camera: ReturnType<typeof useEvidenceCapture>
  confirm: (capture: Capture) => void
  chooseFile: (kind: MediaKind) => void
}) {
  const { mode, phase, capture } = camera
  const url = useMediaUrl(capture?.file)
  if (!mode) return null
  const recording = phase === 'recording'
  return <Modal title={mode === 'image' ? 'Tomar fotografía' : 'Grabar video'} onClose={camera.close}>
    <div className="media-dialog">
      {(phase === 'live' || recording) && <video ref={camera.video} autoPlay muted playsInline aria-label="Vista previa de la cámara" />}
      {phase === 'opening' && <p role="status">Esperando permiso de la cámara…</p>}
      {phase === 'processing' && <p role="status">Preparando la captura…</p>}
      {recording && <p className="media-recording" role="status">● Grabando <span aria-hidden="true">{mediaTime(camera.elapsed)} / 5:00</span></p>}
      {url && (mode === 'image' ? <img src={url} alt="Fotografía capturada para revisar" />
        : <video src={url} controls playsInline preload="metadata" aria-label="Revisar video grabado" />)}
      <ErrorMessage error={camera.error} />
      <div className="media-actions">
        {phase === 'live' && (mode === 'image'
          ? <Button onClick={camera.takePhoto}>Capturar fotografía</Button>
          : <Button onClick={camera.startVideo}>Iniciar grabación</Button>)}
        {recording && <Button onClick={camera.stopVideo}>Detener grabación</Button>}
        {capture && <Button onClick={() => { confirm(capture); camera.close() }}>Adjuntar {mode === 'image' ? 'fotografía' : 'video'}</Button>}
        {(capture || phase === 'error') && <Button variant="secondary" onClick={() => void camera.open(mode)}>
          {capture ? mode === 'image' ? 'Repetir fotografía' : 'Descartar y volver a grabar' : 'Reintentar cámara'}
        </Button>}
        {phase === 'error' && <Button variant="secondary" onClick={() => { camera.close(); chooseFile(mode) }}>
          Seleccionar {mode === 'image' ? 'fotografía' : 'video'} de mi dispositivo
        </Button>}
        <Button variant="secondary" onClick={camera.close}>Cerrar captura</Button>
      </div>
    </div>
  </Modal>
}
