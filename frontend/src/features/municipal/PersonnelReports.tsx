import { useEffect, useRef, useState } from 'react'
import { FileDown, Printer } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { orderStatuses, type OrderStatus } from '../../services/incidents'
import { entirePersonnelReport, personnelPage, personnelWorkers, type PersonnelFilters, type PersonnelOrder, type ReportWorker } from '../../services/personnelReports'
import { QueryContent } from '../incidents/IncidentUi'
import { activityText, evidenceText, orderFacts, personnelNote, personnelZone, totalsLabels, workerLabel } from './personnelReportFormat'
import './PersonnelReports.css'

const allStatuses = Object.entries(orderStatuses)
const pageSize = 20

export function PersonnelReports() {
  const { id, label } = useMunicipalScope()
  return <ReportView key={id} municipality={id} municipalityName={label} />
}

function ReportView({ municipality, municipalityName }: { municipality: string; municipalityName: string }) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: personnelZone }).format(new Date())
  const [input, setInput] = useState<PersonnelFilters>({ worker: '', from: today.slice(0, 8) + '01', to: today, status: '' })
  const [applied, setApplied] = useState<PersonnelFilters>()
  const [offset, setOffset] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const exportRequest = useRef<AbortController>(null)
  useEffect(() => () => exportRequest.current?.abort(), [])
  const directory = useApiQuery(municipality, signal => personnelWorkers(municipality, signal))
  const report = useApiQuery(applied ? JSON.stringify([applied, offset]) : '', signal => personnelPage(municipality, applied!, offset, pageSize, signal))
  const workers = directory.state.status === 'success' ? directory.state.data : []

  async function exportReport(print: boolean) {
    if (!applied || exportRequest.current) return
    const preview = print ? window.open('', '_blank') : null
    if (print && !preview) {
      setExportError('Permite las ventanas emergentes para abrir el informe de impresión.')
      return
    }
    if (preview) {
      preview.opener = null
      preview.document.body.textContent = 'Preparando el informe…'
    }
    const controller = new AbortController()
    exportRequest.current = controller
    setExporting(true)
    setExportError('')
    try {
      const [data, { createPersonnelPdf }] = await Promise.all([
        entirePersonnelReport(municipality, applied, controller.signal), import('./personnelReportPdf'),
      ])
      controller.signal.throwIfAborted()
      const pdf = createPersonnelPdf(data, applied, municipalityName, workers, new Date(), window.location.origin)
      if (preview) {
        pdf.autoPrint()
        const url = URL.createObjectURL(pdf.output('blob'))
        preview.location.replace(url)
        window.setTimeout(() => URL.revokeObjectURL(url), 300_000)
      } else pdf.save(`UrbanGo-personal-${applied.from}-${applied.to}.pdf`)
    } catch (error) {
      preview?.close()
      if (!controller.signal.aborted) setExportError(errorText(error))
    } finally {
      exportRequest.current = null
      if (!controller.signal.aborted) setExporting(false)
    }
  }

  return <main className="admin-content personnel-report">
    <section className="card muni-panel">
      <h2>Historial de trabajos por empleado</h2>
      <p>Fechas en hora de Ciudad de México ({personnelZone}).</p>
      <QueryContent query={directory} loading="Cargando trabajadores…">{items => items.length
        ? <form className="personnel-filters" onSubmit={event => {
        event.preventDefault()
        setExportError('')
        setApplied({ ...input })
        setOffset(0)
        report.retry()
      }}>
        <label>Trabajador<select required value={input.worker} onChange={event => setInput({ ...input, worker: event.target.value })}>
          <option value="">Seleccionar</option>
          {items.map(worker => <option key={worker.id} value={worker.id}>{workerLabel(worker)}
            {worker.status === 'active' ? '' : worker.status === 'suspended' ? ' · Suspendido' : ' · Histórico'}</option>)}
        </select></label>
        <label>Desde<input type="date" required value={input.from} max={input.to} onChange={event => setInput({ ...input, from: event.target.value })} /></label>
        <label>Hasta<input type="date" required value={input.to} min={input.from} onChange={event => setInput({ ...input, to: event.target.value })} /></label>
        <label>Estado actual<select value={input.status} onChange={event => setInput({ ...input, status: event.target.value as OrderStatus | '' })}>
          <option value="">Todos</option>
          {allStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <Button type="submit" disabled={exporting}>Consultar</Button>
      </form> : <Empty>No hay trabajadores disponibles para consultar.</Empty>}</QueryContent>
    </section>
    {applied && <QueryContent query={report} loading="Consultando historial…">{data => <>
      <section className="card muni-panel">
        <div className="admin-toolbar">
          <div><h2>{workerLabel(data.worker)}</h2><p>Del {applied.from} al {applied.to}</p></div>
          <div className="button-row">
            <Button variant="secondary" icon={Printer} disabled={exporting} onClick={() => void exportReport(true)}>Imprimir</Button>
            <Button variant="secondary" icon={FileDown} disabled={exporting} onClick={() => void exportReport(false)}>Generar PDF</Button>
          </div>
        </div>
        {exporting && <p role="status">Preparando todos los resultados…</p>}
        {exportError && <ErrorMessage error={exportError} />}
        <dl className="personnel-totals">{totalsLabels(data.totals).map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <p>{personnelNote}</p>
      </section>
      <section className="card muni-panel">
        <h2>Órdenes del periodo</h2>
        {data.orders.length ? data.orders.map(row => <ReportOrder key={row.order.id} row={row} workers={workers} />)
          : <Empty>No se encontraron órdenes para este periodo.</Empty>}
        {(offset > 0 || data.nextOffset !== null) && <div className="button-row">
          <Button variant="secondary" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Anterior</Button>
          <Button variant="secondary" disabled={data.nextOffset === null} onClick={() => setOffset(data.nextOffset ?? offset)}>Siguiente</Button>
        </div>}
      </section>
    </>}</QueryContent>}
  </main>
}

function ReportOrder({ row: { order, activity }, workers }: { row: PersonnelOrder; workers: ReportWorker[] }) {
  const href = paths.orders + '/' + order.id
  return <details className="personnel-order">
    <summary><strong>{order.folio ?? order.id} · {order.title ?? 'Orden de trabajo'}</strong><span>{orderStatuses[order.status]}</span></summary>
    <dl className="personnel-facts">{orderFacts(order).map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {order.evidence && <p>{evidenceText(order.evidence, workers)}</p>}
    <p><Link to={href}>{order.evidence ? 'Abrir orden y evidencia de reparación' : 'Abrir detalle de la orden'}</Link></p>
    <h3>Bitácora del periodo</h3>
    {activity.length ? <ol className="personnel-timeline">{activity.map(entry =>
      <li key={entry.id}><strong>{activityText(entry, workers)}</strong>{entry.observation && <p>{entry.observation}</p>}</li>)}</ol>
      : <p>Sin acciones registradas en este periodo.</p>}
  </details>
}
