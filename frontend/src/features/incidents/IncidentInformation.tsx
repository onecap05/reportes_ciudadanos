import { Images, MapPin, Timer } from 'lucide-react'
import { Badge, Empty } from '../../components/ui'
import type { PublicIncidentDetails } from '../../services/incidents'
import { incidentStatuses } from '../../services/incidents'
import { categories } from '../../types/civic'
import type { GeoPosition } from '../../services/geospatial'
import { CivicMap } from '../geospatial/Map'

function statusLabel(status: PublicIncidentDetails['status']) {
  return status === 'Pending' ? 'Pendiente de revisión' : incidentStatuses[status]
}

function addressText(incident: PublicIncidentDetails) {
  const address = incident.report?.address
  const street = [address?.street, address?.exteriorNumber].filter(Boolean).join(' ')
  return [street, address?.neighborhood, address?.municipality, address?.state].filter(Boolean).join(', ')
}

export function IncidentInformation({ incident, showMap = false }: {
  incident: PublicIncidentDetails; showMap?: boolean
}) {
  const center: GeoPosition = [incident.longitude, incident.latitude]
  const address = addressText(incident)
  return <div className={`public-incident-information ${showMap ? 'full-incident-information' : 'compact-incident-information'}`}>
    <header className="public-incident-heading">
      <h2>{incident.report?.title ?? 'Título no disponible'}</h2>
      {incident.report?.folio && <p className="public-incident-folio">{incident.report.folio}</p>}
      <div className="public-incident-badges">
        <Badge>{statusLabel(incident.status)}</Badge>
        <Badge tone="violet">{categories[incident.categoryCode] ?? 'Problema reportado'}</Badge>
      </div>
    </header>
    {incident.report?.description && <section>
      <h3>Descripción</h3>
      <p className="public-incident-description">{incident.report.description}</p>
    </section>}
    <section className="public-incident-location">
      <h3><MapPin size={16} aria-hidden="true" /> Ubicación</h3>
      <p>{address || 'Dirección no disponible; la ubicación se muestra en el mapa.'}</p>
      {showMap && <CivicMap selected={center} focus={{ center, zoom: 16 }} label="Ubicación del incidente" />}
    </section>
    <section className="public-incident-evidence">
      <h3><Images size={16} aria-hidden="true" /> Fotografías y videos</h3>
      <Empty>No hay evidencias autorizadas para consulta pública.</Empty>
    </section>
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
  </div>
}
