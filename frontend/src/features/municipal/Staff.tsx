import { useMunicipalScope } from '../../app/access'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty } from '../../components/ui'
import { municipalIncidents, countOf } from '../../services/incidents'
import { Link } from 'react-router-dom'
import { paths } from '../../app/routes'
import { authed, type Staff as StaffMember } from '../../services/connectedAccount'
import { PersonnelInvitations, useAdministrativeAction } from '../administration/PersonnelInvitations'
import { QueryContent } from '../incidents/IncidentUi'
import { Crews } from './Crews'

export function Staff() {
  const { id, availability } = useMunicipalScope()
  return <MunicipalStaff key={id} id={id} enabled={availability === 'active'} />
}

function MunicipalStaff({ id, enabled }: { id: string; enabled: boolean }) {
  const scope = '/identity/municipalities/' + encodeURIComponent(id)
  const staff = useApiQuery(scope, (signal) => authed<StaffMember[]>(scope + '/staff', 'GET', undefined, signal))
  const overview = useApiQuery(id, (signal) => municipalIncidents.overview(id, signal))
  const action = useAdministrativeAction(staff.retry)

  function change(member: StaffMember, value: string, label: string) {
    if (!window.confirm(`¿${label} el acceso de ${member.name} ${member.surname} en este municipio?`)) return
    void action.perform(async () => {
      await authed(scope + '/workers/' + member.userId, 'POST', { action: value })
      return 'Permiso de trabajador actualizado.'
    })
  }

  return <main className="admin-content muni-staff">
    <div className="admin-toolbar"><h2>Personal y equipos de reparación</h2><Link className="btn secondary" to={paths.orders}>Consultar Órdenes</Link></div>
    <nav className="muni-section-nav" aria-label="Apartados de personal y equipos">
      <a href="#trabajadores">Trabajadores</a><a href="#incorporar-trabajador">Invitaciones</a>
      {staff.state.status === 'success' && <a href="#equipos">Cuadrillas</a>}
    </nav>
    <section id="trabajadores" className="card system-admin-section muni-panel">
      <div className="admin-toolbar"><h2>Trabajadores incorporados</h2><Button variant="secondary" onClick={staff.retry}>Actualizar trabajadores</Button></div>
      {action.feedback}
      <QueryContent query={staff} loading="Cargando trabajadores…">{(allMembers) => { const members = allMembers.filter(member => member.role === 'worker'); return members.length
        ? <div className="table-wrap"><table>
          <thead><tr><th scope="col">Nombre</th><th scope="col">Correo</th><th scope="col">Estado</th><th scope="col">Órdenes</th><th scope="col">Permisos</th></tr></thead>
          <tbody>{members.map((member) => <tr key={member.userId}>
            <td>{member.name} {member.surname}</td><td>{member.email}</td>
            <td><Badge tone={member.isSuspended ? 'gray' : 'green'}>{member.isSuspended ? 'Suspendido' : 'Activo'}</Badge></td>
            <td><WorkerCounts counts={overview.state.status === "success" ? overview.state.data.workers.find((row) => row.workerId === member.userId)?.statuses ?? [] : undefined} /></td>
            <td><div className="button-row">
              <Button variant="secondary" disabled={action.busy} onClick={() =>
                change(member, member.isSuspended ? 'resume' : 'suspend', member.isSuspended ? 'Reactivar' : 'Suspender')}>
                {member.isSuspended ? 'Reactivar' : 'Suspender'}
              </Button>
              <Button variant="secondary" disabled={action.busy} onClick={() => change(member, 'revoke', 'Revocar')}>Revocar</Button>
            </div></td>
          </tr>)}</tbody>
        </table></div> : <Empty>No hay trabajadores incorporados. Envía una invitación y espera a que la persona la acepte.</Empty>}}</QueryContent>
    </section>
    <div id="incorporar-trabajador"><PersonnelInvitations municipalities={[]} workerScope={id} workerEnabled={enabled} /></div>
    {staff.state.status === "success" && <div id="equipos"><Crews municipality={id} staff={staff.state.data} refreshStaff={staff.retry} enabled={enabled} /></div>}
  </main>
}
function WorkerCounts({ counts }: { counts?: import('../../services/incidents').CountByKey[] }) {
  if (!counts) return <span>Resumen no disponible</span>
  return <span>{countOf(counts, 'Assigned')} pendientes · {countOf(counts, 'InProgress')} en proceso · {countOf(counts, 'Completed')} finalizadas</span>
}
