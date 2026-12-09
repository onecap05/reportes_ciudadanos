import { useEffect, useMemo, useRef, useState } from 'react'
import { LocateFixed, MapPin } from 'lucide-react'
import { Button, ErrorMessage, errorText } from '../../components/ui'
import type { GeoPosition } from '../../services/geospatial'
import type { Point, ReportAddress, ReportLocationCheck } from '../../services/incidents'
import { CivicMap } from '../geospatial/Map'
import { addressFields, locateDevice, parseCoordinates, type ReportPosition } from './reportLocation'
import { citizenError, territoryMessage } from './citizenFeedback'
import './ReportLocationStep.css'

const statusMessage: Record<ReportLocationCheck['addressStatus'], string> = {
  suggested: 'Revisa la dirección sugerida y corrige los datos que hagan falta.',
  no_address: 'El proveedor no encontró una dirección. Puedes escribirla manualmente.',
  not_configured: 'Puedes escribir la dirección en los campos de abajo.',
  unavailable: 'No se pudo consultar la dirección. Puedes reintentar o escribirla manualmente.',
  busy: 'El servicio de direcciones está ocupado. Puedes reintentar o escribir la dirección.',
}

function positionOf(point?: Point): GeoPosition | undefined {
  return point && [point.longitude, point.latitude]
}

export function ReportLocationStep({ selection, select, loading, result, failure, fieldError, retry, edits, edit, replaceEdits, offline, cachedAddress }: {
  selection?: ReportPosition; select: (selection: ReportPosition) => void; loading: boolean
  result?: ReportLocationCheck; failure?: unknown; retry: () => void
  fieldError: string
  offline?: boolean
  cachedAddress?: ReportAddress | null
  edits: ReportAddress; edit: (key: keyof ReportAddress, value: string) => void; replaceEdits: () => void
}) {
  const point = selection?.point
  const selected = useMemo(() => positionOf(point), [point])
  const [focus, setFocus] = useState(() => selected ? { center: selected, zoom: 16 } : undefined)
  const [gpsPending, setGpsPending] = useState(false)
  const [gpsError, setGpsError] = useState('')
  const [coordinateError, setCoordinateError] = useState('')
  const [draft, setDraft] = useState<{ point?: Point; latitude: string; longitude: string }>()
  const request = useRef(0)
  useEffect(() => () => { request.current++ }, [])

  function choose(position: ReportPosition, center: boolean) {
    request.current++
    setGpsPending(false)
    setGpsError('')
    setCoordinateError('')
    setDraft(undefined)
    select(position)
    if (center) setFocus({ center: [position.point.longitude, position.point.latitude], zoom: 16 })
  }

  async function useCurrentPosition() {
    const version = ++request.current
    setGpsError('')
    setGpsPending(true)
    try {
      const position = await locateDevice(window.isSecureContext ? navigator.geolocation : undefined)
      if (request.current === version) choose(position, true)
    } catch (error) {
      if (request.current === version) { setGpsPending(false); setGpsError(errorText(error)) }
    }
  }

  const suggestion = result?.address ?? cachedAddress
  const hasOverrides = addressFields.some(([key]) => key !== 'reference' && Object.hasOwn(edits, key))
  const canReplace = addressFields.some(([key]) => key !== 'reference' && Object.hasOwn(edits, key)
    && suggestion?.[key] && (edits[key] ?? '').trim() !== suggestion[key]?.trim())
  const coordinates = draft?.point === point && draft ? draft : {
    point, latitude: point?.latitude.toString() ?? '', longitude: point?.longitude.toString() ?? '',
  }

  return <section className="report-location">
    <div className="report-location-map">
      <p>Marca dónde está el problema. Puedes usar tu ubicación, tocar el mapa o arrastrar el marcador.</p>
      <Button icon={LocateFixed} disabled={gpsPending} onClick={() => void useCurrentPosition()}>
        {gpsPending ? 'Obteniendo tu ubicación…' : 'Usar mi ubicación actual'}
      </Button>
      <ErrorMessage error={gpsError} />
      {offline ? <p role="status">El mapa necesita conexión. Puedes usar la ubicación del dispositivo o indicar las coordenadas.</p>
        : <CivicMap interactive draggableSelection showGeolocate={false} selected={selected} focus={focus}
          onPointSelect={([longitude, latitude]) => choose({ point: { latitude, longitude } }, false)} />}
      <p className="report-location-selection" role="status"><MapPin size={18} aria-hidden="true" />
        {point ? 'Punto seleccionado para el reporte.' : offline ? 'Agrega un punto para el reporte.' : 'Selecciona un punto en el mapa.'}
        {selection?.accuracy !== undefined && <span>Precisión aproximada de {Math.ceil(selection.accuracy)} m.
          {selection.accuracy > 100 && ' Ajusta el marcador si el punto no coincide con el problema.'}</span>}
      </p>
      <ErrorMessage error={failure !== undefined
        ? citizenError(failure, 'No se pudo validar la cobertura de la ubicación. Reintenta la consulta.') : fieldError} />
      {loading && <p role="status">Validando la ubicación y consultando la dirección…</p>}
      {result && <p role="status">{statusMessage[result.addressStatus]}</p>}
      {((failure !== undefined && !territoryMessage(failure)) || result?.addressStatus === 'unavailable' || result?.addressStatus === 'busy') &&
        <Button variant="secondary" onClick={retry}>Reintentar consulta</Button>}
    </div>
    <fieldset className="report-location-address">
      <legend>Dirección del problema</legend>
      <p>Los datos son opcionales. El municipio que recibe el reporte se determina con el punto del mapa.</p>
      {hasOverrides && point && <p role="status">Se conservan tus correcciones al cambiar el punto. Los demás campos usan la nueva sugerencia.</p>}
      {result?.address && canReplace && <Button variant="secondary" onClick={replaceEdits}>Usar la nueva dirección sugerida</Button>}
      <div className="report-location-fields">
        {addressFields.map(([key, label, maxLength]) => <label key={key}>
          {label}
          {key === 'reference'
            ? <textarea rows={2} maxLength={maxLength} value={edits[key] ?? ''} onChange={(event) => edit(key, event.target.value)} />
            : <input maxLength={maxLength} value={edits[key] ?? suggestion?.[key] ?? ''}
              inputMode={key === 'postalCode' ? 'numeric' : undefined} onChange={(event) => edit(key, event.target.value)} />}
        </label>)}
      </div>
    </fieldset>
    <details className="report-location-coordinates" open={offline || undefined}>
      <summary>Coordenadas</summary>
      <div className="report-location-fields">
        <label>Latitud<input inputMode="decimal" value={coordinates.latitude}
          onChange={(event) => setDraft({ ...coordinates, latitude: event.target.value })} /></label>
        <label>Longitud<input inputMode="decimal" value={coordinates.longitude}
          onChange={(event) => setDraft({ ...coordinates, longitude: event.target.value })} /></label>
      </div>
      <Button variant="secondary" onClick={() => {
        const next = parseCoordinates(coordinates.latitude, coordinates.longitude)
        if (next) choose({ point: next }, true)
        else setCoordinateError('Introduce una latitud entre −90 y 90 y una longitud entre −180 y 180.')
      }}>Aplicar coordenadas</Button>
      <ErrorMessage error={coordinateError} />
    </details>
    {result?.addressStatus === 'suggested' && <small>Dirección aproximada con datos de <a
      href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>.</small>}
  </section>
}
