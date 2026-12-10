import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { MapPin, Search, Video, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Empty, ErrorMessage, errorText } from '../../components/ui'
import { CommunityPanel } from '../incidents/IncidentDetail'
import { IncidentInformation } from '../incidents/IncidentInformation'
import { useMediaUrl } from '../incidents/EvidenceCapture'
import { community } from '../../services/community'
import {
  geospatial,
  splitViewport,
  type GeoFilters,
  type GeoIncidentPage,
  type GeoMunicipality,
  type GeoPosition,
  type GeoStatus,
  type GeoViewport,
} from '../../services/geospatial'
import { publicIncidents } from '../../services/incidents'
import { categories, type Category } from '../../types/civic'
import { CivicMap } from './Map'

type RequestState<T> =
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; message: string }

function PublicMapThumbnail({ incidentId }: { incidentId: string }) {
  const tile = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const target = tile.current
    if (!target || visible || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    })
    observer.observe(target)
    return () => observer.disconnect()
  }, [visible])
  const evidence = useApiQuery(visible ? incidentId : '', signal => publicIncidents.evidence(incidentId, signal))
  const items = evidence.state.status === 'success' ? evidence.state.data : []
  const cover = items.find(item => item.mimeType.startsWith('image/'))
  const hasVideo = items.some(item => item.mimeType.startsWith('video/'))
  const photo = useApiQuery(cover ? incidentId + '/' + cover.id : '', signal => publicIncidents.photo(incidentId, cover!.id, signal))
  const url = useMediaUrl(photo.state.status === 'success' ? photo.state.data : undefined)
  return <span className="tiny-placeholder" ref={tile}>{url ? <img src={url} alt="" />
    : hasVideo ? <Video role="img" aria-label="Video público" /> : <MapPin aria-hidden="true" />}</span>
}

function useGeoRequest<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; attempt: number; state: RequestState<T> }>()
  const request = useEffectEvent(load)

  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    void request(signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ key, attempt, state: { status: 'success', data } })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        const message = signal.aborted
          ? 'La consulta tardó demasiado.'
          : error instanceof Error ? error.message : 'No se pudo completar la consulta.'
        setResult({ key, attempt, state: { status: 'error', message } })
      },
    )
    return () => controller.abort()
  }, [key, attempt])

  const state: RequestState<T> = result?.key === key && result.attempt === attempt
    ? result.state
    : { status: 'loading' }
  return { state, retry: () => setAttempt((value) => value + 1) }
}

function GeoFeedback<T>({
  request, loading, children,
}: {
  request: { state: RequestState<T>; retry: () => void }
  loading: string
  children: (data: T) => ReactNode
}) {
  if (request.state.status === 'loading') return <Empty>{loading}</Empty>
  if (request.state.status === 'success') return children(request.state.data)
  return (
    <div>
      <ErrorMessage error={request.state.message} />
      <button className="btn secondary" onClick={request.retry}>Reintentar</button>
    </div>
  )
}

const statuses: Record<GeoStatus, string> = {
  Pending: 'Pendiente de revisión',
  InReview: 'En revisión',
  Assigned: 'Asignado',
  InProgress: 'En proceso',
}
const levels = { low: 'Bajo', medium: 'Medio', high: 'Alto' }
const noResults: GeoIncidentPage = { type: 'FeatureCollection', features: [], nextCursor: null }
const categoryLabel = (code: string) => Object.hasOwn(categories, code)
  ? categories[code as Category]
  : 'Problema reportado'

