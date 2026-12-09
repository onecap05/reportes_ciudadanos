import type { Ref } from 'react'
import { AlertCircle, CircleCheck, CloudUpload } from 'lucide-react'
import { Link } from 'react-router-dom'
import { paths } from '../../app/routes'
import { Button, ErrorMessage } from '../../components/ui'
import { incidentStatuses, type CitizenReport } from '../../services/incidents'
import { categories } from '../../types/civic'
import type { LocalEvidence } from './evidenceFiles'
import type { UploadState } from './evidenceUploads'

export function ReportConfirmation({ report, evidence, uploads, busy, retry, heading, retryDisabled }: {
  report: CitizenReport; evidence: LocalEvidence[]; uploads: Partial<Record<number, UploadState>>
  busy: boolean; retry: () => void; heading: Ref<HTMLHeadingElement>; retryDisabled?: boolean
}) {
  const mapQuery = new URLSearchParams({
    incidente: report.incidentId,
    lat: String(report.latitude),
    lon: String(report.longitude),
    municipio: report.municipalityId,
  })
  const saved = evidence.filter(({ id }) => uploads[id]?.state === 'saved').length
  const complete = saved === evidence.length
  const Icon = complete ? CircleCheck : busy ? CloudUpload : AlertCircle
  return <div className="wizard-body report-confirmation">
    <section className="form-section">
      <div className="report-confirmation-heading">
        <span className={`report-confirmation-icon ${complete ? 'complete' : busy ? 'sending' : 'pending'}`}>
          <Icon size={35} aria-hidden="true" />
        </span>
        <h2 ref={heading} tabIndex={-1}>
          {complete ? '¡Tu reporte se creó exitosamente!' : 'Tu reporte ya está guardado'}
        </h2>
        <p role="status">{complete
          ? evidence.length > 0 ? 'El reporte y todas sus evidencias quedaron registrados.' : 'Puedes consultar su estado desde Mis reportes.'
          : busy ? 'Estamos enviando las evidencias de tu reporte…' : 'Quedaron evidencias pendientes. Puedes reintentar con el mismo folio.'}</p>
      </div>
      <div className="folio-box"><small>Folio del reporte</small><b>{report.folio}</b></div>
      <div className="report-confirmation-summary">
        <strong>{report.title}</strong>
        <p>{categories[report.categoryCode]} · {incidentStatuses[report.status]}</p>
      </div>
      {evidence.length > 0 && <>
        <h3>Evidencias</h3>
        <p>{saved} de {evidence.length} guardadas</p>
        <ul className="media-upload-results">{evidence.map(({ id, file }) => {
          const status = uploads[id]
          return <li key={id}>
            <strong>{file.name}</strong>
            {status?.state === 'uploading' ? <>
              <progress max={100} value={status.percent} aria-label={'Envío de ' + file.name} />
              <span>{status.percent === 100 ? 'Validando y guardando…' : status.percent === undefined ? 'Enviando…' : status.percent + ' %'}</span>
            </> : <span>{status?.state === 'saved' ? 'Guardada' : status?.state === 'error' ? 'No se pudo guardar' : 'Pendiente'}</span>}
            {status?.state === 'error' && <ErrorMessage error={status.error} />}
          </li>
        })}</ul>
      </>}
      <div className="button-row report-wizard-actions">
        {!busy && !complete && <Button variant="secondary" onClick={retry} disabled={retryDisabled}>Reintentar evidencias pendientes</Button>}
        {!busy && <>
          <Link className="btn primary" to={paths.citizenReport(report.id)}>Ver mi reporte</Link>
          <Link className="btn secondary" to={`${paths.map}?${mapQuery}`}>Ver en el mapa</Link>
          <Link className="btn secondary" to={paths.reports}>Ir a mis reportes</Link>
        </>}
      </div>
    </section>
  </div>
}
