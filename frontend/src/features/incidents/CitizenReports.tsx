import { useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronRight, Construction, Plus, Search, Sparkles } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Badge, Empty } from '../../components/ui'
import { useAccount } from '../../services/connectedAccount'
import { citizenIncidents, type CitizenReport } from '../../services/incidents'
import { geospatial } from '../../services/geospatial'
import { categories } from '../../types/civic'
import { CivicMap } from '../geospatial/Map'
import { IncidentDate, PageControls, QueryContent, StatusBadge } from './IncidentUi'
import { ReportGallery, ReportThumbnail } from './CitizenReportEvidence'
import { CommunityPanel } from './IncidentDetail'
import { citizenError } from './citizenFeedback'
import './CitizenReports.css'

const reportSections = [
  ['reports', paths.reports, 'Mis reportes'],
  ['drafts', paths.drafts, 'Mis borradores'],
  ['sync', paths.reportSync, 'Pendientes de sincronización'],
] as const

export function ReportSections({ current }: { current?: typeof reportSections[number][0] }) {
  return <nav className="citizen-report-sections" aria-label="Secciones de Mis reportes">
    {reportSections.map(([section, path, label]) =>
      <Link key={section} to={path} aria-current={section === current ? 'page' : undefined}>{label}</Link>)}
  </nav>
}

export function CitizenHome() {
  const user = useAccount()
  const recent = useApiQuery(user?.id ?? '', (signal) => citizenIncidents.list(0, signal, 3))
  return (
    <main className="page-shell citizen-home">
      <div className="welcome">
        <div><span>PORTAL CIUDADANO</span><h1>Hola, {user?.name}</h1><p>¿Qué está pasando en tu comunidad?</p></div>
      </div>
      <div className="citizen-grid">
        <section className="quick-report">
          <div>
            <span className="spark"><Sparkles /></span>
            <h2>Ayúdanos a mejorar tu ciudad</h2>
            <p>Consulta las categorías disponibles para describir un problema.</p>
            <Link className="btn light" to={paths.report}>Comenzar reporte <ArrowRight size={17} /></Link>
          </div>
          <Construction size={120} />
        </section>
        <section className="card map-near">
          <div className="card-head"><h3>Mapa de incidentes</h3><Link className="text-action" to={paths.map}>Ver mapa <ChevronRight size={15} /></Link></div>
          <CivicMap />
        </section>
      </div>
      <div className="section-row"><h2>Actividad reciente</h2><Link to={paths.reports}>Ver todos</Link></div>
      <section className="card incident-list-panel">
        <QueryContent query={recent} loading="Cargando actividad reciente…"
          failureMessage={(error) => citizenError(error, 'No pudimos cargar tu actividad reciente. Intenta nuevamente.')}>
          {(page) => <ReportTable reports={page.items} empty="Todavía no tienes reportes." />}
        </QueryContent>
      </section>
    </main>
  )
}

export function MyReports() {
  const user = useAccount()
  const [offset, setOffset] = useState(0)
  const [folio, setFolio] = useState('')
  const query = useApiQuery(user ? user.id + ':' + offset : '', (signal) => citizenIncidents.list(offset, signal))
  return (
    <main className="page-shell citizen-reports">
      <header className="citizen-reports-header"><div><h1>Mis reportes</h1><p>Consulta el estado de los problemas que has reportado.</p></div>
        <div className="button-row">
          <Link className="btn primary" to={paths.report}><Plus size={17} /> Crear reporte</Link>
        </div>
      </header>
      <ReportSections current="reports" />
      <section className="citizen-reports-list" aria-label="Reportes registrados">
        <label className="citizen-report-search">Buscar por folio
          <span><Search size={18} aria-hidden="true" /><input type="search" value={folio} onChange={(event) => setFolio(event.target.value)}
            placeholder="Ej. RPT-2026" aria-describedby="citizen-folio-hint" /></span>
          <small id="citizen-folio-hint">Busca en la página actual.</small>
        </label>
        <QueryContent query={query} loading="Cargando tus reportes…"
          failureMessage={(error) => citizenError(error, 'No pudimos cargar tus reportes. Intenta nuevamente.')}>
          {(page) => {
            const results = page.items.filter((report) => report.folio.toUpperCase().includes(folio.trim().toUpperCase()))
            return <>
            {results.length ? <ul className="citizen-report-cards">
              {results.map((report) => <ReportCard key={report.id} report={report} />)}
            </ul> : <Empty>{folio.trim() ? 'No hay coincidencias en esta página.' : 'Todavía no tienes reportes.'}</Empty>}
            <PageControls offset={offset} next={page.nextOffset} move={setOffset} />
          </>}}
        </QueryContent>
      </section>
    </main>
  )
}

function ReportCard({ report }: { report: CitizenReport }) {
  return <li className="card citizen-report-card">
    <ReportThumbnail id={report.id} />
    <div className="citizen-report-card-body">
      <div className="citizen-report-meta"><span>{report.folio}</span><StatusBadge status={report.status} /></div>
      <h2>{report.title}</h2>
      <div className="citizen-report-meta"><span>{categories[report.categoryCode]}</span><IncidentDate value={report.createdAt} /></div>
      <Link className="btn secondary" to={paths.citizenReport(report.id)} aria-label={`Ver detalles de ${report.folio}`}>
        Ver detalles <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </div>
  </li>
}

