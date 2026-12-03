import {
  Activity,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronRight,
  Construction,
  Lightbulb,
  Map,
  MoreHorizontal,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { paths } from '../../app/routes'
import { Button, Logo } from '../../components/ui'
import { CivicMap } from '../geospatial/Map'

export function Landing() {
  const navigate = useNavigate()
  const start = paths.report
  return (
    <main>
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">
            <span />
            <ShieldCheck size={16} /> Participación ciudadana que transforma
          </div>
          <h1>
            Tu ciudad mejora
            <br />
            cuando <em>participas</em>
          </h1>
          <p>
            Reporta problemas urbanos, ayuda a confirmar incidentes y sigue su
            resolución en tiempo real.
          </p>
          <div className="button-row">
            <Button icon={Plus} onClick={() => navigate(start)}>
              Reportar un problema
            </Button>
            <Button
              variant="secondary"
              icon={Map}
              onClick={() => navigate(paths.map)}
            >
              Explorar mapa
            </Button>
          </div>
        </div>
        <div className="hero-visual">
          <CivicMap />
        </div>
      </section>
      <section className="section" id="how">
        <div className="section-head">
          <span>CÓMO FUNCIONA</span>
          <h2>Mejorar tu ciudad es muy sencillo</h2>
          <p>En cuatro pasos, tu reporte llega a las personas indicadas.</p>
        </div>
        <div className="steps">
          {[
            [
              Camera,
              'Reporta',
              'Describe el problema, agrega fotos y señala su ubicación.',
            ],
            [
              Users,
              'Confirma',
              'La comunidad ayuda a validar incidentes existentes.',
            ],
            [
              Wrench,
              'El municipio atiende',
              'El personal revisa, prioriza y asigna una cuadrilla.',
            ],
            [
              CheckCircle2,
              'Consulta resultados',
              'Sigue el progreso y recibe evidencia de la solución.',
            ],
          ].map(([I, t, d], i) => {
            const Icon = I as LucideIcon
            return (
              <div className="step-card" key={String(t)}>
                <span>0{i + 1}</span>
                <div>
                  <Icon />
                </div>
                <h3>{String(t)}</h3>
                <p>{String(d)}</p>
              </div>
            )
          })}
        </div>
      </section>
      <section className="section categories">
        <div className="section-head">
          <span>REPORTA LO QUE IMPORTA</span>
          <h2>Una ciudad mejor, problema por problema</h2>
        </div>
        <div className="category-grid">
          {[
            [Construction, 'Baches', 'yellow'],
            [Lightbulb, 'Alumbrado', 'blue'],
            [Activity, 'Fugas de agua', 'cyan'],
            [Zap, 'Energía eléctrica', 'violet'],
            [Trash2, 'Residuos', 'green'],
            [MoreHorizontal, 'Otros', 'gray'],
          ].map(([I, t, c], index) => {
            const Icon = I as LucideIcon
            return (
              <button
                className="category-card"
                key={String(t)}
                onClick={() =>
                  navigate(
                    paths.map +
                      '?categoria=' +
                      [
                        'pothole',
                        'street-lighting',
                        'water-leak',
                        'power-outage',
                        'waste',
                        'other',
                      ][index],
                  )
                }
              >
                <span className={String(c)}>
                  <Icon />
                </span>
                <div>
                  <b>{String(t)}</b>
                </div>
                <ChevronRight />
              </button>
            )
          })}
        </div>
      </section>
      <section className="cta">
        <div>
          <h2>Tu reporte puede hacer la diferencia</h2>
          <p>
            Consulta cómo participar y explora los incidentes de tu municipio.
          </p>
        </div>
        <Button variant="light" onClick={() => navigate(start)}>
          Crear mi primer reporte <ArrowRight size={17} />
        </Button>
      </section>
      <footer>
        <Logo />
        <p>
          Una plataforma de participación ciudadana para ciudades más
          transparentes.
        </p>
        <small>© UrbanGo</small>
      </footer>
    </main>
  )
}
