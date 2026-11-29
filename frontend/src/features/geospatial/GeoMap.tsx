import { useEffect, useRef, useState } from 'react'
import {
  Map as LibreMap,
  AttributionControl,
  NavigationControl,
  GeolocateControl,
  setWorkerUrl,
  type GeoJSONSource,
  type StyleSpecification,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useCivic } from '../../app/context'
import {
  municipalities,
  type Coordinates,
  type Incident,
  type Zone,
} from '../../types/civic'
import { ErrorMessage } from '../../components/ui'
import type { FeatureCollection, Point, Polygon } from 'geojson'

setWorkerUrl(workerUrl)

const lightStyle =
  import.meta.env.VITE_MAP_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/positron'
const darkStyle =
  import.meta.env.VITE_MAP_DARK_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/dark'
const noIncidents: Incident[] = []
const noZones: Zone[] = []
const colors = {
  Pendiente: '#758196',
  'En revisión': '#756af6',
  Asignado: '#526cca',
  'En proceso': '#e5a33d',
  Resuelto: '#178c77',
  Rechazado: '#dc4c64',
  Duplicado: '#758196',
}

type Props = {
  incidents?: Incident[]
  zones?: Zone[]
  center?: Coordinates
  zoom?: number
  interactive?: boolean
  selected?: Coordinates
  focus?: { center: Coordinates; zoom: number }
  onSelect?: (folio: string) => void
  onPick?: (coordinates: Coordinates) => void
  onLocate?: (coordinates: Coordinates) => void
  group?: boolean
}
function incidentsData(incidents: Incident[]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: incidents.map((item) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: item.coordinates },
      properties: { folio: item.folio, color: colors[item.status] },
    })),
  }
}
function zonesData(zones: Zone[]): FeatureCollection<Polygon> {
  return {
    type: 'FeatureCollection',
    features: zones.map((zone) => {
      const [lon, lat] = zone.center
      const dy = zone.radius / 111_320
      const dx = dy / Math.cos((lat * Math.PI) / 180)
      const ring = Array.from({ length: 64 }, (_, i) => {
        const a = (i * Math.PI) / 32
        return [lon + dx * Math.cos(a), lat + dy * Math.sin(a)]
      })
      ring.push(ring[0])
      return {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [ring] },
        properties: { color: zone.priority === 'Alta' ? '#dc4c64' : '#e5a33d' },
      }
    }),
  }
}
function selectionData(selected?: Coordinates): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: selected
      ? [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: selected },
            properties: {},
          },
        ]
      : [],
  }
}
function baseFallback(dark: boolean): StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: { 'background-color': dark ? '#202c3b' : '#e8eee9' },
      },
    ],
  }
}

