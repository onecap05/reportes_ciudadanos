import { ApiConnectionError, ApiError } from './apiErrors'
import { authed, type Profile, type RoleAssignment } from './connectedAccount'
import { orderStatuses, workerIncidents, type OrderDetails, type Page } from './incidents'
import { routing, type ItineraryDetail } from './routing'
import { keepCurrentWorkerRoutes, readWorkerCopy, restrictWorkerCopy, saveWorkerCopy, updateQueuedWork, type WorkScope } from './workerOfflineStore'

export function withWorkerLock<T>(scope: WorkScope, operation: () => Promise<T>) {
  if (!navigator.locks) throw new Error('Usa un navegador con soporte de bloqueo entre pestañas.')
  return navigator.locks.request(`urbango-worker/${scope.owner}/${scope.municipality}`, { ifAvailable: true }, (lock) => {
    if (!lock) throw new Error('Otra pestaña está procesando los trabajos de este municipio.')
    return operation()
  })
}

function httpSignal(signal: AbortSignal) { return AbortSignal.any([signal, AbortSignal.timeout(15_000)]) }

async function authorize({ owner, municipality }: WorkScope, signal: AbortSignal) {
  const account = await authed<Profile>('/identity/me', 'GET', undefined, httpSignal(signal), { owner })
  if (account.id !== owner || !account.emailVerified) throw new ApiError(401, 'Inicia sesión con la cuenta propietaria.')
  const access = await authed<{ municipalityId: string; roles: RoleAssignment[] }>(
    '/identity/municipalities/' + encodeURIComponent(municipality) + '/access', 'GET', undefined, httpSignal(signal), { owner })
  if (access.municipalityId !== municipality ||
      !access.roles.some((role) => role.role === 'worker' && role.municipalityId === municipality))
    throw new ApiError(403, 'Tu cuenta ya no tiene acceso operativo a este municipio.')
}

async function collect<T>(read: (offset: number) => Promise<Page<T>>, limit: number) {
  const items: T[] = []
  let offset: number | null = 0
  while (offset !== null) {
    const page: Page<T> = await read(offset)
    items.push(...page.items)
    if (items.length > limit || (page.nextOffset !== null && page.nextOffset <= offset))
      throw new Error('No se pudo descargar el conjunto completo de trabajos o itinerarios dentro del límite local.')
    offset = page.nextOffset
  }
  return items
}

async function orderDetails(scope: WorkScope, id: string, signal: AbortSignal) {
  const details = await workerIncidents.order(scope.municipality, id, httpSignal(signal), scope.owner)
  if (details.order.id !== id || (!details.order.crewId && details.order.workerId !== scope.owner) || details.order.municipalityId !== scope.municipality ||
      details.incident.id !== details.order.incidentId || details.incident.municipalityId !== scope.municipality)
    throw new ApiError(403, 'La orden ya no pertenece a esta cuenta y municipio.')
  return details
}

export function downloadWorkerCopy(scope: WorkScope, label: string, signal: AbortSignal) {
  return withWorkerLock(scope, async () => {
    try { await authorize(scope, signal) }
    catch (error) {
      if (error instanceof ApiError && error.status === 403) await restrictWorkerCopy(scope)
      throw error
    }
    const { owner, municipality } = scope
    const [orders, itineraries] = await Promise.all([
      collect((offset) => workerIncidents.list(municipality, false, offset, httpSignal(signal), undefined, 100, owner), 250),
      collect((offset) => routing.list(municipality, offset, true, httpSignal(signal), owner), 50),
    ])
    const details: OrderDetails[] = []
    const routes: ItineraryDetail[] = []
    for (const entry of orders) {
      try {
        const view = await orderDetails(scope, entry.id, signal)
        if (view.order.status === 'Assigned' || view.order.status === 'InProgress') details.push(view)
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error
      }
    }
    for (const route of itineraries) {
      try {
        const view = await routing.detail(municipality, route.id, true, httpSignal(signal), owner)
        if (view.itinerary.id === route.id && view.itinerary.municipalityId === municipality &&
            view.itinerary.workerId === owner && view.itinerary.state === 'Published' &&
            view.preview?.workerId === owner && view.preview.municipalityId === municipality) {
          const { saveToken: _, ...preview } = view.preview
          routes.push({ ...view, preview })
        }
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error
      }
    }
    await authorize(scope, signal)
    signal.throwIfAborted()
    await saveWorkerCopy(scope, label, details, routes)
  })
}

