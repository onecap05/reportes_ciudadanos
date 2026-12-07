import { createContext, useContext, useState } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { Button, Empty, ErrorMessage, errorText } from '../components/ui'
import { ApiError, authed, useAccount, useSessionExit, type MunicipalRole, type RoleAssignment } from '../services/connectedAccount'
import { geospatial } from '../services/geospatial'
import { paths } from './routes'
import { useApiQuery } from './useApiQuery'

type Scope = {
  id: string
  label: string
  options: { id: string; label: string }[]
  select: (id: string) => void
}
const ScopeContext = createContext<Scope | null>(null)
export function useMunicipalScope() {
  const scope = useContext(ScopeContext)
  if (!scope) throw new Error('El portal requiere un municipio autorizado.')
  return scope
}

export function RestrictedAccess() {
  return <main className="page-shell">
    <h1>Acceso no autorizado</h1>
    <p role="alert">Tu cuenta no tiene permiso para acceder a este portal o municipio.</p>
    <Link className="btn secondary" to={paths.citizen}>Volver a mi portal</Link>
  </main>
}

function MunicipalAccess({ role, ids, accountId }: { role: MunicipalRole; ids: string[]; accountId: string }) {
  const [selected, select] = useState('')
  const id = ids.includes(selected) ? selected : ids[0]
  const { pathname } = useLocation()
  const catalog = useApiQuery('municipalities', geospatial.municipalities)
  const municipalities = catalog.state.status === 'success' ? catalog.state.data : []
  const options = ids.map((id, index) => ({
    id,
    label: municipalities.find((item) => item.id === id)?.name ?? (
      id === '11111111-1111-4111-8111-111111111111' ? 'Municipio de prueba' :
        `${catalog.state.status === 'loading' ? 'Municipio asignado' : 'Municipio no disponible'}${ids.length > 1 ? ` ${index + 1}` : ''}`
    ),
  }))
  const scope = { id, label: options.find((option) => option.id === id)?.label ?? 'Municipio asignado', options, select }
  return <MunicipalAuthorization key={`${accountId}/${id}/${role}/${pathname}`} role={role} scope={scope} />
}

function MunicipalAuthorization({ role, scope }: { role: MunicipalRole; scope: Scope }) {
  const { id } = scope
  const access = useApiQuery(id, (signal) =>
    authed<{ municipalityId: string; roles: RoleAssignment[] }>(
      `/identity/municipalities/${id}/access`, 'GET', undefined, signal,
    ))
  if (access.state.status === 'loading') return <main className="page-shell"><Empty>Comprobando acceso…</Empty></main>
  if (access.state.status === 'error') {
    if (access.state.error instanceof ApiError && access.state.error.status === 403) return <RestrictedAccess />
    return <main className="page-shell">
      <h1>No se pudo comprobar el acceso</h1>
      <ErrorMessage error={errorText(access.state.error)} />
      <Button variant="secondary" onClick={access.retry}>Reintentar</Button>
    </main>
  }
  if (access.state.data.municipalityId !== id || !access.state.data.roles.some((item) => item.role === role && item.municipalityId === id)) {
    return <RestrictedAccess />
  }
  return <ScopeContext.Provider value={scope}>
    <Outlet />
  </ScopeContext.Provider>
}

export function RequireRole({ role }: { role: 'citizen' | MunicipalRole }) {
  const user = useAccount()
  const exit = useSessionExit()
  const location = useLocation()
  if (!user) return <Navigate replace to={paths.login} state={exit === 'password-changed'
    ? { message: 'Contraseña actualizada. Inicia sesión nuevamente.' }
    : { returnTo: location.pathname + location.search, expired: role === 'citizen' && exit === 'expired' }} />
  if (!user.emailVerified) return <RestrictedAccess />
  if (role === 'citizen') return <Outlet />
  const ids = user.municipalRoles.filter((assignment) => assignment.role === role).map((assignment) => assignment.municipalityId)
  if (!ids.length) return <RestrictedAccess />
  return <MunicipalAccess key={user.id} role={role} ids={ids} accountId={user.id} />
}
