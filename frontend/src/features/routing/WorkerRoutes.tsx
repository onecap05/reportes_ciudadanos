import { useState } from 'react'
import { useMunicipalScope } from '../../app/access'
import { ScopeSelect } from '../../layouts/PortalLayouts'
import { ItineraryLibrary } from './ItineraryLibrary'

export function WorkerRoutes() {
  const scope = useMunicipalScope()
  return <MyRoutes key={scope.id} municipality={scope.id} />
}

function MyRoutes({ municipality }: { municipality: string }) {
  const [selected, choose] = useState<string>()
  return <main className="routing-page routing-worker">
    <header><h1>Mi ruta de trabajo</h1><p>Consulta las paradas publicadas por tu municipio.</p><ScopeSelect /></header>
    <ItineraryLibrary municipality={municipality} worker selected={selected} choose={choose} />
  </main>
}
