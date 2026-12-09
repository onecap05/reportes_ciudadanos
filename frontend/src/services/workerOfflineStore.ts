import type { OrderDetails, WorkOrder, WorkUpdate } from './incidents'
import type { ItineraryDetail } from './routing'
import { localTransaction, request } from './localDatabase'

export type WorkScope = { owner: string; municipality: string }
export type WorkEdit = { action: WorkUpdate['action']; observation: string; progress?: number; photo?: File }
export type QueueStatus = 'pending' | 'sending' | 'synced' | 'conflict' | 'retry' | 'attention'
type Scoped = WorkScope & { id: string }
type Activity = Scoped & { orderId: string; input: WorkUpdate; createdAt: number; photo?: File }
type QueueEntry = Scoped & { status: QueueStatus; message?: string; attempted?: boolean }
export type QueuedWork = Activity & QueueEntry
export type DownloadMeta = WorkScope & { label: string; downloadedAt: number; syncedAt?: number; revoked?: boolean }
type StoredOrder = Scoped & { details: OrderDetails }
type StoredRoute = Scoped & { view: ItineraryDetail }
const stores = ['workerMeta', 'workerOrders', 'workerRoutes', 'workerActivities', 'workerQueue']

const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel('urbango-worker-offline-v1') : undefined
const listeners = new Set<(scope: WorkScope) => void>()
channel?.addEventListener('message', ({ data }) => {
  if (typeof data?.owner === 'string' && typeof data.municipality === 'string')
    listeners.forEach((listener) => listener(data))
})

