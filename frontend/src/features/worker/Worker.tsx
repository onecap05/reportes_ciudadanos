import { useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardCheck, Clock3, MapPin, Navigation, Users, Wifi, Wrench } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useNetworkHint } from '../../app/pwa'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { ApiError, useAccount } from '../../services/connectedAccount'
import { addressLine, workerIncidents, type OrderDetails, type OrderStatus, type WorkOrder, type WorkUpdate } from '../../services/incidents'
import { navigationUrl, routing } from '../../services/routing'
import { enqueueWork, projectedOrder, type WorkEdit } from '../../services/workerOfflineStore'
import { CivicMap } from '../geospatial/Map'
import { useMediaUrl } from '../incidents/EvidenceCapture'
import type { GeoPosition } from '../../services/geospatial'
import { categories } from '../../types/civic'
import { IncidentDate, PageControls, EvidenceList, QueryContent, StatusBadge } from '../incidents/IncidentUi'
import { ActivityList, OrderBadge, OrderFacts, ResolutionPhoto } from '../incidents/OrderUi'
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
  const teams = useApiQuery(history ? '' : municipality, signal => workerIncidents.crews(municipality, signal))
  const next = useApiQuery(history ? '' : key, async (signal) => {
    const list = await routing.list(municipality, 0, true, signal)
    const latest = list.items[0]
    if (!latest) return null
    const route = await routing.detail(municipality, latest.id, true, signal)
    const open = new Set(route.currentOrders.filter((order) => order.status === 'Assigned' || order.status === 'InProgress')
      .map((order) => order.orderId))
    return route.preview?.stops.find((stop) => open.has(stop.orderId)) ?? null
  })

  const nextStop = next.state.status === 'success' ? next.state.data : undefined
  const first = query.state.status === 'success' ? query.state.data.items[0] : undefined
  const featuredId = nextStop?.orderId ?? first?.id
  const featured = useApiQuery(!history && featuredId ? municipality + '/' + featuredId : '', signal =>
    workerIncidents.order(municipality, featuredId!, signal))
  const featuredDetails = featured.state.status === 'success' ? featured.state.data : undefined
  return <main className="worker-page">
    {!history && <section className="worker-welcome">
      <div>
        <p className="worker-eyebrow"><Wifi size={14} aria-hidden="true" /> {online ? 'En línea' : 'Sin conexión'}</p>
        <h1>{user?.name ? `Hola, ${user.name}` : 'Mis trabajos'}</h1>
        <div className="worker-crew-inline"><Users size={19} aria-hidden="true" /><div>
          <strong>Cuadrilla asignada</strong>
          <QueryContent query={teams} loading="Consultando tu equipo…">{rows => rows.length
            ? rows.map(team => <p key={team.id}>{team.name} · {team.memberCount} integrantes{team.leaderId === user?.id ? ' · Eres responsable' : ''}</p>)
            : <p>Sin cuadrilla asignada. Puedes atender órdenes individuales.</p>}</QueryContent>
        </div></div>
        <Link className="worker-welcome-link" to={paths.workerRoutes}>Consultar recorrido</Link>
      </div>
      <div className="worker-next-work">
        <small>{nextStop ? 'PRÓXIMO TRABAJO' : 'TRABAJOS ASIGNADOS'}</small>
        <strong>{featuredDetails?.incident.report?.title ?? (nextStop ? `Parada ${nextStop.sequence}` : featuredId ? 'Orden de trabajo' : 'Consulta tu itinerario')}</strong>
        {featuredDetails && <p>{featuredDetails.incident.report?.folio && <>{featuredDetails.incident.report.folio} · </>}{featuredDetails.order.progress} % de avance</p>}
        {featuredId && <Link className="btn primary" to={paths.job(featuredId)}>{nextStop ? 'Abrir próximo trabajo' : 'Abrir primer trabajo'} <ArrowRight size={16} /></Link>}
      </div>
    </section>}
    <QueryContent query={counts} loading="Cargando resumen de trabajos…">
      {(values) => history ? <section className="worker-history-hero">
        <CheckCircle2 aria-hidden="true" /><div><small>HISTORIAL</small><h1>{values[2]} trabajos finalizados</h1></div>
      </section> : <div className="worker-kpis">
        {metrics.map(([Icon, label], index) => <article key={label}>
          <span><Icon aria-hidden="true" /></span><div><small>{label}</small><b>{values[index]}</b></div>
        </article>)}
        {nextStop && <article><span><Navigation aria-hidden="true" /></span><div><small>Próxima parada</small><b>{nextStop.sequence}</b></div></article>}
      </div>}
    </QueryContent>

    <section className="worker-orders">
      <h2>{history ? 'Historial de trabajos' : 'Órdenes asignadas'}</h2>
      <QueryContent query={query} loading="Cargando trabajos…">{(page) => <>
        {page.items.length ? <div className="worker-job-list">{page.items.map((order, index) =>
          <WorkCard key={order.id} municipality={municipality} order={order} history={history} position={offset + index + 1} />
        )}</div> : <Empty>{history ? 'Todavía no tienes trabajos finalizados o cancelados.' :
          'No tienes trabajos asignados. Cuando el municipio te asigne uno, aparecerá aquí.'}</Empty>}
        <PageControls offset={offset} next={page.nextOffset} move={setOffset} />
      </>}</QueryContent>
    </section>
    {!history && <WorkCopyTools />}
  </main>
}

