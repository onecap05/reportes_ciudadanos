import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { paths } from '../../app/routes'
import { BarChart3, Bell, HardHat, Home, User } from 'lucide-react'
import { Button, ErrorMessage, errorText } from '../../components/ui'
import { authed, clearSession, logout, updateAccount, useAccount, type Profile as UserProfile } from '../../services/connectedAccount'
import { NewPasswordFields, PasswordField } from './PasswordField'
import { confirmationError, credentialError, passwordError } from './passwordPolicy'

export function Profile() {
  const account = useAccount()
  return account && <ProfileForm key={account.id} account={account} />
}

function ProfileForm({ account }: { account: UserProfile }) {
  const navigate = useNavigate()
  const [name, setName] = useState(account.name)
  const [surname, setSurname] = useState(account.surname)
  const [updates, setUpdates] = useState(account.updates)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [feedbackArea, setFeedbackArea] = useState<'profile' | 'password' | 'logout'>('profile')
  const isMunicipal = account.municipalRoles.some(({ role }) => role === 'municipal')
  const isWorker = account.municipalRoles.some(({ role }) => role === 'worker')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const samePassword = currentPassword.length > 0 && currentPassword === newPassword
  const invalidPassword = credentialError(currentPassword) ?? passwordError(newPassword)
    ?? (samePassword ? 'La nueva contraseña debe ser diferente de la actual.' : null)
    ?? confirmationError(newPassword, confirmation)

  async function perform(area: 'profile' | 'password' | 'logout', action: () => Promise<void>) {
    setFeedbackArea(area)
    setBusy(true)
    setError('')
    setMessage('')
    try { await action() } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || invalidPassword) return
    void perform('password', async () => {
      await authed('/identity/change-password', 'POST', { currentPassword, newPassword })
      clearSession()
      navigate(paths.login, { replace: true, state: { message: 'Contraseña actualizada. Inicia sesión nuevamente.' } })
    })
  }

  return (
    <main className="page-shell profile-page">
      <div className="auth-top">
        <h1>Mi cuenta UrbanGo</h1>
        <Button variant="secondary" disabled={busy} onClick={() => void perform('logout', async () => {
          await logout()
          navigate(paths.login, { replace: true })
        })}>Cerrar sesión</Button>
      </div>
      {feedbackArea === 'logout' && <ErrorMessage error={error} />}
      <nav className="account-portals" aria-label="Accesos a tus portales">
        <h2>Tus portales</h2>
        <div className="account-portal-links">
          <Link className="btn secondary" to={paths.landing}><Home size={18} aria-hidden="true" /> Inicio</Link>
          {isMunicipal && <Link className="btn secondary account-portal-main" to={paths.municipal}><BarChart3 size={18} aria-hidden="true" /> Panel municipal</Link>}
          {isWorker && <Link className="btn secondary account-portal-main" to={paths.worker}><HardHat size={18} aria-hidden="true" /> Portal de cuadrillas</Link>}
          <Link className="btn secondary" to={paths.citizen}><User size={18} aria-hidden="true" /> Portal ciudadano</Link>
          <Link className="btn secondary" to={paths.citizenNotes}><Bell size={18} aria-hidden="true" /> Notificaciones</Link>
        </div>
      </nav>
      <form className="card profile-form" onSubmit={(event) => {
        event.preventDefault()
        void perform('profile', async () => {
          const value = await authed<UserProfile>('/identity/me', 'PUT', {
            name, surname, updates, preferredMunicipalityId: account.preferredMunicipalityId,
          })
          updateAccount(value)
          setName(value.name)
          setSurname(value.surname)
          setUpdates(value.updates)
          setMessage('Perfil guardado.')
        })
      }}>
        <h2>Información personal</h2>
        <div className="two-cols">
          <label>Nombre<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>Apellidos<input required maxLength={150} value={surname} onChange={(event) => setSurname(event.target.value)} /></label>
        </div>
        <label>Correo electrónico<input readOnly value={account.email} /></label>
        <p>Correo verificado</p>
        <label className="check"><input type="checkbox" checked={updates} onChange={(event) => setUpdates(event.target.checked)} /> Preferencia de actualizaciones del perfil</label>
        {feedbackArea === 'profile' && <ErrorMessage error={error} />}
        {feedbackArea === 'profile' && message && <p className="account-success" role="status">{message}</p>}
        <Button type="submit" disabled={busy}>Guardar perfil</Button>
      </form>
      <form className="card profile-form" onSubmit={changePassword}>
        <h2>Seguridad</h2>
        <p>Al cambiar tu contraseña se cerrarán tus sesiones.</p>
        <PasswordField label="Contraseña actual" name="currentPassword" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" />
        <NewPasswordFields password={newPassword} confirmation={confirmation} onPassword={setNewPassword} onConfirmation={setConfirmation} />
        {samePassword && <p className="form-error" role="status">La nueva contraseña debe ser diferente de la actual.</p>}
        {feedbackArea === 'password' && <ErrorMessage error={error} />}
        <Button type="submit" disabled={busy || Boolean(invalidPassword)}>Cambiar contraseña</Button>
      </form>
    </main>
  )
}
