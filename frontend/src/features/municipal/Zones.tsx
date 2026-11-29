import { useState } from 'react'
import { ChevronRight, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useCivic, useDemo } from '../../app/context'
import { paths } from '../../app/routes'
import { Badge, Empty, PriorityBadge } from '../../components/ui'
import { demoZones } from '../../services/demo/seed'
import { municipalities } from '../../types/civic'
import { CivicMap } from '../geospatial/Map'
import { duplicateCandidates } from './ReviewIncident'

export function Zones() {
  const { municipality } = useCivic()
  const { incidents } = useDemo()
  const [priority, setPriority] = useState('')
  const [zoneId, setZoneId] = useState('')
  const zones = demoZones.filter(
    (zone) =>
      zone.municipality === municipality &&
      (!priority || zone.priority === priority),
  )
  const selected = zones.find((zone) => zone.id === zoneId)
  const rows = incidents.filter(
    (item) =>
      item.municipality === municipality &&
      !['Rechazado', 'Duplicado'].includes(item.status),
  )
  const pairs = rows.flatMap((item) =>
    duplicateCandidates(item, rows)
      .filter(({ candidate }) => item.folio > candidate.folio)
      .map(({ candidate, distance }) => ({ item, candidate, distance })),
  )
  return (
    <main className="admin-content">
      <div className="analysis-note">
        <Sparkles />
        <div>
          <b>Análisis geoespacial · Demostración</b>
          <p>
            {zones.length} zonas ficticias de concentración en {municipality}.
          </p>
        </div>
      </div>
      <div className="zones-layout">
        <section className="card critical-map">
          <div className="card-head">
            <div>
              <h3>Concentración de incidentes</h3>
              <p>Resultados analíticos de ejemplo</p>
            </div>
            <select
              aria-label="Prioridad de zonas"
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
            >
              <option value="">Todas</option>
              <option>Alta</option>
              <option>Media</option>
            </select>
          </div>
          <div className="zone-map">
            <CivicMap
              key={municipality}
              interactive
              center={municipalities[municipality]}
              zones={zones}
              focus={
                selected ? { center: selected.center, zoom: 14.5 } : undefined
              }
            />
          </div>
          <div className="analysis-legend">
            <b>Nivel de concentración</b>
            <span>
              <i className="medium" />
              Media
            </span>
            <span>
              <i className="high" />
              Alta
            </span>
          </div>
        </section>
        <aside className="cluster-list">
          <h3>
            Zonas detectadas <span>{zones.length}</span>
          </h3>
          {!zones.length && <Empty>No hay zonas con esta prioridad.</Empty>}
          {zones.map((zone) => (
            <article
              className={zone.id === zoneId ? 'active' : ''}
              key={zone.id}
            >
              <div>
                <span>{zone.id}</span>
                <PriorityBadge value={zone.priority} />
              </div>
              <h4>{zone.title}</h4>
              <p>
                <b>{zone.count}</b> incidentes activos
              </p>
              <footer>
                <span>Radio {zone.radius} m</span>
                <button onClick={() => setZoneId(zone.id)}>
                  Centrar zona <ChevronRight size={14} />
                </button>
              </footer>
            </article>
          ))}
        </aside>
      </div>
      <section className="card priority-table">
        <div className="card-head">
          <div>
            <h3>Posibles duplicados</h3>
            <p>Coincidencias de categoría a menos de 300 metros.</p>
          </div>
          <Badge tone="orange">{pairs.length} pares</Badge>
        </div>
        {!pairs.length && <Empty>Sin coincidencias para revisión.</Empty>}
        {pairs.map(({ item, candidate, distance }) => (
          <div
            className="duplicate-row"
            key={`${item.folio}-${candidate.folio}`}
          >
            <div>
              <span>{item.folio}</span>
              <b>{item.title}</b>
            </div>
            <div className="connection">
              <i />
              <span>{Math.round(distance)} m</span>
              <i />
            </div>
            <div>
              <span>{candidate.folio}</span>
              <b>{candidate.title}</b>
            </div>
            <Link
              className="btn secondary"
              to={paths.review(
                item.status === 'Pendiente' ? item.folio : candidate.folio,
              )}
            >
              Revisar coincidencia
            </Link>
          </div>
        ))}
      </section>
    </main>
  )
}
