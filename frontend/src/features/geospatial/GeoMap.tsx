import { useEffect, useRef, useState } from 'react'
import { Map as LibreMap, AttributionControl, NavigationControl, GeolocateControl, LngLatBounds, Marker, setWorkerUrl,
  type ExpressionSpecification, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { Feature, FeatureCollection, LineString } from 'geojson'
import { useCivic } from '../../app/context'
import { ErrorMessage } from '../../components/ui'
import type { GeoAnalysis, GeoBoundary, GeoIncidentPage, GeoPosition, GeoPriorityPoints, GeoViewport } from '../../services/geospatial'
import { priorityMarkers } from './priorityMarkers'

setWorkerUrl(workerUrl)

const lightStyle = import.meta.env.VITE_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron'
const darkStyle = import.meta.env.VITE_MAP_DARK_STYLE_URL || 'https://tiles.openfreemap.org/styles/dark'
const emptyData: FeatureCollection = { type: 'FeatureCollection', features: [] }
const analysisColor: ExpressionSpecification = [
  'match', ['coalesce', ['get', 'level'], ''],
  'high', '#dc4c64', 'medium', '#e5a33d', 'low', '#178c77', '#756af6',
]

type Props = {
  interactive?: boolean
  boundary?: GeoBoundary
  incidents?: GeoIncidentPage
  clusterIncidents?: boolean
  priorityPoints?: GeoPriorityPoints
  selectedPriority?: string
  routeLine?: Feature<LineString>
  routePins?: readonly { id: string; point: GeoPosition; text: string; label: string; kind: 'start' | 'stop' | 'end'; active?: boolean; color?: string }[]
  onRouteStop?: (id: string) => void
  analysis?: GeoAnalysis
  label?: string
  selected?: GeoPosition
  draggableSelection?: boolean
  showGeolocate?: boolean
  focus?: { center: GeoPosition; zoom: number }
  onSelect?: (id: string) => void
  onPointSelect?: (position: GeoPosition) => void
  onViewportChange?: (viewport: GeoViewport) => void
}

function selectionData(selected?: GeoPosition): FeatureCollection {
  return { ...emptyData, features: selected
    ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: selected }, properties: {} }]
    : [] }
}

function baseFallback(dark: boolean): StyleSpecification {
  return {
    version: 8, sources: {},
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': dark ? '#202c3b' : '#e8eee9' } }],
  }
}

function addPriorityLayers(view: LibreMap, data: Props) {
  view.addSource('priority-incidents', { type: 'geojson', data: data.priorityPoints ?? emptyData })
  for (const [level, { color, letter }] of Object.entries(priorityMarkers)) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 60
    const context = canvas.getContext('2d')!
    context.beginPath()
    context.arc(30, 30, 26, 0, 2 * Math.PI)
    context.fillStyle = color
    context.fill()
    context.lineWidth = 4
    context.strokeStyle = '#fff'
    context.stroke()
    context.font = 'bold 29px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillStyle = '#fff'
    context.fillText(letter, 30, 31)
    view.addImage(`priority-${level}`, context.getImageData(0, 0, 60, 60), { pixelRatio: 2 })
  }
  view.addLayer({ id: 'selected-priority', type: 'circle', source: 'priority-incidents',
    filter: ['==', ['get', 'incidentId'], data.selectedPriority ?? ''],
    paint: { 'circle-radius': 18, 'circle-color': 'transparent', 'circle-stroke-width': 3, 'circle-stroke-color': '#6254ee' } })
  view.addLayer({ id: 'priority-points', type: 'symbol', source: 'priority-incidents',
    layout: {
      'icon-image': ['concat', 'priority-', ['get', 'level']],
      'symbol-sort-key': ['match', ['get', 'level'], 'high', 0, 'medium', 1, 2],
    } })
}

