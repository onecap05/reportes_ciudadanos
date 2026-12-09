import { createContext, useContext, useEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { LocalMunicipalScope, RequireRole } from '../../app/access'
import { useNetworkHint } from '../../app/pwa'
import { useApiQuery } from '../../app/useApiQuery'
import { paths } from '../../app/routes'
import { Button, Empty, ErrorMessage } from '../../components/ui'
import { ScopeSelect } from '../../layouts/PortalLayouts'
import { closeOfflineReports, offlineOwnerKey, offlineReportOwner, restoreSession, useAccount } from '../../services/connectedAccount'
import { listWorkerCopies, readWorkerCopy, restrictWorkerCopy, watchWorkerCopies } from '../../services/workerOfflineStore'

const LocalWorker = createContext('')
export function useLocalWorker() { return useContext(LocalWorker) }
export function useWorkPath() {
  const local = useLocalWorker()
  const manual = new URLSearchParams(useLocation().search).get('copia') === '1'
  return (path: string) => local && manual ? path + '?copia=1' : path
}

export function useWorkerCopy(owner: string, municipality: string) {
  const [state, setState] = useState<{ key: string; data?: Awaited<ReturnType<typeof readWorkerCopy>>; error?: string }>()
  const key = owner + '/' + municipality
  useEffect(() => {
    if (!owner || !municipality) return
    let sequence = 0
    let active = true
    function refresh() {
      const version = ++sequence
      void readWorkerCopy({ owner, municipality }).then((data) => {
        if (active && sequence === version) setState({ key, data })
      }, () => {
        if (active && sequence === version) setState({ key, error: 'No se pudo leer el almacenamiento de cuadrillas.' })
      })
    }
    const unwatch = watchWorkerCopies((scope) => {
      if (scope.owner === owner && scope.municipality === municipality) refresh()
    })
    refresh()
    return () => { active = false; unwatch() }
  }, [key, owner, municipality])
  return state?.key === key ? state : undefined
}

export function WorkerAccess({ offline = false }: { offline?: boolean }) {
  const user = useAccount()
  const connected = useNetworkHint()
  const { search } = useLocation()
  const scopes = user?.municipalRoles
  const owner = user?.id
  useEffect(() => {
    if (!connected || !owner || !scopes) return
    void listWorkerCopies(owner).then(async (copies) => {
      for (const copy of copies) {
        if (!copy.revoked && !scopes.some((role) => role.role === 'worker' && role.municipalityId === copy.municipality))
          await restrictWorkerCopy(copy)
      }
    }).catch(() => {})
  }, [connected, owner, scopes])
  if (offline) return <OfflineWorkerAccount />
  if (user?.emailVerified && (!connected || new URLSearchParams(search).get('copia') === '1'))
    return <OfflineScopes key={user.id} owner={user.id}
      authorized={user.municipalRoles.filter(({ role }) => role === 'worker').map(({ municipalityId }) => municipalityId)} />
  return <RequireRole role="worker" />
}

function OfflineWorkerAccount() {
  const [owner, setOwner] = useState(offlineReportOwner)
  const [initial] = useState(owner)
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === offlineOwnerKey || event.key === null) setOwner(offlineReportOwner())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  return <>
    <div className="page-shell button-row">
      <Button onClick={() => void restoreSession()}>Comprobar sesión y conexión</Button><p>Si volviste a tener internet, recupera tu sesión para enviar los cambios guardados.</p>
      {owner && owner === initial && <Button variant="secondary" onClick={() => { closeOfflineReports(); setOwner('') }}>
        Cerrar acceso local
      </Button>}
    </div>
    {owner && owner === initial ? <OfflineScopes owner={owner} /> : <main className="page-shell">
      <Empty>Conéctate e inicia sesión como trabajador para abrir tus trabajos descargados.</Empty>
    </main>}
  </>
}

function OfflineScopes({ owner, authorized }: { owner: string; authorized?: string[] }) {
  const [selected, select] = useState('')
  const query = useApiQuery(owner, () => listWorkerCopies(owner))
  const connected = useNetworkHint()
  const { pathname, search } = useLocation()
  if (query.state.status === 'loading') return <main className="page-shell"><Empty>Abriendo trabajos descargados…</Empty></main>
  if (query.state.status === 'error') return <main className="page-shell">
    <ErrorMessage error="No se pudo acceder a las copias locales." /><Button onClick={query.retry}>Reintentar</Button>
  </main>
  const options = query.state.data.filter(({ municipality }) => !authorized || authorized.includes(municipality))
    .map(({ municipality, label }) => ({ id: municipality, label }))
  const current = options.find(({ id }) => id === selected) ?? options[0]
  if (!current) return <main className="page-shell"><Empty>Descarga tus trabajos con conexión antes de utilizar esta vista.</Empty></main>
  return <LocalWorker.Provider value={owner}>
    <LocalMunicipalScope value={{ ...current, options, select }}>
      <div className="page-shell button-row">
        <span role="status">{connected ? 'Copia local · la red está disponible' : 'Sin internet · estás usando la copia guardada'}</span>
        <ScopeSelect />
        {new URLSearchParams(search).has('copia') && connected && <><Link to={pathname}>Volver a la consulta en línea</Link><Link className="btn secondary" to={paths.workerChanges}>Ir a enviar cambios al municipio</Link></>}
      </div>
      <Outlet key={current.id} />
    </LocalMunicipalScope>
  </LocalWorker.Provider>
}
