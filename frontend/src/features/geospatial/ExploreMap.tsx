import { useState } from 'react'
import { CircleDot, Layers3, MapPin, Search, Users, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useCivic, useDemo } from '../../app/context'
import { paths } from '../../app/routes'
import { Badge, Empty, MunicipalitySelect } from '../../components/ui'
import { connected } from '../../services/http'
import {
  categories,
  formatDate,
  matchesText,
  municipalities,
  statuses,
  type Coordinates,
  type Incident,
  type Municipality,
} from '../../types/civic'
import { ConfirmButton } from '../community/ConfirmButton'
import { isCategory } from '../incidents/CategoryFields'
import { CivicMap } from './Map'

export function ExploreMap({ municipal = false }: { municipal?: boolean }) {
  const { municipality } = useCivic()
  const { incidents } = useDemo()
  const [params, setParams] = useSearchParams()
  const [city, setCity] = useState<Municipality | ''>('')
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [folio, setFolio] = useState('')
  const [focus, setFocus] = useState<{ center: Coordinates; zoom: number }>()
  const [legend, setLegend] = useState(true)
  const [grouped, setGrouped] = useState(true)
  const filterCity = municipal ? municipality : city
  const category = params.get('categoria') ?? ''
  const filtered = connected
    ? []
    : incidents.filter(
        (item) =>
          (!filterCity || item.municipality === filterCity) &&
          (!isCategory(category) || item.category === category) &&
          (!status || item.status === status) &&
          matchesText(`${item.title} ${item.location} ${item.folio}`, query),
      )
  const selected = filtered.find((item) => item.folio === folio)
  function select(item: Incident) {
    setFolio(item.folio)
    setFocus({ center: item.coordinates, zoom: 15.5 })
  }
  return (
    <div className={`map-page ${municipal ? 'municipal-map-view' : ''}`}>
      <div className="map-sidebar">
        <div className="map-title">
          <div>
            <h1>
              {municipal ? 'Incidentes en el municipio' : 'Explorar incidentes'}
            </h1>
            <p>
              {connected
                ? 'Catálogo de incidentes pendiente en el Gateway'
                : `${filtered.length} ${filtered.length === 1 ? 'incidente' : 'incidentes'} · Demostración`}
            </p>
          </div>
        </div>
        <div className="search-box">
          <Search />
          <input
            aria-label="Buscar incidente o ubicación"
            placeholder="Buscar ubicación, incidente o folio…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="filters civic-filters">
          {!municipal && (
            <MunicipalitySelect
              all
              value={city}
              onChange={(value) => {
                setCity(value)
                setFolio('')
                setFocus({
                  center: value ? municipalities[value] : [-96.927, 19.495],
                  zoom: value ? 12.5 : 11,
                })
              }}
            />
          )}
          <select
            aria-label="Filtrar categoría"
            value={category}
            onChange={(event) =>
              setParams(
                event.target.value ? { categoria: event.target.value } : {},
              )
            }
          >
            <option value="">Categoría</option>
            {Object.entries(categories).map(([key, value]) => (
              <option key={key} value={key}>
                {value}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar estado"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">Estado</option>
            {statuses.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </div>
        <div className="result-list">
          {!filtered.length && (
            <Empty>
              {connected
                ? 'El Gateway aún no ofrece incidentes para consultar.'
                : 'No hay incidentes que coincidan con los filtros.'}
            </Empty>
          )}
          {filtered.map((item) => (
            <article
              className={item.folio === selected?.folio ? 'active' : ''}
              key={item.folio}
            >
              <button className="map-result" onClick={() => select(item)}>
                {item.photos[0] ? (
                  <img src={item.photos[0].url} alt="" />
                ) : (
                  <span className="tiny-placeholder">
                    <MapPin />
                  </span>
                )}
                <div>
                  <span>
                    <Badge>{item.status}</Badge>
                    <small>{item.folio}</small>
                  </span>
                  <h3>{item.title}</h3>
                  <p>
                    <MapPin /> {item.location}
                  </p>
                  <footer>
                    <span>
                      <Users /> {item.confirms}
                    </span>
                    <span>{formatDate(item.date)}</span>
                  </footer>
                </div>
              </button>
            </article>
          ))}
        </div>
      </div>
      <div className="full-map">
        <CivicMap
          key={municipal ? municipality : 'public'}
          center={municipal ? municipalities[municipality] : [-96.927, 19.495]}
          zoom={municipal ? 12 : 11.5}
          interactive
          incidents={filtered}
          group={grouped}
          focus={focus}
          selected={selected?.coordinates}
          onSelect={(id) => {
            const item = filtered.find((row) => row.folio === id)
            if (item) select(item)
          }}
        />
        <div className="map-top-filters">
          <button
            aria-pressed={grouped}
            onClick={() => setGrouped((value) => !value)}
          >
            <Layers3 /> Agrupar
          </button>
          <button
            aria-pressed={legend}
            onClick={() => setLegend((value) => !value)}
          >
            <CircleDot /> Leyenda
          </button>
        </div>
        {selected && (
          <div className="map-popup">
            <button
              className="close"
              aria-label="Cerrar incidente"
              onClick={() => setFolio('')}
            >
              <X />
            </button>
            {selected.photos[0] && (
              <img src={selected.photos[0].url} alt={selected.photos[0].name} />
            )}
            <div>
              <Badge>{selected.status}</Badge>
              <h3>{selected.title}</h3>
              <p>
                <MapPin /> {selected.location}
              </p>
              <div className="popup-meta">
                <span>
                  <Users />
                  <b>{selected.confirms}</b> confirmaciones
                </span>
              </div>
              {!municipal && <ConfirmButton incident={selected} />}
              <Link
                className="btn ghost"
                to={
                  municipal
                    ? paths.review(selected.folio)
                    : paths.incident(selected.folio)
                }
              >
                Consultar detalles
              </Link>
            </div>
          </div>
        )}
        {legend && (
          <div className="legend">
            <b>Estado</b>
            <span>
              <i className="gray" />
              Pendiente
            </span>
            <span>
              <i className="blue" />
              Revisión o asignado
            </span>
            <span>
              <i className="orange" />
              En proceso
            </span>
            <span>
              <i className="green" />
              Resuelto
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
