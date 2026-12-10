import type { IncidentSummary, Page } from '../../services/incidents'

export type ReportPeriod = { from: string; until: string; to: string }
const datePattern = /^\d{4}-\d{2}-\d{2}$/
function validDay(day: string) {
  if (!datePattern.test(day)) return false
  const date = new Date(day + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day && day >= '0001-01-01'
}
// Calendar limits follow the user's local day; the API still receives UTC day boundaries.
export const minimumIncidentDate = '0001-01-01'
export function localToday(now = new Date()) {
  return `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
export function incidentDateError(from: string, until: string, { today = localToday(), required = false }: { today?: string; required?: boolean } = {}): string {
  if (required && (!from || !until)) return 'Selecciona las fechas Desde y Hasta para el reporte.'
  if (from && !validDay(from)) return 'La fecha Desde no es válida.'
  if (until && !validDay(until)) return 'La fecha Hasta no es válida.'
  if (from && from > today) return 'La fecha Desde no puede ser posterior a hoy.'
  if (until && until > today) return 'La fecha Hasta no puede ser posterior a hoy.'
  if (from && until && from > until) return 'La fecha Hasta no puede ser anterior a Desde.'
  if (until === '9999-12-31') return 'Selecciona una fecha final anterior a 9999-12-31.'
  return ''
}
export function incidentDateBounds(from: string, until: string, today = localToday()) {
  return {
    fromMin: minimumIncidentDate,
    fromMax: validDay(until) && until <= today ? until : today,
    untilMin: validDay(from) && from <= today ? from : minimumIncidentDate,
    untilMax: today,
  }
}
export function reportPeriod(from: string, until: string, today = localToday()): ReportPeriod {
  const error = incidentDateError(from, until, { today, required: true })
  if (error) throw new Error(error)
  const next = new Date(until + 'T00:00:00Z')
  next.setUTCDate(next.getUTCDate() + 1)
  return { from, until, to: next.toISOString().slice(0, 10) }
}

type LoadPage = (municipality: string, filters: URLSearchParams, signal: AbortSignal) => Promise<Page<IncidentSummary>>

// The existing municipal API authorizes every request. Fetch every page, not just the visible table.
export async function loadReportIncidents(municipality: string, period: ReportPeriod, load: LoadPage, signal: AbortSignal) {
  const items: IncidentSummary[] = []
  const seen = new Set<string>()
  const limit = 100
  const maxOffset = 100_000 // PageRequest.MaxOffset in Incident Service
  let offset = 0
  while (true) {
    signal.throwIfAborted()
    const query = new URLSearchParams({ from: period.from, to: period.to, order: 'asc', offset: String(offset), limit: String(limit) })
    const page = await load(municipality, query, signal)
    signal.throwIfAborted()
    if (!page || !Array.isArray(page.items) || page.items.length > limit) throw new Error('Respuesta de incidentes inválida.')
    for (const item of page.items) {
      if (item.municipalityId !== municipality) throw new Error('La consulta devolvió un incidente de otro municipio.')
      if (seen.has(item.id)) throw new Error('Los resultados cambiaron durante la consulta. Intenta de nuevo.')
      const time = Date.parse(item.createdAt)
      if (!Number.isFinite(time) || time < Date.parse(period.from) || time >= Date.parse(period.to)) throw new Error('La consulta devolvió una fecha fuera del periodo.')
      seen.add(item.id)
      items.push(item)
    }
    if (page.nextOffset === null) {
      // At the API ceiling, a full page may be truncated by the server. Never export it as complete.
      if (offset === maxOffset && page.items.length === limit) throw new Error('El periodo supera el límite seguro de consulta. Selecciona un periodo más corto.')
      return items
    }
    if (page.items.length !== limit || page.nextOffset !== offset + limit || page.nextOffset > maxOffset) throw new Error('No se pudo completar la paginación del reporte.')
    offset = page.nextOffset
  }
}
