import { useEffect, useId, useState } from 'react'
import { Check, Construction, Plus, Sparkles } from 'lucide-react'
import { ErrorMessage, errorText } from '../../components/ui'
import { gateway } from '../../services/gateway'
import { categories, type Category, type Suggestion } from '../../types/civic'
import { reportLimits } from './reportWizardValidation'
import { VoiceDictationField, type ReportDictation } from './VoiceDictation'
import { citizenError } from './citizenFeedback'

export function isCategory(value: string): value is Category {
  return Object.hasOwn(categories, value)
}
export function CategoryFields({
  description,
  category,
  onDescription,
  onCategory,
  validation,
  dictation,
  suggestionsPaused = false,
  offline = false,
}: {
  description: string
  category: Category | ''
  onDescription: (value: string) => void
  onCategory: (value: Category | '') => void
  validation?: { description: string; category: string }
  dictation?: ReportDictation
  suggestionsPaused?: boolean
  offline?: boolean
}) {
  const id = useId()
  const [results, setResults] = useState<Suggestion[]>([])
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const citizen = Boolean(validation)
  useEffect(() => {
    const search = description.trim()
    setResults([])
    setError('')
    if (offline || suggestionsPaused || search.length < 3) {
      setStatus('')
      return
    }
    const controller = new AbortController()
    setStatus('Buscando categorías…')
    const timer = window.setTimeout(async () => {
      try {
        const items = await gateway.incidents.suggestions(search, controller.signal)
        if (!controller.signal.aborted) {
          setResults(items)
          setStatus(
            items.length
              ? ''
              : 'Sin sugerencias. Puedes elegir la categoría manualmente.',
          )
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError(citizen ? citizenError(failure, 'No pudimos consultar las sugerencias. Puedes elegir una categoría.')
            : errorText(failure))
          setStatus('')
        }
      }
    }, 350)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [citizen, description, retry, suggestionsPaused, offline])

  return (
    <>
      <VoiceDictationField field="description" value={description} dictation={dictation}>
        <label className={validation ? 'report-text-field' : undefined}>
          <span id={id + '-description'}>Descripción del problema {validation && <span className="report-required" aria-hidden="true">Obligatorio</span>}</span>
          <textarea
            name="description"
            required={Boolean(validation)}
            aria-labelledby={id + '-description'}
            aria-invalid={validation?.description ? true : undefined}
            aria-describedby={id + '-count' + (validation?.description ? ' ' + id + '-description-error' : '')}
            value={description}
            onChange={(e) => onDescription(e.target.value)}
            maxLength={reportLimits.description}
            placeholder="Ej. Hay un bache profundo que pone en riesgo a quienes pasan por la avenida."
          />
          <small id={id + '-count'}>{description.length}/{reportLimits.description} caracteres</small>
        </label>
      </VoiceDictationField>
      {validation?.description && <p id={id + '-description-error'} className="form-error" role="alert">{validation.description}</p>}
      {suggestionsPaused && <p className="field-status">Selecciona la categoría de tu descripción dictada.</p>}
      {!suggestionsPaused && status && (
        <p role="status" className="field-status">
          {status}
        </p>
      )}
      {!suggestionsPaused && <ErrorMessage error={error} />}
      {!suggestionsPaused && error && (
        <button
          className="text-action"
          type="button"
          onClick={() => setRetry((value) => value + 1)}
        >
          Reintentar sugerencias
        </button>
      )}
      {!suggestionsPaused && results.map((item) => (
        <div className="suggestion" key={item.code}>
          <div>
            <Sparkles />
            <span>
              <small>SUGERENCIA DEL SERVICIO DE INCIDENTES</small>
              <b>{item.name}</b>
              <p>Coincidencias · {item.matchedTerms.join(', ')}</p>
            </span>
          </div>
          {isCategory(item.code) && (
            <button
              type="button"
              className={category === item.code ? 'selected' : ''}
              onClick={() => onCategory(item.code as Category)}
            >
              {category === item.code ? <Check /> : <Plus />}
              {category === item.code ? 'Seleccionada' : 'Usar categoría'}
            </button>
          )}
        </div>
      ))}
      <label className="category-select">
        <Construction size={19} />
        <span>
          {validation
            ? <span className="report-category-label">Categoría <span className="report-required" aria-hidden="true">Obligatorio</span></span>
            : 'Categoría'}
          <select
            name="category"
            required={Boolean(validation)}
            aria-invalid={validation?.category ? true : undefined}
            aria-describedby={validation?.category ? id + '-category-error' : undefined}
            value={category}
            onChange={(event) =>
              onCategory(
                isCategory(event.target.value) ? event.target.value : '',
              )
            }
          >
            <option value="">Selecciona una categoría</option>
            {Object.entries(categories).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </span>
      </label>
      {validation?.category && <p id={id + '-category-error'} className="form-error" role="alert">{validation.category}</p>}
    </>
  )
}
