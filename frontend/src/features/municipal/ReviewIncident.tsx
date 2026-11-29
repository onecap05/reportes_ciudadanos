import { useState } from 'react'
import { AlertTriangle, MapPin, Users } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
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
import { demo } from '../../services/demo/store'
import {
  categories,
  distanceMeters,
  formatDate,
  type Incident,
  type Priority,
} from '../../types/civic'
import { CivicMap } from '../geospatial/Map'
import { AssignmentForm } from './AssignmentForm'

type Tab = 'Resumen' | 'Historial' | 'Relacionados'
export function duplicateCandidates(item: Incident, list: Incident[]) {
  return list
    .filter(
      (candidate) =>
        candidate.folio !== item.folio &&
        candidate.municipality === item.municipality &&
        candidate.category === item.category &&
        !['Rechazado', 'Duplicado'].includes(candidate.status),
    )
    .map((candidate) => ({
      candidate,
      distance: distanceMeters(item.coordinates, candidate.coordinates),
    }))
    .filter((candidate) => candidate.distance <= 300)
    .sort((a, b) => a.distance - b.distance)
}
export function ReviewIncident() {
  const { folio } = useParams()
  const { municipality } = useCivic()
  const { incidents } = useDemo()
  const navigate = useNavigate()
  const item = incidents.find(
    (row) => row.folio === folio && row.municipality === municipality,
  )
  const close = () => navigate(paths.incidents)
  return (
    <Modal title={item?.title ?? 'Incidente municipal'} drawer onClose={close}>
      {item ? (
        <ReviewBody key={item.folio} item={item} />
      ) : (
        <Empty>
          Este incidente no está disponible en el municipio seleccionado.
        </Empty>
      )}
    </Modal>
  )
}
function ReviewBody({ item }: { item: Incident }) {
  const { toast } = useCivic()
  const { incidents, orders } = useDemo()
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>('Resumen')
  const [priority, setPriority] = useState(item.priority)
  const [decision, setDecision] = useState<
    'review' | 'reject' | 'duplicate' | 'assign' | null
  >(null)
  const [original, setOriginal] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const related = duplicateCandidates(item, incidents)
  const activeOrder = orders.find(
    (order) => order.folio === item.folio && order.status !== 'Finalizada',
  )
  const closed = ['Resuelto', 'Rechazado', 'Duplicado'].includes(item.status)
  function save() {
    setError('')
    try {
      if (!decision) {
        demo.prioritize(item.folio, priority)
        toast('Prioridad guardada.')
        return
      }
      if (!note.trim()) throw new Error('Escribe el motivo de la decisión.')
      demo.review(
        item.folio,
        decision === 'reject'
          ? 'Rechazado'
          : decision === 'duplicate'
            ? 'Duplicado'
            : 'En revisión',
        priority,
        note.trim(),
        original,
      )
      setDecision(null)
      setNote('')
      toast('Revisión guardada.')
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  return (
    <>
      <div className="drawer-intro">
        <div>
          <PriorityBadge value={item.priority} /> <small>{item.folio}</small>
        </div>
        <p>
          <MapPin size={15} /> {item.location}
        </p>
      </div>
      <div className="drawer-tabs">
        {(['Resumen', 'Historial', 'Relacionados'] as const).map((value) => (
          <button
            key={value}
            className={tab === value ? 'active' : ''}
            aria-pressed={tab === value}
            onClick={() => {
              setTab(value)
              setDecision(null)
            }}
          >
            {value}
            {value === 'Relacionados' && <span>{related.length}</span>}
          </button>
        ))}
      </div>
      <div className="drawer-body">
        {tab === 'Resumen' && (
          <>
            {item.photos[0] && (
              <img src={item.photos[0].url} alt={item.photos[0].name} />
            )}
            <div className="drawer-meta">
              <span>
                <small>ESTADO</small>
                <Badge>{item.status}</Badge>
              </span>
              <span>
                <small>CONFIRMACIONES</small>
                <b>
                  <Users /> {item.confirms} ciudadanos
                </b>
              </span>
            </div>
            <section>
              <h3>Descripción</h3>
              <p>{item.description}</p>
              <Badge tone="blue">{categories[item.category]}</Badge>
            </section>
            <section>
              <h3>Ubicación</h3>
              <CivicMap
                center={item.coordinates}
                selected={item.coordinates}
                zoom={15}
              />
              <p>{item.location}</p>
            </section>
            {!!related.length && (
              <div className="duplicate">
                <AlertTriangle />
                <div>
                  <b>Posibles duplicados</b>
                  <p>{related.length} coincidencias cercanas</p>
                </div>
                <button onClick={() => setTab('Relacionados')}>Revisar</button>
              </div>
            )}
            {item.duplicateOf && (
              <Link className="text-action" to={paths.review(item.duplicateOf)}>
                Incidente principal · {item.duplicateOf}
              </Link>
            )}
            {activeOrder && (
              <Link className="text-action" to={paths.order(activeOrder.id)}>
                Abrir orden activa · {activeOrder.id}
              </Link>
            )}
          </>
        )}
        {tab === 'Historial' && (
          <div className="drawer-history">
            {item.history.map((entry, i) => (
              <section key={i}>
                <Badge>{entry.status}</Badge>
                <small>{formatDate(entry.at)}</small>
                <p>{entry.note}</p>
              </section>
            ))}
          </div>
        )}
        {tab === 'Relacionados' &&
          (related.length ? (
            related.map(({ candidate, distance }) => (
              <section className="related-item" key={candidate.folio}>
                <Badge>{candidate.status}</Badge>
                <h3>{candidate.title}</h3>
                <p>
                  {candidate.folio} · {Math.round(distance)} m
                </p>
                <Link
                  className="text-action"
                  to={paths.review(candidate.folio)}
                >
                  Abrir incidente
                </Link>
                {!closed && !activeOrder && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setOriginal(candidate.folio)
                      setDecision('duplicate')
                      setError('')
                    }}
                  >
                    Marcar como duplicado
                  </Button>
                )}
              </section>
            ))
          ) : (
            <Empty>Sin coincidencias de categoría a menos de 300 metros.</Empty>
          ))}
        {!closed && (
          <div className="stack-form">
            <label>
              Prioridad
              <select
                value={priority}
                onChange={(event) =>
                  setPriority(event.target.value as Priority)
                }
              >
                <option>Alta</option>
                <option>Media</option>
                <option>Baja</option>
              </select>
            </label>
          </div>
        )}
        {decision === 'assign' ? (
          <section>
            <h3>Asignar cuadrilla</h3>
            <AssignmentForm
              folio={item.folio}
              priority={priority}
              onSuccess={(id) => navigate(paths.order(id))}
            />
          </section>
        ) : (
          decision && (
            <div className="stack-form">
              <label>
                {decision === 'duplicate'
                  ? `Motivo de vinculación a ${original}`
                  : 'Motivo de la revisión'}
                <textarea
                  value={note}
                  maxLength={500}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
            </div>
          )
        )}
        <ErrorMessage error={error} />
      </div>
      {!closed && (
        <footer className="review-actions">
          {decision ? (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setDecision(null)
                  setError('')
                }}
              >
                Cancelar
              </Button>
              {decision !== 'assign' && (
                <Button
                  variant={decision === 'reject' ? 'danger' : 'primary'}
                  onClick={save}
                >
                  Confirmar decisión
                </Button>
              )}
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={save}>
                Guardar prioridad
              </Button>
              {!activeOrder && (
                <>
                  <Button
                    variant="danger"
                    onClick={() => setDecision('reject')}
                  >
                    Rechazar
                  </Button>
                  {item.status === 'Pendiente' && (
                    <Button
                      variant="secondary"
                      onClick={() => setDecision('review')}
                    >
                      Pasar a revisión
                    </Button>
                  )}
                  <Button onClick={() => setDecision('assign')}>
                    Asignar cuadrilla
                  </Button>
                </>
              )}
            </>
          )}
        </footer>
      )}
    </>
  )
}
