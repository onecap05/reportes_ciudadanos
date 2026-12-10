import { useState } from 'react'
import { ArrowLeft, CheckCircle2, ChevronRight, ClipboardCheck, Wrench, XCircle } from 'lucide-react'
import { Link, Outlet, useLocation, useMatch, useParams, useSearchParams } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, ErrorMessage, errorText } from '../../components/ui'
import { addressLine, countOf, municipalIncidents, orderStatuses, type OrderStatus, type WorkOrder } from '../../services/incidents'
import { type Staff } from '../../services/connectedAccount'
import { categories } from '../../types/civic'
import { IncidentDate, PageControls, QueryContent, StatusBadge } from '../incidents/IncidentUi'
import { ActivityList, OrderBadge, OrderFacts, ResolutionPhoto } from '../incidents/OrderUi'
const repairStats = [['Assigned', ClipboardCheck], ['InProgress', Wrench], ['Completed', CheckCircle2], ['Cancelled', XCircle]] as const

export function Orders() {
  const { id: municipality } = useMunicipalScope()
  const [search, update] = useSearchParams()
  const review = useMatch(paths.orders + '/:id')
  const rawStatus = search.get('status') ?? ''
  const status = Object.hasOwn(orderStatuses, rawStatus) ? rawStatus as OrderStatus : undefined
  const rawOffset = Number(search.get('offset'))
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 && rawOffset <= 100000 ? rawOffset : 0
  const query = useApiQuery(`${municipality}:${status ?? ''}:${offset}`,
    (signal) => municipalIncidents.orders(municipality, offset, status, signal))

  const staff = useApiQuery(review ? '' : municipality, signal => municipalIncidents.staff(municipality, signal))
  const teams = useApiQuery(review ? '' : municipality, signal => municipalIncidents.crews(municipality, signal))
  const overview = useApiQuery(review ? '' : municipality, signal => municipalIncidents.overview(municipality, signal))
  if (review) return <Outlet />
  return <main className="admin-content muni-list muni-orders">
    <div className="admin-toolbar"><div><h2>Órdenes de trabajo</h2><p>Organiza las reparaciones y revisa su avance.</p></div>
      <div className="button-row">
        <Link className="btn secondary" to={paths.municipalRoutes}>Planificación de rutas</Link>
        <Link className="btn primary" to={paths.incidents}>Elegir un problema para asignar</Link>
      </div>
    </div>
    {overview.state.status === 'success' && <div className="muni-stats" aria-label="Resumen de reparaciones">
      {repairStats.map(([key, Icon]) => <Link className="card" key={key} to={paths.orders + '?status=' + key}
        aria-current={status === key ? 'page' : undefined}
        data-state={key === 'Completed' ? 'Resolved' : key}>
        <span><Icon aria-hidden="true" /></span><div><small>{orderStatuses[key]}</small>
          <strong>{overview.state.status === 'success' && countOf(overview.state.data.orders, key)}</strong></div>
      </Link>)}
    </div>}
      <div className="card muni-filters civic-filters">
        <label>Estado<select value={status ?? ''} onChange={(event) => update(event.target.value ? { status: event.target.value } : {})}>
          <option value="">Todos los estados</option>
          {Object.entries(orderStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
      </div>
    <section className="card incident-list-panel muni-table-card">
      <QueryContent query={query} loading="Cargando órdenes…">{(page) => <>
        <div className="muni-table-summary"><strong>{page.items.length} órdenes en esta página</strong><Button variant="secondary" onClick={query.retry}>Actualizar</Button></div>
        {page.items.length ? <div className="table-wrap"><table>
          <thead><tr><th scope="col">Problema / folio</th><th scope="col">Responsable / cuadrilla</th><th scope="col">Ubicación</th><th scope="col">Actualización</th><th scope="col">Estado</th><th scope="col">Avance</th><th scope="col">Acciones</th></tr></thead>
          <tbody>{page.items.map(item => <OrderRow key={item.id} item={item} municipality={municipality} search={search.toString()} staff={staff.state.status === 'success' ? staff.state.data : undefined} crewName={teams.state.status === 'success' ? teams.state.data.find(team => team.id === item.crewId)?.name : undefined} />)}</tbody>
        </table></div> : <div className="guided-next"><div><strong>No hay reparaciones con este filtro.</strong><p>Para crear una orden, revisa un problema reportado y asigna un trabajador.</p><Link className="btn primary" to={paths.incidents + '?status=InReview'}>Elegir problema en revisión</Link></div></div>}
        <PageControls offset={offset} next={page.nextOffset} move={(next) => update({
          ...(status ? { status } : {}), ...(next ? { offset: String(next) } : {}),
        })} />
      </>}</QueryContent>
    </section>
  </main>
}

function OrderRow({ item, municipality, search, staff, crewName }: { item: WorkOrder; municipality: string; search: string; staff?: Staff[]; crewName?: string }) {
  const query = useApiQuery(item.id, signal => municipalIncidents.order(municipality, item.id, signal))
  const data = query.state.status === 'success' ? query.state.data : undefined
  const member = staff?.find(row => row.userId === item.workerId)
  return <tr><td><div className="muni-incident-cell"><span><ClipboardCheck size={17} /></span><div><strong>{data?.incident.report?.title ?? (data ? categories[data.incident.categoryCode] : query.state.status === 'loading' ? 'Cargando problema…' : 'Detalle no disponible')}</strong><div className="folio-secondary">{data?.incident.report?.folio}</div>{query.state.status === 'error' && <button type="button" onClick={query.retry}>Reintentar detalle</button>}</div></div></td>
    <td>{item.crewId && <strong>{crewName ?? 'Cuadrilla'} · </strong>}{member ? `${member.name} ${member.surname}` : 'Nombre no disponible'}</td><td>{data ? addressLine(data.problem?.address ?? data.incident.report?.address) || 'Ubicación seleccionada en el mapa' : '—'}</td>
    <td><IncidentDate value={item.updatedAt} /></td><td><OrderBadge status={item.status} /></td><td><progress max={100} value={item.progress} aria-label="Avance de la reparación" /> {item.progress} %</td>
    <td><Link className="muni-action-link" to={{ pathname: paths.order(item.id), search }}>Ver orden <ChevronRight size={15} /></Link></td></tr>
}

export function OrderReview() {
  const { search } = useLocation()
  const { id: municipality } = useMunicipalScope()
  const { id = '' } = useParams()
  const key = municipality + '/' + id
  const query = useApiQuery(key, (signal) => municipalIncidents.order(municipality, id, signal))
  return <main className="admin-content muni-detail">
      <Link className="muni-action-link" to={{ pathname: paths.orders, search }}><ArrowLeft size={16} /> Volver a reparaciones</Link>
      <QueryContent query={query} loading="Cargando orden…">{({ order, incident, problem, latestObservation }) => <>
        <header className="muni-detail-title"><div><OrderBadge status={order.status} /> <small>{incident.report?.folio}</small>
          <h2>{incident.report?.title ?? categories[incident.categoryCode]}</h2><p>{addressLine(problem?.address ?? incident.report?.address) || 'Ubicación seleccionada en el mapa'}</p></div>
          <Link className="btn secondary" to={paths.review(incident.id)}>Ver incidente y fotografías</Link>
        </header>
        <div className="muni-detail-grid muni-order-detail-grid"><div>
          {problem?.description && <section className="card muni-panel muni-order-description">
            <h3>Información de la reparación</h3>
            <p>{problem.description}</p>
          </section>}
          <ResolutionPhoto order={order} load={signal => municipalIncidents.resolutionPhoto(municipality, id, signal)} />
          <section className="card muni-panel"><ActivityList scope={key + ':' + order.revision} load={(offset, signal) =>
            municipalIncidents.activity(municipality, id, offset, signal)} /></section>
        </div><aside><section className="card muni-panel muni-order-status"><h3>Estado de la reparación</h3>
          <OrderFacts order={order} />
          <progress max={100} value={order.progress} aria-label="Avance de la reparación" />
          <CurrentAssignee municipality={municipality} order={order} />
          {latestObservation && <p>{latestObservation}</p>}
          <p>Incidente: <StatusBadge status={incident.status} /></p>
          {(order.status === 'Assigned' || order.status === 'InProgress') && <Reassignment municipality={municipality} order={order} refresh={query.retry} />}
        </section></aside></div>
      </>}</QueryContent>
  </main>
}

function Reassignment({ municipality, order, refresh }: { municipality: string; order: WorkOrder; refresh: () => void }) {
  const targets = useApiQuery(municipality, async signal => {
    const [staff, crews] = await Promise.all([municipalIncidents.staff(municipality, signal), municipalIncidents.crews(municipality, signal)])
    const workers = staff.filter(member => member.role === 'worker' && !member.isSuspended)
    return { workers, crews: crews.filter(crew => crew.isActive && crew.memberIds.every(id => workers.some(worker => worker.userId === id))) }
  })
  const [target, setTarget] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    if (!target || !reason.trim() || busy || !window.confirm('¿Cambiar el personal encargado de esta reparación? Se conservará el avance y el historial.')) return
    setBusy(true); setError('')
    try { await municipalIncidents.reassign(municipality, order.id, { revision: order.revision, observation: reason.trim(),
      ...(target.startsWith('crew:') ? { crewId: target.slice(5) } : { workerId: target }) }); refresh(); setTarget(''); setReason('') }
    catch (failure) { setError(errorText(failure)) } finally { setBusy(false) }
  }
  const selectedWorker = targets.state.status === 'success'
    ? targets.state.data.workers.find(worker => worker.userId === target) : undefined
  return <details className="muni-reassignment"><summary>Cambiar responsable</summary>
    <p>Selecciona el nuevo equipo o trabajador e indica el motivo. El avance anterior no se borra.</p>
    <QueryContent query={targets} loading="Cargando personal…">{({ workers, crews }) => <label>Nuevo responsable<select value={target} onChange={event => setTarget(event.target.value)}>
      <option value="">Elige una opción</option>{crews.map(crew => <option key={crew.id} value={'crew:' + crew.id}>{crew.name} (cuadrilla)</option>)}
      {workers.map(worker => <option key={worker.userId} value={worker.userId}>{worker.name} {worker.surname}</option>)}
    </select></label>}</QueryContent>
    {selectedWorker && <small className="muni-selected-contact">{selectedWorker.email}</small>}
    <label>Motivo del cambio<textarea value={reason} maxLength={1000} onChange={event => setReason(event.target.value)} /></label>
    <Button disabled={busy || !target || !reason.trim()} onClick={() => void save()}>Confirmar reasignación</Button>
    <ErrorMessage error={error}/>
  </details>
}

function CurrentAssignee({ municipality, order }: { municipality: string; order: WorkOrder }) {
  const query = useApiQuery(`${municipality}:${order.workerId}:${order.crewId ?? ''}`, async signal => {
    const [staff, crews] = await Promise.all([
      municipalIncidents.staff(municipality, signal),
      municipalIncidents.crews(municipality, signal),
    ])
    return {
      worker: staff.find(member => member.userId === order.workerId),
      crew: order.crewId ? crews.find(team => team.id === order.crewId) : undefined,
    }
  })
  return <QueryContent query={query} loading="Consultando responsable actual…">{({ worker, crew }) =>
    <div className="muni-current-assignee">
      <strong>Responsable actual</strong>
      <p>{crew ? `${crew.name} (cuadrilla)` : worker ? `${worker.name} ${worker.surname}` : 'Responsable no disponible'}</p>
      {worker?.email && <small className="muni-selected-contact">{worker.email}</small>}
    </div>
  }</QueryContent>
}
