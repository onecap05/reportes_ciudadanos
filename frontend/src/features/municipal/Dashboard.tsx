import { useState } from 'react'
import { ArrowRight, Clock, Search, ClipboardList, Wrench, CheckCircle2, Route } from 'lucide-react'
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
const quickActions = [
  [Search, 'Revisar pendientes', paths.incidents + '?status=Pending'],
  [Wrench, 'Supervisar reparaciones', paths.orders],
  [ClipboardList, 'Organizar equipos', paths.staff],
  [Route, 'Planificar recorridos', paths.municipalRoutes],
] as const
const chartColors = ['#756af6', '#e5a33d', '#178c77', '#526cca', '#dc4c64', '#758196']
const shortDay = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function IncidentTrend({ daily }: { daily: { day: string; count: number }[] }) {
  const series = [...daily].sort((a, b) => a.day.localeCompare(b.day))
  const max = Math.max(1, ...series.map(({ count }) => count))
  const points = series.map(({ count }, index) => [index * 100 / Math.max(1, series.length - 1), 94 - count * 88 / max])
  const line = points.map(point => point.join(',')).join(' ')
  return <section className="card muni-chart muni-trend">
    <h3>Incidentes registrados</h3><p>Últimos 30 días · UTC</p>
    {series.some(({ count }) => count > 0) ? <>
      <div className="muni-trend-plot" aria-hidden="true">
        <span>{max}</span><span>0</span>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <polygon points={`0,94 ${line} ${points.at(-1)?.[0] ?? 0},94`} />
          <polyline points={line} vectorEffect="non-scaling-stroke" />
          {points.length === 1 && <circle cx={points[0][0]} cy={points[0][1]} r="2" />}
        </svg>
      </div>
      <div className="muni-chart-dates"><span>{shortDay.format(new Date(series[0].day))}</span><span>{shortDay.format(new Date(series[series.length - 1].day))}</span></div>
      <details><summary>Ver registros diarios</summary><ul>{series.map(({ day, count }) =>
        <li key={day}>{shortDay.format(new Date(day))} · {count}</li>)}</ul></details>
    </> : <Empty>No hay registros en el periodo.</Empty>}
  </section>
}

function CategoryChart({ items }: { items: CountByKey[] }) {
  const total = items.reduce((sum, item) => sum + item.count, 0)
  let position = 0
  const slices = items.filter(item => item.count > 0).map((item, index) => {
    const start = position
    position += item.count
    return { ...item, color: chartColors[index % chartColors.length], start: 100 * start / total, end: 100 * position / total }
  })
  return <section className="card muni-chart">
    <h3>Por categoría</h3>
    {total > 0 ? <>
      <div className="muni-donut" aria-hidden="true" style={{ background: `conic-gradient(${slices.map(slice => `${slice.color} ${slice.start}% ${slice.end}%`).join(',')})` }}><strong>{total}</strong></div>
      <ul className="muni-chart-legend">{slices.map(slice => <li key={slice.key}><i style={{ background: slice.color }} />
        <span>{categories[slice.key as Category] ?? slice.key}</span><strong>{slice.count}</strong></li>)}</ul>
    </> : <Empty>No hay incidentes por categoría.</Empty>}
  </section>
}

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
    <section className="muni-welcome">
      <div><small>RESUMEN MUNICIPAL</small><h2>{label}</h2>
        {overview.state.status === 'success' && <p>{countOf(overview.state.data.incidents, 'InReview')} incidentes en revisión</p>}</div>
      <Link className="btn primary" to={paths.incidents}>Consultar incidentes <ArrowRight size={16} /></Link>
    </section>
    <QueryContent query={overview} loading="Cargando indicadores del municipio…">{(data) => <>
      <div className="muni-stats">{stats.map(([status, label, Icon]) => <Link className="card" data-state={status} key={status}
        to={paths.incidents + '?status=' + status}><span><Icon aria-hidden="true"/></span><div><small>{label}</small><strong>{countOf(data.incidents, status)}</strong></div></Link>)}
        <Link className="card" data-state="Resolved" to={paths.orders}><span><ClipboardList aria-hidden="true" /></span>
          <div><small>Órdenes activas</small><strong>{countOf(data.orders, 'Assigned') + countOf(data.orders, 'InProgress')}</strong></div></Link>
      </div>
      <div className="muni-dashboard-grid">
        <IncidentTrend daily={data.daily} />
        <CategoryChart items={data.categories} />
        <section className="card muni-chart"><h3>Estado de reparaciones</h3>
          <Counts items={data.orders} label={(key) => ({ Assigned: 'Asignadas', InProgress: 'En proceso', Completed: 'Finalizadas', Cancelled: 'Canceladas' }[key] ?? key)} />
        </section>
        <CommunityMetrics municipalityId={id} />
      </div>
    </>}</QueryContent>
    <section aria-labelledby="muni-quick-actions">
      <h2 id="muni-quick-actions">Acciones rápidas</h2>
      <div className="muni-quick-actions">
        {quickActions.map(([Icon, title, to]) =>
          <Link key={to} className="card" to={to}><Icon aria-hidden="true" />
            <div><strong>{title}</strong>{to === paths.staff && staff.state.status === 'success' &&
              <small>{staff.state.data.filter(member => member.role === 'worker' && !member.isSuspended).length} trabajadores habilitados</small>}</div>
            <ArrowRight size={16} aria-hidden="true" /></Link>)}
      </div>
    </section>
    <div className="muni-quick-links"><Link className="btn secondary" to={paths.municipalMap}>Mapa de problemas</Link><Link className="btn secondary" to={paths.zones}>Qué atender primero</Link></div>
    <details className="card civic-brief" onToggle={(event) => setCommunityOpen(event.currentTarget.open)}><summary>Alertas y prioridad comunitaria</summary>
    {communityOpen && <CommunityAlertsPanel municipalityId={id} />}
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
