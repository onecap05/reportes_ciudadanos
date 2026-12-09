import { useState } from 'react'
import { Clock, Search, ClipboardList, Wrench, CheckCircle2 } from 'lucide-react'
import { countOf, municipalIncidents, type CountByKey } from '../../services/incidents'
import { categories, type Category } from "../../types/civic"
import { QueryContent } from "../incidents/IncidentUi"
import { Link } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { community, communityPriorityLabel, type CommunitySummary } from '../../services/community'
import { authed } from '../../services/connectedAccount'
import { CommunityMetrics } from './CommunityMetrics'
import { CommunityAlertsPanel } from './CommunityAlertsPanel'
import './municipalDashboard.css'
import './communityRanking.css'

const stats = [['Pending', 'Pendientes', Clock], ['InReview', 'En revisión', Search], ['Assigned', 'Asignados', ClipboardList],
  ['InProgress', 'En proceso', Wrench], ['Resolved', 'Resueltos', CheckCircle2]] as const

function Counts({ items, label }: { items: CountByKey[]; label: (key: string) => string }) {
  const max = Math.max(1, ...items.map((item) => item.count))
  return items.length ? <ul className="civic-bars">{items.map((item) => <li key={item.key}>
    <span>{label(item.key)}</span><meter aria-label={label(item.key)} min={0} max={max} value={item.count} /><strong>{item.count}</strong>
  </li>)}</ul> : <Empty>No hay incidentes para este resumen.</Empty>
}

