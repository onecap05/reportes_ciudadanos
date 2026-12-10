import { useEffect, useRef, useState } from 'react'
import { Camera, Cloud, CloudOff, Download, RefreshCw, Send, Wrench } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useNetworkHint } from '../../app/pwa'
import { offlineNextStep } from './offlineGuide'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { useAccount } from '../../services/connectedAccount'
import { downloadWorkerCopy, syncWorkerOrders, withWorkerLock } from '../../services/syncWorkerOrders'
import { clearWorkerCopy, discardWorkAndDependents, type QueueStatus, type QueuedWork } from '../../services/workerOfflineStore'
import { IncidentDate } from '../incidents/IncidentUi'
import { useLocalWorker, useWorkerCopy, useWorkPath } from './WorkerOfflineAccess'
import './WorkerOffline.css'

const actions = { start: 'Inicio de trabajo', progress: 'Avance', complete: 'Finalización' }
const statuses: Record<QueueStatus, string> = {
  pending: 'Guardado aquí · por enviar', sending: 'Envío por confirmar', synced: 'Recibido por el municipio', retry: 'No se confirmó · vuelve a enviar',
  conflict: 'La orden cambió · revisa antes de enviar', attention: 'Requiere revisión',
}

export function WorkCopyTools({ queue = false }: { queue?: boolean }) {
  const user = useAccount()
  const connected = useNetworkHint()
  const localOwner = useLocalWorker()
  const workPath = useWorkPath()
  const owner = localOwner || user?.id || ''
  const scope = useMunicipalScope()
  const target = { owner, municipality: scope.id }
  const snapshot = useWorkerCopy(owner, scope.id)
  const controller = useRef<AbortController | null>(null)
  const [offlineShell, setOfflineShell] = useState(() => Boolean(navigator.serviceWorker?.controller))
  const [busy, setBusy] = useState('')
  const [feedback, setFeedback] = useState('')
  const [failure, setFailure] = useState('')
  useEffect(() => () => controller.current?.abort(), [owner, scope.id])
  useEffect(() => {
    const serviceWorker = navigator.serviceWorker
    if (!serviceWorker) return
    const refresh = () => setOfflineShell(Boolean(serviceWorker.controller))
    serviceWorker.addEventListener('controllerchange', refresh)
    refresh()
    return () => serviceWorker.removeEventListener('controllerchange', refresh)
  }, [])
  const pending = snapshot?.data?.queue.filter((item) => item.status !== 'synced') ?? []
  const firstByOrder = new Map<string, QueuedWork>()
  for (const item of pending) if (!firstByOrder.has(item.orderId)) firstByOrder.set(item.orderId, item)
  const ready = [...firstByOrder.values()].some(({ status }) => status === 'pending' || status === 'sending' || status === 'retry')
  const canSync = connected && Boolean(user?.emailVerified && user.id === owner)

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
  const step = offlineNextStep({ local: Boolean(localOwner), connected, downloaded: Boolean(meta), pending: pending.length, ready, revoked: Boolean(meta?.revoked), canSync })
  const pendingPhotos = pending.filter(item => item.photo).length
  const next = {
    revoked: 'Tu acceso fue retirado. No puedes enviar estos cambios; consulta al encargado municipal.',
    wait: 'Tus cambios están guardados aquí. Recupera la conexión e inicia sesión con la misma cuenta para enviarlos.',
    sync: 'Tienes cambios por enviar. Sincroniza para que el municipio pueda verlos.',
    review: 'Hay cambios que necesitan revisión. Abre la actividad indicada y compara con la orden vigente.',
    download: 'Antes de salir a campo, guarda los trabajos en este dispositivo.',
    'no-copy': 'No hay trabajos guardados. Conéctate e inicia sesión para descargarlos.',
    local: 'Abre un trabajo descargado y registra avances o la foto de reparación. No se enviarán hasta sincronizar.',
    prepared: 'Ya tienes una copia. Puedes abrirla ahora o seguir trabajando en línea.',
  }[step]
  const syncButton = (!localOwner || canSync) && <Button icon={Send} variant={step === 'sync' ? 'primary' : 'secondary'}
    disabled={Boolean(busy) || !canSync || !ready || Boolean(meta?.revoked)} onClick={() => void perform('Enviando cambios y fotografías…', async (signal) => {
      const result = await syncWorkerOrders(target, signal)
      return `${result.synced} actividades confirmadas por el servidor. ${result.remaining} cambios siguen pendientes o requieren revisión.`
        + (result.routesNeedRefresh ? ' No se pudo comprobar la vigencia de los itinerarios.' : '')
    })}>Enviar cambios y fotos al municipio</Button>
  return <div className={queue ? 'worker-sync' : undefined}>
    {queue && <>
      <section className="worker-sync-status" data-tone={busy ? 'busy' : pending.length || meta?.revoked || !meta ? 'pending' : 'ready'}>
        <span className="worker-sync-icon">{busy ? <RefreshCw /> : pending.length || !connected ? <CloudOff /> : <Cloud />}</span>
        <div><h2>{busy || (pending.length ? `${pending.length} cambios por enviar` : 'Sin cambios pendientes de envío')}</h2>
          <p role="status">{localOwner ? 'Copia del dispositivo' : connected ? 'Red disponible' : 'Sin conexión'}{meta?.syncedAt && <> · Último envío: <IncidentDate value={new Date(meta.syncedAt).toISOString()} /></>}</p>
        </div>{syncButton}
      </section>
      <ol className="worker-sync-flow">
        <li><Download size={18} /><div><strong>Guardar</strong><small>{meta ? 'Copia guardada' : 'Descarga tus órdenes'}</small></div></li>
        <li><Wrench size={18} /><div><strong>Trabajar</strong><small>Registra avances y fotos</small></div></li>
        <li><Send size={18} /><div><strong>Enviar</strong><small>Sincroniza al conectarte</small></div></li>
      </ol>
      <div className="worker-kpis worker-sync-kpis">
        <article><span><Download /></span><div><small>Trabajos guardados</small><b>{snapshot?.data?.orders.length ?? 0}</b></div></article>
        <article><span><RefreshCw /></span><div><small>Cambios pendientes</small><b>{pending.length}</b></div></article>
        <article><span><Camera /></span><div><small>Fotos por enviar</small><b>{pendingPhotos}</b></div></article>
      </div>
    </>}
    <div className={queue ? 'worker-sync-grid' : undefined}>
    <section className="card worker-copy offline-guide" aria-label="Trabajos sin conexión">
      <div className="worker-guide-heading"><div><h2>Trabajar sin internet</h2><p role="status">{localOwner ? 'Modo sin conexión · copia del dispositivo' : connected ? 'Red disponible · consulta en línea' : 'Sin conexión a la red'}</p></div></div>
      {!queue && <ol className="offline-steps"><li><strong>1. Guardar</strong><span>{meta ? 'Copia guardada' : 'Descarga tus trabajos antes de salir'}</span></li><li><strong>2. Trabajar</strong><span>Registra avances y foto en la copia local</span></li><li><strong>3. Enviar</strong><span>{pending.length ? `${pending.length} cambios por enviar` : 'Sin cambios pendientes'}</span></li></ol>}
      <div className="offline-next"><strong>Siguiente paso</strong><p role="status">{next}</p></div>
      {meta && <p>Última descarga: <IncidentDate value={new Date(meta.downloadedAt).toISOString()} /> · {snapshot?.data?.orders.length ?? 0} trabajos guardados{meta.syncedAt && <> · Último envío: <IncidentDate value={new Date(meta.syncedAt).toISOString()} /></>}</p>}
      {!localOwner && meta && !offlineShell && <p role="status">La copia está guardada, pero el navegador todavía no confirma que pueda abrir la aplicación sin internet. Recarga con conexión antes de salir a campo. No borres los datos del sitio.</p>}
      {!localOwner && meta && offlineShell && <p>La aplicación tiene una copia local disponible. Comprueba que abre sin conexión antes de salir a campo.</p>}
      <p><strong>{pending.length}</strong> cambios pendientes · <strong>{pendingPhotos}</strong> fotos pendientes de envío. Los cambios locales no modifican el estado del servidor hasta confirmarse.</p>
      <div className="button-row">
        {!localOwner && <Button variant={step === 'download' ? 'primary' : 'secondary'} disabled={Boolean(busy) || !connected || Boolean(pending.length) || !snapshot?.data} onClick={() => void perform('Descargando trabajos…', async (signal) => {
          await downloadWorkerCopy(target, scope.label, signal)
          return 'Copia guardada. Abre los trabajos descargados antes de salir a campo.'
        })}>{meta ? 'Actualizar copia de trabajos' : 'Guardar trabajos para usar sin internet'}</Button>}
        {!localOwner && pending.length > 0 && <p>Envía o revisa los cambios pendientes antes de actualizar la copia.</p>}
        {!localOwner && meta && !meta.revoked && <Link className={step === 'prepared' ? 'btn primary' : 'btn secondary'} to={paths.worker + '?copia=1'}>Abrir trabajos descargados</Link>}
        {localOwner && !queue && <Link className="btn secondary" to={workPath(paths.workerChanges)}>Ver cambios y fotos pendientes</Link>}
        {!queue && !localOwner && <Link className="btn secondary" to={paths.workerChanges}>Ver cambios y fotos pendientes</Link>}
        {!queue && syncButton}
      </div>
      {localOwner && connected && !canSync && <p>Usa «Comprobar sesión y conexión» para recuperar tu sesión antes de enviar.</p>}
      {queue && meta && <details><summary>Administrar almacenamiento de este dispositivo</summary><p>Eliminar la copia también descarta los cambios locales sin enviar.</p><Button variant="secondary" disabled={Boolean(busy)} onClick={removeCopy}>Eliminar copia local</Button></details>}
      {(busy || feedback) && <p role="status">{busy || feedback}</p>}
      <ErrorMessage error={failure || snapshot?.error || ''} />
    </section>
    {queue && <section className="card worker-copy" aria-labelledby="worker-changes-heading">
      <h2 id="worker-changes-heading">Actividad de este dispositivo</h2>
      {snapshot?.data?.queue.length ? <ul className="worker-offline-list">{snapshot.data.queue.map((item) => <li key={item.id}>
        <strong>{actions[item.input.action]}{item.input.action === 'progress' ? ` · ${item.input.progress} %` : ''}</strong>
        <p>{snapshot.data?.orders.find(({ order }) => order.id === item.orderId)?.incident.report?.title ?? 'Trabajo guardado'} · <IncidentDate value={new Date(item.createdAt).toISOString()} /></p>
        <p className="offline-activity-status">{statuses[item.status]}{item.photo && item.status !== 'synced' ? ' · Foto guardada en el dispositivo, aún sin confirmar' : ''}</p>
        {item.input.observation && <p>{item.input.observation}</p>}
        {item.message && <p>{item.message}</p>}
        <div className="button-row">
          <Link className="btn secondary" to={workPath(paths.job(item.orderId))}>{item.status === 'conflict' ? 'Revisar orden' : 'Ver orden'}</Link>
          {item.status !== 'synced' && <Button variant="secondary" disabled={Boolean(busy)} onClick={() => discard(item)}>Descartar</Button>}
        </div>
      </li>)}</ul> : <Empty>{snapshot ? 'No hay cambios guardados en este dispositivo.' : 'Abriendo cambios guardados…'}</Empty>}
    </section>}
    </div>
  </div>
}

export function WorkerChanges() {
  const { label } = useMunicipalScope()
  const workPath = useWorkPath()
  return <main className="worker-page">
    <div className="worker-sync-heading"><Link className="worker-back" to={workPath(paths.worker)}>Volver a mis trabajos</Link>
      <h1>Cambios pendientes</h1><p>{label}</p></div>
    <WorkCopyTools queue />
  </main>
}
