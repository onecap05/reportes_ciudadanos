import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, FileText, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { paths } from '../../app/routes'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, ThemeButton, errorText } from '../../components/ui'
import { useAccount } from '../../services/connectedAccount'
import type { GeoPosition } from '../../services/geospatial'
import { citizenIncidents, type CitizenReport, type Point, type ReportInput } from '../../services/incidents'
import { categories, type Category } from '../../types/civic'
import { CivicMap } from '../geospatial/Map'
import { CategoryFields } from './CategoryFields'

const steps = ['Descripción', 'Ubicación', 'Evidencia', 'Contacto', 'Revisión']
const photoTypes = ['image/jpeg', 'image/png', 'image/webp']
const photoLimit = 3
const photoBytes = 10 * 1024 * 1024
type Photo = { file: File; state: 'pending' | 'saved' | 'error'; error?: string }

function coordinates(latitude: string, longitude: string): Point | null {
  if (!latitude.trim() || !longitude.trim()) return null
  const lat = Number(latitude)
  const lon = Number(longitude)
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180
    ? { latitude: lat, longitude: lon } : null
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
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [choice, setChoice] = useState('')
  const [report, setReport] = useState<CitizenReport>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const submission = useRef<{ body: string; key: string } | undefined>(undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  const shouldFocus = useRef(false)
  const point = coordinates(latitude, longitude)
  const location = point && category ? { ...point, categoryCode: category } : null
  const searchKey = location && step === 4 && !report ? JSON.stringify(location) : ''
  const duplicates = useApiQuery(searchKey, (signal) => citizenIncidents.duplicates(location!, signal))

  useEffect(() => {
    if (shouldFocus.current) heading.current?.focus()
  }, [step, report])

  function move(next: number) {
    shouldFocus.current = true
    setError('')
    setStep(next)
  }

  function setPoint([lon, lat]: GeoPosition) {
    setLongitude(lon.toFixed(6))
    setLatitude(lat.toFixed(6))
    setChoice('')
  }

  function addFiles(files: FileList | null) {
    if (!files?.length) return
    const selected = Array.from(files)
    if (photos.length + selected.length > photoLimit) {
      setError('Puedes adjuntar hasta tres fotografías.')
      return
    }
    if (selected.some((file) => !photoTypes.includes(file.type) || file.size === 0 || file.size > photoBytes)) {
      setError('Elige fotografías JPEG, PNG o WebP de hasta 10 MiB.')
      return
    }
    setError('')
    setPhotos((current) => [...current, ...selected.map((file): Photo => ({ file, state: 'pending' }))])
  }

  async function upload(reportId: string) {
    for (const [index, photo] of photos.entries()) {
      if (photo.state === 'saved') continue
      let result: Photo
      try {
        await citizenIncidents.upload(reportId, photo.file)
        result = { file: photo.file, state: 'saved' }
      } catch (failure) {
        result = { file: photo.file, state: 'error', error: errorText(failure) }
      }
      setPhotos((current) => current.map((item, position) => position === index ? result : item))
    }
  }

  async function sendReport() {
    if (!location || inFlight.current) return
    if (choice && (duplicates.state.status !== 'success' ||
        !duplicates.state.data.candidates.some((candidate) => candidate.incidentId === choice))) {
      setError('Actualiza las coincidencias y vuelve a seleccionar el incidente.')
      return
    }
    const input: ReportInput = { ...location, title: title.trim(), description, ...(choice ? { existingIncidentId: choice } : {}) }
    const body = JSON.stringify(input)
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      if (submission.current?.body !== body) submission.current = { body, key: crypto.randomUUID() }
      const created = await citizenIncidents.create(input, submission.current.key)
      setReport(created)
      await upload(created.id)
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function retryPhotos(id: string) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try { await upload(id) }
    finally { inFlight.current = false; setBusy(false) }
  }

  function advance(event: FormEvent) {
    event.preventDefault()
    if (step === 0 && (!title.trim() || !description.trim() || !category)) {
      setError('Escribe un título y una descripción y selecciona una categoría.')
    } else if (step === 1 && !point) {
      setError('Selecciona un punto o introduce coordenadas válidas.')
    } else if (step === 4) {
      void sendReport()
    } else {
      move(step + 1)
    }
  }

  if (report) return <div className="wizard-body">
    <section className="form-section" aria-busy={busy}>
      <h2 ref={heading} tabIndex={-1}>Reporte registrado</h2>
      <p role="status">Tu folio es <strong>{report.folio}</strong>.</p>
      {busy && <p role="status">Enviando fotografías…</p>}
      {photos.length > 0 && <ul>{photos.map((photo, index) => <li key={index}>
        {photo.file.name} · {photo.state === 'saved' ? 'Guardada' : photo.state === 'pending' ? 'Pendiente' : 'No se pudo guardar'}
        <ErrorMessage error={photo.error ?? ''} />
      </li>)}</ul>}
      {!busy && photos.some((item) => item.state === 'error') && <Button variant="secondary" onClick={() => void retryPhotos(report.id)}>Reintentar fotografías</Button>}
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
        <h2 ref={heading} tabIndex={-1}>{steps[step]}</h2>
        {step === 0 && <>
          <div className="section-icon"><FileText /></div>
          <label>Título<input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <CategoryFields description={description} category={category} onDescription={setDescription}
            onCategory={(value) => { setCategory(value); setChoice('') }} />
        </>}
        {step === 1 && <>
          <p>Selecciona el lugar en el mapa, usa su control de ubicación o introduce las coordenadas.</p>
          <CivicMap interactive selected={point ? [point.longitude, point.latitude] : undefined} onPointSelect={setPoint} />
          <div className="button-row">
            <label>Latitud<input type="number" min="-90" max="90" step="any" value={latitude}
              onChange={(event) => { setLatitude(event.target.value); setChoice('') }} /></label>
            <label>Longitud<input type="number" min="-180" max="180" step="any" value={longitude}
              onChange={(event) => { setLongitude(event.target.value); setChoice('') }} /></label>
          </div>
        </>}
        {step === 2 && <>
          <label>Fotografías opcionales
            <input type="file" multiple accept={photoTypes.join(',')} onChange={(event) => {
              addFiles(event.target.files)
              event.target.value = ''
            }} />
          </label>
          <p>Hasta tres fotografías JPEG, PNG o WebP de 10 MiB cada una.</p>
          {photos.length > 0 && <ul>{photos.map((photo, index) => <li key={index}>
            {photo.file.name}{' '}
            <Button type="button" variant="secondary" aria-label={'Quitar ' + photo.file.name}
              onClick={() => setPhotos((current) => current.filter((_, position) => position !== index))}>Quitar</Button>
          </li>)}</ul>}
        </>}
        {step === 3 && <p>El reporte quedará asociado a tu cuenta verificada{account ? <> ({account.email})</> : null}.</p>}
        {step === 4 && <>
          <h3>{title}</h3><p>{description}</p>
          {location && <p>{categories[location.categoryCode]} · {location.latitude}, {location.longitude} · {photos.length} fotos</p>}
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
          {step > 0 && <Button type="button" variant="secondary" disabled={busy} onClick={() => move(step - 1)}>Anterior</Button>}
          <Button type="submit" disabled={busy || (step === 4 && duplicates.state.status === 'loading')}>
            {step === 4 ? busy ? 'Registrando…' : 'Enviar reporte' : 'Continuar'}
          </Button>
        </div>
      </div>
    </form>
  </>
}
