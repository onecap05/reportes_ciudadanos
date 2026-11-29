import { lazy, Suspense, type ComponentProps } from 'react'

const GeoMap = lazy(() => import('./GeoMap'))
export function CivicMap(props: ComponentProps<typeof GeoMap>) {
  return (
    <Suspense
      fallback={
        <div className="mini-map geographic-map">
          <div className="geo-feedback" role="status">
            Cargando mapa…
          </div>
        </div>
      }
    >
      <GeoMap {...props} />
    </Suspense>
  )
}
