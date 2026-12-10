import type { LineString } from 'geojson'
import type { Category } from '../types/civic'
import { authed } from './connectedAccount'
import type { OrderStatus, Page, Point, PriorityLevel } from './incidents'

export type Criterion = 'efficient' | 'priority'
export type RouteInput = { start: Point; end?: Point; orderIds: string[]; criterion: Criterion; fixedOrder?: boolean }
export type RouteStop = {
  sequence: number; orderId: string; incidentId: string; orderStatus: OrderStatus
  position: Point; roadPosition: Point; priorityLevel: PriorityLevel | null; priorityScore: number | null
}
export type Preview = {
  municipalityId: string; workerId: string; crewId?: string | null; criterion: Criterion; calculatedAt: string; status: 'complete' | 'partial'
  start: Point; end: Point | null; fixedOrder: boolean; saveToken?: string | null
  stops: RouteStop[]; excludedOrders: { orderId: string; reason: string }[]
  legs: { sequence: number; from: Point; to: Point; travelDurationSeconds: number; distanceMeters: number }[]
  totalDistanceMeters: number; travelDurationSeconds: number; workDurationSeconds: number | null
  geometry: LineString; warnings: string[]
}
export type Itinerary = {
  id: string; municipalityId: string; workerId: string; crewId?: string | null; createdAt: string; publishedAt: string | null
  state: 'Draft' | 'Published' | 'Cancelled'; revision: number
}
export type CurrentOrder = { orderId: string; incidentId: string; categoryCode: Category; status: OrderStatus }
export type ItineraryDetail = { itinerary: Itinerary; preview: Preview | null; currentOrders: CurrentOrder[]; needsReview: boolean }
export type PlannableOrder = CurrentOrder & { position: Point; priorityLevel: PriorityLevel | null; priorityScore: number | null }
export type AddressMatch = { label: string; name?: string; position: Point }
export type AddressSearch = { status: 'available' | 'not_configured' | 'busy' | 'unavailable'; items?: AddressMatch[] }

const municipalityPath = (id: string) => '/incidents/municipalities/' + encodeURIComponent(id) + '/routes'
const workerPath = (id: string) => '/incidents/worker/municipalities/' + encodeURIComponent(id) + '/routes'
const read = <T>(path: string, signal: AbortSignal, owner?: string) => authed<T>(path, 'GET', undefined, signal, { owner })
const post = <T>(path: string, body: unknown, signal?: AbortSignal) => authed<T>(path, 'POST', body, signal)
const page = (offset: number) => `offset=${offset}&limit=20`

export const routing = {
  preview: (municipality: string, input: RouteInput, signal: AbortSignal) =>
    post<Preview>(municipalityPath(municipality) + '/preview', input, signal),
  orders: (municipality: string, worker: string, offset: number, signal: AbortSignal, crewId?: string) =>
    read<Page<PlannableOrder>>(municipalityPath(municipality) + `/orders?workerId=${encodeURIComponent(worker)}&${page(offset)}${crewId ? `&crewId=${encodeURIComponent(crewId)}` : ''}`, signal),
  address: (municipality: string, query: string | undefined, signal: AbortSignal) =>
    read<AddressSearch>(municipalityPath(municipality) + '/address' + (query ? '?query=' + encodeURIComponent(query) : ''), signal),
  list: (municipality: string, offset: number, worker: boolean, signal: AbortSignal, owner?: string) =>
    read<Page<Itinerary>>((worker ? workerPath(municipality) : municipalityPath(municipality)) + '?' + page(offset), signal, owner),
  detail: (municipality: string, id: string, worker: boolean, signal: AbortSignal, owner?: string) =>
    read<ItineraryDetail>((worker ? workerPath(municipality) : municipalityPath(municipality)) + '/' + encodeURIComponent(id), signal, owner),
  save: (municipality: string, id: string, preview: Preview) =>
    post<Itinerary>(municipalityPath(municipality), { id, preview }),
  change: (municipality: string, id: string, action: 'publish' | 'cancel',
    input: { revision: number; acknowledgeExcluded?: boolean; replacesId?: string }) =>
    post<Itinerary>(municipalityPath(municipality) + '/' + encodeURIComponent(id) + '/' + action, input),
}

export function validRoutePoint(point: Point) {
  return Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 85.051128 &&
    Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180
}

export function moveStop(ids: readonly string[], from: number, by: -1 | 1) {
  const to = from + by
  if (from < 0 || from >= ids.length || to < 0 || to >= ids.length) return [...ids]
  const sequence = [...ids]
  sequence[from] = ids[to]
  sequence[to] = ids[from]
  return sequence
}

export function navigationUrl(point: Point) {
  return validRoutePoint(point) ? 'https://www.google.com/maps/dir/?' + new URLSearchParams({
    api: '1', destination: `${point.latitude},${point.longitude}`, travelmode: 'driving',
  }).toString() : undefined
}
