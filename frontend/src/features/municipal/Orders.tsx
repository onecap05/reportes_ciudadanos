import { Outlet, useNavigate } from 'react-router-dom'
import { paths } from '../../app/routes'
import { Button, Empty, Modal } from '../../components/ui'

export function Orders() {
  return <main className="admin-content">
    <div className="admin-toolbar"><div><h2>Órdenes de trabajo</h2><p>Organiza las reparaciones y revisa su avance.</p></div><Button disabled>Nueva orden</Button></div>
    <section className="card incident-list-panel">
      <div className="admin-filters civic-filters"><select aria-label="Estado de órdenes" disabled><option>Todos los estados</option></select></div>
      <Empty>El listado y la asignación de órdenes estarán disponibles próximamente.</Empty>
    </section>
    <Outlet />
  </main>
}

export function OrderReview() {
  const navigate = useNavigate()
  return <Modal title="Detalle de la orden" drawer onClose={() => navigate(paths.orders)}>
    <div className="drawer-body order-review"><Empty>El historial de trabajo y la validación de evidencia estarán disponibles próximamente.</Empty></div>
  </Modal>
}
