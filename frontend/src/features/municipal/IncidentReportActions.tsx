import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { FileDown, Printer } from 'lucide-react'
import { Button, ErrorMessage, errorText } from '../../components/ui'
import { municipalIncidents } from '../../services/incidents'
import { loadReportIncidents, reportPeriod } from './incidentReportData'
import { downloadIncidentPdf, makeIncidentPdf, printIncidentPages, renderIncidentReport } from './incidentReportPdf'
import './incidentReport.css'

export function IncidentReportActions({ municipality, municipalityLabel }: { municipality: string; municipalityLabel: string }) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [notice, setNotice] = useState('')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => { active.current?.abort() }, [])

  async function generate(event: MouseEvent<HTMLButtonElement>, mode: 'pdf' | 'print') {
    if (active.current) return
    setFailure(''); setNotice('')
    const form = event.currentTarget.form
    if (!form) { setFailure('No se encontraron los filtros de fecha.'); return }
    const values = new FormData(form)
    let period
    try { period = reportPeriod(String(values.get('from') ?? ''), String(values.get('until') ?? '')) }
    catch (error) { setFailure(errorText(error)); return }
    // Open synchronously while the click still has browser permission.
    const popup = mode === 'print' ? window.open('', '_blank') : null
    if (mode === 'print' && !popup) { setFailure('Permite las ventanas emergentes para imprimir el reporte.'); return }
    if (popup) {
      popup.opener = null
      popup.document.title = 'Preparando reporte de UrbanGo'
      popup.document.body.textContent = 'Preparando el reporte de incidentes…'
    }
    const controller = new AbortController()
    active.current = controller; setBusy(true)
    try {
      const items = await loadReportIncidents(municipality, period, municipalIncidents.list, controller.signal)
      const images = await renderIncidentReport({ municipality: municipalityLabel, period, items, generatedAt: new Date() }, controller.signal)
      if (popup) await printIncidentPages(popup, images)
      else {
        const pdf = await makeIncidentPdf(images)
        controller.signal.throwIfAborted()
        downloadIncidentPdf(pdf, `UrbanGo-incidentes-${period.from}-${period.until}.pdf`)
      }
      if (!controller.signal.aborted) setNotice(`Reporte preparado: ${items.length} incidentes.`)
    } catch (error) {
      popup?.close()
      if (!controller.signal.aborted) setFailure(errorText(error))
    } finally {
      active.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <div className="muni-report-actions" aria-busy={busy}>
    <div><strong>Reporte de incidentes</strong><small>Usa Desde y Hasta (UTC). Incluye todos los estados y categorías del periodo, no solo esta página.</small></div>
    <div className="muni-report-buttons">
      <Button icon={FileDown} variant="secondary" disabled={busy} onClick={event => void generate(event, 'pdf')}>Generar PDF</Button>
      <Button icon={Printer} variant="secondary" disabled={busy} onClick={event => void generate(event, 'print')}>Imprimir</Button>
    </div>
    {busy && <output>Preparando reporte…</output>}
    {!busy && notice && <output>{notice}</output>}
    <ErrorMessage error={failure} />
  </div>
}
