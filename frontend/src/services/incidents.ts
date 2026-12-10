import type { Category } from '../types/civic'
import { authed, type Staff } from './connectedAccount'
import { apiBase, getBlob, getJson } from './http'

export const incidentStatuses = {
  Pending: 'Pendiente', InReview: 'En revisión', Assigned: 'Asignado', InProgress: 'En atención',
  Resolved: 'Resuelto', Rejected: 'Rechazado', Cancelled: 'Cancelado',
} as const

export type IncidentStatus = keyof typeof incidentStatuses
export type Point = { latitude: number; longitude: number }
export type ReportAddress = Partial<Record<'street' | 'exteriorNumber' | 'neighborhood' | 'postalCode' | 'municipality' | 'state' | 'reference', string | null>>
export type ReportLocationCheck = {
  municipalityId: string
  addressStatus: 'suggested' | 'no_address' | 'not_configured' | 'busy' | 'unavailable'
  address: ReportAddress | null
}
type ReportLocation = Point & { categoryCode: Category }
export type ReportInput = ReportLocation & { title: string; description: string; existingIncidentId?: string; address?: ReportAddress }
export type CitizenReport = ReportLocation & {
  id: string; incidentId: string; municipalityId: string; folio: string
  title: string; description: string; createdAt: string; status: IncidentStatus
  address?: ReportAddress | null
}
export type DuplicateCandidate = {
  incidentId: string; categoryCode: Category; distanceMeters: number; status: 'Pending' | 'InReview'
  score: number; confidence: string; title: string; folio: string
  address: PublicIncidentAddress | null
}
export type Evidence = {
  id: string; reportId: string; originalName: string; mimeType: string; size: number; createdAt: string
  kind?: 'image' | 'video'; publiclyVisible: boolean
}
export type PublicEvidence = { id: string; mimeType: string }
export type Page<T> = { items: T[]; nextOffset: number | null }
export type PriorityLevel = 'low' | 'medium' | 'high'
export type ActiveIncidentStatus = Extract<IncidentStatus, 'Pending' | 'InReview' | 'Assigned' | 'InProgress'>
export type PriorityFilters = { categoryCode?: Category; status?: ActiveIncidentStatus; level?: PriorityLevel }
export type PriorityFactor = { key: string; points: number; available: boolean; explanation: string }
export type IncidentPriority = Point & {
  incidentId: string; categoryCode: Category; status: ActiveIncidentStatus; ageDays: number
  score: number; level: PriorityLevel; explanation: string; factors: PriorityFactor[]
  confirmations: number | null; communityPriority: PriorityLevel | null; communityUpdatedAt: string | null
  concentration: PriorityLevel | 'none' | 'isolated' | null
  clusterId: number | null; clusterSize: number | null; hasActiveOrder: boolean
  orderStatus: OrderStatus | null; suggestedAction: string
}
export type PriorityPage = Page<IncidentPriority> & {
  municipalityId: string; calculatedAt: string; methodologyVersion: string
  policy: {
    ageDailyPoints: number; confirmationPoints: number; activeOrderPenalty: number
    mediumThreshold: number; highThreshold: number; categoryWeights: Partial<Record<Category, number>>
  }
  geospatialStatus: 'available' | 'unavailable' | 'invalid_response' | 'municipality_unavailable' | 'input_limit'
  geospatialFrom: string | null; geospatialTo: string | null; epsMeters: number | null; minPoints: number | null
}
export type CountByKey = { key: string; count: number }
export type MunicipalOverview = { incidents: CountByKey[]; orders: CountByKey[]; categories: CountByKey[];
  daily: { day: string; count: number }[]; workers: { workerId: string; statuses: CountByKey[] }[] }
