import { useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty, ErrorMessage, Logo, ThemeButton, errorText } from '../../components/ui'
import { authed, staffPortals, updateAccount, useAccount, type Profile } from '../../services/connectedAccount'
import { IncidentDate, PageControls, QueryContent } from '../incidents/IncidentUi'

export type Municipality = { id: string; name: string; stateCode: string; municipalityCode: string; isActive: boolean }
type Invitation = { id: string; municipalityId: string; email: string; expiresAt: string
  status: 'pending' | 'accepted' | 'expired' | 'revoked'; delivery: 'pending' | 'smtp-accepted' | 'failed' }
const states = { pending: 'Pendiente de aceptación', accepted: 'Aceptada por el destinatario', expired: 'Vencida', revoked: 'Revocada' }
const delivery = { pending: 'Envío sin confirmar', 'smtp-accepted': 'Entrega aceptada por SMTP', failed: 'Falló el envío' }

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

export function PersonnelInvitations({ municipalities, workerScope }: { municipalities: Municipality[]; workerScope?: string }) {
  const [email, setEmail] = useState('')
  const [selected, select] = useState('')
  const [offset, move] = useState(0)
  const root = workerScope ? `/identity/municipalities/${encodeURIComponent(workerScope)}/invitations` : '/identity/admin/invitations'
  const list = useApiQuery(root + offset, (signal) => authed<Invitation[]>(root + '?offset=' + offset, 'GET', undefined, signal))
  const action = useAdministrativeAction(list.retry)
  const municipality = workerScope ?? selected
  const name = (id: string) => municipalities.find((item) => item.id === id)?.name ?? 'Municipio de la invitación'
  const sent = (item: Invitation) => item.delivery === 'smtp-accepted'
    ? 'El servidor de correo aceptó la invitación.' : 'La invitación sigue pendiente. Reintenta el envío cuando el correo esté disponible.'
  function invite(event: FormEvent) {
    event.preventDefault()
    void action.perform(async () => {
      const item = await authed<Invitation>(root, 'POST', { email, municipalityId: municipality })
      setEmail('')
      return sent(item)
    })
  }
  return <section className="card system-admin-section">
    <h2>{workerScope ? 'Registrar trabajador' : 'Invitar encargado'}</h2>
    <form className="system-admin-fields" onSubmit={invite}>
      {!workerScope && <label>Municipio<select required value={selected} onChange={(event) => select(event.target.value)}>
        <option value="">Selecciona un municipio activo</option>
        {municipalities.filter((item) => item.isActive).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>}
      <label>Correo electrónico<input type="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <Button type="submit" disabled={!municipality || action.busy}>Enviar invitación</Button>
    </form>
    {action.feedback}
    <h3>Invitaciones</h3>
    <QueryContent query={list} loading="Cargando invitaciones…">{(items) => <>
      {items.length ? <div className="table-wrap"><table>
        <thead><tr><th scope="col">Correo</th>{!workerScope && <th scope="col">Municipio</th>}
          <th scope="col">Estado</th><th scope="col">Vencimiento</th><th scope="col">Acciones</th></tr></thead>
        <tbody>{items.slice(0, 50).map((item) => <tr key={item.id}>
          <td>{item.email}</td>{!workerScope && <td>{name(item.municipalityId)}</td>}
          <td><Badge tone={item.status === 'accepted' ? 'green' : 'gray'}>{states[item.status]}</Badge><p>{delivery[item.delivery]}</p></td>
          <td><IncidentDate value={item.expiresAt} /></td>
          <td>{(item.status === 'pending' || item.status === 'expired') && <div className="button-row">
            <Button variant="secondary" disabled={action.busy} onClick={() => void action.perform(async () =>
              sent(await authed<Invitation>(`${root}/${item.id}/resend`, 'POST')))}>Reenviar</Button>
            <Button variant="secondary" disabled={action.busy} onClick={() => {
              if (window.confirm('¿Cancelar la invitación e invalidar el enlace?'))
                void action.perform(async () => { await authed(`${root}/${item.id}`, 'DELETE'); return 'Invitación cancelada.' })
            }}>Cancelar invitación</Button>
          </div>}</td>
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
          <p>Usa una cuenta activa y verificada con el mismo correo que recibió la invitación.</p>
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
  const labels = { admin: 'Administración general', municipal: 'Panel municipal', worker: 'Portal de cuadrillas' }
  return <main className="page-shell">
    <header className="system-admin-heading"><Logo /><ThemeButton /></header>
    <section className="card system-admin-section">
      <h1>Elige tu portal</h1>
      <div className="button-row">
        {staffPortals(user).map((portal) => <Link className="btn primary" key={portal} to={paths[portal]}>{labels[portal]}</Link>)}
        {staffPortals(user).length === 0 && <Link className="btn secondary" to={paths.citizen}>Ir a mi portal</Link>}
      </div>
    </section>
  </main>
}
