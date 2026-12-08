import { useSyncExternalStore } from 'react'

function subscribe(callback: () => void) {
  window.addEventListener('online', callback)
  window.addEventListener('offline', callback)
  return () => {
    window.removeEventListener('online', callback)
    window.removeEventListener('offline', callback)
  }
}

export function useNetworkHint() {
  return useSyncExternalStore(subscribe, () => navigator.onLine)
}

type InstallEvent = Event & { prompt: () => Promise<unknown> }
let installation: InstallEvent | undefined
const installListeners = new Set<() => void>()

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    installation = event as InstallEvent
    installListeners.forEach((notify) => notify())
  })
  window.addEventListener('appinstalled', () => {
    installation = undefined
    installListeners.forEach((notify) => notify())
  })
}

export function useInstallPrompt() {
  const event = useSyncExternalStore((notify) => {
    installListeners.add(notify)
    return () => { installListeners.delete(notify) }
  }, () => installation)
  return event && (() => {
    installation = undefined
    installListeners.forEach((notify) => notify())
    void event.prompt().catch(() => {})
  })
}