export const countOf = (items: CountByKey[], key: string) => items.find((item) => item.key === key)?.count ?? 0
export function addressLine(address?: ReportAddress | null) {
  return [[address?.street, address?.exteriorNumber].filter(Boolean).join(" "), address?.neighborhood, address?.reference].filter(Boolean).join(", ")
}
export type IncidentSummary = ReportLocation & {
  id: string; municipalityId: string; status: IncidentStatus; createdAt: string; updatedAt: string; revision: number
  report?: { title: string; folio: string; address?: ReportAddress | null } | null
}
export type AssociatedReport = Pick<CitizenReport, 'id' | 'folio' | 'title' | 'description' | 'createdAt'>
export type PublicIncidentAddress = Pick<ReportAddress, 'street' | 'exteriorNumber' | 'neighborhood' | 'municipality' | 'state'>
export type PublicIncidentDetails = {
  incidentId: string
  municipalityId: string
  categoryCode: Category
  latitude: number
  longitude: number
  status: IncidentStatus
  createdAt: string
  report: { title: string; folio: string; description: string; createdAt: string; address: PublicIncidentAddress | null } | null
  history: { status: IncidentStatus; occurredAt: string }[]
}
export type StatusChange = {
  id: string; incidentId: string; previousStatus: IncidentStatus; newStatus: IncidentStatus
  actorId: string | null; occurredAt: string; observation: string | null; incidentRevision: number | null
}
export const orderStatuses = {
  Assigned: 'Asignada', InProgress: 'En atención', Completed: 'Finalizada', Cancelled: 'Cancelada',
} as const
export type OrderStatus = keyof typeof orderStatuses
export type WorkOrder = {
  id: string; incidentId: string; municipalityId: string; workerId: string; assignedBy: string
  status: OrderStatus; progress: number; assignedAt: string; startedAt: string | null; finishedAt: string | null
  updatedAt: string; revision: number
  crewId?: string | null; resolutionPhotoId?: string | null; resolutionPhotoActor?: string | null
  resolutionPhotoAt?: string | null; resolutionPhotoRevision?: number | null
}
export type RepairCrew = { id: string; name: string; leaderId: string; memberIds: string[]; isActive: boolean }
export type MyRepairCrew = { id: string; name: string; leaderId: string; memberCount: number }
export type OrderDetails = { order: WorkOrder; incident: IncidentSummary
  problem?: { description: string; address?: ReportAddress | null } | null; latestObservation?: string | null }
export type OrderActivity = {
  id: string; orderId: string; revision: number; action: 'Assigned' | 'Started' | 'Progress' | 'Completed' | 'Cancelled' | 'Reassigned'
  actorId: string; occurredAt: string; progress: number; observation: string | null
}
export type MunicipalDecision = 'InReview' | 'Rejected' | 'Cancelled' | 'Resolved'
type RevisionInput = { revision: number; observation?: string }
export type WorkUpdate = RevisionInput & (
  { action: 'start' | 'complete' } | { action: 'progress'; progress: number }
)

const segment = encodeURIComponent
const reports = '/incidents/reports'
const report = (id: string) => reports + '/' + segment(id)
const read = <T>(path: string, signal: AbortSignal, owner?: string) => authed<T>(path, 'GET', undefined, signal, { owner })
const binary = (path: string, signal: AbortSignal) => authed<Blob>(path, 'GET', undefined, signal, { response: 'blob' })
const post = <T>(path: string, input: unknown) => authed<T>(path, 'POST', input)
const municipal = (municipality: string) => '/incidents/municipalities/' + segment(municipality)
const municipalIncident = (municipality: string, id: string) => municipal(municipality) + '/incidents/' + segment(id)
const order = (scope: string, id: string) => scope + '/orders/' + segment(id)
const worker = (municipality: string) => '/incidents/worker/municipalities/' + segment(municipality)
const publicMediaPath = (incidentId: string, evidenceId: string) =>
  `/incidents/public/incidents/${segment(incidentId)}/evidence/${segment(evidenceId)}`
const orderPage = (offset: number, status?: OrderStatus, limit = 20) =>
  new URLSearchParams({ offset: String(offset), limit: String(limit), ...(status ? { status } : {}) })

export const publicIncidents = {
  details: (id: string, signal: AbortSignal) =>
    getJson<PublicIncidentDetails>(`/incidents/public/incidents/${segment(id)}`, signal),
  mapDetails: (ids: string[], signal: AbortSignal) =>
    getJson<PublicIncidentDetails[]>(`/incidents/public/incidents?ids=${encodeURIComponent(ids.join(','))}`, signal),
  evidence: (id: string, signal: AbortSignal) =>
    getJson<PublicEvidence[]>(`/incidents/public/incidents/${segment(id)}/evidence`, signal),
  photo: (incidentId: string, evidenceId: string, signal: AbortSignal) =>
    getBlob(publicMediaPath(incidentId, evidenceId), signal),
  videoUrl: (incidentId: string, evidenceId: string) => apiBase + publicMediaPath(incidentId, evidenceId),
}

