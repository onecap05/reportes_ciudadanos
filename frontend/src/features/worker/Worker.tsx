import { useState } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  MapPin,
  Navigation,
  Wrench,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { useCivic, useDemo } from '../../app/context'
import { paths } from '../../app/routes'
import {
  Badge,
  Button,
  Empty,
  ErrorMessage,
  errorText,
  Modal,
  PriorityBadge,
} from '../../components/ui'
import { PhotoUpload } from '../../components/PhotoUpload'
import { demo } from '../../services/demo/store'
import {
  formatDate,
  type Incident,
  type Order,
  type OrderStatus,
} from '../../types/civic'
import { CivicMap } from '../geospatial/Map'
import { openMapUrl } from '../incidents/IncidentDetail'

function useAssigned() {
  const { session } = useCivic()
  const { orders, incidents, crews, workers, profiles } = useDemo()
  const worker = workers.find((item) => item.id === session?.id)
  const crew = crews.find((item) => item.id === worker?.crewId)
  return {
    items: orders.filter((order) => order.crewId === crew?.id),
    crew,
    incidents,
    profile: session ? profiles[session.id] : undefined,
  }
}
export function WorkerHome({ history = false }: { history?: boolean }) {
  const { items, crew, incidents, profile } = useAssigned()
  const active = items.filter((item) => item.status !== 'Finalizada')
  const done = items.filter((item) => item.status === 'Finalizada')
  const pending = active.filter((item) =>
    ['Asignada', 'En camino'].includes(item.status),
  )
  const visible = history ? done : active
  return (
    <main>
      <div className="worker-greeting">
        <small>{crew?.name ?? 'CUADRILLAS'}</small>
        <h1>
          {history
            ? 'Trabajos finalizados'
            : `Buenos días, ${profile?.name ?? ''}`}
        </h1>
        <p>
          {history
            ? 'Consulta el historial de trabajos validados por el municipio.'
            : `${active.length} ${active.length === 1 ? 'trabajo activo' : 'trabajos activos'} en tu cuadrilla.`}
        </p>
      </div>
      <div className="worker-summary">
        <div>
          <span>
            <ClipboardCheck />
          </span>
          <b>{pending.length}</b>
          <small>Pendientes</small>
        </div>
        <div>
          <span>
            <Wrench />
          </span>
          <b>{active.length - pending.length}</b>
          <small>En atención</small>
        </div>
        <div>
          <span>
            <CheckCircle2 />
          </span>
          <b>{done.length}</b>
          <small>Completados</small>
        </div>
      </div>
      <div className="worker-tabs">
        <Link className={!history ? 'active' : ''} to={paths.worker}>
          Mis trabajos
        </Link>
        <Link className={history ? 'active' : ''} to={paths.history}>
          Historial
        </Link>
      </div>
      {!visible.length && (
        <Empty>
          {history
            ? 'Todavía no hay órdenes finalizadas.'
            : 'Tu cuadrilla no tiene órdenes activas.'}
        </Empty>
      )}
      {visible.map((order) => {
        const item = incidents.find(
          (incident) => incident.folio === order.folio,
        )
        if (!item) return null
        return (
          <article
            className={`job-card ${item.priority === 'Alta' ? 'priority' : ''}`}
            key={order.id}
          >
            <header>
              <PriorityBadge value={item.priority} />
              <small>{order.id}</small>
            </header>
            <h2>{item.title}</h2>
            <p>
              <MapPin /> {item.location}
            </p>
            <div className="job-time">
              <Clock3 />
              <span>
                <small>PROGRAMADO</small>
                <b>{formatDate(order.scheduled)}</b>
              </span>
            </div>
            <footer>
              <Badge>{order.status}</Badge>
              <Link className="btn primary" to={paths.job(order.id)}>
                Ver orden
              </Link>
            </footer>
          </article>
        )
      })}
    </main>
  )
}

