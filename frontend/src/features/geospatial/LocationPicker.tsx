import { useState } from 'react'
import { MapPin, Navigation, Search } from 'lucide-react'
import {
  Badge,
  Button,
  ErrorMessage,
  MunicipalitySelect,
} from '../../components/ui'
import {
  municipalities,
  matchesText,
  type Coordinates,
  type Municipality,
} from '../../types/civic'
import { CivicMap } from './Map'

const places: {
  name: string
  municipality: Municipality
  center: Coordinates
}[] = [
  {
    name: 'Av. Araucarias, Indeco Ánimas',
    municipality: 'Xalapa',
    center: [-96.89042, 19.53111],
  },
  {
    name: 'Centro Histórico de Xalapa',
    municipality: 'Xalapa',
    center: [-96.92265, 19.52817],
  },
  {
    name: 'Centro de Coatepec',
    municipality: 'Coatepec',
    center: [-96.96132, 19.45302],
  },
]
export type ReportLocation = {
  municipality: Municipality
  location: string
  coordinates: Coordinates | null
}
export function LocationPicker({
  value,
  onChange,
}: {
  value: ReportLocation
  onChange: (value: ReportLocation) => void
}) {
  const [query, setQuery] = useState('')
  const [focus, setFocus] = useState<{ center: Coordinates; zoom: number }>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const suggestions = query.trim()
    ? places.filter((place) => matchesText(place.name, query))
    : []
  const pick = (coordinates: Coordinates) => onChange({ ...value, coordinates })
  function useLocation() {
    setError('')
    if (!navigator.geolocation) {
      setError('Tu navegador no admite la ubicación GPS.')
      return
    }
    setLoading(true)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const center: Coordinates = [
          position.coords.longitude,
          position.coords.latitude,
        ]
        pick(center)
        setFocus({ center, zoom: 16 })
        setLoading(false)
      },
      () => {
        setError(
          'No se pudo obtener tu ubicación. Revisa el permiso o elige un punto en el mapa.',
        )
        setLoading(false)
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }
  return (
    <div className="location-step">
      <div className="map-toolbar">
        <div className="search-box">
          <Search />
          <input
            aria-label="Buscar referencia"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar calle, colonia o referencia…"
          />
        </div>
        <Button
          variant="secondary"
          icon={Navigation}
          onClick={useLocation}
          disabled={loading}
        >
          {loading ? 'Localizando…' : 'Usar mi ubicación'}
        </Button>
      </div>
      {query.trim() && (
        <div className="location-results">
          {suggestions.length ? (
            suggestions.map((place) => (
              <Button
                key={place.name}
                variant="secondary"
                onClick={() => {
                  onChange({
                    municipality: place.municipality,
                    location: place.name,
                    coordinates: place.center,
                  })
                  setFocus({ center: place.center, zoom: 16 })
                  setQuery('')
                }}
              >
                {place.name}
              </Button>
            ))
          ) : (
            <small>
              Sin coincidencias en las referencias de la demostración.
            </small>
          )}
        </div>
      )}
      <ErrorMessage error={error} />
      <CivicMap
        interactive
        center={municipalities[value.municipality]}
        selected={value.coordinates ?? undefined}
        focus={focus}
        onPick={pick}
      />
      <div className="location-confirm">
        <span>
          <MapPin />
        </span>
        <div>
          <small>UBICACIÓN SELECCIONADA</small>
          {value.coordinates ? (
            <b>
              {value.coordinates[1].toFixed(6)},{' '}
              {value.coordinates[0].toFixed(6)}
            </b>
          ) : (
            <b>Selecciona un punto en el mapa</b>
          )}
          <p>{value.municipality}, Veracruz</p>
        </div>
        <Badge tone={value.coordinates ? 'green' : 'gray'}>
          {value.coordinates ? 'Punto seleccionado' : 'Pendiente'}
        </Badge>
      </div>
      <div className="two-cols location-fields">
        <label>
          Municipio
          <MunicipalitySelect
            value={value.municipality}
            onChange={(name) => {
              if (!name || name === value.municipality) return
              onChange({ municipality: name, coordinates: null, location: '' })
              setFocus({ center: municipalities[name], zoom: 12.5 })
            }}
          />
        </label>
        <label>
          Calle o referencia
          <input
            aria-label="Calle o referencia"
            maxLength={150}
            value={value.location}
            onChange={(event) =>
              onChange({ ...value, location: event.target.value })
            }
            placeholder="Ej. Av. Araucarias"
          />
        </label>
      </div>
    </div>
  )
}
