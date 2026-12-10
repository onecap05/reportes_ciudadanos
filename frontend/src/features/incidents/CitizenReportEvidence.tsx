import { useEffect, useRef, useState } from 'react'
import { Download, ImageOff, Images, Video } from 'lucide-react'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, ErrorMessage } from '../../components/ui'
import { citizenIncidents, type Evidence } from '../../services/incidents'
import { useMediaUrl } from './EvidenceCapture'
import { QueryContent } from './IncidentUi'
import { citizenError } from './citizenFeedback'

const photoExtensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

function isVideo(item: Evidence) {
  return item.kind === 'video' || (!item.kind && item.mimeType.startsWith('video/'))
}

export function ReportThumbnail({ id }: { id: string }) {
  const element = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!element.current) return
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return
      setVisible(true)
      observer.disconnect()
    }, { rootMargin: '120px' })
    observer.observe(element.current)
    return () => observer.disconnect()
  }, [])
  const query = useApiQuery(visible ? id : '', (signal) => citizenIncidents.evidence(id, signal))
  const items = query.state.status === 'success' ? query.state.data.items : []
  const item = items.find((evidence) => !isVideo(evidence)) ?? items[0]
  return <div ref={element} className="citizen-report-thumbnail">
    {item ? isVideo(item) ? <VideoIndicator /> : <Photo id={id} item={item} thumbnail /> : <Images aria-hidden="true" />}
  </div>
}

export function ReportGallery({ id }: { id: string }) {
  const query = useApiQuery(id, (signal) => citizenIncidents.evidence(id, signal))
  return <section className="citizen-report-gallery" aria-label="Evidencias">
    <QueryContent query={query} loading="Cargando evidencias…"
      failureMessage={(error) => citizenError(error, 'No pudimos cargar las evidencias de este reporte.')}>
      {({ items }) => items.length ? <GalleryContents id={id} items={items} refresh={query.retry} /> : <div className="citizen-evidence-empty">
        <Images size={35} aria-hidden="true" /><p>Este reporte no tiene evidencias adjuntas.</p>
      </div>}
    </QueryContent>
  </section>
}

function GalleryContents({ id, items, refresh }: { id: string; items: Evidence[]; refresh: () => void }) {
  const [selected, setSelected] = useState('')
  const [saving, setSaving] = useState('')
  const [publicationError, setPublicationError] = useState('')
  const current = items.find((item) => item.id === selected) ?? items[0]
  async function setPublication(item: Evidence, publiclyVisible: boolean) {
    setSaving(item.id)
    setPublicationError('')
    try {
      await citizenIncidents.setEvidencePublication(id, item.id, publiclyVisible)
      refresh()
    } catch (error) {
      setPublicationError(citizenError(error, 'No pudimos actualizar el permiso de publicación.'))
    } finally {
      setSaving('')
    }
  }

  return <>
    <p className="citizen-photo-consent-note" id="photo-consent-note">
      Cualquiera puede ver y escuchar las evidencias que autorices. Revisa que no expongan rostros, voces,
      placas ni otros datos personales. Puedes retirar el permiso en cualquier momento.
    </p>
    <figure className="citizen-evidence-hero">
      <div className="citizen-evidence-stage" key={current.id}>
        {isVideo(current) ? <PrivateVideo id={id} item={current} /> : <Photo id={id} item={current} />}
      </div>
      <figcaption>{current.originalName}</figcaption>
    </figure>
    {publicationError && <ErrorMessage error={publicationError} />}
    <ul className="citizen-evidence-strip" aria-label="Evidencias y permisos de publicación">
      {items.map((item, index) => <li key={item.id}>
        <button type="button" aria-pressed={current.id === item.id} aria-label={`Ver ${item.originalName}`}
          onClick={() => setSelected(item.id)}>
          <span className="citizen-evidence-thumb">
            {isVideo(item) ? <VideoIndicator /> : <Photo id={id} item={item} thumbnail />}
          </span>
          <span>{index + 1}. {item.originalName}</span>
        </button>
        <label className="citizen-photo-consent">
          <input type="checkbox" checked={item.publiclyVisible} disabled={Boolean(saving)}
            aria-describedby="photo-consent-note"
            onChange={(event) => void setPublication(item, event.currentTarget.checked)} />
          <span>{saving === item.id ? 'Guardando permiso…' : isVideo(item)
            ? `Publicar video · ${item.publiclyVisible ? 'Público' : 'Privado'}`
            : `Autorizar publicación de esta foto · ${item.publiclyVisible ? 'Pública' : 'Privada'}`}</span>
        </label>
      </li>)}
    </ul>
  </>
}

function VideoIndicator() {
  return <span className="citizen-video-indicator"><Video size={22} aria-hidden="true" /> Video</span>
}

function Photo({ id, item, thumbnail = false }: { id: string; item: Evidence; thumbnail?: boolean }) {
  const query = useApiQuery(id + '/' + item.id, async (signal) => {
    const file = await citizenIncidents.photo(id, item.id, signal)
    if (!Object.hasOwn(photoExtensions, file.type))
      throw new Error('El archivo recibido no es una fotografía compatible.')
    return file
  })
  const file = query.state.status === 'success' ? query.state.data : undefined
  const url = useMediaUrl(file)
  const [failedUrl, setFailedUrl] = useState('')
  if (file && url && url !== failedUrl) {
    const image = <img src={url} alt={thumbnail ? '' : item.originalName} onError={() => setFailedUrl(url)} />
    if (thumbnail) return image
    return <div className="citizen-main-photo">
      {image}
      <a className="btn secondary" href={url} aria-label={`Descargar ${item.originalName}`}
        download={(item.originalName.replace(/\.[^.]*$/, '') || 'foto') + '.' + photoExtensions[file.type]}>
        <Download size={16} aria-hidden="true" /> Descargar foto
      </a>
    </div>
  }
  if (thumbnail) return <ImageOff aria-hidden="true" />
  if (query.state.status === 'loading' || (query.state.status === 'success' && !url))
    return <p role="status">Cargando fotografía…</p>
  return <div className="citizen-evidence-error">
    <ErrorMessage error="La fotografía no se pudo mostrar." />
    <Button variant="secondary" onClick={query.retry}>Reintentar fotografía</Button>
  </div>
}

function PrivateVideo({ id, item }: { id: string; item: Evidence }) {
  const query = useApiQuery(id + '/' + item.id, (signal) => citizenIncidents.playback(id, item.id, signal))
  const time = useRef(0)
  const [failed, setFailed] = useState(false)
  if (failed) return <div className="citizen-evidence-error">
    <ErrorMessage error="El video se interrumpió o ya no está disponible." />
    <Button variant="secondary" onClick={() => { setFailed(false); query.retry() }}>Reintentar video</Button>
  </div>
  return <QueryContent query={query} loading="Preparando reproducción privada…"
    failureMessage={(error) => citizenError(error, 'No pudimos preparar el video. Intenta nuevamente.')}>
    {(url) => <video src={url} controls playsInline preload="metadata" aria-label={item.originalName}
      onTimeUpdate={(event) => { if (!event.currentTarget.error) time.current = event.currentTarget.currentTime }}
      onLoadedMetadata={(event) => {
        if (time.current > 0 && time.current < event.currentTarget.duration) event.currentTarget.currentTime = time.current
      }} onError={() => setFailed(true)} />}
  </QueryContent>
}
