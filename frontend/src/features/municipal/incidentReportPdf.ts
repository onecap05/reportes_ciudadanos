import { addressLine, incidentStatuses, type IncidentSummary } from '../../services/incidents'
import { categories } from '../../types/civic'
import type { ReportPeriod } from './incidentReportData'

const WIDTH = 842, HEIGHT = 595, MARGIN = 34, SCALE = 2
const TABLE_Y = 158, HEADER_H = 26, BOTTOM = 548, LINE_H = 14, ROW_PAD = 9
const NAVY = '#18304b', INK = '#172c43', MUTED = '#526579', BORDER = '#d9e2eb', TEAL = '#087f83'
const columns = [
  { label: 'N.º', width: 33 }, { label: 'Folio / incidente', width: 225 }, { label: 'Ubicación', width: 211 },
  { label: 'Fecha (UTC)', width: 103 }, { label: 'Categoría', width: 105 }, { label: 'Estado', width: 97 },
]
const statusEntries = Object.entries(incidentStatuses)
const stamp = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC', hourCycle: 'h23' })
export type ReportDocument = { municipality: string; period: ReportPeriod; items: IncidentSummary[]; generatedAt: Date }
type Row = { cells: string[][]; height: number; index: number }

function font(ctx: CanvasRenderingContext2D, size: number, bold = false) { ctx.font = `${bold ? '600 ' : ''}${size}px Arial, sans-serif` }
function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, color = INK) { ctx.fillStyle = color; ctx.fillText(value, x, y) }
function fit(ctx: CanvasRenderingContext2D, value: string, maxWidth: number) {
  let result = value
  if (ctx.measureText(result).width <= maxWidth) return result
  while (result.length > 1 && ctx.measureText(result + '…').width > maxWidth) result = result.slice(0, -1)
  return result + '…'
}
function wrap(ctx: CanvasRenderingContext2D, value: string, maxWidth: number) {
  const lines: string[] = []
  let current = ''
  for (const word of (value.replace(/\s+/g, ' ').trim() || '—').split(' ')) {
    if (current && ctx.measureText(current + ' ' + word).width <= maxWidth) { current += ' ' + word; continue }
    if (current) { lines.push(current); current = '' }
    for (const char of Array.from(word)) {
      if (current && ctx.measureText(current + char).width > maxWidth) { lines.push(current); current = '' }
      current += char
    }
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['—']
}
function createCanvas() {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH * SCALE; canvas.height = HEIGHT * SCALE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('El navegador no permite generar el reporte.')
  ctx.scale(SCALE, SCALE)
  ctx.textBaseline = 'alphabetic'
  return { canvas, ctx }
}
function paginate(ctx: CanvasRenderingContext2D, items: IncidentSummary[]) {
  const pages: Row[][] = [[]]
  let y = TABLE_Y + HEADER_H
  font(ctx, 10)
  items.forEach((item, index) => {
    const category = categories[item.categoryCode] ?? item.categoryCode
    const cells = [String(index + 1), `${item.report?.folio ?? 'Sin folio'}\n${item.report?.title ?? category}`,
      addressLine(item.report?.address) || `${item.latitude.toFixed(5)}, ${item.longitude.toFixed(5)}`,
      stamp.format(new Date(item.createdAt)), category, incidentStatuses[item.status] ?? item.status]
      .map((value, i) => value.split('\n').flatMap(line => wrap(ctx, line, columns[i].width - 14)))
    const maxLines = Math.floor((BOTTOM - TABLE_Y - HEADER_H - ROW_PAD * 2) / LINE_H)
    const count = Math.max(...cells.map(cell => cell.length))
    // A long address may need multiple rows/pages: keep the whole value instead of cutting it off.
    for (let start = 0; start < count; start += maxLines) {
      const part = cells.map((cell, i) => start && i === 0 ? ['↳'] : cell.slice(start, start + maxLines))
      const height = Math.max(1, ...part.map(cell => cell.length)) * LINE_H + ROW_PAD * 2
      if (y + height > BOTTOM) { pages.push([]); y = TABLE_Y + HEADER_H }
      pages[pages.length - 1].push({ cells: part, height, index }); y += height
    }
  })
  return pages
}
function drawPage(ctx: CanvasRenderingContext2D, report: ReportDocument, rows: Row[], page: number, total: number, counts: Map<string, number>) {
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.fillStyle = TEAL; ctx.fillRect(0, 0, WIDTH, 7)
  font(ctx, 11, true); text(ctx, 'URBANGO  /  GESTIÓN MUNICIPAL', MARGIN, 29, TEAL)
  font(ctx, 23, true); text(ctx, 'Reporte de incidentes', MARGIN, 58, NAVY)
  font(ctx, 11, true); text(ctx, fit(ctx, report.municipality, 400), MARGIN, 78)
  font(ctx, 10); text(ctx, `Periodo de registro: ${report.period.from} al ${report.period.until} (UTC, inclusive)`, MARGIN, 95, MUTED)
  ctx.textAlign = 'right'; font(ctx, 10); text(ctx, `Generado: ${stamp.format(report.generatedAt)} UTC`, WIDTH - MARGIN, 29, MUTED)
  font(ctx, 24, true); text(ctx, String(report.items.length), WIDTH - MARGIN, 60, TEAL)
  font(ctx, 10); text(ctx, 'TOTAL DE INCIDENTES', WIDTH - MARGIN, 77, MUTED); ctx.textAlign = 'left'
  const tileWidth = (WIDTH - MARGIN * 2) / statusEntries.length
  statusEntries.forEach(([key, label], i) => {
    const x = MARGIN + i * tileWidth
    ctx.fillStyle = '#eef4f7'; ctx.fillRect(x, 106, tileWidth - 4, 40)
    font(ctx, 9); text(ctx, label, x + 8, 120, MUTED)
    font(ctx, 15, true); text(ctx, String(counts.get(key) ?? 0), x + 8, 137, NAVY)
  })
  ctx.fillStyle = NAVY; ctx.fillRect(MARGIN, TABLE_Y, WIDTH - 2 * MARGIN, HEADER_H)
  let x = MARGIN
  font(ctx, 10, true)
  for (const col of columns) { text(ctx, col.label, x + 7, TABLE_Y + 17, '#ffffff'); x += col.width }
  let y = TABLE_Y + HEADER_H
  if (!rows.length) { font(ctx, 12); text(ctx, 'No hay incidentes registrados en este periodo.', MARGIN + 9, y + 30, MUTED) }
  for (const row of rows) {
    if (row.index % 2 === 1) { ctx.fillStyle = '#f4f7f9'; ctx.fillRect(MARGIN, y, WIDTH - MARGIN * 2, row.height) }
    font(ctx, 10); x = MARGIN
    row.cells.forEach((cell, i) => {
      for (const [j, line] of cell.entries()) text(ctx, line, x + 7, y + ROW_PAD + 10 + j * LINE_H)
      x += columns[i].width
    })
    y += row.height
    ctx.strokeStyle = BORDER; ctx.lineWidth = .6; ctx.beginPath(); ctx.moveTo(MARGIN, y); ctx.lineTo(WIDTH - MARGIN, y); ctx.stroke()
  }
  ctx.strokeStyle = BORDER; ctx.beginPath(); ctx.moveTo(MARGIN, 561); ctx.lineTo(WIDTH - MARGIN, 561); ctx.stroke()
  font(ctx, 9); text(ctx, 'Fecha de registro en UTC · Estado al momento de consultar · Todos los estados y categorías', MARGIN, 576, MUTED)
  ctx.textAlign = 'right'; text(ctx, `Página ${page} de ${total}`, WIDTH - MARGIN, 576, MUTED); ctx.textAlign = 'left'
}
export async function renderIncidentReport(report: ReportDocument, signal: AbortSignal) {
  const { canvas, ctx } = createCanvas()
  const pages = paginate(ctx, report.items)
  const counts = new Map<string, number>()
  for (const item of report.items) counts.set(item.status, (counts.get(item.status) ?? 0) + 1)
  const images: Blob[] = []
  for (const [i, rows] of pages.entries()) {
    signal.throwIfAborted()
    drawPage(ctx, report, rows, i + 1, pages.length, counts)
    const image = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('No se pudo generar una página del reporte.')), 'image/jpeg', .93))
    images.push(image)
  }
  signal.throwIfAborted()
  return images
}

