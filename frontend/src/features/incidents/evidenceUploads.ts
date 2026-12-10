import { citizenError } from './citizenFeedback'
import type { UploadProgress } from '../../services/connectedAccount'
import type { LocalEvidence } from './evidenceFiles'

export type UploadState =
  | { state: 'uploading'; percent?: number }
  | { state: 'saved' }
  | { state: 'error'; error: string }

export async function uploadPendingEvidence(
  items: LocalEvidence[],
  states: Partial<Record<number, UploadState>>,
  upload: (item: LocalEvidence, progress: UploadProgress, signal: AbortSignal) => Promise<unknown>,
  update: (id: number, state: UploadState) => void,
  signal: AbortSignal,
  settle?: (id: number, state: UploadState, failure?: unknown) => Promise<void>,
) {
  for (const item of items) {
    const { id } = item
    if (signal.aborted) return
    if (states[id]?.state === 'saved') continue
    update(id, { state: 'uploading' })
    let result: UploadState = { state: 'saved' }
    let uploadFailure: unknown
    try {
      await upload(item, (loaded, total) => {
        if (!signal.aborted && total > 0) {
          update(id, { state: 'uploading', percent: Math.floor(100 * Math.min(loaded, total) / total) })
        }
      }, signal)
    } catch (failure) {
      uploadFailure = failure
      result = { state: 'error', error: citizenError(failure, item.publiclyVisible
        ? 'No pudimos completar la publicación de este archivo. Puedes reintentar con el mismo folio.'
        : 'No pudimos guardar este archivo. Puedes reintentar sin crear otro reporte.') }
    }
    if (signal.aborted) return
    await settle?.(id, result, uploadFailure)
    update(id, result)
  }
}
