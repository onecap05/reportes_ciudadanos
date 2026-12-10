import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { Empty, ErrorMessage } from '../../components/ui'
import { useLocalWorker, useWorkerCopy, useWorkPath } from '../worker/WorkerOfflineAccess'
import { IncidentDate } from '../incidents/IncidentUi'
import { ItineraryLibrary } from './ItineraryLibrary'
import { openOrder, RouteSummary, VisitDetails, WorkerRouteMetrics } from './RoutePresentation'

export function WorkerRoutes() {
  const scope = useMunicipalScope()
  const owner = useLocalWorker()
  return owner ? <DownloadedRoutes key={scope.id} owner={owner} municipality={scope.id} />
    : <MyRoutes key={scope.id} municipality={scope.id} />
}

function DownloadedRoutes({ owner, municipality }: { owner: string; municipality: string }) {
  const workPath = useWorkPath()
  const [chosen, choose] = useState('')
  const [selected, select] = useState<string>()
  const snapshot = useWorkerCopy(owner, municipality)
  const routes = snapshot?.data?.routes ?? []
  const view = routes.find(({ itinerary }) => itinerary.id === chosen) ?? routes[0]
  const preview = view?.preview
  const orders = view?.currentOrders.map((entry) => {
    const current = snapshot?.data?.orders.find(({ order }) => order.id === entry.orderId)?.order
    return current ? { ...entry, status: current.status } : entry
  }) ?? []
  const next = preview?.stops.find(({ orderId }) => orders.some((order) => order.orderId === orderId && openOrder(order.status)))
  const current = preview?.stops.find(({ orderId }) => orderId === selected) ?? next ?? preview?.stops[0]
  return <main className="worker-page routing-page routing-worker">
    <header><h1>Mi ruta de trabajo</h1><p role="status">Itinerarios de la última descarga.</p>
      {snapshot?.data?.meta && <p>Descarga <IncidentDate value={new Date(snapshot.data.meta.downloadedAt).toISOString()} /></p>}
      <Link to={workPath(paths.workerChanges)}>Cambios pendientes</Link>
    </header>
    <ErrorMessage error={snapshot?.error || ''} />
    {!snapshot && <Empty>Abriendo itinerarios descargados…</Empty>}
    {snapshot?.data && !preview && <Empty>No hay itinerarios disponibles en esta copia.</Empty>}
    {preview && <section className="card routing-card">
      <label>Itinerario publicado <select value={view.itinerary.id} onChange={(event) => { choose(event.target.value); select(undefined) }}>
        {routes.map(({ itinerary }) => <option value={itinerary.id} key={itinerary.id}>
          {new Date(itinerary.publishedAt ?? itinerary.createdAt).toLocaleString('es-MX')}
        </option>)}
      </select></label>
      <p>El mapa necesita internet. Puedes consultar el orden de las visitas y las estimaciones de la última descarga. Los avances pendientes de envío se revisan en Cambios pendientes.</p>
      <p>{next ? `Próxima parada según la copia: ${next.sequence}.` : 'No quedan paradas activas en la copia guardada.'}</p>
      {current && <VisitDetails stop={current} order={orders.find((item) => item.orderId === current.orderId)}
        orderPath={workPath(paths.job(current.orderId))} worker />}
      <WorkerRouteMetrics preview={preview} />
      <RouteSummary preview={preview} currentOrders={orders} selected={current?.orderId} select={select} worker />
    </section>}
  </main>
}

function MyRoutes({ municipality }: { municipality: string }) {
  const [selected, choose] = useState<string>()
  return <main className="worker-page routing-page routing-worker">
    <header><h1>Mi ruta de trabajo</h1><p>Consulta las paradas publicadas por tu municipio.</p></header>
    <ItineraryLibrary municipality={municipality} worker selected={selected} choose={choose} />
  </main>
}
