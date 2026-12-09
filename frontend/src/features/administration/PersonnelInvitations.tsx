import { useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty, ErrorMessage, Logo, ThemeButton, errorText } from '../../components/ui'
import { authed, staffPortals, updateAccount, useAccount, type Profile } from '../../services/connectedAccount'
import { IncidentDate, PageControls, QueryContent } from '../incidents/IncidentUi'
import './adminClarity.css'

export type Municipality = { id: string; name: string; stateCode: string; municipalityCode: string; isActive: boolean }
type Invitation = { id: string; municipalityId: string; email: string; expiresAt: string
  status: 'pending' | 'accepted' | 'expired' | 'revoked'; delivery: 'pending' | 'smtp-accepted' | 'failed' }
const states = { pending: 'Pendiente de aceptación', accepted: 'Aceptada', expired: 'Vencida', revoked: 'Cancelada' }
const statusTones = { pending: 'orange', accepted: 'green', expired: 'red', revoked: 'gray' }
const nextStep = {
  pending: 'La persona debe abrir el correo y aceptar el acceso.',
  accepted: 'La persona aceptó la invitación. Consulta sus permisos actuales en el listado de personal.',
  expired: 'El enlace ya no sirve. Reenvía la invitación si todavía necesita acceso.',
  revoked: 'El enlace fue invalidado; no permite aceptar la invitación.',
}
const delivery = { pending: 'Envío sin confirmar', 'smtp-accepted': 'Correo enviado al servidor de correo', failed: 'Falló el envío' }

export function useAdministrativeAction(after: () => void = () => {}) {
  const guard = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  async function perform(action: () => Promise<string>) {
    if (guard.current) return
    guard.current = true
    setBusy(true); setError(''); setMessage('')
    try { setMessage(await action()); after() }
    catch (failure) { setError(errorText(failure)) }
    finally { guard.current = false; setBusy(false) }
  }
  return { busy, perform, feedback: <><ErrorMessage error={error} />{message && <p role="status">{message}</p>}</> }
}

