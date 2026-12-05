import { useState } from 'react'
import { useApiQuery } from '../../app/useApiQuery'
import { Button, Empty, ErrorMessage, errorText } from '../../components/ui'
import { community } from '../../services/community'

const descriptions = {
  duplicate: 'Confirmaciones repetidas',
  own: 'Intentos sobre incidente propio',
  limit: 'Límite de solicitudes alcanzado',
  burst: 'Confirmaciones rápidas',
} as const

const dateFormat = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Mexico_City' })

export function CommunityAlertsPanel({ municipalityId }: { municipalityId: string }) {
  const [days, setDays] = useState(7)
  const query = useApiQuery(`${municipalityId}:${days}`, signal => community.alerts(municipalityId, days, signal))
  return <section className="card community-metrics community-alerts" aria-label="Actividad comunitaria por revisar">
    <div className="community-metrics-head">
      <div><h3>Actividad comunitaria por revisar</h3><p>Indicios de uso repetitivo o inusual; no implican fraude confirmado.</p></div>
      <div className="community-alert-controls">
        <label className="community-period">Periodo<select value={days} onChange={e => setDays(Number(e.target.value))}>
          <option value={1}>24 horas</option><option value={7}>7 días</option><option value={30}>30 días</option>
        </select></label>
        <Button variant="secondary" onClick={query.retry}>Actualizar</Button>
      </div>
    </div>
    <p className="community-alert-note">Las confirmaciones válidas conservan su prioridad. Las alertas no suspenden cuentas ni muestran datos personales.</p>
    {query.state.status === 'loading' && <Empty>Cargando actividad…</Empty>}
    {query.state.status === 'error' && <><ErrorMessage error={errorText(query.state.error)} /><Button variant="secondary" onClick={query.retry}>Reintentar</Button></>}
    {query.state.status === 'success' && (query.state.data.items.length === 0 ? <Empty>No hay alertas en este periodo.</Empty> : <>
      <p className="community-alert-note" role="status">{query.state.data.items.length} alertas mostradas{query.state.data.hasMore ? ' (hay más; selecciona un periodo menor).' : '.'}</p>
      <div className="community-alert-list">
        {query.state.data.items.map(item => <article className="community-alert-row" key={`${item.bucket}:${item.reason}:${item.incidentId ?? 'municipality'}`}>
          <div><h4>{descriptions[item.reason] ?? 'Actividad inusual'}</h4><time dateTime={item.bucket}>{dateFormat.format(new Date(item.bucket))}</time>
            {item.incidentId ? <details><summary>Referencia del incidente</summary><code>{item.incidentId}</code></details> : <p>Actividad en varios incidentes del municipio</p>}
          </div>
          <div className="community-alert-count"><strong>{item.attempts.toLocaleString('es-MX')}</strong><span>{item.reason === 'burst' ? 'Confirmaciones' : 'Intentos'}</span></div>
          <div className="community-alert-count"><strong>{item.accounts.toLocaleString('es-MX')}</strong><span>Cuentas</span></div>
        </article>)}
      </div>
    </>)}
  </section>
}
