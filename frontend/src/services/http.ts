export const apiBase = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/$/, '')

export async function getJson<T>(
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${apiBase}${path}`, {
      signal,
      headers: { Accept: 'application/json, application/geo+json' },
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error('No se pudo conectar con el Gateway.')
  }
  if (!response.ok)
    throw new Error(`El Gateway respondió con un error (${response.status}).`)
  const mediaType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (mediaType !== 'application/json' && mediaType !== 'application/geo+json') {
    throw new Error('El Gateway devolvió una respuesta que no es JSON.')
  }
  return response.json() as Promise<T>
}

export async function getBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(`${apiBase}${path}`, {
      signal,
      headers: { Accept: 'image/jpeg, image/png, image/webp' },
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error('No se pudo conectar con el Gateway.')
  }
  if (!response.ok)
    throw new Error(`El Gateway respondió con un error (${response.status}).`)
  const mediaType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (!mediaType || !['image/jpeg', 'image/png', 'image/webp'].includes(mediaType))
    throw new Error('El Gateway devolvió un formato de fotografía no admitido.')
  return response.blob()
}
