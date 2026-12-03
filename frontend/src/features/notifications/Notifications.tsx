import { useState } from 'react'
import { Bell } from 'lucide-react'
import { useMunicipalScope } from '../../app/access'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { authed, useAccount, type Notice } from '../../services/connectedAccount'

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
  const [error, setError] = useState('')
  const inbox = useApiQuery(`${account?.id}/${unread}/${offset}`, (signal) =>
    authed<Notice[]>(`/notifications/inbox?limit=${pageSize}&offset=${offset}&unreadOnly=${unread}`, 'GET', undefined, signal))
  const preferences = useApiQuery(account?.id ?? '', (signal) =>
    authed<Preferences>('/notifications/preferences', 'GET', undefined, signal))
  const page = inbox.state.status === 'success' ? inbox.state.data : []
  const notices = municipalityId ? page.filter((notice) => notice.municipalityId === municipalityId) : page
  const unreadIds = notices.filter((notice) => !notice.readAt).map((notice) => notice.id)

  async function change(action: () => Promise<unknown>, refresh: () => void) {
    setBusy(true)
    setError('')
    try { await action(); refresh() } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }

  return <main className={municipal ? 'admin-content' : 'page-shell'}>
    <div className="section-row"><div><h1>Notificaciones</h1><p>Avisos de tu cuenta</p></div>
      <Button variant="secondary" disabled={busy || !unreadIds.length}
        onClick={() => void change(() => authed('/notifications/inbox/read', 'POST', { ids: unreadIds }), inbox.retry)}>
        Marcar visibles como leídas
      </Button>
    </div>
    <section className="card profile-form">
      <h2>Preferencias</h2>
      {preferences.state.status === 'loading' && <Empty>Cargando preferencias…</Empty>}
      {preferences.state.status === 'error' && <>
        <ErrorMessage error={errorText(preferences.state.error)} />
        <Button variant="secondary" onClick={preferences.retry}>Reintentar preferencias</Button>
      </>}
      {preferences.state.status === 'success' && <label className="check">
        <input type="checkbox" checked={preferences.state.data.statusUpdates} disabled={busy} onChange={(event) => {
          const statusUpdates = event.target.checked
          void change(() => authed('/notifications/preferences', 'PUT', { statusUpdates }), preferences.retry)
        }} /> Recibir avisos opcionales de estado
      </label>}
    </section>
    <ErrorMessage error={error} />
    <div className="notification-tabs">
      {[false, true].map((value) => <button key={String(value)} type="button" className={unread === value ? 'active' : ''}
        aria-pressed={unread === value} onClick={() => { setUnread(value); setOffset(0) }}>
        {value ? 'Sin leer' : 'Todas'}
      </button>)}
    </div>
    {inbox.state.status === 'loading' && <Empty>Cargando notificaciones…</Empty>}
    {inbox.state.status === 'error' && <>
      <ErrorMessage error={errorText(inbox.state.error)} />
      <Button variant="secondary" onClick={inbox.retry}>Reintentar bandeja</Button>
    </>}
    {inbox.state.status === 'success' && <>
      {!notices.length && <Empty>{municipalityId && page.length ? 'Esta página no contiene avisos del municipio seleccionado.' : 'No hay notificaciones en esta consulta.'}</Empty>}
      <section className="card notification-list">
        {notices.map((notice) => <article className={notice.readAt ? '' : 'unread'} key={notice.id}>
          <span className="blue"><Bell /></span>
          <div><h3>{notice.title}</h3><p>{notice.message}</p>
            <small>{new Date(notice.createdAt).toLocaleString('es-MX')} · {notice.readAt ? 'Leída' : 'Sin leer'}</small></div>
          {!notice.readAt && <Button variant="secondary" disabled={busy}
            onClick={() => void change(() => authed(`/notifications/inbox/${notice.id}/read`, 'PUT'), inbox.retry)}>
            Marcar como leída
          </Button>}
        </article>)}
      </section>
      <div className="button-row">
        {offset > 0 && <Button variant="secondary" onClick={() => setOffset((value) => value - pageSize)}>Anterior</Button>}
        {page.length === pageSize && offset + pageSize <= 100000 &&
          <Button variant="secondary" onClick={() => setOffset((value) => value + pageSize)}>Siguiente</Button>}
      </div>
    </>}
  </main>
}