export function PersonnelInvitations({ municipalities, workerScope, workerEnabled = true, initialMunicipality = '' }: { municipalities: Municipality[]; workerScope?: string; workerEnabled?: boolean; initialMunicipality?: string }) {
  const [email, setEmail] = useState('')
  const [selected, select] = useState(initialMunicipality)
  const [offset, move] = useState(0)
  const root = workerScope ? `/identity/municipalities/${encodeURIComponent(workerScope)}/invitations` : '/identity/admin/invitations'
  const municipality = workerScope ?? selected
  const listParams = new URLSearchParams({ offset: String(offset) })
  if (!workerScope && municipality) listParams.set('municipalityId', municipality)
  const list = useApiQuery(root + '?' + listParams, (signal) => authed<Invitation[]>(root + '?' + listParams, 'GET', undefined, signal))
  const action = useAdministrativeAction(list.retry)
  const canInvite = workerScope ? workerEnabled : municipalities.some(item => item.id === municipality && item.isActive)
  const name = (id: string) => municipalities.find((item) => item.id === id)?.name ?? 'Municipio de la invitación'
  const sent = (item: Invitation) => item.delivery === 'smtp-accepted'
    ? 'Invitación enviada al servidor de correo. La persona debe abrir el enlace y aceptarlo; revisa el estado abajo.' : 'La entrega del correo aún no está confirmada. Si no llega, utiliza Reenviar.'
  function invite(event: FormEvent) {
    event.preventDefault()
    if (!canInvite) return
    void action.perform(async () => {
      const item = await authed<Invitation>(root, 'POST', { email, municipalityId: municipality })
      setEmail('')
      return sent(item)
    })
  }
  return <section className="card system-admin-section">
    <h2>{workerScope ? '1. Invitar trabajador' : 'Invitar encargado municipal'}</h2>
    <p>{workerScope ? 'Escribe el correo de la persona que hará reparaciones. Recibirá un enlace para crear o usar su cuenta y aceptar el acceso. Después aparecerá en Trabajadores.' : 'Invita a la persona que organizará la atención del municipio. Debe aceptar el enlace con su propio correo verificado.'}</p>
    {workerScope && !workerEnabled && <p role="status">No puedes enviar invitaciones hasta que el municipio esté activo. Consulta el aviso al inicio de la página.</p>}
    <form className="system-admin-fields" onSubmit={invite}>
      {!workerScope && <label>Municipio<select required value={selected} onChange={(event) => { move(0); select(event.target.value) }}>
        <option value="">Selecciona un municipio activo</option>
        {municipalities.filter((item) => item.isActive).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>}
      <label>Correo de la persona que recibirá el acceso<input placeholder="nombre@correo.com" type="email" disabled={!!workerScope && !workerEnabled} required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <Button type="submit" disabled={!canInvite || action.busy}>{action.busy ? 'Enviando…' : 'Enviar invitación por correo'}</Button>
    </form>
    {action.feedback}
    <details className="admin-invitation-help" open><summary>¿Qué debe hacer la persona invitada?</summary><ol>
      <li>Abrir el enlace que recibió por correo electrónico.</li>
      <li>Iniciar sesión con ese mismo correo. Si no tiene cuenta, crearla y verificar su dirección de correo; después volver al enlace de invitación.</li>
      <li>Presionar Aceptar invitación. A partir de ese momento podrá entrar al portal que le corresponde.</li>
    </ol><p>Enviar el correo no concede acceso por sí solo. Actualiza las invitaciones para comprobar la aceptación.</p></details>
    <div className="admin-toolbar"><h3>{!workerScope && municipality ? `Invitaciones de ${name(municipality)}` : 'Invitaciones enviadas'}</h3><Button variant="secondary" onClick={list.retry}>Actualizar invitaciones</Button></div>
    <QueryContent query={list} loading="Cargando invitaciones…">{(items) => <>
      {items.length ? <div className="table-wrap"><table>
        <thead><tr><th scope="col">Correo</th>{!workerScope && <th scope="col">Municipio</th>}
          <th scope="col">Estado y siguiente paso</th><th scope="col">Vencimiento del enlace</th><th scope="col">Acciones</th></tr></thead>
        <tbody>{items.slice(0, 50).map((item) => <tr key={item.id}>
          <td>{item.email}</td>{!workerScope && <td>{name(item.municipalityId)}</td>}
          <td><Badge tone={statusTones[item.status]}>{states[item.status]}</Badge><p className="admin-invitation-next">{nextStep[item.status]}</p><small>Correo: {delivery[item.delivery]}{item.status === 'pending' && item.delivery === 'failed' ? ' · Reenvía la invitación.' : ''}</small></td>
          <td>{item.status === 'accepted' || item.status === 'revoked' ? 'No aplica' : <IncidentDate value={item.expiresAt} />}</td>
          <td>{(item.status === 'pending' || item.status === 'expired') && <div className="button-row">
            <Button variant="secondary" disabled={action.busy || (!!workerScope && !workerEnabled)} onClick={() => void action.perform(async () =>
              sent(await authed<Invitation>(`${root}/${item.id}/resend`, 'POST')))}>Reenviar</Button>
            <Button variant="secondary" disabled={action.busy} onClick={() => {
              if (window.confirm('¿Cancelar la invitación e invalidar el enlace?'))
                void action.perform(async () => { await authed(`${root}/${item.id}`, 'DELETE'); return 'Invitación cancelada.' })
            }}>Cancelar invitación</Button>
          </div>}{(item.status === 'accepted' || item.status === 'revoked') && <span>Sin acciones sobre el enlace</span>}</td>
        </tr>)}</tbody>
      </table></div> : <Empty>Todavía no hay invitaciones.</Empty>}
      <PageControls offset={offset} next={items.length > 50 ? offset + 50 : null} move={move} limit={50} />
    </>}</QueryContent>
  </section>
}

export function AcceptInvitation() {
  const user = useAccount()
  const { pathname, hash } = useLocation()
  const navigate = useNavigate()
  const action = useAdministrativeAction()
  const [accepted, setAccepted] = useState(false)
  const match = /^#([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.([\da-f]{64})$/i.exec(hash)
  return <main className="page-shell">
    <header className="system-admin-heading"><Logo /><ThemeButton /></header>
    <section className="card system-admin-section">
      <h1>Aceptar invitación</h1>
      {accepted ? <><p>Tu acceso fue habilitado.</p><Link className="btn primary" to={paths.portals}>Abrir mis portales</Link></>
        : !match ? <p>Abre el enlace completo que recibiste por correo.</p> : <>
          <p>Para obtener acceso, inicia sesión con el mismo correo que recibió la invitación y confirma la aceptación. Si todavía no tienes cuenta, regístrate, verifica tu correo y vuelve a abrir el enlace original.</p>
          {user ? <>
            <p>Cuenta actual <strong>{user.email}</strong></p>
            <Button disabled={action.busy} onClick={() => void action.perform(async () => {
              await authed('/identity/invitations/accept', 'POST', { id: match[1], token: match[2] })
              setAccepted(true)
              navigate(pathname, { replace: true })
              updateAccount(await authed<Profile>('/identity/me'))
              return 'Invitación aceptada.'
            })}>Aceptar invitación</Button>
          </> : <div className="button-row">
            <Link className="btn primary" to={paths.login} state={{ returnTo: pathname + hash }}>Iniciar sesión</Link>
            <a className="btn secondary" href={paths.register} target="_blank" rel="noopener noreferrer">Crear cuenta</a>
            <a className="btn secondary" href="/verificar-correo" target="_blank" rel="noopener noreferrer">Verificar correo</a>
          </div>}
        </>}
      {action.feedback}
    </section>
  </main>
}

export function PortalChoices() {
  const user = useAccount()
  if (!user) return null
  const labels = { admin: 'Preparar municipios', municipal: 'Gestionar problemas y personal', worker: 'Consultar mis reparaciones' }
  const descriptions = { admin: 'Habilita municipios y designa encargados.', municipal: 'Revisa problemas, organiza equipos y supervisa reparaciones.', worker: 'Consulta trabajos asignados, ubicaciones y avances.' }
  return <main className="page-shell">
    <header className="system-admin-heading"><Logo /><ThemeButton /></header>
    <section className="card system-admin-section">
      <h1>¿Qué quieres hacer?</h1>
      <div className="guided-task-grid">
        {staffPortals(user).map((portal) => <Link className="card guided-task" key={portal} to={paths[portal]}><h2>{labels[portal]}</h2><p>{descriptions[portal]}</p><span>Abrir →</span></Link>)}
        {staffPortals(user).length === 0 && <Link className="btn secondary" to={paths.citizen}>Ir a mi portal</Link>}
      </div>
    </section>
  </main>
}
