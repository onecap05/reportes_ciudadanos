import { useState, type FormEvent } from 'react'
import { ClipboardCheck, Plus, UserRound, Users } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useCivic, useDemo } from '../../app/context'
import { paths } from '../../app/routes'
import {
  Badge,
  Button,
  Empty,
  ErrorMessage,
  errorText,
  Modal,
} from '../../components/ui'
import { demo } from '../../services/demo/store'
import type { Crew, Worker } from '../../types/civic'
import { AssignmentForm } from './AssignmentForm'

export function Crews() {
  const { municipality, toast } = useCivic()
  const { crews, workers, orders } = useDemo()
  const navigate = useNavigate()
  const [editing, setEditing] = useState<Crew | null>(null)
  const [assigning, setAssigning] = useState('')
  const [error, setError] = useState('')
  function save(event: FormEvent) {
    event.preventDefault()
    if (!editing || editing.municipality !== municipality) return
    try {
      const name = editing.name.trim()
      if (!name) throw new Error('Indica el nombre de la cuadrilla.')
      if (
        crews.some(
          (crew) =>
            crew.id !== editing.id &&
            crew.municipality === municipality &&
            crew.name.toLowerCase() === name.toLowerCase(),
        )
      ) {
        throw new Error('Ya hay una cuadrilla con ese nombre.')
      }
      demo.saveCrew({ ...editing, name })
      setEditing(null)
      toast('Cuadrilla guardada.')
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  return (
    <main className="admin-content">
      <div className="admin-toolbar">
        <div>
          <h2>Cuadrillas municipales</h2>
          <p>Personal, disponibilidad y carga de trabajo</p>
        </div>
        <Button
          icon={Plus}
          onClick={() => {
            setError('')
            setEditing({
              id: crypto.randomUUID(),
              name: '',
              municipality,
              available: true,
            })
          }}
        >
          Crear cuadrilla
        </Button>
      </div>
      <div className="crew-grid">
        {crews
          .filter((crew) => crew.municipality === municipality)
          .map((crew, index) => {
            const members = workers.filter(
              (worker) => worker.crewId === crew.id,
            )
            const active = orders.filter(
              (order) =>
                order.crewId === crew.id && order.status !== 'Finalizada',
            ).length
            return (
              <article className="card crew-card" key={crew.id}>
                <header>
                  <span className={`crew-avatar c${index % 4}`}>
                    {crew.name
                      .split(' ')
                      .slice(0, 2)
                      .map((word) => word[0])
                      .join('')}
                  </span>
                </header>
                <h3>{crew.name}</h3>
                <Badge
                  tone={crew.available ? (active ? 'blue' : 'green') : 'gray'}
                >
                  {crew.available
                    ? active
                      ? 'En campo'
                      : 'Disponible'
                    : 'No disponible'}
                </Badge>
                <div>
                  <p>
                    <UserRound />
                    <span>
                      <small>RESPONSABLE</small>
                      <b>
                        {members.find((worker) => worker.leader)?.name ??
                          'Sin responsable'}
                      </b>
                    </span>
                  </p>
                  <p>
                    <Users />
                    <span>
                      <small>PERSONAL</small>
                      <b>{members.length} integrantes</b>
                    </span>
                  </p>
                  <p>
                    <ClipboardCheck />
                    <span>
                      <small>CARGA ACTUAL</small>
                      <b>
                        {active}{' '}
                        {active === 1 ? 'trabajo activo' : 'trabajos activos'}
                      </b>
                    </span>
                  </p>
                </div>
                <footer>
                  <button
                    onClick={() => {
                      setError('')
                      setEditing({ ...crew })
                    }}
                  >
                    Ver detalle
                  </button>
                  {crew.available && (
                    <Button
                      variant="secondary"
                      onClick={() => setAssigning(crew.id)}
                    >
                      Asignar trabajo
                    </Button>
                  )}
                </footer>
              </article>
            )
          })}
      </div>
      {editing && editing.municipality === municipality && (
        <Modal
          title={editing.name ? 'Detalle de cuadrilla' : 'Crear cuadrilla'}
          onClose={() => setEditing(null)}
        >
          <form className="dialog-body stack-form" onSubmit={save}>
            <label>
              Nombre
              <input
                value={editing.name}
                onChange={(event) =>
                  setEditing({ ...editing, name: event.target.value })
                }
                required
                maxLength={100}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={editing.available}
                onChange={(event) =>
                  setEditing({ ...editing, available: event.target.checked })
                }
              />{' '}
              Disponible para nuevas órdenes
            </label>
            <div>
              <h3>Integrantes</h3>
              {workers
                .filter((worker) => worker.crewId === editing.id)
                .map((worker) => (
                  <p key={worker.id}>
                    {worker.name}
                    {worker.leader ? ' · Responsable' : ''}
                  </p>
                ))}
            </div>
            <ErrorMessage error={error} />
            <div className="form-actions">
              <Button type="submit">Guardar cuadrilla</Button>
            </div>
          </form>
        </Modal>
      )}
      {assigning && (
        <Modal title="Asignar trabajo" onClose={() => setAssigning('')}>
          <div className="dialog-body">
            <AssignmentForm
              crew={assigning}
              onSuccess={(id) => {
                setAssigning('')
                navigate(paths.order(id))
              }}
            />
          </div>
        </Modal>
      )}
    </main>
  )
}

export function Staff() {
  const { municipality, toast } = useCivic()
  const { crews, workers, orders } = useDemo()
  const [editing, setEditing] = useState<Worker | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const local = crews.filter((crew) => crew.municipality === municipality)
  const members = workers.filter((worker) =>
    local.some((crew) => crew.id === worker.crewId),
  )
  const filtered = members.filter((worker) =>
    `${worker.name} ${worker.email}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  function save(event: FormEvent) {
    event.preventDefault()
    if (!editing) return
    try {
      const name = editing.name.trim()
      const email = editing.email.trim().toLowerCase()
      const existing = workers.find((worker) => worker.id === editing.id)
      if (!name || !local.some((crew) => crew.id === editing.crewId))
        throw new Error('Indica un nombre y una cuadrilla local.')
      if (
        workers.some(
          (worker) =>
            worker.id !== editing.id && worker.email.toLowerCase() === email,
        )
      )
        throw new Error('Ese correo ya está registrado.')
      if (
        existing &&
        existing.crewId !== editing.crewId &&
        orders.some(
          (order) =>
            order.crewId === existing.crewId && order.status !== 'Finalizada',
        ) &&
        workers.filter((worker) => worker.crewId === existing.crewId).length ===
          1
      )
        throw new Error(
          'La cuadrilla tiene órdenes activas y requiere al menos un integrante.',
        )
      if (
        editing.leader &&
        workers.some(
          (worker) =>
            worker.leader &&
            worker.id !== editing.id &&
            worker.crewId === editing.crewId,
        )
      ) {
        throw new Error('Esa cuadrilla ya tiene una persona responsable.')
      }
      demo.saveWorker({ ...editing, name, email })
      setEditing(null)
      toast('Datos del personal guardados.')
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  return (
    <main className="admin-content">
      <div className="admin-toolbar">
        <div>
          <h2>Personal municipal</h2>
          <p>Administra integrantes y responsables de cuadrilla.</p>
        </div>
        <Button
          icon={Plus}
          disabled={!local.length}
          onClick={() => {
            setError('')
            setEditing({
              id: crypto.randomUUID(),
              name: '',
              email: '',
              crewId: local[0]?.id ?? '',
              leader: false,
            })
          }}
        >
          Agregar persona
        </Button>
      </div>
      <section className="card civic-panel">
        <label>
          Buscar personal
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Nombre o correo"
          />
        </label>
        {filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Correo</th>
                  <th>Cuadrilla</th>
                  <th>Rol</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((worker) => (
                  <tr key={worker.id}>
                    <td>{worker.name}</td>
                    <td>{worker.email}</td>
                    <td>
                      {local.find((crew) => crew.id === worker.crewId)?.name}
                    </td>
                    <td>{worker.leader ? 'Responsable' : 'Integrante'}</td>
                    <td>
                      <button
                        className="text-action"
                        onClick={() => {
                          setError('')
                          setEditing({ ...worker })
                        }}
                      >
                        Editar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No encontramos personal para esta búsqueda.</Empty>
        )}
      </section>
      {editing && (
        <Modal
          title={editing.name ? 'Editar personal' : 'Agregar persona'}
          onClose={() => setEditing(null)}
        >
          <form className="dialog-body stack-form" onSubmit={save}>
            <label>
              Nombre completo
              <input
                value={editing.name}
                onChange={(event) =>
                  setEditing({ ...editing, name: event.target.value })
                }
                maxLength={150}
                required
              />
            </label>
            <label>
              Correo electrónico
              <input
                type="email"
                value={editing.email}
                onChange={(event) =>
                  setEditing({ ...editing, email: event.target.value })
                }
                maxLength={254}
                required
              />
            </label>
            <label>
              Cuadrilla
              <select
                value={editing.crewId}
                onChange={(event) =>
                  setEditing({ ...editing, crewId: event.target.value })
                }
                required
              >
                {local.map((crew) => (
                  <option key={crew.id} value={crew.id}>
                    {crew.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={editing.leader}
                onChange={(event) =>
                  setEditing({ ...editing, leader: event.target.checked })
                }
              />{' '}
              Responsable de cuadrilla
            </label>
            <ErrorMessage error={error} />
            <div className="form-actions">
              <Button type="submit">Guardar persona</Button>
            </div>
          </form>
        </Modal>
      )}
    </main>
  )
}
