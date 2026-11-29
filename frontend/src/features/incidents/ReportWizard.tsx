import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Lightbulb,
  ListFilter,
  X,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useCivic, useDemo } from '../../app/context'
import { paths } from '../../app/routes'
import {
  Badge,
  Button,
  Empty,
  ErrorMessage,
  errorText,
  ThemeButton,
} from '../../components/ui'
import { PhotoUpload } from '../../components/PhotoUpload'
import {
  categories,
  distanceMeters,
  type Category,
  type Photo,
} from '../../types/civic'
import { demo, demoReportTitle } from '../../services/demo/store'
import { connected } from '../../services/http'
import { clearStorageKey, migrateStorageKey } from '../../services/storage'
import {
  LocationPicker,
  type ReportLocation,
} from '../geospatial/LocationPicker'
import { CivicMap } from '../geospatial/Map'
import { CategoryFields } from './CategoryFields'
import { ConfirmButton } from '../community/ConfirmButton'

const steps = [
  'Descripción',
  'Ubicación',
  'Evidencia',
  'Coincidencias',
  'Confirmación',
]
const titles = [
  'Describe el problema',
  'Señala la ubicación',
  'Agrega evidencia',
  'Revisa coincidencias',
  'Confirma tu reporte',
]
type Draft = {
  description: string
  category: Category | ''
  location: ReportLocation
  photos: Photo[]
}
const emptyDraft: Draft = {
  description: '',
  category: '',
  location: { municipality: 'Xalapa', location: '', coordinates: null },
  photos: [],
}

