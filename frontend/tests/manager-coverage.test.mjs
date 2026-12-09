import assert from 'node:assert/strict'
import { test } from 'node:test'
import { activeManagers, managerCoverage, loadManagerPages } from '../src/features/administration/managerCoverage.ts'
const municipality = { id: 'a', isActive: true }
const manager = { municipalityId: 'a', isActive: true, isSuspended: false, emailVerified: true }
test('No confundimos cobertura desconocida, municipio inactivo y municipio sin encargado', () => {
  assert.equal(managerCoverage(municipality), 'unknown')
  assert.equal(managerCoverage({ ...municipality, isActive: false }, [manager]), 'inactive')
  assert.equal(managerCoverage(municipality, []), 'missing')
  assert.equal(managerCoverage(municipality, [manager]), 'ready')
})
test('Solo cuentan asignaciones activas, verificadas y vigentes del propio municipio', () => {
  const items = [{ ...manager, municipalityId: 'b' }, { ...manager, isSuspended: true }, { ...manager, emailVerified: false }, { ...manager, isActive: false }]
  assert.equal(managerCoverage(municipality, items), 'missing')
  assert.deepEqual(activeManagers([...items, manager], 'a'), [manager])
})
test('La paginación conserva los resultados posteriores a la primera página sin duplicar el indicador', async () => {
  const rows = Array.from({ length: 111 }, (_, i) => ({ ...manager, municipalityId: String(i) }))
  const offsets = []
  const items = await loadManagerPages(async offset => { offsets.push(offset); return rows.slice(offset, offset + 51) })
  assert.deepEqual(offsets, [0, 50, 100])
  assert.deepEqual(items, rows)
  assert.equal(managerCoverage({ id: '100', isActive: true }, items), 'ready')
})
test('Un fallo de red no se interpreta como un municipio sin encargado', async () => {
  await assert.rejects(loadManagerPages(async () => { throw new Error('Sin conexión') }), /Sin conexión/)
})
