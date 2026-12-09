import { useEffect, useState } from 'react'
import { Menu } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { paths } from '../app/routes'
import { Logo, ThemeButton } from '../components/ui'
import { staffPortals, useAccount } from '../services/connectedAccount'
import { PortalNavigation } from './PortalNavigation'
import { NotificationBell } from '../components/NotificationBell'

export function PublicLayout() {
  const user = useAccount()
  const location = useLocation()
  const citizen = user && !staffPortals(user).length
  const operating = citizen && location.pathname.startsWith(paths.citizen)
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [location.pathname, location.search, location.hash])
  return (
    <>
      <header className={`topbar${user ? ' signed-in-topbar' : ''}`}>
        <Logo />
        {!operating && <nav className={open ? 'open' : ''} aria-label="Navegación principal">
          <NavLink to={paths.landing} end>Inicio</NavLink>
          <NavLink to={paths.map}>Explorar mapa</NavLink>
          <Link to="/#how">Cómo funciona</Link>
          <NavLink to={paths.suggestions}>Sugerencias</NavLink>
          {!user && <Link className="mobile-login" to={paths.login}>Iniciar sesión</Link>}
        </nav>}
        <div className="top-actions">
          <ThemeButton />
          {user && !citizen && <PortalNavigation />}
          {citizen && !operating && <NotificationBell to={paths.citizenNotes} />}
          {user ? !operating && (
            <Link className="avatar-button" aria-label="Mi cuenta" to={paths.account}>
              <span>{user.name[0]}{user.surname[0]}</span>
              <div><b>{user.name} {user.surname.split(' ')[0]}</b><small>Mi cuenta</small></div>
            </Link>
          ) : (
            <>
              <Link className="btn ghost public-login" to={paths.login}>Iniciar sesión</Link>
              <Link className="btn primary public-register" to={paths.register}>Registrarse</Link>
            </>
          )}
          <button className="mobile-menu" aria-label="Menú principal" aria-expanded={open} onClick={() => setOpen((value) => !value)}><Menu /></button>
        </div>
      </header>
      {operating && <PortalNavigation />}
      <Outlet />
    </>
  )
}
