import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { paths } from '../../app/routes'
import { BarChart3, Bell, Building2, HardHat, Home, User, Users } from 'lucide-react'
import { useMunicipalScope } from '../../app/access'
import { useApiQuery } from '../../app/useApiQuery'
import { workerIncidents } from '../../services/incidents'
import { Button, ErrorMessage } from '../../components/ui'
import { authed, clearSession, logout, updateAccount, useAccount, type Profile as UserProfile } from '../../services/connectedAccount'
import { NewPasswordFields, PasswordField } from './PasswordField'
import { confirmationError, credentialError, passwordError } from './passwordPolicy'
import { AccountField } from './AccountField'
import { accountError, nameIssue } from './authFeedback'

export function Profile({ worker = false, municipal = false }: { worker?: boolean; municipal?: boolean }) {
  const account = useAccount()
  return account && <ProfileForm key={account.id} account={account} worker={worker} municipal={municipal} />
}

function MunicipalProfileSummary({ account }: { account: UserProfile }) {
  const { label } = useMunicipalScope()
  return <aside className="card muni-panel muni-account-summary">
    <div className="muni-avatar" aria-hidden="true">{account.name[0]}{account.surname[0]}</div>
    <h2>{account.name} {account.surname}</h2>
    <p>Administrador municipal</p>
    <p><Building2 size={17} /> {label}</p>
    <p>{account.emailVerified ? 'Cuenta verificada' : 'Verificación pendiente'}</p>
    <Link className="btn secondary" to={paths.municipalNotes}><Bell size={17} /> Notificaciones municipales</Link>
  </aside>
}

function WorkerProfileSummary({ account }: { account: UserProfile }) {
  const scope = useMunicipalScope()
  const teams = useApiQuery(scope.id, signal => workerIncidents.crews(scope.id, signal))
  return <aside className="card worker-account-summary">
    <div className="worker-account-avatar" aria-hidden="true">{account.name[0]}{account.surname[0]}</div>
    <h2>{account.name} {account.surname}</h2>
    <p>Trabajador municipal · {account.emailVerified ? 'Cuenta verificada' : 'Verificación pendiente'}</p>
    <dl>
      <div><dt><Building2 size={17} /> Municipio asignado</dt><dd>{scope.label}</dd></div>
      <div><dt><Users size={17} /> Cuadrilla</dt><dd>{teams.state.status === 'success'
        ? teams.state.data.map(team => team.name).join(', ') || 'Sin cuadrilla asignada'
        : teams.state.status === 'error' ? 'No disponible' : 'Consultando…'}</dd></div>
    </dl>
    <Link className="btn secondary" to={paths.workerNotes}><Bell size={17} /> Notificaciones</Link>
  </aside>
}

