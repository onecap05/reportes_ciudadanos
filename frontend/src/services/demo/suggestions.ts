import {
  categories,
  matchesText,
  type Category,
  type Suggestion,
} from '../../types/civic'

const terms: Partial<Record<Category, string[]>> = {
  pothole: ['bache', 'hoyo', 'pavimento roto', 'asfalto'],
  'street-lighting': ['luminaria', 'alumbrado', 'farola', 'poste apagado'],
  'water-leak': ['fuga', 'tubería', 'sale agua'],
  'power-outage': ['sin luz', 'apagón', 'electricidad', 'se fue la luz'],
  waste: ['basura', 'desechos', 'residuos'],
}
export function demoSuggestions(text: string): Suggestion[] {
  return (Object.entries(terms) as [Category, string[]][])
    .map(([code, words]) => {
      const matchedTerms = words.filter((word) => matchesText(text, word))
      return {
        code,
        name: categories[code],
        matchedTerms,
        score: matchedTerms.length,
      }
    })
    .filter((suggestion) => suggestion.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
}
