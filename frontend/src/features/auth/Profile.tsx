import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { paths } from '../../app/routes'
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
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const invalidPassword = credentialError(currentPassword) ?? passwordError(newPassword)
    ?? confirmationError(newPassword, confirmation)

  async function perform(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setMessage('')
    try { await action() } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || invalidPassword) return
    void perform(async () => {
      await authed('/identity/change-password', 'POST', { currentPassword, newPassword })
      clearSession()
      navigate(paths.login, { replace: true, state: { message: 'Contraseña actualizada. Inicia sesión nuevamente.' } })
    })
  }

  return (
    <main className="page-shell profile-page">
      <div className="auth-top">
        <h1>Mi cuenta UrbanGo</h1>
        <Button variant="secondary" disabled={busy} onClick={() => void perform(async () => {
          await logout()
          navigate(paths.login, { replace: true })
        })}>Cerrar sesión</Button>
      </div>
      <div className="button-row">
        <Link className="btn secondary" to={paths.citizen}>Portal ciudadano</Link>
        <Link className="btn secondary" to={paths.citizenNotes}>Notificaciones</Link>
        {account.municipalRoles.some(({ role }) => role === 'municipal') && <Link className="btn secondary" to={paths.municipal}>Portal municipal</Link>}
        {account.municipalRoles.some(({ role }) => role === 'worker') && <Link className="btn secondary" to={paths.worker}>Portal de cuadrillas</Link>}
      </div>
      <ErrorMessage error={error} />
      {message && <p role="status">{message}</p>}
      <form className="card profile-form" onSubmit={(event) => {
        event.preventDefault()
        void perform(async () => {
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
        <Button type="submit" disabled={busy}>Guardar perfil</Button>
      </form>
      <form className="card profile-form" onSubmit={changePassword}>
        <h2>Seguridad</h2>
        <p>Al cambiar tu contraseña se cerrarán tus sesiones.</p>
        <PasswordField label="Contraseña actual" name="currentPassword" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" />
        <NewPasswordFields password={newPassword} confirmation={confirmation} onPassword={setNewPassword} onConfirmation={setConfirmation} />
        <Button type="submit" disabled={busy || Boolean(invalidPassword)}>Cambiar contraseña</Button>
      </form>
    </main>
  )
}
