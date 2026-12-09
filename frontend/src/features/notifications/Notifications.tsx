import { useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { notifyInboxChanged } from '../../services/notificationUnread'
import { paths } from '../../app/routes'
import './noticeDetail.css'
import { useMunicipalScope } from '../../app/access'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { authed, useAccount, type Notice } from '../../services/connectedAccount'
import { workerIncidents, type WorkOrder } from '../../services/incidents'
import { citizenError } from '../incidents/citizenFeedback'

const pageSize = 50
type Preferences = { statusUpdates: boolean }

export function MunicipalNotifications() {
  const { id } = useMunicipalScope()
  return <Notifications key={id} municipalityId={id} municipal />
}

export function WorkerNotifications() {
  const { id } = useMunicipalScope()
  return <Notifications key={id} municipalityId={id} />
}

export function Notifications({ municipalityId, municipal = false }: { municipalityId?: string; municipal?: boolean } = {}) {
  const account = useAccount()
  const [unread, setUnread] = useState(false)
  const [offset, setOffset] = useState(0)
  const [busy, setBusy] = useState(false)
  const mutation = useRef(false)
  const [feedback, setFeedback] = useState<{ area: 'preferences' | 'inbox'; text: string; error?: boolean }>()
  const [pendingArea, setPendingArea] = useState<'preferences' | 'inbox'>()
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const inbox = useApiQuery(`${account?.id}/${municipalityId ?? "all"}/${unread}/${offset}`, (signal) =>
    authed<Notice[]>(`/notifications/inbox?limit=${pageSize}&offset=${offset}&unreadOnly=${unread}${municipalityId ? `&municipalityId=${encodeURIComponent(municipalityId)}` : ""}`, 'GET', undefined, signal))
  const preferences = useApiQuery(account?.id ?? '', (signal) =>
    authed<Preferences>('/notifications/preferences', 'GET', undefined, signal))
  const page = inbox.state.status === 'success' ? inbox.state.data : []
  const notices = page
  const unreadIds = notices.filter((notice) => !notice.readAt).map((notice) => notice.id)
  const citizen = !municipalityId

  function refreshRead() {
    inbox.retry()
    notifyInboxChanged()
  }

  async function change(action: () => Promise<unknown>, refresh: () => void, area: 'preferences' | 'inbox', success: string) {
    if (mutation.current) return
    mutation.current = true
    setBusy(true)
    setPendingArea(area)
    setError('')
    setFeedback(undefined)
    try {
      await action()
      if (citizen) setFeedback({ area, text: success })
      refresh()
    } catch (failure) {
      if (citizen) setFeedback({ area, text: citizenError(failure, 'No pudimos guardar el cambio. Intenta nuevamente.'), error: true })
      else setError(errorText(failure))
    } finally { mutation.current = false; setBusy(false); setPendingArea(undefined) }
  }
  function status(area: 'preferences' | 'inbox') {
    if (citizen && pendingArea === area) return <p role="status">
      {area === 'preferences' ? 'Guardando preferencias…' : 'Actualizando notificaciones…'}
    </p>
    if (feedback?.area !== area) return null
    return feedback.error ? <ErrorMessage error={feedback.text} /> : <p className="account-success" role="status">{feedback.text}</p>
  }

  return <main className={municipal ? 'admin-content' : citizen ? 'page-shell citizen-notifications' : 'page-shell'}>
    <div className="section-row"><div><h1>Notificaciones</h1><p>Avisos de tu cuenta</p></div>
      <Button variant="secondary" disabled={busy || !unreadIds.length}
        onClick={() => void change(() => authed('/notifications/inbox/read', 'POST', { ids: unreadIds }), refreshRead,
          'inbox', 'Notificaciones visibles marcadas como leídas.')}>
        Marcar visibles como leídas
      </Button>
    </div>
    <section className="card profile-form">
      <h2>Preferencias</h2>
      {preferences.state.status === 'loading' && <Empty>Cargando preferencias…</Empty>}
      {preferences.state.status === 'error' && <>
        <ErrorMessage error={citizen ? citizenError(preferences.state.error, 'No pudimos cargar tus preferencias.')
          : errorText(preferences.state.error)} />
        <Button variant="secondary" onClick={preferences.retry}>Reintentar preferencias</Button>
      </>}
      {preferences.state.status === 'success' && <label className="check">
        <input type="checkbox" checked={preferences.state.data.statusUpdates} disabled={busy} onChange={(event) => {
          const statusUpdates = event.target.checked
          void change(() => authed('/notifications/preferences', 'PUT', { statusUpdates }), preferences.retry,
            'preferences', 'Preferencias guardadas.')
        }} /> Recibir avisos opcionales de estado
      </label>}
      {status('preferences')}
    </section>
    <ErrorMessage error={error} />
    {status('inbox')}
    <div className="notification-tabs">
      {[false, true].map((value) => <button key={String(value)} type="button" className={unread === value ? 'active' : ''}
        aria-pressed={unread === value} onClick={() => { setUnread(value); setOffset(0); setSelected(null) }}>
        {value ? 'Sin leer' : 'Todas'}
      </button>)}
    </div>
    {selected && <NoticeDetail key={`${account?.id}/${selected}`} id={selected} municipalityId={municipalityId}
      onClose={() => setSelected(null)} onRead={refreshRead} />}
    {inbox.state.status === 'loading' && <Empty>Cargando notificaciones…</Empty>}
    {inbox.state.status === 'error' && <>
      <ErrorMessage error={citizen ? citizenError(inbox.state.error, 'No pudimos cargar tus notificaciones.')
        : errorText(inbox.state.error)} />
      <Button variant="secondary" onClick={inbox.retry}>Reintentar bandeja</Button>
    </>}
    {inbox.state.status === 'success' && <>
      {!notices.length && <Empty>{citizen
        ? unread ? 'No tienes notificaciones sin leer.' : 'Aún no tienes notificaciones.'
        : 'No hay notificaciones en esta consulta.'}</Empty>}
      <section className="card notification-list">
        {notices.map((notice) => <article className={notice.readAt ? 'notice-row' : 'notice-row unread'} key={notice.id}>
          <span className="blue"><Bell /></span>
          <div><h3>{notice.title}</h3><p>{notice.message}</p>
            <small>{new Date(notice.createdAt).toLocaleString('es-MX')} · {notice.readAt ? 'Leída' : 'Sin leer'}</small></div>
          <div className="notice-actions">
            <Button variant="secondary" onClick={() => setSelected(notice.id)} aria-expanded={selected === notice.id}>Ver detalle</Button>
            {!notice.readAt && <Button variant="secondary" disabled={busy}
              onClick={() => void change(() => authed(`/notifications/inbox/${notice.id}/read`, 'PUT'), refreshRead,
                'inbox', 'Notificación marcada como leída.')}>
              Marcar como leída
            </Button>}
          </div>
        </article>)}
      </section>
      <div className="button-row">
        {offset > 0 && <Button variant="secondary" onClick={() => { setSelected(null); setOffset((value) => value - pageSize) }}>Anterior</Button>}
        {page.length === pageSize && offset + pageSize <= 100000 &&
          <Button variant="secondary" onClick={() => { setSelected(null); setOffset((value) => value + pageSize) }}>Siguiente</Button>}
      </div>
    </>}
  </main>
}

function NoticeDetail({ id, municipalityId, onClose, onRead }: {
  id: string; municipalityId?: string; onClose: () => void; onRead: () => void
}) {
  const { pathname } = useLocation()
  const query = useApiQuery(id, (signal) => authed<Notice>(`/notifications/inbox/${encodeURIComponent(id)}`, 'GET', undefined, signal))
  const [busy, setBusy] = useState(false)
  const mutation = useRef(false)
  const [error, setError] = useState('')
  const [marked, setMarked] = useState(false)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => { panel.current?.focus() }, [])
  const notice = query.state.status === 'success' ? query.state.data : null
  const visible = notice && (!municipalityId || notice.municipalityId === municipalityId)
  async function mark() {
    if (mutation.current) return
    mutation.current = true
    setBusy(true); setError('')
    try {
      await authed(`/notifications/inbox/${encodeURIComponent(id)}/read`, 'PUT')
      setMarked(true)
      query.retry(); onRead()
    } catch (failure) { setError(municipalityId ? errorText(failure) : citizenError(failure, 'No pudimos marcar el aviso como leído.')) }
    finally { mutation.current = false; setBusy(false) }
  }
  return <section className="card notice-detail" aria-label="Detalle de notificación" tabIndex={-1} ref={panel}>
    <div className="section-row"><h2>Detalle de notificación</h2><Button variant="secondary" onClick={onClose}>Cerrar detalle</Button></div>
    {query.state.status === 'loading' && <Empty>Cargando detalle…</Empty>}
    {query.state.status === 'error' && <><ErrorMessage error={errorText(query.state.error)} /><Button variant="secondary" onClick={query.retry}>Reintentar</Button></>}
    {notice && !visible && <Empty>El aviso no pertenece al municipio seleccionado.</Empty>}
    {visible && notice && <>
      <h3>{notice.title}</h3><p>{notice.message}</p>
      <p className="notice-detail-meta">{new Date(notice.createdAt).toLocaleString('es-MX')} · {notice.readAt ? 'Leída' : 'Sin leer'}</p>
      <ErrorMessage error={error} />
      {!municipalityId && marked && <p className="account-success" role="status">Notificación marcada como leída.</p>}
      <div className="notice-actions">
        {pathname.startsWith(paths.worker) && municipalityId ? <WorkerNoticeLink municipality={municipalityId} incident={notice.incidentId} /> : <Link className="btn secondary" to={pathname.startsWith(paths.municipal) ? paths.review(notice.incidentId) : paths.incident(notice.incidentId)} state={{ returnToNotifications: pathname }}>Ver incidente</Link>}
        {!notice.readAt && <Button disabled={busy} onClick={() => void mark()}>{!municipalityId && busy ? 'Marcando como leída…' : 'Marcar como leída'}</Button>}
      </div>
    </>}
  </section>
}

function WorkerNoticeLink({ municipality, incident }: { municipality: string; incident: string }) {
  const query = useApiQuery(`${municipality}/${incident}`, async signal => {
    for (const history of [false, true]) {
      let offset: number | null = 0
      while (offset !== null) {
        const page: { items: WorkOrder[]; nextOffset: number | null } = await workerIncidents.list(municipality, history, offset, signal, undefined, 100)
        const order = page.items.find(item => item.incidentId === incident)
        if (order) return { order, history }
        offset = page.nextOffset
      }
    }
    return null
  })
  if (query.state.status === 'loading') return <p role="status">Buscando tu orden…</p>
  if (query.state.status === 'error') return <><p>No se pudo consultar la orden.</p><Button variant="secondary" onClick={query.retry}>Reintentar</Button><Link to={paths.worker}>Mis trabajos</Link></>
  const match = query.state.data
  return match ? <Link className="btn primary" to={paths.job(match.order.id)} state={{ fromHistory: match.history, fromNotice: true }}>Abrir trabajo</Link> : <><p>Ya no tienes una orden disponible para este aviso.</p><Link to={paths.worker}>Mis trabajos</Link></>
}
