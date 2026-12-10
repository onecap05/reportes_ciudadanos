import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ChevronRight, MapPin } from 'lucide-react'
import { Link, Outlet, useLocation, useMatch, useParams, useSearchParams } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { ApiError } from '../../services/connectedAccount'
import { addressLine, incidentStatuses, municipalIncidents, type IncidentSummary, type MunicipalDecision } from '../../services/incidents'
import { categories } from '../../types/civic'
import { IncidentDate, PageControls, EvidenceList, QueryContent, StatusBadge } from '../incidents/IncidentUi'
import { communityPriorityLabel } from '../../services/community'
import { PriorityLabel } from './PriorityRanking'
import { IncidentReportActions } from './IncidentReportActions'
import { incidentDateBounds, incidentDateError, localToday } from './incidentReportData'

import { ResolutionPhoto } from '../incidents/OrderUi'
import { CivicMap } from '../geospatial/Map'
import type { GeoPosition } from '../../services/geospatial'

const decisions: Record<MunicipalDecision, string> = {
  InReview: 'Iniciar revisión', Rejected: 'Rechazar', Cancelled: 'Cancelar atención', Resolved: 'Confirmar reparación y resolver',
}
function nextDate(day: string) {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

function IncidentDateFilters({ initialFrom, initialUntil }: { initialFrom: string; initialUntil: string }) {
  const [from, setFrom] = useState(initialFrom)
  const [until, setUntil] = useState(initialUntil)
  const [today, setToday] = useState(() => localToday())
  useEffect(() => {
    const refresh = () => setToday(localToday())
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const bounds = incidentDateBounds(from, until, today)
  const error = incidentDateError(from, until, { today })
  return <>
    <label>Desde (UTC)<input type="date" name="from" value={from} min={bounds.fromMin} max={bounds.fromMax}
      aria-invalid={Boolean(error)} aria-describedby={error ? 'incident-date-error' : undefined}
      onFocus={() => setToday(localToday())} onChange={event => { setToday(localToday()); setFrom(event.target.value) }} /></label>
    <label>Hasta (UTC, inclusive)<input type="date" name="until" value={until} min={bounds.untilMin} max={bounds.untilMax}
      aria-invalid={Boolean(error)} aria-describedby={error ? 'incident-date-error' : undefined}
      onFocus={() => setToday(localToday())} onChange={event => { setToday(localToday()); setUntil(event.target.value) }} /></label>
    {error && <p id="incident-date-error" className="form-error" role="alert" style={{ gridColumn: '1 / -1' }}>{error}</p>}
  </>
}

export function IncidentsAdmin() {
  const { id: municipality, label: municipalityLabel } = useMunicipalScope()
  const [search, update] = useSearchParams()
  const review = useMatch(paths.incidents + '/:folio')
  const serialized = search.toString()
  const rawOffset = Number(search.get('offset'))
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 && rawOffset <= 100000 ? rawOffset : 0
  const query = useApiQuery(municipality + '?' + serialized, async (signal) => {
    const error = incidentDateError(search.get('from') ?? '', search.get('until') ?? '')
    if (error) throw new Error(error)
    const filters = new URLSearchParams()
    for (const key of ['folio', 'status', 'categoryCode', 'from', 'order']) {
      const value = search.get(key)
      if (value) filters.set(key, value)
    }
    const until = search.get('until')
    if (until) {
      filters.set('to', nextDate(until))
    }
    filters.set('offset', String(offset))
    return municipalIncidents.list(municipality, filters, signal)
  })

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    if (incidentDateError(String(values.get('from') ?? ''), String(values.get('until') ?? ''))) return
    const params = new URLSearchParams()
    for (const [name, value] of values) {
      if (typeof value === 'string' && value.trim()) params.set(name, value.trim())
    }
    update(params)
  }

  if (review) return <Outlet />
  return <main className="admin-content muni-list">
    <div className="admin-toolbar"><div><h2>Bandeja de incidentes</h2><p>Revisa reportes y asigna reparaciones.</p></div></div>
      <form key={serialized} className="card muni-filters civic-filters incident-filters" onSubmit={filter}>
        <label>Folio<input name="folio" defaultValue={search.get('folio') ?? ''} placeholder="Buscar por folio" maxLength={64} /></label>
        <label>Estado<select name="status" defaultValue={search.get('status') ?? ''}>
          <option value="">Todos los estados</option>
          {Object.entries(incidentStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Categoría<select name="categoryCode" defaultValue={search.get('categoryCode') ?? ''}>
          <option value="">Todas las categorías</option>
          {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <IncidentDateFilters key={serialized} initialFrom={search.get('from') ?? ''} initialUntil={search.get('until') ?? ''} />
        <label>Orden<select name="order" defaultValue={search.get('order') ?? 'desc'}>
          <option value="desc">Más recientes primero</option><option value="asc">Más antiguos primero</option>
        </select></label>
        <Button type="submit">Aplicar filtros</Button>
        {serialized && <Button variant="secondary" onClick={() => update({})}>Limpiar filtros</Button>}
        <IncidentReportActions key={municipality} municipality={municipality} municipalityLabel={municipalityLabel} />
      </form>
    <section className="card incident-list-panel muni-table-card">
      <QueryContent query={query} loading="Cargando incidentes…">{(page) => <>
        <div className="muni-table-summary"><strong>{page.items.length} incidentes en esta página</strong><Button variant="secondary" onClick={query.retry}>Actualizar</Button></div>
        {page.items.length === 0 ? <Empty>No hay incidentes con estos filtros.</Empty> : <div className="table-wrap"><table>
          <thead><tr><th scope="col">Problema / folio</th><th scope="col">Ubicación</th><th scope="col">Fecha</th><th scope="col">Categoría</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr></thead>
          <tbody>{page.items.map((item) => <tr key={item.id}>
            <td><div className="muni-incident-cell"><span><MapPin size={17} /></span><div><strong>{item.report?.title ?? categories[item.categoryCode]}</strong><div className="folio-secondary">{item.report?.folio}</div></div></div></td><td>{addressLine(item.report?.address) || "Ubicación seleccionada en el mapa"}</td><td><IncidentDate value={item.createdAt} /></td>
            <td>{categories[item.categoryCode]}</td><td><StatusBadge status={item.status} /></td>
            <td><Link className="muni-action-link" to={{ pathname: paths.review(item.id), search: serialized }} aria-label={'Ver incidente ' + (item.report?.title ?? categories[item.categoryCode])}>{item.status === "Pending" ? "Revisar" : "Ver incidente"} <ChevronRight size={15} /></Link></td>
          </tr>)}</tbody>
        </table></div>}
        <PageControls offset={offset} next={page.nextOffset} move={(next) => update((params) => {
          const updated = new URLSearchParams(params)
          if (next) updated.set('offset', String(next))
          else updated.delete('offset')
          return updated
        })} />
      </>}</QueryContent>
    </section>
  </main>
}

export function ReviewIncident() {
  const { search } = useLocation()
  const { id: municipality } = useMunicipalScope()
  const { folio: id = '' } = useParams()
  const detail = useApiQuery(municipality + '/' + id, (signal) => municipalIncidents.detail(municipality, id, signal))
  return <main className="admin-content muni-detail">
      <Link className="muni-action-link" to={{ pathname: paths.incidents, search }}><ArrowLeft size={16} /> Volver a problemas reportados</Link>
      <QueryContent query={detail} loading="Cargando incidente…">
        {(incident) => <ReviewContent incident={incident} refresh={detail.retry} />}
      </QueryContent>
  </main>
}

function ReviewContent({ incident, refresh }: { incident: IncidentSummary; refresh: () => void }) {
  const [statusOffset, setStatusOffset] = useState(0)
  const [reportOffset, setReportOffset] = useState(0)
  const { municipalityId: municipality, id } = incident
  const reports = useApiQuery(id + ':' + reportOffset, (signal) => municipalIncidents.reports(municipality, id, reportOffset, signal))
  const history = useApiQuery(id + ':' + statusOffset, (signal) => municipalIncidents.history(municipality, id, statusOffset, signal))
  const priority = useApiQuery(id, (signal) => municipalIncidents.priority(municipality, id, signal))
  const point: GeoPosition = [incident.longitude, incident.latitude]
  return <>
    <header className="muni-detail-title"><div><StatusBadge status={incident.status} /> <small>{incident.report?.folio}</small>
      <h2>{incident.report?.title ?? categories[incident.categoryCode]}</h2>
      <p>{categories[incident.categoryCode]} · <IncidentDate value={incident.createdAt} /></p></div>
      <a className="btn secondary" href={`https://www.openstreetmap.org/?mlat=${incident.latitude}&mlon=${incident.longitude}#map=17/${incident.latitude}/${incident.longitude}`} target="_blank" rel="noopener noreferrer">Ver ubicación en el mapa</a>
    </header>
    <div className="muni-detail-grid muni-incident-detail-grid">
    <div>
    <section className="card muni-panel">
      <h3>Reportes asociados</h3>
      <QueryContent query={reports} loading="Cargando reportes…">{(page) => <>
        {page.items.length === 0 && <Empty>No hay reportes asociados.</Empty>}
        {page.items.map((report) => <details key={report.id} open={page.items[0]?.id === report.id}>
          <summary>{report.title} <span className="folio-secondary">{report.folio}</span></summary>
          <p>{report.description}</p><IncidentDate value={report.createdAt} />
          <MunicipalPhotos municipality={municipality} incident={id} report={report.id} />
        </details>)}
        <PageControls offset={reportOffset} next={page.nextOffset} move={setReportOffset} />
      </>}</QueryContent>
    </section>
    <section className="card muni-panel municipal-community-priority" aria-labelledby="municipal-priority-heading">
      <h3 id="municipal-priority-heading">Prioridad operativa sugerida</h3>
      <QueryContent query={priority} loading="Consultando prioridad actualizada…">{(page) => {
        const recommendation = page.items[0]
        if (!recommendation) return <Empty>No hay una prioridad operativa activa para este estado.</Empty>
        const community = recommendation.factors.find((factor) => factor.key === 'community')
        return <>
          <p><PriorityLabel level={recommendation.level} /> <strong>{recommendation.score} puntos operativos</strong></p>
          <p><strong>{recommendation.confirmations ?? 'Sin datos'} confirmaciones</strong>
            {recommendation.communityPriority && <> · Nivel comunitario {communityPriorityLabel(recommendation.communityPriority).toLowerCase()}</>}</p>
          <p>La participación comunitaria aporta <strong>{community?.available ? community.points : '—'} puntos</strong>.</p>
          <p>{recommendation.explanation}</p>
          {recommendation.communityUpdatedAt && <p>Última actualización comunitaria: <IncidentDate value={recommendation.communityUpdatedAt} /></p>}
        </>
      }}</QueryContent>
      <Button variant="secondary" onClick={priority.retry}>Actualizar prioridad</Button>
    </section>
    </div>
    <aside>
    <section className="card muni-panel muni-detail-map"><h3>Ubicación</h3>
      <p>{addressLine(incident.report?.address) || 'Ubicación seleccionada en el mapa'}</p>
      <CivicMap selected={point} focus={{ center: point, zoom: 16 }} label="Ubicación del incidente" />
    </section>
    <section className="card muni-panel"><IncidentActions incident={incident} refresh={refresh} /></section>
    <section className="card muni-panel">
      <h3>Historial de estados</h3>
      <QueryContent query={history} loading="Cargando historial…">{(page) => <>
        {page.items.length ? <ol>{page.items.map((entry) => <li key={entry.id}>
          <IncidentDate value={entry.occurredAt} /> · {incidentStatuses[entry.previousStatus]} → {incidentStatuses[entry.newStatus]}
          {entry.observation && <p>{entry.observation}</p>}
        </li>)}</ol> : <Empty>El incidente aún no tiene cambios de estado.</Empty>}
        <PageControls offset={statusOffset} next={page.nextOffset} move={setStatusOffset} />
      </>}</QueryContent>
    </section>
    </aside>
    </div>
  </>
}

function MunicipalPhotos({ municipality, incident, report }: { municipality: string; incident: string; report: string }) {
  const query = useApiQuery(report, (signal) => municipalIncidents.evidence(municipality, incident, report, signal))
  return <QueryContent query={query} loading="Cargando evidencias…">
    {(page) => <EvidenceList items={page.items} download={(id, signal) => municipalIncidents.photo(municipality, incident, report, id, signal)} />}
  </QueryContent>
}

function IncidentActions({ incident, refresh }: { incident: IncidentSummary; refresh: () => void }) {
  const [observation, setObservation] = useState('')
  const [worker, setWorker] = useState('')
  const crews = useApiQuery(incident.status === 'InReview' ? incident.municipalityId : '', signal => municipalIncidents.crews(incident.municipalityId, signal))
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const { municipalityId: municipality, id, status, revision } = incident
  const staff = useApiQuery(status === 'InReview' ? municipality : '', (signal) => municipalIncidents.staff(municipality, signal))
  const completion = useApiQuery(status === 'InProgress' ? id : '', (signal) => municipalIncidents.completedOrder(municipality, id, signal))
  const workers = staff.state.status === 'success' ? staff.state.data.filter(({ role, isSuspended }) => role === 'worker' && !isSuspended) : []
  const teams = crews.state.status === 'success' ? crews.state.data.filter(team => team.isActive && team.memberIds.every(member => workers.some(person => person.userId === member))) : []
  const selectedWorker = workers.find(member => member.userId === worker)
  const actions: MunicipalDecision[] = status === 'Pending' ? ['InReview', 'Cancelled']
    : status === 'InReview' ? ['Rejected', 'Cancelled']
      : status === 'Assigned' ? ['Cancelled']
        : status === 'InProgress' && completion.state.status === 'success'
          ? completion.state.data ? ['Resolved'] : ['Cancelled'] : []
  const note = observation.trim()
  const changed = failure instanceof ApiError && failure.status === 409

  async function perform(action: () => Promise<unknown>) {
    if (busy || changed) return
    setBusy(true)
    setFailure(undefined)
    try {
      await action()
      refresh()
    } catch (error) { setFailure(error) }
    finally { setBusy(false) }
  }

  return <section className="incident-workflow-controls" aria-busy={busy}>
    <h3>Siguiente paso</h3>
    <p>{status === 'Pending' ? 'Revisa la descripción y las evidencias antes de iniciar la atención.' : status === 'InReview' ? 'Selecciona una cuadrilla o un trabajador para que atienda este problema. Si todavía no tienes personal, incorpóralo primero.' : status === 'Assigned' ? 'La orden está asignada. Espera a que el trabajador inicie la reparación.' : status === 'InProgress' ? 'Consulta el avance antes de resolver el incidente.' : 'Consulta el historial de este incidente.'}</p>
    {status === 'InProgress' && <QueryContent query={completion} loading="Comprobando la orden de trabajo…">
      {(work) => work ? <><p>El trabajador terminó la reparación. Revisa la fotografía antes de resolver el problema. <Link to={paths.order(work.id)}>Consultar orden</Link></p><ResolutionPhoto order={work} load={signal => municipalIncidents.resolutionPhoto(municipality, work.id, signal)} /></>
        : <p>La resolución requiere que la cuadrilla finalice su orden. <Button variant="secondary" onClick={completion.retry}>Actualizar orden</Button></p>}
    </QueryContent>}
    {(actions.length > 0 || status === 'InReview') && <label>Observación o motivo
      <textarea maxLength={1000} value={observation} onChange={(event) => setObservation(event.target.value)} />
      <small>Solo es necesario escribir un motivo si rechazas o cancelas.</small>
    </label>}
    <div className="button-row">
      {actions.map((action) => <Button key={action} variant={action === 'InReview' || action === 'Resolved' ? 'primary' : 'secondary'}
        disabled={busy || changed || ((action === 'Rejected' || action === 'Cancelled') && !note)}
        onClick={() => void perform(() => municipalIncidents.status(municipality, id, { status: action, revision, observation: note }))}>
        {decisions[action]}
      </Button>)}
    </div>
    {status === 'InReview' && <QueryContent query={staff} loading="Cargando trabajadores…">{() => workers.length ? <>
      <label>¿Quién realizará la reparación?<select value={worker} onChange={(event) => setWorker(event.target.value)}>
        <option value="">Selecciona una cuadrilla o persona</option>
        {teams.length > 0 && <optgroup label="Cuadrillas activas">{teams.map(team => <option key={team.id} value={`crew:${team.id}`}>{team.name} · {team.memberIds.length} integrantes</option>)}</optgroup>}
        {workers.map((member) => <option key={member.userId} value={member.userId}>{member.name} {member.surname} ({member.email})</option>)}
      </select></label>
      {selectedWorker && <small className="muni-selected-contact">{selectedWorker.email}</small>}
      <Button disabled={busy || changed || !(workers.some((member) => member.userId === worker) || teams.some(team => `crew:${team.id}` === worker))}
        onClick={() => void perform(() => municipalIncidents.assign(municipality, id, { revision, ...(worker.startsWith('crew:') ? { crewId: worker.slice(5) } : { workerId: worker }), observation: note }))}>Asignar reparación</Button>
    </> : <div><Empty>No hay trabajadores habilitados en este municipio.</Empty><Link className="btn secondary" to={paths.staff}>Incorporar trabajadores</Link></div>}</QueryContent>}
    {busy && <p role="status">Guardando cambios…</p>}
    <ErrorMessage error={failure ? errorText(failure) : ''} />
    {changed && <Button variant="secondary" onClick={refresh}>Cargar revisión vigente</Button>}
  </section>
}
