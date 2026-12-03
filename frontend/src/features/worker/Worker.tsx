import { CheckCircle2, ClipboardCheck, Wrench } from 'lucide-react'
import { Link } from 'react-router-dom'
import { paths } from '../../app/routes'
import { Empty } from '../../components/ui'
import { useAccount } from '../../services/connectedAccount'
import { ScopeSelect } from '../../layouts/PortalLayouts'

export function WorkerHome({ history = false }: { history?: boolean }) {
  const user = useAccount()
  return <main>
    <div className="worker-greeting">
      <small>CUADRILLAS</small>
      <h1>{history ? 'Trabajos finalizados' : `Hola, ${user?.name ?? ''}`}</h1>
      <ScopeSelect />
    </div>
    <div className="worker-summary">
      {([[ClipboardCheck, 'Pendientes'], [Wrench, 'En atención'], [CheckCircle2, 'Completados']] as const).map(([Icon, label]) => (
        <div key={label}><span><Icon /></span><b aria-label="Dato pendiente">—</b><small>{label}</small></div>
      ))}
    </div>
    <div className="worker-tabs">
      <Link className={!history ? 'active' : ''} to={paths.worker}>Mis trabajos</Link>
      <Link className={history ? 'active' : ''} to={paths.history}>Historial</Link>
    </div>
    <Empty>{history ? 'El historial de trabajos finalizados estará disponible próximamente.' : 'Las órdenes asignadas y el registro de avances estarán disponibles próximamente.'}</Empty>
  </main>
}

export function WorkerOrder() {
  return <main className="worker-order">
    <Link to={paths.worker}>Volver a mis trabajos</Link>
    <h1>Detalle del trabajo</h1>
    <section className="card"><Empty>Los detalles de la orden y la carga de evidencia estarán disponibles próximamente.</Empty></section>
  </main>
}
