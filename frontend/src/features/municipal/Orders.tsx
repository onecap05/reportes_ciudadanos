import { useState, type FormEvent } from 'react'
import { Clock3, MapPin, Plus } from 'lucide-react'
import { Link, Outlet, useNavigate, useParams } from 'react-router-dom'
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
import { formatDate, orderStatuses } from '../../types/civic'
import { AssignmentForm } from './AssignmentForm'

const laneLabels = [
  'Asignadas',
  'En camino',
  'En proceso',
  'Por validar',
  'Finalizadas',
]
const colors = ['blue', 'violet', 'orange', 'green', 'green']
export function Orders() {
  const { municipality } = useCivic()
  const { orders, incidents, crews } = useDemo()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const [history, setHistory] = useState(false)
  const rows = orders.flatMap((order) => {
    const incident = incidents.find(
      (item) =>
        item.folio === order.folio && item.municipality === municipality,
    )
    return incident
      ? [
          {
            order,
            incident,
            crew: crews.find((item) => item.id === order.crewId),
          },
        ]
      : []
  })
  return (
    <main className="admin-content">
      <div className="admin-toolbar">
        <div>
          <h2>{history ? 'Órdenes finalizadas' : 'Órdenes activas'}</h2>
          <p>Seguimiento operativo de trabajos municipales</p>
        </div>
        <Button icon={Plus} onClick={() => setCreating(true)}>
          Crear orden
        </Button>
      </div>
      <div className="notification-tabs">
        <button
          className={!history ? 'active' : ''}
          aria-pressed={!history}
          onClick={() => setHistory(false)}
        >
          Activas
        </button>
        <button
          className={history ? 'active' : ''}
          aria-pressed={history}
          onClick={() => setHistory(true)}
        >
          Finalizadas
        </button>
      </div>
      <div className={`kanban ${history ? 'kanban-history' : ''}`}>
        {orderStatuses.map((status, index) => {
          if ((status === 'Finalizada') !== history) return null
          const group = rows.filter((row) => row.order.status === status)
          return (
            <section key={status}>
              <header>
                <span>
                  <i className={colors[index]} />
                  {laneLabels[index]}
                </span>
                <b>{group.length}</b>
              </header>
              {!group.length && <Empty>Sin órdenes.</Empty>}
              {group.map(({ order, incident, crew }) => (
                <article key={order.id}>
                  <div>
                    <small>{order.id}</small>
                    <PriorityBadge value={incident.priority} />
                  </div>
                  <h3>
                    <Link to={paths.order(order.id)}>{incident.title}</Link>
                  </h3>
                  <p>
                    <MapPin /> {incident.location}
                  </p>
                  <div className="crew-chip">
                    <span>{crew?.name.slice(0, 2).toUpperCase()}</span>
                    <div>
                      <small>CUADRILLA</small>
                      <b>{crew?.name}</b>
                    </div>
                  </div>
                  <footer>
                    <Clock3 /> {formatDate(order.scheduled)}
                  </footer>
                </article>
              ))}
            </section>
          )
        })}
      </div>
      {creating && (
        <Modal
          title="Crear orden de trabajo"
          onClose={() => setCreating(false)}
        >
          <div className="dialog-body">
            <AssignmentForm
              onSuccess={(id) => {
                setCreating(false)
                navigate(paths.order(id))
              }}
            />
          </div>
        </Modal>
      )}
      <Outlet />
    </main>
  )
}

export function OrderReview() {
  const { id } = useParams()
  const { municipality, toast } = useCivic()
  const { orders, incidents, crews } = useDemo()
  const navigate = useNavigate()
  const [note, setNote] = useState('')
  const [decision, setDecision] = useState<'approve' | 'return' | null>(null)
  const [error, setError] = useState('')
  const order = orders.find((item) => item.id === id)
  const incident = incidents.find(
    (item) => item.folio === order?.folio && item.municipality === municipality,
  )
  const crew = crews.find((item) => item.id === order?.crewId)
  const close = () => navigate(paths.orders)
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!order || !incident || !decision) return
    try {
      if (decision === 'return' && !note.trim())
        throw new Error('Explica qué debe corregir la cuadrilla.')
      demo.validateOrder(order.id, decision === 'approve', note.trim())
      toast(
        decision === 'approve'
          ? 'Evidencia aprobada. Incidente resuelto.'
          : 'Orden devuelta a la cuadrilla.',
      )
      setDecision(null)
      setNote('')
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  return (
    <Modal
      title={order && incident ? order.id : 'Orden de trabajo'}
      onClose={close}
      drawer
    >
      {!order || !incident ? (
        <Empty>La orden no está disponible en este municipio.</Empty>
      ) : (
        <div className="drawer-body order-review">
          <Badge>{order.status}</Badge>
          <h3>{incident.title}</h3>
          <p>{incident.location}</p>
          <Link className="text-action" to={paths.review(incident.folio)}>
            Ver incidente · {incident.folio}
          </Link>
          <section>
            <h3>Cuadrilla y programación</h3>
            <p>
              {crew?.name} · {formatDate(order.scheduled)}
            </p>
          </section>
          <section>
            <h3>Indicaciones</h3>
            <p>{order.instructions}</p>
          </section>
          <section>
            <h3>Notas de avance</h3>
            <p className="pre-wrap">
              {order.notes || 'La cuadrilla aún no ha registrado notas.'}
            </p>
          </section>
          <section>
            <h3>Evidencia del trabajo</h3>
            {order.photos.length ? (
              <PhotoUpload photos={order.photos} disabled onChange={() => {}} />
            ) : (
              <Empty>Sin fotografías.</Empty>
            )}
          </section>
          {order.status === 'Por validar' &&
            (decision ? (
              <form className="stack-form" onSubmit={submit}>
                <label>
                  {decision === 'approve'
                    ? 'Comentario de cierre'
                    : 'Motivo de devolución'}
                  <textarea
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={800}
                    required={decision === 'return'}
                  />
                </label>
                <ErrorMessage error={error} />
                <div className="form-actions">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setDecision(null)
                      setError('')
                    }}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit">
                    {decision === 'approve'
                      ? 'Confirmar aprobación'
                      : 'Confirmar devolución'}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="form-actions">
                <Button
                  variant="secondary"
                  onClick={() => setDecision('return')}
                >
                  Devolver a la cuadrilla
                </Button>
                <Button onClick={() => setDecision('approve')}>
                  Aprobar evidencia
                </Button>
              </div>
            ))}
        </div>
      )}
    </Modal>
  )
}
