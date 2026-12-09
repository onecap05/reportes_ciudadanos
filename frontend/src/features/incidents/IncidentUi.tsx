import { useEffect, useState, type ReactNode } from 'react'
import { Video } from 'lucide-react'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { incidentStatuses, type Evidence, type IncidentStatus } from '../../services/incidents'
import { mediaSize } from './evidenceFiles'

const tones: Record<IncidentStatus, string> = {
  Pending: 'gray', InReview: 'violet', Assigned: 'blue', InProgress: 'orange',
  Resolved: 'green', Rejected: 'red', Cancelled: 'gray',
}
const extensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const format = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' })

export function StatusBadge({ status }: { status: IncidentStatus }) {
  return <Badge tone={tones[status]}>{incidentStatuses[status]}</Badge>
}

export function IncidentDate({ value }: { value: string }) {
  return <time dateTime={value}>{format.format(new Date(value))}</time>
}

export function QueryContent<T>({ query, loading, children, failureMessage }: {
  query: ReturnType<typeof useApiQuery<T>>; loading: string; children: (data: T) => ReactNode
  failureMessage?: (error: unknown) => string
}) {
  if (query.state.status === 'loading') return <Empty>{loading}</Empty>
  if (query.state.status === 'error') return <>
    <ErrorMessage error={(failureMessage ?? errorText)(query.state.error)} />
    <Button variant="secondary" onClick={query.retry}>Reintentar</Button>
  </>
  return <>{children(query.state.data)}</>
}

export function PageControls({ offset, next, move, limit = 20 }: {
  offset: number; next: number | null; move: (offset: number) => void; limit?: number
}) {
  if (!offset && next === null) return null
  return <nav className="button-row" aria-label="Paginación">
    <Button variant="secondary" disabled={offset === 0} onClick={() => move(Math.max(0, offset - limit))}>Anterior</Button>
    <span>Página {Math.floor(offset / limit) + 1}</span>
    <Button variant="secondary" disabled={next === null} onClick={() => { if (next !== null) move(next) }}>Siguiente</Button>
  </nav>
}

export function EvidenceList({ items, download }: {
  items: Evidence[]; download: (id: string, signal: AbortSignal) => Promise<Blob>
}) {
  if (!items.length) return <Empty>No hay evidencias adjuntas.</Empty>
  return <ul className="evidence-grid incident-evidence-list" aria-label="Evidencias adjuntas">
    {items.map((item, index) => item.kind === 'image' || (!item.kind && Object.hasOwn(extensions, item.mimeType))
      ? <Photo key={item.id} item={item} download={download} initiallyOpen={index === 0} />
      : <li key={item.id}>
        <p>{item.originalName}</p>
        {item.kind === 'video' || item.mimeType.startsWith('video/') ? <>
          <p><Video size={16} aria-hidden="true" /> Video · {mediaSize(item.size)}</p>
          <OperationalVideo item={item} download={download} />
        </> : <p>Formato de evidencia no disponible en el portal.</p>}
      </li>)}
  </ul>
}

function Photo({ item, download, initiallyOpen }: { item: Evidence; download: (id: string, signal: AbortSignal) => Promise<Blob>; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen)
  return <li>
    <p>{item.originalName}</p>
    {open ? <PhotoRequest item={item} download={download} />
      : <Button variant="secondary" aria-label={'Ver fotografía ' + item.originalName} onClick={() => setOpen(true)}>Ver foto</Button>}
    {open && <Button variant="secondary" onClick={() => setOpen(false)}>Ocultar foto</Button>}
  </li>
}

function PhotoRequest({ item, download }: { item: Evidence; download: (id: string, signal: AbortSignal) => Promise<Blob> }) {
  const query = useApiQuery(item.id, async (signal) => {
    const blob = await download(item.id, signal)
    if (!Object.hasOwn(extensions, blob.type)) throw new Error('El servicio no devolvió una fotografía compatible.')
    return blob
  })
  return <QueryContent query={query} loading="Cargando fotografía…">
    {(blob) => <PhotoPreview file={blob} name={item.originalName} retry={query.retry} />}
  </QueryContent>
}

function PhotoPreview({ file, name, retry }: { file: Blob; name: string; retry: () => void }) {
  const [preview, setPreview] = useState<{ file: Blob; url: string }>()
  const [invalid, setInvalid] = useState<Blob>()
  useEffect(() => {
    const url = URL.createObjectURL(file)
    setPreview({ file, url })
    return () => URL.revokeObjectURL(url)
  }, [file])
  if (preview?.file !== file) return <Empty>Preparando fotografía…</Empty>
  if (invalid === file) return <>
    <ErrorMessage error="No se pudo mostrar la fotografía." />
    <Button variant="secondary" onClick={retry}>Volver a descargar</Button>
  </>
  return <>
    <img src={preview.url} alt={'Evidencia: ' + name} onError={() => setInvalid(file)} />
    <a className="text-action" href={preview.url} download={(name.replace(/\.[^.]*$/, '') || 'foto') + '.' + extensions[file.type]}
      aria-label={'Descargar fotografía ' + name}>Descargar</a>
  </>
}

function OperationalVideo({ item, download }: { item: Evidence; download: (id: string, signal: AbortSignal) => Promise<Blob> }) {
  const [open, setOpen] = useState(false)
  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Cargar video ({mediaSize(item.size)})</Button>
  return <><OperationalVideoRequest item={item} download={download}/><Button variant="secondary" onClick={() => setOpen(false)}>Cerrar video</Button></>
}
function OperationalVideoRequest({ item, download }: { item: Evidence; download: (id: string, signal: AbortSignal) => Promise<Blob> }) {
  const query = useApiQuery(item.id, async signal => {
    const blob = await download(item.id, signal)
    if (!blob.type.startsWith('video/')) throw new Error('No se recibió un video compatible.')
    return blob
  })
  return <QueryContent query={query} loading="Descargando video privado…">{blob => <OperationalVideoPreview file={blob} name={item.originalName} retry={query.retry} />}</QueryContent>
}
function OperationalVideoPreview({ file, name, retry }: { file: Blob; name: string; retry: () => void }) {
  const [preview, setPreview] = useState<{ file: Blob; url: string }>()
  const [failed, setFailed] = useState<Blob>()
  useEffect(() => { const url = URL.createObjectURL(file); setPreview({ file, url }); return () => URL.revokeObjectURL(url) }, [file])
  if (preview?.file !== file) return <Empty>Preparando video…</Empty>
  if (failed === file) return <><ErrorMessage error="No se pudo reproducir el video." /><Button variant="secondary" onClick={retry}>Reintentar</Button></>
  return <video src={preview.url} controls playsInline preload="metadata" aria-label={name} onError={() => setFailed(file)} />
}
