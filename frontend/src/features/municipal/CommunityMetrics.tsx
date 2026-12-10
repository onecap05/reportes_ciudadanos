import { useState } from 'react'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { community } from '../../services/community'

// API values are calendar dates, not instants. Do not apply a timezone conversion.
function displayDate(value: string) {
  const [year, month, day] = value.split('-')
  return `${day}/${month}/${year}`
}

function shortDate(value: string) {
  return displayDate(value).slice(0, 5)
}

export function CommunityMetrics({ municipalityId }: { municipalityId: string }) {
  const [days, setDays] = useState(30)
  const query = useApiQuery(`${municipalityId}:${days}`, (signal) => community.metrics(municipalityId, days, signal))
  return <section className="card community-metrics" aria-label="Participación comunitaria">
    <div className="community-metrics-head">
      <div><h3>Participación comunitaria</h3><p>Confirmaciones válidas en el municipio</p></div>
      <label className="community-period">Periodo
        <select value={days} onChange={e => setDays(Number(e.target.value))}>
          <option value={7}>7 días</option><option value={30}>30 días</option><option value={90}>90 días</option>
        </select>
      </label>
    </div>
    {query.state.status === 'loading' && <Empty>Cargando métricas…</Empty>}
    {query.state.status === 'error' && <><ErrorMessage error={errorText(query.state.error)} /><Button variant="secondary" onClick={query.retry}>Reintentar</Button></>}
    {query.state.status === 'success' && (() => {
      const m = query.state.data
      const max = Math.max(1, ...m.daily.map(d => d.confirmations))
      const cards = [
        [m.confirmations, 'Confirmaciones del periodo'],
        [m.participants, 'Personas que confirmaron problemas'],
        [m.openIncidents, 'Incidentes abiertos actualmente'],
        [m.closedIncidents, 'Incidentes cerrados actualmente'],
      ] as const
      return <>
        <p className="community-range">{displayDate(m.from)} al {displayDate(m.through)}</p>
        <div className="community-metric community-metric-primary"><strong>{m.confirmations.toLocaleString('es-MX')}</strong><span>Confirmaciones del periodo</span></div>
        <div className="community-chart">
          <h4>Confirmaciones por día</h4>
          {m.confirmations === 0 ? <Empty>No hay confirmaciones válidas en este periodo.</Empty> : <>
            <div className="community-plot" role="img" aria-label={`Confirmaciones diarias: ${m.confirmations} en total. Consulta el detalle diario para cada fecha.`}>
              <div className="community-axis" aria-hidden="true"><span>{max}</span><span>0</span></div>
              <div className="community-bars" aria-hidden="true">
                {m.daily.map(d => <div className="community-bar-slot" key={d.date} title={`${displayDate(d.date)}: ${d.confirmations}`}>
                  <div className="community-bar" style={{ height: `${100 * d.confirmations / max}%` }} />
                </div>)}
              </div>
            </div>
            <div className="community-chart-dates" aria-hidden="true"><span>{shortDate(m.from)}</span><span>{shortDate(m.through)}</span></div>
          </>}
        </div>
        <details className="community-daily">
          <summary>Otros indicadores</summary>
          <div className="community-summary">
            {cards.slice(1).map(([value, label]) => <div className="community-metric" key={label}><strong>{value.toLocaleString('es-MX')}</strong><span>{label}</span></div>)}
          </div>
        </details>
        <details className="community-daily" key={`${municipalityId}:${days}`}>
          <summary>Ver datos diarios <span>{m.daily.length} días</span></summary>
          <div className="community-daily-scroll" tabIndex={0} role="region" aria-label="Tabla de confirmaciones diarias">
            <table>
              <thead><tr><th scope="col">Fecha</th><th scope="col">Confirmaciones</th></tr></thead>
              <tbody>{m.daily.map(d => <tr key={d.date}><td>{displayDate(d.date)}</td><td>{d.confirmations.toLocaleString('es-MX')}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      </>
    })()}
  </section>
}
