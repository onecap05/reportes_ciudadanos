import { useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { community, communityPriorityLabel, type PublicCommunitySummaryState } from '../../services/community'
import { ApiError, useAccount } from '../../services/connectedAccount'
import { publicIncidents } from '../../services/incidents'
import { citizenError } from './citizenFeedback'
import { IncidentInformation } from './IncidentInformation'

export function IncidentDetail() {
  const { folio = '' } = useParams()
  const { pathname, state } = useLocation()
  const user = useAccount()
  const returnTo = (state as { returnToNotifications?: string } | null)?.returnToNotifications
  const notificationPaths = [paths.citizenNotes, paths.municipalNotes, paths.workerNotes]
  const backToInbox = !!user && typeof returnTo === 'string' && notificationPaths.includes(returnTo)
  const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(folio) ? folio : ''
  const details = useApiQuery(id, (signal) => publicIncidents.details(id, signal))
  return (
    <main className="page-shell">
      <div className="button-row">
        {backToInbox && <Link className="btn secondary" to={returnTo!}>Volver a notificaciones</Link>}
        <Link className="btn secondary" to={paths.map}>Volver al mapa</Link>
      </div>
      {!id ? <Empty>Este incidente no está disponible para consulta pública.</Empty>
        : details.state.status === 'loading' ? <Empty>Cargando información del incidente…</Empty>
          : details.state.status === 'error' ? <><ErrorMessage error={errorText(details.state.error)} />
            <Button variant="secondary" onClick={details.retry}>Reintentar</Button></>
            : <>
              <h1>Detalle del incidente</h1>
              <IncidentInformation incident={details.state.data} showMap />
              <section className="card public-incident-community">
                <h2>Participación comunitaria</h2>
                <CommunityPanel key={(user?.id ?? 'guest') + id} id={id} returnTo={pathname} />
              </section>
            </>}
    </main>
  )
}

export function CommunityPanel({ id, reportAuthor = false, returnTo, publicSummaryState }: {
  id: string; reportAuthor?: boolean; returnTo?: string; publicSummaryState?: PublicCommunitySummaryState
}) {
  const user = useAccount()
  const query = useApiQuery(user ? id : '', (signal) => community.summary(id, signal))
  const publicQuery = useApiQuery(!user && !publicSummaryState ? id : '', (signal) => community.publicSummary(id, signal))
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  if (!user) {
    const summary = publicSummaryState ?? publicQuery.state
    return <div className="community-participation">
    {summary.status === 'loading' ? <Empty>Cargando confirmaciones…</Empty>
      : summary.status === 'error' ? <ErrorMessage error={errorText(summary.error)} />
        : summary.data ? <>
          <p className="community-confirmation-count"><strong>{summary.data.confirmations}</strong> {summary.data.confirmations === 1 ? 'confirmación' : 'confirmaciones'}</p>
          <p>Prioridad comunitaria: <strong>{communityPriorityLabel(summary.data.priority)}</strong></p>
        </> : <p>Las confirmaciones todavía no están disponibles para este incidente.</p>}
    <Link className="btn primary" to={paths.login} state={{ returnTo: returnTo ?? paths.incident(id) }}>
      Inicia sesión para confirmar
    </Link>
  </div>
  }
  if (query.state.status === 'loading') return <Empty>Cargando confirmaciones…</Empty>
  if (query.state.status === 'error') {
    if (query.state.error instanceof ApiError && query.state.error.status === 404) {
      return <><Empty>La información comunitaria todavía no está disponible.</Empty><Button variant="secondary" onClick={query.retry}>Actualizar</Button></>
    }
    return <><ErrorMessage error={errorText(query.state.error)} /><Button variant="secondary" onClick={query.retry}>Reintentar</Button></>
  }
  const value = query.state.data
  const isAuthor = reportAuthor || value.isAuthor
  return <>
    <div className="community-participation">
      <p className="community-confirmation-count"><strong>{value.confirmations}</strong> {value.confirmations === 1 ? 'confirmación' : 'confirmaciones'}</p>
      <p>Prioridad comunitaria: <strong>{communityPriorityLabel(value.priority)}</strong></p>
      {isAuthor && <p role="status">Este problema fue reportado por ti.</p>}
      {!value.isOpen && <p role="status">Este incidente ya no admite confirmaciones.</p>}
      <div className="button-row">
        <Button variant="secondary" disabled={busy} onClick={query.retry}>Actualizar confirmaciones</Button>
        <ErrorMessage error={error} />
        {confirmed && <p className="account-success" role="status">Confirmación registrada.</p>}
        <Button disabled={busy || value.confirmedByMe || isAuthor || !value.isOpen} onClick={async () => {
          if (pending.current) return
          pending.current = true
          setBusy(true)
          setError('')
          try {
            await community.confirm(id)
            setConfirmed(true)
          } catch (failure) {
            setError(citizenError(failure, 'No pudimos guardar tu confirmación. Intenta nuevamente.'))
          } finally {
            query.retry()
            pending.current = false
            setBusy(false)
          }
        }}>
          {busy ? 'Guardando confirmación…' : isAuthor ? 'Este problema fue reportado por ti'
            : !value.isOpen ? 'Este incidente ya no admite confirmaciones'
              : value.confirmedByMe ? 'Ya confirmaste este problema' : 'Yo también tengo este problema'}
        </Button>
      </div>
    </div>
  </>
}
