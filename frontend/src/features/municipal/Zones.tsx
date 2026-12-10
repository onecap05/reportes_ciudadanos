import { useMemo, useRef, useState } from 'react'
import { MapPin, RefreshCw, Search, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { ScopeSelect } from '../../layouts/PortalLayouts'
import { ApiError } from '../../services/connectedAccount'
import { geospatial, type GeoAnalysis, type GeoPosition } from '../../services/geospatial'
import { addressLine, incidentStatuses, municipalIncidents, publicIncidents, type ActiveIncidentStatus, type IncidentPriority, type IncidentStatus,
  type PriorityFilters, type PriorityLevel } from '../../services/incidents'
import { categories, type Category } from '../../types/civic'
import { CivicMap } from '../geospatial/Map'
import { useMediaUrl } from '../incidents/EvidenceCapture'
import { priorityMarkers, priorityPoints } from '../geospatial/priorityMarkers'
import { IncidentDate, PageControls, QueryContent, StatusBadge } from '../incidents/IncidentUi'
import { PriorityLabel, PriorityRanking, PriorityRecommendation } from './PriorityRanking'
import './priorityMap.css'

const operationalMarkers: Record<IncidentStatus, { text: string; color: string }> = { Pending: { text: 'P', color: '#475569' }, InReview: { text: 'R', color: '#7045bc' }, Assigned: { text: 'A', color: '#185abd' }, InProgress: { text: 'E', color: '#9a5700' }, Resolved: { text: '✓', color: '#18743a' }, Rejected: { text: 'X', color: '#ad3030' }, Cancelled: { text: 'C', color: '#475569' } }
const pageSize = 20
const activeStatuses: ActiveIncidentStatus[] = ['Pending', 'InReview', 'Assigned', 'InProgress']
const mapViews = {
  combined: 'Incidentes + zonas',
  incidents: 'Incidentes',
  clusters: 'Grupos de incidentes',
  hotspots: 'Zonas de concentración',
}
type MapView = keyof typeof mapViews
const emptyPoints = priorityPoints([])
const timeout = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(15000)])

export function MunicipalMap() {
  const { id } = useMunicipalScope()
  return <OperationalMap key={id} municipality={id} />
}

