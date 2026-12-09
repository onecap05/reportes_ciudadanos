export function request<T>(value: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    value.onsuccess = () => resolve(value.result)
    value.onerror = () => reject(value.error)
  })
}

let opening: Promise<IDBDatabase> | undefined
function database() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('urbango-reports', 2)
    open.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) {
        const drafts = open.result.createObjectStore('drafts', { keyPath: ['owner', 'id'] })
        drafts.createIndex('owner', 'owner')
        open.result.createObjectStore('files', { keyPath: ['owner', 'draftId', 'id'] })
      }
      if (oldVersion < 2) {
        const meta = open.result.createObjectStore('workerMeta', { keyPath: ['owner', 'municipality'] })
        meta.createIndex('owner', 'owner')
        for (const name of ['workerOrders', 'workerRoutes', 'workerActivities', 'workerQueue']) {
          const store = open.result.createObjectStore(name, { keyPath: ['owner', 'municipality', 'id'] })
          store.createIndex('scope', ['owner', 'municipality'])
        }
      }
    }
    open.onsuccess = () => {
      open.result.onversionchange = () => { open.result.close(); opening = undefined }
      resolve(open.result)
    }
    open.onerror = () => reject(open.error)
    open.onblocked = () => {
      open.addEventListener('success', () => open.result.close())
      reject(new Error('Cierra otras pestañas de UrbanGo para actualizar el almacenamiento local.'))
    }
  }).catch((error: unknown) => { opening = undefined; throw error })
  return opening
}

export async function localTransaction<T>(stores: string[], mode: IDBTransactionMode, action: (tx: IDBTransaction) => Promise<T>) {
  const db = await database()
  const tx = db.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Se canceló el guardado local.'))
  })
  void done.catch(() => {})
  try {
    const value = await action(tx)
    await done
    return value
  } catch (error) {
    try { tx.abort() } catch { /* Already completed or aborted. */ }
    throw error
  }
}
