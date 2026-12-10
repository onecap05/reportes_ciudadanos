import { useEffect } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router-dom'
import { RequireRole } from './app/access'
import { CivicProvider } from './app/context'
import { paths } from './app/routes'
import { Empty } from './components/ui'
import { restoreSession, useAccount, useSessionStatus } from './services/connectedAccount'
import { startReportRetries } from './services/syncReportDraft'
import { PublicLayout } from './layouts/PublicLayout'
import { MunicipalLayout } from './layouts/PortalLayouts'
import { WorkerLayout } from './layouts/WorkerLayout'
import { Auth } from './features/auth/Auth'
import { Profile } from './features/auth/Profile'
import { ConnectedExploreMap } from './features/geospatial/ConnectedExploreMap'
import { MunicipalMap, Zones } from './features/municipal/Zones'
import { CitizenHome, CitizenReportDetail, MyReports } from './features/incidents/CitizenReports'
import { IncidentDetail } from './features/incidents/IncidentDetail'
import { ReportWizard } from './features/incidents/ReportWizard'
import { OfflineCitizenSpace, ReportDrafts } from './features/incidents/ReportDrafts'
import { Dashboard } from './features/municipal/Dashboard'
import { IncidentsAdmin, ReviewIncident } from './features/municipal/IncidentTable'
import { Orders, OrderReview } from './features/municipal/Orders'
import { Settings } from './features/municipal/Settings'
import { Staff } from './features/municipal/Staff'
import { PersonnelReports } from './features/municipal/PersonnelReports'
import { MunicipalNotifications, Notifications, WorkerNotifications } from './features/notifications/Notifications'
import { Landing } from './features/public/Landing'
import { WorkerHome, WorkerOrder } from './features/worker/Worker'
import { WorkerAccess, useLocalWorker } from './features/worker/WorkerOfflineAccess'
import { WorkerChanges } from './features/worker/WorkerChanges'
import { MunicipalRoutePlanner } from './features/routing/MunicipalRoutePlanner'
import { WorkerRoutes } from './features/routing/WorkerRoutes'
import { SystemAdminLayout, SystemAudit, SystemDashboard, SystemManagers, SystemMunicipalities } from './features/administration/SystemAdmin'
import { AcceptInvitation, PortalChoices } from './features/administration/PersonnelInvitations'

function RouteScroll() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash === '#how') document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' })
    else window.scrollTo(0, 0)
  }, [pathname, hash])
  return null
}

function WorkerShell() {
  const local = Boolean(useLocalWorker())
  const { pathname } = useLocation()
  if (local && (pathname === paths.workerNotes || pathname === paths.workerProfile))
    return <main className="page-shell"><Empty>Esta página requiere conexión.</Empty><Link to={paths.worker}>Volver a mis trabajos</Link></main>
  return <WorkerLayout local={local} />
}

function workerRoutes(offline = false) {
  return <Route element={<WorkerAccess offline={offline} />}>
    <Route element={<WorkerShell />}>
      <Route path={paths.worker} element={<WorkerHome />} />
      <Route path={paths.workerRoutes} element={<WorkerRoutes />} />
      <Route path={paths.workerChanges} element={<WorkerChanges />} />
      <Route path={paths.history} element={<WorkerHome history />} />
      <Route path="/cuadrilla/ordenes/:id" element={<WorkerOrder />} />
      {!offline && <>
        <Route path={paths.workerNotes} element={<WorkerNotifications />} />
        <Route path={paths.workerProfile} element={<Profile worker />} />
      </>}
    </Route>
  </Route>
}

