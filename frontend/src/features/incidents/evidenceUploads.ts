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
  upload: (file: File, progress: UploadProgress, signal: AbortSignal) => Promise<unknown>,
  update: (id: number, state: UploadState) => void,
  signal: AbortSignal,
) {
  for (const { id, file } of items) {
    if (signal.aborted) return
    if (states[id]?.state === 'saved') continue
    update(id, { state: 'uploading' })
    try {
      await upload(file, (loaded, total) => {
        if (!signal.aborted && total > 0) {
          update(id, { state: 'uploading', percent: Math.floor(100 * Math.min(loaded, total) / total) })
        }
      }, signal)
      if (!signal.aborted) update(id, { state: 'saved' })
    } catch (failure) {
      if (!signal.aborted) update(id, { state: 'error',
        error: citizenError(failure, 'No pudimos guardar este archivo. Puedes reintentar sin crear otro reporte.') })
    }
  }
}