export function Dashboard() {
  const { id, label } = useMunicipalScope()
  const [communityOpen, setCommunityOpen] = useState(false)
  const overview = useApiQuery(id, (signal) => municipalIncidents.overview(id, signal))
  const staff = useApiQuery(id, signal => municipalIncidents.staff(id, signal))
  const ranking = useApiQuery(id, (signal) => community.ranking(id, signal))
  return <main className="admin-content municipal-dashboard">
    <div className="guided-intro"><span className="guided-eyebrow">Panel municipal · {label}</span><h2>Organiza la atención de tu municipio</h2><p>Empieza por los problemas nuevos o prepara a tu personal si todavía no hay trabajadores.</p></div>
    <section className="guided-task-grid" aria-label="Tareas principales">
      <Link className="card guided-task" to={paths.incidents + '?status=Pending'}><Search aria-hidden="true"/><h3>Revisar problemas nuevos</h3><strong>{overview.state.status === 'success' ? countOf(overview.state.data.incidents,'Pending') + ' pendientes' : 'Consultar reportes'}</strong><p>Lee lo que sucedió y revisa fotos y ubicación.</p><span>Revisar reportes →</span></Link>
      <Link className="card guided-task" to={paths.staff}><Wrench aria-hidden="true"/><h3>Preparar personal</h3><strong>{staff.state.status === 'success' ? staff.state.data.filter(member => member.role === 'worker' && !member.isSuspended).length + ' trabajadores habilitados' : 'Consultar personal'}</strong><p>Invita trabajadores y forma equipos de reparación.</p><span>Organizar personal →</span></Link>
      <Link className="card guided-task" to={paths.orders}><ClipboardList aria-hidden="true"/><h3>Supervisar reparaciones</h3><strong>{overview.state.status === 'success' ? (countOf(overview.state.data.orders,'Assigned')+countOf(overview.state.data.orders,'InProgress')) + ' trabajos activos' : 'Consultar trabajos'}</strong><p>Consulta quién atiende cada problema y su avance.</p><span>Ver reparaciones →</span></Link>
    </section>
    <div className="button-row"><Link className="btn secondary" to={paths.municipalMap}>Encontrar problemas en el mapa</Link><Link className="btn secondary" to={paths.zones}>Decidir qué atender primero</Link><Link className="btn secondary" to={paths.municipalRoutes}>Organizar recorridos</Link></div>
    <QueryContent query={overview} loading="Cargando indicadores del municipio…">{(data) => <>
      <div className="stat-grid civic-metrics">{stats.map(([status, label, Icon]) => <Link className="stat-card" data-state={status} key={status}
        to={paths.incidents + '?status=' + status}><Icon aria-hidden="true"/><strong>{countOf(data.incidents, status)}</strong><span>{label}</span></Link>)}</div>
      <section className="card civic-brief"><h2>Órdenes de trabajo</h2>
        <p><strong>{countOf(data.orders, 'Assigned') + countOf(data.orders, 'InProgress')}</strong> activas · <strong>{countOf(data.orders, 'Completed')}</strong> finalizadas</p>
      </section>
      <div className="admin-grid">
        <section className="card civic-brief"><h2>Incidentes por día</h2><p>Últimos 30 días · fechas del registro (UTC)</p>
          <Counts items={data.daily.map(({ day, count }) => ({ key: day, count }))}
            label={(day) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(day.endsWith('Z') ? day : day + 'Z'))} />
        </section>
        <section className="card civic-brief"><h2>Incidentes por categoría</h2>
          <Counts items={data.categories} label={(key) => categories[key as Category] ?? key} /></section>
      </div>
    </>}</QueryContent>
    <details className="card civic-brief" onToggle={(event) => setCommunityOpen(event.currentTarget.open)}><summary>Participación comunitaria</summary>
    {communityOpen && <><CommunityMetrics municipalityId={id} /><CommunityAlertsPanel municipalityId={id} /></>}
    <section className="card priority-table">
      <div className="card-head"><div><h3>Prioridad comunitaria</h3><p>Incidentes con seguimiento de la comunidad</p></div>
        <div className="button-row"><Button variant="secondary" onClick={ranking.retry}>Actualizar</Button><Link className="btn secondary" to={paths.incidents}>Ir a incidentes</Link></div>
      </div>
      {ranking.state.status === 'loading' && <Empty>Cargando prioridad comunitaria…</Empty>}
      {ranking.state.status === 'error' && <>
        <ErrorMessage error={errorText(ranking.state.error)} /><Button variant="secondary" onClick={ranking.retry}>Reintentar</Button>
      </>}
      {ranking.state.status === 'success' && (
        ranking.state.data.length ? <>
          <p>Primeros {Math.min(10, ranking.state.data.length)} incidentes activos por confirmaciones.</p>
          <div className="community-ranking-list">{ranking.state.data.slice(0, 10).map((row, index) =>
            <CommunityRankingRow key={row.incidentId} row={row} rank={index + 1} />)}</div>
        </> : <Empty>No hay incidentes en el ranking de este municipio.</Empty>
      )}
    </section>
    </details>
  </main>
}

function CommunityRankingRow({ row, rank }: { row: CommunitySummary; rank: number }) {
  const query = useApiQuery(`${row.municipalityId}/${row.incidentId}`, (signal) =>
    authed<{ items: { folio: string; title: string }[] }>(`/incidents/municipalities/${encodeURIComponent(row.municipalityId)}/incidents/${encodeURIComponent(row.incidentId)}/reports?limit=1`, 'GET', undefined, signal))
  const report = query.state.status === 'success' ? query.state.data.items[0] : undefined
  const tone = row.priority === 'high' ? 'orange' : row.priority === 'medium' ? 'blue' : 'gray'
  return <article className="community-ranking-row">
    <div><strong>{rank}. {report?.title ?? (query.state.status === 'loading' ? 'Consultando reporte…' : 'Incidente comunitario')}</strong>
      {report && <p className="folio-secondary">{report.folio}</p>}
    </div>
    <div><Badge tone={tone}>{communityPriorityLabel(row.priority)}</Badge>{row.confirmations > 0 && <p>{row.confirmations} {row.confirmations === 1 ? 'confirmación' : 'confirmaciones'}</p>}</div>
    {report && <Link className="btn secondary" to={paths.review(row.incidentId)}>Ver incidente</Link>}
  </article>
}
