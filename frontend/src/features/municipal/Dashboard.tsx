import { useState } from 'react'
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

const stats = [['Pending', 'Pendientes'], ['InReview', 'En revisión'], ['Assigned', 'Asignados'],
  ['InProgress', 'En proceso'], ['Resolved', 'Resueltos']] as const

function Counts({ items, label }: { items: CountByKey[]; label: (key: string) => string }) {
  const max = Math.max(1, ...items.map((item) => item.count))
  return items.length ? <ul className="civic-bars">{items.map((item) => <li key={item.key}>
    <span>{label(item.key)}</span><meter aria-label={label(item.key)} min={0} max={max} value={item.count} /><strong>{item.count}</strong>
  </li>)}</ul> : <Empty>No hay incidentes para este resumen.</Empty>
}

export function Dashboard() {
  const { id } = useMunicipalScope()
  const [communityOpen, setCommunityOpen] = useState(false)
  const overview = useApiQuery(id, (signal) => municipalIncidents.overview(id, signal))
  const ranking = useApiQuery(id, (signal) => community.ranking(id, signal))
  return <main className="admin-content municipal-dashboard">
    <section className="card civic-brief">
      <h2>Atención municipal</h2>
      <div className="button-row"><Link className="btn primary" to={paths.incidents + '?status=Pending'}>Revisar pendientes</Link>
        <Link className="btn secondary" to={paths.orders}>Consultar Órdenes</Link>
        <Link className="btn secondary" to={paths.municipalRoutes}>Planificar ruta</Link></div>
    </section>
    <QueryContent query={overview} loading="Cargando indicadores del municipio…">{(data) => <>
      <div className="stat-grid civic-metrics">{stats.map(([status, label]) => <Link className="stat-card" key={status}
        to={paths.incidents + '?status=' + status}><span>{label}</span><strong>{countOf(data.incidents, status)}</strong></Link>)}</div>
      <section className="card civic-brief"><h2>Órdenes de trabajo</h2>
        <p><strong>{countOf(data.orders, 'Assigned') + countOf(data.orders, 'InProgress')}</strong> activas · <strong>{countOf(data.orders, 'Completed')}</strong> finalizadas</p>
      </section>
      <div className="admin-grid">
        <section className="card civic-brief"><h2>Incidentes por día</h2><p>Últimos 30 días · UTC</p>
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
    <div><strong>{rank}. {report?.folio ?? 'Incidente comunitario'}</strong>
      <p>{report?.title ?? (query.state.status === 'loading' ? 'Consultando reporte…' : 'Ficha del reporte no disponible')}</p>
    </div>
    <div><Badge tone={tone}>{communityPriorityLabel(row.priority)}</Badge><p>{row.confirmations} {row.confirmations === 1 ? 'confirmación' : 'confirmaciones'}</p></div>
    {report && <Link className="btn secondary" to={paths.review(row.incidentId)}>Ver incidente</Link>}
  </article>
}
