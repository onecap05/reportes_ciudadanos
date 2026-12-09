import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useInstallPrompt, useNetworkHint } from '../../app/pwa'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty, ErrorMessage, ThemeButton } from '../../components/ui'
import { closeOfflineReports, offlineOwnerKey, offlineReportOwner, restoreSession, useAccount } from '../../services/connectedAccount'
import { listDrafts, removeDraft, watchDrafts, type DraftStatus, type ReportDraft } from '../../services/reportDrafts'
import { withDraftLock } from '../../services/syncReportDraft'
import { categories } from '../../types/civic'
import { ReportWizard } from './ReportWizard'

const statuses: Record<DraftStatus, string> = {
  draft: 'Borrador',
  pending: 'Pendiente de envío',
  sending: 'Enviando o confirmando el resultado',
  evidence: 'Reporte creado con evidencias pendientes',
  synced: 'Sincronizado',
  attention: 'Requiere atención',
}

export function ReportDrafts({ localOwner }: { localOwner?: string }) {
  const account = useAccount()
  const owner = localOwner ?? account?.id ?? ''
  const online = useNetworkHint()
  const install = useInstallPrompt()
  const [version, setVersion] = useState(0)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState('')
  const query = useApiQuery(owner ? owner + '/' + version : '', () => listDrafts(owner))
  useEffect(() => watchDrafts((changed) => { if (changed === owner) setVersion((value) => value + 1) }), [owner])

  async function discard(draft: ReportDraft) {
    if (!window.confirm(draft.input && draft.status !== 'synced'
      ? '¿Eliminar la copia local? Podrías perder evidencias pendientes. Los cambios ya recibidos por el municipio se conservan.'
      : '¿Eliminar este borrador del dispositivo?')) return
    setRemoving(draft.id)
    setError('')
    try { await withDraftLock(owner, draft.id, () => removeDraft(owner, draft.id)) }
    catch { setError('No se pudo eliminar el borrador. Si hay un envío en curso, espera a que termine.') }
    finally { setRemoving('') }
  }

  return <main className="page-shell citizen-reports-page">
    <header className="citizen-reports-header">
      <div><h1>Borradores y reportes pendientes</h1>
        <p>Se guardan en este dispositivo para esta cuenta. Un borrador se recibe en el municipio cuando Incident confirma su folio.</p></div>
      <div className="button-row">
        <Link className="btn primary" to={paths.report}>Crear reporte</Link>
        {!localOwner && <Link className="btn secondary" to={paths.reports}>Mis reportes</Link>}
        {install && <Button variant="secondary" onClick={install}>Instalar UrbanGo</Button>}
      </div>
    </header>
    <p role="status">{!online ? 'Estás sin conexión. Puedes seguir preparando tu reporte y enviarlo más tarde.'
      : localOwner ? 'La red está disponible. Comprueba tu sesión para poder enviar.' : 'La conexión con UrbanGo se comprueba al enviar.'}</p>
    <ErrorMessage error={error} />
    {query.state.status === 'loading' && <Empty>Cargando borradores…</Empty>}
    {query.state.status === 'error' && <>
      <ErrorMessage error="No se pudo leer el almacenamiento local." />
      <Button onClick={query.retry}>Reintentar</Button>
    </>}
    {query.state.status === 'success' && (query.state.data.length === 0 ? <Empty>Todavía no tienes borradores en este dispositivo.</Empty>
      : <ul className="report-drafts-list">{query.state.data.map((draft) => <li key={draft.id} className="report-review-card">
        <Badge tone={draft.status === 'attention' ? 'red' : 'violet'}>{statuses[draft.status]}</Badge>
        <h2>{draft.title.trim() || 'Reporte sin título'}</h2>
        <p><time dateTime={new Date(draft.updatedAt).toISOString()}>{new Date(draft.updatedAt).toLocaleString('es-MX')}</time>
          {' · '}{draft.category ? categories[draft.category] : 'Sin categoría'}{' · '}{draft.files.length} evidencias</p>
        {draft.report && <p>Folio <strong>{draft.report.folio}</strong></p>}
        {draft.problem && <p>{draft.problem}</p>}
        <div className="button-row">
          {draft.status === 'synced' && draft.report
            ? !localOwner && <Link className="btn secondary" to={paths.citizenReport(draft.report.id)}>Ver reporte</Link>
            : <Link className="btn secondary" to={paths.report + '?draft=' + encodeURIComponent(draft.id)}>
              {draft.input ? 'Ver envío y reintentos' : draft.status === 'pending' ? 'Revisar y enviar' : 'Continuar editando'}
            </Link>}
          <Button variant="secondary" disabled={Boolean(removing)} onClick={() => void discard(draft)}>Eliminar copia local</Button>
        </div>
      </li>)}</ul>)}
  </main>
}

export function OfflineCitizenSpace() {
  const location = useLocation()
  const [owner, setOwner] = useState(offlineReportOwner)
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key === offlineOwnerKey || event.key === null) setOwner(offlineReportOwner())
    }
    window.addEventListener('storage', update)
    return () => window.removeEventListener('storage', update)
  }, [])
  // A change in account from a different tab requires authenticating again.
  const originalOwner = useState(owner)[0]
  const canOpen = Boolean(owner && owner === originalOwner)
  return <>
    <div className="page-shell button-row">
      <ThemeButton />
      <Button variant="secondary" onClick={() => void restoreSession()}>Comprobar sesión y conexión</Button>
      {canOpen && <Button variant="secondary" onClick={() => { closeOfflineReports(); setOwner('') }}>Cerrar espacio local</Button>}
    </div>
    {canOpen && location.pathname === paths.report ? <ReportWizard localOwner={owner} />
      : canOpen && location.pathname === paths.drafts ? <ReportDrafts localOwner={owner} />
      : <main className="page-shell">
        <h1>No se pudo comprobar tu sesión</h1>
        <p>Conéctate para acceder a los servicios de UrbanGo.</p>
        {canOpen ? <Link className="btn secondary" to={paths.drafts}>Abrir borradores de este dispositivo</Link>
          : <p>Para abrir un espacio de borradores, primero inicia sesión con conexión en este dispositivo.</p>}
      </main>}
  </>
}
