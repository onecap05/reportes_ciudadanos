import { useState, type FormEvent } from 'react'
import { useMunicipalScope } from '../../app/access'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { authed, updateAccount, useAccount, type MunicipalRole, type Profile, type Staff as StaffMember } from '../../services/connectedAccount'

export function Crews() {
  return <main className="admin-content">
    <div className="admin-toolbar"><div><h2>Cuadrillas</h2><p>Organiza los equipos de trabajo del municipio.</p></div><Button disabled>Nueva cuadrilla</Button></div>
    <section className="card profile-form"><Empty>La gestión de cuadrillas y sus integrantes estará disponible próximamente.</Empty></section>
  </main>
}

export function Staff() {
  const { id } = useMunicipalScope()
  return <MunicipalStaff key={id} id={id} />
}

function MunicipalStaff({ id }: { id: string }) {
  const user = useAccount()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<MunicipalRole>('worker')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const url = `/identity/municipalities/${id}/staff`
  const staff = useApiQuery(id, (signal) => authed<StaffMember[]>(url, 'GET', undefined, signal))

  async function change(action: () => Promise<unknown>, success: string) {
    setBusy(true)
    setError('')
    setMessage('')
    try { await action(); setMessage(success); staff.retry() }
    catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }

  function grant(event: FormEvent) {
    event.preventDefault()
    void change(async () => {
      await authed(url, 'POST', { email: email.trim(), role })
      if (email.trim().toLowerCase() === user?.email.toLowerCase()) updateAccount(await authed<Profile>('/identity/me'))
      setEmail('')
    }, 'Permiso asignado.')
  }

  return <main className="admin-content">
    <div className="admin-toolbar"><div><h2>Personal municipal</h2><p>Permisos de cuentas verificadas en este municipio.</p></div></div>
    <ErrorMessage error={error} />
    {message && <p role="status">{message}</p>}
    <section className="card incident-list-panel">
      {staff.state.status === 'loading' && <Empty>Cargando personal…</Empty>}
      {staff.state.status === 'error' && <>
        <ErrorMessage error={errorText(staff.state.error)} /><Button variant="secondary" onClick={staff.retry}>Reintentar</Button>
      </>}
      {staff.state.status === 'success' && (
        staff.state.data.length ? <div className="table-wrap"><table>
          <thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Acciones</th></tr></thead>
          <tbody>{staff.state.data.map((member) => <tr key={member.userId + member.role}>
            <td>{member.name} {member.surname}</td><td>{member.email}</td><td>{member.role === 'municipal' ? 'Administrador municipal' : 'Trabajador'}</td>
            <td><Button variant="secondary" disabled={busy} onClick={() => {
              if (!window.confirm('¿Revocar este permiso municipal?')) return
              void change(async () => {
                await authed(`${url}/${member.userId}/roles/${member.role}`, 'DELETE')
                if (member.userId === user?.id) updateAccount(await authed<Profile>('/identity/me'))
              }, 'Permiso revocado.')
            }}>Revocar</Button></td>
          </tr>)}</tbody>
        </table></div> : <Empty>No hay permisos municipales que mostrar.</Empty>
      )}
    </section>
    <form className="card profile-form" onSubmit={grant}>
      <h2>Asignar permiso</h2>
      <label>Correo de cuenta existente<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>Rol<select value={role} onChange={(event) => setRole(event.target.value as MunicipalRole)}>
        <option value="worker">Trabajador</option><option value="municipal">Administrador municipal</option>
      </select></label>
      <Button type="submit" disabled={busy || staff.state.status !== 'success'}>Asignar rol</Button>
    </form>
  </main>
}
