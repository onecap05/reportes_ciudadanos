import {
  Activity,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronRight,
  Construction,
  Lightbulb,
  Map,
  MapPin,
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
import { useCivic } from '../../app/context'
import { paths } from '../../app/routes'
import { Badge, Button, Logo } from '../../components/ui'
import { CivicMap } from '../geospatial/Map'
import { demoIncidents } from '../../services/demo/seed'
import { connected } from '../../services/http'
import pothole from '../../assets/pothole-report.png'

export function Landing() {
  const navigate = useNavigate()
  const { session } = useCivic()
  const start = connected
    ? paths.suggestions
    : session?.role === 'citizen'
      ? paths.report
      : paths.register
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
          {!connected && (
            <div className="trust">
              <div className="faces">
                <span>AM</span>
                <span>JR</span>
                <span>LC</span>
              </div>
              <p>
                <b>Más de 8,400 ciudadanos</b>
                <br />
                mejorando su comunidad
              </p>
            </div>
          )}
        </div>
        <div className="hero-visual">
          <CivicMap incidents={connected ? undefined : demoIncidents} />
          {!connected && (
            <>
              <div className="float-card report">
                <img src={pothole} alt="Bache en Av. Araucarias" />
                <div>
                  <small>NUEVO REPORTE</small>
                  <b>Bache en Av. Araucarias</b>
                  <span>
                    <MapPin size={13} /> Xalapa, Veracruz
                  </span>
                </div>
                <Badge>En revisión</Badge>
              </div>
              <div className="float-card solved">
                <CheckCircle2 />
                <div>
                  <b>Incidente resuelto</b>
                  <small>Hace 12 minutos</small>
                </div>
              </div>
            </>
          )}
        </div>
      </section>
      {!connected && (
        <section className="metrics" aria-label="Indicadores ficticios">
          <div>
            <b>12,482</b>
            <span>Reportes registrados</span>
          </div>
          <div>
            <b>8,936</b>
            <span>Incidentes resueltos</span>
          </div>
          <div>
            <b>14</b>
            <span>Municipios participantes</span>
          </div>
          <div>
            <b>71%</b>
            <span>Tasa de resolución</span>
          </div>
        </section>
      )}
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
            [Construction, 'Baches', '1,248 reportes', 'yellow'],
            [Lightbulb, 'Alumbrado', '892 reportes', 'blue'],
            [Activity, 'Fugas de agua', '614 reportes', 'cyan'],
            [Zap, 'Energía eléctrica', '328 reportes', 'violet'],
            [Trash2, 'Residuos', '476 reportes', 'green'],
            [MoreHorizontal, 'Otros', '219 reportes', 'gray'],
          ].map(([I, t, n, c], index) => {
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
                  {!connected && <small>{String(n)}</small>}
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
            Únete a miles de ciudadanos que ya están mejorando sus comunidades.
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
