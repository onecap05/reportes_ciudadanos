import { authed } from './connectedAccount'
import type { OrderStatus } from './incidents'

export type ReportWorker = { id: string; name: string | null; status: 'active' | 'suspended' | 'historical' }
export type PersonnelFilters = { worker: string; from: string; to: string; status: OrderStatus | '' }
export type PersonnelTotals = { orders: number; assigned: number; inProgress: number; completed: number; cancelled: number; employeeActions: number }
export type PersonnelOrder = {
  order: {
    id: string; folio?: string; title?: string; status: OrderStatus; progress: number
    assignedAt: string; startedAt?: string; finishedAt?: string; crewId?: string; crewName?: string
    workerAssignedAt?: string; employeeActions: number
    evidence?: { id: string; actorId?: string; occurredAt?: string }
  }
  activity: {
    id: string; action: 'Assigned' | 'Started' | 'Progress' | 'Completed' | 'Cancelled' | 'Reassigned'
    actorId: string; actorName?: string; occurredAt: string; progress: number; observation?: string
    responsibleId?: string; crewId?: string
  }[]
}
type Page = { nextOffset: number | null }
export type PersonnelReport = Page & { worker: ReportWorker; timeZone: string; totals: PersonnelTotals; orders: PersonnelOrder[] }

const base = (municipality: string) => '/incidents/municipalities/' + encodeURIComponent(municipality) + '/personnel-reports'

export async function personnelWorkers(municipality: string, signal: AbortSignal) {
  const workers: ReportWorker[] = []
  let offset: number | null = 0
  do {
    const page: Page & { items: ReportWorker[] } = await authed(base(municipality) + `/workers?offset=${offset}&limit=100`, 'GET', undefined, signal)
    workers.push(...page.items)
    offset = page.nextOffset
  } while (offset !== null)
  return workers
}

export function personnelPage(municipality: string, filters: PersonnelFilters, offset: number, limit: number, signal: AbortSignal) {
  const query = new URLSearchParams({ from: filters.from, to: filters.to, offset: String(offset), limit: String(limit) })
  if (filters.status) query.set('status', filters.status)
  return authed<PersonnelReport>(base(municipality) + '/' + encodeURIComponent(filters.worker) + '?' + query, 'GET', undefined, signal)
}

export async function entirePersonnelReport(municipality: string, filters: PersonnelFilters, signal: AbortSignal) {
  const report = await personnelPage(municipality, filters, 0, 100, signal)
  const totals = JSON.stringify(report.totals)
  const changed = () => new Error('El historial cambió durante la exportación. Vuelve a generar el informe.')
  let offset = report.nextOffset
  while (offset !== null) {
    const page = await personnelPage(municipality, filters, offset, 100, signal)
    if (JSON.stringify(page.totals) !== totals || (page.nextOffset !== null && page.nextOffset <= offset)) throw changed()
    report.orders.push(...page.orders)
    offset = page.nextOffset
  }
  if (report.orders.length !== report.totals.orders || new Set(report.orders.map(row => row.order.id)).size !== report.orders.length)
    throw changed()
  return report
}