function ProfileForm({ account, worker, municipal }: { account: UserProfile; worker: boolean; municipal: boolean }) {
  const navigate = useNavigate()
  const [name, setName] = useState(account.name)
  const [surname, setSurname] = useState(account.surname)
  const [updates, setUpdates] = useState(account.updates)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [profileAttempted, setProfileAttempted] = useState(false)
  const [passwordAttempted, setPasswordAttempted] = useState(false)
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
    if (inFlight.current) return
    inFlight.current = true
    setFeedbackArea(area)
    setBusy(true)
    setError('')
    setMessage('')
    try { await action() } catch (failure) { setError(accountError(failure, area)) }
    finally { inFlight.current = false; setBusy(false) }
  }

  function focusField(form: HTMLFormElement, name: string) {
    const field = form.elements.namedItem(name)
    if (field instanceof HTMLElement) field.focus()
  }

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (inFlight.current) return
    setPasswordAttempted(true)
    if (invalidPassword) {
      setFeedbackArea('password')
      setError('')
      setMessage('')
      focusField(event.currentTarget, credentialError(currentPassword) ? 'currentPassword'
        : samePassword || passwordError(newPassword) ? 'newPassword' : 'confirmPassword')
      return
    }
    void perform('password', async () => {
      await authed('/identity/change-password', 'POST', { currentPassword, newPassword })
      clearSession('password-changed')
    })
  }

  return (
    <main className={worker ? 'worker-page profile-page worker-profile' : municipal ? 'admin-content profile-page muni-account' : 'page-shell profile-page'}>
      <div className="auth-top">
        <h1>Mi cuenta UrbanGo</h1>
        <Button variant="secondary" disabled={busy} onClick={() => void perform('logout', async () => {
          await logout()
          navigate(paths.login, { replace: true })
        })}>{busy && feedbackArea === 'logout' ? 'Cerrando sesión…' : 'Cerrar sesión'}</Button>
      </div>
      {feedbackArea === 'logout' && <ErrorMessage error={error} />}
      {!worker && !municipal && <nav className="account-portals" aria-label="Accesos a tus portales">
        <h2>Tus portales</h2>
        <div className="account-portal-links">
          <Link className="btn secondary" to={paths.landing}><Home size={18} aria-hidden="true" /> Inicio</Link>
          {isMunicipal && <Link className="btn secondary account-portal-main" to={paths.municipal}><BarChart3 size={18} aria-hidden="true" /> Panel municipal</Link>}
          {isWorker && <Link className="btn secondary account-portal-main" to={paths.worker}><HardHat size={18} aria-hidden="true" /> Portal de cuadrillas</Link>}
          <Link className="btn secondary" to={paths.citizen}><User size={18} aria-hidden="true" /> Portal ciudadano</Link>
          <Link className="btn secondary" to={paths.citizenNotes}><Bell size={18} aria-hidden="true" /> Notificaciones</Link>
        </div>
      </nav>}
      <div className={worker ? 'worker-account-layout' : municipal ? 'muni-detail-grid muni-account-grid' : undefined}>
      {worker && <WorkerProfileSummary account={account} />}
      {municipal && <MunicipalProfileSummary account={account} />}
      <div className={worker ? 'worker-account-forms' : 'account-forms'}>
      <form className="card profile-form" noValidate onSubmit={(event) => {
        event.preventDefault()
        if (inFlight.current) return
        setProfileAttempted(true)
        const invalid = nameIssue('name', name) ? 'name' : nameIssue('surname', surname) ? 'surname' : ''
        if (invalid) {
          setFeedbackArea('profile')
          setError('')
          setMessage('')
          focusField(event.currentTarget, invalid)
          return
        }
        void perform('profile', async () => {
          const value = await authed<UserProfile>('/identity/me', 'PUT', {
            name, surname, updates, preferredMunicipalityId: account.preferredMunicipalityId,
          })
          updateAccount(value)
          setName(value.name)
          setSurname(value.surname)
          setUpdates(value.updates)
          setMessage('Cambios del perfil guardados.')
        })
      }}>
        <h2>Información personal</h2>
        <div className="two-cols">
          <AccountField label="Nombre" name="name" required maxLength={100} value={name}
            issue={profileAttempted ? nameIssue('name', name) : ''} onChange={(event) => setName(event.target.value)} />
          <AccountField label="Apellidos" name="surname" required maxLength={150} value={surname}
            issue={profileAttempted ? nameIssue('surname', surname) : ''} onChange={(event) => setSurname(event.target.value)} />
        </div>
        <label>Correo electrónico<input readOnly value={account.email} /></label>
        <p>Correo verificado</p>
        <label className="check"><input type="checkbox" checked={updates} onChange={(event) => setUpdates(event.target.checked)} /> Preferencia de actualizaciones del perfil</label>
        {feedbackArea === 'profile' && <ErrorMessage error={error} />}
        {feedbackArea === 'profile' && message && <p className="account-success" role="status">{message}</p>}
        <Button type="submit" disabled={busy}>{busy && feedbackArea === 'profile' ? 'Guardando perfil…' : 'Guardar perfil'}</Button>
      </form>
      <form className="card profile-form" noValidate onSubmit={changePassword}>
        <h2>Seguridad</h2>
        <p>Al cambiar tu contraseña se cerrarán tus sesiones.</p>
        <PasswordField label="Contraseña actual" name="currentPassword" value={currentPassword} onChange={setCurrentPassword}
          autoComplete="current-password" revealErrors={passwordAttempted} />
        <NewPasswordFields password={newPassword} confirmation={confirmation} onPassword={setNewPassword}
          onConfirmation={setConfirmation} revealErrors={passwordAttempted}
          passwordIssue={samePassword ? 'La nueva contraseña debe ser diferente de la actual.' : undefined} />
        {feedbackArea === 'password' && <ErrorMessage error={error} />}
        <Button type="submit" disabled={busy}>{busy && feedbackArea === 'password' ? 'Actualizando contraseña…' : 'Cambiar contraseña'}</Button>
      </form>
      </div>
      </div>
    </main>
  )
}
