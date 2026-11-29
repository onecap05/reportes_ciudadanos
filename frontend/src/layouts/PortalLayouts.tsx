import { useEffect, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  ClipboardCheck,
  Clock3,
  HardHat,
  Layers3,
  LogOut,
  Map,
  Menu,
  Search,
  Settings,
  User,
  Users,
} from 'lucide-react'
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { useCivic, useDemo, useNotices } from '../app/context'
import { paths } from '../app/routes'
import { Logo, MunicipalitySelect, ThemeButton } from '../components/ui'

const municipalNav = [
  [BarChart3, 'Dashboard', paths.municipal],
  [AlertTriangle, 'Incidentes', paths.incidents],
  [Map, 'Mapa municipal', paths.municipalMap],
  [Layers3, 'Zonas críticas', paths.zones],
  [ClipboardCheck, 'Órdenes de trabajo', paths.orders],
  [Users, 'Cuadrillas', paths.crews],
  [HardHat, 'Personal', paths.staff],
  [Bell, 'Notificaciones', paths.municipalNotes],
  [Settings, 'Configuración', paths.settings],
] as const
export function MunicipalLayout() {
  const { session, setSession, municipality, setMunicipality } = useCivic()
  const { incidents, profiles } = useDemo()
  const notices = useNotices()
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  useEffect(() => setOpen(false), [location.pathname])
  const user = session ? profiles[session.id] : undefined
  const unread = session
    ? notices.filter((note) => !note.readBy.includes(session.id)).length
    : 0
  const pending = incidents.filter(
    (item) =>
      item.municipality === municipality &&
      ['Pendiente', 'En revisión'].includes(item.status),
  ).length
  const title =
    municipalNav.find(
      ([, , path]) =>
        path !== paths.municipal && location.pathname.startsWith(path),
    )?.[1] ?? 'Dashboard'
  function search(event: FormEvent) {
    event.preventDefault()
    navigate(`${paths.incidents}?q=${encodeURIComponent(query.trim())}`)
  }
  return (
    <div className="admin-app">
      {open && (
        <button
          className="sidebar-scrim"
          onClick={() => setOpen(false)}
          aria-label="Cerrar menú municipal"
        />
      )}
      <aside className={`admin-sidebar ${open ? 'open' : ''}`}>
        <Logo to={paths.municipal} />
        <div className="municipality">
          <span>
            <Building2 />
          </span>
          <div>
            <small>MUNICIPIO</small>
            <MunicipalitySelect
              value={municipality}
              onChange={(value) => {
                if (value) setMunicipality(value)
              }}
            />
          </div>
        </div>
        <nav aria-label="Gestión municipal">
          <small>GESTIÓN MUNICIPAL</small>
          {municipalNav.map(([Icon, text, path]) => (
            <NavLink to={path} key={path} end={path === paths.municipal}>
              <Icon />
              {text}
              {path === paths.incidents && !!pending && <em>{pending}</em>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-user">
          <span>
            {user?.name[0]}
            {user?.surname[0]}
          </span>
          <div>
            <b>
              {user?.name} {user?.surname}
            </b>
            <small>Coordinador municipal</small>
          </div>
          <button
            aria-label="Cerrar sesión"
            onClick={() => {
              setSession(null)
              navigate(paths.landing)
            }}
          >
            <LogOut />
          </button>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-header">
          <div className="admin-title">
            <button
              className="mobile-menu"
              aria-label="Abrir menú municipal"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              <Menu size={19} />
            </button>
            <div>
              <h1>{title}</h1>
              <p>Municipio de {municipality}, Veracruz</p>
            </div>
          </div>
          <div>
            <form className="search-box" onSubmit={search}>
              <Search />
              <input
                aria-label="Buscar folio o ubicación"
                placeholder="Buscar folio o ubicación…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </form>
            <ThemeButton />
            <Link
              to={paths.municipalNotes}
              className="notification-btn"
              aria-label="Notificaciones municipales"
            >
              <Bell />
              {!!unread && <span>{unread}</span>}
            </Link>
            <Link
              className="avatar"
              aria-label="Configuración municipal"
              to={paths.settings}
            >
              {user?.name[0]}
              {user?.surname[0]}
            </Link>
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  )
}

export function WorkerLayout() {
  const { session } = useCivic()
  const { profiles } = useDemo()
  const notices = useNotices()
  const user = session ? profiles[session.id] : undefined
  const unread = session
    ? notices.filter((note) => !note.readBy.includes(session.id)).length
    : 0
  return (
    <div className="worker-app">
      <header>
        <Logo to={paths.worker} />
        <ThemeButton />
        <Link
          to={paths.workerNotes}
          className="notification-btn"
          aria-label="Notificaciones"
        >
          <Bell />
          {!!unread && <span>{unread}</span>}
        </Link>
        <Link to={paths.workerProfile} className="avatar" aria-label="Perfil">
          {user?.name[0]}
          {user?.surname[0]}
        </Link>
      </header>
      <Outlet />
      <nav className="worker-nav" aria-label="Portal de cuadrillas">
        <NavLink to={paths.worker} end>
          <ClipboardCheck />
          <span>Trabajos</span>
        </NavLink>
        <NavLink to={paths.history}>
          <Clock3 />
          <span>Historial</span>
        </NavLink>
        <NavLink to={paths.workerProfile}>
          <User />
          <span>Perfil</span>
        </NavLink>
      </nav>
    </div>
  )
}
