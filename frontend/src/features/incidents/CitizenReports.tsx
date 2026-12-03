import { ArrowRight, ChevronRight, Construction, Plus, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { paths } from '../../app/routes'
import { Empty } from '../../components/ui'
import { useAccount } from '../../services/connectedAccount'
import { CivicMap } from '../geospatial/Map'

export function CitizenHome() {
  const user = useAccount()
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
      <Empty>El seguimiento de tus reportes estará disponible próximamente.</Empty>
    </main>
  )
}

export function MyReports() {
  return (
    <main className="page-shell">
      <div className="section-row"><div><h1>Mis reportes</h1><p>Consulta el estado y el historial de tus reportes.</p></div>
        <Link className="btn primary" to={paths.report}><Plus size={17} /> Crear reporte</Link>
      </div>
      <section className="card incident-list-panel">
        <div className="admin-filters civic-filters"><input aria-label="Buscar reportes" placeholder="Buscar por folio" disabled /></div>
        <Empty>El listado y el seguimiento de reportes estarán disponibles próximamente.</Empty>
      </section>
    </main>
  )
}
