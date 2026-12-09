import { useEffect, useState } from 'react'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { orderStatuses, type OrderActivity, type OrderStatus, type Page, type WorkOrder } from '../../services/incidents'
import { IncidentDate, PageControls, QueryContent } from './IncidentUi'

const orderTones: Record<OrderStatus, string> = {
  Assigned: 'blue', InProgress: 'orange', Completed: 'green', Cancelled: 'gray',
}
const activityLabels: Record<OrderActivity['action'], string> = {
  Assigned: 'Asignación', Started: 'Inicio', Progress: 'Avance', Completed: 'Finalización', Cancelled: 'Cancelación', Reassigned: 'Reasignación',
}

export function OrderBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={orderTones[status]}>{orderStatuses[status]}</Badge>
}

export function OrderFacts({ order }: { order: WorkOrder }) {
  return <>
    <p><OrderBadge status={order.status} /> · {order.progress} %</p>
    <p>Asignada el <IncidentDate value={order.assignedAt} /></p>
    {order.startedAt && <p>Inicio el <IncidentDate value={order.startedAt} /></p>}
    {order.finishedAt && <p>Finalizada el <IncidentDate value={order.finishedAt} /></p>}
  </>
}

export function ActivityList({ scope, load }: {
  scope: string; load: (offset: number, signal: AbortSignal) => Promise<Page<OrderActivity>>
}) {
  const [offset, setOffset] = useState(0)
  const query = useApiQuery(scope + ':' + offset, (signal) => load(offset, signal))
  return <section>
    <h3>Bitácora de la orden</h3>
    <QueryContent query={query} loading="Cargando bitácora…">{(page) => <>
      {page.items.length === 0 ? <Empty>No hay actividad registrada.</Empty> : <ol>{page.items.map((entry) => <li key={entry.id}>
        <strong>{activityLabels[entry.action]}</strong> · <IncidentDate value={entry.occurredAt} /> · {entry.progress} %
        {entry.observation && <p>{entry.observation}</p>}
      </li>)}</ol>}
      <PageControls offset={offset} next={page.nextOffset} move={setOffset} />
    </>}</QueryContent>
  </section>
}

export function ResolutionPhoto({ order, load }: { order: WorkOrder; load: (signal: AbortSignal) => Promise<Blob> }) {
  const query = useApiQuery(order.resolutionPhotoId ?? '', load)
  const blob = query.state.status === 'success' ? query.state.data : undefined
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) { setUrl(''); return }
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return <section className="card civic-brief"><h3>Foto de la reparación</h3>
    {!order.resolutionPhotoId ? <p>{order.status === 'Completed' ? 'Orden histórica: no tiene fotografía registrada.' : 'La foto se adjunta al terminar el trabajo.'}</p> : <>
      {query.state.status === 'loading' && <p>Cargando fotografía…</p>}
      {query.state.status === 'error' && <><ErrorMessage error={errorText(query.state.error)} /><Button variant="secondary" onClick={query.retry}>Reintentar</Button></>}
      {url && <img src={url} alt="Evidencia fotográfica de la reparación" style={{maxWidth:'100%', maxHeight:480, objectFit:'contain'}} />}
      {order.resolutionPhotoAt && <p>Registrada el <IncidentDate value={order.resolutionPhotoAt} /></p>}
      {order.status !== 'Completed' && <p>La orden aún no está finalizada.</p>}
    </>}
  </section>
}
