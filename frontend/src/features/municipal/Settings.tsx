import { Button, Empty } from '../../components/ui'
import { useMunicipalScope } from '../../app/access'

export function Settings() {
  const scope = useMunicipalScope()
  return <main className="admin-content">
    <section className="card profile-form">
      <h2>Configuración municipal</h2>
      <label>Municipio<input value={scope.label} readOnly /></label>
      <Empty>Las preferencias operativas del municipio estarán disponibles próximamente.</Empty>
      <Button disabled>Guardar configuración</Button>
    </section>
  </main>
}
