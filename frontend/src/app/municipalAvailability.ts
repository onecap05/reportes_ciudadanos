export type Availability = 'active' | 'inactive' | 'missing' | 'unknown'
export type CatalogItem = { id: string; name: string; isActive: boolean }
export function municipalityAvailability(id: string, catalog: readonly CatalogItem[] | undefined): Availability {
  if (!catalog) return 'unknown'
  const item = catalog.find(row => row.id === id)
  return !item ? 'missing' : item.isActive ? 'active' : 'inactive'
}
export function chooseMunicipality(ids: readonly string[], selected: string, catalog: readonly CatalogItem[] | undefined): string {
  if (ids.includes(selected)) return selected
  return ids.find(id => municipalityAvailability(id, catalog) === 'active') ?? ids[0] ?? ''
}
