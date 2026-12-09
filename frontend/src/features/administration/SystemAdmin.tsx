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
import { activeManagers, loadManagerPages, managerCoverage } from './managerCoverage'
import './SystemAdmin.css'
import './adminClarity.css'

const root = '/identity/admin'
const nav = [[paths.admin, 'Inicio', LayoutDashboard], [paths.adminMunicipalities, 'Habilitar municipios', Building2],
  [paths.adminManagers, 'Encargados y permisos', Users], [paths.adminAudit, 'Auditoría', ClipboardList]] as const
type Catalog = { municipalities: Municipality[]; pending: { id: string; code: string; requestedAt: string }[] }
type Dashboard = Catalog & { registered: number; active: number; inactive: number; managers: number; workers: number }
type Manager = { userId: string; municipalityId: string; name: string; surname: string; email: string
  isSuspended: boolean; isActive: boolean; emailVerified: boolean }
type Audit = { id: string; actorId?: string; action: string; resourceId?: string; municipalityId?: string
  occurredAt: string; result: string; correlationId: string }
const auditActions: Record<string, string> = {
  'system-admin.bootstrap': 'Activación de cuenta de administrador general',
  'municipality.incorporation-requested': 'Solicitud de incorporación territorial',
  'municipality.activate': 'Activación de municipio',
  'municipality.deactivate': 'Desactivación de municipio',
  'municipal.transfer-in': 'Traslado de encargado',
  'municipal.invitation-accept': 'Aceptación de invitación de encargado',
  'worker.invitation-accept': 'Aceptación de invitación de trabajador',
  'municipal.suspend': 'Suspensión de encargado',
  'municipal.resume': 'Reactivación de encargado',
  'municipal.revoke': 'Revocación de encargado',
  'municipal.transfer': 'Traslado de encargado (origen)',
  'worker.suspend': 'Suspensión de trabajador',
  'worker.resume': 'Reactivación de trabajador',
  'worker.revoke': 'Revocación de trabajador',
  'municipal.invitation': 'Envío de invitación de encargado',
  'municipal.invitation-resend': 'Reenvío de invitación de encargado',
  'municipal.invitation-delivery': 'Entrega de correo de encargado',
  'worker.invitation': 'Envío de invitación de trabajador',
  'worker.invitation-resend': 'Reenvío de invitación de trabajador',
  'worker.invitation-delivery': 'Entrega de correo de trabajador',
  'municipal.invitation-revoke': 'Cancelación de invitación de encargado',
  'worker.invitation-revoke': 'Cancelación de invitación de trabajador',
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
  const [chosen, choose] = useState(() => new URLSearchParams(window.location.search).get('municipio') ?? '')
  const query = useApiQuery('system-dashboard', (signal) => authed<Dashboard>(root + '/dashboard', 'GET', undefined, signal))
  return <main className="system-admin-main guided-home">
    <div className="guided-intro"><span className="guided-eyebrow">Administración general</span><h1>¿Qué municipio quieres preparar?</h1><p>Habilita un municipio y designa a quien atenderá sus reportes. Todo desde esta pantalla.</p></div>
    <QueryContent query={query} loading="Consultando los municipios disponibles…">{stats => <>
      <MunicipalityWorkspace municipalities={stats.municipalities} refresh={query.retry} chosen={chosen} choose={choose} />
      <details className="card system-admin-section"><summary>Ver estadísticas generales</summary><dl className="system-admin-metrics">{[
        ['Municipios registrados', stats.registered], ['Municipios activos', stats.active], ['Municipios inactivos', stats.inactive], ['Encargados activos', stats.managers], ['Trabajadores registrados', stats.workers],
      ].map(([label, count]) => <div key={label} className="card"><dt>{label}</dt><dd>{count}</dd></div>)}</dl></details>
    </>}</QueryContent>
  </main>
}

