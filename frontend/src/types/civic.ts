export type PortalRole = 'citizen' | 'admin' | 'municipal' | 'worker'

export const categories = {
  pothole: 'Bache',
  'street-lighting': 'Alumbrado',
  'water-leak': 'Fuga de agua',
  'power-outage': 'Energía eléctrica',
  waste: 'Residuos',
  other: 'Otros',
}
export type Category = keyof typeof categories
export type Suggestion = { code: string; name: string; score: number; matchedTerms: string[] }
