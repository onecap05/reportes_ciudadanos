import { useSyncExternalStore } from 'react'
import { apiBase } from './http'

type Grant = { accessToken: string; refreshToken: string; expiresIn: number }
type Session = Grant & { expiresAt: number }
export type MunicipalRole = 'municipal' | 'worker'
export type RoleAssignment = { municipalityId: string; role: MunicipalRole }
export type Profile = {
  id: string
  name: string
  surname: string
  email: string
  emailVerified: boolean
  preferredMunicipalityId: string | null
  updates: boolean
  municipalRoles: RoleAssignment[]
}
export type Notice = {
  id: string
  incidentId: string
  municipalityId: string
  kind: string
  title: string
  message: string
  createdAt: string
  readAt: string | null
}
export type Staff = { userId: string; name: string; surname: string; email: string; role: MunicipalRole }

let session: Session | null = null
let profile: Profile | null = null
let sessionRevision = 0
let refreshing: { previous: Session; promise: Promise<Session> } | null = null
const listeners = new Set<() => void>()

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function useAccount() {
  return useSyncExternalStore(subscribe, () => profile)
}

function publishAccount(value: Profile | null) {
  profile = value
  listeners.forEach((listener) => listener())
}

export function updateAccount(value: Profile) {
  if (profile?.id === value.id) publishAccount(value)
}

export function clearSession() {
  sessionRevision++
  session = null
  publishAccount(null)
}

async function send<T>(
  path: string, method = 'GET', data?: unknown, token?: string, signal?: AbortSignal,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(apiBase + path, {
      method,
      cache: 'no-store',
      signal,
      headers: {
        Accept: 'application/json',
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error('No se pudo conectar con UrbanGo.')
  }
  const content = await response.text()
  let parsed: unknown = null
  if (content && response.headers.get('content-type')?.includes('json')) {
    try { parsed = JSON.parse(content) } catch { /* Handle invalid response below. */ }
  }
  if (!response.ok) {
    const problem = parsed as { message?: string; errors?: Record<string, string[]> } | null
    const details = problem?.errors ? Object.values(problem.errors).flat().join(' ') : ''
    const messages: Record<number, string> = {
      401: 'La sesión ya no es válida. Inicia sesión nuevamente.',
      403: 'No tienes autorización para esta operación.',
      429: 'Demasiadas solicitudes. Intenta más tarde.',
    }
    throw new ApiError(response.status, details || problem?.message || messages[response.status]
      || `El servicio respondió con un error (${response.status}).`)
  }
  if (parsed === null && response.status !== 204) throw new Error('Respuesta inesperada del servicio.')
  return parsed as T
}

function grant(value: Grant): Session {
  if (!value.accessToken || !value.refreshToken || !Number.isFinite(value.expiresIn)) {
    throw new Error('Respuesta de sesión incompleta.')
  }
  return { ...value, expiresAt: Date.now() + value.expiresIn * 1000 }
}

async function active(): Promise<Session> {
  const previous = session
  if (!previous) throw new ApiError(401, 'Inicia sesión nuevamente.')
  if (previous.expiresAt > Date.now() + 30000) return previous
  if (refreshing?.previous === previous) return refreshing.promise

  const promise = (async () => {
    try {
      const value = grant(await send<Grant>('/identity/refresh', 'POST', { refreshToken: previous.refreshToken }))
      if (session !== previous) throw new ApiError(401, 'La sesión cambió.')
      session = value
      return value
    } catch (error) {
      if (session === previous && error instanceof ApiError && error.status === 401) clearSession()
      throw error
    } finally {
      if (refreshing?.previous === previous) refreshing = null
    }
  })()
  refreshing = { previous, promise }
  return promise
}

export async function authed<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal): Promise<T> {
  const revision = sessionRevision
  const current = await active()
  if (sessionRevision !== revision) throw new ApiError(401, 'La sesión cambió.')
  try {
    const value = await send<T>(path, method, data, current.accessToken, signal)
    if (sessionRevision !== revision) throw new ApiError(401, 'La sesión cambió.')
    return value
  } catch (error) {
    if (sessionRevision === revision && session === current && error instanceof ApiError && error.status === 401 && path.startsWith('/identity/')) {
      clearSession()
    }
    throw error
  }
}

export const publicPost = <T>(endpoint: string, data: unknown) => send<T>('/identity/' + endpoint, 'POST', data)

export async function login(email: string, password: string) {
  const revision = sessionRevision
  const next = grant(await publicPost<Grant>('login', { email: email.trim(), password }))
  const user = await send<Profile>('/identity/me', 'GET', undefined, next.accessToken)
  if (!user.emailVerified) throw new ApiError(403, 'Verifica tu correo antes de iniciar sesión.')
  if (sessionRevision !== revision) throw new ApiError(401, 'La sesión cambió.')
  sessionRevision++
  session = next
  publishAccount(user)
  return user
}

export async function logout() {
  const revision = sessionRevision
  await authed('/identity/logout', 'POST')
  if (sessionRevision === revision) clearSession()
}

export function defaultPortal(user: Profile) {
  const roles = user.municipalRoles
  return roles.some(({ role }) => role === 'municipal') ? 'municipal'
    : roles.some(({ role }) => role === 'worker') ? 'worker' : 'citizen'
}
