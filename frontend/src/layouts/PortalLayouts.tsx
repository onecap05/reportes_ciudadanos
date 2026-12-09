import { useEffect, useState } from 'react'
import { AlertTriangle, BarChart3, Bell, Building2, ClipboardCheck, Clock3, Layers3, LogOut, Map, Menu, Settings, User, Users } from 'lucide-react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useMunicipalScope } from '../app/access'
import { paths } from '../app/routes'
import { ErrorMessage, Logo, ThemeButton, errorText } from '../components/ui'
import { logout, useAccount } from '../services/connectedAccount'
import { PortalSwitch } from './PortalNavigation'
import { NotificationBell } from '../components/NotificationBell'

const municipalNav = [
  [BarChart3, 'Resumen municipal', paths.municipal],
  [AlertTriangle, 'Incidentes', paths.incidents],
  [Map, 'Mapa municipal', paths.municipalMap],
  [Layers3, 'Prioridades', paths.zones],
  [ClipboardCheck, 'Órdenes de trabajo', paths.orders],
  [Map, 'Planificación de rutas', paths.municipalRoutes],
  [Users, 'Trabajadores y personal', paths.staff],
  [Bell, 'Notificaciones', paths.municipalNotes],
  [Settings, 'Configuración', paths.settings],
] as const

export function MunicipalLayout() {
  const user = useAccount()
  const scope = useMunicipalScope()
  const location = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [sessionError, setSessionError] = useState('')
  useEffect(() => setOpen(false), [location.pathname])
  const title = municipalNav.find(([, , path]) => path !== paths.municipal && location.pathname.startsWith(path))?.[1] ?? (location.pathname === paths.municipalProfile ? 'Mi cuenta' : 'Resumen municipal')
  async function signOut() {
    setSigningOut(true)
    setSessionError('')
    try {
      await logout()
      navigate(paths.login, { replace: true })
    } catch (error) {
      setSessionError(errorText(error))
    } finally {
      setSigningOut(false)
    }
  }
  return (
    <div className="admin-app">
      {open && <button className="sidebar-scrim" onClick={() => setOpen(false)} aria-label="Cerrar menú municipal" />}
      <aside className={`admin-sidebar ${open ? 'open' : ''}`}>
        <Logo />
        <div className="municipality">
          <span><Building2 /></span>
          <div>
            <small>MUNICIPIO</small>
            <ScopeSelect />
          </div>
        </div>
        <nav aria-label="Gestión municipal">
          <small>GESTIÓN MUNICIPAL</small>
          {municipalNav.map(([Icon, label, path]) => (
            <NavLink to={path} key={path} end={path === paths.municipal}><Icon /> {label}</NavLink>
          ))}
        </nav>
        <nav aria-label="Cuenta"><NavLink to={paths.municipalProfile}><User /> Mi cuenta</NavLink><PortalSwitch /></nav>
        <div className="sidebar-user">
          <span>{user?.name[0]}{user?.surname[0]}</span>
          <div><b>{user?.name} {user?.surname}</b><small>Administrador municipal</small></div>
          <button type="button" aria-label="Cerrar sesión" disabled={signingOut} onClick={() => void signOut()}><LogOut /></button>
        </div>
        <ErrorMessage error={sessionError} />
      </aside>
      <div className="admin-main">
        <header className="admin-header">
          <div className="admin-title">
            <button className="mobile-menu" aria-label="Abrir menú municipal" aria-expanded={open} onClick={() => setOpen((value) => !value)}><Menu size={19} /></button>
            <div><h1>{title}</h1><p>{scope.label}</p></div>
          </div>
          <div className="admin-header-actions">
            <ThemeButton />
            <NotificationBell to={paths.municipalNotes} municipalityId={scope.id} label="Notificaciones municipales" />
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  )
}

export function ScopeSelect() {
  const { id, options, select, label } = useMunicipalScope()
  if (options.length === 1) return <strong>{label}</strong>
  return <select aria-label="Municipio asignado" value={id} onChange={(event) => select(event.target.value)}>
    {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
  </select>
}

export function WorkerLayout({ local = false }: { local?: boolean }) {
  const { id } = useMunicipalScope()
  const { search } = useLocation()
  const offlineSearch = local && new URLSearchParams(search).get('copia') === '1' ? '?copia=1' : ''
  return (
    <div className="worker-app">
      <header>
        <Logo />
        <ThemeButton />
        {!local && <NotificationBell to={paths.workerNotes} municipalityId={id} label="Notificaciones de cuadrillas" />}
        {!local && <PortalSwitch />}
      </header>

      <Outlet />
      <nav className="worker-nav" aria-label="Portal de cuadrillas">
        <NavLink to={paths.worker + offlineSearch} end><ClipboardCheck /><span>Mis trabajos</span></NavLink>
        <NavLink to={paths.workerRoutes + offlineSearch}><Map /><span>Mi ruta</span></NavLink>
        <NavLink to={paths.history + offlineSearch}><Clock3 /><span>Historial</span></NavLink>
        <NavLink to={paths.workerChanges + offlineSearch}><ClipboardCheck /><span>Cambios pendientes</span></NavLink>
        {!local && <NavLink to={paths.workerProfile}><User /><span>Mi cuenta</span></NavLink>}
      </nav>
    </div>
  )
}
