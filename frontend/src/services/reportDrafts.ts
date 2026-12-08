import type { Category } from '../types/civic'
import type { CitizenReport, ReportAddress, ReportInput } from './incidents'
import type { LocalEvidence } from '../features/incidents/evidenceFiles'
import type { ReportPosition } from '../features/incidents/reportLocation'
import type { UploadState } from '../features/incidents/evidenceUploads'

type EvidenceInfo = Omit<LocalEvidence, 'file'> & { size: number }
export type DraftFields = { title: string; description: string; category: Category | ''; selection?: ReportPosition; address: ReportAddress }
export type DraftStatus = 'draft' | 'pending' | 'sending' | 'evidence' | 'synced' | 'attention'
export type ReportDraft = DraftFields & {
  owner: string; id: string; key: string; revision: number; createdAt: number; updatedAt: number
  status: DraftStatus; files: EvidenceInfo[]; uploads: Partial<Record<number, UploadState>>
  input?: ReportInput; report?: CitizenReport; problem?: string; retryAt?: number; attempts?: number
}

type StoredFile = { owner: string; draftId: string; id: number; file: File }
const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel('urbango-drafts-v1') : undefined
const subscriptions = new Set<(owner: string, id: string) => void>()
channel?.addEventListener('message', ({ data }) => {
  if (typeof data?.owner === 'string' && typeof data.id === 'string')
    subscriptions.forEach((callback) => callback(data.owner, data.id))
})

export function watchDrafts(callback: (owner: string, id: string) => void) {
  subscriptions.add(callback)
  return () => { subscriptions.delete(callback) }
}

function notify(owner: string, id: string) {
  subscriptions.forEach((callback) => callback(owner, id))
  channel?.postMessage({ owner, id })
}

function request<T>(value: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    value.onsuccess = () => resolve(value.result)
    value.onerror = () => reject(value.error)
  })
}

let opening: Promise<IDBDatabase> | undefined
function database() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('urbango-reports', 1)
    open.onupgradeneeded = () => {
      const drafts = open.result.createObjectStore('drafts', { keyPath: ['owner', 'id'] })
      drafts.createIndex('owner', 'owner')
      open.result.createObjectStore('files', { keyPath: ['owner', 'draftId', 'id'] })
    }
    open.onsuccess = () => {
      open.result.onversionchange = () => { open.result.close(); opening = undefined }
      resolve(open.result)
    }
    open.onerror = () => reject(open.error)
    open.onblocked = () => { open.addEventListener('success', () => open.result.close()); reject(new Error('Cierra otras pestañas de UrbanGo para abrir los borradores.')) }
  }).catch((error: unknown) => { opening = undefined; throw error })
  return opening
}

async function transact<T>(mode: IDBTransactionMode, act: (drafts: IDBObjectStore, files: IDBObjectStore) => Promise<T>): Promise<T> {
  const db = await database()
  const transaction = db.transaction(['drafts', 'files'], mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
  const done = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('Se canceló el guardado local.'))
  })
  // The transaction can abort before its last request settles.
  void done.catch(() => {})
  try {
    const result = await act(transaction.objectStore('drafts'), transaction.objectStore('files'))
    await done
    return result
  } catch (error) {
    try { transaction.abort() } catch { /* Already completed or aborted. */ }
    throw error
  }
}

export function newDraft(owner: string, id: string): ReportDraft {
  const now = Date.now()
  return { owner, id, key: crypto.randomUUID(), revision: 0, createdAt: now, updatedAt: now, status: 'draft',
    title: '', description: '', category: '', address: {}, files: [], uploads: {} }
}

export function listDrafts(owner: string) {
  return transact('readonly', async (drafts) => {
    const result = await request<ReportDraft[]>(drafts.index('owner').getAll(owner))
    return result.sort((a, b) => b.updatedAt - a.updatedAt)
  })
}

export function readDraft(owner: string, id: string) {
  return transact('readonly', async (drafts, files) => {
    const draft = await request<ReportDraft | undefined>(drafts.get([owner, id]))
    if (!draft) return undefined
    const evidence: LocalEvidence[] = []
    // Completed records keep their folio and file inventory without holding the blobs.
    if (draft.status !== 'synced') {
      for (const item of draft.files) {
        const row = await request<StoredFile | undefined>(files.get([owner, id, item.id]))
        if (!row) throw new Error('Falta un archivo local. El borrador se conservó para que puedas revisar el problema.')
        evidence.push({ id: item.id, kind: item.kind, duration: item.duration, file: row.file })
      }
    }
    return { draft, evidence }
  })
}

export function readDraftRecord(owner: string, id: string) {
  return transact('readonly', (drafts) => request<ReportDraft | undefined>(drafts.get([owner, id])))
}

async function checkQuota(previous: ReportDraft, evidence: LocalEvidence[]) {
  const stored = new Set(previous.files.map(({ id }) => id))
  const added = evidence.reduce((bytes, item) => bytes + (stored.has(item.id) ? 0 : item.file.size), 0)
  if (added === 0) return
  const capacity = await navigator.storage?.estimate?.().catch(() => undefined)
  if (capacity?.quota !== undefined && capacity.usage !== undefined && added > capacity.quota - capacity.usage)
    throw new DOMException('No hay espacio suficiente para guardar los archivos.', 'QuotaExceededError')
}

export async function writeDraft(previous: ReportDraft, changes: Partial<ReportDraft>, evidence?: LocalEvidence[]) {
  if (evidence) await checkQuota(previous, evidence)
  const { owner, id } = previous
  const next = await transact('readwrite', async (drafts, files) => {
    const actual = await request<ReportDraft | undefined>(drafts.get([owner, id]))
    if ((actual?.revision ?? 0) !== previous.revision || (!actual && previous.revision > 0))
      throw new Error('El borrador cambió en otra pestaña. Vuelve a abrirlo antes de continuar.')
    const next: ReportDraft = { ...previous, ...changes, owner, id, key: previous.key,
      revision: previous.revision + 1, updatedAt: Date.now() }
    if (evidence) {
      const old = new Set(previous.files.map((item) => item.id))
      const current = new Set(evidence.map((item) => item.id))
      for (const item of evidence) if (!old.has(item.id))
        await request(files.put({ owner, draftId: id, id: item.id, file: item.file }))
      for (const item of previous.files) if (!current.has(item.id)) await request(files.delete([owner, id, item.id]))
      next.files = evidence.map(({ id, kind, duration, file }) => ({ id, kind, duration, size: file.size }))
    }
    if (next.status === 'synced')
      for (const item of next.files) await request(files.delete([owner, id, item.id]))
    await request(drafts.put(next))
    return next
  })
  notify(owner, id)
  return next
}

export async function removeDraft(owner: string, id: string) {
  await transact('readwrite', async (drafts, files) => {
    const draft = await request<ReportDraft | undefined>(drafts.get([owner, id]))
    if (!draft) return
    for (const item of draft.files) await request(files.delete([owner, id, item.id]))
    await request(drafts.delete([owner, id]))
  })
  notify(owner, id)
}