function ReportTable({ reports, empty }: { reports: CitizenReport[]; empty: string }) {
  if (!reports.length) return <Empty>{empty}</Empty>
  return <div className="table-wrap"><table>
    <thead><tr><th scope="col">Reporte</th><th scope="col">Fecha</th><th scope="col">Estado</th></tr></thead>
    <tbody>{reports.map((report) => <tr key={report.id}>
      <td><Link to={paths.citizenReport(report.id)}>{report.folio} · {report.title}</Link></td>
      <td><IncidentDate value={report.createdAt} /></td><td><StatusBadge status={report.status} /></td>
    </tr>)}</tbody>
  </table></div>
}

export function CitizenReportDetail() {
  const { id = '' } = useParams()
  const user = useAccount()
  const query = useApiQuery(user && id ? user.id + ':' + id : '', (signal) => citizenIncidents.detail(id, signal))
  return <main className="page-shell citizen-report-detail">
    <Link className="text-action citizen-report-back" to={paths.reports}><ArrowLeft size={17} /> Volver a Mis reportes</Link>
    <QueryContent query={query} loading="Cargando reporte…"
      failureMessage={(error) => citizenError(error, 'No pudimos cargar el reporte. Intenta nuevamente.')}>
      {(report) => <ReportSheet key={report.id} report={report} />}
    </QueryContent>
  </main>
}

function ReportSheet({ report }: { report: CitizenReport }) {
  const [shareStatus, setShareStatus] = useState('')
  const shareUrl = new URL(paths.incident(report.incidentId), window.location.origin).href
  const catalog = useApiQuery('citizen-report-municipalities', geospatial.municipalities)
  const municipality = catalog.state.status === 'success'
    ? catalog.state.data.find(({ id }) => id === report.municipalityId)?.name : undefined
  const { address } = report
  const street = [address?.street, address?.exteriorNumber].filter(Boolean).join(' ')
  const postalAddress = [street, address?.neighborhood, address?.postalCode, address?.municipality, address?.state]
    .filter(Boolean).join(', ')
  const center: [number, number] = [report.longitude, report.latitude]
  return <article className="citizen-report-sheet">
    <header className="citizen-report-heading">
      <h1>{report.title}</h1>
      <p className="citizen-report-folio">{report.folio}</p>
      <div className="citizen-report-meta"><StatusBadge status={report.status} /><IncidentDate value={report.createdAt} /></div>
    </header>
    <ReportGallery id={report.id} />
    <section className="citizen-sheet-section">
      <h2>Descripción</h2>
      <p className="citizen-report-description">{report.description}</p>
    </section>
    <section className="citizen-sheet-section">
      <h2>Información del reporte</h2>
      <dl className="citizen-report-facts">
        <div><dt>Categoría</dt><dd><Badge tone="violet">{categories[report.categoryCode]}</Badge></dd></div>
        <div><dt>Municipio validado</dt><dd>{municipality ?? (catalog.state.status === 'loading' ? 'Consultando municipio…' : 'Nombre no disponible')}</dd></div>
        <div><dt>Dirección registrada</dt><dd>{postalAddress || 'Sin dirección registrada'}</dd></div>
        <div><dt>Fecha de creación</dt><dd><IncidentDate value={report.createdAt} /></dd></div>
        {address?.reference && <div><dt>Referencia</dt><dd>{address.reference}</dd></div>}
      </dl>
      <CivicMap selected={center} focus={{ center, zoom: 16 }} />
    </section>
    <section className="citizen-sheet-section">
      <h2>Seguimiento</h2>
      <ol className="citizen-report-timeline">
        <li><strong>Reporte registrado</strong><IncidentDate value={report.createdAt} /></li>
        <li className="current"><strong>Estado actual</strong><StatusBadge status={report.status} /></li>
      </ol>
      <p className="citizen-report-note">El historial de cambios aún no está disponible en el portal ciudadano.</p>
    </section>
    <aside className="citizen-sheet-section citizen-report-community">
      <h2>Participación comunitaria</h2>
      <p>Las confirmaciones indican cuántos vecinos reportan haber observado el mismo problema.</p>
      <CommunityPanel id={report.incidentId} reportAuthor />
      <div className="guided-next"><div><strong>Invita a otros vecinos a confirmar</strong><p>Comparte este enlace con alguien que haya visto el mismo problema. Podrá confirmar con su propia cuenta, incluso antes de que el incidente aparezca en el mapa. El enlace no concede acceso a tu reporte privado.</p><label>Enlace de participación<input readOnly value={shareUrl} onFocus={event => event.currentTarget.select()} /></label><div className="button-row"><button type="button" className="btn primary" onClick={async () => { try { await navigator.clipboard.writeText(shareUrl); setShareStatus('Enlace copiado. Compártelo con otro vecino.') } catch { setShareStatus('Selecciona y copia el enlace del campo anterior.') } }}>Copiar enlace para confirmar</button><Link className="btn secondary" to={paths.incident(report.incidentId)}>Abrir página de confirmación</Link></div><p role="status">{shareStatus}</p></div></div>
    </aside>
  </article>
}