function OperationalMap({ municipality }: { municipality: string }) {
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const [folio, setFolio] = useState('')
  const [offset, setOffset] = useState(0)
  const [selected, select] = useState('')
  const [focus, setFocus] = useState<{ center: GeoPosition; zoom: number }>()
  const query = useApiQuery(JSON.stringify([municipality, status, category, folio, offset]), (signal) => {
    const params = new URLSearchParams({ limit: '30', offset: String(offset) })
    if (status) params.set('status', status)
    if (category) params.set('categoryCode', category)
    if (folio) params.set('folio', folio)
    return municipalIncidents.list(municipality, params, signal)
  })
  const boundary = useApiQuery(municipality, (signal) => geospatial.boundary(municipality, signal))
  const items = query.state.status === 'success' ? query.state.data.items : []
  const item = items.find((entry) => entry.id === selected)
  const photo = useMunicipalMapPhoto(item?.id)
  const locations = new Map<string, typeof items>()
  for (const entry of items) { const key = `${entry.longitude.toFixed(5)},${entry.latitude.toFixed(5)}`; locations.set(key, [...(locations.get(key) ?? []), entry]) }
  const pins = [...locations.values()].map(group => { const entry = group.find(row => row.id === selected) ?? group[0]; const marker = operationalMarkers[entry.status]; return { id: entry.id, point: [entry.longitude, entry.latitude] as GeoPosition, text: group.length > 1 ? String(group.length) : marker.text, color: group.length > 1 ? '#334155' : marker.color, label: group.length > 1 ? `${group.length} incidentes en este punto; consulta la lista` : `${incidentStatuses[entry.status]}: ${entry.report?.title ?? categories[entry.categoryCode]}`, kind: 'stop' as const, active: group.some(row => row.id === selected) } })
  function changePage(value: number) {
    setOffset(value)
    select('')
    setFocus(undefined)
  }
  const selectedGroup = item ? locations.get(`${item.longitude.toFixed(5)},${item.latitude.toFixed(5)}`) ?? [] : []
  function locate(id: string) {
    const entry = items.find(row => row.id === id)
    if (!entry) return
    select(id); setFocus({center:[entry.longitude,entry.latitude],zoom:16})
  }
  return <main className="muni-map-page">
      <section className="muni-map-list"><h2>Problemas del municipio</h2>
        <form className="muni-map-search" onSubmit={event => {
          event.preventDefault()
          setFolio(String(new FormData(event.currentTarget).get('folio') ?? '').trim())
          changePage(0)
        }}><input name="folio" aria-label="Folio" placeholder="Buscar por folio" maxLength={64} /><Button type="submit" variant="secondary" icon={Search} aria-label="Buscar por folio" /></form>
        <div className="muni-map-filters">
          <label>Estado<select value={status} onChange={event => {setStatus(event.target.value);changePage(0)}}><option value="">Todos</option>{Object.entries(incidentStatuses).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>Categoría<select value={category} onChange={event => { setCategory(event.target.value); changePage(0) }}><option value="">Todas</option>{Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        </div>
        <Link className="muni-action-link" to={paths.zones}>Ver qué atender primero</Link>
        <QueryContent query={query} loading="Buscando problemas…">{page => <>
          <p className="guided-hint">{page.items.length} {page.items.length === 1 ? 'problema' : 'problemas'} en esta página</p>
          {page.items.length ? <div className="guided-map-items">{page.items.map(entry => <button key={entry.id} type="button"
            className="guided-choice" aria-pressed={selected === entry.id} onClick={() => locate(entry.id)}>
            <div className="muni-map-thumb">{selected === entry.id && photo ? <img src={photo} alt="" /> : <MapPin aria-hidden="true" size={19} />}</div>
            <span><StatusBadge status={entry.status} /><strong>{entry.report?.title ?? categories[entry.categoryCode]}</strong>
              <small>{addressLine(entry.report?.address) || 'Ubicación registrada en el mapa'}</small></span>
          </button>)}</div> : <Empty>No hay problemas con este filtro.</Empty>}
          <PageControls offset={offset} next={page.nextOffset} limit={30} move={changePage}/>
        </>}</QueryContent>
      </section>
      <section className="muni-map-workspace"><div className="muni-map-tools"><Button variant="secondary" onClick={() => {select('');setFocus(undefined);boundary.retry()}}>Ver todo el municipio</Button></div>
      {boundary.state.status === 'error' && <><ErrorMessage error="No se pudo cargar el límite del municipio. Los puntos disponibles se muestran sin ese límite."/><Button variant="secondary" onClick={boundary.retry}>Reintentar límite</Button></>}
      <div className="priority-map-frame"><CivicMap interactive showGeolocate={false} label="Mapa de problemas del municipio" focus={focus} boundary={boundary.state.status === 'success' ? boundary.state.data : undefined} onRouteStop={locate} routePins={pins}/></div>
      <div className="operational-legend" aria-label="Significado de los marcadores">{Object.entries(operationalMarkers).map(([key,marker]) => <span key={key}><b style={{background:marker.color}}>{marker.text}</b>{incidentStatuses[key as IncidentStatus]}</span>)}<span><b style={{background:'#334155'}}>2+</b> Varios problemas juntos</span></div>
      {item && <aside className="card muni-map-popup" aria-label="Problema seleccionado">
        <Button className="muni-map-close" variant="secondary" icon={X} aria-label="Cerrar ficha" onClick={() => select('')} />
        {photo && <img src={photo} alt="Fotografía pública del incidente" />}
        <div><StatusBadge status={item.status} /><p className="folio-secondary">{item.report?.folio}</p>
          <h3>{item.report?.title ?? categories[item.categoryCode]}</h3>
          <p><MapPin size={15} /> {addressLine(item.report?.address) || 'Ubicación registrada en el mapa'}</p>
          <Link className="btn primary" to={paths.review(item.id)}>Abrir reporte y atender</Link>
          {selectedGroup.length > 1 && <><h4>Otros problemas en este punto</h4>{selectedGroup.filter(row => row.id !== item.id).map(row => <Button key={row.id} variant="secondary" onClick={() => locate(row.id)}>{row.report?.title ?? categories[row.categoryCode]}</Button>)}</>}
        </div>
      </aside>}
      </section>
  </main>
}

function useMunicipalMapPhoto(incident?: string) {
  const evidence = useApiQuery(incident ?? '', signal => publicIncidents.evidence(incident!, signal))
  const first = evidence.state.status === 'success' ? evidence.state.data.find(item => item.mimeType.startsWith('image/')) : undefined
  const photo = useApiQuery(first ? incident + '/' + first.id : '', signal => publicIncidents.photo(incident!, first!.id, signal))
  return useMediaUrl(photo.state.status === 'success' ? photo.state.data : undefined)
}

export function Zones() {
  const { id, label } = useMunicipalScope()
  return <PriorityMap key={id} municipality={id} municipalityName={label} />
}

function PriorityMap({ municipality, municipalityName }: { municipality: string; municipalityName: string }) {
  const [filters, setFilters] = useState<PriorityFilters>({})
  const [offset, setOffset] = useState(0)
  const [view, setView] = useState<MapView>('incidents')
  const [requestedClusters, setRequestedClusters] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [selectedId, setSelectedId] = useState<string>()
  const [focus, setFocus] = useState<{ center: GeoPosition; zoom: number }>()
  const mapHeading = useRef<HTMLHeadingElement>(null)
  const rankingHeading = useRef<HTMLHeadingElement>(null)

  const priorities = useApiQuery(JSON.stringify([municipality, filters, offset]), (signal) =>
    municipalIncidents.priorities(municipality, filters, offset, pageSize, timeout(signal)))
  const boundary = useApiQuery(municipality, async (signal) => {
    const data = await geospatial.boundary(municipality, timeout(signal))
    if (data.id !== municipality) throw new Error('Límite municipal no disponible para esta consulta.')
    return data
  })
  const hotspots = useApiQuery(municipality, (signal) => readSpatial('hotspots', signal))
  const clusters = useApiQuery(requestedClusters ? municipality : '', (signal) => readSpatial('clusters', signal))

  async function readSpatial(kind: 'clusters' | 'hotspots', signal: AbortSignal) {
    const data = await geospatial.analysis(kind, { municipalityId: municipality }, timeout(signal))
    if (data.parameters.municipalityId !== municipality) throw new Error('La capa no corresponde a este municipio.')
    return data
  }

  const page = priorities.state.status === 'success' ? priorities.state.data : undefined
  const points = useMemo(() => page ? priorityPoints(page.items) : emptyPoints, [page])
  const selected = page?.items.find((item) => item.incidentId === selectedId)
  const hotspotCount = hotspots.state.status === 'success' ? hotspots.state.data.metrics.hotspotCount : undefined
  const layer = view === 'incidents' ? undefined : view === 'clusters' ? clusters : hotspots
  const polygons = layer?.state.status === 'success' ? layer.state.data : undefined
  const showsPoints = view === 'incidents' || view === 'combined'
  const loading = priorities.state.status === 'loading' || hotspots.state.status === 'loading'
    || boundary.state.status === 'loading' || layer?.state.status === 'loading'

  function changePage(next: number) {
    setRefreshing(false)
    setOffset(next)
    setSelectedId(undefined)
    setFocus(undefined)
  }

  function filter(next: PriorityFilters) {
    setFilters(next)
    changePage(0)
  }

  function updateAll() {
    setRefreshing(true)
    setSelectedId(undefined)
    setFocus(undefined)
    priorities.retry()
    boundary.retry()
    hotspots.retry()
    clusters.retry()
  }

  function locate(item: IncidentPriority) {
    if (!showsPoints) setView('combined')
    setSelectedId(item.incidentId)
    setFocus({ center: [item.longitude, item.latitude], zoom: 16 })
    mapHeading.current?.focus()
  }

  return <main className="admin-content municipal-priority">
    <header className="priority-page-heading">
      <div>
        <h2>Mapa de prioridades</h2>
        <p>Empieza por la lista ordenada de problemas. Selecciona uno para conocer por qué se recomienda atenderlo y dónde está.</p>
        <div className="priority-update"><strong>{municipalityName}</strong>
          {page && <span>Actualizado el <IncidentDate value={page.calculatedAt} /></span>}
          {loading && refreshing && <span role="status">Actualizando información…</span>}
        </div>
      </div>
      <Button variant="secondary" icon={RefreshCw} onClick={updateAll} disabled={Boolean(loading)}>Actualizar</Button>
    </header>

    <section className="card priority-card" aria-labelledby="scope-filters">
      <h2 id="scope-filters">Filtros</h2>
      <div className="priority-filters">
        <div className="priority-field"><span>Municipio</span><ScopeSelect /></div>
        <label>Categoría<select value={filters.categoryCode ?? ''} onChange={(event) =>
          filter({ ...filters, categoryCode: (event.target.value as Category) || undefined })}>
          <option value="">Todas</option>
          {Object.entries(categories).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select></label>
        <label>Estado<select value={filters.status ?? ''} onChange={(event) =>
          filter({ ...filters, status: (event.target.value as ActiveIncidentStatus) || undefined })}>
          <option value="">Todos los activos</option>
          {activeStatuses.map((status) => <option key={status} value={status}>{incidentStatuses[status]}</option>)}
        </select></label>
        <label>Prioridad<select value={filters.level ?? ''} onChange={(event) =>
          filter({ ...filters, level: (event.target.value as PriorityLevel) || undefined })}>
          <option value="">Todos los niveles</option>
          {Object.entries(priorityMarkers).map(([level, marker]) => <option key={level} value={level}>{marker.label}</option>)}
        </select></label>
        <label>Qué mostrar en el mapa<select value={view} onChange={(event) => {
          const next = event.target.value as MapView
          if (next === 'clusters') setRequestedClusters(true)
          setView(next)
        }}>
          {Object.entries(mapViews).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
        </select></label>
        <Button variant="secondary" onClick={() => { filter({}); setView('incidents') }}>Limpiar filtros</Button>
      </div>
      <p className="priority-muted">Categoría, estado y prioridad filtran el ranking y sus marcadores. Las capas espaciales muestran el contexto público del municipio.</p>
    </section>

    <section aria-label="Indicadores de la consulta" className="priority-indicators">
      <div className="priority-page-indicators">
        <h2>Incidentes en esta página</h2>
        <dl>
          {Object.keys(priorityMarkers).map((level) => <div key={level}>
            <dt><PriorityLabel level={level as PriorityLevel} /></dt>
            <dd>{page ? page.items.filter((item) => item.level === level).length : '—'}</dd>
          </div>)}
          <div><dt>Pendientes</dt><dd>{page ? page.items.filter(({ status }) => status === 'Pending').length : '—'}</dd></div>
        </dl>
      </div>
      <div className="priority-spatial-indicator">
        <h2>Zonas de concentración</h2>
        <strong>{hotspotCount ?? '—'}</strong><span>Análisis público del municipio</span>
      </div>
    </section>

    <div className="priority-workspace">
      <div className="priority-map-column">
        <section className="card priority-card priority-map-card" aria-labelledby="priority-map-heading">
          <h2 id="priority-map-heading" ref={mapHeading} tabIndex={-1}>Ubicación de los problemas</h2>
          <div className="priority-map-frame">
            <CivicMap interactive showGeolocate={false} label="Mapa municipal de prioridades"
              boundary={boundary.state.status === 'success' ? boundary.state.data : undefined}
              priorityPoints={showsPoints ? points : emptyPoints} selectedPriority={selected?.incidentId}
              analysis={polygons} focus={focus} onSelect={setSelectedId} />
          </div>
          <div className="priority-legend" aria-label="Leyenda del mapa">
            <span><i className="priority-boundary-key" /> Límite municipal</span>
            {showsPoints && Object.keys(priorityMarkers).map((level) => <PriorityLabel key={level} level={level as PriorityLevel} />)}
            {view === 'clusters' && <span><i className="priority-dbscan-key" /> Área con problemas cercanos</span>}
            {(view === 'hotspots' || view === 'combined') && <span><i className="priority-hotspot-key" /> Zonas con problemas concentrados</span>}
          </div>
          <p className="priority-muted">Usa Localizar en el ranking para centrar el mapa con el teclado. Amplía el mapa si coinciden varios marcadores.</p>
          {boundary.state.status === 'loading' && <p role="status">Cargando límite municipal…</p>}
          {boundary.state.status === 'error' && <ResourceError message="Geospatial no pudo cargar el límite municipal." retry={boundary.retry} />}
          {layer && <SpatialFeedback layer={layer} view={view} />}
        </section>
        {page && selected ? <PriorityRecommendation page={page} item={selected} /> : page?.items.length ? (
          <section className="card priority-card" aria-label="Detalle de prioridad">
            <p className="priority-muted">Selecciona un marcador o usa Localizar para consultar la explicación de un incidente.</p>
          </section>
        ) : null}
      </div>

      <section className="card priority-card priority-ranking" aria-labelledby="priority-ranking-heading">
        <h2 id="priority-ranking-heading" ref={rankingHeading} tabIndex={-1}>Ranking de incidentes</h2>
        <p className="priority-muted">Ordenado por puntuación sugerida.</p>
        {priorities.state.status === 'loading' && <Empty>{refreshing ? 'Actualizando prioridades…' : 'Cargando prioridades…'}</Empty>}
        {priorities.state.status === 'error' && <PriorityFailure error={priorities.state.error} retry={priorities.retry} />}
        {page && <>
          {page.geospatialStatus !== 'available' && <p role="status" className="priority-notice">
            {page.geospatialStatus === 'input_limit'
              ? 'Información parcial. La consulta supera el límite del análisis geográfico.'
              : 'Información parcial. Geospatial no pudo aportar concentración al cálculo.'}
          </p>}
          {page.items.length ? <PriorityRanking items={page.items} offset={offset} selectedId={selected?.incidentId} locate={locate} />
            : <Empty>No hay incidentes pendientes de atención para esta consulta.</Empty>}
          <PageControls offset={offset} next={page.nextOffset} limit={pageSize} move={(next) => {
            changePage(next)
            rankingHeading.current?.focus()
          }} />
        </>}
      </section>
    </div>
  </main>
}

function ResourceError({ message, retry }: { message: string; retry: () => void }) {
  return <div className="priority-resource-error"><ErrorMessage error={message} />
    <Button variant="secondary" onClick={retry}>Reintentar</Button></div>
}

function PriorityFailure({ error, retry }: { error: unknown; retry: () => void }) {
  if (error instanceof DOMException && error.name === 'TimeoutError')
    return <ResourceError message="La consulta de prioridades tardó demasiado. Intenta nuevamente." retry={retry} />
  if (error instanceof ApiError) {
    if (error.status === 403) return <ErrorMessage error="No tienes autorización para consultar prioridades de este municipio." />
    if (error.status === 401) return <>
      <ErrorMessage error="Se requiere una sesión municipal vigente." />
      <Link className="btn secondary" to={paths.login} state={{ returnTo: paths.zones }}>Iniciar sesión</Link>
    </>
    if (error.status === 503) return <ResourceError message="No se pudo verificar el acceso con Identity. Intenta nuevamente." retry={retry} />
    if (error.status === 404) return <ResourceError message="El servicio de Incident no ofrece la consulta de prioridades en este momento." retry={retry} />
  }
  return <ResourceError message={errorText(error)} retry={retry} />
}

function SpatialFeedback({ layer, view }: { layer: ReturnType<typeof useApiQuery<GeoAnalysis>>; view: MapView }) {
  if (layer.state.status === 'loading') return <p role="status">Cargando capa de Geospatial…</p>
  if (layer.state.status === 'error') return <ResourceError message="Geospatial no pudo cargar la capa seleccionada." retry={layer.retry} />
  const { features, metrics, parameters } = layer.state.data
  if (!features.length) return <Empty>{view === 'clusters' ? 'No hay agrupaciones DBSCAN.' : 'No hay zonas de concentración detectadas.'}</Empty>
  const total = metrics.hotspotCount ?? features.length
  return <p className="priority-muted">
    {view === 'clusters' ? `${features.length} ${features.length === 1 ? 'agrupación' : 'agrupaciones'} DBSCAN`
      : `${features.length} ${features.length === 1 ? 'zona visible' : 'zonas visibles'} · ${total} en el análisis`}
    {' · '}{metrics.incidentCount} incidentes analizados · {parameters.epsMeters} m · mínimo {parameters.minPoints} puntos
  </p>
}
