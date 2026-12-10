import type { PersonnelOrder, PersonnelTotals, ReportWorker } from '../../services/personnelReports'
import { orderStatuses } from '../../services/incidents'

export const personnelZone = 'America/Mexico_City'
const date = new Intl.DateTimeFormat('es-MX', { timeZone: personnelZone, dateStyle: 'medium', timeStyle: 'short' })
export const personnelDate = (value: string) => date.format(new Date(value))
export const workerLabel = (worker: ReportWorker) => worker.name || `Trabajador ${worker.id}`
export const personnelNote = 'El periodo incluye asignaciones vigentes y acciones registradas en esas fechas. Los registros antiguos pueden omitir responsables. La pertenencia a una cuadrilla por sí sola no acredita participación.'
export const totalsLabels = (totals: PersonnelTotals) => [
  ['Órdenes', totals.orders], ['Asignadas', totals.assigned], ['En proceso', totals.inProgress],
  ['Finalizadas', totals.completed], ['Canceladas', totals.cancelled], ['Acciones del empleado', totals.employeeActions],
] as const
const actions = { Assigned: 'Asignación', Started: 'Inicio', Progress: 'Avance', Completed: 'Finalización', Cancelled: 'Cancelación', Reassigned: 'Reasignación' }

export function orderFacts(order: PersonnelOrder['order']) {
  const finish = order.finishedAt ? personnelDate(order.finishedAt)
    : order.status === 'InProgress' ? 'En proceso' : order.status === 'Assigned' ? 'No iniciado' : 'Sin finalizar'
  const count = order.employeeActions
  return [
    ['Estado', `${orderStatuses[order.status]} · ${order.progress}% de avance`],
    ['Asignación de la orden', personnelDate(order.assignedAt)],
    ['Asignación al empleado', order.workerAssignedAt ? personnelDate(order.workerAssignedAt) : 'Sin asignación documentada para el periodo'],
    ['Inicio real', order.startedAt ? personnelDate(order.startedAt) : 'No iniciado'],
    ['Finalización real', finish],
    ['Participación en el periodo', `${count} ${count === 1 ? 'acción propia' : 'acciones propias'}`],
    ['Cuadrilla actual', order.crewName ?? order.crewId ?? 'Sin cuadrilla'],
  ] as const
}

export function activityText(entry: PersonnelOrder['activity'][number], workers: ReportWorker[]) {
  const worker = workers.find(item => item.id === entry.actorId)
  const name = entry.actorName || worker?.name || entry.actorId
  const role = ['Assigned', 'Reassigned', 'Cancelled'].includes(entry.action) ? 'Municipio' : 'Trabajador'
  const assignee = workers.find(item => item.id === entry.responsibleId)
  const assignment = ['Assigned', 'Reassigned'].includes(entry.action)
    ? ` · Responsable: ${assignee?.name || entry.responsibleId || 'Sin registro'}${entry.crewId ? ` · Cuadrilla: ${entry.crewId}` : ''}`
    : ''
  return `${personnelDate(entry.occurredAt)} · ${actions[entry.action]} · ${role}: ${name} · ${entry.progress}%${assignment}`
}

export function evidenceText(evidence: NonNullable<PersonnelOrder['order']['evidence']>, workers: ReportWorker[]) {
  const name = workers.find(worker => worker.id === evidence.actorId)?.name || evidence.actorId
  return ['Foto de reparación disponible', evidence.occurredAt ? personnelDate(evidence.occurredAt) : '', name ?? '']
    .filter(Boolean).join(' · ')
}
