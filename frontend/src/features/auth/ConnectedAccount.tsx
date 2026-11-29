import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Button, ErrorMessage, Logo, ThemeButton, errorText } from '../../components/ui'
import { connected } from '../../services/http'
import { authed, clearSession, hasSession, login, logout, publicPost, type Profile, type Notice, type Staff } from '../../services/connectedAccount'
import { paths } from '../../app/routes'

export function ConnectedAuth({mode}: {mode:'login'|'register'|'recovery'|'verify'|'reset'}) {
  const navigate = useNavigate()
  const location = useLocation()
  const initial = location.state as {email?:string; message?:string} | null
  const [email,setEmail] = useState(initial?.email ?? '')
  const [name,setName] = useState('')
  const [surname,setSurname] = useState('')
  const [password,setPassword] = useState('')
  const [code,setCode] = useState('')
  const [confirmPassword,setConfirmPassword] = useState('')
  const [error,setError] = useState('')
  const [message,setMessage] = useState(initial?.message ?? '')
  const [busy,setBusy] = useState(false)
  const titles = {login:'Bienvenido de nuevo',register:'Crea tu cuenta',recovery:'Recuperar contraseña',verify:'Verifica tu correo',reset:'Nueva contraseña'}
  if (!connected) return <Navigate to={paths.login} replace />
  async function submit(e: FormEvent) {
    e.preventDefault(); setError(''); setMessage('')
    if ((mode === 'reset' || mode === 'register') && password !== confirmPassword) { setError('Las contraseñas no coinciden.'); return }
    setBusy(true)
    try {
      if (mode === 'login') { await login(email,password); navigate('/cuenta',{replace:true}); return }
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
  {(mode==='login'||mode==='register'||mode==='reset') && <label>{mode==='reset'?'Nueva contraseña':'Contraseña'}<input type="password" required minLength={mode==='login'?1:15} maxLength={128} autoComplete={mode==='login'?'current-password':'new-password'} value={password} onChange={e=>setPassword(e.target.value)}/>{mode!=='login'&&<small>Entre 15 y 128 caracteres. Evita contraseñas comunes y repetitivas.</small>}</label>}
  {(mode==='reset'||mode==='register')&&<label>Confirmar contraseña<input type="password" required minLength={15} maxLength={128} autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/></label>}
  {mode==='login'&&<div className="form-meta"><Link to={paths.recovery} state={{email:email.trim()}}>¿Olvidaste tu contraseña?</Link></div>}
  <ErrorMessage error={error}/>{message&&<p role="status">{message}</p>}
  <Button type="submit" disabled={busy}>{mode==='login'?'Iniciar sesión':mode==='register'?'Crear cuenta':mode==='recovery'?'Solicitar recuperación':mode==='verify'?'Verificar correo':'Actualizar contraseña'}</Button>
  {mode==='verify'&&<Button type="button" variant="secondary" disabled={busy} onClick={()=>void resend()}>Reenviar código</Button>}
  {mode==='login'&&<><p className="auth-switch">¿No tienes cuenta? <Link to={paths.register}>Regístrate</Link></p><p className="auth-switch"><Link to="/verificar-correo" state={{email:email.trim()}}>¿Tu correo aún no está verificado?</Link></p></>}
  {mode==='register'&&<p className="auth-switch">¿Ya tienes cuenta? <Link to={paths.login}>Inicia sesión</Link></p>}
  {mode==='recovery'&&<p className="auth-switch">¿Ya recibiste el código? <Link to="/restablecer-contrasena" state={{email:email.trim()}}>Restablecer contraseña</Link></p>}
  {mode==='reset'&&<p className="auth-switch"><Link to={paths.recovery} state={{email:email.trim()}}>Solicitar un nuevo código</Link></p>}
  {mode!=='login'&&mode!=='register'&&<p className="auth-switch"><Link to={paths.login}>Volver a iniciar sesión</Link></p>}</form></div></div>
}

export function ConnectedAccount() {
  const navigate=useNavigate()
  const [profile,setProfile]=useState<Profile|null>(null)
  const [notices,setNotices]=useState<Notice[]>([])
  const [staff,setStaff]=useState<Staff[]>([])
  const [municipality,setMunicipality]=useState('')
  const [staffEmail,setStaffEmail]=useState('')
  const [role,setRole]=useState('worker')
  const [currentPassword,setCurrentPassword]=useState('')
  const [newPassword,setNewPassword]=useState('')
  const [confirmNewPassword,setConfirmNewPassword]=useState('')
  const [statusUpdates,setStatusUpdates]=useState(true)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [passwordError,setPasswordError]=useState('')
  async function changePassword(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setPasswordError('');setError('');setMessage('')
    if (!currentPassword) {setPasswordError('Introduce tu contraseña actual.');return}
    if (newPassword.length < 15 || newPassword.length > 128 || !newPassword.trim()) {
      setPasswordError('La nueva contraseña debe tener entre 15 y 128 caracteres y no estar vacía.');return
    }
    if (newPassword === currentPassword) {setPasswordError('La nueva contraseña debe ser distinta de la actual.');return}
    if (newPassword !== confirmNewPassword) {setPasswordError('Las contraseñas no coinciden.');return}
    setBusy(true)
    try {
      await authed('/identity/change-password','POST',{currentPassword,newPassword})
      clearSession()
      navigate(paths.login,{replace:true,state:{message:'Contraseña actualizada. Inicia sesión de nuevo.'}})
    } catch (e) {
      if (!hasSession()) {
        navigate(paths.login,{replace:true,state:{message:'Tu sesión ya no es válida. Inicia sesión nuevamente.'}})
      } else {
        setPasswordError(errorText(e))
      }
    } finally {setBusy(false)}
  }
  async function run(action:()=>Promise<void>) {
    setBusy(true);setError('');setMessage('')
    try { await action() } catch(e) {setError(errorText(e)); if(!hasSession()) navigate(paths.login,{replace:true})} finally {setBusy(false)}
  }
  async function loadNotices() {setNotices(await authed<Notice[]>('/notifications/inbox?limit=100'))}
  async function loadStaff(id:string) {setStaff(await authed<Staff[]>(`/identity/municipalities/${id}/staff`))}
  useEffect(()=>{
    if (!connected || !hasSession()) return
    let alive=true
    void (async()=>{
      try {
        const p=await authed<Profile>('/identity/me')
        if(!alive)return
        setProfile(p);setMunicipality(p.municipalRoles.find(r=>r.role==='municipal')?.municipalityId??'')
        const [n,pref]=await Promise.all([authed<Notice[]>('/notifications/inbox?limit=100'),authed<{statusUpdates:boolean}>('/notifications/preferences')])
        if(alive){setNotices(n);setStatusUpdates(pref.statusUpdates)}
      } catch(e) {if(alive){setError(errorText(e));if(!hasSession())navigate(paths.login,{replace:true})}}
    })()
    return()=>{alive=false}
  },[navigate])
  useEffect(()=>{
    if(!connected||!hasSession()||!municipality)return
    let alive=true
    setStaff([])
    void authed<Staff[]>(`/identity/municipalities/${municipality}/staff`)
      .then(rows=>{if(alive)setStaff(rows)})
      .catch(e=>{if(alive){setError(errorText(e));if(!hasSession())navigate(paths.login,{replace:true})}})
    return()=>{alive=false}
  },[municipality,navigate])
  if(!connected||!hasSession())return <Navigate to={paths.login} replace/>
  return <main className="page-shell profile-page"><div className="auth-top"><Logo/><div><ThemeButton/> <Button variant="secondary" disabled={busy} onClick={()=>void run(async()=>{await logout();navigate(paths.login,{replace:true})})}>Cerrar sesión</Button></div></div><h1>Mi cuenta UrbanGo</h1><p>Modo conectado · Datos reales de Identity y Notification.</p><ErrorMessage error={error}/>{message&&<p role="status">{message}</p>}
  {!profile ? <p>Cargando perfil…</p> : <>
  <form className="card profile-form" onSubmit={e=>{e.preventDefault();void run(async()=>{setProfile(await authed<Profile>('/identity/me','PUT',{name:profile.name,surname:profile.surname,preferredMunicipalityId:profile.preferredMunicipalityId,updates:profile.updates}));setMessage('Perfil guardado.')})}}><h2>Información personal</h2><div className="two-cols"><label>Nombre<input required maxLength={100} value={profile.name} onChange={e=>setProfile({...profile,name:e.target.value})}/></label><label>Apellidos<input required maxLength={150} value={profile.surname} onChange={e=>setProfile({...profile,surname:e.target.value})}/></label></div><label>Correo electrónico<input readOnly value={profile.email}/></label><p>{profile.emailVerified?'Correo verificado':'Correo pendiente'}</p><label className="check"><input type="checkbox" checked={profile.updates} onChange={e=>setProfile({...profile,updates:e.target.checked})}/> Preferencia de actualizaciones del perfil</label><Button type="submit" disabled={busy}>Guardar perfil</Button></form>
  <form className="card profile-form" noValidate onSubmit={changePassword}>
    <h2>Seguridad</h2>
    <p>Introduce tu contraseña actual y confirma la nueva. Se cerrarán tus sesiones al guardar.</p>
    <label>Contraseña actual<input type="password" required autoComplete="current-password" value={currentPassword} onChange={e=>{setCurrentPassword(e.target.value);setPasswordError('')}} /></label>
    <label>Nueva contraseña<input type="password" required minLength={15} maxLength={128} autoComplete="new-password" value={newPassword} onChange={e=>{setNewPassword(e.target.value);setPasswordError('')}} /><small>Entre 15 y 128 caracteres, distinta de la actual. Evita contraseñas comunes y repetitivas.</small></label>
    <label>Confirmar nueva contraseña<input type="password" required minLength={15} maxLength={128} autoComplete="new-password" value={confirmNewPassword} onChange={e=>{setConfirmNewPassword(e.target.value);setPasswordError('')}} /></label>
    <ErrorMessage error={passwordError}/>
    <Button type="submit" disabled={busy}>{busy?'Procesando…':'Cambiar contraseña'}</Button>
  </form>
  <section className="card profile-form"><h2>Notificaciones</h2><label className="check"><input type="checkbox" checked={statusUpdates} onChange={e=>{const value=e.target.checked;void run(async()=>{await authed('/notifications/preferences','PUT',{statusUpdates:value});setStatusUpdates(value)})}} disabled={busy}/> Avisos opcionales de estado</label><div><Button variant="secondary" disabled={busy} onClick={()=>void run(loadNotices)}>Actualizar bandeja</Button> <Button variant="secondary" disabled={busy||!notices.some(n=>!n.readAt)} onClick={()=>void run(async()=>{await authed('/notifications/inbox/read','POST',{ids:notices.filter(n=>!n.readAt).map(n=>n.id)});await loadNotices()})}>Marcar visibles como leídas</Button></div>{notices.length===0&&<p>No tienes notificaciones.</p>}{notices.map(n=><article key={n.id}><h3>{n.title}</h3><p>{n.message}</p><small>{new Date(n.createdAt).toLocaleString('es-MX')} · {n.readAt?'Leída':'Sin leer'}</small>{!n.readAt&&<div><Button variant="secondary" disabled={busy} onClick={()=>void run(async()=>{await authed(`/notifications/inbox/${n.id}/read`,'PUT');await loadNotices()})}>Marcar como leída</Button></div>}</article>)}</section>
  <section className="card profile-form"><h2>Roles municipales</h2>{profile.municipalRoles.length===0?<p>Sin roles municipales asignados. Tu cuenta es ciudadana.</p>:profile.municipalRoles.map(r=><p key={r.municipalityId+r.role}>{r.role==='municipal'?'Administrador municipal':r.role==='worker'?'Trabajador':r.role} · {r.municipalityId}</p>)}{!profile.municipalRoles.some(r=>r.role==='municipal')&&<p>Solo un administrador municipal autorizado puede asignar o revocar permisos de su municipio.</p>}
  {profile.municipalRoles.some(r=>r.role==='municipal')&&<><h3>Gestión de personal municipal</h3><p>Selecciona tu municipio y asigna permisos a cuentas existentes con correo verificado.</p><label>Municipio autorizado<select disabled={busy} value={municipality} onChange={e=>{setMunicipality(e.target.value);setStaff([])}}>{profile.municipalRoles.filter(r=>r.role==='municipal').map(r=><option key={r.municipalityId} value={r.municipalityId}>{r.municipalityId}</option>)}</select></label><Button variant="secondary" disabled={busy||!municipality} onClick={()=>void run(()=>loadStaff(municipality))}>Actualizar personal</Button><form onSubmit={e=>{e.preventDefault();void run(async()=>{await authed(`/identity/municipalities/${municipality}/staff`,'POST',{email:staffEmail.trim(),role});await loadStaff(municipality);setStaffEmail('');setMessage('Permiso asignado.')})}}><label>Correo de cuenta existente<input type="email" required value={staffEmail} onChange={e=>setStaffEmail(e.target.value)}/></label><label>Rol<select value={role} onChange={e=>setRole(e.target.value)}><option value="worker">Trabajador</option><option value="municipal">Administrador municipal</option></select></label><Button type="submit" disabled={busy||!municipality}>Asignar rol</Button></form>{staff.map(s=><article key={s.userId+s.role}><p>{s.name} {s.surname} · {s.email} · {s.role==='municipal'?'Administrador municipal':'Trabajador'}</p><Button variant="secondary" disabled={busy} onClick={()=>{if(!window.confirm('¿Revocar este permiso municipal?'))return;void run(async()=>{await authed(`/identity/municipalities/${municipality}/staff/${s.userId}/roles/${s.role}`,'DELETE');if(s.userId===profile.id&&s.role==='municipal'){const p=await authed<Profile>('/identity/me');setProfile(p);setStaff([]);setMunicipality(p.municipalRoles.find(r=>r.role==='municipal')?.municipalityId??'')}else{await loadStaff(municipality)}setMessage('Permiso revocado.')})}}>Revocar</Button></article>)}</>}
  </section><p>Los reportes, mapas y confirmaciones reales se conectarán al integrar Incident y Geospatial.</p></>}
  </main>
}
