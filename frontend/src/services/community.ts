import { authed } from './connectedAccount'

export type CommunitySummary = {
  incidentId: string
  municipalityId: string
  isOpen: boolean
  confirmations: number
  priority: string
  revision: number
  confirmedByMe: boolean
}

export const community = {
  summary: (id: string, signal: AbortSignal) =>
    authed<CommunitySummary>(`/community/incidents/${encodeURIComponent(id)}/summary`, 'GET', undefined, signal),
  confirm: (id: string) =>
    authed<CommunitySummary>(`/community/incidents/${encodeURIComponent(id)}/confirmations`, 'POST'),
  ranking: (municipalityId: string, signal: AbortSignal) =>
    authed<CommunitySummary[]>(`/community/municipalities/${encodeURIComponent(municipalityId)}/ranking`, 'GET', undefined, signal),
}
