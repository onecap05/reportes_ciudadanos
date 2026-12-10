import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LocateFixed } from 'lucide-react'
import { Link } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useMunicipalScope } from '../../app/access'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { ScopeSelect } from '../../layouts/PortalLayouts'
import { municipalIncidents, type Point } from '../../services/incidents'
import { moveStop, routing, validRoutePoint, type Criterion, type PlannableOrder, type Preview, type RouteInput } from '../../services/routing'
import { categories } from '../../types/civic'
import { PageControls, QueryContent } from '../incidents/IncidentUi'
import { OrderBadge } from '../incidents/OrderUi'
import { locateDevice } from '../incidents/reportLocation'
import { PriorityLabel } from '../municipal/PriorityRanking'
import { ItineraryLibrary } from './ItineraryLibrary'
import { positionLabel, RouteSummary, VisitDetails, WorkRouteMap } from './RoutePresentation'

export function MunicipalRoutePlanner() {
  const scope = useMunicipalScope()
  return <Planner key={scope.id} municipality={scope.id} />
}

function Planner({ municipality }: { municipality: string }) {
  const staff = useApiQuery(municipality, (signal) => municipalIncidents.staff(municipality, signal))
  const workers = staff.state.status === 'success' ? staff.state.data.filter((item) => item.role === 'worker' && !item.isSuspended) : []
  const [worker, setWorker] = useState('')
  const [crewId, setCrewId] = useState('')
  const crews = useApiQuery(municipality, signal => municipalIncidents.crews(municipality, signal))
  const teams = crews.state.status === 'success' ? crews.state.data.filter(team => team.isActive && workers.some(person => person.userId === team.leaderId)) : []
  const [offset, setOffset] = useState(0)
  const [selection, setSelection] = useState<PlannableOrder[]>([])
  const [start, setStart] = useState<Point>()
  const [end, setEnd] = useState<Point>()
  const [target, setTarget] = useState<'start' | 'end'>('start')
  const [criterion, setCriterion] = useState<Criterion>('efficient')
  const [selected, setSelected] = useState<string>()
  const [preview, setPreview] = useState<Preview>()
  const [request, setRequest] = useState<RouteInput>()
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState('')
  const [saveKey, setSaveKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedId, setSavedId] = useState<string>()
  const [updated, setUpdated] = useState(0)
  const [notice, setNotice] = useState('')
  const [gpsStatus, setGpsStatus] = useState('')
  const [gpsBusy, setGpsBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const gpsSequence = useRef(0)
  const saveLock = useRef(false)
  const orders = useApiQuery(worker ? `${municipality}:${worker}:${crewId}:${offset}` : '', (signal) =>
    routing.orders(municipality, worker, offset, signal, crewId || undefined))
  useEffect(() => () => { controller.current?.abort(); gpsSequence.current++ }, [])

  function reset() {
    controller.current?.abort()
    setPreview(undefined); setRequest(undefined); setPending(false); setFailure(''); setNotice('')
  }

  function setPoint(point: Point | undefined, destination: 'start' | 'end') {
    gpsSequence.current++
    setGpsBusy(false)
    setGpsStatus('')
    reset()
    if (destination === 'start') setStart(point)
    else setEnd(point)
  }

  async function useGps() {
    const sequence = ++gpsSequence.current
    setGpsBusy(true); setGpsStatus('')
    try {
      const { point } = await locateDevice(window.isSecureContext ? navigator.geolocation : undefined)
      if (sequence !== gpsSequence.current) return
      if (!validRoutePoint(point)) throw new Error('La ubicación está fuera del rango vial admitido.')
      setPoint(point, target)
    } catch (error) {
      if (sequence === gpsSequence.current) { setGpsBusy(false); setGpsStatus(errorText(error)) }
    }
  }

  async function calculate(input: RouteInput) {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setPreview(undefined); setFailure(''); setNotice(''); setRequest(input); setPending(true)
    try {
      const result = await routing.preview(municipality, input, current.signal)
      if (current.signal.aborted) return
      if (result.municipalityId !== municipality || result.workerId !== worker || (result.crewId ?? '') !== crewId)
        throw new Error('El recorrido no corresponde al trabajador y municipio seleccionados.')
      setSaveKey(crypto.randomUUID())
      setPreview(result)
      setSelected(result.stops[0]?.orderId)
    } catch (error) {
      if (!current.signal.aborted) setFailure(errorText(error))
    } finally {
      if (!current.signal.aborted) setPending(false)
    }
  }

  function calculateSelection(event: FormEvent) {
    event.preventDefault()
    if (start && selection.length && !pending) void calculate({ start, end, criterion, orderIds: selection.map((row) => row.orderId) })
  }

  async function save() {
    if (!preview?.saveToken || !saveKey || saveLock.current) return
    saveLock.current = true
    setSaving(true); setFailure('')
    try {
      const itinerary = await routing.save(municipality, saveKey, preview)
      setSavedId(itinerary.id); setUpdated((value) => value + 1)
      setNotice('Borrador guardado. Puedes publicarlo en Itinerarios guardados.')
    } catch (error) { setFailure(errorText(error)) }
    finally { saveLock.current = false; setSaving(false) }
  }

  const stop = preview?.stops.find((entry) => entry.orderId === selected)
  const selectedOrder = selection.find((row) => row.orderId === selected)
    ?? (orders.state.status === 'success' ? orders.state.data.items.find((row) => row.orderId === selected) : undefined)
  const points = Array.from(new Map([...selection, ...(orders.state.status === 'success' ? orders.state.data.items : [])]
    .map((row) => [row.orderId, row])).values()).map((row) => ({ id: row.orderId, position: row.position }))
  const names = new Map(workers.map((row) => [row.userId, `${row.name} ${row.surname}`]))

  return <main className="admin-content routing-page muni-route-planner">
    <header className="admin-toolbar"><div><h2>Planificador de recorridos</h2><p>Organiza las órdenes y publica itinerarios.</p><ScopeSelect /></div>
      <a className="btn secondary" href="#itinerarios-municipales">Ver itinerarios guardados</a>
    </header>
    <div className="routing-workspace">
      <aside className="card routing-card muni-planner-panel">
        <nav className="muni-section-nav" aria-label="Pasos del recorrido">
          <a href="#responsable-recorrido">1. Responsable</a><a href="#configurar-recorrido">2. Configurar</a>
          {preview && <a href="#resultado-recorrido">3. Resultado</a>}
        </nav>
        <h3 id="responsable-recorrido">Elige quién hará el recorrido</h3>
        <QueryContent query={staff} loading="Cargando trabajadores…">{() => workers.length ? (
          <label>Equipo o trabajador<select value={crewId ? `crew:${crewId}` : worker} disabled={saving} onChange={(event) => {
            const target = event.target.value; const team = teams.find(item => `crew:${item.id}` === target);
            setCrewId(team?.id ?? ''); setWorker(team?.leaderId ?? target); setOffset(0); setSelection([]); setSelected(undefined); reset()
          }}><option value="">Selecciona una opción</option>
            {teams.length > 0 && <optgroup label="Cuadrillas">{teams.map(team => <option key={team.id} value={`crew:${team.id}`}>{team.name} · responsable: {names.get(team.leaderId)}</option>)}</optgroup>}
            {workers.map((row) => <option key={row.userId} value={row.userId}>{names.get(row.userId)}</option>)}
          </select></label>
        ) : <div><Empty>No hay trabajadores disponibles para planificar.</Empty><Link to={paths.staff} className="btn secondary">Incorporar trabajadores</Link></div>}</QueryContent>
        {worker && <QueryContent query={orders} loading="Cargando órdenes…">{(data) => <>
          {crewId && <p>El itinerario se publicará para el responsable de la cuadrilla. Sus integrantes pueden atender las órdenes desde Mis trabajos.</p>}<p role="status">{selection.length} de 20 órdenes seleccionadas</p>
          {data.items.length === 0 && <Empty>No hay reparaciones activas para la opción seleccionada.</Empty>}
          <ul className="routing-order-list">{data.items.map((row) => {
            const checked = selection.some((item) => item.orderId === row.orderId)
            return <li key={row.orderId}>
              <label className="routing-check"><input type="checkbox" checked={checked}
                disabled={saving || (!checked && selection.length >= 20)} onChange={() => {
                  setSelection(checked ? selection.filter((item) => item.orderId !== row.orderId) : [...selection, row]); reset()
                }} /><strong>{categories[row.categoryCode]}</strong></label>
              <OrderBadge status={row.status} />
              {row.priorityLevel && <p><PriorityLabel level={row.priorityLevel} /> · {row.priorityScore} pts</p>}
              <Link to={paths.order(row.orderId)}>Consultar orden y ubicación</Link>
            </li>
          })}</ul>
          <PageControls offset={offset} next={data.nextOffset} move={setOffset} />
        </>}</QueryContent>}
        <form id="configurar-recorrido" onSubmit={calculateSelection}>
          <h3>Salida y criterio</h3>
          <div className="routing-editor">
            <p>Selecciona un punto en el mapa, usa tu ubicación o busca una dirección si el servicio está disponible.</p>
            <label>Punto a seleccionar en el mapa<select value={target} onChange={(event) => {
              gpsSequence.current++; setGpsBusy(false); setTarget(event.target.value as 'start' | 'end')
            }}><option value="start">Salida</option><option value="end">Destino opcional</option></select></label>
            <label>Criterio<select value={criterion} disabled={saving} onChange={(event) => { setCriterion(event.target.value as Criterion); reset() }}>
              <option value="efficient">Ruta eficiente</option><option value="priority">Ruta prioritaria</option>
            </select></label>
          </div>
          <p className="routing-muted">{criterion === 'efficient' ? 'Favorece tramos con menor tiempo de desplazamiento.'
            : 'Favorece la prioridad operativa y usa el tiempo de desplazamiento dentro de cada nivel.'}</p>
          <div className="button-row">
            <Button variant="secondary" icon={LocateFixed} disabled={gpsBusy || saving} onClick={() => void useGps()}>
              {gpsBusy ? 'Obteniendo ubicación…' : 'Usar mi ubicación actual'}
            </Button>
            {end && <Button variant="secondary" disabled={saving} onClick={() => setPoint(undefined, 'end')}>Quitar destino</Button>}
          </div>
          <ErrorMessage error={gpsStatus} />
          <dl className="routing-positions"><div><dt>Salida</dt><dd>{start ? "Punto marcado" : 'Por seleccionar'}</dd></div>
            <div><dt>Destino</dt><dd>{end ? "Punto marcado" : 'Sin destino final'}</dd></div></dl>
          {(!start || !selection.length) && <p role="status">{!selection.length ? 'Selecciona al menos una orden en el paso 1.' : 'Marca el punto de salida en el mapa o usa tu ubicación.'}</p>}
          <Button type="submit" disabled={!start || !selection.length || pending || saving}>{pending ? 'Calculando…' : 'Calcular ruta'}</Button>
        </form>
        <AddressPicker municipality={municipality} apply={(point) => setPoint(point, target)} />
        <CoordinatePicker key={target} apply={(point) => setPoint(point, target)} />
      </aside>
      <section className="card routing-card muni-planner-map" aria-label="Mapa y resultado del recorrido">
        <WorkRouteMap municipality={municipality} preview={preview} start={start} end={end} selected={selected}
          points={points} pick={(point) => { if (!saving && validRoutePoint(point)) setPoint(point, target) }} select={setSelected} />
        {stop ? <VisitDetails stop={stop} order={selectedOrder} worker={false} /> : selectedOrder && (
          <p aria-live="polite">{categories[selectedOrder.categoryCode]} · Ubicación seleccionada en el mapa</p>
        )}
        <ErrorMessage error={failure} />
        {failure && !preview && request && <Button variant="secondary" disabled={pending} onClick={() => void calculate(request)}>Reintentar cálculo</Button>}
        {preview && <>
          <h3 id="resultado-recorrido">Revisar y guardar el recorrido</h3>
          <RouteSummary preview={preview} currentOrders={selection} selected={selected} select={setSelected}
            move={preview.status === 'complete' && !saving ? (index, by) => void calculate({
              start: preview.start, end: preview.end ?? undefined, criterion: preview.criterion,
              orderIds: moveStop(preview.stops.map((row) => row.orderId), index, by), fixedOrder: true,
            }) : undefined} />
          {preview.status === 'partial' && <p>Para reordenar, quita las órdenes excluidas de la selección y calcula de nuevo.</p>}
          <Button disabled={saving || !preview.saveToken || Boolean(notice)} onClick={() => void save()}>{saving ? 'Guardando…' : 'Guardar itinerario'}</Button>
          {notice && <p role="status">{notice}</p>}
        </>}
      </section>
    </div>
    <div id="itinerarios-municipales"><ItineraryLibrary municipality={municipality} selected={savedId} choose={setSavedId} updated={updated}
      names={names} reuseStart={(point) => setPoint(point, 'start')} /></div>
  </main>
}

function CoordinatePicker({ apply }: { apply: (point: Point) => void }) {
  const [problem, setProblem] = useState('')
  return <details className="routing-picker"><summary>Opciones avanzadas de ubicación</summary>
    <form onSubmit={(event) => {
      event.preventDefault()
      const fields = new FormData(event.currentTarget)
      const point = { latitude: Number(fields.get('latitude')), longitude: Number(fields.get('longitude')) }
      if (validRoutePoint(point)) { apply(point); setProblem('') }
      else setProblem('Introduce coordenadas válidas.')
    }}>
      <label>Latitud<input name="latitude" type="number" step="any" required /></label>
      <label>Longitud<input name="longitude" type="number" step="any" required /></label>
      <Button variant="secondary" type="submit">Usar coordenadas</Button><ErrorMessage error={problem} />
    </form>
  </details>
}

function AddressPicker({ municipality, apply }: { municipality: string; apply: (point: Point) => void }) {
  const status = useApiQuery(municipality, (signal) => routing.address(municipality, undefined, signal))
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const matches = useApiQuery(query, (signal) => routing.address(municipality, query, signal))
  if (status.state.status !== 'success' || status.state.data.status !== 'available') return null
  return <details className="routing-picker"><summary>Buscar dirección</summary>
    <form onSubmit={(event) => {
      event.preventDefault()
      const normalized = text.trim()
      if (normalized.length >= 3) { if (normalized === query) matches.retry(); else setQuery(normalized) }
    }}>
      <label>Dirección<input value={text} minLength={3} maxLength={140} required onChange={(event) => setText(event.target.value)} /></label>
      <Button type="submit" variant="secondary">Buscar</Button>
    </form>
    {query && <QueryContent query={matches} loading="Buscando dirección…">{(data) =>
      data.status === 'busy' || data.status === 'unavailable' ? <Empty>El buscador no está disponible ahora. Intenta de nuevo.</Empty>
        : data.items?.length ? <ul className="routing-library-list">{data.items.map((item) => <li key={item.label + positionLabel(item.position)}>
          <Button variant="secondary" onClick={() => { apply(item.position); setQuery('') }}>{item.label}</Button>
        </li>)}</ul> : <Empty>No se encontró esa dirección.</Empty>
    }</QueryContent>}
  </details>
}
