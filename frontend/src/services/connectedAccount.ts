import { connected } from './http'

const base = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/$/, '')
type Grant = { accessToken: string; refreshToken: string; expiresIn: number }
type Session = Grant & { expiresAt: number }
let session: Session | null = null
let refreshing: Promise<Session> | null = null
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export const hasSession = () => session !== null
export function clearSession() { session = null }
async function send<T>(path: string, method = 'GET', data?: unknown, token?: string): Promise<T> {
  if (!connected) throw new Error('Activa el modo conectado.')
  const response = await fetch(base + path, {
    method, cache: 'no-store',
    headers: { Accept: 'application/json', ...(data === undefined ? {} : {'Content-Type':'application/json'}), ...(token ? {Authorization: `Bearer ${token}`} : {}) },
    ...(data === undefined ? {} : {body: JSON.stringify(data)}),
  })
  const content = await response.text()
  let parsed: unknown = null
  if (content && response.headers.get('content-type')?.includes('json')) {
    try { parsed = JSON.parse(content) } catch { /* malformed response */ }
  }
  if (!response.ok) {
    const problem = parsed as {message?:string; errors?:Record<string,string[]>} | null
    const errors = problem?.errors ? Object.values(problem.errors).flat().join(' ') : ''
    throw new ApiError(response.status, errors || problem?.message || (response.status === 401 ? 'Credenciales incorrectas o sesión no válida.' : response.status === 403 ? 'No tienes permiso.' : response.status === 429 ? 'Demasiadas solicitudes. Intenta más tarde.' : `Error del servidor (${response.status}).`))
  }
  if (content && parsed === null) throw new Error('Respuesta inesperada del servidor.')
  return parsed as T
}
function grant(value: Grant): Session {
  if (!value.accessToken || !value.refreshToken || !Number.isFinite(value.expiresIn)) throw new Error('Respuesta de sesión incompleta.')
  return {...value, expiresAt: Date.now() + value.expiresIn * 1000}
}
async function active(): Promise<Session> {
  const previous = session
  if (!previous) throw new ApiError(401, 'Inicia sesión nuevamente.')
  if (previous.expiresAt > Date.now() + 30000) return previous
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const value = grant(await send<Grant>('/identity/refresh', 'POST', {refreshToken:previous.refreshToken}))
        if (session !== previous) throw new ApiError(401, 'La sesión cambió.')
        session = value
        return value
      } catch (e) {
        if (session === previous && e instanceof ApiError && e.status === 401) clearSession()
        throw e
      } finally { refreshing = null }
    })()
  }
  return refreshing
}
export async function authed<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const current = await active()
  try { return await send<T>(path, method, data, current.accessToken) }
  catch (e) { if (session === current && e instanceof ApiError && e.status === 401) clearSession(); throw e }
}
export const publicPost = <T>(endpoint:string,data:unknown) => send<T>('/identity/'+endpoint,'POST',data)
export async function login(email:string,password:string) {
  session = grant(await publicPost<Grant>('login',{email,password}))
}
export async function logout() { await authed('/identity/logout','POST'); clearSession() }
export type Profile = {id:string;name:string;surname:string;email:string;emailVerified:boolean;preferredMunicipalityId:string|null;updates:boolean;municipalRoles:{municipalityId:string;role:string}[]}
export type Notice = {id:string;incidentId:string;municipalityId:string;kind:string;title:string;message:string;createdAt:string;readAt:string|null}
export type Staff = {userId:string;name:string;surname:string;email:string;role:string}
