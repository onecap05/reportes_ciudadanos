import { useEffect, useState } from 'react'
import { Check, Construction, Plus, Sparkles } from 'lucide-react'
import { ErrorMessage, errorText } from '../../components/ui'
import { gateway } from '../../services/gateway'
import { connected } from '../../services/http'
import { demoSuggestions } from '../../services/demo/suggestions'
import { categories, type Category, type Suggestion } from '../../types/civic'

export function isCategory(value: string): value is Category {
  return Object.hasOwn(categories, value)
}
export function CategoryFields({
  description,
  category,
  onDescription,
  onCategory,
}: {
  description: string
  category: Category | ''
  onDescription: (value: string) => void
  onCategory: (value: Category | '') => void
}) {
  const [results, setResults] = useState<Suggestion[]>([])
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const search = description.trim()
    setResults([])
    setError('')
    if (search.length < 3) {
      setStatus('')
      return
    }
    const controller = new AbortController()
    setStatus('Buscando categorías…')
    const timer = window.setTimeout(async () => {
      try {
        const items = connected
          ? await gateway.incidents.suggestions(search, controller.signal)
          : demoSuggestions(search)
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
          setError(errorText(failure))
          setStatus('')
        }
      }
    }, 350)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [description, retry])

  return (
    <>
      <label>
        Descripción del problema
        <textarea
          value={description}
          onChange={(e) => onDescription(e.target.value)}
          maxLength={500}
          placeholder="Ej. Hay un bache profundo que pone en riesgo a quienes pasan por la avenida."
        />
        <small>{description.length}/500 caracteres</small>
      </label>
      {status && (
        <p role="status" className="field-status">
          {status}
        </p>
      )}
      <ErrorMessage error={error} />
      {error && (
        <button
          className="text-action"
          onClick={() => setRetry((value) => value + 1)}
        >
          Reintentar sugerencias
        </button>
      )}
      {results.map((item) => (
        <div className="suggestion" key={item.code}>
          <div>
            <Sparkles />
            <span>
              <small>
                {connected
                  ? 'SUGERENCIA DEL SERVICIO DE INCIDENTES'
                  : 'SUGERENCIA DE DEMOSTRACIÓN'}
              </small>
              <b>{item.name}</b>
              <p>Coincidencias · {item.matchedTerms.join(', ')}</p>
            </span>
          </div>
          {isCategory(item.code) && (
            <button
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
          Categoría
          <select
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
    </>
  )
}