function LocalWorkerHome({ owner, history }: { owner: string; history: boolean }) {
  const workPath = useWorkPath()
  const { id: municipality, label } = useMunicipalScope()
  const snapshot = useWorkerCopy(owner, municipality)
  const orders = snapshot?.data?.orders.filter(({ order }) => (order.status === 'Completed' || order.status === 'Cancelled') === history)
  return <main className="worker-page">
    <div className="worker-history-hero"><ClipboardCheck aria-hidden="true" /><div><h1>{history ? 'Historial disponible' : 'Mis trabajos descargados'}</h1><p>{label}</p></div></div>
    <WorkCopyTools />
    <section className="card worker-copy">
      <ErrorMessage error={snapshot?.error || ''} />
      {!snapshot && <Empty>Abriendo trabajos descargados…</Empty>}
      {snapshot?.data && (orders?.length ? <ul className="worker-offline-list">{orders.map(({ order, incident }) => {
        const pending = snapshot.data?.queue.filter(item => item.orderId === order.id && item.status !== 'synced') ?? []
        return <li key={order.id}>
          <strong>{incident.report?.title ?? categories[incident.categoryCode]}</strong>
          <p>Último estado confirmado: <OrderBadge status={order.status} /> · {order.progress} % · <IncidentDate value={order.updatedAt} /></p>
          {pending.length > 0 && <p role="status">{pending.length} cambios pendientes de envío{pending.some(item => item.photo) ? ' · foto guardada aquí' : ''}.</p>}
          <Link className="btn secondary" to={workPath(paths.job(order.id))}>Abrir trabajo descargado</Link>
        </li>
      })}</ul> : <Empty>{history ? 'La descarga incluye los trabajos activos y las órdenes con cambios guardados.'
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
  const fromNotice = (state as { fromNotice?: boolean } | null)?.fromNotice === true
  const key = municipality + '/' + id
  const query = useApiQuery(key, (signal) => workerIncidents.order(municipality, id, signal))
  return <main className="worker-page worker-order">
    <div className="button-row">
      <Link className="worker-back" to={fromNotice ? paths.workerNotes : fromHistory ? paths.history : paths.worker}><ArrowLeft size={17} /> {fromNotice ? 'Volver a notificaciones' : fromHistory ? 'Volver al historial' : 'Volver a mis trabajos'}</Link>
    </div>
    <QueryContent query={query} loading="Cargando orden…">{(details) => <>
      <header className="worker-order-title">
        <div><OrderBadge status={details.order.status} /> <small>{details.incident.report?.folio}</small>
          <h1>{details.incident.report?.title ?? categories[details.incident.categoryCode]}</h1>
          <p><MapPin size={16} /> {addressLine(details.problem?.address ?? details.incident.report?.address) || 'Ubicación seleccionada en el mapa'}</p>
        </div>
        {navigationUrl(details.incident) && <a className="btn secondary" href={navigationUrl(details.incident)} target="_blank" rel="noopener noreferrer"><Navigation size={17} /> Cómo llegar</a>}
      </header>
      <div className="worker-order-layout">
        <div>
          <WorkerPhotos key={key} municipality={municipality} id={id} details={details} />
          <section className="card profile-form">
            {details.order.status === 'Completed' && details.incident.status === 'InProgress' && <p>En espera de revisión municipal.</p>}
            {snapshot?.data?.queue.some((item) => item.orderId === id && item.status !== 'synced')
              ? <p>Esta orden tiene cambios locales. <Link to={paths.workerChanges}>Revisar cambios pendientes</Link></p>
              : snapshot && <WorkerActions key={details.order.revision} municipality={municipality} order={details.order} refresh={query.retry} />}
            <ResolutionPhoto order={details.order} load={signal => workerIncidents.resolutionPhoto(municipality, id, signal)} />
          </section>
        </div>
        <aside>
          <WorkerOrderLocation details={details} />
          {details.order.crewId && <OrderCrew municipality={municipality} crewId={details.order.crewId} />}
          <div className="card profile-form worker-activity">
            <ActivityList scope={key + ':' + details.order.revision} load={(offset, signal) =>
              workerIncidents.activity(municipality, id, offset, signal)} />
          </div>
        </aside>
      </div>
    </>}</QueryContent>
  </main>
}

function OrderCrew({ municipality, crewId }: { municipality: string; crewId: string }) {
  const crews = useApiQuery(municipality, signal => workerIncidents.crews(municipality, signal))
  return <section className="card profile-form"><h2>Cuadrilla responsable</h2>
    <QueryContent query={crews} loading="Consultando cuadrilla…">{items => {
      const crew = items.find(item => item.id === crewId)
      return crew ? <p><strong>{crew.name}</strong> · {crew.memberCount} integrantes</p> : <p>Información de la cuadrilla no disponible.</p>
    }}</QueryContent>
  </section>
}

function WorkerOrderLocation({ details: { incident, problem } }: { details: OrderDetails }) {
  const point: GeoPosition = [incident.longitude, incident.latitude]
  return <section className="card profile-form worker-order-map">
    <h2>Ubicación</h2>
    <p>{addressLine(problem?.address ?? incident.report?.address) || 'Ubicación seleccionada en el mapa'}</p>
    <CivicMap selected={point} focus={{ center: point, zoom: 16 }} label="Ubicación de la orden de trabajo" />
    {problem?.address?.reference && <p>Referencia: {problem.address.reference}</p>}
  </section>
}

function WorkDetails({ details: { incident, order, problem, latestObservation }, compact = false }: { details: OrderDetails; compact?: boolean }) {
  const address = problem?.address
  const addressText = address && [[address.street, address.exteriorNumber].filter(Boolean).join(' '),
    address.neighborhood, address.postalCode, address.municipality, address.state].filter(Boolean).join(', ')
  return <>
    <h2>{compact ? 'Información del incidente' : incident.report?.title ?? categories[incident.categoryCode]}</h2>
    <p className="folio-secondary">{incident.report?.folio && <>{incident.report.folio} · </>}{categories[incident.categoryCode]}</p>
    {problem?.description && <p>{problem.description}</p>}
    {addressText && <p>{addressText}</p>}
    {address?.reference && <p>Referencia: {address.reference}</p>}
    {!addressText && <p>Ubicación seleccionada en el mapa</p>}
    {!compact && navigationUrl(incident) && <a className="btn secondary" href={navigationUrl(incident)} target="_blank" rel="noopener noreferrer">Cómo llegar</a>}
    <OrderFacts order={order} />
    <p>Última actualización <IncidentDate value={order.updatedAt} /></p>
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
  return <main className="worker-page worker-order">
    <Link to={workPath(paths.worker)}>Volver a mis trabajos</Link>
    <h1>Detalle del trabajo</h1>
    <div className="guided-next" role="status"><div><strong>Estás trabajando en una copia local</strong><p>Guarda tus avances y la foto aquí. El municipio no los recibirá hasta que los envíes desde Cambios pendientes.</p><Link to={workPath(paths.workerChanges)}>Revisar cambios y fotos pendientes</Link></div></div>
    <ErrorMessage error={snapshot?.error || ''} />
    {!snapshot && <Empty>Abriendo orden descargada…</Empty>}
    {snapshot?.data && !details && <Empty>Esta orden no está disponible sin conexión.</Empty>}
    {details && projected && <section className="card profile-form">
      <WorkDetails details={details} />
      {pending.length > 0 && <div className="worker-copy">
        <p role="status">{pending.length} {pending.length === 1 ? 'cambio guardado' : 'cambios guardados'} en este dispositivo. {pending.some(item => item.photo) ? 'La foto también está guardada. ' : ''}Todavía no se han confirmado en el servidor.</p>
        {projected.blocked ? <p>Revisa los cambios pendientes antes de preparar otra actividad para esta orden.</p>
          : <p>{projected.order.status === 'Completed' ? 'Finalización preparada, aún sin confirmar por el servidor.' : <>Cambio preparado: <OrderBadge status={projected.order.status} /> · {projected.order.progress} %</>}</p>}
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
  const [photo, setPhoto] = useState<File>()
  const hasPhoto = Boolean(order.resolutionPhotoId && order.resolutionPhotoRevision === order.revision)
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
    if (action === 'complete' && !photo && !hasPhoto) { setFailure(new Error('Adjunta una foto del trabajo terminado.')); return }
    if (action === 'complete' && !window.confirm(save ? '¿Guardar la finalización para sincronizarla más tarde?'
      : '¿Finalizar el trabajo y dejarlo listo para revisión municipal?')) return
    inFlight.current = true
    setBusy(true)
    setFailure(undefined)
    try {
      if (save) await save({ action, observation: input.observation, progress: action === 'progress' ? percentage : undefined, photo: action === 'complete' ? photo : undefined })
      else {
        if (action === 'complete' && photo) await workerIncidents.uploadResolution(municipality, order.id, order.revision, photo)
        await workerIncidents.update(municipality, order.id, action === 'progress'
          ? { ...input, action, progress: percentage } : { ...input, action })
      }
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
    {working && <div className="worker-progress-editor"><label>Avance (%)
      <input required type="number" min={order.progress} max={99} step={1} value={progress}
        onChange={(event) => setProgress(event.target.value)} />
    </label><input type="range" aria-label="Ajustar porcentaje de avance" min={order.progress} max={99}
      value={Math.max(order.progress, Math.min(99, Number(progress) || order.progress))}
      onChange={event => setProgress(event.target.value)} /></div>}
    <label>Observación<textarea value={observation} maxLength={1000} onChange={(event) => setObservation(event.target.value)} /></label>
    {working && <div className="guided-next"><div><strong>¿Terminaste la reparación?</strong><p>Adjunta una foto que muestre el resultado. {save ? 'Se guardará en este dispositivo hasta que puedas sincronizar.' : 'El municipio podrá comprobarla antes de resolver el incidente.'}</p>
      {!hasPhoto && <label>Foto del trabajo terminado<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={event => {
        const file = event.target.files?.[0]
        if (file && (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024 || file.size === 0)) { setFailure(new Error('Selecciona una foto JPEG, PNG o WebP de hasta 10 MB.')); setPhoto(undefined); return }
        setPhoto(file); setFailure(undefined)
      }}/></label>}{hasPhoto && <p>Ya existe una foto confirmada para esta revisión.</p>}{photo && <p>Foto seleccionada: {photo.name}</p>}</div></div>}
    <div className="button-row">
      <Button type="submit" disabled={busy || changed}>{save ? working ? 'Guardar avance en este dispositivo' : 'Guardar inicio en este dispositivo'
        : working ? 'Guardar avance' : 'Iniciar trabajo'}</Button>
      {working && <Button variant="secondary" disabled={busy || changed || (!photo && !hasPhoto)} onClick={() => void update('complete')}>
        {save ? 'Guardar foto y finalización para enviar' : 'Finalizar trabajo'}
      </Button>}
    </div>
    {busy && <p role="status">Guardando cambios…</p>}
    <ErrorMessage error={failure ? errorText(failure) : ''} />
    {changed && <Button variant="secondary" onClick={refresh}>Cargar revisión vigente</Button>}
  </form>
}

function WorkerPhotos({ municipality, id, details }: { municipality: string; id: string; details: OrderDetails }) {
  const [offset, setOffset] = useState(0)
  const query = useApiQuery(id + ':' + offset, (signal) => workerIncidents.evidence(municipality, id, offset, signal))
  return <section className="card worker-order-overview">
    <div className="profile-form worker-evidence-panel">
    <h2>Evidencias ciudadanas</h2>
    <QueryContent query={query} loading="Cargando evidencias asociadas…">{(page) => <>
      <EvidenceList items={page.items} download={(evidence, signal) => workerIncidents.photo(municipality, id, evidence, signal)} />
      <PageControls offset={offset} next={page.nextOffset} move={setOffset} />
    </>}</QueryContent>
    </div>
    <div className="profile-form"><WorkDetails details={details} compact /></div>
  </section>
}

function WorkCard({ municipality, order, history, position }: { municipality: string; order: WorkOrder; history: boolean; position: number }) {
  const detail = useApiQuery(municipality + '/' + order.id, (signal) => workerIncidents.order(municipality, order.id, signal))
  const info = detail.state.status === 'success' ? detail.state.data : undefined
  const title = info?.incident.report?.title ?? (info ? categories[info.incident.categoryCode] : 'Orden de trabajo')
  const active = order.status === 'InProgress'
  const repair = useApiQuery(history && order.resolutionPhotoId ? municipality + '/' + order.id + '/' + order.resolutionPhotoId : '',
    signal => workerIncidents.resolutionPhoto(municipality, order.id, signal))
  const thumbnail = useMediaUrl(repair.state.status === 'success' ? repair.state.data : undefined)
  return <article className={`card worker-job${active ? ' current' : ''}${thumbnail ? ' has-history-photo' : ''}`}>
    {thumbnail ? <img className="worker-history-photo" src={thumbnail} alt="Fotografía de la reparación" /> :
      <span className="worker-job-index" aria-hidden="true">{history ? <CheckCircle2 size={17} /> : position}</span>}
    <div className="worker-job-info">
      <header><OrderBadge status={order.status} /><small>{info?.incident.report?.folio}</small></header>
      <h3>{title}</h3>
      <div className="worker-job-meta">
        {info && <p><MapPin size={15} /> {addressLine(info.problem?.address ?? info.incident.report?.address) || 'Ubicación seleccionada en el mapa'}</p>}
        <p><Clock3 size={15} /> <IncidentDate value={order.finishedAt ?? order.assignedAt} /></p>
      </div>
    </div>
    <div className="worker-job-progress">
      <div><span>Avance</span><strong>{order.progress} %</strong></div>
      <progress max={100} value={order.progress} aria-label="Avance del trabajo" />
      <Link className={`btn ${active ? 'primary' : 'secondary'}`} to={paths.job(order.id)} state={{ fromHistory: history }}>
        {history ? 'Ver detalle' : active ? 'Continuar trabajo' : 'Abrir trabajo'} <ArrowRight size={15} />
      </Link>
    </div>
  </article>
}
