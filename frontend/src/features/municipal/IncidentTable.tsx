import { useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Construction,
  MapPin,
  Search,
} from 'lucide-react'
import { Link, Outlet, useSearchParams } from 'react-router-dom'
import { useCivic, useDemo } from '../../app/context'
import { paths } from '../../app/routes'
import { Badge, Empty, PriorityBadge } from '../../components/ui'
import {
  categories,
  formatDate,
  matchesText,
  statuses,
  type Incident,
} from '../../types/civic'

export function IncidentTable({ rows }: { rows: Incident[] }) {
  return rows.length ? (
    <div className="table-wrap">
      <table aria-label="Incidentes municipales">
        <thead>
          <tr>
            <th>Folio</th>
            <th>Incidente</th>
            <th>Ubicación</th>
            <th>Prioridad</th>
            <th>Estado</th>
            <th>Reportado</th>
            <th>Detalle</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.folio}>
              <td>
                <Link className="folio" to={paths.review(item.folio)}>
                  {item.folio}
                </Link>
              </td>
              <td>
                <div className="table-incident">
                  <span
                    className={item.category === 'pothole' ? 'yellow' : 'blue'}
                  >
                    {item.category === 'pothole' ? (
                      <Construction />
                    ) : (
                      <MapPin />
                    )}
                  </span>
                  <div>
                    <b>{item.title}</b>
                    <small>{categories[item.category]}</small>
                  </div>
                </div>
              </td>
              <td>{item.location}</td>
              <td>
                <PriorityBadge value={item.priority} />
              </td>
              <td>
                <Badge>{item.status}</Badge>
              </td>
              <td>{formatDate(item.date)}</td>
              <td>
                <Link
                  className="icon-link"
                  aria-label={`Revisar ${item.folio}`}
                  to={paths.review(item.folio)}
                >
                  <ChevronRight size={17} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>No hay incidentes que coincidan.</Empty>
  )
}
const weight = { Alta: 3, Media: 2, Baja: 1 }
export function IncidentsAdmin() {
  const { municipality } = useCivic()
  const { incidents } = useDemo()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState('')
  const [priority, setPriority] = useState('')
  const [category, setCategory] = useState('')
  const [sort, setSort] = useState('date')
  const [page, setPage] = useState(1)
  const query = params.get('q') ?? ''
  const filtered = incidents
    .filter(
      (item) =>
        item.municipality === municipality &&
        (!status || item.status === status) &&
        (!priority || item.priority === priority) &&
        (!category || item.category === category) &&
        matchesText(`${item.folio} ${item.title} ${item.location}`, query),
    )
    .sort(
      (a, b) =>
        (sort === 'priority'
          ? weight[b.priority] - weight[a.priority]
          : sort === 'confirmations'
            ? b.confirms - a.confirms
            : 0) || b.date.localeCompare(a.date),
    )
  const last = Math.max(1, Math.ceil(filtered.length / 8))
  const current = Math.min(last, page)
  return (
    <main className="admin-content">
      <div className="admin-toolbar">
        <div>
          <h2>Bandeja de incidentes</h2>
          <p>Valida reportes, revisa prioridades y asigna reparaciones.</p>
        </div>
      </div>
      <section className="card incident-list-panel">
        <div className="admin-filters civic-filters">
          <div className="search-box">
            <Search />
            <input
              aria-label="Buscar en incidentes"
              placeholder="Buscar título, folio o ubicación…"
              value={query}
              onChange={(event) => {
                setParams(event.target.value ? { q: event.target.value } : {}, {
                  replace: true,
                })
                setPage(1)
              }}
            />
          </div>
          <select
            aria-label="Estado"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value)
              setPage(1)
            }}
          >
            <option value="">Todos los estados</option>
            {statuses.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
          <select
            aria-label="Prioridad"
            value={priority}
            onChange={(event) => {
              setPriority(event.target.value)
              setPage(1)
            }}
          >
            <option value="">Prioridad</option>
            <option>Alta</option>
            <option>Media</option>
            <option>Baja</option>
          </select>
          <select
            aria-label="Categoría"
            value={category}
            onChange={(event) => {
              setCategory(event.target.value)
              setPage(1)
            }}
          >
            <option value="">Categoría</option>
            {Object.entries(categories).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Ordenar incidentes"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value)
              setPage(1)
            }}
          >
            <option value="date">Más recientes</option>
            <option value="priority">Mayor prioridad</option>
            <option value="confirmations">Más confirmados</option>
          </select>
        </div>
        <IncidentTable rows={filtered.slice((current - 1) * 8, current * 8)} />
        {!!filtered.length && (
          <div className="pagination">
            <span>
              {filtered.length} incidentes · Página {current} de {last}
            </span>
            <div>
              <button
                className="icon-btn"
                aria-label="Página anterior"
                disabled={current === 1}
                onClick={() => setPage(current - 1)}
              >
                <ChevronLeft size={17} />
              </button>
              <button
                className="icon-btn"
                aria-label="Página siguiente"
                disabled={current === last}
                onClick={() => setPage(current + 1)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        )}
      </section>
      <Outlet />
    </main>
  )
}