function MunicipalityWorkspace({ municipalities, refresh, chosen, choose }: { municipalities: Municipality[]; refresh: () => void; chosen: string; choose: (id: string) => void }) {
  const [search, setSearch] = useState('')
  const selected = municipalities.find(item => item.id === chosen)
  const action = useAdministrativeAction(refresh)
  const visible = municipalities.filter(item => item.name.toLocaleLowerCase('es-MX').includes(search.trim().toLocaleLowerCase('es-MX')))
  const managers = useApiQuery('municipal-manager-coverage', signal => loadManagerPages(offset =>
    authed<Manager[]>(root + '/managers?' + new URLSearchParams({ offset: String(offset) }), 'GET', undefined, signal)))
  const knownManagers = managers.state.status === 'success' ? managers.state.data : undefined
  const needsManager = municipalities.filter(item => managerCoverage(item, knownManagers) === 'missing')
  return <><section className="card system-admin-section admin-coverage" aria-label="Municipios que necesitan encargado">
    <h2>Municipios que necesitan encargado</h2>
    <QueryContent query={managers} loading="Comprobando los encargados de cada municipio…" failureMessage={() => 'No pudimos consultar los encargados. No sabemos todavía qué municipios necesitan uno.'}>{() => needsManager.length ? <>
      <p>{needsManager.length === 1 ? 'Hay 1 municipio habilitado sin encargado activo.' : `Hay ${needsManager.length} municipios habilitados sin encargado activo.`} Elige uno para consultar o enviar su invitación.</p>
      <div className="admin-coverage-actions">{needsManager.map(item => <Button key={item.id} variant="secondary" onClick={() => { setSearch(''); choose(item.id) }}>{`Preparar ${item.name}`}</Button>)}</div>
    </> : <p>{municipalities.some(item => item.isActive) ? 'Todos los municipios habilitados tienen al menos un encargado activo.' : 'Todavía no hay municipios habilitados. Elige uno en el listado inferior para empezar.'}</p>}</QueryContent>
    <Button variant="secondary" onClick={managers.retry}>Actualizar estado de encargados</Button>
  </section><div className="guided-admin-workspace">
    <section className="card system-admin-section guided-choices"><h2>1. Elige el municipio</h2><label>Buscar por nombre<input placeholder="Ej. Xalapa" value={search} onChange={event => setSearch(event.target.value)} /></label>
      {!municipalities.length ? <Empty>No hay municipios con cobertura cargada. Solicita la incorporación territorial desde Habilitar municipios.</Empty> : !visible.length ? <Empty>No encontramos ese nombre. Prueba otra búsqueda.</Empty> : visible.map(item => <button type="button" key={item.id} className="guided-choice" aria-pressed={chosen === item.id} onClick={() => choose(item.id)}><Building2 size={21} aria-hidden="true"/><span><strong>{item.name}</strong><small>{({ inactive: 'Primero necesita habilitación', unknown: 'Encargado: sin comprobar', missing: 'Necesita encargado', ready: 'Tiene encargado activo' })[managerCoverage(item, knownManagers)]}</small></span><Badge tone={item.isActive ? 'green' : 'gray'}>{item.isActive ? 'Activo' : 'Inactivo'}</Badge></button>)}
    </section>
    <div className="guided-steps">{!selected ? <section className="card system-admin-section guided-empty"><Building2 size={42} aria-hidden="true"/><h2>Selecciona un municipio para empezar</h2><p>Podrás ver qué le falta y realizar el siguiente paso aquí mismo.</p></section> : <>
      <section className="card system-admin-section" aria-label="Habilitación del municipio"><div className="guided-step-heading"><span className="guided-number">2</span><div><h2>{selected.isActive ? `${selected.name} está habilitado` : `Habilitar ${selected.name}`}</h2><p>{selected.isActive ? 'Ya puede recibir reportes e incorporar personal.' : 'Permite que los ciudadanos reporten problemas y que el municipio organice reparaciones.'}</p></div></div>
      {action.feedback}{selected.isActive ? <Badge tone="green">Paso completado</Badge> : <Button disabled={action.busy} onClick={() => void action.perform(async () => { await authed(`${root}/municipalities/${selected.id}/active`, 'PUT', {active:true}); return `${selected.name} quedó habilitado.` })}>{action.busy ? 'Habilitando…' : `Habilitar ${selected.name}`}</Button>}</section>
      {selected.isActive ? <MunicipalityManagers key={selected.id} municipality={selected} managers={managers} /> : <section className="card system-admin-section"><h2>3. Designar encargado</h2><p>Este paso se abrirá al habilitar el municipio.</p></section>}
    </>}</div>
  </div></>
}

