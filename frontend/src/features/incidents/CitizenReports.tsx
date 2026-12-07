import { useState } from 'react'
import { ArrowRight, ChevronRight, Construction, Plus, Sparkles } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Empty } from '../../components/ui'
import { useAccount } from '../../services/connectedAccount'
import { citizenIncidents, type CitizenReport } from '../../services/incidents'
import { categories } from '../../types/civic'
import { CivicMap } from '../geospatial/Map'
import { IncidentDate, PageControls, EvidenceList, QueryContent, StatusBadge } from './IncidentUi'

export function CitizenHome() {
  const user = useAccount()
  const recent = useApiQuery(user?.id ?? '', (signal) => citizenIncidents.list(0, signal, 3))
  return (
    <main className="page-shell">
      <div className="welcome">
        <div><span>PORTAL CIUDADANO</span><h1>Hola, {user?.name}</h1><p>¿Qué está pasando en tu comunidad?</p></div>
        <Link className="btn primary" to={paths.report}><Plus size={17} /> Crear reporte</Link>
      </div>
      <div className="citizen-grid">
        <section className="quick-report">
          <div>
            <span className="spark"><Sparkles /></span>
            <h2>Ayúdanos a mejorar tu ciudad</h2>
            <p>Consulta las categorías disponibles para describir un problema.</p>
            <Link className="btn light" to={paths.report}>Comenzar reporte <ArrowRight size={17} /></Link>
          </div>
          <Construction size={120} />
        </section>
        <section className="card map-near">
          <div className="card-head"><h3>Mapa de incidentes</h3><Link className="text-action" to={paths.map}>Ver mapa <ChevronRight size={15} /></Link></div>
          <CivicMap />
        </section>
      </div>
      <div className="section-row"><h2>Actividad reciente</h2><Link to={paths.reports}>Ver todos</Link></div>
      <section className="card incident-list-panel">
        <QueryContent query={recent} loading="Cargando actividad reciente…">
          {(page) => <ReportTable reports={page.items} empty="Todavía no tienes reportes." />}
        </QueryContent>
      </section>
    </main>
  )
}

export function MyReports() {
  const user = useAccount()
  const [offset, setOffset] = useState(0)
  const [folio, setFolio] = useState('')
  const query = useApiQuery(user ? user.id + ':' + offset : '', (signal) => citizenIncidents.list(offset, signal))
  return (
    <main className="page-shell">
      <div className="section-row"><div><h1>Mis reportes</h1><p>Consulta el estado y el historial de tus reportes.</p></div>
        <Link className="btn primary" to={paths.report}><Plus size={17} /> Crear reporte</Link>
      </div>
      <section className="card incident-list-panel">
        <div className="admin-filters civic-filters"><label>Filtrar esta página
          <input value={folio} onChange={(event) => setFolio(event.target.value)} placeholder="Buscar por folio" />
        </label></div>
        <QueryContent query={query} loading="Cargando tus reportes…">
          {(page) => <>
            <ReportTable reports={page.items.filter((report) => report.folio.includes(folio.trim().toUpperCase()))}
              empty={folio.trim() ? 'No hay coincidencias en esta página.' : 'Todavía no tienes reportes.'} />
            <PageControls offset={offset} next={page.nextOffset} move={setOffset} />
          </>}
        </QueryContent>
      </section>
    </main>
  )
}

function ReportTable({ reports, empty }: { reports: CitizenReport[]; empty: string }) {
  if (!reports.length) return <Empty>{empty}</Empty>
  return <div className="table-wrap"><table>
    <thead><tr><th scope="col">Reporte</th><th scope="col">Fecha</th><th scope="col">Estado</th></tr></thead>
    <tbody>{reports.map((report) => <tr key={report.id}>
      <td><Link to={paths.citizenReport(report.id)}>{report.folio} · {report.title}</Link></td>
      <td><IncidentDate value={report.createdAt} /></td><td><StatusBadge status={report.status} /></td>
    </tr>)}</tbody>
  </table></div>
}

export function CitizenReportDetail() {
  const { id = '' } = useParams()
  const user = useAccount()
  const query = useApiQuery(user && id ? user.id + ':' + id : '', (signal) => citizenIncidents.detail(id, signal))
  return <main className="page-shell">
    <Link className="btn secondary" to={paths.reports}>Volver a mis reportes</Link>
    <h1>Detalle del reporte</h1>
    <QueryContent query={query} loading="Cargando reporte…">{(report) => <>
      <section className="card profile-form">
        <h2>{report.title}</h2>
        <p><strong>{report.folio}</strong> · <StatusBadge status={report.status} /></p>
        <p>{report.description}</p>
        <p>{categories[report.categoryCode]} · {report.latitude}, {report.longitude}</p>
        <Link to={paths.incident(report.incidentId)}>Ver información comunitaria del incidente</Link>
      </section>
      <section className="card profile-form">
        <h2>Seguimiento</h2>
        <p>Reportado el <IncidentDate value={report.createdAt} />.</p>
        <p>Estado actual: <strong><StatusBadge status={report.status} /></strong></p>
        <p>El historial de cambios aún no está disponible en el portal ciudadano.</p>
      </section>
      <CitizenPhotos key={report.id} id={report.id} />
    </>}</QueryContent>
  </main>
}

function CitizenPhotos({ id }: { id: string }) {
  const query = useApiQuery(id, (signal) => citizenIncidents.evidence(id, signal))
  return <section className="card profile-form">
    <h2>Evidencias</h2>
    <QueryContent query={query} loading="Cargando evidencias…">
      {({ items }) => <EvidenceList items={items} download={(evidence, signal) => citizenIncidents.photo(id, evidence, signal)} />}
    </QueryContent>
  </section>
}
