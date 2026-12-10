import { jsPDF } from 'jspdf'
import { paths } from '../../app/routes'
import type { PersonnelFilters, PersonnelReport, ReportWorker } from '../../services/personnelReports'
import { orderStatuses } from '../../services/incidents'
import { activityText, evidenceText, orderFacts, personnelDate, personnelNote, totalsLabels, workerLabel } from './personnelReportFormat'

export function createPersonnelPdf(report: PersonnelReport, filters: PersonnelFilters, municipality: string,
  workers: ReportWorker[], generated: Date, origin: string) {
  const doc = new jsPDF({ format: 'a4' })
  const margin = 17
  let y = 19
  const lineHeight = 5.4

  function write(value: string, emphasis = false, href?: string) {
    doc.setFont('helvetica', emphasis ? 'bold' : 'normal')
    doc.setFontSize(emphasis ? 12 : 10)
    for (const line of doc.splitTextToSize(value, 176) as string[]) {
      if (y > 270) { doc.addPage(); y = 19 }
      doc.text(line, margin, y)
      if (href) doc.link(margin, y - 4, doc.getTextWidth(line), lineHeight, { url: href })
      y += lineHeight
    }
  }

  write('UrbanGo | Reporte de personal', true)
  write(municipality)
  write(workerLabel(report.worker))
  write(`Periodo: ${filters.from} a ${filters.to} · Estado: ${filters.status ? orderStatuses[filters.status] : 'Todos'}`)
  write(`Generado: ${personnelDate(generated.toISOString())} · ${report.timeZone}`)
  y += 4
  write('Resumen', true)
  totalsLabels(report.totals).forEach(([label, value]) => write(`${label}: ${value}`))
  write(personnelNote)
  if (!report.orders.length) write('No se encontraron órdenes para este periodo.')
  for (const { order, activity } of report.orders) {
    if (y > 249) { doc.addPage(); y = 19 }
    y += 5
    write(`${order.folio ?? order.id} · ${order.title ?? 'Orden de trabajo'}`, true)
    orderFacts(order).forEach(([label, value]) => write(`${label}: ${value}`))
    const href = new URL(paths.orders + '/' + order.id, origin).href
    write(order.evidence ? 'Consultar orden y evidencia de reparación' : 'Consultar orden', false, href)
    if (order.evidence) write(evidenceText(order.evidence, workers))
    if (!activity.length) write('Sin acciones registradas en este periodo.')
    for (const entry of activity) {
      write(activityText(entry, workers))
      if (entry.observation) write(entry.observation)
    }
  }
  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.text(`UrbanGo · Página ${page} de ${pages}`, 193, 284, { align: 'right' })
  }
  return doc
}
