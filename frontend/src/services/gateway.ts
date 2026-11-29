import type { Suggestion } from '../types/civic'
import { getJson } from './http'

type ServiceHealth = { service: string; status: string }
type ServiceInfo = { service: string; description: string }

function service(prefix: string) {
  return {
    health: (signal?: AbortSignal) =>
      getJson<ServiceHealth>(`${prefix}/health`, signal),
    info: (signal?: AbortSignal) =>
      getJson<ServiceInfo>(`${prefix}/info`, signal),
  }
}

export const gateway = {
  identity: service('/identity'),
  incidents: {
    ...service('/incidents'),
    async suggestions(text: string, signal?: AbortSignal) {
      const params = new URLSearchParams({ text })
      const data = await getJson<{ suggestions: Suggestion[] }>(
        `/incidents/categories/suggestions?${params}`,
        signal,
      )
      return data.suggestions
    },
  },
  geospatial: service('/geo'),
  community: service('/community'),
  notifications: service('/notifications'),
}
