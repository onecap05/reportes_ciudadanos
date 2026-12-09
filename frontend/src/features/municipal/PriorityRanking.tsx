import { LocateFixed } from 'lucide-react'
import { Link } from 'react-router-dom'
import { paths } from '../../app/routes'
import { categories } from '../../types/civic'
import type { IncidentPriority, PriorityLevel, PriorityPage } from '../../services/incidents'
import { priorityMarkers } from '../geospatial/priorityMarkers'
import { IncidentDate, StatusBadge } from '../incidents/IncidentUi'

const factorLabels: Record<string, string> = {
  age: 'Antigüedad',
  community: 'Puntos por participación comunitaria',
  concentration: 'Concentración geográfica',
  category: 'Categoría',
  status: 'Estado',
  workOrder: 'Orden de trabajo',
}

export function PriorityLabel({ level }: { level: PriorityLevel }) {
  const { color, label, letter } = priorityMarkers[level]
  return <span className="priority-label"><span aria-hidden="true" style={{ backgroundColor: color }}>{letter}</span>{label}</span>
}

export function PriorityRanking({ items, offset, selectedId, locate }: {
  items: IncidentPriority[]; offset: number; selectedId?: string; locate: (item: IncidentPriority) => void
}) {
  return <ol className="priority-list" start={offset + 1} aria-label="Ranking de prioridades">
    {items.map((item, index) => <li key={item.incidentId} className={selectedId === item.incidentId ? 'selected' : ''}>
      <div className="priority-list-heading">
        <h3><span className="priority-position">#{offset + index + 1}</span> {categories[item.categoryCode]}</h3>
        <strong>{item.score} pts</strong>
      </div>
      <div className="priority-metadata">
        <PriorityLabel level={item.level} /><StatusBadge status={item.status} />
        <span>{item.ageDays === 0 ? 'Menos de un día' : item.ageDays === 1 ? '1 día abierto' : `${item.ageDays} días abierto`}</span>
      </div>
      <p className="priority-excerpt">{item.explanation}</p>
      <div className="priority-row-actions">
        <button type="button" aria-pressed={selectedId === item.incidentId}
          aria-label={`Localizar incidente ${offset + index + 1} en el mapa`} onClick={() => locate(item)}>
          <LocateFixed size={16} aria-hidden="true" /> Localizar
        </button>
        <Link to={paths.review(item.incidentId)} aria-label={`Ver incidente ${offset + index + 1}`}>Ver incidente</Link>
      </div>
    </li>)}
  </ol>
}

export function PriorityRecommendation({ item, page }: { item: IncidentPriority; page: PriorityPage }) {
  const communityFactor = item.factors.find((factor) => factor.key === 'community')
  return <section className="card priority-card priority-recommendation" aria-labelledby="priority-explanation">
    <div className="priority-section-heading">
      <div>
        <h2 id="priority-explanation">Prioridad operativa sugerida</h2>
        <p>{categories[item.categoryCode]}</p>
      </div>
      <Link className="btn secondary" to={paths.review(item.incidentId)}>Ver incidente</Link>
    </div>
    <div className="priority-metadata">
      <PriorityLabel level={item.level} /><strong>{item.score} puntos</strong><StatusBadge status={item.status} />
    </div>
    <p>{item.explanation}</p>
    <details><summary>Ver factores y cálculo de prioridad</summary><dl className="priority-factors">
      {item.factors.map((factor) => <div key={factor.key}>
        <dt>{factorLabels[factor.key] ?? factor.key}</dt>
        <dd>{factor.available ? `${factor.points > 0 ? '+' : ''}${factor.points} pts` : 'No disponible'}</dd>
        <dd className="priority-factor-note">{factor.explanation}</dd>
      </div>)}
    </dl>
    {item.confirmations !== null && <p className="priority-muted">
      {item.confirmations} {item.confirmations === 1 ? 'confirmación' : 'confirmaciones'}
      {item.communityPriority && ` · Prioridad comunitaria ${priorityMarkers[item.communityPriority].label.toLowerCase()}`}
      {item.communityUpdatedAt && <> · <IncidentDate value={item.communityUpdatedAt} /></>}
      {communityFactor?.available && ` · ${communityFactor.points} ${communityFactor.points === 1 ? 'punto' : 'puntos'} por participación comunitaria`}
    </p>}
    <p className="priority-muted">Metodología <strong>{page.methodologyVersion}</strong> · <IncidentDate value={page.calculatedAt} /></p></details>
    <p className="priority-disclaimer">La prioridad es una recomendación del sistema y no sustituye la evaluación del personal municipal.</p>
  </section>
}
