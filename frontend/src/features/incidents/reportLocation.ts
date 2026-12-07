import type { Point, ReportAddress } from '../../services/incidents'

export type ReportPosition = { point: Point; accuracy?: number }
export const addressFields = [
  ['street', 'Calle', 160], ['exteriorNumber', 'Número exterior', 32], ['neighborhood', 'Colonia o barrio', 160],
  ['postalCode', 'Código postal', 16], ['municipality', 'Municipio', 160], ['state', 'Estado', 160],
  ['reference', 'Referencia (opcional)', 300],
] as const

export function reportAddress(suggestion: ReportAddress | null, edits: ReportAddress): ReportAddress | undefined {
  const combined = { ...suggestion, ...edits }
  const entries = addressFields.flatMap(([key]) => {
    const value = combined[key]?.trim()
    return value ? [[key, value]] : []
  })
  return entries.length ? Object.fromEntries(entries) : undefined
}

export function parseCoordinates(latitude: string, longitude: string): Point | undefined {
  if (!latitude.trim() || !longitude.trim()) return
  const lat = Number(latitude), lon = Number(longitude)
  if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
    return { latitude: lat, longitude: lon }
}

export function locateDevice(geolocation?: Pick<Geolocation, 'getCurrentPosition'>): Promise<ReportPosition> {
  if (!geolocation) return Promise.reject(new Error('La ubicación no está disponible en este navegador o conexión. Selecciona un punto en el mapa.'))
  return new Promise((resolve, reject) => {
    geolocation.getCurrentPosition(({ coords }) => {
      const { latitude, longitude, accuracy } = coords
      const point = parseCoordinates(String(latitude), String(longitude))
      if (!point) { reject(new Error('El dispositivo no devolvió coordenadas válidas. Selecciona un punto en el mapa.')); return }
      resolve({ point, ...(Number.isFinite(accuracy) && accuracy >= 0 ? { accuracy } : {}) })
    }, (error) => {
      const message = error.code === 1 ? 'El navegador no concedió permiso de ubicación.'
        : error.code === 3 ? 'Se agotó el tiempo para obtener tu ubicación.' : 'El dispositivo no pudo determinar tu ubicación.'
      reject(new Error(message + ' Selecciona un punto en el mapa o inténtalo de nuevo.'))
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 })
  })
}

export function waitForPoint(signal: AbortSignal, delay = 450): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, delay)
    function abort() { clearTimeout(timer); reject(signal.reason) }
    signal.addEventListener('abort', abort, { once: true })
  })
}
