import {
  demoCrews,
  demoIds,
  demoIncidents,
  demoNotices,
  demoOrders,
  demoProfiles,
  demoSettings,
  demoWorkers,
} from './seed'
import {
  categories,
  type Crew,
  type Incident,
  type MunicipalSettings,
  type Municipality,
  type Notice,
  type Order,
  type OrderStatus,
  type Photo,
  type PortalRole,
  type Priority,
  type Profile,
  type ReportInput,
  type Status,
  type Worker,
} from '../../types/civic'

import { connected } from '../http'
import { legacyStorageKey, migrateStorageKey } from '../storage'

type State = {
  incidents: Incident[]
  crews: Crew[]
  workers: Worker[]
  orders: Order[]
  profiles: Record<string, Profile>
  notices: Notice[]
  settings: Record<Municipality, MunicipalSettings>
}
export type Session = { role: PortalRole; id: string }
const initial: State = {
  incidents: demoIncidents,
  crews: demoCrews,
  workers: demoWorkers,
  orders: demoOrders,
  profiles: Object.fromEntries(
    Object.entries(demoIds).map(([role, id]) => [
      id,
      demoProfiles[role as PortalRole],
    ]),
  ),
  notices: demoNotices,
  settings: demoSettings,
}
const key = 'urbango-demo-v1'
function read(): State {
  try {
    if (connected)
      return {
        incidents: [],
        crews: [],
        workers: [],
        orders: [],
        profiles: {},
        notices: [],
        settings: demoSettings,
      }
    const raw = localStorage.getItem(migrateStorageKey(localStorage, key))
    return raw ? (JSON.parse(raw) as State) : initial
  } catch {
    return initial
  }
}
let state = read()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())
window.addEventListener('storage', (event) => {
  if (
    event.storageArea === localStorage &&
    (event.key === key ||
      event.key === legacyStorageKey(key) ||
      event.key === null)
  ) {
    state = read()
    emit()
  }
})

