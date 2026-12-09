import { useSyncExternalStore } from 'react'
import { apiBase } from './http'
import { ApiConnectionError, ApiError } from './apiErrors'

export { ApiError } from './apiErrors'

type Grant = { accessToken: string; expiresIn: number; userId: string; sessionId: string }
type Session = Grant & { expiresAt: number }
export type UploadProgress = (loaded: number, total: number) => void
type RequestOptions = { idempotencyKey?: string; response?: 'blob'; onUploadProgress?: UploadProgress; owner?: string }
export const offlineOwnerKey = 'urbango-offline-owner'

export function offlineReportOwner() {
  try { return localStorage.getItem(offlineOwnerKey) ?? '' } catch { return '' }
}

export function closeOfflineReports() {
  try { localStorage.removeItem(offlineOwnerKey) } catch { /* Storage may be unavailable. */ }
}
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
  systemAdmin?: boolean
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
export type Staff = { userId: string; name: string; surname: string; email: string; role: MunicipalRole; isSuspended?: boolean }

let session: Session | null = null
let profile: Profile | null = null
let sessionRevision = 0
type SessionExit = 'expired' | 'password-changed'
let sessionExit: SessionExit | undefined
let refreshing: { previous: Session; promise: Promise<Session> } | null = null
const listeners = new Set<() => void>()
type BootstrapStatus = 'loading' | 'ready' | 'error'
let bootstrapStatus: BootstrapStatus = 'loading'
let restoreFlight: { revision: number; promise: Promise<void> } | null = null
const sessionChannel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('urbango-session-v1')

function setBootstrapStatus(value: BootstrapStatus) {
  bootstrapStatus = value
  listeners.forEach((listener) => listener())
}
export function useSessionStatus() {
  return useSyncExternalStore(subscribe, () => bootstrapStatus)
}

// A single cookie is shared by tabs. Serialize mutations to avoid replaying rotated tokens.
async function browserLock<T>(action: () => Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error('Usa un navegador actualizado en localhost o HTTPS.')
  return await navigator.locks.request('urbango-browser-session', action)
}

sessionChannel?.addEventListener('message', (event) => {
  if (event.data !== 'login' && event.data !== 'logout') return
  clearLocal(undefined, event.data === 'login')
  if (event.data === 'login') void restoreSession()
})

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function useAccount() {
  return useSyncExternalStore(subscribe, () => profile)
}
export function useSessionExit() {
  return useSyncExternalStore(subscribe, () => sessionExit)
}

function publishAccount(value: Profile | null) {
  profile = value
  if (value?.emailVerified) {
    try { localStorage.setItem(offlineOwnerKey, value.id) } catch { /* Offline storage is optional. */ }
  }
  listeners.forEach((listener) => listener())
}

export function updateAccount(value: Profile) {
  if (profile?.id === value.id) publishAccount(value)
}

function clearLocal(reason?: SessionExit, preserveOfflineOwner = false) {
  sessionRevision++
  session = null
  sessionExit = reason
  if (!preserveOfflineOwner) closeOfflineReports()
  publishAccount(null)
  setBootstrapStatus('ready')
}

export function clearSession(reason?: 'password-changed') {
  clearLocal(reason)
  sessionChannel?.postMessage('logout')
}

function uploadMultipart(
  url: string, method: string, body: FormData, headers: Record<string, string>,
  progress: UploadProgress, signal?: AbortSignal,
): Promise<Response> {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    const abort = () => request.abort()
    request.open(method, url)
    Object.entries(headers).forEach(([name, value]) => request.setRequestHeader(name, value))
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) progress(event.loaded, event.total)
    }
    request.onload = () => {
      if (!request.status) { reject(new Error('Network error')); return }
      resolve(new Response(request.status === 204 ? null : request.responseText, {
        status: request.status,
        headers: { 'content-type': request.getResponseHeader('content-type') ?? '' },
      }))
    }
    request.onerror = () => reject(new Error('Network error'))
    request.onabort = () => reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    request.onloadend = () => signal?.removeEventListener('abort', abort)
    signal?.addEventListener('abort', abort, { once: true })
    try { request.send(body) }
    catch (error) { signal?.removeEventListener('abort', abort); reject(error) }
  })
}

