import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isCommunityIncidentPath, confirmationState } from '../src/features/incidents/communityParticipation.ts'
import { offlineNextStep } from '../src/features/worker/offlineGuide.ts'

test('El regreso de inicio de sesión acepta solo rutas de participación locales válidas', () => {
  const path = '/incidentes/323f33ac-2099-4564-9c7b-0f5751a90b2e'
  assert.equal(isCommunityIncidentPath(path), true)
  for (const invalid of [undefined, '/incidentes/foo', '//example.org', 'https://example.org'+path, path+'/otro', path+'?next=externo']) assert.equal(isCommunityIncidentPath(invalid), false)
})
test('La confirmación propia, duplicada o cerrada no ofrece una nueva votación', () => {
  const open = { isOpen: true, isAuthor: false, confirmedByMe: false }
  assert.equal(confirmationState(open), 'available')
  assert.equal(confirmationState(open, true), 'author')
  assert.equal(confirmationState({...open, isAuthor:true}), 'author')
  assert.equal(confirmationState({...open, confirmedByMe:true}), 'confirmed')
  assert.equal(confirmationState({...open, isOpen:false}), 'closed')
})
const base = {local:false, connected:true, downloaded:false, pending:0, ready:false, revoked:false, canSync:true}
test('Guía sin conexión: preparar, consultar y trabajar', () => {
  assert.equal(offlineNextStep(base), 'download')
  assert.equal(offlineNextStep({...base, downloaded:true}), 'prepared')
  assert.equal(offlineNextStep({...base, downloaded:true, local:true, connected:false}), 'local')
  assert.equal(offlineNextStep({...base, local:true, connected:false}), 'no-copy')
})
test('Guía de envío: espera, confirma o revisa, sin ocultar permisos retirados', () => {
  const pending = {...base, downloaded:true, pending:2, ready:true}
  assert.equal(offlineNextStep(pending), 'sync')
  assert.equal(offlineNextStep({...pending, connected:false}), 'wait')
  assert.equal(offlineNextStep({...pending, canSync:false}), 'wait')
  assert.equal(offlineNextStep({...pending, ready:false}), 'review')
  assert.equal(offlineNextStep({...pending, revoked:true}), 'revoked')
})
