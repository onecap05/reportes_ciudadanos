import { useState } from 'react'
import {
  Activity,
  ArrowRight,
  ChevronRight,
  Construction,
  Lightbulb,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { useCivic, useDemo } from '../../app/context'
import { paths } from '../../app/routes'
import { Badge, Empty } from '../../components/ui'
import {
  distanceMeters,
  formatDate,
  matchesText,
  municipalities,
  type Incident,
} from '../../types/civic'
import { CivicMap } from '../geospatial/Map'

function ReportCard({ data }: { data: Incident }) {
  return (
    <Link className="report-card" to={paths.incident(data.folio)}>
      {data.photos[0] ? (
        <img src={data.photos[0].url} alt="" />
      ) : (
        <div className="report-placeholder">
          {data.category === 'street-lighting' ? <Lightbulb /> : <Activity />}
        </div>
      )}
      <div className="report-content">
        <div>
          <Badge>{data.status}</Badge>
          <small>{data.folio}</small>
        </div>
        <h3>{data.title}</h3>
        <p>
          <MapPin /> {data.location}
        </p>
        <footer>
          <span>
            <Users /> {data.confirms} confirmaciones
          </span>
          <span>{formatDate(data.date)}</span>
        </footer>
      </div>
    </Link>
  )
}
function useMyReports() {
  const { session } = useCivic()
  const { incidents } = useDemo()
  return incidents.filter((item) => item.owner === session?.id)
}
export function CitizenHome() {
  const { session } = useCivic()
  const { incidents, profiles } = useDemo()
  const reports = useMyReports()
  const profile = session ? profiles[session.id] : undefined
  const city = profile?.municipality ?? 'Xalapa'
  const nearby = incidents.filter(
    (item) =>
      item.municipality === city &&
      distanceMeters(item.coordinates, municipalities[city]) <= 2000,
  )
  return (
    <main className="page-shell">
      <div className="welcome">
        <div>
          <span>PORTAL CIUDADANO</span>
          <h1>Buenos días, {profile?.name}</h1>
          <p>¿Qué está pasando en tu comunidad?</p>
        </div>
        <Link to={paths.report} className="btn primary">
          <Plus size={17} /> Crear reporte
        </Link>
      </div>
      <div className="citizen-grid">
        <section className="quick-report">
          <div>
            <span className="spark">
              <Sparkles />
            </span>
            <h2>Ayúdanos a mejorar tu ciudad</h2>
            <p>
              Reportar un problema toma menos de 3 minutos. Tu participación sí
              cuenta.
            </p>
            <Link to={paths.report} className="btn light">
              Comenzar reporte <ArrowRight size={17} />
            </Link>
          </div>
          <Construction size={120} />
        </section>
        <section className="card map-near">
          <div className="card-head">
            <div>
              <h3>Cerca de ti</h3>
              <p>Incidentes a 2 km del centro de {city}</p>
            </div>
            <Link className="text-action" to={paths.map}>
              Ver mapa <ChevronRight size={15} />
            </Link>
          </div>
          <CivicMap center={municipalities[city]} incidents={nearby} />
        </section>
      </div>
      <div className="section-row">
        <h2>Actividad reciente</h2>
        <Link className="text-action" to={paths.reports}>
          Ver todos
        </Link>
      </div>
      {reports.length ? (
        <div className="report-cards">
          {reports.slice(0, 3).map((item) => (
            <ReportCard key={item.folio} data={item} />
          ))}
        </div>
      ) : (
        <Empty>Tus reportes aparecerán aquí cuando publiques el primero.</Empty>
      )}
    </main>
  )
}
export function MyReports() {
  const reports = useMyReports()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('Todos')
  const active = reports.filter(
    (item) => !['Resuelto', 'Rechazado', 'Duplicado'].includes(item.status),
  )
  const solved = reports.filter((item) => item.status === 'Resuelto')
  const groups = { Todos: reports, Activos: active, Resueltos: solved }
  const filtered = groups[filter as keyof typeof groups].filter((item) =>
    matchesText(`${item.title} ${item.folio} ${item.location}`, query),
  )
  return (
    <main className="page-shell">
      <div className="section-row">
        <div>
          <h1>Mis reportes</h1>
          <p>Consulta el estado y seguimiento de tus aportaciones.</p>
        </div>
        <Link className="btn primary" to={paths.report}>
          <Plus size={17} /> Nuevo reporte
        </Link>
      </div>
      <div className="report-filter">
        <div className="search-box">
          <Search />
          <input
            aria-label="Buscar en mis reportes"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar en mis reportes…"
          />
        </div>
        {Object.entries(groups).map(([label, rows]) => (
          <button
            key={label}
            className={filter === label ? 'active' : ''}
            aria-pressed={filter === label}
            onClick={() => setFilter(label)}
          >
            {label} <span>{rows.length}</span>
          </button>
        ))}
      </div>
      {filtered.length ? (
        <div className="my-report-list">
          {filtered.map((item) => (
            <ReportCard key={item.folio} data={item} />
          ))}
        </div>
      ) : (
        <Empty>No hay reportes que coincidan.</Empty>
      )}
    </main>
  )
}
