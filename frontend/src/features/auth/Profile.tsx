import { useState, type FormEvent } from 'react'
import { Bell, Lock, LogOut, Moon, User } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useCivic, useDemo } from '../../app/context'
import { paths } from '../../app/routes'
import {
  Button,
  ErrorMessage,
  errorText,
  Modal,
  MunicipalitySelect,
  ThemeButton,
} from '../../components/ui'
import { PhotoUpload } from '../../components/PhotoUpload'
import { demo } from '../../services/demo/store'
import type { Profile as ProfileData } from '../../types/civic'

const sections = [
  [User, 'Información personal'],
  [Bell, 'Notificaciones'],
  [Lock, 'Seguridad'],
  [Moon, 'Apariencia'],
] as const
export function Profile() {
  const { session } = useCivic()
  const { profiles } = useDemo()
  return session ? (
    <ProfileForm
      key={session.id}
      profile={profiles[session.id]}
      account={session.id}
      worker={session.role === 'worker'}
    />
  ) : null
}
function ProfileForm({
  profile,
  account,
  worker,
}: {
  profile: ProfileData
  account: string
  worker: boolean
}) {
  const { toast, setSession, dark } = useCivic()
  const navigate = useNavigate()
  const [form, setForm] = useState(profile)
  const [section, setSection] = useState<string>('Información personal')
  const [editingPhoto, setEditingPhoto] = useState(false)
  const [signOut, setSignOut] = useState(false)
  const [error, setError] = useState('')
  function save(event: FormEvent) {
    event.preventDefault()
    try {
      if (!form.name.trim() || !form.surname.trim())
        throw new Error('Completa nombre y apellidos.')
      demo.profile(account, {
        ...form,
        name: form.name.trim(),
        surname: form.surname.trim(),
        email: form.email.trim().toLowerCase(),
      })
      setError('')
      toast('Perfil guardado en este navegador.')
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  return (
    <main
      className={
        worker ? 'profile-page worker-profile' : 'page-shell profile-page'
      }
    >
      <div>
        <h1>{worker ? 'Perfil del trabajador' : 'Mi perfil'}</h1>
        <p>Administra tu información personal y preferencias.</p>
      </div>
      <div className="profile-layout">
        <aside className="card">
          {sections.map(([Icon, label]) => (
            <button
              className={section === label ? 'active' : ''}
              key={label}
              aria-pressed={section === label}
              onClick={() => {
                setSection(label)
                setError('')
              }}
            >
              <Icon /> {label}
            </button>
          ))}
        </aside>
        <form className="card profile-form" onSubmit={save}>
          {section === 'Información personal' && (
            <>
              <div className="profile-avatar">
                <span>
                  {form.photo ? (
                    <img src={form.photo.url} alt="Foto de perfil" />
                  ) : (
                    form.name.charAt(0) + form.surname.charAt(0)
                  )}
                </span>
                <div>
                  <b>
                    {profile.name} {profile.surname}
                  </b>
                  <small>Perfil de demostración</small>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => setEditingPhoto(true)}
                >
                  Cambiar foto
                </Button>
              </div>
              <hr />
              <h3>Información personal</h3>
              <div className="two-cols">
                <label>
                  Nombre
                  <input
                    value={form.name}
                    required
                    maxLength={80}
                    onChange={(event) =>
                      setForm({ ...form, name: event.target.value })
                    }
                  />
                </label>
                <label>
                  Apellidos
                  <input
                    value={form.surname}
                    required
                    maxLength={100}
                    onChange={(event) =>
                      setForm({ ...form, surname: event.target.value })
                    }
                  />
                </label>
              </div>
              <label>
                Correo electrónico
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
              {!worker && (
                <label>
                  Municipio
                  <MunicipalitySelect
                    value={form.municipality}
                    onChange={(value) => {
                      if (value) setForm({ ...form, municipality: value })
                    }}
                  />
                </label>
              )}
            </>
          )}
          {section === 'Notificaciones' && (
            <>
              <h3>Notificaciones</h3>
              <label className="check">
                <input
                  type="checkbox"
                  checked={form.updates}
                  onChange={(event) =>
                    setForm({ ...form, updates: event.target.checked })
                  }
                />{' '}
                Mostrar avisos de actividad en el portal
              </label>
            </>
          )}
          {section === 'Seguridad' && (
            <>
              <h3>Seguridad</h3>
              <Link className="text-action" to={paths.recovery}>
                Recuperar contraseña de demostración
              </Link>
              <Button
                icon={LogOut}
                variant="secondary"
                onClick={() => setSignOut(true)}
              >
                Cerrar sesión
              </Button>
            </>
          )}
          {section === 'Apariencia' && (
            <>
              <h3>Apariencia</h3>
              <div className="profile-theme">
                <p>{dark ? 'Modo oscuro' : 'Modo claro'}</p>
                <ThemeButton />
              </div>
            </>
          )}
          <ErrorMessage error={error} />
          {['Información personal', 'Notificaciones'].includes(section) && (
            <footer>
              <Button type="submit">Guardar cambios</Button>
            </footer>
          )}
        </form>
      </div>
      {editingPhoto && (
        <Modal
          title="Cambiar foto de perfil"
          onClose={() => setEditingPhoto(false)}
        >
          <div className="dialog-body">
            <PhotoUpload
              limit={1}
              photos={form.photo ? [form.photo] : []}
              onChange={([photo]) =>
                setForm((previous) => ({ ...previous, photo }))
              }
            />
            <div className="form-actions">
              <Button onClick={() => setEditingPhoto(false)}>
                Usar esta selección
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {signOut && (
        <Modal
          title="Cerrar sesión de demostración"
          onClose={() => setSignOut(false)}
        >
          <div className="dialog-body">
            <div className="form-actions">
              <Button variant="secondary" onClick={() => setSignOut(false)}>
                Cancelar
              </Button>
              <Button
                onClick={() => {
                  setSession(null)
                  navigate(paths.landing)
                }}
              >
                Cerrar sesión
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </main>
  )
}
