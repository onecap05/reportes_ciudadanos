import { useState } from 'react'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Empty } from '../../components/ui'
import { orderStatuses, type OrderActivity, type OrderStatus, type Page, type WorkOrder } from '../../services/incidents'
import { IncidentDate, PageControls, QueryContent } from './IncidentUi'

const orderTones: Record<OrderStatus, string> = {
  Assigned: 'blue', InProgress: 'orange', Completed: 'green', Cancelled: 'gray',
}
const activityLabels: Record<OrderActivity['action'], string> = {
  Assigned: 'Asignación', Started: 'Inicio', Progress: 'Avance', Completed: 'Finalización', Cancelled: 'Cancelación',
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
