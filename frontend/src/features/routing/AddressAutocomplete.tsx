import { useEffect, useId, useState } from 'react'
import { useNetworkHint } from '../../app/pwa'
import { routing, type AddressMatch, type AddressSearch } from '../../services/routing'

export function AddressAutocomplete({ municipality, label, value, onSelect }: {
  municipality: string; label: string; value?: string; onSelect: (match: AddressMatch) => void
}) {
  const id = useId()
  const online = useNetworkHint()
  const [input, setInput] = useState<string>()
  const [result, setResult] = useState<{ query: string; data: AddressSearch }>()
  const [attempt, retry] = useState(0)
  const query = input?.trim() ?? ''
  const available = query.length >= 3 && online
  const data = result?.query === query ? result?.data : undefined

  useEffect(() => {
    if (!available) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void routing.address(municipality, query, controller.signal).then(
        data => { if (!controller.signal.aborted) setResult({ query, data }) },
        () => { if (!controller.signal.aborted) setResult({ query, data: { status: 'unavailable' } }) },
      )
    }, 400)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [attempt, available, municipality, query])

  const message = !online ? 'Sin conexión. Puedes elegir el punto en el mapa.'
    : available && !data ? 'Buscando direcciones…'
    : data?.status === 'not_configured' ? 'La búsqueda de direcciones no está configurada. Elige el punto en el mapa.'
    : data?.status === 'busy' ? 'La búsqueda alcanzó su límite temporal. Intenta en unos segundos o elige el punto en el mapa.'
    : data?.status === 'unavailable' ? 'La búsqueda no está disponible. Puedes elegir el punto en el mapa.'
    : data?.status === 'available' && !data.items?.length ? 'No hubo coincidencias.' : ''

  return <section className="route-address-search">
    <label htmlFor={id}>{label}</label>
    <input id={id} type="search" autoComplete="off" maxLength={140}
      placeholder="Calle, colonia o lugar" value={input ?? value ?? ''}
      onChange={event => {
        if (query !== event.target.value.trim()) setResult(undefined)
        setInput(event.target.value)
      }} />
    {message && <p role="status">{message}</p>}
    {available && data?.status === 'available' && !!data.items?.length && <ul aria-label="Sugerencias de dirección">
      {data.items.slice(0, 5).map((item, index) => <li key={index}>
        <button type="button" onClick={() => { setInput(undefined); setResult(undefined); onSelect(item) }}>
          {item.name && item.name !== item.label && <strong>{item.name}</strong>}
          <span>{item.label}</span>
        </button>
      </li>)}
    </ul>}
    {available && (data?.status === 'busy' || data?.status === 'unavailable') &&
      <button type="button" className="btn secondary" onClick={() => { setResult(undefined); retry(value => value + 1) }}>Reintentar</button>}
    <small>Autocompletado por <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a>{' · '}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© colaboradores de OpenStreetMap</a>.
      Se envía el texto que escribes en este buscador.</small>
  </section>
}
