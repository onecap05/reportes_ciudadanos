import { uploadPendingEvidence, type UploadState } from '../features/incidents/evidenceUploads'
import { citizenError } from '../features/incidents/citizenFeedback'
import { ApiConnectionError, ApiError } from './apiErrors'
import { authed, type Profile } from './connectedAccount'
import { citizenIncidents } from './incidents'
import { listDrafts, readDraft, writeDraft } from './reportDrafts'

export function withDraftLock<T>(owner: string, id: string, action: () => Promise<T>) {
  if (!navigator.locks) throw new Error('Este navegador no permite iniciar un envío seguro. Abre UrbanGo en un navegador actualizado.')
  return navigator.locks.request(`urbango-report/${owner}/${id}`, { ifAvailable: true }, (lock) => {
    if (!lock) throw new ApiError(409, 'Este reporte ya se está procesando en otra pestaña.')
    return action()
  })
}

export function retryDelay(attempts: number) {
  return Math.min(300_000, 5_000 * 2 ** Math.min(6, Math.max(0, attempts - 1)))
}

function canRetry(error: unknown) {
  return error instanceof ApiConnectionError || error instanceof ApiError && (error.status === 429 || error.status >= 500)
    || error instanceof DOMException && error.name === 'TimeoutError'
}

function requestWakeUp() {
  if (!navigator.serviceWorker?.controller) return
  void navigator.serviceWorker.ready.then((registration) =>
    (registration as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } })
      .sync?.register('urbango-report-retry')).catch(() => {})
}

export function syncReportDraft(
  owner: string, id: string, signal: AbortSignal,
  progress: (id: number, state: UploadState) => void = () => {},
) {
  return withDraftLock(owner, id, async () => {
    const snapshot = await readDraft(owner, id)
    if (!snapshot?.draft.input || snapshot.draft.status === 'synced') return
    let { draft } = snapshot
    const { input } = snapshot.draft
    const attempts = (draft.attempts ?? 0) + 1
    draft = await writeDraft(draft, { status: 'sending', problem: undefined, retryAt: undefined, attempts })
    try {
      const account = await authed<Profile>('/identity/me', 'GET', undefined,
        AbortSignal.any([signal, AbortSignal.timeout(12_000)]), { owner })
      if (account.id !== owner || !account.emailVerified) throw new ApiError(401, 'Comprueba tu sesión.')
      if (!draft.report) {
        const report = await citizenIncidents.create(input, draft.key, AbortSignal.any([signal, AbortSignal.timeout(30_000)]), owner)
        if (!report?.id?.trim() || !report?.folio?.trim()) throw new ApiConnectionError('Incident no confirmó el folio.')
        // Keep the server receipt even if the user navigated away during the request.
        draft = await writeDraft(draft, { report })
      }
      const reportId = draft.report!.id
      let needsRetry = false
      await uploadPendingEvidence(snapshot.evidence, draft.uploads, async ({ id, file, kind, publiclyVisible }, update, uploadSignal) => {
        const publish = kind === 'image' && publiclyVisible === true
        let evidenceId = publish ? draft.uploadedPhotoIds?.[id] : undefined
        if (!evidenceId) {
          const uploaded = await citizenIncidents.upload(reportId, file, update,
            AbortSignal.any([uploadSignal, AbortSignal.timeout(240_000)]), owner)
          if (!publish) return
          if (!uploaded.id) throw new ApiConnectionError('No se confirmó el identificador de la fotografía.')
          evidenceId = uploaded.id
          // A failed publication can be retried without uploading a second copy of the photo.
          draft = await writeDraft(draft, { uploadedPhotoIds: { ...draft.uploadedPhotoIds, [id]: evidenceId } })
        }
        const result = await citizenIncidents.setPhotoPublication(reportId, evidenceId, true,
          AbortSignal.any([uploadSignal, AbortSignal.timeout(30_000)]), owner)
        if (result.publiclyVisible !== true) throw new ApiConnectionError('No se confirmó la publicación de la fotografía.')
      },
      progress, signal, async (fileId, state, failure) => {
        needsRetry ||= canRetry(failure)
        draft = await writeDraft(draft, { uploads: { ...draft.uploads, [fileId]: state } })
      })
      signal.throwIfAborted()
      if (snapshot.evidence.every(({ id: fileId }) => draft.uploads[fileId]?.state === 'saved')) {
        await writeDraft(draft, { status: 'synced', retryAt: undefined })
      } else {
        await writeDraft(draft, { status: 'evidence', retryAt: needsRetry ? Date.now() + retryDelay(attempts) : undefined,
          problem: 'El reporte está registrado. Revisa las evidencias pendientes.' })
        if (needsRetry) requestWakeUp()
      }
    } catch (failure) {
      const retry = signal.aborted || canRetry(failure)
      await writeDraft(draft, { status: draft.report ? 'evidence' : retry ? 'pending' : 'attention',
        retryAt: retry ? Date.now() + retryDelay(attempts) : undefined,
        problem: citizenError(failure, 'No pudimos confirmar el envío. Reintenta para comprobar el resultado con la misma clave.') })
      if (retry) requestWakeUp()
    }
  })
}

export function startReportRetries(owner: string) {
  const controller = new AbortController()
  let running = false
  async function retry() {
    if (controller.signal.aborted || running || !navigator.onLine || document.visibilityState === 'hidden') return
    running = true
    try {
      for (const draft of await listDrafts(owner)) {
        if (controller.signal.aborted) break
        if (!draft.input || draft.status === 'synced') continue
        if (draft.retryAt !== undefined ? draft.retryAt <= Date.now() : draft.status === 'pending' || draft.status === 'sending')
          await syncReportDraft(owner, draft.id, controller.signal).catch(() => {})
      }
    } catch { /* The drafts screen provides storage diagnostics. */ }
    finally { running = false }
  }
  const timer = window.setInterval(() => void retry(), 15_000)
  const wake = () => void retry()
  const message = (event: MessageEvent) => { if (event.data === 'urbango-report-retry') wake() }
  window.addEventListener('online', wake)
  document.addEventListener('visibilitychange', wake)
  navigator.serviceWorker?.addEventListener('message', message)
  wake()
  return () => {
    controller.abort()
    window.clearInterval(timer)
    window.removeEventListener('online', wake)
    document.removeEventListener('visibilitychange', wake)
    navigator.serviceWorker?.removeEventListener('message', message)
  }
}
