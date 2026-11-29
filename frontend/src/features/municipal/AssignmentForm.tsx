import { useState, type FormEvent } from 'react'
import { useCivic, useDemo } from '../../app/context'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { demo } from '../../services/demo/store'
import type { Priority } from '../../types/civic'

export function AssignmentForm({
  folio: initialFolio = '',
  crew: initialCrew = '',
  priority,
  onSuccess,
}: {
  folio?: string
  crew?: string
  priority?: Priority
  onSuccess: (id: string) => void
}) {
  const { municipality, toast } = useCivic()
  const { incidents, orders, crews } = useDemo()
  const [folio, setFolio] = useState(initialFolio)
  const [crew, setCrew] = useState(initialCrew)
  const [scheduled, setScheduled] = useState('')
  const [instructions, setInstructions] = useState('')
  const [error, setError] = useState('')
  const assignable = incidents.filter(
    (item) =>
      item.municipality === municipality &&
      !['Resuelto', 'Rechazado', 'Duplicado'].includes(item.status) &&
      !orders.some(
        (order) => order.folio === item.folio && order.status !== 'Finalizada',
      ),
  )
  const available = crews.filter(
    (item) => item.municipality === municipality && item.available,
  )
  function submit(event: FormEvent) {
    event.preventDefault()
    try {
      if (!instructions.trim() || !Number.isFinite(Date.parse(scheduled)))
        throw new Error('Indica la fecha y las instrucciones de la reparación.')
      const id = demo.assign(
        folio,
        crew,
        new Date(scheduled).toISOString(),
        instructions.trim(),
        priority,
      )
      toast('Orden creada y asignada a la cuadrilla.')
      onSuccess(id)
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  if (!assignable.length || !available.length)
    return (
      <Empty>
        {!assignable.length
          ? 'No hay incidentes disponibles para asignar.'
          : 'No hay cuadrillas disponibles en el municipio.'}
      </Empty>
    )
  return (
    <form className="stack-form" onSubmit={submit}>
      <label>
        Incidente
        <select
          value={folio}
          aria-label="Incidente"
          required
          onChange={(event) => setFolio(event.target.value)}
        >
          <option value="">Selecciona un incidente</option>
          {assignable.map((item) => (
            <option value={item.folio} key={item.folio}>
              {item.title} · {item.folio}
            </option>
          ))}
        </select>
      </label>
      <label>
        Cuadrilla
        <select
          value={crew}
          aria-label="Cuadrilla"
          required
          onChange={(event) => setCrew(event.target.value)}
        >
          <option value="">Selecciona una cuadrilla</option>
          {available.map((item) => (
            <option value={item.id} key={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Fecha y hora programadas
        <input
          type="datetime-local"
          value={scheduled}
          onChange={(event) => setScheduled(event.target.value)}
          required
        />
      </label>
      <label>
        Indicaciones
        <textarea
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          required
          maxLength={1200}
        />
      </label>
      <ErrorMessage error={error} />
      <div className="form-actions">
        <Button type="submit">Aceptar y asignar</Button>
      </div>
    </form>
  )
}
