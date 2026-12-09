import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { useAccount } from '../../services/connectedAccount'
import { downloadWorkerCopy, syncWorkerOrders, withWorkerLock } from '../../services/syncWorkerOrders'
import { clearWorkerCopy, discardWorkAndDependents, type QueueStatus, type QueuedWork } from '../../services/workerOfflineStore'
import { IncidentDate } from '../incidents/IncidentUi'
import { useLocalWorker, useWorkerCopy, useWorkPath } from './WorkerOfflineAccess'
import './WorkerOffline.css'

const actions = { start: 'Inicio de trabajo', progress: 'Avance', complete: 'Finalización' }
const statuses: Record<QueueStatus, string> = {
  pending: 'Pendiente', sending: 'Envío por confirmar', synced: 'Sincronizado', retry: 'Error recuperable',
  conflict: 'Conflicto', attention: 'Requiere intervención',
}

export function WorkCopyTools({ queue = false }: { queue?: boolean }) {
  const user = useAccount()
  const localOwner = useLocalWorker()
  const workPath = useWorkPath()
  const owner = localOwner || user?.id || ''
  const scope = useMunicipalScope()
  const target = { owner, municipality: scope.id }
  const snapshot = useWorkerCopy(owner, scope.id)
  const controller = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState('')
  const [feedback, setFeedback] = useState('')
  const [failure, setFailure] = useState('')
  useEffect(() => () => controller.current?.abort(), [owner, scope.id])
  const pending = snapshot?.data?.queue.filter((item) => item.status !== 'synced') ?? []
  const firstByOrder = new Map<string, QueuedWork>()
  for (const item of pending) if (!firstByOrder.has(item.orderId)) firstByOrder.set(item.orderId, item)
  const ready = [...firstByOrder.values()].some(({ status }) => status === 'pending' || status === 'sending' || status === 'retry')

  async function perform(label: string, action: (signal: AbortSignal) => Promise<string>) {
    if (controller.current) return
    const current = new AbortController()
    controller.current = current
    setBusy(label)
    setFailure('')
    setFeedback('')
    try {
      const message = await action(current.signal)
      if (!current.signal.aborted) setFeedback(message)
    } catch (error) {
      if (!current.signal.aborted) setFailure(error instanceof DOMException && error.name === 'QuotaExceededError'
        ? 'No hay espacio suficiente. La descarga anterior y tus cambios pendientes se conservaron.'
        : error instanceof DOMException && error.name === 'TimeoutError' ? 'UrbanGo tardó demasiado en responder. Vuelve a intentarlo.'
          : errorText(error))
    } finally {
      controller.current = null
      setBusy('')
    }
  }

  function discard(item: QueuedWork) {
    if (!window.confirm('¿Descartar este cambio y los cambios posteriores de la misma orden? Si ya se envió, verifica el estado de la orden en línea.')) return
    void perform('Eliminando cambio…', async () => {
      await withWorkerLock(target, () => discardWorkAndDependents(item))
      return 'Se descartaron los cambios locales seleccionados.'
    })
  }

  function removeCopy() {
    if (!window.confirm('¿Eliminar las órdenes, los itinerarios y todos los cambios guardados de este municipio en el dispositivo?')) return
    void perform('Eliminando copia…', async () => {
      await withWorkerLock(target, () => clearWorkerCopy(target))
      return 'Se eliminó la copia de este dispositivo.'
    })
  }

  const meta = snapshot?.data?.meta
  return <>
    <section className="card worker-copy" aria-label="Trabajos sin conexión">
      <p role="status">{localOwner ? 'Estás consultando la copia de este dispositivo.'
        : 'La disponibilidad de UrbanGo se comprueba al descargar o sincronizar.'}</p>
      {meta ? <p>Última descarga <IncidentDate value={new Date(meta.downloadedAt).toISOString()} />
        {meta.syncedAt && <> · Último cambio sincronizado <IncidentDate value={new Date(meta.syncedAt).toISOString()} /></>}</p>
        : snapshot?.data && <p>Todavía no has guardado trabajos de este municipio.</p>}
      {meta?.revoked && <p role="alert">Se retiró el acceso a este municipio. Puedes eliminar los cambios locales guardados.</p>}
      <div className="button-row">
        {!localOwner && <Button disabled={Boolean(busy)} onClick={() => void perform('Descargando trabajos…', async (signal) => {
          await downloadWorkerCopy(target, scope.label, signal)
          return 'Los trabajos y los itinerarios disponibles quedaron guardados en este dispositivo.'
        })}>Guardar mis trabajos para usar sin conexión</Button>}
        {!localOwner && meta && <Link className="btn secondary" to={paths.worker + '?copia=1'}>Consultar copia guardada</Link>}
        {!queue && <Link className="btn secondary" to={workPath(paths.workerChanges)}>Cambios pendientes{pending.length > 0 ? ` (${pending.length})` : ''}</Link>}
        {queue && !localOwner && <Button disabled={Boolean(busy) || !ready} onClick={() => void perform('Sincronizando cambios…', async (signal) => {
          const result = await syncWorkerOrders(target, signal)
          return `${result.synced} actividades sincronizadas. ${result.remaining} cambios siguen pendientes o requieren revisión.`
            + (result.routesNeedRefresh ? ' No se pudo comprobar la vigencia de los itinerarios.' : '')
        })}>Sincronizar cambios</Button>}
        {queue && meta && <Button variant="secondary" disabled={Boolean(busy)} onClick={removeCopy}>Eliminar copia local</Button>}
      </div>
      {(busy || feedback) && <p role="status">{busy || feedback}</p>}
      <ErrorMessage error={failure || snapshot?.error || ''} />
    </section>
    {queue && <section className="card worker-copy" aria-labelledby="worker-changes-heading">
      <h2 id="worker-changes-heading">Actividad de este dispositivo</h2>
      {snapshot?.data?.queue.length ? <ul className="worker-offline-list">{snapshot.data.queue.map((item) => <li key={item.id}>
        <strong>{actions[item.input.action]}{item.input.action === 'progress' ? ` · ${item.input.progress} %` : ''}</strong>
        <p>Orden {item.orderId.slice(0, 8)} · revisión {item.input.revision} · <IncidentDate value={new Date(item.createdAt).toISOString()} /></p>
        <p>{statuses[item.status]}</p>
        {item.input.observation && <p>{item.input.observation}</p>}
        {item.message && <p>{item.message}</p>}
        <div className="button-row">
          <Link className="btn secondary" to={workPath(paths.job(item.orderId))}>{item.status === 'conflict' ? 'Revisar orden' : 'Ver orden'}</Link>
          {item.status !== 'synced' && <Button variant="secondary" disabled={Boolean(busy)} onClick={() => discard(item)}>Descartar</Button>}
        </div>
      </li>)}</ul> : <Empty>{snapshot ? 'No hay cambios guardados en este dispositivo.' : 'Abriendo cambios guardados…'}</Empty>}
    </section>}
  </>
}

export function WorkerChanges() {
  const { label } = useMunicipalScope()
  const workPath = useWorkPath()
  return <main>
    <div className="worker-greeting"><Link to={workPath(paths.worker)}>Volver a mis trabajos</Link>
      <h1>Cambios pendientes</h1><p>{label}</p></div>
    <WorkCopyTools queue />
  </main>
}
