import { ApiConnectionError, ApiError } from '../../services/apiErrors'

const territoryMessages: Record<string, string> = {
  outside_coverage: 'Esta ubicación está fuera de los municipios disponibles. Selecciona otro punto en el mapa.',
  inactive_municipality: 'Este municipio todavía no recibe reportes. Selecciona otro punto en el mapa.',
  ambiguous_territory: 'El punto coincide con más de un municipio. Muévelo hacia el interior de uno de ellos.',
  invalid_coordinates: 'Las coordenadas son inválidas. Selecciona otro punto en el mapa.',
}

export function territoryMessage(error: unknown) {
  return error instanceof ApiError && error.reason && Object.hasOwn(territoryMessages, error.reason)
    ? territoryMessages[error.reason] : undefined
}

export function citizenError(error: unknown, fallback: string) {
  const territory = territoryMessage(error)
  if (territory) return territory
  if (error instanceof ApiConnectionError) return 'Se perdió la conexión. Comprueba tu conexión e intenta nuevamente.'
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Tu sesión ha expirado. Inicia sesión nuevamente.'
    if (error.status === 403) return 'Tu cuenta no tiene permiso para realizar esta acción.'
    if (error.status === 429) return 'Hay demasiadas solicitudes. Intenta más tarde.'
    if (error.reason === 'geospatial_unavailable') return 'No se pudo validar la ubicación. Reintenta la consulta.'
    if (error.status >= 500) return fallback
    return error.message
  }
  return fallback
}
