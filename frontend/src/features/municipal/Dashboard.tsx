import { CheckCircle2, Clock3, Eye, Wrench } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { community } from '../../services/community'
import { CommunityMetrics } from './CommunityMetrics'
import { CommunityAlertsPanel } from './CommunityAlertsPanel'
import './municipalDashboard.css'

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
        <Link className="btn secondary" to={paths.incidents}>Ir a incidentes</Link>
      </div>
      {ranking.state.status === 'loading' && <Empty>Cargando prioridad comunitaria…</Empty>}
      {ranking.state.status === 'error' && <>
        <ErrorMessage error={errorText(ranking.state.error)} /><Button variant="secondary" onClick={ranking.retry}>Reintentar</Button>
      </>}
      {ranking.state.status === 'success' && (
        ranking.state.data.length ? <ul>{ranking.state.data.map((row) => <li key={row.incidentId}>
          {row.incidentId} · {row.confirmations} confirmaciones
        </li>)}</ul> : <Empty>No hay incidentes en el ranking de este municipio.</Empty>
      )}
    </section>
  </main>
}
