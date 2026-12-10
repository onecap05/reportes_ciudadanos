import { useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { community, communityPriorityLabel, type CommunitySummary, type PublicCommunitySummaryState } from '../../services/community'
import { ApiError, staffPortals, useAccount } from '../../services/connectedAccount'
import { publicIncidents } from '../../services/incidents'
import { citizenError } from './citizenFeedback'
import { confirmationState, isCommunityIncidentPath } from './communityParticipation'
import { IncidentInformation } from './IncidentInformation'

export function IncidentDetail() {
  const { folio = '' } = useParams()
  const { state } = useLocation()
  const user = useAccount()
  const returnTo = (state as { returnToNotifications?: string } | null)?.returnToNotifications
  const notificationPaths = [paths.citizenNotes, paths.municipalNotes, paths.workerNotes]
  const backToInbox = !!user && typeof returnTo === 'string' && notificationPaths.includes(returnTo)
  const id = isCommunityIncidentPath(paths.incident(folio)) ? folio : ''
  const details = useApiQuery(id, (signal) => publicIncidents.details(id, signal))
  return (
    <main className="page-shell">
      <div className="button-row">
        {backToInbox && <Link className="btn secondary" to={returnTo!}>Volver a notificaciones</Link>}
        <Link className="btn secondary" to={paths.map}>Volver al mapa</Link>
      </div>
      {!id ? <Empty>El enlace no corresponde a un incidente válido. Regresa al mapa o solicita el enlace correcto.</Empty>
        : details.state.status === 'loading' ? <Empty>Cargando información del incidente…</Empty>
          : details.state.status === 'error' ? <><ErrorMessage error={errorText(details.state.error)} />
            <Button variant="secondary" onClick={details.retry}>Reintentar</Button></>
            : <>
              <h1>Detalle del incidente</h1>
              <IncidentInformation incident={details.state.data} showMap />
              <section className="card public-incident-community">
                <h2>Participación comunitaria</h2>
                <p>Si reconoces el problema, puedes confirmarlo una sola vez. Las fotografías se muestran únicamente si su autor autorizó publicarlas.</p>
                <CommunityPanel key={(user?.id ?? 'guest') + id} id={id} />
              </section>
            </>}
    </main>
  )
}

export function CommunityPanel({ id, reportAuthor = false, publicSummaryState, mapCard = false }: {
  id: string; reportAuthor?: boolean; publicSummaryState?: PublicCommunitySummaryState; mapCard?: boolean
}) {
  const user = useAccount()
  const citizen = !!user?.emailVerified && staffPortals(user).length === 0
  const query = useApiQuery(citizen ? id : '', (signal) => community.summary(id, signal))
  const publicQuery = useApiQuery(!citizen && !publicSummaryState ? id : '', (signal) => community.publicSummary(id, signal))
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState<CommunitySummary>()
  if (!citizen) {
    const summary = publicSummaryState ?? publicQuery.state
    const returnTo = paths.incident(id)
    return <div className="community-participation">
      {summary.status === 'loading' ? <Empty>Cargando confirmaciones…</Empty>
        : summary.status === 'error' ? <ErrorMessage error={errorText(summary.error)} />
          : summary.data ? <>
            <p className="community-confirmation-count"><strong>{summary.data.confirmations}</strong> {summary.data.confirmations === 1 ? 'confirmación' : 'confirmaciones'}</p>
            <p>Prioridad comunitaria: <strong>{communityPriorityLabel(summary.data.priority)}</strong></p>
          </> : <p>Las confirmaciones todavía no están disponibles para este incidente.</p>}
      {user ? <p>Para confirmar problemas, utiliza una cuenta ciudadana con correo verificado.</p>
        : <div className="button-row">
          <Link className="btn primary" to={paths.login} state={{ returnTo }}>Inicia sesión para confirmar</Link>
          <Link className="btn secondary" to={paths.register} state={{ returnTo }}>Crear cuenta ciudadana</Link>
        </div>}
    </div>
  }
  if (query.state.status === 'loading') return <><Empty>Cargando confirmaciones…</Empty><ErrorMessage error={error} /></>
  if (query.state.status === 'error') {
    if (query.state.error instanceof ApiError && query.state.error.status === 404) {
      return <><Empty>La información comunitaria todavía no está disponible.</Empty><Button variant="secondary" onClick={query.retry}>Actualizar</Button></>
    }
    return <><ErrorMessage error={errorText(query.state.error)} /><Button variant="secondary" onClick={query.retry}>Reintentar</Button></>
  }
  const value = confirmed && confirmed.revision >= query.state.data.revision ? confirmed : query.state.data
  const state = confirmationState(value, reportAuthor)
  return <div className="community-participation">
    <p className="community-confirmation-count"><strong>{value.confirmations}</strong> {value.confirmations === 1 ? 'confirmación' : 'confirmaciones'}</p>
    <p>Prioridad comunitaria: <strong>{communityPriorityLabel(value.priority)}</strong></p>
    {state === 'author' && <p>Este problema fue reportado por ti.</p>}
    {!value.isOpen && <p>Este incidente ya no admite confirmaciones.</p>}
    {state === 'confirmed' && <p className="account-success" role="status">Ya confirmaste este problema. Tu participación quedó registrada.</p>}
    <div className="button-row">
      <Button variant="secondary" disabled={busy} onClick={() => { setConfirmed(undefined); setError(''); query.retry() }}>Actualizar confirmaciones</Button>
      {!reportAuthor && <Button disabled={busy || state !== 'available'} onClick={async () => {
        if (pending.current) return
        pending.current = true
        setBusy(true)
        setError('')
        try { setConfirmed(await community.confirm(id)) }
        catch (failure) {
          if (failure instanceof ApiError && [403, 404, 409].includes(failure.status)) {
            setError(failure.status === 404 ? 'El incidente todavía no está disponible. Actualiza e inténtalo de nuevo.'
              : failure.status === 409 ? 'El incidente se cerró o ya registraste tu confirmación. Actualiza para consultar su estado.'
                : 'No puedes confirmar tu propio reporte o tu cuenta no tiene permiso.')
            setConfirmed(undefined)
            query.retry()
          } else setError(citizenError(failure, 'No pudimos guardar tu confirmación. Intenta nuevamente.'))
        } finally {
          pending.current = false
          setBusy(false)
        }
      }}>
        {busy ? 'Guardando confirmación…' : state === 'author' ? 'Tu reporte' : state === 'closed' ? 'Incidente cerrado'
          : state === 'confirmed' ? 'Confirmado' : mapCard ? 'Confirmar que existe' : 'Yo también tengo este problema'}
      </Button>}
    </div>
    <ErrorMessage error={error} />
  </div>
}
