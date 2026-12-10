import { useMemo } from 'react'
import { Clock3, MapPin, Route } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Feature, LineString } from 'geojson'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button } from '../../components/ui'
import { geospatial, type GeoPosition } from '../../services/geospatial'
import type { Point } from '../../services/incidents'
import { navigationUrl, type CurrentOrder, type Preview, type RouteStop } from '../../services/routing'
import { categories } from '../../types/civic'
import { CivicMap } from '../geospatial/Map'
import { IncidentDate } from '../incidents/IncidentUi'
import { OrderBadge } from '../incidents/OrderUi'
import './routing.css'

const coords = ({ longitude, latitude }: Point): GeoPosition => [longitude, latitude]
const number = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 })
const distance = (meters: number) => meters < 1000 ? `${number.format(meters)} m` : `${number.format(meters / 1000)} km`
const duration = (seconds: number) => {
  const minutes = Math.round(seconds / 60)
  return minutes === 0 && seconds > 0 ? '< 1 min' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}
export const positionLabel = (point: Point) => `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`
export const openOrder = (status: CurrentOrder['status']) => status === 'Assigned' || status === 'InProgress'
const exclusions: Record<string, string> = {
  off_network: 'Fuera de la red vial', invalid_location: 'Ubicación inválida',
  not_connected_to_itinerary: 'Sin conexión con el recorrido sugerido',
}

export function WorkRouteMap({ municipality, preview, start, end, selected, points = [], select, pick }: {
  municipality: string; preview?: Preview; start?: Point; end?: Point; selected?: string
  points?: { id: string; position: Point }[]; select: (id: string) => void; pick?: (point: Point) => void
}) {
  const boundary = useApiQuery(municipality, (signal) => geospatial.boundary(municipality, signal))
  const line = useMemo<Feature<LineString> | undefined>(() => preview && {
    type: 'Feature', properties: {}, geometry: preview.geometry,
  }, [preview])
  const pins: Array<NonNullable<Parameters<typeof CivicMap>[0]['routePins']>[number]> = []
  if (start) pins.push({ id: 'start', point: coords(start), label: 'Salida', text: 'S', kind: 'start' })
  if (end) pins.push({ id: 'end', point: coords(end), label: 'Destino', text: 'D', kind: 'end' })
  if (preview) {
    for (const stop of preview.stops) pins.push({ id: stop.orderId, point: coords(stop.position),
      label: `Parada ${stop.sequence}`, text: String(stop.sequence), kind: 'stop', active: selected === stop.orderId })
  } else points.forEach((point) => pins.push({ id: point.id, point: coords(point.position), label: 'Orden de trabajo',
    text: '•', kind: 'stop', active: selected === point.id }))
  return <>
    <div className="routing-map">
      <CivicMap interactive showGeolocate={false} label="Mapa del recorrido de trabajo"
        boundary={boundary.state.status === 'success' && boundary.state.data.id === municipality ? boundary.state.data : undefined}
        routeLine={line} routePins={pins} onRouteStop={select}
        onPointSelect={pick && (([longitude, latitude]) => pick({ latitude, longitude }))} />
    </div>
    <div className="routing-legend" aria-label="Leyenda del recorrido"><span><b>S</b> Salida</span>
      <span><b>1</b> Paradas</span><span><b>D</b> Destino</span>{line && <span><i /> Ruta vial</span>}</div>
  </>
}

export function VisitDetails({ stop, order, worker, orderPath }: {
  stop: RouteStop; order?: CurrentOrder; worker: boolean; orderPath?: string
}) {
  const directions = worker && order && openOrder(order.status) ? navigationUrl(stop.position) : undefined
  return <div className="routing-selected" aria-live="polite">
    <h3>Parada {stop.sequence}{order ? ` · ${categories[order.categoryCode]}` : ''}</h3>
    <p><OrderBadge status={order?.status ?? stop.orderStatus} /> · Ubicación seleccionada en el mapa</p>
    <div className="button-row">
      {(!worker || order) && <Link className="btn secondary"
        to={orderPath ?? (worker ? paths.job(stop.orderId) : paths.order(stop.orderId))}>Ver orden</Link>}
      {directions && <a className="btn primary" href={directions} target="_blank" rel="noreferrer noopener">Cómo llegar</a>}
    </div>
  </div>
}