export function WorkerOrder() {
  const { id } = useParams()
  const { items, incidents } = useAssigned()
  const order = items.find((item) => item.id === id)
  const incident = incidents.find((item) => item.folio === order?.folio)
  if (!order || !incident)
    return (
      <main>
        <Link className="back-link" to={paths.worker}>
          <ArrowLeft /> Volver a trabajos
        </Link>
        <Empty>Esta orden no está asignada a tu cuadrilla.</Empty>
      </main>
    )
  return <OrderDetail key={order.id} order={order} item={incident} />
}
function OrderDetail({ order, item }: { order: Order; item: Incident }) {
  const { session, toast } = useCivic()
  const [status, setStatus] = useState<OrderStatus>(order.status)
  const [notes, setNotes] = useState(order.notes)
  const [photos, setPhotos] = useState(order.photos)
  const [confirmation, setConfirmation] = useState(false)
  const [error, setError] = useState('')
  const locked = order.status === 'Por validar' || order.status === 'Finalizada'
  const back = order.status === 'Finalizada' ? paths.history : paths.worker
  function save(target: OrderStatus) {
    if (!session) return
    try {
      demo.progress(order.id, session.id, target, notes.trim(), photos)
      setStatus(target)
      setConfirmation(false)
      setError('')
      toast(
        target === 'Por validar'
          ? 'Trabajo enviado para validación municipal.'
          : 'Avance guardado.',
      )
    } catch (failure) {
      setConfirmation(false)
      setError(errorText(failure))
    }
  }
  return (
    <main className="worker-order">
      <Link className="back-link" to={back}>
        <ArrowLeft /> Volver a trabajos
      </Link>
      <div className="worker-status">
        <Badge>{order.status}</Badge>
        <PriorityBadge value={item.priority} />
        <span>{order.id}</span>
      </div>
      <h1>{item.title}</h1>
      <p>
        <MapPin /> {item.location}
      </p>
      <CivicMap
        center={item.coordinates}
        selected={item.coordinates}
        zoom={15}
      />
      <a
        className="btn secondary"
        href={openMapUrl(item.coordinates)}
        target="_blank"
        rel="noreferrer"
      >
        <Navigation size={17} /> Abrir ubicación en mapas
      </a>
      <section>
        <h3>Indicaciones</h3>
        <p>{order.instructions}</p>
        <p>Programación · {formatDate(order.scheduled)}</p>
      </section>
      <section>
        <h3>Evidencia del trabajo</h3>
        <PhotoUpload
          photos={locked ? order.photos : photos}
          onChange={setPhotos}
          disabled={locked}
        />
        {!locked && (
          <p>Adjunta al menos una fotografía para solicitar validación.</p>
        )}
      </section>
      {locked ? (
        <section>
          <h3>Notas de avance</h3>
          <p className="pre-wrap">{order.notes || 'Sin notas registradas.'}</p>
        </section>
      ) : (
        <section className="stack-form">
          <label>
            Estado del trabajo
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value as OrderStatus)}
            >
              {order.status === 'Asignada' && <option>Asignada</option>}
              {order.status !== 'En proceso' && <option>En camino</option>}
              <option>En proceso</option>
            </select>
          </label>
          <label>
            Notas de avance
            <textarea
              value={notes}
              maxLength={1500}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Describe el trabajo realizado…"
            />
          </label>
          <ErrorMessage error={error} />
          <div className="worker-actions">
            <Button variant="secondary" onClick={() => save(status)}>
              Guardar avance
            </Button>
            <Button
              icon={CheckCircle2}
              onClick={() => {
                if (notes.trim() && photos.length) {
                  setError('')
                  setConfirmation(true)
                } else
                  setError(
                    'Agrega notas y al menos una fotografía antes de terminar.',
                  )
              }}
            >
              Marcar trabajo como terminado
            </Button>
          </div>
        </section>
      )}
      {confirmation && (
        <Modal
          title="Enviar reparación para validación"
          onClose={() => setConfirmation(false)}
        >
          <div className="dialog-body">
            <p>El municipio revisará tus notas y fotografías.</p>
            <div className="form-actions">
              <Button
                variant="secondary"
                onClick={() => setConfirmation(false)}
              >
                Cancelar
              </Button>
              <Button onClick={() => save('Por validar')}>
                Enviar evidencia
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </main>
  )
}
