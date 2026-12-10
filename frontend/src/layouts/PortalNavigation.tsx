import { Link } from 'react-router-dom'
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
  return roles.length
    ? <Link className="btn secondary" to={roles.length > 1 ? paths.portals : roleHome[roles[0]]}>Ir a mi portal</Link>
    : null
}
