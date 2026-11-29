import { useEffect, useState } from 'react'
import { Bell, ChevronDown, Menu } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useCivic, useDemo, useNotices } from '../app/context'
import { paths, roleHome } from '../app/routes'
import { Logo, ThemeButton } from '../components/ui'
import { connected } from '../services/http'

export function PublicLayout() {
  const { session } = useCivic()
  const { profiles } = useDemo()
  const notices = useNotices()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const citizen = session?.role === 'citizen'
  const profile = session ? profiles[session.id] : undefined
  const unread = session
    ? notices.filter((note) => !note.readBy.includes(session.id)).length
    : 0
  useEffect(
    () => setOpen(false),
    [location.pathname, location.search, location.hash],
  )
  return (
    <>
      <header className="topbar">
        <Logo />
        <nav className={open ? 'open' : ''} aria-label="Navegación principal">
          <NavLink to={citizen ? paths.citizen : paths.landing} end>
            Inicio
          </NavLink>
          <NavLink to={paths.map}>
            {citizen ? 'Explorar' : 'Explorar mapa'}
          </NavLink>
          {citizen ? (
            <NavLink to={paths.reports}>Mis reportes</NavLink>
          ) : (
            <Link to="/#how">Cómo funciona</Link>
          )}
          {connected && <NavLink to={paths.suggestions}>Sugerencias</NavLink>}
          {!session && (
            <Link className="mobile-login" to={paths.login}>
              Iniciar sesión
            </Link>
          )}
        </nav>
        <div className="top-actions">
          <ThemeButton />
          {citizen && (
            <Link
              className="notification-btn"
              aria-label="Notificaciones"
              to={paths.citizenNotes}
            >
              <Bell size={19} />
              {!!unread && <span>{unread}</span>}
            </Link>
          )}
          {!session ? (
            <>
              <Link className="btn ghost public-login" to={paths.login}>
                Iniciar sesión
              </Link>
              <Link className="btn primary public-register" to={paths.register}>
                Registrarse
              </Link>
            </>
          ) : (
            <Link
              className="avatar-button"
              to={citizen ? paths.citizenProfile : roleHome[session.role]}
            >
              <span>
                {profile?.name[0]}
                {profile?.surname[0]}
              </span>
              <div>
                <b>
                  {profile?.name} {profile?.surname.split(' ')[0]}
                </b>
                <small>
                  {citizen
                    ? 'Ciudadana'
                    : session.role === 'worker'
                      ? 'Cuadrilla'
                      : 'Municipio'}
                </small>
              </div>
              <ChevronDown size={15} />
            </Link>
          )}
          <button
            className="mobile-menu"
            aria-label="Menú principal"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <Menu />
          </button>
        </div>
      </header>
      <Outlet />
    </>
  )
}