export default function GeoMap({
  incidents = noIncidents,
  zones = noZones,
  center = municipalities.Xalapa,
  zoom = 12.3,
  interactive = false,
  selected,
  onSelect,
  onPick,
  onLocate,
  focus,
  group = true,
}: Props) {
  const { dark } = useCivic()
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<LibreMap | null>(null)
  const initial = useRef({ center, zoom })
  const latest = useRef({
    incidents,
    zones,
    selected,
    onSelect,
    onPick,
    onLocate,
    group,
  })
  latest.current = {
    incidents,
    zones,
    selected,
    onSelect,
    onPick,
    onLocate,
    group,
  }
  const [error, setError] = useState('')
  const [gpsError, setGpsError] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!container.current) return
    setError('')
    setLoaded(false)
    let view: LibreMap
    try {
      view = new LibreMap({
        container: container.current,
        style: dark ? darkStyle : lightStyle,
        center: initial.current.center,
        zoom: initial.current.zoom,
        interactive,
        attributionControl: false,
        maxZoom: 19,
        renderWorldCopies: false,
        canvasContextAttributes: { failIfMajorPerformanceCaveat: false },
      })
    } catch {
      setError(
        'No se pudo iniciar el mapa. Comprueba que WebGL esté disponible.',
      )
      setLoaded(true)
      return
    }
    map.current = view
    view.addControl(new AttributionControl({ compact: true }))
    if (interactive) {
      view.addControl(
        new NavigationControl({ showCompass: false }),
        'top-right',
      )
      const gps = new GeolocateControl({
        positionOptions: { enableHighAccuracy: true, timeout: 10000 },
        fitBoundsOptions: { maxZoom: 16 },
        trackUserLocation: false,
      })
      view.addControl(gps, 'top-right')
      gps.on('geolocate', (event) => {
        setGpsError('')
        const point: Coordinates = [
          event.coords.longitude,
          event.coords.latitude,
        ]
        ;(latest.current.onLocate ?? latest.current.onPick)?.(point)
      })
      gps.on('error', () =>
        setGpsError(
          'No se pudo obtener tu ubicación. Revisa el permiso de localización.',
        ),
      )
    }
    let ready = false
    let fallback = false
    const timer = window.setTimeout(() => {
      if (!ready) activateFallback()
    }, 9000)
    function activateFallback() {
      if (fallback) return
      fallback = true
      setError(
        'El mapa base no está disponible. Puedes seguir consultando las coordenadas y los marcadores.',
      )
      view.setStyle(baseFallback(dark), { diff: false })
    }
    view.on('error', () => {
      if (!ready && !view.getStyle()?.layers?.length) activateFallback()
      else if (ready && !fallback)
        setError('Algunos recursos del mapa base no se pudieron cargar.')
    })
    view.on('style.load', () => {
      ready = true
      clearTimeout(timer)
      const data = latest.current
      view.addSource('incidents', {
        type: 'geojson',
        data: incidentsData(data.incidents),
        cluster: data.group,
        clusterMaxZoom: 15,
        clusterRadius: 45,
      })
      view.addSource('zones', { type: 'geojson', data: zonesData(data.zones) })
      view.addSource('selection', {
        type: 'geojson',
        data: selectionData(data.selected),
      })
      view.addLayer({
        id: 'zone-fill',
        type: 'fill',
        source: 'zones',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.2 },
      })
      view.addLayer({
        id: 'zone-outline',
        type: 'line',
        source: 'zones',
        paint: { 'line-color': ['get', 'color'], 'line-width': 2 },
      })
      view.addLayer({
        id: 'cluster-points',
        type: 'circle',
        source: 'incidents',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': '#756af6',
          'circle-radius': 16,
          'circle-stroke-width': 4,
          'circle-stroke-color': '#dcd9ff',
        },
      })
      if (!fallback) {
        view.addLayer({
          id: 'cluster-count',
          type: 'symbol',
          source: 'incidents',
          filter: ['has', 'point_count'],
          layout: {
            'text-field': '{point_count_abbreviated}',
            'text-size': 12,
            'text-font': ['Noto Sans Regular'],
          },
          paint: { 'text-color': '#ffffff' },
        })
      }
      view.addLayer({
        id: 'incident-points',
        type: 'circle',
        source: 'incidents',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': ['get', 'color'],
          'circle-radius': 10,
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#ffffff',
        },
      })
      view.addLayer({
        id: 'selected-point',
        type: 'circle',
        source: 'selection',
        paint: {
          'circle-color': '#36c9b5',
          'circle-radius': 7,
          'circle-stroke-width': 3,
          'circle-stroke-color': '#161c32',
        },
      })
      setLoaded(true)
    })
    if (interactive) {
      view.on('click', (event) => {
        if (!ready) return
        const feature = view.queryRenderedFeatures(event.point, {
          layers: ['incident-points', 'cluster-points'],
        })[0]
        if (
          feature?.geometry.type === 'Point' &&
          feature.layer.id === 'cluster-points'
        ) {
          const point = feature.geometry.coordinates as Coordinates
          const source = view.getSource<GeoJSONSource>('incidents')
          void source
            ?.getClusterExpansionZoom(Number(feature.properties.cluster_id))
            .then((level) => {
              if (map.current === view)
                view.easeTo({ center: point, zoom: level })
            })
            .catch(() =>
              setError('No se pudo abrir la agrupación de marcadores.'),
            )
        } else if (feature?.properties.folio && latest.current.onSelect) {
          latest.current.onSelect(String(feature.properties.folio))
        } else {
          latest.current.onPick?.([event.lngLat.lng, event.lngLat.lat])
        }
      })
      view.on('mousemove', (event) => {
        if (!ready) return
        const hit = view.queryRenderedFeatures(event.point, {
          layers: ['incident-points', 'cluster-points'],
        }).length
        view.getCanvas().style.cursor = hit
          ? 'pointer'
          : latest.current.onPick
            ? 'crosshair'
            : ''
      })
    }
    const observer = new ResizeObserver(() => view.resize())
    observer.observe(container.current)
    return () => {
      initial.current = {
        center: view.getCenter().toArray(),
        zoom: view.getZoom(),
      }
      clearTimeout(timer)
      observer.disconnect()
      map.current = null
      view.remove()
    }
  }, [dark, group, interactive])

  useEffect(() => {
    map.current
      ?.getSource<GeoJSONSource>('incidents')
      ?.setData(incidentsData(incidents))
  }, [incidents])
  useEffect(() => {
    map.current?.getSource<GeoJSONSource>('zones')?.setData(zonesData(zones))
  }, [zones])
  useEffect(() => {
    map.current
      ?.getSource<GeoJSONSource>('selection')
      ?.setData(selectionData(selected))
  }, [selected])
  useEffect(() => {
    if (focus) map.current?.easeTo(focus)
  }, [focus, loaded])

  return (
    <div
      className={`mini-map geographic-map ${interactive ? 'interactive' : ''}`}
    >
      <div
        ref={container}
        className="geo-canvas"
        aria-label="Mapa geográfico"
      />
      {!loaded && (
        <div className="geo-feedback" role="status">
          Cargando mapa…
        </div>
      )}
      {(error || gpsError) && (
        <div className="geo-feedback">
          <ErrorMessage error={gpsError || error} />
        </div>
      )}
    </div>
  )
}
