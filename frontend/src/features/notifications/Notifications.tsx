import { useState } from 'react'
import { Bell, ChevronRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useCivic, useNotices } from '../../app/context'
import { paths } from '../../app/routes'
import { Empty, ErrorMessage, errorText } from '../../components/ui'
import { demo } from '../../services/demo/store'
import { formatDate, type Notice } from '../../types/civic'

export function Notifications() {
  const { session } = useCivic()
  const notices = useNotices()
  const navigate = useNavigate()
  const [filter, setFilter] = useState('Todas')
  const [error, setError] = useState('')
  const role = session?.role
  const id = session?.id ?? ''
  const unread = notices.filter((item) => !item.readBy.includes(id))
  const filtered =
    filter === 'No leídas'
      ? unread
      : filter === 'Mis reportes'
        ? notices.filter((item) => item.folio)
        : notices
  const tabs =
    role === 'citizen'
      ? ['Todas', 'No leídas', 'Mis reportes']
      : ['Todas', 'No leídas']
  function read(ids: string[]) {
    setError('')
    try {
      demo.markRead(id, ids)
      return true
    } catch (failure) {
      setError(errorText(failure))
      return false
    }
  }
  function open(item: Notice) {
    if (!read([item.id])) return
    if (item.orderId && role === 'worker') navigate(paths.job(item.orderId))
    else if (item.orderId && role === 'municipal')
      navigate(paths.order(item.orderId))
    else if (item.folio)
      navigate(
        role === 'municipal'
          ? paths.review(item.folio)
          : paths.incident(item.folio),
      )
  }
  return (
    <main
      className={
        role === 'municipal'
          ? 'admin-content notifications-page'
          : role === 'worker'
            ? 'notifications-page'
            : 'page-shell notifications-page'
      }
    >
      <div className="section-row">
        <div>
          <h1>Notificaciones</h1>
          <p>Mantente al día con la actividad de tu portal.</p>
        </div>
        {!!unread.length && (
          <button onClick={() => read(unread.map((item) => item.id))}>
            Marcar todas como leídas
          </button>
        )}
      </div>
      <div className="notification-tabs">
        {tabs.map((tab) => (
          <button
            className={filter === tab ? 'active' : ''}
            aria-pressed={filter === tab}
            key={tab}
            onClick={() => setFilter(tab)}
          >
            {tab}
            {tab === 'No leídas' && <span>{unread.length}</span>}
          </button>
        ))}
      </div>
      <ErrorMessage error={error} />
      {filtered.length ? (
        <section className="card notification-list">
          {filtered.map((item) => (
            <article
              className={item.readBy.includes(id) ? '' : 'unread'}
              key={item.id}
            >
              <button onClick={() => open(item)}>
                <span className="blue">
                  <Bell />
                </span>
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.message}</p>
                  <small>{formatDate(item.at)}</small>
                </div>
                <ChevronRight />
              </button>
            </article>
          ))}
        </section>
      ) : (
        <Empty>No hay notificaciones en esta vista.</Empty>
      )}
    </main>
  )
}