export function WorkerRouteMetrics({ preview }: { preview: Preview }) {
  return <dl className="worker-route-metrics">
    <div><Route size={19} /><dt>Recorrido total</dt><dd>{distance(preview.totalDistanceMeters)}</dd></div>
    <div><Clock3 size={19} /><dt>Desplazamiento estimado</dt><dd>{duration(preview.travelDurationSeconds)}</dd></div>
    <div><MapPin size={19} /><dt>Paradas</dt><dd>{preview.stops.length}</dd></div>
  </dl>
}

export function RouteSummary({ preview, currentOrders, selected, select, move, worker = false }: {
  preview: Preview; currentOrders?: CurrentOrder[]; selected?: string
  select: (id: string) => void; move?: (index: number, by: -1 | 1) => void
  worker?: boolean
}) {
  const status = new Map(currentOrders?.map((order) => [order.orderId, order]))
  return <section className="routing-summary" aria-labelledby="routing-summary-title">
    <div className="routing-section-heading"><h2 id="routing-summary-title">{worker ? 'Paradas del itinerario' : 'Resumen del recorrido'}</h2>
      <IncidentDate value={preview.calculatedAt} /></div>
    {!worker && <dl className="routing-metrics">
      <div><dt>Paradas</dt><dd>{preview.stops.length}</dd></div>
      <div><dt>Distancia</dt><dd>{distance(preview.totalDistanceMeters)}</dd></div>
      <div><dt>Desplazamiento estimado</dt><dd>{duration(preview.travelDurationSeconds)}</dd></div>
    </dl>}
    <p>{preview.fixedOrder ? 'Orden manual' : preview.criterion === 'efficient' ? 'Ruta eficiente' : 'Ruta prioritaria'} · Duración del trabajo sin estimar</p>
    {preview.warnings.length > 0 && <details className="routing-notice"><summary>Consideraciones del recorrido</summary><ul>{preview.warnings.map((message) => <li key={message}>{message}</li>)}</ul></details>}
    {preview.excludedOrders.length > 0 && <div className="routing-notice">
      <strong>Órdenes excluidas</strong><ul>{preview.excludedOrders.map((item) =>
        <li key={item.orderId} className="routing-id">{item.orderId} · {exclusions[item.reason] ?? item.reason}</li>)}</ul>
    </div>}
    <ol className="routing-visits">
      {preview.stops.map((stop, index) => {
        const order = status.get(stop.orderId)
        const leg = preview.legs[index]
        return <li key={stop.orderId} className={stop.orderId === selected ? 'active' : ''}>
          <div><button type="button" className="routing-stop-button" aria-pressed={stop.orderId === selected} onClick={() => select(stop.orderId)}>
            <span>{stop.sequence}</span>{order ? categories[order.categoryCode] : 'Trabajo de la ruta'}
          </button><OrderBadge status={order?.status ?? stop.orderStatus} />
            <p>{leg ? `${distance(leg.distanceMeters)} · ${duration(leg.travelDurationSeconds)} desde la parada anterior` : ''}</p>
          </div>
          {move && <div className="routing-reorder">
            <Button variant="secondary" disabled={index === 0} aria-label={`Subir parada ${stop.sequence}`} onClick={() => move(index, -1)}>↑</Button>
            <Button variant="secondary" disabled={index === preview.stops.length - 1} aria-label={`Bajar parada ${stop.sequence}`} onClick={() => move(index, 1)}>↓</Button>
          </div>}
        </li>
      })}
    </ol>
    {preview.end && preview.legs.length > preview.stops.length && <p>
      Tramo al destino: {distance(preview.legs[preview.legs.length - 1].distanceMeters)}
      {' · '}{duration(preview.legs[preview.legs.length - 1].travelDurationSeconds)}
    </p>}
  </section>
}
