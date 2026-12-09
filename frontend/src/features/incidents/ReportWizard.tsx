import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Camera, Check, ClipboardCheck, FileText, ListFilter, MapPin, Save, WifiOff } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage } from '../../components/ui'
import { geospatial } from '../../services/geospatial'
import { community, type PublicCommunitySummaryState } from '../../services/community'
import { citizenIncidents, type ReportAddress, type ReportInput } from '../../services/incidents'
import { useAccount } from '../../services/connectedAccount'
import { incidentStatuses } from '../../services/incidents'
import { newDraft, readDraft, type ReportDraft } from '../../services/reportDrafts'
import { syncReportDraft } from '../../services/syncReportDraft'
import { useNetworkHint } from '../../app/pwa'
import { categories, type Category } from '../../types/civic'
import { CategoryFields } from './CategoryFields'
import { EvidencePicker } from './EvidencePicker'
import { mediaSize, type LocalEvidence } from './evidenceFiles'
import type { UploadState } from './evidenceUploads'
import { ReportLocationStep } from './ReportLocationStep'
import { addressFields, reportAddress, waitForPoint, type ReportPosition } from './reportLocation'
import { ReportReview, type EditableReportStep } from './ReportReview'
import { ReportConfirmation } from './ReportConfirmation'
import { CommunityPanel } from './IncidentDetail'
import { descriptionErrors, evidenceError, reportLimits } from './reportWizardValidation'
import { useReportDictation, VoiceDictationField, VoiceDictationNotice } from './VoiceDictation'
import { citizenError, territoryMessage } from './citizenFeedback'
import { useReportDraft } from './useReportDraft'
import './ReportWizard.css'

const steps = {
  description: { label: 'Descripción', title: '¿Qué está pasando?', hint: 'Describe el problema con tus propias palabras.', icon: FileText },
  location: { label: 'Ubicación', title: 'Ubicación del problema', hint: 'Señala el punto donde ocurre el problema.', icon: MapPin },
  evidence: { label: 'Evidencias', title: 'Agrega evidencia', hint: 'Una toma cercana y otra de la calle ayudan a entender el problema.', icon: Camera },
  review: { label: 'Revisión', title: 'Revisa tu reporte', hint: 'Comprueba los datos y revisa si el problema ya fue reportado.', icon: ClipboardCheck },
}
type Step = keyof typeof steps
const stepOrder: Step[] = ['description', 'location', 'evidence', 'review']

export function ReportWizard({ preview = false, localOwner }: { preview?: boolean; localOwner?: string }) {
  const account = useAccount()
  const { state } = useLocation()
  const online = useNetworkHint()
  const owner = localOwner ?? account?.id
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<Category | ''>('')
  const back = preview ? paths.landing : state?.from === paths.drafts || state?.from === paths.reportSync ? state.from : paths.reports
  const backLabel = preview ? 'Inicio' : back === paths.drafts ? 'Mis borradores'
    : back === paths.reportSync ? 'Pendientes de sincronización' : 'Mis reportes'
  return <main className="page-shell citizen-reports report-wizard">
    <Link className="text-action citizen-report-back" to={back}><ArrowLeft size={17} aria-hidden="true" /> Volver a {backLabel}</Link>
    <header className="citizen-reports-header">
      <h1>{preview ? 'Sugerencias de categorías' : 'Crear reporte'}</h1>
    </header>
    {preview ? <div className="wizard-body">
      <div className="form-section">
        <div className="section-icon"><FileText /></div>
        <h2>¿Qué está pasando?</h2>
        <p>Describe el problema para consultar las categorías disponibles.</p>
        <CategoryFields description={description} category={category} onDescription={setDescription} onCategory={setCategory} />
      </div>
    </div> : owner && <DraftWizard key={owner} owner={owner} offline={!online || Boolean(localOwner)} />}
  </main>
}

function DraftWizard({ owner, offline }: { owner: string; offline: boolean }) {
  const [params, setParams] = useSearchParams()
  const id = params.get('draft') ?? ''
  useEffect(() => {
    if (!id) setParams({ draft: crypto.randomUUID() }, { replace: true })
  }, [id, setParams])
  const initial = useApiQuery(id, async () => await readDraft(owner, id) ?? { draft: newDraft(owner, id), evidence: [] })
  if (!id || initial.state.status === 'loading') return <Empty>Abriendo borrador…</Empty>
  if (initial.state.status === 'error') return <div className="wizard-body">
    <ErrorMessage error="No pudimos abrir el almacenamiento local de borradores." />
    <Button onClick={initial.retry}>Reintentar</Button>
  </div>
  return <CitizenWizard key={id} initial={initial.state.data.draft} initialEvidence={initial.state.data.evidence} offline={offline} />
}

