import { useRef, useState } from 'react'
import { CheckCircle2, Trash2, Upload } from 'lucide-react'
import type { Photo } from '../types/civic'
import { Button, ErrorMessage, errorText, Modal } from './ui'

const maximum = 10 * 1024 * 1024
const supported = ['image/jpeg', 'image/png', 'image/webp']
export async function preparePhoto(file: File): Promise<Photo> {
  if (!supported.includes(file.type))
    throw new Error('Selecciona una fotografía JPG, PNG o WebP.')
  if (file.size > maximum)
    throw new Error('Cada fotografía debe pesar 10 MB o menos.')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('No se pudo abrir la fotografía.')
  })
  try {
    const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas
      .getContext('2d')
      ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return {
      name: file.name,
      bytes: file.size,
      url: canvas.toDataURL('image/webp', 0.74),
    }
  } finally {
    bitmap.close()
  }
}

export function PhotoUpload({
  photos,
  onChange,
  limit = 3,
  disabled = false,
}: {
  photos: Photo[]
  onChange: (photos: Photo[]) => void
  limit?: number
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<Photo | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function add(files: FileList | null) {
    if (busy || disabled || !files?.length) return
    setError('')
    if (photos.length + files.length > limit) {
      setError(
        `Puedes agregar hasta ${limit} ${limit === 1 ? 'fotografía' : 'fotografías'}.`,
      )
      return
    }
    setBusy(true)
    try {
      onChange([
        ...photos,
        ...(await Promise.all(Array.from(files).map(preparePhoto))),
      ])
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {!disabled && (
        <div
          className="upload-zone"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            void add(event.dataTransfer.files)
          }}
        >
          <Upload />
          <b>Arrastra tus fotos aquí</b>
          <Button
            variant="secondary"
            disabled={busy || photos.length >= limit}
            onClick={() => input.current?.click()}
          >
            {busy ? 'Preparando fotografías…' : 'Seleccionar fotografías'}
          </Button>
          <input
            ref={input}
            type="file"
            hidden
            multiple={limit > 1}
            accept={supported.join(',')}
            onChange={(event) => {
              void add(event.currentTarget.files)
              event.currentTarget.value = ''
            }}
          />
          <small>JPG, PNG o WebP · Máximo 10 MB por archivo</small>
        </div>
      )}
      <ErrorMessage error={error} />
      {!!photos.length && (
        <div className="photo-list">
          {photos.map((photo, index) => (
            <div key={`${photo.name}-${index}`}>
              <button
                className="photo-preview"
                aria-label={`Ver ${photo.name}`}
                onClick={() => setPreview(photo)}
              >
                <img src={photo.url} alt="" />
              </button>
              <span>
                <b>{photo.name}</b>
                <small>{Math.round(photo.bytes / 1024)} KB</small>
              </span>
              <CheckCircle2 />
              {!disabled && (
                <button
                  aria-label={`Quitar ${photo.name}`}
                  disabled={busy}
                  onClick={() =>
                    onChange(photos.filter((_, position) => position !== index))
                  }
                >
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {preview && (
        <Modal title={preview.name} onClose={() => setPreview(null)}>
          <img
            className="expanded-photo"
            src={preview.url}
            alt={preview.name}
          />
        </Modal>
      )}
    </>
  )
}
