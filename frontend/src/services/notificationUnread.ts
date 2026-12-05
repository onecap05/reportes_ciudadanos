import { useEffect, useState } from 'react'
import { authed, useAccount, type Notice } from './connectedAccount'

const inboxChanged = 'urbango:notification-inbox-changed'

export function notifyInboxChanged() {
  window.dispatchEvent(new Event(inboxChanged))
}

// Each mounted portal queries only its own account and, when applicable, municipality.
// One unread item is sufficient; no separate count endpoint or local token storage.
export function useUnreadNotifications(municipalityId?: string) {
  const accountId = useAccount()?.id
  const key = accountId ? `${accountId}/${municipalityId ?? 'all'}` : ''
  const [snapshot, setSnapshot] = useState<{ key: string; unread: boolean | null } | null>(null)

  useEffect(() => {
    if (!key) return
    let disposed = false
    let pending: AbortController | undefined
    const refresh = () => {
      if (disposed || document.visibilityState === 'hidden') return
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      const params = new URLSearchParams({ unreadOnly: 'true', limit: '1' })
      if (municipalityId) params.set('municipalityId', municipalityId)
      void authed<Notice[]>(`/notifications/inbox?${params}`, 'GET', undefined, controller.signal).then(
        (items) => {
          if (!disposed && !controller.signal.aborted) setSnapshot({ key, unread: items.length > 0 })
        },
        () => {
          if (!disposed && !controller.signal.aborted) setSnapshot({ key, unread: null })
        },
      )
    }
    refresh()
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener(inboxChanged, refresh)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      disposed = true
      pending?.abort()
      window.clearInterval(timer)
      window.removeEventListener(inboxChanged, refresh)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [key, municipalityId])

  return key && snapshot?.key === key ? snapshot.unread : null
}
