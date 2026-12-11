import assert from 'node:assert/strict'
import { test } from 'node:test'
import { incidentDateBounds, incidentDateError, loadReportIncidents, localToday, reportPeriod } from '../src/features/municipal/incidentReportData.ts'

//Fixed date: these tests must not depend on the date they run.
// Fixed calendar day: these tests must not depend on the date they run.
const today = '2026-12-10'
const period = reportPeriod('2026-12-01', '2026-12-10', today)
const signal = () => new AbortController().signal
const incident = (i, overrides = {}) => ({ id: String(i), municipalityId: 'xalapa', createdAt: '2026-12-10T23:59:59Z', ...overrides })

test('El periodo incluye el último día UTC y admite un solo día', () => {
  assert.deepEqual(reportPeriod('2026-12-10', '2026-12-10', today), { from: '2026-12-10', until: '2026-12-10', to: '2026-12-11' })
  assert.equal(reportPeriod('2026-12-01', '2026-12-31', '2026-12-31').to, '2027-01-01')
  assert.equal(reportPeriod('2024-02-29', '2024-02-29', today).to, '2024-03-01')
  for (const [from, until] of [['', '2026-12-10'], ['2026-02-30', '2026-03-01'], ['2026-12-10', '2026-12-01']]) {
    assert.throws(() => reportPeriod(from, until, today))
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

test('Las fechas futuras se rechazan aunque se introduzcan manualmente', () => {
  assert.throws(() => reportPeriod('2026-12-11', '2026-12-11', today), /Desde.*hoy/)
  assert.throws(() => reportPeriod('2026-12-01', '2026-12-11', today), /Hasta.*hoy/)
  assert.match(incidentDateError('2026-12-11', '', { today }), /Desde.*hoy/)
  assert.match(incidentDateError('', '2026-12-11', { today }), /Hasta.*hoy/)
})
test('Los límites del calendario se ajustan al otro extremo y a hoy', () => {
  assert.deepEqual(incidentDateBounds('', '', today), { fromMin: '0001-01-01', fromMax: today, untilMin: '0001-01-01', untilMax: today })
  assert.deepEqual(incidentDateBounds('2026-12-03', '2026-12-08', today), { fromMin: '0001-01-01', fromMax: '2026-12-08', untilMin: '2026-12-03', untilMax: today })
  assert.deepEqual(incidentDateBounds('2026-12-11', '2026-12-12', today), incidentDateBounds('', '', today))
  assert.equal(incidentDateBounds(today, today, today).untilMin, today)
})
test('Filtrar permite una o ninguna fecha; exportar requiere las dos', () => {
  for (const [from, until] of [['', ''], ['2026-12-01', ''], ['', today]]) {
    assert.equal(incidentDateError(from, until, { today }), '')
    assert.throws(() => reportPeriod(from, until, today), /Selecciona las fechas/)
  }
})
test('Rechaza días inexistentes, años inválidos y rangos invertidos', () => {
  for (const invalid of ['2026-02-29', '2026-04-31', '0000-01-01', '10/12/2026', '2026-13-01', '2026-12-1']) {
    assert.match(incidentDateError(invalid, today, { today }), /Desde no es válida/)
    assert.match(incidentDateError('2026-01-01', invalid, { today }), /Hasta no es válida/)
  }
  assert.match(incidentDateError('2026-12-10', '2026-12-09', { today }), /anterior/)
  assert.equal(incidentDateError(today, today, { today }), '')
})
test('Hoy se obtiene del calendario local, también cerca del cambio de día', () => {
  assert.equal(localToday(new Date(2026, 11, 10, 23, 59, 59)), '2026-12-10')
  assert.equal(localToday(new Date(2026, 11, 11, 0, 0, 0)), '2026-12-11')
  assert.equal(localToday(new Date(2027, 0, 2, 0, 0, 0)), '2027-01-02')
})