export const citizenIncidents = {
  checkLocation: (point: Point, signal: AbortSignal) =>
    authed<ReportLocationCheck>(reports + '/location', 'POST', point, signal),
  duplicates: (location: ReportLocation, signal: AbortSignal) =>
    authed<{ candidates: DuplicateCandidate[] }>(reports + '/duplicate-candidates', 'POST', location, signal),
  create: (input: ReportInput, key: string, signal?: AbortSignal, owner?: string) =>
    authed<CitizenReport>(reports, 'POST', input, signal, { idempotencyKey: key, owner }),
  upload: (reportId: string, file: File, progress?: (loaded: number, total: number) => void, signal?: AbortSignal, owner?: string) => {
    const form = new FormData()
    form.set('file', file)
    return authed<Evidence>(report(reportId) + '/evidence', 'POST', form, signal, { onUploadProgress: progress, owner })
  },
  list: (offset: number, signal: AbortSignal, limit = 20) =>
    read<Page<CitizenReport>>(`${reports}?offset=${offset}&limit=${limit}`, signal),
  detail: (id: string, signal: AbortSignal) => read<CitizenReport>(report(id), signal),
  evidence: (id: string, signal: AbortSignal) => read<{ items: Evidence[] }>(report(id) + '/evidence', signal),
  photo: (id: string, evidenceId: string, signal: AbortSignal) =>
    binary(`${report(id)}/evidence/${segment(evidenceId)}`, signal),
  setEvidencePublication: (id: string, evidenceId: string, publiclyVisible: boolean, signal?: AbortSignal, owner?: string) =>
    authed<{ publiclyVisible: boolean }>(
      `${report(id)}/evidence/${segment(evidenceId)}/publication`, 'PUT', { publiclyVisible }, signal, { owner }),
  playback: async (id: string, evidenceId: string, signal: AbortSignal) => {
    const path = `${report(id)}/evidence/${segment(evidenceId)}/playback`
    const url = new URL(apiBase + path, window.location.origin)
    if (url.origin !== window.location.origin)
      throw new Error('La reproducción privada requiere que UrbanGo y su API compartan el origen.')
    await authed<null>(path, 'POST', undefined, signal)
    return url.href
  },
}

