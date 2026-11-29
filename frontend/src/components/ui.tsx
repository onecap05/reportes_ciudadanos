import {
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { Construction, Moon, Sun, X, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useCivic } from '../app/context'
import {
  municipalities,
  type Municipality,
  type Priority,
} from '../types/civic'

const tones: Record<string, string> = {
  Pendiente: 'gray',
  'En revisión': 'violet',
  Asignado: 'blue',
  'En proceso': 'orange',
  Resuelto: 'green',
  Rechazado: 'red',
  Duplicado: 'gray',
  Crítico: 'red',
  Asignada: 'blue',
  'En camino': 'violet',
  'Por validar': 'orange',
  Finalizada: 'green',
}
export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link className="logo" to={to}>
      <span>
        <Construction size={22} />
      </span>
      <b>UrbanGo</b>
    </Link>
  )
}
export function Badge({
  children,
  tone,
}: {
  children: ReactNode
  tone?: string
}) {
  return (
    <span className={`badge ${tone || tones[String(children)] || 'gray'}`}>
      <i />
      {children}
    </span>
  )
}
export function PriorityBadge({ value }: { value: Priority }) {
  return (
    <Badge
      tone={value === 'Alta' ? 'red' : value === 'Media' ? 'orange' : 'gray'}
    >
      {value}
    </Badge>
  )
}
export function Button({
  children,
  variant = 'primary',
  icon: Icon,
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: string
  icon?: LucideIcon
}) {
  return (
    <button {...props} type={type} className={`btn ${variant} ${className}`}>
      {Icon && <Icon size={17} />}
      <span>{children}</span>
    </button>
  )
}
export function ThemeButton() {
  const { dark, toggleTheme } = useCivic()
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={dark ? 'Activar modo claro' : 'Activar modo oscuro'}
      onClick={toggleTheme}
    >
      {dark ? <Sun size={19} /> : <Moon size={19} />}
    </button>
  )
}
export function MunicipalitySelect({
  value,
  onChange,
  all = false,
}: {
  value: Municipality | ''
  onChange: (value: Municipality | '') => void
  all?: boolean
}) {
  return (
    <select
      aria-label="Municipio"
      value={value}
      onChange={(event) => onChange(event.target.value as Municipality | '')}
    >
      {all && <option value="">Todos los municipios</option>}
      {(Object.keys(municipalities) as Municipality[]).map((name) => (
        <option key={name}>{name}</option>
      ))}
    </select>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="empty-state" role="status">
      {children}
    </p>
  )
}
export function ErrorMessage({ error }: { error: string }) {
  return error ? (
    <p className="form-error" role="alert">
      {error}
    </p>
  ) : null
}
export function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'No se pudo completar la acción.'
}
export function Modal({
  title,
  children,
  onClose,
  drawer = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  drawer?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={drawer ? 'incident-drawer civic-dialog' : 'civic-dialog card'}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          const rect = event.currentTarget.getBoundingClientRect()
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          )
            onClose()
        }
      }}
    >
      <header className="dialog-header">
        <h2>{title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar">
          <X size={19} />
        </button>
      </header>
      {children}
    </dialog>
  )
}
