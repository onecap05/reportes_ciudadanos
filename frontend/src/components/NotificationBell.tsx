import { Bell } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useUnreadNotifications } from '../services/notificationUnread'
import './notificationBell.css'

export function NotificationBell({ to, municipalityId, label = 'Notificaciones' }: {
  to: string; municipalityId?: string; label?: string
}) {
  const unread = useUnreadNotifications(municipalityId)
  const description = unread === true ? `${label}: tienes avisos sin leer` : label
  return <Link className="notification-btn" to={to} aria-label={description} title={description}>
    <Bell size={19} aria-hidden="true" />
    {unread === true && <span className="notification-unread-dot" aria-hidden="true" />}
  </Link>
}
