import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Camera, Images, Maximize2, Trash2, Upload, Video } from 'lucide-react'
import { Button, Modal } from '../../components/ui'
import { EvidenceCapture, useEvidenceCapture, useMediaUrl } from './EvidenceCapture'
import { mediaAccept, mediaSize, mediaTime, readVideoDuration, selectEvidence, videoSeconds,
  type LocalEvidence, type MediaKind } from './evidenceFiles'
import './EvidencePicker.css'

export function EvidencePicker({ items, setItems, processing, setProcessing }: {
  items: LocalEvidence[]; setItems: Dispatch<SetStateAction<LocalEvidence[]>>;
  processing: boolean; setProcessing: (busy: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const work = useRef<AbortController | undefined>(undefined)
  const depth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const camera = useEvidenceCapture()
  const images = items.filter(({ kind }) => kind === 'image').length
  const videos = items.length - images
  useEffect(() => () => work.current?.abort(), [])

  function pick(kind?: MediaKind) {
    if (!input.current || work.current) return
    input.current.accept = kind ? mediaAccept[kind] : Object.values(mediaAccept).join(',')
    input.current.click()
  }

  async function add(files: { file: File; duration?: number }[]) {
    if (!files.length || work.current) return
    const controller = new AbortController()
    work.current = controller
    setProcessing(true)
    setErrors([])
    try {
      const result = await selectEvidence(items, files, (file) => readVideoDuration(file, controller.signal), controller.signal)
      setItems((current) => [...current, ...result.accepted.slice(items.length)])
      setErrors((current) => [...current, ...result.errors])
    } catch {
      if (!controller.signal.aborted) setErrors(['No se pudieron leer los archivos seleccionados. Intenta de nuevo.'])
    } finally {
      work.current = undefined
      if (!controller.signal.aborted) setProcessing(false)
    }
  }

  function remove(id: number) {
    setItems((current) => current.filter((item) => item.id !== id))
  }

  return <section className="media-picker" aria-label="Evidencias opcionales">
    <p>Adjunta hasta 3 fotos de 10 MiB y 2 videos de 100 MiB, de hasta 5 minutos cada uno.</p>
    {items.length > 0 && <p id="report-media-visibility-help">Las fotos y videos son privados por defecto.
      Al autorizar un archivo, cualquiera podrá verlo y, si tiene audio, escucharlo. Revisa que no exponga
      rostros, voces, placas ni otros datos personales.</p>}
    <input ref={input} type="file" hidden multiple accept={Object.values(mediaAccept).join(',')}
      aria-label="Seleccionar evidencias" onChange={(event) => {
        void add(Array.from(event.currentTarget.files ?? [], (file) => ({ file })))
        event.currentTarget.value = ''
      }} />
    <button type="button" className={`upload-zone media-dropzone${dragging ? ' is-dragging' : ''}`}
      aria-disabled={processing} onClick={() => pick()}
      onDragEnter={(event) => {
        event.preventDefault()
        if (!Array.from(event.dataTransfer.types).includes('Files')) return
        depth.current++
        setDragging(true)
      }}
      onDragLeave={(event) => {
        event.preventDefault()
        depth.current = Math.max(0, depth.current - 1)
        if (!depth.current) setDragging(false)
      }}
      onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = processing ? 'none' : 'copy' }}
      onDrop={(event) => {
        event.preventDefault()
        depth.current = 0
        setDragging(false)
        void add(Array.from(event.dataTransfer.files, (file) => ({ file })))
      }}>
      <span className="media-dropzone-icons" aria-hidden="true"><Images /><Video /></span>
      <strong>Arrastra tus fotos o videos aquí</strong>
      <span>O selecciona archivos desde tu dispositivo</span>
    </button>
    <div className="media-actions">
      <Button variant="secondary" icon={Upload} disabled={processing} onClick={() => pick()}>Seleccionar archivos</Button>
      <Button variant="secondary" icon={Camera} disabled={processing || images >= 3} onClick={() => void camera.open('image')}>Tomar fotografía</Button>
      <Button variant="secondary" icon={Video} disabled={processing || videos >= 2} onClick={() => void camera.open('video')}>Grabar video</Button>
    </div>
    <p role="status">{processing ? 'Comprobando archivos…' : `${images} de 3 fotografías · ${videos} de 2 videos`}</p>
    {errors.length > 0 && <div className="form-error" role="alert">
      <strong>Revisa estos archivos</strong>
      <ul>{errors.map((message, index) => <li key={index}>{message}</li>)}</ul>
    </div>}
    {items.length > 0 && <ul className="media-card-grid" aria-label="Evidencias seleccionadas">
      {items.map((item) => <MediaCard key={item.id} item={item} disabled={processing}
        setPublic={(publiclyVisible) => setItems((current) => current.map((media) =>
          media.id === item.id ? { ...media, publiclyVisible } : media))}
        remove={() => remove(item.id)} onTooLong={() => {
          remove(item.id)
          setErrors([`${item.file.name}: Los videos no pueden durar más de 5 minutos.`])
        }} />)}
    </ul>}
    <EvidenceCapture camera={camera} chooseFile={pick} confirm={(capture) => void add([capture])} />
  </section>
}

function MediaCard({ item, disabled, remove, onTooLong, setPublic }: {
  item: LocalEvidence; disabled: boolean; remove: () => void; onTooLong: () => void; setPublic: (value: boolean) => void
}) {
  const url = useMediaUrl(item.file)
  const [expanded, setExpanded] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [duration, setDuration] = useState(item.duration)
  const image = item.kind === 'image'
  return <li className="media-card">
    <div className="media-card-preview">
      {unavailable ? <p>Vista previa no disponible en este dispositivo.</p> : url && (image
        ? <img src={url} alt={item.file.name} onError={() => setUnavailable(true)} />
        : <video src={url} controls playsInline preload="metadata" aria-label={'Vista previa de ' + item.file.name}
          onError={() => setUnavailable(true)} onDurationChange={(event) => {
            const seconds = event.currentTarget.duration
            if (Number.isFinite(seconds) && seconds > videoSeconds) onTooLong()
            else if (Number.isFinite(seconds) && seconds > 0) setDuration(seconds)
          }} />)}
    </div>
    <strong>{item.file.name}</strong>
    <span>{image ? 'Fotografía' : 'Video'} · {mediaSize(item.file.size)}{!image && duration !== undefined ? ' · ' + mediaTime(duration) : ''}</span>
    <label className="media-photo-visibility">
      <input type="checkbox" checked={item.publiclyVisible === true} disabled={disabled}
        aria-label={`Publicar ${image ? 'foto' : 'video'}: ${item.file.name}`} aria-describedby="report-media-visibility-help"
        onChange={(event) => setPublic(event.currentTarget.checked)} />
      <span>Publicar {image ? 'foto' : 'video'} <small>{item.publiclyVisible
        ? image ? 'Pública' : 'Público'
        : image ? 'Privada' : 'Privado'}</small></span>
    </label>
    <div className="media-actions">
      {image && url && !unavailable && <Button variant="secondary" icon={Maximize2}
        aria-label={'Ampliar ' + item.file.name} onClick={() => setExpanded(true)}>Ampliar</Button>}
      <Button variant="secondary" icon={Trash2} disabled={disabled} aria-label={'Quitar ' + item.file.name} onClick={remove}>Quitar</Button>
    </div>
    {expanded && <Modal title={item.file.name} onClose={() => setExpanded(false)}>
      <div className="media-dialog"><img src={url} alt={'Fotografía ampliada: ' + item.file.name} /></div>
    </Modal>}
  </li>
}
