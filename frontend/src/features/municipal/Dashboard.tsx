import { CheckCircle2, Clock3, Eye, Wrench } from 'lucide-react'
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

const stats = [
  ['Pendientes', Clock3, 'gray', 'Incidentes por atender'], ['En revisión', Eye, 'blue', 'Revisión municipal'],
  ['En proceso', Wrench, 'orange', 'Atención en curso'], ['Resueltos', CheckCircle2, 'green', 'Casos concluidos'],
] as const

export function Dashboard() {
  const { id } = useMunicipalScope()
  const ranking = useApiQuery(id, (signal) => community.ranking(id, signal))
  return <main className="admin-content municipal-dashboard">
    <div className="stat-grid municipal-status-grid">{stats.map(([name, Icon, tone, description]) => <div className="stat-card" key={name}>
      <div><span className={`municipal-stat-icon ${tone}`}><Icon /></span><Badge tone={tone}>{name}</Badge></div>
      <b aria-label="Dato aún no disponible">—</b><p>{description}</p>
    </div>)}</div>
    <div className="admin-grid">
      <section className="card profile-form"><h3>Evolución de incidentes</h3><Empty>Las estadísticas de reportes estarán disponibles próximamente.</Empty></section>
      <section className="card profile-form"><h3>Por categoría</h3><Empty>La distribución por categoría estará disponible próximamente.</Empty></section>
    </div>
    <CommunityMetrics municipalityId={id} />
    <CommunityAlertsPanel municipalityId={id} />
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
