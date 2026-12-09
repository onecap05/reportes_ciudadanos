import { useState, type FormEvent } from 'react'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Button, Empty } from '../../components/ui'
import { authed, type Staff } from '../../services/connectedAccount'
import { useAdministrativeAction } from '../administration/PersonnelInvitations'
import { IncidentDate, QueryContent } from '../incidents/IncidentUi'
import './crews.css'

type Crew = { id: string; name: string; leaderId: string; memberIds: string[]; isActive: boolean; revision: number; updatedAt: string }

export function Crews({ municipality, staff, refreshStaff, enabled }: { municipality: string; staff: Staff[]; refreshStaff: () => void; enabled: boolean }) {
  const root = `/incidents/municipalities/${encodeURIComponent(municipality)}/crews`
  const query = useApiQuery(root, (signal) => authed<Crew[]>(root, 'GET', undefined, signal))
  const [editing, setEditing] = useState<Crew | 'new' | null>(null)
  const action = useAdministrativeAction(() => { setEditing(null); query.retry() })
  const active = staff.filter(member => member.role === 'worker' && !member.isSuspended)
  const nameOf = (id: string) => {
    const member = staff.find(item => item.userId === id)
    return member ? `${member.name} ${member.surname}${member.isSuspended ? ' (suspendido)' : ''}` : 'Trabajador no disponible'
  }
  return <section className="card system-admin-section crew-section">
    <div className="admin-toolbar"><div><h2>3. Cuadrillas de reparación</h2><p>Organiza equipos y responsables de trabajo.</p></div>
      <Button disabled={action.busy || !active.length || !enabled} onClick={() => setEditing('new')}>Crear cuadrilla</Button></div>
    {!enabled && <p role="status">Activa o cambia el municipio antes de crear cuadrillas. Consulta el aviso al inicio de la página.</p>}
    {enabled && !active.length && <div className="crew-form">
      <h3>Primero incorpora a tu personal</h3>
      <p>Todavía no hay trabajadores habilitados para elegir. Envía una invitación y, cuando la acepten, actualiza el listado.</p>
      <div className="button-row">
        <Button onClick={() => {
          const target = document.getElementById('incorporar-trabajador')
          target?.scrollIntoView({ block: 'start' })
          target?.querySelector<HTMLInputElement>('input[type="email"]')?.focus({ preventScroll: true })
        }}>Invitar trabajador</Button>
        <Button variant="secondary" onClick={refreshStaff}>Actualizar trabajadores</Button>
      </div>
    </div>}
    {action.feedback}
    {enabled && editing && <CrewForm key={editing === 'new' ? 'new' : editing.id + ':' + editing.revision}
      crew={editing === 'new' ? null : editing} active={active} busy={action.busy} close={() => setEditing(null)}
      save={(data) => void action.perform(async () => {
        await authed(editing === 'new' ? root : `${root}/${editing.id}`, editing === 'new' ? 'POST' : 'PUT', data)
        return editing === 'new' ? 'Cuadrilla creada.' : 'Cuadrilla actualizada.'
      })} />}
    <QueryContent query={query} loading="Cargando cuadrillas…">{crews => crews.length ?
      <div className="crew-grid">{crews.map(crew => <article className="crew-card" key={crew.id}>
        <div className="crew-title"><h3>{crew.name}</h3><Badge tone={crew.isActive ? 'green' : 'gray'}>{crew.isActive ? 'Activa' : 'Suspendida'}</Badge></div>
        <p><strong>Responsable:</strong> {nameOf(crew.leaderId)}</p>
        <p><strong>Integrantes ({crew.memberIds.length})</strong></p>
        <ul>{crew.memberIds.map(id => <li key={id}>{nameOf(id)}</li>)}</ul>
        <small>Actualizada <IncidentDate value={crew.updatedAt} /></small>
        <CrewHistory root={root} crew={crew} nameOf={nameOf} />
        <div className="button-row"><Button variant="secondary" disabled={action.busy || !enabled} onClick={() => setEditing(crew)}>Editar</Button>
          <Button variant="secondary" disabled={action.busy || !enabled} onClick={() => {
            if (!window.confirm(`¿${crew.isActive ? 'Suspender' : 'Reactivar'} ${crew.name}?`)) return
            void action.perform(async () => {
              await authed(`${root}/${crew.id}/state`, 'POST', { isActive: !crew.isActive, revision: crew.revision })
              return crew.isActive ? 'Cuadrilla suspendida.' : 'Cuadrilla reactivada.'
            })
          }}>{crew.isActive ? 'Suspender' : 'Reactivar'}</Button></div>
      </article>)}</div> : <Empty>Todavía no hay cuadrillas en este municipio.</Empty>}</QueryContent>
  </section>
}

