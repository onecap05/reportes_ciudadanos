import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon } from 'geojson'
import { getJson } from './http'
import type { PriorityLevel } from './incidents'

export type GeoMunicipality = {
  id: string
  name: string
  stateCode: string
  municipalityCode: string
  isActive: boolean
}

export type GeoBoundary = Feature<MultiPolygon, GeoMunicipality> & { id: string }
export type GeoPosition = [longitude: number, latitude: number]
export type GeoBounds = { south: number; west: number; north: number; east: number }
export type GeoViewport = { bounds: GeoBounds; center: GeoPosition }
export type GeoStatus = 'Pending' | 'InReview' | 'Assigned' | 'InProgress'

export type GeoIncidentProperties = {
  incidentId: string
  municipalityId: string
  categoryCode: string
  status: GeoStatus
  distanceMeters: number | null
}

export type GeoIncidentPage = FeatureCollection<Point, GeoIncidentProperties> & {
  nextCursor: string | null
}

export type GeoAnalysis = FeatureCollection<Polygon | MultiPolygon, {
  clusterId: number
  incidentCount: number
  center: { longitude: number; latitude: number }
  predominantCategory?: string
  level?: 'low' | 'medium' | 'high'
}> & {
  parameters: { municipalityId: string; from: string; to: string; epsMeters: number; minPoints: number }
  metrics: {
    incidentCount: number; isolatedIncidentCount: number; clusterCount: number
    hotspotCount?: number; returnedHotspotCount?: number
  }
}

export type GeoPriorityPoints = FeatureCollection<Point, { incidentId: string; level: PriorityLevel }>

export type GeoFilters = { municipalityId: string; categoryCode?: string; status?: GeoStatus }

function query<T>(path: string, fields: Record<string, string | number | undefined>, signal: AbortSignal) {
  const params = new URLSearchParams({ format: 'geojson' })
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  return getJson<T>(`/geo${path}?${params}`, signal)
}

export const geospatial = {
  municipalities: (signal: AbortSignal) => getJson<GeoMunicipality[]>('/geo/municipalities', signal),
  municipalCatalog: (signal: AbortSignal) => getJson<GeoMunicipality[]>('/geo/municipalities?includeInactive=true', signal),
  boundary: (id: string, signal: AbortSignal) =>
    getJson<GeoBoundary>(`/geo/municipalities/${encodeURIComponent(id)}/boundary`, signal),
  inBounds: (bounds: GeoBounds, filters: GeoFilters, after: string | undefined, signal: AbortSignal) =>
    query<GeoIncidentPage>('/incidents/in-bounds', { ...bounds, ...filters, after }, signal),
  nearby: ([longitude, latitude]: GeoPosition, radiusMeters: number, filters: GeoFilters, signal: AbortSignal) =>
    query<GeoIncidentPage>('/incidents/nearby', { longitude, latitude, radiusMeters, ...filters }, signal),
  analysis: (kind: 'clusters' | 'hotspots', filters: GeoFilters, signal: AbortSignal) =>
    query<GeoAnalysis>(`/${kind}`, filters, signal),
}

export function splitViewport({ south, west, north, east }: GeoBounds): GeoBounds[] {
  const width = east - west
  if (width <= 0 || width > 5 || north <= south || north - south > 5) return []
  if (west >= -180 && east <= 180) return [{ south, west, north, east }]
  const start = ((west + 180) % 360 + 360) % 360 - 180
  const end = start + width
  if (end <= 180) return [{ south, north, west: start, east: end }]
  return [{ south, north, west: start, east: 180 }, { south, north, west: -180, east: end - 360 }]
}
