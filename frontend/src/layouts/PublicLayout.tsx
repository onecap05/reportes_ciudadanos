import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CircleHelp, ClipboardList, House, Map, Menu, Plus } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { paths } from '../app/routes'
import { Logo, ThemeButton } from '../components/ui'
import { staffPortals, useAccount } from '../services/connectedAccount'
import { PortalNavigation } from './PortalNavigation'
import { NotificationBell } from '../components/NotificationBell'
import './PublicLayout.css'

export function PublicLayout({ children, offline = false, localReports = false }: {
  children?: ReactNode; offline?: boolean; localReports?: boolean
}) {
  const user = useAccount()
  const location = useLocation()
  const citizen = Boolean(!offline && user?.emailVerified && !staffPortals(user).length)
  const home = citizen ? paths.citizen : paths.landing
  const howActive = location.pathname === paths.landing && location.hash === '#how'
  const reportSection = location.pathname === paths.drafts ? 'location'
    : location.pathname === paths.reports || location.pathname.startsWith(paths.reports + '/') ? 'page' : undefined
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => setOpen(false), [location.pathname, location.search, location.hash])

  return <>
    <header className="topbar citizen-topbar" onKeyDown={(event) => {
      if (event.key === 'Escape' && open) {
        setOpen(false)
        toggle.current?.focus()
      }
    }}>
      <Logo to={home} />
      <div className="top-actions">
        <ThemeButton />
        {citizen && user && <>
          <NotificationBell to={paths.citizenNotes} />
          <NavLink className="avatar-button" aria-label="Mi cuenta" to={paths.citizenProfile}>
            <span aria-hidden="true">{user.name[0]}{user.surname[0]}</span>
          </NavLink>
        </>}
        {!offline && user && !citizen && <>
          <PortalNavigation />
          <Link className="avatar-button" aria-label="Mi cuenta" to={paths.account}>
            <span aria-hidden="true">{user.name[0]}{user.surname[0]}</span>
          </Link>
        </>}
        {!offline && !user && <Link className="btn ghost public-login" to={paths.login}>Iniciar sesión</Link>}
        <button ref={toggle} type="button" className="mobile-menu" aria-label="Menú principal"
          aria-controls="main-navigation" aria-expanded={open} onClick={() => setOpen(!open)}><Menu aria-hidden="true" /></button>
      </div>
      <nav id="main-navigation" className={open ? 'open' : ''} aria-label="Navegación principal">
        <Link to={home} aria-current={location.pathname === home && !howActive ? 'page' : undefined}
          onClick={() => setOpen(false)}><House aria-hidden="true" /> Inicio</Link>
        <NavLink to={paths.map} onClick={() => setOpen(false)}><Map aria-hidden="true" /> Explorar mapa</NavLink>
        {(!offline || localReports) && <NavLink to={paths.report} onClick={() => setOpen(false)}><Plus aria-hidden="true" /> Crear reporte</NavLink>}
        {(citizen || localReports) && <Link to={paths.reports} aria-current={reportSection}
          onClick={() => setOpen(false)}><ClipboardList aria-hidden="true" /> Mis reportes</Link>}
        <Link to={paths.landing + '#how'} aria-current={howActive ? 'location' : undefined}
          onClick={() => setOpen(false)}><CircleHelp aria-hidden="true" /> Cómo funciona</Link>
        {!offline && !user && <Link to={paths.register}>Registrarse</Link>}
      </nav>
    </header>
    {children ?? <Outlet />}
  </>
}
