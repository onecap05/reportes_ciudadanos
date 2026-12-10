import type { IncidentSummary, Page } from '../../services/incidents'

export type ReportPeriod = { from: string; until: string; to: string }
const datePattern = /^\d{4}-\d{2}-\d{2}$/
function validDay(day: string) {
  if (!datePattern.test(day)) return false
  const date = new Date(day + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day && day >= '0001-01-01'
}
export function reportPeriod(from: string, until: string): ReportPeriod {
  if (!validDay(from) || !validDay(until)) throw new Error('Selecciona las fechas Desde y Hasta para el reporte.')
  if (from > until) throw new Error('La fecha Desde no puede ser posterior a Hasta.')
  if (until === '9999-12-31') throw new Error('Selecciona una fecha final anterior a 9999-12-31.')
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