export const municipalIncidents = {
  overview: (municipality: string, signal: AbortSignal) =>
    read<MunicipalOverview>(municipal(municipality) + "/overview", signal),
  async priorities(municipality: string, filters: PriorityFilters, offset: number, limit: number, signal: AbortSignal) {
    const query = new URLSearchParams({ offset: String(offset), limit: String(limit), order: 'desc' })
    if (filters.categoryCode) query.set('categoryCode', filters.categoryCode)
    if (filters.status) query.set('status', filters.status)
    if (filters.level) query.set('level', filters.level)
    const page = await read<PriorityPage>(`${municipal(municipality)}/incidents/priorities?${query}`, signal)
    if (!page || page.municipalityId !== municipality)
      throw new Error('Incident devolvió una consulta que no corresponde al municipio seleccionado.')
    return page
  },
  async priority(municipality: string, incidentId: string, signal: AbortSignal) {
    const query = new URLSearchParams({ incidentId, limit: '1' })
    const page = await read<PriorityPage>(`${municipal(municipality)}/incidents/priorities?${query}`, signal)
    if (!page || page.municipalityId !== municipality)
      throw new Error('Incident devolvió una consulta que no corresponde al municipio seleccionado.')
    return page
  },
  list: (municipality: string, filters: URLSearchParams, signal: AbortSignal) =>
    read<Page<IncidentSummary>>(municipal(municipality) + '/incidents?' + filters, signal),
  detail: (municipality: string, id: string, signal: AbortSignal) =>
    read<IncidentSummary>(municipalIncident(municipality, id), signal),
  reports: (municipality: string, id: string, offset: number, signal: AbortSignal) =>
    read<Page<AssociatedReport>>(`${municipalIncident(municipality, id)}/reports?offset=${offset}`, signal),
  history: (municipality: string, id: string, offset: number, signal: AbortSignal) =>
    read<Page<StatusChange>>(`${municipalIncident(municipality, id)}/history?offset=${offset}`, signal),
  evidence: (municipality: string, id: string, reportId: string, signal: AbortSignal) =>
    read<Page<Evidence>>(`${municipalIncident(municipality, id)}/reports/${segment(reportId)}/evidence`, signal),
  photo: (municipality: string, id: string, reportId: string, evidenceId: string, signal: AbortSignal) =>
    binary(`${municipalIncident(municipality, id)}/reports/${segment(reportId)}/evidence/${segment(evidenceId)}`, signal),
  staff: (municipality: string, signal: AbortSignal) =>
    read<Staff[]>('/identity/municipalities/' + segment(municipality) + '/staff', signal),
  status: (municipality: string, id: string, input: RevisionInput & { status: MunicipalDecision }) =>
    post<IncidentSummary>(municipalIncident(municipality, id) + '/status', input),
  assign: (municipality: string, id: string, input: RevisionInput & { workerId?: string; crewId?: string }) =>
    post<WorkOrder>(municipalIncident(municipality, id) + '/orders', input),
  crews: (municipality: string, signal: AbortSignal) => read<RepairCrew[]>(municipal(municipality) + '/crews', signal),
  reassign: (municipality: string, id: string, input: RevisionInput & { workerId?: string; crewId?: string }) =>
    post<WorkOrder>(order(municipal(municipality), id) + '/reassign', input),
  resolutionPhoto: (municipality: string, id: string, signal: AbortSignal) => binary(order(municipal(municipality), id) + '/resolution-photo', signal),
  orders: (municipality: string, offset: number, status: OrderStatus | undefined, signal: AbortSignal, limit = 20) =>
    read<Page<WorkOrder>>(municipal(municipality) + '/orders?' + orderPage(offset, status, limit), signal),
  order: (municipality: string, id: string, signal: AbortSignal) =>
    read<OrderDetails>(order(municipal(municipality), id), signal),
  activity: (municipality: string, id: string, offset: number, signal: AbortSignal) =>
    read<Page<OrderActivity>>(`${order(municipal(municipality), id)}/activity?offset=${offset}`, signal),
  async completedOrder(municipality: string, incidentId: string, signal: AbortSignal): Promise<WorkOrder | undefined> {
    let offset: number | null = 0
    while (offset !== null) {
      const page = await municipalIncidents.orders(municipality, offset, 'Completed', signal, 100)
      const matching = page.items.find((item) => item.incidentId === incidentId)
      if (matching) return matching
      offset = page.nextOffset
    }
  },
}

export const workerIncidents = {
  crews: (municipality: string, signal: AbortSignal) => read<MyRepairCrew[]>(worker(municipality) + '/crews', signal),
  resolutionPhoto: (municipality: string, id: string, signal: AbortSignal) => binary(order(worker(municipality), id) + '/resolution-photo', signal),
  uploadResolution: (municipality: string, id: string, revision: number, file: File, signal?: AbortSignal, owner?: string) => {
    const form = new FormData()
    form.set('file', file)
    return authed<WorkOrder>(order(worker(municipality), id) + '/resolution-photo?revision=' + revision, 'POST', form, signal, { owner })
  },
  list: (municipality: string, history: boolean, offset: number, signal: AbortSignal,
    status?: OrderStatus, limit = 20, owner?: string) =>
    read<Page<WorkOrder>>(`${worker(municipality)}/orders${history ? '/history' : ''}?${orderPage(offset, status, limit)}`, signal, owner),
  order: (municipality: string, id: string, signal: AbortSignal, owner?: string) =>
    read<OrderDetails>(order(worker(municipality), id), signal, owner),
  activity: (municipality: string, id: string, offset: number, signal: AbortSignal) =>
    read<Page<OrderActivity>>(`${order(worker(municipality), id)}/activity?offset=${offset}`, signal),
  evidence: (municipality: string, id: string, offset: number, signal: AbortSignal) =>
    read<Page<Evidence>>(`${order(worker(municipality), id)}/evidence?offset=${offset}`, signal),
  photo: (municipality: string, id: string, evidenceId: string, signal: AbortSignal) =>
    binary(`${order(worker(municipality), id)}/evidence/${segment(evidenceId)}`, signal),
  update: (municipality: string, id: string, { action, ...input }: WorkUpdate, signal?: AbortSignal,
    idempotencyKey?: string, owner?: string) =>
    authed<WorkOrder>(`${order(worker(municipality), id)}/${action}`, 'POST', input, signal, { idempotencyKey, owner }),
}
