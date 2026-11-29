export type Role = 'public' | 'citizen' | 'municipal' | 'worker'
export type PortalRole = Exclude<Role, 'public'>
export type Coordinates = [longitude: number, latitude: number]
export type Municipality = 'Xalapa' | 'Coatepec'

export const municipalities: Record<Municipality, Coordinates> = {
  Xalapa: [-96.902, 19.532],
  Coatepec: [-96.961, 19.452],
}

export const statuses = [
  'Pendiente',
  'En revisión',
  'Asignado',
  'En proceso',
  'Resuelto',
  'Rechazado',
  'Duplicado',
] as const
export type Status = (typeof statuses)[number]
export type Priority = 'Alta' | 'Media' | 'Baja'
export const categories = {
  pothole: 'Bache',
  'street-lighting': 'Alumbrado',
  'water-leak': 'Fuga de agua',
  'power-outage': 'Energía eléctrica',
  waste: 'Residuos',
  other: 'Otros',
}
export type Category = keyof typeof categories
export type Photo = { name: string; url: string; bytes: number }
export type HistoryEntry = { status: Status; at: string; note: string }
export type ReportInput = {
  title: string
  description: string
  category: Category
  municipality: Municipality
  location: string
  coordinates: Coordinates
  photos: Photo[]
}
export type Incident = ReportInput & {
  folio: string
  date: string
  status: Status
  confirms: number
  priority: Priority
  owner?: string
  confirmedBy: string[]
  history: HistoryEntry[]
  duplicateOf?: string
}
export type Suggestion = {
  code: string
  name: string
  score: number
  matchedTerms: string[]
}
export type Profile = {
  name: string
  surname: string
  email: string
  municipality: Municipality
  photo?: Photo
  updates: boolean
}
export type Crew = {
  id: string
  name: string
  municipality: Municipality
  available: boolean
}
export type Worker = {
  id: string
  name: string
  email: string
  crewId: string
  leader: boolean
}
export const orderStatuses = [
  'Asignada',
  'En camino',
  'En proceso',
  'Por validar',
  'Finalizada',
] as const
export type OrderStatus = (typeof orderStatuses)[number]
export type Order = {
  id: string
  folio: string
  crewId: string
  status: OrderStatus
  scheduled: string
  instructions: string
  notes: string
  photos: Photo[]
}
export type Notice = {
  id: string
  role: PortalRole
  recipient?: string
  title: string
  message: string
  at: string
  folio?: string
  orderId?: string
  readBy: string[]
}
export type Zone = {
  id: string
  title: string
  municipality: Municipality
  center: Coordinates
  count: number
  radius: number
  priority: Priority
}
export type MunicipalSettings = {
  department: string
  email: string
  alerts: boolean
}

export function formatDate(date: string) {
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(date))
}

export function matchesText(value: string, query: string) {
  const normalize = (text: string) =>
    text
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
  return normalize(value).includes(normalize(query.trim()))
}

export function distanceMeters(a: Coordinates, b: Coordinates) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) *
      Math.cos(b[1] * rad) *
      Math.sin(((b[0] - a[0]) * rad) / 2) ** 2
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)))
}