async function send<T>(
  path: string, method = 'GET', data?: unknown, token?: string, signal?: AbortSignal,
  options?: RequestOptions,
): Promise<T> {
  const multipart = data instanceof FormData
  const headers: Record<string, string> = {
    Accept: options?.response === 'blob' ? 'image/jpeg, image/png, image/webp, video/mp4, video/webm, application/problem+json' : 'application/json',
    ...(path.startsWith('/identity/browser/') ? { 'X-UrbanGo-Browser': '1' } : {}),
    ...(data === undefined || multipart ? {} : { 'Content-Type': 'application/json' }),
    ...(options?.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }
  let response: Response
  try {
    response = multipart && options?.onUploadProgress && typeof XMLHttpRequest !== 'undefined'
      ? await uploadMultipart(apiBase + path, method, data, headers, options.onUploadProgress, signal)
      : await fetch(apiBase + path, {
      method,
      cache: 'no-store',
      credentials: 'same-origin',
      ...(path.startsWith('/identity/browser/') ? { mode: 'same-origin' as const } : {}),
      signal,
      headers,
      ...(data === undefined ? {} : { body: multipart ? data : JSON.stringify(data) }),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiConnectionError('No se pudo conectar con UrbanGo.')
  }
  if (response.ok && options?.response === 'blob') return await response.blob() as T
  let content: string
  try { content = await response.text() }
  catch (error) {
    if (signal?.aborted) throw error
    throw new ApiConnectionError('Se interrumpió la respuesta de UrbanGo.')
  }
  let parsed: unknown = null
  if (content && response.headers.get('content-type')?.includes('json')) {
    try { parsed = JSON.parse(content) } catch { /* Handle invalid response below. */ }
  }
  if (!response.ok) {
    const problem = parsed as { title?: string; message?: string; reason?: string; errors?: Record<string, string[]> } | null
    const fields = problem?.errors ? Object.keys(problem.errors) : []
    const details = problem?.errors ? Object.values(problem.errors).flat().join(' ') : ''
    const messages: Record<number, string> = {
      401: 'Tu sesión ha expirado. Inicia sesión nuevamente.',
      403: 'No tienes autorización para esta operación.',
      429: 'Demasiadas solicitudes. Intenta más tarde.',
    }
    throw new ApiError(response.status, details || problem?.message || messages[response.status]
      || (path.startsWith('/incidents/') ? problem?.title : undefined)
      || `El servicio respondió con un error (${response.status}).`, problem?.reason, fields)
  }
  if (parsed === null && response.status !== 204) throw new Error('Respuesta inesperada del servicio.')
  return parsed as T
}

function grant(value: Grant): Session {
  if (!value.accessToken || !value.userId || !value.sessionId || !Number.isFinite(value.expiresIn) || value.expiresIn <= 0) {
    throw new Error('Respuesta de sesión incompleta.')
  }
  return { ...value, expiresAt: Date.now() + value.expiresIn * 1000 }
}

async function active(): Promise<Session> {
  const previous = session
  if (!previous) throw new ApiError(401, 'Tu sesión ha expirado. Inicia sesión nuevamente.')
  if (previous.expiresAt > Date.now() + 30000) return previous
  if (refreshing?.previous === previous) return refreshing.promise

  const promise = (async () => {
    try {
      return await browserLock(async () => {
        if (session !== previous) throw new ApiError(401, 'La sesión cambió.')
        const value = grant(await send<Grant>('/identity/browser/refresh', 'POST'))
        if (session !== previous) throw new ApiError(401, 'La sesión cambió.')
        if (value.userId !== previous.userId || value.sessionId !== previous.sessionId) {
          clearLocal()
          throw new ApiError(401, 'La sesión cambió. Vuelve a iniciar sesión.')
        }
        session = value
        return value
      })
    } catch (error) {
      if (session === previous && error instanceof ApiError && error.status === 401) clearLocal('expired')
      throw error
    } finally {
      if (refreshing?.previous === previous) refreshing = null
    }
  })()
  refreshing = { previous, promise }
  return promise
}

export async function authed<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal,
  options?: RequestOptions): Promise<T> {
  const revision = sessionRevision
  const current = await active()
  if (sessionRevision !== revision || (options?.owner && options.owner !== current.userId))
    throw new ApiError(401, 'La sesión cambió.')
  try {
    const value = await send<T>(path, method, data, current.accessToken, signal, options)
    if (sessionRevision !== revision) throw new ApiError(401, 'La sesión cambió.')
    return value
  } catch (error) {
    if (sessionRevision === revision && session === current && error instanceof ApiError && error.status === 401 && path.startsWith('/identity/')) {
      clearLocal('expired')
    }
    throw error
  }
}

export const publicPost = <T>(endpoint: string, data: unknown) => send<T>('/identity/' + endpoint, 'POST', data)

async function readProfile(next: Session): Promise<Profile> {
  const user = await send<Profile>('/identity/me', 'GET', undefined, next.accessToken, AbortSignal.timeout(12_000))
  if (!user.emailVerified || user.id !== next.userId) throw new ApiError(401, 'La sesión no es válida.')
  return user
}

export function restoreSession(): Promise<void> {
  const revision = sessionRevision
  if (restoreFlight?.revision === revision) return restoreFlight.promise
  setBootstrapStatus('loading')
  const promise = browserLock(async () => {
    if (sessionRevision !== revision) return
    const next = grant(await send<Grant>('/identity/browser/refresh', 'POST', undefined, undefined, AbortSignal.timeout(12_000)))
    const user = await readProfile(next)
    if (sessionRevision !== revision) return
    session = next
    sessionExit = undefined
    publishAccount(user)
    setBootstrapStatus('ready')
  }).catch((failure: unknown) => {
    if (sessionRevision !== revision) return
    if (failure instanceof ApiError && failure.status === 401) clearLocal()
    else setBootstrapStatus('error')
  }).finally(() => {
    if (restoreFlight?.revision === revision) restoreFlight = null
  })
  restoreFlight = { revision, promise }
  return promise
}

export async function login(email: string, password: string) {
  const revision = sessionRevision
  return browserLock(async () => {
    if (sessionRevision !== revision) throw new ApiError(401, 'La sesión cambió.')
    const next = grant(await send<Grant>('/identity/browser/login', 'POST', { email: email.trim(), password }))
    const user = await readProfile(next)
    if (sessionRevision !== revision) throw new ApiError(401, 'La sesión cambió.')
    sessionRevision++
    session = next
    sessionExit = undefined
    publishAccount(user)
    setBootstrapStatus('ready')
    sessionChannel?.postMessage('login')
    return user
  })
}

export async function logout() {
  const previous = session
  const revision = sessionRevision
  if (!previous) { clearSession(); return }
  return browserLock(async () => {
    if (sessionRevision !== revision) throw new ApiError(401, 'La sesión cambió.')
    await send('/identity/browser/logout', 'POST', { sessionId: previous.sessionId }, previous.accessToken)
    if (sessionRevision === revision) clearSession()
  })
}

export function staffPortals(user: Profile): ('admin' | MunicipalRole)[] {
  const portals: ('admin' | MunicipalRole)[] = []
  if (user.systemAdmin) portals.push('admin')
  for (const role of ['municipal', 'worker'] as const)
    if (user.municipalRoles.some((assignment) => assignment.role === role)) portals.push(role)
  return portals
}
