import { useMunicipalScope } from '../../app/access'
import { ConnectedExploreMap } from '../geospatial/ConnectedExploreMap'
import { Empty } from '../../components/ui'

export function MunicipalMap() {
  const { id } = useMunicipalScope()
  return <ConnectedExploreMap key={id} municipalityId={id} />
}

export function Zones() {
  const { id } = useMunicipalScope()
  return (
    <main className="admin-content">
      <ConnectedExploreMap key={id} municipalityId={id} initialMode="hotspots" />
      <section className="card priority-table"><div className="card-head"><h3>Posibles duplicados</h3></div>
        <Empty>La revisión de duplicados estará disponible desde la gestión de incidentes.</Empty>
      </section>
    </main>
  )
}
