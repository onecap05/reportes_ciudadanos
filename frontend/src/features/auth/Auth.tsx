import { useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button, ErrorMessage, Logo, ThemeButton } from '../../components/ui'
import { clearSession, login, publicPost, staffPortals, useAccount } from '../../services/connectedAccount'
import { paths, roleHome } from '../../app/routes'
import { isCommunityIncidentPath } from '../incidents/communityParticipation'
import { NewPasswordFields, PasswordField } from './PasswordField'
import { confirmationError, credentialError, passwordError } from './passwordPolicy'
import { AccountField } from './AccountField'
import { accountError, codeIssue, emailIssue, nameIssue, recoveryAccepted, type AccountField as Field, type AuthMode } from './authFeedback'

export function Auth({ mode }: { mode: AuthMode }) {
  const account = useAccount()
  const navigate = useNavigate()
  const location = useLocation()
  const initial = location.state as {email?:string; message?:string; returnTo?:string; expired?:boolean} | null
  const communityReturn = isCommunityIncidentPath(initial?.returnTo) ? initial?.returnTo : undefined
  const [email,setEmail] = useState(initial?.email ?? '')
  const [name,setName] = useState('')
  const [surname,setSurname] = useState('')
  const [password,setPassword] = useState('')
  const [code,setCode] = useState('')
  const [confirmPassword,setConfirmPassword] = useState('')
  const [error,setError] = useState('')
  const [message,setMessage] = useState(initial?.message ?? '')
  const [busy,setBusy] = useState(false)
  const inFlight = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const [attempted, setAttempted] = useState<'submit' | 'resend'>()
  const [submittedEmail,setSubmittedEmail] = useState<string | null>(null)
  const registrationReceived = mode === 'register' && submittedEmail !== null
  const requiresNewPassword = mode === 'register' || mode === 'reset'
  const issues: Partial<Record<Field, string | null>> = {
    ...(mode === 'register' ? { name: nameIssue('name', name), surname: nameIssue('surname', surname) } : {}),
    email: emailIssue(email),
    ...(mode === 'verify' || mode === 'reset' ? { code: codeIssue(code) } : {}),
    ...(mode === 'login' ? { password: credentialError(password) } : {}),
    ...(requiresNewPassword ? { newPassword: passwordError(password), confirmPassword: confirmationError(password, confirmPassword) } : {}),
  }
  const titles = {login:'Bienvenido de nuevo',register:'Crea tu cuenta',recovery:'Recuperar contraseña',verify:'Verifica tu correo',reset:'Nueva contraseña'}
  const actions = { login: 'Iniciar sesión', register: 'Crear cuenta', recovery: 'Solicitar recuperación', verify: 'Verificar correo', reset: 'Actualizar contraseña' }
  function focus(field: Field) {
    const input = form.current?.elements.namedItem(field)
    if (input instanceof HTMLElement) input.focus()
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (inFlight.current || registrationReceived) return
    setAttempted('submit')
    setError(''); setMessage('')
    const first = (Object.keys(issues) as Field[]).find((field) => issues[field])
    if (first) { focus(first); return }
    inFlight.current = true
    setBusy(true)
    try {
      if (mode === 'login') {
        const user = await login(email, password)
        const returnTo = initial?.returnTo
        const localPortal = returnTo && /^\/(admin|ciudadano|municipio|cuadrilla|cuenta|incidentes|aceptar-invitacion)(\/|\?|#|$)/.test(returnTo)
        const portals = staffPortals(user)
        navigate(localPortal && (returnTo.split(/[/?#]/)[1] === "aceptar-invitacion" ||
          (!portals.length && isCommunityIncidentPath(returnTo)) ||
          (portals.length ? portals.some((role) => returnTo.split(/[/?#]/)[1] === roleHome[role].slice(1))
            : returnTo.split(/[/?#]/)[1] === "ciudadano")) ? returnTo : portals.length > 1 ? paths.portals : roleHome[portals[0] ?? 'citizen'], { replace: true })
        return
      }
      if (mode === 'register') {
        await publicPost('register',{name,surname,email:email.trim(),password})
        setSubmittedEmail(email.trim())
        setPassword('')
        setConfirmPassword('')
        return
      }
      if (mode === 'recovery') {
        await publicPost('forgot-password',{email:email.trim()})
        navigate('/restablecer-contrasena',{replace:true,state:{email:email.trim(),message:recoveryAccepted}})
        return
      }
      if (mode === 'verify') {
        await publicPost('verify-email',{email:email.trim(),code})
        navigate(paths.login,{replace:true,state:{email:email.trim(),message:'Correo verificado. Ya puedes iniciar sesión.',returnTo:communityReturn}})
        return
      }
      await publicPost('reset-password',{email:email.trim(),code,newPassword:password})
      if (account?.email.toUpperCase() === email.trim().toUpperCase()) clearSession()
      navigate(paths.login,{replace:true,state:{email:email.trim(),message:'Contraseña actualizada. Inicia sesión nuevamente.'}})
    } catch (e) { setError(accountError(e, mode)) }
    finally { inFlight.current = false; setBusy(false) }
  }
  async function resend() {
    if (inFlight.current) return
    setAttempted('resend')
    setError(''); setMessage('')
    if (issues.email) { focus('email'); return }
    inFlight.current = true
    setBusy(true); setError(''); setMessage('')
    try {
      await publicPost('resend-verification',{email:email.trim()})
      setCode('')
      const message = 'Si el correo requiere verificación, recibirás un código. Espera al menos un minuto entre solicitudes.'
      setMessage(message)
    } catch (e) { setError(accountError(e, 'resend')) }
    finally { inFlight.current = false; setBusy(false) }
  }
  return <div className="auth-page"><div className="auth-side"><Logo/><div><h2>Una ciudad más cercana empieza contigo.</h2><p>Reporta, participa y conoce cómo mejora tu comunidad.</p></div><small>UrbanGo</small></div><div className="auth-main"><div className="auth-top"><Link className="back-link" to={paths.landing}>Volver al inicio</Link><ThemeButton/></div><form ref={form} className="auth-card" noValidate onSubmit={submit}><div className="auth-title"><h1>{registrationReceived ? 'Solicitud recibida' : titles[mode]}</h1><p>{registrationReceived ? 'Revisa tu correo para continuar.' : mode==='verify'?'Introduce el código de verificación recibido por correo.':mode==='recovery'?'Escribe el correo de tu cuenta para recibir las instrucciones.':mode==='reset'?'Ingresa el código recibido por correo y elige una nueva contraseña.':mode==='login'?'Ingresa tus datos para continuar.':'Regístrate para participar en tu comunidad.'}</p></div>
  {registrationReceived ? <>
    <p className="account-success" role="status">Si podemos procesar la solicitud, recibirás un código de verificación.</p>
    <p className="auth-switch">Correo indicado: <strong style={{overflowWrap:'anywhere'}}>{submittedEmail}</strong></p>
    <Button type="button" onClick={()=>navigate('/verificar-correo',{state:{email:submittedEmail,returnTo:communityReturn}})}>Introducir código de verificación</Button>
    <Button type="button" variant="secondary" onClick={()=>navigate(paths.login,{state:{email:submittedEmail,returnTo:communityReturn}})}>Iniciar sesión</Button>
    <p className="auth-switch"><Link to={paths.recovery} state={{email:submittedEmail}}>Recuperar contraseña</Link></p>
    <p className="auth-switch">Si ya solicitaste un código y no lo recibiste, puedes reenviarlo desde la pantalla de verificación.</p>
    <Button type="button" variant="secondary" onClick={()=>{setSubmittedEmail(null);setEmail('');setError('');setMessage('');setAttempted(undefined)}}>Usar otro correo</Button>
  </> : <>
  {mode==='login' && initial?.expired && <ErrorMessage error="Tu sesión ha expirado. Inicia sesión nuevamente." />}
  {mode === 'register' && <div className="two-cols">
    <AccountField label="Nombre" name="name" required maxLength={100} value={name} onChange={e=>setName(e.target.value)}
      autoComplete="given-name" issue={attempted === 'submit' ? issues.name ?? '' : ''} />
    <AccountField label="Apellidos" name="surname" required maxLength={150} value={surname} onChange={e=>setSurname(e.target.value)}
      autoComplete="family-name" issue={attempted === 'submit' ? issues.surname ?? '' : ''} />
  </div>}
  <AccountField label="Correo electrónico" name="email" type="email" required maxLength={254} autoComplete="email"
    value={email} onChange={e=>setEmail(e.target.value)} issue={attempted ? issues.email ?? '' : ''} />
  {(mode==='verify'||mode==='reset') && <AccountField label={mode==='verify'?'Código de verificación':'Código de recuperación'}
    name="code" required type="text" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6}
    value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,'').slice(0,6))} autoComplete="one-time-code"
    hint="Caduca en 10 minutos. Máximo cinco intentos por código." issue={attempted === 'submit' ? issues.code ?? '' : ''} />}
  {mode === 'login' && <PasswordField label="Contraseña" name="password" autoComplete="current-password"
    value={password} onChange={setPassword} revealErrors={attempted === 'submit'} />}
  {requiresNewPassword && <NewPasswordFields
    label={mode === 'register' ? 'Contraseña' : 'Nueva contraseña'}
    password={password}
    confirmation={confirmPassword}
    onPassword={setPassword}
    onConfirmation={setConfirmPassword}
    revealErrors={attempted === 'submit'}
  />}
  {mode==='login'&&<div className="form-meta"><Link to={paths.recovery} state={{email:email.trim()}}>¿Olvidaste tu contraseña?</Link></div>}
  <ErrorMessage error={error}/>{message&&<p className="account-success" role="status">{message}</p>}
  <Button type="submit" disabled={busy}>{busy && attempted === 'submit' ? 'Procesando solicitud…' : actions[mode]}</Button>
  {mode==='verify'&&<Button type="button" variant="secondary" disabled={busy} onClick={()=>void resend()}>
    {busy && attempted === 'resend' ? 'Solicitando código…' : 'Reenviar código'}
  </Button>}
  {mode==='login'&&<><p className="auth-switch">¿No tienes cuenta? <Link to={paths.register} state={{returnTo:communityReturn}}>Regístrate</Link></p><p className="auth-switch"><Link to="/verificar-correo" state={{email:email.trim(),returnTo:communityReturn}}>Verificar mi correo</Link></p></>}
  {mode==='register'&&<><p className="auth-switch">¿Ya tienes una cuenta? <Link to={paths.login} state={{email:email.trim(),returnTo:communityReturn}}>Inicia sesión</Link> o <Link to={paths.recovery} state={{email:email.trim()}}>recupera tu contraseña</Link>.</p><p className="auth-switch"><Link to="/verificar-correo" state={{email:email.trim(),returnTo:communityReturn}}>¿Tu cuenta está pendiente de verificar?</Link></p></>}
  {mode==='verify'&&<p className="auth-switch">¿Ya tienes una cuenta verificada? <Link to={paths.login} state={{email:email.trim(),returnTo:communityReturn}}>Inicia sesión</Link> o <Link to={paths.recovery} state={{email:email.trim()}}>recupera tu contraseña</Link>. Si tu cuenta está pendiente y no recibiste el código, usa Reenviar código.</p>}
  {mode==='recovery'&&<p className="auth-switch">¿Ya recibiste el código? <Link to="/restablecer-contrasena" state={{email:email.trim()}}>Restablecer contraseña</Link></p>}
  {mode==='reset'&&<p className="auth-switch"><Link to={paths.recovery} state={{email:email.trim()}}>Solicitar un nuevo código</Link></p>}
  {mode!=='login'&&mode!=='register'&&mode!=='verify'&&<p className="auth-switch"><Link to={paths.login} state={{email:email.trim(),returnTo:communityReturn}}>Volver a iniciar sesión</Link></p>}</>}</form></div></div>
}
