import { useEffect, useRef, useState } from 'react'
import { readDraftRecord, watchDrafts, writeDraft, type DraftFields, type ReportDraft } from '../../services/reportDrafts'
import type { LocalEvidence } from './evidenceFiles'

export function useReportDraft(initial: ReportDraft, fields: DraftFields, evidence: LocalEvidence[]) {
  const record = useRef(initial)
  const [saved, setSaved] = useState(initial)
  const [problem, setProblem] = useState('')
  const queue = useRef(Promise.resolve())
  const latest = useRef({ fields, evidence })
  latest.current = { fields, evidence }
  const signature = (value: DraftFields, files: Pick<LocalEvidence, 'id' | 'duration' | 'publiclyVisible'>[]) =>
    JSON.stringify([value.title, value.description, value.category, value.selection, value.address,
      files.map(({ id, duration, publiclyVisible }) => [id, duration, publiclyVisible === true])])
  const persisted = useRef(signature(initial, initial.files))
  const version = signature(fields, evidence)

  function flush(changes?: Partial<ReportDraft>) {
    const operation = queue.current.then(async () => {
      if (record.current.input) return record.current
      const current = latest.current
      const key = signature(current.fields, current.evidence)
      if (changes || key !== persisted.current) {
        record.current = await writeDraft(record.current, { ...current.fields, ...changes }, current.evidence)
        persisted.current = key
        setSaved(record.current)
      }
      setProblem('')
      return record.current
    }).catch((error: unknown) => {
      setProblem(error instanceof DOMException && error.name === 'QuotaExceededError'
        ? 'No hay espacio para guardar todos los archivos de este borrador. Libera espacio o retira archivos y vuelve a seleccionarlos más tarde.'
        : 'No se pudieron guardar los cambios en este dispositivo. Si abriste el borrador en otra pestaña, revisa allí la versión guardada.')
      throw error
    })
    queue.current = operation.then(() => {}, () => {})
    return operation
  }

  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => {
    if (version === persisted.current || saved.input) return
    const timer = window.setTimeout(() => void flushRef.current().catch(() => {}), 400)
    return () => window.clearTimeout(timer)
  }, [version, saved.input])

  useEffect(() => {
    const flushPending = () => { void flushRef.current().catch(() => {}) }
    const hidden = () => { if (document.visibilityState === 'hidden') flushPending() }
    const warn = (event: BeforeUnloadEvent) => {
      if (record.current.input || persisted.current === signature(latest.current.fields, latest.current.evidence)) return
      event.preventDefault()
      event.returnValue = ''
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('beforeunload', warn)
    const unwatch = watchDrafts((owner, id) => {
      if (owner !== initial.owner || id !== initial.id || !record.current.input) return
      void readDraftRecord(owner, id).then((value) => {
        if (value && value.revision > record.current.revision) {
          record.current = value
          setSaved(value)
        }
      }).catch(() => {})
    })
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('beforeunload', warn)
      unwatch()
      flushPending()
    }
  }, [initial.owner, initial.id])

  return { saved, flush, problem, dirty: version !== persisted.current }
}
