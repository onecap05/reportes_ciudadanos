import { Link, NavLink } from 'react-router-dom'
import { paths, roleHome } from '../app/routes'
import { staffPortals, useAccount } from '../services/connectedAccount'

export function PortalSwitch() {
  const user = useAccount()
  return user && staffPortals(user).length > 1 ? <Link to={paths.portals}>Cambiar portal</Link> : null
}

export function PortalNavigation() {
  const user = useAccount()
  if (!user?.emailVerified) return null
  const roles = staffPortals(user)
  if (roles.length) return <Link className="btn secondary" to={roles.length > 1 ? paths.portals : roleHome[roles[0]]}>Ir a mi portal</Link>
  const links = [[paths.citizen, 'Inicio'], [paths.report, 'Crear reporte'], [paths.reports, 'Mis reportes'],
    [paths.drafts, 'Borradores'], [paths.map, 'Mapa'], [paths.citizenNotes, 'Notificaciones'], [paths.citizenProfile, 'Mi cuenta']]
  return <nav className="portal-navigation" aria-label="Portal ciudadano">
    {links.map(([path, label]) => <NavLink to={path} end={path === paths.citizen} key={path}>{label}</NavLink>)}
  </nav>
}
