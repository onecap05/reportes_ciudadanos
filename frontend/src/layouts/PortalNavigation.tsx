import { BarChart3, ClipboardCheck, HardHat, Home, ShieldCheck, User } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { paths } from '../app/routes'
import { useAccount } from '../services/connectedAccount'

// Portal links never change meaning depending on the current location.
export function PortalNavigation({ includeHome = false }: { includeHome?: boolean }) {
  const user = useAccount()
  if (!user?.emailVerified) return null
  const municipal = user.municipalRoles.some(({ role }) => role === 'municipal')
  const worker = user.municipalRoles.some(({ role }) => role === 'worker')
  return (
    <nav className="portal-navigation" aria-label="Accesos a portales">
      {includeHome && <NavLink to={paths.landing} end><Home size={17} aria-hidden="true" /> Inicio</NavLink>}
      <NavLink to={paths.citizen} end><User size={17} aria-hidden="true" /> Portal ciudadano</NavLink>
      <NavLink to={paths.reports}><ClipboardCheck size={17} aria-hidden="true" /> Mis reportes</NavLink>
      {municipal && <NavLink to={paths.municipal}><BarChart3 size={17} aria-hidden="true" /> Panel municipal</NavLink>}
      {worker && <NavLink to={paths.worker}><HardHat size={17} aria-hidden="true" /> Portal de cuadrillas</NavLink>}
      {user.systemAdmin && <NavLink to={paths.admin}><ShieldCheck size={17} aria-hidden="true" /> Administración general</NavLink>}
    </nav>
  )
}
