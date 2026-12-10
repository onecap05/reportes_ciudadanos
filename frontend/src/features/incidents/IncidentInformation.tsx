import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Images, MapPin, Timer, X } from 'lucide-react'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty, ErrorMessage } from '../../components/ui'
import type { PublicEvidence, PublicIncidentDetails } from '../../services/incidents'
import { publicIncidents } from '../../services/incidents'
import { incidentStatuses } from '../../services/incidents'
import { categories } from '../../types/civic'
import type { GeoPosition } from '../../services/geospatial'
import { CivicMap } from '../geospatial/Map'
import { useMediaUrl } from './EvidenceCapture'
import { QueryContent } from './IncidentUi'

function statusLabel(status: PublicIncidentDetails['status']) {
  return status === 'Pending' ? 'Pendiente de revisión' : incidentStatuses[status]
}

function addressText(incident: PublicIncidentDetails) {
  const address = incident.report?.address
  const street = [address?.street, address?.exteriorNumber].filter(Boolean).join(' ')
  return [street, address?.neighborhood, address?.municipality, address?.state].filter(Boolean).join(', ')
}

export function IncidentInformation({ incident, showMap = false, mapActions }: {
  incident: PublicIncidentDetails; showMap?: boolean; mapActions?: ReactNode
}) {
  const center: GeoPosition = [incident.longitude, incident.latitude]
  const address = addressText(incident)
  const mapCard = Boolean(mapActions)
  const Information = mapCard ? 'details' : 'div'
  const gallery = <section className="public-incident-evidence">
    {!mapCard && <h3><Images size={16} aria-hidden="true" /> Fotos y videos públicos</h3>}
    <PublicEvidenceGallery key={incident.incidentId} incidentId={incident.incidentId} title={incident.report?.title ?? 'Incidente'} />
  </section>
  return <div className={`public-incident-information ${showMap ? 'full-incident-information' : 'compact-incident-information'}`}>
    {mapCard && gallery}
    <header className="public-incident-heading">
      <h2>{incident.report?.title ?? 'Título no disponible'}</h2>
      {incident.report?.folio && <p className="public-incident-folio">{incident.report.folio}</p>}
      <div className="public-incident-badges">
        <Badge>{statusLabel(incident.status)}</Badge>
        <Badge tone="violet">{categories[incident.categoryCode] ?? 'Problema reportado'}</Badge>
      </div>
      {mapCard && <p><MapPin size={16} aria-hidden="true" /> {address || 'Ubicación seleccionada en el mapa'}</p>}
    </header>
    {mapActions}
    <Information className={mapCard ? 'map-incident-information' : 'public-incident-sections'}>
    {mapCard && <summary>Descripción e historial</summary>}
    {incident.report?.description && <section>
      <h3>Descripción</h3>
      <p className="public-incident-description">{incident.report.description}</p>
    </section>}
    {!mapCard && <section className="public-incident-location">
      <h3><MapPin size={16} aria-hidden="true" /> Ubicación</h3>
      <p>{address || 'Dirección no disponible; la ubicación se muestra en el mapa.'}</p>
      {showMap && <CivicMap selected={center} focus={{ center, zoom: 16 }} label="Ubicación del incidente" />}
    </section>}
    {!mapCard && gallery}
    <section className="public-incident-timeline">
      <h3><Timer size={16} aria-hidden="true" /> Historial</h3>
      <ol>
        {incident.history.map((entry, index) => <li key={`${entry.occurredAt}-${index}`}>
          <strong>{statusLabel(entry.status)}</strong>
          <time dateTime={entry.occurredAt}>{new Date(entry.occurredAt).toLocaleString('es-MX')}</time>
        </li>)}
      </ol>
    </section>
    <p className="public-incident-created">Creado el {new Date(incident.createdAt).toLocaleString('es-MX')}</p>
    </Information>
  </div>
}

function PublicEvidenceGallery({ incidentId, title }: { incidentId: string; title: string }) {
  const query = useApiQuery(incidentId, (signal) => publicIncidents.evidence(incidentId, signal))
  const [selected, setSelected] = useState<{ url: string; alt: string }>()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!selected || !dialog.current) return
    const element = dialog.current
    element.showModal()
    return () => { if (element.open) element.close() }
  }, [selected])

  return <QueryContent query={query} loading="Cargando evidencias públicas…"
    failureMessage={() => 'No pudimos consultar las evidencias públicas.'}>
    {(items) => items.length ? <>
      <ul className="public-photo-grid" aria-label="Fotos y videos públicos">
        {items.map((item, index) => item.mimeType.startsWith('video/')
          ? <PublicVideo key={item.id} url={publicIncidents.videoUrl(incidentId, item.id)} label={`Video ${index + 1} de ${title}`} />
          : <PublicPhoto key={item.id} incidentId={incidentId} item={item}
            alt={`Fotografía ${index + 1} de ${title}`} onSelect={setSelected} />)}
      </ul>
      {selected && <dialog ref={dialog} className="public-photo-lightbox" aria-label="Fotografía ampliada"
        onCancel={(event) => { event.preventDefault(); setSelected(undefined) }}
        onClick={(event) => { if (event.target === event.currentTarget) setSelected(undefined) }}>
        <Button className="public-photo-close" variant="secondary" icon={X}
          aria-label="Cerrar fotografía ampliada" onClick={() => setSelected(undefined)} />
        <img src={selected.url} alt={selected.alt} />
      </dialog>}
    </> : <Empty>Este incidente no tiene fotos ni videos públicos.</Empty>}
  </QueryContent>
}

function PublicVideo({ url, label }: { url: string; label: string }) {
  const [failed, setFailed] = useState(false)
  return <li className="public-video-tile">
    {failed ? <ErrorMessage error="El video ya no está disponible o no se pudo reproducir." />
      : <video src={url} controls playsInline preload="none" aria-label={label} onError={() => setFailed(true)} />}
  </li>
}

function PublicPhoto({ incidentId, item, alt, onSelect }: {
  incidentId: string; item: PublicEvidence; alt: string
  onSelect: (photo: { url: string; alt: string }) => void
}) {
  const query = useApiQuery(item.id, (signal) => publicIncidents.photo(incidentId, item.id, signal))
  const file = query.state.status === 'success' ? query.state.data : undefined
  const url = useMediaUrl(file)
  if (query.state.status === 'error') return <li>
    <ErrorMessage error="No se pudo cargar una fotografía pública." />
    <Button variant="secondary" onClick={query.retry}>Reintentar</Button>
  </li>
  if (!file || !url) return <li><p role="status">Cargando fotografía…</p></li>
  return <li>
    <button type="button" className="public-photo-tile" onClick={() => onSelect({ url, alt })}
      aria-label={`Ampliar ${alt}`}>
      <img src={url} alt="" />
      <span>Ampliar foto</span>
    </button>
  </li>
}
