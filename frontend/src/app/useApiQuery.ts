import { useEffect, useEffectEvent, useState } from 'react'

type QueryState<T> =
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: unknown }

export function useApiQuery<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; attempt: number; value: QueryState<T> }>()
  const request = useEffectEvent(load)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    void request(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ key, attempt, value: { status: 'success', data } })
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({ key, attempt, value: { status: 'error', error } })
      },
    )
    return () => controller.abort()
  }, [key, attempt])

  const state: QueryState<T> = result?.key === key && result.attempt === attempt ? result.value : { status: 'loading' }
  return { state, retry: () => setAttempt((value) => value + 1) }
}