function CitizenWizard({ initial, initialEvidence, offline }: { initial: ReportDraft; initialEvidence: LocalEvidence[]; offline: boolean }) {
  const [step, setStep] = useState<Step>('description')
  const [returnToReview, setReturnToReview] = useState(false)
  const [validateDescription, setValidateDescription] = useState(false)
  const [title, setTitle] = useState(initial.title)
  const [description, setDescription] = useState(initial.description)
  const [suggestionsPaused, setSuggestionsPaused] = useState(false)
  const dictation = useReportDictation((field, value) => {
    if (field === 'title') setTitle(value)
    else {
      setSuggestionsPaused(true)
      setDescription(value)
    }
  })
  const [category, setCategory] = useState<Category | ''>(initial.category)
  const [selection, setSelection] = useState<ReportPosition | undefined>(initial.selection)
  const [addressEdits, setAddressEdits] = useState<ReportAddress>(initial.address)
  const [evidence, setEvidence] = useState<LocalEvidence[]>(initialEvidence)
  const [checkingEvidence, setCheckingEvidence] = useState(false)
  const [progress, setProgress] = useState<Partial<Record<number, UploadState>>>({})
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [failureStep, setFailureStep] = useState<EditableReportStep>()
  const inFlight = useRef(false)
  const uploadController = useRef<AbortController | undefined>(undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  const shouldFocus = useRef(false)
  const point = selection?.point
  const coordinatesKey = point ? JSON.stringify(point) : ''
  const pointKey = !offline && !initial.input ? coordinatesKey : ''
  const lookup = useApiQuery(pointKey, async (signal) => {
    await waitForPoint(signal)
    return citizenIncidents.checkLocation(point!, signal)
  })
  const lookupData = lookup.state.status === 'success' ? lookup.state.data : undefined
  const lookupError = lookup.state.status === 'error' ? lookup.state.error : undefined
  const locating = Boolean(pointKey) && lookup.state.status === 'loading'
  const [knownAddress, setKnownAddress] = useState<{ point: string; fields: ReportAddress }>()
  useEffect(() => {
    if (lookupData?.address) setKnownAddress({ point: pointKey, fields: lookupData.address })
  }, [lookupData, pointKey])
  const suggestedAddress = lookupData?.address ?? (knownAddress?.point === coordinatesKey ? knownAddress.fields : null)
  const address = reportAddress(suggestedAddress, addressEdits)
  const { saved, flush, problem, dirty } = useReportDraft(initial, { title, description, category, selection, address: address ?? {} }, evidence)
  const { report } = saved
  const sending = saved.status === 'sending' || busy
  const location = point && category ? { ...point, categoryCode: category } : null
  const municipalityId = lookupData?.municipalityId
  const catalog = useApiQuery(municipalityId && !report ? 'report-municipalities' : '', geospatial.municipalities)
  const municipalityName = catalog.state.status === 'success'
    ? catalog.state.data.find(({ id }) => id === municipalityId)?.name : undefined
  const municipalityLabel = municipalityId ? municipalityName ?? (catalog.state.status === 'loading'
    ? 'Validado · consultando nombre…' : 'Validado · nombre no disponible') : 'Validación pendiente'
  const searchKey = location && municipalityId && !report ? JSON.stringify(location) : ''
  const duplicates = useApiQuery(searchKey, (signal) => citizenIncidents.duplicates(location!, signal))
  const candidateIds = duplicates.state.status === 'success'
    ? duplicates.state.data.candidates.map((candidate) => candidate.incidentId) : []
  const candidateSummaries = useApiQuery(candidateIds.join(','),
    (signal) => community.publicSummaries(candidateIds, signal))
  const stepIndex = stepOrder.indexOf(step)
  const { title: stepTitle, hint, icon: StepIcon } = steps[step]
  const fieldErrors = descriptionErrors(title, description, category)

  useEffect(() => {
    if (shouldFocus.current) heading.current?.focus()
  }, [step, report])
  useEffect(() => () => uploadController.current?.abort(), [])

  function move(next: Step) {
    if (step === 'description') dictation.cancel()
    shouldFocus.current = true
    setError('')
    setFailureStep(undefined)
    setStep(next)
  }

  function edit(next: EditableReportStep) {
    setReturnToReview(true)
    move(next)
  }

  function select(position: ReportPosition) {
    setSelection(position)
    setChoice('')
    setError('')
  }

  async function sendReport(retry = false) {
    if (inFlight.current) return
    if (!retry && Object.values(fieldErrors).some(Boolean)) {
      setError('Revisa los campos obligatorios de la descripción.')
      setFailureStep('description')
      setValidateDescription(true)
      return
    }
    if (!retry && (!location || (!offline && !lookupData?.municipalityId))) {
      setError('Selecciona una ubicación y valida la cobertura antes de enviar.')
      setFailureStep('location')
      return
    }
    const attachmentError = evidenceError(evidence)
    if (!retry && (checkingEvidence || attachmentError)) {
      setError(attachmentError || 'Espera a que termine la comprobación de tus evidencias.')
      setFailureStep('evidence')
      return
    }
    if (!retry && !offline && duplicates.state.status === 'loading') return
    if (!retry && !offline && choice && (duplicates.state.status !== 'success' ||
        !duplicates.state.data.candidates.some((candidate) => candidate.incidentId === choice))) {
      setError('Actualiza las coincidencias y vuelve a seleccionar el incidente.')
      return
    }
    const controller = new AbortController()
    uploadController.current = controller
    inFlight.current = true
    setBusy(true)
    setError('')
    setFailureStep(undefined)
    try {
      if (!retry && location) {
        if (offline) {
          await flush({ status: 'pending' })
          return
        }
        const checked = await citizenIncidents.checkLocation(location, AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]))
        if (!checked.municipalityId || checked.municipalityId !== lookupData?.municipalityId) {
          setError('La validación territorial cambió. Revisa la ubicación antes de enviar.')
          setFailureStep('location')
          lookup.retry()
          return
        }
        const input: ReportInput = { ...location, title: title.trim(), description, address,
          ...(choice ? { existingIncidentId: choice } : {}) }
        await flush({ input, status: 'pending' })
      }
      if (!offline) await syncReportDraft(initial.owner, initial.id, controller.signal,
        (id, status) => setProgress((current) => ({ ...current, [id]: status })))
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(citizenError(failure, 'No pudimos confirmar el envío. Reintenta desde esta pantalla para comprobar si tu reporte quedó guardado.'))
        if (territoryMessage(failure)) {
          setFailureStep('location')
          lookup.retry()
        }
      }
    } finally {
      inFlight.current = false
      setBusy(false)
      setProgress({})
    }
  }

  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (checkingEvidence || busy) return
    if (step === 'description') {
      const firstInvalid = Object.entries(fieldErrors).find(([, message]) => message)
      if (firstInvalid) {
        setValidateDescription(true)
        const field = event.currentTarget.elements.namedItem(firstInvalid[0])
        if (field instanceof HTMLElement) field.focus()
        return
      }
    }
    if (step === 'location' && !point) {
      setError('Selecciona una ubicación en el mapa o introduce las coordenadas.')
      return
    }
    if (step === 'review') {
      void sendReport()
    } else {
      move(returnToReview ? 'review' : stepOrder[stepIndex + 1])
      setReturnToReview(false)
    }
  }

  if (report) return <>
    <ErrorMessage error={error || saved.problem || ''} />
    <ReportConfirmation report={report} evidence={evidence} uploads={{ ...saved.uploads, ...progress }}
      busy={sending} retry={() => void sendReport(true)} retryDisabled={offline} heading={heading} />
  </>

  if (saved.input) return <section className="wizard-body form-section">
    <h2>Envío del reporte</h2>
    <p role="status">{sending ? 'Sincronizando y comprobando el envío…' : 'UrbanGo aún está a la espera del folio.'}</p>
    <ErrorMessage error={error || saved.problem || ''} />
    <Button disabled={offline || sending} onClick={() => void sendReport(true)}>Reintentar envío</Button>
  </section>

  return <>
    <div className="report-journey">
      <p className="report-step-count">Paso {stepIndex + 1} de {stepOrder.length} <span>· {steps[step].label}</span></p>
      <ol className="report-wizard-progress" aria-label="Pasos del reporte">{stepOrder.map((key, index) =>
        <li className={index < stepIndex ? 'completed' : ''} aria-current={step === key ? 'step' : undefined} key={key}>
          <span aria-hidden="true">{index < stepIndex ? <Check size={16} /> : index + 1}</span><small>{steps[key].label}</small>
        </li>)}</ol>
    </div>
    <form className="wizard-body incident-report-form" noValidate onSubmit={advance}>
      <div className="form-section">
        <header className="report-step-heading">
          <span className="report-step-icon"><StepIcon size={23} aria-hidden="true" /></span>
          <div><h2 ref={heading} tabIndex={-1}>{stepTitle}</h2><p>{hint}</p></div>
        </header>
        {offline && <p className="report-offline-note" role="status"><WifiOff size={17} aria-hidden="true" />
          Estás sin conexión. Puedes seguir preparando tu reporte y enviarlo más tarde.</p>}
        {step === 'description' && <div className="report-description-fields">
          <VoiceDictationNotice supported={dictation.supported} />
          <VoiceDictationField field="title" value={title} dictation={dictation}>
            <label className="report-text-field">
              <span id="report-title-label">Título <span className="report-required" aria-hidden="true">Obligatorio</span></span>
              <input name="title" type="text" required maxLength={reportLimits.title} value={title}
                placeholder="Ej. Bache en la avenida"
                aria-labelledby="report-title-label"
                aria-invalid={validateDescription && Boolean(fieldErrors.title) || undefined}
                aria-describedby={`report-title-count${validateDescription && fieldErrors.title ? ' report-title-error' : ''}`}
                onChange={(event) => {
                  setTitle(event.target.value)
                  dictation.updateText('title', event.target.value)
                }} />
              <small id="report-title-count">{title.length}/{reportLimits.title} caracteres</small>
            </label>
          </VoiceDictationField>
          {validateDescription && fieldErrors.title && <p className="form-error" id="report-title-error" role="alert">{fieldErrors.title}</p>}
          <CategoryFields description={description} category={category} onDescription={(value) => {
            setDescription(value)
            if (!value.trim()) setSuggestionsPaused(false)
            dictation.updateText('description', value)
          }} dictation={dictation} suggestionsPaused={suggestionsPaused} offline={offline}
            onCategory={(value) => { setCategory(value); setChoice('') }}
            validation={validateDescription ? fieldErrors : { description: '', category: '' }} />
        </div>}
        {step === 'location' && <ReportLocationStep selection={selection} select={select} loading={locating}
          result={lookupData} failure={lookupError} fieldError={error} retry={() => { setError(''); lookup.retry() }}
          edits={addressEdits} offline={offline} cachedAddress={suggestedAddress}
          edit={(key, value) => setAddressEdits((current) => ({ ...current, [key]: value }))}
          replaceEdits={() => setAddressEdits((current) => {
            const next = { ...current }
            for (const [key] of addressFields) {
              if (lookupData?.address?.[key]) delete next[key]
            }
            return next
          })} />}
        {step === 'evidence' && <>
          <EvidencePicker items={evidence} setItems={setEvidence}
            processing={checkingEvidence} setProcessing={setCheckingEvidence} />
          {evidence.length > 0 && <p className="report-storage-note" role="status">Espacio usado en este dispositivo: {
            mediaSize(evidence.reduce((bytes, item) => bytes + item.file.size, 0))}.</p>}
        </>}
        {step === 'review' && <ReportReview title={title} description={description} category={category} point={point}
          address={address} municipality={municipalityLabel} evidence={evidence} busy={busy} edit={edit} offline={offline}
          onVideoDuration={(id, duration) => setEvidence((current) => current.map((item) =>
            item.id === id ? { ...item, duration } : item))}>
          <section className="report-review-card report-review-matches" aria-label="Posibles coincidencias">
            <h3><ListFilter size={18} aria-hidden="true" /> Posibles coincidencias cerca de ti</h3>
            {!searchKey && <p>Confirma la ubicación para consultar las coincidencias.</p>}
            {searchKey && duplicates.state.status === 'loading' && <p role="status">Buscando posibles coincidencias…</p>}
            {searchKey && duplicates.state.status === 'error' && <>
              <ErrorMessage error={citizenError(duplicates.state.error, 'No pudimos buscar coincidencias con otros reportes.')} />
              <Button variant="secondary" disabled={busy} onClick={() => { setChoice(''); duplicates.retry() }}>Reintentar búsqueda</Button>
              <p>Puedes continuar como un incidente nuevo.</p>
            </>}
            {searchKey && duplicates.state.status === 'success' && (duplicates.state.data.candidates.length === 0
              ? <Empty>No hay coincidencias en esta ubicación.</Empty> : <fieldset className="incident-candidate-options" disabled={busy}>
                <legend>¿Qué problema quieres reportar?</legend>
                <label><input type="radio" name="candidate" checked={!choice} onChange={() => setChoice('')} />
                  Crear un reporte diferente</label>
                {duplicates.state.data.candidates.map((candidate) => {
                  const summaryState: PublicCommunitySummaryState = candidateSummaries.state.status === 'success'
                    ? { status: 'success', data: candidateSummaries.state.data.find((item) => item.incidentId === candidate.incidentId) ?? null }
                    : candidateSummaries.state
                  const address = candidate.address
                  const addressText = [[address?.street, address?.exteriorNumber].filter(Boolean).join(' '),
                    address?.neighborhood, address?.municipality].filter(Boolean).join(', ')
                  return <div className="incident-candidate-card" key={candidate.incidentId}>
                  <label className="incident-candidate-choice">
                    <input type="radio" name="candidate" checked={choice === candidate.incidentId} onChange={() => setChoice(candidate.incidentId)} />
                    <span>
                      <strong>{candidate.title || 'Título no disponible'}</strong>
                      {candidate.folio && <small>Folio {candidate.folio}</small>}
                      <span>{categories[candidate.categoryCode]} · {candidate.status === 'Pending'
                        ? 'Pendiente de revisión' : incidentStatuses[candidate.status]} · {Math.round(candidate.distanceMeters)} m</span>
                      {addressText && <small>{addressText}</small>}
                    </span>
                  </label>
                  <div className="incident-candidate-participation">
                    <Link className="btn secondary" to={paths.incident(candidate.incidentId)}>Ver problema</Link>
                    <CommunityPanel id={candidate.incidentId} publicSummaryState={summaryState} />
                  </div>
                </div>})}
              </fieldset>)}
          </section>
        </ReportReview>}
        {step !== 'location' && <ErrorMessage error={error} />}
      </div>
      <footer className="report-action-bar">
        <div>
          <p className="report-save-status" role="status"><Save size={17} aria-hidden="true" /> <span>{
            dirty ? 'Cambios pendientes de guardar en este dispositivo…' : saved.status === 'pending'
              ? 'Pendiente de envío. Revisa el reporte con conexión para enviarlo al municipio.'
              : saved.revision > 0 ? 'Borrador guardado en este dispositivo.' : 'El borrador se guarda automáticamente.'
          }</span></p>
          {problem && <><ErrorMessage error={problem} />
            <Button variant="secondary" onClick={() => void flush().catch(() => {})}>Reintentar guardado</Button></>}
        </div>
        <div className="button-row report-wizard-actions">
          {failureStep && <Button variant="secondary" onClick={() => edit(failureStep)}>Corregir {steps[failureStep].label.toLowerCase()}</Button>}
          {stepIndex > 0 && !returnToReview && <Button variant="secondary" disabled={busy || checkingEvidence}
            onClick={() => move(stepOrder[stepIndex - 1])}>Anterior</Button>}
          {step === 'review' && !offline && <Button variant="secondary" disabled={busy || checkingEvidence}
            onClick={() => void flush({ status: 'pending' }).catch(() => {})}>Guardar para después</Button>}
          <Button type="submit" disabled={busy || checkingEvidence
            || (step === 'review' && Boolean(searchKey) && duplicates.state.status === 'loading')}>
            {step === 'review' ? busy ? 'Comprobando envío…' : offline ? 'Dejar pendiente de envío' : 'Enviar reporte' : returnToReview ? 'Volver a revisión' : 'Continuar'}
            {step !== 'review' && <ArrowRight size={17} aria-hidden="true" />}
          </Button>
        </div>
      </footer>
    </form>
  </>
}