export function syncWorkerOrders(scope: WorkScope, signal: AbortSignal) {
  return withWorkerLock(scope, async () => {
    try { await authorize(scope, signal) }
    catch (error) {
      if (error instanceof ApiError && error.status === 403) await restrictWorkerCopy(scope)
      throw error
    }
    const { queue, routes } = await readWorkerCopy(scope)
    const blocked = new Set<string>()
    let synced = 0
    for (const item of queue) {
      signal.throwIfAborted()
      if (item.status === 'synced' || blocked.has(item.orderId)) continue
      if (item.status === 'conflict' || item.status === 'attention') {
        blocked.add(item.orderId)
        continue
      }
      let current: OrderDetails | undefined
      let markedSending = false
      try {
        current = await orderDetails(scope, item.orderId, signal)
        if (current.order.revision !== item.input.revision && !item.attempted) {
          await updateQueuedWork(item, 'conflict', currentChange(current), current)
          blocked.add(item.orderId)
          continue
        }
        await updateQueuedWork(item, 'sending')
        markedSending = true
        if (item.input.action === 'complete' && current.order.revision === item.input.revision && item.photo)
          await workerIncidents.uploadResolution(scope.municipality, item.orderId, item.input.revision, item.photo, AbortSignal.any([signal, AbortSignal.timeout(120_000)]), scope.owner)
        const order = await workerIncidents.update(scope.municipality, item.orderId, item.input, httpSignal(signal), item.id, scope.owner)
        if (order.id !== item.orderId || (!order.crewId && order.workerId !== scope.owner) || order.municipalityId !== scope.municipality ||
            order.incidentId !== current.order.incidentId || order.revision <= item.input.revision)
          throw new ApiConnectionError('Incident no confirmó la operación.')
        await updateQueuedWork(item, 'synced', undefined, current.order.revision > order.revision ? current : {
          ...current, order, latestObservation: order.revision === item.input.revision + 1
            ? item.input.observation || current.latestObservation : current.latestObservation,
        })
        synced++
      } catch (error) {
        if (signal.aborted) throw error
        const attempted = markedSending ? { ...item, attempted: true } : item
        if (error instanceof ApiError && error.status === 401) {
          await updateQueuedWork(attempted, 'retry', 'Inicia sesión con la misma cuenta para continuar.')
          throw error
        }
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
          await restrictWorkerCopy(scope, item.orderId)
          await updateQueuedWork(attempted, 'conflict', 'La orden ya no está disponible para tu cuenta en este municipio.')
        } else if (error instanceof ApiError && error.status === 409) {
          const latest = await orderDetails(scope, item.orderId, signal).catch(async (failure: unknown) => {
            if (failure instanceof ApiError && (failure.status === 403 || failure.status === 404))
              await restrictWorkerCopy(scope, item.orderId)
            return undefined
          })
          await updateQueuedWork(attempted, 'conflict', latest ? currentChange(latest) : error.message, latest)
        } else if (error instanceof ApiError && error.status < 500 && error.status !== 429) {
          await updateQueuedWork(attempted, 'attention', error.message)
        } else {
          await updateQueuedWork(attempted, 'retry', 'No se pudo confirmar el cambio. Puedes volver a sincronizar.')
        }
        blocked.add(item.orderId)
      }
    }
    let routesNeedRefresh = false
    if (routes.length && !signal.aborted) {
      try {
        const published = await collect((offset) => routing.list(scope.municipality, offset, true, httpSignal(signal), scope.owner), 50)
        await keepCurrentWorkerRoutes(scope, new Map(published
          .filter((item) => item.state === 'Published' && item.workerId === scope.owner && item.municipalityId === scope.municipality)
          .map((item) => [item.id, item.revision])))
      } catch (error) {
        if (error instanceof ApiError && error.status === 403) await restrictWorkerCopy(scope)
        routesNeedRefresh = true
      }
    }
    const { queue: finalQueue } = await readWorkerCopy(scope)
    return { synced, remaining: finalQueue.filter(({ status }) => status !== 'synced').length, routesNeedRefresh }
  })
}

function currentChange({ order }: OrderDetails) {
  return `La orden cambió en el servidor. Revisión ${order.revision}, estado ${orderStatuses[order.status]}, avance ${order.progress} %.`
}
