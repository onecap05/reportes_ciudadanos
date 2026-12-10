import { useState } from 'react'
import { Bell, Building2, ClipboardCheck, Clock3, CloudUpload, Construction, LogOut, Map, Moon, Sun, User, Wifi, WifiOff } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useMunicipalScope } from '../app/access'
import { useCivic } from '../app/context'
import { useNetworkHint } from '../app/pwa'
import { paths } from '../app/routes'
import { NotificationBell } from '../components/NotificationBell'
import { ErrorMessage, ThemeButton, errorText } from '../components/ui'
import { logout, useAccount } from '../services/connectedAccount'
import { ScopeSelect } from './PortalLayouts'
import '../features/worker/WorkerPortal.css'

const items = [
  [ClipboardCheck, 'Mis trabajos', 'Trabajos', paths.worker],
  [Map, 'Mi ruta', 'Ruta', paths.workerRoutes],
  [Clock3, 'Historial', 'Historial', paths.history],
  [CloudUpload, 'Cambios pendientes', 'Sincronizar', paths.workerChanges],
  [User, 'Mi cuenta', 'Cuenta', paths.workerProfile],
] as const

export function WorkerLayout({ local = false }: { local?: boolean }) {
  const scope = useMunicipalScope()
  const { pathname, search } = useLocation()
  const account = useAccount()
  const navigate = useNavigate()
  const online = useNetworkHint()
  const { dark, toggleTheme } = useCivic()
  const [leaving, setLeaving] = useState(false)
  const [failure, setFailure] = useState('')
  const offlineSearch = local && new URLSearchParams(search).get('copia') === '1' ? '?copia=1' : ''
  const order = pathname.startsWith(paths.worker + '/ordenes/')
  const title = order ? 'Detalle del trabajo' : pathname === paths.workerNotes ? 'Notificaciones'
    : items.find(([, , , route]) => route === pathname)?.[1] ?? 'Mis trabajos'
  const initials = ((account?.name[0] ?? '') + (account?.surname[0] ?? '')).toUpperCase()
  const NetworkIcon = online && !local ? Wifi : WifiOff
  const links = (mobile = false) => items.filter(([, , , route]) => !local || route !== paths.workerProfile)
    .map(([Icon, name, short, route]) => <NavLink key={route} to={route + offlineSearch} end
      aria-label={name} className={order && route === paths.worker ? 'active' : undefined}>
      <Icon aria-hidden="true" /><span>{mobile ? short : name}</span>
    </NavLink>)

  async function signOut() {
    setLeaving(true)
    setFailure('')
    try {
      await logout()
      navigate(paths.login, { replace: true })
    } catch (error) { setFailure(errorText(error)) }
    finally { setLeaving(false) }
  }

  return <div className="worker-shell">
    <aside className="worker-sidebar">
      <Link className="worker-brand" to={paths.worker + offlineSearch} aria-label="UrbanGo · Mis trabajos">
        <span><Construction aria-hidden="true" /></span><div><b>UrbanGo</b><small>OPERACIONES</small></div>
      </Link>
      <div className="worker-place" title={scope.label}><span><Building2 aria-hidden="true" /></span>
        <div><small>MUNICIPIO ASIGNADO</small><ScopeSelect /></div>
      </div>
      <nav aria-label="Portal de cuadrillas">{links()}</nav>
      <div className="worker-side-actions">
        {!local && <NavLink to={paths.workerNotes} aria-label="Notificaciones"><Bell aria-hidden="true" /><span>Notificaciones</span></NavLink>}
        <button type="button" onClick={toggleTheme} aria-label={dark ? 'Activar modo claro' : 'Activar modo oscuro'}>
          {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}<span>{dark ? 'Tema claro' : 'Tema oscuro'}</span>
        </button>
      </div>
      {!local && account && <div className="worker-person">
        <span aria-hidden="true">{initials}</span><div><b>{account.name} {account.surname}</b><small>Trabajador municipal</small></div>
        <button type="button" aria-label="Cerrar sesión" disabled={leaving} onClick={() => void signOut()}><LogOut size={17} /></button>
      </div>}
      <ErrorMessage error={failure} />
    </aside>
    <div className="worker-main">
      <header className="worker-topbar">
        <div><strong>{title}</strong><p><NetworkIcon aria-hidden="true" />{local ? 'Copia del dispositivo' : online ? 'En línea' : 'Sin conexión'}</p>
          <div className="worker-mobile-scope"><ScopeSelect /></div>
        </div>
        <div className="worker-top-actions"><span className="worker-mobile-theme"><ThemeButton /></span>
          {!local && <><NotificationBell to={paths.workerNotes} municipalityId={scope.id} label="Notificaciones de cuadrillas" />
            <Link className="worker-avatar" to={paths.workerProfile} aria-label="Mi cuenta">{initials || <User size={17} />}</Link></>}
        </div>
      </header>
      <Outlet />
    </div>
    <nav className="worker-mobile-nav" aria-label="Portal de cuadrillas">{links(true)}</nav>
  </div>
}
