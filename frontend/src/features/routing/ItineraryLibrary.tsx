import { useEffect, useRef, useState } from 'react'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import type { Point } from '../../services/incidents'
import { routing, type Itinerary, type ItineraryDetail } from '../../services/routing'
import { IncidentDate, PageControls, QueryContent } from '../incidents/IncidentUi'
import { openOrder, RouteSummary, VisitDetails, WorkerRouteMetrics, WorkRouteMap } from './RoutePresentation'

const states = { Draft: 'Borrador', Published: 'Publicado', Cancelled: 'Cancelado' }

export function ItineraryLibrary({ municipality, worker = false, selected, choose, updated = 0, names, reuseStart }: {
  municipality: string; worker?: boolean; selected?: string; choose: (id?: string) => void
  updated?: number; names?: Map<string, string>; reuseStart?: (point: Point) => void
}) {
  const [offset, setOffset] = useState(0)
  const list = useApiQuery(`${municipality}:${offset}:${updated}`, (signal) => routing.list(municipality, offset, worker, signal))
  const currentId = selected ?? (worker && list.state.status === 'success' ? list.state.data.items[0]?.id : undefined)
  const detail = useApiQuery(currentId ? `${municipality}:${currentId}:${updated}` : '', (signal) =>
    routing.detail(municipality, currentId!, worker, signal))
  const refreshRef = useRef(() => {})
  refreshRef.current = () => { list.retry(); if (currentId) detail.retry() }
  useEffect(() => {
    if (!worker) return
    const refresh = () => refreshRef.current()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [worker])

  return <section className={worker ? 'worker-itinerary-library' : 'card routing-card'} aria-labelledby="routing-itineraries">
    {worker ? <header className="worker-route-toolbar">
      <div><h1 id="routing-itineraries">Mi ruta de trabajo</h1><p>Itinerarios publicados por tu municipio</p></div>
      <div className="worker-route-chooser">
        {list.state.status === 'success' && list.state.data.items.length > 0 && <select
          aria-label="Itinerario publicado" value={currentId ?? ''} onChange={event => choose(event.target.value)}>
          {list.state.data.items.map(item => <option key={item.id} value={item.id}>
            {new Date(item.publishedAt ?? item.createdAt).toLocaleString('es-MX')} · {states[item.state]}
          </option>)}
        </select>}
        <Button variant="secondary" onClick={() => refreshRef.current()}>Actualizar</Button>
      </div>
    </header> : <div className="routing-section-heading">
      <h2 id="routing-itineraries">Itinerarios guardados</h2>
      <Button variant="secondary" onClick={() => refreshRef.current()}>Actualizar</Button>
    </div>}
    <QueryContent query={list} loading="Cargando itinerarios…">{(page) => <>
      {page.items.length === 0 ? <Empty>{worker ? 'Aún no tienes itinerarios publicados.' : 'Aún no hay itinerarios guardados.'}</Empty> :
        !worker && <ul className="routing-library-list">{page.items.map((item) => <li key={item.id}>
          <Button variant="secondary" aria-pressed={item.id === currentId} onClick={() => choose(item.id)}>
            <IncidentDate value={item.publishedAt ?? item.createdAt} /> · {states[item.state]}
            {names?.get(item.workerId) && ` · ${names.get(item.workerId)}`}
          </Button>
        </li>)}</ul>}
      <PageControls offset={offset} next={page.nextOffset} move={(value) => { setOffset(value); choose() }} />
      {currentId && <QueryContent query={detail} loading="Cargando recorrido y estados actuales…">
        {(view) => <SavedRoute key={view.itinerary.id + ':' + view.itinerary.revision} view={view} worker={worker}
          replacements={page.items.filter((item) => item.id !== view.itinerary.id && item.workerId === view.itinerary.workerId && (item.crewId ?? null) === (view.itinerary.crewId ?? null) && item.state === 'Published')}
          refresh={() => refreshRef.current()} reuseStart={reuseStart} />}
      </QueryContent>}
    </>}</QueryContent>
  </section>
}

function SavedRoute({ view, worker, replacements, refresh, reuseStart }: {
  view: ItineraryDetail; worker: boolean; replacements: Itinerary[]; refresh: () => void; reuseStart?: (point: Point) => void
}) {
  const { itinerary, preview, currentOrders } = view
  const [selected, select] = useState<string>()
  const [acknowledgeExcluded, setAcknowledged] = useState(false)
  const [replacesId, setReplaces] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [feedback, setFeedback] = useState('')
  const [failure, setFailure] = useState('')
  if (!preview) return <Empty>El recorrido se ocultó porque alguna orden dejó de estar autorizada.</Empty>
  const live = new Map(currentOrders.map((order) => [order.orderId, order]))
  const next = preview.stops.find((stop) => {
    const order = live.get(stop.orderId)
    return order && openOrder(order.status)
  })
  const selectedStop = preview.stops.find((stop) => stop.orderId === selected) ?? (worker ? next : undefined)
  const isPartial = preview.excludedOrders.length > 0

  async function change(action: 'publish' | 'cancel') {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setFailure('')
    setFeedback('')
    try {
      await routing.change(itinerary.municipalityId, itinerary.id, action, { revision: itinerary.revision,
        ...(action === 'publish' && { acknowledgeExcluded, replacesId: replacesId || undefined }) })
      setFeedback(action === 'publish' ? 'Itinerario publicado.' : 'Itinerario cancelado.')
      refresh()
    } catch (error) { setFailure(errorText(error)) }
    finally { lock.current = false; setBusy(false) }
  }

  const map = <WorkRouteMap municipality={itinerary.municipalityId} preview={preview} start={preview.start}
    end={preview.end ?? undefined} selected={selectedStop?.orderId} select={select} />
  const visit = selectedStop && <VisitDetails stop={selectedStop} order={live.get(selectedStop.orderId)} worker={worker} />
  const summary = <RouteSummary preview={preview} currentOrders={currentOrders} selected={selectedStop?.orderId} select={select} worker={worker} />
  return <div className="routing-saved-detail">
    {view.needsReview && <p role="status" className="routing-notice">La planificación necesita revisión por cambios en las órdenes.</p>}
    {worker ? <><WorkerRouteMetrics preview={preview} /><div className="worker-route-layout">
      <div className="card worker-route-map">{map}
        <div className="worker-route-current">
          <p>{next ? <><strong>Próxima parada</strong> · {next.sequence}</> : 'No quedan paradas activas en este itinerario.'}</p>
          {visit}
        </div>
      </div>
      <aside className="worker-route-stops">{summary}</aside>
    </div></> : <>{map}{visit}{summary}</>}
    {!worker && <div className="routing-publication">
      {reuseStart && <Button variant="secondary" onClick={() => reuseStart(preview.start)}>Reutilizar esta salida</Button>}
      {itinerary.state === 'Draft' && <>
        {isPartial && <label className="routing-check"><input type="checkbox" checked={acknowledgeExcluded}
          onChange={(event) => setAcknowledged(event.target.checked)} /> Confirmo que las órdenes excluidas quedan fuera de este itinerario.</label>}
        {replacements.length > 0 && <label>Itinerario a sustituir<select value={replacesId} onChange={(event) => setReplaces(event.target.value)}>
          <option value="">Publicar por separado</option>{replacements.map((item) => <option key={item.id} value={item.id}>
            {new Date(item.publishedAt ?? item.createdAt).toLocaleString('es-MX')}
          </option>)}
        </select></label>}
        <Button disabled={busy || view.needsReview || (isPartial && !acknowledgeExcluded)} onClick={() => void change('publish')}>
          {replacesId ? 'Publicar y sustituir' : itinerary.crewId ? 'Publicar para el responsable de la cuadrilla' : 'Publicar para el trabajador'}
        </Button>
      </>}
      {itinerary.state !== 'Cancelled' && <Button variant="secondary" disabled={busy} onClick={() => void change('cancel')}>Cancelar itinerario</Button>}
      {feedback && <p role="status">{feedback}</p>}
      <ErrorMessage error={failure} />
    </div>}
  </div>
}
