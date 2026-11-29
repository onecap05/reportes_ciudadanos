import { useState } from 'react'
import { CheckCircle2, Clock3, Eye, Wrench } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useCivic, useDemo } from '../../app/context'
import { paths } from '../../app/routes'
import { Badge, Empty } from '../../components/ui'
import { categories, type Incident } from '../../types/civic'
import { IncidentTable } from './IncidentTable'

const stats = [
  ['Pendientes', 'Pendiente', Clock3, 'gray'],
  ['En revisión', 'En revisión', Eye, 'blue'],
  ['En proceso', 'En proceso', Wrench, 'orange'],
  ['Resueltos', 'Resuelto', CheckCircle2, 'green'],
] as const
const closed = new Set(['Resuelto', 'Rechazado', 'Duplicado'])
const week = 7 * 86_400_000

function Evolution({ rows }: { rows: Incident[] }) {
  const [weeks, setWeeks] = useState(8)
  const dateLabel = new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
  const reportDates = rows.map((row) => Date.parse(row.date))
  const resolvedDates = rows.flatMap((row) =>
    row.history
      .filter((entry) => entry.status === 'Resuelto')
      .map((entry) => Date.parse(entry.at)),
  )
  const latest = Math.max(...reportDates, ...resolvedDates, 0)
  const end = Math.floor(latest / 86_400_000) * 86_400_000 + 86_400_000
  const points = Array.from({ length: weeks }, (_, i) => {
    const start = end - (weeks - i) * week
    const count = (dates: number[]) =>
      dates.filter((date) => date >= start && date < start + week).length
    return {
      label: dateLabel.format(start),
      reported: count(reportDates),
      resolved: count(resolvedDates),
    }
  })
  const max = Math.max(
    3,
    ...points.flatMap((point) => [point.reported, point.resolved]),
  )
  const curve = (series: 'reported' | 'resolved') =>
    points
      .map(
        (item, index) =>
          `${index ? 'L' : 'M'}${(index * 600) / (points.length - 1)},${177 - (item[series] * 164) / max}`,
      )
      .join(' ')
  return (
    <section className="card chart-card">
      <div className="card-head">
        <div>
          <h3>Evolución de incidentes</h3>
          <p>Reportados y resueltos por semana</p>
        </div>
        <select
          aria-label="Periodo de evolución"
          value={weeks}
          onChange={(event) => setWeeks(Number(event.target.value))}
        >
          <option value={4}>4 semanas</option>
          <option value={8}>8 semanas</option>
          <option value={12}>12 semanas</option>
        </select>
      </div>
      {!rows.length ? (
        <Empty>Aún no hay datos para mostrar la evolución.</Empty>
      ) : (
        <>
          <div className="chart">
            <div className="y-labels">
              <span>{max}</span>
              <span>{Math.floor((max * 2) / 3)}</span>
              <span>{Math.floor(max / 3)}</span>
              <span>0</span>
            </div>
            <svg
              viewBox="0 0 600 190"
              preserveAspectRatio="none"
              role="img"
              aria-label="Evolución semanal de reportes y resoluciones"
            >
              <defs>
                <linearGradient id="incident-area" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0"
                    stopColor="var(--accent)"
                    stopOpacity=".25"
                  />
                  <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                fill="url(#incident-area)"
                d={`${curve('reported')} L600,190 L0,190 Z`}
              />
              <path className="line blue-line" d={curve('reported')} />
              <path className="line green-line" d={curve('resolved')} />
            </svg>
            <div className="x-labels">
              {points
                .filter((_, i) => i % (weeks / 4) === 0)
                .map((point) => (
                  <span key={point.label}>{point.label}</span>
                ))}
            </div>
          </div>
          <div className="chart-legend">
            <span>
              <i className="blue" />
              Reportados{' '}
              <b>{points.reduce((sum, item) => sum + item.reported, 0)}</b>
            </span>
            <span>
              <i className="green" />
              Resueltos{' '}
              <b>{points.reduce((sum, item) => sum + item.resolved, 0)}</b>
            </span>
          </div>
        </>
      )}
    </section>
  )
}

function Distribution({ rows }: { rows: Incident[] }) {
  const colors = [
    '#756af6',
    '#e5a33d',
    '#36c9b5',
    '#958bff',
    '#dc4c64',
    '#697386',
  ]
  const groups = Object.entries(categories)
    .map(([code, title], index) => ({
      title,
      color: colors[index],
      count: rows.filter((row) => row.category === code).length,
    }))
    .filter((item) => item.count)
  let start = 0
  const segments = groups.map((item) => {
    const end = start + (item.count / rows.length) * 100
    const stop = `${item.color} ${start}% ${end}%`
    start = end
    return stop
  })
  return (
    <section className="card donut-card">
      <div className="card-head">
        <div>
          <h3>Por categoría</h3>
          <p>Distribución de incidentes activos</p>
        </div>
      </div>
      {!groups.length ? (
        <Empty>No hay incidentes activos.</Empty>
      ) : (
        <>
          <div
            className="donut"
            style={{ background: `conic-gradient(${segments.join(', ')})` }}
          >
            <div>
              <b>{rows.length}</b>
              <span>Activos</span>
            </div>
          </div>
          {groups.map((item) => (
            <p key={item.title}>
              <span>
                <i style={{ background: item.color }} />
                {item.title}
              </span>
              <b>{Math.round((item.count / rows.length) * 100)}%</b>
            </p>
          ))}
        </>
      )}
    </section>
  )
}
export function Dashboard() {
  const { municipality } = useCivic()
  const { incidents } = useDemo()
  const rows = incidents.filter((item) => item.municipality === municipality)
  const active = rows.filter((item) => !closed.has(item.status))
  const prioritized = active
    .filter((item) => item.priority === 'Alta')
    .sort((a, b) => b.confirms - a.confirms)
    .slice(0, 4)
  return (
    <main className="admin-content">
      <div className="stat-grid">
        {stats.map(([label, status, Icon, tone]) => (
          <div className="stat-card" key={status}>
            <div>
              <span className={tone}>
                <Icon />
              </span>
              <Badge tone={tone}>{label}</Badge>
            </div>
            <b>{rows.filter((item) => item.status === status).length}</b>
            <p>{municipality}</p>
          </div>
        ))}
      </div>
      <div className="admin-grid">
        <Evolution rows={rows} />
        <Distribution rows={active} />
      </div>
      <section className="card priority-table">
        <div className="card-head">
          <div>
            <h3>Incidentes prioritarios</h3>
            <p>Requieren atención o seguimiento inmediato</p>
          </div>
          <Link className="btn secondary" to={paths.incidents}>
            Ver todos
          </Link>
        </div>
        <IncidentTable rows={prioritized} />
      </section>
    </main>
  )
}
