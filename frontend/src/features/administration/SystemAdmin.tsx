import { useState, type FormEvent } from 'react'
import { Building2, ClipboardList, LayoutDashboard, LogOut, Users } from 'lucide-react'
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty, Logo, ThemeButton } from '../../components/ui'
import { PortalSwitch } from '../../layouts/PortalNavigation'
import { authed, logout } from '../../services/connectedAccount'
import { IncidentDate, PageControls, QueryContent } from '../incidents/IncidentUi'
import { PersonnelInvitations, useAdministrativeAction, type Municipality } from './PersonnelInvitations'
import './SystemAdmin.css'

const root = '/identity/admin'
const nav = [[paths.admin, 'Dashboard', LayoutDashboard], [paths.adminMunicipalities, 'Municipios', Building2],
  [paths.adminManagers, 'Encargados municipales', Users], [paths.adminAudit, 'Auditoría', ClipboardList]] as const
type Catalog = { municipalities: Municipality[]; pending: { id: string; code: string; requestedAt: string }[] }
type Dashboard = Catalog & { registered: number; active: number; inactive: number; managers: number; workers: number }
type Manager = { userId: string; municipalityId: string; name: string; surname: string; email: string
  isSuspended: boolean; isActive: boolean; emailVerified: boolean }
type Audit = { id: string; actorId?: string; action: string; resourceId?: string; municipalityId?: string
  occurredAt: string; result: string; correlationId: string }
const auditActions: Record<string, string> = {
  'system-admin.bootstrap': 'Aprovisionamiento de administrador general',
  'municipality.incorporation-requested': 'Solicitud de incorporación territorial',
  'municipality.activate': 'Activación de municipio',
  'municipality.deactivate': 'Desactivación de municipio',
  'municipal.transfer-in': 'Traslado de encargado',
  'municipal.invitation-accept': 'Aceptación de invitación de encargado',
  'worker.invitation-accept': 'Aceptación de invitación de trabajador',
}

function useCatalog() {
  return useApiQuery('system-catalog', (signal) => authed<Catalog>(root + '/municipalities', 'GET', undefined, signal))
}

export function SystemAdminLayout() {
  const navigate = useNavigate()
  const action = useAdministrativeAction()
  return <div className="system-admin">
    <header className="system-admin-heading">
      <Logo to={paths.admin} />
      <span>Administración general</span>
      <ThemeButton />
      <Button variant="secondary" icon={LogOut} disabled={action.busy} onClick={() => void action.perform(async () => {
        await logout(); navigate(paths.login, { replace: true }); return 'Sesión cerrada.'
      })}>Cerrar sesión</Button>
    </header>
    {action.feedback}
    <nav className="system-admin-nav" aria-label="Administración general">
      {nav.map(([path, label, Icon]) => <NavLink key={path} to={path} end={path === paths.admin}>
        <Icon size={18} aria-hidden="true" />{label}</NavLink>)}
      <NavLink to={paths.adminProfile}>Mi cuenta</NavLink>
      <PortalSwitch />
    </nav>
    <Outlet />
  </div>
}

