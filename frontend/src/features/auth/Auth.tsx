import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button, ErrorMessage, Logo, ThemeButton, errorText } from '../../components/ui'
import { defaultPortal, login, publicPost } from '../../services/connectedAccount'
import { paths, roleHome } from '../../app/routes'
import { NewPasswordFields, PasswordField } from './PasswordField'
import { confirmationError, credentialError, passwordError } from './passwordPolicy'

export function Auth({mode}: {mode:'login'|'register'|'recovery'|'verify'|'reset'}) {
  const navigate = useNavigate()
  const location = useLocation()
  const initial = location.state as {email?:string; message?:string; returnTo?:string} | null
  const [email,setEmail] = useState(initial?.email ?? '')
  const [name,setName] = useState('')
  const [surname,setSurname] = useState('')
  const [password,setPassword] = useState('')
  const [code,setCode] = useState('')
  const [confirmPassword,setConfirmPassword] = useState('')
  const [error,setError] = useState('')
  const [message,setMessage] = useState(initial?.message ?? '')
  const [busy,setBusy] = useState(false)
  const requiresNewPassword = mode === 'register' || mode === 'reset'
  const invalidPassword = requiresNewPassword
    ? passwordError(password) ?? confirmationError(password, confirmPassword)
    : mode === 'login' ? credentialError(password) : null
  const titles = {login:'Bienvenido de nuevo',register:'Crea tu cuenta',recovery:'Recuperar contraseña',verify:'Verifica tu correo',reset:'Nueva contraseña'}
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || invalidPassword) return
    setError(''); setMessage('')
    setBusy(true)
    try {
      if (mode === 'login') {
        const user = await login(email, password)
        const returnTo = initial?.returnTo
        const localPortal = returnTo && /^\/(ciudadano|municipio|cuadrilla|cuenta|incidentes)(\/|\?|$)/.test(returnTo)
        navigate(localPortal ? returnTo : roleHome[defaultPortal(user)], { replace: true })
        return
      }
      if (mode === 'register') {
        await publicPost('register',{name,surname,email:email.trim(),password})
        navigate('/verificar-correo',{replace:true,state:{email:email.trim(),message:'Revisa tu bandeja de entrada o correo no deseado. Si la cuenta está pendiente, recibirás un código.'}})
        return
      }
      if (mode === 'recovery') {
        await publicPost('forgot-password',{email:email.trim()})
        navigate('/restablecer-contrasena',{replace:true,state:{email:email.trim(),message:'Si la cuenta es elegible, recibirás un código de recuperación por correo.'}})
        return
      }
      if (mode === 'verify') {
        await publicPost('verify-email',{email:email.trim(),code})
        navigate(paths.login,{replace:true,state:{email:email.trim(),message:'Correo verificado. Ya puedes iniciar sesión.'}})
        return
      }
      await publicPost('reset-password',{email:email.trim(),code,newPassword:password})
      navigate(paths.login,{replace:true,state:{email:email.trim(),message:'Contraseña actualizada. Inicia sesión nuevamente.'}})
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  async function resend() {
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Escribe un correo electrónico válido.'); return }
    setBusy(true); setError(''); setMessage('')
    try {
      await publicPost('resend-verification',{email:email.trim()})
      setCode('')
      const message = 'Si tu cuenta está pendiente y no has alcanzado el límite, recibirás un nuevo código. Espera al menos un minuto entre solicitudes.'
      setMessage(message)
    } catch(e) {setError(errorText(e))} finally {setBusy(false)}
  }
  return <div className="auth-page"><div className="auth-side"><Logo/><div><h2>Una ciudad más cercana empieza contigo.</h2><p>Reporta, participa y conoce cómo mejora tu comunidad.</p></div><small>UrbanGo</small></div><div className="auth-main"><div className="auth-top"><Link className="back-link" to={paths.landing}>Volver al inicio</Link><ThemeButton/></div><form className="auth-card" onSubmit={submit}><div className="auth-title"><h1>{titles[mode]}</h1><p>{mode==='verify'?'Ingresa el código de seis dígitos enviado a tu correo. Caduca en 10 minutos.':mode==='recovery'?'Escribe el correo de tu cuenta para recibir las instrucciones.':mode==='reset'?'Ingresa el código de seis dígitos recibido por correo y elige una nueva contraseña.':mode==='login'?'Ingresa tus datos para continuar.':'Regístrate para participar en tu comunidad.'}</p></div>
  {mode === 'register' && <div className="two-cols"><label>Nombre<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} autoComplete="given-name"/></label><label>Apellidos<input required maxLength={150} value={surname} onChange={e=>setSurname(e.target.value)} autoComplete="family-name"/></label></div>}
  <label>Correo electrónico<input type="email" required maxLength={254} autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
  {(mode==='verify'||mode==='reset') && <label>{mode==='verify'?'Código de verificación':'Código de recuperación'}<input required type="text" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} placeholder="000000" value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,'').slice(0,6))} autoComplete="one-time-code"/><small>Caduca en 10 minutos. Máximo cinco intentos por código.</small></label>}
  {mode === 'login' && <PasswordField label="Contraseña" name="password" autoComplete="current-password" value={password} onChange={setPassword} />}
  {requiresNewPassword && <NewPasswordFields
    label={mode === 'register' ? 'Contraseña' : 'Nueva contraseña'}
    password={password}
    confirmation={confirmPassword}
    onPassword={setPassword}
    onConfirmation={setConfirmPassword}
  />}
  {mode==='login'&&<div className="form-meta"><Link to={paths.recovery} state={{email:email.trim()}}>¿Olvidaste tu contraseña?</Link></div>}
  <ErrorMessage error={error}/>{message&&<p role="status">{message}</p>}
  <Button type="submit" disabled={busy || Boolean(invalidPassword)}>{mode==='login'?'Iniciar sesión':mode==='register'?'Crear cuenta':mode==='recovery'?'Solicitar recuperación':mode==='verify'?'Verificar correo':'Actualizar contraseña'}</Button>
  {mode==='verify'&&<Button type="button" variant="secondary" disabled={busy} onClick={()=>void resend()}>Reenviar código</Button>}
  {mode==='login'&&<><p className="auth-switch">¿No tienes cuenta? <Link to={paths.register}>Regístrate</Link></p><p className="auth-switch"><Link to="/verificar-correo" state={{email:email.trim()}}>¿Tu correo aún no está verificado?</Link></p></>}
  {mode==='register'&&<p className="auth-switch">¿Ya tienes cuenta? <Link to={paths.login}>Inicia sesión</Link></p>}
  {mode==='recovery'&&<p className="auth-switch">¿Ya recibiste el código? <Link to="/restablecer-contrasena" state={{email:email.trim()}}>Restablecer contraseña</Link></p>}
  {mode==='reset'&&<p className="auth-switch"><Link to={paths.recovery} state={{email:email.trim()}}>Solicitar un nuevo código</Link></p>}
  {mode!=='login'&&mode!=='register'&&<p className="auth-switch"><Link to={paths.login}>Volver a iniciar sesión</Link></p>}</form></div></div>
}
