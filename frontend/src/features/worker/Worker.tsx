import { useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, ClipboardCheck, Wrench } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useNetworkHint } from '../../app/pwa'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { ApiError, useAccount } from '../../services/connectedAccount'
import { addressLine, workerIncidents, type OrderDetails, type OrderStatus, type WorkOrder, type WorkUpdate } from '../../services/incidents'
import { routing } from '../../services/routing'
import { enqueueWork, projectedOrder, type WorkEdit } from '../../services/workerOfflineStore'
import { ScopeSelect } from '../../layouts/PortalLayouts'
import { categories } from '../../types/civic'
import { IncidentDate, PageControls, EvidenceList, QueryContent, StatusBadge } from '../incidents/IncidentUi'
import { ActivityList, OrderBadge, OrderFacts } from '../incidents/OrderUi'
import { WorkCopyTools } from './WorkerChanges'
import { useLocalWorker, useWorkerCopy, useWorkPath } from './WorkerOfflineAccess'

const metrics = [
  [ClipboardCheck, 'Pendientes', 'Assigned'],
  [Wrench, 'En atención', 'InProgress'],
  [CheckCircle2, 'Completados', 'Completed'],
] as const

async function countOrders(municipality: string, status: OrderStatus, signal: AbortSignal) {
  let total = 0
  let offset: number | null = 0
  while (offset !== null) {
    const page = await workerIncidents.list(municipality, status === 'Completed', offset, signal, status, 100)
    total += page.items.length
    offset = page.nextOffset
  }
  return total
}

export function WorkerHome({ history = false }: { history?: boolean }) {
  const localOwner = useLocalWorker()
  return localOwner ? <LocalWorkerHome owner={localOwner} history={history} /> : <LiveWorkerHome history={history} />
}

function LiveWorkerHome({ history }: { history: boolean }) {
  const user = useAccount()
  const { id: municipality } = useMunicipalScope()
  const [offset, setOffset] = useState(0)
  const key = user?.id + '/' + municipality + '/' + history
  const query = useApiQuery(key + ':' + offset, (signal) => workerIncidents.list(municipality, history, offset, signal))
  const counts = useApiQuery(key, (signal) => Promise.all(metrics.map(([, , status]) => countOrders(municipality, status, signal))))
  const online = useNetworkHint()
  const next = useApiQuery(history ? '' : key, async (signal) => {
    const list = await routing.list(municipality, 0, true, signal)
    const latest = list.items[0]
    if (!latest) return null
    const route = await routing.detail(municipality, latest.id, true, signal)
    const open = new Set(route.currentOrders.filter((order) => order.status === 'Assigned' || order.status === 'InProgress')
      .map((order) => order.orderId))
    return route.preview?.stops.find((stop) => open.has(stop.orderId)) ?? null
  })

  return <main>
    <div className="worker-greeting">
      <small>CUADRILLAS</small>
      <h1>{history ? 'Historial de trabajos' : `Hola, ${user?.name ?? ''}`}</h1>
      <ScopeSelect />
    </div>
    {!history && <section className="civic-brief card">
      <h2>Tu jornada</h2><p role="status">{online ? 'En línea' : 'Sin conexión'}</p>
      {next.state.status === 'success' && (next.state.data
        ? <Link to={paths.job(next.state.data.orderId)}>Ver trabajo de la próxima parada · {next.state.data.sequence}</Link>
        : <p>No hay una próxima parada publicada.</p>)}
      <div><Link className="btn primary" to={paths.workerRoutes}>Abrir mi ruta</Link></div>
    </section>}
    <QueryContent query={counts} loading="Cargando resumen de trabajos…">
      {(values) => <div className="worker-summary">
        {metrics.map(([Icon, label], index) => <div key={label}>
          <span><Icon aria-hidden="true" /></span><b>{values[index]}</b><small>{label}</small>
        </div>)}
      </div>}
    </QueryContent>

    <section className="card incident-list-panel">
      <QueryContent query={query} loading="Cargando trabajos…">{(page) => <>
        {page.items.length ? <div className="civic-work-grid">{page.items.map((order) =>
          <WorkCard key={order.id} municipality={municipality} order={order} history={history} />
        )}</div> : <Empty>{history ? 'Todavía no tienes trabajos finalizados o cancelados.' :
          'No tienes trabajos asignados. Cuando el municipio te asigne uno, aparecerá aquí.'}</Empty>}
        <PageControls offset={offset} next={page.nextOffset} move={setOffset} />
      </>}</QueryContent>
    </section>
    {!history && <details className="card civic-brief"><summary>Trabajo sin conexión</summary><WorkCopyTools /></details>}
  </main>
}

