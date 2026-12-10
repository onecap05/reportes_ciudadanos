import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadReportIncidents, reportPeriod } from '../src/features/municipal/incidentReportData.ts'

const period = reportPeriod('2026-12-01', '2026-12-10')
const signal = () => new AbortController().signal
const incident = (i, overrides = {}) => ({ id: String(i), municipalityId: 'xalapa', createdAt: '2026-12-10T23:59:59Z', ...overrides })

test('El periodo incluye el último día UTC y admite un solo día', () => {
  assert.deepEqual(reportPeriod('2026-12-10', '2026-12-10'), { from: '2026-12-10', until: '2026-12-10', to: '2026-12-11' })
  assert.equal(reportPeriod('2026-12-01', '2026-12-31').to, '2027-01-01')
  assert.equal(reportPeriod('2024-02-29', '2024-02-29').to, '2024-03-01')
  for (const [from, until] of [['', '2026-12-10'], ['2026-02-30', '2026-03-01'], ['2026-12-10', '2026-12-01']]) {
    assert.throws(() => reportPeriod(from, until))
  }
})
test('El reporte consulta las páginas completas del municipio, sin filtros de categoría o estado', async () => {
  const items = Array.from({ length: 221 }, (_, i) => incident(i))
  const offsets = []
  const actual = await loadReportIncidents('xalapa', period, async (municipality, filters) => {
    assert.equal(municipality, 'xalapa')
    assert.equal(filters.get('from'), '2026-12-01'); assert.equal(filters.get('to'), '2026-12-11')
    assert.equal(filters.get('status'), null); assert.equal(filters.get('categoryCode'), null); assert.equal(filters.get('folio'), null)
    assert.equal(filters.get('order'), 'asc'); assert.equal(filters.get('limit'), '100')
    const offset = Number(filters.get('offset')); offsets.push(offset)
    return { items: items.slice(offset, offset + 100), nextOffset: offset + 100 < items.length ? offset + 100 : null }
  }, signal())
  assert.deepEqual(offsets, [0, 100, 200]); assert.deepEqual(actual, items)
})
test('Un intervalo vacío produce una lista vacía y un fallo de red no produce un reporte parcial', async () => {
  assert.deepEqual(await loadReportIncidents('xalapa', period, async () => ({ items: [], nextOffset: null }), signal()), [])
  await assert.rejects(loadReportIncidents('xalapa', period, async (_, query) => {
    if (query.get('offset') === '0') return { items: Array.from({ length: 100 }, (_, i) => incident(i)), nextOffset: 100 }
    throw new Error('Sin conexión')
  }, signal()), /Sin conexión/)
})
test('Rechaza resultados fuera del municipio, del periodo y páginas inconsistentes', async () => {
  for (const page of [
    { items: [incident(1, { municipalityId: 'coatepec' })], nextOffset: null },
    { items: [incident(1, { createdAt: '2026-12-11T00:00:00Z' })], nextOffset: null },
    { items: [incident(1), incident(1)], nextOffset: null },
    { items: [incident(1)], nextOffset: 0 },
  ]) await assert.rejects(loadReportIncidents('xalapa', period, async () => page, signal()))
})
test('Una exportación cancelada no inicia consultas', async () => {
  const controller = new AbortController(); controller.abort()
  let requested = false
  await assert.rejects(loadReportIncidents('xalapa', period, async () => { requested = true; return { items: [], nextOffset: null } }, controller.signal))
  assert.equal(requested, false)
})
