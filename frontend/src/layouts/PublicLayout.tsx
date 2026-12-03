import { useEffect, useState } from 'react'
import { Bell, ChevronDown, Menu } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { paths } from '../app/routes'
import { Logo, ThemeButton } from '../components/ui'
import { useAccount } from '../services/connectedAccount'

export function PublicLayout() {
  const user = useAccount()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const citizen = Boolean(user) && location.pathname.startsWith(paths.citizen)
  useEffect(() => setOpen(false), [location.pathname, location.search, location.hash])
  return (
    <>
      <header className="topbar">
        <Logo />
        <nav className={open ? 'open' : ''} aria-label="Navegación principal">
          <NavLink to={citizen ? paths.citizen : paths.landing} end>Inicio</NavLink>
          <NavLink to={paths.map}>{citizen ? 'Explorar' : 'Explorar mapa'}</NavLink>
          {citizen ? <NavLink to={paths.reports}>Mis reportes</NavLink> : <Link to="/#how">Cómo funciona</Link>}
          <NavLink to={paths.suggestions}>Sugerencias</NavLink>
          {!user && <Link className="mobile-login" to={paths.login}>Iniciar sesión</Link>}
        </nav>
        <div className="top-actions">
          <ThemeButton />
          {citizen && <Link className="notification-btn" aria-label="Notificaciones" to={paths.citizenNotes}><Bell size={19} /></Link>}
          {user ? (
            <Link className="avatar-button" to={citizen ? paths.citizenProfile : paths.account}>
              <span>{user.name[0]}{user.surname[0]}</span>
              <div><b>{user.name} {user.surname.split(' ')[0]}</b><small>Mi cuenta</small></div>
              <ChevronDown size={15} />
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
      <Outlet />
    </>
  )
}
