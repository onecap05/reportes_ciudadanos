import { categories, type Category } from '../../types/civic'
import { mediaKind, mediaLimits, videoSeconds, type LocalEvidence } from './evidenceFiles'

export const reportLimits = { title: 160, description: 500 }

export function descriptionErrors(title: string, description: string, category: Category | '') {
  return {
    title: !title.trim() ? 'Escribe un título para el reporte.'
      : title.length > reportLimits.title ? 'El título admite hasta 160 caracteres.' : '',
    description: !description.trim() ? 'Describe el problema.'
      : description.length > reportLimits.description ? 'La descripción admite hasta 500 caracteres.' : '',
    category: Object.hasOwn(categories, category) ? '' : 'Selecciona una categoría.',
  }
}

// Files are immutable and the picker already compares file contents when attaching them.
export function evidenceError(items: LocalEvidence[]) {
  const counts = { image: 0, video: 0 }
  for (const { file, kind, duration } of items) {
    if (mediaKind(file.type, file.name) !== kind || !file.size)
      return `Revisa el formato de ${file.name} o adjunta otro archivo.`
    if (file.size > mediaLimits[kind].bytes)
      return `${file.name} supera el límite de ${kind === 'image' ? 10 : 100} MiB.`
    if (kind === 'video' && duration !== undefined && duration > videoSeconds)
      return `${file.name} dura más de cinco minutos.`
    counts[kind]++
  }
  if (counts.image > mediaLimits.image.count) return 'Puedes adjuntar hasta 3 fotografías.'
  if (counts.video > mediaLimits.video.count) return 'Puedes adjuntar hasta 2 videos.'
  return ''
}
