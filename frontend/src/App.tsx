import { useEffect, useState } from 'react'
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { Settings as SettingsIcon } from 'lucide-react'
import { CivicProvider, useCivic } from './app/context'
import { paths, roleHome } from './app/routes'
import { Empty } from './components/ui'
import { PublicLayout } from './layouts/PublicLayout'
import { MunicipalLayout, WorkerLayout } from './layouts/PortalLayouts'
import { Auth } from './features/auth/Auth'
import { ConnectedAccount, ConnectedAuth } from './features/auth/ConnectedAccount'
import { Profile } from './features/auth/Profile'
import { ExploreMap } from './features/geospatial/ExploreMap'
import { CitizenHome, MyReports } from './features/incidents/CitizenReports'
import { IncidentDetail } from './features/incidents/IncidentDetail'
import { ReportWizard } from './features/incidents/ReportWizard'
import { Dashboard } from './features/municipal/Dashboard'
import { IncidentsAdmin } from './features/municipal/IncidentTable'
import { Orders, OrderReview } from './features/municipal/Orders'
import { ReviewIncident } from './features/municipal/ReviewIncident'
import { Settings } from './features/municipal/Settings'
import { Crews, Staff } from './features/municipal/Staff'
import { Zones } from './features/municipal/Zones'
import { Notifications } from './features/notifications/Notifications'
import { Landing } from './features/public/Landing'
import { WorkerHome, WorkerOrder } from './features/worker/Worker'
import { connected } from './services/http'
import type { PortalRole } from './types/civic'

const experiences = [
  ['citizen', 'Ciudadano'],
  ['municipal', 'Municipio'],
  ['worker', 'Cuadrilla'],
] as const
function DemoSwitcher() {
  const { switchDemo, session, setSession } = useCivic()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  return (
    <div
      className="prototype-switch civic-switch"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false)
      }}
    >
      <button
        aria-expanded={open}
        aria-controls="demo-experiences"
        onClick={() => setOpen((value) => !value)}
      >
        <SettingsIcon size={16} /> Demostración
      </button>
      {open && (
        <div id="demo-experiences">
          <small>CAMBIAR EXPERIENCIA</small>
          {experiences.map(([role, label]) => (
            <button
              key={role}
              aria-pressed={session?.role === role}
              onClick={() => {
                switchDemo(role)
                setOpen(false)
                navigate(roleHome[role])
              }}
            >
              {label}
            </button>
          ))}
          <Link
            onClick={() => {
              setSession(null)
              setOpen(false)
            }}
            to={paths.landing}
          >
            Portal público
          </Link>
        </div>
      )}
    </div>
  )
}
function RequireRole({ role }: { role: PortalRole }) {
  const { session } = useCivic()
  const location = useLocation()
  if (connected)
    return (
      <Navigate
        replace
        to={
          role === 'citizen' && location.pathname === paths.report
            ? paths.suggestions
            : paths.login
        }
      />
    )
  if (!session)
    return (
      <Navigate
        replace
        to={`${paths.login}?volver=${encodeURIComponent(location.pathname)}`}
      />
    )
  if (session.role !== role)
    return <Navigate replace to={roleHome[session.role]} />
  return <Outlet />
}
function RouteScroll() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash === '#how')
      document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' })
    else window.scrollTo(0, 0)
  }, [pathname, hash])
  return null
}
function ReportEntry() {
  const { session } = useCivic()
  return <ReportWizard key={session?.id} />
}

function MunicipalMap() {
  const { municipality } = useCivic()
  return <ExploreMap key={municipality} municipal />
}

export default function App() {
  return (
    <CivicProvider>
      <RouteScroll />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path={paths.landing} element={<Landing />} />
          <Route path={paths.map} element={<ExploreMap />} />
          <Route path="/incidentes/:folio" element={<IncidentDetail />} />
          <Route element={<RequireRole role="citizen" />}>
            <Route path={paths.citizen} element={<CitizenHome />} />
            <Route path={paths.reports} element={<MyReports />} />
            <Route
              path={paths.citizenNotes}
              element={<Notifications key="citizen" />}
            />
            <Route path={paths.citizenProfile} element={<Profile />} />
          </Route>
          <Route
            path="*"
            element={
              <main className="page-shell">
                <h1>Página no encontrada</h1>
                <Empty>Revisa la dirección o vuelve al inicio.</Empty>
                <Link className="btn secondary" to={paths.landing}>
                  Volver al inicio
                </Link>
              </main>
            }
          />
        </Route>
        <Route path="/cuenta" element={<ConnectedAccount />} />
        <Route path="/verificar-correo" element={<ConnectedAuth key="verify" mode="verify" />} />
        <Route path="/restablecer-contrasena" element={<ConnectedAuth key="reset" mode="reset" />} />
        <Route path={paths.login} element={<Auth key="login" mode="login" />} />
        <Route
          path={paths.register}
          element={<Auth key="register" mode="register" />}
        />
        <Route
          path={paths.recovery}
          element={<Auth key="recovery" mode="recovery" />}
        />
        <Route
          path={paths.suggestions}
          element={<ReportWizard key="preview" preview />}
        />
        <Route element={<RequireRole role="citizen" />}>
          <Route path={paths.report} element={<ReportEntry />} />
        </Route>
        <Route element={<RequireRole role="municipal" />}>
          <Route element={<MunicipalLayout />}>
            <Route path={paths.municipal} element={<Dashboard />} />
            <Route path={paths.incidents} element={<IncidentsAdmin />}>
              <Route path=":folio" element={<ReviewIncident />} />
            </Route>
            <Route
              path={paths.municipalMap}
              element={<MunicipalMap />}
            />
            <Route path={paths.zones} element={<Zones />} />
            <Route path={paths.orders} element={<Orders />}>
              <Route path=":id" element={<OrderReview />} />
            </Route>
            <Route path={paths.crews} element={<Crews />} />
            <Route path={paths.staff} element={<Staff />} />
            <Route
              path={paths.municipalNotes}
              element={<Notifications key="municipal" />}
            />
            <Route path={paths.settings} element={<Settings />} />
          </Route>
        </Route>
        <Route element={<RequireRole role="worker" />}>
          <Route element={<WorkerLayout />}>
            <Route path={paths.worker} element={<WorkerHome />} />
            <Route path={paths.history} element={<WorkerHome history />} />
            <Route path="/cuadrilla/ordenes/:id" element={<WorkerOrder />} />
            <Route
              path={paths.workerNotes}
              element={<Notifications key="worker" />}
            />
            <Route path={paths.workerProfile} element={<Profile />} />
          </Route>
        </Route>
      </Routes>
      {!connected && <DemoSwitcher />}
    </CivicProvider>
  )
}