type CrewInput = { name: string; leaderId: string; memberIds: string[]; revision: number }
function CrewForm({ crew, active, busy, close, save }: { crew: Crew | null; active: Staff[]; busy: boolean; close: () => void; save: (input: CrewInput) => void }) {
  const [name, setName] = useState(crew?.name ?? '')
  const [members, setMembers] = useState(() => (crew?.memberIds ?? (!crew && active.length === 1 ? [active[0].userId] : [])).filter(id => active.some(member => member.userId === id)))
  const [leader, setLeader] = useState(crew?.leaderId ?? (active.length === 1 ? active[0].userId : ''))
  const valid = Boolean(name.trim() && members.includes(leader) && members.length <= 100 && members.every(id => active.some(member => member.userId === id)))
  function submit(event: FormEvent) {
    event.preventDefault()
    if (valid && !busy) save({ name: name.trim(), leaderId: leader, memberIds: members, revision: crew?.revision ?? 0 })
  }
  return <form className="crew-form" onSubmit={submit}>
    <h3>{crew ? 'Editar cuadrilla' : 'Nueva cuadrilla'}</h3>
    {crew && crew.memberIds.some(id => !active.some(member => member.userId === id)) && <p>Los integrantes que ya no están activos se excluirán al guardar.</p>}
    <label>1. Nombre del equipo<input placeholder="Ej. Mantenimiento de calles" required maxLength={80} value={name} onChange={event => setName(event.target.value)} /></label>
    <fieldset><legend>2. ¿Quiénes integran el equipo?</legend><div className="crew-members">{active.map(member => <label key={member.userId}>
      <input type="checkbox" checked={members.includes(member.userId)} onChange={event => {
        if (event.target.checked) setMembers(old => [...old, member.userId])
        else { setMembers(old => old.filter(id => id !== member.userId)); if (leader === member.userId) setLeader('') }
      }} />{member.name} {member.surname}</label>)}</div></fieldset>
    <label>3. ¿Quién coordina el equipo?<select required value={members.includes(leader) ? leader : ''} onChange={event => setLeader(event.target.value)}>
      <option value="">Selecciona un integrante</option>{active.filter(member => members.includes(member.userId)).map(member =>
        <option key={member.userId} value={member.userId}>{member.name} {member.surname}</option>)}</select></label>
    {!valid && <p role="status">{!name.trim() ? 'Escribe el nombre del equipo.' : !members.length ? 'Selecciona al menos un trabajador.' : !members.includes(leader) ? 'Elige al responsable entre los integrantes.' : 'Revisa los integrantes seleccionados.'}</p>}
    <div className="button-row"><Button type="submit" disabled={!valid || busy}>Guardar cuadrilla</Button><Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancelar</Button></div>
  </form>
}

function CrewHistory({ root, crew, nameOf }: { root: string; crew: Crew; nameOf: (id: string) => string }) {
  const [open, setOpen] = useState(false)
  const path = `${root}/${crew.id}/history`
  const query = useApiQuery(open ? path + ':' + crew.revision : '', signal => authed<{ revision: number; actorId: string; occurredAt: string; crew: Crew | null }[]>(path, 'GET', undefined, signal))
  return <details onToggle={event => setOpen(event.currentTarget.open)}><summary>Historial del equipo</summary>
    {open && <QueryContent query={query} loading="Consultando cambios…">{rows => rows.length ? <ol>{rows.map(row => <li key={row.revision}>
      <strong>{row.crew?.name ?? 'Cuadrilla'}</strong> · <IncidentDate value={row.occurredAt} /> · {row.crew?.isActive ? 'Activa' : 'Suspendida'}
      {row.crew && <p>Responsable: {nameOf(row.crew.leaderId)}. Integrantes: {row.crew.memberIds.map(nameOf).join(', ')}.</p>}
      <small>Cambio registrado por el personal autorizado.</small>
    </li>)}</ol> : <Empty>Los cambios anteriores a esta actualización no tienen historial registrado.</Empty>}</QueryContent>}
  </details>
}