export default function GeoMap(props: Props) {
  const { interactive = false, draggableSelection = false, showGeolocate = true, clusterIncidents = false, boundary, incidents, priorityPoints,
    selectedPriority, analysis, selected, focus, routeLine, routePins, label = 'Mapa geográfico' } = props
  const showRoute = routePins !== undefined
  const showPriorities = priorityPoints !== undefined
  const { dark } = useCivic()
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<LibreMap | null>(null)
  const marker = useRef<Marker | null>(null)
  const camera = useRef<{ center: GeoPosition; zoom: number }>(focus ?? { center: [-96.927, 19.495], zoom: 11.5 })
  const latest = useRef(props)
  latest.current = props
  const [error, setError] = useState('')
  const [gpsError, setGpsError] = useState('')
  const [loaded, setLoaded] = useState(false)

  function reportViewport(view: LibreMap) {
    const bounds = view.getBounds()
    latest.current.onViewportChange?.({
      bounds: {
        west: bounds.getWest(), east: bounds.getEast(),
        south: Math.max(-90, bounds.getSouth()), north: Math.min(90, bounds.getNorth()),
      },
      center: view.getCenter().wrap().toArray(),
    })
  }

  useEffect(() => {
    if (!container.current) return
    setError('')
    setLoaded(false)
    let view: LibreMap
    try {
      view = new LibreMap({
        container: container.current, style: dark ? darkStyle : lightStyle, ...camera.current,
        interactive, attributionControl: false, maxZoom: 19, renderWorldCopies: false,
        canvasContextAttributes: { failIfMajorPerformanceCaveat: false },
      })
    } catch {
      setError('No se pudo iniciar el mapa. Comprueba que WebGL esté disponible.')
      setLoaded(true)
      return
    }
    map.current = view
    view.on('moveend', () => reportViewport(view))
    view.addControl(new AttributionControl({ compact: true }))
    if (interactive)
      view.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    if (interactive && showGeolocate) {
      const gps = new GeolocateControl({ positionOptions: { enableHighAccuracy: true, timeout: 10000 },
        fitBoundsOptions: { maxZoom: 16 }, trackUserLocation: false })
      view.addControl(gps, 'top-right')
      gps.on('geolocate', () => setGpsError(''))
      gps.on('geolocate', (event) => latest.current.onPointSelect?.([event.coords.longitude, event.coords.latitude]))
      gps.on('error', () => setGpsError('No se pudo obtener tu ubicación. Revisa el permiso de localización.'))
    }

    let ready = false
    let fallback = false
    const timer = window.setTimeout(() => { if (!ready) activateFallback() }, 9000)
    function activateFallback() {
      if (fallback) return
      fallback = true
      setError('El mapa base no está disponible. Puedes seguir consultando las geometrías y los marcadores.')
      view.setStyle(baseFallback(dark), { diff: false })
    }
    view.on('error', () => {
      if (!ready && !view.getStyle()?.layers?.length) activateFallback()
      else if (ready && !fallback) setError('Algunos recursos del mapa base no se pudieron cargar.')
    })
    view.on('style.load', () => {
      ready = true
      clearTimeout(timer)
      const data = latest.current
      view.addSource('municipality-boundary', { type: 'geojson', data: data.boundary ?? emptyData })
      view.addSource('analysis', { type: 'geojson', data: data.analysis ?? emptyData })
      view.addSource('incidents', { type: 'geojson', data: data.incidents ?? emptyData,
        cluster: clusterIncidents, clusterRadius: 42, clusterMaxZoom: 16 })
      view.addSource('selection', { type: 'geojson', data: selectionData(draggableSelection ? undefined : data.selected) })
      view.addLayer({ id: 'municipality-fill', type: 'fill', source: 'municipality-boundary',
        paint: { 'fill-color': '#526cca', 'fill-opacity': 0.12 } })
      view.addLayer({ id: 'municipality-outline', type: 'line', source: 'municipality-boundary',
        paint: { 'line-color': '#526cca', 'line-width': 3 } })
      view.addLayer({ id: 'analysis-fill', type: 'fill', source: 'analysis',
        paint: { 'fill-color': analysisColor, 'fill-opacity': 0.2 } })
      view.addLayer({ id: 'analysis-outline', type: 'line', source: 'analysis',
        paint: { 'line-color': analysisColor, 'line-width': 2 } })
      view.addLayer({ id: 'incident-points', type: 'circle', source: 'incidents',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': ['match', ['get', 'status'], 'Pending', '#758196', 'InReview', '#e5a33d',
            'Assigned', '#526cca', 'InProgress', '#e5a33d', 'Resolved', '#178c77', '#758196'],
          'circle-radius': 10, 'circle-stroke-width': 2.5, 'circle-stroke-color': '#ffffff',
        } })
      if (clusterIncidents) {
        view.addLayer({ id: 'incident-clusters', type: 'circle', source: 'incidents', filter: ['has', 'point_count'],
          paint: { 'circle-radius': 17, 'circle-color': '#6459d8', 'circle-stroke-width': 4, 'circle-stroke-color': '#dcd9ff' } })
        if (view.getStyle().glyphs) view.addLayer({
          id: 'incident-cluster-count', type: 'symbol', source: 'incidents', filter: ['has', 'point_count'],
          layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 12 },
          paint: { 'text-color': '#fff' },
        })
      }
      view.addLayer({ id: 'selected-point', type: 'circle', source: 'selection',
        paint: { 'circle-color': '#36c9b5', 'circle-radius': 7, 'circle-stroke-width': 3, 'circle-stroke-color': '#161c32' } })
      if (showPriorities) addPriorityLayers(view, data)
      if (showRoute) {
        view.addSource('itinerary', { type: 'geojson', data: data.routeLine ?? emptyData })
        view.addLayer({ id: 'itinerary-outline', type: 'line', source: 'itinerary',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': dark ? '#1c2338' : '#fff', 'line-width': 8 } })
        view.addLayer({ id: 'itinerary-line', type: 'line', source: 'itinerary',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': dark ? '#a59bff' : '#5646d4', 'line-width': 5 } })
      }
      setLoaded(true)
    })
    if (interactive) {
      view.on('click', (event) => latest.current.onPointSelect?.(event.lngLat.wrap().toArray()))
      const incidentLayer = showPriorities ? 'priority-points' : 'incident-points'
      view.on('click', incidentLayer, (event) => {
        const id = event.features?.[0]?.properties.incidentId
        if (typeof id === 'string') latest.current.onSelect?.(id)
      })
      view.on('mouseenter', incidentLayer, () => { view.getCanvas().style.cursor = 'pointer' })
      view.on('mouseleave', incidentLayer, () => { view.getCanvas().style.cursor = '' })
      if (clusterIncidents) {
        view.on('click', 'incident-clusters', async (event) => {
          const feature = event.features?.[0]
          if (feature?.geometry.type !== 'Point') return
          const source = view.getSource<GeoJSONSource>('incidents')
          if (!source) return
          const center = feature.geometry.coordinates as GeoPosition
          try {
            const zoom = await source.getClusterExpansionZoom(Number(feature.properties.cluster_id))
            if (map.current === view && view.getSource('incidents') === source) view.easeTo({ center, zoom })
          } catch { /* The source may have changed while expanding the cluster. */ }
        })
        view.on('mouseenter', 'incident-clusters', () => { view.getCanvas().style.cursor = 'pointer' })
        view.on('mouseleave', 'incident-clusters', () => { view.getCanvas().style.cursor = '' })
      }
    }
    const observer = new ResizeObserver(() => view.resize())
    observer.observe(container.current)
    return () => {
      camera.current = { center: view.getCenter().toArray(), zoom: view.getZoom() }
      clearTimeout(timer)
      observer.disconnect()
      marker.current?.remove()
      marker.current = null
      map.current = null
      view.remove()
    }
  }, [dark, interactive, draggableSelection, showGeolocate, showPriorities, showRoute, clusterIncidents])

  useEffect(() => { map.current?.getSource<GeoJSONSource>('incidents')?.setData(incidents ?? emptyData) }, [incidents])
  useEffect(() => { map.current?.getSource<GeoJSONSource>('analysis')?.setData(analysis ?? emptyData) }, [analysis])
  useEffect(() => {
    const view = map.current
    if (!loaded || !view) return
    view.getSource<GeoJSONSource>('itinerary')?.setData(routeLine ?? emptyData)
    if (routeLine) {
      const bounds = new LngLatBounds()
      for (const [longitude, latitude] of routeLine.geometry.coordinates) bounds.extend([longitude, latitude])
      if (!bounds.isEmpty()) view.fitBounds(bounds, { padding: 45, maxZoom: 17, duration: 0 })
    }
  }, [routeLine, dark, loaded])
  useEffect(() => {
    const view = map.current
    if (!view || !routePins) return
    const pins = routePins.map((point) => {
      const element = document.createElement(point.kind === 'stop' ? 'button' : 'span')
      element.className = `itinerary-pin ${point.kind}${point.active ? ' active' : ''}`
      element.textContent = point.text
      if (point.color) element.style.backgroundColor = point.color
      element.title = point.label
      element.setAttribute('aria-label', point.label)
      if (element instanceof HTMLButtonElement) {
        element.type = 'button'
        element.setAttribute('aria-pressed', String(Boolean(point.active)))
        element.onclick = (event) => { event.stopPropagation(); latest.current.onRouteStop?.(point.id) }
      }
      return new Marker({ element }).setLngLat(point.point).addTo(view)
    })
    return () => { for (const pin of pins) pin.remove() }
  }, [routePins, dark, interactive, showRoute])
  useEffect(() => { map.current?.getSource<GeoJSONSource>('priority-incidents')?.setData(priorityPoints ?? emptyData) }, [priorityPoints])
  useEffect(() => {
    const view = map.current
    if (view?.getLayer('selected-priority')) view.setFilter('selected-priority', ['==', ['get', 'incidentId'], selectedPriority ?? ''])
  }, [selectedPriority])
  useEffect(() => {
    const view = map.current
    if (!view) return
    if (!draggableSelection) {
      view.getSource<GeoJSONSource>('selection')?.setData(selectionData(selected))
      return
    }
    if (!selected) {
      marker.current?.remove()
      marker.current = null
      return
    }
    if (!marker.current) {
      const pin = new Marker({ draggable: true, color: '#6254ee' }).setLngLat(selected).addTo(view)
      pin.getElement().classList.add('report-location-pin')
      pin.getElement().setAttribute('aria-label', 'Marcador de la ubicación seleccionada')
      pin.on('dragend', () => latest.current.onPointSelect?.(pin.getLngLat().wrap().toArray()))
      marker.current = pin
    } else {
      marker.current.setLngLat(selected)
    }
  }, [selected, draggableSelection, dark, interactive, showGeolocate])
  useEffect(() => {
    const view = map.current
    if (!loaded || !view) return
    const source = view.getSource<GeoJSONSource>('municipality-boundary')
    if (!source) return
    source.setData(boundary ?? emptyData)
    if (boundary && !latest.current.routeLine && (!(showPriorities || showRoute) || !latest.current.focus)) {
      const bounds = new LngLatBounds()
      for (const polygon of boundary.geometry.coordinates) {
        for (const [longitude, latitude] of polygon[0] ?? []) bounds.extend([longitude, latitude])
      }
      if (!bounds.isEmpty()) view.fitBounds(bounds, { padding: 35, maxZoom: 14, duration: 0 })
    }
    reportViewport(view)
  }, [boundary, loaded, showPriorities, showRoute])
  useEffect(() => { if (focus) map.current?.easeTo(focus) }, [focus, loaded])

  return <div className={`mini-map geographic-map ${interactive ? 'interactive' : ''}`}>
    <div ref={container} className="geo-canvas" aria-label={label} />
    {!loaded && <div className="geo-feedback" role="status">Cargando mapa…</div>}
    {(error || gpsError) && <div className="geo-feedback"><ErrorMessage error={gpsError || error} /></div>}
  </div>
}
