import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Button, Empty, ErrorMessage, errorText } from '../components/ui'
import { ApiError, authed, logout, staffPortals, useAccount, useSessionExit, type MunicipalRole, type RoleAssignment } from '../services/connectedAccount'
import { geospatial } from '../services/geospatial'
import { restrictWorkerCopy } from '../services/workerOfflineStore'
import { paths, roleHome } from './routes'
import { useApiQuery } from './useApiQuery'
import { chooseMunicipality, municipalityAvailability, type Availability } from './municipalAvailability'

type Scope = {
  id: string
  label: string
  options: { id: string; label: string }[]
  select: (id: string) => void
  availability?: Availability
  retryCatalog?: () => void
  activeOptions?: { id: string; label: string }[]
}
const ScopeContext = createContext<Scope | null>(null)
export function LocalMunicipalScope({ value, children }: { value: Scope; children: ReactNode }) {
  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>
}
export function useMunicipalScope() {
  const scope = useContext(ScopeContext)
  if (!scope) throw new Error('El portal requiere un municipio autorizado.')
  return scope
}

export function RestrictedAccess() {
  const user = useAccount()
  const location = useLocation()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const portals = user ? staffPortals(user) : []
  const admin = location.pathname === paths.admin || location.pathname.startsWith(paths.admin + '/')
  async function changeAccount() {
    setBusy(true); setFailure('')
    try { await logout(); navigate(paths.login, {replace:true}) }
    catch (error) { setFailure(errorText(error)) }
    finally { setBusy(false) }
  }
  return <main className="page-shell"><section className="card system-admin-section guided-blocker">
    <h1>{admin ? 'Necesitas una cuenta de administración general' : 'Esta cuenta no tiene acceso a esta sección'}</h1>
    <p>{admin ? 'Solo la administración general puede habilitar municipios y designar encargados. El acceso municipal no concede ese permiso.' : 'Si recibiste una invitación, acéptala con la misma cuenta de correo antes de entrar.'}</p>
    {user && <p>Sesión actual: <strong>{user.email}</strong></p>}
    <div className="button-row"><Button disabled={busy} onClick={() => void changeAccount()}>Entrar con otra cuenta</Button><Link className="btn secondary" to={portals.length > 1 ? paths.portals : roleHome[portals[0] ?? 'citizen']}>Volver a mi portal</Link></div>
    <ErrorMessage error={failure}/>
  </section></main>
}

function MunicipalAccess({ role, ids, accountId }: { role: MunicipalRole; ids: string[]; accountId: string }) {
  const [selected, select] = useState('')
  const { pathname } = useLocation()
  const catalog = useApiQuery('municipalities', geospatial.municipalCatalog)
  const catalogItems = catalog.state.status === 'success' ? catalog.state.data : undefined
  const municipalities = catalogItems ?? []
  const id = chooseMunicipality(ids, selected, catalogItems)
  const options = ids.map((id, index) => ({
    id,
    label: municipalities.find((item) => item.id === id)?.name ?? (
      id === '11111111-1111-4111-8111-111111111111' ? 'Municipio de prueba' :
        `${catalog.state.status === 'loading' ? 'Municipio asignado' : 'Municipio no disponible'}${ids.length > 1 ? ` ${index + 1}` : ''}`
    ),
  }))
  const availability = municipalityAvailability(id, catalogItems)
  const scope: Scope = { id, label: options.find((option) => option.id === id)?.label ?? 'Municipio asignado', options, select, availability, retryCatalog: catalog.retry, activeOptions: options.filter(option => municipalities.some(item => item.id === option.id && item.isActive)) }
  return <MunicipalAuthorization key={`${accountId}/${id}/${role}/${pathname}`} role={role} scope={scope} accountId={accountId} />
}

function MunicipalAuthorization({ role, scope, accountId }: { role: MunicipalRole; scope: Scope; accountId: string }) {
  const { id } = scope
  const { pathname } = useLocation()
  const access = useApiQuery(id, (signal) =>
    authed<{ municipalityId: string; roles: RoleAssignment[] }>(
      `/identity/municipalities/${id}/access`, 'GET', undefined, signal,
    ))
  const forbidden = access.state.status === 'error' && access.state.error instanceof ApiError && access.state.error.status === 403
  const mismatch = access.state.status === 'success' && (access.state.data.municipalityId !== id ||
    !access.state.data.roles.some((item) => item.role === role && item.municipalityId === id))
  useEffect(() => {
    if (role === 'worker' && (forbidden || mismatch))
      void restrictWorkerCopy({ owner: accountId, municipality: id }).catch(() => {})
  }, [role, forbidden, mismatch, accountId, id])
  if (access.state.status === 'loading') return <main className="page-shell"><Empty>Comprobando acceso…</Empty></main>
  if (access.state.status === 'error') {
    if (forbidden) return <RestrictedAccess />
    return <main className="page-shell">
      <h1>No se pudo comprobar el acceso</h1>
      <ErrorMessage error={errorText(access.state.error)} />
      <Button variant="secondary" onClick={access.retry}>Reintentar</Button>
      {role === 'worker' && <Link className="btn secondary" to={pathname + '?copia=1'}>Consultar copia guardada</Link>}
    </main>
  }
  if (mismatch) return <RestrictedAccess />
  return <ScopeContext.Provider value={scope}>
    <Outlet />
  </ScopeContext.Provider>
}

export function RequireRole({ role }: { role: 'citizen' | 'admin' | 'account' | MunicipalRole }) {
  const user = useAccount()
  const exit = useSessionExit()
  const location = useLocation()
  if (!user) return <Navigate replace to={paths.login} state={exit === 'password-changed'
    ? { message: 'Contraseña actualizada. Inicia sesión nuevamente.' }
    : { returnTo: location.pathname + location.search, expired: exit === 'expired' }} />
  if (!user.emailVerified) return <RestrictedAccess />
  if (role === 'account') return <Outlet />
  if (role === 'citizen') return staffPortals(user).length ? <RestrictedAccess /> : <Outlet />
  if (role === 'admin') return user.systemAdmin ? <VerifySystemAdmin key={user.id} /> : <RestrictedAccess />
  const ids = user.municipalRoles.filter((assignment) => assignment.role === role).map((assignment) => assignment.municipalityId)
  if (!ids.length) return <RestrictedAccess />
  return <MunicipalAccess key={user.id} role={role} ids={ids} accountId={user.id} />
}

function VerifySystemAdmin() {
  const access = useApiQuery('system-admin', (signal) => authed<void>('/identity/admin/access', 'GET', undefined, signal))
  if (access.state.status === 'loading') return <main className="page-shell"><Empty>Comprobando acceso administrativo…</Empty></main>
  if (access.state.status === 'error') {
    if (access.state.error instanceof ApiError && [401, 403].includes(access.state.error.status)) return <RestrictedAccess />
    return <main className="page-shell"><ErrorMessage error="No se pudo comprobar el acceso administrativo." />
      <Button onClick={access.retry}>Reintentar</Button></main>
  }
  return <Outlet />
}
