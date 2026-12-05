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

export type CommunityMetrics = {
  municipalityId: string
  from: string
  through: string
  openIncidents: number
  closedIncidents: number
  confirmations: number
  participants: number
  daily: { date: string; confirmations: number }[]
}

export const community = {
  metrics: (municipalityId: string, days: number, signal: AbortSignal) =>
    authed<CommunityMetrics>(`/community/municipalities/${encodeURIComponent(municipalityId)}/metrics?days=${days}`, 'GET', undefined, signal),
  summary: (id: string, signal: AbortSignal) =>
    authed<CommunitySummary>(`/community/incidents/${encodeURIComponent(id)}/summary`, 'GET', undefined, signal),
  confirm: (id: string) =>
    authed<CommunitySummary>(`/community/incidents/${encodeURIComponent(id)}/confirmations`, 'POST'),
  ranking: (municipalityId: string, signal: AbortSignal) =>
    authed<CommunitySummary[]>(`/community/municipalities/${encodeURIComponent(municipalityId)}/ranking`, 'GET', undefined, signal),
}