// A small PDF writer for the JPEG pages produced above. ASCII object syntax and binary streams have separate lengths.
export async function makeIncidentPdf(images: Blob[]) {
  if (!images.length) throw new Error('El reporte no contiene páginas.')
  const parts: BlobPart[] = []
  const offsets: number[] = [0]
  let length = 0
  function append(value: string | ArrayBuffer) { parts.push(value); length += typeof value === 'string' ? value.length : value.byteLength }
  function object(id: number, value: string) { offsets[id] = length; append(`${id} 0 obj\n${value}\nendobj\n`) }
  function stream(id: number, dictionary: string, bytes: string | ArrayBuffer) {
    offsets[id] = length
    append(`${id} 0 obj\n<< ${dictionary} /Length ${typeof bytes === 'string' ? bytes.length : bytes.byteLength} >>\nstream\n`)
    append(bytes); append('\nendstream\nendobj\n')
  }
  append('%PDF-1.4\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  const ids = images.map((_, i) => 3 + i * 3)
  object(2, `<< /Type /Pages /Count ${ids.length} /Kids [${ids.map(id => `${id} 0 R`).join(' ')}] >>`)
  for (const [i, image] of images.entries()) {
    const id = ids[i]
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /XObject << /Im0 ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`)
    stream(id + 1, `/Type /XObject /Subtype /Image /Width ${WIDTH * SCALE} /Height ${HEIGHT * SCALE} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, await image.arrayBuffer())
    stream(id + 2, '', `q\n${WIDTH} 0 0 ${HEIGHT} 0 0 cm\n/Im0 Do\nQ\n`)
  }
  const xref = length
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`)
  for (let i = 1; i < offsets.length; i++) append(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts, { type: 'application/pdf' })
}
export function downloadIncidentPdf(pdf: Blob, filename: string) {
  const url = URL.createObjectURL(pdf)
  const link = document.createElement('a'); link.href = url; link.download = filename
  document.body.append(link); link.click(); link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
export async function printIncidentPages(popup: Window, images: Blob[]) {
  if (popup.closed) throw new Error('La ventana de impresión se cerró.')
  const doc = popup.document
  doc.title = 'UrbanGo | Reporte de incidentes'
  const style = doc.createElement('style')
  style.textContent = '@page{size:A4 landscape;margin:0} body{margin:0;background:#e6eaf0} img{width:297mm;height:210mm;display:block;margin:8px auto;object-fit:contain;background:white} @media print{body{background:white} img{margin:0;break-after:page;page-break-after:always} img:last-child{break-after:auto;page-break-after:auto}}'
  doc.head.append(style); doc.body.replaceChildren()
  const urls = images.map(image => URL.createObjectURL(image))
  popup.addEventListener('pagehide', () => urls.forEach(url => URL.revokeObjectURL(url)), { once: true })
  await Promise.all(urls.map(url => new Promise<void>((resolve, reject) => {
    const img = doc.createElement('img'); img.alt = 'Página del reporte de incidentes'
    img.onload = () => resolve(); img.onerror = () => reject(new Error('No se pudo preparar la impresión.'))
    img.src = url; doc.body.append(img)
  })))
  if (popup.closed) throw new Error('La ventana de impresión se cerró.')
  popup.focus(); popup.print()
}