function loadDraft(
  key: string,
  municipality: ReportLocation['municipality'],
): Draft {
  try {
    const data = localStorage.getItem(migrateStorageKey(localStorage, key))
    if (data) return JSON.parse(data) as Draft
  } catch {
    /* an invalid or inaccessible draft can be re-entered */
  }
  return { ...emptyDraft, location: { ...emptyDraft.location, municipality } }
}
export function ReportWizard({ preview = false }: { preview?: boolean }) {
  const { session, toast } = useCivic()
  const { incidents, profiles } = useDemo()
  const navigate = useNavigate()
  const key = `urbango-draft-${session?.id ?? 'preview'}`
  const [draft, setDraft] = useState(() =>
    preview
      ? emptyDraft
      : loadDraft(key, session ? profiles[session.id].municipality : 'Xalapa'),
  )
  const [step, setStep] = useState(0)
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(true)
  const [folio, setFolio] = useState('')
  const { description, category, location, photos } = draft
  useEffect(() => {
    if (preview || folio) return
    try {
      localStorage.setItem(
        migrateStorageKey(localStorage, key),
        JSON.stringify(draft),
      )
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }, [draft, folio, key, preview])
  const matches =
    location.coordinates && category
      ? incidents
          .filter(
            (item) =>
              item.category === category &&
              item.municipality === location.municipality &&
              !['Resuelto', 'Duplicado', 'Rechazado'].includes(item.status),
          )
          .map((item) => ({
            item,
            distance: distanceMeters(location.coordinates!, item.coordinates),
          }))
          .filter((match) => match.distance <= 300)
          .sort((a, b) => a.distance - b.distance)
      : []
  function move(target: number) {
    setError('')
    setStep(target)
    window.scrollTo(0, 0)
  }
  function next() {
    if (step === 0 && (description.trim().length < 12 || !category)) {
      setError(
        'Describe el problema con al menos 12 caracteres y selecciona una categoría.',
      )
    } else if (
      step === 1 &&
      (!location.coordinates || !location.location.trim())
    ) {
      setError('Elige un punto y escribe una calle o referencia.')
    } else move(step + 1)
  }
  function submit() {
    if (
      !accepted ||
      !session ||
      !category ||
      !location.coordinates ||
      connected
    )
      return
    try {
      const id = demo.submitReport(
        {
          title: demoReportTitle(description, category),
          description: description.trim(),
          category,
          municipality: location.municipality,
          location: `${location.location.trim()}, ${location.municipality}`,
          coordinates: location.coordinates,
          photos,
        },
        session.id,
      )
      setFolio(id)
      clearStorageKey(localStorage, key)
      toast('Reporte publicado en la demostración.')
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  if (folio)
    return (
      <div className="success-screen">
        <div>
          <span>
            <Check />
          </span>
          <h1>¡Reporte publicado!</h1>
          <p>Consulta el seguimiento de tu reporte de demostración.</p>
          <div className="folio-box">
            <small>NÚMERO DE SEGUIMIENTO</small>
            <b>{folio}</b>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(folio)
                  toast('Folio copiado.')
                } catch {
                  setError(
                    'No se pudo copiar el folio. Puedes seleccionarlo y copiarlo manualmente.',
                  )
                }
              }}
            >
              Copiar
            </button>
          </div>
          <ErrorMessage error={error} />
          <div className="button-row">
            <Link className="btn primary" to={paths.incident(folio)}>
              Ver seguimiento
            </Link>
            <Link className="btn secondary" to={paths.citizen}>
              Volver al inicio
            </Link>
          </div>
        </div>
      </div>
    )
  const back = () =>
    step === 0
      ? navigate(preview ? paths.landing : paths.citizen)
      : move(step - 1)
  return (
    <div className="wizard-page">
      <div className="wizard-header">
        <button onClick={back} aria-label="Volver">
          <ArrowLeft />
        </button>
        <div>
          <h1>{preview ? 'Sugerencias de categorías' : 'Crear reporte'}</h1>
          <p>
            {preview
              ? connected
                ? 'Servicio de incidentes · Gateway'
                : 'Catálogo de demostración'
              : `Paso ${step + 1} de 5 · ${titles[step]}`}
          </p>
        </div>
        {preview ? (
          <ThemeButton />
        ) : (
          <button
            onClick={() => navigate(paths.citizen)}
            aria-label="Cerrar reporte"
          >
            <X />
          </button>
        )}
      </div>
      {!preview && (
        <div className="progress">
          {steps.map((label, index) => (
            <div
              className={index <= step ? 'active' : ''}
              key={label}
              aria-current={index === step ? 'step' : undefined}
            >
              <span>{index < step ? <Check /> : index + 1}</span>
              <small>{label}</small>
            </div>
          ))}
        </div>
      )}
      <div className="wizard-body">
        {step === 0 && (
          <div className="form-section">
            <div className="section-icon">
              <FileText />
            </div>
            <h2>¿Qué está pasando?</h2>
            <p>
              {preview
                ? 'Describe un problema para consultar categorías. La publicación requiere el servicio de reportes y una sesión.'
                : 'Describe el problema con tus propias palabras. Entre más detalles, mejor podremos canalizarlo.'}
            </p>
            <CategoryFields
              description={description}
              category={category}
              onDescription={(value) =>
                setDraft({ ...draft, description: value })
              }
              onCategory={(value) => setDraft({ ...draft, category: value })}
            />
          </div>
        )}
        {step === 1 && (
          <LocationPicker
            value={location}
            onChange={(value) =>
              setDraft((previous) => ({ ...previous, location: value }))
            }
          />
        )}
        {step === 2 && (
          <div className="form-section evidence">
            <div className="section-icon">
              <Camera />
            </div>
            <h2>Agrega evidencia</h2>
            <p>
              Las fotografías ayudan a validar y atender el problema. Puedes
              continuar sin fotos.
            </p>
            <PhotoUpload
              photos={photos}
              onChange={(value) =>
                setDraft((previous) => ({ ...previous, photos: value }))
              }
            />
            <div className="tip">
              <Lightbulb />
              <p>
                <b>Consejo para una buena evidencia</b>Incluye una toma cercana
                y otra que muestre el contexto de la calle.
              </p>
            </div>
          </div>
        )}
        {step === 3 && (
          <div className="form-section matches">
            <div className="section-icon">
              <ListFilter />
            </div>
            <h2>Revisa si ya fue reportado</h2>
            <p>
              Verifica si alguno de los incidentes cercanos describe el mismo
              problema.
            </p>
            {!matches.length && (
              <Empty>
                Sin reportes activos de esta categoría a menos de 300 metros.
              </Empty>
            )}
            {matches.map(({ item, distance }) => (
              <div className="match-card" key={item.folio}>
                {item.photos[0] ? (
                  <img src={item.photos[0].url} alt={item.photos[0].name} />
                ) : (
                  <div className="report-placeholder">
                    <FileText />
                  </div>
                )}
                <div>
                  <span>
                    <Badge>{item.status}</Badge>
                    <small>A {Math.round(distance)} m de tu ubicación</small>
                  </span>
                  <h3>{item.title}</h3>
                  <p>{item.location}</p>
                  <footer>
                    <ConfirmButton incident={item} />
                    <Link
                      className="text-action"
                      to={paths.incident(item.folio)}
                    >
                      Ver detalles
                    </Link>
                  </footer>
                </div>
              </div>
            ))}
          </div>
        )}
        {step === 4 && (
          <div className="form-section confirm">
            <div className="section-icon">
              <ClipboardCheck />
            </div>
            <h2>Revisa tu reporte</h2>
            <p>Confirma que la información sea correcta antes de publicarlo.</p>
            <div className="summary-block">
              <header>
                <h3>Problema reportado</h3>
                <button onClick={() => move(0)}>Editar</button>
              </header>
              <p>{description}</p>
              <Badge tone="blue">{category && categories[category]}</Badge>
            </div>
            <div className="summary-grid">
              <div>
                <header>
                  <h3>Ubicación</h3>
                  <button onClick={() => move(1)}>Editar</button>
                </header>
                <CivicMap
                  center={location.coordinates ?? undefined}
                  selected={location.coordinates ?? undefined}
                  zoom={15}
                />
                <p>
                  <b>{location.location}</b>
                  <br />
                  {location.municipality}, Veracruz
                </p>
              </div>
              <div>
                <header>
                  <h3>Evidencia</h3>
                  <button onClick={() => move(2)}>Editar</button>
                </header>
                {photos[0] && <img src={photos[0].url} alt={photos[0].name} />}
                <p>
                  {photos.length}{' '}
                  {photos.length === 1 ? 'fotografía' : 'fotografías'}
                </p>
              </div>
            </div>
            <label className="check terms">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(event) => setAccepted(event.target.checked)}
              />{' '}
              Confirmo que la información del reporte es correcta.
            </label>
          </div>
        )}
        <ErrorMessage error={error} />
      </div>
      {!preview && (
        <div className="wizard-footer">
          <Button variant="ghost" onClick={back}>
            Atrás
          </Button>
          <div>
            <small>
              {saved
                ? 'Tu borrador se guarda en este navegador'
                : 'No se pudo guardar el borrador en este navegador'}
            </small>
            {step < 4 ? (
              <Button onClick={next}>
                Continuar <ArrowRight size={17} />
              </Button>
            ) : (
              <Button icon={CheckCircle2} onClick={submit} disabled={!accepted}>
                Enviar reporte
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
