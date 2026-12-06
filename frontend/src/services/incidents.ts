import type { Category } from '../types/civic'
import { authed } from './connectedAccount'

export const incidentStatuses = {
  Pending: 'Pendiente', InReview: 'En revisión', Assigned: 'Asignado', InProgress: 'En atención',
  Resolved: 'Resuelto', Rejected: 'Rechazado', Cancelled: 'Cancelado',
} as const

export type IncidentStatus = keyof typeof incidentStatuses
export type Point = { latitude: number; longitude: number }
type ReportLocation = Point & { categoryCode: Category }
export type ReportInput = ReportLocation & { title: string; description: string; existingIncidentId?: string }
export type CitizenReport = ReportLocation & {
  id: string; incidentId: string; municipalityId: string; folio: string
  title: string; description: string; createdAt: string; status: IncidentStatus
}
export type DuplicateCandidate = {
  incidentId: string; categoryCode: Category; distanceMeters: number; score: number; confidence: string
}
export type Evidence = {
  id: string; reportId: string; originalName: string; mimeType: string; size: number; createdAt: string
}
export type Page<T> = { items: T[]; nextOffset: number | null }
export type EvidenceSource = {
  download: (id: string, signal: AbortSignal) => Promise<Blob>
}

const segment = encodeURIComponent
const reports = '/incidents/reports'
const report = (id: string) => reports + '/' + segment(id)
const read = <T>(path: string, signal: AbortSignal) => authed<T>(path, 'GET', undefined, signal)
const binary = (path: string, signal: AbortSignal) => authed<Blob>(path, 'GET', undefined, signal, { response: 'blob' })

export const citizenIncidents = {
  duplicates: (location: ReportLocation, signal: AbortSignal) =>
    authed<{ candidates: DuplicateCandidate[] }>(reports + '/duplicate-candidates', 'POST', location, signal),
  create: (input: ReportInput, key: string) =>
    authed<CitizenReport>(reports, 'POST', input, undefined, { idempotencyKey: key }),
  upload: (reportId: string, file: File) => {
    const form = new FormData()
    form.set('file', file)
    return authed<Evidence>(report(reportId) + '/evidence', 'POST', form)
  },
  list: (offset: number, signal: AbortSignal, limit = 20) =>
    read<Page<CitizenReport>>(`${reports}?offset=${offset}&limit=${limit}`, signal),
  detail: (id: string, signal: AbortSignal) => read<CitizenReport>(report(id), signal),
  evidence: (id: string, signal: AbortSignal) => read<{ items: Evidence[] }>(report(id) + '/evidence', signal),
  photo: (id: string, evidenceId: string, signal: AbortSignal) =>
    binary(`${report(id)}/evidence/${segment(evidenceId)}`, signal),
}
