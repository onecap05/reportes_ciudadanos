type MunicipalityScope = { id: string; isActive: boolean }
type ManagerScope = { municipalityId: string; isActive: boolean; isSuspended: boolean; emailVerified: boolean }

export function activeManagers<T extends ManagerScope>(items: readonly T[], municipalityId: string): T[] {
  return items.filter(item => item.municipalityId === municipalityId && item.isActive && !item.isSuspended && item.emailVerified)
}

export function managerCoverage(municipality: MunicipalityScope, items?: readonly ManagerScope[]): 'inactive' | 'unknown' | 'missing' | 'ready' {
  if (!municipality.isActive) return 'inactive'
  if (!items) return 'unknown'
  return activeManagers(items, municipality.id).length ? 'ready' : 'missing'
}

// The API returns 51 rows: 50 results and one look-ahead row. The maximum offset is 100000.
export async function loadManagerPages<T>(fetchPage: (offset: number) => Promise<T[]>): Promise<T[]> {
  const items: T[] = []
  for (let offset = 0; offset <= 100_000; offset += 50) {
    const page = await fetchPage(offset)
    items.push(...page.slice(0, 50))
    if (page.length <= 50) return items
  }
  throw new Error('El listado supera el límite de consulta. No se puede determinar la cobertura de encargados.')
}