function update(change: (draft: State) => void) {
  const next = structuredClone(read())
  change(next)
  try {
    localStorage.setItem(
      migrateStorageKey(localStorage, key),
      JSON.stringify(next),
    )
  } catch {
    throw new Error(
      'El almacenamiento local está lleno o bloqueado. Prueba con menos fotografías.',
    )
  }
  state = next
  emit()
}
const now = () => new Date().toISOString()
const nextId = (prefix: string) =>
  `${prefix}-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
function requireIncident(draft: State, folio: string) {
  const incident = draft.incidents.find((item) => item.folio === folio)
  if (!incident) throw new Error('El incidente ya no está disponible.')
  return incident
}
function requireOrder(draft: State, id: string) {
  const order = draft.orders.find((item) => item.id === id)
  if (!order) throw new Error('La orden ya no está disponible.')
  return order
}
function notify(draft: State, payload: Omit<Notice, 'id' | 'at' | 'readBy'>) {
  draft.notices.unshift({
    ...payload,
    id: crypto.randomUUID(),
    at: now(),
    readBy: [],
  })
}

function changeStatus(
  draft: State,
  incident: Incident,
  status: Status,
  note: string,
) {
  if (status === incident.status) return
  incident.status = status
  incident.history.push({ status, at: now(), note })
  if (incident.owner)
    notify(draft, {
      role: 'citizen',
      recipient: incident.owner,
      folio: incident.folio,
      title: `Tu reporte cambió a ${status}`,
      message: note,
    })
}
export const demo = {
  getSnapshot: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  signIn(
    email: string,
    registration?: Pick<Profile, 'name' | 'surname' | 'municipality'>,
  ): Session {
    const address = email.trim().toLowerCase()
    const account = Object.entries(read().profiles).find(
      ([id, profile]) =>
        id !== demoIds.municipal &&
        id !== demoIds.worker &&
        profile.email.toLowerCase() === address,
    )
    if (account && registration)
      throw new Error('Ya existe un perfil de demostración con ese correo.')
    if (account) return { role: 'citizen', id: account[0] }
    if (!registration)
      throw new Error(
        'Registra un perfil de demostración o usa el selector de experiencias.',
      )
    const id = crypto.randomUUID()
    update((draft) => {
      draft.profiles[id] = { ...registration, email: address, updates: true }
    })
    return { role: 'citizen', id }
  },
  profile(id: string, profile: Profile) {
    update((draft) => {
      if (
        Object.entries(draft.profiles).some(
          ([account, item]) =>
            account !== id &&
            item.email.toLowerCase() === profile.email.toLowerCase(),
        )
      ) {
        throw new Error('El correo ya está registrado en esta demostración.')
      }
      draft.profiles[id] = profile
      const worker = draft.workers.find((item) => item.id === id)
      if (worker)
        Object.assign(worker, {
          name: `${profile.name} ${profile.surname}`,
          email: profile.email,
        })
    })
  },
  submitReport(input: ReportInput, owner: string) {
    const folio = nextId('BAC')
    update((draft) => {
      draft.incidents.unshift({
        ...input,
        folio,
        owner,
        date: now(),
        status: 'Pendiente',
        confirms: 0,
        confirmedBy: [],
        priority: 'Baja',
        history: [
          {
            status: 'Pendiente',
            at: now(),
            note: 'Reporte recibido por el municipio.',
          },
        ],
      })
      notify(draft, {
        role: 'municipal',
        folio,
        title: 'Nuevo reporte pendiente',
        message: input.title,
      })
      notify(draft, {
        role: 'citizen',
        recipient: owner,
        folio,
        title: 'Reporte registrado',
        message: input.title,
      })
    })
    return folio
  },
  confirm(folio: string, account: string) {
    update((draft) => {
      const incident = requireIncident(draft, folio)
      if (['Resuelto', 'Rechazado', 'Duplicado'].includes(incident.status))
        throw new Error('Este incidente ya está cerrado.')
      if (incident.confirmedBy.includes(account)) return
      incident.confirmedBy.push(account)
      incident.confirms++
    })
  },
  markRead(account: string, ids: string[]) {
    update((draft) => {
      draft.notices
        .filter(
          (item) => ids.includes(item.id) && !item.readBy.includes(account),
        )
        .forEach((item) => item.readBy.push(account))
    })
  },
  review(
    folio: string,
    status: 'En revisión' | 'Rechazado' | 'Duplicado',
    priority: Priority,
    note: string,
    duplicateOf?: string,
  ) {
    update((draft) => {
      const item = requireIncident(draft, folio)
      if (
        draft.orders.some(
          (order) => order.folio === folio && order.status !== 'Finalizada',
        )
      ) {
        throw new Error(
          'El incidente tiene una orden activa. Revísala antes de cambiar su estado.',
        )
      }
      if (item.status === 'Resuelto')
        throw new Error('El incidente ya está resuelto.')
      if (status === 'Duplicado') {
        const original = duplicateOf && requireIncident(draft, duplicateOf)
        if (
          !original ||
          original.folio === folio ||
          original.municipality !== item.municipality ||
          original.status === 'Duplicado' ||
          original.status === 'Rechazado'
        ) {
          throw new Error(
            'Elige un incidente principal válido del mismo municipio.',
          )
        }
      }
      item.priority = priority
      item.duplicateOf = status === 'Duplicado' ? duplicateOf : undefined
      changeStatus(draft, item, status, note)
    })
  },
  prioritize(folio: string, priority: Priority) {
    update((draft) => {
      requireIncident(draft, folio).priority = priority
    })
  },
  assign(
    folio: string,
    crewId: string,
    scheduled: string,
    instructions: string,
    priority?: Priority,
  ) {
    const id = nextId('OT')
    update((draft) => {
      const incident = requireIncident(draft, folio)
      const crew = draft.crews.find(
        (item) =>
          item.id === crewId &&
          item.municipality === incident.municipality &&
          item.available,
      )
      if (!crew)
        throw new Error('Selecciona una cuadrilla disponible del municipio.')
      if (['Resuelto', 'Rechazado', 'Duplicado'].includes(incident.status))
        throw new Error('El incidente está cerrado.')
      if (
        draft.orders.some(
          (order) => order.folio === folio && order.status !== 'Finalizada',
        )
      ) {
        throw new Error('Ya hay una orden activa para este incidente.')
      }
      if (priority) incident.priority = priority
      draft.orders.unshift({
        id,
        folio,
        crewId,
        scheduled,
        instructions,
        status: 'Asignada',
        notes: '',
        photos: [],
      })
      changeStatus(
        draft,
        incident,
        'Asignado',
        `Orden ${id} asignada a ${crew.name}.`,
      )
      draft.workers
        .filter((item) => item.crewId === crewId)
        .forEach((worker) =>
          notify(draft, {
            role: 'worker',
            recipient: worker.id,
            orderId: id,
            title: 'Nueva orden de trabajo',
            message: incident.title,
          }),
        )
    })
    return id
  },
  progress(
    id: string,
    account: string,
    status: OrderStatus,
    notes: string,
    photos: Photo[],
  ) {
    update((draft) => {
      const order = requireOrder(draft, id)
      if (
        !draft.workers.some(
          (item) => item.id === account && item.crewId === order.crewId,
        )
      )
        throw new Error('La orden pertenece a otra cuadrilla.')
      if (order.status === 'Finalizada' || order.status === 'Por validar')
        throw new Error('La orden ya fue enviada para validación.')
      if (status === 'Por validar' && (!notes.trim() || !photos.length))
        throw new Error('Agrega notas y al menos una fotografía.')
      if (status === 'Finalizada')
        throw new Error('La orden requiere validación municipal.')
      Object.assign(order, { status, notes, photos })
      const incident = requireIncident(draft, order.folio)
      if (status === 'En proceso' || status === 'Por validar') {
        changeStatus(
          draft,
          incident,
          'En proceso',
          'La cuadrilla reportó avances de reparación.',
        )
      }
      if (status === 'Por validar')
        notify(draft, {
          role: 'municipal',
          orderId: order.id,
          folio: order.folio,
          title: 'Evidencia por validar',
          message: incident.title,
        })
    })
  },
  validateOrder(id: string, approved: boolean, note: string) {
    update((draft) => {
      const order = requireOrder(draft, id)
      if (order.status !== 'Por validar')
        throw new Error('La orden no está pendiente de validación.')
      order.status = approved ? 'Finalizada' : 'En proceso'
      if (!approved)
        order.notes = [order.notes, `Revisión municipal: ${note}`]
          .filter(Boolean)
          .join('\n')
      const incident = requireIncident(draft, order.folio)
      if (approved)
        changeStatus(
          draft,
          incident,
          'Resuelto',
          note || 'El municipio aprobó la evidencia de reparación.',
        )
      draft.workers
        .filter((item) => item.crewId === order.crewId)
        .forEach((worker) =>
          notify(draft, {
            role: 'worker',
            recipient: worker.id,
            orderId: id,
            title: approved ? 'Reparación validada' : 'Reparación devuelta',
            message: note || incident.title,
          }),
        )
    })
  },
  saveCrew(crew: Crew) {
    update((draft) => {
      const index = draft.crews.findIndex((item) => item.id === crew.id)
      if (index < 0) draft.crews.push(crew)
      else draft.crews[index] = crew
    })
  },
  saveWorker(worker: Worker) {
    update((draft) => {
      const index = draft.workers.findIndex((item) => item.id === worker.id)
      if (index < 0) draft.workers.push(worker)
      else draft.workers[index] = worker
    })
  },
  saveSettings(municipality: Municipality, settings: MunicipalSettings) {
    update((draft) => {
      draft.settings[municipality] = settings
    })
  },
}

export function demoReportTitle(
  description: string,
  category: keyof typeof categories,
) {
  const summary = description.trim().split(/\r?\n/)[0].trim()
  return summary.length > 78
    ? `${summary.slice(0, 75).trim()}…`
    : summary || categories[category]
}
