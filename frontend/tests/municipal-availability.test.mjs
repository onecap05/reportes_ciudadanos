import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chooseMunicipality, municipalityAvailability } from '../src/app/municipalAvailability.ts'
const catalog = [{ id: 'a', name: 'Xalapa', isActive: true }, { id: 'b', name: 'Coatepec', isActive: false }]
test('Distinguimos estado desconocido, ausente, inactivo y activo', () => {
  assert.equal(municipalityAvailability('a', undefined), 'unknown')
  assert.equal(municipalityAvailability('legacy', catalog), 'missing')
  assert.equal(municipalityAvailability('b', catalog), 'inactive')
  assert.equal(municipalityAvailability('a', catalog), 'active')
})
test('Se prefiere un municipio activo autorizado sin conceder nuevos permisos', () => {
  assert.equal(chooseMunicipality(['legacy', 'a'], '', catalog), 'a')
  assert.equal(chooseMunicipality(['legacy'], '', catalog), 'legacy')
  assert.equal(chooseMunicipality(['b'], 'a', catalog), 'b')
  assert.equal(chooseMunicipality(['a', 'b'], 'b', catalog), 'b')
  assert.equal(chooseMunicipality(['legacy', 'a'], '', undefined), 'legacy')
})
