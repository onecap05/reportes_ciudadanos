import { authed } from './connectedAccount'
import { getJson } from './http'

export type CommunitySummary = {
  incidentId: string
  municipalityId: string
  isOpen: boolean
  confirmations: number
  priority: string
  revision: number
  confirmedByMe: boolean
  isAuthor: boolean
}
export type PublicCommunitySummary = { incidentId: string; confirmations: number; priority: string }
export type PublicCommunitySummaryState =
  | { status: 'loading' }
  | { status: 'success'; data: PublicCommunitySummary | null }
  | { status: 'error'; error: unknown }

export const communityPriorityLabel = (priority: string) =>
  ({ low: 'Baja', medium: 'Media', high: 'Alta' } as Record<string, string>)[priority] ?? 'No disponible'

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

export type CommunityAlerts = {
  municipalityId: string
  days: number
  hasMore: boolean
  items: { bucket: string; reason: 'duplicate' | 'own' | 'limit' | 'burst'; incidentId: string | null; attempts: number; accounts: number }[]
}

export const community = {
  alerts: (municipalityId: string, days: number, signal: AbortSignal) =>
    authed<CommunityAlerts>(`/community/municipalities/${encodeURIComponent(municipalityId)}/alerts?days=${days}`, 'GET', undefined, signal),
  metrics: (municipalityId: string, days: number, signal: AbortSignal) =>
    authed<CommunityMetrics>(`/community/municipalities/${encodeURIComponent(municipalityId)}/metrics?days=${days}`, 'GET', undefined, signal),
  summary: (id: string, signal: AbortSignal) =>
    authed<CommunitySummary>(`/community/incidents/${encodeURIComponent(id)}/summary`, 'GET', undefined, signal),
  publicSummaries: (ids: string[], signal: AbortSignal) =>
    getJson<PublicCommunitySummary[]>(`/community/incidents/public-summary?ids=${encodeURIComponent(ids.join(','))}`, signal),
  publicSummary: async (id: string, signal: AbortSignal) =>
    (await community.publicSummaries([id], signal)).find((summary) => summary.incidentId === id) ?? null,
  confirm: (id: string) =>
    authed<CommunitySummary>(`/community/incidents/${encodeURIComponent(id)}/confirmations`, 'POST'),
  ranking: (municipalityId: string, signal: AbortSignal) =>
    authed<CommunitySummary[]>(`/community/municipalities/${encodeURIComponent(municipalityId)}/ranking`, 'GET', undefined, signal),
}