export function SystemDashboard() {
  const query = useApiQuery('system-dashboard', (signal) => authed<Dashboard>(root + '/dashboard', 'GET', undefined, signal))
  return <main className="system-admin-main">
    <h1>Dashboard general</h1>
    <QueryContent query={query} loading="Cargando indicadores…">{(stats) => <>
      <dl className="system-admin-metrics">{[
        ['Municipios registrados', stats.registered], ['Municipios activos', stats.active],
        ['Municipios inactivos', stats.inactive], ['Encargados activos', stats.managers], ['Trabajadores registrados', stats.workers],
      ].map(([label, count]) => <div key={label} className="card"><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
      <section className="card system-admin-section"><h2>Municipios</h2>
        <MunicipalityTable municipalities={stats.municipalities} />
        <p>El total global de incidentes y el estado operativo de los servicios todavía carecen de una fuente administrativa.</p>
      </section>
    </>}</QueryContent>
  </main>
}

function MunicipalityTable({ municipalities }: { municipalities: Municipality[] }) {
  if (!municipalities.length) return <Empty>No hay municipios para mostrar.</Empty>
  return <div className="table-wrap"><table>
    <thead><tr><th scope="col">Municipio</th><th scope="col">INEGI</th><th scope="col">Cobertura</th></tr></thead>
    <tbody>{municipalities.map((item) => <tr key={item.id}>
      <td><Link to={paths.adminMunicipalities + '/' + item.id}>{item.name}</Link></td>
      <td>{item.stateCode}{item.municipalityCode}</td>
      <td><Badge tone={item.isActive ? 'green' : 'gray'}>{item.isActive ? 'Activo' : 'Inactivo'}</Badge></td>
    </tr>)}</tbody>
  </table></div>
}

export function SystemMunicipalities() {
  const { id } = useParams()
  const query = useCatalog()
  const [search, setSearch] = useState('')
  const [state, setState] = useState('')
  const [code, setCode] = useState('')
  const action = useAdministrativeAction(query.retry)
  function request(event: FormEvent) {
    event.preventDefault()
    void action.perform(async () => {
      await authed(root + '/municipalities/requests', 'POST', { code })
      setCode('')
      return 'Solicitud registrada. La cobertura debe incorporarse desde Geospatial.'
    })
  }
  return <main className="system-admin-main">
    <h1>{id ? 'Detalle municipal' : 'Municipios'}</h1>
    {action.feedback}
    <QueryContent query={query} loading="Consultando catálogo territorial…">{({ municipalities, pending }) => {
      const item = municipalities.find((entry) => entry.id === id)
      if (id) return item ? <section className="card system-admin-section">
        <Link to={paths.adminMunicipalities}>Volver a municipios</Link>
        <h2>{item.name}</h2>
        <MunicipalityTable municipalities={[item]} />
        <div className="button-row">
          <Link className="btn secondary" to={paths.adminManagers + '?municipio=' + item.id}>Consultar encargados</Link>
          <Button disabled={action.busy} variant="secondary" onClick={() => {
            if (!window.confirm(`¿${item.isActive ? 'Desactivar' : 'Habilitar'} la recepción de reportes en ${item.name}?`)) return
            void action.perform(async () => {
              await authed(`${root}/municipalities/${item.id}/active`, 'PUT', { active: !item.isActive })
              return 'Estado municipal actualizado.'
            })
          }}>{item.isActive ? 'Desactivar municipio' : 'Habilitar municipio'}</Button>
        </div>
      </section> : <Empty>No se encontró el municipio en Geospatial.</Empty>
      return <>
        <section className="card system-admin-section">
          <div className="system-admin-fields">
            <label>Buscar municipio<input value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            <label>Estado<select value={state} onChange={(event) => setState(event.target.value)}>
              <option value="">Todos</option><option value="active">Activos</option><option value="inactive">Inactivos</option>
            </select></label>
          </div>
          <MunicipalityTable municipalities={municipalities.filter((entry) =>
            (!state || entry.isActive === (state === 'active')) &&
            `${entry.name} ${entry.stateCode}${entry.municipalityCode}`.toLocaleLowerCase('es-MX').includes(search.trim().toLocaleLowerCase('es-MX')))} />
        </section>
        <section className="card system-admin-section">
          <h2>Incorporación territorial</h2>
          <p>Solicita cobertura mediante la clave INEGI. Geospatial validará la cartografía antes de que se pueda habilitar la recepción de reportes.</p>
          <form className="system-admin-fields" onSubmit={request}>
            <label>Clave INEGI<input required inputMode="numeric" pattern="[0-9]{5}" maxLength={5} value={code} onChange={(event) => setCode(event.target.value)} /></label>
            <Button type="submit" disabled={action.busy}>Solicitar incorporación</Button>
          </form>
          {pending.length ? <ul className="system-admin-pending">{pending.map((entry) => <li key={entry.id}>
            {entry.code} · Pendiente de cobertura · <IncidentDate value={entry.requestedAt} />
          </li>)}</ul> : <Empty>No hay incorporaciones pendientes.</Empty>}
        </section>
      </>
    }}</QueryContent>
  </main>
}

export function SystemManagers() {
  const [municipality, setMunicipality] = useState(() => new URLSearchParams(location.search).get('municipio') ?? '')
  const [search, setSearch] = useState('')
  const [term, submitSearch] = useState('')
  const [offset, move] = useState(0)
  const catalog = useCatalog()
  const params = new URLSearchParams({ offset: String(offset), search: term })
  if (municipality) params.set('municipalityId', municipality)
  const query = useApiQuery(params.toString(), (signal) => authed<Manager[]>(root + '/managers?' + params, 'GET', undefined, signal))
  const action = useAdministrativeAction(query.retry)
  return <main className="system-admin-main">
    <h1>Encargados municipales</h1>
    <QueryContent query={catalog} loading="Cargando municipios…">{({ municipalities }) => <>
      <section className="card system-admin-section">
        <form className="system-admin-fields" onSubmit={(event) => { event.preventDefault(); move(0); submitSearch(search) }}>
          <label>Nombre<input maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <label>Municipio<select value={municipality} onChange={(event) => { move(0); setMunicipality(event.target.value) }}>
            <option value="">Todos</option>{municipalities.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select></label>
          <Button type="submit">Buscar</Button>
        </form>
        {action.feedback}
        <QueryContent query={query} loading="Cargando encargados…">{(items) => <>
          {items.length ? <ul className="system-admin-pending">{items.slice(0, 50).map((item) =>
            <ManagerEntry key={item.userId + item.municipalityId} item={item} municipalities={municipalities} action={action} />
          )}</ul> : <Empty>No hay encargados con estos filtros.</Empty>}
          <PageControls offset={offset} next={items.length > 50 ? offset + 50 : null} move={move} limit={50} />
        </>}</QueryContent>
      </section>
      <PersonnelInvitations municipalities={municipalities} />
    </>}</QueryContent>
  </main>
}

function ManagerEntry({ item, municipalities, action }: {
  item: Manager; municipalities: Municipality[]; action: ReturnType<typeof useAdministrativeAction>
}) {
  const [destination, select] = useState('')
  function change(value: string, label: string) {
    if (!window.confirm(`¿${label} el acceso de ${item.name} ${item.surname}?`)) return
    void action.perform(async () => {
      await authed(`${root}/managers/${item.userId}/municipalities/${item.municipalityId}`, 'POST',
        { action: value, ...(value === 'transfer' && { destination }) })
      return 'Asignación actualizada.'
    })
  }
  const current = municipalities.find((entry) => entry.id === item.municipalityId)
  return <li><h3>{item.name} {item.surname}</h3><p>{item.email} · {current?.name ?? 'Municipio registrado'}</p>
    <Badge tone={item.isSuspended || !item.isActive ? 'gray' : 'green'}>
      {item.isSuspended ? 'Suspendido' : item.isActive && item.emailVerified ? 'Activo' : 'Cuenta inactiva o sin verificar'}
    </Badge>
    <div className="system-admin-fields">
      <Button variant="secondary" disabled={action.busy} onClick={() =>
        change(item.isSuspended ? 'resume' : 'suspend', item.isSuspended ? 'Reactivar' : 'Suspender')}>{item.isSuspended ? 'Reactivar' : 'Suspender'}</Button>
      <Button variant="secondary" disabled={action.busy} onClick={() => change('revoke', 'Revocar')}>Revocar</Button>
      <label>Municipio de destino<select value={destination} onChange={(event) => select(event.target.value)}>
        <option value="">Selecciona destino</option>{municipalities.filter((entry) => entry.isActive && entry.id !== item.municipalityId)
          .map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select></label>
      <Button variant="secondary" disabled={action.busy || !destination} onClick={() => change('transfer', 'Trasladar')}>Trasladar</Button>
    </div>
  </li>
}

export function SystemAudit() {
  const [action, setAction] = useState('')
  const [filter, setFilter] = useState('')
  const [municipality, setMunicipality] = useState('')
  const [offset, move] = useState(0)
  const catalog = useCatalog()
  const params = new URLSearchParams({ offset: String(offset) })
  if (filter) params.set('action', filter)
  if (municipality) params.set('municipalityId', municipality)
  const query = useApiQuery(params.toString(), (signal) => authed<Audit[]>(root + '/audit?' + params, 'GET', undefined, signal))
  return <main className="system-admin-main">
    <h1>Auditoría</h1>
    <section className="card system-admin-section">
      <form className="system-admin-fields" onSubmit={(event) => { event.preventDefault(); move(0); setFilter(action.trim()) }}>
        <label>Acción exacta<input maxLength={80} value={action} onChange={(event) => setAction(event.target.value)} /></label>
        <label>Municipio<select value={municipality} onChange={(event) => { move(0); setMunicipality(event.target.value) }}>
          <option value="">Todos</option>{catalog.state.status === 'success' && catalog.state.data.municipalities
            .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <Button type="submit">Filtrar</Button>
      </form>
      <QueryContent query={query} loading="Cargando auditoría…">{(items) => <>
        {items.length ? <div className="table-wrap"><table>
          <thead><tr><th scope="col">Fecha</th><th scope="col">Acción</th><th scope="col">Resultado</th><th scope="col">Referencias</th></tr></thead>
          <tbody>{items.slice(0, 50).map((item) => <tr key={item.id}>
            <td><IncidentDate value={item.occurredAt} /></td><td>{auditActions[item.action] ?? item.action}</td><td>{item.result}</td>
            <td><details><summary>Ver referencias</summary><p>Actor {item.actorId ?? 'Aprovisionamiento local'}</p>
              {item.resourceId && <p>Recurso {item.resourceId}</p>}{item.municipalityId && <p>Municipio {item.municipalityId}</p>}
              <p>Código de acción <code>{item.action}</code></p><p>Correlación {item.correlationId}</p></details></td>
          </tr>)}</tbody>
        </table></div> : <Empty>No hay acciones para estos filtros.</Empty>}
        <PageControls offset={offset} next={items.length > 50 ? offset + 50 : null} move={move} limit={50} />
      </>}</QueryContent>
    </section>
  </main>
}