export function watchWorkerCopies(listener: (scope: WorkScope) => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function scopeKey({ owner, municipality }: WorkScope) { return [owner, municipality] }
function key(scope: WorkScope, id: string) { return [...scopeKey(scope), id] }

function records<T>(tx: IDBTransaction, name: string, scope: WorkScope) {
  return request<T[]>(tx.objectStore(name).index('scope').getAll(scopeKey(scope)))
}

async function pendingQueue(tx: IDBTransaction, scope: WorkScope) {
  const entries = await records<QueueEntry>(tx, 'workerQueue', scope)
  const status = new Map(entries.map((item) => [item.id, item]))
  const activities = await records<Activity>(tx, 'workerActivities', scope)
  return activities.flatMap((activity): QueuedWork[] => {
    const entry = status.get(activity.id)
    return entry ? [{ ...activity, ...entry }] : []
  }).sort((a, b) => a.input.revision - b.input.revision || a.createdAt - b.createdAt || a.id.localeCompare(b.id))
}

export function listWorkerCopies(owner: string) {
  return localTransaction(['workerMeta'], 'readonly', (tx) => request<DownloadMeta[]>(tx.objectStore('workerMeta').index('owner').getAll(owner)))
}

export function readWorkerCopy(scope: WorkScope) {
  return localTransaction(stores, 'readonly', async (tx) => ({
    meta: await request<DownloadMeta | undefined>(tx.objectStore('workerMeta').get(scopeKey(scope))),
    orders: (await records<StoredOrder>(tx, 'workerOrders', scope)).map(({ details }) => details),
    routes: (await records<StoredRoute>(tx, 'workerRoutes', scope)).map(({ view }) => view),
    queue: await pendingQueue(tx, scope),
  }))
}

async function write<T>(scope: WorkScope, action: (tx: IDBTransaction) => Promise<T>) {
  const value = await localTransaction(stores, 'readwrite', action)
  const { owner, municipality } = scope
  const changed = { owner, municipality }
  listeners.forEach((listener) => listener(changed))
  channel?.postMessage(changed)
  return value
}

function clearStore(tx: IDBTransaction, store: string, scope: WorkScope) {
  return request(tx.objectStore(store).delete(IDBKeyRange.bound(key(scope, ''), key(scope, '\uffff'))))
}

export function saveWorkerCopy(scope: WorkScope, label: string, orders: OrderDetails[], routes: ItineraryDetail[]) {
  return write(scope, async (tx) => {
    const meta = await request<DownloadMeta | undefined>(tx.objectStore('workerMeta').get(scopeKey(scope)))
    await clearStore(tx, 'workerOrders', scope)
    await clearStore(tx, 'workerRoutes', scope)
    for (const details of orders)
      await request(tx.objectStore('workerOrders').put({ ...scope, id: details.order.id, details }))
    for (const view of routes)
      await request(tx.objectStore('workerRoutes').put({ ...scope, id: view.itinerary.id, view }))
    await request(tx.objectStore('workerMeta').put({ ...scope, label, downloadedAt: Date.now(), syncedAt: meta?.syncedAt }))
  })
}

export function clearWorkerCopy(scope: WorkScope) {
  return write(scope, async (tx) => {
    for (const store of stores.slice(1)) await clearStore(tx, store, scope)
    await request(tx.objectStore('workerMeta').delete(scopeKey(scope)))
  })
}

export function restrictWorkerCopy(scope: WorkScope, orderId?: string) {
  return write(scope, async (tx) => {
    await clearStore(tx, 'workerRoutes', scope)
    if (orderId) {
      await request(tx.objectStore('workerOrders').delete(key(scope, orderId)))
    } else {
      await clearStore(tx, 'workerOrders', scope)
      const meta = await request<DownloadMeta | undefined>(tx.objectStore('workerMeta').get(scopeKey(scope)))
      if (meta) await request(tx.objectStore('workerMeta').put({ ...meta, revoked: true }))
    }
  })
}

export function keepCurrentWorkerRoutes(scope: WorkScope, revisions: Map<string, number>) {
  return write(scope, async (tx) => {
    for (const row of await records<StoredRoute>(tx, 'workerRoutes', scope)) {
      if (revisions.get(row.id) !== row.view.itinerary.revision)
        await request(tx.objectStore('workerRoutes').delete(key(scope, row.id)))
    }
  })
}

export function applyWorkEdit(order: WorkOrder, input: WorkUpdate): WorkOrder {
  if (order.revision !== input.revision) throw new Error('La revisión guardada cambió. Revisa la orden antes de preparar otro cambio.')
  if (input.observation && input.observation.length > 1000) throw new Error('La observación debe tener hasta 1000 caracteres.')
  if (input.action === 'start' ? order.status !== 'Assigned' : order.status !== 'InProgress')
    throw new Error('La orden no permite esta acción en su estado actual.')
  if (input.action === 'progress' && (!Number.isInteger(input.progress) || input.progress < order.progress || input.progress > 99))
    throw new Error('Introduce un avance entre el registrado y 99 %.')
  return { ...order, revision: order.revision + 1, status: input.action === 'complete' ? 'Completed' : 'InProgress',
    progress: input.action === 'complete' ? 100 : input.action === 'progress' ? input.progress : order.progress }
}

export function projectedOrder(order: WorkOrder, queue: QueuedWork[]) {
  let result = order
  for (const change of queue.filter((item) => item.orderId === order.id && item.status !== 'synced')) {
    if (change.status === 'conflict' || change.status === 'attention' || change.input.revision !== result.revision)
      return { order: result, blocked: true }
    result = applyWorkEdit(result, change.input)
  }
  return { order: result, blocked: false }
}

export function enqueueWork(scope: WorkScope, order: WorkOrder, edit: WorkEdit) {
  return write(scope, async (tx) => {
    const row = await request<StoredOrder | undefined>(tx.objectStore('workerOrders').get(key(scope, order.id)))
    if (!row) throw new Error('Descarga esta orden para preparar cambios sin conexión.')
    const current = projectedOrder(row.details.order, await pendingQueue(tx, scope))
    if (current.blocked || current.order.revision !== order.revision)
      throw new Error('La copia local cambió. Revisa los cambios pendientes de esta orden.')
    const base = { revision: order.revision, observation: edit.observation.trim() }
    const input: WorkUpdate = edit.action === 'progress'
      ? { ...base, action: edit.action, progress: edit.progress ?? NaN } : { ...base, action: edit.action }
    applyWorkEdit(current.order, input)
    if (edit.action === 'complete' && !edit.photo && !(order.resolutionPhotoId && order.resolutionPhotoRevision === order.revision))
      throw new Error('Selecciona la foto de la reparación antes de guardar la finalización.')
    const id = crypto.randomUUID()
    await request(tx.objectStore('workerActivities').add({ ...scope, id, orderId: order.id, input, createdAt: Date.now(), ...(edit.photo ? { photo: edit.photo } : {}) }))
    await request(tx.objectStore('workerQueue').add({ ...scope, id, status: 'pending' }))
  })
}

export function updateQueuedWork(item: QueuedWork, status: QueueStatus, message?: string, details?: OrderDetails) {
  return write(item, async (tx) => {
    const { owner, municipality, id } = item
    await request(tx.objectStore('workerQueue').put({ owner, municipality, id, status, message,
      attempted: item.attempted || status === 'sending' }))
    if (details) await request(tx.objectStore('workerOrders').put({ owner, municipality, id: item.orderId, details }))
    if (status === 'synced') {
      const activity = await request<Activity | undefined>(tx.objectStore('workerActivities').get(key(item, id)))
      if (activity?.photo) { delete activity.photo; await request(tx.objectStore('workerActivities').put(activity)) }
      const meta = await request<DownloadMeta | undefined>(tx.objectStore('workerMeta').get(scopeKey(item)))
      if (meta) await request(tx.objectStore('workerMeta').put({ ...meta, syncedAt: Date.now() }))
    }
  })
}

export function discardWorkAndDependents(item: QueuedWork) {
  return write(item, async (tx) => {
    const queue = await pendingQueue(tx, item)
    for (const change of queue) {
      if (change.orderId !== item.orderId || change.input.revision < item.input.revision || change.status === 'synced') continue
      await request(tx.objectStore('workerQueue').delete(key(item, change.id)))
      await request(tx.objectStore('workerActivities').delete(key(item, change.id)))
    }
  })
}