export function ConnectedExploreMap({ municipalityId: scopedId, initialMode = 'bounds' }: {
  municipalityId?: string
  initialMode?: QueryMode
} = {}) {
  const [queryParams] = useSearchParams()
  const municipalities = useGeoRequest('municipalities', geospatial.municipalities)
  const [municipalityId, setMunicipalityId] = useState(() => queryParams.get('municipio') ?? '')
  const cities = municipalities.state.status === 'success' ? municipalities.state.data : []
  const municipality = scopedId ? cities.find(({ id }) => id === scopedId) : cities.find(({ id }) => id === municipalityId)
    ?? cities.find(({ stateCode, municipalityCode }) => stateCode === '30' && municipalityCode === '087')
    ?? cities[0]

  if (!municipality) return (
    <main className="page-shell">
      <h1>Explorar incidentes</h1>
      <GeoFeedback request={municipalities} loading="Cargando municipios…">
        {() => <Empty>{scopedId ? 'El municipio asignado no está activo en el catálogo geográfico.' : 'No hay municipios activos.'}</Empty>}
      </GeoFeedback>
    </main>
  )
  return <MunicipalGeoExplorer
    key={municipality.id}
    municipality={municipality}
    initialMode={initialMode}
    municipal={Boolean(scopedId)}
    selector={scopedId ? null :
      <select aria-label="Municipio" value={municipality.id}
        onChange={(event) => setMunicipalityId(event.target.value)}>
        {cities.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    }
  />
}

type QueryMode = 'bounds' | 'nearby' | 'clusters' | 'hotspots'

function MunicipalGeoExplorer({ municipality, selector, initialMode, municipal }: {
  municipality: GeoMunicipality; selector: ReactNode; initialMode: QueryMode; municipal: boolean
}) {
  const [mode, setMode] = useState<QueryMode>(initialMode)
  const [status, setStatus] = useState<GeoStatus | ''>('')
  const [params, setParams] = useSearchParams()
  const categoryCode = params.get('categoria') ?? ''
  const [viewport, setViewport] = useState<GeoViewport>()
  const [radius, setRadius] = useState('1000')
  const [nearby, setNearby] = useState<{ center: GeoPosition; radius: number }>()
  const requestedIncident = params.get('incidente') ?? ''
  const longitudeParam = params.get('lon')
  const latitudeParam = params.get('lat')
  const initialLongitude = longitudeParam === null ? Number.NaN : Number(longitudeParam)
  const initialLatitude = latitudeParam === null ? Number.NaN : Number(latitudeParam)
  const initialCenter = Number.isFinite(initialLongitude) && Number.isFinite(initialLatitude)
    && initialLongitude >= -180 && initialLongitude <= 180 && initialLatitude >= -90 && initialLatitude <= 90
    ? [initialLongitude, initialLatitude] as GeoPosition : undefined
  const [selectedId, setSelectedId] = useState(requestedIncident)
  const [resultSearch, setResultSearch] = useState('')
  const mapContainer = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState<{ center: GeoPosition; zoom: number } | undefined>(
    () => initialCenter ? { center: initialCenter, zoom: 16 } : undefined,
  )
  const [page, setPage] = useState<{ scope: string; cursors: (string | null)[] }>()
  const boundary = useGeoRequest(municipality.id, (signal) => geospatial.boundary(municipality.id, signal))
  const boundaryData = boundary.state.status === 'success' ? boundary.state.data : undefined
  const areas = viewport ? splitViewport(viewport.bounds) : []
  const filters: GeoFilters = { municipalityId: municipality.id, categoryCode, status: status || undefined }
  const boundsScope = mode === 'bounds' && boundaryData && areas.length ? JSON.stringify([areas, filters]) : ''
  const cursors = page?.scope === boundsScope ? page.cursors : undefined
  const incidentKey = mode === 'nearby' && nearby
    ? JSON.stringify([mode, nearby, filters])
    : boundsScope && JSON.stringify([mode, boundsScope, cursors])
  const incidents = useGeoRequest(incidentKey, async (signal) => {
    if (mode === 'nearby' && nearby) {
      return { data: await geospatial.nearby(nearby.center, nearby.radius, filters, signal), cursors: [] }
    }
    const pages = await Promise.all(areas.map((area, index) =>
      cursors?.[index] === null
        ? noResults
        : geospatial.inBounds(area, filters, cursors?.[index] ?? undefined, signal),
    ))
    const points = new Map(pages.flatMap(({ features }) => features)
      .map((feature) => [feature.properties.incidentId, feature]))
    return {
      data: { ...noResults, features: [...points.values()] },
      cursors: pages.map(({ nextCursor }) => nextCursor),
    }
  })
  const analysisMode = mode === 'clusters' || mode === 'hotspots' ? mode : undefined
  const analysis = useGeoRequest(
    analysisMode ? JSON.stringify([analysisMode, filters]) : '',
    (signal) => geospatial.analysis(mode === 'hotspots' ? 'hotspots' : 'clusters', filters, signal),
  )
  const points = incidentKey && incidents.state.status === 'success' ? incidents.state.data.data : undefined
  const polygons = analysisMode && analysis.state.status === 'success' ? analysis.state.data : undefined
  const selected = points?.features.find(({ properties }) => properties.incidentId === selectedId)
  const selectedPosition = selected?.geometry.coordinates as GeoPosition | undefined
  const visibleIds = points?.features.map(({ properties }) => properties.incidentId) ?? []
  const detailsKey = visibleIds.join(',')
  const mapDetails = useApiQuery(detailsKey, (signal) => publicIncidents.mapDetails(visibleIds, signal))
  const publicSummaries = useApiQuery(detailsKey, (signal) => community.publicSummaries(visibleIds, signal))
  const selectedDetails = useApiQuery(selectedId, (signal) => publicIncidents.details(selectedId, signal))
  const retryIncidents = useEffectEvent(incidents.retry)
  const retrySelectedDetails = useEffectEvent(selectedDetails.retry)
  const selectedIsProjected = Boolean(selected && selectedPosition)
  useEffect(() => {
    if (!incidentKey) return
    const refresh = () => {
      if (document.visibilityState === 'visible') retryIncidents()
    }
    const timer = window.setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [incidentKey])
  useEffect(() => {
    if (!selectedId || municipal) return
    const timer = window.setInterval(retrySelectedDetails, 30000)
    return () => window.clearInterval(timer)
  }, [selectedId, municipal])
  useEffect(() => {
    const detail = selectedDetails.state.status === 'success' ? selectedDetails.state.data : undefined
    if (municipal || !detail || !['Resolved', 'Rejected', 'Cancelled'].includes(detail.status)) return
    setSelectedId('')
    if (params.has('incidente')) {
      const next = new URLSearchParams(params)
      for (const key of ['incidente', 'lat', 'lon']) next.delete(key)
      setParams(next, { replace: true })
    }
  }, [municipal, params, selectedDetails.state, setParams])
  useEffect(() => {
    if (!selectedId || selectedIsProjected || incidents.state.status !== 'success') return
    let attempts = 0
    const timer = window.setInterval(() => {
      if (attempts >= 5) {
        window.clearInterval(timer)
        return
      }
      attempts++
      retryIncidents()
    }, 1200)
    return () => window.clearInterval(timer)
  }, [selectedId, selectedIsProjected, incidents.state.status, incidentKey])
  useEffect(() => {
    const incident = selectedDetails.state.status === 'success' ? selectedDetails.state.data : undefined
    if (incident && requestedIncident === incident.incidentId && !initialCenter)
      setFocus((current) => current?.center[0] === incident.longitude && current.center[1] === incident.latitude
        ? current : { center: [incident.longitude, incident.latitude], zoom: 16 })
  }, [selectedDetails.state, requestedIncident, initialCenter])
  const radiusMeters = Number(radius)
  const validRadius = radiusMeters >= 1 && radiusMeters <= 50000
  const mapDetailsById = new Map((mapDetails.state.status === 'success' ? mapDetails.state.data : [])
    .map((incident) => [incident.incidentId, incident]))
  const summariesById = new Map((publicSummaries.state.status === 'success' ? publicSummaries.state.data : [])
    .map((summary) => [summary.incidentId, summary]))

  function closeDetails() {
    setSelectedId('')
    if (params.has('incidente')) {
      const next = new URLSearchParams(params)
      for (const key of ['incidente', 'lat', 'lon']) next.delete(key)
      setParams(next, { replace: true })
    }
  }

  return (
    <div className={`map-page ${municipal ? 'municipal-map-view' : 'public-map-view'}`}>
      <div className="map-sidebar">
        <div className="map-title"><div><h1>{municipal ? municipality.name : 'Explorar incidentes'}</h1>{!municipal && <p>Selecciona un problema que reconozcas para confirmar que lo has visto. Los reportes recién creados pueden compartirse desde Mis reportes antes de aparecer aquí.</p>}</div></div>
        <div className="filters civic-filters">
          {selector}
          <select aria-label="Consulta geográfica" value={mode} onChange={(event) => {
            setMode(event.target.value as QueryMode)
            setSelectedId('')
            setPage(undefined)
            setFocus(undefined)
          }}>
            <option value="bounds">Área visible</option>
            <option value="nearby">Incidentes cercanos</option>
            <option value="clusters">Agrupaciones DBSCAN</option>
            <option value="hotspots">Zonas de concentración</option>
          </select>
          <select aria-label="Filtrar estado" value={status} onChange={(event) => {
            setStatus(event.target.value as GeoStatus | '')
            setPage(undefined)
          }}>
            <option value="">Todos los estados</option>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {categoryCode && (
            <button className="btn secondary" onClick={() => {
              setParams((current) => {
                const next = new URLSearchParams(current)
                next.delete('categoria')
                return next
              })
              setPage(undefined)
            }}>Quitar filtro de categoría ({categoryLabel(categoryCode)})</button>
          )}
        </div>
        {mode === 'nearby' && (
          <form className="filters civic-filters connected-nearby-form" onSubmit={(event) => {
            event.preventDefault()
            if (viewport && validRadius) {
              setNearby({ center: viewport.center, radius: radiusMeters })
              setSelectedId('')
            }
          }}>
            <label>Radio (m) <input type="number" min="1" max="50000" step="any" required value={radius}
              onChange={(event) => setRadius(event.target.value)} /></label>
            <button className="btn secondary" disabled={!viewport || !validRadius}>Buscar desde el centro</button>
            {nearby && <small>Radio consultado {nearby.radius} m</small>}
          </form>
        )}
        <GeoFeedback request={boundary} loading="Cargando límite municipal…">{() => null}</GeoFeedback>
        {!municipal && <label className="map-results-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" aria-label="Buscar en los resultados del mapa" placeholder="Buscar por título, folio o colonia"
            value={resultSearch} onChange={event => setResultSearch(event.target.value)} />
        </label>}
        <div className="result-list connected-map-results">
          {mapDetails.state.status === 'error' && <>
            <ErrorMessage error={errorText(mapDetails.state.error)} />
            <button type="button" className="btn secondary" onClick={mapDetails.retry}>Actualizar información de reportes</button>
          </>}
          {publicSummaries.state.status === 'error' && <>
            <ErrorMessage error={errorText(publicSummaries.state.error)} />
            <button type="button" className="btn secondary" onClick={publicSummaries.retry}>Actualizar confirmaciones</button>
          </>}
          {mode === 'bounds' && viewport && !areas.length && <Empty>Acerca el mapa para buscar en el área visible.</Empty>}
          {mode === 'nearby' && !nearby && <Empty>Mueve el mapa al punto de interés y busca desde el centro.</Empty>}
          {incidentKey && (
            <GeoFeedback request={incidents} loading="Buscando incidentes…">
              {({ data, cursors: next }) => {
                const search = resultSearch.trim().toLocaleLowerCase('es-MX')
                const results = search ? data.features.filter(({ properties }) => {
                  const report = mapDetailsById.get(properties.incidentId)?.report
                  return [report?.title, report?.folio, report?.address?.street, report?.address?.neighborhood,
                    categoryLabel(properties.categoryCode)].some(value => value?.toLocaleLowerCase('es-MX').includes(search))
                }) : data.features
                return (
                <>
                  {results.length ? (
                    <p role="status">{results.length} {results.length === 1 ? 'incidente' : 'incidentes'} en esta página</p>
                  ) : <Empty>No hay incidentes en esta búsqueda.</Empty>}
                  {results.map(({ properties }) => {
                    const detail = mapDetailsById.get(properties.incidentId)
                    const summary = summariesById.get(properties.incidentId)
                    const address = detail?.report?.address
                    const addressText = [[address?.street, address?.exteriorNumber].filter(Boolean).join(' '),
                      address?.neighborhood, address?.municipality].filter(Boolean).join(', ')
                    return <article key={properties.incidentId} className={selectedId === properties.incidentId ? 'active' : ''}>
                      <button className="map-result" onClick={() => {
                        setSelectedId(properties.incidentId)
                        if (!municipal && window.matchMedia('(max-width: 760px)').matches)
                          mapContainer.current?.scrollIntoView({ block: 'center' })
                      }}>
                        {municipal ? <span className="tiny-placeholder"><MapPin /></span>
                          : <PublicMapThumbnail incidentId={properties.incidentId} />}
                        <div>
                          <Badge>{statuses[properties.status]}</Badge>
                          <h3>{detail?.report?.title ?? (mapDetails.state.status === 'loading'
                            ? 'Cargando título del reporte…' : 'Título no disponible')}</h3>
                          <p>{categoryLabel(properties.categoryCode)} · {statuses[properties.status]}</p>
                          {addressText && <p>{addressText}</p>}
                          {detail?.report?.folio && <small>Folio {detail.report.folio}</small>}
                          {summary && <small>{summary.confirmations} {summary.confirmations === 1 ? 'confirmación' : 'confirmaciones'}</small>}
                          {properties.distanceMeters != null && <p>{Math.round(properties.distanceMeters)} m</p>}
                        </div>
                      </button>
                    </article>
                  })}
                  {selected && !municipal && <Link className="btn primary" to={paths.incident(selected.properties.incidentId)}>Ver problema y confirmar</Link>}
                  {next.some(Boolean) && (
                    <button className="btn secondary" onClick={() => {
                      setPage({ scope: boundsScope, cursors: next })
                      setSelectedId('')
                    }}>Página siguiente</button>
                  )}
                </>
              )}}
            </GeoFeedback>
          )}
          {analysisMode && (
            <GeoFeedback request={analysis} loading="Cargando análisis geográfico…">
              {(data) => (
                <>
                  {data.features.length ? (
                    <p role="status">{data.features.length} {analysisMode === 'clusters'
                      ? (data.features.length === 1 ? 'agrupación DBSCAN' : 'agrupaciones DBSCAN')
                      : (data.features.length === 1 ? 'zona de concentración' : 'zonas de concentración')}</p>
                  ) : <Empty>No se encontraron concentraciones para esta consulta.</Empty>}
                  <p>
                    {data.metrics.incidentCount} incidentes analizados · {data.metrics.isolatedIncidentCount} aislados.<br />
                    DBSCAN: {data.parameters.epsMeters} m · mínimo {data.parameters.minPoints} puntos.
                  </p>
                  {data.features.map(({ properties }) => (
                    <article key={properties.clusterId}>
                      <button className="map-result" onClick={() => setFocus({
                        center: [properties.center.longitude, properties.center.latitude], zoom: 16,
                      })}>
                        <span className="tiny-placeholder"><MapPin /></span>
                        <div>
                          <h3>{properties.incidentCount} incidentes</h3>
                          {properties.level && <Badge>{levels[properties.level]}</Badge>}
                          {properties.predominantCategory && <p>{properties.predominantCategory}</p>}
                        </div>
                      </button>
                    </article>
                  ))}
                </>
              )}
            </GeoFeedback>
          )}
        </div>
      </div>
      <div className="full-map connected-full-map" ref={mapContainer}>
        <CivicMap
          interactive
          boundary={boundaryData}
          incidents={points}
          clusterIncidents={!municipal}
          analysis={polygons}
          onViewportChange={setViewport}
          selected={selectedPosition}
          onSelect={setSelectedId}
          focus={focus}
        />
        <div className="legend">
          <b>{municipality.name}</b>
          <span><i className="blue" /> Límite municipal</span>
          {mode === 'clusters' && <span><i style={{ backgroundColor: '#756af6' }} /> Huella DBSCAN</span>}
          {mode === 'hotspots' && <>
            <span><i className="green" /> Nivel bajo</span>
            <span><i className="orange" /> Nivel medio</span>
            <span><i style={{ backgroundColor: '#dc4c64' }} /> Nivel alto</span>
          </>}
          {(mode === 'nearby' || mode === 'bounds') && <>
            <span><i className="gray" /> Pendiente de revisión</span>
            <span><i className="orange" /> En revisión</span>
            <span><i className="blue" /> Asignado</span>
            <span><i className="orange" /> En proceso</span>
          </>}
        </div>
      {selectedId && !municipal && <aside className="incident-map-details map-floating-incident" aria-label="Detalles del problema">
        <header className="incident-map-details-header">
          <button type="button" className="icon-btn" aria-label="Cerrar detalles" onClick={closeDetails}>
            <X aria-hidden="true" />
          </button>
        </header>
        {selectedDetails.state.status === 'loading' ? <Empty>Cargando información del incidente…</Empty>
          : selectedDetails.state.status === 'error' ? <>
            <ErrorMessage error={errorText(selectedDetails.state.error)} />
            <button type="button" className="btn secondary" onClick={selectedDetails.retry}>Reintentar</button>
          </> : <>
            <IncidentInformation key={selectedId} incident={selectedDetails.state.data} mapActions={<>
              {!selectedIsProjected && <p className="incident-map-sync" role="status">
                El marcador aparecerá en el mapa cuando termine la sincronización geográfica.
              </p>}
              <CommunityPanel id={selectedId} mapCard />
              <Link className="btn secondary map-incident-detail-link" to={paths.incident(selectedId)}>Consultar detalles</Link>
            </>} />
          </>}
      </aside>}
      </div>
    </div>
  )
}
