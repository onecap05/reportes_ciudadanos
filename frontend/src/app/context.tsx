import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { connected } from '../services/http'
import { clearStorageKey, migrateStorageKey } from '../services/storage'
import { demo, type Session } from '../services/demo/store'
import { demoIds } from '../services/demo/seed'
import type { Municipality, PortalRole } from '../types/civic'
import { CheckCircle2, X } from 'lucide-react'

const sessionKey = 'urbango-demo-session'
const themeKey = 'urbango-theme'
const municipalityKey = 'urbango-municipality'
function loadSession(): Session | null {
  if (connected) return null
  try {
    const value =
      sessionStorage.getItem(migrateStorageKey(sessionStorage, sessionKey)) ??
      localStorage.getItem(migrateStorageKey(localStorage, sessionKey))
    const session = value ? (JSON.parse(value) as Session) : null
    return session &&
      session.role in demoIds &&
      demo.getSnapshot().profiles[session.id]
      ? session
      : null
  } catch {
    return null
  }
}
type Context = {
  dark: boolean
  toggleTheme: () => void
  session: Session | null
  setSession: (session: Session | null, remember?: boolean) => void
  switchDemo: (role: PortalRole) => void
  toast: (message: string) => void
  municipality: Municipality
  setMunicipality: (municipality: Municipality) => void
}
const CivicContext = createContext<Context | null>(null)
export function CivicProvider({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(
    () =>
      localStorage.getItem(migrateStorageKey(localStorage, themeKey)) ===
      'dark',
  )
  const [municipality, setMunicipality] = useState<Municipality>(() =>
    localStorage.getItem(migrateStorageKey(localStorage, municipalityKey)) ===
    'Coatepec'
      ? 'Coatepec'
      : 'Xalapa',
  )
  const [session, saveSession] = useState(loadSession)
  const [message, setMessage] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    localStorage.setItem(
      migrateStorageKey(localStorage, themeKey),
      dark ? 'dark' : 'light',
    )
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => {
    localStorage.setItem(
      migrateStorageKey(localStorage, municipalityKey),
      municipality,
    )
  }, [municipality])

  function setSession(value: Session | null, remember = false) {
    if (connected) return
    clearStorageKey(sessionStorage, sessionKey)
    clearStorageKey(localStorage, sessionKey)
    if (value)
      (remember ? localStorage : sessionStorage).setItem(
        sessionKey,
        JSON.stringify(value),
      )
    saveSession(value)
  }
  function toast(value: string) {
    clearTimeout(timer.current)
    setMessage(value)
    timer.current = setTimeout(() => setMessage(''), 4200)
  }
  return (
    <CivicContext.Provider
      value={{
        dark,
        toggleTheme: () => setDark((value) => !value),
        session,
        setSession,
        switchDemo: (role) => setSession({ role, id: demoIds[role] }),
        toast,
        municipality,
        setMunicipality,
      }}
    >
      <div className={dark ? 'app dark' : 'app'}>
        {children}
        <div className="toast-region" role="status" aria-live="polite">
          {message && (
            <div className="toast">
              <CheckCircle2 />
              <div>
                <b>Listo</b>
                <span>{message}</span>
              </div>
              <button
                aria-label="Cerrar notificación"
                onClick={() => setMessage('')}
              >
                <X />
              </button>
            </div>
          )}
        </div>
      </div>
    </CivicContext.Provider>
  )
}
export function useCivic() {
  const value = useContext(CivicContext)
  if (!value) throw new Error('CivicProvider es obligatorio.')
  return value
}
export function useDemo() {
  return useSyncExternalStore(demo.subscribe, demo.getSnapshot)
}
export function useNotices() {
  const { session, municipality } = useCivic()
  const { notices, incidents, settings, profiles } = useDemo()
  if (
    session &&
    (session.role === 'municipal'
      ? !settings[municipality].alerts
      : !profiles[session.id]?.updates)
  )
    return []
  return session
    ? notices.filter((notice) => {
        if (
          notice.role !== session.role ||
          (notice.recipient && notice.recipient !== session.id)
        )
          return false
        return (
          session.role !== 'municipal' ||
          !notice.folio ||
          incidents.some(
            (incident) =>
              incident.folio === notice.folio &&
              incident.municipality === municipality,
          )
        )
      })
    : []
}
