import { useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { community, communityPriorityLabel } from '../../services/community'
import { ApiError, staffPortals, useAccount } from '../../services/connectedAccount'
import { citizenError } from './citizenFeedback'
import { confirmationState } from './communityParticipation'
import type { CommunitySummary } from '../../services/community'

export function IncidentDetail() {
  const { folio = '' } = useParams()
  const { pathname, state } = useLocation()
  const user = useAccount()
  const returnTo = (state as { returnToNotifications?: string } | null)?.returnToNotifications
  const notificationPaths = [paths.citizenNotes, paths.municipalNotes, paths.workerNotes]
  const backToInbox = !!user && typeof returnTo === 'string' && notificationPaths.includes(returnTo)
  const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(folio) ? folio : ''
  return (
    <main className="page-shell">
      <div className="button-row">
        {backToInbox && <Link className="btn secondary" to={returnTo!}>Volver a notificaciones</Link>}
        <Link className="btn secondary" to={paths.map}>Volver al mapa</Link>
      </div>
      <h1>Detalle del incidente</h1>
      <section className="card profile-form">
        <h2>¿Has visto este problema?</h2><p>Si reconoces el mismo problema en tu comunidad, puedes confirmarlo una sola vez. No necesitas crear otro reporte. Por privacidad, esta página no comparte las fotografías ni los datos personales del reporte original.</p>
      </section>
      {!id && <Empty>El enlace no corresponde a un incidente válido. Regresa al mapa o solicita el enlace correcto.</Empty>}
      {id && <section className="card profile-form">
        <h2>Participación comunitaria</h2>
        {user?.emailVerified && !staffPortals(user).length ? <CommunityPanel key={user.id + id} id={id} /> : user ? (
          <p>Para confirmar problemas, utiliza una cuenta ciudadana con correo verificado.</p>
        ) : <div className="button-row"><Link className="btn primary" to={paths.login} state={{ returnTo: pathname }}>Iniciar sesión para confirmar</Link><Link className="btn secondary" to={paths.register} state={{ returnTo: pathname }}>Crear cuenta ciudadana</Link></div>}
      </section>}
    </main>
  )
}

export function CommunityPanel({ id, reportAuthor = false }: { id: string; reportAuthor?: boolean }) {
  const query = useApiQuery(id, (signal) => community.summary(id, signal))
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState<CommunitySummary>()
  if (query.state.status === 'loading') return <Empty>Cargando confirmaciones…</Empty>
  if (query.state.status === 'error') {
    if (query.state.error instanceof ApiError && query.state.error.status === 404) {
      return <><Empty>La información comunitaria todavía no está disponible.</Empty><Button variant="secondary" onClick={query.retry}>Actualizar</Button></>
    }
    return <><ErrorMessage error={errorText(query.state.error)} /><Button variant="secondary" onClick={query.retry}>Reintentar</Button></>
  }
  const value = confirmed && confirmed.revision >= query.state.data.revision ? confirmed : query.state.data
  const state = confirmationState(value, reportAuthor)
  const isAuthor = state === 'author'
  return <>
    <p><strong>{value.confirmations}</strong> {value.confirmations === 1 ? 'confirmación' : 'confirmaciones'}</p>
    <p>Prioridad comunitaria: <strong>{communityPriorityLabel(value.priority)}</strong></p>
    {isAuthor && <p>No puedes confirmar un incidente al que aportaste un reporte.</p>}
    {!value.isOpen && <p>Este incidente ya no admite confirmaciones.</p>}
    <Button variant="secondary" disabled={busy} onClick={() => { setConfirmed(undefined); setError(''); query.retry() }}>Actualizar confirmaciones</Button>
    <ErrorMessage error={error} />
    {state === 'confirmed' && <p className="account-success" role="status">Ya confirmaste este problema. Tu participación quedó registrada.</p>}
    {!reportAuthor && <Button disabled={busy || state !== 'available'} onClick={async () => {
      if (pending.current) return
      pending.current = true
      setBusy(true)
      setError('')
      try { setConfirmed(await community.confirm(id)) }
      catch (failure) {
        if (failure instanceof ApiError && [403, 404, 409].includes(failure.status)) {
          setError(failure.status === 404 ? 'El incidente todavía no está disponible. Actualiza e inténtalo de nuevo.' : failure.status === 409 ? 'El incidente se cerró o ya registraste tu confirmación. Actualiza para consultar su estado.' : 'No puedes confirmar tu propio reporte o tu cuenta no tiene permiso.'); setConfirmed(undefined); query.retry()
        } else setError(citizenError(failure, 'No pudimos guardar tu confirmación. Intenta nuevamente.'))
      }
      finally { pending.current = false; setBusy(false) }
    }}>
      {busy ? 'Guardando confirmación…' : state === 'author' ? 'Tu reporte' : state === 'closed' ? 'Incidente cerrado' : state === 'confirmed' ? 'Confirmado' : 'Sí, vi este problema'}
    </Button>}
  </>
}
