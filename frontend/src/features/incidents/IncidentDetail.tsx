import { useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Eye, MapPin, Wrench } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { useCivic, useDemo } from '../../app/context'
import { paths } from '../../app/routes'
import { Badge, Button, Empty, Modal } from '../../components/ui'
import { connected } from '../../services/http'
import { categories, formatDate, type Coordinates } from '../../types/civic'
import { ConfirmButton } from '../community/ConfirmButton'
import { CivicMap } from '../geospatial/Map'

export function openMapUrl([lon, lat]: Coordinates) {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`
}
export function IncidentDetail() {
  const { folio } = useParams()
  const { session } = useCivic()
  const { incidents, orders, crews } = useDemo()
  const [photo, setPhoto] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const item = connected
    ? undefined
    : incidents.find((incident) => incident.folio === folio)
  if (!item)
    return (
      <main className="page-shell">
        <Link className="back-link" to={paths.map}>
          <ArrowLeft /> Explorar mapa
        </Link>
        <Empty>
          {connected
            ? 'El detalle de incidentes aún no está disponible en el Gateway.'
            : 'No encontramos este incidente.'}
        </Empty>
      </main>
    )
  const order = orders.find((entry) => entry.folio === item.folio)
  const crew = crews.find((entry) => entry.id === order?.crewId)
  const own = !!session && item.owner === session.id
  const currentPhoto = item.photos[photo] ?? item.photos[0]
  return (
    <main className="page-shell incident-detail">
      <Link className="back-link" to={own ? paths.reports : paths.map}>
        <ArrowLeft /> {own ? 'Volver a mis reportes' : 'Volver al mapa'}
      </Link>
      <div className="incident-head">
        <div>
          <div>
            <Badge>{item.status}</Badge>
            <span>{item.folio}</span>
          </div>
          <h1>{item.title}</h1>
          <p>
            <MapPin /> {item.location} · {formatDate(item.date)}
          </p>
        </div>
        <ConfirmButton incident={item} count />
      </div>
      <div className="detail-layout">
        <div>
          {currentPhoto && (
            <section className="card detail-photo">
              <img src={currentPhoto.url} alt={currentPhoto.name} />
              <div>
                {item.photos.length > 1 && (
                  <button
                    aria-label="Siguiente fotografía"
                    onClick={() => setPhoto((photo + 1) % item.photos.length)}
                  >
                    {photo + 1} / {item.photos.length}
                  </button>
                )}
                <button onClick={() => setExpanded(true)}>
                  <Eye /> Ver pantalla completa
                </button>
              </div>
            </section>
          )}
          <section className="card detail-copy">
            <h3>Descripción del incidente</h3>
            <p>{item.description}</p>
            <div>
              <Badge tone="blue">{categories[item.category]}</Badge>
              <span>
                Actualizado {formatDate(item.history.at(-1)?.at ?? item.date)}
              </span>
            </div>
            {item.duplicateOf && (
              <Link
                className="text-action"
                to={paths.incident(item.duplicateOf)}
              >
                Ver incidente principal · {item.duplicateOf}
              </Link>
            )}
          </section>
          <section className="card timeline">
            <h3>Seguimiento del reporte</h3>
            {item.history.map((entry, index) => (
              <div className="complete" key={index}>
                <span>
                  <Check />
                </span>
                <div>
                  <b>{entry.status}</b>
                  <p>{entry.note}</p>
                </div>
                <small>{formatDate(entry.at)}</small>
              </div>
            ))}
          </section>
          {order?.status === 'Finalizada' && !!order.photos.length && (
            <section className="card detail-copy">
              <h3>Evidencia de la reparación</h3>
              <div className="evidence-grid">
                {order.photos.map((evidence, index) => (
                  <img key={index} src={evidence.url} alt={evidence.name} />
                ))}
              </div>
            </section>
          )}
        </div>
        <aside>
          <section className="card location-card">
            <h3>Ubicación</h3>
            <CivicMap
              center={item.coordinates}
              selected={item.coordinates}
              zoom={15}
            />
            <p>
              <b>{item.location}</b>
              <br />
              Veracruz
            </p>
            <a
              className="text-action"
              href={openMapUrl(item.coordinates)}
              target="_blank"
              rel="noreferrer"
            >
              Abrir en mapas <ArrowRight size={15} />
            </a>
          </section>
          {crew && (
            <section className="card assigned">
              <h3>Atención municipal</h3>
              <span>
                <Wrench />
              </span>
              <div>
                <small>CUADRILLA ASIGNADA</small>
                <b>{crew.name}</b>
                <p>{crew.municipality}</p>
              </div>
            </section>
          )}
          <section className="card community">
            <h3>Participación comunitaria</h3>
            <b>{item.confirms}</b>
            <span>confirmaciones del problema</span>
          </section>
        </aside>
      </div>
      {expanded && currentPhoto && (
        <Modal title={currentPhoto.name} onClose={() => setExpanded(false)}>
          <img
            className="expanded-photo"
            src={currentPhoto.url}
            alt={currentPhoto.name}
          />
          {item.photos.length > 1 && (
            <div className="dialog-actions">
              <Button
                variant="secondary"
                onClick={() => setPhoto((photo + 1) % item.photos.length)}
              >
                Siguiente fotografía
              </Button>
            </div>
          )}
        </Modal>
      )}
    </main>
  )
}
