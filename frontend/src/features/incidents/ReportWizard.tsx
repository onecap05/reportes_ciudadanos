import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, FileText, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, ThemeButton, errorText } from '../../components/ui'
import { ApiError, useAccount } from '../../services/connectedAccount'
import { citizenIncidents, type CitizenReport, type ReportAddress, type ReportInput } from '../../services/incidents'
import { categories, type Category } from '../../types/civic'
import { CategoryFields } from './CategoryFields'
import { EvidencePicker } from './EvidencePicker'
import type { LocalEvidence } from './evidenceFiles'
import { uploadPendingEvidence, type UploadState } from './evidenceUploads'
import { ReportLocationStep } from './ReportLocationStep'
import { addressFields, reportAddress, waitForPoint, type ReportPosition } from './reportLocation'

const steps = ['Descripción', 'Ubicación', 'Evidencia', 'Contacto', 'Revisión']

function rejectedLocation(error: unknown) {
  return error instanceof ApiError && ['outside_coverage', 'inactive_municipality', 'ambiguous_territory', 'invalid_coordinates']
    .includes(error.reason ?? '')
}

export function ReportWizard({ preview = false }: { preview?: boolean }) {
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<Category | ''>('')
  const back = preview ? paths.landing : paths.citizen
  return <div className="wizard-page">
    <div className="wizard-header">
      <Link to={back} aria-label="Volver"><ArrowLeft /></Link>
      <div><h1>{preview ? 'Sugerencias de categorías' : 'Crear reporte'}</h1><p>Descripción y ubicación del problema</p></div>
      {preview ? <ThemeButton /> : <Link to={back} aria-label="Cerrar reporte"><X /></Link>}
    </div>
    {preview ? <div className="wizard-body">
      <div className="form-section">
        <div className="section-icon"><FileText /></div>
        <h2>¿Qué está pasando?</h2>
        <p>Describe el problema para consultar las categorías disponibles.</p>
        <CategoryFields description={description} category={category} onDescription={setDescription} onCategory={setCategory} />
      </div>
    </div> : <CitizenWizard />}
  </div>
}

