import type { GeoPriorityPoints } from '../../services/geospatial'
import type { IncidentPriority } from '../../services/incidents'

export const priorityMarkers = {
  high: { label: 'Alta', letter: 'A', color: '#b8304e' },
  medium: { label: 'Media', letter: 'M', color: '#94530c' },
  low: { label: 'Baja', letter: 'B', color: '#176e61' },
} as const

export function priorityPoints(items: readonly IncidentPriority[]): GeoPriorityPoints {
  return {
    type: 'FeatureCollection',
    features: items.map(({ incidentId, latitude, longitude, level }) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: { incidentId, level },
    })),
  }
}
