import { useMemo, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { ScopeSelect } from '../../layouts/PortalLayouts'
import { ApiError } from '../../services/connectedAccount'
import { geospatial, type GeoAnalysis, type GeoPosition } from '../../services/geospatial'
import { incidentStatuses, municipalIncidents, type ActiveIncidentStatus, type IncidentPriority,
  type PriorityFilters, type PriorityLevel } from '../../services/incidents'
import { categories, type Category } from '../../types/civic'
import { CivicMap } from '../geospatial/Map'
import { priorityMarkers, priorityPoints } from '../geospatial/priorityMarkers'
import { IncidentDate, PageControls, QueryContent, StatusBadge } from '../incidents/IncidentUi'
import { PriorityLabel, PriorityRanking, PriorityRecommendation } from './PriorityRanking'
import './priorityMap.css'

const pageSize = 20
const activeStatuses: ActiveIncidentStatus[] = ['Pending', 'InReview', 'Assigned', 'InProgress']
const mapViews = {
  combined: 'Incidentes + zonas',
  incidents: 'Incidentes',
  clusters: 'Grupos DBSCAN',
  hotspots: 'Hotspots',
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
  const [offset, setOffset] = useState(0)
  const [selected, select] = useState('')
  const [focus, setFocus] = useState<{ center: GeoPosition; zoom: number }>()
  const query = useApiQuery([municipality, status, offset].join('/'), (signal) => {
    const params = new URLSearchParams({ limit: '30', offset: String(offset) })
    if (status) params.set('status', status)
    return municipalIncidents.list(municipality, params, signal)
  })
  const boundary = useApiQuery(municipality, (signal) => geospatial.boundary(municipality, signal))
  const items = query.state.status === 'success' ? query.state.data.items : []
  const item = items.find((entry) => entry.id === selected)
  function changePage(value: number) {
    setOffset(value)
    select('')
    setFocus(undefined)
  }
  return <main className="admin-content">
    <section className="card civic-brief">
      <div className="admin-toolbar"><div><h2>Mapa operativo</h2><p>Incidentes municipales, incluidos los estados internos.</p></div>
        <Link className="btn secondary" to={paths.zones}>Prioridades y concentración</Link></div>
      <label>Estado<select value={status} onChange={(event) => { setStatus(event.target.value); changePage(0) }}>
        <option value="">Todos los estados</option>{Object.entries(incidentStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <div className="priority-map-frame"><CivicMap interactive showGeolocate={false} label="Mapa operativo municipal" focus={focus}
        boundary={boundary.state.status === 'success' ? boundary.state.data : undefined} onRouteStop={select}
        routePins={items.map((entry, index) => ({ id: entry.id, point: [entry.longitude, entry.latitude], text: String(offset + index + 1),
          label: entry.report?.title ?? categories[entry.categoryCode], kind: 'stop', active: entry.id === selected }))} /></div>
      {item && <section className="civic-brief"><h3>{item.report?.title ?? categories[item.categoryCode]}</h3>
        <p>{item.report?.folio} · {categories[item.categoryCode]}</p><StatusBadge status={item.status} /> <Link to={paths.review(item.id)}>Abrir gestión</Link></section>}
      <QueryContent query={query} loading="Cargando incidentes…">{(page) => <>
        {page.items.length ? <ul className="civic-map-list">{page.items.map((entry, index) => <li key={entry.id}>
          <Button variant="secondary" onClick={() => { select(entry.id); setFocus({ center: [entry.longitude, entry.latitude], zoom: 16 }) }}>
            {offset + index + 1}. {entry.report?.title ?? categories[entry.categoryCode]}
          </Button><StatusBadge status={entry.status} /></li>)}</ul> : <Empty>No hay incidentes con este filtro.</Empty>}
        <PageControls offset={offset} next={page.nextOffset} limit={30} move={changePage} />
      </>}</QueryContent>
    </section>
  </main>
}

export function Zones() {
  const { id, label } = useMunicipalScope()
  return <PriorityMap key={id} municipality={id} municipalityName={label} />
}

function PriorityMap({ municipality, municipalityName }: { municipality: string; municipalityName: string }) {
  const [filters, setFilters] = useState<PriorityFilters>({})
  const [offset, setOffset] = useState(0)
  const [view, setView] = useState<MapView>('combined')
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
        <p>Identifica las zonas e incidentes que requieren mayor atención en tu municipio.</p>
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
        <label>Vista de mapa<select value={view} onChange={(event) => {
          const next = event.target.value as MapView
          if (next === 'clusters') setRequestedClusters(true)
          setView(next)
        }}>
          {Object.entries(mapViews).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
        </select></label>
        <Button variant="secondary" onClick={() => { filter({}); setView('combined') }}>Limpiar filtros</Button>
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
          <h2 id="priority-map-heading" ref={mapHeading} tabIndex={-1}>Distribución geográfica</h2>
          <div className="priority-map-frame">
            <CivicMap interactive showGeolocate={false} label="Mapa municipal de prioridades"
              boundary={boundary.state.status === 'success' ? boundary.state.data : undefined}
              priorityPoints={showsPoints ? points : emptyPoints} selectedPriority={selected?.incidentId}
              analysis={polygons} focus={focus} onSelect={setSelectedId} />
          </div>
          <div className="priority-legend" aria-label="Leyenda del mapa">
            <span><i className="priority-boundary-key" /> Límite municipal</span>
            {showsPoints && Object.keys(priorityMarkers).map((level) => <PriorityLabel key={level} level={level as PriorityLevel} />)}
            {view === 'clusters' && <span><i className="priority-dbscan-key" /> Huella DBSCAN</span>}
            {(view === 'hotspots' || view === 'combined') && <span><i className="priority-hotspot-key" /> Hotspots de concentración baja, media y alta</span>}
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