function MunicipalityManagers({ municipality, managers: query }: { municipality: Municipality; managers: ReturnType<typeof useApiQuery<Manager[]>> }) {
  return <section className="guided-steps"><div className="card system-admin-section"><div className="guided-step-heading"><span className="guided-number">3</span><div><h2>Designar encargado de {municipality.name}</h2><p>Esta persona revisará reportes, invitará trabajadores y organizará reparaciones.</p></div></div>
    <QueryContent query={query} loading="Comprobando quién tiene acceso…">{items => {const active=activeManagers(items, municipality.id); return active.length ? <><Badge tone="green">Ya tiene encargado activo</Badge><ul className="guided-names">{active.map(item => <li key={item.userId}>{item.name} {item.surname} · {item.email}</li>)}</ul><p>El encargado debe iniciar sesión con su propia cuenta para abrir el panel municipal.</p></> : <p>Este municipio no tiene encargado activo. Consulta las invitaciones de abajo; si ya hay una pendiente, espera a que la persona la acepte antes de enviar otra.</p>}}</QueryContent>
    <div className="button-row"><Button variant="secondary" onClick={query.retry}>Comprobar aceptación</Button><Link className="btn secondary" to={paths.adminManagers + '?municipio=' + municipality.id}>Administrar permisos</Link></div></div>
    <PersonnelInvitations municipalities={[municipality]} initialMunicipality={municipality.id}/>
  </section>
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
  const [chosen, choose] = useState('')
  const query = useCatalog()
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
        <h2>{item.name}</h2><p>{item.isActive ? 'Este municipio puede incorporar personal y recibir reportes.' : 'Habilita el municipio para que pueda recibir reportes e incorporar personal.'}</p>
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
        <MunicipalityWorkspace municipalities={municipalities} refresh={query.retry} chosen={chosen} choose={choose} />
        <details className="card system-admin-section"><summary>Administrar cobertura existente (incluye desactivar)</summary><MunicipalityTable municipalities={municipalities} /></details>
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
    <div className="guided-intro"><h1>Encargados municipales</h1><p>El encargado es la persona responsable de organizar la atención de problemas de un municipio. Revisa los reportes, incorpora trabajadores y supervisa las reparaciones. No administra otros municipios a menos que tenga autorización para hacerlo.</p></div>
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
      <PersonnelInvitations key={municipality} municipalities={municipalities} initialMunicipality={municipality} />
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
  const [customAction, setCustomAction] = useState('')
  const [municipality, setMunicipality] = useState('')
  const [offset, move] = useState(0)
  const catalog = useCatalog()
  const params = new URLSearchParams({ offset: String(offset) })
  if (filter) params.set('action', filter)
  if (municipality) params.set('municipalityId', municipality)
  const query = useApiQuery(params.toString(), (signal) => authed<Audit[]>(root + '/audit?' + params, 'GET', undefined, signal))
  return <main className="system-admin-main">
    <div className="guided-intro"><h1>Auditoría</h1><p>Consulta el historial de cambios administrativos para saber qué se hizo, cuándo y con qué resultado. Por ejemplo, habilitar un municipio, aceptar una invitación o suspender a un encargado. Esta pantalla es de consulta: no cambia permisos ni municipios.</p></div>
    <section className="card system-admin-section">
      <form className="system-admin-fields" onSubmit={(event) => { event.preventDefault(); move(0); setFilter((action === '__custom__' ? customAction : action).trim()) }}>
        <label>Tipo de actividad<select value={action} onChange={(event) => setAction(event.target.value)}><option value="">Todas las actividades</option>{Object.entries(auditActions).map(([code, label]) => <option key={code} value={code}>{label}</option>)}<option value="__custom__">Otra actividad (búsqueda avanzada)</option></select></label>
        {action === '__custom__' && <label>Código de actividad (opcional)<input maxLength={80} value={customAction} onChange={event => setCustomAction(event.target.value)} /></label>}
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
            <td><IncidentDate value={item.occurredAt} /></td><td>{auditActions[item.action] ?? item.action}</td><td><Badge tone={item.result === 'ok' ? 'green' : item.result === 'pending' ? 'orange' : 'gray'}>{({ ok: 'Exitosa', pending: 'Pendiente', 'smtp-accepted': 'Aceptada por servidor de correo', failed: 'Fallida' } as Record<string, string>)[item.result] ?? item.result}</Badge></td>
            <td><details><summary>Ver detalles de la actividad</summary><p>Actor {item.actorId ?? 'Aprovisionamiento local'}</p>
              {item.resourceId && <p>Recurso {item.resourceId}</p>}{item.municipalityId && <p>Municipio {item.municipalityId}</p>}
              <p>Código de acción <code>{item.action}</code></p><p>Correlación {item.correlationId}</p></details></td>
          </tr>)}</tbody>
        </table></div> : <Empty>No hay acciones para estos filtros.</Empty>}
        <PageControls offset={offset} next={items.length > 50 ? offset + 50 : null} move={move} limit={50} />
      </>}</QueryContent>
    </section>
  </main>
}