export default function App() {
  const status = useSessionStatus()
  const account = useAccount()
  useEffect(() => { void restoreSession() }, [])
  useEffect(() => {
    if (status === 'ready' && account?.emailVerified) return startReportRetries(account.id)
  }, [status, account?.id, account?.emailVerified])
  if (status === 'loading') return <main className="page-shell" aria-busy="true"><Empty>Comprobando sesión…</Empty></main>
  if (status === 'error') return <CivicProvider>
    <Routes>{workerRoutes(true)}<Route path="*" element={<OfflineCitizenSpace />} /></Routes>
  </CivicProvider>
  return (
    <CivicProvider>
      <RouteScroll />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path={paths.landing} element={<Landing />} />
          <Route path={paths.map} element={<ConnectedExploreMap />} />
          <Route path="/incidentes/:folio" element={<IncidentDetail />} />
          <Route path={paths.suggestions} element={<ReportWizard key="preview" preview />} />
          <Route element={<RequireRole role="citizen" />}>
            <Route path={paths.report} element={<ReportWizard key="report" />} />
            <Route path={paths.citizen} element={<CitizenHome />} />
            <Route path={paths.reports} element={<MyReports />} />
            <Route path={paths.drafts} element={<ReportDrafts />} />
            <Route path={paths.reports + '/:id'} element={<CitizenReportDetail />} />
            <Route path={paths.citizenNotes} element={<Notifications />} />
            <Route path={paths.citizenProfile} element={<Profile />} />
          </Route>
          <Route path="*" element={
            <main className="page-shell">
              <h1>Página no encontrada</h1>
              <Empty>Revisa la dirección o vuelve al inicio.</Empty>
              <Link className="btn secondary" to={paths.landing}>Volver al inicio</Link>
            </main>
          } />
        </Route>
        <Route path={paths.login} element={<Auth key="login" mode="login" />} />
        <Route path={paths.register} element={<Auth key="register" mode="register" />} />
        <Route path={paths.recovery} element={<Auth key="recovery" mode="recovery" />} />
        <Route path="/verificar-correo" element={<Auth key="verify" mode="verify" />} />
        <Route path="/restablecer-contrasena" element={<Auth key="reset" mode="reset" />} />
        <Route path={paths.acceptInvitation} element={<AcceptInvitation />} />
        <Route element={<RequireRole role="account" />}>
          <Route path={paths.portals} element={<PortalChoices />} />
          <Route path={paths.account} element={<Profile />} />
        </Route>
        <Route element={<RequireRole role="admin" />}>
          <Route element={<SystemAdminLayout />}>
            <Route path={paths.admin} element={<SystemDashboard />} />
            <Route path={paths.adminMunicipalities} element={<SystemMunicipalities />} />
            <Route path={paths.adminMunicipalities + '/:id'} element={<SystemMunicipalities />} />
            <Route path={paths.adminManagers} element={<SystemManagers />} />
            <Route path={paths.adminProfile} element={<Profile />} />
            <Route path={paths.adminAudit} element={<SystemAudit />} />
          </Route>
        </Route>
        <Route element={<RequireRole role="municipal" />}>
          <Route element={<MunicipalLayout />}>
            <Route path={paths.municipal} element={<Dashboard />} />
            <Route path={paths.incidents} element={<IncidentsAdmin />}>
              <Route path=":folio" element={<ReviewIncident />} />
            </Route>
            <Route path={paths.municipalMap} element={<MunicipalMap />} />
            <Route path={paths.zones} element={<Zones />} />
            <Route path={paths.municipalRoutes} element={<MunicipalRoutePlanner />} />
            <Route path={paths.orders} element={<Orders />}>
              <Route path=":id" element={<OrderReview />} />
            </Route>
            <Route path={paths.crews} element={<Staff />} />
            <Route path={paths.municipalProfile} element={<Profile municipal />} />
            <Route path={paths.staff} element={<Staff />} />
            <Route path={paths.personnelReports} element={<PersonnelReports />} />
            <Route path={paths.municipalNotes} element={<MunicipalNotifications />} />
            <Route path={paths.settings} element={<Settings />} />
          </Route>
        </Route>
        {workerRoutes()}
      </Routes>
    </CivicProvider>
  )
}