function LocalWorkerHome({ owner, history }: { owner: string; history: boolean }) {
  const workPath = useWorkPath()
  const { id: municipality, label } = useMunicipalScope()
  const snapshot = useWorkerCopy(owner, municipality)
  const orders = snapshot?.data?.orders.filter(({ order }) => (order.status === 'Completed' || order.status === 'Cancelled') === history)
  return <main>
    <div className="worker-greeting"><h1>{history ? 'Historial disponible' : 'Mis trabajos descargados'}</h1><p>{label}</p></div>
    <WorkCopyTools />
    <section className="card worker-copy">
      <ErrorMessage error={snapshot?.error || ''} />
      {!snapshot && <Empty>Abriendo trabajos descargados…</Empty>}
      {snapshot?.data && (orders?.length ? <ul className="worker-offline-list">{orders.map(({ order, incident }) => <li key={order.id}>
        <strong>{categories[incident.categoryCode]}</strong>
        <p><OrderBadge status={order.status} /> · {order.progress} % · <IncidentDate value={order.updatedAt} /></p>
        <Link to={workPath(paths.job(order.id))}>Ver trabajo {order.id.slice(0, 8)}</Link>
      </li>)}</ul> : <Empty>{history ? 'La descarga incluye los trabajos activos y las órdenes con cambios guardados.'
        : 'No hay trabajos activos en esta copia local.'}</Empty>)}
    </section>
  </main>
}

export function WorkerOrder() {
  const localOwner = useLocalWorker()
  return localOwner ? <LocalWorkerOrder owner={localOwner} /> : <LiveWorkerOrder />
}

function LiveWorkerOrder() {
  const { id: municipality } = useMunicipalScope()
  const user = useAccount()
  const snapshot = useWorkerCopy(user?.id || '', municipality)
  const { id = '' } = useParams()
  const { state } = useLocation()
  const fromHistory = (state as { fromHistory?: boolean } | null)?.fromHistory === true
  const key = municipality + '/' + id
  const query = useApiQuery(key, (signal) => workerIncidents.order(municipality, id, signal))
  return <main className="worker-order">
    <div className="button-row">
      <Link to={fromHistory ? paths.history : paths.worker}>{fromHistory ? 'Volver al historial' : 'Volver a mis trabajos'}</Link>
    </div>
    <h1>Detalle del trabajo</h1>
    <QueryContent query={query} loading="Cargando orden…">{(details) => <>
      <section className="card profile-form">
        <WorkDetails details={details} />
        {details.order.status === 'Completed' && details.incident.status === 'InProgress' && <p>En espera de revisión municipal.</p>}
        {snapshot?.data?.queue.some((item) => item.orderId === id && item.status !== 'synced')
          ? <p>Esta orden tiene cambios locales. <Link to={paths.workerChanges}>Revisar cambios pendientes</Link></p>
          : snapshot && <WorkerActions key={details.order.revision} municipality={municipality} order={details.order} refresh={query.retry} />}
      </section>
      <div className="card profile-form">
        <ActivityList scope={key + ':' + details.order.revision} load={(offset, signal) =>
          workerIncidents.activity(municipality, id, offset, signal)} />
      </div>
      <WorkerPhotos key={key} municipality={municipality} id={id} />
    </>}</QueryContent>
  </main>
}

function WorkDetails({ details: { incident, order, problem, latestObservation } }: { details: OrderDetails }) {
  const address = problem?.address
  const addressText = address && [[address.street, address.exteriorNumber].filter(Boolean).join(' '),
    address.neighborhood, address.postalCode, address.municipality, address.state].filter(Boolean).join(', ')
  return <>
    <h2>{categories[incident.categoryCode]}</h2>
    {problem?.description && <p>{problem.description}</p>}
    {addressText && <p>{addressText}</p>}
    {address?.reference && <p>Referencia: {address.reference}</p>}
    <p>Ubicación: {incident.latitude}, {incident.longitude}</p>
    <OrderFacts order={order} />
    <p>Última actualización <IncidentDate value={order.updatedAt} /> · Revisión {order.revision}</p>
    {latestObservation && <p>Última observación: {latestObservation}</p>}
    <p>Estado del incidente: <StatusBadge status={incident.status} /></p>
  </>
}

function LocalWorkerOrder({ owner }: { owner: string }) {
  const workPath = useWorkPath()
  const { id: municipality } = useMunicipalScope()
  const { id = '' } = useParams()
  const snapshot = useWorkerCopy(owner, municipality)
  const details = snapshot?.data?.orders.find(({ order }) => order.id === id)
  const pending = snapshot?.data?.queue.filter((item) => item.orderId === id && item.status !== 'synced') ?? []
  const projected = details && projectedOrder(details.order, pending)
  return <main className="worker-order">
    <Link to={workPath(paths.worker)}>Volver a mis trabajos</Link>
    <h1>Detalle del trabajo</h1>
    <p role="status">Mostrando la última copia guardada.</p>
    <ErrorMessage error={snapshot?.error || ''} />
    {!snapshot && <Empty>Abriendo orden descargada…</Empty>}
    {snapshot?.data && !details && <Empty>Esta orden no está disponible sin conexión.</Empty>}
    {details && projected && <section className="card profile-form">
      <WorkDetails details={details} />
      {pending.length > 0 && <div className="worker-copy">
        <p role="status">Cambio guardado en este dispositivo. Pendiente de sincronización.</p>
        {projected.blocked ? <p>Revisa los cambios pendientes antes de preparar otra actividad para esta orden.</p>
          : <p>Cambio preparado: <OrderBadge status={projected.order.status} /> · {projected.order.progress} %</p>}
        <Link to={workPath(paths.workerChanges)}>Cambios pendientes</Link>
      </div>}
      {!projected.blocked && <WorkerActions key={projected.order.revision} municipality={municipality} order={projected.order}
        refresh={() => {}} save={(edit) => enqueueWork({ owner, municipality }, projected.order, edit)} />}
    </section>}
  </main>
}

