import { useMunicipalScope } from '../../app/access'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty } from '../../components/ui'
import { authed, type Staff as StaffMember } from '../../services/connectedAccount'
import { PersonnelInvitations, useAdministrativeAction } from '../administration/PersonnelInvitations'
import { QueryContent } from '../incidents/IncidentUi'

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
  const scope = '/identity/municipalities/' + encodeURIComponent(id)
  const staff = useApiQuery(scope, (signal) => authed<StaffMember[]>(scope + '/staff', 'GET', undefined, signal))
  const action = useAdministrativeAction(staff.retry)

  function change(member: StaffMember, value: string, label: string) {
    if (!window.confirm(`¿${label} el acceso de ${member.name} ${member.surname} en este municipio?`)) return
    void action.perform(async () => {
      await authed(scope + '/workers/' + member.userId, 'POST', { action: value })
      return 'Permiso de trabajador actualizado.'
    })
  }

  return <main className="admin-content system-admin-main">
    <h1>Personal municipal</h1>
    <section className="card system-admin-section">
      <h2>Trabajadores</h2>
      {action.feedback}
      <QueryContent query={staff} loading="Cargando trabajadores…">{(members) => members.length
        ? <div className="table-wrap"><table>
          <thead><tr><th scope="col">Nombre</th><th scope="col">Correo</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr></thead>
          <tbody>{members.map((member) => <tr key={member.userId}>
            <td>{member.name} {member.surname}</td><td>{member.email}</td>
            <td><Badge tone={member.isSuspended ? 'gray' : 'green'}>{member.isSuspended ? 'Suspendido' : 'Activo'}</Badge></td>
            <td><div className="button-row">
              <Button variant="secondary" disabled={action.busy} onClick={() =>
                change(member, member.isSuspended ? 'resume' : 'suspend', member.isSuspended ? 'Reactivar' : 'Suspender')}>
                {member.isSuspended ? 'Reactivar' : 'Suspender'}
              </Button>
              <Button variant="secondary" disabled={action.busy} onClick={() => change(member, 'revoke', 'Revocar')}>Revocar</Button>
            </div></td>
          </tr>)}</tbody>
        </table></div> : <Empty>No hay trabajadores incorporados en este municipio.</Empty>}</QueryContent>
    </section>
    <PersonnelInvitations municipalities={[]} workerScope={id} />
  </main>
}