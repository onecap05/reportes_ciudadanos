import { useMemo, useState, type ReactNode } from 'react'
import { FileText, Images, MapPin, Pencil } from 'lucide-react'
import { Badge, Button } from '../../components/ui'
import type { GeoPosition } from '../../services/geospatial'
import type { Point, ReportAddress } from '../../services/incidents'
import { categories, type Category } from '../../types/civic'
import { CivicMap } from '../geospatial/Map'
import { useMediaUrl } from './EvidenceCapture'
import { mediaSize, mediaTime, type LocalEvidence } from './evidenceFiles'

export type EditableReportStep = 'description' | 'location' | 'evidence'

export function ReportReview({ title, description, category, point, address, municipality, evidence, busy, edit,
  onVideoDuration, children, offline }: {
  title: string; description: string; category: Category | ''; point?: Point; address?: ReportAddress
  municipality: string; evidence: LocalEvidence[]; busy: boolean; edit: (step: EditableReportStep) => void
  onVideoDuration: (id: number, duration: number) => void; children: ReactNode
  offline?: boolean
}) {
  const center = useMemo<GeoPosition | undefined>(() => point && [point.longitude, point.latitude], [point])
  const focus = useMemo(() => center && { center, zoom: 16 }, [center])
  const street = [address?.street, address?.exteriorNumber].filter(Boolean).join(' ')
  const postalAddress = [street, address?.neighborhood, address?.postalCode, address?.municipality, address?.state]
    .filter(Boolean).join(', ')

  return <div className="report-review">
    <ReviewCard title="Descripción" icon={FileText} busy={busy} edit={() => edit('description')}>
      <h4>{title}</h4>
      <p className="report-original-description">{description}</p>
      {category && <Badge tone="violet">{categories[category]}</Badge>}
    </ReviewCard>
    <ReviewCard title="Ubicación" icon={MapPin} busy={busy} edit={() => edit('location')}>
      <dl className="report-review-details">
        <div><dt>Dirección del problema</dt><dd>{postalAddress || 'Sin dirección postal'}</dd></div>
        <div>
          <dt>Municipio validado</dt>
          <dd>{municipality}</dd>
        </div>
        {address?.reference && <div><dt>Referencia</dt><dd>{address.reference}</dd></div>}
      </dl>
      {center && (offline ? <p>Ubicación conservada. El mapa se mostrará al recuperar la conexión.</p>
        : <CivicMap selected={center} focus={focus} />)}
    </ReviewCard>
    <ReviewCard title="Evidencias" icon={Images} busy={busy} edit={() => edit('evidence')}>
      <p>{evidence.length === 1 ? '1 archivo adjunto' : `${evidence.length} archivos adjuntos`}</p>
      {evidence.length > 0 && <ul className="media-card-grid" aria-label="Evidencias del reporte">
        {evidence.map((item) => <ReviewMedia key={item.id} item={item} onVideoDuration={onVideoDuration} />)}
      </ul>}
    </ReviewCard>
    {children}
  </div>
}

function ReviewCard({ title, icon: Icon, busy, edit, children }: {
  title: string; icon: typeof FileText; busy: boolean; edit: () => void; children: ReactNode
}) {
  return <section className="report-review-card" aria-label={title}>
    <header>
      <h3><Icon size={18} aria-hidden="true" />{title}</h3>
      <Button variant="secondary" icon={Pencil} aria-label={`Editar ${title.toLowerCase()}`} disabled={busy} onClick={edit}>Editar</Button>
    </header>
    {children}
  </section>
}

function ReviewMedia({ item, onVideoDuration }: {
  item: LocalEvidence; onVideoDuration: (id: number, duration: number) => void
}) {
  const url = useMediaUrl(item.file)
  const [unavailable, setUnavailable] = useState(false)
  const image = item.kind === 'image'
  return <li className="media-card">
    <div className="media-card-preview">
      {unavailable ? <p>Vista previa no disponible en este dispositivo.</p> : url && (image
        ? <img src={url} alt={item.file.name} onError={() => setUnavailable(true)} />
        : <video src={url} controls playsInline preload="metadata" aria-label={`Vista previa de ${item.file.name}`}
          onError={() => setUnavailable(true)} onDurationChange={(event) => {
            const duration = event.currentTarget.duration
            if (Number.isFinite(duration) && duration > 0 && duration !== item.duration) onVideoDuration(item.id, duration)
          }} />)}
    </div>
    <strong>{item.file.name}</strong>
    <span>{image ? 'Fotografía' : 'Video'} · {mediaSize(item.file.size)}
      {!image && item.duration !== undefined ? ` · ${mediaTime(item.duration)}` : ''}</span>
    <Badge tone={item.publiclyVisible ? 'violet' : 'gray'}>
      {item.publiclyVisible ? image ? 'Pública' : 'Público' : image ? 'Privada' : 'Privado'}
    </Badge>
  </li>
}
