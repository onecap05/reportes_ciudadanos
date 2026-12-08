import { Link, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Empty, Modal } from '../../components/ui'
import { municipalIncidents, orderStatuses, type OrderStatus } from '../../services/incidents'
import { categories } from '../../types/civic'
import { IncidentDate, PageControls, QueryContent, StatusBadge } from '../incidents/IncidentUi'
import { ActivityList, OrderBadge, OrderFacts } from '../incidents/OrderUi'

export function Orders() {
  const { id: municipality } = useMunicipalScope()
  const [search, update] = useSearchParams()
  const rawStatus = search.get('status') ?? ''
  const status = Object.hasOwn(orderStatuses, rawStatus) ? rawStatus as OrderStatus : undefined
  const rawOffset = Number(search.get('offset'))
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 && rawOffset <= 100000 ? rawOffset : 0
  const query = useApiQuery(`${municipality}:${status ?? ''}:${offset}`,
    (signal) => municipalIncidents.orders(municipality, offset, status, signal))

  return <main className="admin-content">
    <div className="admin-toolbar"><div><h2>Órdenes de trabajo</h2><p>Organiza las reparaciones y revisa su avance.</p></div>
      <div className="button-row">
        <Link className="btn secondary" to={paths.municipalRoutes}>Planificación de rutas</Link>
        <Link className="btn primary" to={paths.incidents}>Asignar desde incidentes</Link>
      </div>
    </div>
    <section className="card incident-list-panel">
      <div className="admin-filters civic-filters">
        <label>Estado<select value={status ?? ''} onChange={(event) => update(event.target.value ? { status: event.target.value } : {})}>
          <option value="">Todos los estados</option>
          {Object.entries(orderStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
      </div>
      <QueryContent query={query} loading="Cargando órdenes…">{(page) => <>
        {page.items.length ? <div className="table-wrap"><table>
          <thead><tr><th scope="col">Asignada</th><th scope="col">Estado</th><th scope="col">Avance</th><th scope="col">Acciones</th></tr></thead>
          <tbody>{page.items.map((item) => <tr key={item.id}>
            <td><IncidentDate value={item.assignedAt} /></td><td><OrderBadge status={item.status} /></td><td>{item.progress} %</td>
            <td><Link to={{ pathname: paths.order(item.id), search: search.toString() }} aria-label={'Ver orden ' + item.id}>Ver orden</Link></td>
          </tr>)}</tbody>
        </table></div> : <Empty>No hay órdenes con este filtro.</Empty>}
        <PageControls offset={offset} next={page.nextOffset} move={(next) => update({
          ...(status ? { status } : {}), ...(next ? { offset: String(next) } : {}),
        })} />
      </>}</QueryContent>
    </section>
    <Outlet />
  </main>
}

export function OrderReview() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const { id: municipality } = useMunicipalScope()
  const { id = '' } = useParams()
  const key = municipality + '/' + id
  const query = useApiQuery(key, (signal) => municipalIncidents.order(municipality, id, signal))
  return <Modal title="Detalle de la orden" drawer onClose={() => navigate({ pathname: paths.orders, search })}>
    <div className="drawer-body order-review">
      <QueryContent query={query} loading="Cargando orden…">{({ order, incident }) => <>
        <h3>{categories[incident.categoryCode]}</h3>
        <OrderFacts order={order} />
        <p>Incidente: <StatusBadge status={incident.status} /></p>
        <Link to={paths.review(incident.id)}>Ver incidente y fotografías</Link>
        <ActivityList scope={key + ':' + order.revision} load={(offset, signal) =>
          municipalIncidents.activity(municipality, id, offset, signal)} />
      </>}</QueryContent>
    </div>
  </Modal>
}
