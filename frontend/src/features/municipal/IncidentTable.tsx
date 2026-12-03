import { Outlet, useNavigate } from 'react-router-dom'
import { paths } from '../../app/routes'
import { Empty, Modal } from '../../components/ui'

export function IncidentsAdmin() {
  return <main className="admin-content">
    <div className="admin-toolbar"><div><h2>Bandeja de incidentes</h2><p>Valida reportes, revisa prioridades y asigna reparaciones.</p></div></div>
    <section className="card incident-list-panel">
      <div className="admin-filters civic-filters">
        <input aria-label="Buscar en incidentes" placeholder="Buscar por folio" disabled />
        <select aria-label="Estado" disabled><option>Todos los estados</option></select>
        <select aria-label="Prioridad" disabled><option>Prioridad</option></select>
      </div>
      <Empty>La bandeja y las acciones de revisión estarán disponibles próximamente.</Empty>
    </section>
    <Outlet />
  </main>
}

export function ReviewIncident() {
  const navigate = useNavigate()
  return <Modal title="Revisión de incidente" drawer onClose={() => navigate(paths.incidents)}>
    <div className="drawer-body"><Empty>La revisión, el cambio de prioridad y la asignación de reparaciones estarán disponibles próximamente.</Empty></div>
  </Modal>
}