function WorkerActions({ municipality, order, refresh, save }: {
  municipality: string; order: WorkOrder; refresh: () => void; save?: (edit: WorkEdit) => Promise<void>
}) {
  const [observation, setObservation] = useState('')
  const [progress, setProgress] = useState(String(order.progress))
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const inFlight = useRef(false)
  const changed = failure instanceof ApiError && failure.status === 409
  if (order.status !== 'Assigned' && order.status !== 'InProgress') return null
  const working = order.status === 'InProgress'

  async function update(action: WorkUpdate['action']) {
    if (inFlight.current || changed) return
    const input = { revision: order.revision, observation: observation.trim() }
    const percentage = Number(progress)
    if (action === 'progress' && (!progress || !Number.isInteger(percentage) || percentage < order.progress || percentage > 99)) {
      setFailure(new Error('Introduce un avance entre el registrado y 99 %.'))
      return
    }
    if (action === 'complete' && !window.confirm(save ? '¿Guardar la finalización para sincronizarla más tarde?'
      : '¿Finalizar el trabajo y dejarlo listo para revisión municipal?')) return
    inFlight.current = true
    setBusy(true)
    setFailure(undefined)
    try {
      if (save) await save({ action, observation: input.observation, progress: action === 'progress' ? percentage : undefined })
      else await workerIncidents.update(municipality, order.id, action === 'progress'
        ? { ...input, action, progress: percentage } : { ...input, action })
      refresh()
    } catch (error) {
      setFailure(error instanceof DOMException && error.name === 'QuotaExceededError'
        ? new Error('No hay espacio suficiente para guardar el cambio. La observación sigue en el formulario.') : error)
    }
    finally { inFlight.current = false; setBusy(false) }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void update(working ? 'progress' : 'start')
  }

  return <form className="incident-workflow-controls" onSubmit={submit} aria-busy={busy}>
    <h3>{working ? 'Registrar avance' : 'Iniciar atención'}</h3>
    {working && <label>Avance (%)
      <input required type="number" min={order.progress} max={99} step={1} value={progress}
        onChange={(event) => setProgress(event.target.value)} />
    </label>}
    <label>Observación<textarea value={observation} maxLength={1000} onChange={(event) => setObservation(event.target.value)} /></label>
    <div className="button-row">
      <Button type="submit" disabled={busy || changed}>{save ? working ? 'Guardar avance local' : 'Preparar inicio'
        : working ? 'Guardar avance' : 'Iniciar trabajo'}</Button>
      {working && <Button variant="secondary" disabled={busy || changed} onClick={() => void update('complete')}>
        {save ? 'Preparar finalización' : 'Finalizar trabajo'}
      </Button>}
    </div>
    {busy && <p role="status">Guardando cambios…</p>}
    <ErrorMessage error={failure ? errorText(failure) : ''} />
    {changed && <Button variant="secondary" onClick={refresh}>Cargar revisión vigente</Button>}
  </form>
}

function WorkerPhotos({ municipality, id }: { municipality: string; id: string }) {
  const [offset, setOffset] = useState(0)
  const query = useApiQuery(id + ':' + offset, (signal) => workerIncidents.evidence(municipality, id, offset, signal))
  return <section className="card profile-form">
    <h2>Evidencias ciudadanas</h2>
    <QueryContent query={query} loading="Cargando evidencias asociadas…">{(page) => <>
      <EvidenceList items={page.items} download={(evidence, signal) => workerIncidents.photo(municipality, id, evidence, signal)} />
      <PageControls offset={offset} next={page.nextOffset} move={setOffset} />
    </>}</QueryContent>
  </section>
}

function WorkCard({ municipality, order, history }: { municipality: string; order: WorkOrder; history: boolean }) {
  const detail = useApiQuery(order.id, (signal) => workerIncidents.order(municipality, order.id, signal))
  const info = detail.state.status === 'success' ? detail.state.data : undefined
  const title = info?.incident.report?.title ?? (info ? categories[info.incident.categoryCode] : 'Orden de trabajo')
  return <article className="card civic-brief">
    <OrderBadge status={order.status} /><h3>{title}</h3>
    {info && <p>{addressLine(info.problem?.address) || 'Ubicación en el detalle del trabajo'}</p>}
    <p><IncidentDate value={order.assignedAt} /> · {order.progress} % de avance</p>
    <Link className="btn secondary" to={paths.job(order.id)} state={{ fromHistory: history }}>Ver detalles</Link>
  </article>
}
