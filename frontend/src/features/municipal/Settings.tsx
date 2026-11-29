import { useState, type FormEvent } from 'react'
import { useCivic, useDemo } from '../../app/context'
import {
  Button,
  ErrorMessage,
  errorText,
  ThemeButton,
} from '../../components/ui'
import { demo } from '../../services/demo/store'
import type { MunicipalSettings, Municipality } from '../../types/civic'

export function Settings() {
  const { municipality } = useCivic()
  const { settings } = useDemo()
  return (
    <SettingsForm
      key={municipality}
      city={municipality}
      initial={settings[municipality]}
    />
  )
}
function SettingsForm({
  city,
  initial,
}: {
  city: Municipality
  initial: MunicipalSettings
}) {
  const { toast } = useCivic()
  const [form, setForm] = useState(initial)
  const [error, setError] = useState('')
  function save(event: FormEvent) {
    event.preventDefault()
    try {
      if (!form.department.trim())
        throw new Error('Escribe el nombre de la dependencia.')
      demo.saveSettings(city, {
        ...form,
        department: form.department.trim(),
        email: form.email.trim(),
      })
      setError('')
      toast('Configuración municipal guardada.')
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  return (
    <main className="admin-content">
      <section className="card civic-panel settings-panel">
        <div className="card-head">
          <div>
            <h3>Configuración de {city}</h3>
            <p>Datos de atención municipal y preferencias.</p>
          </div>
          <ThemeButton />
        </div>
        <form className="stack-form" onSubmit={save}>
          <label>
            Dependencia
            <input
              value={form.department}
              required
              maxLength={150}
              onChange={(event) =>
                setForm({ ...form, department: event.target.value })
              }
            />
          </label>
          <label>
            Correo de atención
            <input
              value={form.email}
              required
              type="email"
              maxLength={254}
              onChange={(event) =>
                setForm({ ...form, email: event.target.value })
              }
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={form.alerts}
              onChange={(event) =>
                setForm({ ...form, alerts: event.target.checked })
              }
            />{' '}
            Mostrar alertas de reportes y evidencias en el panel
          </label>
          <ErrorMessage error={error} />
          <div className="form-actions">
            <Button type="submit">Guardar cambios</Button>
          </div>
        </form>
      </section>
    </main>
  )
}
