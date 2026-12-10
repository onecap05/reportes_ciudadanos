export type MediaKind = 'image' | 'video'
export type LocalEvidence = { id: number; file: File; kind: MediaKind; duration?: number; publiclyVisible?: boolean }
let evidenceId = 0

export const videoSeconds = 300
export const mediaLimits = {
  image: { count: 3, bytes: 10 * 1024 * 1024 },
  video: { count: 2, bytes: 100 * 1024 * 1024 },
}
const imageMime = ['image/jpeg', 'image/png', 'image/webp']
const videoMime = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-quicktime']
const extensions = { image: ['.jpg', '.jpeg', '.png', '.webp'], video: ['.mp4', '.webm', '.mov'] }
export const mediaAccept = {
  image: [...imageMime, ...extensions.image].join(','),
  video: [...videoMime, ...extensions.video].join(','),
}

export function mediaKind(type: string, name: string): MediaKind | undefined {
  const mime = type.split(';')[0].trim().toLowerCase()
  if (imageMime.includes(mime)) return 'image'
  if (videoMime.includes(mime)) return 'video'
  if (mime && mime !== 'application/octet-stream') return
  const lower = name.toLowerCase()
  if (extensions.image.some((extension) => lower.endsWith(extension))) return 'image'
  if (extensions.video.some((extension) => lower.endsWith(extension))) return 'video'
}

export function mediaSize(size: number) {
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toLocaleString('es-MX', { maximumFractionDigits: 1 })} MiB`
  if (size >= 1024) return `${Math.ceil(size / 1024)} KiB`
  return `${size} bytes`
}

export function mediaTime(seconds: number) {
  const rounded = Math.floor(seconds)
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`
}

async function sameBytes(left: Blob, right: Blob, signal?: AbortSignal) {
  if (left.size !== right.size) return false
  const chunk = 128 * 1024
  for (let offset = 0; offset < left.size; offset += chunk) {
    signal?.throwIfAborted()
    const [a, b] = await Promise.all([left.slice(offset, offset + chunk).arrayBuffer(), right.slice(offset, offset + chunk).arrayBuffer()])
    const bytes = new Uint8Array(b)
    if (new Uint8Array(a).some((value, index) => value !== bytes[index])) return false
  }
  return true
}

export async function selectEvidence(
  existing: LocalEvidence[],
  files: { file: File; duration?: number }[],
  durationOf: (file: File) => Promise<number | undefined>,
  signal?: AbortSignal,
) {
  const accepted = [...existing]
  for (const { id } of existing) evidenceId = Math.max(evidenceId, id)
  const errors: string[] = []
  for (const entry of files) {
    signal?.throwIfAborted()
    const { file } = entry
    const kind = mediaKind(file.type, file.name)
    let problem: string | undefined
    if (!kind) problem = 'Selecciona un archivo JPEG, PNG, WebP, MP4, WebM o MOV.'
    else if (!file.size) problem = 'El archivo está vacío.'
    else if (file.size > mediaLimits[kind].bytes) problem = kind === 'video'
      ? 'Este video supera los 100 MiB permitidos.' : 'Esta fotografía supera los 10 MiB permitidos.'
    else {
      const group = accepted.filter((item) => item.kind === kind)
      let duplicate = false
      for (const item of accepted) {
        if (await sameBytes(item.file, file, signal)) { duplicate = true; break }
      }
      if (duplicate) problem = 'Este archivo ya está adjunto.'
      else if (group.length >= mediaLimits[kind].count) problem = kind === 'image'
        ? 'Puedes adjuntar hasta 3 fotografías.' : 'Puedes adjuntar hasta 2 videos.'
      else {
        const duration = kind === 'video' ? (await durationOf(file)) ?? entry.duration : undefined
        if (duration !== undefined && duration > videoSeconds) problem = 'Los videos no pueden durar más de 5 minutos.'
        else accepted.push({ id: ++evidenceId, file, kind, duration })
      }
    }
    if (problem) errors.push(file.name + ': ' + problem)
  }
  signal?.throwIfAborted()
  return { accepted, errors }
}

export function readVideoDuration(file: File, signal?: AbortSignal): Promise<number | undefined> {
  if (signal?.aborted) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(file)
    const finish = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined
      clearTimeout(timer)
      video.onloadedmetadata = video.onerror = null
      signal?.removeEventListener('abort', finish)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      resolve(duration)
    }
    const timer = setTimeout(finish, 2000)
    video.onloadedmetadata = video.onerror = finish
    video.preload = 'metadata'
    video.muted = true
    signal?.addEventListener('abort', finish, { once: true })
    video.src = url
  })
}

const recorderFormats = ['video/webm;codecs=vp8,opus', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm']
export function recorderMime(supports: ((mime: string) => boolean) | undefined) {
  return supports ? recorderFormats.find(supports) : undefined
}
