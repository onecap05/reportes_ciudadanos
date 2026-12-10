import { useEffect, useState } from 'react'
import { AlertTriangle, BarChart3, Bell, Building2, ClipboardCheck, Construction, FileText, Layers3, LogOut, Map, Menu, Route, Search, User, Users } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useMunicipalScope } from '../app/access'
import { paths } from '../app/routes'
import { ErrorMessage, ThemeButton, errorText } from '../components/ui'
import { logout, useAccount } from '../services/connectedAccount'
import { PortalSwitch } from './PortalNavigation'
import { NotificationBell } from '../components/NotificationBell'
import { MunicipalSetup } from '../features/municipal/MunicipalSetup'
import '../features/municipal/MunicipalPortal.css'

const municipalNav = [
  [BarChart3, 'Inicio', paths.municipal],
  [AlertTriangle, 'Problemas reportados', paths.incidents],
  [Map, 'Mapa de problemas', paths.municipalMap],
  [Layers3, 'Qué atender primero', paths.zones],
  [ClipboardCheck, 'Reparaciones', paths.orders],
  [Route, 'Organizar recorridos', paths.municipalRoutes],
  [Users, 'Personal y equipos', paths.staff],
  [FileText, 'Reportes de personal', paths.personnelReports],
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
  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [open])
  const ready = scope.availability === 'active' || !scope.availability
  const title = location.pathname.startsWith(paths.incidents + '/') ? 'Detalle del incidente'
    : location.pathname.startsWith(paths.orders + '/') ? 'Detalle de reparación'
    : municipalNav.find(([, , path]) => location.pathname === path)?.[1]
      ?? ({ [paths.municipalProfile]: 'Mi cuenta', [paths.municipalNotes]: 'Notificaciones',
        [paths.settings]: 'Configuración', [paths.crews]: 'Personal y equipos' }[location.pathname] ?? 'Inicio')
  const initials = ((user?.name[0] ?? '') + (user?.surname[0] ?? '')).toUpperCase()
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
    <div className="muni-shell">
      {open && <button className="muni-scrim" onClick={() => setOpen(false)} aria-label="Cerrar menú municipal" />}
      <aside id="muni-navigation" className={`muni-sidebar ${open ? 'open' : ''}`}>
        <Link className="muni-brand" to={paths.municipal} aria-label="UrbanGo · Inicio municipal">
          <span><Construction aria-hidden="true" /></span><div><b>UrbanGo</b><small>ADMINISTRACIÓN</small></div>
        </Link>
        <div className="muni-place">
          <span><Building2 aria-hidden="true" /></span>
          <div>
            <small>MUNICIPIO ASIGNADO</small>
            <ScopeSelect />
          </div>
        </div>
        <nav aria-label="Gestión municipal">
          {(ready ? municipalNav : municipalNav.slice(0,1)).map(([Icon, label, path]) => (
            <NavLink to={path} key={path} end={path === paths.municipal} aria-label={label} title={label} onClick={() => setOpen(false)}
              className={path === paths.staff && location.pathname === paths.crews ? 'active' : undefined}>
              <Icon aria-hidden="true" /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <nav className="muni-side-bottom" aria-label="Cuenta y configuración">
          {ready && <NavLink to={paths.municipalNotes} aria-label="Notificaciones" title="Notificaciones"><Bell aria-hidden="true" /><span>Notificaciones</span></NavLink>}
          <NavLink to={paths.municipalProfile} aria-label="Mi cuenta" title="Mi cuenta"><User aria-hidden="true" /><span>Mi cuenta</span></NavLink>
          <PortalSwitch />
        </nav>
        <div className="muni-user">
          <span>{initials}</span>
          <div><b>{user?.name} {user?.surname}</b><small>Administrador municipal</small></div>
          <button type="button" aria-label="Cerrar sesión" disabled={signingOut} onClick={() => void signOut()}><LogOut /></button>
        </div>
        <ErrorMessage error={sessionError} />
      </aside>
      <div className="muni-main">
        <header className="muni-header">
          <div className="muni-title">
            <button type="button" className="icon-btn muni-menu" aria-label="Abrir menú municipal" aria-controls="muni-navigation" aria-expanded={open} onClick={() => setOpen((value) => !value)}><Menu size={19} /></button>
            <div><h1>{title}</h1><p>{scope.label}</p></div>
          </div>
          <div className="muni-header-actions">
            {ready && <form className="muni-header-search" role="search" onSubmit={(event) => {
              event.preventDefault()
              const folio = String(new FormData(event.currentTarget).get('folio') ?? '').trim()
              navigate(folio ? paths.incidents + '?' + new URLSearchParams({ folio }) : paths.incidents)
            }}><Search size={17} aria-hidden="true" /><input name="folio" type="search" placeholder="Buscar folio…" aria-label="Buscar folio en incidentes" /></form>}
            <ThemeButton />
            <NotificationBell to={paths.municipalNotes} municipalityId={scope.id} label="Notificaciones municipales" />
            <Link className="muni-avatar" to={paths.municipalProfile} aria-label="Mi cuenta">{initials || <User size={17} />}</Link>
          </div>
        </header>
        {ready || location.pathname === paths.municipalProfile ? <Outlet /> : <MunicipalSetup />}
      </div>
      {ready && !open && <nav className="muni-mobile-nav" aria-label="Secciones municipales">
        <NavLink to={paths.municipal} end><BarChart3 aria-hidden="true" /><span>Inicio</span></NavLink>
        <NavLink to={paths.incidents}><AlertTriangle aria-hidden="true" /><span>Problemas</span></NavLink>
        <NavLink to={paths.municipalMap}><Map aria-hidden="true" /><span>Mapa</span></NavLink>
        <NavLink to={paths.orders}><ClipboardCheck aria-hidden="true" /><span>Reparaciones</span></NavLink>
        <button type="button" aria-label="Más secciones" aria-controls="muni-navigation" onClick={() => setOpen(true)}><Menu aria-hidden="true" /><span>Más</span></button>
      </nav>}
    </div>
  )
}

export function ScopeSelect() {
  const { id, options, select, label, availability } = useMunicipalScope()
  if (options.length === 1) return <><strong>{label}</strong>{availability && availability !== 'unknown' && <small>{availability === 'active' ? 'Activo' : availability === 'inactive' ? 'Inactivo' : 'Sin cobertura'}</small>}</>
  return <><select aria-label="Municipio asignado" value={id} onChange={(event) => select(event.target.value)}>
    {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
  </select>{availability && availability !== 'unknown' && <small>{availability === 'active' ? 'Activo' : availability === 'inactive' ? 'Inactivo' : 'Sin cobertura'}</small>}</>
}