function CitizenWizard() {
  const account = useAccount()
  const [step, setStep] = useState(0)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<Category | ''>('')
  const [selection, setSelection] = useState<ReportPosition>()
  const [addressEdits, setAddressEdits] = useState<ReportAddress>({})
  const [evidence, setEvidence] = useState<LocalEvidence[]>([])
  const [checkingEvidence, setCheckingEvidence] = useState(false)
  const [uploads, setUploads] = useState<Partial<Record<number, UploadState>>>({})
  const [choice, setChoice] = useState('')
  const [report, setReport] = useState<CitizenReport>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [changeLocation, setChangeLocation] = useState(false)
  const inFlight = useRef(false)
  const uploadController = useRef<AbortController | undefined>(undefined)
  const submission = useRef<{ body: string; key: string } | undefined>(undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  const shouldFocus = useRef(false)
  const point = selection?.point
  const pointKey = point && !report ? JSON.stringify(point) : ''
  const lookup = useApiQuery(pointKey, async (signal) => {
    await waitForPoint(signal)
    return citizenIncidents.checkLocation(point!, signal)
  })
  const lookupData = lookup.state.status === 'success' ? lookup.state.data : undefined
  const lookupError = lookup.state.status === 'error' ? lookup.state.error : undefined
  const locating = Boolean(pointKey) && lookup.state.status === 'loading'
  const address = reportAddress(lookupData?.address ?? null, addressEdits)
  const location = point && category ? { ...point, categoryCode: category } : null
  const searchKey = location && step === 4 && !report ? JSON.stringify(location) : ''
  const duplicates = useApiQuery(searchKey, (signal) => citizenIncidents.duplicates(location!, signal))
  const imageCount = evidence.filter((item) => item.kind === 'image').length

  useEffect(() => {
    if (shouldFocus.current) heading.current?.focus()
  }, [step, report])
  useEffect(() => () => uploadController.current?.abort(), [])

  function move(next: number) {
    shouldFocus.current = true
    setError('')
    setChangeLocation(false)
    setStep(next)
  }

  function select(position: ReportPosition) {
    setSelection(position)
    setChoice('')
    setError('')
  }

  function upload(reportId: string, signal: AbortSignal) {
    return uploadPendingEvidence(evidence, uploads,
      (file, progress, uploadSignal) => citizenIncidents.upload(reportId, file, progress, uploadSignal),
      (id, status) => setUploads((current) => ({ ...current, [id]: status })), signal)
  }

  async function sendReport() {
    if (!location || inFlight.current) return
    if (choice && (duplicates.state.status !== 'success' ||
        !duplicates.state.data.candidates.some((candidate) => candidate.incidentId === choice))) {
      setError('Actualiza las coincidencias y vuelve a seleccionar el incidente.')
      return
    }
    const input: ReportInput = { ...location, title: title.trim(), description, address, ...(choice ? { existingIncidentId: choice } : {}) }
    const body = JSON.stringify(input)
    const controller = new AbortController()
    uploadController.current = controller
    inFlight.current = true
    setBusy(true)
    setError('')
    setChangeLocation(false)
    try {
      if (submission.current?.body !== body) submission.current = { body, key: crypto.randomUUID() }
      const created = await citizenIncidents.create(input, submission.current.key)
      if (controller.signal.aborted) return
      setReport(created)
      await upload(created.id, controller.signal)
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(errorText(failure))
        setChangeLocation(rejectedLocation(failure))
      }
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function retryEvidence(id: string) {
    if (inFlight.current) return
    const controller = new AbortController()
    uploadController.current = controller
    inFlight.current = true
    setBusy(true)
    try { await upload(id, controller.signal) }
    finally { inFlight.current = false; setBusy(false) }
  }

  function advance(event: FormEvent) {
    event.preventDefault()
    if (checkingEvidence) return
    if (step === 0 && (!title.trim() || !description.trim() || !category)) {
      setError('Escribe un título y una descripción y selecciona una categoría.')
    } else if (step === 1 && !point) {
      setError('Selecciona un punto o introduce coordenadas válidas.')
    } else if (step === 1 && (locating || rejectedLocation(lookupError))) {
      return
    } else if (step === 4) {
      void sendReport()
    } else {
      move(step + 1)
    }
  }

  if (report) return <div className="wizard-body">
    <section className="form-section">
      <h2 ref={heading} tabIndex={-1}>Reporte registrado</h2>
      <p role="status">Tu folio es <strong>{report.folio}</strong>.</p>
      {busy && <p role="status">Enviando evidencias…</p>}
      {evidence.length > 0 && <ul className="media-upload-results">{evidence.map(({ id, file }) => {
        const status = uploads[id]
        return <li key={id}>
          <strong>{file.name}</strong>
          {status?.state === 'uploading' ? <>
            <progress max={100} value={status.percent} aria-label={'Envío de ' + file.name} />
            <span>{status.percent === 100 ? 'Validando y guardando…' : status.percent === undefined ? 'Enviando…' : status.percent + ' %'}</span>
          </> : <span role="status">{status?.state === 'saved' ? 'Guardada' : status?.state === 'error' ? 'No se pudo guardar' : 'Pendiente'}</span>}
          {status?.state === 'error' && <ErrorMessage error={status.error} />}
        </li>
      })}</ul>}
      {!busy && evidence.some(({ id }) => uploads[id]?.state === 'error') &&
        <Button variant="secondary" onClick={() => void retryEvidence(report.id)}>Reintentar evidencias pendientes</Button>}
      <div className="button-row">
        <Link className="btn secondary" to={paths.citizenReport(report.id)}>Ver reporte</Link>
        <Link className="btn primary" to={paths.reports}>Mis reportes</Link>
      </div>
    </section>
  </div>

  return <>
    <div className="progress">{steps.map((label, index) => <div className={index === step ? 'active' : ''}
      aria-current={index === step ? 'step' : undefined} key={label}>
      <span>{index + 1}</span><small>{label}</small>
    </div>)}</div>
    <form className="wizard-body incident-report-form" onSubmit={advance}>
      <div className="form-section">
        <h2 ref={heading} tabIndex={-1}>{step === 1 ? 'Ubicación del problema' : steps[step]}</h2>
        {step === 0 && <>
          <div className="section-icon"><FileText /></div>
          <label>Título<input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <CategoryFields description={description} category={category} onDescription={setDescription}
            onCategory={(value) => { setCategory(value); setChoice('') }} />
        </>}
        {step === 1 && <ReportLocationStep selection={selection} select={select} loading={locating}
          result={lookupData} failure={lookupError} retry={lookup.retry} edits={addressEdits}
          edit={(key, value) => setAddressEdits((current) => ({ ...current, [key]: value }))}
          replaceEdits={() => setAddressEdits((current) => {
            const next = { ...current }
            for (const [key] of addressFields) {
              if (lookupData?.address?.[key]) delete next[key]
            }
            return next
          })} />}
        {step === 2 && <EvidencePicker items={evidence} setItems={setEvidence}
          processing={checkingEvidence} setProcessing={setCheckingEvidence} />}
        {step === 3 && <p>El reporte quedará asociado a tu cuenta verificada{account ? <> ({account.email})</> : null}.</p>}
        {step === 4 && <>
          <h3>{title}</h3><p>{description}</p>
          {location && <p>{categories[location.categoryCode]} · {imageCount} fotos · {evidence.length - imageCount} videos</p>}
          {address && <p>{addressFields.map(([key]) => address[key]).filter(Boolean).join(' · ')}</p>}
          <h3>Posibles coincidencias</h3>
          {duplicates.state.status === 'loading' && <p role="status">Buscando posibles coincidencias…</p>}
          {duplicates.state.status === 'error' && <>
            <ErrorMessage error={errorText(duplicates.state.error)} />
            <Button type="button" variant="secondary" onClick={() => { setChoice(''); duplicates.retry() }}>Reintentar búsqueda</Button>
            <p>Puedes enviar un incidente nuevo. Incident validará la ubicación al recibirlo.</p>
          </>}
          {duplicates.state.status === 'success' && (duplicates.state.data.candidates.length === 0
            ? <Empty>No hay coincidencias en esta ubicación.</Empty> : <fieldset className="incident-candidate-options">
              <legend>¿Qué problema quieres reportar?</legend>
              <label><input type="radio" name="candidate" checked={!choice} onChange={() => setChoice('')} /> Un incidente nuevo</label>
              {duplicates.state.data.candidates.map((candidate) => <label key={candidate.incidentId}>
                <input type="radio" name="candidate" checked={choice === candidate.incidentId} onChange={() => setChoice(candidate.incidentId)} />
                {categories[candidate.categoryCode]} · {Math.round(candidate.distanceMeters)} m · {candidate.score} puntos ({candidate.confidence})
              </label>)}
            </fieldset>)}
        </>}
        <ErrorMessage error={error} />
        <div className="button-row">
          {changeLocation && <Button variant="secondary" onClick={() => move(1)}>Cambiar ubicación</Button>}
          {step > 0 && <Button type="button" variant="secondary" disabled={busy || checkingEvidence} onClick={() => move(step - 1)}>Anterior</Button>}
          <Button type="submit" disabled={busy || checkingEvidence || (step === 1 && (locating || rejectedLocation(lookupError)))
            || (step === 4 && duplicates.state.status === 'loading')}>
            {step === 4 ? busy ? 'Registrando…' : 'Enviar reporte' : 'Continuar'}
          </Button>
        </div>
      </div>
    </form>
  </>
}
