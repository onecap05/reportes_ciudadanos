import { useEffect, useState } from 'react'
import { FileText, Plus, Trash2, WifiOff } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useInstallPrompt, useNetworkHint } from '../../app/pwa'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty, ErrorMessage } from '../../components/ui'
import { PublicLayout } from '../../layouts/PublicLayout'
import { closeOfflineReports, offlineOwnerKey, offlineReportOwner, restoreSession, useAccount } from '../../services/connectedAccount'
import { listDrafts, removeDraft, watchDrafts, type DraftStatus, type ReportDraft } from '../../services/reportDrafts'
import { withDraftLock } from '../../services/syncReportDraft'
import { categories } from '../../types/civic'
import { ReportSections } from './CitizenReports'
import { ReportWizard } from './ReportWizard'

const statuses: Record<DraftStatus, { label: string; tone: string }> = {
  draft: { label: 'Guardado en este dispositivo', tone: 'gray' },
  pending: { label: 'Pendiente de envío', tone: 'orange' },
  sending: { label: 'Envío en proceso', tone: 'blue' },
  evidence: { label: 'Evidencias pendientes', tone: 'orange' },
  synced: { label: 'Sincronizado', tone: 'green' },
  attention: { label: 'Requiere atención', tone: 'red' },
}

export function ReportDrafts({ localOwner }: { localOwner?: string }) {
  const account = useAccount()
  const owner = localOwner ?? account?.id ?? ''
  const online = useNetworkHint()
  const install = useInstallPrompt()
  const [params] = useSearchParams()
  const sync = params.get('vista') === 'sincronizacion'
  const [version, setVersion] = useState(0)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState('')
  const query = useApiQuery(owner ? owner + '/' + version : '', () => listDrafts(owner))
  useEffect(() => watchDrafts((changed) => { if (changed === owner) setVersion((value) => value + 1) }), [owner])

  async function discard(draft: ReportDraft) {
    if (!window.confirm(sync
      ? '¿Eliminar la copia local? Podrías perder evidencias pendientes. Los cambios ya recibidos por el municipio se conservan.'
      : '¿Eliminar este borrador del dispositivo?')) return
    setRemoving(draft.id)
    setError('')
    try { await withDraftLock(owner, draft.id, () => removeDraft(owner, draft.id)) }
    catch { setError('No se pudo eliminar la copia local. Si hay un envío en curso, espera a que termine.') }
    finally { setRemoving('') }
  }

  const drafts = query.state.status === 'success' ? query.state.data.filter((draft) =>
    sync ? Boolean(draft.status && draft.status !== 'draft' && draft.status !== 'synced')
      : !draft.input && !draft.report && (!draft.status || draft.status === 'draft')) : []

  return <main className="page-shell citizen-reports">
    <header className="citizen-reports-header">
      <div>
        <h1>{sync ? 'Pendientes de sincronización' : 'Mis borradores'}</h1>
        <p>{sync ? 'Revisa los envíos y las evidencias que aún necesitan sincronizarse.'
          : 'Continúa tus reportes guardados que aún no has enviado'}</p>
      </div>
      <div className="button-row">
        {drafts.length > 0 && !sync && <Link className="btn primary" to={paths.report}><Plus size={17} aria-hidden="true" /> Crear reporte</Link>}
        {install && <Button variant="secondary" onClick={install}>Instalar UrbanGo</Button>}
      </div>
    </header>
    <ReportSections current={sync ? 'sync' : 'drafts'} />
    {!online && <p className="citizen-network-note" role="status"><WifiOff size={18} aria-hidden="true" />
      Estás sin conexión. Puedes seguir preparando tu reporte y enviarlo más tarde.
    </p>}
    <ErrorMessage error={error} />
    {query.state.status === 'loading' && <Empty>Cargando…</Empty>}
    {query.state.status === 'error' && <>
      <ErrorMessage error="No se pudo leer el almacenamiento local." />
      <Button onClick={query.retry}>Reintentar</Button>
    </>}
    {query.state.status === 'success' && (drafts.length ? <ul className="report-drafts-list">
      {drafts.map((draft) => {
        const status = statuses[draft.status] ?? statuses.draft
        const updated = new Date(draft.updatedAt)
        return <li key={draft.id} className="card report-draft-card">
          <Badge tone={status.tone}>{status.label}</Badge>
          <h2>{draft.title?.trim() || draft.description?.trim() || 'Reporte sin título'}</h2>
          <div className="citizen-report-meta">
            {draft.category && <span>{categories[draft.category]}</span>}
            {Number.isFinite(updated.getTime()) && <span>Última modificación <time dateTime={updated.toISOString()}>
              {updated.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}
            </time></span>}
            {sync && <span>{draft.files.length} evidencias</span>}
            {draft.report && <span>Folio {draft.report.folio}</span>}
          </div>
          <div className="button-row">
            <Link className="btn primary" to={{ pathname: paths.report, search: '?draft=' + encodeURIComponent(draft.id) }}
              state={{ from: sync ? paths.reportSync : paths.drafts }}>
              {sync ? draft.input ? 'Revisar envío' : 'Revisar y enviar' : 'Continuar reporte'}
            </Link>
            <Button variant="secondary" icon={Trash2} disabled={Boolean(removing)} onClick={() => void discard(draft)}>
              {sync ? 'Eliminar copia local' : 'Eliminar borrador'}
            </Button>
          </div>
        </li>
      })}
    </ul> : <div className="citizen-reports-empty">
      <FileText size={28} aria-hidden="true" />
      <h2>{sync ? 'No tienes operaciones pendientes' : 'Todavía no tienes borradores'}</h2>
      <p>{sync ? 'Aquí aparecerán los reportes y las evidencias que queden por sincronizar.'
        : 'Los reportes que guardes en este dispositivo aparecerán aquí.'}</p>
      {!sync && <Link className="btn primary" to={paths.report}><Plus size={17} aria-hidden="true" /> Crear reporte</Link>}
    </div>)}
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
  const reports = location.pathname === paths.reports || location.pathname.startsWith(paths.reports + '/')
  return <PublicLayout offline localReports={canOpen}>
    <div className="page-shell citizen-session-actions button-row">
      <Button variant="secondary" onClick={() => void restoreSession()}>Comprobar sesión y conexión</Button>
      {canOpen && <Button variant="secondary" onClick={() => { closeOfflineReports(); setOwner('') }}>Cerrar espacio local</Button>}
    </div>
    {canOpen && location.pathname === paths.report ? <ReportWizard localOwner={owner} />
      : canOpen && location.pathname === paths.drafts ? <ReportDrafts localOwner={owner} />
      : <main className="page-shell citizen-reports">
        <header className="citizen-reports-header"><div>
          <h1>{reports ? 'Mis reportes' : 'No se pudo comprobar tu sesión'}</h1>
          <p>Conéctate para {reports ? 'consultar tus reportes registrados' : 'acceder a los servicios de UrbanGo'}.</p>
        </div></header>
        {canOpen ? <ReportSections current={reports ? 'reports' : undefined} />
          : <p>Para abrir un espacio de borradores, primero inicia sesión con conexión en este dispositivo.</p>}
      </main>}
  </PublicLayout>
}
